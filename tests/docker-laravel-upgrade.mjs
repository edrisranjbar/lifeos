import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

const mode = process.argv[2];
assert(['legacy', 'laravel', 'published'].includes(mode));
const base = 'http://127.0.0.1:8080';
const options = {headers:{Accept:'application/json'}, redirect:'manual'};
const cookies = new Map();
async function request(path, {method = 'GET', body, csrf, token, want = 200} = {}) {
    const headers = {...options.headers, Cookie:[...cookies].map(([key,val])=>key+'='+val).join('; ')};
    if (csrf) headers['X-CSRF-Token'] = csrf;
    if (token) headers.Authorization = 'Bearer '+token;
    if (body && !(body instanceof FormData) && !(body instanceof URLSearchParams)) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(body);
    }
    const res = await fetch(base + path, {...options,method,headers,body});
    for (const header of res.headers.getSetCookie()) {
        const [part] = header.split(';');
        const i = part.indexOf('=');
        cookies.set(part.slice(0,i),part.slice(i+1));
    }
    const text = await res.text();
    assert.equal(res.status, want, method+' '+path+' returned '+res.status);
    return {text, json:()=>JSON.parse(text), headers:res.headers};
}
const page = await request('/login.php');
const form = new URLSearchParams({username:'ci-user',password:process.env.CI_PASS});
const loginToken = page.text.match(/name="_token" value="([^"]+)"/)?.[1];
if (mode === 'laravel') {
    assert.ok(loginToken, 'Apache default app must be Laravel with login CSRF');
    assert.match(page.headers.getSetCookie().join('\n'), /lifeos_session=.*httponly.*samesite=lax/i);
    await request('/login.php', {method:'POST', body:new URLSearchParams(form), want:403});
}
if (mode === 'legacy') assert.equal(loginToken, undefined, 'Upgrade must start from the old published runtime');
if (loginToken) form.set('_token', loginToken);
await request('/login.php', {method:'POST', body:form, want:302});
const state = (await request('/state.php')).json();
assert.equal(state.user_id,1);
assert.ok(state.csrf);
assert.match((await request('/')).text,/Edi Life OS/);
if (mode === 'published') {
    console.log('Published image signs in and loads workspace state');
    process.exit(0);
}
const key = 'kanban_boards_v1';
const board = 'upgrade-board', card = 'upgrade-card';
const value = JSON.stringify({boards:[{id:board,name:'Upgrade fixture',columns:[{id:'one',name:'Open',cards:[{id:card,title:'Keep existing card'}]}]}]});
if (mode === 'legacy') {
    await request('/state.php',{method:'PUT',csrf:state.csrf,body:{key,value,revision:null}});
    const file = new FormData();
    file.set('board',board); file.set('card',card); file.set('file',new Blob(['Attachment bytes before Laravel']), 'upgrade.txt');
    const attachment = (await request('/attachments.php',{method:'POST',csrf:state.csrf,body:file,want:201})).json().attachment;
    await writeFile(process.env.UPGRADE_FIXTURE_PATH, JSON.stringify({attachment:attachment.id}));
    console.log('Legacy image saved MySQL state and an attachment into the existing volumes');
} else {
    assert.equal(state.data[key], value);
    const {attachment} = JSON.parse(await readFile(process.env.UPGRADE_FIXTURE_PATH,'utf8'));
    assert.equal((await request('/attachments.php?id='+attachment)).text,'Attachment bytes before Laravel');
    const tasks = (await request('/api/v1/tasks',{token:process.env.CI_API_TOKEN})).json().data;
    assert.equal(tasks[0].title,'Keep existing card');
    await request('/api/v1/health',{want:401}); // Browser session is not an API credential.
    await request('/state.php',{method:'PUT',csrf:state.csrf,body:{key,value,revision:null},want:409});
    await request('/state.php',{method:'PUT',csrf:state.csrf,body:{key,value,revision:state.revisions[key]}});
    await request('/config.php',{want:404});
    await request('/laravel/.env',{want:404});
    console.log('Laravel image preserved existing credentials, MySQL data and attachment bytes; Apache forwards the bearer token');
}
