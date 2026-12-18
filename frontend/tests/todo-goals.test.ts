import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Fragment, h, render } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const files = resolve(process.cwd(), 'tests/fixtures/standalone/public_html')
const read = (file: string) => readFileSync(resolve(files, file), 'utf8')
const element = <T extends HTMLElement = HTMLElement>(query: string) => {
  const match = document.querySelector<T>(query)
  if (!match) throw new Error(`Missing view control: ${query}`)
  return match
}
let saved: Map<string, string>
let listeners: Array<() => void>
const stubI18n = {
  t: (source: string, vars: Record<string, unknown> = {}) => source.replace(/\{(\w+)\}/g, (_match, key: string) => String(vars[key] ?? '')),
  number: (value: number) => String(value),
  locale: () => 'en-US',
  lang: () => 'en',
  apply: () => {},
}
const dates = {
  day: () => '2026-03-20',
  localDate: () => new Date(2026, 2, 20, 12),
}
function setItem<T>(key: string, value: T) { saved.set(key, JSON.stringify(value)) }
function getItem<T>(key: string): T { return JSON.parse(saved.get(key) || '{}') }
const htmlTools = { escapeHtml: (s: string) => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] || c)) }
const submit = (query: string) => element(query).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))

beforeEach(() => {
  listeners = []
  saved = new Map()
  vi.stubGlobal('appStorage', { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value), sync: async () => {} })
  vi.stubGlobal('appStorageReady', Promise.resolve())
  vi.stubGlobal('lifeOsVue', {h, render, Fragment})
  vi.stubGlobal('lifeOsI18n', stubI18n)
  vi.stubGlobal('lifeOsDates', dates)
  vi.stubGlobal('lifeOsHtml', htmlTools)
  vi.stubGlobal('lifeOsRecordUuid', () => crypto.randomUUID())
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }))
  vi.stubGlobal('setInterval', vi.fn())
  vi.stubGlobal('fetch', vi.fn(async () => ({ok:true, json: async () => ({ logs: {}, habits: [] })})))
  vi.stubGlobal('confirm', vi.fn(() => true))
})

