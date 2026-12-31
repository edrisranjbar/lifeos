import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, provide } from 'vue'
import FinanceView from '../src/spa/FinanceView.vue'
import { createFinanceLedger, financeLedgerKey, ledgerSummary } from '../src/spa/finance-ledger'

const state = {
  incomes:[{id:'i1',name:'<img> Fine',amount:200}],
  expenses:[
    {id:'a',categoryId:'fruit',desc:'Earlier',dateISO:'2026-01-01',amount:75},
    {id:'b',categoryId:'rent',desc:'Later',dateISO:'2026-01-31',amount:90},
    {id:'c',categoryId:'fruit',desc:'Same date later entry',dateISO:'2026-01-31',amount:90},
  ],
  categories:[
    {id:'fruit',label:'🍒 Fruit',target:125},
    {id:'rent',label:'Rent',target:0,unlimited:true},
  ],
}
let unmount: (()=>void)|undefined
afterEach(() => { unmount?.(); vi.unstubAllGlobals(); document.body.replaceChildren() })

it('derives capped totals, independent unlimited spending and stable expense ordering', () => {
  const summary = ledgerSummary(state)
  expect(summary).toMatchObject({income:200, spent:255, balance:-55, budget:125, cappedSpent:165, available:-40, unlimitedSpent:90, unlimitedCount:1})
  expect(summary.expenses.map(row=>row.id)).toEqual(['c','b','a'])
  expect(summary.cards[0]).toMatchObject({name:'Fruit',over:true,remaining:-40})
})

it('renders Vue ledger snapshots as text and invokes the exact edit action for keyboard-accessible rows', async () => {
  vi.stubGlobal('lifeOsI18n', {t:(s:string)=>s,number:String,date:()=> 'Jan'})
  const ledger = createFinanceLedger()
  const edit = vi.fn(), selectFinancePeriod = vi.fn()
  const printLedger = vi.fn()
  ledger.setActions({openEditExpenseModal:edit, selectFinancePeriod, printLedger})
  const app = createApp({setup(){provide(financeLedgerKey,ledger);return()=>h(FinanceView)}})
  const root = document.createElement('section')
  document.body.append(root)
  app.mount(root)
  unmount=()=>app.unmount()
  ledger.publish({state,period:'Current',periods:['Current','Archive'],currency:'Toman'})
  await nextTick()
  expect(root.querySelector('#metricBalance')?.textContent).toBe('−55')
  expect(root.querySelector('#incomeList')?.textContent).toContain('<img> Fine')
  expect(root.querySelector('#incomeList img')).toBeNull()
  expect(Array.from(root.querySelectorAll('[data-expense-id]')).map(row=>row.getAttribute('data-expense-id'))).toEqual(['c','b','a'])
  root.querySelector<HTMLButtonElement>('[data-expense-id="b"] button')?.click()
  await nextTick()
  root.querySelector<HTMLButtonElement>('#activeContextMenu button')?.click()
  await nextTick()
  expect(edit).toHaveBeenCalledWith('b')
  expect(root.querySelector('#activeContextMenu')).toBeNull()
  root.querySelector<HTMLButtonElement>('[aria-label="Print"]')!.click()
  expect(printLedger).toHaveBeenCalledOnce()
  expect(root.querySelector('.print-budget-table')?.textContent).toContain('Fruit')
  const period = root.querySelector<HTMLSelectElement>('#periodSelect')!
  period.value='Archive'
  period.dispatchEvent(new Event('change'))
  expect(selectFinancePeriod).toHaveBeenCalledWith('Archive')
  ledger.publish({state:{...state, expenses:[]}, period:'Archive',periods:['Current','Archive'],currency:'Toman'})
  await nextTick()
  expect(root.querySelector('#metricBalance')?.textContent).toBe('200')
  expect(period.value).toBe('Archive')
})

