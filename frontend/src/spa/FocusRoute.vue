<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import FocusSoundtrack from './FocusSoundtrack.vue'
import { FOCUS_KEY, FOCUS_MODES, completeInterval, defaultLengths, maximumLengths, normalizeFocus, remainingSeconds, resetInterval, type AudioSettings, type FocusMode, type FocusState, type Lengths } from './focus-model'

const emit=defineEmits<{timer:[string]}>()
type Revision=string|null
type FocusStorage={
  getItem(key:string):string|null;getRevision(key:string):Revision
  writeChecked(key:string,value:string,expected:Revision):Promise<string>
}
const browser=window as unknown as Window & {
  appStorage?:FocusStorage; lifeOsDates?:{day(time?:number):string}
  lifeOsI18n?:{t(key:string,params?:Record<string,unknown>):string;number(value:number):string;digits(value:string):string}
}
const t=(key:string,params?:Record<string,unknown>)=>browser.lifeOsI18n?.t(key,params)??key.replace(/\{(\w+)\}/g,(_m,id:string)=>String(params?.[id]??''))
const number=(value:number)=>browser.lifeOsI18n?.number(value)??String(value)
const day=(time=Date.now())=>browser.lifeOsDates?.day(time)??new Date(time).toLocaleDateString('en-CA')
const modeNames={focus:'Pomodoro',short:'Short break',long:'Long break'}
const lengthNames={focus:'Focus · minutes',short:'Short break · minutes',long:'Long break · minutes'}
const data=ref<FocusState>(normalizeFocus(null)),now=ref(Date.now())
const form=ref<HTMLFormElement>()
const duration=ref<Record<FocusMode,string|number>>({...defaultLengths})
const ready=ref(false),saving=ref(false),failed=ref(false),conflict=ref(false)
const pending=ref<FocusState>()
const status=ref('Choose a task, settle in, and begin.')
const finishedMinutes=ref<number>()
let revision:Revision=null,lastConfirmed='',timer:ReturnType<typeof setInterval>|undefined,disposed=false
const editingDuration=computed(()=>FOCUS_MODES.some(mode=>duration.value[mode]===''||Number(duration.value[mode])!==data.value.lengths[mode]))
const sessionProgress=computed(()=>data.value.deadline!==null||data.value.remaining!==data.value.lengths[data.value.mode]*60)
const clock=computed(()=>{
  const seconds=remainingSeconds(data.value,now.value)
  const label=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')
  return browser.lifeOsI18n?.digits(label)??label
})
const todayCount=computed(()=>data.value.history.filter(item=>item.day===day(now.value)))
const minutes=computed(()=>todayCount.value.reduce((sum,item)=>sum+item.minutes,0))
const timerLabel=computed(()=>data.value.deadline!==null?clock.value:'')
const message=computed(()=>t(status.value,finishedMinutes.value!==undefined?{minutes:number(finishedMinutes.value)}:undefined))
watch(timerLabel,label=>emit('timer',label),{immediate:true})

