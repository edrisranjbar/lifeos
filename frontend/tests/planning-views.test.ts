import { afterEach, expect, test, vi } from 'vitest'
import { Fragment, h, render } from 'vue'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const readPublic = (path: string) => readFileSync(resolve('tests/fixtures/standalone/public_html', path), 'utf8')
const calendar = readPublic('calendar/index.html')
const growth = readPublic('growth/index.html')
const habittify = readPublic('habittify/index.html')
const datesCode = readPublic('../../../../../public_html/assets/dates.js')

const appData = (data: unknown) => ({ ok: true, json: async () => data })
const listeners: [EventTarget, string, EventListenerOrEventListenerObject | null, AddEventListenerOptions | boolean | undefined][] = []
function preserveListenerCleanup(target: EventTarget) {
  const subscribe = target.addEventListener.bind(target)
  vi.spyOn(target, 'addEventListener').mockImplementation((event, handler, options) => {
    listeners.push([target, event, handler, options])
    return subscribe(event, handler, options)
  })
}
function setup(html: string, values: Record<string, string> = {}) {
  preserveListenerCleanup(document)
  preserveListenerCleanup(window)
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML
  vi.stubGlobal('lifeOsVue', { Fragment, h, render })
  vi.stubGlobal('appStorage', { getItem: (key: string) => values[key] || null, sync: vi.fn().mockResolvedValue(null), csrfToken: vi.fn().mockResolvedValue('stub-token') })
  vi.stubGlobal('appStorageReady', Promise.resolve())
  vi.stubGlobal('lifeOsI18n', {
    t: (value: string, vars: Record<string, string> = {}) =>
      value.replace(/\{([^}]+)\}/g, (original, key) => vars[key] ?? original),
    number: String, digits: String, date: (value: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', options).format(value),
    dir: () => 'ltr', apply: () => {},
  })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  Function(datesCode)()
}
const byId = (id: string) => document.getElementById(id) as HTMLElement
const query = <T extends HTMLElement = HTMLElement>(q: string) => document.querySelector<T>(q)!
afterEach(() => {
  for (const [target,event,handler,options] of listeners.splice(0)) target.removeEventListener(event,handler,options)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
  history.replaceState({}, '', '/')
})

test('calendar grids and task list render as Vue nodes and filters retain focus', async () => {
  vi.spyOn(globalThis, 'setInterval').mockImplementation(() => 0 as never)
  const day = '2026-03-10'
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(day+'T14:00:00Z'))
  try {
    const title = '<em>literal markup</em>'
    const data = JSON.stringify({ boards: [{ id:'board-a',name:'Board A',columns:[{name:'Todo',cards:[{id:'one',title,dueDate:day}]}] }] })
    setup(calendar, { kanban_boards_v1: data })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => appData(url.startsWith('/finance') ? { data:{ plans:[], occurrences:[] } } : {data:{kanban_boards_v1:data}})))
    await import('./fixtures/standalone/public_html/calendar/app.js')
    expect(document.querySelectorAll('#monthGrid .month-cell')).toHaveLength(42)
    expect(document.querySelectorAll('#miniDays button')).toHaveLength(42)
    expect(query('.calendar-event').textContent).toBe(title)
    expect(query('.calendar-event').querySelector('em')).toBeNull()
    const board = query<HTMLInputElement>('[data-board-id="board-a"]')
    board.focus()
    board.click()
    expect(document.activeElement).toBe(board)
    expect(document.querySelector('.calendar-event')).toBeNull()
    expect(byId('dayTasks').textContent).toContain('No tasks')
    board.click()
    expect(query('.day-task').textContent).toContain(title)
  } finally { vi.useRealTimers() }
})

