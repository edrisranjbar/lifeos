<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,shallowRef} from 'vue'
// @ts-expect-error Framework-neutral duration aggregation also serves rollback.
import {dailyTime,dashboardTime} from '../../../public_html/assets/time-log.mjs'
interface Entry{id:string;title:string;category:string|null;task_id?:string|null;started_at:string;ended_at:string|null;sessionDuration?:number}
interface LogState{timezone:string;categories:{id:string;label:string}[];active:Entry|null;entries:Entry[]}
interface Day{key:string;rows:Entry[];categories:Map<string,number>}
interface Task{id:string;title:string;done?:boolean}
interface Dates{timezone():string;calendar():string;iso(v:Date):string;addDays(v:Date,n:number):Date;utcDate(v:string):Date;wallTime(day:string,time:string,zone:string):number}
const browser=window as unknown as Window & {lifeOsDates:Dates;lifeOsI18n?:{t(key:string,values?:Record<string,string|number>):string;number(value:number,options?:Intl.NumberFormatOptions):string;date(date:Date,options:Intl.DateTimeFormatOptions):string};appStorage:{csrfToken():Promise<string>;getItem(key:string):string|null}}
const t=(key:string,values?:Record<string,string|number>)=>browser.lifeOsI18n?.t(key,values)??key
const n=(value:number,options?:Intl.NumberFormatOptions)=>browser.lifeOsI18n?.number(value,options)??new Intl.NumberFormat(undefined,options).format(value)
const date=(instant:Date,options:Intl.DateTimeFormatOptions)=>browser.lifeOsI18n?.date(instant,options)??instant.toLocaleString(undefined,options)
const state=shallowRef<LogState>()
const now=ref(Date.now()),busy=ref(false),opened=ref(false),ready=ref(false),error=ref('')
const dialog=ref<HTMLDialogElement>(),titleField=ref<HTMLInputElement>()
const life=new AbortController()
let tick:number|undefined,request=0,stamp=''
const form=ref<{kind:'switch'|'edit';entry?:Entry;title:string;category:string;task:string;started:string;ended:string;originalStart:string;originalEnd:string}>()
const zone=computed(()=>state.value?.timezone||browser.lifeOsDates.timezone())
const active=computed(()=>state.value?.active)
const label=(row:Entry)=>row.title||t('Untitled activity')
const category=(id:string)=>t(state.value?.categories.find(item=>item.id===id)?.label||'Uncategorized')
function human(ms:number){
  const min=Math.floor(ms/60000)
  return min<1?t('Less than a minute'):min<60?t('{minutes} min',{minutes:n(min)}):t('{hours} h {minutes} min',{hours:n(Math.floor(min/60)),minutes:n(min%60)})
}
const dayAt=(utc:number)=>new Intl.DateTimeFormat('sv-SE',{timeZone:zone.value,year:'numeric',month:'2-digit',day:'2-digit'}).format(utc)
const report=computed<Day[]>(()=>{
  if(!state.value)return []
  const dates=browser.lifeOsDates, today=dayAt(now.value)
  const base=dates.utcDate(today)
  const at=(d:number)=>dates.iso(dates.addDays(base,d))
  const days=Array.from({length:7},(_,i)=>({key:at(-i),start:dates.wallTime(at(-i),'00:00',zone.value),end:dates.wallTime(at(1-i),'00:00',zone.value)}))
  return dailyTime([...state.value.entries.filter(item=>item.id!==active.value?.id),...(active.value?[active.value]:[])],days,now.value)
})
const bar=(map:Map<string,number>)=>[...map].sort((a,b)=>b[1]-a[1])
const totals=computed<[string,number][]>(()=>report.value[0]?bar(dashboardTime(report.value[0].rows)):[])
const selectedKey=ref('')
const selected=computed(()=>report.value.find(day=>day.key===selectedKey.value)??report.value[0])
const dayTotal=(day:Day)=>[...day.categories.values()].reduce((sum,value)=>sum+value,0)
const maxTime=computed(()=>Math.max(1,...report.value.map(dayTotal)))
const dayLabel=(day:Day,weekdayOnly=false)=>date(browser.lifeOsDates.utcDate(day.key),{
  weekday:'short',...(!weekdayOnly && {month:'short',day:'numeric'}),timeZone:'UTC',calendar:browser.lifeOsDates.calendar()
})
const weekText=(day:Day)=>document.documentElement.lang==='fa'
  ? date(browser.lifeOsDates.utcDate(day.key),{day:'numeric',timeZone:'UTC',calendar:browser.lifeOsDates.calendar()})
  : dayLabel(day,true)
