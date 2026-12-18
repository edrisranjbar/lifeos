import { onBeforeUnmount,onMounted,shallowRef,watch,type Ref } from 'vue'
// @ts-expect-error Framework-neutral growth document calculations shared with the Growth route.
import { dimensions,documentState,sources,summary,nextReview } from '../../../../public_html/assets/growth-model.js'
import { addDays,computeDashboard,type FinanceLedger,type Goal,type HabitData } from './dashboard-model'

type MetricInput=Parameters<typeof computeDashboard>[0]
type Store=NonNullable<Window['appStorage']> & {getItem(key:string):string|null}
type Progress=ReturnType<MetricInput['progress']>
type BusinessWindow=Window & {
  lifeOsDates?:{day():string}; LifeGoalProgress?:{load(goals:Goal[]):Promise<Pick<HabitData,'logs'>>;result(goal:Goal,context:Pick<HabitData,'logs'>|null):Progress}
}
type GrowthRow={id:string;name:string;color:string;count:number;pct:number|null}
type Dimension={id:string;name:string;color:string}
const browser=window as BusinessWindow
const getStore=()=>window.appStorage as Store|undefined
const read=<T>(io:Store|undefined,key:string):T|null=>{try{return JSON.parse(io?.getItem(key)??'null')}catch{return null}}
const dayNow=()=>browser.lifeOsDates?.day()??new Date().toISOString().slice(0,10)
export function useDashboard(active:Ref<boolean>) {
  const today=shallowRef(dayNow())
  const readInputs=(habit:HabitData|null,goalContext:Pick<HabitData,'logs'>|null)=>{
    const io=getStore(), day=dayNow(), period=io?.getItem('daramd_active_period_v1')||'Current'
    const periods=read<Record<string,FinanceLedger>>(io,'daramd_periods_v1')
    return computeDashboard({day, now:Date.now(), habit,
      focus:read<MetricInput['focus']>(io,'edi_focus_v1'), goals:read<MetricInput['goals']>(io,'edi_goals_v1'),
      kanban:read<MetricInput['kanban']>(io,'kanban_boards_v1'), finance:periods?.[period]??read<FinanceLedger>(io,'daramd_v1'),
      progress:(goal)=>{try{return browser.LifeGoalProgress?.result(goal,goalContext)??{pct:null}}catch{return {pct:null}}},
    })
  }
  const metrics=shallowRef(readInputs(null,null))
  const growth=shallowRef<{rows:GrowthRow[]|null;due:string[]}>({rows:[],due:[]})
  let pending:ReturnType<typeof setTimeout>|undefined, tick:ReturnType<typeof setInterval>|undefined
  let lifecycle:AbortController|undefined,request:AbortController|undefined
  let ready=false, serial=0, currentHabit:HabitData|null=null,currentGoalContext:Pick<HabitData,'logs'>|null=null,habitDay=''
  function paint() {
    if (!active.value) return
    today.value=dayNow()
    metrics.value=readInputs(habitDay===today.value?currentHabit:null,habitDay===today.value?currentGoalContext:null)
    try {
      const doc=documentState() as {plans:{dimensionId:string;status?:string}[];reviews:unknown[]}, source=sources()
      const habit=currentHabit&&habitDay===today.value?{habits:currentHabit.habits,logs:{...currentHabit.logs,...currentGoalContext?.logs}}:null
      const rows=(dimensions as Dimension[]).map(d=>{
        const plans=doc.plans.filter(p=>p.dimensionId===d.id&&p.status!=='archived')
        return {...d,count:plans.length,pct:summary(plans,source,habit).goalPct as number|null}
      })
      growth.value={rows,due:['weekly','monthly','quarterly'].filter(c=>nextReview(doc,c)<=today.value)}
    } catch {growth.value={rows:null,due:[]}}
  }
  async function refresh() {
    if (!active.value) return
    const token=++serial
    request?.abort()
    const controller=new AbortController()
    request=controller
    const day=dayNow(), signal=controller.signal
    const get=async(path:string)=>{
      const response=await fetch('/habittify/api.php?'+path,{cache:'no-store',headers:{Accept:'application/json'},redirect:'error',signal})
      if(!response.ok)throw Error('No habit data')
      return response.json()
    }
    const goals=read<MetricInput['goals']>(getStore(),'edi_goals_v1')?.goals??[]
    const context=goals.some(g=>g?.progressSource==='habit')
      ? browser.LifeGoalProgress?.load(goals.filter(Boolean)).catch(()=>null) ?? null : null
    const loads=Promise.all([
      get('route=habits'),get(`route=logs&start=${addDays(day,-111)}&end=${day}`),
    ]).then(([items,logs]):HabitData=>{
      if(!Array.isArray(items.habits)||!logs.logs||typeof logs.logs!=='object')throw Error('Invalid habit data')
      return {habits:items.habits,logs:logs.logs}
    }).catch(()=>null)
    const [habit,goalContext]=await Promise.all([loads,context])
    if (!active.value || signal.aborted || serial!==token || day!==dayNow()) return
    currentHabit=habit;currentGoalContext=goalContext;habitDay=day
    paint()
  }
  function queueRefresh() {
    if (!active.value) return
    clearTimeout(pending);pending=setTimeout(()=>void refresh(),120)
  }
  function changed(){paint();queueRefresh()}
  function sync() {
    if (!ready || !active.value || document.hidden) return
    void getStore()?.sync().catch(()=>{}).finally(paint)
    paint();queueRefresh()
  }
  watch(active, value=>{if(value)sync();else {clearTimeout(pending);request?.abort()}})
  onMounted(async () => {
    const life=new AbortController();lifecycle=life
    try { await window.appStorageReady } catch { return }
    if (life.signal.aborted) return
    ready=true
    const options={signal:life.signal}
    window.addEventListener('app-storage-change',changed,options)
    window.addEventListener('storage',changed,options)
    window.addEventListener('focus',sync,options)
    document.addEventListener('visibilitychange',sync,options)
    // Older iframe routes notify the shared store; Vue habit mutations also dispatch the domain event.
    window.addEventListener('lifeos-habits-change',changed,options)
    tick=setInterval(sync,60_000)
    sync()
  })
  onBeforeUnmount(()=>{lifecycle?.abort();request?.abort();clearTimeout(pending);clearInterval(tick)})
  return {today,metrics,growth}
}
