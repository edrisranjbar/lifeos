<?php

declare(strict_types=1);

require_once __DIR__ . '/api_response.php';
require_once __DIR__ . '/user_context.php';
require_once __DIR__ . '/secret_box.php';
require_once __DIR__ . '/ai_client.php';

/** Binds the encrypted key to this feature and account; separate from the email summary key. */
function ai_settings_secret_context(): string
{
    return 'lifeos-ai-settings|' . life_os_user_id() . '|key';
}

function ai_settings_row(PDO $db): ?array
{
    $query = $db->prepare('SELECT provider, model, base_url, secret FROM ai_settings WHERE user_id = ?');
    $query->execute([life_os_user_id()]);
    return $query->fetch(PDO::FETCH_ASSOC) ?: null;
}

/** The key stays on the server: the browser only learns whether one is saved. */
function ai_settings_view(PDO $db): array
{
    $row = ai_settings_row($db);
    $providers = [];
    foreach (AI_PROVIDERS as $id => $name) $providers[] = ['id' => $id, 'name' => $name];
    return [
        'provider' => $row['provider'] ?? '',
        'model' => $row['model'] ?? '',
        'baseUrl' => $row['base_url'] ?? '',
        'hasKey' => !empty($row['secret']),
        'providers' => $providers,
    ];
}

/** @return array{provider:string, model:string, key:string, baseUrl:string}|null */
function ai_settings_load(PDO $db): ?array
{
    $row = ai_settings_row($db);
    if ($row === null) return null;
    return ['provider' => $row['provider'], 'model' => $row['model'], 'key' => ai_settings_key($row), 'baseUrl' => $row['base_url']];
}

function ai_settings_key(array $row): string
{
    if (empty($row['secret'])) return '';
    $key = secret_box_open((string) $row['secret'], ai_settings_secret_context());
    if ($key === null) throw new ApiException(409, 'ai_secret_unreadable', 'The saved AI key can no longer be read. Enter it again in Settings.');
    return $key;
}

/**
 * Validates where a request would go. A blank key means "use the saved one", but only
 * for the provider and address it was saved with, so a key never reaches another server.
 *
 * @return array{provider:string, key:string, baseUrl:string}
 */
function ai_settings_connection(PDO $db, array $body): array
{
    $provider = api_enum($body['provider'] ?? null, 'provider', array_keys(AI_PROVIDERS));
    $key = api_text($body['key'] ?? '', 'key', 2048);
    if ($key !== '' && !preg_match('/^[!-~]+$/D', $key)) throw new ApiException(422, 'invalid_key', 'The API key is not valid.');
    $base = '';
    if ($provider === 'openai_compatible') {
        try { $base = ai_base_url(api_text($body['baseUrl'] ?? '', 'baseUrl', 255, true)); }
        catch (AiException $error) { throw new ApiException(422, 'invalid_url', $error->getMessage()); }
    }
    if ($key === '') {
        $saved = ai_settings_row($db);
        // Take the key from the row just checked: a second read could return another tab's newer key.
        if ($saved !== null && $saved['provider'] === $provider && $saved['base_url'] === $base) $key = ai_settings_key($saved);
    }
    // Only a model server on this machine may run without a key; ai_client.php restricts which one.
    $local = in_array(strtolower((string) parse_url($base, PHP_URL_HOST)), ['localhost', '127.0.0.1', '[::1]'], true);
    if ($key === '' && !$local) throw new ApiException(422, 'invalid_key', 'Enter an API key.');
    return ['provider' => $provider, 'key' => $key, 'baseUrl' => $base];
}

function ai_settings_save(PDO $db, array $body): void
{
    $config = ai_settings_connection($db, $body);
    try { $model = ai_model_id(api_text($body['model'] ?? '', 'model', 200)); }
    catch (AiException $error) { throw new ApiException(422, 'invalid_model', $error->getMessage()); }
    $secret = $config['key'] === '' ? null : secret_box_seal($config['key'], ai_settings_secret_context());
    // One statement replaces the whole row, so a key is always stored with its own destination.
    $db->prepare('REPLACE INTO ai_settings (user_id, provider, model, base_url, secret) VALUES (?, ?, ?, ?, ?)')
        ->execute([life_os_user_id(), $config['provider'], $model, $config['baseUrl'], $secret]);
}

function ai_settings_clear(PDO $db): void
{
    $db->prepare('DELETE FROM ai_settings WHERE user_id = ?')->execute([life_os_user_id()]);
}
