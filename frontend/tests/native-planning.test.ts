import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { Fragment, h, render } from 'vue'
import { retainRouteDialogs } from '../src/spa/retained-dialogs'
import { scopeRouteCss } from '../kanban-controller-plugin.mjs'

const read = (file: string) => readFileSync(resolve('tests/fixtures/standalone/public_html', file), 'utf8')
const date = new Intl.DateTimeFormat('sv-SE', { timeZone:'Asia/Tehran', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date())
const replies = (body: unknown) => ({ ok:true, json:async () => body })

function setup(page: string, values: Record<string,string> = {}) {
  const life = new AbortController()
  listeners.push(life)
  document.body.innerHTML = '<div id="outside"><input id="searchInput" value="keep me"><p id="status">workspace status</p></div><section id="test-route"></section>'
  const root = document.querySelector<HTMLElement>('#test-route')!
  const source = new DOMParser().parseFromString(read(page+'/index.html'), 'text/html').querySelector('[data-lifeos-vue-view]')!
  root.innerHTML = source.innerHTML
  const navigate = vi.fn()
  vi.stubGlobal('lifeOsSpa', { navigate })
  vi.stubGlobal('lifeOsVue', { Fragment, h, render })
  vi.stubGlobal('appStorage', { getItem:(key: string) => values[key] || null, sync: vi.fn().mockResolvedValue(null), csrfToken: vi.fn().mockResolvedValue('stub-token') })
  vi.stubGlobal('appStorageReady', Promise.resolve())
  vi.stubGlobal('lifeOsI18n', {
    t: (value: string, vars: Record<string, string> = {}) =>
      value.replace(/\{([^}]+)\}/g, (original, key) => vars[key] ?? original),
    number: String, digits: String, date: (value: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', options).format(value),
    dir: () => 'ltr', apply: () => {},
  })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  Function(read('../../../../../public_html/assets/dates.js'))()
  for (const dialog of root.querySelectorAll('dialog')) {
    dialog.showModal = () => { dialog.open = true }
    dialog.close = () => { if (dialog.open) { dialog.open = false;dialog.dispatchEvent(new Event('close')) } }
  }
  return {root, life, navigate}
}
const listeners: AbortController[] = []
afterEach(() => {
  for (const life of listeners.splice(0)) life.abort()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.resetModules()
  document.body.replaceChildren()
})

test('native Calendar scopes duplicate IDs and opens cards through the shell, without a document navigation', async () => {
  const data = JSON.stringify({ boards:[{id:'board-a',name:'Native board',columns:[{name:'To Do',cards:[{id:'one',title:'Calendar route card',dueDate:date}]}]}] })
  const {root, life, navigate} = setup('calendar', {kanban_boards_v1:data})
  const finance = {plans:[{id:'p'}],occurrences:[{id:'finance-a',title:'Fixture obligation',direction:'debit',amount:1250,date,status:'scheduled',count:1,index:0}]}
  const request = vi.fn(async (url: string) => replies(url.startsWith('/finance') ? {data:finance} : {data:{kanban_boards_v1:data}}))
  vi.stubGlobal('fetch', request)
  const {mountCalendar} = await import('./fixtures/standalone/public_html/calendar/app.js')
  let active = true
  const mounted = mountCalendar(root, { native:true, signal:life.signal, active:() => active })
  await mounted.ready
  root.querySelector<HTMLButtonElement>('.calendar-event')!.click()
  expect(navigate).toHaveBeenLastCalledWith('kanban', { board:'board-a', card:'one' })
  ;[...root.querySelectorAll<HTMLButtonElement>('.day-task')].find(button => button.textContent?.includes('Fixture obligation'))!.click()
  expect(navigate).toHaveBeenLastCalledWith('finance', { payment:'finance-a', due:date })
  root.querySelector<HTMLButtonElement>('#todayBtn')!.click()
  expect(document.querySelector<HTMLInputElement>('#outside #searchInput')?.value).toBe('keep me')
  active = false
  mounted.deactivate()
  const count = request.mock.calls.length
  dispatchEvent(new Event('focus'))
  expect(request.mock.calls.length).toBe(count)
})

test('native Growth changes only its router params and keeps a review draft when the route is hidden', async () => {
  const {root, life, navigate} = setup('growth')
  vi.stubGlobal('fetch', vi.fn(async () => replies({logs:{},habits:[]})))
  const {mountGrowth} = await import('./fixtures/standalone/public_html/growth/app.js')
  const dialogs = retainRouteDialogs(root)
  const rendered = mountGrowth(root, {native:true, dimension:'health', signal:life.signal})
  await rendered.ready
  expect(root.querySelector('#dimensions [data-dimension="health"]')?.getAttribute('aria-pressed')).toBe('true')
  root.querySelector<HTMLButtonElement>('#dimensions [data-dimension="spirituality"]')!.click()
  expect(navigate).toHaveBeenLastCalledWith('growth', {dimension:'spirituality'})
  root.querySelector<HTMLButtonElement>('#reviewBtn')!.click()
  root.querySelector<HTMLButtonElement>('#reviewNext')!.click()
  const field = root.querySelector<HTMLTextAreaElement>('#review-reflection-spirituality')!
  field.value = 'Draft survives Back'
  field.dispatchEvent(new Event('input',{bubbles:true}))
  const review = root.querySelector<HTMLDialogElement>('#reviewDialog')!
  dialogs.suspend()
  expect(review.open).toBe(false)
  dialogs.restore()
  expect(review.open).toBe(true)
  expect(field.value).toBe('Draft survives Back')
  dialogs.suspend()
  review.close() // Simulate an in-flight save completing while hidden.
  dialogs.restore()
  expect(review.open).toBe(false)
  expect(document.querySelector('#outside #status')?.textContent).toBe('workspace status')
  dialogs.dispose()
})

test('route styles scope root, theme, global control and nested media rules without global keyframes', () => {
  const css = scopeRouteCss('@import url("https://example.test/fonts.css");:root, body{--custom:1} button,input{color:red}[data-theme="light"] button{color:blue}@media(max-width:800px){svg{width:20px}}@keyframes drift{to{opacity:0}}.animate{animation:drift 2s}', 'kanban')
  expect(css).toContain(':where([data-lifeos-route="kanban"]) button')
  expect(css).toContain('html[data-theme="light"] :where([data-lifeos-route="kanban"]) button')
  expect(css).toContain(':where([data-lifeos-route="kanban"]) svg')
  expect(css).toContain('@keyframes lifeosKanbanDrift')
  expect(css).not.toContain('@import')
})
