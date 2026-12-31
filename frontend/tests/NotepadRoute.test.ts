import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NotepadRoute from '../src/spa/NotepadRoute.vue'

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
  it('keeps the full-width document workspace, collapsible sidebar and fullscreen controls in the Vue route',async () => {
    const app = await openRoute()
    expect(app.get('.notepad-workspace').exists()).toBe(true)
    expect(app.get('#notesSidebar').exists()).toBe(true)
    expect(app.get('#fullscreenNote').exists()).toBe(true)
    const sidebar = app.get('#notesSidebar')
    await app.get('#toggleNotes').trigger('click')
    await nextTick()
    expect(sidebar.attributes('hidden')).toBeDefined()
    await app.get('#toggleNotes').trigger('click')
    await nextTick()
    expect(sidebar.attributes('hidden')).toBeUndefined()
  })

  it('keeps VDOM-owned tabs stable while editing, reorders and deletes without copying content',async () => {
    const app = await openRoute()
    const first = app.get('[data-open-note="one"]').element
    expect(first.querySelector('strong')).toBeNull()
    expect(first.textContent).toContain('<strong>literal</strong>')
    const editor = app.get<HTMLTextAreaElement>('#notepadInput')
    await app.get('[data-open-note="two"]').trigger('click')
    expect(editor.element.value).toBe('Second body')
    await app.get('[data-note-id="two"] [data-move-note="up"]').trigger('click')
    expect(app.get('#noteTabs').element.firstElementChild?.getAttribute('data-note-id')).toBe('two')
    await app.get<HTMLInputElement>('#noteSearch').setValue('hello')
    expect(app.get('[data-note-id="two"]').attributes('hidden')).toBeDefined()
    await app.get<HTMLInputElement>('#noteSearch').setValue('')
    await app.get('[data-delete-note="two"]').trigger('click')
    await vi.waitFor(() => expect(JSON.parse(canonical).notes).toHaveLength(1))
    expect(editor.element.value).toBe('# Hello')
    expect(app.get('[data-open-note="one"]').element).toBe(first)
    expect(JSON.parse(canonical).notes[0].body).toBe('# Hello')
  })
  it('renders checklists and preview formats with a permanently sandboxed HTML document',async () => {
    const app = await openRoute()
    const editor = app.get<HTMLTextAreaElement>('#notepadInput')
    await editor.setValue('# Title\n- [ ] Task\n<a>literal</a>')
    expect(app.get('#notepadPreview h1').text()).toBe('Title')
    expect(app.find('#notepadPreview a').exists()).toBe(false)
    await app.get<HTMLInputElement>('#notepadPreview [data-task-line]').setValue(true)
    expect(editor.element.value).toContain('- [x] Task')
    await app.get<HTMLSelectElement>('#noteFormat').setValue('html')
    const frame = app.get<HTMLIFrameElement>('#htmlPreview')
    expect(frame.attributes('sandbox')).toBe('')
    expect(frame.attributes('referrerpolicy')).toBe('no-referrer')
    expect(frame.element.srcdoc).toContain("script-src 'none'")
    expect(app.get('#notepadPreview').attributes('hidden')).toBeDefined()
    await app.get('[data-view="preview"]').trigger('click')
    expect(app.get('#editorShell').attributes('data-view')).toBe('preview')
  })
  it('adopts a clean remote update on activation but never rebases a conflicted draft',async () => {
    const app = await openRoute()
    const editor = app.get<HTMLTextAreaElement>('#notepadInput')
    await app.setProps({active:false})
    canonical = documentFor(note('one','First','Remote update'))
    revision = 'r2'
    window.dispatchEvent(new Event('app-storage-change'))
    await nextTick()
    expect(editor.element.value).toBe('# Hello')
    await app.setProps({active:true})
    await vi.waitFor(() => expect(editor.element.value).toBe('Remote update'))
    expect(sync).toHaveBeenCalledOnce()
    await editor.setValue('Keep typed draft')
    revision = 'r3'
    canonical = documentFor(note('one','First','Other client edit'))
    window.dispatchEvent(new Event('app-storage-change'))
    await editor.trigger('blur')
    await vi.waitFor(() => expect(app.get('#saveStatus').attributes('data-state')).toBe('failed'))
    expect(writeChecked.mock.calls[0]).toEqual([noteKey, expect.stringContaining('Keep typed draft'), 'r2'])
    expect(canonical).toContain('Other client edit')
    expect(editor.element.value).toBe('Keep typed draft')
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
    await vi.waitFor(() => expect(app.get<HTMLTextAreaElement>('#notepadInput').element.value).toBe('Restored'))
    expect(request.mock.calls.find(([,options]) => options.method === 'POST')).toEqual(['/notepad-history.php',expect.objectContaining({
      body:'{"revision":"v1","expectedRevision":"r1"}',headers:expect.objectContaining({'X-CSRF-Token':'fixture-csrf'}),
    })])
  })
})
