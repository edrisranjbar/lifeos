# LifeOS on Laravel PHP (test preview)

This is the alternative backend for testing the full HTTP migration in one branch. It boots Laravel 13 for all browser, REST API and MCP-facing HTTP routes. The existing frontend, domain operations, MySQL schema and attachment layout are shared. The current deployment files still run the original server. No production switch or SQL/data conversion is part of this preview.

## Run on a disposable MySQL or MariaDB database

Use PHP 8.3+ with PDO MySQL, cURL, mbstring and Composer. In a fresh checkout, configure root `config.php` as described in the main README, but point it at a throwaway database or a sanitized copy. Do not copy real integration keys, emails or personal notes into a preview. This backend reads the same root config and preserves existing database credentials, password hashes and domain behavior.

From the repository root:

    composer install --working-dir=laravel
    mkdir -p laravel/bootstrap/cache laravel/storage/framework/{cache,sessions,views} laravel/storage/logs
    cp laravel/.env.example laravel/.env
    php laravel/artisan key:generate
    php -S 127.0.0.1:8081 -t laravel/public laravel/public/index.php

Open http://127.0.0.1:8081 and sign in. The Laravel cookie has a separate name, so it will ask you to sign in again. Stop it by closing the local server. To roll back, run the original server, which is not changed by this PR. No production credentials, APP_KEY, data, or session files are committed.

## Architecture

- Routes allowlist the existing endpoints, including static workspaces through the guarded asset controller.
- Cookie sessions and operator bearer tokens use separate Laravel middleware. Login regenerates sessions; the credential fingerprint is rechecked each browser request. Browser mutations explicitly verify the same CSRF token the existing UI obtains through `state.php`. Login also requires CSRF.
- The Application layer owns user scope, sign-in, changing one's credentials, and state access. The infrastructure layer owns database connection, attachment paths and weather. Existing domain and storage invariants are reused instead of rewritten.
- This remains a PHP-FPM/Apache or short-lived CLI-server experiment. Do not run Octane or other persistent request workers while the original domain code uses a scoped process global and PDO singleton. A future deployment must explicitly configure secure cookies, a stable APP_KEY, and a trusted proxy policy; this local preview deliberately does not trust incoming forwarded-IP headers.

## Tests

With Node.js 22+ and a **dedicated disposable localhost MySQL** service:

    LIFEOS_TEST_DB_PORT=3308 LIFEOS_TEST_DB_PASSWORD=fixture-only-password bash laravel/tests/run-http-contract.sh

The runner refuses to override an existing root config, creates a randomly named fixture database, binds the app to localhost, then removes only its own fixture. The separate Laravel preview workflow runs the same command against a disposable MySQL service while the existing core tests remain independent. See the [pre-migration review](../docs/laravel-backend-review.md) for preserved contracts and residual release risks.
