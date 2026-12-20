import { shallowRef, type InjectionKey } from 'vue'

export type Income = { id:string; name:string; amount:number; dateISO?:string; date?:string }
export type Expense = { id:string; categoryId:string; desc?:string; amount:number; dateISO?:string; date?:string }
export type Category = { id:string; label:string; icon?:string; target:number; unlimited?:boolean }
export type FinanceState = { incomes:Income[]; expenses:Expense[]; categories:Category[] }
export type LedgerSnapshot = { state:FinanceState; period:string; periods:string[]; currency:string }
type Action = (...args: never[]) => unknown
export function createFinanceLedger() {
  const snapshot = shallowRef<LedgerSnapshot>({state:{incomes:[], expenses:[], categories:[]}, period:'', periods:[], currency:'Toman'})
  const actions = shallowRef<Record<string,Action>>({})
  return {
    snapshot,
    publish(value: LedgerSnapshot) { snapshot.value = value },
    setActions(value: Record<string,Action>) { actions.value = value },
    run(name:string, ...args: unknown[]) { (actions.value[name] as ((...args:unknown[])=>unknown)|undefined)?.(...args) },
  }
}
export const financeLedgerKey: InjectionKey<ReturnType<typeof createFinanceLedger>> = Symbol('Finance ledger route')

const amount = (v: number) => Number(v) || 0
export function ledgerSummary(state: FinanceState) {
  const spentByCategory = new Map<string,number>()
  let spent = 0, income = 0, budget = 0, unlimitedSpent = 0, unlimitedCount = 0
  for (const entry of state.incomes) income += amount(entry.amount)
  for (const entry of state.expenses) {
    spent += amount(entry.amount)
    spentByCategory.set(entry.categoryId, (spentByCategory.get(entry.categoryId) ?? 0) + amount(entry.amount))
  }
  const cards = state.categories.map(category => {
    const categorySpent = spentByCategory.get(category.id) ?? 0
    const target = amount(category.target)
    const unlimited = category.unlimited === true
    if (unlimited) { unlimitedCount++; unlimitedSpent += categorySpent }
    else budget += target
    const remaining = target - categorySpent
    const label = String(category.label ?? '').trim()
    const name = label.replace(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*/u, '') || label
    return {category, name, spent:categorySpent, remaining, unlimited, over:!unlimited && remaining<0, pct:target>0 ? categorySpent / target * 100 : 0}
  })
  const expenses = state.expenses.map((entry, index) => ({entry,index})).sort((a,b) => {
    const dateA = a.entry.dateISO || '', dateB = b.entry.dateISO || ''
    return dateA === dateB ? b.index-a.index : dateA>dateB ? -1 : 1
  }).map(({entry}) => entry)
  const cappedSpent = spent - unlimitedSpent
  return { income, spent, balance: income-spent, budget, cappedSpent, available: budget-cappedSpent,
    unlimitedSpent, unlimitedCount, allUnlimited:unlimitedCount>0 && unlimitedCount===cards.length,
    pct:budget>0 ? Math.round(cappedSpent/budget*100) : 0, cards, expenses, byCategory:new Map(cards.map(row => [row.category.id,row])) }
}
