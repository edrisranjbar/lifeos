import { mount,type VueWrapper } from '@vue/test-utils'
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest'
import { computeDashboard } from '../src/spa/dashboard/dashboard-model'
import type { Goal } from '../src/spa/dashboard/dashboard-model'

const day='2026-12-20'
const t=(word:string, values:Record<string,unknown>={}) => word.replace(/\{(\w+)\}/g,(o,k)=>String(values[k]??o))
const fake=(key:string)=>(key==='edi_growth_v1'?JSON.stringify({version:1,plans:[{id:'g1',dimensionId:'health',goalIds:['fitness']}],reviews:[]}):docs.get(key)??null)
const docs=new Map<string,string>()
let component:VueWrapper|undefined
const metric=(g:Goal)=>({pct:g.id==='fitness'?25:0,total:4,done:1})
beforeEach(()=>{
  docs.clear()
  docs.set('edi_goals_v1',JSON.stringify({goals:[{id:'fitness',title:'<img> Goal',metric:'Steps',progressSource:'checklist',tasks:[{done:true},{done:false},{done:false},{done:false}]}]}))
  docs.set('edi_focus_v1',JSON.stringify({history:[{day,minutes:25}]}))
  docs.set('kanban_boards_v1',JSON.stringify({boards:[{name:'A',columns:[{name:'In Progress',cards:[{}]},{name:'Done',cards:[{}]}]}]}))
  docs.set('daramd_periods_v1',JSON.stringify({Current:{incomes:[{amount:90}],expenses:[{categoryId:'x',amount:120}],categories:[{id:'x',label:'House',target:100}]}}))
  vi.stubGlobal('lifeOsDates',{day:()=>day})
  vi.stubGlobal('appStorage',{getItem:fake,sync:async()=>{}})
  vi.stubGlobal('appStorageReady',Promise.resolve())
  vi.stubGlobal('lifeOsI18n',{t,number:String,locale:()=> 'en-US',digits:(s:string)=>s})
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>({ok:true,json:async()=>url.includes('route=habits')?{habits:[{id:'17'}]}:{logs:{[day]:[17,17,99]}}})))
})
afterEach(()=>{component?.unmount();component=undefined;vi.unstubAllGlobals();vi.restoreAllMocks()})
describe('Vue dashboard metrics',()=>{
  it('retains the canonical score, running focus, MySQL habit IDs and negative finance balance',()=>{
    const m=computeDashboard({day,now:1,focus:{history:[{day,minutes:25}],mode:'focus',remaining:20*60,lengths:{focus:25}},
      goals:{goals:[{id:'fitness'},{id:'archived',status:'archived'}]},progress:metric,
      kanban:{boards:[{columns:[{name:'Done',cards:[{}]},{name:'To Do',cards:[{}]}]}]},
      finance:{incomes:[{amount:90}],expenses:[{categoryId:'x',amount:120}],categories:[{id:'x',label:'House',target:100}]},
      habit:{habits:[{id:'17'}],logs:{[day]:[17,17,99]}},
    })
    expect(m).toMatchObject({todayMin:30,liveMin:5,activeGoals:1,todayDone:1,totalHabits:1,todayPct:100,score:36,doneCards:1,inFlight:1,
      money:{balance:-30,top:[{id:'x',over:true,pct:100}]}})
    expect(m.heat).toHaveLength(112)
    expect(m.heat.at(-1)).toEqual({key:day,pct:100,level:4})
  })
  it('renders safe dashboard records, routes to Growth dimensions, and reacts to storage updates',async()=>{
    const { default:DashboardMetrics }=await import('../src/spa/dashboard/DashboardMetrics.vue')
    const app=mount(DashboardMetrics,{props:{active:true}})
    component=app
    await vi.waitFor(()=>expect(app.get('#m-habits').text()).toBe('1'))
    expect(app.get('#m-focus').text()).toBe('25')
    expect(app.get('#goal-list').text()).toContain('<img> Goal')
    expect(app.find('#goal-list img').exists()).toBe(false)
    expect(app.get('#fin-body .fin-balance').text()).toContain('-30')
    expect(app.get('[data-growth-dimension="health"]').attributes('href')).toBe('#/growth?dimension=health')
    expect(app.findAll('#heat-grid .heat-cell')).toHaveLength(112)
    docs.set('edi_focus_v1',JSON.stringify({history:[{day,minutes:55}]}))
    window.dispatchEvent(new Event('app-storage-change'))
    await vi.waitFor(()=>expect(app.get('#m-focus').text()).toBe('55'))
    expect(app.get('#focus-chart .sv-line').attributes('d')).toContain(' C ')
  })
})
