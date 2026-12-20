/** Loopback-only Chromium smoke and optional screenshots for Overview. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { chromium } = await import(process.env.LIFEOS_PLAYWRIGHT_MODULE || 'playwright-core')
const assetRoot = fileURLToPath(new URL('../../public_html/',import.meta.url))
const shotDir = process.env.LIFEOS_OVERVIEW_SCREENSHOTS
if (shotDir) await mkdir(shotDir,{recursive:true})
const zone = 'Asia/Tehran'
const clock = new Date('2026-10-29T05:42:00Z')
const dayAt = offset => new Intl.DateTimeFormat('sv-SE',{
  timeZone:zone,year:'numeric', month:'2-digit', day:'2-digit',
}).format(new Date(clock.getTime()+offset*86400000))
const roles = { user_id:7, default_timezone:zone, csrf:'local-overview-fixture-token' }
const todoKey = 'edi_todos_v1'
const boardsKey = 'kanban_boards_v1'
const goalsKey = 'edi_goals_v1'
const todo = (id,title,due='',extra={}) => ({
  id,title,due,done:false,listId:'fixture-work',notes:'',priority:'none',
  createdAt:clock.getTime(),updatedAt:clock.getTime(),...extra,
})
const fixtures = {
  [todoKey]:JSON.stringify({
    lists:[{id:'fixture-work',name:'Work',color:'#60a5fa'}],
    tasks:[
      todo('task-spec','Review the storefront',dayAt(0),{priority:'high'}),
      todo('task-release','Write release notes',dayAt(1)),
      todo('task-priority','Finish checkout audit',dayAt(2)),
      todo('task-later','Plan December roadmap',dayAt(3)),
      todo('task-overdue','Send invoice',dayAt(-1)),
      todo('task-inbox','Reply to Mina','',{listId:null}),
      todo('task-unscheduled','Check WooCommerce receipts'),
      todo('task-finished','Already done',dayAt(1),{done:true}),
    ],
  }),
  [boardsKey]:JSON.stringify({activeBoardId:'fixture-board',allProjects:false,boards:[{
    id:'fixture-board',name:'Demo storefront',description:'',labelDefs:[],columns:[
      {id:'fixture-column',name:'In Progress',cards:[
        {id:'fixture-card',title:'Checkout design review',dueDate:dayAt(0),dueTime:'10:00',labelIds:[],checklist:[],completed:false},
        {id:'fixture-qa',title:'Verify storefront on mobile',dueDate:dayAt(1),dueTime:'14:30',labelIds:[],checklist:[],completed:false},
      ]}, {id:'fixture-done',name:'Done',cards:[]},
    ],
  }]}),
  [goalsKey]:JSON.stringify({goals:[{
    id:'fixture-goal',title:'Ship the Laravel dashboard',deadline:dayAt(2),status:'active',
    progressSource:'measure',category:'Work',priority:'medium',createdAt:clock.getTime(),
    specific:'Show the planning overview.',measures:[{metric:'Checks',target:10,current:4,unit:''}],notes:'',tasks:[],
  }]}),
}
const data = {...fixtures}
const revision = value => createHash('sha256').update(value).digest('hex')
const totals = { scheduled:0, committed:0, paid:0, remaining:0, skipped:0, overdue:0, carryOver:0, later:0, openEnded:0 }
const mime = { '.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2' }
const allowedWrites = new Set(['edi_os_theme','edifinance_theme','habittify_theme','edi_kanban_theme','edi_goals_theme','edi_notes_theme'])
let locale = 'en'
const requests = []
const financeRanges = []
const payment = {id:'fixture-payment',title:'Hosting renewal',date:dayAt(1),direction:'debt',status:'pending',amount:120000}
const json = (res, value, status=200) => {
  res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'})
  res.end(JSON.stringify(value))
}

const server = createServer(async (req,res) => {
  try {
    const url = new URL(req.url,'http://127.0.0.1')
    if (url.pathname === '/state.php') {
      if (req.method === 'GET') return json(res,{ ...roles,
        data:{...data,edi_language_v1:locale},revisions:Object.fromEntries(Object.entries(data).map(([key,v])=>[key,revision(v)])),
      })
      const parts = []
      for await (const chunk of req) parts.push(chunk)
      const body = JSON.parse(Buffer.concat(parts).toString())
      // The existing Kanban destination persists active board preferences on
      // any deep link. Here it already opens the active board, so only a
      // semantic no-op is allowed; planner actions must not change records.
      let noOpKanban = false
      if (body.key === boardsKey) {
        try {
          assert.deepEqual(JSON.parse(body.value),JSON.parse(data[boardsKey]))
          noOpKanban = true
        } catch { /* Rejected below. */ }
      }
      requests.push({...body,noOpKanban})
      if ((!allowedWrites.has(body.key) && !noOpKanban) || req.headers['x-csrf-token'] !== roles.csrf) return json(res,{error:'Unplanned fixture write'},403)
      if ((data[body.key] ? revision(data[body.key]) : null) !== body.revision) return json(res,{error:'Stale fixture write'},409)
      data[body.key] = body.value
      return json(res,{ok:true,revision:revision(body.value)})
    }
    if (url.pathname === '/credentials.php') return json(res,{...roles,username:'Edi Fixture',role:'member'})
    if (url.pathname === '/time-logs.php') return json(res,{data:{timezone:zone,categories:[],active:null,entries:[]}})
    if (url.pathname === '/attachments.php') return json(res,{attachments:[]})
    if (url.pathname === '/finance-obligations.php') {
      const start = url.searchParams.get('start'), end = url.searchParams.get('end')
      financeRanges.push([start,end])
      const occurrences = start <= payment.date && payment.date <= end ? [payment] : []
      return json(res,{data:{plans:[],occurrences,history:[],upcoming:[],totals,creditTotals:{...totals},today:dayAt(0),start,end}})
    }
    if (url.pathname === '/habittify/api.php') return json(res,{habits:[],logs:{},categories:[]})
    if (url.pathname === '/mail.php') return json(res,{connected:false,providers:[],imap:{host:'',user:'',hasPassword:false},ai:{provider:'',model:'',baseUrl:'',hasKey:false}})
    const segments = decodeURIComponent(url.pathname).split('/').filter(Boolean)
    if (segments.some(p=>p.startsWith('.') || p.includes('\\'))) return json(res,{error:'Missing fixture asset'},404)
    const file = path.join(assetRoot,...segments,url.pathname.endsWith('/') ? 'index.html' : '')
    const content = await readFile(file)
    res.writeHead(200,{'Content-Type':mime[path.extname(file)] || 'application/octet-stream','Cache-Control':'no-store'})
    res.end(content)
  } catch {
    return json(res,{error:'Missing fixture asset'},404)
  }
})
await new Promise((resolve,reject) => server.once('error',reject).listen(0,'127.0.0.1',resolve))
const base = `http://127.0.0.1:${server.address().port}`
let browser
const widthOverflow = frame => frame.evaluate(() => document.documentElement.scrollWidth-document.documentElement.clientWidth)
const screenshots = async (page,name) => {
  if (shotDir) await page.screenshot({path:path.join(shotDir,name+'.png'),animations:'disabled',fullPage:page.viewportSize().width<600})
}
const waits = {timeout:10000}
const planner = page => page.locator('#overview-planner')
const inbox = page => page.locator('#overview-inbox-list')
const column = (page,index) => page.locator(`#overview-days .plan-day[data-day="${dayAt(index)}"]`)
const refText = page => page.locator('main#dashboard')
const fixturePage = async opts => {
  const page = await browser.newPage(opts)
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === base) return route.continue()
    return route.fulfill({status:200,body:'',contentType:'text/plain'})
  })
  await page.clock.setFixedTime(clock)
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  if (process.env.LIFEOS_BROWSER_DEBUG === '1') page.on('console', m=>console.error('browser:',m.type(),m.text()))
  return {page,errors}
}
const report = msg => console.log(`âœ” ${msg}`)

