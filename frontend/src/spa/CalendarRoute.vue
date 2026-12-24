<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import CalendarEvent from './CalendarEvent.vue'
import 'virtual:lifeosScoped-calendar.css'

const props = defineProps<{ active: boolean; params: Record<string,string> }>()
type Card = { id: string; title?: string; dueDate?: string; dueTime?: string; completed?: boolean }
type Board = { id: string; name: string; columns?: { name: string; cards: Card[] }[] }
type Occurrence = { id: string; skipped?: boolean; direction: string; paymentIssue?: boolean; status: string; title: string; count: number; index: number; amount: number; date: string }
type Event = { id: string; boardId: string; boardName: string; columnName: string; title: string; date: string; time: string; completed: boolean; color: string; source?: 'finance' }
const browser = window as unknown as {
  appStorageReady: Promise<unknown>
  appStorage: { getItem(key: string): string | null }
  lifeOsI18n: {
    t(key: string, values?: Record<string, string | number>): string
    number(value: number): string
    digits(value: string): string
    date(date: Date, options: Intl.DateTimeFormatOptions): string
  }
  lifeOsDates: {
    clock(): {date: string}
    iso(date: Date): string
    addDays(date: Date, n: number): Date
    calendarDay(date: Date): number
    monthStart(date: Date): Date
    shiftMonth(date: Date, n: number): Date
    utcDate(key: string): Date
    calendar(): string
    timezone(): string
    wallTime(date: string, time: string): number
  }
  lifeOsCurrency?: { unit(): string }
  lifeOsSpa?: { navigate(route: string, params: Record<string,string>): void }
}
const { t, number, digits } = browser.lifeOsI18n
// Unambiguous short day names for French; preserve the Sunday-first grid.
const miniWeekdays = document.documentElement.lang === 'fr'
  ? ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'] : ['S','M','T','W','T','F','S']
const dates = browser.lifeOsDates
const displayDate = (date: Date, options: Intl.DateTimeFormatOptions) => browser.lifeOsI18n.date(date, {...options, calendar:dates.calendar(), timeZone:'UTC'})
const { clock, iso, addDays, calendarDay, monthStart, shiftMonth } = dates
const financeId = '__financial_commitments__'
const key = 'kanban_boards_v1'
const colors = ['#39e6ad', '#7da5ee', '#d5a66b', '#b69ce0', '#e9918c', '#6bc6ce']
function color(id: string) {
  let hash = 0
  for (const char of String(id)) hash = ((hash << 5) - hash + char.charCodeAt(0)) | 0
  return colors[(hash >>> 0) % colors.length]
}
function parseDate(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = dates.utcDate(value)
  return !Number.isNaN(date.getTime()) && iso(date) === value ? date : null
}
const today = ref(clock().date)
const now = ref(Date.now())
const month = ref(monthStart(dates.utcDate(today.value)))
const selectedDay = ref(today.value)
const kanban = ref<Board[]>([])
const dues = ref<Event[]>([])
const hasPlans = ref(false)
const included = ref(new Map<string,boolean>())
const includeCompleted = ref(true)
const view = ref(matchMedia('(max-width: 800px)').matches ? 'schedule' : 'month')
const overdueOnly = ref(false)
const dayOnly = ref(false)
const search = ref('')
const loading = ref(true)
const refreshing = ref(false)
const error = ref('')
const financeError = ref('')
const query = computed(() => search.value.trim().toLocaleLowerCase())
const schedule = computed(() => view.value === 'schedule' || !!query.value || overdueOnly.value || dayOnly.value)
const first = computed(() => addDays(month.value, -month.value.getUTCDay()))
const monthName = computed(() => displayDate(month.value, {month: 'long', year: 'numeric'}))
const boards = computed(() => hasPlans.value ? [...kanban.value, {id:financeId, name:t('Financial commitments')}] : kanban.value)
const eventData = computed(() => {
  const events: Event[] = []
  let undated = 0
  for (const board of kanban.value) for (const column of board.columns || []) for (const card of column.cards || []) {
    if (!card.dueDate || !parseDate(card.dueDate)) { undated++; continue }
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(card.dueTime || '') ? card.dueTime! : ''
    events.push({id:card.id, boardId:board.id, boardName:board.name, columnName:column.name, title:card.title || t('Untitled card'), date:card.dueDate, time,
      completed:!!card.completed || /^(done|complete|completed)$/i.test(column.name.trim()), color:color(board.id)})
  }
  events.push(...dues.value)
  events.sort((a,b) => (a.date + (a.time || '00:00')).localeCompare(b.date + (b.time || '00:00')) || a.title.localeCompare(b.title))
  return { events, undated }
})
const isOverdue = (event: Event) => !event.completed && (event.time ? dates.wallTime(event.date, event.time) < now.value : event.date < today.value)
const filtered = computed(() => eventData.value.events.filter(event => included.value.get(event.boardId) !== false &&
  (includeCompleted.value || !event.completed) && (!query.value || `${event.title} ${event.boardName} ${event.columnName}`.toLocaleLowerCase().includes(query.value))))
