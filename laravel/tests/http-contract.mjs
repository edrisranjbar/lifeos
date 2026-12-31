import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const base = new URL(process.env.LIFEOS_TEST_URL || 'http://127.0.0.1:39181');
assert(base.host.startsWith('127.0.0.1:'), 'Use a loopback-only disposable test server.');
const owner = 'migration-fixture';
const secret = 'fixture-password-only';
const bearer = 'Bearer fixture-only-token-at-least-thirty-two-bytes';
let checks = 0;
const accounts = { owner: new Map(), other: new Map(), parallel: new Map() };

async function request(path, { session, method = 'GET', body, csrf, token, want = 200, json = true } = {}) {
    const headers = {};
    if (json) headers.Accept = 'application/json';
    if (csrf) headers['X-CSRF-Token'] = csrf;
    if (token) headers.Authorization = token;
    const jar = accounts[session];
    if (jar?.size) headers.Cookie = [...jar.entries()].map(([key, val]) => key + '=' + val).join('; ');
    if (body !== undefined && !(body instanceof FormData) && !(body instanceof URLSearchParams)) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(body);
    }
    const response = await fetch(new URL(path, base), { method, headers, body, redirect: 'manual' });
    if (jar) for (const cookie of response.headers.getSetCookie()) {
        const [part] = cookie.split(';');
        const i = part.indexOf('=');
        jar.set(part.slice(0, i), part.slice(i + 1));
    }
    const text = await response.text();
    assert.equal(response.status, want, method + ' ' + path + ' → ' + text.slice(0, 250));
    checks++;
    return { response, text, data: response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) : null };
}

async function login(session, username, password, redirect = '/') {
    const page = await request('/login.php', { session, json: false });
    assert(page.response.headers.get('content-security-policy')?.includes("frame-ancestors 'self'"));
    assert(page.response.headers.get('content-security-policy')?.includes("script-src 'self';"));
    const token = page.text.match(/name="_token" value="([^"]+)"/)?.[1];
    assert(token && token.length > 12);
    const auth = await request('/login.php', { session, method: 'POST', json: false, want: 302,
        body: new URLSearchParams({ username, password, redirect, _token: token }) });
    assert.equal(new URL(auth.response.headers.get('location'), base).origin, base.origin);
    return (await request('/state.php', { session })).data;
}

for (const path of ['state.php','users.php','credentials.php','habittify/api.php','kanban.php','finance-obligations.php','notepad-history.php','notepad-shares.php','mail.php','weather.php','attachments.php','time-logs.php']) {
    await request('/' + path, { want: 401 });
}
await request('/api/v1/health', { want: 401 });
await request('/api/v1/health', { token: 'Bearer invalid', want: 401 });
assert.deepEqual((await request('/api/v1/health', { token: bearer })).data, { data: { ok: true, version: 1 } });
await request('/api/v1/health', { token: bearer, method: 'POST', want: 405 });
await request('/login.php', { method:'POST', json:false, want:403, body:new URLSearchParams({username:owner,password:secret}) });
assert.equal((await request('/logout.php', {want:405})).response.headers.get('allow'), 'POST');

