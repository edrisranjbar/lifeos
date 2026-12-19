import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TodoRoute from '../src/spa/TodoRoute.vue'
import { hasReloadDraft } from '../src/spa/reload-guard'
import type { Todo } from '../src/spa/todo-model'

// Visual parity is exercised by Chromium against the production CSS.
vi.mock('../../public_html/todo/static/style.css?raw', () => ({default:''}))

const key = 'edi_todos_v1'
const now = new Date(2026,2,20,12)
let raw:string
let revision:string
let wrapper:VueWrapper
const write = vi.fn(async (given:string, next:string, expected:string|null) => {
  if (given!==key || revision!==expected) throw Object.assign(new Error('Stale'),{stateConflict:true})
  raw=next; revision+='x'
  window.dispatchEvent(new Event('app-storage-change'))
  return revision
})
const data = ():Todo => JSON.parse(raw)
const seed = (title='Original') => ({id:'one',title,notes:'',due:'',priority:'none',listId:null,done:false,createdAt:1,updatedAt:1,completedAt:null,subtasks:[]})
beforeEach(()=>{
  raw=JSON.stringify({tasks:[seed()],lists:[],view:'inbox',sort:'smart'}); revision='rev'; write.mockClear()
  localStorage.clear()
  vi.stubGlobal('appStorageReady',Promise.resolve())
  vi.stubGlobal('appStorage',{getItem:()=>raw,getRevision:()=>revision,writeChecked:write})
  vi.stubGlobal('lifeOsI18n',{t:(message:string,params:Record<string,unknown>={})=>message.replace(/\{(\w+)\}/g,(_,token:string)=>String(params[token]??'')),number:String,locale:()=> 'en-US'})
  vi.stubGlobal('lifeOsDates',{localDate:()=>new Date(now)})
  vi.stubGlobal('lifeOsRecordUuid',()=>crypto.randomUUID())
  vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener:vi.fn()}))
  vi.stubGlobal('confirm',()=>true)
})
afterEach(()=>{wrapper?.unmount();document.body.replaceChildren();vi.unstubAllGlobals()})
async function open(taskId?:string) {
  wrapper=mount(TodoRoute,{props:{active:true,taskId},attachTo:document.body})
  await flushPromises()
}
describe('Vue Todo route',()=>{
  it('moves a task into Completed and restores the same record', async () => {
    await open()
    const toggle = '[data-id="one"] [data-toggle]'
    await wrapper.get(toggle).setValue(true)
    await flushPromises()
    expect(data().tasks[0]).toMatchObject({id: 'one', done: true})
    expect(data().tasks[0].completedAt).toEqual(expect.any(Number))
    await wrapper.get('#doneSection ' + toggle).setValue(false)
    await flushPromises()
    expect(data().tasks).toEqual([expect.objectContaining({id: 'one', done: false, completedAt: null})])
    expect(write).toHaveBeenCalledTimes(2)
  })

  it('creates a list and task, sorts, opens details, safely renders authored text and edits subtasks',async()=>{
    await open()
    await wrapper.get('#newListBtn').trigger('click')
    await wrapper.get('#newListName').setValue('Planning')
    await wrapper.get('#newListForm').trigger('submit')
    await flushPromises()
    const list=data().lists[0]
    expect(list.name).toBe('Planning')
    const title='<img src=x> read'
    await wrapper.get('#quickTitle').setValue(title)
    await wrapper.get('#quickPriority').setValue('high')
    await wrapper.get('#quickAdd').trigger('submit')
    await flushPromises()
    const task=data().tasks.find(item=>item.title===title)!
    expect(task).toMatchObject({listId:list.id,priority:'high'})
    expect(wrapper.get('.task-title').text()).toBe(title)
    expect(wrapper.find('img').exists()).toBe(false)
    await wrapper.get('.task').trigger('click')
    await wrapper.get('#subtaskTitle').setValue('Step one')
    await wrapper.get('#subtaskAdd').trigger('submit')
    await flushPromises()
    await wrapper.get('#subtaskList input[type=checkbox]').setValue(true)
    await flushPromises()
    expect(data().tasks.find(item=>item.id===task.id)?.subtasks[0]).toMatchObject({title:'Step one',done:true})
    await wrapper.get('#sortSelect').setValue('title')
    await flushPromises()
    expect(data().sort).toBe('title')
  })

  it('retains drafts across routes and never retries an edit pinned to a stale revision',async()=>{
    await open('one')
    expect((wrapper.get('#detailTitle').element as HTMLTextAreaElement).value).toBe('Original')
    await wrapper.get('#quickTitle').setValue('Park me')
    await wrapper.setProps({active:false})
    expect(hasReloadDraft(document)).toBe(true)
    await wrapper.setProps({active:true})
    expect((wrapper.get('#quickTitle').element as HTMLInputElement).value).toBe('Park me')
    raw=JSON.stringify({...data(),tasks:[seed('Server copy')]});revision='other'
    await wrapper.get('#detailNotes').setValue('Preserve this text')
    await wrapper.get('#detailNotes').trigger('blur')
    await flushPromises()
    expect(wrapper.get('#saveStatus').attributes('data-state')).toBe('failed')
    expect(wrapper.get('#saveStatus').text()).toMatch(/Save conflict/)
    expect((wrapper.get('#detailNotes').element as HTMLTextAreaElement).value).toBe('Preserve this text')
    expect(data().tasks[0].title).toBe('Server copy')
    await wrapper.get('#saveStatus').trigger('click')
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('adopts newer clean canonical updates without rewriting storage and follows linked tasks', async()=>{
    await open('one')
    raw=JSON.stringify({...data(),tasks:[seed('Updated')]})
    revision='new'
    window.dispatchEvent(new Event('app-storage-change'))
    await flushPromises()
    expect((wrapper.get('#detailTitle').element as HTMLTextAreaElement).value).toBe('Updated')
    await wrapper.setProps({taskId:undefined})
    expect(wrapper.get('#taskDetail').attributes('hidden')).toBeDefined()
    expect(write).not.toHaveBeenCalled()
  })
})