function group(events: Event[]) {
  const groups = new Map<string, Event[]>()
  for (const event of events) {
    const list = groups.get(event.date) || []
    list.push(event); groups.set(event.date, list)
  }
  return groups
}
const byDate = computed(() => group(filtered.value))
const days = computed(() => Array.from({length:42}, (_, index) => {
  const date = addDays(first.value,index)
  const key = iso(date)
  return {key, date, label:displayDate(date, {weekday:'long', month:'long', day:'numeric', year:'numeric'}),
    outside:+monthStart(date) !== +month.value, events:byDate.value.get(key) || []}
}))
const scheduleDays = computed(() => Array.from(group(filtered.value.filter(e => overdueOnly.value ? isOverdue(e) : dayOnly.value ? e.date === selectedDay.value : true)), ([key, events]) => ({key, date:dates.utcDate(key), events})))
const agenda = computed(() => byDate.value.get(selectedDay.value) || [])
const status = computed(() => error.value || financeError.value || (loading.value ? t('Loading your board tasks…') :
  (!schedule.value && !filtered.value.some(e => e.date >= iso(month.value) && e.date < iso(shiftMonth(month.value,1))) ?
    t('No items due this month. Choose another month or add a Kanban date or Finance payment plan.') : '')))
const heading = computed(() => overdueOnly.value ? t('Overdue items') : query.value ? t('Search results') :
  dayOnly.value ? displayDate(dates.utcDate(selectedDay.value), {month:'long',day:'numeric'}) : view.value === 'schedule' ? t('Schedule') : monthName.value)

