import { shallowRef, type InjectionKey } from 'vue'

export type Income = { id:string; name:string; amount:number; dateISO?:string; date?:string }
export type Expense = { id:string; categoryId:string; desc?:string; amount:number; dateISO?:string; date?:string }
export type Category = { id:string; label:string; icon?:string; target:number; unlimited?:boolean }
export type FinanceState = { incomes:Income[]; expenses:Expense[]; categories:Category[]; calendarPeriod?: CalendarMonth; budgetCurrency?:string }
export type PersianMonth = {year:number; month:number}
export type FinanceCalendar = 'gregorian'|'persian'
export type CalendarMonth = PersianMonth & {calendar:FinanceCalendar}
export type BudgetDefaults = Record<string,Category[]>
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
export const GREGORIAN_MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December']
export const financeKeys = {defaults:'daramd_budget_defaults_v1', periods:'daramd_periods_v1', selected:'daramd_active_period_v1', legacy:'daramd_v1', obligations:'edi_obligations_v1'} as const
export const isoLedgerDate = /^\d{4}-\d{2}-\d{2}$/
export function currencyCode(raw:string|null):string { return /^[A-Z]{3}$/.test(raw??'') ? raw! : 'IRT' }

export function budgetTemplate(categories:Category[]):Category[] {
  if (!Array.isArray(categories) || !categories.length || categories.length>200) throw new Error('Invalid budget defaults.')
  const ids=new Set<string>()
  return categories.map(category=>{
    if (!isRecord(category) || typeof category.id!=='string' || !category.id || [...category.id].length>128 || ids.has(category.id) ||
        typeof category.label!=='string' || !category.label.trim() || [...category.label].length>200 ||
        (category.icon!==undefined && (typeof category.icon!=='string'||[...category.icon].length>64)) ||
        (category.unlimited!==undefined && typeof category.unlimited!=='boolean') ||
        typeof category.target!=='number' || !Number.isFinite(category.target) || category.target<0 || category.target>1e15) throw new Error('Invalid budget defaults.')
    ids.add(category.id)
    return {id:category.id,label:category.label,target:category.target,
      ...(category.icon!==undefined?{icon:category.icon}:{}),
      ...(category.unlimited!==undefined?{unlimited:category.unlimited}:{})}
  })
}
export function readBudgetDefaults(raw:string|null):BudgetDefaults {
  if (raw===null) return {}
  const decoded:unknown=JSON.parse(raw)
  if (!isRecord(decoded)||Object.keys(decoded).length>100) throw new Error('Invalid budget defaults.')
  return Object.fromEntries(Object.entries(decoded).map(([code,categories])=>{
    if (!/^[A-Z]{3}$/.test(code)||!Array.isArray(categories)) throw new Error('Invalid budget defaults.')
    return [code,budgetTemplate(categories as Category[])]
  }))
}
const neutral = (categories:Category[])=>categories.map(category=>({...category,target:0,unlimited:true}))
export const freshLedger = (code='IRT',defaults:BudgetDefaults={}): FinanceState => ({
  incomes:[], expenses:[], budgetCurrency:code,
  categories:defaults[code]?.map(category=>({...category})) ?? (code==='IRT' ? DEFAULT_CATEGORIES.map(category=>({...category})) : neutral(DEFAULT_CATEGORIES)),
})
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

export function normalizeLedger(value: unknown, code='IRT', defaults:BudgetDefaults={}): FinanceState {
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
    categories: categories.length ? categories : freshLedger(code,defaults).categories,
    ...(!categories.length ? {budgetCurrency:code} : {}),
  }
}

export function readCanonicalPeriods(raw: string | null, code='IRT', defaults:BudgetDefaults={}): FinancePeriods | null {
  const decoded: unknown = JSON.parse(raw ?? 'null')
  if (decoded === null || (Array.isArray(decoded) && !decoded.length)) return null
  if (!isRecord(decoded)) throw new Error('Invalid finance periods')
  const entries = Object.entries(decoded)
  if (!entries.length) return null
  return Object.fromEntries(entries.map(([name, ledger]) => [name, normalizeLedger(ledger,code,defaults)]))
}