it('prints analysis without an AI request and resets for empty periods', async () => {
  vi.stubGlobal('lifeOsI18n', {t:(s:string)=>s,number:String,date:()=> 'Jan'})
  const fetch = vi.fn(), printLedger = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const ledger = createFinanceLedger()
  ledger.setActions({printLedger})
  const app = createApp({setup(){provide(financeLedgerKey,ledger);return()=>h(FinanceView)}})
  const root = document.createElement('section')
  document.body.append(root)
  app.mount(root)
  unmount=()=>app.unmount()
  ledger.publish({state,period:'Current',periods:['Current'],currency:'Toman'})
  await nextTick()
  root.querySelector<HTMLButtonElement>('.finance-tabs button:last-child')!.click()
  await nextTick()
  const report=root.querySelector('.fa-report')!
  expect(report.textContent).toContain('-27%')
  expect(report.textContent).toContain('Fruit (+40)')
  expect(report.querySelectorAll('circle')).toHaveLength(2)
  expect(root.querySelector('[aria-label="Settings"]')).toBeNull()
  report.querySelectorAll<HTMLElement>('.fa-key')[1].focus()
  await nextTick()
  expect(report.querySelectorAll('circle')[1].getAttribute('stroke-width')).toBe('20')
  expect(report.textContent).toContain('Rent · 90 Toman')
  expect(report.querySelector('.fa-row .fa-tip')?.textContent).toContain('40 Toman')
  expect(root.querySelector<HTMLElement>('.ledger-content')!.style.display).toBe('none')
  report.querySelector('button')!.click()
  expect(printLedger).toHaveBeenCalledOnce()
  ledger.publish({state:{expenses:[],categories:[],incomes:[]},period:'Empty',periods:['Empty'],currency:'Toman'})
  await nextTick()
  expect(report.textContent).toContain('Add income or expenses')
  expect(fetch).not.toHaveBeenCalled()
})

it('discovers models and sends only summary data on explicit generation', async () => {
  const {mount,flushPromises}=await import('@vue/test-utils')
  const {default:Analysis}=await import('../src/spa/FinanceAnalysis.vue')
  const providers=[{id:'openai',name:'OpenAI'},{id:'openai_compatible',name:'Compatible'}]
  const empty={csrf:'test',provider:'',model:'',baseUrl:'',hasKey:false,providers}
  const responses=[empty,{models:[{id:'example/chat'}]},{...empty,provider:'openai_compatible',model:'example/chat',baseUrl:'https://example.org/v1',hasKey:true},{text:'Example highlight'},empty]
  const fetch=vi.fn(async (_url:string,_init:RequestInit)=>({ok:true,json:async()=>responses.shift()}))
  vi.stubGlobal('fetch',fetch)
  const snapshot={state,period:'Current',periods:['Current'],currency:'Toman'}
  const wrapper=mount(Analysis,{props:{snapshot,summary:ledgerSummary(state),t:(s:string)=>s,number:String}})
  unmount=()=>wrapper.unmount()
  async function click(label:string){
    await (label==='Generate suggestions'?wrapper:settings).findAll('button').find(b=>b.text().startsWith(label))!.trigger('click')
    await flushPromises()
  }
  expect(wrapper.find('input[type=password]').exists()).toBe(false)
  const {default:Settings}=await import('../src/spa/AiSettings.vue')
  const {updateAi,aiConfig}=await import('../src/spa/workspace-ai')
  updateAi()
  const settings=mount(Settings,{props:{t:(s:string)=>s}})
  unmount=()=>{settings.unmount();wrapper.unmount();updateAi()}
  await flushPromises()
  await settings.get('select').setValue('openai_compatible')
  await settings.get('input[type=url]').setValue('https://example.org/v1')
  await settings.get('input[type=password]').setValue('dummy')
  await click('Fetch models')
  await settings.get('select[aria-label=Model]').setValue('example/chat')
  await click('Save')
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(fetch.mock.calls[1][1].body).not.toContain('summary')
  await click('Generate suggestions')
  const payload=JSON.parse(String(fetch.mock.calls[3][1].body))
  expect(payload).toMatchObject({action:'suggest',provider:'openai_compatible',model:'example/chat',summary:{income:200,spent:255,balance:-55}})
  expect(JSON.stringify(payload)).not.toMatch(/Earlier|Fine|dummy|dateISO/)
  expect(wrapper.text()).toContain('Example highlight')
  await wrapper.setProps({snapshot:{...snapshot,period:'Next'}})
  expect(wrapper.text()).not.toContain('Example highlight')
  await click('Clear settings')
  expect(aiConfig.value?.model).toBe('')
  expect(wrapper.text()).not.toContain('Generate suggestions')
})

