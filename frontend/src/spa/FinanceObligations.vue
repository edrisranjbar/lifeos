<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,reactive,ref,shallowRef,watch} from 'vue'
import FinanceDueRow from './FinanceDueRow.vue'
import FinancePlanRow from './FinancePlanRow.vue'
import {retainRouteDialogs} from './retained-dialogs'
import type {FinanceState} from './finance-ledger'
import {ACTIVE_PERIOD_KEY, LEGACY_KEY, OBLIGATIONS_KEY, PERIODS_KEY, actionPayload, emptyTotals, exactLedgerChoices, formatter, isOpen, monthPattern, newDraft, newPlan, payPayload, sumDues, units, words, type ActionKind, type Decision, type Direction, type Occurrence, type Plan, type Translate, type View} from './finance-obligations'

const props=defineProps<{active:boolean;params:Record<string,string>}>()
const emit=defineEmits<{'view-ledger':[period:string,id:string,kind:'income'|'expense']}>()
const browser=window as unknown as {
  appStorageReady:Promise<unknown>
  appStorage:{getItem(key:string):string|null;sync():Promise<unknown>;mutateItems(keys:string[],apply:(params:{csrf:string;revisions:Record<string,string|null>})=>Promise<unknown>):Promise<unknown>}
  lifeOsDates:{day():string;timezone():string}
  lifeOsCurrency?:{unit():string}
  lifeOsI18n:{t:Translate;number(n:number):string;locale(fallback:string):string}
}
const tr=browser.lifeOsI18n.t
const money=(n:number)=>browser.lifeOsI18n.number(n||0)
const today=ref(browser.lifeOsDates.day())
const root=ref<HTMLElement>()
const planDialog=ref<HTMLDialogElement>()
const editDialog=ref<HTMLDialogElement>()
const payDialog=ref<HTMLDialogElement>()
const actionDialog=ref<HTMLDialogElement>()
const titleInput=ref<HTMLInputElement>()
const direction=ref<Direction>('debt')
const filter=ref<'open'|'paid'|'rejected'|'all'>('open')
const search=ref('')
const month=ref(today.value.slice(0,7))
const requested=ref('')
const refreshing=ref(false)
const mutating=ref(false)
const status=ref(tr('Loading…'))
const view=shallowRef<View>()
const payment=shallowRef<Occurrence>()
const editing=shallowRef<Plan>()
const action=shallowRef<{kind:ActionKind;id:string}>()
const planForm=reactive(newDraft(direction.value,today.value))
const editForm=reactive({title:'',payee:'',notes:'',amount:0,from:'',allUnpaid:true})
const payForm=reactive({period:'',date:'',mode:'create' as 'create'|'link',category:'',entry:'',note:''})
const actionForm=reactive({date:'',note:''})
const errors=reactive({new:'',edit:'',pay:'',action:''})
const rawPeriods=shallowRef<Record<string,FinanceState>>({})
const decisions=shallowRef<Record<string,Decision>>({})
const currency=ref(browser.lifeOsCurrency?.unit()??tr('Toman'))
const repeat=formatter(tr,money)
const format=(date:string,opts:Intl.DateTimeFormatOptions) => {
  const parsed=new Date(date+'T12:00:00Z')
  return Number.isNaN(+parsed)?date:new Intl.DateTimeFormat(browser.lifeOsI18n.locale('en-GB'),{timeZone:'UTC',...opts}).format(parsed)
}
const longDate=(date:string)=>format(date,{day:'numeric',month:'short',year:'numeric'})
const shortDate=(date:string)=>format(date,{day:'numeric',month:'short'})
const totalsFor=(dir:Direction)=>(dir==='credit'?view.value?.creditTotals:view.value?.totals)??emptyTotals
const monthName=computed(()=>format(month.value+'-15',{month:'long'})+(month.value.slice(0,4)!==today.value.slice(0,4)?' '+month.value.slice(0,4):''))
const upcoming=computed(()=>view.value?.upcoming??[])
const occurrences=computed(()=>view.value?.occurrences??[])
const ourPlans=computed(()=>view.value?.plans.filter(p=>p.direction===direction.value)??[])
const totals=computed(()=>totalsFor(direction.value))
const percent=computed(()=>totals.value.committed?Math.round(totals.value.paid/totals.value.committed*100):0)
const w=computed(()=>words(tr,direction.value))
const tabs=computed(()=>(['debt','credit'] as const).map(dir=>{
  const t=totalsFor(dir)
  return {dir,label:words(tr,dir).tab,outstanding:t.carryOver+t.remaining+(t.later??0),late:t.overdue+t.carryOver}
}))
const stats=computed(()=>[{label:tr('Due'),value:totals.value.committed,tone:''},{label:w.value.paid,value:totals.value.paid,tone:'good'},
  {label:w.value.left,value:totals.value.remaining,tone:totals.value.remaining?'warn':''},
  ...(totals.value.carryOver?[{label:tr('Earlier'),value:totals.value.carryOver,tone:'bad'}]:[]),
  ...(totals.value.later?[{label:tr('Later'),value:totals.value.later,tone:''}]:[])])
