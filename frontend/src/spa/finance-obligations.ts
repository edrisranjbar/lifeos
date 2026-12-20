import type { FinanceState } from './finance-ledger'

export const OBLIGATIONS_KEY = 'edi_obligations_v1'
export const PERIODS_KEY = 'daramd_periods_v1'
export const LEGACY_KEY = 'daramd_v1'
export const ACTIVE_PERIOD_KEY = 'daramd_active_period_v1'
export type Direction = 'debt'|'credit'
export type PlanKind = 'once'|'recurring'|'installment'
export type Frequency = 'daily'|'weekly'|'monthly'|'yearly'
export type Status = 'paid'|'rejected'|'pending'|'scheduled'
export type Translate = (key:string,args?:Record<string,string|number>)=>string
export type Decision = {status?:Status;period?:string;incomeId?:string;expenseId?:string;note?:string;paymentDate?:string}
export type Occurrence = {id:string;planId:string;direction:Direction;date:string;type:PlanKind;title:string;payee:string;amount:number;status:Status;index:number;count?:number;frequency:Frequency;interval:number;paymentIssue?:boolean;skipped?:boolean;overdue?:boolean;optional?:boolean;decision:Decision}
export type Plan = {id:string;direction:Direction;title:string;payee?:string;notes?:string;type:PlanKind;amount:number;currentAmount?:number;totalAmount:number;count?:number;startDate:string;endDate?:string;cancelFrom?:string;frequency:Frequency;interval:number;nextDue?:Occurrence;progress:{paid:number;remaining:number;paidCount:number}}
export type Totals = {scheduled:number;committed:number;paid:number;remaining:number;skipped:number;overdue:number;carryOver:number;later?:number;openEnded?:number}
export type History = {at:string;action:string;occurrenceId:string;note?:string}
export type View = { plans:Plan[]; occurrences:Occurrence[]; upcoming?:Occurrence[]; totals:Totals; creditTotals?:Totals; end:string; upcomingEnd?:string; history?:History[] }
export type ActionKind = 'cancel'|'delete'|'undo'|'reject'|'restore'
export type Choices = {period:string;credit:boolean;categories:{id:string;label:string}[]; entries:{id:string; label:string}[]}
export type NewDraft = {direction:Direction;schedule:'once'|'recurring';mode:'fixed'|'split';title:string;payee:string;amount:number|'';startDate:string;notes:string;interval:number;frequency:Frequency;ends:'never'|'count'|'date';count:number|'';endDate:string;optional:boolean}
export const emptyTotals:Totals = {scheduled:0,committed:0,paid:0,remaining:0,skipped:0,overdue:0,carryOver:0,later:0,openEnded:0}
const frequencies = {daily:['Daily','day','days'],weekly:['Weekly','week','weeks'],monthly:['Monthly','month','months'],yearly:['Yearly','year','years']} as const
export const units = Object.entries(frequencies).map(([value,names])=>({value,label:names[1]}))
export const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/
export const isOpen = (due:Occurrence) => due.status!=='paid' && !due.skipped
export const sumDues = (items:Occurrence[]) => items.reduce((total,item)=>total+item.amount,0)
export function formatter(tr:Translate, money:(v:number)=>string) {
  return (frequency:Frequency,interval:number) => {
    const names=frequencies[frequency] ?? frequencies.monthly
    return interval===1 ? tr(names[0]) : tr('Every {count} {unit}',{count:money(interval),unit:tr(names[2])})
  }
}
export const words = (tr:Translate, dir:Direction) => dir==='debt'
  ? { tab:tr('I owe'), pay:tr('Pay'), paid:tr('Paid'), done:tr('paid'), party:tr('Pay to'), partyHint:tr('Person, bank or company'), name:tr('Rent, loan, phone plan…'), left:tr('Still to pay'), plans:tr('What you owe'), record:tr('Record payment'), defer:tr('Defer'), empty:tr('Nothing you owe in this view.') }
  : { tab:tr('Owed to me'), pay:tr('Mark received'), paid:tr('Received'), done:tr('received'), party:tr('From'), partyHint:tr('Who pays you'), name:tr('Loan to a friend, rent from tenant…'), left:tr('Still to collect'), plans:tr('What you are owed'), record:tr('Record money received'), defer:tr('Mark late'), empty:tr('Nobody owes you anything in this view.') }

export function newDraft(direction:Direction,today:string):NewDraft {
  return {direction,schedule:'once',mode:'fixed',title:'',payee:'',amount:'',startDate:today,notes:'',interval:1,frequency:'monthly',ends:'never',count:'',endDate:'',optional:false}
}
export function newPlan(draft:NewDraft) {
  const base={title:draft.title.trim(),payee:draft.payee.trim(),direction:draft.direction,startDate:draft.startDate,notes:draft.notes.trim(),frequency:draft.frequency,interval:Number(draft.interval)||1}
  const amount=Number(draft.amount)
  if(draft.schedule==='once') return {...base,type:'once',amount}
  if(draft.mode==='split') return {...base,type:'installment',totalAmount:amount,count:Number(draft.count)}
  return {...base,type:'recurring',amount,optional:draft.direction==='debt' && draft.optional,count:draft.ends==='count'?Number(draft.count):null,endDate:draft.ends==='date'?draft.endDate:null}
}

export function exactLedgerChoices(period:FinanceState|undefined, periodName:string, occurrence:Occurrence, decisions:Record<string,Decision>, money:(n:number)=>string, tr:Translate):Choices {
  const credit=occurrence.direction==='credit'
  const used=new Set(Object.values(decisions).filter(decision=>decision.status==='paid'&&decision.period===periodName).map(decision=>String(credit?decision.incomeId:decision.expenseId)))
  const expenses=period?.expenses||[], incomes=period?.incomes||[]
  const matches=(entry:{ id:string;amount:number })=> Number(entry.amount)===occurrence.amount && !used.has(String(entry.id))
  return {credit,period:periodName,categories:(period?.categories||[]).map(category=>({id:String(category.id),label:category.label})),entries: credit
    ? incomes.filter(matches).map(entry=>({id:String(entry.id),label:`${entry.name||tr('Income')} · ${money(entry.amount)}`}))
    : expenses.filter(matches).map(entry=>({id:String(entry.id),label:`${entry.date||entry.dateISO||''} · ${entry.desc||tr('Expense')} · ${money(entry.amount)}`}))}
}

export function payPayload(entry:Occurrence, form:{period:string;mode:'create'|'link';category:string;entry:string;date:string;note:string}) {
  const credit=entry.direction==='credit', link=form.mode==='link'
  return {action:'pay',occurrenceId:entry.id,period:form.period,categoryId:!link&&!credit?form.category:'',[credit?'incomeId':'expenseId']:link?form.entry:'',paymentDate:form.date,note:form.note.trim()}
}
export function actionPayload(kind:ActionKind,id:string,form:{date:string;note:string}) {
  const target=['cancel','delete'].includes(kind)?{planId:id}:{occurrenceId:id}
  return {action:kind,...target,...(kind==='cancel'?{cancelFrom:form.date}:kind==='reject'||kind==='restore'?{note:form.note.trim()}:{})}
}
