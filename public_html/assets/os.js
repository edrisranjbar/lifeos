import { mountFocusAudio } from './focus-audio.js?v=issue19-1';
import { remainingSeconds, nextMode } from './timer.mjs';
import { mountDashboard, refreshDashboard } from './dashboard.js?v=workspace-vue-1';
import { mountOverviewPlanner } from './overview-planner.mjs?v=theme-2';
import { mountMobileNavigation } from './mobile-nav.js?v=sidebar-1';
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
addEventListener('message',event=>{
  if(event.origin===location.origin&&event.source===$('calendar').contentWindow&&event.data?.type==='calendar-open-payment'){
    const {occurrenceId,dueDate}=event.data;
    if(typeof occurrenceId!=='string'||typeof dueDate!=='string')return;
    const frame=$('finance'),url=new URL(frame.dataset.src,location.href);
    url.searchParams.set('payment',occurrenceId);url.searchParams.set('due',dueDate);
    frame.src=url.href;location.hash='#finance';return;
  }
  if(event.origin!==location.origin||event.source!==document.getElementById('calendar').contentWindow||event.data?.type!=='calendar-open-card')return;
  const {boardId,cardId}=event.data;
  if(typeof boardId!=='string'||typeof cardId!=='string')return;
  const frame=document.getElementById('kanban');
  const url=new URL(frame.dataset.src,location.href);
  url.searchParams.set('board',boardId);url.searchParams.set('card',cardId);
  frame.src=url.href;location.hash='#kanban';
});
addEventListener('message',event=>{
  if(event.origin!==location.origin||event.source!==$('growth').contentWindow||event.data?.type!=='growth-open')return;
  const {page,goalId,boardId,cardId}=event.data;
  if(!['goals','kanban','habittify','finance'].includes(page))return;
  const frame=$(page),url=new URL(frame.dataset.src,location.href);
  if(page==='goals'&&typeof goalId==='string')url.searchParams.set('goal',goalId);
  if(page==='kanban'){if(typeof boardId==='string')url.searchParams.set('board',boardId);if(typeof cardId==='string')url.searchParams.set('card',cardId);}
  frame.src=url.href;location.hash='#'+page;
});
mountMobileNavigation();
mountTimeLog();
void mountWorkspaceChat();
// Open a due item in its app, reusing the deep links the Calendar and Growth send.
function openDueItem(open, source){
  const frame=$(open?.page);if(!frame||!['kanban','goals','finance','todo'].includes(open.page))return;
  const url=new URL(frame.dataset.src,location.href);
  if(open.page==='kanban'){url.searchParams.set('board',open.boardId);url.searchParams.set('card',open.cardId);}
  if(open.page==='goals')url.searchParams.set('goal',open.goalId);
  if(open.page==='todo')url.searchParams.set('task',open.taskId);
  if(open.page==='finance'){url.searchParams.set('payment',open.occurrenceId);url.searchParams.set('due',open.dueDate);}
  if(source==='overview')url.searchParams.set('source','overview');
  frame.src=url.href;location.hash='#'+open.page;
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
function applyTheme(theme){document.documentElement.dataset.theme=theme;try{for(const key of ['edi_os_theme','edifinance_theme','habittify_theme','edi_kanban_theme','edi_goals_theme','edi_notes_theme'])appStorage.setItem(key,theme)}catch{}for(const id of ['growth','finance','habittify','todo','kanban','calendar','goals','notes','notepad','settings']){const doc=$(id).contentDocument;if(doc)doc.documentElement.dataset.theme=theme}const sunIcon=document.querySelector('.sun-icon'),moonIcon=document.querySelector('.moon-icon');if(sunIcon&&moonIcon){sunIcon.style.display=theme==='dark'?'none':'block';moonIcon.style.display=theme==='dark'?'block':'none'}}
let theme='dark';try{theme=appStorage.getItem('edi_os_theme')||appStorage.getItem('edifinance_theme')||theme}catch{}applyTheme(theme);
$('theme').onclick=()=>applyTheme(document.documentElement.dataset.theme==='dark'?'light':'dark');
for(const id of ['growth','finance','habittify','todo','kanban','calendar','goals','notes','notepad','settings'])$(id).addEventListener('load',()=>{const root=$(id).contentDocument.documentElement;root.dataset.theme=document.documentElement.dataset.theme;new MutationObserver(()=>{if(root.dataset.theme!==document.documentElement.dataset.theme)applyTheme(root.dataset.theme)}).observe(root,{attributes:true,attributeFilter:['data-theme']})});
function route(){
  const requested = location.hash.slice(1);
  const id = allRoutes.includes(requested) ? requested : 'dashboard';
  if (window.lifeOsVue) window.lifeOsVue.selectWorkspaceRoute(id);
  else for (const key of allRoutes) $(key).hidden = key !== id;
  document.documentElement.dataset.workspacePage = id;
  const frame = $(id);
  if (frame.dataset.src && !frame.getAttribute('src')) frame.src = frame.dataset.src;
  document.querySelectorAll('nav a').forEach(a=>a.setAttribute('aria-current',a.hash==='#'+id?'page':'false'));document.title=t('Edi Life OS')+' · '+t(id==='dashboard'?'Overview':id[0].toUpperCase()+id.slice(1));if(id==='dashboard'){appStorage.sync();refreshDashboard()}if(id==='goals')$('goals').contentWindow?.postMessage({type:'goals-refresh'},location.origin);if(id==='finance')$('finance').contentWindow?.postMessage({type:'finance-refresh'},location.origin);if(id==='growth')$('growth').contentWindow?.postMessage({type:'growth-refresh'},location.origin);if(id==='calendar')$('calendar').contentWindow?.postMessage({type:'calendar-refresh'},location.origin)}
addEventListener('hashchange',route);route();
mountOverviewPlanner({openItem: item => openDueItem(item, 'overview')});
function render(){const seconds=remainingSeconds(data,Date.now());const label=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');$('clock').textContent=digits(label);$('navTimer').textContent=data.deadline?digits(label):'';$('start').textContent=t(data.deadline?'Pause':data.mode==='focus'?'Start focus':'Start break');$('cycle').textContent=t('Session {current} of {total}',{current:number(data.round%4+1),total:number(4)});document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===data.mode)));const today=data.history.filter(h=>h.day===day());$('completed').textContent=number(today.length);$('minutes').textContent=number(today.reduce((n,h)=>n+h.minutes,0));}
function setMode(mode){data.mode=mode;data.deadline=null;data.remaining=data.lengths[mode]*60;save();render()}
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{if(data.deadline||data.remaining!==data.lengths[data.mode]*60){if(!confirm(t('Switch intervals and discard progress on this interval?')))return}setMode(b.dataset.mode)});
$('start').onclick=()=>{if(data.deadline){data.remaining=remainingSeconds(data,Date.now());data.deadline=null}else{data.deadline=Date.now()+data.remaining*1000}save();render()};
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
