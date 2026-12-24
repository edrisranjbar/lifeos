import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { budgetTemplate, currencyCode, financeKeys as K, financeMonth, findPeriod, freshLedger, newPeriod, parseFinancePeriods, readBudgetDefaults, readCanonicalPeriods, uniquePeriodName, type FinanceCalendar, type FinancePeriods, type FinanceState } from './finance-ledger'

type Revision = string | null
type Store = { getItem(key:string):string|null; getRevision(key:string):Revision; writeChecked(key:string,value:string,revision:Revision):Promise<Revision>; sync():Promise<void> }
type Input = { value:string|null; revision:Revision }
export type FinanceStamp = { canonical: Input; legacy: Input; obligations: Input; defaults:Input; calendar:FinanceCalendar; currency:string; period:string }
export type FinanceStorage = ReturnType<typeof useFinanceStorage>
const same = (a: Input,b: Input) => a.value===b.value && a.revision===b.revision
function storeAPI() { return (window as unknown as { appStorage:Store }).appStorage }
export function workspaceFinanceTimezone() {
  return (window as unknown as {lifeOsDates:{timezone:()=>string}}).lifeOsDates.timezone()
}
export function workspaceFinanceCalendar():FinanceCalendar {
  return storeAPI().getItem('edi_calendar_v1')==='jalali'?'persian':'gregorian'
}
export function workspaceFinanceCurrency() {
  return currencyCode(storeAPI().getItem('edi_currency_v1'))
}
export function workspaceFinanceMonth() {
  return financeMonth(workspaceFinanceCalendar(),workspaceFinanceTimezone())
}
export function financeToday() {
  return new Intl.DateTimeFormat('en-CA',{timeZone:workspaceFinanceTimezone(), year:'numeric',month:'2-digit', day:'2-digit'}).format(new Date())
}
const conflict = () => Object.assign(new Error('Data changed in another client. Your latest edits were not saved. Copy them, then reload before editing again.'), { stateConflict:true })

