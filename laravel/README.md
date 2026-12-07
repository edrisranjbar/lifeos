# LifeOS on Laravel

Laravel 13 serves all browser and REST routes, including the HTTP endpoints used by MCP. Existing MySQL tables, account/password records, the frontend, attachment files and mail encryption keys are reused. The legacy transport is retained for migration validation; it is not the shipped entry point.

## Run locally

Use PHP 8.3+ with PDO MySQL, cURL, fileinfo and mbstring, and Composer. Configure root `config.php` with a disposable MySQL or MariaDB database for testing.

    composer install --working-dir=laravel
    mkdir -p laravel/bootstrap/cache laravel/storage/framework/{cache,sessions,views} laravel/storage/logs
    php -S 127.0.0.1:8081 -t laravel/public laravel/public/index.php

The browser cookie is separate from the legacy session. Sign in with your existing credentials after upgrading. The app generates a cookie encryption key in private storage unless `APP_KEY` is set. Do not copy real integration keys, emails or personal notes into a preview.

## Architecture

- Explicit routes retain the old URL contract, with account-scoped assets and separate browser and bearer authentication.
- Laravel sessions regenerate at login; the browser state/CSRF contract and database credential fingerprint checks remain active.
- Controllers and application services share framework-independent domain operations and their database invariants. Regular PHP request isolation is required; do not run Octane or other persistent request workers.
- Configure TLS and trusted proxies as described in the [deployment guide](../docs/deployment.md).

## Tests

With Node.js 22+ and a **dedicated disposable localhost MySQL** service:

    LIFEOS_TEST_DB_PORT=3308 LIFEOS_TEST_DB_PASSWORD=fixture-only-password bash laravel/tests/run-http-contract.sh

The runner refuses to override an existing root config, creates a randomly named fixture database, binds the app to localhost, then removes only its own database. The Docker suite upgrades from the previous published image using the same MySQL and attachment volumes. See the [migration review](../docs/laravel-backend-review.md).
