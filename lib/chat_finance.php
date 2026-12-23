<?php

declare(strict_types=1);

require_once __DIR__.'/finance.php';

/** Build a single reviewable edit without writing to storage. */
function chat_finance_item(array $ledger, array $intent, string $unit, bool $fa): array
{
    $action = $intent['action'];
    $title = api_text($intent['title'] ?? '', 'title', 120, true);
    $currency = $intent['currency'] ?? $unit;
    if ($currency !== $unit) {
        throw new ApiException(422, 'currency', $fa ? "مبلغ را به $unit بگو." : "Please give the amount in $unit.");
    }
    $unlimited = $action === 'add_category' && ($intent['unlimited'] ?? false) === true;
    $amount = $unlimited ? 0 : api_number($intent['amount'] ?? null, 'amount');
    if (!$unlimited && ($amount <= 0 || round($amount, 2) != $amount)) {
        throw new ApiException(422, 'amount', $fa ? 'مبلغ مثبت وارد کن.' : 'Enter a positive amount with at most two decimal places.');
    }
    $display = $unlimited ? ($fa ? 'نامحدود' : 'Unlimited') :
        number_format($amount, floor($amount) == $amount ? 0 : 2).' '.(['IRT'=>'Toman','IRR'=>'Rial'][$unit] ?? $unit);
    $normalize = static fn(string $s): string => mb_strtolower(trim(preg_replace('/^[^\p{L}\p{N}]+/u', '', strtr($s, ['ي'=>'ی','ك'=>'ک']))));
    $categories = $ledger['categories'];
    $item = ['id'=>api_uuid()];
    if ($action === 'add_category') {
        foreach ($categories as $category) {
            if ($normalize($category['label']) === $normalize($title)) {
                throw new ApiException(422, 'duplicate', $fa ? 'این دسته از قبل وجود دارد.' : 'This category already exists.');
            }
        }
        $collection = 'categories';
        $item += ['label'=>$title, 'icon'=>'tag', 'target'=>$amount, 'unlimited'=>$unlimited];
        $label = ($fa ? 'دسته بودجه' : 'Budget category')." · $title · $display";
    } else {
        $date = api_date($intent['date'] ?? null, 'date') ?? api_today();
        $item += ['amount'=>$amount, 'dateISO'=>$date, 'date'=>(new DateTimeImmutable($date))->format('M j')];
        if ($action === 'add_income') {
            $collection = 'incomes';
            $item['name'] = $title;
            $kind = $fa ? 'درآمد' : 'Income';
        } elseif ($action === 'add_expense') {
            $collection = 'expenses';
            $query = $normalize(api_text($intent['category'] ?? '', 'category', 120));
            $matches = array_values(array_filter($categories, static fn($c) =>
                $query !== '' && in_array($query, [$normalize((string)$c['id']), $normalize($c['label'])], true)));
            if (count($matches) !== 1) {
                $choices = implode(', ', array_column($categories, 'label'));
                throw new ApiException(422, 'category', ($fa ? 'دسته را در درخواست مشخص کن: ' : 'Include one of these categories in your request: ').$choices);
            }
            $item += ['categoryId'=>$matches[0]['id'], 'desc'=>$title];
            $kind = ($fa ? 'هزینه' : 'Expense').' · '.$matches[0]['label'];
        } else {
            throw new ApiException(422, 'action', 'Unknown finance action.');
        }
        $label = "$kind · $title · $display · $date";
    }
    return compact('collection', 'item', 'label');
}

function chat_expense_categories(array $ledger, string $period, string $unit, bool $fa): string
{
    $labels = array_column($ledger['categories'] ?? [], 'label', 'id');
    $totals = [];
    foreach ($ledger['expenses'] ?? [] as $entry) {
        $id = $entry['categoryId'] ?? '';
        $totals[$id] = ($totals[$id] ?? 0) + (float) ($entry['amount'] ?? 0);
    }
    if (!$totals) {
        return $fa ? "در دورهٔ $period هزینه‌ای ثبت نشده." : "No expenses recorded for $period.";
    }
    arsort($totals, SORT_NUMERIC);
    $currency = ['IRT' => $fa ? 'تومان' : 'Toman', 'IRR' => $fa ? 'ریال' : 'Rial'][$unit] ?? $unit;
    $format = static fn ($value) => number_format($value, floor($value) == $value ? 0 : 2)." $currency";
    $lines = [$fa ? "بیشترین هزینه‌ها در $period" : "Top spending categories for $period"];
    foreach (array_slice($totals, 0, 5, true) as $id => $amount) {
        $label = $labels[$id] ?? ($fa ? 'بدون دسته' : 'Uncategorized');
        $lines[] = $label.' — '.$format($amount);
    }
    $lines[] = ($fa ? 'کل هزینه‌ها' : 'All expenses').' — '.$format(array_sum($totals));
    return implode("\n", $lines);
}
