import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest'
import NotesRoute from '../src/spa/NotesRoute.vue'
import { parseBoard } from '../src/spa/knowledge/notes-model'

vi.mock('../../public_html/notes/static/style.css?raw',()=>({default:''}))
const key='edi_notes_v1'
const sticky=(id:string,title:string,body:string,x:number) => ({id,title,body,x,y:100,w:220,h:200,z:1,updated:1700000000000})
const initial=(body='# Original')=>({notes:[sticky('one','First',body,60),sticky('two','Second','Other card',340)],images:[],connections:[],strokes:[],mind:{nodes:[],manual:false}})
let canonical:string,revision:string
let wrapper:VueWrapper|undefined
let write:ReturnType<typeof vi.fn>
const t=(word:string, values:Record<string,unknown>={}) => word.replace(/\{(\w+)\}/g,(o,k)=>String(values[k]??o))
async function open() {
  const app=mount(NotesRoute,{attachTo:document.body,props:{active:true,params:{}}})
  wrapper=app
  await vi.waitFor(()=>expect(app.find('.sticky[data-id="one"]').exists()).toBe(true))
  return app
}
beforeEach(()=>{
  canonical=JSON.stringify(initial());revision='r1'
  write=vi.fn(async (_key:string,next:string,pinned:string)=>{
    if(pinned!==revision)throw Object.assign(Error('stale'),{stateConflict:true})
    canonical=next;revision+='x'
    window.dispatchEvent(new Event('app-storage-change'))
    return revision
  })
  vi.stubGlobal('appStorageReady',Promise.resolve())
  vi.stubGlobal('appStorage',{getItem:(k:string)=>k===key?canonical:null,getRevision:()=>revision,writeChecked:write,sync:async()=>{}})
  vi.stubGlobal('confirm',()=>true)
  vi.stubGlobal('lifeOsI18n',{t,number:String,locale:()=> 'en-US'})
  vi.stubGlobal('ResizeObserver',class {observe(){} disconnect(){}})
})
afterEach(()=>{wrapper?.unmount();wrapper=undefined;vi.unstubAllGlobals();vi.restoreAllMocks()})
describe('Native Vue Notes board',()=>{
  it('owns keyed editing, escaped Markdown and persistent connection keyboard controls',async()=>{
    const app=await open()
    const card=app.get('.sticky[data-id="one"]'), same=card.element
    await card.trigger('keydown',{key:'Enter'})
    const field=card.get<HTMLTextAreaElement>('.sticky-body')
    expect(field.attributes('hidden')).toBeUndefined()
    await field.setValue('**Typed** <em>literal</em>')
    await field.trigger('keydown',{key:'Escape'})
    expect(card.get('.markdown-preview strong').text()).toBe('Typed')
    expect(card.find('.markdown-preview em').exists()).toBe(false)
    expect(card.element).toBe(same)
    await app.get('.sticky[data-id="one"] .connect-note').trigger('click')
    await app.get('.sticky[data-id="two"]').trigger('keydown',{key:'Enter'})
    expect(app.find('#connectionsLayer .connection-hit').exists()).toBe(true)
    await vi.waitFor(()=>expect(JSON.parse(canonical).connections).toEqual([{a:'one',b:'two'}]))
    await app.get('#connectionsLayer .connection-hit').trigger('keydown',{key:' '})
    await vi.waitFor(()=>expect(JSON.parse(canonical).connections).toEqual([]))
  })
  it('makes note previews focusable and saves keyboard resizing only on confirmation',async()=>{
    const app=await open()
    const card=app.get<HTMLElement>('.sticky[data-id="one"]')
    const preview=card.get<HTMLElement>('.markdown-preview')
    expect(preview.attributes('tabindex')).toBe('0')
    preview.element.focus()
    expect(document.activeElement).toBe(preview.element)
    const resize=card.get<HTMLButtonElement>('button.resize-handle')
    expect(resize.attributes('aria-label')).toBe('Resize note')
    await resize.trigger('click',{detail:0})
    expect(resize.attributes('aria-pressed')).toBe('true')
    await resize.trigger('keydown',{key:'ArrowRight'})
    await resize.trigger('keydown',{key:'ArrowDown'})
    expect(card.element.style.width).toBe('252px')
    expect(card.element.style.height).toBe('232px')
    expect(write).not.toHaveBeenCalled()
    await resize.trigger('keydown',{key:'Escape'})
    expect(card.element.style.width).toBe('220px')
    expect(resize.attributes('aria-pressed')).toBe('false')
    await resize.trigger('click',{detail:0})
    await resize.trigger('keydown',{key:'ArrowRight'})
    await resize.trigger('click',{detail:0})
    await vi.waitFor(()=>expect(JSON.parse(canonical).notes[0]).toMatchObject({w:252,h:200}))
    expect(write).toHaveBeenCalledTimes(1)
  })
  it('does not render or search locked note content and can reveal only the selected card',async()=>{
    canonical=JSON.stringify({...initial(),notes:[{...sticky('one','Secret title','Secret body',60),secret:true}, initial().notes[1]]})
    const app=await open()
    const card=app.get('.sticky[data-id="one"]')
    expect(card.text()).not.toContain('Secret title')
    expect(card.find('textarea').exists()).toBe(false)
    await app.get<HTMLInputElement>('#searchInput').setValue('Secret body')
    expect(app.get('#notesCount').text()).toBe('0 of 2 match')
    await card.get('.reveal-note').trigger('click')
    expect(card.get('.markdown-preview').text()).toBe('Secret body')
    await app.setProps({active:false})
    expect(card.find('textarea').exists()).toBe(false)
  })
  it('adopts a clean remote revision and retains local edits on a stale attempt',async()=>{
    const app=await open()
    await app.setProps({active:false})
    revision='r2';canonical=JSON.stringify(initial('New server text'))
    window.dispatchEvent(new Event('app-storage-change'))
    await nextTick()
    expect(app.get('.sticky[data-id="one"] .markdown-preview').text()).toBe('Original')
    await app.setProps({active:true})
    await vi.waitFor(()=>expect(app.get('.sticky[data-id="one"] .markdown-preview').text()).toBe('New server text'))
    expect(write).not.toHaveBeenCalled()
    const card=app.get('.sticky[data-id="one"]')
    await card.trigger('keydown',{key:'Enter'})
    revision='r3'; canonical=JSON.stringify(initial('Concurrent update'))
    window.dispatchEvent(new Event('app-storage-change'))
    const input=card.get<HTMLTextAreaElement>('.sticky-body')
    await input.setValue('Keep my unsaved draft')
    await vi.waitFor(()=>expect(app.get('.notes-save-error').text()).toContain('changed elsewhere'))
    expect(write.mock.calls[0][2]).toBe('r2')
    expect(input.element.value).toBe('Keep my unsaved draft')
    expect(app.attributes('data-lifeos-draft')).toBe('true')
    expect(canonical).toContain('Concurrent update')
  })
  it('restores empty saved boards and prevents invalid graph cycles',()=>{
    const raw=JSON.stringify({notes:[],mind:{nodes:[{id:'a',parent:'b'},{id:'b',parent:'a'},{id:'c',parent:'missing'}],manual:true}})
    const board=parseBoard(raw)
    expect(board?.notes).toEqual([])
    expect(board?.mind.nodes.map(n=>n.parent)).toEqual([null,'a',null])
  })
})
