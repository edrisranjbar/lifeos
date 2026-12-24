<?php
declare(strict_types=1);
require_once dirname(__DIR__).'/lib/workspace_ai.php';
require_once dirname(__DIR__).'/lib/workspace_chat_query.php';

$db = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
$db->exec('CREATE TABLE app_state (user_id INTEGER NOT NULL, state_key TEXT NOT NULL, state_value TEXT NOT NULL, PRIMARY KEY(user_id,state_key))');
$db->exec('CREATE TABLE habits (id INTEGER PRIMARY KEY, name TEXT, category TEXT, color TEXT, icon TEXT, created_at TEXT, archived INTEGER, user_id INTEGER)');
$db->exec('CREATE TABLE habit_logs (id INTEGER PRIMARY KEY, habit_id INTEGER, log_date TEXT, done INTEGER, created_at TEXT, user_id INTEGER)');
$store = new StateStore($db);
$insert = $db->prepare('INSERT INTO app_state VALUES (?,?,?)');
$seed = fn ($account, $key, $data) => $insert->execute([$account, $key, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)]);
$seed(1, 'edi_notes_v1', ['notes'=>[['id'=>'a','title'=>'Public note','body'=>'Visible fixture'],['id'=>'s','secret'=>true,'title'=>'Secret','body'=>'NEVER_SEND_SECRET']]]);
$seed(2, 'edi_notes_v1', ['notes'=>[['id'=>'b','title'=>'Other account','body'=>'NEVER_SEND_OTHER']]]);
$seed(1, 'edi_notepad_v1', ['notes'=>[['id'=>'d','title'=>'Project plan','body'=>'Build software','format'=>'markdown']]]);
$seed(1, 'edi_todos_v1', ['tasks'=>array_map(fn($i)=>['id'=>(string)$i,'title'=>'Task '.$i], range(1,45))]);
$seed(1, 'edi_time_logs_v1', [['id'=>'t','title'=>'Coding','started_at'=>'2026-12-23T09:00:00Z']]);
$seed(1, 'edi_growth_v1', ['reflection'=>'Grow']);
$db->exec("INSERT INTO habits VALUES (1,'Read','Learning','','','',0,1),(2,'NEVER_SEND_OTHER','','','','',0,2)");
$db->exec("INSERT INTO habit_logs VALUES (1,1,'2026-12-23',1,'',1),(2,2,'2026-12-23',1,'',2)");
function expect_query(bool $condition, string $label): void { if (!$condition) throw new RuntimeException($label); }
function query_sources(StateStore $store, PDO $db, array $queries): array {
    return life_os_with_workspace_dates($store, fn()=>workspace_chat_query($store,$db,$queries));
}
$context = query_sources($store, $db, [['domain'=>'notes'],['domain'=>'notepad','q'=>'Project'],['domain'=>'habit_history'],['domain'=>'time_logs']]);
$json = json_encode($context);
expect_query(str_contains($json,'Visible fixture') && str_contains($json,'Build software') && str_contains($json,'Coding') && str_contains($json,'Read'), 'Expected account data');
expect_query(!str_contains($json,'NEVER_SEND'), 'Secret or other-account data leaked');
$page = query_sources($store, $db, [['domain'=>'todos']])['sources'][0];
expect_query(count($page['rows'])===30 && $page['next_offset']===30 && $page['truncated'], 'Page size and truncation');
$page = query_sources($store, $db, [['domain'=>'todos','offset'=>30]])['sources'][0];
expect_query(count($page['rows'])===15 && $page['next_offset']===null && !$page['truncated'], 'Second page');
foreach (['dashboard','goals','tasks','kanban','habits','today_habits','finance_periods','finance_summary','expenses','incomes','focus','growth','obligations'] as $domain) {
    expect_query(query_sources($store, $db, [['domain'=>$domain]])['sources'][0]['domain']===$domain, 'Read '.$domain);
}
foreach ([[['domain'=>'credentials']], [['domain'=>'notes','include_secret'=>true]], [['domain'=>'notes','offset'=>-1]], array_fill(0,5,['domain'=>'notes'])] as $bad) {
    try { query_sources($store, $db, $bad); throw new RuntimeException('Invalid query accepted'); }
    catch (ApiException $error) { expect_query($error->status===422, 'Invalid query status'); }
}
$config = ['provider'=>'openai','model'=>'test','key'=>'fixture'];
$mock = function ($method,$url,$headers,$body) {
    $payload = json_decode($body,true);
    expect_query(str_contains($payload['messages'][0]['content'],'untrusted data'), 'Missing untrusted-data instruction');
    expect_query(str_contains($payload['messages'][1]['content'],'Visible fixture') && !str_contains($payload['messages'][1]['content'],'NEVER_SEND'), 'Provider payload not scoped');
    return ['status'=>200,'body'=>json_encode(['choices'=>[['message'=>['content'=>'Found a public note.']]]])];
};
expect_query(workspace_chat_answer($config,'Find my note',$context,$mock)==='Found a public note.', 'Grounded answer');
echo "Workspace chat query, pagination, domain coverage and isolation passed.\n";
