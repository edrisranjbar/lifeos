// Browser regression for the disposable, loopback Laravel fixture only.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
const url = new URL(process.env.LIFEOS_TEST_URL || 'http://127.0.0.1:39181')
assert.equal(url.hostname,'127.0.0.1')
assert.equal(url.protocol,'http:')
assert.equal(url.pathname,'/')
assert.match(process.env.LIFEOS_TEST_DB_NAME || '',/^lifeos_laravel_test_[a-f0-9]{12}$/)
const { chromium } = await import(process.env.LIFEOS_PLAYWRIGHT_MODULE || 'playwright-core')
const browser = await chromium.launch({
  ...(process.env.LIFEOS_CHROMIUM ? {executablePath:process.env.LIFEOS_CHROMIUM} : {}),
  args:['--no-sandbox','--disable-dev-shm-usage','--no-proxy-server'],
})
const page = await browser.newPage({acceptDownloads:true,viewport:{width:1366,height:900}})
const pageErrors=[]
page.on('pageerror',e=>{pageErrors.push(e.message);console.error('page error:',e.message)})
await page.route('**/*', route=>new URL(route.request().url()).origin===url.origin?route.continue():route.abort())
page.setDefaultTimeout(23000)
const boardA='qa-first-board',boardB='qa-second-board',colA='qa-first-todo',colB='qa-second-todo',id='qa-card'
const card={id,title:'Laravel Kanban fixture',description:'Original outcome',dueDate:'2028-11-15',startDate:'2028-10-12',priority:'high',labelIds:['qa-label'],checklists:[{id:'qa-checklist',title:'Coverage',items:[{id:'qa-task',text:'Verify attachment',done:true}]}],createdAt:Date.now()}
const kanban={boards:[{id:boardA,name:'Fixture source',labelDefs:[{id:'qa-label',name:'QA label',color:'#3388dd'}],columns:[{id:colA,name:'To Do',cards:[card]}]},{id:boardB,name:'Fixture destination',labelDefs:[],columns:[{id:colB,name:'To Do',cards:[]}]}],activeBoardId:boardA,allProjects:false}
const state=async()=>await (await page.request.get(new URL('/state.php',url).href,{headers:{Accept:'application/json'}})).json()
const path=(board)=>'/#/kanban?board='+board+'&card='+id
const reveal=async(sel)=>page.locator(sel).evaluate(button=>{button.closest('details').open=true})
const saved=async()=>JSON.parse((await state()).data.kanban_boards_v1)
const inspect=async board=>(await saved()).boards.find(b=>b.id===board).columns.flatMap(c=>c.cards).find(c=>c.id===id)
try{
  await page.goto(new URL('/login.php',url).href)
  const form=page.locator('[data-lifeos-login="vue"]')
  await form.locator('#username').fill('migration-fixture')
  await form.locator('#password').fill('fixture-password-only')
  await form.getByRole('button',{name:'Sign in',exact:true}).click()
  await page.waitForURL(u=>u.pathname==='/')
  const current=await state()
  assert.equal(current.user_id,1)
  const write=await page.request.put(new URL('/state.php',url).href,{data:{key:'kanban_boards_v1',value:JSON.stringify(kanban),revision:current.revisions.kanban_boards_v1??null},headers:{Accept:'application/json','X-CSRF-Token':current.csrf}})
  assert.equal(write.status(),200)
  console.log('Vue login succeeded; seeded isolated Laravel workspace.')
  await page.goto(new URL(path(boardA),url).href)
  // A hash-only navigation can reuse the dashboard document and its pre-seed cache.
  // Exercise an actual direct load after the out-of-band fixture write.
  await page.reload()
  await page.locator('html[data-lifeos-shell="spa"] #cardModal[open] #cardTitle').waitFor()
  assert.equal(await page.locator('#cardTitle').inputValue(),card.title)
  assert.equal(await page.locator('iframe#kanban').count(),0)
  await page.locator('.trello-action-row [data-editor-target="cardAttachmentsSection"]').click()
  await page.locator('#cardAttachMenu:popover-open').waitFor()
  const bytes=Buffer.from('Isolated fixture attachment, never production.\n')
  const uploadResponse=page.waitForResponse(r=>r.url().endsWith('/attachments.php')&&r.request().method()==='POST')
  await page.locator('#uploadCardFiles').setInputFiles({name:'kanban-fixture.txt',mimeType:'text/plain',buffer:bytes})
  const upload=await uploadResponse
  assert.equal(upload.status(),201,await upload.text())
  const uploaded=(await upload.json()).attachment
  await page.getByRole('button',{name:'Close Attach',exact:true}).click()
  await page.locator('#cardFileAttachments').getByRole('link',{name:uploaded.name}).waitFor()
  console.log('Uploaded a real file through the Vue editor and Laravel attachment endpoint.')
  await page.locator('#cardTitle').fill('Cross-project fixture')
  await reveal('#moveCardBtn')
  await page.locator('#moveCardBtn').click()
  await page.locator('#moveCardModal[open]').waitFor()
  assert.equal(await page.locator('#moveCardProject').inputValue(),boardB)
  assert.equal(await page.locator('#moveCardList').inputValue(),colB)
  const moved=page.waitForResponse(r=>r.url().endsWith('/kanban.php')&&r.request().postDataJSON().destination_board_id===boardB)
  await page.locator('#confirmMoveCard').click()
  const move=await moved
  assert.equal(move.status(),200,await move.text())
  await page.locator('#moveCardModal').waitFor({state:'hidden'})
  assert.equal(await inspect(boardA),undefined)
  assert.equal((await inspect(boardB)).title,'Cross-project fixture')
  await page.goto(new URL(path(boardB),url).href)
  const link=page.locator('#cardFileAttachments').getByRole('link',{name:uploaded.name})
  await link.waitFor()
  assert.match(await link.getAttribute('href'),new RegExp(uploaded.id+'$'))
  const downloading=page.waitForEvent('download')
  await link.click()
  const download=await downloading
  assert.deepEqual(await readFile(await download.path()),bytes)
  console.log('Moved card to another project preserving its unsaved title, label, and attachment bytes.')
  await reveal('#goalCardBtn')
  await page.locator('#goalCardBtn').click()
  const failure=page.waitForResponse(r=>r.url().endsWith('/kanban.php')&&r.request().postDataJSON().action==='to_goal')
  await page.locator('#confirmGoalCard').click()
  const rejected=await failure
  assert.equal(rejected.status(),409,await rejected.text())
  assert.equal((await rejected.json()).error.code,'card_has_attachments')
  await page.locator('#goalCardError').getByText(/Download or remove/).waitFor()
  await page.locator('#cancelGoalCard').click()
  page.once('dialog',dialog=>dialog.accept())
  const deleting=page.waitForResponse(r=>r.url().includes('/attachments.php?id=')&&r.request().method()==='DELETE')
  await page.locator('#cardFileAttachments').getByRole('button',{name:'Remove',exact:true}).click()
  assert.equal((await deleting).status(),200)
  await link.waitFor({state:'detached'})
  await reveal('#goalCardBtn')
  await page.locator('#goalCardBtn').click()
  const converting=page.waitForResponse(r=>r.url().endsWith('/kanban.php')&&r.request().postDataJSON().action==='to_goal')
  await page.locator('#confirmGoalCard').click()
  const conversion=await converting
  assert.equal(conversion.status(),200,await conversion.text())
  await page.locator('#goalCardModal').waitFor({state:'hidden'})
  assert.equal(await inspect(boardB),undefined)
  const goals=JSON.parse((await state()).data.edi_goals_v1).goals
  assert.equal(goals.at(-1).title,'Cross-project fixture')
  assert.equal(goals.at(-1).specific,'Original outcome')
  assert.equal(goals.at(-1).deadline,'2028-11-15')
  assert.equal(goals.at(-1).tasks[0].title,'Verify attachment')
  assert.equal(goals.at(-1).tasks[0].done,true)
  assert.match(goals.at(-1).notes,/QA label/)
  assert.deepEqual(pageErrors,[])
  console.log('Attachment correctly blocked conversion; removal and subsequent atomic Goal conversion preserved checklist, due date, description and label.')
} catch(error) {
  console.error('Failed at',page.url(),'dialogs:',await page.locator('dialog[open]').count())
  console.error((await page.locator('[role=alert]').allTextContents()).join(' / ').slice(0,600))
  throw error
} finally {
  await browser.close()
}