const hasData=computed(()=>ourPlans.value.length>0 || [...occurrences.value,...upcoming.value].some(o=>o.direction===direction.value))
function matches(o:Occurrence){return o.direction===direction.value && `${o.title} ${o.payee}`.toLowerCase().includes(search.value.toLowerCase())}
const visible=computed(()=>occurrences.value.filter(o=>matches(o)&&(filter.value==='all'||(filter.value==='open'?isOpen(o):o.status===filter.value))))
const groups=computed(()=>{
  if(filter.value!=='open')return visible.value.length?[{key:'results',label:'',tone:'',items:visible.value}]:[]
  const call=view.value
  const weeks=call?Math.round((Date.parse(call.upcomingEnd||call.end)-Date.parse(call.end))/604800000):0
  return [
    {key:'overdue',label:tr('Overdue'),tone:'bad',items:visible.value.filter(o=>o.overdue)},
    {key:'month',label:'Rest of '+monthName.value,tone:'',items:visible.value.filter(o=>!o.overdue)},
    {key:'upcoming',label:'Coming up · next '+weeks+' weeks',tone:'',items:upcoming.value.filter(o=>matches(o)&&isOpen(o))},
  ].filter(group=>group.items.length)
})
const verbs:Record<string,string>={pay:'Recorded',undo:'Undid',reject:'Deferred',restore:'Restored',delete:'Deleted'}
const history=computed(()=>{
  const names=new Map(view.value?.plans.map(p=>[p.id,p.title]))
  return [...(view.value?.history??[])].reverse().map((item,index)=>({
    ...item,key:`${item.at}:${item.occurrenceId}:${index}`,label:tr(verbs[item.action]||item.action),
    name:names.get(item.occurrenceId.split(':')[0])||(item.action==='delete'?item.note:'')||tr('Removed entry'),
    time:new Date(item.at).toLocaleString(browser.lifeOsI18n.locale('en-GB'),{timeZone:browser.lifeOsDates.timezone(),day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}),
  }))
})
const newWords=computed(()=>words(tr,planForm.direction))
const recurring=computed(()=>planForm.schedule==='recurring')
const split=computed(()=>recurring.value&&planForm.mode==='split')
const countVisible=computed(()=>recurring.value&&(split.value||planForm.ends==='count'))
const endVisible=computed(()=>recurring.value&&!split.value&&planForm.ends==='date')
const optionalVisible=computed(()=>recurring.value&&!split.value&&planForm.direction==='debt')
watch(optionalVisible,visible=>{if(!visible)planForm.optional=false})
const preview=computed(()=>{
  const amount=Number(planForm.amount), count=Number(planForm.count), start=planForm.startDate, date=longDate(start), every=repeat(planForm.frequency,Number(planForm.interval)||1).toLowerCase(), unit=currency.value
  if(!amount||!start)return ''
  if(!recurring.value)return tr('{amount} {unit} {direction} on {date}.',{amount:money(amount),unit,direction:tr(planForm.direction==='credit'?'to receive':'to pay'),date})
  if(split.value)return count>0&&amount>=count?tr('{count} payments of {amount} {unit}, {repeat}, starting {date}{last}.',{count:money(count),amount:money(Math.floor(amount/count)),unit,repeat:every,date,last:amount%count?tr(' (last one {amount})',{amount:money(Math.floor(amount/count)+amount%count)}):''}):tr('Enter how many payments to split the total into.')
  return tr('{amount} {unit} {repeat}, starting {date}{end}.',{amount:money(amount),unit,repeat:every,date,end:planForm.ends==='count'&&count?tr(', {count} times',{count:money(count)}):planForm.ends==='date'&&planForm.endDate?tr(', until {date}',{date:longDate(planForm.endDate)}):tr(', with no end date')})
})
const isCredit=computed(()=>payment.value?.direction==='credit')
const linkChoices=computed(()=>payment.value?exactLedgerChoices(rawPeriods.value[payForm.period],payForm.period,payment.value,decisions.value,money,tr):undefined)
watch(linkChoices, options=>{
  if(!options?.categories.some(category=>category.id===payForm.category))payForm.category=options?.categories[0]?.id||''
  if(!options?.entries.some(entry=>entry.id===payForm.entry))payForm.entry=''
})
const actionCopy=computed(()=>{
  const current=action.value
  if(!current)return {heading:'',copy:''}
  const item=findDue(current.id), plan=view.value?.plans.find(p=>p.id===current.id), credit=(item||plan)?.direction==='credit'
  const headings={cancel:'Stop future dues',delete:'Delete this entry?',undo:credit?'Undo receipt':'Undo payment',reject:item?.optional?'Skip this period':credit?'Mark as late':'Defer payment',restore:'Mark as expected again'}
  const copy={
    cancel:()=>tr('No new dues are created from the chosen date. Earlier dues and anything already recorded stay as they are.'),
    delete:()=>tr('Delete “{title}” and its entire schedule, including overdue dues? Recorded payments or receipts must be undone first. Ledger entries are not deleted here.',{title:plan?.title||''}),
    undo:()=>tr("The {value0} created for this {value1} is removed from the ledger (if you haven’t edited it). A linked existing entry is kept and just unlinked.",{value0:tr(credit?'income':'expense'),value1:tr(credit?'receipt':'payment')}),
    reject:()=>tr(item?.optional?'Only this period is skipped. The next one stays scheduled.':credit?'The amount is still owed to you. It stays expected and shows as overdue after the due date.':'The amount is still owed. Deferring does not move the due date; it shows as overdue after it.'),
    restore:()=>tr('This due becomes expected again.'),
  }
  return {heading:tr(headings[current.kind]),copy:copy[current.kind]()}
})

