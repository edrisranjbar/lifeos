import { mountFocusAudio } from './focus-audio.js?v=issue19-1';
import { remainingSeconds, nextMode } from './timer.mjs';
import { mountDashboard, refreshDashboard } from './dashboard.js?v=overview-2';
import { mountMobileNavigation } from './mobile-nav.js?v=sidebar-1';
import { mountDueAlerts } from './due-alerts.js?v=shipped-locales-1';
import { mountShortcuts } from './shortcut-runtime.js?v=shortcuts-1';
await window.appStorageReady;
const {t,number,digits}=window.lifeOsI18n;
mountDashboard();
const $=id=>document.getElementById(id);
document.querySelector('nav a[href="#goals"]')?.insertAdjacentHTML('beforebegin','<a href="#calendar"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 11h18"/></svg> '+t('Calendar')+'</a>');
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
document.querySelector('nav a[href="#notes"]')?.insertAdjacentHTML('beforebegin','<a href="#notepad"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v16H4z"/><path d="M8 2v4m8-4v4M8 10h8m-8 4h8"/></svg> '+t('Notepad')+'</a>');
document.querySelector('nav a[href="#focus"]')?.insertAdjacentHTML('beforebegin','<a href="#growth"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 21V11M12 16C3 16 3 6 3 6s9 0 9 10Zm0-5C12 3 21 3 21 3s0 8-9 8Z"/></svg> '+t('Growth')+'</a>');
addEventListener('message',event=>{
  if(event.origin!==location.origin||event.source!==$('growth').contentWindow||event.data?.type!=='growth-open')return;
  const {page,goalId,boardId,cardId}=event.data;
  if(!['goals','kanban','habittify','finance'].includes(page))return;
  const frame=$(page),url=new URL(frame.dataset.src,location.href);
  if(page==='goals'&&typeof goalId==='string')url.searchParams.set('goal',goalId);
  if(page==='kanban'){if(typeof boardId==='string')url.searchParams.set('board',boardId);if(typeof cardId==='string')url.searchParams.set('card',cardId);}
  frame.src=url.href;location.hash='#'+page;
});
// Keep planning together in the menu: Growth, then Goals, then Habittify.
{const growthLink=document.querySelector('nav a[href="#growth"]'),goalsLink=document.querySelector('nav a[href="#goals"]'),habitsLink=document.querySelector('nav a[href="#habittify"]');if(growthLink&&goalsLink&&habitsLink){growthLink.after(goalsLink);goalsLink.after(habitsLink);}}
mountMobileNavigation();
// Open a due item in its app, reusing the deep links the Calendar and Growth send.
function openDueItem(open){
  const frame=$(open?.page);if(!frame||!['kanban','goals','finance'].includes(open.page))return;
  const url=new URL(frame.dataset.src,location.href);
  if(open.page==='kanban'){url.searchParams.set('board',open.boardId);url.searchParams.set('card',open.cardId);}
  if(open.page==='goals')url.searchParams.set('goal',open.goalId);
  if(open.page==='finance'){url.searchParams.set('payment',open.occurrenceId);url.searchParams.set('due',open.dueDate);}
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
const day=(time=Date.now())=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(time));
function applyTheme(theme){document.documentElement.dataset.theme=theme;try{for(const key of ['edi_os_theme','edifinance_theme','habittify_theme','edi_kanban_theme','edi_goals_theme','edi_notes_theme'])appStorage.setItem(key,theme)}catch{}for(const id of ['growth','finance','habittify','todo','kanban','calendar','goals','notes','notepad','settings']){const doc=$(id).contentDocument;if(doc)doc.documentElement.dataset.theme=theme}const sunIcon=document.querySelector('.sun-icon'),moonIcon=document.querySelector('.moon-icon');if(sunIcon&&moonIcon){sunIcon.style.display=theme==='dark'?'none':'block';moonIcon.style.display=theme==='dark'?'block':'none'}}
let theme='dark';try{theme=appStorage.getItem('edi_os_theme')||appStorage.getItem('edifinance_theme')||theme}catch{}applyTheme(theme);
$('theme').onclick=()=>applyTheme(document.documentElement.dataset.theme==='dark'?'light':'dark');
for(const id of ['growth','finance','habittify','todo','kanban','calendar','goals','notes','notepad','settings'])$(id).addEventListener('load',()=>{const root=$(id).contentDocument.documentElement;root.dataset.theme=document.documentElement.dataset.theme;new MutationObserver(()=>{if(root.dataset.theme!==document.documentElement.dataset.theme)applyTheme(root.dataset.theme)}).observe(root,{attributes:true,attributeFilter:['data-theme']})});
let currentTab='dashboard';
function route(){const id=['dashboard','growth','focus','finance','habittify','todo','kanban','calendar','goals','notes','notepad','settings'].includes(location.hash.slice(1))?location.hash.slice(1):'dashboard';for(const key of ['dashboard','growth','focus','finance','habittify','todo','kanban','calendar','goals','notes','notepad','settings']){$(key).hidden=key!==id;if(key===id&&$(key).dataset.src&&!$(key).getAttribute('src'))$(key).src=$(key).dataset.src}currentTab=id;document.querySelectorAll('nav a').forEach(a=>a.setAttribute('aria-current',a.hash==='#'+id?'page':'false'));document.title=t('Edi Life OS')+' · '+t(id==='dashboard'?'Overview':id[0].toUpperCase()+id.slice(1));if(id==='dashboard'){appStorage.sync();refreshDashboard()}if(id==='goals')$('goals').contentWindow?.postMessage({type:'goals-refresh'},location.origin);if(id==='finance')$('finance').contentWindow?.postMessage({type:'finance-refresh'},location.origin);if(id==='growth')$('growth').contentWindow?.postMessage({type:'growth-refresh'},location.origin);if(id==='calendar')$('calendar').contentWindow?.postMessage({type:'calendar-refresh'},location.origin)}
addEventListener('hashchange',route);route();
// Digits typed on the Focus tab ("45") preview here until Enter or a short pause applies them.
let typed='',typedTimer=0;
function render(){const seconds=remainingSeconds(data,Date.now());const label=typed?typed.padStart(2,'0')+':00':String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');$('clock').textContent=digits(label);$('navTimer').textContent=data.deadline?digits(label):'';$('start').textContent=t(data.deadline?'Pause':data.mode==='focus'?'Start focus':'Start break');$('cycle').textContent=t('Session {current} of {total}',{current:number(data.round%4+1),total:number(4)});document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===data.mode)));const today=data.history.filter(h=>h.day===day());$('completed').textContent=number(today.length);$('minutes').textContent=number(today.reduce((n,h)=>n+h.minutes,0));}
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
// Keyboard control of the timer. Digits pick a length (45 = 45 minutes) and Enter starts it.
const maxMinutes=()=>({focus:180,short:60,long:90})[data.mode];
const inProgress=()=>data.deadline||data.remaining!==data.lengths[data.mode]*60;
function clearTyped(message){typed='';clearTimeout(typedTimer);if(message)$('status').textContent=message;render()}
// Returns false when the length was not applied (so Enter should not start the timer).
function applyTyped(){
  if(!typed)return true;
  const minutes=Number(typed),max=maxMinutes();
  if(minutes<1||minutes>max){clearTyped(t('Choose 1 to {max} minutes.',{max:number(max)}));return false}
  if(inProgress()&&!confirm(t('Set this interval to {minutes} min and discard progress?',{minutes:number(minutes)}))){clearTyped();return false}
  data.lengths[data.mode]=minutes;$(data.mode+'Length').value=minutes;typed='';clearTimeout(typedTimer);setMode(data.mode);
  $('status').textContent=t('Timer set to {minutes} min.',{minutes:number(minutes)});return true;
}
function showTyped(){
  const minutes=Number(typed),max=maxMinutes();
  $('status').textContent=minutes>=1&&minutes<=max?t('Press Enter to start {minutes} min, or Esc to cancel.',{minutes:number(minutes)}):t('Choose 1 to {max} minutes.',{max:number(max)});
  render();clearTimeout(typedTimer);typedTimer=setTimeout(()=>{if(typed)applyTyped()},1800);
}
function typeDigit(digit){
  if(data.deadline){$('status').textContent=t('Pause the timer to change its length.');return}
  if(typed.length>=3)return;
  typed=String(Number(typed+digit));showTyped();
}
function undoDigit(all){if(all||typed.length<2)clearTyped(t('Timer length unchanged.'));else{typed=typed.slice(0,-1);showTyped()}}
function toggleTimer(){if(!applyTyped())return;$('start').click()}
function breakNow(){
  if(!applyTyped())return;
  if(data.mode==='focus'){if(inProgress()&&!confirm(t('Switch intervals and discard progress on this interval?')))return;setMode('short')}
  if(!data.deadline)$('start').click();
}
function selectMode(mode){if(data.mode===mode)return;clearTyped();document.querySelector('[data-mode="'+mode+'"]').click()}
// Settings keeps the keyboard shortcut list; open it at that section.
function openShortcuts(){
  const frame=$('settings');
  if(frame.getAttribute('src')){try{frame.contentWindow.location.hash='#shortcuts'}catch{}}
  else{const url=new URL(frame.dataset.src,location.href);url.hash='shortcuts';frame.src=url.href}
  location.hash='#settings';
}
const shortcutHint=document.createElement('div');
shortcutHint.className='shortcut-hint';shortcutHint.setAttribute('role','status');shortcutHint.hidden=true;document.body.append(shortcutHint);
mountShortcuts({
  currentTab:()=>currentTab,
  frames:['growth','finance','habittify','todo','kanban','calendar','goals','notes','notepad','settings'],
  frameOf:$,go:id=>{location.hash='#'+id},
  handlers:{
    'timer.toggle':toggleTimer,'timer.toggleAlt':toggleTimer,'timer.break':breakNow,'timer.reset':()=>{clearTyped();$('reset').click()},
    'timer.focus':()=>selectMode('focus'),'timer.short':()=>selectMode('short'),'timer.long':()=>selectMode('long'),
    'sound.toggle':()=>$('play').click(),'sound.next':()=>$('soundNext').click(),
    'app.theme':()=>$('theme').click(),'app.shortcuts':openShortcuts,
  },
  timer:{digit:typeDigit,hasDigits:()=>typed!=='',undoDigit},
  hint:text=>{shortcutHint.textContent=text;shortcutHint.hidden=!text},
});
const sceneEl=document.querySelector('.focus-scene');
function updateScene(){
  if(!sceneEl)return;
  const now=new Date(),h=now.getHours()+now.getMinutes()/60;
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
