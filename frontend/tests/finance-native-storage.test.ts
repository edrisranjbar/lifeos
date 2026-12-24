import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h } from 'vue'
import { financeKeys, linkedPayment, ledgerPayments, persianMonth, financeMonth, parsePeriodName, renameFinancePeriod, deleteFinancePeriod, monthName, freshLedger, shiftMonth, findPeriod, uniquePeriodName, newPeriod, type FinancePeriods, type LedgerSnapshot } from '../src/spa/finance-ledger'
import { foldSpreadsheet, exportSheets } from '../src/spa/finance-workbook'
import { useFinanceStorage, type FinanceStorage } from '../src/spa/useFinanceStorage'
let unmount:(()=>void)|undefined
afterEach(()=>{unmount?.();document.body.replaceChildren();vi.unstubAllGlobals();vi.useRealTimers()})
const current=()=>({categories:[{id:'fruit',label:'Fruit',target:120}],calendarPeriod:{calendar:'persian',...persianMonth('UTC')},incomes:[{id:'i',name:'Example Pay',amount:100}],expenses:[]})
const K=financeKeys
const app=async(initial:FinancePeriods={Current:current()} as FinancePeriods, calendar='jalali', currency='IRT',defaults?:string)=>{
  const read=new Map<string,string>([[K.periods,JSON.stringify(initial)],['edi_calendar_v1',calendar],['edi_currency_v1',currency]])
  if(defaults!==undefined)read.set(K.defaults,defaults)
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
  await vi.waitFor(()=>{expect(finance?.ready.value).toBe(true);expect(finance?.saving.value).toBe(false)})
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

it('initializes the selected calendar in the workspace timezone and keeps historical Persian records intact',async()=>{
  vi.useFakeTimers({toFake:['Date']})
  vi.setSystemTime(new Date('2026-12-24T03:30:00Z'))
  const history={...current(),calendarPeriod:{calendar:'persian' as const,year:1405,month:9}}
  const old={'آذر 1405':history}
  const context=await app(old,'gregorian','GBP')
  const parsed=JSON.parse(context.read.get(K.periods)!)
  expect(context.snapshot.period).toBe('December 2026')
  expect(parsed['December 2026'].calendarPeriod).toEqual({calendar:'gregorian',year:2026,month:12})
  expect(parsed['آذر 1405']).toEqual(history)
  expect(parsed['December 2026'].categories.every((c:{target:number;unlimited:boolean})=>c.target===0&&c.unlimited)).toBe(true)
  expect(financeMonth('gregorian','Europe/London',new Date('2026-12-31T23:30:00Z'))).toEqual({calendar:'gregorian',year:2026,month:12})
  expect(financeMonth('gregorian','Pacific/Kiritimati',new Date('2026-12-31T23:30:00Z'))).toEqual({calendar:'gregorian',year:2027,month:1})
  expect(shiftMonth({calendar:'gregorian',year:2026,month:12},1)).toEqual({calendar:'gregorian',year:2027,month:1})
  expect(monthName({calendar:'persian',year:1405,month:9})).toBe('آذر 1405')
})
it('uses explicit GBP category defaults for new months and saves only the currency template', async()=>{
  vi.useFakeTimers({toFake:['Date']})
  vi.setSystemTime(new Date('2026-12-24T12:00:00Z'))
  const configured={id:'fruit',label:'Fruit',target:100}
  const context=await app({},'gregorian','GBP',JSON.stringify({GBP:[configured],USD:[{...configured,target:300}]}))
  expect(context.snapshot.state.categories).toEqual([configured])
  const base=context.finance.stamp()
  await context.finance.commit(base,map=>{map[base.period].categories[0].target=125})
  const canonical=context.read.get(K.periods)
  expect(await context.finance.saveBudgetDefaults(context.finance.stamp())).toBe(true)
  expect(context.read.get(K.periods)).toBe(canonical)
  expect(JSON.parse(context.read.get(K.defaults)!)).toEqual({GBP:[{...configured,target:125}],USD:[{...configured,target:300}]})
  const draft=newPeriod({calendar:'gregorian',year:2027,month:1},context.snapshot.state,'GBP',JSON.parse(context.read.get(K.defaults)!))
  expect(draft.categories).toEqual([{...configured,target:125}])
  expect(freshLedger('IRT').categories[0].target).toBe(6000000)
  expect(freshLedger('GBP').categories[0]).toMatchObject({target:0,unlimited:true})
  const stale=context.finance.stamp()
  context.onSync(()=>context.rev.set(K.defaults,'changed-elsewhere'))
  await expect(context.finance.saveBudgetDefaults(stale)).rejects.toMatchObject({stateConflict:true})
})
it('renames historical records without losing metadata and rejects duplicate, current, and last-period deletion',()=>{
  const now={calendar:'gregorian' as const,year:2026,month:12}
  const old={...current(),calendarPeriod:{calendar:'persian' as const,year:1405,month:9}}
  const map:FinancePeriods={'December 2026':freshLedger(),'آذر 1405':old}
  expect(renameFinancePeriod(map,'آذر 1405','Archive',now)).toBe('Archive')
  expect(map.Archive).toEqual(old)
  expect(findPeriod(map,{calendar:'persian',year:1405,month:9})).toBe('Archive')
  expect(()=>renameFinancePeriod(map,'Archive','December 2026',now)).toThrow('already exists')
  expect(()=>renameFinancePeriod(map,'Archive','__create_period__',now)).toThrow('valid period name')
  expect(renameFinancePeriod(map,'December 2026','Current custom',now)).toBe('Current custom')
  expect(findPeriod(map,now)).toBe('Current custom')
  expect(()=>deleteFinancePeriod(map,'Current custom',now)).toThrow('current month')
  expect(deleteFinancePeriod(map,'Archive',now)).toBe('Current custom')
  expect(()=>deleteFinancePeriod(map,'Current custom',{...now,month:11})).toThrow('At least one')
  const collision={'December 2026':old}
  expect(findPeriod(collision,now)).toBeUndefined()
  expect(uniquePeriodName(collision,now)).toBe('December 2026 (2)')
})
it('blocks stale rename or delete if a linked payment appears in another client',async()=>{
  const archived={...current(),calendarPeriod:{calendar:'persian' as const,year:1405,month:1}}
  const context=await app({Current:current() as FinancePeriods[string],Archive:archived})
  const original=context.read.get(K.periods)
  const base=context.finance.stamp('Archive')
  context.onSync(()=>{
    context.read.set(K.obligations,JSON.stringify({decisions:{'p:2026-12-20':{status:'paid',period:'Archive',incomeId:'i'}}}))
    context.rev.set(K.obligations,'new-payment')
  })
  const now={calendar:'persian' as const,...persianMonth('UTC')}
  await expect(context.finance.commit(base,map=>renameFinancePeriod(map,'Archive','Other',now))).rejects.toMatchObject({stateConflict:true})
  await expect(context.finance.commit(base,map=>deleteFinancePeriod(map,'Archive',now))).rejects.toMatchObject({stateConflict:true})
  expect(context.read.get(K.periods)).toBe(original)
})
