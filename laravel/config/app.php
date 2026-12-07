<?php

declare(strict_types=1);

require_once dirname(__DIR__).'/app/Infrastructure/SessionKey.php';

return [
    'name' => env('APP_NAME', 'LifeOS'),
    'env' => env('APP_ENV', 'production'),
    'debug' => false,
    'key' => \LifeOS\Infrastructure\SessionKey::resolve(env('APP_KEY')),
];
