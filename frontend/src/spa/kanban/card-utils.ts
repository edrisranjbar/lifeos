export type Translator = (key: string, values?: Record<string,string|number>) => string

const browser = globalThis as typeof globalThis & {
  lifeOsRecordUuid?: () => string
  lifeOsI18n?: { t: Translator; locale?: (fallback?: string) => string; number?: (value: number) => string }
  lifeOsDates?: {day: () => string}
}
export const tCard: Translator = (key, values = {}) =>
  browser.lifeOsI18n?.t(key, values) ?? key.replace(/\{(\w+)\}/g, (full, name) => String(values[name] ?? full))
export const locale = () => browser.lifeOsI18n?.locale?.('en-GB') ?? 'en-GB'
export const number = (value: number) => browser.lifeOsI18n?.number?.(value) ?? String(value)
export const newId = () => browser.lifeOsRecordUuid?.() ?? crypto.randomUUID()

export function dateString(date: Date) {
  return [String(date.getFullYear()).padStart(4,'0'),String(date.getMonth() + 1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')
}
export function parseDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [year, month, day] = value.split('-').map(Number)
  const d = new Date(2000,0,1)
  d.setFullYear(year,month - 1,day)
  return dateString(d) === value ? d : null
}
export const today = () => browser.lifeOsDates?.day?.() ?? dateString(new Date())
export const formatDate = (value: string) => parseDate(value)?.toLocaleDateString(locale(), {day:'numeric',month:'long'}) ?? value
export function recurDate(value: string, rule: string) {
  const next = parseDate(value)
  if (!next || !['monthly','weekly','daily'].includes(rule)) return null
  if (rule === 'monthly') {
    const day = next.getDate()
    next.setDate(1)
    next.setMonth(next.getMonth() + 1)
    next.setDate(Math.min(day,new Date(next.getFullYear(),next.getMonth() + 1,0).getDate()))
  } else next.setDate(next.getDate() + (rule === 'weekly' ? 7 : 1))
  return dateString(next)
}
export function showAt(menu: HTMLElement, anchor?: HTMLElement) {
  const open = typeof menu.matches === 'function' && typeof menu.showPopover === 'function'
  if (!open) return
  menu.showPopover()
  if (!anchor) return
  const box = anchor.getBoundingClientRect()
  const view = menu.ownerDocument.defaultView!
  menu.style.left = Math.max(12,Math.min(box.left,view.innerWidth - menu.offsetWidth - 12))+'px'
  menu.style.top = Math.max(12,Math.min(box.bottom + 8,view.innerHeight - menu.offsetHeight - 12))+'px'
}
export const hidePopover = (menu?: HTMLElement) => { if (menu?.hidePopover) menu.hidePopover() }