try {
  browser = await chromium.launch({
    ...(process.env.LIFEOS_CHROMIUM ? {executablePath:process.env.LIFEOS_CHROMIUM} : {}),
    args:['--no-sandbox','--disable-dev-shm-usage','--no-proxy-server'],
  })
  const {page,errors}=await fixturePage({viewport:{width:1440,height:1000}})
  await page.goto(base+'/#dashboard')
  await page.locator('html[data-lifeos-renderer="vue"] #overview-planner').waitFor()
  await column(page,0).getByText('Review the storefront',{exact:true}).waitFor()
  await column(page,0).getByText('Checkout design review',{exact:true}).waitFor()
  await column(page,1).getByText('Write release notes',{exact:true}).waitFor()
  await column(page,2).getByText('Finish checkout audit',{exact:true}).waitFor()
  await column(page,2).getByText('Ship the Laravel dashboard',{exact:true}).waitFor()
  assert.equal(await page.locator('#overview-days .plan-day').count(),3)
  assert.equal(await planner(page).getByText('Already done',{exact:true}).count(),0)
  assert.equal(await planner(page).getByText('Plan December roadmap',{exact:true}).count(),0)
  await inbox(page).getByText('Reply to Mina',{exact:true}).waitFor()
  await page.locator('#overview-overdue-list').getByText('Send invoice',{exact:true}).waitFor()
  assert.equal(await inbox(page).getByText('Check WooCommerce receipts',{exact:true}).count(),0)
  await column(page,1).getByText(/Hosting renewal/).waitFor()
  assert.ok(financeRanges.some(([start,end])=>start===dayAt(0) && end===dayAt(2)))
  assert.equal(await refText(page).getByText(/woday/).count(),0)
  const [sidebarBox, dayBox, inboxBox] = await Promise.all([
    page.locator('.os-nav').boundingBox(), planner(page).boundingBox(),inbox(page).boundingBox(),
  ])
  const schedulePanel = page.locator('.plan-schedule')
  const theme = page.locator('#theme')
  const sidebarFill = await page.locator('.os-nav').evaluate(node => getComputedStyle(node).backgroundColor)
  const panelColor = node => getComputedStyle(node).backgroundColor
  await page.locator('html[data-theme="dark"]').waitFor()
  assert.equal(await schedulePanel.evaluate(panelColor),'rgb(23, 25, 30)')
  assert.equal(await page.locator('.plan-inbox').evaluate(panelColor),'rgb(23, 25, 30)')
  assert.equal(await column(page,0).locator('.plan-current-time').getAttribute('datetime'),'09:12')
  assert.equal(await column(page,1).locator('.plan-current-time').count(),0)
  assert.ok(Number(await column(page,0).locator('.plan-day-load').innerText()) >= 2)
  const styles = await page.evaluate(() => {
    const css = selector => getComputedStyle(document.querySelector(selector))
    return {
      heading: parseFloat(css('.plan-heading h2').fontSize),
      range: parseFloat(css('#overview-range').fontSize),
      task: parseFloat(css('.plan-item strong').fontSize),
      meta: parseFloat(css('.plan-item small').fontSize),
      hourNumbers: css('.plan-hour-rail').fontVariantNumeric,
    }
  })
  assert.ok(styles.heading > styles.range && styles.range > styles.task && styles.task > styles.meta)
  assert.ok(styles.task >= 13 && styles.meta >= 11)
  assert.equal(styles.hourNumbers,'tabular-nums')
  await screenshots(page,'overview-dark-desktop-en')
  await theme.click()
  await page.locator('html[data-theme="light"]').waitFor()
  assert.equal(await schedulePanel.evaluate(panelColor),'rgb(255, 254, 250)')
  assert.equal(await page.locator('.os-nav').evaluate(panelColor),sidebarFill)
  const metricContrast = await page.locator('.dash-metric .metric-label').first().evaluate(label => {
    const probe = document.createElement('span')
    probe.style.color = 'var(--surface)'
    label.append(probe)
    const luminance = rgb => rgb.match(/[\d.]+/g).slice(0,3).map(Number)
      .map(c => c/255 <= 0.04045 ? c/255/12.92 : ((c/255+0.055)/1.055)**2.4)
      .reduce((sum, c, i) => sum + c*[0.2126,0.7152,0.0722][i], 0)
    const lighter = luminance(getComputedStyle(probe).color)
    const darker = luminance(getComputedStyle(label).color)
    probe.remove()
    return (lighter+0.05)/(darker+0.05)
  })
  assert.ok(metricContrast >= 4.5, 'Light dashboard metric labels retain at least 4.5:1 contrast')
  await screenshots(page,'overview-light-desktop-en')
  await theme.click()
  await page.locator('html[data-theme="dark"]').waitFor()
  report('Calendar and Inbox follow the active theme, sidebar remains unchanged, and the workspace-time indicator appears on Today')
  assert.ok(sidebarBox && dayBox && inboxBox && sidebarBox.x < dayBox.x && dayBox.x < inboxBox.x,
    `desktop sidebar, planner, inbox geometry: ${JSON.stringify({sidebarBox,dayBox,inboxBox})}`)
  assert.ok(await widthOverflow(page) <= 1)
  report('Overview is a three-day planning canvas with date-filtered Todo, Kanban, Goals, and a real inbox')

  const search = page.locator('#overview-search')
  await page.keyboard.press('/')
  await page.waitForFunction(()=>document.activeElement?.id==='overview-search',null,waits)
  await search.fill('checkout')
  assert.equal(await column(page,0).getByText('Review the storefront',{exact:true}).count(),0)
  await column(page,0).getByText('Checkout design review',{exact:true}).waitFor()
  await search.fill('')
  await page.locator('#overview-next').click()
  await column(page,3).getByText('Plan December roadmap',{exact:true}).waitFor()
  assert.equal(await page.locator('.plan-current-time').count(),0,'Current-time line belongs only to the visible current day')
  await page.locator('#overview-prev').click()
  await column(page,0).getByText('Review the storefront',{exact:true}).waitFor()
  await page.locator('#overview-next').click()
  await page.locator('#overview-today').click()
  await column(page,0).getByText('Review the storefront',{exact:true}).waitFor()
  assert.ok(requests.every(action=>allowedWrites.has(action.key)),'Overview navigation and search must not write planning records')
  report('Slash focuses search, search filters records, arrows move three days, and Today returns to the workspace date')

  await column(page,0).getByRole('button',{name:'Open Checkout design review'}).press('Enter')
  await page.locator('nav a[href="#kanban"][aria-current="page"]').waitFor()
  const card = page.locator('[data-lifeos-native-route="kanban"]')
  await card.locator('#cardModal[open]').waitFor()
  assert.equal(await card.locator('#cardTitle').inputValue(),'Checkout design review')
  await page.keyboard.press('Escape')
  await page.locator('nav a[href="#dashboard"]').click()
  await inbox(page).getByText('Reply to Mina',{exact:true}).click()
  await page.locator('nav a[href="#todo"][aria-current="page"]').waitFor()
  const todoRoute = page.locator('.lifeos-spa-todo')
  await todoRoute.locator('#taskDetail').waitFor()
  assert.equal(await todoRoute.locator('#detailTitle').inputValue(),'Reply to Mina')
  await page.keyboard.press('Escape')
  await page.locator('nav a[href="#dashboard"]').click()
  await column(page,2).getByText('Ship the Laravel dashboard',{exact:true}).click()
  await page.locator('nav a[href="#goals"][aria-current="page"]').waitFor()
  const goal = page.locator('.lifeos-spa-goals')
  await goal.locator('#detailModal[open]').waitFor()
  assert.equal(await goal.locator('#detailTitle').textContent(),'Ship the Laravel dashboard')
  await page.keyboard.press('Escape')
  report('Planning cards and Inbox navigate to the exact original Todo, Kanban card, and Goal')
  assert.deepEqual(errors,[],'desktop uncaught browser errors')
  await page.close()

  const mobile = await fixturePage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
  await mobile.page.goto(base+'/#dashboard')
  await column(mobile.page,0).getByText('Review the storefront',{exact:true}).waitFor()
  await inbox(mobile.page).getByText('Reply to Mina',{exact:true}).waitFor()
  assert.ok(await widthOverflow(mobile.page)<=1,'390px English viewport overflow')
  await screenshots(mobile.page,'overview-mobile-en')
  assert.deepEqual(mobile.errors,[],'mobile uncaught browser errors')
  await mobile.page.close()

  locale='fa'
  const rtl = await fixturePage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
  await rtl.page.goto(base+'/#dashboard')
  await rtl.page.locator('html[lang="fa"][dir="rtl"] #overview-planner').waitFor()
  await column(rtl.page,0).getByText('Review the storefront',{exact:true}).waitFor()
  assert.ok(await widthOverflow(rtl.page)<=1,'390px Persian viewport overflow')
  await inbox(rtl.page).getByText('Reply to Mina',{exact:true}).waitFor()
  const persianType = await rtl.page.evaluate(async () => {
    const title = document.querySelector('.plan-heading h2')
    const css = getComputedStyle(title)
    const faces = await document.fonts.load('650 16px "Overview Vazirmatn"', 'Ø¨Ø±Ù†Ø§Ù…Ù‡')
    return {
      font:css.fontFamily, spacing:css.letterSpacing, loaded:faces.some(face=>face.status==='loaded'),
      sidebarFont:getComputedStyle(document.querySelector('.os-nav')).fontFamily,
    }
  })
  assert.match(persianType.font,/^"Overview Vazirmatn"/)
  assert.ok(persianType.loaded,'Bundled Vazirmatn must load even with external resources blocked')
  assert.equal(persianType.spacing,'normal')
  assert.doesNotMatch(persianType.sidebarFont,/Overview Vazirmatn/)
  await screenshots(rtl.page,'overview-mobile-fa')
  assert.deepEqual(rtl.errors,[],'Persian mobile uncaught browser errors')
  await rtl.page.setViewportSize({width:320,height:740})
  assert.ok(await widthOverflow(rtl.page)<=1,'320px Persian viewport overflow')
  await rtl.page.close()
  report('English and Persian RTL Overview stay within a 390px mobile viewport with real records')

  for (const [key,fixture] of Object.entries(fixtures)) {
    assert.deepEqual(JSON.parse(data[key]),JSON.parse(fixture),`fixture planning records changed: ${key}`)
  }
  assert.ok(requests.every(action=>allowedWrites.has(action.key) || action.noOpKanban),'unexpected planning record write')
  console.log('LifeOS Overview browser regression passed.')
} finally {
  await browser?.close()
  await new Promise(resolve=>server.close(resolve))
}
