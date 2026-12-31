import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NotepadShare from '../src/spa/knowledge/NotepadShare.vue'
import SharedNote from '../src/shared/SharedNote.vue'
import RichDocument from '../src/spa/knowledge/RichDocument.vue'
import type { Editor } from '@tiptap/vue-3'
const t=(key:string)=>key
let wrapper:VueWrapper|undefined
const response=(value:unknown,status=200)=>({ok:status>=200&&status<300,status,json:async()=>value})
const note={id:'grant-opaque',mode:'read',note:{id:'note-1',title:'Private shared title',body:'**Hello**\n<script>alert(1)</script>',format:'markdown',updatedAt:123},revision:'a'.repeat(64)}
beforeEach(()=>{
  history.replaceState(null,'','/shared-note')
  HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
  HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new Event('close'))}
})
afterEach(()=>{wrapper?.unmount();wrapper=undefined;vi.unstubAllGlobals();sessionStorage.clear();history.replaceState(null,'','/')})
describe('Owner note sharing dialog',()=>{
  it('creates a read-only link for one note, never includes note contents, and can revoke',async()=>{
    let grants:unknown[]=[]
    const fetcher=vi.fn(async(_path:string,init:RequestInit)=>{
      if(init.method==='GET')return response({csrf:'csrf-fixture',grants,emailAvailable:false})
      const body=JSON.parse(String(init.body))
      if(body.action==='create'){
        const grant={id:'g-one',kind:'link',mode:'read',status:'active'}
        grants=[grant];return response({grant,token:'a'.repeat(64)})
      }
      grants=[];return response({ok:true})
    })
    vi.stubGlobal('fetch',fetcher)
    const prepare=vi.fn(async()=>true)
    const app=mount(NotepadShare,{attachTo:document.body,props:{active:true,noteId:'one',noteTitle:'Share only me',prepare,t}})
    wrapper=app
    await (app.vm as unknown as {open():Promise<void>}).open()
    expect(prepare).toHaveBeenCalledOnce()
    expect(app.get('#shareEmail').attributes('disabled')).toBeDefined()
    await app.get('.share-primary').trigger('click')
    await vi.waitFor(()=>expect(app.find('.share-url').exists()).toBe(true))
    expect((app.get('.share-url').element as HTMLInputElement).value).toContain('/shared-note#token=')
    expect(fetcher.mock.calls.find(([,init])=>init.method==='POST')?.[1]).toEqual(expect.objectContaining({
      body:JSON.stringify({action:'create',noteId:'one',mode:'read'}),
      headers:expect.objectContaining({'X-CSRF-Token':'csrf-fixture'})
    }))
    expect(fetcher.mock.calls[0][0]).toBe('/notepad-shares.php?note=one')
    await app.get('.share-grants li button').trigger('click')
    await vi.waitFor(()=>expect(app.text()).toContain('Access revoked.'))
    expect(app.find('.share-url').exists()).toBe(false)
    expect(JSON.parse(String(fetcher.mock.calls.filter(([,init])=>init.method==='POST').at(-1)?.[1].body))).toEqual({action:'revoke',id:'g-one'})
  })
  it('offers email invitations only if configured and never handles invitation secret',async()=>{
    const fetcher=vi.fn(async(_path:string,init:RequestInit)=>init.method==='POST'
      ?response({grant:{id:'g',kind:'email',mode:'edit',status:'pending',email:'reader@example.test'}})
      :response({csrf:'f',grants:[],emailAvailable:true}))
    vi.stubGlobal('fetch',fetcher)
    const app=mount(NotepadShare,{attachTo:document.body,props:{active:true,noteId:'one',noteTitle:'Note',prepare:async()=>true,t}})
    wrapper=app;await (app.vm as unknown as {open():Promise<void>}).open()
    await app.get('#shareMode').setValue('edit')
    await app.get('#shareEmail').setValue('reader@example.test')
    await app.get('.share-email-form').trigger('submit')
    await vi.waitFor(()=>expect(app.text()).toContain('Invitation sent.'))
    expect(JSON.parse(String(fetcher.mock.calls.find(([,init])=>init.method==='POST')?.[1].body))).toEqual({action:'create',noteId:'one',mode:'edit',email:'reader@example.test'})
    expect(app.find('.share-url').exists()).toBe(false)
  })
})
describe('Shared-note isolated page',()=>{
  it('reads with a fragment secret using only POST and safely renders readonly text',async()=>{
    history.replaceState(null,'','/shared-note#token='+ 'b'.repeat(64))
    const fetcher=vi.fn(async(_path:string,init:RequestInit)=>response(init.method==='GET'?{csrf:'g',authenticated:false}:note))
    vi.stubGlobal('fetch',fetcher)
    const app=mount(SharedNote,{attachTo:document.body});wrapper=app
    await vi.waitFor(()=>expect(app.find('.tiptap').exists()).toBe(true))
    expect(app.get('.tiptap').attributes('contenteditable')).toBe('false')
    expect(app.get('.tiptap strong').text()).toBe('Hello')
    expect(app.find('.tiptap script').exists()).toBe(false)
    expect(app.find('.shared-footer').exists()).toBe(false)
    expect(fetcher.mock.calls.map(([path])=>path)).toEqual(['/shared-note.php','/shared-note.php'])
    expect(JSON.parse(String(fetcher.mock.calls[1][1].body))).toEqual({action:'read',token:'b'.repeat(64)})
  })
  it('saves only a single revision-pinned note and keeps the local draft after conflict',async()=>{
    history.replaceState(null,'','/shared-note#token='+ 'b'.repeat(64))
    const fetcher=vi.fn(async(_path:string,init:RequestInit)=> {
      if(init.method==='GET')return response({csrf:'g',authenticated:false})
      return JSON.parse(String(init.body)).action==='update'?response({error:'Saved data changed elsewhere.'},409):response({...note,mode:'edit'})
    })
    vi.stubGlobal('fetch',fetcher)
    const app=mount(SharedNote,{attachTo:document.body});wrapper=app
    await vi.waitFor(()=>expect(app.find('.tiptap').exists()).toBe(true))
    await app.get('#sharedTitle').setValue('Changed title')
    const editor=app.findComponent(RichDocument).vm.editor as Editor
    editor.commands.setContent('Draft',{contentType:'markdown'})
    await app.get('.shared-footer button').trigger('click')
    await vi.waitFor(()=>expect(app.get('.shared-error').text()).toContain('Saved data changed elsewhere.'))
    expect((app.get('#sharedTitle').element as HTMLInputElement).value).toBe('Changed title')
    expect(app.get('.tiptap').text()).toBe('Draft')
    expect(app.get('.shared-footer button').attributes('disabled')).toBeDefined()
    const update=JSON.parse(String(fetcher.mock.calls.at(-1)?.[1].body))
    expect(update).toEqual({action:'update',token:'b'.repeat(64),revision:note.revision,title:'Changed title',body:expect.any(String),format:'rich'})
    expect(JSON.parse(update.body)).toMatchObject({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Draft'}]}]})
  })


  it('updates an editable shared note with revision and adopts the new persisted version',async()=>{
    history.replaceState(null,'','/shared-note#token='+ 'b'.repeat(64))
    const fetcher=vi.fn(async(_path:string,init:RequestInit)=>{
      if(init.method==='GET')return response({csrf:'g',authenticated:false})
      const input=JSON.parse(String(init.body))
      if(input.action==='update')return response({...note,mode:'edit',revision:'c'.repeat(64),note:{...note.note,title:input.title,body:input.body,format:input.format}})
      return response({...note,mode:'edit'})
    })
    vi.stubGlobal('fetch',fetcher)
    const app=mount(SharedNote,{attachTo:document.body});wrapper=app
    await vi.waitFor(()=>expect(app.find('.tiptap').exists()).toBe(true))
    await app.get('#sharedTitle').setValue('Updated shared title')
    const editor=app.findComponent(RichDocument).vm.editor as Editor
    editor.commands.setContent('Updated shared body',{contentType:'markdown'})
    await app.get('.shared-footer button').trigger('click')
    await vi.waitFor(()=>expect(app.get('.shared-footer p').text()).toBe('Saved'))
    expect(app.get('.tiptap').text()).toBe('Updated shared body')
    expect(app.get('.tiptap').attributes('contenteditable')).toBe('true')
    expect(app.get('.shared-footer button').attributes('disabled')).toBeDefined()
    const payload=JSON.parse(String(fetcher.mock.calls.at(-1)?.[1].body))
    expect(payload).toEqual({action:'update',token:'b'.repeat(64),revision:note.revision,title:'Updated shared title',body:expect.any(String),format:'rich'})
    expect(JSON.parse(payload.body)).toMatchObject({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Updated shared body'}]}]})
  })
  it('renders persisted rich note formatting for a link recipient without editing or exposing raw JSON',async()=>{
    history.replaceState(null,'','/shared-note#token='+ 'b'.repeat(64))
    const richBody=JSON.stringify({type:'doc',content:[{type:'paragraph',content:[{type:'text',marks:[{type:'textStyle',attrs:{fontFamily:'Arial',fontSize:'18pt'}},{type:'bold'}],text:'Visual rich content'}]}]})
    const fetcher=vi.fn(async(_path:string,init:RequestInit)=>response(init.method==='GET'?{csrf:'g',authenticated:false}:{...note,note:{...note.note,format:'rich',body:richBody}}))
    vi.stubGlobal('fetch',fetcher)
    const app=mount(SharedNote,{attachTo:document.body});wrapper=app
    await vi.waitFor(()=>expect(app.find('.tiptap').exists()).toBe(true))
    expect(app.get('.tiptap').attributes('contenteditable')).toBe('false')
    expect(app.get('.tiptap strong').text()).toBe('Visual rich content')
    const styled=app.get('.tiptap span[style]')
    expect(styled.attributes('style')).toContain('font-family')
    expect(styled.attributes('style')).toContain('18pt')
    expect(app.get('.tiptap').text()).not.toContain('fontFamily')
  })
  it('burns email invite from the browser URL once claimed and only uses the opaque account-bound ID',async()=>{
    history.replaceState(null,'','/shared-note#invite='+ 'c'.repeat(64))
    const fetcher=vi.fn(async(_path:string,init:RequestInit)=>response(init.method==='GET'?{csrf:'g',authenticated:true}:note))
    vi.stubGlobal('fetch',fetcher)
    const app=mount(SharedNote,{attachTo:document.body});wrapper=app
    await vi.waitFor(()=>expect(app.text()).toContain('Accept invitation'))
    expect(fetcher.mock.calls).toHaveLength(1)
    await app.get('.primary').trigger('click')
    await vi.waitFor(()=>expect(app.find('.tiptap').exists()).toBe(true))
    expect(location.hash).toBe('#id=grant-opaque')
    expect(JSON.parse(String(fetcher.mock.calls[1][1].body))).toEqual({action:'claim',token:'c'.repeat(64)})
    expect(sessionStorage.getItem('lifeos-note-invite-return')).toBeNull()
  })
})