const icons={
  clock:'M12 7v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  close:'M6 6l12 12M6 18L18 6',
  edit:'M16 4l4 4M4 20l4-1L21 6l-4-4L4 15z',
  delete:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  play:'M7 4v16l13-8z',stop:'M5 5h14v14H5z'
}
const clock=computed(()=>{
  const seconds=active.value?Math.max(0,Math.floor((now.value-Date.parse(active.value.started_at))/1000)):0
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(v=>n(v,{minimumIntegerDigits:2,useGrouping:false})).join(':')
})
const recent=computed(()=>{
  const unique=new Map<string,Entry>()
  for(const entry of state.value?.entries??[]){const key=JSON.stringify([entry.title,entry.category]);if(entry.title&&!(active.value?.title===entry.title&&active.value.category===entry.category)&&!unique.has(key))unique.set(key,entry)}
  return [...unique.values()].slice(0,4)
})
const tasks=computed<Task[]>(()=>{
  try{return (JSON.parse(browser.appStorage.getItem('edi_todos_v1')||'{}').tasks||[]).filter((task:Task)=>task.title&&(!task.done||task.id===form.value?.entry?.task_id)).slice(0,100)}
  catch{return []}
})
async function api(path:string,method='GET',body?:object){
  const headers:Record<string,string>={Accept:'application/json'}
  if(method!=='GET')Object.assign(headers,{'Content-Type':'application/json','X-CSRF-Token':await browser.appStorage.csrfToken()})
  const response=await fetch('/time-logs.php'+path,{method,headers,cache:'no-store',redirect:'error',signal:life.signal,...(body?{body:JSON.stringify(body)}:{})})
  if(!response.ok)throw Object.assign(new Error(t(response.status===409?'The timer changed on another device. Please try again.':response.status===422?'Check the title, category and time range.':'Time logging is unavailable. Try again.')),{status:response.status})
  const data=await response.json()
  return (data.data??data) as LogState
}
async function load(){
  const token=++request
  try{const saved=await api('');if(token===request&&!life.signal.aborted)state.value=saved}
  catch{if(token===request&&!state.value&&!life.signal.aborted)error.value=t('Time logging is unavailable. Try again.')}
}
async function open(refresh=true){
  if(!dialog.value?.open){opened.value=true;dialog.value?.showModal()}
  if(refresh&&!busy.value){error.value='';await load()}
}
function close(){if(!busy.value)dialog.value?.close()}
function closed(){selectedKey.value='';opened.value=false;form.value=undefined;error.value=''}
async function change(path:string,method:string,body?:object){
  if(busy.value)return
  busy.value=true;++request;error.value=''
  try{state.value=await api(path,method,body);form.value=undefined;now.value=Date.now()}
  catch(reason){
    if(life.signal.aborted)return
    error.value=reason instanceof Error && 'status' in reason?reason.message:t('Time logging is unavailable. Try again.')
    await open(false)
    if(reason instanceof Error && 'status' in reason && reason.status===409){form.value=undefined;await load()}
  }finally{busy.value=false}
}
function start(data:object={}){
  return active.value?change('/switch','POST',{...data,id:active.value.id}):change('/start','POST',data)
}
function deleteRow(row:Entry){
  const prompt=t(row.ended_at?'Delete this entire time entry? This cannot be undone.':'Discard the running timer? This cannot be undone.')
  if(confirm(prompt+'\n'+label(row)))void change('/'+encodeURIComponent(row.id),'DELETE')
}
const local=(instant?:string|null)=>{
  if(!instant)return ''
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone.value,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(instant)).map(p=>[p.type,p.value]))
  return parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute
}
async function edit(entry?:Entry){
  const started=local(entry?.started_at),ended=local(entry?.ended_at)
  form.value={kind:entry?'edit':'switch',entry,title:entry?.title??'',category:entry?.category??'',task:entry?.task_id??'',started,ended,originalStart:started,originalEnd:ended}
  error.value=''
  await nextTick();titleField.value?.focus()
}
function submit(){
  const draft=form.value
  if(!draft)return
  const data:Record<string,string|null>={title:draft.title.trim(),category:draft.category||null}
  if(draft.task!==(draft.entry?.task_id??''))data.task_id=draft.task||null
  if(!draft.entry)return start(data)
  for(const [key,value,before] of [['started_at',draft.started,draft.originalStart],['ended_at',draft.ended,draft.originalEnd]]){
    if(!value||value===before)continue
    const [day,time]=value.split('T')
    const actual=browser.lifeOsDates.wallTime(day,time,zone.value)
    if(!Number.isFinite(actual)){error.value=t('Check the title, category and time range.');return}
    data[key]=new Date(actual).toISOString()
  }
  return change('/'+encodeURIComponent(draft.entry.id),'PATCH',data)
}
const shortTime=(value:string)=>date(new Date(value),{hour:'2-digit',minute:'2-digit',timeZone:zone.value})
function update(){
  now.value=Date.now()
  if(!state.value)return
  const today=dayAt(now.value)
  if(stamp&&today!==stamp&&!busy.value)void load()
  stamp=today
}
onMounted(()=>{
  ready.value=true
  tick=window.setInterval(update,1000)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!busy.value)void load()},{signal:life.signal})
  void load()
})
onBeforeUnmount(()=>{life.abort();clearInterval(tick);dialog.value?.close()})
</script>
<template>
  <template v-if="ready">
    <Teleport to="#vue-log-nav">
      <button type="button" class="log-nav" :class="{'is-running':active}" aria-haspopup="dialog" :aria-label="active?t('Running timer: {title}',{title:label(active)}):t('Time log')" @click="open()">{{ active?clock:t('Time log') }}</button>
    </Teleport>
    <Teleport to="#vue-log-focus">
      <section class="panel log-panel log-focus">
        <h2>{{ t('Time log') }}</h2><p>{{ t('Track what you actually spend time on, without setting a target.') }}</p>
        <div class="log-actions">
          <button v-if="active" type="button" class="log-primary" @click="open()">{{ t('Manage timer') }}</button>
          <template v-else><button type="button" class="log-primary" :disabled="busy" @click="start()">{{ t('Start logging') }}</button><button type="button" @click="open()">{{ t('Time log') }}</button></template>
        </div>
      </section>
    </Teleport>
    <Teleport to="#vue-log-overview">
      <section class="panel log-panel log-overview"><h2>{{ t('Time today') }}</h2>
        <div class="log-today"><ul v-if="totals.length" class="log-totals"><li v-for="[id,ms] in totals" :key="id"><span>{{ category(id) }}</span><strong>{{ human(ms) }}</strong></li></ul>
          <p v-else-if="state">{{ t('No time logged today.') }}</p><p v-else-if="error">{{ error }}</p></div>
        <div class="log-actions"><button type="button" @click="open()">{{ t('View time log') }}</button></div>
      </section>
    </Teleport>
  </template>
  <Teleport to="body">
    <dialog ref="dialog" class="log-dialog workspace-log-dialog" aria-labelledby="log-heading" :data-lifeos-draft="form||busy?'':undefined" @close="closed" @cancel.prevent="close">
      <header class="log-dialog-heading">
        <h2 id="log-heading"><svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.clock"/></svg>{{ t('Time log') }}</h2>
        <button type="button" class="icon" :aria-label="t('Close')" :disabled="busy" @click="close"><svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.close"/></svg></button>
      </header>
      <section class="log-dialog-body">
      <p class="log-notice" role="status">{{ error }}</p>
      <template v-if="form">
        <h3>{{ t(form.kind==='switch'?'Switch activity':'Edit activity') }}</h3>
        <form class="log-form" @submit.prevent="submit">
          <label><span>{{ t('Activity name (optional)') }}</span><input ref="titleField" v-model="form.title" dir="auto" maxlength="120"/></label>
          <label><span>{{ t('Category') }}</span><select v-model="form.category"><option value="">{{ t('Uncategorized') }}</option><option v-for="group in state?.categories" :key="group.id" :value="group.id">{{ t(group.label) }}</option></select></label>
          <label v-if="tasks.length"><span>{{ t('Linked task (optional)') }}</span><select v-model="form.task" @change="!form.title.trim()&&(form.title=tasks.find(task=>task.id===form?.task)?.title||'')"><option value="">{{ t('No linked task') }}</option><option v-for="task in tasks" :key="task.id" :value="task.id">{{ task.title }}</option></select></label>
          <template v-if="form.entry"><label><span>{{ t('Started at') }}</span><input v-model="form.started" type="datetime-local" required dir="ltr"/></label><label v-if="form.entry.ended_at"><span>{{ t('Ended at') }}</span><input v-model="form.ended" type="datetime-local" required dir="ltr"/></label><small>{{ zone }}</small></template>
          <div class="log-actions"><button type="submit" class="log-primary" :disabled="busy">{{ t(form.kind==='switch'?'Switch activity':'Save') }}</button><button type="button" :disabled="busy" @click="form=undefined">{{ t('Cancel') }}</button></div>
        </form>
      </template>
      <template v-else>

        <div class="timer" :class="{live:active}">
          <div class="timer-top">
            <div>
              <span class="caption">{{ active?t('Running'):t('Time today') }}</span>
              <strong v-if="active" dir="ltr" data-log-clock>{{ clock }}</strong>
              <strong v-else>{{ report[0] && dayTotal(report[0]) ? human(dayTotal(report[0])) : t('{minutes} min',{minutes:n(0)}) }}</strong>
            </div>
            <button v-if="active" type="button" class="stop" :disabled="busy" @click="change('/stop','POST',{id:active.id})">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.stop"/></svg>{{ t('Stop') }}
            </button>
            <button v-else type="button" class="log-primary" :disabled="busy||!state" @click="start()">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.play"/></svg>{{ t('Start logging') }}
            </button>
          </div>
          <div v-if="active" class="current">
            <bdi>{{ label(active) }}</bdi>
            <button type="button" :disabled="busy" @click="edit()">{{ t('Switch activity') }}</button>
            <button type="button" class="icon" :aria-label="t('Edit activity')" :title="t('Edit activity')" :disabled="busy" @click="edit(active)"><svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.edit"/></svg></button>
            <button type="button" class="icon log-delete" :aria-label="t('Delete')" :title="t('Delete')" :disabled="busy" @click="deleteRow(active)"><svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.delete"/></svg></button>
          </div>
        </div>
        <template v-if="recent.length">
          <h3>{{ t('Recent activities') }}</h3>
          <div class="quick">
            <button v-for="row in recent" :key="row.id" type="button" :disabled="busy" :title="row.title" @click="start({title:row.title,category:row.category})">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.play"/></svg><bdi>{{ row.title }}</bdi>
            </button>
          </div>
        </template>
        <template v-if="selected">
          <h3>{{ t('Last seven days') }}</h3>
          <div class="week" role="group" :aria-label="t('Last seven days')">
            <button v-for="day in [...report].reverse()" :key="day.key" type="button"
              :aria-pressed="day===selected" :title="dayLabel(day)"
              :aria-label="dayLabel(day)+' — '+(dayTotal(day)?human(dayTotal(day)):t('No time logged.'))"
              @click="selectedKey=day===report[0]?'':day.key">
              <span class="bars"><span :style="{height:dayTotal(day)/maxTime*100+'%'}"></span></span>
              <span>{{ day===report[0]?t('Today'):weekText(day) }}</span>
            </button>
          </div>
          <div class="day-heading">
            <h3>{{ dayLabel(selected) }}</h3>
            <b v-if="dayTotal(selected)">{{ human(dayTotal(selected)) }}</b>
          </div>
          <template v-if="selected.rows.length">
            <ul class="breakdown">
              <li v-for="[id,ms] in bar(selected.categories)" :key="id">{{ category(id) }} <b>{{ human(ms) }}</b></li>
            </ul>
            <ul class="log-rows">
              <li v-for="row in selected.rows" :key="row.id">
                <div class="activity">
                  <strong dir="auto">{{ label(row) }}</strong>
                  <small>{{ category(row.category||'') }} &middot; <bdi dir="ltr">{{ shortTime(row.started_at) }} &ndash; {{ row.ended_at?shortTime(row.ended_at):t('Running') }}</bdi></small>
                </div>
                <b class="duration">{{ human(row.sessionDuration??0) }}</b>
                <div class="row-controls">
                  <button type="button" class="icon" :title="t('Edit')" :aria-label="t('Edit')" :disabled="busy" @click="edit(row)"><svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.edit"/></svg></button>
                  <button v-if="row.ended_at" type="button" class="icon log-delete" :title="t('Delete')" :aria-label="t('Delete')" :disabled="busy" @click="deleteRow(row)"><svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.delete"/></svg></button>
                </div>
              </li>
            </ul>
          </template>
          <p v-else class="empty">{{ t('No time logged.') }}</p>
        </template>
      </template>
      </section>
    </dialog>
  </Teleport>
