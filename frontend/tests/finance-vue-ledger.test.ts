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
