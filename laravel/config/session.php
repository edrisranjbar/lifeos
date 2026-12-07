<?php

declare(strict_types=1);

return [
    'driver' => env('SESSION_DRIVER', 'file'),
    'cookie' => env('SESSION_COOKIE', 'lifeos_session'),
    'http_only' => true,
    'same_site' => 'lax',
];