const first = await login('owner', owner, secret, '//example.invalid');
assert.equal(first.user_id, 1);
assert.equal(first.default_timezone, 'America/New_York');
const auth = { session: 'owner', csrf:first.csrf };
await request('/', { ...auth, json:false });
for (const module of 'calendar finance goals growth habittify kanban notepad notes settings todo'.split(' ')) {
    for (const suffix of ['', '/', '/index.html']) {
        const {response} = await request('/' + module + suffix, {...auth, json:false, want:302});
        assert.equal(new URL(response.headers.get('location'), base).hash, '#/' + module);
    }
}
const bookmark = await request('/kanban/index.html?boardId=12&cardId=34', {...auth, json:false, want:302});
assert.equal(new URL(bookmark.response.headers.get('location'), base).hash, '#/kanban?boardId=12&cardId=34');
for (const removed of ['config.php', 'server.php', 'auth.php', 'api_auth.php', 'api.php']) {
    await request('/' + removed, { ...auth, want:404 });
}
await request('/assets/i18n/fa.json', auth);
const french = await request('/assets/i18n/fr.json', auth);
assert.match(french.response.headers.get('content-type'), /application\/json/i);
await request('/assets/i18n/de.json', {...auth,want:404});
await request('/assets/package.json', {...auth,want:404});
await request('/assets/dates.js', {...auth, json:false});
if (process.env.LIFEOS_TEST_VUE_ASSETS === '1') {
    const loginPage = await request('/login.php', {json:false});
    assert.match(loginPage.text, /src="\/assets\/vue\/login\.mjs"/);
    const loginBundle = await request('/assets/vue/login.mjs', {json:false});
    assert.match(loginBundle.response.headers.get('content-type'), /^(?:application|text)\/javascript(?:;|$)/i);
    assert.equal(loginBundle.response.headers.get('set-cookie'), null);
    assert.equal(loginBundle.text, readFileSync(new URL('../../public_html/assets/vue/login.mjs', import.meta.url), 'utf8'));
    await request('/assets/vue-spa/entry.js', {want:401});

    const chunks = readdirSync(new URL('../../public_html/assets/vue-spa/chunks/', import.meta.url))
        .filter(name => /\.(?:js|css)$/.test(name))
        .map(name => 'assets/vue-spa/chunks/' + name);
    assert.ok(chunks.length >= 2, 'missing split SPA assets');
    for (const asset of ['assets/vue/assistant-chat-pilot.mjs',
        'assets/workspace-boot.mjs', 'assets/vue-spa/entry.js', ...chunks]) {
        const bundle = await request('/' + asset + '?v=1', {...auth, json:false});
        assert.match(bundle.response.headers.get('content-type'), asset.endsWith('.css') ? /^text\/css(?:;|$)/i : /^(?:application|text)\/javascript(?:;|$)/i);
        assert.equal(bundle.text, readFileSync(new URL('../../public_html/' + asset, import.meta.url), 'utf8'));
    }
}
const dashboard = async () => (await request('/api/v1/dashboard', {token:bearer})).data.data;
const workspaceDay = timezone => new Intl.DateTimeFormat('en-CA', {timeZone:timezone, year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());
assert.deepEqual((( { timezone, calendar, today }) => ({ timezone, calendar, today }))(await dashboard()), {
    timezone:'America/New_York', calendar:'gregorian', today:workspaceDay('America/New_York')
});
const saveDate = (key, value, revision = null, want = 200) =>
    request('/state.php', {...auth, method:'PUT', body:{key,value,revision}, want});
await saveDate('edi_timezone_v1', '+03:30', null, 422);
await saveDate('edi_calendar_v1', 'invalid', null, 422);
await saveDate('edi_timezone_v1', 'Pacific/Kiritimati');
await saveDate('edi_calendar_v1', 'jalali');
const defaultBudgetKey = 'daramd_budget_defaults_v1';
const validBudgetTemplate = JSON.stringify({GBP:[{id:'food',label:'Food',target:100}]});
await saveDate(defaultBudgetKey, JSON.stringify({GBP:[{id:'food',label:'Food',target:-1}]}), null, 422);
await saveDate(defaultBudgetKey, validBudgetTemplate);
await saveDate(defaultBudgetKey, validBudgetTemplate, null, 409);

const changedDates = await dashboard();
assert.equal(changedDates.timezone, 'Pacific/Kiritimati');
assert.equal(changedDates.calendar, 'jalali');
assert.equal(changedDates.today, workspaceDay('Pacific/Kiritimati'));
const anotherSession = await login('parallel', owner, secret);
assert.equal(anotherSession.default_timezone, 'America/New_York');
assert.equal(anotherSession.data.edi_timezone_v1, 'Pacific/Kiritimati');
assert.equal(anotherSession.data.edi_calendar_v1, 'jalali');
assert.equal(anotherSession.data[defaultBudgetKey], validBudgetTemplate);
await request('/state.php', {session:'parallel', csrf:anotherSession.csrf, method:'PUT', want:422,
    body:{key:'edi_timezone_v1', value:'invalid', revision:anotherSession.revisions.edi_timezone_v1}});
await request('/state.php', {session:'parallel', csrf:anotherSession.csrf, method:'PUT',
    body:{key:'edi_timezone_v1', value:'system', revision:anotherSession.revisions.edi_timezone_v1}});
assert.equal((await dashboard()).timezone, 'America/New_York');
await request('/habittify/api.php?route=habits', auth);
await request('/mail.php?view=settings', auth);
await request('/notepad-history.php', auth);
await request('/finance-obligations.php', auth);
await request('/credentials.php', auth);
assert.equal((await request('/kanban.php', {...auth, want:405})).response.headers.get('allow'), 'POST');
await request('/mail.php', {session:'owner', method:'POST', want:403, body:{action:'disconnect'}});
await request('/weather.php', {...auth, method:'POST', want:405});
await request('/storage/private/config.php', {...auth, want:404});

const value = JSON.stringify({notes: [
    {id:'private-demo', title:'private-only', body:'hidden', secret:true, updated:1},
    {id:'public-demo', title:'public-demo', body:'body', secret:false, updated:2},
], connections:[]});
await request('/state.php', { session:'owner', method:'PUT', want:403, body:{ key:'edi_notes_v1', value, revision:null } });
const rev = first.revisions.edi_notes_v1 ?? null;
await request('/state.php', { ...auth, method:'PUT', body:{ key:'edi_notes_v1', value, revision:rev } });
await request('/state.php', { ...auth, method:'PUT', want:409, body:{ key:'edi_notes_v1', value:'{}', revision:rev } });

const validNotesState = (await request('/state.php', auth)).data;
for (const invalid of ['{broken', 'null', '[]', '{}', '{"notes":{}}', '{"notes":[false]}', '{"notes":[{"0":"invalid"}]}']) {
    await saveDate('edi_notes_v1', invalid, validNotesState.revisions.edi_notes_v1, 422);
}
const afterInvalidNotes = (await request('/state.php', auth)).data;
assert.equal(afterInvalidNotes.data.edi_notes_v1, value);
assert.equal(afterInvalidNotes.revisions.edi_notes_v1, validNotesState.revisions.edi_notes_v1);
// An invalid write to a missing document cannot reserve a row/revision.
const beforeInvalidDraft = (await request('/state.php', auth)).data;
await saveDate('edi_goals_drafts_v1', '[1]', beforeInvalidDraft.revisions.edi_goals_drafts_v1 ?? null, 422);
const afterInvalidDraft = (await request('/state.php', auth)).data;
assert.equal(afterInvalidDraft.data.edi_goals_drafts_v1, beforeInvalidDraft.data.edi_goals_drafts_v1);
assert.equal(afterInvalidDraft.revisions.edi_goals_drafts_v1, beforeInvalidDraft.revisions.edi_goals_drafts_v1);

const notes = await request('/api/v1/notes', { token: bearer });
assert.deepEqual(notes.data.data.map(x=>x.id), ['public-demo']);
await request('/api/v1/notes?include_secret=1', { token: bearer, want:403 });

const username = 'second-migration-fixture';
const password = 'another-fixture-only-password';
const created = await request('/users.php', { ...auth, method:'POST', want:201,
    body:{action:'create',username,password,confirm_password:password,current_password:secret} });
const second = await login('other', username, password);
const members = (await request('/users.php', auth)).data.users;
const member = members.find(user => user.id === created.data.id);
assert.equal(member.role, 'user', 'New accounts are members');
const own = (await request('/credentials.php', {...auth})).data;
const memberAuth = {session:'other', csrf: second.csrf};
await request('/users.php', {...memberAuth, want:403});
await request('/users.php', {...memberAuth, method:'POST', want:403,
    body:{action:'update',id:own.user_id,username:owner,password,confirm_password:password,current_password:password}});
await request('/users.php', {...memberAuth, method:'POST', want:403,
    body:{action:'create',username:'unauthorized-member',password,confirm_password:password,current_password:password}});
await request('/users.php', {...auth, method:'POST', want:400,
    body:{action:'create',username:'new-admin',password,confirm_password:password,current_password:secret,role:'admin'}});
await request('/users.php', {...auth, method:'POST', want:400,
    body:{action:'update',id:created.data.id,username,current_password:secret,active:true,role:'admin'}});
await request('/users.php', {...auth, method:'POST', want:400,
    body:{action:'update',id:own.user_id,username:owner,current_password:secret,active:false}});
assert.equal((await request('/credentials.php', memberAuth)).data.role, 'user');

// Notepad shares: a public shell exposes no note, no book, and no credentials.
accounts.guest = new Map();
const publicShell = await request('/shared-note', {json:false});
assert.equal(publicShell.response.headers.get('referrer-policy'),'no-referrer');
assert.match(publicShell.response.headers.get('cache-control'), /no-store/);
assert.equal(publicShell.response.headers.get('x-frame-options'),'DENY');
assert.match(publicShell.text,/shared-note\.mjs/);
assert.equal(publicShell.response.headers.get('set-cookie'),null);
for (const path of ['/assets/shared-note.css', ...(process.env.LIFEOS_TEST_VUE_ASSETS === '1' ? ['/assets/vue/shared-note.mjs'] : [])]) {
    const asset=await request(path,{json:false});
    assert.equal(asset.response.headers.get('referrer-policy'),'no-referrer');
    assert.match(asset.response.headers.get('cache-control'), /no-store/);
    assert.equal(asset.response.headers.get('set-cookie'),null);
}
const shareSetup = (await request('/shared-note.php',{session:'guest'})).data;
assert.equal(shareSetup.authenticated,false);
assert.equal(typeof shareSetup.csrf,'string');
const guest = {session:'guest',csrf:shareSetup.csrf};
const guestShare = (body,want=200) => request('/shared-note.php',{...guest,method:'POST',body,want});
await guestShare({action:'read',token:'1'.repeat(64)},404);
await guestShare({action:'list'},401);
await request('/shared-note.php',{session:'guest',method:'POST',body:{action:'read',token:'1'.repeat(64)},want:403});
const notebook = {notes:[{id:'fixture-shared-note',title:'Shared note',body:'Selected content',format:'markdown',updatedAt:1},
    {id:'fixture-private-note',title:'Private note',body:'private notebook fixture never exposed',format:'markdown',updatedAt:2}],activeId:'fixture-shared-note',sort:'manual'};
const initialNotepad = (await request('/state.php',auth)).data;
await saveDate('edi_notepad_v1',JSON.stringify(notebook),initialNotepad.revisions.edi_notepad_v1 ?? null);
const ownerShares = '/notepad-shares.php';
const listGrants = (await request(ownerShares+'?note=fixture-shared-note',auth)).data;
assert.deepEqual(listGrants.grants,[]);
assert.equal(listGrants.emailAvailable,false);
const createShare = (mode,options={})=>request(ownerShares,{...auth,method:'POST',body:{action:'create',noteId:'fixture-shared-note',mode},want:201,...options});
await request(ownerShares,{session:'owner',method:'POST',body:{action:'create',noteId:'fixture-shared-note',mode:'read'},want:403});
await createShare('admin',{want:422});
await createShare('read',{...memberAuth,want:404});
await createShare('read',{body:{action:'create',noteId:'fixture-shared-note',mode:'read',email:'fixture@example.test'},want:503});
const readGrant=(await createShare('read')).data;
const editGrant=(await createShare('edit')).data;
assert.equal(readGrant.token.length,64);
assert.equal(editGrant.token.length,64);
assert.notEqual(readGrant.token,editGrant.token);
const sharedRead=(await guestShare({action:'read',token:readGrant.token})).data;
assert.equal(sharedRead.note.body,'Selected content');
assert.deepEqual(Object.keys(sharedRead.note),['id','title','body','format','updatedAt']);
assert(!JSON.stringify(sharedRead).includes('private notebook fixture'));
await guestShare({action:'update',token:readGrant.token,revision:sharedRead.revision,body:'forbidden'},403);
await request('/shared-note.php',{...memberAuth,method:'POST',body:{action:'read',id:editGrant.grant.id},want:404});
await request(ownerShares,{...memberAuth,method:'POST',body:{action:'revoke',id:editGrant.grant.id},want:404});
await guestShare({action:'update',token:editGrant.token,revision:sharedRead.revision,noteId:'fixture-private-note',body:'forbidden'},422);
const changedShare=(await guestShare({action:'update',token:editGrant.token,revision:sharedRead.revision,body:'Shared content edited'})).data;
assert.equal(changedShare.note.body,'Shared content edited');
assert.notEqual(changedShare.revision,sharedRead.revision);
await guestShare({action:'update',token:editGrant.token,revision:sharedRead.revision,body:'stale'},409);
const currentNotebook=(await request('/state.php',auth)).data;
assert.equal(JSON.parse(currentNotebook.data.edi_notepad_v1).notes[1].body,notebook.notes[1].body);
await request(ownerShares,{...auth,method:'POST',body:{action:'revoke',id:readGrant.grant.id}});
await guestShare({action:'read',token:readGrant.token},404);
const withoutSharedNote={...notebook,notes:[notebook.notes[1]],activeId:'fixture-private-note'};
await saveDate('edi_notepad_v1',JSON.stringify(withoutSharedNote),currentNotebook.revisions.edi_notepad_v1);
await guestShare({action:'read',token:editGrant.token},404);
const afterDeletion=(await request('/state.php',auth)).data;
await saveDate('edi_notepad_v1',JSON.stringify(notebook),afterDeletion.revisions.edi_notepad_v1);
await guestShare({action:'read',token:editGrant.token},404);
assert(!JSON.stringify((await request(ownerShares+'?note=fixture-shared-note',auth)).data).includes(editGrant.token));


const chatPath = '/assistant-chat.php/';
const chat = (action, body, options = {}) => request(chatPath + action, {...auth, method:'POST', body, ...options});
await request(chatPath+'message', {method:'POST',body:{message:'Show my tasks'},want:401});
await chat('message',{message:'Show my tasks'},{csrf:null,want:403});
await chat('message',{message:'Show my tasks'},{want:403});
const configureChat = options => request('/finance-analysis.php',{...options,method:'POST',
    body:{action:'save',key:'fixture',model:'test/chat',baseUrl:'https://example.org/v1'}});
await configureChat(auth);
// Settings belong to the account, not the session, and the key never comes back.
const aiSettings = async session => (await request('/finance-analysis.php',{session})).data;
const savedAi = await aiSettings('owner');
assert.deepEqual([savedAi.provider,savedAi.model,savedAi.baseUrl,savedAi.hasKey],['openai_compatible','test/chat','https://example.org/v1',true]);
assert.deepEqual(Object.keys(savedAi).sort(),['baseUrl','csrf','hasKey','model','provider','providers']);
accounts.returning = new Map();
const visit = await login('returning', owner, secret);
assert.equal((await aiSettings('returning')).model,'test/chat');
await request('/logout.php',{session:'returning',csrf:visit.csrf,method:'POST'});
await request('/finance-analysis.php',{session:'returning',want:401});
const revisit = await login('returning', owner, secret);
assert.equal((await aiSettings('returning')).hasKey,true);
assert.match((await chat('message',{message:'Show my goals'},{session:'returning',csrf:revisit.csrf})).data.reply,/goal/i);
// Another account neither sees nor borrows them.
const memberAi = {session:'other',csrf:second.csrf,method:'POST'};
assert.deepEqual([(await aiSettings('other')).model,(await aiSettings('other')).hasKey],['',false]);
await chat('message',{message:'Show my goals'},{session:'other',csrf:second.csrf,want:403});
await request('/finance-analysis.php',{...memberAi,want:422,body:{action:'save',provider:'openai_compatible',model:'test/chat',baseUrl:'https://example.org/v1',key:''}});
// A saved key is never reused for a different provider or address.
for (const change of [{provider:'openai'},{provider:'openai_compatible',baseUrl:'https://other.example.org/v1'}]) {
    await request('/finance-analysis.php',{...auth,method:'POST',want:422,body:{action:'save',model:'test/chat',key:'',...change}});
}
await request('/finance-analysis.php',{...auth,csrf:null,method:'POST',want:403,body:{action:'clear'}});
assert.equal((await aiSettings('owner')).baseUrl,'https://example.org/v1');
await configureChat(memberAi);
const originalTodos = (await request('/state.php',auth)).data;
const todoProposal = (await chat('message',{message:'ثبت تسک: تماس با علی'})).data.proposal;
assert.equal(todoProposal.key,'edi_todos_v1');
assert.match(todoProposal.label,/تماس با علی/);
assert.equal((await request('/state.php',auth)).data.data.edi_todos_v1,originalTodos.data.edi_todos_v1);
await chat('apply',{id:todoProposal.id,revision:null},{session:'other',csrf:second.csrf,want:409});
const todo = (await chat('apply',{id:todoProposal.id,revision:originalTodos.revisions.edi_todos_v1 ?? null})).data.changed;
assert.equal(JSON.parse(todo.value).tasks.at(-1).title,'تماس با علی');
await chat('apply',{id:todoProposal.id,revision:todo.revision},{want:409});
assert.match((await chat('message',{message:'Show my tasks'})).data.reply,/تماس با علی/);
const cancelled = (await chat('message',{message:'Add task: Never create me'})).data.proposal;
await chat('cancel',{id:cancelled.id});
await chat('apply',{id:cancelled.id,revision:todo.revision},{want:409});
const stale = (await chat('message',{message:'Add task: Stale'})).data.proposal;
await request('/state.php',{...auth,method:'PUT',body:{key:todo.key,revision:todo.revision,
    value:JSON.stringify({...JSON.parse(todo.value),sort:'created'})}});
await chat('apply',{id:stale.id,revision:todo.revision},{want:409});
const chatGoal = (await request('/api/v1/goals',{token:bearer,method:'POST',want:201,
    body:{title:'مطالعهٔ آزمایشی',progressSource:'measure',measures:[{metric:'صفحات',target:50,current:0}]}})).data.data;
const goalsBefore = (await request('/state.php',auth)).data;
const goalProposal = (await chat('message',{message:'پیشرفت هدف مطالعهٔ آزمایشی رو به ۳۰ درصد برسون'})).data.proposal;
assert.equal(goalProposal.key,'edi_goals_v1');
const goalResult = (await chat('apply',{id:goalProposal.id,revision:goalsBefore.revisions.edi_goals_v1})).data.changed;
assert.equal(JSON.parse(goalResult.value).goals.find(goal=>goal.id===chatGoal.id).measures[0].current,15);
assert.match((await chat('message',{message:'Show my goals'})).data.reply,/مطالعهٔ آزمایشی — 30%/);
assert.equal((await chat('message',{message:'Delete every goal'})).data.proposal,undefined);
const applyChatProposal = async (message) => {
    const before = (await request('/state.php',auth)).data;
    const proposal = (await chat('message',{message})).data.proposal;
    assert.ok(proposal);
    return (await chat('apply',{id:proposal.id,revision:before.revisions[proposal.key] ?? null})).data.changed;
};
const noteChange = await applyChatProposal('Create a note');
assert.equal(noteChange.key,'edi_notes_v1');
assert.equal(JSON.parse(noteChange.value).notes.find(n=>n.title==='Assistant fixture').body,'Notes fixture body');
const noteUpdate = await applyChatProposal('Update the note');
assert.equal(JSON.parse(noteUpdate.value).notes.find(n=>n.title==='Assistant fixture').body,'Updated fixture');
assert.match((await chat('message',{message:'Find my stored note'})).data.reply,/Updated fixture/);
const datedTask = await applyChatProposal('Create a dated task');
assert.equal(JSON.parse(datedTask.value).tasks.at(-1).due,'2027-01-19');
const completedTask = await applyChatProposal('Complete dated task');
assert.equal(JSON.parse(completedTask.value).tasks.find(t=>t.title==='Dated task').done,true);
const createdGoal = await applyChatProposal('Create goal');
assert.equal(JSON.parse(createdGoal.value).goals.at(-1).title,'New goal');
const assistantHabit = (await request('/habittify/api.php?route=habits',{...auth,method:'POST',want:201,body:{name:'Assistant Reading'}})).data.habit;
const habitProposal = (await chat('message',{message:'Mark reading done'})).data.proposal;
assert.equal(habitProposal.key,'habit_completion');
assert.equal((await chat('apply',{id:habitProposal.id,revision:null})).data.habitChanged,true);
const habitData = (await request('/api/v1/habits/today',{token:bearer})).data.data;
assert.equal(habitData.habits.find(h=>h.id===assistantHabit.id).done,true);


assert.notEqual(second.user_id, first.user_id);
await request('/finance-analysis.php',{...auth,method:'POST',body:{action:'clear'}});
await chat('message',{message:'Show my goals'},{want:403});
assert.equal((await aiSettings('returning')).model,'');
assert.equal((await aiSettings('other')).model,'test/chat');
assert.equal(second.data.edi_notes_v1, undefined);
assert.equal(second.data.edi_timezone_v1, undefined);
assert.equal(second.data.edi_calendar_v1, undefined);
assert.equal(second.data[defaultBudgetKey], undefined);
await request('/api/v1/notes', {session:'other', want:401});

// Exercise date validation, account isolation and transaction rollback through Laravel, not a second PHP router.
const habits = '/habittify/api.php?route=';
const logsPath = (start, end) => habits + 'logs' + (start === undefined ? '' : '&start=' + encodeURIComponent(start))
    + (end === undefined ? '' : '&end=' + encodeURIComponent(end));
for (const value of ['', '2028-2-01', '2028-02-30', '2027-02-29', '2028-13-01', '2028-00-01', '2028-02-00',
    '2028-02-29T00:00:00Z', ' 2028-02-29', '123', undefined]) {
    assert.ok((await request(logsPath(value, '2028-03-01'), {...auth, want:400})).data.error);
    assert.ok((await request(logsPath('2028-02-28', value), {...auth, want:400})).data.error);
}
await request(habits + 'logs&start[]=2028-02-29&end=2028-03-01', {...auth, want:400});
await request(logsPath('2028-03-01','2028-02-29'), {...auth, want:400});
const category = (await request(habits + 'categories', {...auth, method:'POST', want:201,
    body:{name:'Laravel cutover fixture'}})).data.category;
const ownerHabit = (await request(habits + 'habits', {...auth, method:'POST', want:201,
    body:{name:'Owner fixture habit',category:category.name}})).data.habit;
assert.equal(ownerHabit.category, category.name);
const otherAuth = {session:'other', csrf:second.csrf};
const otherHabit = (await request(habits + 'habits', {...otherAuth, method:'POST', want:201,
    body:{name:'Other fixture habit'}})).data.habit;
for (const date of ['2028-02-28','2028-02-29','2028-03-01','2028-03-02']) {
    await request(habits + 'logs/toggle', {...auth, method:'POST',
        body:{habit_id:ownerHabit.id, date, done:date !== '2028-03-02'}});
}
await request(habits + 'logs/toggle', {...otherAuth, method:'POST',
    body:{habit_id:otherHabit.id, date:'2028-02-29',done:true}});
assert.deepEqual((await request(logsPath('2028-02-29','2028-02-29'),auth)).data.logs,
    {'2028-02-29':[Number(ownerHabit.id)]});
assert.deepEqual(Object.keys((await request(logsPath('2028-02-28','2028-03-02'),auth)).data.logs),
    ['2028-02-28','2028-02-29','2028-03-01']);
const rollbackFixture = fileURLToPath(new URL('./habit-rollback-fixture.php', import.meta.url));
execFileSync('php', [rollbackFixture, 'arm']);
try {
    const failed = await request(habits+'categories/'+category.id, {...auth, method:'DELETE', want:503});
    assert.ok(failed.data.error);
    assert.doesNotMatch(failed.text, /intentional test rollback/i);
    assert.ok((await request(habits+'categories',auth)).data.categories.some(x=>x.id === category.id));
    assert.equal((await request(habits+'habits',auth)).data.habits.find(x=>x.id === ownerHabit.id).category, category.name);
} finally {
    execFileSync('php', [rollbackFixture, 'disarm']);
}
await request(habits+'categories/'+category.id, {...auth, method:'DELETE'});
assert.equal((await request(habits+'habits',auth)).data.habits.find(x=>x.id === ownerHabit.id).category, '');

const board = 'fixture-board', card = 'fixture-card';
const boardValue = JSON.stringify({boards:[{ id:board, columns:[{id:'one',cards:[{id:card}]}]}]});
await request('/state.php', { ...auth, method:'PUT', body:{key:'kanban_boards_v1',value:boardValue,revision:first.revisions.kanban_boards_v1 ?? null} });
const form = new FormData();
form.set('board', board);
form.set('card', card);
form.set('file', new Blob(['attachment fixture']), 'example.txt');
const upload = await request('/attachments.php', {...auth, method:'POST', body:form, want:201});
const id = upload.data.attachment.id;
// Timer history uses its own authenticated endpoint and survives a new session.
const logPath = '/time-logs.php';
assert.equal((await request(logPath, auth)).data.active, null);
await request(logPath+'/start', {session:'owner', method:'POST', body:{}, want:403});
const parallelAuth = {session:'parallel', csrf:anotherSession.csrf};
const attemptStart = ({session, csrf}) => fetch(new URL(logPath+'/start', base), {
    method:'POST', headers:{Accept:'application/json','Content-Type':'application/json','X-CSRF-Token':csrf,
        Cookie:[...accounts[session]].map(([key,val])=>key+'='+val).join('; ')}, body:'{}'
});
const races = await Promise.all([attemptStart(auth),attemptStart(parallelAuth)]);
assert.deepEqual(races.map(response=>response.status).sort(),[200,409]);
const started = await races.find(response=>response.ok).json();
assert.equal(started.active.title, '');
assert.equal(started.active.category, null);
assert.match(started.active.started_at, /^\d{4}-\d{2}-\d{2}T/);
const initialTimer = started.active.id;
assert.equal((await request(logPath, parallelAuth)).data.active.id, initialTimer);
assert.equal((await request(logPath, {session:'other'})).data.active, null);
await request(logPath+'/'+initialTimer, {session:'other', csrf:second.csrf, method:'PATCH', body:{title:'not yours'}, want:404});
assert(!Object.hasOwn((await request('/state.php', auth)).data.data,'edi_time_logs_v1'));
const named = await request(logPath+'/'+initialTimer, {...auth, method:'PATCH', body:{title:'Planning',category:'work'}});
assert.equal(named.data.active.title,'Planning');
await request(logPath+'/'+initialTimer, {...auth, method:'PATCH', body:{category:'invalid'}, want:422});
const switched = await request(logPath+'/switch', {...auth, method:'POST',
    body:{id:initialTimer,title:'Family',category:'relationships'}});
assert.notEqual(switched.data.active.id, initialTimer);
assert.equal(switched.data.entries.find(row=>row.id===initialTimer).ended_at, switched.data.active.started_at);
await request(logPath+'/stop', {...auth, method:'POST', body:{id:initialTimer}, want:409});
const stopped = await request(logPath+'/stop', {...auth, method:'POST', body:{id:switched.data.active.id}});
assert.equal(stopped.data.active,null);
assert.equal(stopped.data.entries.length,2);
await request(logPath+'/'+initialTimer, {...auth, method:'PATCH', body:{ended_at:null}, want:422});
const old = new Date(Date.now() - 10*86400000);
const oldEnd = new Date(old.getTime()+3600000);
const corrected = await request(logPath+'/'+initialTimer, {...auth, method:'PATCH',
    body:{started_at:old.toISOString(),ended_at:oldEnd.toISOString()}});
assert(!corrected.data.entries.some(row=>row.id===initialTimer));
assert.equal(corrected.data.timezone,'America/New_York');
const deletePath = logPath+'/'+switched.data.active.id;
await request(deletePath, {session:'owner', method:'DELETE', want:403});
await request(deletePath, {session:'other', csrf:second.csrf, method:'DELETE', want:404});
const running = (await request(logPath+'/start', {...auth, method:'POST', body:{}})).data.active;
const remaining = (await request(deletePath, {...auth, method:'DELETE'})).data;
assert.equal(remaining.active.id, running.id);
assert.equal(remaining.entries.length, 0);
await request(deletePath, {...auth, method:'DELETE', want:404});
await request(logPath+'/'+running.id, {...auth, method:'DELETE'});
assert.equal((await request(logPath, auth)).data.active, null);

const attachment = await request('/attachments.php?id='+id, {...auth, json:false});
assert.equal(attachment.text,'attachment fixture');
assert(attachment.response.headers.get('content-disposition')?.startsWith('attachment;'));
await request('/attachments.php?id='+id, {session:'other', want:404});
await request('/attachments.php?id='+id, {session:'other', csrf: second.csrf, method:'DELETE', want:404});
await request('/attachments.php?id='+id, {...auth, method:'DELETE'});
await request('/attachments.php?id='+id, {...auth, want:404});

await request('/users.php', {...auth, method:'POST',
    body:{action:'update',id:created.data.id,username,active:false,current_password:secret}});
await request('/state.php', {session:'other', want:401});
await request('/users.php', {...auth, method:'POST',
    body:{action:'update',id:created.data.id,username,active:true,current_password:secret}});
await login('other', username, password);
const replacement = 'replacement-test-password';
await request('/users.php', {...auth, method:'POST',
    body:{action:'update',id:created.data.id,username,password:replacement,confirm_password:replacement,current_password:secret}});
await request('/state.php', {session:'other', want:401});
await request('/logout.php', {session:'owner', method:'POST', want:403});
const updated = await request('/credentials.php', {...auth, method:'POST', body:{
    current_password:secret,new_username:owner+'-renamed',new_password:replacement,confirm_password:replacement,
}});
assert.notEqual(updated.data.csrf, auth.csrf);
await request('/logout.php', {...auth, method:'POST', want:403});
await request('/logout.php', {...auth, csrf:updated.data.csrf, method:'POST'});
await request('/state.php', {session:'owner', want:401});
await request('/state.php', {session:'parallel', want:401});
const renamedSession = await login('parallel', owner+'-renamed', replacement);
const htmlLogout = await request('/logout.php', {session:'parallel', csrf:renamedSession.csrf, method:'POST', json:false, want:303});
assert.equal(new URL(htmlLogout.response.headers.get('location'),base).pathname, '/login.php');
assert.match(htmlLogout.response.headers.get('cache-control'), /no-store/);
await request('/state.php', {session:'parallel', want:401});
const unauthorized = await request('/login.php', {session:'owner',json:false});
const loginToken = unauthorized.text.match(/name="_token" value="([^"]+)"/)?.[1];
const wrongCredentials = new URLSearchParams({_token:loginToken,username:owner+'-renamed',password:'wrong'});
for (let tries=0; tries<4; tries++) {
    await request('/login.php', {session:'owner',method:'POST',json:false,body:wrongCredentials});
}
// A successful sign-in on another account cannot reset this account's failures.
accounts.throttleOther = new Map();
await login('throttleOther', username, replacement);
await request('/login.php', {session:'owner',method:'POST',json:false,body:wrongCredentials});
const locked = await request('/login.php', {session:'owner',method:'POST',json:false,want:429,body:wrongCredentials});
assert(Number(locked.response.headers.get('retry-after')) > 0);
// A single account's lockout must not prevent a different account from signing in.
accounts.throttleOtherAgain = new Map();
await login('throttleOtherAgain', username, replacement);
console.log('PASS: '+checks+' Laravel HTTP contract checks');


// Forwarded HTTPS is ignored from direct callers, and honoured only on a trusted proxy.
const forwarded = {'X-Forwarded-Proto':'https', 'X-Forwarded-For':'192.0.2.10', 'X-Forwarded-Host':'untrusted.invalid'};
const noProxy = await fetch(new URL('/login.php', base), {headers:forwarded, redirect:'manual'});
assert.equal(noProxy.status, 200);
assert.doesNotMatch(noProxy.headers.getSetCookie().join(';'), /; secure(?:;|$)/i);
const proxyBase = 'http://127.0.0.1:39183';
const trusted = await fetch(proxyBase+'/login.php', {headers:forwarded, redirect:'manual'});
assert.equal(trusted.status, 200);
assert.match(trusted.headers.getSetCookie().join(';'), /; secure(?:;|$)/i);
const locationCheck = await fetch(proxyBase+'/private-fixture', {headers:forwarded, redirect:'manual'});
assert.equal(locationCheck.status, 302);
const location = new URL(locationCheck.headers.get('location'), proxyBase);
assert.equal(location.hostname, '127.0.0.1');
assert.equal(location.protocol, 'https:');
console.log('PASS: trusted-proxy and secure-session cookie contract');
