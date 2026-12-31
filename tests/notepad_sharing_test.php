<?php

declare(strict_types=1);

require_once dirname(__DIR__).'/lib/schema.php';
require_once dirname(__DIR__).'/lib/state_store.php';
require_once dirname(__DIR__).'/lib/notepad_shares.php';

$db = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
$db->exec('CREATE TABLE app_state (user_id INTEGER NOT NULL, state_key TEXT NOT NULL, state_value TEXT NOT NULL, PRIMARY KEY(user_id,state_key))');
$db->exec('CREATE TABLE app_users (id INTEGER PRIMARY KEY, username TEXT, active INTEGER NOT NULL)');
$db->exec('CREATE TABLE notepad_revisions (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, note_id TEXT, title TEXT, snapshot TEXT, content_hash TEXT, event TEXT, created_at TEXT)');
life_os_schema_notepad_shares($db);
$db->exec("INSERT INTO app_users VALUES (1,'owner',1),(2,'recipient',1),(3,'person@example.test',1),(4,'inactive',0)");
$book = [
    'notes' => [
        ['id'=>'same-id','title'=>'Visible note','body'=>'# Shared','format'=>'markdown','updatedAt'=>1,'internal'=>'untouched'],
        ['id'=>'private-note','title'=>'Private note','body'=>'Never share this','format'=>'html','updatedAt'=>2],
    ],
    'sort'=>'manual','activeId'=>'same-id','opaque'=>(object) [],
];
$otherBook = ['notes'=>[['id'=>'same-id','title'=>'Own note','body'=>'Independent','format'=>'markdown','updatedAt'=>3]]];
$raw = json_encode($book, JSON_THROW_ON_ERROR);
$otherRaw = json_encode($otherBook, JSON_THROW_ON_ERROR);
$insert = $db->prepare('INSERT INTO app_state VALUES (?, ?, ?)');
$insert->execute([1,'edi_notepad_v1',$raw]);
$insert->execute([2,'edi_notepad_v1',$otherRaw]);
$shares = new NotepadShares($db);
$checks = 0;
function check(bool $value, string $label): void { global $checks; if (!$value) throw new RuntimeException('FAIL: '.$label); $checks++; }
function fails(callable $fn, int $status, string $label): void { try { $fn(); } catch (ApiException $error) { check($error->status === $status, $label.': '.$error->status); return; } throw new RuntimeException('FAIL: '.$label); }
function create(NotepadShares $shares, int $owner, string $mode, string $id='same-id'): array { return $shares->create($owner,['action'=>'create','noteId'=>$id,'mode'=>$mode],null); }
function readShare(NotepadShares $shares, string $token): array { return $shares->access(null,['action'=>'read','token'=>$token]); }

