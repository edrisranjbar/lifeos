import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NotepadRoute from '../src/spa/NotepadRoute.vue'
import RichDocument from '../src/spa/knowledge/RichDocument.vue'
import type { Editor } from '@tiptap/vue-3'
import { htmlDocument } from '../src/spa/knowledge/notepad-model'

vi.mock('../../public_html/notepad/static/style.css?raw', () => ({default: ''}))

const noteKey = 'edi_notepad_v1'
const note = (id:string, title:string, body:string, format = 'markdown') => ({ id,title,body,format,updatedAt:1 })
const documentFor = (...notes:ReturnType<typeof note>[]) => JSON.stringify({notes,activeId:notes[0].id,sort:'manual'})
let canonical:string
let revision:string
let sync:ReturnType<typeof vi.fn>
let writeChecked:ReturnType<typeof vi.fn>
let mutateItem:ReturnType<typeof vi.fn>
let wrapper:VueWrapper | undefined
const t = (key:string, params:Record<string,unknown> = {}) => key.replace(/\{(\w+)\}/g,(a,k) => String(params[k] ?? a))
const richEditor = (app:VueWrapper) => app.findComponent(RichDocument).vm.editor as Editor
const docText = (app:VueWrapper) => app.get('#notepadInput').text()
const openRoute = async () => {
  const result = mount(NotepadRoute, {attachTo: document.body, props:{active:true,params:{}}})
  wrapper = result
  await vi.waitFor(() => expect(result.find('#notepadInput').exists()).toBe(true))
  return result
}
beforeEach(() => {
  revision = 'r1'
  canonical = documentFor(note('one','First <strong>literal</strong>','# Hello'), note('two','Second','Second body'))
  sync = vi.fn(async () => {})
  writeChecked = vi.fn(async (_key:string, value:string, pinned:string) => {
    if (pinned !== revision) throw Object.assign(Error('stale revision'),{stateConflict:true})
    canonical = value
    revision += 'x'
    window.dispatchEvent(new Event('app-storage-change'))
    return revision
  })
  mutateItem = vi.fn(async (_key:string, callback:(c:{csrf:string; revision:string}) => Promise<{value:string;revision:string}>) => {
    const result = await callback({csrf:'fixture-csrf',revision})
    canonical = result.value
    revision = result.revision
    return canonical
  })
  vi.stubGlobal('lifeOsI18n',{ t, number: String, locale: () => 'en-US' })
  vi.stubGlobal('appStorageReady',Promise.resolve())
  vi.stubGlobal('appStorage',{getItem:(k:string) => k === noteKey ? canonical : null,getRevision:()=>revision,writeChecked,mutateItem,sync})
  vi.stubGlobal('confirm',vi.fn(() => true))
  vi.stubGlobal('matchMedia',() => ({matches:false,addEventListener(){},removeEventListener(){}}))
  vi.spyOn(HTMLDialogElement.prototype,'showModal' in HTMLDialogElement.prototype ? 'showModal' : 'setAttribute')
  HTMLDialogElement.prototype.showModal = function() { this.setAttribute('open','') }
  HTMLDialogElement.prototype.close = function() { this.removeAttribute('open'); this.dispatchEvent(new Event('close')) }
})
afterEach(() => { wrapper?.unmount(); wrapper = undefined; vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Vue SPA Notepad', () => {
  it('uses one editable document page without format or view mode controls',async () => {
    localStorage.removeItem('lifeos-notepad-sidebar')
    const app = await openRoute()
    expect(app.get('.notepad-workspace').exists()).toBe(true)
    expect(app.get('#fullscreenNote').exists()).toBe(true)
    expect(app.get('#editorShell').attributes('data-view')).toBe('write')
    expect(app.get('#notesSidebar').attributes('hidden')).toBeDefined()
    expect(app.get('.document-toolbar [data-md="bold"]').exists()).toBe(true)
    expect(app.find('#noteFormat').exists()).toBe(false)
    expect(app.find('.view-switch').exists()).toBe(false)
    expect(app.find('.preview-pane').exists()).toBe(false)
    expect(app.get('#notepadInput h1').text()).toBe('Hello')
    await app.get('#toggleNotes').trigger('click')
    expect(app.get('#notesSidebar').attributes('hidden')).toBeUndefined()
    expect(app.get('.outline-entries button').text()).toBe('Hello')
    expect(app.find('.note-tab-preview').exists()).toBe(false)
    expect(app.find('.note-tab-meta').exists()).toBe(false)
    await app.get('.outline-entries button').trigger('click')
    expect(richEditor(app).state.selection.from).toBe(1)
    expect(docText(app)).toBe('Hello')
    expect(writeChecked).not.toHaveBeenCalled()
    await app.get('#toggleNotes').trigger('click')
    expect(app.get('#notesSidebar').attributes('hidden')).toBeDefined()
    localStorage.removeItem('lifeos-notepad-sidebar')
  })
  it('keeps VDOM-owned tabs stable while editing, reorders and deletes without copying content',async () => {
    const app = await openRoute()
    const first = app.get('[data-open-note="one"]').element
    expect(first.querySelector('strong')).toBeNull()
    expect(first.textContent).toContain('<strong>literal</strong>')
    if(app.get('#notesSidebar').attributes('hidden') !== undefined) await app.get('#toggleNotes').trigger('click')
    await app.get('[data-open-note="two"]').trigger('click')
    await vi.waitFor(() => expect(docText(app)).toBe('Second body'))
    await app.get('[data-note-options="two"]').trigger('click')
    await app.get('[data-note-id="two"] [data-move-note="up"]').trigger('click')
    expect(app.get('#noteTabs').element.firstElementChild?.getAttribute('data-note-id')).toBe('two')
    await app.get('[aria-controls="noteFilters"]').trigger('click')
    await app.get<HTMLInputElement>('#noteSearch').setValue('hello')
    expect(app.get('[data-note-id="two"]').attributes('hidden')).toBeDefined()
    await app.get<HTMLInputElement>('#noteSearch').setValue('')
    await app.get('[data-note-options="two"]').trigger('click')
    await app.get('[data-delete-note="two"]').trigger('click')
    await vi.waitFor(() => expect(JSON.parse(canonical).notes).toHaveLength(1))
    await vi.waitFor(() => expect(docText(app)).toBe('Hello'))
    expect(app.get('[data-open-note="one"]').element).toBe(first)
    expect(JSON.parse(canonical).notes[0].body).toBe('# Hello')
  })
  it('renders formatted text directly and saves rich JSON without exposing its markers',async () => {
    canonical = documentFor(note('one','First','Hello world'), note('two','Other','Second body'))
    const app = await openRoute()
    const editor = richEditor(app)
    editor.commands.setTextSelection({from:1,to:6})
    await app.get('[data-md="bold"]').trigger('click')
    await vi.waitFor(() => expect(app.get('#notepadInput strong').text()).toBe('Hello'))
    expect(docText(app)).toBe('Hello world')
    expect(docText(app)).not.toContain('**')
    await vi.waitFor(() => expect(JSON.parse(JSON.parse(canonical).notes[0].body).content[0].content[0].marks).toContainEqual({type:'bold'}))
    await app.get('[data-open-note="two"]').trigger('click')
    await vi.waitFor(() => expect(docText(app)).toBe('Second body'))
    await app.get('[data-open-note="one"]').trigger('click')
    await vi.waitFor(() => expect(app.get('#notepadInput strong').text()).toBe('Hello'))
    expect(docText(app)).toBe('Hello world')
  })
  it('persists table rows and columns, image, font and font size across note reopen',async () => {
    canonical=documentFor(note('one','First','Hello'),note('two','Other','Second body'))
    const app=await openRoute()
    const editor=richEditor(app)
    editor.commands.setTextSelection({from:1,to:6})
    await app.get('.document-font-select').setValue('Georgia')
    await app.get('.document-size-select').setValue('24pt')
    expect(app.get('#notepadInput span').attributes('style')).toContain('Georgia')
    expect(app.get('#notepadInput span').attributes('style')).toContain('24pt')
    editor.commands.setTextSelection(6)
    await app.get('[data-md="table"]').trigger('click')
    await vi.waitFor(()=>expect(app.get('#notepadInput table').findAll('tr')).toHaveLength(3))
    editor.commands.insertContent('Cell contents')
    await app.get('[data-md="row-after"]').trigger('click')
    await app.get('[data-md="col-after"]').trigger('click')
    expect(app.get('#notepadInput table').findAll('tr')).toHaveLength(4)
    expect(app.get('#notepadInput table tr').findAll('th,td')).toHaveLength(4)
    expect(docText(app)).toContain('Cell contents')
    await app.get('[data-md="row-delete"]').trigger('click')
    await app.get('[data-md="col-delete"]').trigger('click')
    expect(app.get('#notepadInput table').findAll('tr')).toHaveLength(3)
    expect(app.get('#notepadInput table tr').findAll('th,td')).toHaveLength(3)
    editor.commands.focus('end')
    editor.commands.createParagraphNear()
    const base64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5mQAAAAASUVORK5CYII='
    const png=Uint8Array.from(atob(base64),c=>c.charCodeAt(0))
    const close=vi.fn()
    vi.stubGlobal('createImageBitmap',vi.fn(async()=>({width:1,height:1,close})))
    vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:vi.fn()} as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockReturnValue('data:image/png;base64,'+base64)

    const input=app.findComponent(RichDocument).vm as unknown as {insertImage(f:File):Promise<void>}
    await input.insertImage(new File([png],'test.png',{type:'image/png'}))
    expect(app.get('#notepadInput img').attributes('src')).toBe('data:image/png;base64,'+base64)
    expect(close).toHaveBeenCalledOnce()
    expect(()=>editor.commands.insertContent('<img src="https://example.test/track.png">')).toThrow('Invalid HTML content')
    expect(()=>editor.commands.insertContent('<img src="data:image/png;base64,'+base64+'">')).toThrow('Invalid HTML content')
    expect(app.get('#notepadInput').findAll('img')).toHaveLength(1)

    await input.insertImage(new File(['<svg onload="alert(1)"></svg>'],'bad.svg',{type:'image/svg+xml'}))
    expect(app.get('#notepadInput').findAll('img')).toHaveLength(1)
    await vi.waitFor(()=>expect(JSON.parse(canonical).notes[0].format).toBe('rich'))
    await app.get('[data-open-note="two"]').trigger('click')
    await vi.waitFor(()=>expect(docText(app)).toBe('Second body'))
    await app.get('[data-open-note="one"]').trigger('click')
    await vi.waitFor(()=>expect(app.get('#notepadInput').findAll('img')).toHaveLength(1))
    expect(app.get('#notepadInput span').attributes('style')).toContain('Georgia')
    expect(app.get('#notepadInput span').attributes('style')).toContain('24pt')
  })
  it('fails closed on an invalid incoming rich revision without writing stale content',async () => {
    const good=JSON.stringify({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Good'}]}]})
    const bad=JSON.stringify({type:'doc',content:[{type:'image',attrs:{src:'https://example.test/track.png'}}]})
    const editorComponent=mount(RichDocument,{attachTo:document.body,props:{body:good,format:'rich',active:true,label:'Document',t}})
    wrapper=editorComponent
    await vi.waitFor(()=>expect(editorComponent.get('#notepadInput').text()).toBe('Good'))
    await editorComponent.setProps({body:bad})
    expect(editorComponent.get('#notepadInput').text()).toBe('')
    await editorComponent.setProps({active:false})
    await editorComponent.setProps({active:true})
    expect((editorComponent.vm.editor as Editor).isEditable).toBe(false)
    editorComponent.vm.format('bold')
    expect(editorComponent.emitted('change')).toBeUndefined()
    await editorComponent.setProps({body:good})
    expect((editorComponent.vm.editor as Editor).isEditable).toBe(true)
    expect(editorComponent.get('#notepadInput').text()).toBe('Good')
  })
  it('preserves existing formats and never executes raw HTML from a note',async () => {
    canonical = documentFor(note('one','First','# Title\n- [ ] Task\n<a>literal</a>'), note('two','Code','<script>alert(1)</script>', 'html'))
    const app = await openRoute()
    expect(app.get('#notepadInput h1').text()).toBe('Title')
    expect(app.find('#notepadInput input[type=checkbox]').exists()).toBe(true)
    expect(docText(app)).toContain('<a>literal</a>')
    expect(app.find('#notepadInput a').exists()).toBe(false)
    expect(writeChecked).not.toHaveBeenCalled()
    await app.get('[data-open-note="two"]').trigger('click')
    const editor = app.get<HTMLTextAreaElement>('#notepadInput')
    expect(editor.element.value).toBe('<script>alert(1)</script>')
    expect(app.get('.md-toolbar').attributes('hidden')).toBeDefined()
    expect(app.find('iframe').exists()).toBe(false)
    expect(htmlDocument(editor.element.value)).toContain("script-src 'none'")
    await editor.setValue('<p>Existing HTML source edited safely</p>')
    await editor.trigger('blur')
    await vi.waitFor(() => expect(JSON.parse(canonical).notes[1].body).toBe('<p>Existing HTML source edited safely</p>'))
    expect(JSON.parse(canonical).notes[1].format).toBe('html')
  })
  it('adopts a clean remote update on activation but never rebases a conflicted draft',async () => {
    const app = await openRoute()
    await app.setProps({active:false})
    canonical = documentFor(note('one','First','Remote update'))
    revision = 'r2'
    window.dispatchEvent(new Event('app-storage-change'))
    await nextTick()
    expect(docText(app)).toBe('Hello')
    await app.setProps({active:true})
    await vi.waitFor(() => expect(docText(app)).toBe('Remote update'))
    expect(sync).toHaveBeenCalledOnce()
    richEditor(app).commands.setContent('Keep typed draft',{contentType:'markdown'})
    revision = 'r3'
    canonical = documentFor(note('one','First','Other client edit'))
    window.dispatchEvent(new Event('app-storage-change'))
    await vi.waitFor(() => expect(app.get('#saveStatus').attributes('data-state')).toBe('failed'))
    expect(writeChecked.mock.calls[0]).toEqual([noteKey, expect.stringContaining('Keep typed draft'), 'r2'])
    expect(canonical).toContain('Other client edit')
    expect(docText(app)).toBe('Keep typed draft')
    expect(app.attributes('data-lifeos-draft')).toBe('true')
  })
  it('previews saved history and restores through the canonical CSRF/revision mutation',async () => {
    const changed = documentFor(note('one','First','Restored'))
    const date = '2025-01-01T00:00:00.000Z'
    const request = vi.fn(async (path:string, init:RequestInit) => {
      let response:unknown
      if (init.method === 'POST') response = {value:changed, revision:'r2'}
      else if (path.includes('?revision=')) response = {id:'v1',created_at:date,note:{title:'First',body:'Restored'}}
      else if (path.includes('?note=')) response = {revisions:[{id:'v1',created_at:date}]}
      else response = {documents:[{note_id:'one',title:'First'}]}
      return {ok:true,json:async () => response}
    })
    vi.stubGlobal('fetch',request)
    const app = await openRoute()
    await app.get('#noteHistory').trigger('click')
    await vi.waitFor(() => expect(app.find('[data-revision="v1"]').exists()).toBe(true))
    await app.get('[data-revision="v1"]').trigger('click')
    await vi.waitFor(() => expect(app.get<HTMLTextAreaElement>('.revision-detail textarea').element.value).toBe('Restored'))
    await app.get('.revision-restore').trigger('click')
    await vi.waitFor(() => expect(docText(app)).toBe('Restored'))
    expect(request.mock.calls.find(([,options]) => options.method === 'POST')).toEqual(['/notepad-history.php',expect.objectContaining({
      body:'{"revision":"v1","expectedRevision":"r1"}',headers:expect.objectContaining({'X-CSRF-Token':'fixture-csrf'}),
    })])
  })
})
