import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch, type Ref } from 'vue'

type Kind = '' | 'error' | 'success'
type Account = { id: string | number; username: string; role: string; active: boolean; created_at: string }
type Mail = { connected: boolean; imap: { host: string; user: string; hasPassword: boolean }; ai: { provider: string; model: string; baseUrl: string; hasKey: boolean }; providers: { id: string; name: string }[] }
type Revision = { csrf: string; revision: string | number }
type Config = {
  lifeOsI18n: { t: (s: string, args?: Record<string, string>) => string; number: (n: number) => string; date: (d: Date, opts: Intl.DateTimeFormatOptions) => string; KEY: string; lang: () => string; languages: { code: string; name: string }[]; apply?: (el: HTMLElement) => void }
  lifeOsDates: { timezoneKey: string; calendarKey: string; defaultTimezone: () => string; timezone: () => string }
  lifeOsCurrency: { KEY: string; list: { code: string; name: string; unit: string }[]; current: () => { code: string } }
  appStorage: { getItem: (key: string) => string | null; setItem: (key: string, value: string) => void; flush: () => Promise<void>; mutateItem: (key: string, mutate: (base: Revision) => Promise<{ value: string; revision: string | number }>) => Promise<void> }
}
type Due = { notificationsSupported: () => boolean; notificationsEnabled: () => boolean; enableNotifications: () => Promise<void>; disableNotifications: () => void }

