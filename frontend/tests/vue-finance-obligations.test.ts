import {afterEach,expect,test,vi} from 'vitest'
import {createApp,h,nextTick,reactive} from 'vue'
import {ACTIVE_PERIOD_KEY, LEGACY_KEY, OBLIGATIONS_KEY, PERIODS_KEY, actionPayload, emptyTotals, exactLedgerChoices, newDraft, newPlan, payPayload, type Occurrence, type Plan, type View} from '../src/spa/finance-obligations'

const today='2026-12-20'
const debt:Occurrence={id:'loan:0',planId:'loan',direction:'debt',date:today,type:'installment',title:'Original loan',payee:'Alice',amount:75,status:'pending',index:0,count:2,frequency:'monthly',interval:1,decision:{}}
const credit:Occurrence={...debt,id:'credit:0',planId:'credit',direction:'credit',type:'once',title:'Money received',status:'paid',decision:{status:'paid',period:'Archive',incomeId:'linked-income',paymentDate:today}}
const plan:Plan={id:debt.planId,title:debt.title,direction:'debt',amount:75,totalAmount:150,progress:{paid:0,remaining:150,paidCount:0},startDate:today,type:debt.type,count:debt.count,interval:1,frequency:'monthly',nextDue:debt}
const source:View={plans:[plan],occurrences:[debt,credit],upcoming:[],history:[],totals:{...emptyTotals,committed:75,remaining:75},creditTotals:{...emptyTotals,committed:75,paid:75},end:'2026-12-31'}
const ledger={Archive:{categories:[{id:'food',label:'Food',target:0}],incomes:[{id:'linked-income',name:'Receipt',amount:75}],expenses:[
  {id:'match',categoryId:'food',amount:75,desc:'Linkable dinner',dateISO:today},
  {id:'used',categoryId:'food',amount:75,desc:'Already linked',dateISO:today},
  {id:'other',categoryId:'food',amount:76,desc:'Wrong amount',dateISO:today},
]}}
const restore:(()=>void)[]=[]

afterEach(()=>{
  restore.splice(0).reverse().forEach(fn=>fn())
  vi.unstubAllGlobals();document.body.replaceChildren()
})
test('installment and recurring plans preserve the API shape and only debt subscriptions can be optional',()=>{
  const draft={...newDraft('debt',today),title:' Loan ',payee:' Person ',amount:151}
  expect(newPlan(draft)).toMatchObject({type:'once',title:'Loan',payee:'Person',startDate:today,amount:151})
  const installment=newPlan({...draft,schedule:'recurring',mode:'split',count:3})
  expect(installment).toEqual({title:'Loan',payee:'Person',direction:'debt',startDate:today,notes:'',interval:1,frequency:'monthly',type:'installment',totalAmount:151,count:3})
  expect(newPlan({...draft,direction:'credit',schedule:'recurring',ends:'date',endDate:'2027-01-01',optional:true})).toMatchObject({type:'recurring',optional:false,count:null,endDate:'2027-01-01'})
})
test('only same-amount unused ledger entries link, including direction-specific IDs and undo',()=>{
  const choices=exactLedgerChoices(ledger.Archive,'Archive',debt,{'other:0':{status:'paid',period:'Archive',expenseId:'used'}},String,String)
  expect(choices.entries.map(item=>item.id)).toEqual(['match'])
  expect(payPayload(debt,{period:'Archive',mode:'link',category:'food',entry:'match',date:today,note:' note '})).toEqual({action:'pay',occurrenceId:'loan:0',period:'Archive',categoryId:'',expenseId:'match',paymentDate:today,note:'note'})
  expect(payPayload(credit,{period:'Archive',mode:'create',category:'food',entry:'',date:today,note:''})).toMatchObject({action:'pay',incomeId:'',categoryId:''})
  expect(actionPayload('undo',credit.id,{date:today,note:''})).toEqual({action:'undo',occurrenceId:credit.id})
  expect(actionPayload('cancel',plan.id,{date:today,note:''})).toEqual({action:'cancel',planId:plan.id,cancelFrom:today})
})

