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

    public function handle(Request $request): Response
    {
        require_once dirname(__DIR__, 4).'/lib/state_store.php';
        require_once dirname(__DIR__, 4).'/lib/goals.php';

        if (! $this->csrf($request)) {
            return $this->reply(['error' => 'Invalid request token.'], 403);
        }
        try {
            $db = $this->database->connection();
            $store = new StateStore($db);
            return $this->reply(life_os_with_workspace_dates($store, function () use ($request, $store, $db): array {
                $body = $this->body($request);
                return $request->route('action') === 'message'
                    ? $this->message($request, $store, $db, $body)
                    : $this->decision($request, $store, $body);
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
        $text = api_text($body['message'] ?? '', 'message', 500, true);
        $fa = (bool) preg_match('/[\p{Arabic}]/u', $text);
        $session = $request->session();
        $session->forget(self::PENDING);
        $plain = $this->normalize($text);
        $plain = rtrim($plain, '?!؟.');
        if (preg_match('/^(?:(?:please )?(?:show|list)(?: me)?(?: my)? (?:open |pending )?(?:tasks|todos)(?: today)?|(?:what are |what\x27s )(?:my )?(?:tasks|todos)(?: today)?|(?:لیست |فهرست )?(?:کارهای من|کارهای امروز|کارهام|تسک هام|تسک ها|وظایفم)(?: (?:رو |را )?(?:نشون بده|نشان بده))?)$/iu', $plain)) {
            $tasks = $store->get(self::TODOS, ['tasks' => []])['tasks'] ?? [];
            $today = preg_match('/(?:\btoday\b|امروز)/u', $plain) ? api_today() : null;
            $titles = array_column(array_filter($tasks, static fn (array $task): bool =>
                empty($task['done']) && ($today === null || (!empty($task['due']) && $task['due'] <= $today))), 'title');
            return ['reply' => $today === null
                ? $this->listReply($titles, $fa, 'Open tasks:', 'کارهای باز:', 'No open tasks.', 'کار بازی نداری.')
                : $this->listReply($titles, $fa, 'Open tasks due today or earlier:', 'کارهای باز با موعد امروز یا قبل‌تر:',
                    'No open tasks due today or earlier.', 'کار بازی با موعد امروز یا قبل‌تر نداری.')];
        }
        if (preg_match('/^(?:(?:please )?(?:show|list)(?: me)?(?: my)? goals|what are my goals|(?:لیست |فهرست )?(?:اهدافم|هدف هام|هدف ها|اهداف من)(?: (?:رو |را )?(?:نشون بده|نشان بده))?)$/iu', $plain)) {
            $goals = goals_api($store, 'GET', null, [], $db);
            $items = array_map(static fn (array $goal): string => $goal['title'].' — '.($goal['progress']['percent'] ?? '—').'%',
                array_filter($goals, static fn (array $goal): bool => $goal['effectiveStatus'] !== 'archived'));
            return ['reply' => $this->listReply($items, $fa, 'Goals:', 'هدف‌ها:', 'No goals yet.', 'هنوز هدفی نداری.')];
        }

        if (preg_match('/^(?:please\s+)?(?:add|create)\s+(?:a\s+)?(?:new\s+)?(?:task|todo)(?:\s*[:：]\s*|\s+(?:(?:called|named|to)\s+)?)(.+)$/iu', $text, $match)
            || preg_match('/^(?:ثبت|اضافه\s+کردن|ایجاد)\s+(?:یک\s+)?(?:تسک|کار|وظیفه)(?:\s*[:：]\s*|\s+)(.+)$/u', $text, $match)
            || preg_match('/^(?:لطفا\s+)?(?:(?:یه|یک)\s+)?(?:تسک|کار|وظیفه)(?:\s+جدید)?\s+(?:اضافه کن|ثبت کن|بساز)\s*[:：]\s*(.+)$/u', $text, $match)
            || preg_match('/^(.+?)\s+(?:رو|را)\s+به\s+(?:تسک[‌\s]*ها|کارها|وظایف)\s+(?:اضافه کن|ثبت کن)$/u', $text, $match)) {
            $title = api_text($match[1], 'title', 200, true);
            return $this->propose($request, $store, self::TODOS, 'add_task', ['title' => $title], $fa,
                $fa ? "افزودن به ورودی کارها: «{$title}»" : "Add to Todo inbox: “{$title}”");
        }
        if (preg_match('/^(?:please )?(?:set|update) (?:the )?(?:goal )?progress (?:of|for) (.+?) to (-?\d+(?:\.\d+)?)\s*(?:%|percent)$/iu', $plain, $match)
            || preg_match('/^(?:please )?(?:set|update) (?:my )?(?:goal )?(.+?) (?:progress )?to (-?\d+(?:\.\d+)?)\s*(?:%|percent)$/iu', $plain, $match)
            || preg_match('/^(?:پیشرفت )?(?:هدف )?(.+?) (?:(?:رو|را) )?به (-?\d+(?:\.\d+)?)\s*(?:درصد|%) (?:برسون|برسان|تنظیم کن|تغییر بده|ثبت کن)$/u', $plain, $match)) {
            $percent = (float) $match[2];
            if ($percent < 0 || $percent > 100) {
                return ['reply' => $fa ? 'درصد باید بین صفر و صد باشه.' : 'Enter a percentage from 0 to 100.'];
            }
            $raw = $store->raw(GOALS_KEY);
            $goals = $this->decode($raw, ['goals' => []])['goals'] ?? [];
            $name = $this->normalize(preg_replace('/^[\s"\'«»“”]+|[\s"\'«»“”]+$/u', '', $match[1]));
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

        return ['reply' => $fa
            ? "فعلاً می‌تونم کارها و هدف‌هات رو نشون بدم یا یه تغییر پیشنهاد کنم. مثال: «ثبت تسک: تماس با علی» یا «پیشرفت هدف مطالعه رو به ۳۰ درصد برسون»."
            : 'I can show tasks or goals, or propose a change. Try “Add task: Call Alex” or “Set goal Reading to 30%”.'];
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

    private function decision(Request $request, StateStore $store, array $body): array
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
        if ($pending['operation'] === 'add_task' && $key === self::TODOS) {
            $doc = $this->decode($raw, ['tasks' => [], 'lists' => []]);
            $now = api_now();
            $doc['tasks'][] = ['id' => api_uuid(), 'title' => $input['title'], 'notes' => '', 'due' => null,
                'priority' => 'none', 'listId' => null, 'done' => false, 'subtasks' => [], 'createdAt' => $now,
                'updatedAt' => $now, 'completedAt' => null];
            $reply = $fa ? 'به ورودی کارها اضافه شد.' : 'Added to your Todo inbox.';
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
