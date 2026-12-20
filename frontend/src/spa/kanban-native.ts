import { createKanbanModel } from 'virtual:lifeosScoped-kanban-controller'
import { retainRouteDialogs } from './retained-dialogs'

const key = 'kanban_boards_v1'
interface WorkspaceStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  mutateItem<T>(key: string, callback: unknown): Promise<T>
  mutateItems<T>(keys: string[], callback: unknown): Promise<T>
  csrfToken(): Promise<string>
}

export function mountNativeKanban(root: HTMLElement, options: {active: () => boolean; params: () => Record<string,string>; signal: AbortSignal}) {
  const view = root.ownerDocument.defaultView!
  const browser = view as unknown as Window & { appStorage: WorkspaceStorage; lifeOsI18n: {t(key: string): string} }
  const owner = root.ownerDocument
  const get = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>('#' + id)
  const {active, params, signal} = options
  const timers = new Set<number>()
  const dialogs = retainRouteDialogs(root)
  const listen = (target: EventTarget, name: string, fn: EventListener, opts?: AddEventListenerOptions | boolean) => {
    const cfg = typeof opts === 'boolean' ? { capture: opts } : opts
    target.addEventListener(name, event => { if (active() && !signal.aborted) fn(event) }, {...cfg, signal})
  }
  const storage = browser.appStorage
  let snapshot = storage.getItem(key)
  // The legacy model is local to this retained route. Refuse a stale regular
  // save instead of attaching the newer SPA cache revision to old board data.
  const guardedStorage = {
    ...storage,
    kanbanSnapshotIsCurrent: () => storage.getItem(key) === snapshot,
    setItem(name: string, value: string) {
      if (name !== key) { storage.setItem(name, value); return }
      if (storage.getItem(key) !== snapshot) throw new Error('Kanban state changed elsewhere.')
      snapshot = value
      storage.setItem(name, value)
    },
    async mutateItem<T>(name: string, callback: unknown) {
      const result = await storage.mutateItem<T>(name, callback)
      if (name === key) snapshot = storage.getItem(key)
      return result
    },
    async mutateItems<T>(names: string[], callback: unknown) {
      const result = await storage.mutateItems<T>(names, callback)
      if (names.includes(key)) snapshot = storage.getItem(key)
      return result
    },
  }
  const routeDocument = {
    getElementById: get,
    querySelector: root.querySelector.bind(root),
    querySelectorAll: root.querySelectorAll.bind(root),
    createElement: owner.createElement.bind(owner),
    get activeElement() { return root.contains(owner.activeElement) ? owner.activeElement : null },
    get visibilityState() { return active() ? owner.visibilityState : 'hidden' },
    documentElement: root,
    addEventListener: (name: string, handler: EventListener, opts?: AddEventListenerOptions | boolean) => listen(root, name, handler, opts),
  }
  const routeWindow = {
    lifeOsI18n: browser.lifeOsI18n,
    // These are read by the shared classic controllers, not copies of data.
    get lifeOsDates() { return (browser as Window & {lifeOsDates?: unknown}).lifeOsDates },
    get innerWidth() { return view.innerWidth },
    get innerHeight() { return view.innerHeight },
    addEventListener: (name: string, handler: EventListener, opts?: AddEventListenerOptions | boolean) => listen(view, name, handler, opts),
  }
  const model = createKanbanModel({
    document: routeDocument, window: routeWindow, appStorage: guardedStorage,
    setTimeout(fn, ms) {
      const id = view.setTimeout(() => { timers.delete(id); if (!signal.aborted) fn() }, ms)
      timers.add(id)
      return id
    },
  })
  let applied: string | undefined
  function navigateToCard() {
    if (!active() || signal.aborted) return
    const {board, card} = params()
    if (!board || !card) { applied = undefined; return }
    const link = JSON.stringify([board, card])
    if (applied === link) return
    const open = root.querySelector('dialog[open]')
    if (open || dialogs.hasSuspended()) return
    const selected = model.getBoard(board)
    const column = selected?.columns.find(column => column.cards.some(item => item.id === card))
    if (!column) return
    model.state.activeBoardId = board
    model.state.allProjects = false
    model.render()
    model.openCardModal({boardId:board, columnId:column.id, cardId:card})
    applied = link
  }
  function refreshWorkspace() {
    const raw = storage.getItem(key)
    if (raw === snapshot || root.querySelector('dialog[open], .inline-edit-input, .board-rename-input, .column-rename-input') || dialogs.hasSuspended()) return
    snapshot = raw
    model.loadState()
    model.render()
  }
  model.loadState()
  model.setupEventListeners()
  model.render()
  const tick = view.setInterval(() => { if (!signal.aborted && active()) model.checkCardReminders() }, 60000)
  for (const dialog of root.querySelectorAll('dialog')) {
    listen(dialog, 'close', () => { refreshWorkspace(); navigateToCard() })
  }
  listen(view, 'app-storage-change', () => { refreshWorkspace(); navigateToCard() })
  signal.addEventListener('abort', () => {
    view.clearInterval(tick)
    for (const timer of timers) view.clearTimeout(timer)
    timers.clear()
    dialogs.dispose()
  }, {once: true})
  return {
    activate() {
      if (!dialogs.hasSuspended()) applied = undefined
      refreshWorkspace(); dialogs.restore(); navigateToCard(); model.checkCardReminders()
    },
    deactivate() { dialogs.suspend() },
    navigateToCard,
  }
}
