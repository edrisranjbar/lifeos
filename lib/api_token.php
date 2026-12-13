<?php

declare(strict_types=1);

function api_configured_token(array $config): string
{
    $environment = getenv('LIFEOS_API_TOKEN');
    return $environment !== false ? $environment : (string) ($config['api_token'] ?? '');
}

function api_token_valid(string $authorization, string $expected): bool
{
    // Fail closed when the token is unset or still the documented placeholder.
    if (strlen($expected) < 32 || $expected === 'replace-with-a-long-random-token') return false;
    return preg_match('/^Bearer ([^\s]+)$/iD', $authorization, $match) === 1 && hash_equals($expected, $match[1]);
}
