<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { loadClassicScript } from './classic'
import GoalTaskList from './GoalTaskList.vue'
import css from '../../../public_html/goals/assets/styles/style.css?raw'

const props = defineProps({ active:Boolean, params:Object })
const life = new AbortController()
const storage = window.appStorage, i18n = window.lifeOsI18n
const tr = i18n.t, num = i18n.number, pctText = value => tr('{value}%', {value:num(value)})
const key = 'edi_goals_v1', draftsKey = 'edi_goals_drafts_v1'
const revision = new Map(), pending = reactive(new Map()), saving = new Set()
const goals = ref([]), savedDrafts = ref({}), context = shallowRef(null)
const goalDoc = ref({})
const enabled = ref(false), stale = ref(false), error = ref(''), problemKey = ref(null)
const category = ref(''), status = ref(''), wizard = ref(null), detailId = ref(null)
const detail = computed(() => goals.value.find(goal => String(goal.id) === detailId.value))
const wizardDialog = ref(null), detailDialog = ref(null), titleField = ref(null)
const taskTitle = ref(''), wizardTaskInput = ref(null), detailTaskTitle = ref(''), taskEditing = ref(false)
const measureRows = ref(null)
const stepLabels = [['specific','Specific'],['measurable','Measurable'],['achievable','Achievable'],['relevant','Relevant'],['timebound','Time-bound']]
const toast = ref(null), wizardError = ref(''), stepDirection = ref('step-forward')
const notesEditing = ref(false), editingMeasures = reactive(new Map())
let draftTimer, toastTimer, refreshTimer, refreshTicket = 0, refresher, lastGoalParam
const uuid = () => window.lifeOsRecordUuid()
const today = () => window.lifeOsDates.day()
const dateLabel = date => date ? i18n.date(new Date(date + 'T12:00:00'),{year:'numeric',month:'short',day:'numeric'}) : tr('No deadline')
const progress = goal => enabled.value ? window.LifeGoalProgress.result(goal, context.value) : {pct:0,source:'checklist',done:0,total:0}
const statusOf = goal => goal.status === 'archived' ? 'archived' : progress(goal).pct === 100 ? 'completed' : 'active'
const categories = computed(() => [...new Set(goals.value.map(goal => goal.category).filter(Boolean))].sort((a,b) => a.localeCompare(b)))
const displayed = computed(() => goals.value.filter(goal => (!category.value || goal.category === category.value) && (!status.value || statusOf(goal) === status.value)))
const sections = computed(() => [
  {name:'ongoing',goals:displayed.value.filter(goal => statusOf(goal) !== 'completed')},
  {name:'completed',goals:displayed.value.filter(goal => statusOf(goal) === 'completed')},
].filter(section => section.goals.length))
const stats = computed(() => {
  const active = goals.value.filter(g => statusOf(g) === 'active').length, completed = goals.value.filter(g => statusOf(g) === 'completed').length
  const tracked = goals.value.map(g => ({value:progress(g), count:g.tasks.length})).filter(({value,count}) => value.pct != null && (value.source !== 'checklist' || count))
  const mean = tracked.length ? Math.round(tracked.reduce((sum,g) => sum + g.value.pct,0) / tracked.length) : 0
  return [
    ['total','Total goals',num(goals.value.length),'','M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8m3 1 5-5m0 0v4m0-4h-4'],
    ['active','Active',num(active),'accent','M13 2 4.5 13h7L11 22l8.5-12h-7L13 2Z'],
    ['completed','Completed',num(completed),'','M20 6 9 17l-5-5'],
    ['progress','Avg progress',pctText(mean),mean >= 75 ? 'accent' : mean < 25 ? 'warn' : '','M4 19V9m6 10V5m6 14v-7m4 7H2'],
  ]
})
const countText = computed(() => tr(displayed.value.length === 1 ? '{count} goal' : '{count} goals',{count:num(displayed.value.length)}))
const dirty = computed(() => !!wizard.value || !!detailTaskTitle.value.trim() || taskEditing.value || !!editingMeasures.size || !!pending.size || stale.value || (!props.active && !!detailId.value))
const detailProgress = computed(() => detail.value ? progress(detail.value) : {})
const milestones = computed(() => {
  const p = detailProgress.value
  return p.source === 'habit' && p.total > 0 ? [...new Set([.25,.5,.75,1].map(n => Math.ceil(p.total * n)))] : []
})
const caption = computed(() => {
  const p = detailProgress.value
  return p.pct === null ? tr('Habit progress unavailable') : p.source === 'measure' ? tr('Success measures') : tr(p.unit === 'days' ? '{done} / {total} days complete' : '{done} / {total} tasks complete',{done:num(p.done),total:num(p.total)})
})
const smartSummary = computed(() => {
  const g = detail.value
  if (!g) return []
  return [
    ['S · Specific',g.specific || g.title],
    ['M · Measurable',g.measures.map(measure => measure.metric + (measure.target != null ? ' ' + tr('(target {value})',{value:measureTarget(measure)}) : '')).join(' · ')],
    ['A · Achievable',detailProgress.value.source === 'habit' ? g.habitProgress?.habitName || tr('Daily habit') : tr(g.tasks.length === 1 ? '{count} task planned' : '{count} tasks planned',{count:num(g.tasks.length)})],
    ['R · Relevant',g.relevant],
    ['T · Time-bound',g.deadline ? tr('Due {date}',{date:dateLabel(g.deadline)}) : tr('No deadline')],
  ].filter(([,value]) => value)
})
const habitOptions = computed(() => {
  const options = (context.value?.habits || []).map(h => ({id:String(h.id),name:h.name}))
  const archived = goals.value.find(g => String(g.id) === wizard.value?.editId)?.habitProgress
  if (archived && !options.some(h => h.id === String(archived.habitId))) options.push({id:String(archived.habitId),name:tr('{name} (archived)',{name:archived.habitName || tr('Habit')})})
  return options
})
const measureTarget = measure => num(measure.target) + (measure.unit ? ' ' + measure.unit : '')
function deadline(goal) {
  const s = statusOf(goal)
  if (s !== 'active') return {label:tr(s === 'completed' ? '✓ Completed' : 'Archived')}
  if (!goal.deadline) return {label:tr('No deadline')}
  const days = (Date.parse(goal.deadline) - Date.parse(today())) / 86400000
  if (!Number.isFinite(days)) return {label:dateLabel(goal.deadline)}
  if (days < 0) return {cls:'overdue',label:tr('{days}d overdue · {date}',{days:num(-days),date:dateLabel(goal.deadline)})}
  if (days === 0) return {cls:'soon',label:tr('Due today')}
  if (days === 1) return {cls:'soon',label:tr('Due tomorrow')}
  return {cls:days <= 7 ? 'soon' : '',label:tr('{days}d left · {date}',{days:num(days),date:dateLabel(goal.deadline)})}
}
const priority = goal => ['low','medium','high'].includes(goal.priority) ? goal.priority : 'medium'
function notify(message,type='success') {
  if (life.signal.aborted) return
  toast.value = {message,type}
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = null },2400)
}
function mapMeasures(goal) {
  if (Array.isArray(goal.measures)) return goal.measures.map(measure => ({...measure,id:measure.id || uuid()}))
  return (goal.metric || goal.target != null || goal.unit) ? [{id:uuid(),metric:goal.metric || '',target:goal.target ?? null,unit:goal.unit || '',current:goal.current ?? null}] : []
}
const blankMeasure = () => ({id:uuid(),metric:'',target:null,unit:'',current:null})
const copyTasks = tasks => (Array.isArray(tasks) ? tasks : []).map(task => ({...task,id:task.id || uuid()}))
const hasUnsubmittedDetail = () => notesEditing.value || taskEditing.value || editingMeasures.size > 0 || detailTaskTitle.value.trim() !== ''
function adopt(override = false) {
  for (const k of [key,draftsKey]) {
    const rev = storage.getRevision(k)
    // Never move a writer's pinned revision while unsaved local editing is present.
    if (!override && (revision.get(k) === rev || stale.value || pending.has(k) || wizard.value || hasUnsubmittedDetail())) continue
    try {
      const parsed = JSON.parse(storage.getItem(k) ?? '{}')
      if (k === key) {
        const list = (Array.isArray(parsed?.goals) ? parsed.goals : []).map(g => ({...g,tasks:copyTasks(g.tasks),measures:mapMeasures(g)}))
        goalDoc.value = { ...(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}), goals:list }
        goals.value = list
        if (detailId.value && !detail.value) closeDetail()
        if (category.value && !categories.value.includes(category.value)) category.value = ''
      } else savedDrafts.value = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
      revision.set(k,rev)
    } catch { notify(tr("Couldn't read saved goals"),'error') }
  }
}
async function flush(k) {
  if (saving.has(k) || stale.value) return
  saving.add(k)
  try {
    while (pending.has(k) && !stale.value) {
      const value = pending.get(k)
      revision.set(k,await storage.writeChecked(k,value,revision.get(k) ?? null))
      if (value === pending.get(k)) pending.delete(k)
    }
    if (problemKey.value === k) { error.value = ''; problemKey.value = null }
  } catch (reason) {
    if (reason?.stateConflict) stale.value = true
    problemKey.value = k
    error.value = tr(stale.value ? 'Goals changed in another client. Your changes are still in this view; copy them before reloading.' : 'Unable to save goals. Your changes are still in this view.')
  } finally { saving.delete(k) }
}
function persist(k,value) {
  pending.set(k,JSON.stringify(value))
  void flush(k)
}
function saveGoals() { persist(key,{...goalDoc.value,goals:goals.value}) }
function saveDraft() { persist(draftsKey,savedDrafts.value) }
async function loadHabitContext() {
  const run = ++refreshTicket
  try {
    const result = await window.LifeGoalProgress.load(goals.value,true)
    if (run === refreshTicket && !life.signal.aborted) context.value = result
  } catch (ex) {
    if (run === refreshTicket && !life.signal.aborted) { context.value = null; notify(tr(ex.message),'error') }
  }
}
async function refresh() {
  if (!enabled.value || life.signal.aborted || !props.active || wizard.value || hasUnsubmittedDetail() || stale.value) return
  refresher ??= (async () => {
    await storage.sync()
    if (life.signal.aborted || !props.active) return
    adopt()
    await loadHabitContext()
  })().catch(ex => notify(ex.message,'error')).finally(() => { refresher = undefined })
  return refresher
}

