<?php
declare(strict_types=1);

/** Standalone To-do occurrences, scoped to the authenticated workspace. */
function todos_read(StateStore $store, ?string $id, array $query): array
{
    api_fields($query, $id === null ? ['view', 'date', 'repeat', 'list_id', 'q'] : []);
    $day = api_date($query['date'] ?? null, 'date') ?? api_today();
    $zone = new DateTimeZone(life_os_effective_dates()['timezone']);
    $friday = (new DateTimeImmutable($day, $zone))->format('N') === '5';
    $view = $query['view'] ?? 'all';
    $repeat = $query['repeat'] ?? 'any';
    if (!in_array($view, ['all','open','today','due','completed','completed_on'], true)
        || !in_array($repeat, ['any','recurring','daily','weekly','monthly','none'], true)) {
        throw new ApiException(422, 'validation_error', 'Invalid To-do view or repeat filter.');
    }
    $data = $store->get('edi_todos_v1', ['lists'=>[], 'tasks'=>[]]);
    $lists = [];
    foreach ($data['lists'] ?? [] as $list) {
        if (isset($list['id'])) $lists[$list['id']] = $list['name'] ?? '';
    }
    $rows = [];
    foreach ($data['tasks'] ?? [] as $item) {
        if (!isset($item['id']) || ($id !== null && $item['id'] !== $id)) continue;
        $task = array_intersect_key($item, array_flip(['id','title','notes','priority','listId','due','subtasks',
            'createdAt','updatedAt','completedAt','nextId','anchorDay']));
        $task['list_name'] = $lists[$item['listId'] ?? ''] ?? null;
        $task['done'] = $done = ($item['done'] ?? false) === true;
        $task['skipFriday'] = ($item['skipFriday'] ?? false) === true;
        $task['repeat'] = $item['repeat'] ?? null;
        $due = $item['due'] ?? '';
        $task['completed_on'] = $done && is_numeric($item['completedAt'] ?? null)
            ? (new DateTimeImmutable('@'.intdiv((int)$item['completedAt'],1000)))->setTimezone($zone)->format('Y-m-d')
            : null;
        if ($id !== null) return $task;
        $matches = match ($view) {
            'today' => !$done && $due !== '' && $due <= $day && !($friday && $task['skipFriday']),
            'due' => $due === $day,
            'open' => !$done,
            'completed' => $done,
            'completed_on' => $task['completed_on'] === $day,
            default => true,
        };
        if (!$matches) continue;
        $frequency = strtolower($task['repeat'] ?: 'none');
        if ($repeat === 'recurring' ? $frequency === 'none' : ($repeat !== 'any' && $repeat !== $frequency)) continue;
        if (isset($query['list_id']) && ($item['listId'] ?? '') !== $query['list_id']) continue;
        $search = implode("\n", [$item['title'] ?? '', $item['notes'] ?? '', ...array_column($item['subtasks'] ?? [], 'title')]);
        if (($query['q'] ?? '') !== '' && stripos($search, $query['q']) === false) continue;
        $rows[] = $task;
    }
    if ($id !== null) throw new ApiException(404, 'not_found', 'To-do not found.');
    return ['date'=>$day, 'timezone'=>$zone->getName(), 'count'=>count($rows), 'lists'=>(object)$lists, 'tasks'=>$rows];
}
