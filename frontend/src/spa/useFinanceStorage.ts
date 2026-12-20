import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { financeKeys as K, findPeriod, freshLedger, monthName, newPeriod, parseFinancePeriods, persianMonth, type FinancePeriods, type FinanceState } from './finance-ledger'

type Revision = string | null
type Store = { getItem(key:string):string|null; getRevision(key:string):Revision; writeChecked(key:string,value:string,revision:Revision):Promise<Revision>; sync():Promise<void> }
type Input = { value:string|null; revision:Revision }
export type FinanceStamp = { canonical: Input; legacy: Input; obligations: Input; period:string }
export type FinanceStorage = ReturnType<typeof useFinanceStorage>
const same = (a: Input,b: Input) => a.value===b.value && a.revision===b.revision
function storeAPI() { return (window as unknown as { appStorage:Store }).appStorage }
export function workspaceFinanceTimezone() {
  return (window as unknown as {lifeOsDates:{timezone:()=>string}}).lifeOsDates.timezone()
}
export function financeToday() {
  return new Intl.DateTimeFormat('en-CA',{timeZone:workspaceFinanceTimezone(), year:'numeric',month:'2-digit', day:'2-digit'}).format(new Date())
}
const conflict = () => Object.assign(new Error('Data changed in another client. Your latest edits were not saved. Copy them, then reload before editing again.'), { stateConflict:true })

export function useFinanceStorage(active:() => boolean, publish:(result:{state:FinanceState; period:string; periods:string[];currency:string})=>void, message:(text:string,type:'error'|'success')=>void) {
  const store = storeAPI()
  const life = new AbortController()
  const ready = ref(false), saving = ref(false)
  let periods:FinancePeriods = {}
  let selected = ''
  let localSelection = false
  let projection = Promise.resolve()
  const read = (key:string):Input => ({value:store.getItem(key),revision:store.getRevision(key)})
  const stamp = (period=selected):FinanceStamp => ({ canonical:read(K.periods), legacy:read(K.legacy), obligations:read(K.obligations), period })
  function publishCurrent() {
    const currency = (window as unknown as {lifeOsCurrency?:{unit():string}}).lifeOsCurrency?.unit() ?? 'Toman'
    publish({state:periods[selected] ?? freshLedger(),period:selected,periods:Object.keys(periods),currency})
  }
  function adopt() {
    try {
      periods = parseFinancePeriods(read(K.periods).value, read(K.legacy).value)
      const requested = read(K.selected).value || 'Current'
      if (!localSelection || !Object.hasOwn(periods,selected)) selected = Object.hasOwn(periods,requested) ? requested : Object.keys(periods)[0]
      publishCurrent()
    } catch { message('Unable to refresh the ledger. Reload before editing.', 'error') }
  }
  async function mirror(name:string, state:FinanceState) {
    // These are compatibility projections. The canonical periods document is
    // saved separately first and never retried/replaced by a mirror failure.
    const project = async () => {
      if (life.signal.aborted || selected!==name) return
      const before = read(K.selected)
      if (before.value!==name) await store.writeChecked(K.selected,name,before.revision)
      if (selected!==name || life.signal.aborted) return
      const legacy = read(K.legacy)
      const canonical = parseFinancePeriods(read(K.periods).value,legacy.value)
      const value = JSON.stringify(canonical[name] ?? state)
      if (legacy.value!==value) await store.writeChecked(K.legacy,value,legacy.revision)
    }
    const operation = projection.then(project)
    projection = operation.catch(() => { if (!life.signal.aborted) message('The ledger is saved, but its compatibility copy could not sync. Reload before further editing.', 'error') })
    await projection
    if (selected===name && read(K.selected).value===name) localSelection=false
  }
  async function commit(base:FinanceStamp, change:(draft:FinancePeriods)=>string|void, protectObligations=true) {
    if (saving.value || life.signal.aborted) return false
    saving.value = true
    try {
      await store.sync()
      if (life.signal.aborted) return false
      const current = stamp(base.period)
      if (!same(current.canonical,base.canonical) || (!base.canonical.value && !same(current.legacy,base.legacy)) || (protectObligations && !same(current.obligations,base.obligations))) throw conflict()
      const draft = parseFinancePeriods(current.canonical.value,current.legacy.value)
      const next = change(draft) || base.period
      if (!Object.hasOwn(draft,next)) throw conflict()
      const value = JSON.stringify(draft)
      await store.writeChecked(K.periods,value,current.canonical.revision)
      if (life.signal.aborted) return false
      periods = draft
      selected = next
      localSelection = true
      publishCurrent()
      await mirror(next,draft[next])
      return true
    } finally { saving.value = false }
  }
  function choose(name:string) {
    if (saving.value || !Object.hasOwn(periods,name)) return false
    if (name===selected) return true
    localSelection = true
    selected = name
    publishCurrent()
    void mirror(name,periods[name])
    return true
  }
  function readPeriods() { return periods }
  onMounted(async () => {
    try {
      await window.appStorageReady
      if (life.signal.aborted) return
      adopt()
      ready.value = !!selected
      addEventListener('app-storage-change',adopt,{signal:life.signal})
      const month = persianMonth(workspaceFinanceTimezone())
      if (!findPeriod(periods,month) && ready.value) {
        const base = stamp(), name = monthName(month)
        const currentState = periods[selected]
        // Opening a new month can only add a period if the displayed ledger is
        // still current. A failed automatic initialization never wipes data.
        await commit(base,draft => { draft[name] = newPeriod(month,currentState); return name }, false)
      }
    } catch (error) { if (!life.signal.aborted) message(error instanceof Error ? error.message : String(error),'error') }
  })
  watch(active,value => { if (value && ready.value) void store.sync() })
  onBeforeUnmount(()=>life.abort())
  return { ready,saving,stamp,choose,commit,readPeriods }
}
