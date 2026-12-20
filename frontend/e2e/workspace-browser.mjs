/**
 * Exercise the shipped HTML/JS/Vue in a real browser, with isolated in-memory
 * HTTP fixtures. No project accounts, database, external APIs, or production
 * URLs are used. See README.md for the signed-in Laravel contract complement.
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { chromium } = await import(process.env.LIFEOS_PLAYWRIGHT_MODULE || 'playwright-core')
const assetRoot = process.env.LIFEOS_BROWSER_ASSET_ROOT || fileURLToPath(new URL('../../public_html/', import.meta.url))
const baseline = process.env.LIFEOS_BROWSER_BASELINE === '1'
const spaOnly = process.env.LIFEOS_TEST_SPA_ONLY === '1'
const homeQuery = baseline ? '?ui-chat=vue' : ''
const fixtureCsrf = 'local-browser-test-csrf-token'
const revision = value => createHash('sha256').update(value).digest('hex')
const day = new Intl.DateTimeFormat('sv-SE',{year:'numeric', month:'2-digit', day:'2-digit',timeZone:'Asia/Tehran'}).format(new Date())
const state = new Map([['kanban_boards_v1', JSON.stringify({
  activeBoardId:'fixture-board',
  allProjects:false,
  boards:[{id:'fixture-board',name:'Browser fixture project',description:'',labelDefs:[],columns:[
    {id:'fixture-column',name:'To Do',cards:[{id:'fixture-card',title:'Calendar fixture card',dueDate:day,dueTime:'',labelIds:[],checklist:[],completed:false}]},
    {id:'fixture-done',name:'Done',cards:[]},
  ]}],
})]])
const persian = new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric', month:'numeric',timeZone:'Asia/Tehran'})
const monthPart = Object.fromEntries(persian.formatToParts(new Date()).map(x=>[x.type,Number(x.value)]))
state.set('daramd_periods_v1',JSON.stringify({Current:{
  calendarPeriod:{calendar:'persian',year:monthPart.year,month:monthPart.month},
  categories:[{id:'fruits',label:'Fruit',target:1000}],
  incomes:[{id:'fixture-income',name:'Fixture salary',amount:1500,dateISO:day}],
  expenses:[{id:'fixture-expense',categoryId:'fruits',desc:'Fixture fruit',amount:200,dateISO:day}],
}}))
const requests = []
const failures = []
let active = null
let entries = []
let proposal = null
let proposalBaseline = null
let language = 'en'
let blockBundle = false
let habitDone = false

const mime = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.mjs':'text/javascript', '.json':'application/json',
  '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.ico':'image/x-icon',
  '.webp':'image/webp', '.woff2':'font/woff2', '.mp3':'audio/mpeg', '.ogg':'audio/ogg', '.wav':'audio/wav',
}
const json = (res, value, status = 200) => {
  res.writeHead(status, {'Content-Type':'application/json', 'Cache-Control':'no-store'})
  res.end(JSON.stringify(value))
}
const workspace = () => ({
  user_id: 7, default_timezone:'Asia/Tehran', csrf:fixtureCsrf,
  data: {...Object.fromEntries(state), edi_language_v1:state.get('edi_language_v1') ?? language},
  revisions: Object.fromEntries([...state].map(([key, val]) => [key, revision(val)])),
})
const timeLog = () => ({ timezone:'Asia/Tehran', categories:[{id:'work',label:'Work'}], active, entries })
const historicalPeriod = 'Payment fixture archive'
const paidFixture = {
  id:'fixture-paid-payment', planId:'fixture-linked-plan', direction:'debt',
  date:day, type:'once', title:'Paid fixture obligation', payee:'Fixture payee',
  amount:90, status:'paid', decision:{status:'paid',paymentDate:day,period:historicalPeriod,expenseId:'archived-payment-expense'},
}
let linkedPaymentFixture = false
const moneyTotals = () => ({ scheduled:0, committed:0, paid:0, remaining:0, skipped:0, overdue:0, carryOver:0, later:0, openEnded:0 })

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1')
    const name = url.pathname
    const get = req.method === 'GET' || req.method === 'HEAD'
    if (name.includes('.php')) {
      let body = {}
      if (!get) {
        const parts = []
        for await (const part of req) parts.push(part)
        body = JSON.parse(Buffer.concat(parts).toString() || '{}')
        assert.equal(req.headers['x-csrf-token'], fixtureCsrf, `missing CSRF on ${name}`)
      }
      requests.push({name, method:req.method, body})
      if (name === '/state.php') {
        if (get) return json(res, workspace())
        const previous = state.get(body.key)
        if ((typeof previous === 'string' ? revision(previous) : null) !== body.revision) {
          return json(res,{error:'Revision mismatch'},409)
        }
        assert.equal(typeof body.value, 'string')
        state.set(body.key, body.value)
        return json(res,{ok:true,revision:revision(body.value)})
      }
      if (name === '/credentials.php') return json(res,{ csrf:fixtureCsrf, user_id:7, username:'browser-fixture', role:'admin' })
      if (name === '/users.php') return json(res,{ csrf:fixtureCsrf, current_user_id:7, users:[{ id:7, username:'browser-fixture',role:'admin',active:true }] })
      if (name === '/attachments.php') return json(res,{attachments:[]})
      if (name === '/mail.php') return json(res,{ connected:false, providers:[], imap:{host:'',user:'',hasPassword:false}, ai:{provider:'',model:'',baseUrl:'',hasKey:false} })
      if (name === '/finance-obligations.php') return json(res,{data:{
        start:url.searchParams.get('start'),end:url.searchParams.get('end'),today:new Date().toISOString().slice(0,10),
        totals:moneyTotals(),creditTotals:moneyTotals(),plans:[],occurrences:linkedPaymentFixture?[paidFixture]:[],upcoming:[],history:[],
      }})
      if (name === '/habittify/api.php') {
        const key = url.searchParams.get('route')
        if (key === 'habits') return json(res,{habits:[{id:17,name:'Browser fixture habit',category:'',created_at:day}]})
        if (key === 'logs') return json(res,{logs:habitDone ? {[day]:[17]} : {}})
        if (key === 'logs/toggle') {
          assert.deepEqual(body,{habit_id:17,date:day,done:!habitDone})
          habitDone = body.done
          return json(res,{done:habitDone})
        }
        if (key === 'categories') return json(res,{categories:[]})
      }
      if (name === '/time-logs.php') return json(res,{data:timeLog()})
      if (name === '/time-logs.php/start') {
        assert.equal(active, null)
        active = {id:'fixture-timer-1',title:body.title ?? '',category:body.category ?? '',started_at:new Date().toISOString(),ended_at:null}
        return json(res,{data:timeLog()})
      }
      if (name === '/time-logs.php/stop') {
        assert.equal(body.id,active.id)
        entries = [{...active,ended_at:new Date().toISOString()},...entries]
        active = null
        return json(res,{data:timeLog()})
      }
      if (name === '/assistant-chat.php/message') {
        assert.match(body.message,/add (a )?task/i)
        proposal = {id:'fixture-proposal',label:'Add Chat fixture task',key:'edi_todos_v1'}
        proposalBaseline = state.has(proposal.key) ? revision(state.get(proposal.key)) : null
        return json(res,{reply:'Confirm to add this task.',proposal})
      }
      if (name === '/assistant-chat.php/apply') {
        assert.equal(body.id,proposal.id)
        const key = proposal.key
        const current = state.get(key)
        const currentRevision = current ? revision(current) : null
        // Model the server's one-use proposal and both optimistic-lock checks.
        proposal = null
        if (body.revision !== proposalBaseline || currentRevision !== proposalBaseline) {
          return json(res,{error:'The workspace changed. Ask again.'},409)
        }
        const todo = current ? JSON.parse(current) : {lists:[],tasks:[]}
        todo.tasks.push({id:'chat-fixture-task',title:'Chat fixture task',done:false,priority:'none',subtasks:[],createdAt:new Date().toISOString()})
        const value = JSON.stringify(todo)
        state.set(key,value)
        proposal = null
        return json(res,{reply:'Task added.',changed:{key,value,revision:revision(value)}})
      }
      if (name === '/assistant-chat.php/cancel') {
        assert.equal(body.id,proposal.id)
        proposal = null
        return json(res,{reply:'Change cancelled.'})
      }
      return json(res,{error:'Unexpected fixture request'},404)
    }
    const parts = decodeURIComponent(name).split('/').filter(Boolean)
    if (parts.some(part => part.startsWith('.') || part.includes('\\'))) return json(res,{error:'Not found'},404)
    if (blockBundle && name.startsWith('/assets/vue/')) return json(res,{error:'Missing asset fixture'},404)
    let filename = path.resolve(assetRoot,...parts)
    if (name.endsWith('/')) filename = path.join(filename,'index.html')
    const body = await readFile(filename)
    res.writeHead(200,{'Content-Type':mime[path.extname(filename)] || 'application/octet-stream','Cache-Control':'no-store'})
    res.end(body)
  } catch (error) {
    if (['ENOENT','EISDIR'].includes(error.code)) return json(res,{error:'Not found'},404)
    failures.push(error)
    return json(res,{error:error.message},500)
  }
})
await new Promise((resolve,reject) => server.once('error',reject).listen(0,'127.0.0.1',resolve))
const base = `http://127.0.0.1:${server.address().port}`
const browser = await chromium.launch({
  ...(process.env.LIFEOS_CHROMIUM ? {executablePath:process.env.LIFEOS_CHROMIUM} : {}),
  args:['--no-sandbox','--disable-dev-shm-usage','--no-proxy-server'],
})
const routes = {
  growth:'#dimensions', finance:'#metricBalance', habittify:'#todayHeading', todo:'#quickTitle',
  kanban:'#boardTabs', calendar:'#monthGrid', goals:'#newGoalBtn', notes:'#newNoteBtn',
  notepad:'#notepadInput', settings:'#accountName',
}
const wait = (f, arg, host) => host.waitForFunction(f,arg,{timeout:10000})
const report = msg => console.log(`✔ ${msg}`)

async function fixturePage(opts = {}) {
  const context = await browser.newContext(opts)
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === base) return route.continue()
    if (url.hostname === 'cdn.jsdelivr.net' && /^\/npm\/chart\.js(?:@[^/]+)?(?:\/|$)/.test(url.pathname)) {
      return route.fulfill({ contentType:'text/javascript',body:'window.Chart=class { constructor() {} destroy() {} update() {} resize() {} };' })
    }
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname === '/npm/xlsx@0.18.5/dist/xlsx.full.min.js') {
      return route.fulfill({ contentType:'text/javascript',body:'window.XLSX={};' })
    }
    // External weather/fonts/plugins are intentionally not exercised live.
    return route.fulfill({status:200,body:'',contentType:'.css' === path.extname(url.pathname) ? 'text/css' : 'text/plain'})
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  if (process.env.LIFEOS_BROWSER_DEBUG === '1') {
    page.on('console', message => console.error(`browser ${message.type()}: ${message.text()}`))
    page.on('pageerror', error => console.error(error))
  }
  page.setDefaultTimeout(10000)
  return {context,page,errors}
}
const assertNoErrors = (list, label) => assert.deepEqual(list,[],label)
const appReady = async frame => frame.evaluate(async () => { await window.appStorageReady })

try {
  if (!spaOnly) {
  const {context,page,errors} = await fixturePage({viewport:{width:1366,height:900}})
  await page.goto(base+'/'+homeQuery+'#dashboard')
  await page.locator('#dashboard .dash-score').waitFor()
  if (!baseline) await page.locator('html[data-lifeos-renderer="vue"] [data-lifeos-vue-view]').waitFor({state:'attached'})
  await page.locator('a[href="#dashboard"][aria-current="page"]').waitFor()
  await page.locator('[data-lifeos-chat="vue"] .ac-launch').waitFor()
  assert.equal(await page.locator('.ac-launch').count(),1)

  // Validate both lazy shell routes and directly-addressable documents.
  for (const [id, selector] of Object.entries(routes)) {
    await page.locator(`nav a[href="#${id}"]`).click()
    await page.locator(`iframe#${id}:not([hidden])`).waitFor()
    await page.locator(`nav a[href="#${id}"][aria-current="page"]`).waitFor()
    const frame = page.frameLocator(`iframe#${id}`)
    await frame.locator(selector).waitFor()
    const child = await page.locator(`iframe#${id}`).elementHandle()
    const doc = await child.contentFrame()
    await appReady(doc)
    if (!baseline) await frame.locator('html[data-lifeos-renderer="vue"] [data-lifeos-vue-view]').waitFor({state:'attached'})
    if (id === 'settings') await wait(() => document.getElementById('accountName').textContent === 'browser-fixture',null,doc)
  }
  report('All ten lazy workspace routes mount and preserve navigation state')
  const direct = await context.newPage()
  const directErrors = []
  direct.on('pageerror',error => directErrors.push(error.message))
  for (const [id, selector] of Object.entries(routes)) {
    await direct.goto(`${base}/${id}/index.html`)
    await direct.locator(selector).waitFor({timeout:10000})
    await appReady(direct)
    if (!baseline) await direct.locator('html[data-lifeos-renderer="vue"] [data-lifeos-vue-view]').waitFor({state:'attached'})
  }
  assertNoErrors(directErrors,'direct routes')
  await direct.close()
  report('All ten direct documents initialize without uncaught errors')

  await page.locator('nav a[href="#calendar"]').click()
  const calendar = page.frameLocator('#calendar')
  await calendar.locator('#dayTasks').getByRole('button',{name:/Calendar fixture card/}).click()
  await page.locator('nav a[href="#kanban"][aria-current="page"]').waitFor()
  const card = page.frameLocator('#kanban')
  await card.locator('#cardModal[open]').waitFor()
  assert.equal(await card.locator('#cardTitle').inputValue(),'Calendar fixture card')
  await card.locator('#closeCardModal').click()
  report('Calendar opens the exact persisted Kanban card inside the shell')
  await page.locator('nav a[href="#habittify"]').click()
  const habit = page.frameLocator('#habittify').locator('button[data-toggle-today="17"]')
  await habit.click()
  await page.frameLocator('#habittify').locator('button[data-toggle-today="17"][aria-pressed="true"]').waitFor()
  assert.equal(habitDone,true)
  report('Habittify keeps the visible completion state and existing event payload')

  await page.locator('nav a[href="#finance"]').click()
  const finance = page.frameLocator('#finance')
  const financeDoc = await (await page.locator('#finance').elementHandle()).contentFrame()
  await finance.locator('#txBody').getByText('Fixture fruit',{exact:true}).waitFor()
  await wait(() => document.getElementById('metricBalance').textContent === '1,300',null,financeDoc)
  const addExpense = finance.getByRole('button',{name:'Add expense',exact:true})
  await addExpense.click()
  const expense = finance.locator('#modalOverlay')
  await expense.waitFor()
  await wait(() => document.activeElement?.id === 'expenseAmount',null,financeDoc)
  await expense.locator('#expenseAmount').fill('170')
  await expense.locator('#expenseDesc').fill('Browser fixture expense')
  const pick = expense.locator('#expenseCategory-trigger')
  await pick.click()
  const search = expense.getByRole('combobox',{name:'Search categories…'})
  await search.fill('fruit')
  await search.press('ArrowDown')
  await search.press('Enter')
  assert.equal(await expense.locator('#expenseCategory').inputValue(),'fruits')
  await wait(() => document.activeElement?.id === 'expenseCategory-trigger',null,financeDoc)
  await expense.getByRole('button',{name:'Add expense',exact:true}).click()
  await expense.waitFor({state:'hidden'})
  await finance.locator('#txBody').getByText('Browser fixture expense',{exact:true}).waitFor()
  await wait(() => document.getElementById('metricBalance').textContent === '1,130',null,financeDoc)
  await financeDoc.evaluate(() => window.appStorage.flush())
  assert.ok(JSON.parse(state.get('daramd_periods_v1')).Current.expenses.some(x=>x.desc==='Browser fixture expense'&&x.amount===170))
  await addExpense.click()
  await expense.getByRole('button',{name:'Cancel',exact:true}).click()
  await expense.waitFor({state:'hidden'})
  report('Finance static Add button, modal focus, keyboard category selection, totals and expense persistence work')

  await page.locator('nav a[href="#settings"]').click()
  const settings = page.frameLocator('#settings')
  await settings.locator('#addUser').click()
  const accountModal = settings.locator('#userDialog[open]')
  await accountModal.locator('#userUsername').waitFor()
  await page.keyboard.press('Escape')
  await accountModal.waitFor({state:'hidden'})
  report('Settings account dialog opens and dismisses by keyboard without creating an account')


  await page.locator('nav a[href="#focus"]').click()
  const focus = page.locator('#focus')
  await focus.locator('#start').click()
  await wait(() => document.getElementById('start').textContent === 'Pause', null, page)
  await focus.locator('#start').click()
  await wait(() => document.getElementById('start').textContent === 'Start focus', null, page)
  const log = page.locator('dialog.log-dialog')
  await page.locator('.log-nav').click()
  await log.waitFor()
  await log.getByRole('button',{name:'Start logging',exact:true}).click()
  await log.getByRole('button',{name:'Stop',exact:true}).click()
  await log.getByRole('button',{name:'Start logging',exact:true}).waitFor()
  assert.equal(entries.length,1)
  await log.locator('.log-rows li').getByText('Untitled activity',{exact:true}).waitFor()
  assert.equal(await log.locator('.log-rows li').count(),1)
  await log.getByRole('button',{name:'Close',exact:true}).click()
  report('Focus and time log keep their controls and CSRF-checked start/stop mutations')

  await page.locator('nav a[href="#goals"]').click()
  const goal = page.frameLocator('#goals')
  await goal.locator('#newGoalBtn').click()
  await goal.locator('#gTitle').waitFor()
  await goal.locator('#gTitle').fill('Regression fixture goal')
  await goal.locator('#closeWizard').click()
  await goal.locator('#gTitle').waitFor({state:'hidden'})

  await page.locator('nav a[href="#todo"]').click()
  const todo = page.frameLocator('#todo')
  await todo.locator('#quickTitle').fill('Browser fixture task')
  await todo.locator('#quickTitle').press('Enter')
  await todo.getByText('Browser fixture task',{exact:true}).first().waitFor()
  await (await (await page.locator('#todo').elementHandle()).contentFrame()).evaluate(() => window.appStorage.flush())
  assert.ok(JSON.parse(state.get('edi_todos_v1')).tasks.some(x => x.title === 'Browser fixture task'))
  report('Goals wizard and Todo keyboard creation work against the existing storage contract')

  const launcher = page.locator('.ac-launch')
  const chat = page.locator('#workspace-assistant')
  await launcher.click()
  await chat.locator('.ac-input').fill('add task Chat fixture task')
  await chat.locator('.ac-send').click()
  await chat.getByRole('button',{name:'Confirm change'}).waitFor()
  assert.equal(requests.filter(r=>r.name==='/assistant-chat.php/apply').length,0)
  // The retired pilot did not synchronize an iframe's newly committed revision
  // before requesting a confirmation. Exercise that edge on the migrated build.
  if (baseline) await page.evaluate(() => window.appStorage.sync())
  await chat.getByRole('button',{name:'Confirm change'}).click()
  try { await chat.getByText('Task added.',{exact:true}).waitFor() }
  catch (error) {
    throw new Error(`Chat failed with ${await chat.locator('.ac-transcript').innerText()}; ${failures.map(x=>x.message).join('; ')}`,{cause:error})
  }
  assert.equal(requests.filter(r=>r.name==='/assistant-chat.php/apply').length,1)
  assert.ok(JSON.parse(state.get('edi_todos_v1')).tasks.some(x => x.title === 'Chat fixture task'))
  await page.keyboard.press('Escape')
  await chat.waitFor({state:'hidden'})
  await wait(() => document.activeElement?.classList.contains('ac-launch'),null,page)
  if (!baseline) {
    await launcher.click()
    await chat.locator('.ac-input').fill('add task Stale browser task')
    await chat.locator('.ac-send').click()
    await chat.getByRole('button',{name:'Confirm change'}).waitFor()
    const newer = JSON.parse(state.get('edi_todos_v1'))
    newer.sort = 'created'
    const preserved = JSON.stringify(newer)
    state.set('edi_todos_v1',preserved)
    await chat.getByRole('button',{name:'Confirm change'}).click()
    await chat.getByText('The workspace changed. Ask again.',{exact:true}).waitFor()
    assert.equal(state.get('edi_todos_v1'),preserved)
    assert.equal(requests.filter(r=>r.name==='/assistant-chat.php/apply').length,2)
    await page.keyboard.press('Escape')
    await chat.waitFor({state:'hidden'})
  }
  assertNoErrors(errors,'workspace interactions')
  await context.close()
  report('Vue chat confirms exactly once with the current Todo revision and restores focus on Escape')

  const small = await fixturePage({viewport:{width:390,height:844}, isMobile:true, hasTouch:true})
  language = 'fa'
  await small.page.goto(base+'/'+homeQuery+'#dashboard')
  await wait(() => document.documentElement.lang === 'fa' && document.documentElement.dir === 'rtl',null,small.page)
  await small.page.locator('.mobile-menu-toggle').click()
  const nav = small.page.locator('#mobile-navigation')
  await nav.waitFor()
  await nav.locator('a[href="#todo"]').click()
  await nav.waitFor({state:'hidden'})
  const rtl = small.page.frameLocator('#todo')
  await rtl.locator('html[lang="fa"][dir="rtl"]').waitFor()
  await rtl.locator('#quickTitle[placeholder="یک کار بنویسید… برای ذخیره اینتر بزنید"]').waitFor()
  const smallChat = small.page.locator('#workspace-assistant')
  await small.page.locator('.ac-launch').click()
  await smallChat.waitFor()
  const box = await smallChat.boundingBox()
  assert.ok(box && box.x >= -1 && box.x+box.width <= 391,`RTL dialog clipped: ${JSON.stringify(box)}`)
  assertNoErrors(small.errors,'RTL workspace')
  await small.context.close()
  report('Persian RTL, mobile navigation, and chat fit at 390px')

  language = 'en'
  if (!baseline) {
    const legacy = await fixturePage({viewport:{width:1366,height:900}})
    await legacy.page.goto(base+'/?ui=legacy#todo')
    await legacy.page.locator('.ac-launch').waitFor()
    assert.equal(await legacy.page.locator('[data-lifeos-chat="vue"]').count(),0)
    assert.equal(await legacy.page.locator('html[data-lifeos-renderer="vue"]').count(),0)
    const legacyFrame = legacy.page.frameLocator('#todo')
    await legacyFrame.locator('#quickTitle').waitFor()
    assert.equal(await legacyFrame.locator('html[data-lifeos-renderer="vue"]').count(),0)
    await legacy.page.goto(base+'/todo/index.html?ui=legacy')
    await legacy.page.locator('#quickTitle').waitFor()
    assert.equal(await legacy.page.locator('html[data-lifeos-renderer="vue"]').count(),0)
    assertNoErrors(legacy.errors,'legacy opt out')
    await legacy.context.close()
    report('Explicit legacy opt out reaches the workspace shell, child frame and direct route')
  }
  } // framed baseline
  if (!baseline && process.env.LIFEOS_TEST_SPA !== '0') {
    const periods = JSON.parse(state.get('daramd_periods_v1'))
    periods[historicalPeriod] = {
      categories:[{id:'fruits',label:'Fruit',target:1000}], incomes:[],
      expenses:[{id:'archived-payment-expense',categoryId:'fruits',desc:'Archived linked fixture',amount:90,dateISO:day}],
    }
    state.set('daramd_periods_v1',JSON.stringify(periods))
    state.set('daramd_active_period_v1','Current')
    linkedPaymentFixture = true
    const pilot = await fixturePage({viewport:{width:1366,height:900}})
    const p = pilot.page
    const requestedLegacyUI = []
    p.on('request', request => {
      const url = new URL(request.url())
      if (url.origin === new URL(base).origin &&
          (/^\/assets\/(?:os|dashboard|due-alerts|mobile-nav|focus-audio|weather|mail-card|growth-overview)\.js$/.test(url.pathname) ||
           /^\/assets\/(?:overview-planner|time-log|assistant-chat)\.mjs$/.test(url.pathname) ||
           /^\/(?:growth|finance|habittify|todo|kanban|calendar|goals|notes|notepad|settings)\/.*(?:app|controller)\.[mj]s$/.test(url.pathname))) requestedLegacyUI.push(url.pathname)
    })
    const nav = id => p.locator(`.os-nav nav a[href="#${id}"]`)
    const selected = id => p.locator(`html[data-workspace-page="${id}"]`)
    const native = id => p.locator(`[data-lifeos-native-route="${id}"]`)
    await p.goto(base+'/?shell=spa#focus')
    await p.locator('html[data-lifeos-shell="spa"] #start').waitFor()
    assert.equal(new URL(p.url()).hash,'#/focus')
    await p.locator('#start').click()
    await p.locator('#start').getByText('Pause',{exact:true}).waitFor()
    const vueTime = p.locator('dialog.log-dialog')
    const priorTime = entries.length
    await p.locator('.log-nav').click()
    await vueTime.getByRole('button',{name:'Start logging',exact:true}).click()
    await vueTime.getByRole('button',{name:'Stop',exact:true}).click()
    await vueTime.getByRole('button',{name:'Start logging',exact:true}).waitFor()
    assert.equal(entries.length,priorTime+1)
    await vueTime.getByRole('button',{name:'Close',exact:true}).click()
    await nav('todo').click()
    const todo = p.locator('.lifeos-spa-todo')
    await todo.locator('#quickTitle').waitFor()
    assert.equal(await p.locator('iframe#todo').count(),0)
    await todo.locator('#quickTitle').fill('Single-document fixture')
    await nav('finance').click()
    await native('finance').locator('#metricBalance').waitFor()
    await p.goBack()
    await selected('todo').waitFor({state:'attached'})
    assert.equal(await todo.locator('#quickTitle').inputValue(),'Single-document fixture')
    await p.goForward()
    await selected('finance').waitFor({state:'attached'})
    await nav('todo').click()
    const before = requests.filter(r=>r.name==='/state.php' && r.method==='PUT' && r.body.key==='edi_todos_v1').length
    await todo.locator('#quickTitle').press('Enter')
    await todo.locator('#saveStatus[data-state="saved"]').waitFor()
    const task = JSON.parse(state.get('edi_todos_v1')).tasks.find(x=>x.title==='Single-document fixture')
    assert.ok(task)
    assert.equal(requests.filter(r=>r.name==='/state.php' && r.method==='PUT' && r.body.key==='edi_todos_v1').length,before+1)
    await nav('focus').click()
    await p.locator('#start').getByText('Pause',{exact:true}).waitFor()
    await p.locator('#start').click()
    await p.goto(base+'/?shell=spa#/todo?taskId='+encodeURIComponent(task.id))
    await p.locator('.lifeos-spa-todo #detailTitle').waitFor()
    assert.equal(await p.locator('#detailTitle').inputValue(),task.title)
    const canonical = JSON.parse(state.get('edi_todos_v1'))
    canonical.sort = canonical.sort === 'priority' ? 'smart' : 'priority'
    const incoming = JSON.stringify(canonical)
    state.set('edi_todos_v1',incoming)
    await p.locator('#detailNotes').fill('Preserve unsaved text on a conflict')
    await p.locator('#saveStatus[data-state="failed"]').getByText(/conflict/i).waitFor()
    await nav('dashboard').click()
    await nav('todo').click()
    assert.equal(await p.locator('#detailNotes').inputValue(),'Preserve unsaved text on a conflict')
    assert.equal(state.get('edi_todos_v1'),incoming)
    assert.equal(await p.locator('.ac-launch').count(),1)

    // The conflict is terminal for that editor session. Start a clean session
    // before testing independent Finance writes with the shared queue.
    await p.reload()
    await p.locator('html[data-lifeos-shell="spa"]').waitFor({state:'attached'})

    const frames = Object.keys(routes).map(id => 'iframe#' + id).join(',')
    const documentIdentity = await p.evaluate(() => performance.timeOrigin)
    for (const [id, selector] of Object.entries(routes)) {
      await nav(id).click()
      await native(id).locator(selector).waitFor()
      assert.equal(await p.locator(frames).count(),0, `workspace navigation frame on ${id}`)
    }
    assert.equal(await p.evaluate(() => performance.timeOrigin),documentIdentity)
    report('All ten Vue tools switch in one document with zero workspace navigation frames')

    await nav('growth').click()
    const growth = native('growth')
    await growth.locator('[data-dimension="spirituality"][aria-pressed="true"]').waitFor()
    await growth.locator('[data-dimension="health"]').click()
    await p.waitForURL(url => url.hash === '#/growth?dimension=health')
    await growth.locator('[data-dimension="health"][aria-pressed="true"]').waitFor()
    await p.goBack()
    await p.waitForURL(url => url.hash === '#/growth')
    await growth.locator('[data-dimension="spirituality"][aria-pressed="true"]').waitFor()
    report('Growth Back restores the default dimension without a reload')

    await nav('kanban').click()
    const boards = native('kanban')
    await boards.locator('.board-add-tab').click()
    const boardEditor = boards.locator('dialog#boardModal')
    await boardEditor.locator('#boardName').fill('Vue-owned board')
    await boardEditor.locator('#boardDescriptionInput').fill('Vue form fixture')
    await boardEditor.locator('[name="boardBackground"][value="mint"]').check()
    await boardEditor.getByRole('button',{name:'Save',exact:true}).click()
    await boards.getByRole('button',{name:'Vue-owned board',exact:true}).waitFor()
    await p.evaluate(() => window.appStorage.flush())
    const created = JSON.parse(state.get('kanban_boards_v1')).boards.find(b=>b.name==='Vue-owned board')
    assert.equal(created.description,'Vue form fixture')
    assert.equal(created.background,'mint')
    assert.equal(created.columns.length,5)
    await boards.getByRole('button',{name:'Settings for Vue-owned board',exact:true}).click()
    assert.equal(await boardEditor.locator('#boardName').inputValue(),'Vue-owned board')
    await boardEditor.locator('#boardName').fill('Renamed Vue board')
    await boardEditor.getByRole('button',{name:'Save',exact:true}).click()
    await boards.getByRole('button',{name:'Renamed Vue board',exact:true}).waitFor()
    await p.evaluate(() => window.appStorage.flush())
    assert.equal(JSON.parse(state.get('kanban_boards_v1')).boards.find(b=>b.id===created.id).name,'Renamed Vue board')
    await boards.getByRole('button',{name:'Settings for Renamed Vue board',exact:true}).click()
    p.once('dialog', dialog => dialog.accept())
    await boardEditor.getByRole('button',{name:'Delete Board',exact:true}).click()
    await boards.getByRole('button',{name:'Renamed Vue board',exact:true}).waitFor({state:'detached'})
    await p.evaluate(() => window.appStorage.flush())
    assert.equal(JSON.parse(state.get('kanban_boards_v1')).boards.some(b=>b.id===created.id),false)
    report('Vue-owned Kanban board dialog creates, edits and deletes through canonical storage')


    await nav('habittify').click()
    const toggle = native('habittify').locator('button[data-toggle-today="17"]')
    const doneBefore = habitDone
    await toggle.click()
    await native('habittify').locator(`button[data-toggle-today="17"][aria-pressed="${!doneBefore}"]`).waitFor()
    assert.equal(habitDone,!doneBefore)
    await toggle.click()
    await native('habittify').locator(`button[data-toggle-today="17"][aria-pressed="${doneBefore}"]`).waitFor()
    assert.equal(habitDone,doneBefore)

    await nav('finance').click()
    const ledger = native('finance')
    const priorBalance = Number((await ledger.locator('#metricBalance').textContent()).replace(/[^0-9-]/g,''))
    await ledger.getByRole('button',{name:'Add expense',exact:true}).click()
    const nativeExpense = ledger.locator('#modalOverlay')
    await nativeExpense.locator('#expenseAmount').fill('40')
    await nativeExpense.locator('#expenseDesc').fill('Native fixture expense')
    await nativeExpense.locator('#expenseCategory-trigger').click()
    const choice = nativeExpense.getByRole('combobox',{name:'Search categories…'})
    await choice.fill('fruit')
    await choice.press('ArrowDown')
    await choice.press('Enter')
    await nav('settings').click()
    await nav('finance').click()
    assert.equal(await nativeExpense.locator('#expenseDesc').inputValue(),'Native fixture expense')
    await nativeExpense.getByRole('button',{name:'Add expense',exact:true}).click()
    await ledger.locator('#txBody').getByText('Native fixture expense',{exact:true}).waitFor()
    await p.evaluate(() => window.appStorage.flush())
    assert.equal(Number((await ledger.locator('#metricBalance').textContent()).replace(/[^0-9-]/g,'')),priorBalance-40)
    assert.ok(JSON.parse(state.get('daramd_periods_v1')).Current.expenses.some(x=>x.desc==='Native fixture expense'&&x.amount===40))
    report('Native Habittify toggles once per click; Finance restores the draft and saves the exact balance')
    assert.equal(await ledger.locator('#periodSelect').inputValue(),'Current')
    await ledger.locator('#obFilterPaid').click()
    await ledger.locator('summary[aria-label="More actions for Paid fixture obligation"]').click()
    await ledger.getByRole('button',{name:'View in ledger',exact:true}).click()
    assert.equal(await ledger.locator('#periodSelect').inputValue(),historicalPeriod)
    await ledger.locator('[data-expense-id="archived-payment-expense"].ob-expense-highlight').waitFor()
    assert.equal(await p.evaluate(() => typeof window.switchPeriod),'undefined')
    await ledger.locator('#periodSelect').selectOption({label:'Current'})
    await p.evaluate(() => window.appStorage.flush())
    report('Native Finance history opens and highlights an expense in another ledger period')


    await nav('calendar').click()
    await native('calendar').locator('#dayTasks').getByRole('button',{name:/Calendar fixture card/}).click()
    await native('kanban').locator('#cardModal[open]').waitFor()
    assert.equal(await native('kanban').locator('#cardTitle').inputValue(),'Calendar fixture card')
    await native('kanban').locator('#closeCardModal').click()
    await p.goBack()
    await native('calendar').locator('#monthGrid').waitFor()

    await nav('kanban').click()
    await p.evaluate(() => window.lifeOsSpa.navigate('kanban',{board:'fixture-board',card:'fixture-card'}))
    const routeCard = native('kanban').locator('#cardModal')
    await routeCard.waitFor()
    await routeCard.locator('#cardTitle').fill('Unsubmitted card draft')
    await p.goBack()
    await p.waitForURL(/#\/kanban$/)
    await routeCard.waitFor({state:'hidden'})
    await p.goForward()
    await routeCard.waitFor()
    assert.equal(await routeCard.locator('#cardTitle').inputValue(),'Unsubmitted card draft')
    await routeCard.locator('#closeCardModal').click()
    report('Kanban Back closes the route-owned card, and Forward restores its draft')

    await nav('settings').click()
    await native('settings').locator('#addUser').click()
    await native('settings').locator('#userDialog[open]').waitFor()
    await p.keyboard.press('Escape')
    await native('settings').locator('#userDialog[open]').waitFor({state:'hidden'})

    await nav('notepad').click()
    const pad = native('notepad')
    await pad.locator('#noteFormat').selectOption('html')
    await pad.locator('#notepadInput').fill('<h1 id="isolated-preview-marker">Private fixture preview</h1>')
    const preview = pad.locator('iframe#htmlPreview')
    assert.equal(await preview.getAttribute('sandbox'),'')
    await pad.frameLocator('iframe#htmlPreview').locator('#isolated-preview-marker').waitFor({state:'attached'})
    assert.equal(await p.locator('#isolated-preview-marker').count(),0)
    await nav('goals').click()
    const goals = native('goals')
    await goals.locator('#newGoalBtn').click()
    await goals.locator('#gTitle').fill('Vue SMART browser fixture')
    await goals.locator('#gTitle').press('Enter')
    await goals.locator('#gProgressSource').selectOption('measure')
    await goals.locator('#wizardMeasures [data-measure="metric"]').fill('Study hours')
    await goals.locator('#wizardMeasures [data-measure="target"]').fill('10')
    for (let index = 0; index < 3; index++) await goals.locator('#nextStepBtn').click()
    await goals.locator('#wizardSubmit').click()
    await goals.getByRole('button',{name:'Open goal: Vue SMART browser fixture'}).press('Enter')
    await goals.getByRole('spinbutton',{name:'Current value for Study hours'}).fill('5')
    const finishedGoal = p.waitForResponse(response => {
      if (!response.url().endsWith('/state.php') || response.request().method() !== 'PUT') return false
      const {key,value} = response.request().postDataJSON()
      return key === 'edi_goals_v1' && JSON.parse(value).goals.some(goal =>
        goal.title === 'Vue SMART browser fixture' && goal.measures?.[0]?.current === 5)
    })
    await goals.getByRole('spinbutton',{name:'Current value for Study hours'}).press('Tab')
    await goals.getByText('50%',{exact:true}).last().waitFor()
    assert.ok((await finishedGoal).ok())
    const completedMeasure = JSON.parse(state.get('edi_goals_v1')).goals.find(goal => goal.title === 'Vue SMART browser fixture')
    assert.equal(completedMeasure.measures[0].current,5)
    await goals.locator('#closeDetail').click()
    report('Native Goals SMART wizard, keyboard access, and numerical progress persist')
    await nav('notepad').click()
    assert.match(await pad.locator('#notepadInput').inputValue(),/Private fixture preview/)
    assert.equal(await p.locator(frames).count(),0)
    report('Native calendar deep link, Settings dialog, parked note draft, and isolated HTML preview pass')
    assert.deepEqual(requestedLegacyUI,[],'the Vue SPA requested a rollback UI script')
    assertNoErrors(pilot.errors,'SPA pilot')
    await pilot.context.close()
    report('SPA: no Todo frame, alias + Back/Forward, retained draft, one save, kept Focus, stale write stops')

    const nativeMobile = await fixturePage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
    language = 'fa'
    await nativeMobile.page.goto(base+'/?shell=spa#/dashboard')
    await wait(() => document.documentElement.lang === 'fa' && document.documentElement.dir === 'rtl',null,nativeMobile.page)
    await nativeMobile.page.locator('.mobile-menu-toggle').click()
    await nativeMobile.page.locator('#mobile-navigation a[href="#todo"]').click()
    await nativeMobile.page.locator('#mobile-navigation').waitFor({state:'hidden'})
    await nativeMobile.page.locator('[data-lifeos-native-route="todo"] #quickTitle[placeholder="یک کار بنویسید… برای ذخیره اینتر بزنید"]').waitFor()
    assert.equal(await nativeMobile.page.locator(frames).count(),0)
    assertNoErrors(nativeMobile.errors,'mobile native workspace')
    await nativeMobile.context.close()
    language = 'en'
    report('The native mobile shell closes the navigation drawer and mounts a localized Todo at 390px')

    const locale = await fixturePage({viewport:{width:1366,height:900}})
    const localePage = locale.page
    await localePage.goto(base+'/?shell=spa#/todo')
    const quick = localePage.locator('.lifeos-spa-todo #quickTitle')
    await quick.fill('Unsubmitted locale fixture')
    const localeIdentity = await localePage.evaluate(() => performance.timeOrigin)
    const languageWrites = () => requests.filter(r=>r.name==='/state.php' && r.method==='PUT' && r.body.key==='edi_language_v1').length
    const beforeLocale = languageWrites()
    await localePage.locator('.os-nav nav a[href="#settings"]').click()
    const languageSelect = localePage.locator('[data-lifeos-native-route="settings"] #language')
    await languageSelect.selectOption('fa')
    await localePage.getByText('Finish or save your open edits before changing language.',{exact:true}).waitFor()
    assert.equal(languageWrites(),beforeLocale)
    assert.equal(await localePage.evaluate(() => performance.timeOrigin),localeIdentity)
    await localePage.locator('.os-nav nav a[href="#todo"]').click()
    assert.equal(await quick.inputValue(),'Unsubmitted locale fixture')
    await quick.fill('')
    await localePage.locator('.os-nav nav a[href="#settings"]').click()
    await languageSelect.selectOption('fa')
    await wait(old=>performance.timeOrigin!==old && document.documentElement.lang==='fa',localeIdentity,localePage)
    assert.equal(languageWrites(),beforeLocale+1)
    assertNoErrors(locale.errors,'locale reload guard')
    await locale.context.close()
    state.delete('edi_language_v1')
    report('Language changes are blocked while a draft is parked and succeed after it is cleared')

    const rollback = await fixturePage({viewport:{width:1366,height:900}})
    await rollback.context.route('**/assets/vue-spa/entry.js*', route=>route.fulfill({status:404,body:''}))
    await rollback.page.goto(base+'/?shell=spa#/todo')
    await rollback.page.locator('html[data-lifeos-spa-fallback="true"]').waitFor({state:'attached'})
    await rollback.page.frameLocator('iframe#todo').locator('#quickTitle').waitFor()
    await rollback.page.locator('.ac-launch').waitFor()
    assert.equal(await rollback.page.locator('.ac-launch').count(),1)
    await rollback.context.close()
    report('Missing SPA entry falls back to one framed shell')
  }

  if (!spaOnly) {
  blockBundle = true
  const fallback = await fixturePage({viewport:{width:1366,height:900}})
  await fallback.page.goto(base+'/'+homeQuery+'#todo')
  await fallback.page.locator('.ac-launch').waitFor()
  assert.equal(await fallback.page.locator('.ac-launch').count(),1)
  assert.equal(await fallback.page.locator('[data-lifeos-chat="vue"]').count(),0)
  await fallback.page.frameLocator('#todo').locator('#quickTitle').waitFor()
  await fallback.page.locator('.ac-launch').click()
  await fallback.page.locator('#workspace-assistant').waitFor()
  await fallback.page.goto(base+'/calendar/index.html')
  await fallback.page.locator('#dayTasks').getByRole('button',{name:/Calendar fixture card/}).waitFor()
  await fallback.page.goto(base+'/habittify/index.html')
  await fallback.page.locator('#todayList button[data-toggle-today="17"][aria-pressed="true"]').waitFor()
  assertNoErrors(fallback.errors,'asset-unavailable fallback')
  await fallback.context.close()
  report('Missing Vue assets retain usable shell, Todo and exactly one fallback chat')

  } // legacy missing-bundle coverage
  assert.deepEqual(failures.map(x=>x.message),[],'fixture contract violations')
  console.log('LifeOS workspace browser regression passed.')
} finally {
  await browser.close()
  await new Promise(resolve => server.close(resolve))
}
