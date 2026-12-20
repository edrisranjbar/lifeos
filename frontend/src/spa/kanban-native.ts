import { createKanbanModel } from 'virtual:lifeosScoped-kanban-controller'
import type { BoardInput } from './KanbanBoardEditor.vue'
import { retainRouteDialogs } from './retained-dialogs'

const key = 'kanban_boards_v1'
interface WorkspaceStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  mutateItem<T>(key: string, callback: unknown): Promise<T>
  mutateItems<T>(keys: string[], callback: unknown): Promise<T>
  csrfToken(): Promise<string>
}

export function mountNativeKanban(root: HTMLElement, options: {active: () => boolean; params: () => Record<string,string>; signal: AbortSignal; openBoardEditor(input: BoardInput): void}) {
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
  const fieldIds = ['cardTitle', 'cardDescription', 'cardPriority', 'cardDueDate', 'cardList', 'cardMembers',
    'cardCompleted', 'cardAttachmentUrl', 'cardComment'] as const
  type Draft = ReturnType<typeof captureDraft>
  const parked = new Map<string,{ data:Draft; baseline:string|null }>()
  const markParkedDrafts = () => root.toggleAttribute('data-lifeos-draft', parked.size > 0)
  let editor: { key:string; original:string; baseline:string|null; parked:boolean } | undefined
  let routeOwned: string | undefined
  const identity = (board?:string, card?:string) => board && card ? JSON.stringify([board, card]) : undefined
  // The legacy model is local to this retained route. Refuse a stale regular
  // save instead of attaching the newer SPA cache revision to old board data.
  let boardBaseline: string|null
  const guardedStorage = {
    ...storage,
    kanbanSnapshotIsCurrent: () => storage.getItem(key) === snapshot &&
      (!editor?.parked || !get<HTMLDialogElement>('cardModal')?.open || editor.baseline === snapshot),
    kanbanEditorOpened: openEditor,
    kanbanOpenBoardEditor(id: string|null) {
      refreshWorkspace()
      const board = id ? model.getBoard(id) : undefined
      if (id && !board) return
      boardBaseline = snapshot
      options.openBoardEditor({id:board?.id??'', name:board?.name??'', description:board?.description??'', background:board?.background??'default'})
    },
    setItem(name: string, value: string) {
      if (name !== key) { storage.setItem(name, value); return }
      if (!guardedStorage.kanbanSnapshotIsCurrent()) throw new Error('Kanban state changed elsewhere.')
      const previous = snapshot
      snapshot = value
      storage.setItem(name, value)
      if (editor?.baseline === previous) editor.baseline = value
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
  let retry: number | undefined
  let retiring = false
  const dialog = () => get<HTMLDialogElement>('cardModal')!
  const liveEditor = () => identity(model.state.cardModal.boardId, model.state.cardModal.cardId)
  const linkNow = () => identity(params().board, params().card)
  const slowMutation = () => model.state.moveCard?.busy || model.state.goalCard?.busy || model.state.uploadingAttachments

  function captureDraft() {
    return {
      fields: Object.fromEntries(fieldIds.map(id => {
        const input = get<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(id)
        return [id, input instanceof HTMLInputElement && input.type === 'checkbox' ? input.checked : input?.value ?? '']
      })),
      labels: structuredClone(model.state.draftLabelIds),
      checklists: structuredClone(model.state.draftChecklists),
      fieldsList: structuredClone(model.state.draftCustomFields),
      composers: [...root.querySelectorAll<HTMLTextAreaElement>('.checklist-item-composer textarea')].map((input,index) => ({
        id: model.state.draftChecklists[index]?.id, text: input.value, open: !input.closest<HTMLElement>('.checklist-item-composer')?.hidden,
      })),
      editingDescription: !get('cardDescription')?.hidden,
    }
  }

  function openEditor(board:string, card:string) {
    const key = identity(board, card)!
    const original = JSON.stringify(captureDraft())
    const prior = parked.get(key)
    editor = { key, original, baseline: prior ? prior.baseline : snapshot, parked: !!prior }
    routeOwned = undefined
    if (!prior) return
    parked.delete(key)
    markParkedDrafts()
    const draft = prior.data
    model.state.draftLabelIds = draft.labels
    model.state.draftChecklists = draft.checklists
    model.state.draftCustomFields = draft.fieldsList
    model.renderLabelOptions()
    model.renderChecklist()
    model.renderCustomFields()
    for (const id of fieldIds) {
      const field = get<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(id)
      const value = draft.fields[id]
      if (!field) continue
      if (field instanceof HTMLInputElement && field.type === 'checkbox') field.checked = Boolean(value)
      else field.value = String(value)
    }
    const description = get('cardDescription')
    const preview = get('cardDescriptionPreview')
    if (description && preview) {
      description.hidden = !draft.editingDescription
      preview.hidden = draft.editingDescription
      preview.textContent = String(draft.fields.cardDescription) || browser.lifeOsI18n.t('Add a more detailed description…')
    }
    const extra = get('cardExtra')
    if (extra && draft.fieldsList.length) extra.hidden = false
    const saveComment = get('saveCommentBtn')
    if (saveComment) saveComment.hidden = !String(draft.fields.cardComment).trim()
    const checklistInputs = root.querySelectorAll<HTMLTextAreaElement>('.checklist-item-composer textarea')
    for (const {id,text,open} of draft.composers) {
      const position = model.state.draftChecklists.findIndex(item => item.id === id)
      const input = checklistInputs[position]
      if (!input) continue
      input.value = text
      const composer = input.closest<HTMLElement>('.checklist-item-composer')
      const launcher = input.closest('.named-checklist')?.querySelector<HTMLElement>('.checklist-open-add')
      if (composer && launcher) { composer.hidden = !open; launcher.hidden = open }
    }
  }

  function parkCurrentEditor() {
    const current = liveEditor()
    if (!current || editor?.key !== current) return
    const data = captureDraft()
    if (editor.original !== JSON.stringify(data)) {
      parked.set(current, {data, baseline:editor.baseline})
      markParkedDrafts()
    }
  }

  function retireDifferentEditor(requested: string | undefined) {
    const current = liveEditor()
    if (!current || current === requested) return true
    if (!routeOwned && !requested) return true
    if (slowMutation()) {
      // Keep old async handlers out of a different card's controls. The modal
      // is parked out of the top layer; wait for its pending operation first.
      dialogs.suspend()
      if (retry === undefined) retry = view.setTimeout(() => {retry = undefined;navigateToCard()}, 100)
      return false
    }
    parkCurrentEditor()
    retiring = true
    try {
      for (const id of ['moveCardModal','goalCardModal']) get<HTMLDialogElement>(id)?.close()
      model.closeCardModal()
    } finally { retiring = false }
    editor = undefined
    routeOwned = undefined
    if (applied === current) applied = undefined
    return true
  }

  function navigateToCard() {
    if (!active() || signal.aborted || retiring) return
    const requested = linkNow()
    if (!retireDifferentEditor(requested)) return
    if (!requested) { applied = undefined; return }
    refreshWorkspace()
    if (liveEditor() === requested && (dialog().open || dialogs.hasSuspended())) {
      routeOwned = applied = requested
      return
    }
    if (applied === requested || root.querySelector('dialog[open]') || dialogs.hasSuspended()) return
    const {board, card} = params()
    const selected = model.getBoard(board)
    const column = selected?.columns.find(column => column.cards.some(item => item.id === card))
    if (!column) return
    model.state.activeBoardId = board
    model.state.allProjects = false
    model.render()
    model.openCardModal({boardId:board, columnId:column.id, cardId:card})
    routeOwned = applied = requested
  }
  function applyBoard(input: BoardInput, remove: boolean): boolean {
    const {t}=browser.lifeOsI18n
    const error = (message:string) => { model.showToast(t(message),'error'); return false }
    if (!active() || signal.aborted) return false
    if (boardBaseline !== storage.getItem(key)) return error('This document changed elsewhere. Copy your edits and reload.')
    const {boards,activeBoardId,allProjects} = model.state
    const entry = input.id ? model.getBoard(input.id) : undefined
    if (input.id && !entry) return error('Board not found')
    let next = {boards,activeBoardId,allProjects}
    let message = 'Board settings saved'
    if (remove) {
      if (!entry || boards.length <= 1) return error('Cannot delete the last board')
      if (!view.confirm(t('Delete this board and all its cards?'))) return false
      const kept = boards.filter(board => board.id !== entry.id)
      next = {...next,boards:kept,activeBoardId:activeBoardId === entry.id ? kept[0].id : activeBoardId}
      message = 'Board deleted'
    } else {
      const name = input.name.trim()
      if (!name) return error('Please enter a board name')
      const updates = {name,description:input.description.trim(),background:input.background}
      if (entry) next = {...next,boards:boards.map(board => board.id === entry.id ? {...board,...updates} : board)}
      else {
        const board = {...model.createBoard(name), ...updates}
        next = {boards:[...boards,board],activeBoardId:board.id,allProjects:false}
        message = 'Board created'
      }
    }
    try { guardedStorage.setItem(key, JSON.stringify(next)) }
    catch { return error('Unable to save board') }
    Object.assign(model.state,next)
    model.render()
    model.showToast(t(message),'success')
    return true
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
    if (retry !== undefined) view.clearTimeout(retry)
    for (const timer of timers) view.clearTimeout(timer)
    timers.clear()
    dialogs.dispose()
  }, {once: true})
  return {
    activate() {
      if (!dialogs.hasSuspended()) applied = undefined
      if (!retireDifferentEditor(linkNow())) return
      refreshWorkspace(); dialogs.restore(); navigateToCard(); model.checkCardReminders()
    },
    deactivate() { dialogs.suspend() },
    applyBoard,
    navigateToCard,
  }
}
