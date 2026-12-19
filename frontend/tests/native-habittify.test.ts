import { afterEach, expect, test, vi } from 'vitest'
import { createApp, defineComponent, h, ref } from 'vue'
import Habittify from '../src/spa/HabittifyRoute.vue'
vi.mock('../../public_html/habittify/static/style.css?raw', () => ({ default:'' }))

const tick = () => new Promise(resolve => setTimeout(resolve,0))
let dispose = () => {}
afterEach(() => {
  dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
test('Vue owns Habittify dialogs, drafts, category and habit writes, and both check-in views', async () => {
  const values: Record<string,string> = {}
  vi.stubGlobal('lifeOsI18n', {
    t: (value:string, tokens:Record<string,string> = {}) => value.replace(/\{(.*?)\}/g, (original,key) => tokens[key] ?? original),
    number:String, digits:String, date:(d:Date, o:Intl.DateTimeFormatOptions) => d.toLocaleDateString('en',o), dir:() => 'ltr'
  })
  vi.stubGlobal('lifeOsDates', { localDate:() => new Date(2026,11,20), timezone:() => 'Asia/Tehran' })
  vi.stubGlobal('appStorage', { getItem:(key:string) => values[key], csrfToken:async () => 'habit-fixture-token' })
  vi.stubGlobal('appStorageReady', Promise.resolve())
  const habits = [{id:17,name:'Read a page',category:'',created_at:'2026-12-18'}]
  const categories = [{id:11,name:'Health'}]
  const logs: Record<string,number[]> = {}
  const request = vi.fn(async (path:string, config:RequestInit) => {
    const key = new URL(path,'http://localhost').searchParams.get('route')
    const payload = config.body ? JSON.parse(String(config.body)) : null
    if (config.method !== 'GET') expect(new Headers(config.headers).get('X-CSRF-Token')).toBe('habit-fixture-token')
    if (key === 'habits') {
      if (config.method === 'POST') habits.push({id:19,name:payload.name,category:payload.category,created_at:'2026-12-20'})
      return {ok:true,json:async () => ({ habits })}
    }
    if (key === 'habits/19' && config.method === 'PUT') {
      habits[1].name = payload.name; habits[1].category = payload.category
    }
    if (key === 'habits/19' && config.method === 'DELETE') habits.pop()
    if (key === 'categories') {
      if (config.method === 'POST') categories.push({id:12,name:payload.name})
      return {ok:true,json:async () => ({ categories })}
    }
    if (key === 'categories/12' && config.method === 'PUT') categories[1].name = payload.name
    if (key === 'categories/12' && config.method === 'DELETE') categories.pop()
    if (key === 'logs') return {ok:true,json:async () => ({ logs })}
    if (key === 'logs/toggle') {
      expect(payload.habit_id).toBe(17)
      logs[payload.date] = payload.done ? [17] : []
      return {ok:true,json:async () => ({done:payload.done})}
    }
    return {ok:true,json:async () => ({})}
  })
  vi.stubGlobal('fetch',request)
  vi.stubGlobal('confirm',() => true)
  vi.stubGlobal('prompt',() => 'Evening')
  const host = document.createElement('div')
  document.body.append(host)
  const active = ref(true)
  const app = createApp(defineComponent(() => () => h(Habittify,{active:active.value})))
  app.mount(host)
  dispose = () => app.unmount()
  const find = <T extends HTMLElement = HTMLButtonElement>(selector:string) => host.querySelector<T>(selector)!
  for (const dialog of host.querySelectorAll('dialog')) {
    dialog.showModal = () => { dialog.open = true }
    dialog.close = () => { dialog.open = false }
  }
  const click = (selector:string) => find(selector).click()
  const input = (selector:string,value:string,event = 'input') => {
    const element = find<HTMLInputElement>(selector); element.value = value
    element.dispatchEvent(new Event(event,{bubbles:true}))
  }
  const submit = (selector:string) => find(selector).dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))

  await vi.waitFor(() => expect(find('[data-toggle-today="17"]')?.getAttribute('aria-pressed')).toBe('false'))
  click('[data-toggle-today="17"]')
  find('[data-habit="17"][data-date="2026-12-20"]').click()
  await vi.waitFor(() => expect(find('[data-habit="17"][data-date="2026-12-20"]').getAttribute('aria-pressed')).toBe('true'))
  expect(request.mock.calls.filter(([path]) => path.includes('logs%2Ftoggle'))).toHaveLength(1)
  click('[data-habit="17"][data-date="2026-12-20"]')
  await vi.waitFor(() => expect(find('[data-toggle-today="17"]').getAttribute('aria-pressed')).toBe('false'))

  click('#gridAddHabit')
  await vi.waitFor(() => expect(find<HTMLDialogElement>('#addDialog').open).toBe(true))
  input('#habitName','Walk 10 minutes')
  active.value = false; await tick()
  expect(find<HTMLDialogElement>('#addDialog').open).toBe(false)
  expect(find('.lifeos-spa-habittify').hasAttribute('data-lifeos-draft')).toBe(true)
  active.value = true; await tick()
  expect(find<HTMLDialogElement>('#addDialog').open).toBe(true)
  expect(find<HTMLInputElement>('#habitName').value).toBe('Walk 10 minutes')
  input('#habitCategory','Health','change'); submit('#addForm')
  await vi.waitFor(() => expect(find('#habitList').textContent).toContain('Walk 10 minutes'))
  click('[data-edit="19"]'); await tick()
  input('#editHabitName','Walk around the block'); submit('#editForm')
  await vi.waitFor(() => expect(find('#habitList').textContent).toContain('Walk around the block'))
  click('[data-edit="19"]'); await tick()
  click('#deleteHabit')
  await vi.waitFor(() => expect(find('#habitList').textContent).not.toContain('Walk around the block'))

  input('#categoryName','Work'); submit('#categoryAddForm')
  await vi.waitFor(() => expect(find('#categoryList').textContent).toContain('Work'))
  click('[data-rename-cat="12"]')
  await vi.waitFor(() => expect(find('#categoryList').textContent).toContain('Evening'))
  click('[data-delete-cat="12"]')
  await vi.waitFor(() => expect(find('#categoryList').textContent).not.toContain('Evening'))

  click('#prevMonth')
  await vi.waitFor(() => expect(find('#monthName').textContent).toBe('November 2026'))
  click('#todayBtn')
  await vi.waitFor(() => expect(find('#monthName').textContent).toBe('December 2026'))
  values.edi_calendar_v1 = 'jalali'; window.dispatchEvent(new Event('app-storage-change'))
  await vi.waitFor(() => expect(find('#monthName').textContent).toBe('Azar 1405'))
})