const signal=new AbortController()
let ready=false
let sequence=0
let targetSequence=0
let request:AbortController|undefined
let lookup:AbortController|undefined
let refreshTimer:ReturnType<typeof setTimeout>|undefined
let tick:ReturnType<typeof setInterval>|undefined
let dialogs:ReturnType<typeof retainRouteDialogs>|undefined
let baseline:string|null=null
const noEntries:FinanceState={categories:[],expenses:[],incomes:[]}
function parse<T>(key:string):T|null { return JSON.parse(browser.appStorage.getItem(key)||'null') as T|null }
function readLedger() {
  rawPeriods.value=parse<Record<string,FinanceState>>(PERIODS_KEY)??{Current:parse<FinanceState>(LEGACY_KEY)??noEntries}
  decisions.value=parse<{decisions?:Record<string,Decision>}>(OBLIGATIONS_KEY)?.decisions??{}
  currency.value=browser.lifeOsCurrency?.unit()??tr('Toman')
}
function findDue(id:string){return occurrences.value.find(o=>o.id===id)||upcoming.value.find(o=>o.id===id)}
async function refresh(){
  if(!ready||!props.active||signal.signal.aborted)return
  const token=++sequence
  request?.abort();request=new AbortController()
  const options={cache:'no-store',redirect:'error',signal:request.signal} as const
  refreshing.value=true
  const current=()=>token===sequence&&!signal.signal.aborted&&props.active
  try{
    const first=month.value+'-01',last=new Date(Date.UTC(Number(month.value.slice(0,4)),Number(month.value.slice(5)),0)).toISOString().slice(0,10)
    await browser.appStorage.sync()
    if(!current())return
    today.value=browser.lifeOsDates.day();readLedger()
    const response=await fetch(`/finance-obligations.php?start=${first}&end=${last}`,options),result=await response.json()
    if(!response.ok)throw Error(result.error?.message||tr('Unable to load debts and credits.'))
    if(current()){view.value=result.data;status.value=''}
  }catch(error){if(current())status.value=(error as Error).message}
  finally{if(current())refreshing.value=false}
}
async function mutate(payload:Record<string,unknown>) {
  if(mutating.value || signal.signal.aborted)return false
  mutating.value=true
  const keys=['pay','undo'].includes(String(payload.action))?[OBLIGATIONS_KEY,PERIODS_KEY,LEGACY_KEY]:[OBLIGATIONS_KEY]
  try{
    await browser.appStorage.mutateItems(keys,async({csrf,revisions})=>{
      if(payload.action!=='create' && browser.appStorage.getItem(OBLIGATIONS_KEY)!==baseline)throw Error(tr('This record changed. Close and reopen the form before saving.'))
      const response=await fetch('/finance-obligations.php',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({...payload,revisions})})
      const result=await response.json()
      if(!response.ok)throw Object.assign(Error(result.error?.message||tr('Unable to save.')),{stateConflict:response.status===409&&result.error?.code==='state_conflict'})
      return result.data
    })
    await refresh()
    return true
  }finally{mutating.value=false}
}
function watchBaseline(){baseline=browser.appStorage.getItem(OBLIGATIONS_KEY)}
async function openNew(){
  if(!view.value||mutating.value||!props.active)return
  Object.assign(planForm,newDraft(direction.value,browser.lifeOsDates.day()));errors.new=''
  planDialog.value?.showModal()
  await nextTick();titleInput.value?.focus()
}
async function submitNew(){
  errors.new=''
  try{if(await mutate({action:'create',plan:newPlan(planForm)})){direction.value=planForm.direction;filter.value='open';planDialog.value?.close()}}
  catch(error){errors.new=(error as Error).message}
}
function edit(id:string){
  if(mutating.value||!props.active)return
  editing.value=view.value?.plans.find(p=>p.id===id)
  if(!editing.value)return
  const item=editing.value
  watchBaseline();errors.edit=''
  Object.assign(editForm,{title:item.title,payee:item.payee||'',notes:item.notes||'',amount:item.currentAmount??item.amount,from:browser.lifeOsDates.day(),allUnpaid:true})
  editDialog.value?.showModal()
}
async function openPlan(id:string){if(!id||mutating.value)return;await refresh();edit(id)}
async function submitEdit(){
  if(!editing.value)return
  errors.edit=''
  try{
    const plan={title:editForm.title.trim(),payee:editForm.payee.trim(),notes:editForm.notes.trim(),...(editing.value.type==='recurring'?{amount:Number(editForm.amount),effectiveFrom:editForm.from,applyToUnpaid:editForm.allUnpaid}:{})}
    if(await mutate({action:'update',planId:editing.value.id,plan}))editDialog.value?.close()
  }catch(error){errors.edit=(error as Error).message}
}
function pay(id:string){
  if(mutating.value||!props.active)return
  payment.value=findDue(id)
  if(!payment.value||payment.value.status==='paid')return
  watchBaseline();errors.pay=''
  try{readLedger()}catch{status.value=tr('Unable to read this ledger. Refresh and try again.');return}
  const active=browser.appStorage.getItem(ACTIVE_PERIOD_KEY)
  const period=active&&Object.hasOwn(rawPeriods.value,active)?active:Object.keys(rawPeriods.value)[0]
  Object.assign(payForm,{period:period||'',date:browser.lifeOsDates.day(),mode:'create',category:'',entry:'',note:''})
  payDialog.value?.showModal()
}
function resetPaymentOptions(){payForm.category=linkChoices.value?.categories[0]?.id||'';payForm.entry=''}
async function submitPay(){
  if(!payment.value)return
  errors.pay=''
  try{if(await mutate(payPayload(payment.value,payForm)))payDialog.value?.close()}
  catch(error){errors.pay=(error as Error).message}
}
function confirm(kind:ActionKind,id:string){
  if(mutating.value||!props.active)return
  watchBaseline();errors.action=''
  action.value={kind,id}
  Object.assign(actionForm,{date:browser.lifeOsDates.day(),note:''});actionDialog.value?.showModal()
}
async function submitAction(){
  const current=action.value
  if(!current)return
  errors.action=''
  try{if(await mutate(actionPayload(current.kind,current.id,actionForm)))actionDialog.value?.close()}
  catch(error){errors.action=(error as Error).message}
}
async function openPayment(id:string,due?:string){
  if(!id||mutating.value||!ready||!props.active)return
  const token=++targetSequence
  const current=()=>token===targetSequence&&props.active&&!signal.signal.aborted
  lookup?.abort();lookup=new AbortController()
  requested.value=id
  filter.value='all';search.value=''
  const newMonth=due?.slice(0,7)
  if(newMonth&&monthPattern.test(newMonth)&&newMonth!==month.value){month.value=newMonth;await refresh()}
  if(!current())return
  try {
    let item=findDue(id)
    if(!item){
      const response=await fetch('/finance-obligations.php?occurrence='+encodeURIComponent(id),{cache:'no-store',redirect:'error',signal:lookup.signal})
      const result=await response.json()
      if(!response.ok||typeof result.data?.date!=='string')throw Error(result.error?.message||tr('Unable to open this due.'))
      if(!current())return
      item=result.data as Occurrence
      month.value=item.date.slice(0,7);await refresh()
    }
    if(!current())return
    direction.value=item.direction||'debt'
    await nextTick()
    if(current())[...(root.value?.querySelectorAll<HTMLElement>('[data-id]')||[])].find(row=>row.dataset.id===id)?.scrollIntoView?.({block:'center',behavior:'auto'})
  }catch(error){if(current())status.value=(error as Error).message}
}
function changeMonth(event:Event){
  const field=event.currentTarget as HTMLInputElement
  if(monthPattern.test(field.value)){month.value=field.value;void refresh()}
  else field.value=month.value
}
function close(dialog?:HTMLDialogElement){if(!mutating.value)dialog?.close()}
function cancelDialog(event:Event){if(mutating.value)event.preventDefault()}
function tabKey(event:KeyboardEvent){
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return
  event.preventDefault()
  direction.value=event.key==='Home'?'debt':event.key==='End'?'credit':direction.value==='debt'?'credit':'debt'
  root.value?.querySelector<HTMLButtonElement>('#obTab-'+direction.value)?.focus()
}
function selectFilter(next:typeof filter.value){filter.value=next}
function closeMenus(event:MouseEvent){
  for(const menu of root.value?.querySelectorAll<HTMLDetailsElement>('.ob-more[open]')||[])if(!menu.contains(event.target as Node))menu.open=false
}
function onStorage(){
  if(!ready||!props.active||mutating.value)return
  try{readLedger()}catch{/* refresh reports unreadable state without clearing the draft */}
  clearTimeout(refreshTimer);refreshTimer=setTimeout(refresh,200)
}
function deactivate(){
  ++sequence;++targetSequence;request?.abort();lookup?.abort();clearTimeout(refreshTimer)
  refreshing.value=false;dialogs?.suspend()
}
function applyRoute(){
  if(!ready||!props.active||mutating.value)return
  if(props.params.payment)void openPayment(props.params.payment,props.params.due)
  else {++targetSequence;lookup?.abort();requested.value=''}
}
watch(()=>props.active,async active=>{
  if(!active){deactivate();return}
  dialogs?.restore()
  await refresh();applyRoute()
},{flush:'sync'})
watch([()=>props.params.payment,()=>props.params.due],applyRoute)
onMounted(async()=>{
  if(root.value)dialogs=retainRouteDialogs(root.value)
  try{
    await browser.appStorageReady
    if(signal.signal.aborted)return
    ready=true;readLedger()
    if(props.params.payment&&props.params.due&&monthPattern.test(props.params.due.slice(0,7)))month.value=props.params.due.slice(0,7)
    window.addEventListener('app-storage-change',onStorage,{signal:signal.signal})
    document.addEventListener('click',closeMenus,{signal:signal.signal})
    tick=setInterval(()=>{if(document.visibilityState==='visible'&&props.active&&!mutating.value)void refresh()},60000)
    await refresh();applyRoute()
  }catch{if(!signal.signal.aborted)status.value=tr('Unable to load debts and credits. Reload to retry.')}
})
onBeforeUnmount(()=>{signal.abort();deactivate();clearInterval(tick);dialogs?.dispose()})
defineExpose({openPayment,openPlan,refresh})
</script>

