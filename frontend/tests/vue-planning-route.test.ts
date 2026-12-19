import {afterEach,expect,test,vi} from 'vitest'
import {createApp,h,nextTick,reactive} from 'vue'
import {readFileSync} from 'node:fs'

const iso = (date:Date) => date.toISOString().slice(0,10)
const today = '2026-12-20'
const day = (key:string) => new Date(key+'T12:00:00Z')
const response = (body:unknown) => ({ok:true,json:async()=>body})
const stop: (()=>void)[] = []
afterEach(()=>{
  stop.splice(0).forEach(unmount=>unmount())
  document.body.replaceChildren();vi.restoreAllMocks();vi.unstubAllGlobals();vi.resetModules()
})

function setup(data:Record<string,string>={}) {
  const navigate=vi.fn()
  vi.stubGlobal('appStorage',{
    getItem:(key:string)=>data[key]||null,sync:vi.fn().mockResolvedValue(null),
    async mutateItem(key:string, work:(state:{csrf:string;revision:null})=>Promise<{value:string}>){
      data[key]=(await work({csrf:'test-csrf',revision:null})).value
    },
  })
  vi.stubGlobal('appStorageReady',Promise.resolve())
  vi.stubGlobal('matchMedia',()=>({matches:false}))
  vi.stubGlobal('lifeOsSpa',{navigate})
  vi.stubGlobal('lifeOsI18n',{t:(key:string,vars:Record<string,string>={})=>key.replace(/\{([^}]+)\}/g,(token,id)=>vars[id]??token),number:String,digits:String,lang:()=> 'en',
    date:(date:Date,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('en-GB',options).format(date)})
  vi.stubGlobal('lifeOsDates',{
    clock:()=>({date:today}),day:()=>today,utcDate:day,iso,
    addDays:(date:Date,n:number)=>new Date(+date+n*86400000),
    calendarDay:(date:Date)=>date.getUTCDate(),
    monthStart:(date:Date)=>new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),1,12)),
    shiftMonth:(date:Date,n:number)=>new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+n,1,12)),
    calendar:()=> 'gregory',timezone:()=> 'UTC',wallTime:(date:string,time:string)=>Date.parse(date+'T'+time+':00Z'),
  })
  HTMLDialogElement.prototype.showModal=function(){this.open=true}
  HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new Event('close'))}
  const props=reactive<{active:boolean;params:Record<string,string>}>({active:true,params:{}})
  const root=document.body.appendChild(document.createElement('div'))
  const button=(selector:string)=>root.querySelector<HTMLButtonElement>(selector)!
  return {root,button,props,navigate}
}

test('Vue Calendar renders date and finance events, filters, retains selection and avoids refresh when hidden',async()=>{
  const raw=JSON.stringify({boards:[{id:'board',name:'Fixture board',columns:[{name:'To Do',cards:[{id:'card',title:'A dated task',dueDate:today}]}]}]})
  const {props,root,button,navigate}=setup({kanban_boards_v1:raw})
  const finance={plans:[{}],occurrences:[{id:'payment',title:'Fixture payment',direction:'credit',amount:25,date:today,status:'pending',count:1,index:0}]}
  const request=vi.fn(async(url:string)=>response(url.startsWith('/finance')?{data:finance}:{data:{kanban_boards_v1:raw}}))
  vi.stubGlobal('fetch',request)
  const Calendar=(await import('../src/spa/CalendarRoute.vue')).default
  const app=createApp({render:()=>h(Calendar,props)});app.mount(root);stop.push(()=>app.unmount())
  await vi.waitFor(()=>expect(root.querySelectorAll('.calendar-event')).toHaveLength(2))
  const card=[...root.querySelectorAll<HTMLButtonElement>('.calendar-event')].find(x=>x.textContent?.includes('A dated task'))!
  card.click();expect(navigate).toHaveBeenLastCalledWith('kanban',{board:'board',card:'card'})
  const financeButton=[...root.querySelectorAll<HTMLButtonElement>('.day-task')].find(x=>x.textContent?.includes('Fixture payment'))!
  financeButton.click();expect(navigate).toHaveBeenLastCalledWith('finance',{payment:'payment',due:today})
  const checkbox=root.querySelector<HTMLInputElement>('[data-board-id=board]')!
  checkbox.focus()
  checkbox.click();await nextTick();expect(root.querySelectorAll('.calendar-event')).toHaveLength(1)
  expect(document.activeElement).toBe(checkbox)
  expect(root.querySelector('[data-board-id=board]')).toBe(checkbox)
  button('#allBoardsBtn').click();await nextTick();expect(root.querySelectorAll('.calendar-event')).toHaveLength(2)
  props.active=false;await nextTick()
  const calls=request.mock.calls.length
  window.dispatchEvent(new Event('focus'))
  expect(request).toHaveBeenCalledTimes(calls)
})

