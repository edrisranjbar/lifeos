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
const gregorian = new Intl.DateTimeFormat('en-US-u-ca-gregory',{year:'numeric', month:'numeric',timeZone:'Asia/Tehran'})
const monthPart = Object.fromEntries(gregorian.formatToParts(new Date()).map(x=>[x.type,Number(x.value)]))
state.set('daramd_periods_v1',JSON.stringify({Current:{
  calendarPeriod:{calendar:'gregorian',year:monthPart.year,month:monthPart.month},
  categories:[{id:'fruits',label:'Fruit',target:1000}],
  incomes:[{id:'fixture-income',name:'Fixture salary',amount:1500,dateISO:day}],
  expenses:[{id:'fixture-expense',categoryId:'fruits',desc:'Fixture fruit',amount:200,dateISO:day}],
}}))
state.set('edi_notepad_v1',JSON.stringify({notes:[
  {id:'fixture-html',title:'Legacy source',body:'<p>Legacy HTML source</p>',format:'html',updatedAt:1},
  {id:'fixture-doc',title:'Shared document fixture',body:'# Private fixture heading',format:'markdown',updatedAt:2},
],activeId:'fixture-html',sort:'manual'}))
let fixtureGrant=null
const shareToken='b'.repeat(64)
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
      if (name === '/notepad-shares.php') {
        if (get) {assert.equal(url.searchParams.get('note'),'fixture-doc');return json(res,{csrf:fixtureCsrf,grants:fixtureGrant?[fixtureGrant]:[],emailAvailable:false})}
        if (body.action==='create') {
          assert.deepEqual(body,{action:'create',noteId:'fixture-doc',mode:'read'})
          fixtureGrant={id:'a'.repeat(32),kind:'link',mode:'read',status:'active'}
          return json(res,{grant:fixtureGrant, token:shareToken})
        }
        if (body.action==='revoke'){assert.equal(body.id,fixtureGrant.id);fixtureGrant=null;return json(res,{ok:true})}
      }
      if (name === '/shared-note.php') {
        if (get)return json(res,{csrf:fixtureCsrf,authenticated:false})
        assert.deepEqual(body,{action:'read',token:shareToken})
        if(!fixtureGrant)return json(res,{error:'Shared note not found or access has expired.'},404)
        const note=JSON.parse(state.get('edi_notepad_v1')).notes.find(row=>row.id==='fixture-doc')
        return json(res,{id:fixtureGrant.id,mode:'read',note,revision:revision(JSON.stringify(note))})
      }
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
      if (name === '/finance-analysis.php' && get) return json(res,{csrf:fixtureCsrf,baseUrl:'https://fixture.invalid/v1',model:'fixture-model'})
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
    let filename = name==='/shared-note'?path.join(assetRoot,'shared-note.html'):path.resolve(assetRoot,...parts)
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
async function timeLogLayout(page) {
  const box = await page.locator('dialog.log-dialog[open]').evaluate(dialog => {
    const body = dialog.querySelector('.log-dialog-body')
    const header = dialog.querySelector('.log-dialog-heading')
    const close = header?.querySelector('button')
    const rect = dialog.getBoundingClientRect()
    const style = getComputedStyle(dialog)
    const surface = document.createElement('span')
    surface.style.backgroundColor = 'var(--surface)'
    dialog.append(surface)
    const expectedBackground = getComputedStyle(surface).backgroundColor
    surface.remove()
    return {
      centered: Math.abs(rect.left + rect.width / 2 - innerWidth / 2) <= 2,
      fits: rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight,
      noHorizontalScroll: body && body.scrollWidth <= body.clientWidth + 1,
      separateScroll: body && getComputedStyle(body).overflowY === 'auto' && getComputedStyle(header).flexShrink === '0',
      tapTarget: close && close.getBoundingClientRect().height >= 44,
      themed: style.backgroundColor === expectedBackground && style.backgroundColor !== 'rgba(0, 0, 0, 0)',
    }
  })
  assert.deepEqual(box,{centered:true,fits:true,noHorizontalScroll:true,separateScroll:true,tapTarget:true,themed:true})
}