afterEach(() => {
  listeners.forEach(unlisten => unlisten())
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function installView(route: 'todo' | 'goals') {
  // Use the real published shell (or its compiled Vue source) to guard the
  // stable DOM contract between the Vue outlets and the storage controllers.
  const source = read(route + '/index.html')
  const body = source.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] || ''
  const markup = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  document.body.innerHTML = markup
  if (route === 'todo') {
    const { mountTodo } = await import('./fixtures/standalone/public_html/todo/static/todo-controller.mjs')
    const controller = await mountTodo(document)
    if (controller) listeners.push(controller.dispose)
    return
  }
  if (route === 'goals') {
    new Function(read('../../../../../public_html/assets/goal-progress.js'))()
    vi.stubGlobal('LifeGoalProgress', (window as unknown as {LifeGoalProgress: unknown}).LifeGoalProgress)
    for (const dialog of document.querySelectorAll('dialog')) {
      dialog.showModal = () => { dialog.open = true }
      dialog.close = () => { dialog.open = false }
    }
  }
  const { mountGoals } = await import('./fixtures/standalone/public_html/goals/assets/scripts/goals-controller.mjs')
  const controller = await mountGoals(document)
  if (controller) listeners.push(controller.dispose)
}

describe('Vue-owned LifeOS Todo view', () => {
  it('pins the displayed revision, keeps the pending input across route switches and never retries a conflict', async () => {
    const source = read('todo/index.html')
    const root = document.createElement('div')
    root.innerHTML = source.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1]?.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '') || ''
    document.body.append(root)
    const key = 'edi_todos_v1'
    const setRecord = (title: string) => setItem(key, { tasks:[{id:'one',title,listId: null}] })
    setRecord('Original')
    let revision = 'old'
    let active = true
    const writeChecked = vi.fn(async () => { throw Object.assign(new Error('conflict'), {stateConflict:true}) })
    vi.stubGlobal('appStorage', { getItem: (key:string) => saved.get(key), getRevision: () => revision, writeChecked })
    const { mountTodo } = await import('./fixtures/standalone/public_html/todo/static/todo-controller.mjs')
    const mounted = await mountTodo(root, { native: true, active: () => active, taskId: 'one' })
    listeners.push(mounted!.dispose)
    const notes = element<HTMLTextAreaElement>('#detailNotes')
    notes.value = 'Draft'
    notes.dispatchEvent(new Event('input',{bubbles:true}))
    active = false
    mounted!.deactivate()
    revision = 'changed'
    setRecord('Remote change')
    window.dispatchEvent(new Event('app-storage-change'))
    active = true
    mounted!.activate()
    expect(notes.value).toBe('Draft')
    expect(element<HTMLTextAreaElement>('#detailTitle').value).toBe('Original')
    notes.dispatchEvent(new Event('blur'))
    await vi.waitFor(() => expect(element('#saveStatus').textContent).toContain('Save conflict'))
    expect(writeChecked).toHaveBeenCalledWith(key, expect.stringContaining('Draft'), 'old')
    element<HTMLButtonElement>('#saveStatus').click()
    expect(writeChecked).toHaveBeenCalledTimes(1)
    expect(notes.value).toBe('Draft')
  })

  it('creates, completes and restores canonical task records without rendering markup from titles', async () => {
    await installView('todo')
    const unsafeTitle = 'Review <img src=x onerror=alert(1)>'
    element<HTMLInputElement>('#quickTitle').value = unsafeTitle
    submit('#quickAdd')
    const row = element('#taskList .task')
    expect(row.querySelector('.task-title')?.textContent).toBe(unsafeTitle)
    expect(row.querySelector('img')).toBeNull()
    row.querySelector<HTMLButtonElement>('[data-open]')!.click()
    expect(element('#taskDetail').hidden).toBe(false)
    expect(element<HTMLTextAreaElement>('#detailTitle').value).toBe(unsafeTitle)
    element<HTMLInputElement>('#subtaskTitle').value = 'Inspect output'
    submit('#subtaskAdd')
    expect(element<HTMLInputElement>('#subtaskList input[type="text"]').value).toBe('Inspect output')
    expect(element('#taskList .task')).toBe(row)
    element<HTMLInputElement>('#taskList input[data-toggle]').click()
    expect(element('#doneList .task').classList.contains('done')).toBe(true)
    expect(getItem<{tasks:{done:boolean}[]}>('edi_todos_v1').tasks[0].done).toBe(true)
    element<HTMLButtonElement>('#toast button').click()
    expect(element('#taskList .task').classList.contains('done')).toBe(false)
    expect(getItem<{tasks:{done:boolean}[]}>('edi_todos_v1').tasks[0].done).toBe(false)
  })
})

