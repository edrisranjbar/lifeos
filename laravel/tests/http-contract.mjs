import assert from 'node:assert/strict';

const base = new URL(process.env.LIFEOS_TEST_URL || 'http://127.0.0.1:39181');
assert(base.host.startsWith('127.0.0.1:'), 'Use a loopback-only disposable test server.');
const owner = 'migration-fixture';
const secret = 'fixture-password-only';
const bearer = 'Bearer fixture-only-token-at-least-thirty-two-bytes';
let checks = 0;
const accounts = { owner: new Map(), other: new Map() };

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
    const token = page.text.match(/name="_token" value="([^"]+)"/)?.[1];
    assert(token && token.length > 12);
    const auth = await request('/login.php', { session, method: 'POST', json: false, want: 302,
        body: new URLSearchParams({ username, password, redirect, _token: token }) });
    assert.equal(new URL(auth.response.headers.get('location'), base).origin, base.origin);
    return (await request('/state.php', { session })).data;
}

for (const path of ['state.php','users.php','credentials.php','habittify/api.php','kanban.php','finance-obligations.php','notepad-history.php','mail.php','weather.php','attachments.php']) {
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
const auth = { session: 'owner', csrf:first.csrf };
await request('/', { ...auth, json:false });
await request('/config.php', { ...auth, want:404 });
await request('/assets/i18n/fa.json', auth);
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
const notes = await request('/api/v1/notes', { token: bearer });
assert.deepEqual(notes.data.data.map(x=>x.id), ['public-demo']);
await request('/api/v1/notes?include_secret=1', { token: bearer, want:403 });

const username = 'second-migration-fixture';
const password = 'another-fixture-only-password';
const created = await request('/users.php', { ...auth, method:'POST', want:201,
    body:{action:'create',username,password,confirm_password:password,current_password:secret} });
const second = await login('other', username, password);
assert.notEqual(second.user_id, first.user_id);
assert.equal(second.data.edi_notes_v1, undefined);
await request('/api/v1/notes', {session:'other', want:401});

const board = 'fixture-board', card = 'fixture-card';
const boardValue = JSON.stringify({boards:[{ id:board, columns:[{id:'one',cards:[{id:card}]}]}]});
await request('/state.php', { ...auth, method:'PUT', body:{key:'kanban_boards_v1',value:boardValue,revision:first.revisions.kanban_boards_v1 ?? null} });
const form = new FormData();
form.set('board', board);
form.set('card', card);
form.set('file', new Blob(['attachment fixture']), 'example.txt');
const upload = await request('/attachments.php', {...auth, method:'POST', body:form, want:201});
const id = upload.data.attachment.id;
const attachment = await request('/attachments.php?id='+id, {...auth, json:false});
assert.equal(attachment.text,'attachment fixture');
assert(attachment.response.headers.get('content-disposition')?.startsWith('attachment;'));
await request('/attachments.php?id='+id, {session:'other', want:404});
await request('/attachments.php?id='+id, {session:'other', csrf: second.csrf, method:'DELETE', want:404});
await request('/attachments.php?id='+id, {...auth, method:'DELETE'});
await request('/attachments.php?id='+id, {...auth, want:404});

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
const unauthorized = await request('/login.php', {session:'owner',json:false});
const loginToken = unauthorized.text.match(/name="_token" value="([^"]+)"/)?.[1];
for (let tries=0; tries<5; tries++) {
    await request('/login.php', {session:'owner',method:'POST',json:false,body:new URLSearchParams({_token:loginToken,username:owner,password:'wrong'})});
}
const locked = await request('/login.php', {session:'owner',method:'POST',json:false,want:429,
    body:new URLSearchParams({_token:loginToken,username:owner,password:'wrong'})});
assert(Number(locked.response.headers.get('retry-after')) > 0);
const legacy = await fetch('http://127.0.0.1:39182/api/v1/notes', {headers:{Authorization:bearer,Accept:'application/json'},redirect:'manual'});
assert.equal(legacy.status,200);
assert.deepEqual((await legacy.json()).data.map(x=>x.id), ['public-demo']);
checks++;
console.log('PASS: '+checks+' Laravel HTTP contract checks');