function startWizard(id = null) {
  const goal = goals.value.find(g => String(g.id) === id)
  const draft = savedDrafts.value[id ?? 'new']
  const defaults = {
    gTitle:goal?.title || '',gSpecific:goal?.specific || '',gCategory:goal?.category || '',
    gRelevant:goal?.relevant || '',gPriority:goal?.priority || 'medium',gDeadline:goal?.deadline || '',
    gStart:goal ? goal.startDate || '' : today(),gProgressSource:goal ? window.LifeGoalProgress.source(goal) : 'checklist',
    gHabit:goal?.habitProgress ? String(goal.habitProgress.habitId) : '',gHabitTarget:String(goal?.habitProgress?.targetDays ?? 24),
  }
  const measures = draft ? mapMeasures({measures:draft.measures,metric:draft.fields?.gMetric,target:draft.fields?.gTarget || null,unit:draft.fields?.gUnit}) : mapMeasures(goal ?? {})
  const restoredStep = Number(draft?.step)
  wizard.value = {
    editId:id,step:Number.isInteger(restoredStep) && restoredStep >= 0 && restoredStep < stepLabels.length ? restoredStep : 0,
    fields:{...defaults,...draft?.fields}, tasks:copyTasks(draft?.tasks ?? goal?.tasks),
    measures:measures.length ? measures : [blankMeasure()],
  }
  taskTitle.value = draft?.taskTitle || ''
  closeDetail()
  wizardError.value = ''
  void nextTick(() => { if (wizard.value?.step === 0) titleField.value?.focus() })
}
const numberValue = value => String(value ?? '').trim() === '' ? null : Number(value)
function normalizedMeasure(measure) {
  return {...measure, metric:String(measure.metric ?? '').trim(), unit:String(measure.unit ?? '').trim(), target:numberValue(measure.target), current:numberValue(measure.current)}
}
function captureWizard() {
  if (!wizard.value) return
  const {step, fields, tasks, measures, editId} = wizard.value
  savedDrafts.value[editId ?? 'new'] = {
    step, fields:Object.fromEntries(Object.entries(fields).map(([id,value]) => [id,String(value ?? '')])),
    tasks:tasks.map(task => ({...task})), measures:measures.map(normalizedMeasure), taskTitle:taskTitle.value,
  }
}
function queueDraft() {
  captureWizard()
  clearTimeout(draftTimer)
  draftTimer = setTimeout(saveDraft,250)
}
function dismissWizard() {
  captureWizard()
  clearTimeout(draftTimer)
  if (wizard.value) saveDraft()
  wizard.value = null
  taskTitle.value = ''
}
function moveStep(index, message = '') {
  if (!wizard.value) return
  stepDirection.value = index < wizard.value.step ? 'step-back' : 'step-forward'
  wizard.value.step = index
  wizardError.value = message ? tr(message) : ''
  queueDraft()
}
const stepError = (index, final = false) => {
  const {fields:f,measures,tasks} = wizard.value
  if (index === 0 && !f.gTitle.trim()) return final ? 'Give your goal a title before saving.' : 'Give your goal a title before continuing.'
  if (index === 1) {
    const cleaned = measures.map(normalizedMeasure)
    const validNumber = n => n === null || (Number.isFinite(n) && n >= 0)
    const habitTarget = Number(f.gHabitTarget)
    const valid = f.gProgressSource === 'habit'
      ? !!f.gHabit && Number.isInteger(habitTarget) && habitTarget > 0
      : (f.gProgressSource !== 'measure' || cleaned.some(m => m.metric && m.target > 0))
        && cleaned.every(m => validNumber(m.current) && validNumber(m.target) && (m.metric || (m.target === null && m.current === null && !m.unit)))
    if (!valid || (f.gProgressSource !== 'habit' && measureRows.value?.querySelector('input:invalid'))) return 'Choose a habit and whole-day target, or name each measure and use valid numbers.'
  }
  if (index === 2 && f.gProgressSource === 'checklist' && !tasks.some(task => task.title.trim())) return final ? 'Add at least one task before saving.' : 'Add at least one task before continuing.'
  if (index === 4 && f.gProgressSource === 'habit' && (!f.gStart || !f.gDeadline || f.gStart > f.gDeadline || Number(f.gHabitTarget) > (Date.parse(f.gDeadline)-Date.parse(f.gStart))/86400000+1)) return 'Choose a valid date window with enough days for your target.'
  return ''
}
function nextStep() {
  const index = wizard.value.step
  const message = stepError(index)
  if (message) { wizardError.value = tr(message); return }
  moveStep(Math.min(index + 1,stepLabels.length - 1))
}
function saveWizard() {
  if (!wizard.value || stale.value) return
  const {fields:f,editId,tasks,measures} = wizard.value
  for (let index = 0; index < stepLabels.length; index++) {
    const message = stepError(index,true)
    if (message) {
      moveStep(index,message)
      if (index === 0) void nextTick(() => titleField.value?.focus())
      return
    }
  }
  const id = editId || uuid(), prior = goals.value.find(g => String(g.id) === id)
  const normalized = measures.map(normalizedMeasure).filter(m => m.metric)
  const goal = {
    ...prior,id:prior?.id ?? id,progressSource:f.gProgressSource,
    habitProgress:f.gProgressSource === 'habit' ? {
      ...prior?.habitProgress, habitId:f.gHabit, habitName:habitOptions.value.find(h => h.id === f.gHabit)?.name || prior?.habitProgress?.habitName || '',targetDays:Number(f.gHabitTarget),
    } : null,
    title:f.gTitle.trim(),specific:f.gSpecific.trim(),category:f.gCategory.trim(),relevant:f.gRelevant.trim(),
    measures:normalized,metric:normalized[0]?.metric || '',target:normalized[0]?.target ?? null,unit:normalized[0]?.unit || '',
    priority:f.gPriority,deadline:f.gDeadline || null,startDate:f.gStart || null,notes:prior?.notes || '',status:prior?.status || 'active',
    createdAt:prior?.createdAt || Date.now(),updatedAt:Date.now(),
    tasks:tasks.filter(task => task.title.trim()).map(task => ({...task,title:task.title.trim()})),
  }
  if (prior) goals.value = goals.value.map(g => String(g.id) === id ? goal : g)
  else goals.value.push(goal)
  saveGoals()
  clearTimeout(draftTimer)
  delete savedDrafts.value[editId ?? 'new']
  saveDraft()
  wizard.value = null
  taskTitle.value = ''
  if (editId) openDetail(id)
  void loadHabitContext()
  notify(tr(prior ? 'Goal updated' : 'Goal created'))
}
function wizardEnter(event) {
  if (event.isComposing || event.target.tagName === 'TEXTAREA' || event.target.tagName === 'BUTTON' || event.target.tagName === 'SELECT' || event.defaultPrevented) return
  event.preventDefault()
  if (wizard.value.step === stepLabels.length - 1) saveWizard()
  else nextStep()
}
function addMeasure() {
  const item = blankMeasure()
  wizard.value.measures.push(item)
  queueDraft()
  void nextTick(() => measureRows.value?.lastElementChild?.querySelector('input')?.focus())
}
function removeMeasure(id) {
  wizard.value.measures = wizard.value.measures.filter(m => m.id !== id)
  queueDraft()
}
function addWizardTask() {
  const title = taskTitle.value.trim()
  if (!title) return
  wizard.value.tasks.push({id:uuid(),title,done:false})
  taskTitle.value = ''
  wizardError.value = ''
  queueDraft()
  wizardTaskInput.value?.focus()
}
function openDetail(id) {
  if (!goals.value.some(g => String(g.id) === String(id))) return
  detailTaskTitle.value = ''
  taskEditing.value = false
  notesEditing.value = false
  editingMeasures.clear()
  detailId.value = String(id)
}
function closeDetail() {
  detailId.value = null
  taskEditing.value = false
  notesEditing.value = false
  editingMeasures.clear()
  detailTaskTitle.value = ''
}
function deleteGoal() {
  const g = detail.value
  if (!g || stale.value || !window.confirm(tr('Delete "{title}" and all its tasks?',{title:g.title}))) return
  goals.value = goals.value.filter(goal => goal.id !== g.id)
  closeDetail()
  saveGoals()
  notify(tr('Goal deleted'))
}
function changeGoal(fn) {
  const g = detail.value
  if (!g) return
  fn(g)
  g.updatedAt = Date.now()
  saveGoals()
}
function addDetailTask() {
  const title = detailTaskTitle.value.trim()
  if (!title) return
  changeGoal(g => { g.tasks.push({id:uuid(),title,done:false}) })
  detailTaskTitle.value = ''
  notify(tr('Task added'))
}
function bumpProgress() {
  const task = detail.value?.tasks.find(t => !t.done)
  if (!task) { notify(tr('All tasks complete — nice.')); return }
  if (window.confirm(tr('Mark "{title}" complete?',{title:task.title}))) {
    changeGoal(() => { task.done = true })
    notify(tr('Task complete'))
  }
}
function measureChanged(measure,event) {
  const input = event.currentTarget
  if (!input.checkValidity()) { input.reportValidity(); return }
  changeGoal(() => { measure.current = numberValue(input.value) })
  editingMeasures.delete(measure.id)
}
function syncDialogs() {
  const next = !props.active ? null : wizard.value ? wizardDialog.value : detail.value ? detailDialog.value : null
  for (const modal of [wizardDialog.value,detailDialog.value]) {
    if (modal !== next && modal?.open) modal.close()
  }
  if (next && !next.open) next.showModal()
}
function followRoute() {
  if (!props.active || !enabled.value) return
  const next = props.params?.goal
  if (next === lastGoalParam) return
  if (next && !wizard.value && !hasUnsubmittedDetail()) {
    if (goals.value.some(goal => String(goal.id) === String(next))) {
      lastGoalParam = next
      openDetail(next)
    }
  }
  else if (!next && lastGoalParam && !hasUnsubmittedDetail()) {
    if (detailId.value === lastGoalParam) closeDetail()
    lastGoalParam = next
  }
}
watch([() => props.active, wizard, detail],syncDialogs,{flush:'post'})
watch(() => [props.active,props.params?.goal],([active],[before]) => {
  followRoute()
  if (active && !before) void refresh()
})
function onStorageChange() {
  if (!enabled.value || !props.active) return
  adopt()
  followRoute()
}
onMounted(async () => {
  const style = document.createElement('style')
  style.textContent = '@scope (.lifeos-spa-goals) {\n' + css
    .replace(/^@import[^\n]*\n/m,'').replaceAll(':root',':scope')
    .replace(/(^|[}\n])\s*(html|body)(?=\s*{)/g,'$1 :scope')
    .replace(/\[data-theme=(?:"light"|light)\](?=\s*{)/g,'html[data-theme="light"] :scope') + '\n}'
  document.head.append(style)
  life.signal.addEventListener('abort',() => style.remove(),{once:true})
  try {
    await Promise.all([window.appStorageReady,loadClassicScript('/assets/goal-progress.js?v=workspace-dates-1'),loadClassicScript('/assets/record-uuid.js?v=goal-uuid-1')])
    if (life.signal.aborted) return
    enabled.value = true
    adopt(true)
    followRoute()
    void loadHabitContext()
    window.addEventListener('app-storage-change',onStorageChange,{signal:life.signal})
    window.addEventListener('focus',refresh,{signal:life.signal})
    document.addEventListener('visibilitychange',() => { if (!document.hidden) void refresh() },{signal:life.signal})
    refreshTimer = setInterval(() => { if (!document.hidden) void refresh() },60000)
  } catch (ex) {
    if (!life.signal.aborted) error.value = tr('Goals failed to load. Reopen the workspace to try again.')
  }
})
onBeforeUnmount(() => {
  life.abort()
  clearTimeout(draftTimer); clearTimeout(toastTimer); clearInterval(refreshTimer)
  for (const modal of [detailDialog.value,wizardDialog.value]) if (modal?.open) modal.close()
})
</script>

<template>
  <div class="lifeos-spa-goals" :hidden="!active" :data-lifeos-draft="dirty ? '' : undefined">
    <div class="aurora" aria-hidden="true"><span></span><span></span><span></span></div>
    <p v-if="error" class="section-error" role="alert">{{ error }}
      <button v-if="!stale && problemKey" type="button" @click="flush(problemKey)">{{ tr('Retry') }}</button>
    </p>
    <div class="app-container">
      <header class="page-header">
        <div class="title-block">
          <div class="eyebrow">{{ tr('SMART Goal Tracker') }}</div><h1>{{ tr('Goals') }}</h1>
          <p class="page-intro">{{ tr('Turn your plans into steady progress.') }}</p>
        </div>
        <div class="header-actions">
          <select id="categoryFilter" v-model="category" class="select" :aria-label="tr('Filter by category')">
            <option value="">{{ tr('All categories') }}</option>
            <option v-for="name in categories" :key="name" :value="name" data-i18n-skip>{{ name }}</option>
          </select>
          <select id="statusFilter" v-model="status" class="select" :aria-label="tr('Filter by status')">
            <option value="">{{ tr('All statuses') }}</option>
            <option value="active">{{ tr('Active') }}</option><option value="completed">{{ tr('Completed') }}</option><option value="archived">{{ tr('Archived') }}</option>
          </select>
          <button id="newGoalBtn" type="button" class="btn-primary" :disabled="!enabled || stale" @click="startWizard()">{{ tr('＋ New goal') }}</button>
        </div>
      </header>
      <section id="statsRow" class="stats-row" :aria-label="tr('Overview stats')">
        <div v-for="[name,label,value,tone,shape] in stats" :key="name" class="stat-card" :class="'stat-' + name">
          <span class="stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path :d="shape"/></svg></span>
          <div><div class="label">{{ tr(label) }}</div><div class="value" :class="tone">{{ value }}</div></div>
        </div>
      </section>
      <div class="goals-list-heading"><h2>{{ tr('Your goals') }}</h2><span id="goalListCount">{{ countText }}</span></div>
      <main id="goalsMain" class="goal-sections" aria-live="polite">
        <p v-if="goals.length && !displayed.length" class="empty-state">{{ tr('No goals match these filters.') }}</p>
        <section v-for="group in sections" :key="group.name" class="goal-section" :class="{'completed-section':group.name === 'completed'}"
          :aria-labelledby="group.name === 'completed' ? 'completedGoalsHeading' : undefined" :aria-label="group.name === 'ongoing' ? tr('Goals') : undefined">
          <header v-if="group.name === 'completed'" class="completed-heading">
            <div><h2 id="completedGoalsHeading">{{ tr('Completed') }} <span aria-hidden="true">🎉</span></h2><p>{{ tr('Take a moment to celebrate how far you have come.') }}</p></div>
            <span class="completed-count">{{ num(group.goals.length) }}</span>
          </header>
          <div class="goals-grid">
            <article v-for="goal in group.goals" :key="goal.id" class="goal-card" :class="statusOf(goal)" :data-id="goal.id" tabindex="0" role="button"
              :aria-label="tr('Open goal: {title}',{title:goal.title || tr('Untitled goal')})" @click="openDetail(goal.id)" @keydown.enter.prevent="openDetail(goal.id)" @keydown.space.prevent="openDetail(goal.id)">
              <div class="goal-card-context"><span class="goal-category" data-i18n-skip>{{ goal.category || tr('Uncategorized') }}</span><span v-if="statusOf(goal) === 'completed'" class="achievement-mark" :aria-label="tr('Goal achieved')">✦</span></div>
              <div class="goal-card-heading"><span class="priority-dot" :class="priority(goal)" :title="tr(priority(goal) + ' priority')" :aria-label="tr(priority(goal) + ' priority')"></span><h3 dir="auto" data-i18n-skip>{{ goal.title || tr('Untitled goal') }}</h3></div>
              <div class="progress-track" role="progressbar" :aria-label="tr('Goal progress')" :aria-valuemin="0" :aria-valuemax="100"
                :aria-valuenow="progress(goal).pct ?? undefined" :aria-valuetext="progress(goal).pct == null ? tr('Unavailable') : undefined">
                <div class="progress-fill" :style="{width:(progress(goal).pct ?? 0) + '%'}"></div>
              </div>
              <div class="footer-row"><span class="deadline" :class="deadline(goal).cls">{{ deadline(goal).label }}</span><strong class="goal-card-pct">{{ progress(goal).pct == null ? '—' : pctText(progress(goal).pct) }}</strong></div>
            </article>
          </div>
        </section>
      </main>
      <div id="emptyState" class="empty-state" :hidden="!enabled || !!goals.length">
        <span class="empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/></svg></span>
        <strong>{{ tr('No goals yet') }}</strong>
        <span>{{ tr('Set your first goal with the SMART framework.') }}</span>
        <button type="button" class="btn-primary" :disabled="!enabled || stale" @click="startWizard()">{{ tr('＋ New goal') }}</button>
      </div>
    </div>

    <dialog id="wizardModal" ref="wizardDialog" class="wizard-modal" aria-labelledby="wizardTitle" @click.self="dismissWizard" @cancel.prevent="dismissWizard">
      <form v-if="wizard" id="wizardForm" class="wizard-form" method="dialog" novalidate
        @submit.prevent="saveWizard" @keydown.enter="wizardEnter" @click.self="dismissWizard" @input="queueDraft" @change="queueDraft">
        <div class="modal-header">
          <div><div id="wizardEyebrow" class="eyebrow">{{ tr(wizard.editId ? 'Edit Goal' : 'New Goal') }}</div><h3 id="wizardTitle">{{ tr(wizard.editId ? 'Refine this SMART goal' : 'Define a SMART goal') }}</h3></div>
          <button id="closeWizard" type="button" class="icon-btn modal-close" :title="tr('Close')" :aria-label="tr('Close')" @click="dismissWizard">×</button>
        </div>
        <ol id="wizardSteps" class="wizard-steps" :aria-label="tr('SMART framework steps')">
          <li v-for="([name,label],index) in stepLabels" :key="name" :data-step="name" :aria-current="index === wizard.step ? 'step' : undefined" :class="{'is-complete':index < wizard.step}">{{ tr(label) }}</li>
        </ol>
        <input id="goalId" type="hidden" :value="wizard.editId ?? ''">
        <div class="wizard-panel" data-panel="specific" :hidden="wizard.step !== 0" :class="wizard.step === 0 && stepDirection">
          <p class="wizard-help">{{ tr('What exactly do you want to achieve? Be as precise as possible.') }}</p>
          <label class="field"><span>{{ tr('Title') }}</span><input id="gTitle" ref="titleField" v-model="wizard.fields.gTitle" class="input" maxlength="120" :placeholder="tr('Run a half-marathon')" required @input="wizardError = ''"></label>
          <label class="field"><span>{{ tr('Specific description') }}</span><textarea id="gSpecific" v-model="wizard.fields.gSpecific" class="textarea" rows="3" maxlength="500" :placeholder="tr('What, why, and for whom?')"></textarea></label>
          <label class="field"><span>{{ tr('Category') }}</span><input id="gCategory" v-model="wizard.fields.gCategory" class="input" maxlength="40" :placeholder="tr('Health, Career, Finance…')" list="categoryList"><datalist id="categoryList"><option v-for="name in categories" :key="name" :value="name"></option></datalist></label>
        </div>
        <div class="wizard-panel" data-panel="measurable" :hidden="wizard.step !== 1" :class="wizard.step === 1 && stepDirection">
          <p class="wizard-help">{{ tr('Add one or more success measures. Each can have its own target and unit.') }}</p>
          <label class="field"><span>{{ tr('Track progress with') }}</span><select id="gProgressSource" v-model="wizard.fields.gProgressSource" class="select"><option value="checklist">{{ tr('Checklist') }}</option><option value="measure">{{ tr('Success measures') }}</option><option value="habit">{{ tr('Linked habit') }}</option></select></label>
          <div id="habitProgressFields" :hidden="wizard.fields.gProgressSource !== 'habit'">
            <label class="field"><span>{{ tr('Habit') }}</span><select id="gHabit" v-model="wizard.fields.gHabit" class="select"><option value="">{{ tr(context ? 'Choose a habit' : 'Habits unavailable — refresh to retry') }}</option><option v-for="habit in habitOptions" :key="habit.id" :value="habit.id" data-i18n-skip>{{ habit.name }}</option></select></label>
            <label class="field"><span>{{ tr('Completed days target') }}</span><input id="gHabitTarget" v-model="wizard.fields.gHabitTarget" class="input" type="number" min="1" step="1"></label>
            <p class="wizard-help">{{ tr('Automatically counted from Habittify within your goal dates. Each day counts once.') }}</p>
          </div>
          <div id="wizardMeasures" ref="measureRows" :hidden="wizard.fields.gProgressSource === 'habit'">
            <div v-for="(measure,index) in wizard.measures" :key="measure.id" class="measure-editor" :data-id="measure.id">
              <div class="measure-heading"><strong>{{ tr('Measure {number}',{number:num(index + 1)}) }}</strong><button type="button" class="icon-btn" :aria-label="tr('Remove measure {number}',{number:num(index + 1)})" @click="removeMeasure(measure.id)">×</button></div>
              <label class="field"><span>{{ tr('Success measure') }}</span><input v-model="measure.metric" class="input" data-measure="metric" maxlength="120" :placeholder="tr('e.g. Books read')"></label>
              <div class="measure-values">
                <label class="field"><span>{{ tr('Current value') }}</span><input v-model="measure.current" class="input" data-measure="current" type="number" step="any" min="0" :placeholder="tr('Not recorded')"></label>
                <label class="field"><span>{{ tr('Target value') }}</span><input v-model="measure.target" class="input" data-measure="target" type="number" step="any" min="0" :placeholder="tr('e.g. 12')"></label>
                <label class="field"><span>{{ tr('Unit') }}</span><input v-model="measure.unit" class="input" data-measure="unit" maxlength="20" :placeholder="tr('e.g. books')"></label>
              </div>
            </div>
          </div>
          <button id="addMeasureBtn" type="button" class="btn-ghost" :hidden="wizard.fields.gProgressSource === 'habit'" @click="addMeasure">{{ tr('＋ Add measure') }}</button>
        </div>
        <div class="wizard-panel" data-panel="achievable" :hidden="wizard.step !== 2" :class="wizard.step === 2 && stepDirection">
          <p class="wizard-help" :hidden="wizard.fields.gProgressSource === 'habit'">{{ tr('Break the goal into small, doable tasks. Add at least one.') }}</p>
          <p id="habitPlanHelp" class="wizard-help" :hidden="wizard.fields.gProgressSource !== 'habit'">{{ tr('Your habit is your daily action. Record it in Habittify; progress updates automatically.') }}</p>
          <div class="task-editor" :hidden="wizard.fields.gProgressSource === 'habit'">
            <input id="taskTitle" ref="wizardTaskInput" v-model="taskTitle" class="input" maxlength="150" :placeholder="tr('First task — e.g., pick a race')" @keydown.enter.prevent.stop="addWizardTask">
            <button id="addTaskBtn" type="button" class="btn-ghost" @click="addWizardTask">{{ tr('＋ Add') }}</button>
          </div>
          <GoalTaskList wizard :hidden="wizard.fields.gProgressSource === 'habit'" :tasks="wizard.tasks" @change="wizard.tasks = $event; queueDraft()" />
        </div>
        <div class="wizard-panel" data-panel="relevant" :hidden="wizard.step !== 3" :class="wizard.step === 3 && stepDirection">
          <p class="wizard-help">{{ tr('Why does this matter to you right now?') }}</p>
          <label class="field"><span>{{ tr('Why this goal?') }}</span><textarea id="gRelevant" v-model="wizard.fields.gRelevant" class="textarea" rows="3" maxlength="400" :placeholder="tr('It connects to long-term health…')"></textarea></label>
          <label class="field"><span>{{ tr('Priority') }}</span><select id="gPriority" v-model="wizard.fields.gPriority" class="select"><option value="low">{{ tr('Low') }}</option><option value="medium">{{ tr('Medium') }}</option><option value="high">{{ tr('High') }}</option></select></label>
        </div>
        <div class="wizard-panel" data-panel="timebound" :hidden="wizard.step !== 4" :class="wizard.step === 4 && stepDirection">
          <p class="wizard-help">{{ tr('When will it be done? A deadline makes it real.') }}</p>
          <label class="field"><span>{{ tr('Deadline') }}</span><input id="gDeadline" v-model="wizard.fields.gDeadline" class="input" type="date"></label>
          <label class="field"><span>{{ tr('Start date') }}</span><input id="gStart" v-model="wizard.fields.gStart" class="input" type="date"></label>
        </div>
        <p id="wizardError" class="wizard-error" role="alert" :hidden="!wizardError">{{ wizardError }}</p>
        <div class="wizard-actions"><button id="prevStepBtn" type="button" class="btn-ghost" :hidden="wizard.step === 0" @click="moveStep(wizard.step - 1)">{{ tr('← Back') }}</button>
          <span id="wizardProgress" class="wizard-progress">{{ tr('Step {current} of {total} · {name}',{current:num(wizard.step + 1),total:num(stepLabels.length),name:tr(stepLabels[wizard.step][1])}) }}</span>
          <button id="nextStepBtn" type="button" class="btn-ghost" :hidden="wizard.step === stepLabels.length - 1" @click="nextStep">{{ tr('Next →') }}</button>
          <button id="wizardSubmit" type="submit" class="btn-primary" :hidden="wizard.step !== stepLabels.length - 1" :disabled="stale">{{ tr('Save goal') }}</button>
        </div>
      </form>
    </dialog>

    <dialog id="detailModal" ref="detailDialog" class="detail-modal" aria-labelledby="detailTitle" @click.self="closeDetail" @cancel.prevent="closeDetail">
      <template v-if="detail">
        <div class="detail-header">
          <div><div id="detailCategory" class="eyebrow" data-i18n-skip>{{ detail.category || tr('Uncategorized') }}</div><h3 id="detailTitle" data-i18n-skip>{{ detail.title }}</h3></div>
          <button id="closeDetail" type="button" class="icon-btn modal-close" :title="tr('Close')" :aria-label="tr('Close')" @click="closeDetail">×</button>
        </div>
        <div id="detailMeta" class="detail-meta">
          <span><strong>{{ tr(statusOf(detail)) }}</strong></span>
          <span>{{ tr('Priority:') }} <strong>{{ tr(priority(detail)) }}</strong></span>
          <span v-if="detail.startDate">{{ tr('Started {date}',{date:dateLabel(detail.startDate)}) }}</span>
          <span>{{ detail.deadline ? tr('Due {date}',{date:dateLabel(detail.deadline)}) : tr('No deadline') }}</span>
          <span v-if="detail.measures.length"><strong>{{ tr(detail.measures.length === 1 ? '{count} success measure' : '{count} success measures',{count:num(detail.measures.length)}) }}</strong></span>
        </div>
        <section class="detail-progress">
          <div class="progress-head"><strong id="progressLabel">{{ detailProgress.pct == null ? '—' : pctText(detailProgress.pct) }}</strong><span id="progressCount">{{ caption }}</span></div>
          <div class="progress-track"><div id="progressFill" class="progress-fill" :style="{width:(detailProgress.pct ?? 0) + '%'}"></div></div>
          <div class="progress-actions">
            <button id="bumpProgressBtn" type="button" class="btn-ghost" :hidden="detailProgress.source !== 'checklist'" @click="bumpProgress">{{ tr('＋ Update progress') }}</button>
            <button id="editGoalBtn" type="button" class="btn-ghost" :disabled="stale" @click="startWizard(String(detail.id))">{{ tr('Edit SMART') }}</button>
            <button id="deleteGoalBtn" type="button" class="btn-ghost btn-danger" :disabled="stale" @click="deleteGoal">{{ tr('Delete') }}</button>
          </div>
        </section>
        <section id="habitMilestones" class="habit-milestones" :hidden="detailProgress.source !== 'habit'">
          <a href="/habittify/">{{ tr('Open Habittify ↗') }}</a>
          <div><span v-for="days in milestones" :key="days" :class="{reached:detailProgress.done !== null && detailProgress.done >= days}">
            {{ detailProgress.done !== null && detailProgress.done >= days ? '✓ ' : '' }}{{ tr('{count} days',{count:num(days)}) }}
          </span></div>
        </section>
        <dl id="smartSummary" class="smart-summary">
          <template v-for="[label,value] in smartSummary" :key="label"><dt class="full">{{ tr(label) }}</dt><dd class="full" data-i18n-skip>{{ value }}</dd></template>
        </dl>
        <section id="detailMeasures" class="measures-section" :aria-label="tr('Goal measures')" :hidden="detailProgress.source === 'habit' || !detail.measures.length">
          <h4>{{ tr('Success measures') }}</h4>
          <div v-for="(measure,index) in detail.measures" :key="measure.id" class="measure-result">
            <div><strong data-i18n-skip>{{ measure.metric || tr('Measure {number}',{number:num(index + 1)}) }}</strong><small>{{ measure.target != null ? tr('Target: {value}',{value:measureTarget(measure)}) : tr('No numeric target') }}</small></div>
            <label class="field"><span>{{ tr('Current value') }}</span><input class="input" type="number" min="0" step="any" :value="editingMeasures.get(measure.id) ?? measure.current ?? ''"
              :placeholder="tr('Not recorded')" :aria-label="measure.metric ? tr('Current value for {name}',{name:measure.metric}) : tr('Current value for measure {number}',{number:num(index + 1)})"
              @input="editingMeasures.set(measure.id,$event.target.value)" @change="measureChanged(measure,$event)"></label>
          </div>
        </section>
        <section id="detailTaskSection" class="tasks-section" :hidden="detailProgress.source === 'habit'">
          <h4>{{ tr('Tasks') }}</h4>
          <form id="addTaskForm" class="add-task-row" @submit.prevent="addDetailTask">
            <input id="newTaskInput" v-model="detailTaskTitle" class="input" maxlength="150" :placeholder="tr('Add a task…')" :aria-label="tr('Add a task…')" required>
            <button type="submit" class="btn-primary">{{ tr('＋ Add') }}</button>
          </form>
          <GoalTaskList :key="detail.id" :tasks="detail.tasks" @editing="taskEditing = $event" @change="changeGoal(g => { g.tasks = $event })" />
        </section>
        <section class="notes-section">
          <h4>{{ tr('Notes & reflections') }}</h4>
          <textarea id="goalNotes" class="textarea" rows="3" maxlength="2000" :value="detail.notes || ''" :placeholder="tr('Wins, blockers, journal-style notes…')"
            :aria-label="tr('Notes & reflections')" @focus="notesEditing = true" @blur="notesEditing = false; onStorageChange()" @input="changeGoal(g => { g.notes = $event.target.value })"></textarea>
        </section>
      </template>
    </dialog>
    <div id="toast" class="toast" :class="toast ? [toast.type,'show'] : []" role="status">{{ toast?.message }}</div>
  </div>
</template>
