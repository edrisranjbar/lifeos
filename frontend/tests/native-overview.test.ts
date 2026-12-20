import { afterEach, expect, test, vi } from 'vitest'
import { createApp, defineComponent, h, ref } from 'vue'
import Planner from '../src/spa/OverviewPlanner.vue'

let dispose = () => {}
afterEach(() => {
  dispose()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
test('Vue Overview owns grouped cards, keyboard search, finance range, and read-only deep links', async () => {
  vi.stubGlobal('lifeOsI18n',{
    t:(label:string, values:Record<string,string> = {}) => label.replace(/\{([^}]+)\}/g,(part,key) => values[key] ?? part),
    digits:String, number:String, locale:() => 'en',
    date:(day:Date,options:Intl.DateTimeFormatOptions) => day.toLocaleDateString('en',options),
  })
  const stamp = Date.parse('2026-12-20T10:30:00Z')
  vi.stubGlobal('lifeOsDates',{
    day:() => '2026-12-20',clock:() => ({date:'2026-12-20',time:'10:30'}),
    utcDate:(day:string) => new Date(day + 'T12:00:00Z'), calendar:() => 'gregory',
    wallTime:() => stamp,
  })
  const data = new Map([['edi_todos_v1',JSON.stringify({tasks:[
    {id:'first',title:'Research Vue',due:'2026-12-20'},
    {id:'overdue',title:'Overdue task',due:'2026-12-19'},
    {id:'inbox',title:'كتاب'}
  ]})],['kanban_boards_v1',JSON.stringify({boards:[
    {id:'board',name:'Example',columns:[{name:'In progress',cards:[{id:'card',title:'Kanban fixture',dueDate:'2026-12-20',dueTime:'09:00'}]}]}
  ]})]])
  vi.stubGlobal('appStorageReady',Promise.resolve())
  vi.stubGlobal('appStorage',{getItem:(key:string) => data.get(key) || null})
  const navigate = vi.fn()
  vi.stubGlobal('lifeOsSpa',{navigate})
  const request = vi.fn(async (href:string) => {
    const url = new URL(href,'http://localhost')
    const effective = url.searchParams.get('start') === '2026-12-20'
    return {ok:effective,json:async () => ({data:{occurrences:effective ? [{id:'bill',title:'Electricity',direction:'debt',amount:40,date:'2026-12-20',status:'scheduled'}] : []}})}
  })
  vi.stubGlobal('fetch',request)
  const active = ref(true), host = document.createElement('main')
  document.body.append(host)
  const app = createApp(defineComponent(() => () => h(Planner,{active:active.value})))
  app.mount(host)
  dispose = () => app.unmount()
  const find = <T extends HTMLElement = HTMLElement>(selector:string) => host.querySelector<T>(selector)!
  const click = (selector:string) => find<HTMLButtonElement>(selector).click()
  await vi.waitFor(() => expect(find('[data-record="payment:bill"]')?.textContent).toContain('Electricity'))
  expect(host.querySelectorAll('.plan-day')).toHaveLength(3)
  expect(find('.plan-current-time').getAttribute('datetime')).toBe('10:30')
  expect(find('#overview-overdue-list').textContent).toContain('Overdue task')
  expect(find('[data-record="card:board:card"]')?.textContent).toContain('09:00')
  click('[data-record="card:board:card"]')
  expect(navigate).toHaveBeenLastCalledWith('kanban',{boardId:'board',cardId:'card',source:'overview'})
  document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'/',bubbles:true}))
  expect(document.activeElement?.id).toBe('overview-search')
  const search = find<HTMLInputElement>('#overview-search')
  search.value = 'کتاب'; search.dispatchEvent(new Event('input',{bubbles:true}))
  await vi.waitFor(() => expect(find('#overview-inbox-count').textContent).toBe('1'))
  expect(find('#overview-inbox-list').textContent).toContain('كتاب')
  expect(find('[data-record="todo:first"]')).toBeNull()

  click('#overview-next')
  await vi.waitFor(() => expect(find('#overview-finance-status').hidden).toBe(false))
  expect(find('.plan-day').dataset.day).toBe('2026-12-23')
  click('#overview-today')
  await vi.waitFor(() => expect(find('.plan-day').dataset.day).toBe('2026-12-20'))
  expect(find('#overview-finance-status').hidden).toBe(true)
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    '/finance-obligations.php?start=2026-12-20&end=2026-12-22',
    '/finance-obligations.php?start=2026-12-23&end=2026-12-25',
  ])
})