describe('Vue-owned LifeOS Goals view', () => {
  it('keeps an open goal on route switches and preserves the local edit after a stale save', async () => {
    const key = 'edi_goals_v1'
    setItem(key, {goals: [{id:'g1', title:'Existing goal', category:'Study', tasks:[], measures:[]}]})
    let revision = 'shown'
    let active = true
    const writeChecked = vi.fn(async () => { throw Object.assign(new Error('stale'), {stateConflict:true}) })
    vi.stubGlobal('appStorage', { getItem:(id:string) => saved.get(id), getRevision:() => revision, writeChecked, sync:async () => {} })
    const { mountGoals } = await import('./fixtures/standalone/public_html/goals/assets/scripts/goals-controller.mjs')
    const source = read('goals/index.html')
    const root = document.createElement('div')
    root.innerHTML = source.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1]?.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '') || ''
    document.body.append(root)
    new Function(read('../../../../../public_html/assets/goal-progress.js'))()
    vi.stubGlobal('LifeGoalProgress', (window as unknown as {LifeGoalProgress: unknown}).LifeGoalProgress)
    for (const dialog of root.querySelectorAll('dialog')) {
      dialog.showModal = () => { dialog.open = true }
      dialog.close = () => { dialog.open = false }
    }
    const controller = await mountGoals(root, {native:true, active:() => active, goalId:'g1'})
    listeners.push(controller!.dispose)
    const detail = element<HTMLDialogElement>('#detailModal')
    expect(detail.open).toBe(true)
    active = false
    controller!.deactivate()
    expect(detail.open).toBe(false)
    active = true
    controller!.activate()
    expect(detail.open).toBe(true)
    const notes = element<HTMLTextAreaElement>('#goalNotes')
    revision = 'changed'
    notes.value = 'Local unsaved notes'
    notes.dispatchEvent(new Event('input',{bubbles:true}))
    await vi.waitFor(() => expect(root.querySelector('[role=alert]')?.textContent).toContain('changed in another client'))
    expect(writeChecked).toHaveBeenCalledWith(key, expect.stringContaining(notes.value), 'shown')
    expect(notes.value).toBe('Local unsaved notes')
  })

  it('keeps keyed checklist edits and completion in sync with cards and storage', async () => {
    const key = 'edi_goals_v1'
    setItem(key, {goals: [
      {id:'g1', title:'کتاب <img src=x>', category:'Study', priority:'high', tasks:[{id:'one', title:'Read', done:false},{id:'two', title:'Practice', done:false}], measures:[]},
    ]})
    await installView('goals')
    expect(document.querySelectorAll('#categoryFilter option[value=""]')).toHaveLength(1)
    const card = element('.goal-card')
    expect(card.querySelector('h3')?.textContent).toBe('کتاب <img src=x>')
    expect(card.querySelector('img')).toBeNull()
    expect(card.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0')
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(element<HTMLDialogElement>('#detailModal').open).toBe(true)
    const row = element('#tasksList [data-id="one"]')
    element<HTMLButtonElement>('#tasksList [data-id="one"] [data-move="1"]').click()
    expect(element('#tasksList li:first-of-type').dataset.id).toBe('two')
    expect(element('#tasksList [data-id="one"]')).toBe(row)
    element<HTMLButtonElement>('#tasksList [data-id="one"] .task-title-edit').click()
    const input = element<HTMLInputElement>('#tasksList .editing input[type="text"], #tasksList .editing input.task-edit-input')
    input.value = 'Read chapter 2'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(element('#tasksList [data-id="one"] .task-title-edit').textContent).toBe('Read chapter 2')
    element<HTMLInputElement>('#tasksList [data-id="one"] input[type="checkbox"]').click()
    expect(card.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('50')
    element<HTMLInputElement>('#tasksList [data-id="two"] input[type="checkbox"]').click()
    expect(element('.completed-section [role="progressbar"]').getAttribute('aria-valuenow')).toBe('100')
    expect(getItem<{goals:{tasks:{title:string,done:boolean}[]}[]}>(key).goals[0].tasks)
      .toEqual([{id:'two',title:'Practice',done:true},{id:'one',title:'Read chapter 2',done:true}])
  })

  it('updates validated numeric measures through the original goal storage contract', async () => {
    const key = 'edi_goals_v1'
    setItem(key, {goals: [
      {id:'g2', title:'Read a book', progressSource:'measure', tasks:[],
        measures:[{id:'m1', metric:'Pages <read>', target:200, unit:'pages', current:40}]},
    ]})
    await installView('goals', 'goals/assets/scripts/app.js')
    element('.goal-card').click()
    expect(element('#detailMeasures strong').textContent).toBe('Pages <read>')
    const input = element<HTMLInputElement>('#detailMeasures input')
    input.value = '-1'
    input.dispatchEvent(new Event('change', { bubbles: true }))
    expect(getItem<{goals:{measures:{current:number}[]}[]}>(key).goals[0].measures[0].current).toBe(40)
    input.value = '120'
    input.dispatchEvent(new Event('change', { bubbles: true }))
    expect(getItem<{goals:{measures:{current:number}[]}[]}>(key).goals[0].measures[0].current).toBe(120)
    expect(element('.goal-card [role="progressbar"]').getAttribute('aria-valuenow')).toBe('60')
  })

})