test('Vue Growth restores route-owned dimension and retains a review draft across route switches',async()=>{
  const data:Record<string,string>={}
  const {root,button,props,navigate}=setup(data)
  const fetcher=vi.fn(async (_url:string, options?:RequestInit)=>{
    if(options?.method==='PUT') return response({ok:true,revision:'test-revision'})
    return response({logs:{},habits:[]})
  })
  vi.stubGlobal('fetch',fetcher)
  const Growth=(await import('../src/spa/GrowthRoute.vue')).default
  const app=createApp({render:()=>h(Growth,props)});app.mount(root);stop.push(()=>app.unmount())
  await vi.waitFor(()=>expect(button('#reviewBtn')?.disabled).toBe(false))
  expect(button('[data-dimension=spirituality]').getAttribute('aria-pressed')).toBe('true')
  button('[data-dimension=health]').click()
  expect(navigate).toHaveBeenLastCalledWith('growth',{dimension:'health'})
  props.params={dimension:'health'};await nextTick()
  expect(button('[data-dimension=health]').getAttribute('aria-pressed')).toBe('true')
  props.params={};await nextTick()
  expect(button('[data-dimension=spirituality]').getAttribute('aria-pressed')).toBe('true')
  button('#reviewBtn').click()
  await vi.waitFor(()=>expect(root.querySelector<HTMLDialogElement>('#reviewDialog')?.open).toBe(true))
  button('#reviewNext').click();await nextTick()
  const field=root.querySelector<HTMLTextAreaElement>('#review-reflection-spirituality')!
  field.value='Keep my unfinished review';field.dispatchEvent(new Event('input',{bubbles:true}));await nextTick()
  props.active=false;await nextTick()
  expect(root.querySelector<HTMLDialogElement>('#reviewDialog')?.open).toBe(false)
  props.active=true;await nextTick()
  expect(root.querySelector<HTMLDialogElement>('#reviewDialog')?.open).toBe(true)
  expect(field.value).toBe('Keep my unfinished review')
  expect(root.querySelector('#reviewForm')?.hasAttribute('data-lifeos-draft')).toBe(true)
  button('#reviewStepNav [data-review-step="7"]').click();await nextTick()
  root.querySelector('form#reviewForm')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))
  await vi.waitFor(()=>expect(JSON.parse(data.edi_growth_v1).reviews[0].notes.spirituality.reflection).toBe('Keep my unfinished review'))
  expect(JSON.parse(data.edi_growth_v1).reviews[0].id).toMatch(/^[-0-9a-f]{36}$/i)
  expect(fetcher.mock.calls.find(([url])=>url==='/state.php')?.[1]?.headers).toMatchObject({'X-CSRF-Token':'test-csrf'})
})

test('normal Vue routes do not import either old DOM controller',()=>{
  const src=(name:string)=>readFileSync(new URL('../src/spa/'+name+'Route.vue',import.meta.url),'utf8')
  expect(src('Growth')).not.toMatch(/\/growth\/(app|review-stepper)\.js/)
  expect(src('Calendar')).not.toMatch(/\/calendar\/app\.js/)
})
