import type { FinanceCalendar } from './finance-ledger'
import type { FinanceStamp } from './useFinanceStorage'
export type EditorKind = 'income'|'expense'|'category'|'period'|'settings'|'import'
export type FinanceDraft = {
  kind:EditorKind; id?:string; calendar?:FinanceCalendar; base:FinanceStamp; name:string; amount:string|number; date:string; category:string;
  description:string; icon:string; unlimited:boolean; error:string; reading:boolean; fileName:string; sheets:string[]
}
export function formId(draft:Pick<FinanceDraft,'kind'|'id'>) {
  if (draft.kind==='category') return draft.id ? 'editCat' : 'newCat'
  return draft.id ? 'edit'+draft.kind[0].toUpperCase()+draft.kind.slice(1) : draft.kind
}
