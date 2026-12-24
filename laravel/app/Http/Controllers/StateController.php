<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

use ApiException;
use Illuminate\Http\Request;
use LifeOS\Application\WorkspaceState;
use LifeOS\Infrastructure\Database;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class StateController extends BrowserEndpoint
{
    private const KEYS = [
        'edi_focus_v1', 'daramd_periods_v1', 'daramd_active_period_v1', 'daramd_v1', 'daramd_budget_defaults_v1',
        'kanban_boards_v1', 'edi_goals_v1', 'edi_goals_drafts_v1', 'edi_notes_v1', 'edi_notepad_v1',
        'edi_todos_v1', 'edi_growth_v1', 'edi_currency_v1', 'edi_language_v1', 'edi_calendar_v1', 'edi_timezone_v1',
        'edi_os_theme', 'edifinance_theme', 'habittify_theme', 'edi_kanban_theme', 'edi_goals_theme', 'edi_notes_theme',
    ];

    public function __construct(Database $database, private WorkspaceState $state)
    {
        parent::__construct($database);
    }

    public function handle(Request $request): Response
    {
        require_once dirname(__DIR__, 4).'/lib/date_preferences.php';

        try {
            $accountId = (int) $request->attributes->get('lifeos.account')['id'];
            if ($request->isMethod('GET')) {
                return $this->reply($this->state->snapshot($accountId) + [
                    'csrf' => $request->session()->token(),
                    'user_id' => $accountId,
                    'default_timezone' => life_os_timezone(),
                ]);
            }
            if (! $request->isMethod('PUT')) {
                return $this->reply(['error' => 'Method not allowed'], 405, ['Allow' => 'GET, PUT']);
            }
            if (! $this->csrf($request)) {
                return $this->reply(['error' => 'Invalid request token'], 403);
            }

            $raw = $this->rawBody($request, 2_000_000);
            if (strlen($raw) > 2_000_000) {
                return $this->reply(['error' => 'Data too large'], 413);
            }
            $payload = json_decode($raw, true);
            $key = $payload['key'] ?? null;
            $value = $payload['value'] ?? null;
            if (! is_string($key) || (! in_array($key, self::KEYS, true) && ! preg_match('/^legacy_backup_[0-9a-f]{32}$/D', $key)) || ! is_string($value)) {
                return $this->reply(['error' => 'Invalid data'], 400);
            }
            if ($key === 'daramd_budget_defaults_v1') {
                require_once dirname(__DIR__, 4).'/lib/finance.php';
                if (!finance_budget_defaults_valid($value)) {
                    return $this->reply(['error' => 'Invalid budget defaults.'], 422);
                }
            }
            if (! life_os_date_preference_valid($key, $value)) {
                return $this->reply(['error' => 'Invalid date preference.'], 422);
            }
            if (! array_key_exists('revision', $payload)) {
                return $this->reply(['error' => 'Reload the app to use the current save protocol.'], 409);
            }
            $revision = $payload['revision'];
            if ($revision !== null && (! is_string($revision) || ! preg_match('/^[a-f0-9]{64}$/D', $revision))) {
                return $this->reply(['error' => 'Invalid revision'], 400);
            }

            return $this->reply(['ok' => true, 'revision' => $this->state->save($accountId, $key, $value, $revision)]);
        } catch (ApiException $error) {
            return $this->reply(['error' => $error->getMessage()], $error->status);
        } catch (Throwable $error) {
            error_log('LifeOS state: '.get_class($error));

            return $this->reply(['error' => 'Database unavailable. Check config.php and MySQL.'], 503);
        }
    }
}
