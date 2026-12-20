/**
 * Optional browser integration for the disposable Laravel HTTP contract
 * harness. Run while laravel/tests/run-http-contract.sh's fixture server is
 * alive, after the Node contract. Refuses non-fixture and non-loopback origins.
 */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

assert.match(process.env.LIFEOS_TEST_DB_NAME || '', /^lifeos_laravel_test_[a-f0-9]{12}$/)
const base = new URL(process.env.LIFEOS_TEST_URL || 'http://127.0.0.1:39181')
assert.equal(base.hostname,'127.0.0.1')
assert.equal(base.protocol,'http:')
assert.equal(base.pathname,'/')
const { chromium } = await import(process.env.LIFEOS_PLAYWRIGHT_MODULE || 'playwright-core')
const browser = await chromium.launch({
  ...(process.env.LIFEOS_CHROMIUM ? {executablePath:process.env.LIFEOS_CHROMIUM} : {}),
  args:['--no-sandbox','--disable-dev-shm-usage','--no-proxy-server'],
})
try {
  const page = await browser.newPage({viewport:{width:1366,height:900}})
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort())
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  page.setDefaultTimeout(10000)
  await page.goto(new URL('/login.php',base).href)
  await page.locator('#username').fill('migration-fixture')
  await page.locator('#password').fill('fixture-password-only')
  await page.getByRole('button',{name:'Sign in',exact:true}).click()
  await page.locator('html[data-lifeos-renderer="vue"] #dashboard .dash-score').waitFor()
  await page.locator('[data-lifeos-chat="vue"] .ac-launch').waitFor()
  await page.locator('nav a[href="#todo"]').click()
  const todo = page.frameLocator('#todo')
  const target = todo.locator('html[data-lifeos-renderer="vue"] #quickTitle')
  const title = 'Signed-in Browser fixture ' + randomUUID()
  await target.fill(title)
  await target.press('Enter')
  await todo.getByText(title,{exact:true}).first().waitFor()
  const frame = await (await page.locator('#todo').elementHandle()).contentFrame()
  await frame.evaluate(() => window.appStorage.flush())
  await page.reload()
  await page.frameLocator('#todo').getByText(title,{exact:true}).first().waitFor()
  await page.goto(new URL('/?shell=spa#/todo',base).href)
  await page.locator('html[data-lifeos-shell="spa"] .lifeos-spa-todo #quickTitle').waitFor()
  assert.equal(await page.locator('iframe#todo').count(),0)
  const nativeTodo = page.locator('.lifeos-spa-todo')
  await nativeTodo.getByText(title,{exact:true}).first().waitFor()
  const nativeTitle = 'Native signed-in browser fixture ' + randomUUID()
  const nativeTarget = nativeTodo.locator('#quickTitle')
  await nativeTarget.fill(nativeTitle)
  await nativeTarget.press('Enter')
  await nativeTodo.getByText(nativeTitle,{exact:true}).first().waitFor()
  await page.evaluate(() => window.appStorage.flush())
  await page.reload()
  await nativeTodo.getByText(nativeTitle,{exact:true}).first().waitFor()
  assert.equal(await page.locator('iframe#todo').count(),0)
  assert.deepEqual(errors,[])
  console.log('Authenticated Laravel browser: framed and SPA Todo both persisted writes after reload.')
} finally {
  await browser.close()
}
