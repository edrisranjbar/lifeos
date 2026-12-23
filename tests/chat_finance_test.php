<?php
declare(strict_types=1);

require_once __DIR__.'/../lib/api_response.php';
require_once __DIR__.'/../lib/workspace_ai.php';
require_once __DIR__.'/../lib/chat_finance.php';

$ledger = finance_default();
foreach (['add_expense'=>'expenses','add_income'=>'incomes','add_category'=>'categories'] as $action=>$field) {
    $intent = ['action'=>$action, 'title'=>'Supermarket', 'amount'=>250000, 'category'=>'food','date'=>'2026-03-21'];
    $fake = static fn()=>['status'=>200,'body'=>json_encode(['choices'=>[['message'=>['content'=>json_encode($intent)]]]])];
    $parsed = workspace_chat_intent(['provider'=>'openai','key'=>'test','model'=>'test'], 'Log this', $fake);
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
echo "Finance proposals passed.\n";
