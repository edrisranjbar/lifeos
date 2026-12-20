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
const clock=computed(()=>{
  const seconds=active.value?Math.max(0,Math.floor((now.value-Date.parse(active.value.started_at))/1000)):0
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(v=>n(v,{minimumIntegerDigits:2,useGrouping:false})).join(':')
})
const recent=computed(()=>{
  const unique=new Map<string,Entry>()
  for(const entry of state.value?.entries??[]){const key=JSON.stringify([entry.title,entry.category]);if(entry.title&&!unique.has(key))unique.set(key,entry)}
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
function closed(){opened.value=false;form.value=undefined;error.value=''}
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
      <header class="log-dialog-heading"><h2 id="log-heading">{{ t('Time log') }}</h2><button type="button" :disabled="busy" @click="close">{{ t('Close') }}</button></header>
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
        <p v-if="active" class="log-running"><span>{{ label(active) }}</span><strong dir="ltr" data-log-clock>{{ clock }}</strong></p>
        <div class="log-actions" v-if="active"><button type="button" class="log-primary" :disabled="busy" @click="change('/stop','POST',{id:active.id})">{{ t('Stop') }}</button>
          <button type="button" :disabled="busy" @click="edit()">{{ t('Switch activity') }}</button><button type="button" :disabled="busy" @click="edit(active)">{{ t('Edit activity') }}</button><button type="button" class="log-delete" :disabled="busy" @click="deleteRow(active)">{{ t('Delete') }}</button></div>
        <div v-else class="log-actions"><button type="button" class="log-primary" :disabled="busy" @click="start()">{{ t('Start logging') }}</button></div>
        <template v-if="recent.length"><h3>{{ t('Recent activities') }}</h3><div class="log-actions"><button v-for="row in recent" :key="row.id" type="button" :disabled="busy" dir="auto" @click="start({title:row.title,category:row.category})">{{ row.title }}</button></div></template>
        <details v-if="state" open><summary>{{ t('Last seven days') }}</summary>
          <details v-for="group in report" :key="group.key" class="log-day" :open="group===report[0]">
            <summary>{{ group===report[0]?t('Today'):date(browser.lifeOsDates.utcDate(group.key),{weekday:'short',month:'short',day:'numeric',timeZone:'UTC',calendar:browser.lifeOsDates.calendar()}) }}</summary>
            <template v-if="group.rows.length">
              <ul class="log-totals"><li v-for="[id,ms] in bar(group.categories)" :key="id"><span>{{ category(id) }}</span><strong>{{ human(ms) }}</strong></li></ul>
              <ul class="log-rows"><li v-for="row in group.rows" :key="row.id"><div><strong>{{ label(row) }}</strong><small>{{ category(row.category||'') }} · {{ shortTime(row.started_at) }} → {{ row.ended_at?shortTime(row.ended_at):t('Running') }} · {{ human(row.sessionDuration??0) }}</small></div>
                <div class="log-actions"><button type="button" :disabled="busy" @click="edit(row)">{{ t('Edit') }}</button><button v-if="row.ended_at" type="button" class="log-delete" :disabled="busy" @click="deleteRow(row)">{{ t('Delete') }}</button></div>
              </li></ul>
            </template>
            <p v-else>{{ t('No time logged.') }}</p>
          </details>
        </details>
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
.workspace-log-dialog .log-running {
  padding: .8rem;
  margin-block: 0 .75rem;
  border: 1px solid var(--border);
  border-radius: .625rem;
  background: var(--surface-2);
  color: var(--text);
}
.log-running strong { flex: none; font-variant-numeric: tabular-nums; }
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
.workspace-log-dialog summary { padding-block: .3rem; }
.workspace-log-dialog .log-day { margin-block-start: .4rem; }
.workspace-log-dialog .log-rows li + li { border-block-start: 1px solid var(--border); }
.workspace-log-dialog .log-rows li { padding-block: .45rem; }
.workspace-log-dialog .log-notice:not(:empty) { margin-block: 0 .75rem; color: var(--danger, #dc5555); }
@media (max-width: 480px) {
  .log-dialog.workspace-log-dialog {
    inline-size: calc(100vw - 1rem);
    max-block-size: calc(100dvh - 1rem);
  }
  .workspace-log-dialog .log-rows li { align-items: flex-start; }
  .workspace-log-dialog .log-rows .log-actions { flex: 0 1 auto; justify-content: flex-start; }
}
</style>
