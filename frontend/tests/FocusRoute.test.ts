import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import FocusRoute from '../src/spa/FocusRoute.vue'
import FocusSoundtrack from '../src/spa/FocusSoundtrack.vue'
import { FOCUS_KEY, normalizeFocus, type FocusState } from '../src/spa/focus-model'

const day1 = '2026-12-20', day2 = '2026-12-21'
const midnight = Date.parse('2026-12-20T20:30:00Z')
let wrapper:VueWrapper
let wire:string|null,revision:string|null
const write=vi.fn(async(key:string,next:string,expected:string|null)=>{
  if(key!==FOCUS_KEY||expected!==revision)throw Object.assign(Error('stale'),{stateConflict:true})
  wire=next; revision=(revision??'')+'-new'
  window.dispatchEvent(new Event('app-storage-change'))
  return revision
})
const now=()=>Date.now()
const seeded=(overrides:Partial<FocusState>={}) => JSON.stringify({...normalizeFocus(null),...overrides})
const setStorage=(value:string)=>{wire=value;revision='rev'}
const read=():FocusState=>JSON.parse(wire!)
const translator=(s:string,args:Record<string,unknown>={})=>s.replace(/\{([^}]+)\}/g,(_,key:string)=>String(args[key]??''))
beforeEach(()=>{
  wire=null; revision=null;write.mockClear()
  vi.useFakeTimers({toFake:['Date','setInterval','clearInterval']}); vi.setSystemTime(midnight-10000)
  vi.stubGlobal('appStorageReady',Promise.resolve())
  vi.stubGlobal('appStorage',{getItem:()=>wire,getRevision:()=>revision,writeChecked:write})
  vi.stubGlobal('lifeOsDates',{day:(stamp=now())=>stamp<midnight?day1:day2})
  vi.stubGlobal('lifeOsI18n',{t:translator,number:String,digits:String})
  vi.stubGlobal('confirm',()=>true)
})
afterEach(()=>{wrapper?.unmount();vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks()})

it('starts and pauses with checked writes and updates its shell badge',async()=>{
  wrapper=mount(FocusRoute)
  await flushPromises()
  await wrapper.get('#start').trigger('click')
  await flushPromises()
  expect(read().deadline).toBe(now()+1500*1000)
  expect(wrapper.get('#start').text()).toBe('Pause')
  expect(wrapper.emitted('timer')?.at(-1)).toEqual(['25:00'])
  await vi.advanceTimersByTimeAsync(4300)
  await wrapper.get('#start').trigger('click')
  await flushPromises()
  expect(read()).toMatchObject({remaining:1496,deadline:null})
  expect(wrapper.emitted('timer')?.at(-1)).toEqual([''])
  expect(write).toHaveBeenCalledTimes(2)
})

it('finishes a restored timer on the day of its deadline and never double-counts the fourth session',async()=>{
  setStorage(seeded({deadline:midnight-200,round:3,lengths:{focus:20,short:4,long:12}}))
  vi.setSystemTime(midnight+2000)
  wrapper=mount(FocusRoute)
  await flushPromises()
  expect(read()).toMatchObject({mode:'long',remaining:720,round:4,deadline:null,history:[{day:day1,minutes:20}]})
  expect(wrapper.get('#completed').text()).toBe('0')
  expect(wrapper.get('#start').text()).toBe('Start break')
  document.dispatchEvent(new Event('visibilitychange'))
  await vi.advanceTimersByTimeAsync(2000)
  expect(write).toHaveBeenCalledTimes(1)
})

it('retains changed durations across a refresh and does not overwrite a newer revision',async()=>{
  setStorage(seeded())
  wrapper=mount(FocusRoute)
  await flushPromises()
  await wrapper.get('#focusLength').setValue(37)
  expect(wrapper.get('.focus-grid').attributes('data-lifeos-draft')).toBe('focus')
  wire=seeded({round:1});revision='remote'
  window.dispatchEvent(new Event('app-storage-change'))
  await flushPromises()
  expect((wrapper.get('#focusLength').element as HTMLInputElement).value).toBe('37')
  revision='racing'
  await wrapper.get('form').trigger('submit');await flushPromises()
  expect(wrapper.get('#status').text()).toContain('Save conflict')
  expect(read().lengths.focus).toBe(25)
  expect((wrapper.get('#focusLength').element as HTMLInputElement).value).toBe('37')
  expect(wrapper.get('#start').attributes('disabled')).toBeDefined()
})

it('selects and cycles built-in tracks without storing local file names or URLs',async()=>{
  const songs:TestAudio[]=[]
  class TestAudio{
    volume=0;preload='';ended=false;error=null
    onended:(()=>void)|null=null;onerror:(()=>void)|null=null
    play=vi.fn(async()=>{});pause=vi.fn();load=vi.fn();removeAttribute=vi.fn()
    constructor(public src:string){songs.push(this)}
  }
  vi.stubGlobal('Audio',TestAudio)
  const originalURL=globalThis.URL
  const revoke=vi.fn()
  globalThis.URL=class extends originalURL {static createObjectURL(){return 'blob:session-only'}static revokeObjectURL=revoke}
  try{
    wrapper=mount(FocusSoundtrack,{props:{saved:{tracks:['water-lily','inspired'],volume:.4},t:translator,number:String}})
    await wrapper.get('#play').trigger('click');await flushPromises()
    expect(songs[0].src).toBe('/assets/music/water-lily.mp3');expect(songs[0].volume).toBe(.4)
    songs[0].onended?.();await flushPromises()
    expect(wrapper.get('#soundNowPlaying').text()).toBe('Inspired')
    const file=wrapper.get('#musicFile')
    Object.defineProperty(file.element,'files',{value:[new File(['placeholder'],'private.wav',{type:'audio/wav'})]})
    await file.trigger('change')
    expect(wrapper.get('#soundTracks').text()).toContain('private.wav')
    expect(wrapper.emitted('change')?.at(-1)).toEqual([{tracks:['water-lily','inspired'],volume:.4}])
    wrapper.unmount()
    expect(revoke).toHaveBeenCalledWith('blob:session-only')
  } finally{globalThis.URL=originalURL}
})
