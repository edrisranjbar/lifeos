<?php

declare(strict_types=1);

require_once __DIR__.'/ai_client.php';

function workspace_ai_slot(): string
{
    return 'finance_ai_'.life_os_user_id();
}

function workspace_ai_http(string $base): callable
{
    // The URL was validated at save time. Pin a public address for each call.
    $host = parse_url($base, PHP_URL_HOST);
    $ip = gethostbyname($host);
    if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 | FILTER_FLAG_GLOBAL_RANGE)) {
        throw new AiException('Check the provider address.');
    }
    return static fn ($method, $url, $headers, $payload) =>
        ai_http($method, $url, $headers, $payload, "$host:443:$ip");
}

function workspace_chat_intent(array $config, string $message, ?callable $http = null): array
{
    $system = <<<'PROMPT'
You are the LifeOS assistant. Understand conversational requests, including Persian and English.
Return exactly one JSON object, without markdown. Choose one of:
{"action":"tasks"} for open tasks, {"action":"today"} for due/overdue tasks, {"action":"goals"} for listing goals,
{"action":"add_task","title":"..."} to propose a single inbox task, preserving the user's language and time details in the title,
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
Reply in the user's language. You have no access to records yourself. Never claim a change was made or a reminder scheduled.
Only propose a change if requested. Ask for missing details instead of guessing. Do not invent workspace data.
PROMPT;
    $answer = ai_complete($config, $system, $message, $http ?? workspace_ai_http($config['baseUrl']));
    $json = preg_replace('/^\s*```(?:json)?\s*|\s*```\s*$/i', '', $answer);
    $intent = json_decode($json, true);
    if (!is_array($intent) || !in_array($intent['action'] ?? null, ['tasks','today','goals','add_task','set_goal','add_income','add_expense','add_category','expense_categories','reply'], true)) {
        throw new AiException('Unexpected assistant response.');
    }
    if ($intent['action'] === 'set_goal' && !is_numeric($intent['percent'] ?? null)) {
        throw new AiException('Missing percentage.');
    }
    return $intent;
}
