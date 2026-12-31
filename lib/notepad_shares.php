<?php

declare(strict_types=1);

require_once __DIR__ . '/api_response.php';
require_once __DIR__ . '/notepad_history.php';
require_once __DIR__ . '/state_document.php';
require_once __DIR__ . '/notepad_rich.php';

/** Sharing is separate from the owner's document and never included in workspace snapshots. */
final class NotepadShares
{
    private const KEY = 'edi_notepad_v1';
    private const MAX_GRANTS = 100;
    private const INVITE_TTL = 86400;
    private const MAX_EMAIL_DAILY = 20;
    private const MAX_CREATIONS_DAILY = 250;

    public function __construct(private PDO $db) {}

    public static function email(mixed $value): string
    {
        if (!is_string($value) || strlen($value) > 254 || !filter_var($value, FILTER_VALIDATE_EMAIL)
            || !preg_match('/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.-]+$/D', $value)) {
            throw new ApiException(422, 'validation_error', 'Enter a valid email address.');
        }
        // Domain names are case insensitive. Do not rewrite the recipient's local part.
        $i = strrpos($value, '@');
        return substr($value, 0, $i + 1) . strtolower(substr($value, $i + 1));
    }

    private static function missing(): never
    {
        throw new ApiException(404, 'not_found', 'Shared note not found or access has expired.');
    }

    private static function noteId(mixed $id): string
    {
        if (!is_string($id) || $id === '' || strlen($id) > 100 || preg_match('/[\x00-\x1f\x7f]/', $id)) {
            throw new ApiException(422, 'validation_error', 'Invalid note ID.');
        }
        return $id;
    }

    private static function grantId(mixed $id): string
    {
        if (!is_string($id) || !preg_match('/^[a-f0-9]{32}$/D', $id)) self::missing();
        return $id;
    }

    private static function hashToken(mixed $token): string
    {
        if (!is_string($token) || !preg_match('/^[a-f0-9]{64}$/D', $token)) self::missing();
        return hash('sha256', $token);
    }

    private function lockSuffix(): string
    {
        return $this->db->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql' ? ' FOR UPDATE' : '';
    }

    private function transaction(callable $work): mixed
    {
        $this->db->beginTransaction();
        try {
            $result = $work();
            $this->db->commit();
            return $result;
        } catch (Throwable $e) {
            if ($this->db->inTransaction()) $this->db->rollBack();
            throw $e;
        }
    }

    private function row(string $sql, array $params): ?array
    {
        $query = $this->db->prepare($sql);
        $query->execute($params);
        $row = $query->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : $row;
    }

    private function change(string $sql, array $params): void
    {
        $this->db->prepare($sql)->execute($params);
    }

    /** Serialize all owner saves, grant creation, revocation and shared writes on the same state row. */
    private function lockBook(int $owner): array
    {
        $row = $this->row('SELECT state_value FROM app_state WHERE user_id = ? AND state_key = ?' . $this->lockSuffix(), [$owner, self::KEY]);
        if (!$row) self::missing();
        $book = json_decode($row['state_value'], false, 64, JSON_THROW_ON_ERROR);
        if (!$book instanceof stdClass || !is_array($book->notes ?? null)) self::missing();
        return [$row['state_value'], $book];
    }

    private function requireActive(int $account): void
    {
        if (!$this->row('SELECT id FROM app_users WHERE id = ? AND active = 1' . $this->lockSuffix(), [$account])) self::missing();
    }

    private static function findNote(stdClass $book, string $noteId): stdClass
    {
        $selected = null;
        foreach ($book->notes as $note) {
            if (!$note instanceof stdClass || ($note->id ?? null) !== $noteId) continue;
            if ($selected !== null) self::missing();
            $selected = $note;
        }
        if (!$selected || !is_string($selected->title ?? null) || !is_string($selected->body ?? null)) self::missing();
        return $selected;
    }

    private static function noteView(stdClass $note): array
    {
        // Never project other note metadata, owner account, surrounding book or history to a recipient.
        return [
            'id' => $note->id, 'title' => $note->title, 'body' => $note->body,
            'format' => in_array($note->format ?? null, ['html', 'rich'], true) ? $note->format : 'markdown',
            'updatedAt' => is_int($note->updatedAt ?? null) ? $note->updatedAt : 0,
        ];
    }