function eventProps(event: Event, kind: 'day-task' | 'calendar-event' | 'schedule-task') {
  const overdue = isOverdue(event)
  const allDay = t('All day')
  const label = `${event.title} · ${event.boardName} / ${event.columnName} · ${digits(event.date)} ${event.time ? digits(event.time) : allDay}`
  const timestamp = event.time ? dates.wallTime(event.date,event.time) : NaN
  return {kind, title:event.title, board:event.boardName, column:event.columnName, label, accessibleLabel:t('Open {item}',{item:label}),
    time:event.time ? digits(event.time) : kind === 'calendar-event' ? '' : allDay,
    status:t(event.completed ? 'Completed' : overdue ? 'Overdue' : 'Due'),
    datetime:Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : event.date, color:event.color, completed:event.completed, overdue}
}
const eventKey = (e: Event) => JSON.stringify([e.boardId,e.id,e.date])
function openEvent(event: Event) {
  if (event.source === 'finance') browser.lifeOsSpa?.navigate('finance',{payment:event.id,due:event.date})
  else browser.lifeOsSpa?.navigate('kanban',{board:event.boardId,card:event.id})
}
function selectDay(date: Date, showSchedule = false) {
  selectedDay.value = iso(date)
  const next = monthStart(date)
  if (+month.value !== +next) { month.value = next; void refresh() }
  if (showSchedule) { view.value = 'schedule'; dayOnly.value = true; overdueOnly.value = false }
}
function clearModes() { overdueOnly.value = dayOnly.value = false }
function jumpToday() { clearModes(); search.value = ''; selectDay(dates.utcDate(clock().date)) }
function moveMonth(offset: number) {
  clearModes(); view.value = 'month'
  month.value = shiftMonth(month.value,offset)
  selectedDay.value = iso(month.value); void refresh()
}
function toggleOverdue() {
  overdueOnly.value = !overdueOnly.value; dayOnly.value = false; search.value = ''
  view.value = overdueOnly.value ? 'schedule' : 'month'
}
function onSearch(event: globalThis.Event) { search.value = (event.target as HTMLInputElement).value; clearModes(); if (query.value) view.value = 'schedule' }
let refreshToken = 0
let request: AbortController | undefined
let refreshTimer: ReturnType<typeof setTimeout> | undefined
let lastStorageRaw: string | null | undefined
let preference = ''
let ready = false
let gone = false
function readBoards(raw: string | null) {
  const parsed = raw ? JSON.parse(raw) : {}
  kanban.value = Array.isArray(parsed.boards) ? parsed.boards : []
}
function tick() { today.value = clock().date; now.value = Date.now() }
function updateVisibleData() {
  if (!ready || gone || !props.active) return
  try {
    const nextPreference = dates.timezone() + '/' + dates.calendar()
    tick()
    if (preference !== nextPreference) {
      preference = nextPreference; selectedDay.value = today.value
      month.value = monthStart(dates.utcDate(today.value))
    }
    const raw = browser.appStorage.getItem(key)
    if (lastStorageRaw !== raw) { readBoards(raw); lastStorageRaw = raw }
  } catch { error.value = t('Unable to read board tasks. Try refreshing.') }
}
function mapOccurrence(o: Occurrence): Event {
  const credit = o.direction === 'credit'
  return {id:o.id,source:'finance',boardId:financeId,boardName:t('Finance'),
    columnName:t(o.paymentIssue ? 'Needs reconciliation' : o.status === 'rejected' ? (credit?'Late':'Deferred') : o.status === 'paid' ? (credit?'Received':'Paid') : (credit?'To receive':'To pay')),
    title:`${t(credit?'Receive':'Pay')} · ${o.title}${o.count>1?' · '+number(o.index+1)+'/'+number(o.count):''} · ${number(o.amount)} ${browser.lifeOsCurrency?.unit()??t('Toman')}`,
    date:o.date,time:'',completed:o.status==='paid',color:credit?'#39e6ad':'#f3c969'}
}
async function refresh() {
  if (!ready || gone || !props.active) return
  const token = ++refreshToken
  request?.abort()
  request = new AbortController()
  const options = {cache:'no-store',redirect:'error',signal:request.signal} as const
  refreshing.value = true
  const current = () => !gone && refreshToken === token && props.active
  try {
    const [board, finance] = await Promise.allSettled([
      fetch('/state.php', {...options,headers:{Accept:'application/json'}}),
      fetch(`/finance-obligations.php?start=${iso(first.value)}&end=${iso(addDays(first.value,41))}`,options)
    ])
    if (!current()) return
    if (board.status === 'rejected') throw Error(t('Unable to load board tasks.'))
    if (!board.value.ok) throw Error(t('Unable to load board tasks. Refresh or sign in again.'))
    try {
      if (finance.status === 'rejected' || !finance.value.ok) throw Error()
      const {data} = await finance.value.json() as {data:{plans:unknown[];occurrences:Occurrence[]}}
      if (!current()) return
      dues.value = data.occurrences.filter(o => !o.skipped).map(mapOccurrence)
      hasPlans.value = data.plans.length > 0; financeError.value = ''
    } catch {
      if (!current()) return
      dues.value = []; hasPlans.value = false; financeError.value = t('Financial dues unavailable. Refresh to retry.')
    }
    const {data} = await board.value.json() as {data:Record<string,string | null>}
    if (!current()) return
    readBoards(data[key]); lastStorageRaw = browser.appStorage.getItem(key); error.value = ''; tick()
  } catch (problem) { if (current()) error.value = problem instanceof Error ? problem.message : t('Unable to load board tasks.') }
  finally { if (current()) { loading.value = false; refreshing.value = false } }
}
function deactivate() { ++refreshToken; request?.abort(); clearTimeout(refreshTimer); refreshing.value = false }
function onStorage() {
  if (!ready || !props.active) return
  updateVisibleData()
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(refresh,250)
}
const lifetime = new AbortController()
let interval: ReturnType<typeof setInterval> | undefined
onMounted(async () => {
  try {
    await browser.appStorageReady
    if (gone) return
    ready = true; updateVisibleData()
    window.addEventListener('app-storage-change',onStorage,{signal:lifetime.signal})
    window.addEventListener('focus',refresh,{signal:lifetime.signal})
    interval = setInterval(() => { if (props.active && document.visibilityState === 'visible') tick() },60000)
    await refresh()
  } catch { if (!gone) { loading.value = false; error.value = t('Unable to load board tasks. Check your connection and refresh.') } }
})
watch(() => props.active, active => { if (active) { updateVisibleData(); void refresh() } else deactivate() })
onBeforeUnmount(() => { gone = true; deactivate(); clearInterval(interval); lifetime.abort() })
</script>

