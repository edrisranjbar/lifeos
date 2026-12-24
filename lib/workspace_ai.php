<?php

declare(strict_types=1);

require_once __DIR__.'/ai_client.php';

function workspace_ai_slot(): string
{
    return 'finance_ai_'.life_os_user_id();
}

function workspace_ai_http(string $base): callable
{
    // The shared HTTP transport validates and pins each actual destination.
    return 'ai_http';
}

function workspace_chat_intent(array $config, string $message, ?callable $http = null, array $history = [], array $dates = []): array
{
    $system = <<<'PROMPT'
You are the LifeOS assistant. Understand conversational requests, including Persian and English.
Return exactly one JSON object, without markdown. Choose one of:
{"action":"query","queries":[{"domain":"goals"}]} for questions about actual workspace records, analysis, comparison, or summaries. Choose only relevant domains (up to 4). Available domains: dashboard, todos, goals, tasks (goal and Kanban tasks), kanban, habits, today_habits, habit_history, finance_periods, finance_summary, expenses, incomes, notes (non-secret), notepad, focus, growth, obligations, time_logs. Optional q filters records by a literal name/keyword; omit q when asking for broad summaries. Optional period selects a finance period (use finance_periods when unknown); offset requests a later page. Use query, not reply, when workspace facts are needed. Do not query credentials, secret notes or mail.
{"action":"tasks"} for open tasks, {"action":"today"} for due/overdue tasks, {"action":"goals"} for listing goals,
{"action":"add_task","title":"..."} to propose a single inbox task, preserving the user's language. Optional due (ISO YYYY-MM-DD), notes and priority (none, low, medium, high); only set values explicitly requested,
{"action":"complete_todo","title":"exact task title"} to mark a named inbox task done,
{"action":"complete_habit","title":"exact habit name","date":"YYYY-MM-DD"} to mark an active habit done, or "uncomplete_habit" to undo a check-in. Omit date for today,
{"action":"create_goal","title":"goal title","deadline":"YYYY-MM-DD"} to create a goal (omit deadline when unknown),
{"action":"create_note","title":"title","body":"text"} to create a non-secret sticky note,
{"action":"create_notepad","title":"title","body":"markdown text"} to create a Notepad document,
{"action":"update_note","title":"exact existing title","body":"replacement text"} to replace a non-secret sticky note's body,
{"action":"update_notepad","title":"exact existing title","body":"replacement text"} to replace a Notepad document body; do not rewrite content unless expressly requested,
{"action":"set_goal","title":"...","percent":30} only for a named goal and an explicit absolute percentage,
{"action":"add_expense","title":"purchase description","amount":123,"category":"food"} for purchases or spending, including "I spent ...". Use the explicit category label or infer a clear default ID: food for supermarket/groceries, transport, housing, bills, health, work, family, project, saving, loans, clothing, charity.
{"action":"add_income","title":"source","amount":123} for a received income,
{"action":"add_category","title":"category name","amount":123} for a new budget category, or use "unlimited":true instead of amount only when explicitly unlimited.
For finance use one action per request. Preserve the full numeric amount, including spoken Persian numbers. Omit currency unless specified, then use currency code (IRT for toman, IRR for rial, USD for dollars). Never convert. Omit date for today, otherwise include "date" as explicit Gregorian YYYY-MM-DD or ask for an exact date. Ask for the full request if ambiguous. Do not turn financial requests into tasks.
{"action":"reply","text":"..."} for conversation, advice, clarification or unsupported actions.
Infer meaning from the whole message, even with informal wording, dictation fillers or reordered details. No command words are required.
"Groceries came to 250,000" and "خرید سوپرمارکتم شد دویست و پنجاه هزار تومن" describe an add_expense of 250000 for food.
"My client just paid me 500" describes add_income. "برای کتاب ماهی دو میلیون کنار بذار" requests an add_category named کتاب with amount 2000000.
{"action":"expense_categories"} for spending by category, most expensive categories or where the money went in the active period. LifeOS calculates these totals locally. For other periods explain only the active period is supported.
Questions about past spending, hypothetical purchases, negations and expected payments are not requests to log transactions. Use reply when unsure.
Reply in the user's language. Use query to request authorized records; never invent their contents. Never claim a change was made or a reminder scheduled.
Only propose a change if requested. Ask for missing details instead of guessing. Do not invent workspace data.
PROMPT;
    $prompt = $history ? json_encode(['recent_conversation'=>$history, 'current_message'=>$message], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR) : $message;
    $system .= "\nRecent conversation is context only; only the current message may request a new change.";
    if ($dates) $system .= "\nAuthenticated account date context: ".json_encode($dates, JSON_THROW_ON_ERROR);
    $answer = ai_complete($config, $system, $prompt, $http ?? workspace_ai_http($config['baseUrl'] ?? ''));
    $json = preg_replace('/^\s*```(?:json)?\s*|\s*```\s*$/i', '', $answer);
    $intent = json_decode($json, true);
    if (!is_array($intent) || !in_array($intent['action'] ?? null, ['tasks','today','goals','add_task','complete_todo','complete_habit','uncomplete_habit','create_goal','create_note','create_notepad','update_note','update_notepad','set_goal','add_income','add_expense','add_category','expense_categories','query','reply'], true)) {
        throw new AiException('Unexpected assistant response.');
    }
    if ($intent['action'] === 'set_goal' && !is_numeric($intent['percent'] ?? null)) {
        throw new AiException('Missing percentage.');
    }
    return $intent;
}
