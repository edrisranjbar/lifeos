#!/usr/bin/env bash
# Run only against a disposable localhost database service. Never pointed at production.
set -euo pipefail
mode=${1:-}
if [[ -z "$mode" && "${LIFEOS_TEST_BROWSER:-0}" == 1 ]]; then
    # The HTTP contract renames the owner and tests a lockout. Keep the browser
    # smoke test independent, with fresh credentials, throttle and records.
    bash "$0" --http-only
    bash "$0" --browser-only
    exit
fi
case "$mode" in ''|--http-only|--browser-only) ;; *) exit 2 ;; esac
repo="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$repo"
if [[ -e config.php || -L config.php ]]; then
    echo 'Refusing to overwrite config.php. Use a fresh checkout for this fixture.' >&2
    exit 1
fi
: "${LIFEOS_TEST_DB_PORT:=3308}"
: "${LIFEOS_TEST_DB_PASSWORD?Set the disposable MySQL root password, which may be empty only for a local fixture.}"
export LIFEOS_TEST_DB_PORT LIFEOS_TEST_DB_PASSWORD
export LIFEOS_TEST_DB_NAME="lifeos_laravel_test_$(php -r 'echo bin2hex(random_bytes(6));')"
server_pid=''
proxy_pid=''
cleanup() {
    if [[ -n "$server_pid" ]]; then kill "$server_pid" 2>/dev/null || true; fi
    if [[ -n "$proxy_pid" ]]; then kill "$proxy_pid" 2>/dev/null || true; fi
    wait "$server_pid" "$proxy_pid" 2>/dev/null || true
    php -r '
        $name = getenv("LIFEOS_TEST_DB_NAME");
        if (!preg_match("/^lifeos_laravel_test_[a-f0-9]{12}$/D", $name)) exit(1);
        $db = new PDO("mysql:host=127.0.0.1;port=".(int)getenv("LIFEOS_TEST_DB_PORT"), "root", getenv("LIFEOS_TEST_DB_PASSWORD"));
        $db->exec("DROP DATABASE IF EXISTS `".$name."`");
    ' || true
    rm -f -- config.php
}
export LIFEOS_TIMEZONE=America/New_York
export APP_ENV=testing APP_DEBUG=false APP_KEY="base64:$(php -r 'echo base64_encode(random_bytes(32));')" SESSION_DRIVER=file SESSION_COOKIE=lifeos_contract_test
(
    umask 077
    set -o noclobber
    cat >config.php <<'PHP'
<?php return [
    'db_host'=>'127.0.0.1', 'db_port'=>(int) getenv('LIFEOS_TEST_DB_PORT'),
    'db_name'=>getenv('LIFEOS_TEST_DB_NAME'), 'db_user'=>'root', 'db_password'=>getenv('LIFEOS_TEST_DB_PASSWORD'),
    'username'=>'migration-fixture', 'password'=>'fixture-password-only',
    'api_token'=>'fixture-only-token-at-least-thirty-two-bytes', 'api_user_id'=>1,
];
PHP
)
trap cleanup EXIT
mkdir -p laravel/bootstrap/cache laravel/storage/framework/{cache,sessions,views} laravel/storage/logs
php -S 127.0.0.1:39181 -t laravel/public laravel/tests/chat-contract-router.php >laravel/storage/logs/http-contract.log 2>&1 &
server_pid="$!"
for i in {1..50}; do
    if curl --noproxy '*' -fsS http://127.0.0.1:39181/login.php >/dev/null 2>&1; then break; fi
    if ! kill -0 "$server_pid"; then cat laravel/storage/logs/http-contract.log; exit 1; fi
    sleep .2
done
LIFEOS_TRUSTED_PROXIES=127.0.0.1 php -S 127.0.0.1:39183 -t laravel/public laravel/public/index.php >laravel/storage/logs/proxy-contract.log 2>&1 &
proxy_pid="$!"
for i in {1..50}; do
    if curl --noproxy '*' -fsS http://127.0.0.1:39183/login.php >/dev/null 2>&1; then break; fi
    if ! kill -0 "$proxy_pid"; then cat laravel/storage/logs/proxy-contract.log; exit 1; fi
    sleep .2
done
if [[ "$mode" == --browser-only ]]; then
    node frontend/e2e/workspace-laravel.mjs
    node frontend/e2e/kanban-laravel.mjs
else
    node laravel/tests/http-contract.mjs
    php laravel/tests/login_throttle_test.php
fi
