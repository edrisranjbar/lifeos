<?php

declare(strict_types=1);

namespace LifeOS\Application;

use RuntimeException;

final class LoginThrottled extends RuntimeException
{
    public function __construct(public readonly int $retryAfter)
    {
        parent::__construct('Too many sign-in attempts.');
    }
}
