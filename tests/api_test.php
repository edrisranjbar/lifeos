<?php

declare(strict_types=1);

require_once dirname(__DIR__) . '/lib/api_token.php';
require_once dirname(__DIR__) . '/lib/api_router.php';

// No config.php is loaded. By default this suite uses an in-memory SQLite fixture.
$db = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
$db->exec('CREATE TABLE app_state (user_id INTEGER NOT NULL DEFAULT 1, state_key TEXT NOT NULL, state_value TEXT NOT NULL, PRIMARY KEY (user_id, state_key))');
$db->exec('CREATE TABLE habits (id INTEGER PRIMARY KEY, name TEXT, category TEXT, color TEXT, icon TEXT, created_at TEXT, archived INTEGER DEFAULT 0, user_id INTEGER NOT NULL DEFAULT 1)');
$db->exec('CREATE TABLE habit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, habit_id INTEGER, log_date TEXT, done INTEGER, created_at TEXT, user_id INTEGER NOT NULL DEFAULT 1, UNIQUE(habit_id, log_date))');
$db->exec("INSERT INTO habits (id, name, category, color, icon, created_at, archived) VALUES (1, 'Reading', 'Learning', '#fff', '✓', '2026-01-01', 0), (2, 'Archived', '', '', '', '', 1)");
$store = new StateStore($db);
$checks = 0;
function check(bool $condition, string $label): void { global $checks; if (!$condition) throw new RuntimeException('FAIL: ' . $label); $checks++; }
function fails(callable $action, int $status, string $label): void {
    try { $action(); } catch (ApiException $error) { check($error->status === $status, $label); return; }
    throw new RuntimeException('FAIL: expected error: ' . $label);
}
function request(string $method, string $path, array $body = [], array $query = [], array $config = []): mixed {
    global $db; return api_dispatch($db, $method, $path, $body, $query, $config)[0];
}
function seed(string $key, array $data): void { global $store; $store->mutate([$key => []], function (array &$docs) use ($key, $data) { $docs[$key] = $data; }); }

$token = str_repeat('a', 64);
check(!api_token_valid('', $token), 'missing token');
check(!api_token_valid('Bearer wrong', $token), 'wrong token');
check(api_token_valid('Bearer ' . $token, $token), 'valid token');
check(!api_token_valid('Bearer replace-with-a-long-random-token', 'replace-with-a-long-random-token'), 'placeholder disabled');
putenv('LIFEOS_API_TOKEN=' . str_repeat('b', 64));
check(api_configured_token(['api_token' => $token]) === str_repeat('b', 64), 'environment takes precedence');
putenv('LIFEOS_API_TOKEN');
check(api_configured_token(['api_token' => $token]) === $token, 'config fallback');
fails(fn () => api_decode_body('{oops'), 400, 'malformed payload');
fails(fn () => api_decode_body('[]'), 400, 'array body rejected');
fails(fn () => api_decode_body(str_repeat('a', 1000001)), 413, 'body size bounded');
check(api_decode_body('{"title":"hello"}')['title'] === 'hello', 'valid body');
seed('fixture', ['number' => 1, 'unknown' => ['preserve' => true]]);
check($store->get('fixture', [])['number'] === 1, 'valid stored JSON');
$store->mutate(['fixture' => []], function (array &$docs) { $docs['fixture']['number']++; });
check($store->get('fixture', [])['number'] === 2, 'atomic mutation');
$db->exec('INSERT INTO app_state (state_key, state_value) VALUES (\'object_fixture\', \'{"count":0,"unknown":{},"numeric":{"0":"zero"}}\')');
$store->mutate(['object_fixture' => []], function (array &$docs) { $docs['object_fixture']['count']++; });
$object = json_decode($store->raw('object_fixture'));
check($object->unknown instanceof stdClass && $object->numeric instanceof stdClass, 'unknown JSON object containers preserved');
$store->mutate(['unused_document' => ['items' => []]], function (array &$docs) {});
check($store->raw('unused_document') === null, 'unchanged absent document is not invented');
try { $store->mutate(['fixture' => []], function (array &$docs) { $docs['fixture']['number'] = 999; throw new RuntimeException('rollback'); }); } catch (RuntimeException) {}
check($store->get('fixture', [])['number'] === 2, 'rollback preserves document');
$revision = hash('sha256', $store->raw('fixture'));
$store->compareAndSwap('fixture', '{"number":3}', $revision);
fails(fn () => $store->compareAndSwap('fixture', '{"number":4}', $revision), 409, 'stale whole-document save blocked');
$store->compareAndSwap('new', '{}', null);
fails(fn () => $store->compareAndSwap('new', '{}', null), 409, 'missing-row race blocked');

