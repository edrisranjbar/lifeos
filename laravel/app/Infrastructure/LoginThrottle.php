<?php

declare(strict_types=1);

namespace LifeOS\Infrastructure;

use PDO;
use PDOException;
use RuntimeException;
use Throwable;

final class LoginThrottle
{
    private const MAX_ACCOUNT_ATTEMPTS = 5;
    private const MAX_IP_ATTEMPTS = 25;
    private const WINDOW_SECONDS = 900;

    /**
     * Reserve both buckets before expensive password verification. The existing
     * failures column counts failures plus in-flight attempts; a successful
     * sign-in releases only its own reservation. Abandoned attempts expire.
     *
     * @return array{retryAfter: int, windows: array<string, int>}
     */
    public function reserve(PDO $db, string $address, string $username): array
    {
        $address = self::canonicalAddress($address);
        // Group case/whitespace variants for throttling only. Authentication
        // still checks the exact stored username, including its case.
        $username = mb_convert_case(trim($username), MB_CASE_FOLD, 'UTF-8');
        $ipKey = hash('sha256', $address);
        $accountKey = hash('sha256', "account\0".$address."\0".$username);

        $db->beginTransaction();
        try {
            // Every caller locks the IP bucket first. Do not even create a
            // username bucket when the IP budget is exhausted (name spraying).
            $ip = $this->lockBucket($db, $ipKey);
            if (($retry = self::retryAfter($ip, self::MAX_IP_ATTEMPTS, time())) > 0) {
                $db->rollBack();

                return ['retryAfter' => $retry, 'windows' => []];
            }
            $account = $this->lockBucket($db, $accountKey);
            $now = time();
            if (($retry = self::retryAfter($account, self::MAX_ACCOUNT_ATTEMPTS, $now)) > 0) {
                $db->rollBack();

                return ['retryAfter' => $retry, 'windows' => []];
            }

            $windows = [];
            $update = $db->prepare('UPDATE login_throttle SET failures = ?, first_failure_at = ? WHERE throttle_key = ?');
            foreach ([$ipKey => $ip, $accountKey => $account] as $key => $bucket) {
                $first = (int) $bucket['first_failure_at'];
                $count = (int) $bucket['failures'];
                if ($count === 0 || $now - $first >= self::WINDOW_SECONDS) {
                    $first = $now;
                    $count = 0;
                }
                $update->execute([$count + 1, $first, $key]);
                $windows[$key] = $first;
            }
            $db->commit();
        } catch (Throwable $error) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            throw $error;
        }

        // Opportunistic, bounded cleanup avoids unbounded stale username/IP
        // rows without requiring an extra maintenance process. Lookup is a
        // non-locking read; never delete an active or refreshed window.
        if (random_int(1, 32) === 1) {
            try {
                $this->pruneExpired($db, time() - self::WINDOW_SECONDS);
            } catch (PDOException) {
                // Cleanup is optional; the reservation above is committed.
            }
        }

        return ['retryAfter' => 0, 'windows' => $windows];
    }

    /** @param array<string, int> $windows The successful attempt's own reservation. */
    public function releaseSuccess(PDO $db, array $windows): void
    {
        // Preserve the same lock order (IP, then account). A slow sign-in
        // finishing after a window rollover cannot release the new window.
        $db->beginTransaction();
        try {
            $release = $db->prepare('UPDATE login_throttle SET failures = failures - 1
                WHERE throttle_key = ? AND first_failure_at = ? AND failures > 0');
            foreach ($windows as $key => $first) {
                $release->execute([$key, $first]);
            }
            $db->commit();
        } catch (Throwable $error) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            throw $error;
        }
    }

    private function lockBucket(PDO $db, string $key): array
    {
        // The upsert creates missing rows while holding a write lock, closing
        // the missing-row race as well as serializing existing-row updates.
        $insert = $db->prepare('INSERT INTO login_throttle (throttle_key, failures, first_failure_at) VALUES (?, 0, ?)
            ON DUPLICATE KEY UPDATE throttle_key = throttle_key');
        $insert->execute([$key, time()]);
        $query = $db->prepare('SELECT failures, first_failure_at FROM login_throttle WHERE throttle_key = ? FOR UPDATE');
        $query->execute([$key]);
        $row = $query->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            throw new RuntimeException('Login throttle unavailable.');
        }

        return $row;
    }

    private static function retryAfter(array $bucket, int $maximum, int $now): int
    {
        return (int) $bucket['failures'] < $maximum
            ? 0
            : max(0, (int) $bucket['first_failure_at'] + self::WINDOW_SECONDS - $now);
    }

    private function pruneExpired(PDO $db, int $cutoff): void
    {
        $query = $db->prepare('SELECT throttle_key FROM login_throttle WHERE first_failure_at <= ? LIMIT 128');
        $query->execute([$cutoff]);
        $keys = $query->fetchAll(PDO::FETCH_COLUMN);
        $delete = $db->prepare('DELETE FROM login_throttle WHERE throttle_key = ? AND first_failure_at <= ?');
        foreach ($keys as $key) {
            $delete->execute([$key, $cutoff]);
        }
    }

    private static function canonicalAddress(string $address): string
    {
        $bytes = inet_pton($address);
        if ($bytes === false) {
            return 'unknown';
        }
        // The same IPv4 client must not get a fresh budget merely because a
        // trusted proxy represents it using an IPv4-mapped IPv6 address.
        if (strlen($bytes) === 16 && substr($bytes, 0, 12) === str_repeat("\0", 10)."\xff\xff") {
            $bytes = substr($bytes, 12);
        }

        return inet_ntop($bytes);
    }
}