<template>
<div ref="root" class="finance-native-obligations">
<section id="obligations" class="obligations ledger-card" aria-labelledby="obHeading">
  <header class="ob-head"><h2 id="obHeading">{{ tr('Who owes what') }}</h2>
    <div class="ob-head-actions"><label class="ob-month"><span class="sr-only">{{ tr('Month') }}</span><input id="obMonth" type="month" :value="month" required :aria-label="tr('Month')" @change="changeMonth"></label>
      <button id="obRefresh" type="button" class="ob-icon-btn" :aria-label="tr('Refresh')" :title="tr('Refresh')" :disabled="refreshing||mutating" @click="refresh"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg></button>
      <button id="obNew" type="button" class="btn-primary" :disabled="!view||mutating" @click="openNew">{{ tr('＋ New') }}</button>
    </div>
  </header>
  <p id="obStatus" role="status" aria-live="polite">{{ status }}</p>
  <div class="ob-sides" role="tablist" :aria-label="tr('Debts and credits')" @keydown="tabKey">
    <button v-for="tab in tabs" :id="'obTab-'+tab.dir" :key="tab.dir" type="button" role="tab" :data-tab="tab.dir" aria-controls="obPanel" class="ob-side" :class="'ob-side-'+tab.dir" :aria-selected="tab.dir===direction" :tabindex="tab.dir===direction?0:-1" :disabled="mutating" @click="direction=tab.dir">
      <span class="ob-side-row"><span class="ob-side-label">{{ tab.label }}</span><strong>{{ money(tab.outstanding) }} <small>{{ currency }}</small></strong></span>
      <span v-if="tab.late" class="ob-side-meta"><em>{{ tr('{amount} overdue',{amount:money(tab.late)}) }}</em></span>
    </button>
  </div>
  <div id="obPanel" role="tabpanel" class="ob-panel" :aria-labelledby="'obTab-'+direction">
    <div id="obStats" class="ob-stats" :hidden="!hasData">
      <div class="ob-period"><div class="ob-period-bar" role="progressbar" :aria-label="monthName+': '+percent+'% '+w.done" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100"><span :style="{width:percent+'%'}"></span></div><small>{{ totals.committed?money(percent)+'% '+w.done:tr('Nothing due') }}</small></div>
      <div class="ob-stat-grid"><div v-for="stat in stats" :key="stat.label" class="ob-stat" :class="stat.tone"><span>{{ stat.label }}</span><strong>{{ money(stat.value) }}</strong></div></div>
    </div>
    <div class="ob-filters" :hidden="!hasData">
      <div class="ob-segment" role="group" :aria-label="tr('Show')">
        <button v-for="item in (['open','paid','rejected','all'] as const)" :id="item==='paid'?'obFilterPaid':item==='rejected'?'obFilterRejected':undefined" :key="item" type="button" :data-filter="item" :aria-pressed="item===filter" :disabled="mutating" @click="selectFilter(item)">{{ tr(item==='open'?'To do':item==='paid'?(direction==='credit'?'Received':'Paid'):item==='rejected'?(direction==='credit'?'Late':'Deferred'):'All') }}</button>
      </div><input id="obSearch" type="search" v-model="search" :aria-label="tr('Search')" :placeholder="tr('Search name or person')">
    </div>
    <div id="obList" class="ob-list">
      <template v-for="group in groups" :key="group.key">
        <section v-if="group.label" class="ob-group" :aria-label="group.label"><h4 class="ob-group-head" :class="group.tone"><span>{{ group.label }}</span><span>{{ money(sumDues(group.items)) }} <small>{{ currency }}</small></span></h4>
          <FinanceDueRow v-for="due in group.items" :key="due.id" v-bind="{due,month,today,selected:requested,disabled:mutating,tr,money,format,longDate}" @pay="pay" @edit="edit" @action="confirm" @ledger="(period,id,kind)=>$emit('view-ledger',period,id,kind)" />
        </section>
        <template v-else><FinanceDueRow v-for="due in group.items" :key="due.id" v-bind="{due,month,today,selected:requested,disabled:mutating,tr,money,format,longDate}" @pay="pay" @edit="edit" @action="confirm" @ledger="(period,id,kind)=>$emit('view-ledger',period,id,kind)" /></template>
      </template>
      <div v-if="view&&!groups.length" class="ob-empty"><strong>{{ tr(filter==='open'?'All clear.':'Nothing here.') }}</strong><span>{{ w.empty }}</span></div>
    </div>
    <details class="ob-plans" id="obPlansBlock" :hidden="!ourPlans.length"><summary><span id="obPlansHeading">{{ w.plans }}</span><span class="ob-muted" id="obPlansCount">{{ ourPlans.length?money(ourPlans.length):'' }}</span></summary><div id="obPlans">
      <FinancePlanRow v-for="plan in ourPlans" :key="plan.id" v-bind="{plan,today,disabled:mutating,tr,money,longDate,shortDate}" @edit="edit" @action="confirm" />
    </div></details>
  </div>
  <details class="ob-history"><summary>{{ tr('Recent activity') }}</summary><div id="obHistory">
    <p v-for="item in history" :key="item.key"><span>{{ item.time }}</span>{{ item.label }} · {{ item.name }}<template v-if="item.note&&item.action!=='delete'"> · <i dir="auto">{{ item.note }}</i></template></p>
    <p v-if="!history.length" class="ob-muted">{{ tr('No activity yet.') }}</p>
  </div></details>
