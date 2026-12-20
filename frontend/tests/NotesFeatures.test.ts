import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { reactive } from 'vue'
import NotesDrawings from '../src/spa/knowledge/NotesDrawings.vue'
import NotesImages from '../src/spa/knowledge/NotesImages.vue'
import NotesMindMap from '../src/spa/knowledge/NotesMindMap.vue'
import type { Mind, NoteImage, Stroke } from '../src/spa/knowledge/notes-model'
let canvas:HTMLElement,toolsHost:HTMLElement,wrapper:VueWrapper
const t=(message:string)=>message
const viewport={x:10,y:20,scale:2}
const attrs=(e:Event,values:Record<string,unknown>)=>{for(const [key,value] of Object.entries(values))Object.defineProperty(e,key,{value});return e}
const pointer=(type:string,target:Element,x:number,y:number)=>target.dispatchEvent(attrs(new Event(type,{bubbles:true,cancelable:true}),{pointerId:1,button:0,clientX:x,clientY:y}))
beforeEach(()=>{
  canvas=document.createElement('main');toolsHost=document.createElement('div');document.body.append(canvas,toolsHost)
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({font:'',measureText:(s:string)=>({width:s.length*8}),drawImage:vi.fn()} as unknown as CanvasRenderingContext2D)
  vi.stubGlobal('confirm',()=>true)
})
afterEach(()=>{wrapper?.unmount();document.body.replaceChildren();vi.restoreAllMocks();vi.unstubAllGlobals()})

describe('Vue Notes board features',()=>{
  it('draws in world coordinates, flushes only on release, erases by hit and supports undo',async()=>{
    const strokes=reactive<Stroke[]>([])
    wrapper=mount(NotesDrawings,{props:{canvas,toolsHost,strokes,viewport,t,mode:'draw',active:true,layerZ:1000},attachTo:canvas})
    pointer('pointerdown',canvas,30,50);pointer('pointermove',canvas,40,60)
    await flushPromises()
    expect(strokes).toHaveLength(0)
    expect(wrapper.find('path[data-lifeos-draft]').exists()).toBe(true)
    pointer('pointerup',canvas,40,60);await flushPromises()
    expect(strokes[0].p).toEqual([10,15,15,20])
    expect(wrapper.emitted('changed')).toHaveLength(1)
    toolsHost.querySelector<HTMLButtonElement>('#eraserBtn')!.click()
    pointer('pointerdown',canvas,30,50);pointer('pointerup',canvas,30,50);await flushPromises()
    expect(strokes).toHaveLength(0)
    pointer('pointerdown',canvas,70,100);pointer('pointercancel',canvas,70,100);await flushPromises()
    expect(strokes).toHaveLength(0)
    expect(wrapper.emitted('draft')).toEqual([[true],[false],[true],[false],[true],[false]])
  })

  it('mounts keyed SVG edges, edits and grows a named child, moves one branch, and removes it',async()=>{
    const mind=reactive<Mind>({manual:false,nodes:[{id:'root',text:'Main',parent:null,color:'blue',x:40,y:20,w:95}]})
    wrapper=mount(NotesMindMap,{props:{canvas,toolsHost,mind,viewport,t,mode:'map',active:true},attachTo:canvas})
    const node=wrapper.get('[data-id=root]')
    await node.trigger('dblclick')
    const label=wrapper.get('[contenteditable]').element
    label.textContent='Main idea'
    await wrapper.get('[contenteditable]').trigger('keydown',{key:'Enter'})
    expect(mind.nodes[0].text).toBe('Main idea')
    await node.get('.mind-add').trigger('click')
    expect(mind.nodes).toHaveLength(1)
    const child=wrapper.get('[contenteditable]')
    child.element.textContent='New branch'
    await child.trigger('keydown',{key:'Enter'})
    expect(mind.nodes[1]).toMatchObject({text:'New branch',parent:'root',color:'blue'})
    expect(wrapper.get('#mindEdges path').element.namespaceURI).toBe('http://www.w3.org/2000/svg')
    pointer('pointerdown',node.element,40,40);pointer('pointermove',node.element,70,60);pointer('pointerup',node.element,70,60)
    expect(mind.nodes[0].x).toBe(55);expect(mind.manual).toBe(true)
    toolsHost.querySelector<HTMLButtonElement>('#mapDelete')!.click()
    expect(mind.nodes).toHaveLength(0)
    expect(wrapper.emitted('changed')).toHaveLength(4)
  })

  it('reencodes images with capped dimensions, then binds drag, resize and delete to Vue state',async()=>{
    const images=reactive<NoteImage[]>([])
    const bitmap={width:2800,height:1000,close:vi.fn()}
    vi.stubGlobal('createImageBitmap',async()=>bitmap)
    vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockReturnValue('data:image/webp;base64,ENCODED')
    wrapper=mount(NotesImages,{props:{canvas,images,viewport,t,mode:'board',active:true,nextZ:()=>9,sizeRemaining:()=>10000},attachTo:canvas})
    await (wrapper.vm as unknown as {addFiles(files:File[]):Promise<void>}).addFiles([new File(['fixture'],'image.png',{type:'image/png'})])
    await flushPromises()
    expect(images[0]).toMatchObject({w:400,h:143,z:9})
    const figure=wrapper.get('figure').element
    const x=images[0].x,y=images[0].y
    pointer('pointerdown',figure,60,80);pointer('pointermove',figure,100,120)
    expect(images[0]).toMatchObject({x:x+20,y:y+20})
    pointer('pointerup',figure,100,120)
    expect(images[0]).toMatchObject({x:x+32,y:y+32})
    const grip=wrapper.get('.resize-handle').element
    pointer('pointerdown',grip,60,80);pointer('pointermove',grip,140,80);pointer('pointerup',grip,140,80)
    expect(images[0]).toMatchObject({w:440,h:157})
    await wrapper.get('.delete-image').trigger('click')
    expect(images).toHaveLength(0);expect(bitmap.close).toHaveBeenCalledTimes(1)
  })
})
