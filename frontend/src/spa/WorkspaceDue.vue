<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import WorkspaceDueIcon from './WorkspaceDueIcon.vue'
import { target } from './targets'
// @ts-expect-error The pure date/notification adapter is also served to the standalone JS shell.
import * as adapter from '../../../public_html/assets/due-alerts-model.mjs'

type Open = {page:'kanban'|'goals'|'finance';boardId?:string;cardId?:string;goalId?:string;occurrenceId?:string;dueDate?:string}
type Due = { key:string;source:Open['page'];title:string;context:string;date:string;time:string;timed:boolean;open:Open }
type Groups = Record<'overdue'|'today'|'soon',Due[]>
type LocaleArgs = Record<string,string>
const due=adapter as {
  DAY:number; SHOWN:string; tr:(key:string, values?:LocaleArgs)=>string; num:(value:number)=>string; workspaceDay:(now?:number)=>string; addDays:(day:string,delta:number)=>string
  collectDueItems:(input:{boards:unknown;goals:unknown;payments:unknown[];goalDone:(goal:unknown)=>boolean;currency:string})=>Due[]
  classify:(items:Due[],now:number)=>Groups; pendingNotifications:(items:Due[],now:number,shown:Record<string,number>)=>{key:string;item:Due;stage:string}[]
  readLocal:(key:string,fallback:Record<string,number>)=>unknown;writeLocal:(key:string,shown:Record<string,number>)=>void;whenText:(item:Due,now:number)=>string
  notificationsSupported:()=>boolean;notificationsEnabled:()=>boolean;enableNotifications:()=>Promise<void>;disableNotifications:()=>void
}
const browser=window as unknown as Window & {
  appStorage?:{getItem:(key:string)=>string|null}
  lifeOsCurrency?:{unit:()=>string}
  LifeGoalProgress?:{result:(goal:unknown,context:null)=>{pct:number}|undefined}
}
const t=due.tr
const bell=ref<HTMLButtonElement>(), banner=ref<HTMLButtonElement>(), panel=ref<HTMLElement>(), closeButton=ref<HTMLButtonElement>()
const opened=ref(false)
const now=ref(Date.now())
const records=shallowRef<Due[]>([])
const payments=shallowRef<unknown[]>([])
const paymentError=ref(false), notifyError=ref(''), notifyBusy=ref(false)
const supported=ref(due.notificationsSupported()), enabled=ref(due.notificationsEnabled()), denied=ref(supported.value&&Notification.permission==='denied')
const groups=computed(()=>due.classify(records.value,now.value))
const urgent=computed(()=>groups.value.overdue.length+groups.value.today.length)
const labels=[['overdue','Overdue'],['today','Today'],['soon','Coming up']] as const
const status=computed(()=>urgent.value?t('{overdue} overdue and {today} due today',{overdue:due.num(groups.value.overdue.length),today:due.num(groups.value.today.length)}):t('Nothing due today'))
const headline=computed(()=>[groups.value.overdue.length?t('{count} overdue',{count:due.num(groups.value.overdue.length)}):'',groups.value.today.length?t('{count} due today',{count:due.num(groups.value.today.length)}):''].filter(Boolean).join(' · '))
const noItems=computed(()=>!urgent.value&&!groups.value.soon.length)
const note=computed(()=>!supported.value?'This browser does not support notifications.':enabled.value?'Browser notifications are on for this device.':denied.value?'Notifications are blocked for this site in your browser settings.':'Get a notification when something is due.')
const life=new AbortController()
let refreshTimer=0,paymentsTimer=0,clockTimer=0,lastPaymentPoll=0,loading=false,retry=false
let lastObligations:string|null=null
function storageDoc(key:string){
  try{return JSON.parse(browser.appStorage?.getItem(key)||'null')||{}}
  catch{return{}}
}
function go(open:Open) {
  const route=target(open.page,open)
  if(!route)return
  if((route.page==='kanban'&&(!route.params.board||!route.params.card)) || (route.page==='goals'&&!route.params.goal) || (route.page==='finance'&&!route.params.payment))return
  opened.value=false
  window.lifeOsSpa?.navigate(route.page,route.params)
}
function updateDesktopState() {
  supported.value=due.notificationsSupported()
  enabled.value=due.notificationsEnabled()
  denied.value=supported.value&&Notification.permission==='denied'
}
function desktopNotify() {
  if(!due.notificationsEnabled())return
  const stored=due.readLocal(due.SHOWN,{})
  const shown:Record<string,number>=stored&&!Array.isArray(stored)&&typeof stored==='object'?Object.assign(Object.create(null),stored):Object.create(null)
  for(const [key,at] of Object.entries(shown))if(now.value-at>14*due.DAY)delete shown[key]
  for(const {key,item,stage} of due.pendingNotifications(records.value,now.value,shown)){
    shown[key]=now.value
    const prefix=stage==='due'?t(item.timed?'Due now':'Due today'):t('Due {date}',{date:due.whenText(item,now.value)})
    try{
      const spec=new Notification(prefix+': '+item.title,{body:item.context,tag:key})
      spec.onclick=()=>{if(!life.signal.aborted){window.focus();go(item.open)}spec.close()}
    }catch{/* Service-worker-only environments still display the in-app list. */}
  }
  due.writeLocal(due.SHOWN,shown)
}
function refresh() {
  now.value=Date.now()
  records.value=due.collectDueItems({
    boards:storageDoc('kanban_boards_v1').boards,goals:storageDoc('edi_goals_v1').goals,payments:payments.value,
    goalDone:goal=>browser.LifeGoalProgress?.result(goal,null)?.pct===100,
    currency:browser.lifeOsCurrency?.unit()||'',
  })
  updateDesktopState()
  desktopNotify()
}
async function loadPayments() {
  if(loading){retry=true;return}
  loading=true
  const today=due.workspaceDay()
  try{
    const params=new URLSearchParams({start:today,end:due.addDays(today,7)})
    const response=await fetch('/finance-obligations.php?'+params,{headers:{Accept:'application/json'},cache:'no-store',redirect:'error',signal:life.signal})
    if(!response.ok)throw new Error('Payment refresh failed')
    const payload=await response.json()
    payments.value=Array.isArray(payload.data?.occurrences)?payload.data.occurrences:[]
    paymentError.value=false
  }catch{if(!life.signal.aborted)paymentError.value=true}
  finally{
    loading=false
    lastPaymentPoll=Date.now()
    if(!life.signal.aborted){
      refresh()
      if(retry){retry=false;void loadPayments()}
    }
  }
}
async function open(show:boolean,restore=false) {
  opened.value=show
  if(show){
    refresh()
    await nextTick()
    closeButton.value?.focus()
  } else if(restore) bell.value?.focus()
}
async function toggleNotification() {
  if(notifyBusy.value||!supported.value||denied.value)return
  notifyBusy.value=true
  try{
    if(enabled.value)due.disableNotifications()
    else await due.enableNotifications()
    notifyError.value=''
  }catch(error){notifyError.value=error instanceof Error?error.message:String(error)}
  finally{notifyBusy.value=false;refresh()}
}
function outside(event:Event){
  if(!opened.value)return
  const node=event.target as Node
  if(!panel.value?.contains(node)&&!bell.value?.contains(node)&&!banner.value?.contains(node))void open(false)
}
function key(event:KeyboardEvent){
  if(event.key==='Escape'&&opened.value){event.preventDefault();void open(false,true)}
}
function workspaceChanged(){
  clearTimeout(refreshTimer)
  refreshTimer=window.setTimeout(()=>{
    refresh()
    const current=browser.appStorage?.getItem('edi_obligations_v1')??null
    if(current!==lastObligations){lastObligations=current;void loadPayments()}
  },300)
}
function visible(){
  if(document.hidden)return
  refresh()
  if(Date.now()-lastPaymentPoll>60_000)void loadPayments()
}
onMounted(async()=>{
  try{await window.appStorageReady}catch{return}
  if(life.signal.aborted)return
  lastObligations=browser.appStorage?.getItem('edi_obligations_v1')??null
  document.addEventListener('pointerdown',outside,{capture:true,signal:life.signal})
  document.addEventListener('click',outside,{signal:life.signal})
  document.addEventListener('keydown',key,{signal:life.signal})
  document.addEventListener('visibilitychange',visible,{signal:life.signal})
  addEventListener('app-storage-change',workspaceChanged,{signal:life.signal})
  addEventListener('lifeos-due-preference',refresh,{signal:life.signal})
  paymentsTimer=window.setInterval(loadPayments,5*60_000)
  clockTimer=window.setInterval(refresh,30_000)
  refresh()
  void loadPayments()
})
onBeforeUnmount(()=>{life.abort();clearTimeout(refreshTimer);clearInterval(paymentsTimer);clearInterval(clockTimer)})
</script>
<template>
  <Teleport to="#vue-due-nav">
    <button id="dueBell" ref="bell" type="button" class="due-bell" :class="{'has-overdue':groups.overdue.length}" aria-haspopup="dialog" :aria-expanded="opened" aria-controls="duePanel" :aria-label="t('Due items: {label}',{label:status})" :title="status" @click="open(!opened)"><WorkspaceDueIcon name="bell" /><span class="due-bell-count" :hidden="!urgent">{{ urgent>99?'99+':due.num(urgent) }}</span></button>
  </Teleport>
  <Teleport to="#vue-due-banner">
    <button ref="banner" type="button" class="due-banner" :class="{'is-overdue':groups.overdue.length}" :hidden="!urgent" @click="open(true)"><WorkspaceDueIcon name="bell" /><span><strong>{{ headline }}</strong> {{ t('across your tasks, goals and payments') }}</span><span class="due-banner-action">{{ t('Review') }}</span></button>
  </Teleport>
  <Teleport to="body">
    <section id="duePanel" ref="panel" class="due-panel" :hidden="!opened" role="dialog" aria-labelledby="duePanelTitle">
      <header><div><h2 id="duePanelTitle">{{ t('Due & overdue') }}</h2><p>{{ status }}</p></div><button ref="closeButton" type="button" class="due-close" :aria-label="t('Close')" @click="open(false,true)">×</button></header>
      <div class="due-body">
        <template v-for="[kind,label] in labels" :key="kind">
          <section v-if="groups[kind].length" class="due-group" :class="'due-group-'+kind"><h3>{{ t(label) }} <span>{{ due.num(groups[kind].length) }}</span></h3>
            <ul><li v-for="item in groups[kind]" :key="item.key"><button type="button" class="due-item" :class="'due-'+item.source" :data-due-key="item.key" @click="go(item.open)"><span class="due-item-icon"><WorkspaceDueIcon :name="item.source" /></span><span class="due-item-text"><strong dir="auto">{{ item.title }}</strong><small dir="auto">{{ item.context }}</small></span><span class="due-item-when">{{ due.whenText(item,now) }}</span></button></li></ul>
          </section>
        </template>
        <div v-if="noItems" class="due-empty"><WorkspaceDueIcon name="bell" /><strong>{{ t("You're all caught up") }}</strong><span>{{ t('Nothing is overdue or due soon.') }}</span></div>
        <p v-if="paymentError" class="due-error">{{ t('Finance payments could not be checked. They will be retried shortly.') }}</p>
      </div>
      <footer><p v-if="!supported" class="due-notify-note">{{ t(note) }}</p><div v-else class="due-notify"><span>{{ t(note) }}</span><button v-if="!denied" type="button" :data-due-notify="enabled?'off':'on'" :disabled="notifyBusy" @click="toggleNotification">{{ t(enabled?'Turn off':'Turn on') }}</button></div><p v-if="notifyError" class="due-error" role="alert">{{ t(notifyError) }}</p></footer>
    </section>
  </Teleport>
</template>