</template>

<style scoped>
.log-dialog.workspace-log-dialog {
  position: fixed;
  inset: 0;
  margin: auto;
  inline-size: min(36rem, calc(100vw - 2rem));
  block-size: fit-content;
  max-block-size: calc(100dvh - 2rem);
  padding: 0;
  border: 1px solid var(--border-strong, var(--border));
  border-radius: 1rem;
  background: var(--surface);
  color: var(--text);
  font: inherit;
  overflow: hidden;
  box-shadow: 0 18px 56px rgb(0 0 0 / 32%);
}
.log-dialog.workspace-log-dialog[open] { display: flex; flex-direction: column; }
.workspace-log-dialog::backdrop { background: rgb(0 0 0 / 54%); }
.workspace-log-dialog .log-dialog-heading {
  flex: none;
  padding: .8rem 1rem;
  border-block-end: 1px solid var(--border);
}
.log-dialog-heading h2 { font-size: 1.125rem; line-height: 1.3; }
.log-dialog-body {
  min-block-size: 0;
  min-inline-size: 0;
  padding: 1rem;
  overflow: auto;
  overscroll-behavior: contain;
}
.workspace-log-dialog button {
  max-inline-size: 100%;
  min-block-size: 44px;
  padding: .45rem .75rem;
  border: 1px solid var(--border);
  border-radius: .55rem;
  background: var(--surface-2);
  color: var(--text);
  font: inherit;
  line-height: 1.3;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.workspace-log-dialog button.log-primary { background: var(--accent); color: var(--bg); font-weight: 700; }
.workspace-log-dialog button.log-delete { color: var(--danger, #dc5555); }
.workspace-log-dialog button:disabled { opacity: .55; cursor: default; }
.workspace-log-dialog :is(button,input,select,summary):focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.workspace-log-dialog .log-form { gap: .75rem; }
.workspace-log-dialog .log-form label {
  display: grid;
  min-inline-size: 0;
  margin: 0;
  font: inherit;
}
.workspace-log-dialog .log-form :is(input, select) {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: 44px;
}
.workspace-log-dialog { --tint:color-mix(in srgb,var(--accent) 10%,var(--surface)); }
.log-dialog-body { padding:1.25rem; font-size:.875rem; line-height:1.5; }
.log-dialog-heading h2,.workspace-log-dialog button,.timer-top,.current,.day-heading,.quick,.row-controls,.breakdown {
  display:flex; align-items:center; gap:.55rem;
}
.log-dialog-heading h2 { font-weight:650; }
.workspace-log-dialog svg { width:18px; height:18px; flex:none; stroke:currentColor; stroke-width:1.8; fill:none; stroke-linecap:round; stroke-linejoin:round; }
.log-dialog-heading h2 svg { color:var(--accent); width:23px; height:23px; }
.workspace-log-dialog button { justify-content:center; font-size:.875rem; font-weight:550; }
.workspace-log-dialog button:hover:not(:disabled) { background:var(--tint); color:var(--accent); border-color:var(--accent); }
.workspace-log-dialog button.icon { padding:0; width:44px; background:transparent; color:var(--text-secondary); border:0; }
.workspace-log-dialog button.log-delete:hover:not(:disabled),.workspace-log-dialog .stop { background:color-mix(in srgb,var(--danger,#ee6475) 12%,var(--surface)); color:var(--danger,#ee6475); }
.timer { border:1px solid color-mix(in srgb,var(--accent) 28%,var(--border)); border-radius:16px; padding:1.1rem; background:linear-gradient(120deg,var(--tint),var(--surface-2)); }
.timer-top,.day-heading { justify-content:space-between; flex-wrap:wrap; }
.caption,.activity small,.log-form label span { font-size:.8rem; color:var(--text-secondary); }
.live .caption::before { content:""; display:inline-block; width:7px; height:7px; background:var(--accent); border-radius:50%; margin-inline-end:.45rem; }
.timer-top strong { display:block; font-size:clamp(1.35rem,5vw,1.8rem); font-variant-numeric:tabular-nums; line-height:1.3; }
.timer-top button svg,.quick svg { fill:currentColor; stroke:none; }
.current { border-top:1px solid var(--border); padding-top:.7rem; margin-top:.8rem; gap:.25rem; flex-wrap:wrap; }
.current bdi { flex:1 1 7rem; overflow-wrap:anywhere; }
.workspace-log-dialog h3 { margin:1.3rem 0 .55rem; font-size:.88rem; font-weight:650; }
.quick,.breakdown { flex-wrap:wrap; gap:.4rem; }
.workspace-log-dialog .quick button { font-size:.8rem; padding:.45rem .7rem; min-height:36px; border-radius:2rem; gap:.3rem; }
.quick bdi { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.quick svg { color:var(--accent); width:14px; }
.week { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:4px; }
.week button { padding:.6rem 0; flex-direction:column; color:var(--text-secondary); font-size:.74rem; border-color:transparent; }
.week button[aria-pressed=true] { border-color:var(--accent); color:var(--accent); background:var(--tint); }
.bars { height:36px; width:12px; border-radius:4px; background:var(--border); display:flex; align-items:end; }
.bars span { background:var(--accent); width:100%; border-radius:4px; }
.day-heading { margin:1.25rem 0 .55rem; }
.day-heading h3 { margin:0; }
.day-heading b,.breakdown b { color:var(--accent); }
.breakdown { list-style:none; margin:0; padding:0; }
.breakdown li { padding:.25rem .55rem; background:var(--surface-2); border-radius:6px; font-size:.78rem; overflow-wrap:anywhere; }
.breakdown b { margin-inline-start:.35rem; }
.workspace-log-dialog .log-rows li { display:grid; grid-template-columns:minmax(0,1fr) auto auto; padding:.75rem 0; border-top:1px solid var(--border); gap:.6rem; }
.row-controls { gap:0; }
.activity strong { display:block; text-align:start; font-weight:600; }
.duration { font-size:.8rem; font-variant-numeric:tabular-nums; }
.empty { text-align:center; padding:1rem; background:var(--surface-2); border-radius:10px; }
.log-notice:not(:empty) { color:var(--danger,#ee6475); margin-bottom:.75rem; }
.log-form .log-actions { margin-top:.5rem; }
.log-form .log-primary { flex:1; }
.log-form :is(input,select) { font-size:1rem; }
@media(max-width:520px) {
  .log-dialog.workspace-log-dialog { inline-size:calc(100vw - 1rem); max-block-size:calc(100dvh - 1rem); }
  .log-dialog-body { padding:.85rem; }
  .timer { padding:.8rem; }
  .current bdi { flex-basis:100%; }
  .current button:not(.icon) { flex:1; }
  .week { gap:2px; }
  .week button { font-size:.69rem; }
  .workspace-log-dialog .log-rows li { grid-template-columns:minmax(0,1fr) auto; gap:.2rem; }
  .row-controls { grid-column:2; grid-row:1/3; }
  .duration { grid-column:1; }
  .workspace-log-dialog .quick button { min-height:44px; }
}
</style>
