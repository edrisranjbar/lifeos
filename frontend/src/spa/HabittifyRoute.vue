<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import css from '../../../public_html/habittify/static/style.css?raw'
import { toISODate, jalaliFromDate, normalizeMonth, getMonthDays } from '../../../public_html/habittify/static/calendar-math.mjs'

const props = defineProps({ active: Boolean })
const life = new AbortController()
const i18n = window.lifeOsI18n
const { t, number } = i18n
const plain = value => number(value, { useGrouping: false })
const pct = value => t('{value}%', { value: number(value) })
const jalali = 'Farvardin Ordibehesht Khordad Tir Mordad Shahrivar Mehr Aban Azar Dey Bahman Esfand'.split(' ')
const gregorian = 'January February March April May June July August September October November December'.split(' ')
const weekdays = 'Sun Mon Tue Wed Thu Fri Sat'.split(' ')
const storage = window.appStorage
const dates = window.lifeOsDates
const calendar = ref('gregorian')
const today = ref(dates.localDate())
const todayIso = computed(() => toISODate(today.value))
const prev = date => { const copy = new Date(date); copy.setDate(copy.getDate() - 6); return copy }
const monthOf = date => {
  if (calendar.value === 'gregorian') return { y: date.getFullYear(), m: date.getMonth() + 1 }
  const {jy:y,jm:m} = jalaliFromDate(date)
  return { y, m }
}
const month = ref(monthOf(today.value))
const months = computed(() => calendar.value === 'jalali' ? jalali : gregorian)
const monthName = computed(() => t('{month} {year}', { month: t(months.value[month.value.m - 1]), year: plain(month.value.y) }))
const dayLabel = date => {
  const {jy,jm,jd} = calendar.value === 'jalali'
    ? jalaliFromDate(date)
    : { jy: date.getFullYear(), jm: date.getMonth() + 1, jd: date.getDate() }
  return t('{day} {month} {year}', {day:plain(jd), month:t(months.value[jm - 1]), year:plain(jy)})
}
const monthDays = computed(() => {
  const {y,m} = month.value
  if (calendar.value === 'jalali') return getMonthDays(y,m).map(day => ({ ...day, d:day.jd }))
  return Array.from({ length:new Date(y,m,0).getDate() }, (_, offset) => {
    const date = new Date(y,m - 1,offset + 1)
    return { d:offset + 1, date, iso:toISODate(date), weekday:date.getDay() }
  })
})
const range = computed(() => ({start:monthDays.value[0].iso,end:monthDays.value.at(-1).iso}))
const habits = ref([]), categories = ref([]), logs = ref({}), recent = ref({})
const ready = ref(false), loading = ref(true)
const categoryName = ref(''), addName = ref(''), addCategory = ref('')
const editId = ref(null), editName = ref(''), editCategory = ref('')
const busy = reactive(new Set()), dialog = ref(null)
const addDialog = ref(null), editDialog = ref(null), addInput = ref(null)
const toast = ref(''), toastShown = ref(false)
let toastTimer, monthRequest = 0, revision = 0, preferences

const hasDone = (habitId, iso) => (iso === todayIso.value ? recent.value : logs.value)[iso]?.includes(habitId) || false
const eligible = iso => habits.value.filter(h => !h.created_at || h.created_at.slice(0,10) <= iso)
const countDone = (source, iso, list) => list.filter(h => source[iso]?.includes(h.id)).length
const daily = computed(() => countDone(recent.value,todayIso.value,habits.value))
const week = computed(() => Array.from({length:7}, (_, i) => {
  const date = prev(today.value); date.setDate(date.getDate() + i)
  const iso = toISODate(date), list = eligible(iso), done = countDone(recent.value,iso,list)
  return {iso,date,done,total:list.length,percent:list.length ? Math.round(done / list.length * 100) : 0}
}))
const checkins = computed(() => week.value.reduce((sum,day) => sum + day.done,0))
const possible = computed(() => week.value.reduce((sum,day) => sum + day.total,0))
const practiced = computed(() => week.value.filter(day => day.done).length)
const elapsed = computed(() => monthDays.value.filter(day => day.iso <= todayIso.value))
const monthly = computed(() => {
  let total = 0, done = 0, active = 0
  for (const day of elapsed.value) {
    const list = eligible(day.iso), count = countDone(logs.value,day.iso,list)
    total += list.length; done += count
    if (countDone(logs.value,day.iso,habits.value)) active++
  }
  return { percent:total ? Math.round(done / total * 100) : 0, active,
    consistency:elapsed.value.length ? Math.round(active / elapsed.value.length * 100) : 0 }
})
const encouragement = computed(() => !habits.value.length ? t('Start with one small habit.')
  : daily.value === habits.value.length ? t('Your daily practice is complete. Well done.')
  : daily.value ? t(habits.value.length - daily.value === 1 ? '{count} small step left for today.' : '{count} small steps left for today.', {count:number(habits.value.length - daily.value)}) : '')
