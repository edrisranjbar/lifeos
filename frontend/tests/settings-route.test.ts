import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import SettingsRoute from '../src/spa/SettingsView.vue'

let unmount: () => void
const stubDialog = () => {
  for (const method of ['showModal', 'close']) {
    if (!Object.hasOwn(HTMLDialogElement.prototype, method)) Object.defineProperty(HTMLDialogElement.prototype, method, { configurable:true, value: () => {} })
  }
  vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function(this: HTMLDialogElement) { this.open = true })
  vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function(this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')) })
}
afterEach(() => {
  unmount?.()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  for (const method of ['showModal', 'close']) Reflect.deleteProperty(HTMLDialogElement.prototype, method)
  vi.unstubAllGlobals()
  document.documentElement.removeAttribute('data-theme')
})
const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await nextTick() }
const change = (id: string, value: string) => {
  const field = get<HTMLInputElement>(id)
  field.value = value
  field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
}
async function mounting(role = 'admin', compatible = false) {
  stubDialog()
  const token = 'fixture-csrf'
  const storage = new Map()
  const canReloadForLanguage = vi.fn(async () => !document.querySelector('[data-lifeos-draft]'))
  const put = vi.fn(async (key, write) => { const next = await write({ csrf: token, revision: 3 }); storage.set(key, next.value) })
  vi.stubGlobal('lifeOsSpa', { canReloadForLanguage })
  vi.stubGlobal('appStorageReady', Promise.resolve())
  vi.stubGlobal('appStorage', { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value), flush: async () => {}, mutateItem: put })
  vi.stubGlobal('lifeOsI18n', { KEY: 'locale', t: (s: string, args: Record<string,string> = {}) => s.replace(/\{(.*?)\}/g, (text, key) => args[key] ?? text), lang: () => 'en', number: String, date: () => 'Jan 1', languages: [{ code: 'en', name: 'English' }, { code: 'fa', name: 'فارسی' }] })
  vi.stubGlobal('lifeOsDates', { timezoneKey: 'timezone', calendarKey: 'calendar', defaultTimezone: () => 'UTC', timezone: () => 'UTC' })
  vi.stubGlobal('lifeOsCurrency', { KEY: 'currency', list: [{ code: 'IRR', name: 'Toman', unit: 'Toman' }], current: () => ({ code: 'IRR' }) })
  const response = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
  const mail = { connected: true, imap: { host: 'mock.invalid', user: 'fixture@mock.invalid', hasPassword: true }, ai: compatible ? { provider: 'openai_compatible', model: 'test-model', baseUrl: 'https://api.example.com/v1', hasKey: true } : { provider: '', model: '', baseUrl: '', hasKey: false }, providers: compatible ? [{id:'openai_compatible',name:'Compatible'}] : [] }
  const request = vi.fn(async (path: string, opts?: RequestInit) => {
    if (path === '/credentials.php') return response({ csrf: token, user_id: 1, username: 'Example', role })
    if (path === '/users.php') return opts?.method === 'POST' ? response({ok:true}) : response({ csrf: token, current_user_id: 1, users: [{ id: 1, username: 'Example', role, active: true }, { id: 2, username: '<img> Other', role: 'user', active: false, created_at: '2026-01-01' }] })
    if (path === '/mail.php?view=settings') return response({ data: mail })
    if (path === '/state.php') return response({ revision: 4 })
    return new Response('', { status: 404 })
  })
  vi.stubGlobal('fetch', request)
  const active = ref(true)
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ render: () => h(SettingsRoute, { active: active.value, params: {} }) })
  app.mount(root)
  unmount = () => app.unmount()
  await vi.waitFor(() => expect(get('accountName').textContent).toBe('Example'))
  await settle()
  return { storage, active, request, put, canReloadForLanguage }
}

it('renders owner and member data as text and submits validated account changes through the existing CSRF API', async () => {
  const { request } = await mounting()
  expect(get('usersList').querySelector('img')).toBeNull()
  expect(get('usersList').textContent).toContain('<img> Other')
  expect(get('usersList').textContent).toContain('Owner')
  expect(get('usersList').textContent).toContain('Member')
  const manage = get('usersList').querySelector('button')!
  manage.click()
  await settle()
  expect(get<HTMLDialogElement>('userDialog').open).toBe(true)
  expect(get<HTMLInputElement>('userUsername').value).toBe('<img> Other')
  change('userUsername', 'Renamed')
  change('adminPassword', 'single-use-feedback')
  get('userForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
  await vi.waitFor(() => expect(get('usersMessage').textContent).toContain('Account updated.'))
  const [, opts] = request.mock.calls.find(([url, options]) => url === '/users.php' && options?.method === 'POST')!
  expect(opts?.headers).toMatchObject({ 'X-CSRF-Token': 'fixture-csrf' })
  expect(JSON.parse(String(opts?.body))).toMatchObject({ action: 'update', id: 2, username: 'Renamed', current_password: 'single-use-feedback', active: false, role: 'user' })
  expect(get<HTMLInputElement>('adminPassword').value).toBe('')
})

it('hides account management for members, guards language switches, and clears secrets on navigation', async () => {
  const { active, request, put, storage, canReloadForLanguage } = await mounting('user')
  expect(get('people').hidden).toBe(true)
  expect(request.mock.calls.some(([path]) => path === '/users.php')).toBe(false)
  change('currentPassword', 'fixture-password')
  change('imapPassword', 'mail-fixture-password')
  await nextTick()
  change('language', 'fa')
  await vi.waitFor(() => expect(get('preferenceMessage').textContent).toMatch(/open edits/))
  expect(canReloadForLanguage).toHaveBeenCalled()
  expect(put).not.toHaveBeenCalled()
  active.value = false
  await settle()
  expect(get<HTMLInputElement>('currentPassword').value).toBe('')
  expect(get<HTMLInputElement>('imapPassword').value).toBe('')
  active.value = true
  await settle()
  change('language', 'fa')
  await vi.waitFor(() => expect(storage.get('locale')).toBe('fa'))
  expect(request).toHaveBeenCalledWith('/state.php', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ key: 'locale', value: 'fa', revision: 3 }) }))
})


it('only advertises retained secrets for the original mailbox and AI endpoint', async () => {
  await mounting('admin', true)
  expect(get('imapPasswordSaved').hidden).toBe(false)
  expect(get('aiKeyNote').textContent).toContain('leave blank to keep')
  change('imapHost', 'new.example.com')
  change('aiBaseUrl', 'https://new.example.com/v1')
  await nextTick()
  expect(get('imapPasswordSaved').hidden).toBe(true)
  expect(get('aiKeyNote').textContent).not.toContain('leave blank to keep')
  change('imapHost', 'mock.invalid')
  change('imapUser', 'different@mock.invalid')
  await nextTick()
  expect(get('imapPasswordSaved').hidden).toBe(true)
})
