import { afterEach, expect, it, vi } from 'vitest'
import { Fragment, h, render } from 'vue'
import { mountTimeLog } from '../../public_html/assets/time-log.mjs'

const findButton = (root: ParentNode, title: string) => [...root.querySelectorAll('button')].find(button => button.textContent === title)!
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }
const dialogShow = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')

afterEach(() => {
  if (dialogShow) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', dialogShow)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  document.body.replaceChildren()
  document.head.querySelectorAll('link[href*="time-log"]').forEach(el => el.remove())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('renders timer totals and history in Vue, preserves native editing, and refreshes on conflict', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-18T16:00:00Z'))
  document.body.innerHTML = '<header id="navBrandActions"></header><section id="focus"><div class="focus-grid"></div></section><section id="dashboard"><div class="dash-score"></div></section>'
  vi.stubGlobal('lifeOsVue', { Fragment, h, render })
  vi.stubGlobal('lifeOsI18n', {
    t: (text: string, values: Record<string, unknown> = {}) => text.replace(/\{([^}]+)\}/g, (original, key) => String(values[key] ?? original)),
    number: (value: number, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat('en-US', options).format(value),
    date: (value: Date, options?: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', options).format(value),
  })
  vi.stubGlobal('lifeOsDates', {
    timezone: () => 'UTC',
    calendar: () => 'gregory',
    utcDate: (key: string) => new Date(key + 'T00:00:00Z'),
    addDays: (value: Date, delta: number) => new Date(+value + delta * 86400000),
    iso: (value: Date) => value.toISOString().slice(0,10),
    wallTime: (day: string, at: string) => Date.parse(day + 'T' + at + ':00Z'),
  })
  vi.stubGlobal('appStorage', { csrfToken: async () => 'csrf', getItem: () => null })
  const finished = {id: 5, title: '<img> Old entry', category: 'work', started_at: '2026-12-18T14:00:00Z', ended_at: '2026-12-18T15:00:00Z'}
  const active = {id: 6, title: 'Focus', category: 'work', started_at: '2026-12-18T15:30:00Z', ended_at: null}
  const createState = (current = active) => ({ timezone: 'UTC', active: current, categories: [{id:'work',label:'Work'}], entries: [finished] })
  let current = createState()
  const request = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'POST'
    ? {ok: false, status: 409}
    : {ok: true, json: async () => ({data: current})})
  vi.stubGlobal('fetch', request)
  const show = function(this: HTMLDialogElement) { this.open = true }
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { value:show, configurable:true })
  mountTimeLog()
  await flush()
  expect(document.querySelector('.log-totals')?.textContent).toBe('Work1 h 30 min')
  expect(document.querySelector('.log-nav')?.textContent).toBe('00:30:00')
  findButton(document.querySelector('.log-focus')!, 'Manage timer').click()
  await flush()
  const dialog = document.querySelector('dialog')!
  expect(dialog.open).toBe(true)
  expect(dialog.querySelector('.log-rows strong')?.textContent).toBe('<img> Old entry')
  expect(dialog.querySelector('img')).toBeNull()
  findButton(dialog, 'Edit activity').click()
  expect((dialog.querySelector('.log-form input') as HTMLInputElement).value).toBe('Focus')
  expect(findButton(dialog, 'Stop')).toBeUndefined()
  findButton(dialog, 'Cancel').click()
  expect(dialog.querySelector('.log-form')).toBeNull()
  current = createState({...active, title:'Updated on another device'})
  findButton(dialog, 'Stop').click()
  await flush()
  const [url, options] = request.mock.calls.find(([path]) => path.endsWith('/stop'))!
  expect(url).toBe('/time-logs.php/stop')
  expect(options?.headers).toMatchObject({'X-CSRF-Token':'csrf'})
  expect(JSON.parse(String(options?.body))).toEqual({id: 6})
  expect(dialog.querySelector('.log-notice')?.textContent).toMatch('another device')
  expect(dialog.querySelector('.log-running')?.textContent).toMatch('Updated on another device')
})
