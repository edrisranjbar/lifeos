import { shallowRef, type InjectionKey } from 'vue'

export type Income = { id:string; name:string; amount:number; dateISO?:string; date?:string }
export type Expense = { id:string; categoryId:string; desc?:string; amount:number; dateISO?:string; date?:string }
export type Category = { id:string; label:string; icon?:string; target:number; unlimited?:boolean }
export type FinanceState = { incomes:Income[]; expenses:Expense[]; categories:Category[]; calendarPeriod?: PersianMonth & {calendar:'persian'} }
export type PersianMonth = {year:number; month:number}
export type FinancePeriods = Record<string, FinanceState>
export type LedgerSnapshot = { allPeriods?:FinancePeriods; state:FinanceState; period:string; periods:string[]; currency:string }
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

const DEFAULT_CATEGORIES = [
  { id: "food", label: "Food & Drinks", icon: "cart", target: 6000000 },
  { id: "family", label: "Family", icon: "users", target: 5000000 },
  { id: "housing", label: "Housing & Construction", icon: "home", target: 5000000 },
  { id: "work", label: "Work & Growth", icon: "briefcase", target: 2000000 },
  { id: "project", label: "Project Expenses", icon: "code", target: 5000000 },
  { id: "saving", label: "Saving & Investment", icon: "wallet", target: 2227196 },
  { id: "transport", label: "Transportation", icon: "car", target: 500000 },
  { id: "loans", label: "Loans & Debts", icon: "bank", target: 5000000 },
  { id: "bills", label: "Bills, Internet, VPN", icon: "wifi", target: 1000000 },
  { id: "clothing", label: "Clothing", icon: "shirt", target: 1000000 },
  { id: "charity", label: "Charity & Donation", icon: "heart", target: 500000 },
  { id: "health", label: "Health & Beauty", icon: "pill", target: 500000 },
];

export const FINANCE_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
export const financeKeys = {periods:'daramd_periods_v1', selected:'daramd_active_period_v1', legacy:'daramd_v1', obligations:'edi_obligations_v1'} as const
export const isoLedgerDate = /^\d{4}-\d{2}-\d{2}$/
export const freshLedger = (): FinanceState => ({ incomes:[], expenses:[], categories: DEFAULT_CATEGORIES.map(category => ({...category})) })
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// A save rewrites every period. Never silently discard malformed rows, even
// when the user is editing a different month.
function ledgerRows<T>(rows: T[] | undefined): T[] {
  if (rows === undefined) return []
  if (!Array.isArray(rows) || !rows.every(isRecord)) throw new Error('Invalid finance records')
  return rows
}

export function normalizeLedger(value: unknown): FinanceState {
  if (!isRecord(value)) throw new Error('Invalid finance ledger')
  const entry = value as Partial<FinanceState>
  const transactions = <T extends Income | Expense>(rows: T[] | undefined) => ledgerRows(rows).map(row => {
    const result = {...row}
    if (result.dateISO != null && !isoLedgerDate.test(result.dateISO)) delete result.dateISO
    return result
  })
  const categories = ledgerRows(entry.categories)
  return {
    ...entry,
    incomes: transactions(entry.incomes),
    expenses: transactions(entry.expenses),
    categories: categories.length ? categories : freshLedger().categories,
  }
}

export function readCanonicalPeriods(raw: string | null): FinancePeriods | null {
  const decoded: unknown = JSON.parse(raw ?? 'null')
  if (decoded === null || (Array.isArray(decoded) && !decoded.length)) return null
  if (!isRecord(decoded)) throw new Error('Invalid finance periods')
  const entries = Object.entries(decoded)
  if (!entries.length) return null
  return Object.fromEntries(entries.map(([name, ledger]) => [name, normalizeLedger(ledger)]))
}

export function parseFinancePeriods(periods: string | null, legacy: string | null): FinancePeriods {
  return readCanonicalPeriods(periods) ?? {Current: normalizeLedger(JSON.parse(legacy ?? 'null') ?? {})}
}
export function persianMonth(zone: string, date = new Date()): PersianMonth {
  const values = new Intl.DateTimeFormat('en-US-u-ca-persian',{timeZone:zone,year:'numeric',month:'numeric'}).formatToParts(date)
  return {year:Number(values.find(value=>value.type==='year')?.value),month:Number(values.find(value=>value.type==='month')?.value)}
}
export function monthName(value: PersianMonth) { return `${FINANCE_MONTHS[value.month-1]} ${value.year}` }
export function findPeriod(periods: FinancePeriods, value: PersianMonth) {
  return Object.keys(periods).find(name => name === monthName(value) || (periods[name].calendarPeriod?.calendar === 'persian' && periods[name].calendarPeriod?.year === value.year && periods[name].calendarPeriod?.month === value.month))
}
export function newPeriod(value: PersianMonth, previous: FinanceState): FinanceState {
  return {...freshLedger(), categories:previous.categories.map(category => ({...category})), calendarPeriod:{calendar:'persian',...value}}
}
export function shiftMonth(value: PersianMonth, delta:number): PersianMonth {
  const index = value.year * 12 + value.month - 1 + delta
  return {year:Math.floor(index/12), month:((index%12)+12)%12+1}
}
export function parsePeriodName(raw: string): PersianMonth | undefined {
  const normalized = raw.replace(/[۰-۹]/g, c => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g, c => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
  const match = normalized.trim().match(/^(\d{4})\/(\d{1,2})$/)
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) return
  return {year:Number(match[1]),month:Number(match[2])}
}
export function categoryName(label: string) {
  const text = String(label ?? '').trim()
  return text.replace(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*/u, '') || text
}
type Payment = { status:string; period:string; expenseId?:string; incomeId?:string }
export function ledgerPayments(raw: string | null): [string,Payment][] {
  const decoded = JSON.parse(raw || 'null')
  return Object.entries(decoded?.decisions ?? {}) as [string,Payment][]
}
export function linkedPayment(decisions: [string,Payment][], period: string, id: string, kind: 'income'|'expense') {
  return decisions.find(([, record]) => record?.status==='paid' && record?.period===period && String(kind==='income' ? record?.incomeId : record?.expenseId)===String(id))
}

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
    const name = categoryName(category.label)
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
