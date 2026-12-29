<?php

// Copy this file to config.php, then replace every example value locally.
return [
    'db_host' => '127.0.0.1',
    'db_port' => 3306,
    'db_name' => 'your_database_name',
    'db_user' => 'your_database_user',
    'db_password' => 'your_database_password',
    // First-run sign-in only. Both may be removed once app_credentials is seeded.
    'username' => 'your_app_username',
    'password' => 'your_app_password',
    'api_token' => 'replace-with-a-long-random-token',
    // The operator API/MCP token can access only this active account's data.
    'api_user_id' => 1,
    // Migration v6 only: choose another already-active administrator if necessary.
    // Defaults to the original account (id=1); see docs/accounts.md.
    'account_owner_id' => 1,
    'api_allow_secret_notes' => false,
    // Optional: encrypts saved mail app passwords and AI keys. Empty = generated key file
    // kept beside the attachment files, outside the web root.
    'secret_key' => '',
    // Optional exact loopback model server base URL, e.g. http://localhost:11434/v1.
    // Otherwise user-specified outbound endpoints must resolve to public addresses.
    'local_ai_base_url' => '',
    'timezone' => 'Asia/Tehran',
    'weather_latitude' => 26.9492,
    'weather_longitude' => 56.2691,
    'weather_location' => 'Qeshm',
    // true only behind a TLS-terminating reverse proxy you control.
    'trust_proxy' => false,
    // Email note invitations stay disabled unless both values are configured and PHP mail is operational.
    // Use this site's trusted HTTPS origin (without a path or trailing slash) and an authorized sender.
    'note_share_base_url' => '',
    'note_share_from' => '',
];
