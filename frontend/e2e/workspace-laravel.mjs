/**
 * Optional browser integration for the disposable Laravel HTTP contract
 * harness. The shell provisions a fresh fixture, separate from the Node
 * contract that mutates credentials. Refuses non-fixture and non-loopback origins.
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
  page.setDefaultTimeout(30000)
  const loginURL = new URL('/login.php?redirect=%2F%3Ftest%3Dvue-login',base).href
  // A served but unavailable JS build must not prevent Laravel's native sign-in.
  const fallbackContext = await browser.newContext({javaScriptEnabled:false})
  const fallback = await fallbackContext.newPage()
  await fallback.goto(loginURL)
  assert.equal(await fallback.locator('[data-lifeos-login="vue"]').count(),0)
  await fallback.locator('#username').fill('migration-fixture')
  await fallback.locator('#password').fill('fixture-password-only')
  await fallback.getByRole('button',{name:'Sign in',exact:true}).click()
  await fallback.waitForURL(url => url.pathname === '/' && url.searchParams.get('test') === 'vue-login')
  await fallbackContext.close()

  await page.goto(loginURL)
  const login = page.locator('[data-lifeos-login="vue"]')
  await login.locator('#username').fill('migration-fixture')
  await login.locator('#password').fill('discard-this-wrong-password')
  await login.getByRole('button',{name:'Sign in',exact:true}).click()
  await login.getByRole('alert').getByText('Incorrect username or password.').waitFor()
  assert.equal(await login.locator('#password').inputValue(),'')
  await login.locator('#username').fill('migration-fixture')
  await login.locator('#password').fill('fixture-password-only')
  await login.getByRole('button',{name:'Sign in',exact:true}).click()
  await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('test') === 'vue-login')
  await page.locator('html[data-lifeos-renderer="vue"] #dashboard .dash-score').waitFor()
  // A fresh session must not expose an unconfigured AI launcher. Provision the
  // provider through the real CSRF-protected save endpoint (which does not call
  // the provider), then reload so the workspace reads the session configuration.
  const ai = await page.request.get(new URL('/finance-analysis.php',base).href)
  assert.equal(ai.status(),200)
  const initialAi = await ai.json()
  assert.equal(initialAi.model,'')
  assert.equal(await page.locator('[data-lifeos-chat="vue"] .ac-launch').count(),0)
  const savedAi = await page.request.post(new URL('/finance-analysis.php',base).href, {
    headers:{'X-CSRF-Token':initialAi.csrf},
    data:{action:'save',baseUrl:'https://fixture.invalid/v1',model:'fixture-model',key:randomUUID()},
  })
  assert.equal(savedAi.status(),200)
  await page.reload()
  await page.locator('[data-lifeos-chat="vue"] .ac-launch').waitFor()
  await page.locator('nav a[href="#todo"]').click()
  const todo = page.locator('.lifeos-spa-todo')
  await todo.locator('#viewList button[data-view="inbox"]').waitFor({state:'attached'})
  const target = todo.locator('#quickTitle')
  const title = 'Signed-in Browser fixture ' + randomUUID()
  await target.fill(title)
  await target.press('Enter')
  await todo.getByText(title,{exact:true}).first().waitFor()
  await page.evaluate(() => window.appStorage.flush())
  await page.reload()
  await page.locator('.lifeos-spa-todo').getByText(title,{exact:true}).first().waitFor()
  await page.goto(new URL('/#/todo',base).href)
  await page.locator('html[data-lifeos-shell="spa"] .lifeos-spa-todo #quickTitle').waitFor()
  assert.equal(await page.locator('iframe#todo').count(),0)
  await page.locator('.lifeos-spa-todo #viewList button[data-view="inbox"]').waitFor({state:'attached'})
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
  console.log('Authenticated Laravel browser: Vue and no-JavaScript login, error and redirect, and framed and SPA Todo persistence.')
} finally {
  await browser.close()
}
