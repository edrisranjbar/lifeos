<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

use ApiException;
use Illuminate\Http\Request;
use StateStore;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class AssistantChatController extends BrowserEndpoint
{
    private const TODOS = 'edi_todos_v1';
    private const PENDING = 'assistant_chat_pending';
    private const HISTORY = 'assistant_chat_history_';

    public function handle(Request $request): Response
    {
        require_once dirname(__DIR__, 4).'/lib/state_store.php';
        require_once dirname(__DIR__, 4).'/lib/goals.php';

        if (! $this->csrf($request)) {
            return $this->reply(['error' => 'Invalid request token.'], 403);
        }
        require_once dirname(__DIR__, 4).'/lib/workspace_ai.php';
        require_once dirname(__DIR__, 4).'/lib/chat_finance.php';
        if (!$request->session()->has(workspace_ai_slot())) {
            return $this->reply(['error' => 'Configure AI in Settings first.'], 403);
        }
        try {
            $db = $this->database->connection();
            $store = new StateStore($db);
            return $this->reply(life_os_with_workspace_dates($store, function () use ($request, $store, $db): array {
                $body = $this->body($request);
                $result = $request->route('action') === 'message'
                    ? $this->message($request, $store, $db, $body)
                    : $this->decision($request, $store, $db, $body);
                $historyKey = $this->historyKey($request);
                $history = $request->session()->get($historyKey, []);
                if ($request->route('action') === 'message') $history[] = ['role'=>'user', 'text'=>mb_substr($body['message'], 0, 1000)];
                $history[] = ['role'=>'assistant', 'text'=>mb_substr($result['reply'].(isset($result['proposal']) ? ' (Proposed, not applied: '.$result['proposal']['label'].')' : ''), 0, 1000)];
                $request->session()->put($historyKey, array_slice($history, -8));
                return $result;
            }));
        } catch (ApiException $error) {
            return $this->reply(['error' => $error->getMessage()], $error->status);
        } catch (Throwable $error) {
            error_log('LifeOS Assistant Chat: '.get_class($error));
            return $this->reply(['error' => 'Assistant is temporarily unavailable.'], 503);
        }
    }

    private function message(Request $request, StateStore $store, \PDO $db, array $body): array
    {
        api_fields($body, ['message']);
        $text = api_text($body['message'] ?? '', 'message', 2000, true);
        $fa = (bool) preg_match('/[\p{Arabic}]/u', $text);
        $session = $request->session();
        $session->forget(self::PENDING);
        $history = $session->get($this->historyKey($request), []);
        $intent = workspace_chat_intent($session->get(workspace_ai_slot()), $text, null, $history, ['today'=>api_today(), ...life_os_effective_dates()]);
        $action = $intent['action'];
        if ($action === 'query') {
            require_once dirname(__DIR__, 4).'/lib/workspace_chat_query.php';
            if (!is_array($intent['queries'] ?? null)) throw new ApiException(422, 'validation_error', 'Invalid workspace query.');
            $context = workspace_chat_query($store, $db, $intent['queries']);
            return ['reply' => workspace_chat_answer($session->get(workspace_ai_slot()), $text, $context + ['recent_conversation'=>$history])];
        }
        if ($action === 'reply') {
            return ['reply' => api_text($intent['text'] ?? '', 'text', 4000, true)];
        }
        if ($action === 'tasks' || $action === 'today') {
            $tasks = $store->get(self::TODOS, ['tasks' => []])['tasks'] ?? [];
            $today = $action === 'today' ? api_today() : null;
            $titles = array_column(array_filter($tasks, static fn (array $task): bool =>
                empty($task['done']) && ($today === null || (!empty($task['due']) && $task['due'] <= $today))), 'title');
            return ['reply' => $today === null
                ? $this->listReply($titles, $fa, 'Open tasks:', 'کارهای باز:', 'No open tasks.', 'کار بازی نداری.')
                : $this->listReply($titles, $fa, 'Open tasks due today or earlier:', 'کارهای باز با موعد امروز یا قبل‌تر:',
                    'No open tasks due today or earlier.', 'کار بازی با موعد امروز یا قبل‌تر نداری.')];
        }
        if ($action === 'goals') {
            $goals = goals_api($store, 'GET', null, [], $db);
            $items = array_map(static fn (array $goal): string => $goal['title'].' — '.($goal['progress']['percent'] ?? '—').'%',
                array_filter($goals, static fn (array $goal): bool => $goal['effectiveStatus'] !== 'archived'));
            return ['reply' => $this->listReply($items, $fa, 'Goals:', 'هدف‌ها:', 'No goals yet.', 'هنوز هدفی نداری.')];
        }

        if ($action === 'expense_categories') {
            $periods = finance_periods($store);
            $period = finance_active($store, $periods);
            $unit = $store->raw('edi_currency_v1') ?: 'IRT';
            return ['reply' => chat_expense_categories($periods[$period], $period, $unit, $fa)];
        }

        if (in_array($action, ['add_expense', 'add_income', 'add_category'], true)) {
            $raw = $store->raw(FINANCE_KEY);
            $periods = $this->decode($raw, []);
            $period = finance_active($store, $periods);
            $ledger = $periods[$period] ?? null;
            foreach (['categories', 'expenses', 'incomes'] as $field) {
                if (!is_array($ledger[$field] ?? null) || !array_is_list($ledger[$field])) {
                    return ['reply' => $fa ? 'ابتدا دوره را در بخش مالی باز کن.' : 'Open an active period in Finance first.'];
                }
            }
            $unit = $store->raw('edi_currency_v1') ?: 'IRT';
            $edit = chat_finance_item($ledger, $intent, $unit, $fa);
            return $this->propose($request, $store, FINANCE_KEY, 'finance', $edit + compact('period', 'unit'),
                $fa, $edit['label'].' · '.$period, $raw);
        }

        $title = api_text($intent['title'] ?? '', 'title', 200, true);
        if (in_array($action, ['create_note','create_notepad','update_note','update_notepad'], true)) {
            require_once dirname(__DIR__, 4).'/lib/notes.php';
            require_once dirname(__DIR__, 4).'/lib/notepad.php';
            $notepad = str_ends_with($action, 'notepad');
            $create = str_starts_with($action, 'create');
            $key = $notepad ? NOTEPAD_KEY : NOTES_KEY;
            $raw = $store->raw($key);
            $body = api_text($intent['body'] ?? '', 'body', 1500, true);
            $doc = $this->decode($raw, ['notes'=>[]]);
            if ($notepad) $doc = notepad_document($doc);
            $target = null;
            if (!$create) {
                $matches = array_values(array_filter($doc['notes'], fn ($note) =>
                    ($notepad || notes_visible($note, false, false)) && $this->normalize($note['title'] ?? '') === $this->normalize($title)));
                if (count($matches) !== 1) return ['reply' => $fa ? 'عنوان دقیق و یکتای یادداشت را وارد کنید.' : 'Use the exact unique title of a visible note.'];
                $target = $matches[0];
            }
            $fields = $create ? ['title'=>$title, 'body'=>$body] : ['body'=>$body];
            $record = $notepad ? notepad_validate($fields, $target ?? []) : notes_validate($fields, $target ?? [], $create);
            $label = ($create ? ($fa ? 'ایجاد: ' : 'Create: ') : ($fa ? 'جایگزینی متن: ' : 'Replace body: ')).$record['title']."\n".$body;
            return $this->propose($request, $store, $key, 'save_note', ['record'=>$record, 'create'=>$create], $fa, $label, $raw);
        }
        if (in_array($action, ['complete_habit', 'uncomplete_habit'], true)) {
            require_once dirname(__DIR__, 4).'/lib/habits.php';
            $matches = array_values(array_filter(habits_active($db), fn ($habit) => $this->normalize($habit['name']) === $this->normalize($title)));
            if (count($matches) !== 1) return ['reply' => $fa ? 'نام دقیق و یکتای عادت فعال را وارد کنید.' : 'Use the exact unique name of an active habit.'];
            $date = api_date($intent['date'] ?? api_today(), 'date');
            if (!$date || $date > api_today()) throw new ApiException(422, 'validation_error', 'Select today or a past date.');
            $done = $action === 'complete_habit';
            $habit = $matches[0];
            return $this->propose($request, $store, 'habit_completion', 'habit_completion', ['id'=>(int)$habit['id'], 'name'=>$habit['name'], 'date'=>$date, 'done'=>$done], $fa,
                ($done ? ($fa ? 'ثبت عادت: ' : 'Complete habit: ') : ($fa ? 'لغو ثبت عادت: ' : 'Undo habit completion: ')).$habit['name'].' ('.$date.')');
        }
        if ($action === 'create_goal') {
            $fields = ['title'=>$title];
            if (isset($intent['deadline'])) $fields['deadline'] = api_date($intent['deadline'], 'deadline');
            $goal = goals_validate($fields, [], true);
            return $this->propose($request, $store, GOALS_KEY, 'create_goal', ['goal'=>$goal], $fa,
                ($fa ? 'ایجاد هدف: ' : 'Create goal: ').$title.($goal['deadline'] ? ' ('.$goal['deadline'].')' : ''));
        }
        if ($action === 'complete_todo') {
            $raw = $store->raw(self::TODOS);
            $tasks = $this->decode($raw, ['tasks'=>[]])['tasks'] ?? [];
            $matches = array_values(array_filter($tasks, fn ($task) => empty($task['done']) && $this->normalize($task['title'] ?? '') === $this->normalize($title)));
            if (count($matches) !== 1) return ['reply' => $fa ? 'عنوان دقیق و یکتای کار باز را وارد کنید.' : 'Use the exact unique title of an open Todo task.'];
            return $this->propose($request, $store, self::TODOS, 'complete_todo', ['id'=>$matches[0]['id']], $fa,
                ($fa ? 'تکمیل کار: ' : 'Complete task: ').$matches[0]['title'], $raw);
        }
        if ($action === 'add_task') {
            $notes = api_text($intent['notes'] ?? '', 'notes', 500);
            $due = api_date($intent['due'] ?? null, 'due');
            $priority = api_enum($intent['priority'] ?? 'none', 'priority', ['none','low','medium','high']);
            $details = ($due ? "\nDue: ".$due : '').($priority !== 'none' ? "\nPriority: ".$priority : '').($notes !== '' ? "\n".$notes : '');
            return $this->propose($request, $store, self::TODOS, 'add_task', compact('title', 'notes', 'due', 'priority'), $fa,
                ($fa ? "افزودن به ورودی کارها: «{$title}»" : "Add to Todo inbox: “{$title}”").$details);
        }
        if ($action === 'set_goal') {
            $percent = (float) $intent['percent'];
            if ($percent < 0 || $percent > 100) {
                return ['reply' => $fa ? 'درصد باید بین صفر و صد باشه.' : 'Enter a percentage from 0 to 100.'];
            }
            $raw = $store->raw(GOALS_KEY);
            $goals = $this->decode($raw, ['goals' => []])['goals'] ?? [];
            $name = $this->normalize(preg_replace('/^[\s"\'«»“”]+|[\s"\'«»“”]+$/u', '', $title));
            $matches = array_values(array_filter($goals, fn (array $goal): bool =>
                ($goal['status'] ?? '') !== 'archived' && $this->normalize((string) $goal['title']) === $name));
            if (count($matches) !== 1) {
                return ['reply' => $fa ? 'با این نام یک هدف مشخص پیدا نکردم. نام دقیق یه هدف یکتا رو وارد کن.'
                    : 'I could not find one unambiguous goal. Use its exact unique title.'];
            }
            $goal = $matches[0];
            $measures = goals_measures($goal);
            if (goals_progress_source($goal) !== 'measure' || count($measures) !== 1 || ($measures[0]['target'] ?? 0) <= 0) {
                return ['reply' => $fa ? 'درصد مستقیم فقط برای هدفی با یک معیار عددی قابل تنظیمه.'
                    : 'You can set a percentage directly only for a goal with one numeric measure.'];
            }
            if (($measures[0]['current'] ?? 0) == $measures[0]['target'] * ($percent / 100)) {
                return ['reply' => $fa ? 'پیشرفت از قبل روی همین مقدار بود.' : 'The goal was already at that progress.'];
            }
            $title = $goal['title'];
            return $this->propose($request, $store, GOALS_KEY, 'set_goal_percent',
                ['goal_id' => (string) $goal['id'], 'percent' => $percent], $fa,
                $fa ? "تنظیم پیشرفت «{$title}» روی $percent درصد" : "Set “{$title}” to $percent%", $raw);
        }

        throw new \AiException('Unsupported assistant action.');
    }

    private function propose(Request $request, StateStore $store, string $key, string $op, array $input, bool $fa, string $label, ?string $raw = null): array
    {
        $raw ??= $store->raw($key);
        $proposal = ['id' => api_uuid(), 'label' => $label, 'key' => $key];
        $request->session()->put(self::PENDING, $proposal + [
            'account' => life_os_user_id(), 'operation' => $op, 'input' => $input, 'fa' => $fa,
            'revision' => $raw === null ? null : hash('sha256', $raw), 'expires' => time() + 300,
        ]);
        return ['reply' => $fa ? 'برای انجام این تغییر تأیید کن.' : 'Confirm to make this change.', 'proposal' => $proposal];
    }

    private function decision(Request $request, StateStore $store, \PDO $db, array $body): array
    {
        $cancel = $request->route('action') === 'cancel';
        api_fields($body, $cancel ? ['id'] : ['id', 'revision']);
        $id = api_text($body['id'] ?? '', 'id', 128, true);
        $session = $request->session();
        $pending = $session->get(self::PENDING);
        if (!is_array($pending) || $pending['id'] !== $id || $pending['account'] !== life_os_user_id() || $pending['expires'] <= time()) {
            throw new ApiException(409, 'proposal_expired', 'This proposal expired or was already used. Ask again.');
        }
        $session->forget(self::PENDING);
        $fa = $pending['fa'];
        if ($cancel) {
            return ['reply' => $fa ? 'لغو شد. چیزی تغییر نکرد.' : 'Cancelled. Nothing changed.'];
        }
        if ($pending['operation'] === 'habit_completion' && $pending['key'] === 'habit_completion') {
            if (!array_key_exists('revision', $body) || $body['revision'] !== null) throw new ApiException(409, 'proposal_stale', 'Ask again.');
            require_once dirname(__DIR__, 4).'/lib/habits.php';
            $input = $pending['input'];
            $matches = array_filter(habits_active($db), fn ($habit) => (int)$habit['id'] === $input['id'] && $habit['name'] === $input['name']);
            if (count($matches) !== 1) throw new ApiException(409, 'proposal_stale', 'Habit changed. Ask again.');
            habits_set_completion($db, $input['id'], $input['date'], $input['done']);
            return ['reply'=>$fa ? 'وضعیت عادت ذخیره شد.' : 'Habit completion saved.', 'habitChanged'=>true];
        }

        $previous = $pending['revision'];
        $key = $pending['key'];
        if (!array_key_exists('revision', $body) || $body['revision'] !== $previous) {
            throw new ApiException(409, 'proposal_stale', 'The workspace changed. Ask again.');
        }
        $raw = $store->raw($key);
        if (($raw === null ? null : hash('sha256', $raw)) !== $previous) {
            throw new ApiException(409, 'proposal_stale', 'The workspace changed. Ask again.');
        }

        $input = $pending['input'];
        if ($pending['operation'] === 'finance' && $key === FINANCE_KEY) {
            $doc = $this->decode($raw, []);
            if (finance_active($store, $doc) !== $input['period'] || ($store->raw('edi_currency_v1') ?: 'IRT') !== $input['unit']) {
                throw new ApiException(409, 'proposal_stale', 'The period or currency changed. Ask again.');
            }
            $doc[$input['period']][$input['collection']][] = $input['item'];
            $reply = $fa ? 'در بخش مالی ذخیره شد.' : 'Saved in Finance.';
        } elseif ($pending['operation'] === 'add_task' && $key === self::TODOS) {
            $doc = $this->decode($raw, ['tasks' => [], 'lists' => []]);
            $now = api_now();
            $doc['tasks'][] = ['id' => api_uuid(), 'title' => $input['title'], 'notes' => $input['notes'] ?? '', 'due' => $input['due'] ?? null,
                'priority' => $input['priority'] ?? 'none', 'listId' => null, 'done' => false, 'subtasks' => [], 'createdAt' => $now,
                'updatedAt' => $now, 'completedAt' => null];
            $reply = $fa ? 'به ورودی کارها اضافه شد.' : 'Added to your Todo inbox.';
        } elseif ($pending['operation'] === 'complete_todo' && $key === self::TODOS) {
            $doc = $this->decode($raw, ['tasks'=>[], 'lists'=>[]]);
            $found = false;
            foreach ($doc['tasks'] as &$task) {
                if ($task['id'] !== $input['id'] || !empty($task['done'])) continue;
                $task['done'] = true;
                $task['completedAt'] = $task['updatedAt'] = api_now();
                $found = true;
                break;
            }
            unset($task);
            if (!$found) throw new ApiException(409, 'proposal_stale', 'Task changed. Ask again.');
            $reply = $fa ? 'کار تکمیل شد.' : 'Task completed.';
        } elseif ($pending['operation'] === 'create_goal' && $key === GOALS_KEY) {
            $doc = $this->decode($raw, ['goals'=>[]]);
            $doc['goals'][] = $input['goal'];
            $reply = $fa ? 'هدف ایجاد شد.' : 'Goal created.';
        } elseif ($pending['operation'] === 'save_note' && in_array($key, ['edi_notes_v1','edi_notepad_v1'], true)) {
            require_once dirname(__DIR__, 4).'/lib/notepad.php';
            $doc = $this->decode($raw, ['notes'=>[]]);
            if ($key === 'edi_notepad_v1') $doc = notepad_document($doc);
            $record = $input['record'];
            if ($input['create']) {
                if ($key === 'edi_notes_v1') {
                    $doc['connections'] ??= [];
                    $record['z'] = max(array_merge([0], array_column($doc['notes'], 'z'))) + 1;
                } else {
                    if (count($doc['notes']) >= 1000) throw new ApiException(422, 'limit_reached', 'Notepad supports at most 1000 documents.');
                    $doc['activeId'] ??= $record['id'];
                }
                $doc['notes'][] = $record;
            } else {
                $found = false;
                foreach ($doc['notes'] as &$note) {
                    if ($note['id'] !== $record['id'] || ($key === 'edi_notes_v1' && !empty($note['secret']))) continue;
                    $note = $record;
                    $found = true;
                    break;
                }
                unset($note);
                if (!$found) throw new ApiException(409, 'proposal_stale', 'Note changed. Ask again.');
            }
            if ($key === 'edi_notepad_v1' && strlen(json_encode($doc, JSON_THROW_ON_ERROR)) > 1900000) throw new ApiException(422, 'limit_reached', 'Notepad storage limit reached.');
            $reply = $fa ? 'یادداشت ذخیره شد.' : 'Note saved.';
        } elseif ($pending['operation'] === 'set_goal_percent' && $key === GOALS_KEY) {
            $doc = $this->decode($raw, ['goals' => []]);
            $found = false;
            foreach ($doc['goals'] as &$goal) {
                if ((string) $goal['id'] !== $input['goal_id']) continue;
                $measure = goals_measures($goal)[0];
                $current = $measure['target'] * ($input['percent'] / 100);
                if (($measure['current'] ?? 0) == $current) {
                    return [
                        'reply' => $fa ? 'پیشرفت از قبل روی همین مقدار بود.' : 'The goal was already at that progress.',
                        'changed' => ['key' => $key, 'value' => $raw, 'revision' => $previous],
                    ];
                }
                // Validate canonical numeric data without dropping opaque measure metadata.
                $fields = array_intersect_key($measure, array_flip(['id', 'metric', 'target', 'unit', 'current']));
                $fields['metric'] ??= ($goal['metric'] ?? '') ?: 'Progress';
                $fields['unit'] ??= $goal['unit'] ?? '';
                $fields['current'] = $current;
                $valid = goals_validate(['measures' => [$fields]], $goal);
                $valid['measures'][0] = $valid['measures'][0] + $measure;
                $goal = $valid;
                $found = true;
                break;
            }
            unset($goal);
            if (!$found) throw new ApiException(409, 'proposal_stale', 'The goal changed. Ask again.');
            $reply = $fa ? 'پیشرفت هدف به‌روز شد.' : 'Goal progress updated.';
        } else {
            throw new ApiException(409, 'proposal_invalid', 'This proposal is no longer available.');
        }

        $value = json_encode(state_preserve_containers($doc, $raw === null ? null : json_decode($raw, false, 64, JSON_THROW_ON_ERROR)),
            JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR);
        if (strlen($value) > 2_000_000) throw new ApiException(413, 'state_too_large', 'Document exceeds 2 MB.');
        $revision = $store->compareAndSwap($key, $value, $previous);

        return ['reply' => $reply, 'changed' => ['key' => $key, 'value' => $value, 'revision' => $revision]];
    }

    private function historyKey(Request $request): string
    {
        $config = $request->session()->get(workspace_ai_slot(), []);
        return self::HISTORY.life_os_user_id().'_'.hash('sha256', json_encode([$config['provider'] ?? '', $config['model'] ?? '', $config['baseUrl'] ?? ''], JSON_THROW_ON_ERROR));
    }

    private function decode(?string $raw, array $default): array
    {
        if ($raw === null) return $default;
        $value = json_decode($raw, true, 64, JSON_THROW_ON_ERROR);
        if (!is_array($value)) throw new ApiException(409, 'invalid_workspace_state', 'The workspace document could not be read safely.');
        return $value;
    }

    private function normalize(string $text): string
    {
        $text = strtr($text, array_combine(
            preg_split('//u', '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩يىك٪٫‌', -1, PREG_SPLIT_NO_EMPTY),
            preg_split('//u', '01234567890123456789ییک%. ', -1, PREG_SPLIT_NO_EMPTY),
        ));
        return mb_strtolower(trim(preg_replace('/\s+/u', ' ', $text)), 'UTF-8');
    }

    private function listReply(array $items, bool $fa, string $enHeading, string $faHeading, string $enEmpty, string $faEmpty): string
    {
        if (!$items) return $fa ? $faEmpty : $enEmpty;
        return ($fa ? $faHeading : $enHeading)."\n• ".implode("\n• ", array_slice($items, 0, 10))
            .(count($items) > 10 ? ($fa ? "\n… موارد بیشتری هست." : "\n… and more.") : '');
    }
}
