<?php

declare(strict_types=1);

namespace LifeOS\Infrastructure;

use PDO;

final class LoginThrottle
{
    private const MAX_FAILURES = 5;
    private const WINDOW_SECONDS = 900;

    public function retryAfter(PDO $db, string $key): int
    {
        $query = $db->prepare('SELECT failures, first_failure_at FROM login_throttle WHERE throttle_key = ?');
        $query->execute([$key]);
        $row = $query->fetch();

        return !$row || (int) $row['failures'] < self::MAX_FAILURES
            ? 0
            : max(0, (int) $row['first_failure_at'] + self::WINDOW_SECONDS - time());
    }

    public function recordFailure(PDO $db, string $key): void
    {
        $now = time();
        $record = $db->prepare('INSERT INTO login_throttle (throttle_key, failures, first_failure_at) VALUES (?, 1, ?)
            ON DUPLICATE KEY UPDATE
                failures = IF(? - first_failure_at >= ?, 1, failures + 1),
                first_failure_at = IF(? - first_failure_at >= ?, ?, first_failure_at)');
        $record->execute([$key, $now, $now, self::WINDOW_SECONDS, $now, self::WINDOW_SECONDS, $now]);
    }

    public function clear(PDO $db, string $key): void
    {
        $db->prepare('DELETE FROM login_throttle WHERE throttle_key = ?')->execute([$key]);
    }
}
