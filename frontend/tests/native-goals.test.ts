import { afterEach, expect, test, vi } from 'vitest'
import { createApp, defineComponent, h, ref } from 'vue'
import Goals from '../src/spa/GoalsRoute.vue'
import { readFileSync } from 'node:fs'

vi.mock('../../public_html/goals/assets/styles/style.css?raw', () => ({ default:'' }))
vi.mock('../src/spa/classic', () => ({ loadClassicScript:async () => {} }))
let dispose = () => {}
afterEach(() => {
  dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

function setup() {
  const goalsKey = 'edi_goals_v1', draftsKey = 'edi_goals_drafts_v1'
  const data = new Map([[goalsKey,JSON.stringify({ version:5,goals:[
    {id:'remote',title:'Existing goal',category:'Daily',notes:'Old notes',target:10,current:4,metric:'Pages',cadence:{weekly:3},tasks:[]},
    {id:'linked',title:'Read daily',progressSource:'habit',habitProgress:{habitId:'17',habitName:'Reading',targetDays:4},startDate:'2026-12-16',deadline:'2026-12-20',tasks:[]},
  ] })],[draftsKey,'{}']])
  const revs = new Map([[goalsKey,'one'],[draftsKey,'initial']])
  const writes: Array<[string, string, string | null]> = []
  let nextId = 0
  vi.stubGlobal('lifeOsDates',{day:() => '2026-12-20'})
  vi.stubGlobal('lifeOsRecordUuid',() => 'record-' + ++nextId)
  vi.stubGlobal('lifeOsI18n',{
    t:(label:string, values:Record<string,string> = {}) => label.replace(/\{([^}]+)\}/g,(part,key) => values[key] ?? part),
    number:String, date:(day:Date) => day.toLocaleDateString('en'),
  })
  vi.stubGlobal('appStorageReady',Promise.resolve())
  const checked = vi.fn(async (key:string,value:string,rev:string|null) => {
    writes.push([key,value,rev])
    if (rev !== revs.get(key)) throw Object.assign(new Error('Conflict'),{stateConflict:true})
    data.set(key,value); revs.set(key,'rev-' + writes.length)
    window.dispatchEvent(new Event('app-storage-change'))
    return revs.get(key)
  })
  vi.stubGlobal('appStorage',{getItem:(key:string) => data.get(key), getRevision:(key:string) => revs.get(key),sync:async () => {},writeChecked:checked})
  const habitFetch = vi.fn(async (url: string) => ({ok:true,json:async () => url.includes('route=logs')
    ? {logs:{'2026-12-16':[17],'2026-12-18':[17],'2026-12-21':[17]}}
    : {habits:[{id:17,name:'Reading'}]}}))
  vi.stubGlobal('fetch',habitFetch)
  const source = readFileSync('../public_html/assets/goal-progress.js','utf8')
  Function(source)()
  vi.stubGlobal('confirm',() => true)
  const active = ref(true), params = ref<Record<string,string>>({})
  const host = document.createElement('section')
  document.body.append(host)
  const app = createApp(defineComponent(() => () => h(Goals,{active:active.value,params:params.value})))
  app.mount(host)
  dispose = () => app.unmount()
  for (const dialog of host.querySelectorAll('dialog')) {
    dialog.showModal = () => { dialog.open = true }
    dialog.close = () => { dialog.open = false }
  }
  const find = <T extends HTMLElement = HTMLElement>(selector:string) => host.querySelector<T>(selector)!
  const click = (selector:string) => find<HTMLButtonElement>(selector).click()
  const input = (selector:string,value:string,event = 'input') => {
    const element = find<HTMLInputElement>(selector)
    element.value = value
    element.dispatchEvent(new Event(event,{bubbles:true}))
  }
  const next = () => click('#nextStepBtn')
  const enter = (selector:string) => find(selector).dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))
  const read = () => JSON.parse(data.get(goalsKey)!)
  const when = (predicate:()=>unknown) => vi.waitFor(() => expect(predicate()).toBeTruthy())
  const settle = () => new Promise(resolve => setTimeout(resolve,0))
  const server = (newNotes:string,broadcast = true) => {
    const current = read()
    current.goals.find((g:{id:string}) => g.id === 'remote').notes = newNotes
    data.set(goalsKey,JSON.stringify(current)); revs.set(goalsKey,newNotes)
    if (broadcast) window.dispatchEvent(new Event('app-storage-change'))
  }
  return {active, params, find, click, input, next, enter, read, when, settle, server, checked, data, draftsKey}
}