// Browser saves use compareAndSwap; malformed writes must neither overwrite valid data nor create placeholders.
$invalidStateFixtures = [
    'edi_focus_v1' => ['{"history":[],"lengths":{}}', '{"history":{}}'],
    'daramd_periods_v1' => ['{"Legacy period":{"incomes":[],"expenses":[],"categories":[]}}', '{"Legacy period":false}'],
    'daramd_v1' => ['{"incomes":[],"expenses":[],"categories":[]}', '{"expenses":{}}'],
    'kanban_boards_v1' => ['{"boards":[],"unknown":{}}', '{"boards":[{"columns":[{"cards":false}]}]}'],
    'edi_goals_v1' => ['{"goals":[]}', '{"goals":"invalid"}'],
    'edi_goals_drafts_v1' => ['{"new":{"title":"draft"}}', '{"new":42}'],
    'edi_notes_v1' => ['{"notes":[],"connections":[],"notepad":"legacy text"}', '{"notes":{"bad":{}}}'],
    'edi_todos_v1' => ['{"tasks":[],"lists":[]}', '{"tasks":[null]}'],
    'edi_growth_v1' => ['{"version":1,"plans":[],"reviews":[]}', '{"version":1,"plans":{},"reviews":[]}'],
    'legacy_backup_0123456789abcdef0123456789abcdef' => ['{"key":"edi_goals_v1","value":"{damaged","importedAt":"2026-01-01T00:00:00Z"}', '{"value":false}'],
];
foreach ($invalidStateFixtures as $key => [$valid, $invalidShape]) {
    fails(fn () => $store->compareAndSwap($key, '{broken', null), 422, 'malformed new state rejected: ' . $key);
    check($store->raw($key) === null, 'invalid new state leaves no row: ' . $key);
    $stateRevision = $store->compareAndSwap($key, $valid, null);
    foreach (['{broken', 'null', 'true', '"text"', '[1]', $invalidShape] as $invalid) {
        fails(fn () => $store->compareAndSwap($key, $invalid, $stateRevision), 422, 'invalid replacement rejected: ' . $key);
        check($store->raw($key) === $valid, 'invalid replacement preserves exact data and revision: ' . $key);
    }
    $numericRecord = match ($key) {
        'edi_goals_v1' => '{"goals":[{"0":"invalid"}]}',
        'daramd_periods_v1' => '{"Legacy period":{"0":"invalid"}}',
        'kanban_boards_v1' => '{"boards":[{"columns":[{"cards":[{"0":"invalid"}]}]}]}',
        'edi_notes_v1' => '{"notes":[{"0":"invalid"}]}',
        default => null,
    };
    if ($numericRecord !== null) {
        fails(fn () => $store->compareAndSwap($key, $numericRecord, $stateRevision), 422, 'numeric-list object rejected: ' . $key);
        check($store->raw($key) === $valid, 'numeric-list object preserves valid prior data: ' . $key);
    }
    fails(fn () => $store->compareAndSwap($key, $valid, null), 409, 'stale valid write rejected: ' . $key);
    check($store->compareAndSwap($key, $valid, $stateRevision) === $stateRevision, 'prior revision still usable: ' . $key);
    $db->prepare('DELETE FROM app_state WHERE user_id = 1 AND state_key = ?')->execute([$key]);
}
// Check malformed Notepad before snapshot capture, and accept a legacy finance empty-map representation.
fails(fn () => $store->compareAndSwap('edi_notepad_v1', '{"notes":{}}', null), 422, 'notepad requires an actual list');
check($store->raw('edi_notepad_v1') === null, 'invalid notepad does not create row');
$store->compareAndSwap('daramd_periods_v1', '[]', null);
check($store->get('daramd_periods_v1', []) === [], 'legacy empty period map accepted');
$db->exec("DELETE FROM app_state WHERE state_key = 'daramd_periods_v1'");

