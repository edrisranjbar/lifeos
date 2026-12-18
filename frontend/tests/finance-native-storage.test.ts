import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h } from 'vue'
import { financeKeys, linkedPayment, ledgerPayments, persianMonth, parsePeriodName, type LedgerSnapshot } from '../src/spa/finance-ledger'
import { foldSpreadsheet, exportSheets } from '../src/spa/finance-workbook'
import { useFinanceStorage, type FinanceStorage } from '../src/spa/useFinanceStorage'
let unmount:(()=>void)|undefined
afterEach(()=>{unmount?.();document.body.replaceChildren();vi.unstubAllGlobals()})
const current=()=>({categories:[{id:'fruit',label:'Fruit',target:120}],calendarPeriod:{calendar:'persian',...persianMonth('UTC')},incomes:[{id:'i',name:'Example Pay',amount:100}],expenses:[]})
const K=financeKeys
const app=async()=>{
  const read=new Map<string,string>([[K.periods,JSON.stringify({Current:current()})]])
  const rev=new Map<string,string>([[K.periods,'shown-canonical']])
  let syncNext=()=>{}
  let snapshot:LedgerSnapshot|undefined
  let finance:FinanceStorage|undefined
  const message=vi.fn()
  const writeChecked=vi.fn(async(key:string,value:string,revision:string|null)=>{
    if(revision!==(rev.get(key)||null))throw new Error('conflict')
    read.set(key,value);rev.set(key,key+'-new');window.dispatchEvent(new Event('app-storage-change'));return rev.get(key)!
  })
  vi.stubGlobal('lifeOsDates',{timezone:()=> 'UTC'})
  vi.stubGlobal('appStorageReady',Promise.resolve())
  vi.stubGlobal('appStorage',{sync:async()=>syncNext(),getItem:(key:string)=>read.get(key)??null,getRevision:(key:string)=>rev.get(key)??null,writeChecked})
  const node=document.createElement('section');document.body.append(node)
  const root=createApp({setup(){finance=useFinanceStorage(()=>true,data=>{snapshot=data},message);return()=>h('div')}})
  root.mount(node);unmount=()=>root.unmount()
  await vi.waitFor(()=>expect(finance?.ready.value).toBe(true))
  return {finance:finance!, read,rev,writeChecked,message, get snapshot(){return snapshot!}, onSync(fn:()=>void){syncNext=fn}}
}
it('keeps current ledger mounts read-only; checks the exact canonical revision and projects existing keys',async()=>{
  const context=await app()
  expect(context.writeChecked).not.toHaveBeenCalled()
  const base=context.finance.stamp()
  expect(await context.finance.commit(base, map=>{map.Current.incomes[0].amount=50})).toBe(true)
  expect(context.writeChecked.mock.calls.map(([key,,revision])=>[key,revision])).toEqual([[K.periods,'shown-canonical'],[K.selected,null],[K.legacy,null]])
  const parsed=JSON.parse(context.read.get(K.periods)!)
  expect(parsed.Current).toEqual(JSON.parse(context.read.get(K.legacy)!))
  expect(context.snapshot.state.incomes[0].amount).toBe(50)
})
it('preserves the new canonical state when an older parked draft attempts to save',async()=>{
  const context=await app()
  const base=context.finance.stamp()
  context.onSync(()=>{
    context.read.set(K.periods,JSON.stringify({Current:{...current(), incomes:[{id:'i',name:'Server edit',amount:170}]}}))
    context.rev.set(K.periods,'changed')
    window.dispatchEvent(new Event('app-storage-change'))
  })
  await expect(context.finance.commit(base,map=>{map.Current.incomes[0].amount=50})).rejects.toMatchObject({stateConflict:true})
  expect(context.writeChecked).not.toHaveBeenCalled()
  expect(context.snapshot.state.incomes[0].name).toBe('Server edit')
})
it('rejects a newly linked payment before a stale destructive ledger write',async()=>{
  const context=await app()
  const base=context.finance.stamp()
  context.onSync(()=>{
    context.read.set(K.obligations,JSON.stringify({decisions:{'p:2026-12-20':{status:'paid',period:'Current',incomeId:'i'}}}))
    context.rev.set(K.obligations,'new-payment')
  })
  await expect(context.finance.commit(base,map=>{map.Current.incomes=[]})).rejects.toMatchObject({stateConflict:true})
  expect(linkedPayment(ledgerPayments(context.read.get(K.obligations)!), 'Current','i','income')?.[0]).toBe('p:2026-12-20')
  expect(context.writeChecked).not.toHaveBeenCalled()
})
it('parses imported Budget sheets as isolated ledgers and exports all four report sheets',()=>{
  expect(parsePeriodName('۱۴۰۵/۰۸')).toEqual({year:1405,month:8})
  const result=foldSpreadsheet([['','Name','Total','','Name','Total','','Id','Name','Total','Type','Category'],['','Food','Unlimited','','Pay',1000,'',1,'Apples',200,'Need','Food']], 'Azar Budget',()=> 'fixture-id')
  expect(result).toMatchObject({expenses:1,incomes:1,budgets:1})
  expect(result.state.expenses[0]).toMatchObject({id:'fixture-id',amount:200,categoryId:'food'})
  const exportResult=Object.fromEntries(exportSheets(result.state,'Toman'))
  expect(exportResult.Budgets.find(row=>row.Category==='Food & Drinks')).toMatchObject({'Budget (Toman)':'Unlimited','Spent (Toman)':200})
  expect(exportResult.Summary.find(row=>row.Metric==='Balance')).toMatchObject({'Amount (Toman)':800})
  expect(Object.keys(exportResult)).toEqual(['Summary','Budgets','Expenses','Income'])
})

it.each(['[{"unexpected":1}]', '{"Old":null}', '{"Old":{"expenses":[null]}}', '{"Old":{"incomes":{}}}'])(
  'blocks writes until a damaged ledger is repaired (%s)', async raw => {
    const context = await app()
    const original = context.read.get(K.periods)!
    const refresh = (value: string) => {
      context.read.set(K.periods, value)
      window.dispatchEvent(new Event('app-storage-change'))
    }
    refresh(raw)
    expect(context.finance.ready.value).toBe(false)
    expect(await context.finance.commit(context.finance.stamp(), () => {})).toBe(false)
    expect(context.writeChecked).not.toHaveBeenCalled()
    refresh(original)
    expect(context.finance.ready.value).toBe(true)
    expect(context.snapshot.state.incomes[0].amount).toBe(100)
  },
)

it.each(['{}', '[]', 'null'])('protects legacy edits when periods is %s', async raw => {
  const context = await app()
  context.read.set(K.periods, raw)
  context.read.set(K.legacy, JSON.stringify(current()))
  window.dispatchEvent(new Event('app-storage-change'))
  const base = context.finance.stamp()
  context.onSync(() => context.rev.set(K.legacy, 'remote'))
  await expect(context.finance.commit(base, () => {})).rejects.toMatchObject({stateConflict: true})
  expect(context.writeChecked).not.toHaveBeenCalled()
})