</section>

<dialog ref="planDialog" id="obPlanDialog" class="ob-dialog" aria-labelledby="obPlanHeading" @cancel="cancelDialog"><form id="obPlanForm" :inert="mutating" @submit.prevent="submitNew">
  <header class="ob-dialog-head"><h2 id="obPlanHeading">{{ tr(planForm.direction==='credit'?'Money owed to me':'Money I owe') }}</h2><button type="button" class="ob-close" data-close :aria-label="tr('Close')" @click="close(planDialog)">✕</button></header>
  <div class="ob-choice" role="radiogroup" :aria-label="tr('Direction')"><label><input type="radio" name="direction" value="debt" v-model="planForm.direction"><span><b>{{ tr('I owe') }}</b><small>{{ tr('Money I need to pay') }}</small></span></label><label><input type="radio" name="direction" value="credit" v-model="planForm.direction"><span><b>{{ tr('Owed to me') }}</b><small>{{ tr('Money I should receive') }}</small></span></label></div>
  <div class="ob-tabs" role="radiogroup" :aria-label="tr('Schedule')"><label><input type="radio" name="schedule" value="once" v-model="planForm.schedule"><span>{{ tr('One-time') }}</span></label><label><input type="radio" name="schedule" value="recurring" v-model="planForm.schedule"><span>{{ tr('Recurring') }}</span></label></div>
  <label>{{ tr('Name') }}<input ref="titleInput" name="title" id="obTitle" required maxlength="180" dir="auto" v-model="planForm.title" :placeholder="newWords.name"></label>
  <label><span id="obPartyLabel">{{ newWords.party }}</span><input name="payee" id="obParty" maxlength="180" dir="auto" v-model="planForm.payee" :placeholder="newWords.partyHint"></label>
  <fieldset id="obRecurringMode" class="ob-tabs ob-tabs-sub" :hidden="!recurring"><legend class="sr-only">{{ tr('Amount type') }}</legend><label><input type="radio" name="mode" value="fixed" v-model="planForm.mode"><span>{{ tr('Same amount each time') }}</span></label><label><input type="radio" name="mode" value="split" v-model="planForm.mode"><span>{{ tr('Split a total') }}</span></label></fieldset>
  <div class="ob-fields"><label><span id="obAmountLabel">{{ tr(split?'Total amount · {value0}':recurring?'Amount each time · {value0}':'Amount · {value0}',{value0:currency}) }}</span><input name="amount" id="obAmount" type="number" inputmode="numeric" min="1" max="1000000000000" step="1" required v-model.number="planForm.amount"></label>
  <label><span id="obStartLabel">{{ tr(recurring?'First due date':'Due date') }}</span><input name="startDate" id="obStart" type="date" min="2000-01-01" required v-model="planForm.startDate"></label></div>
  <div id="obRepeat" :hidden="!recurring">
    <div class="ob-fields"><label>{{ tr('Repeats every') }}<span class="ob-inline"><input name="interval" id="obInterval" type="number" min="1" max="12" step="1" :required="recurring" :disabled="!recurring" v-model.number="planForm.interval"><select name="frequency" id="obFrequency" v-model="planForm.frequency"><option v-for="value in ['monthly','weekly','yearly','daily']" :key="value" :value="value">{{ tr(units.find(unit=>unit.value===value)?.label||value) }}</option></select></span></label>
    <label id="obEndsLabel" :hidden="split">{{ tr('Ends') }}<select id="obEnds" v-model="planForm.ends"><option value="never">{{ tr('Never') }}</option><option value="count">{{ tr('After a number of payments') }}</option><option value="date">{{ tr('On a date') }}</option></select></label></div>
    <div class="ob-fields"><label id="obCountLabel" :hidden="!countVisible">{{ tr('Number of payments') }}<input name="count" id="obCount" type="number" min="1" max="600" step="1" :required="countVisible" :disabled="!countVisible" v-model.number="planForm.count"></label><label id="obEndLabel" :hidden="!endVisible">{{ tr('Last date') }}<input name="endDate" id="obEnd" type="date" :required="endVisible" :disabled="!endVisible" v-model="planForm.endDate"></label></div>
    <label class="ob-check" id="obOptionalLabel" :hidden="!optionalVisible"><input id="obOptional" type="checkbox" v-model="planForm.optional"> {{ tr('Optional subscription: I may skip a period') }}</label>
  </div>
  <p id="obPreview" class="ob-preview">{{ preview }}</p>
  <label>{{ tr('Notes') }}<textarea name="notes" rows="2" maxlength="3000" dir="auto" :placeholder="tr('Optional')" v-model="planForm.notes"></textarea></label>
  <p class="ob-note">{{ tr('Due dates stay fixed. Recurring amounts can be changed from a chosen date without rewriting earlier dues or recorded payments.') }}</p><p id="obPlanError" class="ob-error" role="alert">{{ errors.new }}</p>
  <footer class="ob-dialog-actions"><button type="button" data-close class="btn-ghost" @click="close(planDialog)">{{ tr('Cancel') }}</button><button class="btn-primary" id="obSavePlan" :disabled="mutating">{{ tr('Save') }}</button></footer>
