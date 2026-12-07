<?php

declare(strict_types=1);

namespace LifeOS\Application;

use Illuminate\Contracts\Session\Session;
use LifeOS\Infrastructure\Database;
use LifeOsLoginThrottled;

final class BrowserAccounts
{
    public function __construct(private Database $database) {}

    public function current(Session $session): ?array
    {
        $id = $session->get('account.id');
        if (! is_int($id) || $id < 1) {
            return null;
        }

        $query = $this->database->connection()->prepare('SELECT id, username, password_hash, role, active FROM app_users WHERE id = ?');
        $query->execute([$id]);
        $row = $query->fetch();
        if (! $row || ! (bool) $row['active'] || ! hash_equals(self::fingerprint($row), (string) $session->get('account.fingerprint'))) {
            $session->forget('account');

            return null;
        }

        return $row;
    }

    public function login(Session $session, string $address, string $username, string $password): bool
    {
        require_once dirname(__DIR__, 3).'/auth.php';
        $db = $this->database->connection();
        $throttleKey = hash('sha256', $address);
        if (($retry = life_os_login_retry_after($db, $throttleKey)) > 0) {
            throw new LifeOsLoginThrottled($retry);
        }

        $query = $db->prepare('SELECT id, username, password_hash, role, active FROM app_users WHERE username = ?');
        $query->execute([$username]);
        $row = $query->fetch();
        $verified = password_verify($password, (string) ($row['password_hash'] ?? '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2uheWG/igi'));
        if (! $row || ! (bool) $row['active'] || ! hash_equals((string) $row['username'], $username) || ! $verified) {
            life_os_record_login_failure($db, $throttleKey);

            return false;
        }

        $db->prepare('DELETE FROM login_throttle WHERE throttle_key = ?')->execute([$throttleKey]);
        $session->regenerate(true);
        $this->refreshCredential($session, $row);

        return true;
    }

    public function refreshCredential(Session $session, array $row): void
    {
        $session->put('account', ['id' => (int) $row['id'], 'fingerprint' => self::fingerprint($row)]);
    }

    private static function fingerprint(array $row): string
    {
        return hash('sha256', $row['username']."\0".$row['password_hash']);
    }
}
