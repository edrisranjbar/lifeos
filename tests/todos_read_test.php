<?php
require_once __DIR__.'/../lib/api_router.php';
$db=new PDO('sqlite::memory:');
$db->exec('CREATE TABLE app_state(user_id INTEGER,state_key TEXT,state_value TEXT)');
$insert=$db->prepare('INSERT INTO app_state VALUES (?,?,?)');
$insert->execute([1,'edi_timezone_v1','Asia/Tehran']);
$insert->execute([1,'edi_todos_v1',json_encode(['tasks'=>[
    ['id'=>'a','due'=>'2026-12-21','done'=>true,'repeat'=>'Daily','nextId'=>'b','completedAt'=>strtotime('2026-12-22 21:00 UTC')*1000],
    ['id'=>'b','due'=>'2026-12-24','repeat'=>'Daily','skipFriday'=>true],
    ['id'=>'c','due'=>'2026-12-23','title'=>'Review','repeat'=>'Monthly'],
]])]);
$read=fn($q)=>api_dispatch($db,'GET','todos',[],$q)[0];
assert($read(['view'=>'completed_on','date'=>'2026-12-23'])['tasks'][0]['nextId']==='b');
assert($read(['view'=>'due','date'=>'2026-12-23'])['count']===1);
assert($read(['view'=>'today','date'=>'2026-12-25'])['count']===1);
assert($read(['view'=>'open','repeat'=>'recurring'])['count']===2);
assert($read(['q'=>'review'])['count']===1);
assert(api_dispatch($db,'GET','todos/a')[0]['done']);
try {api_dispatch($db,'POST','todos');assert(false);} catch(ApiException $e){assert($e->status===405);}
$GLOBALS['life_os_request_user_id']=2;
assert($read([])['count']===0);
echo "To-do tests passed\n";
