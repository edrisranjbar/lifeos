<?php

declare(strict_types=1);

namespace LifeOS\Application;

use ApiException;
use LifeOS\Infrastructure\Database;
use PDOException;
use RuntimeException;
use Throwable;

final class UpdateOwnCredentials
{
    public function __construct(private Database $database) {}

    public function run(int $id, string $currentPassword, string $newUsername, string $newPassword): array
    {
        $db = $this->database->connection();
        $db->beginTransaction();

        try {
            $query = $db->prepare('SELECT username, password_hash, active FROM app_users WHERE id = ? FOR UPDATE');
            $query->execute([$id]);
            $credentials = $query->fetch();
            if (! is_array($credentials) || ! (bool) $credentials['active'] || ! password_verify($currentPassword, (string) $credentials['password_hash'])) {
                throw new ApiException(403, 'incorrect_password', 'Your current password is incorrect.');
            }
            if ($newUsername === $credentials['username'] && $newPassword === '') {
                throw new ApiException(400, 'no_credential_change', 'Enter a new username or a new password.');
            }

            $hash = $newPassword === '' ? (string) $credentials['password_hash'] : password_hash($newPassword, PASSWORD_DEFAULT);
            if (! is_string($hash)) {
                throw new RuntimeException('Could not hash the new password.');
            }
            $update = $db->prepare('UPDATE app_users SET username = ?, password_hash = ? WHERE id = ?');
            $update->execute([$newUsername, $hash, $id]);
            $db->commit();

            return ['id' => $id, 'username' => $newUsername, 'password_hash' => $hash];
        } catch (Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            if ($e instanceof PDOException && $e->getCode() === '23000') {
                throw new ApiException(409, 'duplicate_username', 'That username is already in use.');
            }
            throw $e;
        }
    }
}