    private static function revision(stdClass $note): string
    {
        return hash('sha256', json_encode(self::noteView($note), JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
    }

    private static function ownerView(array $grant): array
    {
        $result = [
            'id' => $grant['id'], 'mode' => $grant['mode'], 'kind' => $grant['kind'],
            'status' => $grant['kind'] === 'email' && $grant['recipient_id'] === null ? 'pending' : 'active',
            'createdAt' => (int) $grant['created_at'] * 1000,
        ];
        if ($grant['kind'] === 'email') $result['email'] = $grant['email'];
        return $result;
    }

    public function listForOwner(int $owner, mixed $noteId): array
    {
        $noteId = self::noteId($noteId);
        return $this->transaction(function () use ($owner, $noteId): array {
            [, $book] = $this->lockBook($owner);
            self::findNote($book, $noteId);
            $this->requireActive($owner);
            $query = $this->db->prepare('SELECT * FROM notepad_shares WHERE owner_id = ? AND note_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?) ORDER BY created_at DESC, id');
            $query->execute([$owner, $noteId, time()]);
            return array_map(self::ownerView(...), $query->fetchAll(PDO::FETCH_ASSOC));
        });
    }

    /** $deliver is available only with an operator-configured trusted email transport; never return invite tokens. */
    public function create(int $owner, array $input, ?callable $deliver): array
    {
        api_fields($input, ['action', 'noteId', 'mode', 'email']);
        $noteId = self::noteId($input['noteId'] ?? null);
        $mode = api_enum($input['mode'] ?? null, 'mode', ['read', 'edit']);
        $email = array_key_exists('email', $input) ? self::email($input['email']) : null;
        if ($email !== null && $deliver === null) {
            throw new ApiException(503, 'email_unavailable', 'Email invitations are unavailable until outgoing mail is configured.');
        }
        $now = time();
        $id = bin2hex(random_bytes(16));
        $token = bin2hex(random_bytes(32));
        $grant = $this->transaction(function () use ($owner, $noteId, $mode, $email, $now, $id, $token): array {
            [, $book] = $this->lockBook($owner);
            self::findNote($book, $noteId);
            $this->requireActive($owner);
            // Bound grants per owner and retain a daily count of attempted mail even after revocation.
            // Expired/revoked entries are purged only after the daily count no longer needs them.
            $this->change('DELETE FROM notepad_shares WHERE owner_id = ? AND created_at < ? AND (revoked_at IS NOT NULL OR expires_at <= ?)', [$owner, $now - self::INVITE_TTL, $now]);
            $active = $this->row('SELECT COUNT(*) AS n FROM notepad_shares WHERE owner_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)', [$owner, $now]);
            if ((int) $active['n'] >= self::MAX_GRANTS) throw new ApiException(422, 'limit_reached', 'Revoke unused shares before creating more.');
            $dailyTotal = $this->row('SELECT COUNT(*) AS n FROM notepad_shares WHERE owner_id = ? AND created_at >= ?', [$owner, $now - self::INVITE_TTL]);
            if ((int) $dailyTotal['n'] >= self::MAX_CREATIONS_DAILY) throw new ApiException(429, 'limit_reached', 'Daily sharing limit reached.');
            if ($email !== null) {
                $daily = $this->row("SELECT COUNT(*) AS n FROM notepad_shares WHERE owner_id = ? AND kind = 'email' AND created_at >= ?", [$owner, $now - self::INVITE_TTL]);
                if ((int) $daily['n'] >= self::MAX_EMAIL_DAILY) throw new ApiException(429, 'limit_reached', 'Daily email invitation limit reached.');
            }
            $kind = $email === null ? 'link' : 'email';
            $this->change('INSERT INTO notepad_shares (id, owner_id, note_id, mode, kind, email, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [$id, $owner, $noteId, $mode, $kind, $email, self::hashToken($token), $email === null ? null : $now + self::INVITE_TTL, $now]);
            return ['id' => $id, 'mode' => $mode, 'kind' => $kind, 'email' => $email, 'recipient_id' => null, 'created_at' => $now];
        });
        if ($email !== null) {
            try { $delivered = $deliver($email, $token) === true; }
            catch (Throwable) { $delivered = false; }
            if (!$delivered) {
                $this->revoke($owner, $id);
                throw new ApiException(503, 'email_failed', 'The invitation could not be sent. Please check outgoing mail settings.');
            }
            return ['grant' => self::ownerView($grant)];
        }
        return ['grant' => self::ownerView($grant), 'token' => $token];
    }

    public function revoke(int $owner, mixed $id): array
    {
        $id = self::grantId($id);
        return $this->transaction(function () use ($owner, $id): array {
            // All grant modifications follow the owner's state-row lock order.
            $this->lockBook($owner);
            $this->requireActive($owner);
            $grant = $this->row('SELECT id FROM notepad_shares WHERE owner_id = ? AND id = ? AND revoked_at IS NULL' . $this->lockSuffix(), [$owner, $id]);
            if (!$grant) self::missing();
            $this->change('UPDATE notepad_shares SET revoked_at = ?, token_hash = NULL, email = NULL, recipient_id = NULL WHERE id = ? AND owner_id = ?', [time(), $id, $owner]);
            return ['ok' => true];
        });
    }

    public function listForRecipient(int $account): array
    {
        $query = $this->db->prepare("SELECT id FROM notepad_shares WHERE recipient_id = ? AND kind = 'email' AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 100");
        $query->execute([$account]);
        $notes = [];
        foreach ($query->fetchAll(PDO::FETCH_COLUMN) as $id) {
            try {
                $shared = $this->access($account, ['action' => 'read', 'id' => $id]);
                $notes[] = ['id' => $shared['id'], 'mode' => $shared['mode'], 'title' => $shared['note']['title']];
            } catch (ApiException $error) {
                if ($error->status !== 404) throw $error;
            }
        }
        return $notes;
    }

    /** Unprivileged access takes exactly one capability: public token OR authenticated grant ID. */
    public function access(?int $account, array $input): array
    {
        $action = api_enum($input['action'] ?? null, 'action', ['read', 'update', 'claim']);
        api_fields($input, $action === 'update' ? ['action', 'token', 'id', 'revision', 'title', 'body', 'format'] : ['action', 'token', 'id']);
        $byToken = array_key_exists('token', $input);
        if ($byToken === array_key_exists('id', $input) || ($action === 'claim' && !$byToken)) self::missing();
        if (($action === 'claim' || !$byToken) && $account === null) {
            throw new ApiException(401, 'authentication_required', 'Sign in to access an email invitation.');
        }
        // An initial lookup locates the state-row lock. It conveys no authorization:
        // repeat the capability lookup after taking that lock; revocation/deletion cannot race the save.
        $column = $byToken ? 'token_hash' : 'id';
        $value = $byToken ? self::hashToken($input['token']) : self::grantId($input['id']);
        $candidate = $this->row('SELECT owner_id FROM notepad_shares WHERE ' . $column . ' = ? AND revoked_at IS NULL', [$value]);
        if (!$candidate) self::missing();
        $owner = (int) $candidate['owner_id'];
        return $this->transaction(function () use ($owner, $column, $value, $account, $input, $action, $byToken): array {
            [, $book] = $this->lockBook($owner);
            $accounts = [$owner];
            if ($account !== null && (!$byToken || $action === 'claim') && $account !== $owner) $accounts[] = $account;
            sort($accounts, SORT_NUMERIC);
            foreach ($accounts as $activeAccount) $this->requireActive($activeAccount);
            $grant = $this->row('SELECT * FROM notepad_shares WHERE owner_id = ? AND ' . $column . ' = ? AND revoked_at IS NULL' . $this->lockSuffix(), [$owner, $value]);
            if (!$grant || !in_array($grant['mode'], ['read', 'edit'], true) || ($grant['expires_at'] !== null && (int) $grant['expires_at'] <= time())) self::missing();
            if ($action === 'claim') {
                if ($grant['kind'] !== 'email' || $grant['recipient_id'] !== null || $account === $owner) self::missing();
            } elseif ($byToken) {
                if ($grant['kind'] !== 'link') self::missing();
            } elseif ($grant['kind'] !== 'email' || $grant['recipient_id'] === null || (int) $grant['recipient_id'] !== $account) {
                self::missing();
            }
            $note = self::findNote($book, $grant['note_id']);
            if ($action === 'claim') {
                // Proof of control of the one-time token delivered only to the invited mailbox.
                // Never infer that a username is a verified email; bind to the authenticated account ID.
                $this->change('UPDATE notepad_shares SET recipient_id = ?, token_hash = NULL, expires_at = NULL WHERE id = ? AND owner_id = ?', [$account, $grant['id'], $owner]);
            } elseif ($action === 'update') {
                if ($grant['mode'] !== 'edit') throw new ApiException(403, 'read_only', 'This shared note is read only.');
                if (!is_string($input['revision'] ?? null) || !hash_equals(self::revision($note), $input['revision'])) {
                    throw new ApiException(409, 'state_conflict', 'This document changed elsewhere. Copy your edits and reload.');
                }
                // Only these content fields may be modified. Preserve book metadata and other notes.
                $oldFormat = self::noteView($note)['format'];
                $format = api_enum($input['format'] ?? $oldFormat, 'format', ['markdown', 'html', 'rich']);
                if ($format !== $oldFormat && !($oldFormat === 'markdown' && $format === 'rich')) {
                    throw new ApiException(422, 'validation_error', 'Unsupported document format change.');
                }
                foreach (['title' => 100, 'body' => $format === 'rich' ? NOTEPAD_RICH_MAX_BYTES : 100000] as $key => $limit) {
                    if (!array_key_exists($key, $input)) continue;
                    if (!is_string($input[$key]) || mb_strlen($input[$key], 'UTF-8') > $limit || strlen($input[$key]) > ($key === 'title' ? 400 : ($format === 'rich' ? NOTEPAD_RICH_MAX_BYTES : 400000))) {
                        throw new ApiException(422, 'validation_error', "Invalid $key.");
                    }
                }
                if (array_key_exists('format', $input)) api_enum($input['format'], 'format', ['markdown', 'html', 'rich']);
                if ($format === 'rich') notepad_validate_rich($input['body'] ?? $note->body);
                if (($input['title'] ?? $note->title) === $note->title && ($input['body'] ?? $note->body) === $note->body && $format === $oldFormat) {
                    return ['id' => $grant['id'], 'mode' => $grant['mode'], 'note' => self::noteView($note), 'revision' => self::revision($note)];
                }
                notepad_record_snapshot($this->db, $owner, (array) $note, 'saved');
                foreach (['title', 'body', 'format'] as $key) if (array_key_exists($key, $input)) $note->{$key} = $input[$key];
                // The caller cannot choose timestamps or write any other fields.
                $note->updatedAt = max(api_now(), (int) ($note->updatedAt ?? 0) + 1);
                $next = json_encode($book, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR);
                if (strlen($next) > 2_000_000) throw new ApiException(413, 'state_too_large', 'Document exceeds 2 MB.');
                state_validate_document(self::KEY, $next);
                notepad_record_snapshot($this->db, $owner, (array) $note, 'saved');
                $this->change('UPDATE app_state SET state_value = ? WHERE user_id = ? AND state_key = ?', [$next, $owner, self::KEY]);
            }
            return ['id' => $grant['id'], 'mode' => $grant['mode'], 'note' => self::noteView($note), 'revision' => self::revision($note)];
        });
    }
}

/** Disabled by default: only the operator can choose a trusted HTTPS origin and sender. */
function notepad_invite_transport(array $config): ?Closure
{
    $base = $config['note_share_base_url'] ?? '';
    $from = $config['note_share_from'] ?? '';
    if (!is_string($base) || !preg_match('~^https://[a-zA-Z0-9.-]+(?::[0-9]{1,5})?$~D', $base)
        || !filter_var($base, FILTER_VALIDATE_URL) || !is_string($from) || !function_exists('mail')) return null;
    try { $from = NotepadShares::email($from); } catch (ApiException) { return null; }
    // Do not advertise invitations merely because PHP exposes mail(): on Unix
    // (including the stock Docker image), a sendmail-compatible executable must exist.
    if (PHP_OS_FAMILY !== 'Windows') {
        $mailPath = trim((string) ini_get('sendmail_path'));
        if (!preg_match('/^(?:"([^"]+)"|(\S+))/', $mailPath, $path)) return null;
        $executable = $path[1] !== '' ? $path[1] : ($path[2] ?? '');
        if (!is_file($executable) || !is_executable($executable)) return null;
    } elseif (trim((string) ini_get('SMTP')) === '') {
        return null;
    }

    return static function (string $email, string $token) use ($base, $from): bool {
        $url = $base . '/shared-note#invite=' . $token;
        $body = "You have been invited to access a note in LifeOS. Sign in to your own LifeOS account to accept this one-time invitation.\n\n" . $url . "\n\nThis invitation expires after 24 hours. Do not forward it. If you did not expect this invitation, ignore this message.\n";
        // No note title/body is sent. No caller/Host-controlled headers, shell flags or addresses are used.
        return @mail($email, 'LifeOS note invitation', $body, ['From' => $from, 'Content-Type' => 'text/plain; charset=UTF-8']);
    };
}
