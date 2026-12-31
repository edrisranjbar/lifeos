import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import AiSettings from '../src/spa/AiSettings.vue'
import { aiConfig, updateAi } from '../src/spa/workspace-ai'

const providers=[
  {id:'anthropic',name:'Anthropic (Claude)'},{id:'openai',name:'OpenAI'},
  {id:'gemini',name:'Google Gemini'},{id:'openai_compatible',name:'OpenAI-compatible'},
]
const empty={csrf:'test',provider:'',model:'',baseUrl:'',hasKey:false,providers}
const claude={...empty,provider:'anthropic',model:'claude-test',hasKey:true}
const compatible={...empty,provider:'openai_compatible',model:'m',baseUrl:'https://one.example.org/v1',hasKey:true}
let view:VueWrapper|undefined
beforeEach(()=>updateAi())
afterEach(()=>{view?.unmount();view=undefined;updateAi();vi.unstubAllGlobals()})

async function open(...responses:object[]){
  const fetch=vi.fn(async (_url:string,_init:RequestInit)=>({ok:true,json:async()=>responses.shift()}))
  vi.stubGlobal('fetch',fetch)
  view=mount(AiSettings,{props:{t:(s:string)=>s}})
  await flushPromises()
  const button=(label:string)=>view!.findAll('button').find(b=>b.text().startsWith(label))!
  const sent=()=>JSON.parse(String(fetch.mock.calls.at(-1)![1].body))
  return {view,button,sent}
}

it('offers every provider and shows the address only for compatible ones',async()=>{
  const {view}=await open(empty)
  expect(view.findAll('#wsAiProvider option').map(o=>o.attributes('value'))).toEqual(['',...providers.map(p=>p.id)])
  for(const {id} of providers){
    await view.get('#wsAiProvider').setValue(id)
    expect(view.find('input[type=url]').exists()).toBe(id==='openai_compatible')
  }
})

it('keeps a saved key when only the model changes and never displays it',async()=>{
  const {view,button,sent}=await open(claude,{...claude,model:'claude-next'})
  expect((view.get('input[type=password]').element as HTMLInputElement).value).toBe('')
  expect(view.text()).toContain('saved · leave blank to keep')
  await view.get('#wsAiModel').setValue('claude-next')
  expect(button('Save').attributes('disabled')).toBeUndefined()
  await button('Save').trigger('click')
  await flushPromises()
  expect(sent()).toEqual({action:'save',provider:'anthropic',model:'claude-next',baseUrl:'',key:''})
  expect(aiConfig.value?.model).toBe('claude-next')
})

it('requires a new key after the provider or address changes',async()=>{
  const {view,button}=await open(compatible)
  await view.get('input[type=url]').setValue('https://two.example.org/v1')
  await view.get('#wsAiModel').setValue('m')
  expect(view.text()).not.toContain('saved · leave blank to keep')
  expect(button('Save').attributes('disabled')).toBeDefined()
  await view.get('#wsAiProvider').setValue('openai')
  await view.get('#wsAiModel').setValue('gpt-test')
  expect(button('Save').attributes('disabled')).toBeDefined()
  await view.get('input[type=password]').setValue('new-key')
  expect(button('Save').attributes('disabled')).toBeUndefined()
})

it('allows a local model server without a key',async()=>{
  const {view,button}=await open(empty)
  await view.get('#wsAiProvider').setValue('openai_compatible')
  await view.get('input[type=url]').setValue('http://localhost:11434/v1')
  await view.get('#wsAiModel').setValue('llama')
  expect(view.text()).toContain('optional for local servers')
  expect(button('Save').attributes('disabled')).toBeUndefined()
})

it('clears saved settings and hides the assistant',async()=>{
  const {view,button,sent}=await open(claude,empty)
  await button('Clear settings').trigger('click')
  await flushPromises()
  expect(sent().action).toBe('clear')
  expect(aiConfig.value?.model).toBe('')
  expect((view.get('#wsAiProvider').element as HTMLSelectElement).value).toBe('')
})
