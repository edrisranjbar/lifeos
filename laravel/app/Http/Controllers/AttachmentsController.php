<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use LifeOS\Infrastructure\AttachmentStorage;
use LifeOS\Infrastructure\Database;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class AttachmentsController extends BrowserEndpoint
{
    public function handle(Request $request): Response
    {
        $query = $request->query();
        $post = $request->request->all();
        try {
            $db = $this->database->connection();
            $method = $request->method();
            $limit = min(8 * 1024 * 1024, $this->iniBytes((string) ini_get('upload_max_filesize')), max(1, $this->iniBytes((string) ini_get('post_max_size')) - 65536));
            if ($method === 'GET' && isset($query['id'])) {
                $id = (string) $query['id'];
                if (! preg_match('/^[a-f0-9]{32}$/D', $id)) {
                    return $this->reply(['error' => 'Attachment not found.'], 404);
                }
                $query = $db->prepare('SELECT * FROM card_attachments WHERE user_id = '.life_os_user_id().' AND attachment_id = ?');
                $query->execute([$id]);
                $row = $query->fetch();
                $path = $this->storage->path($id);
                if (! $row || ! is_file($path)) {
                    return $this->reply(['error' => 'Attachment not found.'], 404);
                }
                $download = response()->download($path, 'download', ['Content-Type' => 'application/octet-stream']);
                $download->setContentDisposition('attachment', $row['filename'], 'download');
                $download->headers->set('Cache-Control', 'private, no-store');

                return $download;
            }
            if (! in_array($method, ['GET', 'POST', 'DELETE'], true)) {
                return $this->reply(['error' => 'Method not allowed.'], 405);
            }
            if ($method !== 'GET') {
                if (! $this->csrf($request)) {
                    return $this->reply(['error' => 'Invalid request token. Reload the page.'], 403);
                }
            }
            if ($method === 'DELETE') {
                $id = (string) ($query['id'] ?? '');
                if (! preg_match('/^[a-f0-9]{32}$/D', $id)) {
                    return $this->reply(['error' => 'Attachment not found.'], 404);
                }
                $delete = $db->prepare('DELETE FROM card_attachments WHERE user_id = '.life_os_user_id().' AND attachment_id = ?');
                $delete->execute([$id]);
                if (! $delete->rowCount()) {
                    return $this->reply(['error' => 'Attachment not found.'], 404);
                }
                $this->storage->remove($id);

                return $this->reply(['ok' => true]);
            }
            if ($method === 'POST' && $post === [] && (int) ($request->header('Content-Length')) > 0) {
                return $this->reply(['error' => 'File exceeds the hosting upload limit.'], 413);
            }
            $boardId = (string) ($method === 'POST' ? ($post['board'] ?? '') : ($query['board'] ?? ''));
            $cardId = (string) ($method === 'POST' ? ($post['card'] ?? '') : ($query['card'] ?? ''));
            if (! preg_match('/^[a-zA-Z0-9_-]{1,100}$/D', $boardId) || ! preg_match('/^[a-zA-Z0-9_-]{1,100}$/D', $cardId)) {
                return $this->reply(['error' => 'Invalid card.'], 400);
            }
            if ($method === 'GET') {
                $query = $db->prepare('SELECT * FROM card_attachments WHERE user_id = '.life_os_user_id().' AND board_id = ? AND card_id = ? ORDER BY created_at, attachment_id');
                $query->execute([$boardId, $cardId]);

                return $this->reply(['attachments' => array_map($this->summary(...), $query->fetchAll()), 'maxSize' => $limit]);
            }
            $stateQuery = $db->prepare('SELECT state_value FROM app_state WHERE user_id = '.life_os_user_id().' AND state_key = ?');
            $stateQuery->execute(['kanban_boards_v1']);
            $state = json_decode((string) $stateQuery->fetchColumn(), true);
            $exists = false;
            foreach (($state['boards'] ?? []) as $board) {
                if (($board['id'] ?? '') !== $boardId) {
                    continue;
                }
                foreach (($board['columns'] ?? []) as $column) {
                    foreach (($column['cards'] ?? []) as $card) {
                        if (($card['id'] ?? '') === $cardId) {
                            $exists = true;
                        }
                    }
                }
            }
            if (! $exists) {
                return $this->reply(['error' => 'Card is not saved yet. Please save it and try again.'], 404);
            }
            $file = $request->file('file');
            if (! ($file instanceof UploadedFile) || ! $file->isValid()) {
                $tooLarge = in_array($file instanceof UploadedFile ? $file->getError() : null, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true);

                return $this->reply(['error' => $tooLarge ? 'File exceeds the hosting upload limit.' : 'Upload failed. Choose a file and try again.'], $tooLarge ? 413 : 400);
            }
            $size = (int) $file->getSize();
            if ($size > $limit) {
                return $this->reply(['error' => 'File is too large.'], 413);
            }
            $filename = preg_replace('/[\x00-\x1f\x7f\/\\\\]/u', '_', $file->getClientOriginalName());
            if (! $filename || strlen($filename) > 240) {
                return $this->reply(['error' => 'Use a shorter filename.'], 400);
            }
            $id = bin2hex(random_bytes(16));
            $this->storage->put($id, $file);
            try {
                $insert = $db->prepare('INSERT INTO card_attachments (user_id, attachment_id, board_id, card_id, filename, byte_size) VALUES ('.life_os_user_id().', ?, ?, ?, ?, ?)');
                $insert->execute([$id, $boardId, $cardId, $filename, $size]);
            } catch (HttpResponseException $response) {
                throw $response;
            } catch (Throwable $error) {
                $this->storage->remove($id);
                throw $error;
            }
            $query = $db->prepare('SELECT * FROM card_attachments WHERE user_id = '.life_os_user_id().' AND attachment_id = ?');
            $query->execute([$id]);

            return $this->reply(['attachment' => $this->summary($query->fetch())], 201);
        } catch (HttpResponseException $response) {
            throw $response;
        } catch (Throwable $error) {
            error_log('LifeOS endpoint error: '.get_class($error));

            return $this->reply(['error' => 'Unable to access attachment storage. Please try again.'], 503);
        }
    }

    public function __construct(Database $database, private AttachmentStorage $storage)
    {
        parent::__construct($database);
    }

    private function iniBytes(string $value): int
    {
        $value = trim($value);
        if ($value === '') {
            return PHP_INT_MAX;
        }
        $number = (float) $value;
        $unit = strtolower(substr($value, -1));
        $bytes = (int) ($number * match ($unit) {
            'g' => 1073741824, 'm' => 1048576, 'k' => 1024, default => 1
        });

        return $bytes > 0 ? $bytes : PHP_INT_MAX;
    }

    private function summary(array $row): array
    {
        return ['id' => $row['attachment_id'], 'name' => $row['filename'], 'size' => (int) $row['byte_size'], 'createdAt' => $row['created_at'], 'url' => '/attachments.php?id='.$row['attachment_id']];
    }
}