check($shares->listForOwner(1,'same-id') === [], 'Existing notes private by default');
check(notepad_invite_transport([]) === null, 'No outbound email transport by default');
fails(fn()=>create($shares,2,'edit','private-note'), 404, 'Cannot grant a note in another owner workspace');
fails(fn()=>create($shares,1,'admin'), 422, 'Invalid permissions rejected');
fails(fn()=>create($shares,1,'edit','wrong'), 404, 'Missing note denied');
fails(fn()=> $shares->access(null,['action'=>'read','id'=>str_repeat('1',32)]), 401, 'Claimed access requires sign-in');
fails(fn()=> readShare($shares,str_repeat('1',64)),404,'Wrong token denied');
$read = create($shares,1,'read');
$edit = create($shares,1,'edit');
$token = $read['token'];
$id = $read['grant']['id'];
$editToken = $edit['token'];
check(strlen($token) === 64 && $editToken !== $token, 'Independent 256-bit capabilities');
$dbGrant = $db->query("SELECT * FROM notepad_shares WHERE mode='read'")->fetch();
check($dbGrant['token_hash'] === hash('sha256',$token) && !str_contains(json_encode($dbGrant),$token), 'Only hash persisted');
$view = readShare($shares,$token);
check(array_keys($view) === ['id','mode','note','revision'] && array_keys($view['note']) === ['id','title','body','format','updatedAt'], 'Response only selected note fields and access');
check($view['note']['body'] === '# Shared' && !str_contains(json_encode($view),'Never share this'), 'No private note leakage');
check(!str_contains(json_encode($shares->listForOwner(1,'same-id')),$token), 'Grant list never exposes token');
check($shares->listForOwner(2,'same-id') === [], 'Same note ID in different account has no grants');
fails(fn()=> $shares->access(2,['action'=>'read','id'=>$id]),404,'Public grant ID alone never authorizes');
fails(fn()=> $shares->access(null,['action'=>'read','token'=>$token,'id'=>$id]),404,'Ambiguous capability rejected');
fails(fn()=> $shares->access(null,['action'=>'update','token'=>$token,'revision'=>$view['revision'],'body'=>'Not allowed']),403,'Read only cannot write');
fails(fn()=> $shares->revoke(2,$id),404,'Other account cannot revoke');
$current = readShare($shares,$editToken);
fails(fn()=> $shares->access(null,['action'=>'update','token'=>$editToken,'revision'=>$current['revision'],'noteId'=>'private-note','body'=>'Not allowed']),422,'Cannot direct update to other note');
fails(fn()=> $shares->access(null,['action'=>'update','token'=>$editToken,'revision'=>$current['revision'],'format'=>'binary']),422,'Only supported document formats');
fails(fn()=> $shares->access(null,['action'=>'update','token'=>$editToken,'revision'=>$current['revision'],'body'=>str_repeat('a',100001)]),422,'Update length bounded');
$updated = $shares->access(null,['action'=>'update','token'=>$editToken,'revision'=>$current['revision'],'body'=>'Updated content','title'=>'Edited title']);
check($updated['note']['title']==='Edited title' && $updated['note']['format']==='markdown','Edit updates target title/body only and preserves format');
check($updated['revision'] !== $current['revision'], 'Shared write changes revision');
fails(fn()=> $shares->access(null,['action'=>'update','token'=>$editToken,'revision'=>$current['revision'],'body'=>'Stale']),409,'Concurrent shared write conflict');
$store = new StateStore($db);
fails(fn()=> $store->compareAndSwap('edi_notepad_v1',$raw,hash('sha256',$raw)),409,'Owner whole-book stale writes cannot undo guest edits');
$saved = json_decode($store->raw('edi_notepad_v1'));
check($saved->notes[1]->body==='Never share this' && $saved->notes[0]->internal==='untouched' && $saved->opaque instanceof stdClass,'Other notes, unknown metadata and document containers unchanged');
check($db->query("SELECT state_value FROM app_state WHERE user_id=2")->fetchColumn()===$otherRaw,'Cross-owner same ID never altered');
check((int)$db->query("SELECT COUNT(*) FROM notepad_revisions WHERE user_id=1 AND note_id='same-id'")->fetchColumn()===2,'Before/after owner history captured');
$rev = hash('sha256',$store->raw('edi_notepad_v1'));
$book['notes'][0]['title']='Owner edited';
$store->compareAndSwap('edi_notepad_v1',json_encode($book,JSON_THROW_ON_ERROR),$rev);
fails(fn()=> $shares->access(null,['action'=>'update','token'=>$editToken,'revision'=>$updated['revision'],'body'=>'Stale after owner']),409,'Concurrent owner changes conflict');
$shares->revoke(1,$id);
fails(fn()=> readShare($shares,$token),404,'Explicit revocation blocks reads');
check($db->query("SELECT token_hash FROM notepad_shares WHERE mode='read'")->fetchColumn()===null,'Revocation removes token hash');
// Deletion and re-creation/restore cannot revive old share: same state transaction revokes it permanently.
$deletedBook=$book; array_shift($deletedBook['notes']);
$rev=hash('sha256',$store->raw('edi_notepad_v1'));
$rev=$store->compareAndSwap('edi_notepad_v1',json_encode($deletedBook,JSON_THROW_ON_ERROR),$rev);
fails(fn()=> readShare($shares,$editToken),404,'Deleted note denies public token');
$store->compareAndSwap('edi_notepad_v1',json_encode($book,JSON_THROW_ON_ERROR),$rev);
fails(fn()=> readShare($shares,$editToken),404,'Restoring an ID never revives old tokens');