export function useFinanceStorage(active:() => boolean, publish:(result:{allPeriods:FinancePeriods;state:FinanceState; period:string; periods:string[];currency:string})=>void, message:(text:string,type:'error'|'success')=>void) {
  const store = storeAPI()
  const life = new AbortController()
  const ready = ref(false), saving = ref(false)
  const loadError = ref('')
  let periods:FinancePeriods = {}
  let selected = ''
  let localSelection = false
  let projection = Promise.resolve()
  const read = (key:string):Input => ({value:store.getItem(key),revision:store.getRevision(key)})
  const readDefaults = () => readBudgetDefaults(read(K.defaults).value)
  const fresh = () => freshLedger(workspaceFinanceCurrency(),readDefaults())
  const stamp = (period=selected):FinanceStamp => ({ canonical:read(K.periods), legacy:read(K.legacy), obligations:read(K.obligations), defaults:read(K.defaults), calendar:workspaceFinanceCalendar(),currency:workspaceFinanceCurrency(), period })
  function publishCurrent() {
    const currency = (window as unknown as {lifeOsCurrency?:{unit():string}}).lifeOsCurrency?.unit() ?? 'Toman'
    publish({allPeriods:periods,state:periods[selected] ?? fresh(),period:selected,periods:Object.keys(periods),currency})
  }
  function adopt() {
    try {
      periods = parseFinancePeriods(read(K.periods).value, read(K.legacy).value, workspaceFinanceCurrency(), readDefaults())
      const requested = read(K.selected).value || 'Current'
      if (!localSelection || !Object.hasOwn(periods,selected)) selected = Object.hasOwn(periods,requested) ? requested : Object.keys(periods)[0]
      publishCurrent()
      loadError.value = ''
      ready.value = true
    } catch {
      ready.value = false
      loadError.value = 'Unable to refresh the ledger. Reload before editing.'
    }
  }
  async function mirror(name: string) {
    const isCurrent = () => ready.value && !life.signal.aborted && selected === name
    // These are compatibility projections. The canonical periods document is
    // saved separately first and never retried/replaced by a mirror failure.
    const project = async () => {
      if (!isCurrent() || !Object.hasOwn(periods, name)) return
      const before = read(K.selected)
      if (before.value!==name) await store.writeChecked(K.selected,name,before.revision)
      if (!isCurrent()) return
      const legacy = read(K.legacy)
      const canonical = parseFinancePeriods(read(K.periods).value,legacy.value,workspaceFinanceCurrency(),readDefaults())
      if (!Object.hasOwn(canonical, name)) return
      const value = JSON.stringify(canonical[name])
      if (legacy.value!==value) await store.writeChecked(K.legacy,value,legacy.revision)
    }
    const operation = projection.then(project)
    projection = operation.catch(() => { if (!life.signal.aborted) message('The ledger is saved, but its compatibility copy could not sync. Reload before further editing.', 'error') })
    await projection
    if (selected===name && read(K.selected).value===name) localSelection=false
  }
  async function commit(base:FinanceStamp, change:(draft:FinancePeriods)=>string|void, protectObligations=true) {
    if (!ready.value || saving.value || life.signal.aborted) return false
    saving.value = true
    try {
      await store.sync()
      if (life.signal.aborted) return false
      const current = stamp(base.period)
      if (!same(current.canonical, base.canonical) || !same(current.defaults,base.defaults) || current.calendar!==base.calendar || current.currency!==base.currency) throw conflict()
      if (protectObligations && !same(current.obligations, base.obligations)) throw conflict()

      const defaults=readBudgetDefaults(current.defaults.value)
      const canonical = readCanonicalPeriods(current.canonical.value,current.currency,defaults)
      // Empty maps also use the legacy ledger, so guard its revision too.
      if (!canonical && !same(current.legacy, base.legacy)) throw conflict()
      const draft = canonical ?? parseFinancePeriods(null, current.legacy.value,current.currency,defaults)
      const next = change(draft) || base.period
      if (!Object.hasOwn(draft,next)) throw conflict()
      const value = JSON.stringify(draft)
      await store.writeChecked(K.periods,value,current.canonical.revision)
      if (life.signal.aborted) return false
      periods = draft
      selected = next
      localSelection = true
      publishCurrent()
      await mirror(next)
      return true
    } finally { saving.value = false }
  }
  function choose(name:string) {
    if (!ready.value || saving.value || !Object.hasOwn(periods,name)) return false
    if (name===selected) return true
    localSelection = true
    selected = name
    publishCurrent()
    void mirror(name)
    return true
  }
  function readPeriods() { return periods }
  async function ensureCurrentPeriod() {
    if(!ready.value||saving.value||life.signal.aborted)return
    const month=workspaceFinanceMonth()
    if(findPeriod(periods,month))return
    const base=stamp()
    // Opening a new month only adds a period if the displayed ledger and
    // account preferences still match. No historical key or amount is changed.
    await commit(base,draft=>{
      const match=findPeriod(draft,month)
      if(match)return match
      const name=uniquePeriodName(draft,month)
      draft[name]=newPeriod(month,draft[base.period],base.currency,readBudgetDefaults(base.defaults.value))
      return name
    },false)
  }
  async function saveBudgetDefaults(base:FinanceStamp) {
    if(!ready.value||saving.value||life.signal.aborted)return false
    saving.value=true
    try {
      await store.sync()
      if(life.signal.aborted)return false
      const current=stamp(base.period)
      if(!same(current.canonical,base.canonical)||!same(current.legacy,base.legacy)||!same(current.defaults,base.defaults)||current.currency!==base.currency)throw conflict()
      const drafts=readBudgetDefaults(current.defaults.value)
      const canonical=parseFinancePeriods(current.canonical.value,current.legacy.value,current.currency,drafts)
      if(!Object.hasOwn(canonical,base.period))throw conflict()
      drafts[base.currency]=budgetTemplate(canonical[base.period].categories)
      await store.writeChecked(K.defaults,JSON.stringify(drafts),current.defaults.revision)
      return true
    } finally { saving.value=false }
  }
  onMounted(async () => {
    try {
      await window.appStorageReady
      if (life.signal.aborted) return
      adopt()
      addEventListener('app-storage-change',adopt,{signal:life.signal})
      await ensureCurrentPeriod()
    } catch (error) { if (!life.signal.aborted) message(error instanceof Error ? error.message : String(error),'error') }
  })
  watch(active, async visible => {
    if (!visible || (!ready.value && !loadError.value)) return
    try {
      await store.sync()
      await ensureCurrentPeriod()
    } catch {
      if (!life.signal.aborted) message('Unable to sync the ledger. Try again.', 'error')
    }
  })
  onBeforeUnmount(()=>life.abort())
  return { ready,loadError,saving,stamp,choose,commit,readPeriods,saveBudgetDefaults,fresh }
}
