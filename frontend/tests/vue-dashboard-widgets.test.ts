import {afterEach,expect,test,vi} from 'vitest'
import {createApp,h,nextTick,ref} from 'vue'
import {extractForecast,extractMarine} from '../src/spa/dashboard-weather-model'
import {mailboxLink,summaryBlocks} from '../src/spa/dashboard-mail-model'

const forecast={
  location:'Qeshm',weather:{current:{temperature_2m:23,is_day:1,weather_code:1,apparent_temperature:22,time:'2026-12-20T15:03'},daily:{
    time:Array.from({length:8},(_,i)=>'2026-12-'+(20+i)),
    weather_code:[0,1,2,3,45,50,71,95],temperature_2m_max:[20,25,25,25,25,25,25,25],temperature_2m_min:[15,15,15,15,15,15,15,15],
  }},
  marine:{current:{time:'2026-12-20T15:00',sea_level_height_msl:0.37},hourly:{time:['2026-12-20T15:00','2026-12-20T16:00','2026-12-20T17:00'],sea_level_height_msl:[.37,.49,.24]}},
}
const undo:(()=>void)[]=[]
afterEach(()=>{
  undo.splice(0).reverse().forEach(fn=>fn());vi.unstubAllGlobals();document.body.replaceChildren()
  document.documentElement.classList.remove('weather-modal-open')
})
const format=(key:string, values:Record<string,string|number>={})=>key.replace(/\{([^}]+)\}/g,(raw,name)=>String(values[name]??raw))
function setup(){
  const root=document.body.appendChild(document.createElement('div'))
  vi.stubGlobal('lifeOsI18n',{t:format,number:String,digits:String,locale:()=> 'en-GB',date:(d:Date,o:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('en-GB',o).format(d)})
  vi.stubGlobal('appStorage',{csrfToken:async()=> 'fixture-csrf'})
  vi.stubGlobal('appStorageReady',Promise.resolve())
  function mount(component:Parameters<typeof h>[0]){
    const active=ref(true)
    const app=createApp({render:()=>h(component,{active:active.value})})
    app.mount(root);undo.push(()=>app.unmount())
    return active
  }
  return {root,mount}
}
const response=(data:unknown)=>({ok:true,json:async()=>data})
test('weather separately validates next seven days and the modeled tide',()=>{
  expect(extractForecast(forecast)?.days).toHaveLength(7)
  expect(extractForecast({weather:{current:forecast.weather.current}})).toBeNull()
  expect(extractMarine(forecast)).toEqual({phase:'Rising tide',height:'+0.37',turn:{type:'high',time:'16:00',sameDay:true}})
  expect(extractMarine({weather:forecast.weather})).toBeNull()
})
test('Vue weather works in a native dialog and scopes its illustrated gradients', {timeout:15000}, async()=>{
  const {root,mount}=setup()
  const show=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal')
  const close=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close')
  Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,writable:true,value:function(this:HTMLDialogElement){this.open=true}})
  Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,writable:true,value:function(this:HTMLDialogElement){this.open=false;this.dispatchEvent(new Event('close'))}})
  undo.push(()=>{
    for(const [key,descriptor] of [['showModal',show],['close',close]] as const){
      if(descriptor)Object.defineProperty(HTMLDialogElement.prototype,key,descriptor);else Reflect.deleteProperty(HTMLDialogElement.prototype,key)
    }
  })
  const fetcher=vi.fn(async()=>response(forecast))
  vi.stubGlobal('fetch',fetcher)
  const Weather=(await import('../src/spa/DashboardWeather.vue')).default
  const active=mount(Weather)
  await vi.waitFor(()=>expect(root.querySelector('#weather-peek-location')?.textContent).toBe('Qeshm'))
  expect(root.querySelector('#weather-peek-temperature')?.textContent).toBe('23°C')
  const button=root.querySelector<HTMLButtonElement>('#weather-open')!
  const dialog=root.querySelector<HTMLDialogElement>('#weather-dialog')!
  button.click();await nextTick()
  expect(dialog.open).toBe(true)
  expect(document.documentElement.classList.contains('weather-modal-open')).toBe(true)
  expect(root.querySelectorAll('.kish-forecast-day')).toHaveLength(7)
  const ids=[...root.querySelectorAll('.weather-illustration [id]')].map(el=>el.id)
  expect(ids.length).toBeGreaterThan(15)
  expect(new Set(ids).size).toBe(ids.length)
  expect(root.querySelector('#kish-tide-detail')?.textContent).toContain('Next high 16:00')
  active.value=false;await nextTick()
  expect(dialog.open).toBe(false)
  expect(document.documentElement.classList.contains('weather-modal-open')).toBe(false)
  expect(fetcher).toHaveBeenCalledTimes(1)
})
test('mail summary grammar remains plain text and link selection requires HTTPS',()=>{
  expect(summaryBlocks('Intro\n\n## Next\n- **One**\n* Two')).toEqual([{kind:'lead',text:'Intro'},{kind:'heading',text:'Next'},{kind:'list',items:['One','Two']}])
  expect(mailboxLink('file:///example')).toBeUndefined()
  expect(mailboxLink('https://mail.google.com/mail/')).toBe('https://mail.google.com/mail/')
})
test('Vue mail renders quiet read-only inbox and digest controls without treating mail as markup',{timeout:15000},async()=>{
  const {root,mount}=setup()
  const text='<b>Literal subject</b>'
  const fetcher=vi.fn(async (url:string,opts:RequestInit)=>{
    if(url.endsWith('view=settings'))return response({data:{connected:true}})
    if(url.includes('view=inbox'))return response({data:{messages:[{id:'a',fromName:'Sender',fromEmail:'fixture@example.com',subject:text,snippet:'Body',unread:true,receivedAt:100,link:'file:///example'}]}})
    if(url.includes('view=digest')||opts.method==='POST')return response({data:{aiReady:true,digest:{summary:'## Heading\n- <b>Literal digest</b>',count:1,total:1,model:'fixture',createdAt:100}}})
    throw Error('Unexpected mailbox request')
  })
  vi.stubGlobal('fetch',fetcher)
  const Mail=(await import('../src/spa/DashboardMail.vue')).default
  mount(Mail)
  await vi.waitFor(()=>expect(root.querySelector('.mail-subject')?.textContent).toBe(text))
  expect(root.querySelector('.mail-item')?.tagName).toBe('DIV')
  expect(root.querySelector('#mailInbox b')).toBeNull()
  expect(root.querySelector('#mailUnread')?.textContent).toBe('1 unread')
  expect(root.querySelector('.mail-summary-list li')?.textContent).toBe('<b>Literal digest</b>')
  expect(root.querySelector('#mailSummary b')).toBeNull()
  expect(fetcher.mock.calls.every(([,opts])=>opts.method==='GET')).toBe(true)
  root.querySelector<HTMLButtonElement>('[data-mail-refresh=inbox]')!.click()
  await vi.waitFor(()=>expect(fetcher.mock.calls.some(([url])=>url==='/mail.php?view=inbox&refresh=1')).toBe(true))
  root.querySelector<HTMLButtonElement>('[data-mail-refresh=summary]')!.click()
  await vi.waitFor(()=>expect(fetcher.mock.calls.find(([,opts])=>opts.method==='POST')?.[1]).toMatchObject({
    headers:{'X-CSRF-Token':'fixture-csrf'},body:JSON.stringify({action:'digest'}),
  }))
})