function adopt(){
  const storage=browser.appStorage
  if(!storage||!ready.value||saving.value||pending.value||conflict.value)return
  const current=storage.getRevision(FOCUS_KEY),value=storage.getItem(FOCUS_KEY)
  if(current===revision||!value||value===lastConfirmed)return
  const editorDirty=editingDuration.value
  data.value=normalizeFocus(value);revision=current;lastConfirmed=value
  if(!editorDirty)duration.value={...data.value.lengths}
  tick()
}
async function persist(){
  const storage=browser.appStorage
  if(!storage||!ready.value||saving.value||conflict.value||!pending.value)return
  saving.value=true;failed.value=false
  try{
    while(pending.value&&!disposed){
      const state:FocusState=pending.value
      const raw=JSON.stringify(state)
      revision=await storage.writeChecked(FOCUS_KEY,raw,revision)
      lastConfirmed=raw
      if(pending.value===state)pending.value=undefined
    }
  }catch(error){
    failed.value=true
    conflict.value=!!(error&&typeof error==='object'&&'stateConflict' in error&&error.stateConflict)
    status.value=conflict.value?'Save conflict. Your edits are still here.':'Unable to save focus data to the server.'
    finishedMinutes.value=undefined
  }finally{
    saving.value=false
    if(!disposed&&!pending.value)adopt()
  }
}
function commit(next:FocusState){
  if(!ready.value||conflict.value||disposed)return
  data.value=next
  pending.value=next
  void persist()
}
function tick(){
  now.value=Date.now()
  if(!ready.value||conflict.value)return
  const state=data.value,next=completeInterval(state,now.value,day)
  if(!next)return
  finishedMinutes.value=state.mode==='focus'?state.lengths.focus:undefined
  status.value=state.mode==='focus'?'Session complete: {minutes} min added to today. Time for a break.':
    next.history.some(item=>item.day===day(now.value))?'Break complete. Ready for another session?':
    'Break complete. Breaks don’t count as focus time; start a Pomodoro to log minutes.'
  commit(next)
}
function chooseMode(mode:FocusMode){
  if(sessionProgress.value&&!confirm(t('Switch intervals and discard progress on this interval?')))return
  commit(resetInterval(data.value,mode))
}
function reset(){if(confirm(t('Reset this interval?')))commit(resetInterval(data.value))}
function start(){
  const state=data.value
  now.value=Date.now()
  if(state.deadline!==null&&remainingSeconds(state,now.value)===0){tick();return}
  const next=state.deadline!==null?{...state,remaining:remainingSeconds(state,now.value),deadline:null}:
    {...state,deadline:now.value+state.remaining*1000}
  commit(next)
}
function setDuration(){
  if(!form.value?.reportValidity())return
  const lengths=Object.fromEntries(FOCUS_MODES.map(mode=>[mode,Number(duration.value[mode])])) as Lengths
  if(FOCUS_MODES.some(mode=>!Number.isInteger(lengths[mode])||lengths[mode]<1||lengths[mode]>maximumLengths[mode]))return
  if(sessionProgress.value&&!confirm(t('Save durations and reset this interval?')))return
  status.value='Timer settings saved.';finishedMinutes.value=undefined
  commit(resetInterval({...data.value,lengths}))
}
function sound(settings:AudioSettings){commit({...data.value,soundtrack:settings})}
onMounted(async()=>{
  try{await browser.appStorageReady}
  catch{if(!disposed)status.value='Unable to load your workspace. Reload to retry.';return}
  const storage=browser.appStorage
  if(disposed)return
  if(!storage){status.value='Unable to load your workspace. Reload to retry.';return}
  lastConfirmed=storage.getItem(FOCUS_KEY)??''
  data.value=normalizeFocus(lastConfirmed)
  revision=storage.getRevision(FOCUS_KEY)
  duration.value={...data.value.lengths}
  ready.value=true
  window.addEventListener('app-storage-change',adopt)
  document.addEventListener('visibilitychange',tick)
  timer=setInterval(tick,500)
  tick()
})
onBeforeUnmount(()=>{
  disposed=true
  window.removeEventListener('app-storage-change',adopt)
  document.removeEventListener('visibilitychange',tick)
  clearInterval(timer);emit('timer','')
})
</script>
<template>
  <div class="focus-grid" :data-lifeos-draft="editingDuration||pending?'focus':undefined">
    <section class="timer-panel panel">
      <div class="modes" :aria-label="t('Timer mode')">
        <button v-for="mode in FOCUS_MODES" :key="mode" type="button" :data-mode="mode" :aria-pressed="data.mode===mode" :disabled="!ready||conflict" @click="chooseMode(mode)">{{t(modeNames[mode])}}</button>
      </div>
      <div id="clock" role="timer" :aria-label="t('Time remaining')">{{clock}}</div>
      <p id="cycle">{{t('Session {current} of {total}',{current:number(data.round%4+1),total:number(4)})}}</p>
      <div class="timer-actions"><button id="start" class="primary-btn" type="button" :disabled="!ready||conflict" @click="start">{{t(data.deadline!==null?'Pause':data.mode==='focus'?'Start focus':'Start break')}}</button><button id="reset" type="button" :aria-label="t('Reset timer')" :disabled="!ready||conflict" @click="reset">↺</button></div>
      <p id="status" role="status">{{message}}</p>
      <button v-if="failed&&!conflict" type="button" class="btn-ghost" @click="persist">{{t('Retry save')}}</button>
      <div class="session-stats"><div><strong id="completed">{{number(todayCount.length)}}</strong><span>{{t('sessions today')}}</span></div><div><strong id="minutes">{{number(minutes)}}</strong><span>{{t('minutes focused')}}</span></div></div>
    </section>
    <aside>
      <FocusSoundtrack v-if="ready" :saved="data.soundtrack" :t="t" :number="number" @change="sound"/>
      <details class="panel settings"><summary>{{t('Timer settings')}}</summary>
        <form ref="form" @submit.prevent="setDuration">
          <label v-for="mode in FOCUS_MODES" :key="mode">{{t(lengthNames[mode])}}<input :id="mode+'Length'" v-model="duration[mode]" type="number" min="1" :max="maximumLengths[mode]" required :disabled="!ready||conflict"/></label>
          <button id="saveSettings" type="submit" :disabled="!ready||conflict">{{t('Save durations')}}</button>
        </form>
      </details>
    </aside>
  </div>
</template>