fails(fn () => request('POST', 'goals', ['title' => '']), 422, 'goal title required');
fails(fn () => request('POST', 'goals', ['title' => 'A', 'deadline' => '2026-02-30']), 422, 'invalid date');
fails(fn () => request('POST', 'goals', ['title' => 'A', 'priority' => 'urgent']), 422, 'priority validation');
$goal = request('POST', 'goals', ['title' => 'Studio', 'deadline' => '2027-01-07', 'measures' => [['metric' => 'Score', 'target' => 8, 'unit' => '/10', 'current' => 0]], 'tasks' => [['title' => 'Repair walls']]]);
check(strlen($goal['id']) === 36 && strlen($goal['tasks'][0]['id']) === 36, 'goal and nested UUIDs generated');
check($goal['metric'] === 'Score' && $goal['target'] === 8, 'legacy measure mirror');
check(count(request('GET', 'goals')) === 1, 'goals list');
$goalId = $goal['id'];
$store->mutate([GOALS_KEY => []], function (array &$docs) { $docs[GOALS_KEY]['unknown'] = true; $docs[GOALS_KEY]['goals'][0]['unknown'] = 'keep'; $docs[GOALS_KEY]['goals'][0]['tasks'][0]['unknown'] = 42; });
$updated = request('PATCH', 'goals/' . $goalId, ['title' => 'Home studio']);
check($updated['unknown'] === 'keep' && $updated['tasks'][0]['unknown'] === 42, 'goal patch preserves unknown fields');
check($store->get(GOALS_KEY, [])['unknown'] === true, 'document metadata preserved');
request('PATCH', 'goals/' . $goalId, ['tasks' => [['id' => $goal['tasks'][0]['id'], 'title' => 'Repair walls now']]]);
check(request('GET', 'goals/' . $goalId)['tasks'][0]['unknown'] === 42, 'nested patch preserves unknown fields');
$task = request('POST', 'tasks', ['source' => 'goal', 'goal_id' => $goalId, 'title' => 'Buy panels']);
check($task['due_date'] === '2027-01-07', 'goal task inherits deadline');
check(request('POST', 'tasks/' . $task['id'] . '/complete')['done'], 'goal task completion');
check(request('PATCH', 'tasks/' . $task['id'], ['done' => false, 'priority' => 'high'])['priority'] === 'high', 'task update');
seed(KANBAN_KEY, ['activeBoardId' => 'board', 'unknown' => 42, 'boards' => [['id' => 'board', 'columns' => [['id' => 'todo', 'name' => 'To Do', 'cards' => []], ['id' => 'done', 'name' => ' Completed ', 'cards' => []]]], ['id' => 'no-done', 'columns' => [['id' => 'open', 'name' => 'Open', 'cards' => []]]]]]);
$card = request('POST', 'tasks', ['source' => 'kanban', 'board_id' => 'board', 'column_id' => 'todo', 'title' => 'Deploy API', 'description' => 'Details', 'due_date' => api_today()]);
$completed = request('POST', 'tasks/' . $card['id'] . '/complete');
check($completed['done'] && $completed['column_id'] === 'done', 'kanban move to complete column');
check($store->get(KANBAN_KEY, [])['boards'][0]['columns'][1]['cards'][0]['completed'] === true, 'card UI completion flag synchronized');
check(request('POST', 'tasks/' . $card['id'] . '/complete')['done'], 'kanban completion idempotent');
check(!request('PATCH', 'tasks/' . $card['id'], ['done' => false, 'column_id' => 'todo'])['done'], 'kanban reopen explicit column');
$noDone = request('POST', 'tasks', ['source' => 'kanban', 'board_id' => 'no-done', 'column_id' => 'open', 'title' => 'Wait']);
fails(fn () => request('POST', 'tasks/' . $noDone['id'] . '/complete'), 409, 'no done column conflict');
check(count(request('GET', 'tasks', [], ['source' => 'kanban'])) === 2, 'task source filtering');
$job = request('POST', 'tasks', ['source' => 'kanban', 'board_id' => 'board', 'column_id' => 'todo', 'title' => 'Backend Engineer', 'custom_fields' => [['name' => 'Job ID', 'value' => 'linkedin:4457645660'], ['name' => 'Company', 'value' => 'ERGO NEXT Insurance']]]);
check(count($job['custom_fields']) === 2 && $job['custom_fields'][0]['value'] === 'linkedin:4457645660', 'kanban custom fields created');
check(preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/D', $job['custom_fields'][0]['id']) === 1, 'custom field id generated');
$jobSearch = request('GET', 'tasks', [], ['source' => 'kanban', 'q' => 'LINKEDIN:4457645660']);
check(count($jobSearch) === 1 && $jobSearch[0]['id'] === $job['id'], 'task search matches custom field');
check(request('GET', 'tasks', [], ['q' => 'Job ID']) === [], 'field names are not searchable');
check(request('GET', 'tasks', [], ['q' => 'linkedin:4457645660 Company']) === [], 'search does not cross field boundaries');
fails(fn () => request('PATCH', 'tasks/' . $job['id'], ['title' => 'Unchanged'], ['q' => 'Backend']), 422, 'search filter cannot modify task selection');
fails(fn () => request('GET', 'tasks', [], ['q' => str_repeat('a', 501)]), 422, 'task search length bounded');
$unicodeField = str_repeat('🚀', 60);
check(tasks_custom_fields([['name' => $unicodeField]])[0]['name'] === $unicodeField, 'Unicode field names allow 60 code points');
$job = request('PATCH', 'tasks/' . $job['id'], ['custom_fields' => [['name' => 'Job ID', 'value' => 'linkedin:999']]]);
check(count($job['custom_fields']) === 1 && $job['custom_fields'][0]['value'] === 'linkedin:999', 'kanban custom fields replaced');
$job = request('PATCH', 'tasks/' . $job['id'], ['column_id' => 'done']);
check($job['custom_fields'][0]['value'] === 'linkedin:999', 'custom fields survive a column move');
fails(fn () => request('POST', 'tasks', ['source' => 'goal', 'goal_id' => $goalId, 'title' => 'No fields', 'custom_fields' => [['name' => 'Job ID', 'value' => 'x']]]), 422, 'goal tasks reject custom fields');
fails(fn () => request('POST', 'tasks', ['source' => 'kanban', 'board_id' => 'board', 'column_id' => 'todo', 'title' => 'Bad', 'custom_fields' => [['value' => 'missing name']]]), 422, 'custom field name required');
fails(fn () => request('POST', 'tasks', ['source' => 'kanban', 'board_id' => 'board', 'column_id' => 'todo', 'title' => 'Bad', 'custom_fields' => [['id' => 'dup', 'name' => 'A', 'value' => '1'], ['id' => 'dup', 'name' => 'B', 'value' => '2']]]), 422, 'custom field ids unique');
check(request('GET', 'tasks', [], ['source' => 'goal'])[0]['custom_fields'] === [], 'goal tasks expose empty custom fields');
check(count(request('GET', 'habits')) === 1, 'archived habits excluded');
request('POST', 'habits/1/complete'); request('POST', 'habits/1/complete');
check((int) $db->query('SELECT COUNT(*) FROM habit_logs')->fetchColumn() === 1, 'habit completion idempotent');
check(request('GET', 'habits/today')['habits'][0]['done'], 'today habit completed');
request('DELETE', 'habits/1/complete'); request('DELETE', 'habits/1/complete');
check(!request('GET', 'habits/today')['habits'][0]['done'], 'habit uncomplete idempotent');
fails(fn () => request('POST', 'habits/2/complete'), 404, 'archived completion rejected');
// The browser and API/MCP share currency-aware defaults for new ledgers.
$initialUser = $GLOBALS['life_os_request_user_id'] ?? null;
$GLOBALS['life_os_request_user_id'] = 97;
$store->compareAndSwap('edi_currency_v1', 'GBP', null);
$gbp = request('GET', 'finance');
check($gbp['budget_total'] === 0 && $gbp['categories'][0]['target'] === 0 && $gbp['categories'][0]['unlimited'] === true, 'fresh GBP ledger has neutral category targets');
request('POST', 'finance/expenses', ['category_id'=>'food','amount'=>12,'description'=>'Fixture']);
check($store->get(FINANCE_KEY,[])['Current']['budgetCurrency'] === 'GBP', 'API initializes GBP ledger with currency tag');
$historical = $store->raw(FINANCE_KEY);
$store->compareAndSwap('edi_currency_v1', 'IRT', hash('sha256','GBP'));
check($store->raw(FINANCE_KEY) === $historical && request('GET','finance')['expense_total'] === 12, 'currency change does not convert or overwrite existing records');
$GLOBALS['life_os_request_user_id'] = 98;
$store->compareAndSwap('edi_currency_v1', 'EUR', null);
$template = '{"EUR":[{"id":"food","label":"Food","target":300}]}';
check(finance_budget_defaults_valid($template), 'valid per-currency budget template accepted');
foreach (['[]','{"0":[{"id":"food","label":"Food","target":30}]}','{"EUR":[{"id":"food","label":"Food","target":-1}]}','{"EUR":[{"id":"food","label":"Food","target":30},{"id":"food","label":"Duplicate","target":40}]}','{"EUR":[{"id":"food","label":"Food","target":30,"expenses":[1]}]}'] as $invalid) {
    check(!finance_budget_defaults_valid($invalid), 'invalid budget template rejected');
}
$store->compareAndSwap(FINANCE_BUDGET_DEFAULTS_KEY, $template, null);
check(request('GET','finance')['budget_total'] === 300, 'fresh EUR API uses account template');
request('POST','finance/incomes',['name'=>'Fixture','amount'=>70]);
check($store->get(FINANCE_KEY,[])['Current']['categories'][0]['target'] === 300, 'API write persists configured default');
$GLOBALS['life_os_request_user_id'] = 97;
check($store->raw(FINANCE_BUDGET_DEFAULTS_KEY) === null, 'budget templates isolated between accounts');
if ($initialUser === null) unset($GLOBALS['life_os_request_user_id']); else $GLOBALS['life_os_request_user_id'] = $initialUser;

seed(FINANCE_KEY, ['Oct 2026' => ['incomes' => [], 'expenses' => [], 'categories' => [['id' => 'food', 'label' => 'Food', 'target' => 1000]], 'unknown' => 'keep']]);
$expense = request('POST', 'finance/expenses', ['category_id' => 'food', 'amount' => 450, 'description' => 'Dinner', 'date' => '2026-10-07']);
check($expense['date'] === 'Oct 7' && $expense['dateISO'] === '2026-10-07' && $expense['desc'] === 'Dinner' && $expense['categoryId'] === 'food', 'expense UI shape');
request('POST', 'finance/incomes', ['name' => 'Air Shoes', 'amount' => 1000, 'date' => '2026-10-05']);
$income = request('POST', 'finance/incomes', ['name' => 'Air Shoes', 'amount' => 2000, 'date' => '2026-10-06']);
check($income['dateISO'] === '2026-10-06' && $income['date'] === 'Oct 6', 'income date saved');
check(count(request('GET', 'finance/incomes')) === 1, 'income same generated id updates');
fails(fn () => request('POST', 'finance/incomes', ['name' => 'Air Shoes', 'amount' => 2000, 'date' => 'tomorrow']), 422, 'invalid income date');
$summary = request('GET', 'finance');
check($summary['balance'] === 1550 && $summary['budget_remaining'] === 550, 'finance totals');
check($store->get(FINANCE_KEY, [])['Oct 2026']['unknown'] === 'keep', 'finance metadata preserved');
check($store->get(FINANCE_LEGACY_KEY, [])['expenses'][0]['id'] === $expense['id'], 'active legacy state synchronized');
fails(fn () => request('POST', 'finance/expenses', ['category_id' => 'missing', 'amount' => 1]), 422, 'unknown category');
fails(fn () => request('POST', 'finance/expenses', ['category_id' => 'food', 'amount' => 0]), 422, 'positive amount');
fails(fn () => request('GET', 'finance', [], ['period' => 'missing']), 404, 'missing period');
$note = request('POST', 'notes', ['title' => 'Studio Ideas', 'body' => 'Acoustic panels', 'color' => 'blue']);
check($note['w'] === 220 && $note['fontSize'] === 14 && !$note['secret'], 'note frontend defaults');
$hidden = request('POST', 'notes', ['title' => 'Secret', 'body' => 'private', 'secret' => true]);
check(!isset($hidden['body']), 'secret creation response redacted');
check(count(request('GET', 'notes')) === 1, 'secret notes excluded');
fails(fn () => request('GET', 'notes/' . $hidden['id']), 404, 'secret direct lookup hidden');
fails(fn () => request('PATCH', 'notes/' . $hidden['id'], ['secret' => false]), 404, 'secret mutation hidden');
fails(fn () => request('GET', 'notes', [], ['include_secret' => '1']), 403, 'secret access config gate');
check(count(request('GET', 'notes', [], ['include_secret' => '1'], ['api_allow_secret_notes' => true])) === 2, 'explicit secret opt-in');
request('PATCH', 'notes/' . $note['id'], ['body' => 'Updated']);
$store->mutate([NOTES_KEY => []], function (array &$docs) use ($note, $hidden) { $docs[NOTES_KEY]['connections'][] = ['a' => $note['id'], 'b' => $hidden['id']]; });
check(request('DELETE', 'notes/' . $note['id'])['deleted'], 'note delete');
check($store->get(NOTES_KEY, [])['connections'] === [], 'note connections removed');
check(request('GET', 'dashboard')['recent_notes'] === [], 'dashboard secret notes excluded');
check(request('DELETE', 'tasks/' . $task['id'])['deleted'], 'task delete');
check(request('DELETE', 'goals/' . $goalId)['deleted'], 'goal delete');
fails(fn () => request('GET', 'goals/' . $goalId), 404, 'deleted goal missing');
fails(fn () => request('PUT', 'goals'), 405, 'method not allowed');
fails(fn () => request('GET', 'credentials'), 404, 'no credential route');

// A second account sees none of the first account's documents or habits.
$ownerNotes = $store->raw(NOTES_KEY);
$GLOBALS['life_os_request_user_id'] = 2;
check($store->raw(NOTES_KEY) === null, 'second account starts without the owner notes');
check(habits_active($db) === [], 'second account sees no owner habits');
fails(fn () => request('POST', 'habits/1/complete'), 404, 'second account cannot complete an owner habit');
request('POST', 'notes', ['title' => 'Second account note']);
check(count($store->get(NOTES_KEY, ['notes' => []])['notes']) === 1, 'second account writes its own notes document');
$GLOBALS['life_os_request_user_id'] = 1;
check($store->raw(NOTES_KEY) === $ownerNotes, 'owner notes unchanged by the second account');
$previousZone = getenv('LIFEOS_TIMEZONE');
putenv('LIFEOS_TIMEZONE=America/New_York');
try {
    $fixture = new DateTimeImmutable('2027-07-01T03:30:00Z');
    check(api_today($fixture) === '2027-06-30', 'operator timezone resolves the prior Gregorian day');
    $dateNow = request('GET', 'dashboard');
    check($dateNow['timezone'] === 'America/New_York' && $dateNow['calendar'] === 'gregorian', 'dashboard reports configured defaults');
    check(life_os_date_preference_valid(LIFE_OS_TIMEZONE_KEY, 'UTC') && life_os_date_preference_valid(LIFE_OS_TIMEZONE_KEY, 'system'), 'valid timezone and inherit preference');
    check(!life_os_date_preference_valid(LIFE_OS_TIMEZONE_KEY, '+03:30') && !life_os_date_preference_valid(LIFE_OS_CALENDAR_KEY, 'invalid'), 'invalid date preferences rejected');
    $calendarRevision = $store->compareAndSwap(LIFE_OS_CALENDAR_KEY, 'jalali', null);
    $tzRevision = $store->compareAndSwap(LIFE_OS_TIMEZONE_KEY, 'Pacific/Kiritimati', null);
    $dateNow = request('GET', 'dashboard');
    check($dateNow['timezone'] === 'Pacific/Kiritimati' && $dateNow['calendar'] === 'jalali', 'authenticated dashboard exposes overrides');
    $store->compareAndSwap(LIFE_OS_TIMEZONE_KEY, 'America/New_York', $tzRevision);
    $initialDueToday = life_os_with_workspace_dates($store, fn () => api_dashboard($store, $db, $fixture))['tasks']['due_today'];
    request('POST', 'tasks', ['source' => 'kanban', 'board_id' => 'board', 'column_id' => 'todo', 'title' => 'Midnight fixture', 'due_date' => '2027-06-30']);
    $frozen = life_os_with_workspace_dates($store, fn () => api_dashboard($store, $db, $fixture));
    check($frozen['today'] === '2027-06-30' && $frozen['timezone'] === 'America/New_York' && $frozen['tasks']['due_today'] === $initialDueToday + 1, 'frozen dashboard classifies the New York due day');
    request('POST', 'habits/1/complete');
    check($db->query('SELECT log_date FROM habit_logs')->fetchColumn() === request('GET', 'dashboard')['today'], 'implicit habit date uses dashboard day');
    $GLOBALS['life_os_request_user_id'] = 2;
    check(life_os_workspace_dates($store) === ['timezone' => 'America/New_York', 'calendar' => 'gregorian'], 'another account does not inherit override');
    unset($GLOBALS['life_os_request_user_id']);
    check(life_os_effective_dates()['calendar'] === 'gregorian', 'request scope restored');
    $store->compareAndSwap(LIFE_OS_CALENDAR_KEY, 'gregorian', $calendarRevision);
    $store->compareAndSwap(LIFE_OS_TIMEZONE_KEY, 'system', hash('sha256','America/New_York'));
    check(request('GET', 'dashboard')['timezone'] === 'America/New_York', 'inherit restores operator timezone');
} finally {
    unset($GLOBALS['life_os_request_user_id']);
    putenv($previousZone === false ? 'LIFEOS_TIMEZONE' : 'LIFEOS_TIMEZONE='.$previousZone);
}
echo "PASS: $checks isolated API assertions\n";