test.each([
  [undefined, '21 March 2026', '2026-03-21'],
  ['invalid', '21 March 2026', '2026-03-21'],
  ['gregorian', '29 February 2024', '2024-02-29'],
  ['jalali', '1 Farvardin 1405', '2026-03-21'],
])('renders saved calendar %s with the original ISO check-in date', async (calendar, label, iso) => {
  const localDate = () => new Date(iso + 'T12:00:00')
  vi.stubGlobal('lifeOsDates', {localDate, timezone: () => 'Asia/Tehran'})
  vi.stubGlobal('lifeOsI18n', {
    t: (key:string, args:Record<string,string> = {}) => key.replace(/\{(\w+)\}/g, (_, k) => args[k] ?? k),
    number: String, digits: String, date: String, dir: () => 'ltr',
  })
  vi.stubGlobal('appStorageReady', Promise.resolve())
  vi.stubGlobal('appStorage', {getItem: (key:string) => key === 'edi_calendar_v1' ? calendar : null})
  vi.stubGlobal('fetch', async () => ({
    ok: true, json: async () => ({habits:[{id:1, name:'Read', created_at:'2020-01-01'}], categories:[], logs:{}}),
  }))
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(Habittify, {active:true})
  app.mount(host)
  dispose = () => app.unmount()
  const dates = () => host.querySelectorAll('[data-habit="1"][data-date]')
  await vi.waitFor(() => expect(dates()).toHaveLength(iso === '2024-02-29' ? 29 : 31))
  expect(host.querySelector('#todayDateLabel')?.textContent).toBe(label)
  expect(host.querySelector('[data-date="' + iso + '"]')?.getAttribute('title')).toBe(label)
  host.querySelector<HTMLButtonElement>('#prevMonth')!.click()
  await tick()
  const start = calendar === 'jalali' ? '2026-02-20' : iso === '2024-02-29' ? '2024-01-01' : '2026-02-01'
  expect(dates()[0].getAttribute('data-date')).toBe(start)
  host.querySelector<HTMLButtonElement>('#nextMonth')!.click()
  await tick()
  expect(host.querySelector('[data-date="' + iso + '"]')).toBeTruthy()
})