export function useSettings(root: Ref<HTMLElement | undefined>, dialog: Ref<HTMLDialogElement | undefined>, active: () => boolean) {
  const w = window as unknown as Config
  const { lifeOsI18n: i18n, lifeOsDates: dates, lifeOsCurrency: currencyService, appStorage } = w
  const { t } = i18n
  const life = new AbortController()
  const view = ref('preferences')
  const sections = [['preferences', 'Preferences'], ['workspace-ai', 'AI settings'], ['email', 'Email'], ['account', 'My account'], ['people', 'Accounts'], ['about', 'About LifeOS']]
  const theme = ref(document.documentElement.dataset.theme || 'dark')
  const preferences = reactive({ ready: false, language: i18n.lang(), currency: '', timezone: '', timezoneDefault: '', timezoneInUse: '', calendar: 'gregorian' })
  const waiting = reactive({ language: false, currency: false, timezone: false, calendar: false, theme: false })
  const timezones = [...new Set(['UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? [])])]
  const currencies = computed(() => {
    const values = currencyService.list.map(item => [item.code, t(item.name) + ' (' + t(item.unit) + ')'])
    return preferences.currency && !values.some(([value]) => value === preferences.currency) ? [...values, [preferences.currency, preferences.currency]] : values
  })
  const messages = reactive<Record<string, { text: string; kind: Kind }>>({})
  const account = reactive({ name: '', role: '', available: false, failed: false, saving: false, signingOut: false })
  const credentials = reactive({ username: '', newPassword: '', confirmPassword: '', currentPassword: '' })
  const admin = computed(() => account.role === 'admin')
  const userId = ref<Account['id'] | null>(null)
  const users = ref<Account[]>([])
  const people = reactive({ ready: false, loading: false, retry: false, saving: false })
  const user = reactive({ editing: null as Account | null, username: '', password: '', confirm: '', adminPassword: '', active: true })
  const mailbox = ref<Mail>()
  const mail = reactive({ host: '', username: '', password: '', provider: '', model: '', baseUrl: '', key: '', busy: false, models: [] as { id: string; name: string }[] })
  const notify = reactive({ supported: true, ready: false, blocked: false, enabled: false, busy: false })
  const hasDraft = computed(() => Boolean(credentials.newPassword || credentials.confirmPassword || credentials.currentPassword ||
    credentials.username !== account.name || mail.password || mail.key ||
    (mailbox.value && (mail.host !== mailbox.value.imap.host || mail.username !== mailbox.value.imap.user ||
      mail.provider !== mailbox.value.ai.provider || mail.model !== mailbox.value.ai.model || mail.baseUrl !== mailbox.value.ai.baseUrl))))
  let due: Due | undefined
  let csrf = ''
  let frame = 0

  function status(key: string, text: string, kind: Kind = '') { messages[key] = { text: t(text), kind } }
  const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error)
  const initials = (name: string) => Array.from(name || '?').slice(0, 2).join('').toUpperCase()
  const roleName = (role: string) => t(role === 'admin' ? 'Administrator' : 'Member')
  function joined(value: string) {
    const date = new Date(String(value).replace(' ', 'T'))
    return Number.isNaN(date.getTime()) ? '' : t('Joined {date}', { date: i18n.date(date, { year: 'numeric', month: 'short', day: 'numeric' }) })
  }

  async function request<T>(url: string, body?: Record<string, unknown>): Promise<T> {
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET', redirect: 'error', cache: 'no-store', signal: life.signal,
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const data = await response.json().catch(() => { throw new Error(t('The server could not complete this request. Reload and try again.')) })
    if (!response.ok) {
      const message = typeof data.error === 'string' ? data.error : data.error?.message
      throw new Error(message ? t(message) : t('Could not complete the request.'))
    }
    return data
  }

  function syncTheme() { theme.value = document.documentElement.dataset.theme || 'dark' }
  function syncDates() {
    if (!waiting.timezone && !root.value?.querySelector('#timezone:focus')) {
      const saved = appStorage.getItem(dates.timezoneKey)
      preferences.timezone = saved && saved !== 'system' ? saved : ''
    }
    preferences.timezoneDefault = dates.defaultTimezone()
    preferences.timezoneInUse = dates.timezone()
    if (!waiting.calendar) preferences.calendar = appStorage.getItem(dates.calendarKey) === 'jalali' ? 'jalali' : 'gregorian'
  }

  async function writePref(key: string, value: string, fallback: string) {
    await appStorage.mutateItem(key, async ({ csrf: token, revision }) => {
      const response = await fetch('/state.php', { method: 'PUT', redirect: 'error', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token }, body: JSON.stringify({ key, value, revision }) })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw Object.assign(new Error(t(data.error || fallback)), { stateConflict: response.status === 409 })
      return { value, revision: data.revision }
    })
  }
  async function savePreference(key: 'language' | 'currency' | 'calendar' | 'timezone', event: Event) {
    const raw = (event.currentTarget as HTMLInputElement).value
    if (waiting[key]) return
    preferences[key] = raw
    waiting[key] = true
    const spa = window.lifeOsSpa
    try {
      if (key === 'language') {
        status('preference', 'Saving…')
        if (spa && !(await spa.canReloadForLanguage())) throw new Error(t('Finish or save your open edits before changing language.'))
        await writePref(i18n.KEY, raw, 'Unable to save the language.')
        if (!spa) window.location.reload()
        else status('preference', 'Language saved. It will switch when open edits are finished.')
      } else if (key === 'currency') {
        appStorage.setItem(currencyService.KEY, raw)
        await appStorage.flush()
        status('preference', 'Display currency saved.', 'success')
      } else {
        const value = key === 'timezone' ? raw.trim() || 'system' : raw
        if (key === 'timezone' && value !== 'system') new Intl.DateTimeFormat('en', { timeZone: value })
        await writePref(key === 'timezone' ? dates.timezoneKey : dates.calendarKey, value, 'Unable to save date preferences.')
        status('preference', key === 'timezone' ? 'Timezone saved.' : 'Calendar saved.', 'success')
      }
    } catch (error) {
      status('preference', error instanceof RangeError ? 'Enter an IANA timezone, like America/New_York.' : errorMessage(error), 'error')
      if (key === 'language') preferences.language = i18n.lang()
      if (key === 'currency') preferences.currency = currencyService.current().code
    } finally {
      waiting[key] = false
      if (key === 'timezone' || key === 'calendar') syncDates()
    }
  }

  async function setTheme(value: string) {
    if (waiting.theme) return
    waiting.theme = true
    try {
      for (const key of ['edi_os_theme', 'edifinance_theme', 'habittify_theme', 'edi_kanban_theme', 'edi_goals_theme', 'edi_notes_theme']) appStorage.setItem(key, value)
      document.documentElement.dataset.theme = value
      syncTheme()
      window.dispatchEvent(new CustomEvent('lifeos-theme-changed', { detail: value }))
      await appStorage.flush()
      status('preference', 'Appearance saved.', 'success')
    } catch (error) { status('preference', errorMessage(error), 'error') }
    finally { waiting.theme = false }
  }

  function travel(id: string) {
    view.value = id
    root.value?.querySelector('#' + CSS.escape(id))?.scrollIntoView()
  }
  function spy() {
    if (!active()) return
    if (frame) cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      const cards = Array.from(root.value?.querySelectorAll<HTMLElement>('.settings-card:not([hidden])') ?? [])
      const atBottom = innerHeight + scrollY >= document.documentElement.scrollHeight - 4
      const current = atBottom ? cards.at(-1) : cards.filter(card => card.getBoundingClientRect().top <= innerHeight * .3).at(-1) || cards[0]
      if (current) view.value = current.id
    })
  }

  async function loadUsers() {
    people.loading = true
    people.retry = false
    status('users', '')
    try {
      const data = await request<{ csrf: string; current_user_id: Account['id']; users: Account[] }>('/users.php')
      csrf = data.csrf
      userId.value = data.current_user_id
      users.value = data.users
      people.ready = true
    } catch (error) { people.retry = true; status('users', errorMessage(error), 'error') }
    finally { people.loading = false }
  }

  function setAccount(name: string) { account.name = name; credentials.username = name }
  async function loadAccount() {
    try {
      const data = await request<{ csrf: string; user_id: Account['id']; username: string; role: string }>('/credentials.php')
      csrf = data.csrf
      userId.value = data.user_id
      setAccount(data.username)
      account.role = data.role
      account.available = true
      void loadMail()
      if (admin.value) await loadUsers()
      spy()
    } catch (error) { account.failed = true; status('account', errorMessage(error), 'error') }
  }

  function erasePasswords() {
    credentials.newPassword = credentials.confirmPassword = credentials.currentPassword = ''
    mail.password = mail.key = ''
    user.password = user.confirm = user.adminPassword = ''
  }
  function resetUser() {
    user.editing = null
    user.username = user.password = user.confirm = user.adminPassword = ''
    user.active = true
  }
  async function openUser(person?: Account) {
    resetUser()
    user.editing = person ?? null
    user.username = person?.username ?? ''
    user.active = person?.active ?? true
    status('user', '')
    await nextTick()
    if (active() && !dialog.value?.open) dialog.value?.showModal()
    root.value?.querySelector<HTMLElement>('#userUsername')?.focus()
  }
  function closeUser() { if (!people.saving) dialog.value?.close() }
  function cancelUser(event: Event) { if (people.saving) event.preventDefault() }
  async function saveUser() {
    if (people.saving) return
    const action = user.editing ? 'update' : 'create'
    people.saving = true
    status('user', 'Saving…')
    try {
      await request('/users.php', { action, id: user.editing?.id, username: user.username.trim(), password: user.password, confirm_password: user.confirm, current_password: user.adminPassword, active: user.active, role: 'admin' })
      dialog.value?.close()
      await loadUsers()
      status('users', action === 'create' ? 'Account created. They can sign in with their own password.' : 'Account updated.', 'success')
    } catch (error) { status('user', errorMessage(error), 'error') }
    finally { people.saving = false; user.adminPassword = '' }
  }
  async function saveCredentials() {
    if (account.saving) return
    account.saving = true
    status('account', 'Saving…')
    try {
      const data = await request<{ csrf: string; username: string }>('/credentials.php', { new_username: credentials.username.trim(), new_password: credentials.newPassword, confirm_password: credentials.confirmPassword, current_password: credentials.currentPassword })
      csrf = data.csrf
      setAccount(data.username)
      credentials.newPassword = credentials.confirmPassword = credentials.currentPassword = ''
      if (admin.value) await loadUsers()
      status('account', 'Account updated. Your other sessions will need to sign in again.', 'success')
    } catch (error) { status('account', errorMessage(error), 'error') }
    finally { account.saving = false }
  }
  async function signOut() {
    if (account.signingOut) return
    account.signingOut = true
    status('signOut', 'Signing out…')
    try {
      const data = await request<{ ok: boolean }>('/logout.php', {})
      if (!data.ok) throw new Error(t('Could not sign out.'))
      window.location.assign('/login.php')
    } catch (error) { status('signOut', errorMessage(error), 'error'); account.signingOut = false }
  }

  async function mailRequest<T>(body?: Record<string, unknown>): Promise<T> {
    return (await request<{ data: T }>(body ? '/mail.php' : '/mail.php?view=settings', body)).data
  }
  async function loadMail() {
    try {
      const data = await mailRequest<Mail>()
      mailbox.value = data
      Object.assign(mail, { host: data.imap.host, username: data.imap.user, provider: data.ai.provider, model: data.ai.model, baseUrl: data.ai.baseUrl })
    } catch (error) { status('mail', errorMessage(error), 'error') }
  }
  function changeProvider() { mail.model = ''; mail.models = [] }
  async function loadModels() {
    if (mail.busy || !mailbox.value) return
    mail.busy = true
    status('mail', 'Loading models…')
    try {
      const { models } = await mailRequest<{ models: typeof mail.models }>({ action: 'models', ai_provider: mail.provider, ai_base_url: mail.baseUrl.trim(), ai_key: mail.key.trim() })
      mail.models = models
      status('mail', models.length ? t('{count} models available. Pick one from the Model field.', { count: i18n.number(models.length) }) : 'This provider listed no models; type a model ID instead.', models.length ? 'success' : '')
      if (active()) root.value?.querySelector<HTMLElement>('#aiModel')?.focus()
    } catch (error) { status('mail', errorMessage(error), 'error') }
    finally { mail.busy = false }
  }
  async function saveMail(event: Event) {
    if (mail.busy || !mailbox.value) return
    const form = event.currentTarget as HTMLFormElement
    if (!(form.elements.namedItem('imapHost') as HTMLInputElement)?.reportValidity() || !(form.elements.namedItem('imapUser') as HTMLInputElement)?.reportValidity()) return
    mail.busy = true
    status('mail', mailbox.value.connected ? 'Saving…' : 'Signing in to your mailbox…')
    try {
      mailbox.value = await mailRequest<Mail>({ action: 'save', imap_host: mail.host.trim(), imap_user: mail.username.trim(), imap_password: mail.password, ai_provider: mail.provider, ai_model: mail.model.trim(), ai_base_url: mail.baseUrl.trim(), ai_key: mail.key.trim() })
      mail.password = mail.key = ''
      Object.assign(mail, { host: mailbox.value.imap.host, username: mailbox.value.imap.user, provider: mailbox.value.ai.provider, model: mailbox.value.ai.model, baseUrl: mailbox.value.ai.baseUrl })
      status('mail', 'Email connected. Your inbox and summary appear on the Overview.', 'success')
    } catch (error) { status('mail', errorMessage(error), 'error') }
    finally { mail.busy = false }
  }
  async function disconnectMail() {
    if (mail.busy || !confirm(t('Disconnect this mailbox? The saved app password, AI key and summaries are deleted from LifeOS.'))) return
    mail.busy = true
    try {
      mailbox.value = await mailRequest<Mail>({ action: 'disconnect' })
      mail.password = mail.key = ''
      Object.assign(mail, { host: mailbox.value.imap.host, username: mailbox.value.imap.user, provider: mailbox.value.ai.provider, model: mailbox.value.ai.model, baseUrl: mailbox.value.ai.baseUrl })
      mail.models = []
      status('mail', 'Mailbox disconnected.', 'success')
    } catch (error) { status('mail', errorMessage(error), 'error') }
    finally { mail.busy = false }
  }

  function syncNotify() {
    if (!due) return
    notify.supported = due.notificationsSupported()
    notify.ready = true
    notify.blocked = notify.supported && Notification.permission === 'denied'
    notify.enabled = notify.supported && due.notificationsEnabled()
  }
  async function toggleNotify() {
    if (!due || notify.busy) return
    notify.busy = true
    try {
      if (due.notificationsEnabled()) due.disableNotifications()
      else await due.enableNotifications()
      status('preference', due.notificationsEnabled() ? 'Due-date notifications are on for this device.' : 'Due-date notifications are off.', 'success')
    } catch (error) { status('preference', errorMessage(error), 'error') }
    finally { notify.busy = false; syncNotify() }
  }

  const themeObserver = new MutationObserver(syncTheme)
  onMounted(async () => {
    if (root.value) i18n.apply?.(root.value)
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    for (const event of ['scroll', 'resize']) window.addEventListener(event, spy, { passive: true, signal: life.signal })
    window.addEventListener('lifeos-due-preference', syncNotify, { signal: life.signal })
    window.addEventListener('app-storage-change', () => { if (preferences.ready) { syncDates(); syncNotify() } }, { signal: life.signal })
    try {
      await window.appStorageReady
      if (life.signal.aborted) return
      preferences.currency = currencyService.current().code
      preferences.language = i18n.lang()
      syncDates()
      syncTheme()
      preferences.ready = true
    } catch { status('preference', 'Unable to load preferences. Reload to try again.', 'error') }
    if (life.signal.aborted) return
    void loadAccount()
    const alerts = new URL('/assets/due-alerts-model.mjs?v=native-due-1', location.origin)
    void import(/* @vite-ignore */ alerts.href).then((module: Due) => { due = module; syncNotify() }).catch(() => { notify.supported = false })
  })
  watch(active, value => {
    if (value) { spy(); syncNotify() }
    else { dialog.value?.close(); erasePasswords() }
  })
  onBeforeUnmount(() => { life.abort(); themeObserver.disconnect(); cancelAnimationFrame(frame); erasePasswords() })

  return { hasDraft, t, number: i18n.number, view, sections, travel, theme, preferences, waiting, timezones, currencies, languages: i18n.languages, messages, account, credentials, admin, userId, users, people, user, mailbox, mail, notify, initials, roleName, joined, savePreference, setTheme, loadUsers, openUser, closeUser, cancelUser, resetUser, saveUser, saveCredentials, signOut, changeProvider, loadModels, saveMail, disconnectMail, toggleNotify }
}