</form></dialog>

<dialog ref="editDialog" id="obEditDialog" class="ob-dialog" aria-labelledby="obEditHeading" @cancel="cancelDialog"><form id="obEditForm" :inert="mutating" @submit.prevent="submitEdit">
  <header class="ob-dialog-head"><h2 id="obEditHeading">{{ tr('Edit details') }}</h2><button type="button" class="ob-close" data-close :aria-label="tr('Close')" @click="close(editDialog)">✕</button></header>
  <label>{{ tr('Name') }}<input id="obEditTitle" required maxlength="180" dir="auto" v-model="editForm.title"></label><label><span id="obEditPartyLabel">{{ words(tr,editing?.direction||'debt').party }}</span><input id="obEditParty" maxlength="180" dir="auto" v-model="editForm.payee"></label><label>{{ tr('Notes') }}<textarea id="obEditNotes" rows="3" maxlength="3000" dir="auto" v-model="editForm.notes"></textarea></label>
  <div id="obEditAmountFields" :hidden="editing?.type!=='recurring'">
    <label class="ob-check"><input id="obEditAllUnpaid" type="checkbox" v-model="editForm.allUnpaid">{{ tr('Apply to all unpaid dues, including overdue') }}</label>
    <div class="ob-fields"><label>{{ tr('Amount each time · {value0}',{value0:currency}) }}<input id="obEditAmount" type="number" min="1" max="1000000000000" step="1" v-model.number="editForm.amount" :disabled="editing?.type!=='recurring'" :required="editing?.type==='recurring'"></label><label>{{ tr('Apply amount from') }}<input id="obEditFrom" type="date" v-model="editForm.from" :min="editing?.startDate" :disabled="editing?.type!=='recurring'||editForm.allUnpaid" :required="editing?.type==='recurring'&&!editForm.allUnpaid"></label></div>
    <p class="ob-note">{{ tr('With all unpaid dues selected, overdue and upcoming unpaid amounts are updated together. Otherwise the chosen date applies. Recorded payments and receipts never change.') }}</p>
  </div><p class="ob-note">{{ tr('Due dates and repeat frequency stay as scheduled.') }}</p><p id="obEditError" class="ob-error" role="alert">{{ errors.edit }}</p>
  <footer class="ob-dialog-actions"><button type="button" data-close class="btn-ghost" @click="close(editDialog)">{{ tr('Cancel') }}</button><button class="btn-primary" id="obSaveEdit" :disabled="mutating">{{ tr('Save') }}</button></footer>