test.each([true,false])('Growth keeps review drafts and links, Vue bundle available: %s', async useVue => {
  vi.resetModules()
  const title = '<em>literal markup</em>'
  const dimensions = ['spirituality','health','relationships','finance','self-growth','rest']
  setup(growth, {
    edi_growth_v1: JSON.stringify({version:1,plans:[{id:'p',title,dimensionId:dimensions[0],goalIds:['g']}],reviews:[]}),
    edi_goals_v1: JSON.stringify({goals:[{id:'g',title:'A linked goal',tasks:[]}]}),
  })
  if (!useVue) {
    vi.stubGlobal('lifeOsVue', undefined)
    vi.stubGlobal('lifeOsPlanningDom', undefined)
  }
  vi.stubGlobal('fetch', vi.fn(async () => appData({logs:{},habits:[]})))
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.showModal = () => { dialog.open = true }
    dialog.close = () => { dialog.open = false; dialog.dispatchEvent(new Event('close')) }
  }
  await import('./fixtures/standalone/public_html/growth/app.js')
  expect(query('.plan h3').textContent).toBe(title)
  expect(query('.plan h3').querySelector('em')).toBeNull()
  expect(document.querySelectorAll('#dimensions .dimension')).toHaveLength(6)
  byId('reviewBtn').click()
  byId('reviewNext').click()
  const field = query<HTMLTextAreaElement>('#review-reflection-spirituality')
  field.value = title
  field.dispatchEvent(new Event('input',{bubbles:true}))
  query('#reviewStepNav [data-review-step="7"]').click()
  expect(query('#reviewSummary .review-recap p').textContent).toBe(title)
  expect(query('#reviewSummary').querySelector('em')).toBeNull()
  query('#reviewSummary [data-review-step="1"]').click()
  expect(field.value).toBe(title)
  query('.plan [data-edit="p"]').click()
  const check = query<HTMLInputElement>('[name="goalIds"][value="g"]')
  expect(check.checked).toBe(true)
  check.click()
  const planDialog = byId('planDialog') as HTMLDialogElement
  planDialog.close()
  query('.plan [data-edit="p"]').click()
  expect(query<HTMLInputElement>('[name="goalIds"][value="g"]').checked).toBe(true)
})

test.each([true,false])('Habittify keeps repeated CSRF-protected Today toggles, Vue bundle available: %s', async useVue => {
  vi.resetModules()
  const habit = {id: 5, name: '<em>literal markup</em>', category: 'Health'}
  setup(habittify)
  if (!useVue) {
    vi.stubGlobal('lifeOsVue', undefined)
    vi.stubGlobal('lifeOsPlanningDom', undefined)
    Function(readPublic('../../../../../public_html/assets/vue-dom-fallback.js'))()
  }
  const sent: {url:string, headers: Record<string,string>, body:string}[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
    if (url.includes('toggle')) { const config=options as (RequestInit & {headers:Record<string,string>; body:string}); sent.push({...config,url});return appData({done:JSON.parse(config.body).done}) }
    if (url.includes('route=habits')) return appData({habits:[habit]})
    if (url.includes('route=categories')) return appData({categories:[{id:2,name:'Health'}]})
    return appData({logs:{}})
  }))
  const { mountHabittify } = await import('./fixtures/standalone/public_html/habittify/static/habittify-controller.mjs')
  const controller = await mountHabittify(useVue ? document.body : document, {native:useVue})
  await vi.waitFor(() => expect(query('.today-name').textContent).toBe(habit.name))
  expect(query('.today-name').querySelector('em')).toBeNull()
  expect(document.querySelectorAll('#habitTable thead th').length).toBeGreaterThan(28)
  const button = query<HTMLButtonElement>('.today-check')
  button.click()
  await vi.waitFor(() => expect(query('.today-check').getAttribute('aria-pressed')).toBe('true'))
  const checked = query<HTMLButtonElement>('.today-check')
  if (useVue) expect(checked).toBe(button)
  expect(checked.disabled).toBe(false)
  expect(sent[0].headers['X-CSRF-Token']).toBe('stub-token')
  expect(sent[0].url).toMatch(/^\/habittify\/api\.php\?route=/)
  if (useVue) { controller?.deactivate(); controller?.activate() }
  checked.click()
  await vi.waitFor(() => expect(query('.today-check').getAttribute('aria-pressed')).toBe('false'))
  expect(sent).toHaveLength(2)
  controller?.dispose()
})

test('Calendar still renders and filters when the Vue bundle is missing', async () => {
  vi.resetModules()
  vi.spyOn(globalThis, 'setInterval').mockImplementation(() => 0 as never)
  const data = JSON.stringify({boards:[{id:'fallback',name:'Fallback Board',columns:[]}]})
  setup(calendar, {kanban_boards_v1:data})
  vi.stubGlobal('lifeOsVue', undefined)
  vi.stubGlobal('lifeOsPlanningDom', undefined)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => appData(url.startsWith('/finance') ? {data:{plans:[],occurrences:[]}} : {data:{kanban_boards_v1:data}})))
  await import('./fixtures/standalone/public_html/calendar/app.js')
  const board = query<HTMLInputElement>('[data-board-id="fallback"]')
  expect(board.checked).toBe(true)
  expect(document.querySelectorAll('#monthGrid .month-cell')).toHaveLength(42)
  board.focus()
  board.click()
  expect(query<HTMLInputElement>('[data-board-id="fallback"]').checked).toBe(false)
  expect(document.activeElement).toBe(query('[data-board-id="fallback"]'))
})
