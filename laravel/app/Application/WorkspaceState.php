<?php

declare(strict_types=1);

namespace LifeOS\Application;

use LifeOS\Infrastructure\Database;
use StateStore;

final class WorkspaceState
{
    public function __construct(private Database $database, private AccountScope $scope) {}

    public function snapshot(int $accountId): array
    {
        $statement = $this->database->connection()->prepare(
            "SELECT state_key, state_value FROM app_state WHERE user_id = ? AND state_key <> 'edi_time_logs_v1'"
        );
        $statement->execute([$accountId]);
        $data = $revisions = [];
        foreach ($statement->fetchAll() as $row) {
            $data[$row['state_key']] = $row['state_value'];
            $revisions[$row['state_key']] = hash('sha256', $row['state_value']);
        }

        return ['data' => (object) $data, 'revisions' => (object) $revisions];
    }

    public function save(int $accountId, string $key, string $value, ?string $revision): string
    {
        require_once dirname(__DIR__, 3).'/lib/state_store.php';
        $store = new StateStore($this->database->connection());

        return $this->scope->run($accountId, fn () => $store->compareAndSwap($key, $value, $revision));
    }
}