const levels = computed(() => monthDays.value.map(day => {
  const done = countDone(logs.value,day.iso,habits.value)
  const ratio = habits.value.length ? done / habits.value.length : 0
  return {...day, done, level:ratio >= .99 ? 4 : ratio >= .66 ? 3 : ratio >= .33 ? 2 : ratio ? 1 : 0}
}))
const categoryUsage = computed(() => {
  const usage = new Map()
  for (const habit of habits.value) usage.set(habit.category,(usage.get(habit.category) || 0) + 1)
  return usage
})
function message(value) {
  if (life.signal.aborted) return
  toast.value = value
  toastShown.value = true
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toastShown.value = false },1800)
}
async function api(route, method = 'GET', payload) {
  const [path, query = ''] = route.split('?')
  const headers = { 'Content-Type': 'application/json' }
  if (method !== 'GET') headers['X-CSRF-Token'] = await storage.csrfToken()
  const response = await fetch('/habittify/api.php?route=' + encodeURIComponent(path) + (query ? '&' + query : ''), {
    method, headers, redirect:'error', ...(method === 'GET' ? {signal:life.signal} : {}),
    ...(payload ? {body:JSON.stringify(payload)} : {}),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(t(data.error || 'Request failed'))
  return data
}
async function readLogs(start, end) {
  const data = (await api('logs?start=' + start + '&end=' + end)).logs || {}
  return Object.fromEntries(Object.entries(data).map(([date,ids]) => [date,ids.map(Number)]))
}
async function updateMonth() {
  const ticket = ++monthRequest, version = revision
  const {start,end} = range.value
  const next = await readLogs(start,end)
  if (ticket === monthRequest && version === revision && !life.signal.aborted) logs.value = next
}
async function refresh() {
  const version = revision, day = todayIso.value
  const [all, groups, weekLogs] = await Promise.all([
    api('habits'),api('categories'),readLogs(toISODate(prev(today.value)),day),updateMonth(),
  ])
  if (life.signal.aborted) return
  habits.value = all.habits.map(habit => ({...habit, id:Number(habit.id)}))
  categories.value = groups.categories.map(category => ({...category, id:Number(category.id)}))
  if (version === revision && day === todayIso.value) recent.value = weekLogs
}
async function changeMonth(delta) {
  const next = delta ? normalizeMonth(month.value.y,month.value.m+delta) : null
  month.value = next ? {y:next.jy,m:next.jm} : monthOf(today.value)
  try { await updateMonth(); if (!delta) message(t('Returned to current month')) }
  catch (error) { message(error.message) }
}
async function write(key, action) {
  if (busy.has(key)) return
  busy.add(key)
  try { await action() }
  catch (error) { message(error.message) }
  finally { busy.delete(key) }
}
function assignLog(source, habitId, iso, done) {
  const ids = new Set(source[iso] || [])
  if (done) ids.add(habitId)
  else ids.delete(habitId)
  source[iso] = Array.from(ids)
}
function toggle(habitId, iso) {
  return write('check:' + habitId + ':' + iso, async () => {
    const result = await api('logs/toggle','POST',{habit_id:habitId,date:iso,done:!hasDone(habitId,iso)})
    window.dispatchEvent(new Event('lifeos-habit-changed'))
    revision++
    assignLog(logs.value,habitId,iso,result.done)
    assignLog(recent.value,habitId,iso,result.done)
    // Refresh if navigation changed the displayed range during the write.
    await updateMonth()
  })
}
async function startAdd() {
  dialog.value = 'add'
  await nextTick()
  addInput.value?.focus()
}
function startEdit(habit) {
  editId.value = habit.id; editName.value = habit.name
  editCategory.value = categories.value.some(group => group.name === habit.category) ? habit.category : ''
  dialog.value = 'edit'
}
function saveHabit(edit = false) {
  const name = (edit ? editName : addName).value.trim()
  if (!name) { message(t('Habit name is required')); return }
  const category = (edit ? editCategory : addCategory).value.trim()
  const id = editId.value
  return write(edit ? 'edit' : 'add',async () => {
    await api(edit ? 'habits/' + id : 'habits',edit ? 'PUT' : 'POST',{name,category,color:'#64748b'})
    if (!edit) { addName.value = ''; addCategory.value = '' }
    dialog.value = null
    await refresh()
    message(t(edit ? 'Habit updated' : 'Habit added'))
  })
}
function deleteHabit() {
  const habit = habits.value.find(h => h.id === editId.value)
  if (!habit || !window.confirm(t('Remove “{name}”? This also deletes its check-in history.', {name:habit.name}))) return
  return write('edit',async () => { await api('habits/' + habit.id,'DELETE'); dialog.value = null; await refresh(); message(t('Habit removed')) })
}
function addGroup() {
  const name = categoryName.value.trim()
  if (!name) return
  return write('group:add',async () => { await api('categories','POST',{name}); categoryName.value = ''; await refresh(); message(t('Category added')) })
}
function renameGroup(category) {
  const name = window.prompt(t('Rename category'),category.name)?.trim()
  if (!name || name === category.name) return
  return write('group:' + category.id,async () => { await api('categories/' + category.id,'PUT',{name}); await refresh(); message(t('Category renamed')) })
}
function deleteGroup(category) {
  if (!window.confirm(t('Delete category “{name}”? Habits using it become uncategorized.', {name:category.name}))) return
  return write('group:' + category.id,async () => { await api('categories/' + category.id,'DELETE'); await refresh(); message(t('Category deleted')) })
}
function preferencesChanged() {
  if (!props.active || !ready.value) return
  const next = storage.getItem('edi_calendar_v1') === 'jalali' ? 'jalali' : 'gregorian'
  const nextDate = dates.localDate(), zone = dates.timezone()
  if (calendar.value === next && preferences === zone && todayIso.value === toISODate(nextDate)) return
  const reset = calendar.value !== next || preferences !== zone
  calendar.value = next; preferences = zone; today.value = nextDate
  if (reset) month.value = monthOf(nextDate)
  void refresh().catch(error => message(error.message))
}
watch(() => props.active,active=>{
  if(active && ready.value) void refresh().catch(error=>message(error.message))
})
watch([() => props.active, dialog], ([active, current]) => {
  for (const [name, modal] of [['add',addDialog.value],['edit',editDialog.value]]) {
    if (active && current === name) { if (modal && !modal.open) modal.showModal() }
    else if (modal?.open) modal.close()
  }
  if (active) preferencesChanged()
},{ flush:'post' })
onMounted(async () => {
  window.addEventListener('lifeos-habits-change', () => { revision++; void refresh().catch(() => {}) }, {signal:life.signal})
  // Runtime selector scoping keeps the legacy visual styles without their DOM controller.
  const style = document.createElement('style')
  style.textContent = '@scope (.lifeos-spa-habittify) {\n' + css
    .replace(/^@import[^\n]*\n/m,'').replaceAll(':root',':scope')
    .replace(/(^|[}\n])\s*(html|body)(?=\s*{)/g,'$1 :scope')
    .replace(/\[data-theme=(?:"light"|light)\](?=\s*{)/g,'html[data-theme="light"] :scope') + '\n}'
  document.head.append(style)
  life.signal.addEventListener('abort',() => style.remove(),{once:true})
  try {
    await window.appStorageReady
    if (life.signal.aborted) return
    calendar.value = storage.getItem('edi_calendar_v1') === 'jalali' ? 'jalali' : 'gregorian'
    preferences = dates.timezone()
    today.value = dates.localDate()
    month.value = monthOf(today.value)
    ready.value = true
    await refresh()
    const syncHabits = () => { if (props.active) void refresh().catch(error=>message(error.message)) }
    window.addEventListener('lifeos-todo-checkin',syncHabits,{signal:life.signal})
    window.addEventListener('focus',syncHabits,{signal:life.signal})
    window.addEventListener('app-storage-change',preferencesChanged,{signal:life.signal})
  } catch (error) { message(error.message) }
  finally { loading.value = false }
})
onBeforeUnmount(() => { life.abort(); clearTimeout(toastTimer) })
</script>

<template>
  <div class="lifeos-spa-habittify" :hidden="!active" :data-lifeos-draft="dialog || busy.size || categoryName.trim() ? '' : undefined">
    <main class="app">
      <header class="page-heading">
        <div><h1>{{ t('Habits') }}</h1></div>
        <button id="gridAddHabit" class="primary-btn" type="button" :disabled="loading" @click="startAdd">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
          <span>{{ t('New habit') }}</span>
        </button>
      </header>
      <div class="daily-layout">
        <section class="panel daily-panel" aria-labelledby="todayHeading">
          <div class="section-title">
            <div><h2 id="todayHeading">{{ t('Your daily practice') }}</h2><p class="small-note" id="todayDateLabel">{{ dayLabel(today) }}</p></div>
            <span class="pill-label" id="todayCount">{{ loading ? t('Loading…') : t('{done} / {total} done',{done:number(daily),total:number(habits.length)}) }}</span>
          </div>
          <div class="daily-progress">
            <div class="daily-progress-track"><span id="todayProgressFill" :style="{width:(habits.length ? daily / habits.length * 100 : 0) + '%'}"></span></div>
            <p id="todayEncouragement" :hidden="!encouragement">{{ encouragement }}</p>
          </div>
          <div class="today-list" id="todayList">
            <div v-if="loading" class="empty-state">{{ t('Loading your habits…') }}</div>
            <div v-else-if="!habits.length" class="empty-state">
              <span class="empty-symbol" aria-hidden="true">◇</span><strong>{{ t('Begin with something small') }}</strong>
              {{ t('Read one page. Take a short walk.') }}<br>{{ t('Create a habit you can repeat.') }}
            </div>
            <div v-else v-for="habit in habits" :key="habit.id" class="today-item" :class="{done:hasDone(habit.id,todayIso)}" :data-today-habit="habit.id">
              <button type="button" class="today-check" :class="{done:hasDone(habit.id,todayIso)}" :data-toggle-today="habit.id"
                :aria-label="t(hasDone(habit.id,todayIso) ? 'Uncheck {name} for today' : 'Complete {name} for today',{name:habit.name})"
                :aria-pressed="String(hasDone(habit.id,todayIso))" :disabled="busy.has('check:' + habit.id + ':' + todayIso)"
                @click="toggle(habit.id,todayIso)">✓</button>
              <div><span class="today-name" dir="auto">{{ habit.name }}</span><span class="today-meta">{{ habit.category || t('Daily practice') }}</span></div>
              <button type="button" class="icon-btn" :data-edit-today="habit.id" :aria-label="t('Edit {name}',{name:habit.name})" @click="startEdit(habit)">⋯</button>
            </div>
          </div>
          <p class="practice-tip">◇ {{ t('Keep the habit small enough to do on a busy day.') }}</p>
        </section>
        <aside class="panel week-panel">
          <span class="eyebrow">{{ t('THE BIGGER PICTURE') }}</span><h2>{{ t('Your last 7 days') }}</h2>
          <div class="week-score"><strong id="weekCompletion">{{ possible ? pct(Math.round(checkins / possible * 100)) : '—' }}</strong><span>{{ t('of possible check-ins') }}</span></div>
          <div id="weekBars" class="week-bars" :aria-label="t('Daily completion over the last seven days')">
            <div v-for="day in week" :key="day.iso" class="week-day" :class="{'is-today':day.iso === todayIso}" :title="t('{date}: {done}/{total} completed',{date:i18n.digits(day.iso),done:number(day.done),total:number(day.total)})">
              <div class="week-bar"><span :style="{height:day.percent + '%'}"></span></div><small>{{ i18n.date(day.date,{weekday:'short'}) }}</small>
            </div>
          </div>
          <div class="week-facts"><div><strong id="weekCheckins">{{ number(checkins) }}</strong><span>{{ t('check-ins') }}</span></div><div><strong id="weekActiveDays">{{ number(practiced) }} / {{ number(7) }}</strong><span>{{ t('days practiced') }}</span></div></div>
          <p class="small-note">{{ t('Every check-in counts. An unfinished day is a chance to begin again.') }}</p>
        </aside>
      </div>
      <section class="panel calendar-panel" aria-labelledby="gridHeading">
        <div class="toolbar">
          <div><span class="eyebrow">{{ t('YOUR HISTORY') }}</span><h2 id="gridHeading">{{ t('Monthly rhythm') }}</h2><p class="small-note">{{ t('Check in or catch up on a past day.') }}</p></div>
          <div class="topbar-actions">
            <button id="todayBtn" class="ghost-btn" type="button" @click="changeMonth(0)">{{ t('Current month') }}</button>
            <div class="month-controls"><button id="prevMonth" class="icon-btn" type="button" :aria-label="t('Previous month')" @click="changeMonth(-1)">‹</button><strong id="monthName">{{ monthName }}</strong><button id="nextMonth" class="icon-btn" type="button" :aria-label="t('Next month')" @click="changeMonth(1)">›</button></div>
          </div>
        </div>
        <div class="month-summary">
          <span id="monthCompletionPill" class="pill-label">{{ elapsed.length ? t('{percent} · elapsed days',{percent:pct(monthly.percent)}) : t('Future month') }}</span>
          <span id="consistencyRate">{{ elapsed.length ? t('Consistency {percent} · {active}/{total} days active',{percent:pct(monthly.consistency),active:number(monthly.active),total:number(elapsed.length)}) : t('Consistency — · Future month') }}</span>
          <span id="monthDateRange" hidden>{{ dayLabel(today) }}</span>
        </div>
        <div class="calendar-scroll" id="calendarScroll" role="region" :aria-label="t('Monthly habit grid')" tabindex="0">
          <table class="habit-table" id="habitTable">
            <caption v-if="habits.length" class="sr-only">{{ t('Habits and daily completion for {month}',{month:monthName}) }}</caption>
            <thead v-if="habits.length"><tr>
              <th scope="col">{{ t('Habit') }}</th>
              <th v-for="day in monthDays" :key="day.iso" scope="col" :class="{'today-head':day.iso === todayIso}" :aria-label="dayLabel(day.date) + ', ' + t(weekdays[day.weekday])">
                <div class="day-num">{{ plain(day.d) }}</div><div class="day-name">{{ t(weekdays[day.weekday]) }}</div>
              </th>
            </tr></thead>
            <tbody>
              <tr v-if="!habits.length"><td class="empty-state">{{ loading ? t('Loading your habits…') : t('No habits yet. Use “Add habit” above to start tracking.') }}</td></tr>
              <tr v-for="habit in habits" :key="habit.id">
                <th scope="row" class="habit-label-cell"><div class="habit-label"><span class="mini-dot"></span><span class="table-label-text"><strong>{{ habit.name }}</strong><small>{{ habit.category || t('Uncategorized') }}</small></span></div></th>
                <td v-for="day in monthDays" :key="day.iso" class="check-cell">
                  <button type="button" class="check-btn" :class="{done:hasDone(habit.id,day.iso)}" :data-habit="habit.id" :data-date="day.iso"
                    :aria-label="habit.name + ', ' + dayLabel(day.date)" :aria-pressed="String(hasDone(habit.id,day.iso))"
                    :title="dayLabel(day.date)" :disabled="busy.has('check:' + habit.id + ':' + day.iso)" @click="toggle(habit.id,day.iso)"></button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="grid-hint">{{ t('Swipe or scroll sideways for more days.') }}</p>
      </section>
      <div class="secondary-layout">
        <section class="panel activity-panel">
          <div class="section-title"><div><h2>{{ t('At a glance') }}</h2><p id="activitySubtitle" class="small-note">{{ monthName }} · {{ i18n.digits(range.start) }} {{ i18n.dir() === 'rtl' ? '←' : '→' }} {{ i18n.digits(range.end) }}</p></div></div>
          <div id="activityGrid" class="activity-grid">
            <div v-for="empty in monthDays[0].weekday" :key="'empty' + empty" class="activity-cell is-empty"></div>
            <div v-for="day in levels" :key="day.iso" class="activity-cell" :class="'level-' + day.level" :title="dayLabel(day.date) + ' · ' + t('{done}/{total} done',{done:number(day.done),total:number(habits.length)})"></div>
          </div>
          <div class="activity-legend" :aria-label="t('Activity intensity')"><span>{{ t('Less') }}</span><span v-for="level in 5" :key="level" class="legend-swatch" :class="'level-' + (level - 1)"></span><span>{{ t('More') }}</span></div>
        </section>
        <section class="panel library-panel">
          <div class="section-title"><div><h2>{{ t('Your habits') }}</h2><p id="habitCount" class="small-note">{{ t('{count} active',{count:number(habits.length)}) }}</p></div><span class="small-note">{{ t('Edit with ⋯') }}</span></div>
          <div id="habitList" class="habit-list">
            <div v-if="!habits.length" class="empty-state">{{ t('No habits yet. Add your first habit above.') }}</div>
            <article v-for="habit in habits" :key="habit.id" class="habit-item">
              <div class="habit-name">{{ habit.name }}</div>
              <button type="button" class="icon-btn habit-edit" :data-edit="habit.id" :title="t('Edit habit')" :aria-label="t('Edit {name}',{name:habit.name})" @click="startEdit(habit)">⋯</button>
            </article>
          </div>
          <details class="category-settings">
            <summary>{{ t('Manage categories') }} <span id="categoryCount">{{ t('{count} categories',{count:number(categories.length)}) }}</span></summary>
            <form id="categoryAddForm" class="category-add-form" @submit.prevent="addGroup">
              <input id="categoryName" v-model="categoryName" class="input" maxlength="60" :placeholder="t('New category')" :aria-label="t('Category name')" required>
              <button class="ghost-btn" :disabled="busy.has('group:add')">{{ t('Add') }}</button>
            </form>
            <div id="categoryList" class="category-list">
              <div v-if="!categories.length" class="empty-state">{{ t('No categories yet. Add one above.') }}</div>
              <div v-for="group in categories" :key="group.id" class="category-item">
                <div><span class="category-name">{{ group.name }}</span><span class="category-usage">{{ t(categoryUsage.get(group.name) === 1 ? '{count} habit' : '{count} habits',{count:number(categoryUsage.get(group.name) || 0)}) }}</span></div>
                <div class="category-actions">
                  <button type="button" class="ghost-btn" :data-rename-cat="group.id" :disabled="busy.has('group:' + group.id)" @click="renameGroup(group)">{{ t('Rename') }}</button>
                  <button type="button" class="ghost-btn danger-text" :data-delete-cat="group.id" :disabled="busy.has('group:' + group.id)" @click="deleteGroup(group)">{{ t('Delete') }}</button>
                </div>
              </div>
            </div>
          </details>
        </section>
      </div>
    </main>
    <dialog id="addDialog" ref="addDialog" class="edit-dialog" @cancel.prevent="dialog = null">
      <form id="addForm" class="edit-card" @submit.prevent="saveHabit()">
        <div class="edit-head"><div><span class="eyebrow">{{ t('MAKE IT EASY TO START') }}</span><h2>{{ t('A new small habit') }}</h2><p>{{ t('Choose something specific and repeatable.') }}</p></div><button id="closeAdd" class="icon-btn" type="button" :aria-label="t('Close')" @click="dialog = null">×</button></div>
        <label><span>{{ t('What will you do?') }}</span><input id="habitName" ref="addInput" v-model="addName" class="input" maxlength="80" :placeholder="t('Read one page after breakfast')" required autocomplete="off"></label>
        <label><span>{{ t('Category') }}</span><select id="habitCategory" v-model="addCategory" class="input"><option value="">{{ t('Uncategorized') }}</option><option v-for="group in categories" :key="group.id" :value="group.name">{{ group.name }}</option></select></label>
        <p class="small-note">{{ t('Try “After [something you already do], I will [one small action].”') }}</p>
        <div class="edit-actions"><button id="cancelAdd" class="ghost-btn" type="button" @click="dialog = null">{{ t('Cancel') }}</button><button class="primary-btn" :disabled="busy.has('add')">{{ t('Create habit') }}</button></div>
      </form>
    </dialog>
    <dialog id="editDialog" ref="editDialog" class="edit-dialog" @cancel.prevent="dialog = null">
      <form id="editForm" class="edit-card" @submit.prevent="saveHabit(true)">
        <div class="edit-head"><div><h2>{{ t('Edit habit') }}</h2><p>{{ t('Keep your next step simple.') }}</p></div><button id="closeEdit" type="button" class="icon-btn" :aria-label="t('Close')" @click="dialog = null">×</button></div>
        <input id="editHabitId" type="hidden" :value="editId"><label><span>{{ t('Name') }}</span><input id="editHabitName" v-model="editName" class="input" maxlength="80" autocomplete="off"></label>
        <label><span>{{ t('Category') }}</span><select id="editHabitCategory" v-model="editCategory" class="input"><option value="">{{ t('Uncategorized') }}</option><option v-for="group in categories" :key="group.id" :value="group.name">{{ group.name }}</option></select></label>
        <div class="edit-actions"><button id="deleteHabit" type="button" class="ghost-btn danger-text" :disabled="busy.has('edit')" @click="deleteHabit">{{ t('Remove habit') }}</button><button class="primary-btn" type="submit" :disabled="busy.has('edit')">{{ t('Save changes') }}</button></div>
      </form>
    </dialog>
    <div id="toast" class="toast" :class="{show:toastShown}" role="status">{{ toast }}</div>
  </div>
</template>