export function parseFinancePeriods(periods: string | null, legacy: string | null, code='IRT',defaults:BudgetDefaults={}): FinancePeriods {
  return readCanonicalPeriods(periods,code,defaults) ?? {Current: normalizeLedger(JSON.parse(legacy ?? 'null') ?? {},code,defaults)}
}
export function financeMonth(calendar:FinanceCalendar, zone:string, date=new Date()):CalendarMonth {
  const values = new Intl.DateTimeFormat('en-US',{calendar:calendar==='persian'?'persian':'gregory',numberingSystem:'latn',timeZone:zone,year:'numeric',month:'numeric'}).formatToParts(date)
  return {calendar,year:Number(values.find(value=>value.type==='year')?.value),month:Number(values.find(value=>value.type==='month')?.value)}
}
export function persianMonth(zone: string, date = new Date()): PersianMonth {
  const {year,month}=financeMonth('persian',zone,date)
  return {year,month}
}
export function monthName(value: CalendarMonth) { return (value.calendar==='persian'?FINANCE_MONTHS:GREGORIAN_MONTHS)[value.month-1]+' '+value.year }
export function legacyPeriodMonth(name:string):CalendarMonth|undefined {
  const numeric=parsePeriodName(name)
  if(numeric){
    // Historical numeric names predate explicit metadata. Infer only the
    // unambiguous modern year ranges, not arbitrary renamed labels.
    if(numeric.year>=1300&&numeric.year<1500)return {...numeric,calendar:'persian'}
    if(numeric.year>=1900&&numeric.year<2100)return {...numeric,calendar:'gregorian'}
    return
  }
  const normalized=name.trim().replace(/[\u06f0-\u06f9\u0660-\u0669]/g,d=>String(d.charCodeAt(0)&15))
  const match=normalized.match(/^(.+?)\s+(\d{4})$/)
  if(!match)return
  const persian=FINANCE_MONTHS.indexOf(match[1])+1
  if(persian)return {calendar:'persian',year:Number(match[2]),month:persian}
  const english=match[1].toLowerCase()
  const gregorian=GREGORIAN_MONTHS.findIndex(month=>month.toLowerCase()===english||month.slice(0,3).toLowerCase()===english)+1
  if(gregorian)return {calendar:'gregorian',year:Number(match[2]),month:gregorian}
}
export function findPeriod(periods: FinancePeriods, value: CalendarMonth) {
  return Object.keys(periods).find(name=>{
    const calendar=periods[name].calendarPeriod??legacyPeriodMonth(name)
    return calendar?.calendar===value.calendar&&calendar.year===value.year&&calendar.month===value.month
  })
}
export function uniquePeriodName(periods:FinancePeriods,value:CalendarMonth) {
  const name=monthName(value)
  let result=name, index=2
  while(Object.hasOwn(periods,result)) result=name+' ('+(index++)+')'
  return result
}
export function newPeriod(value: CalendarMonth, previous: FinanceState, code='IRT',defaults:BudgetDefaults={}): FinanceState {
  const state=freshLedger(code,defaults)
  if(!Object.hasOwn(defaults,code)) state.categories=previous.budgetCurrency===code || (!previous.budgetCurrency&&code==='IRT')
    ? previous.categories.map(category=>({...category}))
    : neutral(previous.categories)
  return {...state,calendarPeriod:value}
}
export function shiftMonth<M extends PersianMonth>(value: M, delta:number): M {
  const index = value.year * 12 + value.month - 1 + delta
  return {...value,year:Math.floor(index/12), month:((index%12)+12)%12+1}
}
export function renameFinancePeriod(periods:FinancePeriods, previous:string, next:string, current:CalendarMonth) {
  next=next.trim()
  if(!next||[...next].length>120||/^[0-9]+$|[\x00-\x1f\x7f]/.test(next)||['__create_period__','__proto__','constructor','prototype'].includes(next)) throw new Error('Enter a valid period name.')
  if(!Object.hasOwn(periods,previous)) throw new Error('Period not found.')
  if(next===previous)return previous
  if(Object.hasOwn(periods,next))throw new Error('A period with that name already exists.')
  const state=periods[previous]
  // Metadata keeps renamed current-month ledgers discoverable on reload.
  const calendarPeriod=state.calendarPeriod??legacyPeriodMonth(previous)??(findPeriod(periods,current)===previous?current:undefined)
  Object.defineProperty(periods,next,{value:{...state,...(calendarPeriod?{calendarPeriod}:{})},enumerable:true,writable:true,configurable:true})
  delete periods[previous]
  return next
}
export function assertPeriodMayBeDeleted(periods:FinancePeriods,name:string,current:CalendarMonth) {
  if(!Object.hasOwn(periods,name))throw new Error('Period not found.')
  if(Object.keys(periods).length<=1)throw new Error('At least one finance period must remain.')
  if(findPeriod(periods,current)===name)throw new Error('The current month is created automatically. Reset its data or delete it after the month ends.')
}
export function deleteFinancePeriod(periods:FinancePeriods,name:string,current:CalendarMonth) {
  assertPeriodMayBeDeleted(periods,name,current)
  delete periods[name]
  return findPeriod(periods,current)??Object.keys(periods)[0]
}
export function parsePeriodName(raw: string): PersianMonth | undefined {
  const normalized = raw.replace(/[۰-۹]/g, c => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g, c => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
  const match = normalized.trim().match(/^(\d{4})[\/-](\d{1,2})$/)
  if (!match || Number(match[1]) < 1 || Number(match[2]) < 1 || Number(match[2]) > 12) return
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
