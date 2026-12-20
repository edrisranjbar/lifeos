import { mountFocusAudio } from './focus-audio.js?v=issue19-1';
import { remainingSeconds, nextMode } from './timer.mjs';
import { mountDashboard, refreshDashboard } from './dashboard.js?v=workspace-vue-1';
import { mountOverviewPlanner } from './overview-planner.mjs?v=type-3';
import { mountMobileNavigation } from './mobile-nav.js?v=spa-all-1';
import { mountDueAlerts } from './due-alerts.js?v=workspace-dates-1';
import { mountTimeLog } from './time-log.mjs?v=workspace-vue-1';
import { mountWorkspaceChat } from './assistant-chat-pilot.mjs?v=workspace-vue-1';
await window.appStorageReady;
const {t,number,digits}=window.lifeOsI18n;
const $=id=>document.getElementById(id);
const appRoutes = ['growth','finance','habittify','todo','kanban','calendar','goals','notes','notepad','settings'];
const allRoutes = ['dashboard','focus',...appRoutes];
if (new URLSearchParams(location.search).get('ui') === 'legacy') {
  for (const id of appRoutes) {
    const frame = $(id);
    const url = new URL(frame.dataset.src, location.href);
    url.searchParams.set('ui', 'legacy');
    frame.dataset.src = url.href;
  }
}
mountDashboard();
const spa = window.lifeOsSpa;
if (spa) {
  // Recheck identity when a parked tab is restored or the user comes back from
  // a different tab, where the authenticated session might have changed.
  addEventListener('focus', () => void appStorage.sync());
  addEventListener('pageshow', event => { if (event.persisted) void appStorage.sync(); });
}
const isFrame = value => value instanceof HTMLIFrameElement;
function frameTarget(id, params = {}) {
  const frame = $(id);
  if (!isFrame(frame)) return;
  const url = new URL(frame.dataset.src, location.href);
  for (const [key, value] of Object.entries(params)) if (typeof value === 'string') url.searchParams.set(key, value);
  const old = frame.getAttribute('src');
  if (!old || new URL(old, location.href).href !== url.href) frame.src = url.href;
}
function navigate(id, params = {}) {
  if (spa) { spa.navigate(id, params); return; }
  frameTarget(id, params);
  location.hash = '#' + id;
}
const isId = value => typeof value === 'string' && value.length > 0 && value.length <= 200 && !/[\x00-\x1f\x7f]/.test(value);
addEventListener('message', event => {
  if (event.origin !== location.origin) return;
  const payload = event.data;
  if (!payload || typeof payload !== 'object') return;
  const source = event.source;
  if (source && source === $('calendar')?.contentWindow) {
    if (payload.type === 'calendar-open-card' && isId(payload.boardId) && isId(payload.cardId))
      navigate('kanban', {board:payload.boardId, card:payload.cardId});
    if (payload.type === 'calendar-open-payment' && isId(payload.occurrenceId) && /^\d{4}-\d{2}-\d{2}$/.test(payload.dueDate))
      navigate('finance', {payment:payload.occurrenceId, due:payload.dueDate});
  }
  if (source && source === $('growth')?.contentWindow && payload.type === 'growth-open') {
    const {page,goalId,boardId,cardId} = payload;
    if (!['goals','kanban','habittify','finance'].includes(page)) return;
    if (page === 'goals' && isId(goalId)) navigate(page, {goal:goalId});
    else if (page === 'kanban') navigate(page, {board:isId(boardId) ? boardId : undefined, card:isId(cardId) ? cardId : undefined});
    else navigate(page);
  }
});
mountMobileNavigation();
mountTimeLog();
void mountWorkspaceChat();
// Open a due item in its app, reusing the deep links the Calendar and Growth send.
function openDueItem(open, source) {
  if (!['kanban','goals','finance','todo'].includes(open?.page)) return;
  const params = open.page === 'kanban' ? {board:open.boardId, card:open.cardId}
    : open.page === 'goals' ? {goal:open.goalId}
    : open.page === 'todo' ? {task:open.taskId}
    : {payment:open.occurrenceId, due:open.dueDate};
  if (source === 'overview') params.source = source;
  navigate(open.page, params);
}
mountDueAlerts({esc:globalThis.lifeOsHtml.escapeHtml,openItem:openDueItem});
// Several people can share one device, so always show whose workspace is open.
fetch('/credentials.php',{headers:{Accept:'application/json'},cache:'no-store',redirect:'error'}).then(response=>response.ok?response.json():null).then(account=>{
  if(typeof account?.username!=='string')return;
  const chip=document.createElement('a');
  chip.href='#settings';chip.className='account-chip';
  chip.textContent=Array.from(account.username).slice(0,2).join('').toUpperCase();
  chip.title=t(account.role==='admin'?'Signed in as {name} (administrator)':'Signed in as {name}',{name:account.username});
  chip.setAttribute('aria-label',t('Account settings for {name}',{name:account.username}));
  $('theme').before(chip);
}).catch(()=>{});
let data;try{data=JSON.parse(appStorage.getItem('edi_focus_v1'))}catch{}
data={history:[],lengths:{focus:25,short:5,long:15},mode:'focus',remaining:1500,deadline:null,round:0,...data};
let storageFailed=false;
let focusAudio=null;
// Adopt focus state saved by another tab or device so the timer and Overview agree.
addEventListener('app-storage-change',()=>{const raw=appStorage.getItem('edi_focus_v1');if(!raw||raw===JSON.stringify(data))return;let next;try{next=JSON.parse(raw)}catch{return}if(!next||typeof next!=='object')return;data={history:[],lengths:{focus:25,short:5,long:15},mode:'focus',remaining:1500,deadline:null,round:0,...next};for(const mode of ['focus','short','long'])$(mode+'Length').value=data.lengths[mode];focusAudio?.sync(data.soundtrack);render()});
function save(){try{appStorage.setItem('edi_focus_v1',JSON.stringify(data))}catch{if(!storageFailed){storageFailed=true;$('status').textContent=t('Unable to save focus data to the server.')}}}
const day = window.lifeOsDates.day;
function applyTheme(theme){document.documentElement.dataset.theme=theme;try{for(const key of ['edi_os_theme','edifinance_theme','habittify_theme','edi_kanban_theme','edi_goals_theme','edi_notes_theme'])if(appStorage.getItem(key)!==theme)appStorage.setItem(key,theme)}catch{}for(const id of ['growth','finance','habittify','todo','kanban','calendar','goals','notes','notepad','settings']){const doc=$(id)?.contentDocument;if(doc)doc.documentElement.dataset.theme=theme}const sunIcon=document.querySelector('.sun-icon'),moonIcon=document.querySelector('.moon-icon');if(sunIcon&&moonIcon){sunIcon.style.display=theme==='dark'?'none':'block';moonIcon.style.display=theme==='dark'?'block':'none'}}
let theme='dark';try{theme=appStorage.getItem('edi_os_theme')||appStorage.getItem('edifinance_theme')||theme}catch{}applyTheme(theme);
$('theme').onclick=()=>applyTheme(document.documentElement.dataset.theme==='dark'?'light':'dark');
if (spa) addEventListener('lifeos-theme-changed', event => { if (['light','dark'].includes(event.detail)) applyTheme(event.detail); });
const frameObservers = new WeakMap();
for (const id of appRoutes) {
  // A native pilot route is not an iframe. Its scoped styles inherit shell theme.
  const frame = $(id);
  if (!isFrame(frame)) continue;
  frame.addEventListener('load', () => {
    frameObservers.get(frame)?.disconnect();
    const root = frame.contentDocument?.documentElement;
    if (!root) return;
    root.dataset.theme = document.documentElement.dataset.theme;
    const observer = new MutationObserver(() => {
      if (root.dataset.theme !== document.documentElement.dataset.theme) applyTheme(root.dataset.theme);
    });
    observer.observe(root, {attributes:true,attributeFilter:['data-theme']});
    frameObservers.set(frame, observer);
  });
}
function route(id, params) {
  if (!id) {
    const requested = /^#\/?([a-z]+)(?:\?([^#]*))?$/.exec(location.hash);
    id = allRoutes.includes(requested?.[1]) ? requested[1] : 'dashboard';
    // A missing SPA entry can still honor a supported deep link in the old shell.
    if (requested?.[2]) {
      const allow = {todo:['task','source'],goals:['goal','source'],kanban:['board','card','source'],finance:['payment','due','source']}[id] || [];
      params = Object.fromEntries([...new URLSearchParams(requested[2])].filter(([key,val]) => allow.includes(key) && isId(val)));
    }
  }
  if (window.lifeOsVue) window.lifeOsVue.selectWorkspaceRoute(id);
  else for (const key of allRoutes) $(key).hidden = key !== id;
  document.documentElement.dataset.workspacePage = id;
  dispatchEvent(new Event('lifeos-route-changed'));
  const frame = $(id);
  // A plain revisit preserves the loaded frame (and its drafts). Router
  // Back/Forward changes a frame src only when restoring a specific target.
  if (isFrame(frame) && (!frame.getAttribute('src') || Object.keys(params || {}).length > 0)) frameTarget(id, params);
  document.querySelectorAll('nav a').forEach(a => a.setAttribute('aria-current',a.hash==='#'+id?'page':'false'));
  document.title=t('Edi Life OS')+' · '+t(id==='dashboard'?'Overview':id[0].toUpperCase()+id.slice(1));
  if (id === 'dashboard') { appStorage.sync(); refreshDashboard(); }
  if (id === 'todo' && spa && !isFrame(frame)) appStorage.sync();
  if (['goals','finance','growth','calendar'].includes(id)) frame?.contentWindow?.postMessage({type:id+'-refresh'},location.origin);
}
if (spa) spa.start(route);
else { addEventListener('hashchange', () => route()); route(); }
mountOverviewPlanner({openItem: item => openDueItem(item, 'overview')});
function render(){const seconds=remainingSeconds(data,Date.now());const label=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');$('clock').textContent=digits(label);$('navTimer').textContent=data.deadline?digits(label):'';$('start').textContent=t(data.deadline?'Pause':data.mode==='focus'?'Start focus':'Start break');$('cycle').textContent=t('Session {current} of {total}',{current:number(data.round%4+1),total:number(4)});document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===data.mode)));const today=data.history.filter(h=>h.day===day());$('completed').textContent=number(today.length);$('minutes').textContent=number(today.reduce((n,h)=>n+h.minutes,0));}
function setMode(mode){data.mode=mode;data.deadline=null;data.remaining=data.lengths[mode]*60;save();render()}
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{if(data.deadline||data.remaining!==data.lengths[data.mode]*60){if(!confirm(t('Switch intervals and discard progress on this interval?')))return}setMode(b.dataset.mode)});
$('start').onclick=()=>{if(data.deadline){data.remaining=remainingSeconds(data,Date.now());data.deadline=null}else{data.deadline=Date.now()+data.remaining*1000}save();render()};
$('start').disabled=false;
$('reset').onclick=()=>{if(confirm(t('Reset this interval?')))setMode(data.mode)};
// Only Pomodoro intervals count as focus time, logged on the day they ended (even if the tab was closed then).
function tick(){if(data.deadline&&remainingSeconds(data,Date.now())===0){const finished=data.mode,minutes=data.lengths.focus;if(finished==='focus'){data.round++;data.history.push({day:day(data.deadline),minutes})}const next=nextMode(finished,data.round);setMode(next);$('status').textContent=finished==='focus'?t('Session complete: {minutes} min added to today. Time for a break.', {minutes:window.lifeOsI18n.number(minutes)}):data.history.some(h=>h.day===day())?t('Break complete. Ready for another session?'):t('Break complete. Breaks don’t count as focus time; start a Pomodoro to log minutes.');}render()}
setInterval(tick,500);document.addEventListener('visibilitychange',tick);tick();
for(const mode of ['focus','short','long'])$(mode+'Length').value=data.lengths[mode];
$('saveSettings').onclick=()=>{const next={};for(const mode of ['focus','short','long']){const input=$(mode+'Length');if(!input.reportValidity())return;next[mode]=Number(input.value)}if((data.deadline||data.remaining!==data.lengths[data.mode]*60)&&!confirm(t('Save durations and reset this interval?')))return;data.lengths=next;setMode(data.mode);$('status').textContent=t('Timer settings saved.')};
focusAudio=mountFocusAudio(data.soundtrack,settings=>{data.soundtrack=settings;save();});
const sceneEl=document.querySelector('.focus-scene');
function updateScene(){
  if(!sceneEl)return;
  const [hour, minute] = window.lifeOsDates.clock().time.split(':').map(Number), h = hour + minute / 60;
  const tS=Math.min(Math.max((h-6)/12,0),1),eS=Math.sin(Math.PI*tS);
  const tM=((((h-18)%24)+24)%24)/12,eM=Math.sin(Math.PI*tM);
  let day=0,warm=0;
  if(h>=5&&h<8)day=(h-5)/3;
  else if(h>=8&&h<17)day=1;
  else if(h>=17&&h<20)day=(20-h)/3;
  if(h>=5&&h<8)warm=Math.sin(Math.PI*(h-5)/3);
  else if(h>=16&&h<19)warm=Math.sin(Math.PI*(h-16)/3);
  const night=1-day,clamp=v=>Math.max(0,Math.min(1,v)),s=sceneEl.style;
  s.setProperty('--day-blend',day.toFixed(3));
  s.setProperty('--warm-blend',warm.toFixed(3));
  s.setProperty('--star-op',night.toFixed(3));
  s.setProperty('--firefly-op',clamp((night-.35)/.5).toFixed(3));
  s.setProperty('--shade-op',(night*.5).toFixed(3));
  s.setProperty('--sun-x',(8+tS*84).toFixed(2)+'%');
  s.setProperty('--sun-y',(94-eS*70).toFixed(2)+'%');
  s.setProperty('--sun-op',clamp(eS*6).toFixed(3));
  s.setProperty('--moon-x',(8+tM*84).toFixed(2)+'%');
  s.setProperty('--moon-y',(94-eM*70).toFixed(2)+'%');
  s.setProperty('--moon-op',clamp(eM*6).toFixed(3));
}
sceneEl&&sceneEl.classList.add('scene-instant');
updateScene();
requestAnimationFrame(()=>requestAnimationFrame(()=>sceneEl&&sceneEl.classList.remove('scene-instant')));
setInterval(updateScene,30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateScene()});
