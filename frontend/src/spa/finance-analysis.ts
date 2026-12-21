import { FINANCE_MONTHS, categoryName, type Category, type FinanceState } from './finance-ledger'

export function periodYear(name:string, state:FinanceState) {
  if (state.calendarPeriod?.year) return String(state.calendarPeriod.year)
  const normalized = name.replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) & 15))
  return normalized.match(/(?:^|\D)((?:13|14|19|20)\d{2})(?!\d)/)?.[1]
}

// Periods can reuse category IDs for different labels, especially imported sheets.
// Keep uncapped spending separate so it never consumes another period's budget.
export function combinePeriods(states:FinanceState[]):FinanceState {
  const groups = new Map<string,Category>()
  const combined:FinanceState = {categories:[], incomes:[], expenses:[]}
  for (const state of states) {
    const ids = new Map<string,string>()
    for (const c of state.categories) {
      const id = JSON.stringify([categoryName(c.label).trim(),c.unlimited===true])
      ids.set(c.id,id)
      const group = groups.get(id) ?? {...c,id,target:0}
      group.target += Number(c.target)||0
      groups.set(id,group)
    }
    for(const income of state.incomes) combined.incomes.push(income)
    for(const expense of state.expenses) combined.expenses.push({...expense,categoryId:ids.get(expense.categoryId)??''})
  }
  combined.categories = [...groups.values()]
  return combined
}

type Period = {name:string;state:FinanceState}
function monthIndex({name,state}:Period) {
  const calendar=state.calendarPeriod
  if(calendar) return calendar.year*12+calendar.month
  const normalized=name.replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)&15))
  const year=Number(periodYear(name,state))
  const numeric=normalized.match(/(?:^|\D)\d{4}[-/.](\d{1,2})(?!\d)/)
  const month=numeric?Number(numeric[1]):FINANCE_MONTHS.findIndex(m=>name.includes(m))+1
  if(year && month>=1 && month<=12)return year*12+month
}

export function incomeTrend(all:Period[],selected:Period[]) {
  const ordered=all.map(p=>({...p,index:monthIndex(p)}))
  const names=new Set(selected.map(p=>p.name))
  const dated=ordered.filter(p=>p.index!==undefined).sort((a,b)=>a.index!-b.index!)
  const candidates=dated.length?dated:ordered
  const chosen=candidates.filter(p=>names.has(p.name))
  const current=chosen.at(-1)
  if(!current)return
  const previous=chosen.at(-2)??candidates[candidates.indexOf(current)-1]
  if(!previous || (current.index!==undefined && current.index===previous.index))return
  const income=(p:Period)=>p.state.incomes.reduce((sum,row)=>sum+Number(row.amount),0)
  const before=income(previous),after=income(current)
  const percent=before===0 ? (after===0?0:null) : Math.round((after-before)/Math.abs(before)*1000)/10
  return {current:current.name,previous:previous.name,before,after,percent}
}
