import { freshLedger, ledgerSummary, type FinanceState, type BudgetDefaults } from './finance-ledger'
import { loadClassicScript } from './classic'

export type Workbook = { SheetNames: string[]; Sheets: Record<string, Sheet> }
type Sheet = { [key: string]: unknown }
type WorkbookTools = {
  read(data: ArrayBuffer, options:{type:'array'}):Workbook
  writeFile(book:Workbook, fileName:string):void
  utils: {
    sheet_to_json(sheet:Sheet, options:{header:1;defval:null}):unknown[][]
    book_new():Workbook
    json_to_sheet(rows:Record<string,string|number>[]):Sheet
    book_append_sheet(book:Workbook,sheet:Sheet,name:string):void
  }
}
export async function workbookTools(): Promise<WorkbookTools> {
  const runtime = window as unknown as { XLSX?:WorkbookTools }
  if (!runtime.XLSX) await loadClassicScript('/assets/third-party/xlsx-0.20.3.full.min.js')
  if (!runtime.XLSX) throw new Error('The Excel library is unavailable.')
  return runtime.XLSX
}
const lower = (value: unknown) => String(value ?? '').toLowerCase().trim()
const numeric = (value:unknown) => Number.parseFloat(String(value ?? ''))
const IMPORT_CAT_MAP:Record<string,string> = {
  "food & drinks": "food",
  "food and drinks": "food",
  food: "food",
  family: "family",
  "housing & construction": "housing",
  "housing and construction": "housing",
  home: "housing",
  "work & growth": "work",
  "work and growth": "work",
  "work expenses": "work",
  "project expenses": "project",
  project: "project",
  "saving & investment": "saving",
  "saving and investment": "saving",
  saving: "saving",
  transportation: "transport",
  transport: "transport",
  "loans & debts": "loans",
  "loans and debts": "loans",
  "debts and loans": "loans",
  "bills, internet, vpn": "bills",
  bills: "bills",
  internet: "bills",
  "charity & donation": "charity",
  "charity and donation": "charity",
  donation: "charity",
  "gift and donation": "charity",
  "health & beauty": "health",
  "health and beauty": "health",
  health: "health",
  clothing: "clothing",
  cloth: "clothing",
  banking: "work",
  "fun & entertainment": "work",
  charge: "bills",
  wedding: "family",
};


function categoryId(value:unknown) {
  const key = lower(value)
  return Object.hasOwn(IMPORT_CAT_MAP,key) ? IMPORT_CAT_MAP[key] : undefined
}
export const importPeriod = (sheet:string) => sheet.replace(/\s+Budget$/i,'').trim() || sheet
export function foldSpreadsheet(rows:unknown[][], sheet:string, newId:()=>string,code='IRT',defaults:BudgetDefaults={}) {
  const idx = rows.slice(0,25).findIndex(row => {
    const labels = row.map(lower)
    return labels.includes('id') && labels.some((label,index) => label==='name' && labels[index+1]==='total')
  })
  if (idx<0) throw new Error("This sheet doesn't match the expected Budget structure")
  const header = rows[idx].map(lower)
  const names = header.flatMap((label,index) => label==='name' ? [index] : [])
  const budgetColumn = names[0]
  const incomeColumn = names[1]
  const txIndex = header.indexOf('id')
  const txCategory = header[txIndex+3]==='type' ? txIndex+4 : txIndex+3
  const state = freshLedger(code,defaults)
  const incomeById = new Map<string,FinanceState['incomes'][number]>()
  let expenses = 0, incomes = 0, budgets = 0
  const ensureCategory = (id:string,label:unknown) => {
    const existing = state.categories.find(item=>item.id===id)
    if (existing) return existing
    const category:FinanceState['categories'][number] = {id, target:0, label: label==null ? id : String(label)}
    state.categories.push(category)
    return category
  }
  for (const row of rows.slice(idx+1)) {
    if (!Array.isArray(row)) continue
    const budget = row[budgetColumn], budgetValue = numeric(row[budgetColumn+1])
    const unlimited = ['unlimited','∞','نامحدود','غير محدود'].includes(lower(row[budgetColumn+1]))
    const category = categoryId(budget)
    if (category && (unlimited || (Number.isFinite(budgetValue) && budgetValue>0))) {
      const entry = ensureCategory(category,budget)
      if (!unlimited) entry.target=budgetValue
      entry.unlimited=unlimited
      budgets++
    }
    const income = row[incomeColumn], amount = numeric(row[incomeColumn+1])
    if (income && Number.isFinite(amount) && amount>0 && !['total icome:','total income:','goal:'].includes(lower(income))) {
      const id = lower(income).replace(/\s+/g,'_')
      incomeById.set(id,{id,name:String(income),amount})
      incomes++
    }
    const description = row[txIndex+1], price = numeric(row[txIndex+2]), rawCategory = row[txCategory]
    if (description && lower(description)!=='name' && Number.isFinite(price) && price>0) {
      const target = categoryId(rawCategory) ?? ensureCategory('cat_'+(lower(rawCategory)||'misc').replace(/[^a-z0-9]+/g,'_'), rawCategory).id
      state.expenses.push({id:newId(),categoryId:target,desc:String(description),amount:price,date:sheet})
      expenses++
    }
  }
  state.incomes = [...incomeById.values()]
  return {state, expenses, incomes, budgets, hasRecords: Boolean(expenses || incomes || budgets)}
}

export function exportSheets(state:FinanceState, currency:string):[string,Record<string,string|number>[]][] {
  const view = ledgerSummary(state), amount = 'Amount ('+currency+')'
  return [
    ['Summary',[
      {Metric:'Income',[amount]:view.income}, {Metric:'Allocated budget',[amount]:view.budget},
      {Metric:'Spent',[amount]:view.spent}, {Metric:'Balance',[amount]:view.balance},
      {Metric:'Capped budget available',[amount]:view.available}, {Metric:'Unlimited category spending',[amount]:view.unlimitedSpent},
    ]],
    ['Budgets',view.cards.map(card=>({Category:card.name,['Budget ('+currency+')']:card.unlimited ? 'Unlimited' : card.category.target,['Spent ('+currency+')']:card.spent,['Remaining ('+currency+')']:card.unlimited ? '' : card.remaining, 'Used (%)':card.unlimited ? '' : Math.round(card.pct)}))],
    ['Expenses',state.expenses.map(entry=>({Date:entry.dateISO || entry.date || '',Category:view.byCategory.get(entry.categoryId)?.name ?? entry.categoryId,Description:entry.desc || '',[amount]:entry.amount}))],
    ['Income',state.incomes.map(entry=>({Source:entry.name,Date:entry.dateISO || '',[amount]:entry.amount}))],
  ]
}
export async function exportWorkbook(state:FinanceState, period:string, currency:string) {
  const xlsx = await workbookTools()
  const book = xlsx.utils.book_new()
  for (const [name,values] of exportSheets(state,currency)) {
    const rows = values.length ? values : [{Status:'No data'}]
    const sheet = xlsx.utils.json_to_sheet(rows)
    sheet['!cols']=Object.keys(rows[0]).map(key=>({wch:Math.min(34,Math.max(14,key.length+2))}))
    xlsx.utils.book_append_sheet(book,sheet,name)
  }
  const stamp = new Date().toISOString().slice(0,10)
  const slug = period.replace(/[^a-z0-9_-]+/gi,'-').replace(/^-|-$/g,'')
  xlsx.writeFile(book,'EdiFinance-'+(slug || 'period')+'-'+stamp+'.xlsx')
}
