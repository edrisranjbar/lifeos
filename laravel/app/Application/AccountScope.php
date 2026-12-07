<?php

declare(strict_types=1);

namespace LifeOS\Application;

use InvalidArgumentException;

final class AccountScope
{
    public function run(int $id, callable $operation): mixed
    {
        if ($id < 1) {
            throw new InvalidArgumentException('An active account is required.');
        }

        // Compatibility with existing framework-independent domain operations.
        $previous = $GLOBALS['life_os_request_user_id'] ?? null;
        $GLOBALS['life_os_request_user_id'] = $id;
        try {
            return $operation();
        } finally {
            if ($previous === null) {
                unset($GLOBALS['life_os_request_user_id']);
            } else {
                $GLOBALS['life_os_request_user_id'] = $previous;
            }
        }
    }
}