async function fixture(){
  const root=document.body.appendChild(document.createElement('div'))
  const props=reactive<{active:boolean;params:Record<string,string>}>({active:true,params:{}})
  const linked=vi.fn()
  const state:Record<string,string>={
    [PERIODS_KEY]:JSON.stringify(ledger),
    [ACTIVE_PERIOD_KEY]:'Archive',
    [OBLIGATIONS_KEY]:JSON.stringify({decisions:{other:{status:'paid',period:'Archive',expenseId:'used'}}}),
  }
  const fakeDialog=(name:'showModal'|'close',open:boolean)=>{
    const descriptor=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,name)
    Object.defineProperty(HTMLDialogElement.prototype,name,{configurable:true,writable:true,value:function(this:HTMLDialogElement){this.open=open}})
    restore.push(()=>{if(descriptor)Object.defineProperty(HTMLDialogElement.prototype,name,descriptor);else Reflect.deleteProperty(HTMLDialogElement.prototype,name)})
  }
  fakeDialog('showModal',true);fakeDialog('close',false)
  vi.stubGlobal('lifeOsDates',{day:()=>today,timezone:()=> 'UTC'})
  vi.stubGlobal('lifeOsI18n',{t:(key:string,args:Record<string,string>={})=>key.replace(/\{([^}]+)\}/g,(match,k)=>args[k]??match),number:String,locale:()=> 'en-GB'})
  vi.stubGlobal('appStorageReady',Promise.resolve())
  const mutate=vi.fn(async (keys:string[],callback:(params:{csrf:string;revisions:Record<string,string>})=>Promise<unknown>)=>callback({csrf:'fixture-token',revisions:Object.fromEntries(keys.map(key=>[key,'fixture-revision']))}))
  vi.stubGlobal('appStorage',{sync:async()=>{},getItem:(key:string)=>state[key]??null,mutateItems:mutate})
  const writes:Record<string,unknown>[]=[]
  const fetcher=vi.fn(async (url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){
      writes.push(JSON.parse(String(options.body)))
      return {ok:true,json:async()=>({data:{updates:{}}})}
    }
    return {ok:true,json:async()=>({data:url.includes('occurrence=')?credit:source})}
  })
  vi.stubGlobal('fetch',fetcher)
  const Obligations=(await import('../src/spa/FinanceObligations.vue')).default
  const app=createApp({render:()=>h(Obligations,{...props,onViewLedger:linked})})
  app.mount(root);restore.push(()=>app.unmount())
  const find=<T extends HTMLElement=HTMLElement>(selector:string)=>root.querySelector<T>(selector)!
  const fill=(selector:string, text:string)=>{
    const field=find<HTMLInputElement>(selector);field.value=text;field.dispatchEvent(new Event('input',{bubbles:true}));return nextTick()
  }
  const select=(selector:string,value:string)=>{
    const field=find<HTMLSelectElement>(selector);field.value=value;field.dispatchEvent(new Event('change',{bubbles:true}));return nextTick()
  }
  const submit=(selector:string)=>find(selector).dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))
  await vi.waitFor(()=>expect(find('[data-pay="loan:0"]')).toBeTruthy())
  return {props,linked,mutate,writes,fetcher,find,fill,select,submit,state}
}

test('native dialogs keep payment drafts parked and issue transactional link/undo payloads; receipt opens exact ledger row',{timeout:20000},async()=>{
  const {props,linked,mutate,writes,fetcher,find,fill,select,submit}=await fixture()
  find('[data-pay="loan:0"]').click()
  await nextTick()
  expect(find<HTMLDialogElement>('#obPayDialog').open).toBe(true)
  await select('#obPayMode','link')
  expect([...find<HTMLSelectElement>('#obPayEntry').options].map(o=>o.value)).toEqual(['','match'])
  await select('#obPayEntry','match');await fill('#obPayNote','Paid right away')
  props.active=false;await nextTick()
  expect(find<HTMLDialogElement>('#obPayDialog').open).toBe(false)
  props.active=true;await nextTick()
  expect(find<HTMLDialogElement>('#obPayDialog').open).toBe(true)
  expect(find<HTMLTextAreaElement>('#obPayNote').value).toBe('Paid right away')
  submit('#obPayForm')
  await vi.waitFor(()=>expect(find<HTMLDialogElement>('#obPayDialog').open).toBe(false))
  expect(mutate.mock.calls[0][0]).toEqual([OBLIGATIONS_KEY,PERIODS_KEY,LEGACY_KEY])
  expect(writes[0]).toMatchObject({action:'pay',occurrenceId:'loan:0',period:'Archive',expenseId:'match',note:'Paid right away'})
  expect(fetcher.mock.calls.find(([,options])=>options?.method==='POST')?.[1]?.headers).toMatchObject({'X-CSRF-Token':'fixture-token'})
  props.params={payment:'credit:0',due:today};await nextTick()
  await vi.waitFor(()=>expect(find('[data-id="credit:0"]')?.classList.contains('ob-selected')).toBe(true))
  find('[data-entry="linked-income"]').click()
  expect(linked).toHaveBeenCalledWith('Archive','linked-income','income')
  find('[data-action=undo]').click();await nextTick()
  submit('#obActionForm')
  await vi.waitFor(()=>expect(writes[1]).toMatchObject({action:'undo',occurrenceId:'credit:0'}))
})

test('native payment never submits a transaction after another client changes the displayed obligations',{timeout:20000},async()=>{
  const {find,submit,state,writes}=await fixture()
  find('[data-pay="loan:0"]').click();await nextTick()
  state[OBLIGATIONS_KEY]=JSON.stringify({decisions:{}})
  submit('#obPayForm')
  await vi.waitFor(()=>expect(find('#obPayError').textContent).toContain('changed'))
  expect(writes).toHaveLength(0)
  expect(find<HTMLDialogElement>('#obPayDialog').open).toBe(true)
})