it('starts with all periods, selects a Persian year and excludes individual periods without moving the ledger', async () => {
  vi.stubGlobal('lifeOsI18n',{t:(s:string)=>s,number:String,date:()=> 'Jan'})
  const {mount}=await import('@vue/test-utils')
  const ledger=createFinanceLedger()
  const other={...state,calendarPeriod:{calendar:'persian' as const,year:1404,month:2}}
  const allPeriods={'فروردین ۱۴۰۴':state,Imported:other,'1403/12':state,Archive:state}
  ledger.publish({state,allPeriods,period:'Archive',periods:Object.keys(allPeriods),currency:'Toman'})
  const view=mount(FinanceView,{global:{provide:{[financeLedgerKey as symbol]:ledger}}})
  unmount=()=>view.unmount()
  await view.get('.finance-tabs button:last-child').trigger('click')
  expect(view.get('#metricIncome').text()).toBe('800')
  expect(view.get('#metricBudget').text()).toBe('500')
  const picker=view.get('details.analysis-periods').element as HTMLDetailsElement
  expect(picker.open).toBe(false)
  expect(view.get('.analysis-periods summary').text()).toContain('All periods')
  picker.open=true
  const buttons=view.findAll('.analysis-periods button')
  await buttons.find(b=>b.text()==='1404')!.trigger('click')
  expect(view.get('#metricSpent').text()).toBe('510')
  expect(view.get('.analysis-periods summary').text()).toContain('2 / 4')
  expect(view.get('.fa-report h2').text()).toContain('فروردین ۱۴۰۴ · Imported')
  await view.findAll('.analysis-periods input')[0].setValue(false)
  expect(view.get('#metricSpent').text()).toBe('255')
  await buttons.at(-1)!.trigger('click')
  expect(view.find('.fa-report').exists()).toBe(false)
  await buttons[0].trigger('click')
  expect(view.get('#metricSpent').text()).toBe('1020')
  await view.get('.finance-tabs button').trigger('click')
  expect(view.get('#metricIncome').text()).toBe('200')
  expect(ledger.snapshot.value.period).toBe('Archive')
})

it('keeps unlimited amounts independent when category budgets change between periods',async()=>{
  const {combinePeriods}=await import('../src/spa/finance-analysis')
  const result=ledgerSummary(combinePeriods([state,{...state,categories:state.categories.map(c=>({...c,unlimited:true}))}]))
  expect(result).toMatchObject({budget:125,spent:510,cappedSpent:165,unlimitedSpent:345})
  expect(state.categories[0].target).toBe(125)
})

it('compares Persian months in calendar order, including one-period selection and zero income',async()=>{
  const {incomeTrend}=await import('../src/spa/finance-analysis')
  const period=(name:string,amount:number)=>({name,state:{...state,incomes:[{name:'Salary',id:'i',amount}]}})
  const months=[period('آذر ۱۴۰۵',90),period('مهر 1405',100),period('آبان 1405',120),period('1405/06',0)]
  expect(incomeTrend(months,months)?.percent).toBe(-25)
  expect(incomeTrend(months,[months[2]])?.percent).toBe(20)
  expect(incomeTrend(months,[months[1]])?.percent).toBeNull()
  expect(incomeTrend(months,[months[3]])).toBeUndefined()
})
