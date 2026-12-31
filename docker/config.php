<?php

// Docker configuration: every value comes from the container environment.
// The API token is read separately from LIFEOS_API_TOKEN by api_auth.php.
$env = static fn (string $name, string $default = ''): string => (string) (getenv($name) ?: $default);

return [
    'db_host' => $env('LIFEOS_DB_HOST', 'db'),
    'db_port' => (int) $env('LIFEOS_DB_PORT', '3306'),
    'db_name' => $env('LIFEOS_DB_NAME', 'lifeos'),
    'db_user' => $env('LIFEOS_DB_USER', 'lifeos'),
    'db_password' => $env('LIFEOS_DB_PASSWORD'),
    'username' => $env('LIFEOS_USERNAME'),
    'password' => $env('LIFEOS_PASSWORD'),
    'timezone' => $env('LIFEOS_TIMEZONE', 'Asia/Tehran'),
    'weather_latitude' => $env('LIFEOS_WEATHER_LATITUDE', '26.9492'),
    'weather_longitude' => $env('LIFEOS_WEATHER_LONGITUDE', '56.2691'),
    'weather_location' => $env('LIFEOS_WEATHER_LOCATION', 'Qeshm'),
    'api_user_id' => $env('LIFEOS_API_USER_ID', '1'),
    'account_owner_id' => $env('LIFEOS_ACCOUNT_OWNER_ID', '1'),
    'note_share_base_url' => $env('LIFEOS_NOTE_SHARE_BASE_URL'),
    'note_share_from' => $env('LIFEOS_NOTE_SHARE_FROM'),
    'api_allow_secret_notes' => $env('LIFEOS_API_ALLOW_SECRET_NOTES') === 'true',
];