</form></dialog>

<dialog ref="payDialog" id="obPayDialog" class="ob-dialog" aria-labelledby="obPayHeading" @cancel="cancelDialog"><form id="obPayForm" :inert="mutating" @submit.prevent="submitPay">
  <header class="ob-dialog-head"><h2 id="obPayHeading">{{ words(tr,payment?.direction||'debt').record }}</h2><button type="button" class="ob-close" data-close :aria-label="tr('Close')" @click="close(payDialog)">✕</button></header>
  <div v-if="payment" class="ob-pay-summary" id="obPaySummary"><strong>{{ money(payment.amount) }} <small>{{ currency }}</small></strong><span dir="auto">{{ payment.title+(payment.payee?' · '+payment.payee:'') }}</span><span>{{ tr('Due {date}',{date:longDate(payment.date)}) }}</span></div>
  <div class="ob-fields"><label>{{ tr('Ledger period') }}<select id="obPayPeriod" required v-model="payForm.period" @change="resetPaymentOptions"><option v-for="period in Object.keys(rawPeriods)" :key="period" :value="period">{{ period }}</option></select></label><label>{{ tr('Date') }}<input id="obPayDate" type="date" required :max="today" v-model="payForm.date"></label></div>
  <label>{{ tr('In the ledger') }}<select id="obPayMode" v-model="payForm.mode" @change="resetPaymentOptions"><option value="create" id="obPayCreate">{{ tr(isCredit?'Add it as new income':'Add a new expense') }}</option><option value="link" id="obPayLink">{{ tr(isCredit?'Link an income already in the ledger':'Link an expense already in the ledger') }}</option></select></label>
  <label id="obCategoryLabel" :hidden="payForm.mode==='link'||isCredit">{{ tr('Expense category') }}<select id="obPayCategory" v-model="payForm.category" :required="payForm.mode!=='link'&&!isCredit" :disabled="payForm.mode==='link'||isCredit"><option v-for="category in linkChoices?.categories" :key="category.id" :value="category.id">{{ category.label }}</option></select></label>
  <label id="obEntryLabel" :hidden="payForm.mode!=='link'"><span id="obEntryText">{{ tr(isCredit?'Income with the same amount':'Expense with the same amount') }}</span><select id="obPayEntry" v-model="payForm.entry" :required="payForm.mode==='link'" :disabled="payForm.mode!=='link'"><option value="">{{ tr(linkChoices?.entries.length?'Choose one':'None with this exact amount') }}</option><option v-for="entry in linkChoices?.entries" :key="entry.id" :value="entry.id">{{ entry.label }}</option></select></label>
  <label>{{ tr('Note') }}<textarea id="obPayNote" rows="2" maxlength="1000" dir="auto" :placeholder="tr('Optional')" v-model="payForm.note"></textarea></label><p id="obPayError" class="ob-error" role="alert">{{ errors.pay }}</p>
  <footer class="ob-dialog-actions"><button type="button" data-close class="btn-ghost" @click="close(payDialog)">{{ tr('Cancel') }}</button><button class="btn-primary" id="obSavePayment" :disabled="mutating">{{ tr(isCredit?'Mark received':'Confirm payment') }}</button></footer>