<template>
<div data-lifeos-route="calendar">
  <header class="calendar-toolbar">
    <div class="calendar-brand"><span class="calendar-logo" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18M8 15h2M14 15h2"/></svg></span><h1>{{ t('Calendar') }}</h1></div>
    <div class="calendar-navigation"><button id="todayBtn" @click="jumpToday">{{ t('Today') }}</button><button class="icon-button" id="prevBtn" :aria-label="t('Previous month')" @click="moveMonth(-1)">‹</button><button class="icon-button" id="nextBtn" :aria-label="t('Next month')" @click="moveMonth(1)">›</button><h2 id="monthTitle" aria-live="polite">{{ heading }}</h2></div>
    <div class="calendar-tools"><label class="search-field"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><input id="searchInput" type="search" v-model="search" :placeholder="t('Search tasks or dues')" :aria-label="t('Search dated tasks or financial dues')" @input="onSearch"></label><select id="viewSelect" v-model="view" :aria-label="t('Calendar view')" @change="clearModes"><option value="month">{{ t('Month') }}</option><option value="schedule">{{ t('Schedule') }}</option></select><button class="icon-button" id="refreshBtn" :aria-label="t('Refresh calendar')" :disabled="refreshing" @click="refresh">↻</button></div>
  </header>
  <main class="calendar-layout">
    <aside class="calendar-sidebar">
      <div class="mini-calendar"><h3 id="miniMonthTitle">{{ monthName }}</h3><div class="mini-weekdays" aria-hidden="true"><span v-for="(day,i) in miniWeekdays" :key="i">{{ t(day) }}</span></div><div id="miniDays">
        <button v-for="day in days" :key="day.key" type="button" :class="{outside:day.outside,today:day.key===today,selected:day.key===selectedDay}" :aria-label="day.label" :aria-pressed="String(day.key===selectedDay) as 'true'|'false'" @click="selectDay(day.date)">{{ number(calendarDay(day.date)) }}</button>
      </div></div>
      <section class="boards-section"><div class="sidebar-heading"><h3>{{ t('Calendars') }}</h3><button id="allBoardsBtn" @click="included.clear()">{{ t('Show all') }}</button></div><div id="boardFilters">
        <label v-for="board in boards" :key="board.id" class="board-filter" :style="{'--board-color':color(board.id)}"><input type="checkbox" :checked="included.get(board.id)!==false" :data-board-id="board.id" @change="included.set(board.id,($event.target as HTMLInputElement).checked)"><span>{{ board.name }}</span></label>
        <template v-if="!boards.length">{{ t('Your Kanban boards will appear here.') }}</template>
      </div><label class="completed-filter"><input id="includeCompleted" type="checkbox" v-model="includeCompleted">{{ t('Include completed') }}</label></section>
      <button id="overdueBtn" class="overdue-summary" :aria-pressed="overdueOnly" @click="toggleOverdue"><span class="overdue-icon">!</span><span><strong id="overdueCount">{{ number(filtered.filter(isOverdue).length) }}</strong><small>{{ t('Overdue items') }}</small></span><span>›</span></button>
      <section class="day-agenda"><div class="sidebar-heading"><h3 id="selectedDayTitle">{{ displayDate(dates.utcDate(selectedDay),{month:'short',day:'numeric',weekday:'short'}) }}</h3><span id="selectedDayCount">{{ number(agenda.length) }}</span></div><div id="dayTasks">
        <CalendarEvent v-for="event in agenda" :key="eventKey(event)" v-bind="eventProps(event,'day-task')" @open="openEvent(event)" />
        <p v-if="!agenda.length" class="day-empty">{{ t('No tasks or financial dues on this day.') }}</p>
      </div></section>
      <p class="calendar-note" id="calendarNote">{{ t('{count} dated items, including {finance} financial dues in the loaded range and earlier unpaid dues.',{count:number(eventData.events.length),finance:number(dues.length)}) }} {{ eventData.undated ? t('{count} cards have no due date.',{count:number(eventData.undated)}) : '' }} {{ financeError }}</p><span class="calendar-timezone" id="calendarTimezone">{{ t('{zone} · Kanban dates & financial dues',{zone:dates.timezone()}) }}</span>
    </aside>
    <section class="calendar-content" :aria-label="t('Dated tasks and financial commitments')">
      <div id="calendarStatus" role="status" aria-live="polite">{{ status }}</div>
      <div id="monthView" :hidden="schedule"><div class="month-weekdays" aria-hidden="true"><span v-for="weekday in ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']" :key="weekday">{{ t(weekday) }}</span></div><div id="monthGrid" class="month-grid">
        <div v-for="day in days" :key="day.key" class="month-cell" :class="{outside:day.outside,selected:day.key===selectedDay}">
          <button type="button" class="day-number" :class="{today:day.key===today}" :aria-label="t('Show tasks for {date}',{date:day.label})" :aria-current="day.key===today ? 'date' : undefined" @click="selectDay(day.date,true)">{{ number(calendarDay(day.date)) }}</button>
          <CalendarEvent v-for="event in day.events.slice(0,3)" :key="eventKey(event)" v-bind="eventProps(event,'calendar-event')" @open="openEvent(event)" />
          <button v-if="day.events.length>3" type="button" class="more-events" :aria-label="t('Show all {count} tasks for {date}',{count:number(day.events.length),date:day.label})" @click="selectDay(day.date,true)">{{ t('+{count} more',{count:number(day.events.length-3)}) }}</button>
        </div>
      </div></div>
      <div id="scheduleView" class="schedule-view" :hidden="!schedule">
        <section v-for="day in scheduleDays" :key="day.key" class="schedule-day">
          <div class="schedule-date"><strong>{{ number(calendarDay(day.date)) }}</strong><div><span>{{ displayDate(day.date,{weekday:'short'}).toUpperCase() }}</span><span>{{ displayDate(day.date,{month:'short',year:'numeric'}) }}</span></div></div>
          <div><CalendarEvent v-for="event in day.events" :key="eventKey(event)" v-bind="eventProps(event,'schedule-task')" @open="openEvent(event)" /></div>
        </section>
        <div v-if="!scheduleDays.length" class="calendar-empty"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18M8 15h2M14 15h2"/></svg><strong>{{ t(overdueOnly?'All caught up':query?'No matching items':'A little room to breathe') }}</strong><p>{{ t(overdueOnly?'No overdue items in the selected calendars.':query?'Try another title, board name, or list name.':'No items are due here. Add a Kanban due date or a Finance payment plan.') }}</p></div>
      </div>
    </section>
  </main>
</div>
</template>
