<?php

declare(strict_types=1);

// Saved chat and Finance AI settings against in-memory SQLite; no config.php, network or real key is used.
putenv('LIFEOS_SECRET_KEY=ai-settings-test-only-key');
require_once dirname(__DIR__) . '/lib/ai_settings.php';

$db = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
$db->exec("CREATE TABLE ai_settings (user_id INTEGER PRIMARY KEY, provider TEXT NOT NULL, model TEXT NOT NULL, base_url TEXT NOT NULL DEFAULT '', secret TEXT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
$checks = 0;
function check(bool $condition, string $label): void { global $checks; if (!$condition) throw new RuntimeException('FAIL: ' . $label); $checks++; }
function fails(callable $action, int $status, string $label): void {
    try { $action(); } catch (ApiException $error) {
        check($error->status === $status, $label . ' (got ' . $error->status . ': ' . $error->getMessage() . ')');
        return;
    }
    throw new RuntimeException('FAIL: expected error: ' . $label);
}
function as_user(int $id): void { $GLOBALS['life_os_request_user_id'] = $id; }
$row = static fn (int $user) => $db->query('SELECT * FROM ai_settings WHERE user_id = ' . $user)->fetch() ?: null;

as_user(1);
check(ai_settings_load($db) === null, 'A new account has no AI configuration');
$view = ai_settings_view($db);
check($view['provider'] === '' && $view['model'] === '' && $view['hasKey'] === false, 'The empty view is explicit');
check(array_column($view['providers'], 'id') === ['anthropic', 'openai', 'gemini', 'openai_compatible'], 'All four providers are offered');

// Saving, encryption at rest and what the browser may see.
ai_settings_save($db, ['provider' => 'anthropic', 'model' => 'claude-test', 'key' => 'sk-owner-secret']);
check(ai_settings_load($db) === ['provider' => 'anthropic', 'model' => 'claude-test', 'key' => 'sk-owner-secret', 'baseUrl' => ''], 'Saved settings load for a provider call');
check(str_starts_with($row(1)['secret'], 'v1:') && !str_contains(json_encode($row(1)), 'sk-owner-secret'), 'The key is encrypted at rest');
$view = ai_settings_view($db);
check($view['hasKey'] === true && !str_contains(json_encode($view), 'sk-owner') && !str_contains(json_encode($view), $row(1)['secret']), 'The view returns neither the key nor its ciphertext');

// A blank key keeps the saved one only for the same destination.
ai_settings_save($db, ['provider' => 'anthropic', 'model' => 'claude-other', 'key' => '']);
check(ai_settings_load($db)['key'] === 'sk-owner-secret' && ai_settings_load($db)['model'] === 'claude-other', 'Changing only the model keeps the key');
fails(fn () => ai_settings_save($db, ['provider' => 'openai', 'model' => 'gpt-test', 'key' => '']), 422, 'Changing provider requires a new key');
check(ai_settings_load($db)['provider'] === 'anthropic', 'A rejected change leaves the saved settings alone');
ai_settings_save($db, ['provider' => 'openai_compatible', 'model' => 'm', 'key' => 'compat-key', 'baseUrl' => 'https://one.example.org/v1/']);
check(ai_settings_load($db)['baseUrl'] === 'https://one.example.org/v1', 'The address is normalized');
ai_settings_save($db, ['provider' => 'openai_compatible', 'model' => 'm2', 'key' => '', 'baseUrl' => 'https://one.example.org/v1']);
check(ai_settings_load($db)['key'] === 'compat-key', 'The same address keeps the key');
fails(fn () => ai_settings_save($db, ['provider' => 'openai_compatible', 'model' => 'm', 'key' => '', 'baseUrl' => 'https://two.example.org/v1']), 422, 'Changing address requires a new key');
fails(fn () => ai_settings_connection($db, ['provider' => 'openai_compatible', 'key' => '', 'baseUrl' => 'https://two.example.org/v1']), 422, 'Listing models never sends the saved key to another address');
check(ai_settings_connection($db, ['provider' => 'openai_compatible', 'key' => '', 'baseUrl' => 'https://one.example.org/v1'])['key'] === 'compat-key', 'Listing models can reuse the saved key for its own address');

// Validation.
fails(fn () => ai_settings_save($db, ['provider' => 'unknown', 'model' => 'm', 'key' => 'k']), 422, 'Unknown provider');
fails(fn () => ai_settings_save($db, ['provider' => 'openai', 'model' => 'bad model', 'key' => 'k']), 422, 'Invalid model');
fails(fn () => ai_settings_save($db, ['provider' => 'openai', 'model' => 'm', 'key' => "k\r\nX-Injected: 1"]), 422, 'Header injection in the key');
fails(fn () => ai_settings_save($db, ['provider' => 'openai', 'model' => 'm', 'key' => ['k']]), 422, 'Non-text key');
foreach (['http://example.org/v1', 'https://user:pass@example.org/v1', 'https://2130706433/v1', 'https://localdomain/v1', ''] as $address) {
    fails(fn () => ai_settings_save($db, ['provider' => 'openai_compatible', 'model' => 'm', 'key' => 'k', 'baseUrl' => $address]), 422, 'Rejected address: ' . $address);
}
ai_settings_save($db, ['provider' => 'openai', 'model' => 'gpt-test', 'key' => 'sk-second', 'baseUrl' => 'https://ignored.example.org']);
check(ai_settings_load($db)['baseUrl'] === '', 'Built-in providers never keep a custom address');
ai_settings_save($db, ['provider' => 'openai_compatible', 'model' => 'local', 'key' => '', 'baseUrl' => 'http://localhost:11434/v1']);
check(ai_settings_load($db)['key'] === '' && ai_settings_view($db)['hasKey'] === false, 'A local model server needs no key and does not inherit one');

// Accounts are isolated, including when ciphertext is copied between rows.
ai_settings_save($db, ['provider' => 'anthropic', 'model' => 'claude-test', 'key' => 'sk-owner-secret']);
as_user(2);
check(ai_settings_load($db) === null && ai_settings_view($db)['hasKey'] === false, 'Another account sees nothing');
fails(fn () => ai_settings_save($db, ['provider' => 'anthropic', 'model' => 'claude-test', 'key' => '']), 422, 'Another account cannot reuse the saved key');
$db->exec("INSERT INTO ai_settings (user_id, provider, model, secret) SELECT 2, provider, model, secret FROM ai_settings WHERE user_id = 1");
fails(fn () => ai_settings_load($db), 409, 'Copied ciphertext cannot be opened by another account');
fails(fn () => ai_settings_save($db, ['provider' => 'anthropic', 'model' => 'claude-test', 'key' => '']), 409, 'An unreadable key must be entered again');
ai_settings_save($db, ['provider' => 'gemini', 'model' => 'gemini-test', 'key' => 'member-key']);
ai_settings_clear($db);
check($row(2) === null && ai_settings_load($db) === null, 'Clear deletes the row');
as_user(1);
check(ai_settings_load($db)['key'] === 'sk-owner-secret', 'Clearing one account leaves the other');

echo "ai settings checks passed: $checks\n";