// Email transport is a controlled fake; the token is only delivered to the verified mailbox, never owner API.
$emailInput=['action'=>'create','noteId'=>'same-id','mode'=>'edit','email'=>'person@EXAMPLE.TEST'];
fails(fn()=> $shares->create(1,$emailInput,null),503,'No transport means no invitation');
$faulty=['action'=>'create','noteId'=>'same-id','mode'=>'read','email'=>"person@example.test\r\nBcc: extra@example.test"];
fails(fn()=> $shares->create(1,$faulty,static fn()=>true),422,'Mail header injection blocked');
$deliveries=[];
$deliver=static function(string $address,string $value) use (&$deliveries): bool { $deliveries[]=[$address,$value]; return true; };
$invitation=$shares->create(1,$emailInput,$deliver);
$claimToken=$deliveries[0][1]; $claimId=$invitation['grant']['id'];
check($deliveries[0][0]==='person@example.test' && !array_key_exists('token',$invitation) && $invitation['grant']['status']==='pending','Email-specific token sent only to normalized intended mailbox');
fails(fn()=> readShare($shares,$claimToken),404,'Pending email token not a public capability');
fails(fn()=> $shares->access(null,['action'=>'claim','token'=>$claimToken]),401,'Anonymous account cannot claim');
fails(fn()=> $shares->access(3,['action'=>'read','id'=>$claimId]),404,'Matching username alone does not grant access');
fails(fn()=> $shares->access(4,['action'=>'claim','token'=>$claimToken]),404,'Inactive account cannot claim');
$claimed=$shares->access(2,['action'=>'claim','token'=>$claimToken]);
check($claimed['note']['id']==='same-id' && $claimed['id']===$claimId,'Authenticated recipient with mailbox token claims note');
fails(fn()=> $shares->access(3,['action'=>'claim','token'=>$claimToken]),404,'Invite token single use');
fails(fn()=> $shares->access(3,['action'=>'read','id'=>$claimId]),404,'Claimed note denies different signed-in account');
check($shares->access(2,['action'=>'read','id'=>$claimId])['mode']==='edit','Claim persists for authenticated account ID');
check($shares->listForRecipient(2)===[['id'=>$claimId,'mode'=>'edit','title'=>'Owner edited']] && $shares->listForRecipient(3)===[],'Recipient listing scoped to authenticated grant IDs');
$shares->access(2,['action'=>'update','id'=>$claimId,'revision'=>$claimed['revision'],'body'=>'Recipient edit']);
check(json_decode($store->raw('edi_notepad_v1'),true)['notes'][0]['body']==='Recipient edit','Claimed edit writes owner note only');
$db->exec('UPDATE app_users SET active=0 WHERE id=2');
fails(fn()=> $shares->access(2,['action'=>'read','id'=>$claimId]),404,'Inactive account access denied');
$db->exec('UPDATE app_users SET active=1 WHERE id=2');
$shares->revoke(1,$claimId);
check($shares->listForRecipient(2)===[],'Revoked email grant removed from recipient listing');
fails(fn()=> $shares->access(2,['action'=>'read','id'=>$claimId]),404,'Revoked email grant inaccessible');
$expired=$shares->create(1,$emailInput,$deliver);
$db->prepare('UPDATE notepad_shares SET expires_at = 0 WHERE id = ?')->execute([$expired['grant']['id']]);
fails(fn()=> $shares->access(2,['action'=>'claim','token'=>$deliveries[1][1]]),404,'Expired invite cannot claim');
fails(fn()=> $shares->create(1,$emailInput,static fn()=>false),503,'Delivery failure reports error and revokes pending token');
check($shares->listForOwner(1,'same-id')===[],'Failed email transport creates no usable grant');
// Rich document data is schema-validated on every browser and recipient write.
$richGrant = create($shares,1,'edit');
$richCurrent = readShare($shares,$richGrant['token']);
$editPayload=['action'=>'update','token'=>$richGrant['token'],'revision'=>$richCurrent['revision']];
$png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+xrZsAAAAASUVORK5CYII=';
$paragraph=['type'=>'paragraph','content'=>[['type'=>'text','text'=>'Styled body','marks'=>[['type'=>'bold'],['type'=>'textStyle','attrs'=>['fontFamily'=>'Vazirmatn','fontSize'=>'14pt']]]]]];
$table=['type'=>'table','content'=>[['type'=>'tableRow','content'=>[['type'=>'tableHeader','attrs'=>['colspan'=>1,'rowspan'=>1,'colwidth'=>null,'align'=>'center'],'content'=>[['type'=>'paragraph']]],['type'=>'tableCell','attrs'=>['colspan'=>1,'rowspan'=>1,'colwidth'=>null,'align'=>null],'content'=>[['type'=>'paragraph']]]]]]];
$doc=['type'=>'doc','content'=>[$paragraph,$table,['type'=>'image','attrs'=>['src'=>$png,'alt'=>'fixture','title'=>null,'width'=>1,'height'=>1]]]];
$richBody = json_encode($doc, JSON_THROW_ON_ERROR);
notepad_validate_rich($richBody);
check(true,'Supported styles, tables and actual bounded raster accepted');
fails(fn()=> $shares->access(null,$editPayload+['format'=>'html','body'=>'<script>bad</script>']),422,'Recipient cannot convert a note to raw HTML');
$invalidDocs = [
    ['type'=>'doc','content'=>[['type'=>'table','content'=>[['type'=>'tableRow','content'=>[['type'=>'tableCell','attrs'=>['colspan'=>1,'rowspan'=>1,'colwidth'=>null,'align'=>'url(https://example.test)'],'content'=>[['type'=>'paragraph']]]]]]]]],
    ['type'=>'doc','content'=>[['type'=>'image','attrs'=>['src'=>'https://example.test/image.png']]]],
    ['type'=>'doc','content'=>[['type'=>'image','attrs'=>['src'=>'data:image/svg+xml;base64,PHN2Zy8+']]]],
    ['type'=>'doc','content'=>[['type'=>'image','attrs'=>['src'=>str_replace('image/png','image/jpeg',$png)]]]],
    ['type'=>'doc','content'=>[['type'=>'image','attrs'=>['src'=>'data:image/png;base64,'.base64_encode('not PNG')]]]],
    ['type'=>'doc','content'=>[...$doc['content'],$doc['content'][2],$doc['content'][2]]],
    ['type'=>'doc','content'=>[['type'=>'paragraph','attrs'=>['onclick'=>'bad']]]],
    ['type'=>'doc','content'=>[['type'=>'script','attrs'=>['src'=>'https://example.test']]]],
    ['type'=>'doc','content'=>[['type'=>'paragraph','content'=>[['type'=>'text','text'=>'bad','marks'=>[['type'=>'link','attrs'=>['href'=>'javascript:alert(1)']]]]]]]],
    ['type'=>'doc','content'=>[['type'=>'paragraph','content'=>[['type'=>'text','text'=>'bad','marks'=>[['type'=>'textStyle','attrs'=>['fontFamily'=>'url(https://example.test)','fontSize'=>'1000px']]]]]]]],
    ['type'=>'doc','content'=>[['type'=>'paragraph','content'=>[['type'=>'text','text'=>'bad','marks'=>[['type'=>'link','attrs'=>['href'=>'https://example.test','target'=>'_blank','rel'=>null]]]]]]]],
];
foreach ($invalidDocs as $bad) {
    $badBody=json_encode($bad,JSON_THROW_ON_ERROR);
    fails(fn()=>notepad_validate_rich($badBody),422,'Unsafe rich content rejected');
    fails(fn()=> $shares->access(null,$editPayload+['format'=>'rich','body'=>$badBody]),422,'Guest cannot store invalid rich content');
    $invalidBook=$book; $invalidBook['notes'][0]['format']='rich'; $invalidBook['notes'][0]['body']=$badBody;
    fails(fn()=> $store->compareAndSwap('edi_notepad_v1',json_encode($invalidBook,JSON_THROW_ON_ERROR),hash('sha256',$store->raw('edi_notepad_v1'))),422,'Owner state write rejects invalid rich content');
}
$richSaved=$shares->access(null,$editPayload+['format'=>'rich','body'=>$richBody]);
check($richSaved['note']['format']==='rich' && $richSaved['note']['body']===$richBody,'Recipient can convert Markdown into a validated rich document');
fails(fn()=> $shares->access(null,['action'=>'update','token'=>$richGrant['token'],'revision'=>$richSaved['revision'],'format'=>'markdown','body'=>'downgrade']),422,'Recipient cannot downgrade rich format');
$noChange=$shares->access(null,['action'=>'update','token'=>$richGrant['token'],'revision'=>$richSaved['revision']]);
check($noChange['revision']===$richSaved['revision'],'No-op share update preserves revision');
$shares->revoke(1,$richGrant['grant']['id']);
$new=create($shares,1,'read');
$db->exec('UPDATE app_users SET active=0 WHERE id=1');
fails(fn()=> readShare($shares,$new['token']),404,'Disabled owner shares cannot be accessed');
echo "PASS: $checks note share security checks\n";