test('Goals restores a retained wizard and commits checklist CRUD, keyboard reordering, notes, and completion', async () => {
  const {active,find,click,input,next,enter,read,when,settle,data,draftsKey} = setup()
  await when(() => !find<HTMLButtonElement>('#newGoalBtn').disabled)
  click('#newGoalBtn')
  await when(() => find<HTMLDialogElement>('#wizardModal').open)
  next(); await when(() => find('#wizardError').textContent?.includes('Give your goal a title'))
  input('#gTitle','Read <one> book'); enter('#gTitle'); await settle()
  next(); await settle()
  input('#taskTitle','Read first chapter'); enter('#taskTitle'); await settle()
  input('#taskTitle','Read second chapter'); enter('#taskTitle'); await settle()
  click('#taskPreview [data-task-index="1"] [data-action="up"]')
  active.value = false
  await when(() => !find<HTMLDialogElement>('#wizardModal').open)
  expect(find('.lifeos-spa-goals').hasAttribute('data-lifeos-draft')).toBe(true)
  active.value = true
  await when(() => find<HTMLDialogElement>('#wizardModal').open)
  expect(find<HTMLInputElement>('#taskPreview [data-task-index="0"] input').value).toBe('Read second chapter')
  click('#closeWizard')
  await when(() => !find<HTMLDialogElement>('#wizardModal').open)
  await when(() => JSON.parse(data.get(draftsKey)!).new?.step === 2)
  click('#newGoalBtn')
  await when(() => find<HTMLDialogElement>('#wizardModal').open)
  next(); await settle(); next(); await settle()
  click('#wizardSubmit')
  await when(() => read().goals.length === 3)
  const saved = read().goals.at(-1)
  expect(read().version).toBe(5)
  expect(saved.tasks.map((task:{title:string}) => task.title)).toEqual(['Read second chapter','Read first chapter'])
  await when(() => find(`[data-id="${saved.id}"] h3`).textContent === 'Read <one> book')
  enter(`[data-id="${saved.id}"]`)
  await when(() => find<HTMLDialogElement>('#detailModal').open)
  input('#goalNotes','Chapters tracked')
  click('#tasksList [data-task-index="0"] .task-title-edit')
  await when(() => find('#tasksList .editing input.task-edit-input'))
  input('#tasksList .editing input.task-edit-input','Read chapter 2')
  enter('#tasksList .editing input.task-edit-input')
  await when(() => read().goals.at(-1).tasks[0].title === 'Read chapter 2')
  click('#tasksList [data-task-index="0"] input[type="checkbox"]')
  click('#bumpProgressBtn')
  await when(() => find('#progressLabel').textContent === '100%')
  await when(() => find('#completedGoalsHeading')?.textContent?.includes('Completed'))
  expect(read().goals.at(-1).notes).toBe('Chapters tracked')
  click('#deleteGoalBtn')
  await when(() => read().goals.length === 2)
})

test('Goals deep links use habit milestones, adopts clean remote changes, and preserves a stale edit', async () => {
  const {params,find,input,read,when,server,checked,click,settle} = setup()
  const clickCloseAndReopen = () => { click('#closeDetail'); window.dispatchEvent(new Event('app-storage-change'));click('[data-id="remote"]') }
  params.value = {goal:'linked'}
  await when(() => find<HTMLDialogElement>('#detailModal').open && find('#progressLabel').textContent === '50%')
  expect(find('#habitMilestones .reached')?.textContent).toContain('1 days')
  expect(find<HTMLAnchorElement>('#habitMilestones a').getAttribute('href')).toBe('/habittify/')
  params.value = {}
  await when(() => !find<HTMLDialogElement>('#detailModal').open)
  params.value = {goal:'remote'}
  await when(() => find('#detailTitle')?.textContent === 'Existing goal')
  server('Clean revision')
  await when(() => find<HTMLTextAreaElement>('#goalNotes').value === 'Clean revision')
  expect(checked).not.toHaveBeenCalled()
  input('#detailMeasures input','5')
  server('While numeric draft is pending')
  await settle()
  expect(find<HTMLInputElement>('#detailMeasures input').value).toBe('5')
  expect(find<HTMLTextAreaElement>('#goalNotes').value).toBe('Clean revision')
  expect(checked).not.toHaveBeenCalled()
  // Reopen after a newer clean revision and verify an ordinary numeric save.
  clickCloseAndReopen()
  await when(() => find<HTMLTextAreaElement>('#goalNotes').value === 'While numeric draft is pending')
  input('#detailMeasures input','5','change')
  await when(() => read().goals[0].measures?.[0]?.current === 5)
  expect(read().goals[0].cadence).toEqual({weekly:3})
  server('Concurrent revision',false)
  input('#goalNotes','Local unsaved edit')
  await when(() => find('.section-error')?.textContent?.includes('changed in another client'))
  expect(find<HTMLTextAreaElement>('#goalNotes').value).toBe('Local unsaved edit')
  expect(read().goals[0].notes).toBe('Concurrent revision')
  expect(find('.lifeos-spa-goals').hasAttribute('data-lifeos-draft')).toBe(true)
})

test('SMART wizard keeps independent targets and computes aggregate progress across measures', async () => {
  const {find,click,input,next,read,when,settle} = setup()
  await when(() => !find<HTMLButtonElement>('#newGoalBtn').disabled)
  click('#newGoalBtn')
  await when(() => find<HTMLDialogElement>('#wizardModal').open)
  input('#gTitle','Track multiple study measures')
  next(); await settle()
  input('#gProgressSource','measure','change')
  input('#wizardMeasures .measure-editor:nth-child(1) [data-measure="metric"]','Hours')
  input('#wizardMeasures .measure-editor:nth-child(1) [data-measure="target"]','20')
  input('#wizardMeasures .measure-editor:nth-child(1) [data-measure="current"]','10')
  click('#addMeasureBtn'); await settle()
  input('#wizardMeasures .measure-editor:nth-child(2) [data-measure="metric"]','Books')
  input('#wizardMeasures .measure-editor:nth-child(2) [data-measure="target"]','5')
  input('#wizardMeasures .measure-editor:nth-child(2) [data-measure="current"]','5')
  for (let i = 0; i < 3; i++) { next(); await settle() }
  click('#wizardSubmit')
  await when(() => read().goals.at(-1)?.measures?.length === 2)
  const goal = read().goals.at(-1)
  expect(goal.tasks).toEqual([])
  expect(goal.measures.map(({target,current}:{target:number,current:number}) => [target,current])).toEqual([[20,10],[5,5]])
  await when(() => find(`[data-id="${goal.id}"] .goal-card-pct`)?.textContent === '75%')
})
