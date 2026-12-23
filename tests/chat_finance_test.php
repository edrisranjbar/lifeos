<?php
declare(strict_types=1);

require_once __DIR__.'/../lib/api_response.php';
require_once __DIR__.'/../lib/workspace_ai.php';
require_once __DIR__.'/../lib/chat_finance.php';

$ledger = finance_default();
foreach (['add_expense'=>'expenses','add_income'=>'incomes','add_category'=>'categories'] as $action=>$field) {
    $intent = ['action'=>$action, 'title'=>'Supermarket', 'amount'=>250000, 'category'=>'food','date'=>'2026-03-21'];
    $fake = static fn()=>['status'=>200,'body'=>json_encode(['choices'=>[['message'=>['content'=>json_encode($intent)]]]])];
    $messages = match ($action) {
        'add_expense' => ['Groceries came to 250,000', 'خرید سوپرمارکتم شد دویست و پنجاه هزار تومن'],
        'add_income' => ['Got 250000 for the project', 'بابت پروژه ۲۵۰ هزار گرفتم'],
        'add_category' => ['Set aside 250000 for books', 'برای کتاب ۲۵۰ هزار بودجه بذار'],
    };
    foreach ($messages as $message) {
        $provider = static function ($method, $url, $headers, $body) use ($message, $fake) {
            $payload = json_decode($body, true, 512, JSON_THROW_ON_ERROR);
            if ($payload['messages'][1]['content'] !== $message) throw new Exception('Changed user wording');
            return $fake();
        };
        $parsed = workspace_chat_intent(['provider'=>'openai','key'=>'test','model'=>'test'], $message, $provider);
        if ($parsed !== $intent) throw new Exception('Provider intent ignored');
    }
    $edit = chat_finance_item($ledger, $parsed, 'IRT', false);
    if ($edit['collection'] !== $field || ($edit['item']['amount'] ?? $edit['item']['target']) !== 250000) throw new Exception($action);
    if ($field==='expenses' && $edit['item']['categoryId'] !== 'food') throw new Exception('category');
}
foreach ([['amount'=>-1],['category'=>'missing'],['currency'=>'USD'],['date'=>'2026-02-31'],['action'=>'add_category','title'=>'Food & Drinks']] as $invalid) {
    try {
        chat_finance_item($ledger, $invalid + ['action'=>'add_expense'] + $intent, 'IRT', false);
        throw new Exception('Accepted an invalid proposal');
    } catch (ApiException $error) {
        if ($error->status !== 422) throw $error;
    }
}
$ledger['expenses'] = [
    ['categoryId'=>'food', 'amount'=>150],
    ['categoryId'=>'transport', 'amount'=>200],
    ['categoryId'=>'food', 'amount'=>100],
];
$ranking = chat_expense_categories($ledger, 'April', 'IRT', false);
if (!preg_match('/April.*Food.*250 Toman.*200 Toman.*450 Toman/s', $ranking)) throw new Exception($ranking);
$fakeRanking = static fn () => ['status'=>200, 'body'=>json_encode(['choices'=>[
    ['message'=>['content'=>'{"action":"expense_categories"}']],
]])];
$query = workspace_chat_intent(['provider'=>'openai','key'=>'test','model'=>'test'], 'Where did my money go?', $fakeRanking);
if ($query['action'] !== 'expense_categories') throw new Exception('Ranking intent rejected');
if (!str_contains(chat_expense_categories([], 'دی', 'IRT', true), 'هزینه‌ای ثبت نشده')) throw new Exception('Empty period');
$many = ['expenses'=>array_map(static fn ($n) => ['categoryId'=>$n,'amount'=>$n], range(1,6))];
$top = chat_expense_categories($many, 'April', 'USD', false);
if (substr_count($top, 'Uncategorized') !== 5 || !str_contains($top, '21 USD')) throw new Exception($top);
echo "Finance proposals and category ranking passed.\n";