try {
  {
    const periods = JSON.parse(state.get('daramd_periods_v1'))
    periods[historicalPeriod] = {
      categories:[{id:'fruits',label:'Fruit',target:1000}], incomes:[],
      expenses:[{id:'archived-payment-expense',categoryId:'fruits',desc:'Archived linked fixture',amount:90,dateISO:day}],
    }
    state.set('daramd_periods_v1',JSON.stringify(periods))
    state.set('daramd_active_period_v1','Current')
    state.set('edi_obligations_v1',JSON.stringify({version:1,plans:[],decisions:{'fixture-payment':paidFixture.decision}}))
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
    await p.goto(base+'/#focus')
    await p.locator('html[data-lifeos-shell="spa"] #start').waitFor()
    assert.equal(new URL(p.url()).hash,'#/focus')
    await p.locator('#start').click()
    await p.locator('#start').getByText('Pause',{exact:true}).waitFor()
    const vueTime = p.locator('dialog.log-dialog')
    const priorTime = entries.length
    await p.locator('.log-nav').click()
    await timeLogLayout(p)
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
    await p.goto(base+'/#/todo?taskId='+encodeURIComponent(task.id))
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
    await p.locator('[data-lifeos-chat="vue"] .ac-launch').waitFor()
    assert.equal(await p.locator('.ac-launch').count(),1)

    // The conflict is terminal for that editor session. Start a clean session
    // before testing independent Finance writes with the shared queue.
    await p.reload()
    await p.locator('html[data-lifeos-shell="spa"]').waitFor({state:'attached'})

    const sidebar = () => p.locator('.os-nav').evaluate(el => {
      const rail = getComputedStyle(el)
      const active = getComputedStyle(el.querySelector('a[aria-current="page"]'))
      return [rail.width, rail.backgroundColor, active.fontSize, active.backgroundColor, active.color]
    })
    await nav('dashboard').click()
    await selected('dashboard').waitFor({state:'attached'})
    const overviewSidebar = await sidebar()
    assert.equal(overviewSidebar[0], await p.locator('html').evaluate(root =>
      getComputedStyle(root).getPropertyValue('--workspace-rail').trim()))
    await p.locator('.dashboard-shortcuts a[href="#todo"]').click()
    await native('todo').locator(routes.todo).waitFor()
    await nav('dashboard').click()
    await p.locator('a.dashboard-focus[href="#focus"]').click()
    await p.locator('#focus #start').waitFor()
    await nav('dashboard').click()
    const frames = Object.keys(routes).map(id => 'iframe#' + id).join(',')
    const documentIdentity = await p.evaluate(() => performance.timeOrigin)
    for (const [id, selector] of Object.entries(routes)) {
      await nav(id).click()
      await native(id).locator(selector).waitFor()
      assert.deepEqual(await sidebar(), overviewSidebar, id + ' sidebar differs from Overview')
      assert.equal(await p.locator(frames).count(),0, `workspace navigation frame on ${id}`)
    }
    assert.equal(await p.evaluate(() => performance.timeOrigin),documentIdentity)
    report('All ten Vue tools switch in one document with zero workspace navigation frames')
    await nav('notes').click()
    const firstNote = native('notes').locator('.sticky').first()
    const notePreview = firstNote.getByRole('group',{name:'Preview',exact:true})
    await notePreview.focus()
    assert.equal(await notePreview.evaluate(el=>document.activeElement===el),true)
    const noteResize = firstNote.getByRole('button',{name:'Resize note',exact:true})
    await noteResize.focus()
    const initialWidth = await firstNote.evaluate(el=>el.style.width)
    await noteResize.press('Enter')
    await noteResize.press('ArrowRight')
    assert.notEqual(await firstNote.evaluate(el=>el.style.width),initialWidth)
    await noteResize.press('Escape')
    assert.equal(await firstNote.evaluate(el=>el.style.width),initialWidth)
    assert.equal(await noteResize.getAttribute('aria-pressed'),'false')
    report('Notes preview takes focus and keyboard resize cancels without changing the note')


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
    await ledger.getByRole('button',{name:'Edit period',exact:true}).click()
    let periodDialog=ledger.getByRole('dialog',{name:'Edit period'})
    await periodDialog.locator('#editPeriodName').fill('Unsafe linked rename')
    await periodDialog.getByRole('button',{name:'Save changes'}).click()
    await periodDialog.getByRole('alert').filter({hasText:/Undo the payments or receipts/}).waitFor()
    await periodDialog.locator('#deletePeriodAction').click()
    await periodDialog.getByRole('alert').filter({hasText:/Undo the payments or receipts/}).waitFor()
    await periodDialog.getByRole('button',{name:'Cancel'}).click()
    assert.ok(Object.hasOwn(JSON.parse(state.get('daramd_periods_v1')),historicalPeriod))
    await ledger.locator('#periodSelect').selectOption({label:'Current'})
    await p.evaluate(() => window.appStorage.flush())
    await ledger.getByRole('button',{name:'Edit period',exact:true}).click()
    periodDialog=ledger.getByRole('dialog',{name:'Edit period'})
    await periodDialog.locator('#deletePeriodAction').click()
    await periodDialog.getByRole('alert').filter({hasText:/current month is created automatically/}).waitFor()
    await periodDialog.getByRole('button',{name:'Cancel'}).click()
    await ledger.locator('#periodSelect').selectOption('__create_period__')
    periodDialog=ledger.getByRole('dialog')
    await periodDialog.locator('#periodName').fill('2025/06')
    await periodDialog.getByRole('button',{name:/Create period/}).click()
    await periodDialog.waitFor({state:'hidden'})
    await p.evaluate(() => window.appStorage.flush())
    await ledger.locator('#periodSelect option[value="June 2025"]').waitFor({state:'attached'})
    assert.equal(await ledger.locator('#periodSelect').inputValue(),'June 2025')
    await ledger.getByRole('button',{name:'Edit period',exact:true}).click()
    periodDialog=ledger.getByRole('dialog',{name:'Edit period'})
    await periodDialog.locator('#editPeriodName').fill('Renamed fixture period')
    await periodDialog.getByRole('button',{name:'Save changes'}).click()
    await periodDialog.waitFor({state:'hidden'})
    await p.evaluate(() => window.appStorage.flush())
    await ledger.locator('#periodSelect option[value="Renamed fixture period"]').waitFor({state:'attached'})
    assert.deepEqual(JSON.parse(state.get('daramd_periods_v1'))['Renamed fixture period'].calendarPeriod,{calendar:'gregorian',year:2025,month:6})
    await ledger.getByRole('button',{name:'Edit period',exact:true}).click()
    periodDialog=ledger.getByRole('dialog',{name:'Edit period'})
    p.once('dialog',dialog=>dialog.accept())
    await periodDialog.locator('#deletePeriodAction').click()
    await periodDialog.waitFor({state:'hidden'})
    assert.equal(await ledger.locator('#periodSelect').inputValue(),'Current')
    assert.ok(!Object.hasOwn(JSON.parse(state.get('daramd_periods_v1')),'Renamed fixture period'))
    await ledger.getByRole('button',{name:'Settings',exact:true}).click()
    await ledger.getByRole('button',{name:'Save defaults for this currency'}).click()
    await ledger.getByRole('dialog').waitFor({state:'hidden'})
    await p.evaluate(() => window.appStorage.flush())
    assert.equal(JSON.parse(state.get('daramd_budget_defaults_v1')).IRT[0].target,1000)
    report('Native Finance preserves linked history and manages Gregorian periods and currency defaults without rewriting historical records')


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
    assert.equal(await pad.locator('#noteFormat').count(),0)
    await pad.locator('#notepadInput').fill('<h1 id="isolated-preview-marker">Private fixture preview</h1>')
    assert.equal(await pad.locator('iframe').count(),0)
    assert.equal(await p.locator('#isolated-preview-marker').count(),0)
    if(await pad.locator('#notesSidebar').isHidden()) await pad.locator('#toggleNotes').click()
    await pad.locator('[data-open-note="fixture-doc"]').click()
    await pad.locator('#notepadInput h1').waitFor()
    const png=await p.evaluate(()=>{
      const canvas=document.createElement('canvas');canvas.width=12;canvas.height=12
      const context=canvas.getContext('2d');context.fillStyle='#1967d2';context.fillRect(0,0,12,12)
      return canvas.toDataURL('image/png')
    })
    await pad.locator('#notepadInput').focus()
    await p.keyboard.press('End')
    await pad.locator('#notepadInput').evaluate((element,src)=>{
      const clipboard=new DataTransfer()
      clipboard.setData('text/html','<p>Text remains editable</p><img src="'+src+'">')
      clipboard.setData('text/plain','Text remains editable')
      element.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:clipboard}))
    },png)
    await pad.locator('#notepadInput[contenteditable="true"]').waitFor()
    assert.equal(await pad.locator('#notepadInput img').count(),0,'pasted images cannot bypass the local-file ingestion path')
    await pad.locator('#notepadInput').fill('Single note draft')
    await pad.locator('.md-toolbar input[type=file]').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png.split(',')[1],'base64')})
    await pad.locator('#notepadInput img').waitFor()
    assert.match(await pad.locator('#notepadInput img').getAttribute('src'),/^data:image\/(?:png|jpeg|webp);base64,/)
    await pad.locator('#shareNote').click()
    await pad.locator('.notepad-share-dialog[open]').waitFor()
    await pad.getByRole('button',{name:'Create share link'}).click()
    const shareUrl=await pad.locator('.share-url').inputValue()
    assert.equal(shareUrl,base+'/shared-note#token='+shareToken)
    const recipient=await pilot.context.newPage()
    await recipient.goto(shareUrl)
    await recipient.locator('.tiptap').waitFor()
    assert.equal(await recipient.locator('.tiptap').getAttribute('contenteditable'),'false')
    assert.match(await recipient.locator('.tiptap').innerText(),/Single note draft/)
    assert.match(await recipient.locator('.tiptap img').getAttribute('src'),/^data:image\/(?:png|jpeg|webp);base64,/)
    assert.equal(await recipient.getByText('Private fixture preview').count(),0)
    assert.equal(await recipient.getByRole('button',{name:'Save changes'}).count(),0)
    await pad.locator('.share-grants li button').click()
    await pad.getByText('Access revoked.').waitFor()
    await recipient.reload()
    await recipient.getByRole('alert').waitFor()
    assert.equal(await recipient.locator('.tiptap').count(),0)
    await recipient.close()
    await pad.locator('.notepad-share-dialog button').first().click()
    await pad.locator('.notepad-share-dialog').waitFor({state:'hidden'})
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
    assert.match(await pad.locator('#notepadInput').innerText(),/Single note draft/)
    assert.match(JSON.parse(state.get('edi_notepad_v1')).notes.find(row=>row.id==='fixture-html').body,/Private fixture preview/)
    assert.equal(await p.locator(frames).count(),0)
    report('Native calendar deep link, Settings dialog, parked note draft, legacy HTML safety, paste filtering, local raster upload and scoped public note sharing pass')
    assert.deepEqual(requestedLegacyUI,[],'the Vue SPA requested a rollback UI script')
    assertNoErrors(pilot.errors,'SPA pilot')
    await pilot.context.close()
    report('SPA: no Todo frame, alias + Back/Forward, retained draft, one save, kept Focus, stale write stops')

    const nativeMobile = await fixturePage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
    language = 'fa'
    await nativeMobile.page.goto(base+'/#/dashboard')
    await wait(() => document.documentElement.lang === 'fa' && document.documentElement.dir === 'rtl',null,nativeMobile.page)
    await nativeMobile.page.locator('.log-overview .log-actions button').click()
    await timeLogLayout(nativeMobile.page)
    // Use the real root theme hook to exercise the teleported dialog under both palettes.
    await nativeMobile.page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await timeLogLayout(nativeMobile.page)
    await nativeMobile.page.keyboard.press('Escape')
    await nativeMobile.page.locator('dialog.log-dialog').waitFor({state:'hidden'})
    await nativeMobile.page.locator('.mobile-menu-toggle').click()
    await nativeMobile.page.locator('#mobile-navigation a[href="#todo"]').click()
    await nativeMobile.page.locator('#mobile-navigation').waitFor({state:'hidden'})
    await nativeMobile.page.locator('[data-lifeos-native-route="todo"] #quickTitle[placeholder="یک کار بنویسید… برای ذخیره اینتر بزنید"]').waitFor()
    assert.equal(await nativeMobile.page.locator(frames).count(),0)
    await nativeMobile.page.setViewportSize({width:320,height:740})
    await wait(()=>document.documentElement.clientWidth===320,null,nativeMobile.page)
    assert.equal(await nativeMobile.page.evaluate(()=>document.documentElement.scrollWidth),320,'Persian Todo keeps the viewport width with its list drawer closed')
    await nativeMobile.page.locator('#sidebarOpen').click()
    await nativeMobile.page.locator('#todoSidebar[aria-modal="true"]').waitFor()
    await nativeMobile.page.keyboard.press('Escape')
    await nativeMobile.page.locator('#todoSidebar[inert]').waitFor({state:'attached'})
    assert.equal(await nativeMobile.page.evaluate(()=>document.documentElement.scrollWidth),320,'Persian Todo keeps the viewport width after dismissing its list drawer')
    assertNoErrors(nativeMobile.errors,'mobile native workspace')
    await nativeMobile.context.close()
    language = 'en'
    report('The native mobile shell closes the navigation drawer and mounts a localized Todo at 390px')

    const locale = await fixturePage({viewport:{width:1366,height:900}})
    const localePage = locale.page
    await localePage.goto(base+'/#/todo')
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

    const french = await fixturePage({viewport:{width:1366,height:900}})
    const frPage = french.page
    async function checkPrintDate(page, label, locale) {
      const ledger = page.locator('[data-lifeos-native-route="finance"]')
      const expected = await page.evaluate(locale => new Intl.DateTimeFormat(locale, {year:'numeric', month:'short', day:'numeric'}).format(new Date()), locale)
      await page.evaluate(() => { window.print = () => {} })
      await ledger.getByRole('button', {name:label, exact:true}).click()
      await wait(value => document.querySelector('#printMeta')?.textContent?.includes(value), expected, page)
      assert.ok((await ledger.locator('#printMeta').textContent()).includes(expected))
    }
    await frPage.goto(base+'/#/finance')
    await checkPrintDate(frPage, 'Print', 'en-GB')
    await frPage.goto(base+'/#/settings')
    const frSelect = frPage.locator('[data-lifeos-native-route="settings"] #language')
    const earlier = await frPage.evaluate(()=>performance.timeOrigin)
    const recordsBefore = state.get('edi_todos_v1')
    await frSelect.selectOption('fr')
    await wait(old=>performance.timeOrigin!==old && document.documentElement.lang==='fr' && document.documentElement.dir==='ltr',earlier,frPage)
    await frPage.locator('[data-lifeos-native-route="settings"]').getByRole('heading',{name:'Paramètres',exact:true}).waitFor()
    assert.equal(await frSelect.inputValue(),'fr')
    assert.equal(state.get('edi_language_v1'),'fr')
    assert.equal(await frPage.evaluate(()=>window.lifeOsI18n.number(1234.5)),new Intl.NumberFormat('fr-FR').format(1234.5))
    await frPage.locator('.os-nav nav a[href="#todo"]').click()
    await frPage.locator('.lifeos-spa-todo #quickTitle[placeholder="Ajouter une tâche… appuyez sur Entrée pour enregistrer"]').waitFor()
    assert.equal(state.get('edi_todos_v1'),recordsBefore)
    await frPage.locator('.os-nav nav a[href="#calendar"]').click()
    await frPage.locator('.mini-weekdays span').first().waitFor()
    assert.deepEqual(await frPage.locator('.mini-weekdays span').allTextContents(),['Dim.','Lun.','Mar.','Mer.','Jeu.','Ven.','Sam.'])
    await frPage.locator('.os-nav nav a[href="#finance"]').click()
    const frLedger = frPage.locator('[data-lifeos-native-route="finance"]')
    await checkPrintDate(frPage, 'Imprimer', 'fr-FR')
    await frLedger.getByRole('button',{name:'Ajouter une dépense',exact:true}).click()
    await frLedger.locator('#expenseCategory-trigger').click()
    await frLedger.getByRole('combobox',{name:'Rechercher une catégorie…'}).waitFor()
    assertNoErrors(french.errors,'French locale selection and workspace')
    await french.context.close()
    state.delete('edi_language_v1')
    report('French Settings selection persists, reloads LTR with localized dates, numbers, calendar and finance controls, and preserves records')

    const rollback = await fixturePage({viewport:{width:1366,height:900}})
    await rollback.context.route('**/assets/vue-spa/entry.js*', route=>route.fulfill({status:404,body:''}))
    await rollback.page.goto(base+'/#/todo')
    await rollback.page.getByRole('alert').waitFor()
    assert.equal(await rollback.page.locator('iframe').count(), 0)
    await rollback.context.close()
    report('Missing Vue entry displays an error without a framed workspace')
  }
  assert.deepEqual(failures.map(x=>x.message),[],'fixture contract violations')
  console.log('LifeOS workspace browser regression passed.')
} finally {
  await browser.close()
  await new Promise(resolve => server.close(resolve))
}
