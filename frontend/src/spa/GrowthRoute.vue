<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import GrowthIcon from './GrowthIcon.vue'
import GrowthReview from './GrowthReview.vue'
import { retainRouteDialogs } from './retained-dialogs'
import type { Cadence, Dimension, Goal, GrowthDocument, Habits, Note, PickerItem, Plan, Review, Snapshot, Source, Stats, Translate } from './growth-types'
import 'virtual:lifeosScoped-growth.css'
import '../../../public_html/assets/record-uuid.js'
// @ts-expect-error Shared data calculations used both by the current Vue app and the rollback page.
import * as model from '../../../public_html/assets/growth-model.js'
// @ts-expect-error Browser-only Canvas rendering and native share are framework-independent.
import { shareReviewImage } from '../../../public_html/growth/share-image.js'

const props = defineProps<{ active: boolean; params: Record<string,string> }>()
const { KEY, dimensions, documentState, sources, habitData, summary, goalProgress, today, nextReview } = model as {
  KEY: string; dimensions: Dimension[]; documentState(): GrowthDocument; sources(): Source; habitData(): Promise<Habits|null>
  summary(plans: Plan[], source: Source, habit: Habits|null): Stats; goalProgress(goal: Goal, habit: Habits|null): number|null
  today(): string; nextReview(doc: GrowthDocument, cadence: Cadence): string
}
const browser = window as unknown as {
  appStorageReady: Promise<unknown>
  appStorage: { getItem(key: string): string|null; sync(): Promise<unknown>; mutateItem(key: string, work: (state:{csrf:string;revision:string|number})=>Promise<{value:string;revision:string|number}>): Promise<unknown> }
  lifeOsI18n: {t:Translate; number(value:number):string; digits(value:string):string; date(date:Date,options:Intl.DateTimeFormatOptions,locale?:string):string}
  lifeOsRecordUuid(): string
  lifeOsSpa?: { navigate(name:string, params?:Record<string,string>):void }
}
const {t,number,digits} = browser.lifeOsI18n
const root = ref<HTMLElement>()
const planDialog = ref<HTMLDialogElement>()
const planInput = ref<HTMLInputElement>()
const review = ref<InstanceType<typeof GrowthReview>>()
const lifetime = new AbortController()
let dialogs: ReturnType<typeof retainRouteDialogs> | undefined
let ready = false
let refreshSequence = 0
const writable = ref(false)
const refreshing = ref(false)
const savingPlan = ref(false)
const savingReview = ref(false)
const status = ref(t('Loading your growth workspace…'))
const statusShareId = ref('')
const shareBusy = reactive(new Set<string>())
const planError = ref('')
const reviewError = ref('')
const doc = shallowRef<GrowthDocument>({version:1,plans:[],reviews:[]})
const source = shallowRef<Source>({goals:[]})
const habit = shallowRef<Habits | null>(null)
// No dimension in the URL means the default, even when the kept-alive route
// already displayed another dimension before a browser Back/Forward event.
const selected = computed(() => dimensions.find(d=>d.id===props.params.dimension) || dimensions[0])
const cadences: Cadence[] = ['weekly','monthly','quarterly']
const activePlans = (id:string) => doc.value.plans.filter(p=>p.dimensionId===id && p.status!=='archived')
const statsByDimension = computed(() => Object.fromEntries(dimensions.map(d=>[d.id,summary(activePlans(d.id),source.value,habit.value)])))
const plans = computed(() => doc.value.plans.filter(p=>p.dimensionId===selected.value.id).map(plan=>({plan,stats:summary([plan],source.value,habit.value)})))
const reviews = computed(() => [...doc.value.reviews].sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))))
const prettyDate = (value: string | null) => value && !Number.isNaN(new Date(value+'T12:00:00Z').getTime()) ? browser.lifeOsI18n.date(new Date(value+'T12:00:00Z'),{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'},'en-GB') : t('No target date')
const shortDate = (value: string) => browser.lifeOsI18n.date(new Date(value+'T12:00:00Z'),{day:'numeric',month:'short',timeZone:'UTC'},'en-GB')
const capital = (value:string) => t(value.replace(/^./, c=>c.toUpperCase()))
const pct = (value:number|null|undefined) => value==null ? '—' : t('{value}%',{value:number(value)})
const noticed = (r:Review) => dimensions.filter(d=>r.notes?.[d.id]?.reflection || r.notes?.[d.id]?.next)
const cadenceDates = computed(() => Object.fromEntries(cadences.map(value => [value,nextReview(doc.value,value)])))
function message(value:string, shareId='') { status.value=value; statusShareId.value=shareId }
const go = (page:string, params?:Record<string,string>) => browser.lifeOsSpa?.navigate(page,params)
const overdue = (goal:Goal) => !!goal.deadline && goal.deadline < today() && (goal.tasks || []).some(task=>!task.done)
function read() {
  try { doc.value = documentState(); source.value = sources(); writable.value = true }
  catch (error) { writable.value = false; message((error as Error).message) }
}
async function refresh() {
  if (!ready || !props.active || lifetime.signal.aborted || refreshing.value) return
  const id = ++refreshSequence
  refreshing.value = true
  const current = () => !lifetime.signal.aborted && refreshSequence === id
  try {
    await browser.appStorage.sync()
    if (!current()) return
    read()
    const snapshot = await habitData()
    if (!current()) return
    habit.value = snapshot
    if (writable.value) message('')
  } catch (error) { if (current()) { habit.value=null; message(t((error as Error).message || 'Unable to refresh. Please retry.')) } }
  finally { if (current()) { refreshing.value = false; read() } }
}
async function share(id:string) {
  const record=doc.value.reviews.find(r=>r.id===id)
  if (!record || shareBusy.has(id)) return
  shareBusy.add(id)
  try { if (await shareReviewImage(record,dimensions,prettyDate(record.date)) === 'downloaded') message(t('Review image downloaded. Share it wherever you like.')) }
  catch (error) { message(t((error as Error).message || 'Unable to create the review image.')) }
  finally { shareBusy.delete(id) }
}
const planState = reactive({ dimensionId:'spirituality', title:'', why:'', targetDate:'', status:'active', goalIds:[] as string[], habitIds:[] as string[] })
const editing = shallowRef<Plan|null>(null)
const pickerSearch = reactive({goalIds:'',habitIds:''})
const planChoices = shallowRef<{ goalIds:PickerItem[]; habitIds:PickerItem[]; habitAvailable:boolean }>({goalIds:[], habitIds:[],habitAvailable:false})
let planBaseline:string|null = null
let reviewBaseline:string|null = null
function withMissing(items:PickerItem[], ids:string[]) {
  return [...items,...ids.filter(id=>!items.some(item=>item.id===id)).map(id=>({id,title:t('Unavailable record'),group:t('Retained connection. Uncheck to unlink.'),missing:true}))]
}
async function openPlan(id?:string) {
  if (!writable.value || savingPlan.value) return
  editing.value=doc.value.plans.find(p=>p.id===id) || null
  const p=editing.value
  planBaseline=browser.appStorage.getItem(KEY)
  Object.assign(planState,{dimensionId:p?.dimensionId||selected.value.id,title:p?.title||'',why:p?.why||'',targetDate:p?.targetDate||'',status:p?.status||'active',
    goalIds:[...(p?.goalIds||[])].map(String),habitIds:[...(p?.habitIds||[])].map(String)})
  planChoices.value={
    goalIds:withMissing(source.value.goals.map(g=>({id:String(g.id),title:g.title,group:g.status==='archived'?t('Archived'):g.category})),planState.goalIds),
    habitIds:withMissing((habit.value?.habits||[]).map(h=>({id:String(h.id),title:h.name,group:h.category})),planState.habitIds),
    habitAvailable:!!habit.value,
  }
  pickerSearch.goalIds=pickerSearch.habitIds=''
  planError.value=''
  await nextTick()
  if (!props.active || lifetime.signal.aborted) return
  planDialog.value?.showModal()
  planInput.value?.focus()
}
const reviewContext = shallowRef<{habitAvailable:boolean;lastDate:string|null;stats:Record<string,Stats>;previous:Record<string,string>}>({habitAvailable:false,lastDate:null,stats:{},previous:{}})
function openReview(cadence:Cadence='weekly') {
  if (!writable.value || savingReview.value) return
  reviewBaseline=browser.appStorage.getItem(KEY)
  reviewError.value=''
  reviewContext.value={
    habitAvailable:!!habit.value,lastDate:reviews.value[0]?prettyDate(reviews.value[0].date):null,
    stats:statsByDimension.value,previous:Object.fromEntries(dimensions.map(d=>[d.id,reviews.value.find(r=>r.notes?.[d.id]?.next)?.notes[d.id].next||''])),
  }
  void review.value?.open(cadence)
}
async function persist(next:GrowthDocument, baseline:string|null) {
  if(browser.appStorage.getItem(KEY)!==baseline) throw Error(t('Your growth workspace changed while this form was open. Close and reopen it to use the latest connections.'))
  const value=JSON.stringify(next)
  await browser.appStorage.mutateItem(KEY,async ({csrf,revision})=>{
    if(browser.appStorage.getItem(KEY)!==baseline) throw Error(t('Growth data changed. Reopen this form before saving.'))
    const response=await fetch('/state.php',{method:'PUT',redirect:'error',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({key:KEY,value,revision})})
    const result=await response.json()
    if(!response.ok||!result.ok) throw Object.assign(Error(t(result.error || 'Unable to save. Please retry.')),{stateConflict:response.status===409})
    return {value,revision:result.revision}
  })
  read();message(t('Saved to your growth workspace.'))
}
async function savePlan() {
  if (savingPlan.value) return
  if(!planState.title.trim()) { planError.value=t('Enter a goal title.'); return }
  savingPlan.value=true; planError.value=''
  try {
    const current=documentState(), now=new Date().toISOString()
    const {taskKeys:_droppedTasks,...kept}=editing.value || {}
    const plan:Plan={...kept,id:editing.value?.id || browser.lifeOsRecordUuid(),dimensionId:planState.dimensionId,title:planState.title.trim(),why:planState.why.trim(),
      targetDate:planState.targetDate||null,status:planState.status,goalIds:[...planState.goalIds],habitIds:[...planState.habitIds],createdAt:editing.value?.createdAt||now,updatedAt:now}
    await persist({...current,plans:editing.value?current.plans.map(p=>p.id===editing.value?.id?plan:p):[...current.plans,plan]},planBaseline)
    if (props.active) go('growth',{dimension:plan.dimensionId})
    planDialog.value?.close()
  } catch(error) {planError.value=(error as Error).message}
  finally {savingPlan.value=false}
}
async function saveReview(cadence:Cadence,notes:Record<string,Note>) {
  if (savingReview.value) return
  if (!Object.values(notes).some(n=>n.reflection||n.next)) { reviewError.value=t('Add a reflection or next step before completing your review.'); return }
  savingReview.value=true;reviewError.value=''
  try {
    await browser.appStorage.sync()
    try { habit.value=await habitData() } catch {habit.value=null}
    const current=documentState(), synced=sources()
    const values=Object.fromEntries(dimensions.map(d=> {
      const s=summary(current.plans.filter(p=>p.dimensionId===d.id && p.status!=='archived'),synced,habit.value)
      const snapshot:Snapshot={goalPct:s.goalPct,habitPct:s.habitPct,habitAvailable:!!habit.value,goals:s.goals.length,habits:s.habits.length,completed:s.completed,eligible:s.eligible}
      return [d.id,snapshot]
    }))
    const saved:Review={id:browser.lifeOsRecordUuid(),cadence,date:today(),createdAt:new Date().toISOString(),notes,snapshot:values}
    await persist({...current,reviews:[...current.reviews,saved]},reviewBaseline)
    review.value?.clearDraft();review.value?.close();message(t('Review saved.'),saved.id)
  } catch(error){reviewError.value=(error as Error).message}
  finally {savingReview.value=false}
}
function closeReview(){if(!savingReview.value)review.value?.close()}
function closePlan(){if(!savingPlan.value)planDialog.value?.close()}
function onStorage() { if (props.active && ready) read() }
function onVisible() { if (!document.hidden) void refresh() }
watch(()=>props.active,active=>{
  if (!active) {dialogs?.suspend();return}
  dialogs?.restore()
  if (ready) {read();void refresh()}
})
onMounted(async()=>{
  if (root.value) dialogs=retainRouteDialogs(root.value)
  try {
    await browser.appStorageReady
    if(lifetime.signal.aborted) return
    ready=true;read();if(writable.value)message('')
    window.addEventListener('app-storage-change',onStorage,{signal:lifetime.signal})
    document.addEventListener('visibilitychange',onVisible,{signal:lifetime.signal})
    await refresh()
  } catch { if(!lifetime.signal.aborted)message(t('Unable to load your workspace. Reload to retry.')) }
})
onBeforeUnmount(()=>{lifetime.abort();dialogs?.dispose()})
</script>

<template>
<div ref="root" data-lifeos-route="growth">
<main class="growth">
  <header class="hero">
    <div class="hero-copy"><span class="eyebrow">{{ t('A life with intention') }}</span><h1>{{ t('Grow in every direction.') }}</h1><p>{{ t('Connect your long-term direction to the small things you do today.') }}</p></div>
    <div class="actions"><button id="refresh" class="icon-btn" :aria-label="t('Refresh')" :title="t('Refresh')" :disabled="refreshing" @click="refresh"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg></button><button id="reviewBtn" class="primary" :disabled="!writable" @click="openReview()">{{ t('Start a review') }}</button></div>
  </header>
  <p id="status" role="status" aria-live="polite">{{ status }} <button v-if="statusShareId" :data-share="statusShareId" type="button" class="text-link status-share" :disabled="shareBusy.has(statusShareId)" @click="share(statusShareId)">{{ t('Share it as an image →') }}</button></p>
  <section class="review-strip" :aria-label="t('Review schedule')"><span class="strip-label">{{ t('Reviews') }}</span><div id="cadences" class="cadence-list">
    <button v-for="cadence in cadences" :key="cadence" type="button" class="cadence" :class="{'is-due':cadenceDates[cadence]<=today()}" :data-review="cadence" :disabled="!writable"
      :title="cadenceDates[cadence]<=today()?t('Start your {cadence} review',{cadence:t(cadence)}):t('Next {cadence} review: {date}',{cadence:t(cadence),date:prettyDate(cadenceDates[cadence])})" @click="openReview(cadence)">
      <span class="cadence-name">{{ capital(cadence) }}</span><span class="cadence-when">{{ cadenceDates[cadence]<=today()?t('Due now'):shortDate(cadenceDates[cadence]) }}</span>
    </button>
  </div></section>
  <section :aria-label="t('Six dimensions of life')" class="dimension-grid" id="dimensions">
    <button v-for="d in dimensions" :key="d.id" type="button" class="dimension" :data-dimension="d.id" :style="{'--tone':d.color}" :aria-pressed="d.id===selected.id" @click="go('growth',{dimension:d.id})">
      <span class="dimension-head"><span class="dimension-icon" aria-hidden="true"><GrowthIcon :dimension="d.id" /></span><span class="dimension-name">{{ d.name }}</span></span>
      <span class="dimension-score" :class="{'is-empty':statsByDimension[d.id].goalPct===null}"><strong>{{ statsByDimension[d.id].goalPct===null?'—':number(statsByDimension[d.id].goalPct!) }}</strong><small v-if="statsByDimension[d.id].goalPct!==null">{{ t('%') }}</small><span>{{ t('SMART progress') }}</span></span>
      <span class="track" aria-hidden="true"><span :style="{width:(statsByDimension[d.id].goalPct??0)+'%'}"></span></span>
      <span class="dimension-foot"><span>{{ t('Habits') }} <b>{{ habit?pct(statsByDimension[d.id].habitPct):'—' }}</b></span><span>{{ t('Plans') }} <b>{{ number(activePlans(d.id).length) }}</b></span></span>
    </button>
  </section>
  <section class="detail" id="detail" aria-labelledby="dimensionTitle" :style="{'--tone':selected.color}"><header class="detail-head"><div class="detail-title"><span class="detail-icon" id="dimensionIcon" aria-hidden="true"><GrowthIcon :dimension="selected.id" /></span><div><h2 id="dimensionTitle">{{ selected.name }}</h2><p id="dimensionHint">{{ selected.hint }}</p></div></div><button id="addPlan" class="primary" :disabled="!writable" @click="openPlan()">{{ t('New long-term goal') }}</button></header><div id="plans">
    <article v-for="{plan,stats} in plans" :key="plan.id" class="plan">
      <header class="plan-head"><div class="plan-title"><h3 dir="auto">{{ plan.title }}</h3><div class="plan-meta"><span :class="'pill pill-'+(plan.status||'active')">{{ capital(plan.status||'active') }}</span><span>{{ plan.targetDate?t('Target {date}',{date:prettyDate(plan.targetDate)}):t('No target date') }}</span></div></div><div class="plan-side"><div class="plan-progress"><strong>{{ pct(stats.goalPct) }}</strong><span>{{ t('SMART') }}</span></div><button type="button" class="ghost" :data-edit="plan.id" @click="openPlan(plan.id)">{{ t('Edit') }}</button></div></header>
      <p v-if="plan.why" class="plan-why" dir="auto">{{ plan.why }}</p>
      <div class="plan-links">
        <section class="link-group"><header><h4>{{ t('SMART goals') }}</h4><button type="button" class="text-link" data-page="goals" @click="go('goals')">{{ t('Manage') }}</button></header><ul v-if="stats.goals.length"><li v-for="goal in stats.goals" :key="goal.id"><button type="button" class="link-row" :data-goal="goal.id" @click="go('goals',{goalId:goal.id})"><span dir="auto">{{ goal.title }}</span><span class="link-value" :class="{warning:overdue(goal)}">{{ overdue(goal)?t('Overdue')+' · ':'' }}{{ goalProgress(goal,habit)===null?t('No measures'):pct(goalProgress(goal,habit)) }}</span></button></li></ul><p v-else class="link-empty">{{ t('No active goals linked.') }}</p></section>
        <section class="link-group"><header><h4>{{ t('Habits') }}</h4><button type="button" class="text-link" data-page="habittify" @click="go('habittify')">{{ t('Manage') }}</button></header><ul v-if="stats.habits.length"><li v-for="item in stats.habits" :key="item.id"><button type="button" class="link-row" data-page="habittify" @click="go('habittify')"><span dir="auto">{{ item.name }}</span></button></li></ul><p v-else class="link-empty">{{ t(habit?'No active habits linked.':'Habits unavailable right now.') }}</p></section>
      </div>
      <p v-if="stats.missing" class="plan-warning">{{ t(stats.missing===1?'{count} saved connection is missing or no longer active. Edit to review.':'{count} saved connections are missing or no longer active. Edit to review.',{count:number(stats.missing)}) }}</p>
    </article>
    <div v-if="!plans.length" class="empty"><strong>{{ t('No long-term goals here yet.') }}</strong><span>{{ t('Start with one meaningful direction, then connect the SMART goals and habits that move it forward.') }}</span></div>
  </div></section>
  <section class="history"><header class="block-head"><h2>{{ t('Review history') }}</h2><p>{{ t('A record of what changed and what comes next.') }}</p></header><div id="history">
    <details v-for="record in reviews" :key="record.id" class="history-entry">
      <summary><span class="history-name">{{ t('{cadence} review',{cadence:capital(record.cadence)}) }}</span><span class="history-meta">{{ t('{count} of {total} reflected',{count:number(noticed(record).length),total:number(dimensions.length)}) }}</span><span class="history-date">{{ prettyDate(record.date) }}</span></summary>
      <div class="history-actions"><button type="button" class="ghost share-btn" :data-share="record.id" :disabled="shareBusy.has(record.id)" @click="share(record.id)"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13"/></svg>{{ t('Share as image') }}</button><span>{{ t('Scores only. Your reflections stay private.') }}</span></div>
      <div class="review-notes"><article v-for="d in noticed(record)" :key="d.id" class="review-note" :style="{'--tone':d.color}"><header><h3>{{ d.name }}</h3><small>{{ t('SMART') }} {{ pct(record.snapshot?.[d.id]?.goalPct) }} · {{ t('Habits') }} {{ pct(record.snapshot?.[d.id]?.habitPct) }}</small></header><p v-if="record.notes[d.id].reflection" dir="auto">{{ record.notes[d.id].reflection }}</p><p v-if="record.notes[d.id].next" class="review-next" dir="auto"><span>{{ t('Next') }}</span>{{ record.notes[d.id].next }}</p></article></div>
    </details>
    <div v-if="!reviews.length" class="empty"><strong>{{ t('No reviews yet.') }}</strong><span>{{ t('Your first review captures wins, obstacles and one practical next step for each dimension.') }}</span></div>
  </div></section>
  <details class="method"><summary>{{ t('How progress is calculated') }}</summary><p>{{ t('SMART progress averages measurable goals. Each goal combines its recorded measures (current ÷ target) and checklist completion, equally when both exist. Goals with no measurable progress show “No measures”. Habit consistency uses eligible daily opportunities over the last seven Tehran dates, including today. Archived goals and plans are excluded. These are activity indicators, not a rating of your life.') }}</p></details>
</main>
<dialog ref="planDialog" id="planDialog" aria-labelledby="planHeading" @cancel="savingPlan && $event.preventDefault()">
  <form id="planForm" @submit.prevent="savePlan"><header class="section-head"><h2 id="planHeading">{{ t(editing?'Edit long-term goal':'New long-term goal') }}</h2><button type="button" data-close :aria-label="t('Close')" @click="closePlan">✕</button></header>
    <label>{{ t('Life dimension') }}<select id="planDimension" v-model="planState.dimensionId"><option v-for="d in dimensions" :key="d.id" :value="d.id">{{ d.name }}</option></select></label>
    <label>{{ t('Title') }}<input ref="planInput" id="planTitle" v-model="planState.title" required maxlength="180" dir="auto" :placeholder="t('What do you want to build over the next few years?')"></label>
    <label>{{ t('Why this matters') }}<textarea id="planWhy" v-model="planState.why" rows="3" maxlength="3000" dir="auto"></textarea></label>
    <div class="field-row"><label>{{ t('Target date') }}<input id="planDate" v-model="planState.targetDate" type="date"></label><label>{{ t('Status') }}<select id="planState" v-model="planState.status"><option value="active">{{ t('Active') }}</option><option value="achieved">{{ t('Achieved') }}</option><option value="archived">{{ t('Archived') }}</option></select></label></div>
    <p class="help">{{ t('Connect existing records below. Create or edit them in their original workspace.') }}</p>
    <div id="pickers"><fieldset v-for="key in (['goalIds','habitIds'] as const)" :key="key" :disabled="key==='habitIds'&&!planChoices.habitAvailable">
      <legend>{{ t(key==='goalIds'?'SMART goals':'Habits') }}</legend><input type="search" v-model="pickerSearch[key]" class="picker-search" :placeholder="t(key==='goalIds'?'Search smart goals':'Search habits')" :aria-label="t(key==='goalIds'?'Search SMART goals':'Search Habits')">
      <div class="picker-list"><label v-for="item in planChoices[key]" :key="item.id" :hidden="!(item.missing?'unavailable':item.title+' '+(item.group||'')).toLowerCase().includes(pickerSearch[key].toLowerCase())"><input type="checkbox" :name="key" :value="item.id" v-model="planState[key]"><span dir="auto">{{ item.title }}<small v-if="item.group">{{ item.group }}</small></span></label><p v-if="!planChoices[key].length" class="help">{{ t('No records available. Use the original workspace to add them.') }}</p></div>
    </fieldset></div>
    <p id="planError" role="alert">{{ planError }}</p><footer class="actions"><button type="button" data-close @click="closePlan">{{ t('Cancel') }}</button><button class="primary" id="savePlan" :disabled="savingPlan">{{ t('Save connections') }}</button></footer>
  </form>
</dialog>
<GrowthReview ref="review" :active="active" v-bind="reviewContext" :dimensions="dimensions" :t="t" :number="number" :digits="digits" :busy="savingReview" :error="reviewError" @save="saveReview" @close="closeReview" />
</div>
</template>
