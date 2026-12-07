<?php
declare(strict_types=1);

require_once __DIR__ . '/runtime_config.php';

const LIFE_OS_TIMEZONE_KEY = 'edi_timezone_v1';
const LIFE_OS_CALENDAR_KEY = 'edi_calendar_v1';

function life_os_date_preference_valid(string $key, string $value): bool
{
    return match ($key) {
        LIFE_OS_TIMEZONE_KEY => $value === 'system' || life_os_timezone_valid($value),
        LIFE_OS_CALENDAR_KEY => in_array($value, ['gregorian', 'jalali'], true),
        default => true,
    };
}

/** Resolve per-account preferences after authentication. "system" follows the self-hosted default. */
function life_os_workspace_dates(StateStore $store): array
{
    $timezone = $store->raw(LIFE_OS_TIMEZONE_KEY);
    return [
        'timezone' => $timezone !== null && life_os_timezone_valid($timezone) ? $timezone : life_os_timezone(),
        'calendar' => $store->raw(LIFE_OS_CALENDAR_KEY) === 'jalali' ? 'jalali' : 'gregorian',
    ];
}

/** Share one immutable snapshot through legacy domain helpers, restoring it even on errors. */
function life_os_with_workspace_dates(StateStore $store, callable $action): mixed
{
    $previous = $GLOBALS['life_os_workspace_dates'] ?? null;
    $GLOBALS['life_os_workspace_dates'] = life_os_workspace_dates($store);
    try {
        return $action();
    } finally {
        if ($previous === null) unset($GLOBALS['life_os_workspace_dates']);
        else $GLOBALS['life_os_workspace_dates'] = $previous;
    }
}

function life_os_effective_dates(): array
{
    return $GLOBALS['life_os_workspace_dates'] ?? ['timezone' => life_os_timezone(), 'calendar' => 'gregorian'];
}