</form></dialog>

<dialog ref="actionDialog" id="obActionDialog" class="ob-dialog" aria-labelledby="obActionHeading" @cancel="cancelDialog"><form id="obActionForm" :inert="mutating" @submit.prevent="submitAction">
  <header class="ob-dialog-head"><h2 id="obActionHeading">{{ actionCopy.heading }}</h2><button type="button" class="ob-close" data-close :aria-label="tr('Close')" @click="close(actionDialog)">✕</button></header><p id="obActionCopy" class="ob-dialog-copy">{{ actionCopy.copy }}</p>
  <label id="obStopLabel" :hidden="action?.kind!=='cancel'">{{ tr('Stop from') }}<input id="obStopDate" type="date" :min="today" :required="action?.kind==='cancel'" :disabled="action?.kind!=='cancel'" v-model="actionForm.date"></label>
  <label id="obActionNoteLabel" :hidden="action?.kind!=='reject'&&action?.kind!=='restore'">{{ tr('Note') }}<textarea id="obActionNote" rows="2" maxlength="1000" dir="auto" :placeholder="tr('Optional')" v-model="actionForm.note"></textarea></label>
  <p id="obActionError" class="ob-error" role="alert">{{ errors.action }}</p><footer class="ob-dialog-actions"><button type="button" data-close class="btn-ghost" @click="close(actionDialog)">{{ tr('Cancel') }}</button><button class="btn-primary" id="obConfirmAction" :class="{'ob-danger':action?.kind==='delete'}" :disabled="mutating">{{ tr(action?.kind==='delete'?'Delete':'Confirm') }}</button></footer>
</form></dialog>
</div>
</template>
