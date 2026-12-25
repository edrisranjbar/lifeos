<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue'
import '../../../public_html/assets/record-uuid.js'
import FinanceView from './FinanceView.vue'
import FinanceEditor from './FinanceEditor.vue'
import FinanceObligations from './FinanceObligations.vue'
import css from '../../../public_html/finance/assets/styles/style.css?raw'
import obligationsCss from '../../../public_html/finance/assets/styles/obligations.css?raw'
import { assertPeriodMayBeDeleted, categoryName, createFinanceLedger, deleteFinancePeriod, financeLedgerKey, findPeriod, isoLedgerDate, ledgerPayments, linkedPayment, newPeriod, normalizeLedger, parsePeriodName, readBudgetDefaults, renameFinancePeriod, shiftMonth, uniquePeriodName, type FinancePeriods, type CalendarMonth } from './finance-ledger'
import { categoryGlyph } from './finance-icons'
import { financeToday, useFinanceStorage, workspaceFinanceMonth, type FinanceStamp } from './useFinanceStorage'
import { exportWorkbook, foldSpreadsheet, importPeriod, workbookTools, type Workbook } from './finance-workbook'
import type { EditorKind, FinanceDraft } from './finance-editor'

const props=defineProps<{active:boolean;params:Record<string,string>}>()
type RowKind='expense'|'income'
type ObligationView={openPayment:(id:string)=>unknown;openPlan:(id:string)=>unknown}
type Translate=(key:string,values?:Record<string,string>)=>string
const runtime=window as unknown as {lifeOsRecordUuid:()=>string; lifeOsI18n:{t:Translate; date:(value:Date,options:Intl.DateTimeFormatOptions,english?:string)=>string; apply?:(root:HTMLElement)=>void}; appStorage:{getItem(key:string):string|null;setItem(key:string,value:string):void;flush():Promise<void>}}
const {t}=runtime.lifeOsI18n
const ledger=createFinanceLedger()
provide(financeLedgerKey,ledger)
const snapshot=ledger.snapshot
const draft=ref<FinanceDraft>()
const workbook=shallowRef<Workbook>()
const root=ref<HTMLElement>()
const obligations=ref<ObligationView>()
const printMeta=ref('')
const highlighted=ref<{kind:RowKind;id:string;period:string}>()
const theme=ref(document.documentElement.dataset.theme||'dark')
const notice=ref('')
const noticeKind=ref<'success'|'error'>('success')
const exporting=ref(false)
let timer=0
let style:HTMLStyleElement|undefined
function notify(value:string,kind:'success'|'error'='success') {
  notice.value=t(value)
  noticeKind.value=kind
  clearTimeout(timer)
  timer=window.setTimeout(()=>{notice.value=''},5000)
}
const storage=useFinanceStorage(()=>props.active,ledger.publish,notify)
const {ready, loadError, saving} = storage
const errorMessage=(error:unknown)=>error instanceof Error ? error.message : String(error)
const newId=()=>runtime.lifeOsRecordUuid()
const recordId=(value:string)=>String(value)
const cancel=()=>{draft.value=undefined;workbook.value=undefined}
function displayEditor(kind:EditorKind,id?:string) {
  if (!ready.value||saving.value) return
  const {state,period}=snapshot.value
  const model:FinanceDraft={kind,id,base:storage.stamp(period),name:'',amount:'',date:financeToday(),category:'',description:'',icon:'tag',unlimited:false,error:'',reading:false,fileName:'',sheets:[]}
  try {
    if(id&&kind==='income') {
      const linked=linkedPayment(ledgerPayments(model.base.obligations.value),period,id,'income')
      if(linked){void obligations.value?.openPlan(linked[0].split(':')[0]);return}
      const row=state.incomes.find(entry=>recordId(entry.id)===id)
      if(!row)return
      model.name=row.name;model.amount=row.amount;model.date=row.dateISO||model.date
    }
    if(id&&kind==='expense') {
      if(blockLinked(model.base,id,kind))return
      const row=state.expenses.find(entry=>recordId(entry.id)===id)
      if(!row)return
      model.category=row.categoryId;model.amount=row.amount;model.description=row.desc||'';model.date=row.dateISO||model.date
    }
    if(id&&kind==='category') {
      const row=state.categories.find(entry=>recordId(entry.id)===id)
      if(!row)return
      model.name=categoryName(row.label);model.amount=row.target;model.icon=categoryGlyph(row);model.unlimited=row.unlimited===true
    }
    if(kind==='period'){
      const current=workspaceFinanceMonth()
      model.name=id??String(current.year)+'/'+String(current.month).padStart(2,'0')
      model.calendar=current.calendar
    }
    draft.value=model
  } catch {
    notify('Unable to check payment links. Reload before changing this expense.','error')
  }
}
function blockLinked(base:FinanceStamp,id:string,kind:RowKind) {
  const payment=linkedPayment(ledgerPayments(base.obligations.value),base.period,id,kind)
  if(!payment)return false
  notify(kind==='expense'?'This expense records a scheduled payment. Undo the payment in Debts & credits before changing it.':'This income records money owed to you. Undo the receipt in Debts & credits before changing it.','error')
  void obligations.value?.openPayment(payment[0])
  return true
}
function hasPeriodLinks(base:FinanceStamp,period=base.period) {
  return ledgerPayments(base.obligations.value).some(([,decision])=>decision?.status==='paid'&&decision.period===period)
}
function sayError(error:unknown,item?:FinanceDraft) {
  const message=errorMessage(error)
  if(item&&draft.value===item)item.error=message
  else notify(message,'error')
}
async function changeLedger(base:FinanceStamp, apply:(state:FinancePeriods)=>string|void,item?:FinanceDraft,success?:string,protect=true) {
  try {
    if(item)item.error=''
    if(!await storage.commit(base,apply,protect))return false
    if(item&&draft.value===item)cancel()
    if(success)notify(success)
    return true
  } catch(error){sayError(error,item);return false}
}
function periodFor(map:FinancePeriods,name:string) {
  if(!Object.hasOwn(map,name))throw new Error('Data changed in another client. Your latest edits were not saved. Copy them, then reload before editing again.')
  return map[name]
}
async function openMonth(value:CalendarMonth,item?:FinanceDraft) {
  const base=item?.base||storage.stamp()
  const map=storage.readPeriods()
  const match=findPeriod(map,value)
  if(match){storage.choose(match);if(item)cancel();return}
  const name=uniquePeriodName(map,value)
  await changeLedger(base,periods=>{periods[name]=newPeriod(value,periodFor(periods,base.period),base.currency,readBudgetDefaults(base.defaults.value));return name},item,t('New period "{period}" created.',{period:name}),false)
}
function goPeriod(delta:number) {
  if(!ready.value||saving.value)return
  const current=workspaceFinanceMonth()
  const value=snapshot.value.state.calendarPeriod?.calendar===current.calendar?snapshot.value.state.calendarPeriod:current
  return openMonth(shiftMonth(value,delta))
}
async function saveEditor() {
  const item=draft.value
  if(!item||saving.value)return
  const {base,kind,id}=item
  const name=item.name.trim()
  const amount=Number(item.amount)
  try{
    if(kind==='period'){
      if(id){
        if(name!==id && hasPeriodLinks(base,id))throw new Error('Undo the payments or receipts in Debts & credits before renaming or deleting this period.')
        await changeLedger(base,periods=>renameFinancePeriod(periods,id,name,workspaceFinanceMonth()),item,'Period renamed.')
      }else{
        const value=parsePeriodName(name)
        if(!value)throw new Error('Enter a valid year and month.')
        await openMonth({...value,calendar:base.calendar},item)
      }
      return
    }
    if(kind==='category'){
      if(!name)throw new Error('Enter a category name.')
      if(!item.unlimited&&(!Number.isFinite(amount)||amount<=0))throw new Error('Enter a valid budget amount.')
      await changeLedger(base,periods=>{
        const state=periodFor(periods,base.period)
        const category={id:id||'cat_'+newId(),label:name,icon:item.icon||'tag',target:Number.isFinite(amount)?amount:0,unlimited:item.unlimited}
        const index=id?state.categories.findIndex(row=>recordId(row.id)===id):-1
        if(id&&index<0)throw new Error('Category not found.')
        if(index<0)state.categories.push(category);else state.categories[index]={...state.categories[index],...category}
      },item,id?'Budget updated.':undefined)
      return
    }
    if(kind!=='income'&&kind!=='expense')return
    if(kind==='income'&&(!name||!Number.isFinite(amount)||amount<=0))throw new Error('Enter a name and valid amount.')
    if(kind==='expense'&&(!Number.isFinite(amount)||amount<=0))throw new Error('Enter a valid amount.')
    if(!isoLedgerDate.test(item.date)||item.date>financeToday())throw new Error('Choose a date.')
    if(kind==='expense'&&!item.category)throw new Error('Select a category.')
    const target=id||(kind==='income'?name.toLowerCase().replace(/\s+/g,'_'):newId())
    if(blockLinked(base,target,kind)){cancel();return}
    await changeLedger(base,periods=>{
      const state=periodFor(periods,base.period)
      const fields={id:target,amount,dateISO:item.date}
      if(kind==='income'){
        const index=state.incomes.findIndex(entry=>recordId(entry.id)===target)
        if(id&&index<0)throw new Error('Income not found.')
        if(index<0)state.incomes.push({...fields,name})
        else state.incomes[index]={...state.incomes[index],...fields,name}
      }else{
        if(!state.categories.some(entry=>entry.id===item.category))throw new Error('Select a category.')
        const value={...fields,categoryId:item.category,desc:item.description.trim(),date:new Date(item.date+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'})}
        const index=state.expenses.findIndex(entry=>recordId(entry.id)===target)
        if(id&&index<0)throw new Error('Expense not found.')
        if(index<0)state.expenses.push(value);else state.expenses[index]={...state.expenses[index],...value}
      }
    },item,id?undefined:kind==='income'?'✓ Income saved.':'✓ Expense logged.')
  }catch(error){sayError(error,item)}
}
async function remove(kind:RowKind|'category',id:string,item?:FinanceDraft) {
  if(saving.value)return
  const base=item?.base||storage.stamp()
  const visible=storage.readPeriods()[base.period]
  if(!visible)return
  try{
    if(kind==='category'){
      const category=visible.categories.find(entry=>recordId(entry.id)===id)
      if(!category)return
      const dependent=visible.expenses.filter(entry=>recordId(entry.categoryId)===id)
      if(dependent.some(entry=>blockLinked(base,recordId(entry.id),'expense'))){if(item)cancel();return}
      if(!confirm(t('Delete "{label}" and its {n} expense(s)? This cannot be undone.',{label:categoryName(category.label),n:String(dependent.length)})))return
    }else if(blockLinked(base,id,kind)){if(item)cancel();return}
    await changeLedger(base,periods=>{
      const state=periodFor(periods,base.period)
      if(kind==='category'){
        state.categories=state.categories.filter(entry=>recordId(entry.id)!==id)
        state.expenses=state.expenses.filter(entry=>recordId(entry.categoryId)!==id)
        periods[base.period]=normalizeLedger(state,base.currency,readBudgetDefaults(base.defaults.value))
      }else if(kind==='expense')state.expenses=state.expenses.filter(entry=>recordId(entry.id)!==id)
      else state.incomes=state.incomes.filter(entry=>recordId(entry.id)!==id)
    },item)
  }catch(error){sayError(error,item)}
}
function removeEdited(){
  const item=draft.value
  if(item?.id&&item.kind==='period')void removePeriod(item)
  else if(item?.id&&(item.kind==='category'||item.kind==='income'||item.kind==='expense'))void remove(item.kind,item.id,item)
}
async function removePeriod(item:FinanceDraft) {
  const name=item.id
  if(!name||saving.value)return
  try {
    assertPeriodMayBeDeleted(storage.readPeriods(),name,workspaceFinanceMonth())
    if(hasPeriodLinks(item.base,name))throw new Error('Undo the payments or receipts in Debts & credits before renaming or deleting this period.')
    if(!confirm(t('Delete period "{period}" and all its data? This cannot be undone.',{period:name})))return
    await changeLedger(item.base,periods=>deleteFinancePeriod(periods,name,workspaceFinanceMonth()),item,'Period deleted.')
  }catch(error){sayError(error,item)}
}
async function saveBudgetDefaults() {
  const item=draft.value
  if(!item||saving.value)return
  try {
    item.error=''
    if(await storage.saveBudgetDefaults(item.base)){
      cancel()
      notify('Default category targets saved for this currency.')
    }
  }catch(error){sayError(error,item)}
}
async function reset() {
  const item=draft.value
  if(!item)return
  try {
    if(hasPeriodLinks(item.base))throw new Error('Undo the payments or receipts in Debts & credits before replacing this period.')
    if(!confirm(t('Reset all data in "{period}" to defaults?',{period:item.base.period})))return
    await changeLedger(item.base,periods=>{periods[item.base.period]={...storage.fresh(),calendarPeriod:periodFor(periods,item.base.period).calendarPeriod}},item)
  }catch(error){sayError(error,item)}
}
async function openWorkbook(file:File) {
  const item=draft.value
  if(!item||item.kind!=='import'||item.reading)return
  item.error=''
  if(!/\.(xlsx|xls)$/i.test(file.name)){item.error='Please drop an .xlsx or .xls file';return}
  item.reading=true
  try{
    const xlsx=await workbookTools(), buffer=await file.arrayBuffer()
    if(draft.value!==item)return
    const book=xlsx.read(buffer,{type:'array'})
    if(!book.SheetNames.length)throw new Error('No file loaded')
    workbook.value=book;item.fileName=file.name;item.sheets=book.SheetNames
  }catch(error){sayError(error,item)}finally{item.reading=false}
  if(draft.value===item&&item.sheets.length===1)void submitSheets(item.sheets)
}
async function submitSheets(sheets:string[]) {
  const item=draft.value, book=workbook.value
  if(!item||!book||item.reading||saving.value)return
  item.reading=true
  try{
    const tools=await workbookTools()
    if(draft.value!==item)return
    const chosen=sheets.filter(name=>item.sheets.includes(name)).map(sheet=>{
      if(!Object.hasOwn(book.Sheets,sheet))throw new Error(t('Sheet not found: ')+sheet)
      const part=foldSpreadsheet(tools.utils.sheet_to_json(book.Sheets[sheet],{header:1,defval:null}),sheet,newId,item.base.currency,readBudgetDefaults(item.base.defaults.value))
      if(!part.hasRecords)throw new Error(t('No matching data found in "{sheet}"',{sheet}))
      const period=importPeriod(sheet)
      if(hasPeriodLinks(item.base,period))throw new Error('Undo the payments or receipts in Debts & credits before replacing this period.')
      return {sheet,period,...part}
    }).filter(result=>!Object.hasOwn(storage.readPeriods(),result.period)||confirm(t('Replace the existing "{period}" period with this sheet?',{period:result.period})))
    if(!chosen.length)return
    const target=chosen[chosen.length-1]
    const success=chosen.length>1?t('✓ Imported {n} Budget sheets as separate periods.',{n:String(chosen.length)}):t('✓ Imported "{sheet}" as a separate {period} period: {tx} transactions, {inc} income streams, {b} budgets',{sheet:target.sheet,period:target.period,tx:String(target.expenses),inc:String(target.incomes),b:String(target.budgets)})
    await changeLedger(item.base,periods=>{
      for(const entry of chosen)Object.defineProperty(periods,entry.period,{value:entry.state,configurable:true,enumerable:true,writable:true})
      return target.period
    },item,success)
  }catch(error){sayError(error,item)}finally{item.reading=false}
}
async function saveWorkbook() {
  if(exporting.value)return
  exporting.value=true
  try{await exportWorkbook(snapshot.value.state,snapshot.value.period,snapshot.value.currency);notify('Excel report exported.')}
  catch(error){notify(errorMessage(error),'error')}
  finally{exporting.value=false}
}
async function printLedger() {
  printMeta.value=t('{period} financial report · {date} · Values in {unit}',{period:snapshot.value.period,date:runtime.lifeOsI18n.date(new Date(),{year:'numeric',month:'short',day:'numeric'},'en-GB'),unit:snapshot.value.currency})
  await nextTick()
  window.print()
}
async function setTheme(value:string) {
  const normalized=value==='light'?'light':'dark'
  if(theme.value===normalized)return
  try{
    runtime.appStorage.setItem('edifinance_theme',normalized)
    runtime.appStorage.setItem('edi_os_theme',normalized)
    document.documentElement.dataset.theme=normalized
    window.dispatchEvent(new CustomEvent('lifeos-theme-changed',{detail:normalized}))
    await runtime.appStorage.flush()
  }catch(error){sayError(error,draft.value)}
}
async function viewLedger(period:string,id:string,kind:RowKind) {
  if(!storage.choose(period))return
  highlighted.value={period,id,kind}
  await nextTick()
  const attr=kind==='income'?'data-income-id':'data-expense-id'
  const row=[...(root.value?.querySelectorAll<HTMLElement>('['+attr+']')??[])].find(value=>value.getAttribute(attr)===id)
  ;(row||root.value?.querySelector('#txTable'))?.scrollIntoView({block:'center'})
}
ledger.setActions({
  gotoPeriod:goPeriod,openEditPeriodModal:()=>displayEditor('period',snapshot.value.period),selectFinancePeriod:(name:string)=>name==='__create_period__'?displayEditor('period'):storage.choose(name),
  openAddIncomeModal:()=>displayEditor('income'),openAddExpenseModal:()=>displayEditor('expense'),openAddBudgetModal:()=>displayEditor('category'),
  openEditIncomeModal:(id:string)=>displayEditor('income',id),openEditExpenseModal:(id:string)=>displayEditor('expense',id),openEditBudgetModal:(id:string)=>displayEditor('category',id),
  deleteIncome:(id:string)=>remove('income',id),deleteExpense:(id:string)=>remove('expense',id),
  openImportModal:()=>displayEditor('import'),exportToExcel:saveWorkbook,printLedger,openSettingsModal:()=>displayEditor('settings'),
})
function syncDocument(){
  const node=root.value,shell=document.documentElement
  theme.value=shell.dataset.theme||'dark'
  if(node){node.lang=shell.lang;node.dir=shell.dir}
}
const monitor=new MutationObserver(syncDocument)
onMounted(()=>{
  syncDocument()
  monitor.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','dir','lang']})
  style=document.createElement('style')
  style.textContent='@scope (.lifeos-spa-finance) {\n'+(css+'\n'+obligationsCss).replace(/^@import.*$/gm,'').replace(/html\[dir="rtl"\]\s+body/g,':scope[dir="rtl"]').replace(/html\[dir="rtl"\]/g,':scope[dir="rtl"]').replace(/(?<![\w\]])\[data-theme="(dark|light)"\]/g,':scope[data-theme="$1"]').replace(/:root|(?<![-\w.#])(?:html|body)\b/g,':scope')+'\n}'
  document.head.append(style)
})
watch(()=>props.active,async active=>{if(active&&draft.value){await nextTick();root.value?.querySelector<HTMLElement>('#modalOverlay [data-first]')?.focus()}})
onBeforeUnmount(()=>{monitor.disconnect();style?.remove();clearTimeout(timer)})
</script>
<template>
  <div ref="root" class="lifeos-spa-finance" :hidden="!active" :data-theme="theme" :data-lifeos-draft="draft ? 'true' : undefined">
    <p v-if="!ready" class="finance-loading" role="status">{{ loadError ? t(loadError) : notice || t('Loading…') }}</p>
    <FinanceView v-if="snapshot.period" v-show="ready" :active="active && ready" :ready="ready" :saving="saving" :message="notice" :message-kind="noticeKind" :print-meta="printMeta" :highlighted="highlighted">
      <template #obligations><FinanceObligations ref="obligations" :active="active" :params="params" @view-ledger="viewLedger" /></template>
    </FinanceView>
    <FinanceEditor v-if="draft" :key="draft.kind+'-'+draft.id" :draft="draft" :saving="saving" :state="snapshot.state" :currency="snapshot.currency" :period="snapshot.period" :today="financeToday()" :theme="theme" :t="t" @close="cancel" @save="saveEditor" @remove="removeEdited" @reset="reset" @defaults="saveBudgetDefaults" @theme="setTheme" @file="openWorkbook" @sheets="submitSheets" />
  </div>
</template>
<style>
.lifeos-spa-finance .modal-overlay { inset-block-start:64px; }
.lifeos-spa-finance[hidden]{display:none!important}
@media (min-width:901px) { .lifeos-spa-finance .modal-overlay { inset-block-start:0; inset-inline-start:var(--overview-rail); } }
@media print { html[data-workspace-page="finance"] .os-nav, html[data-workspace-page="finance"] .ac-launch { display:none!important } }
</style>
