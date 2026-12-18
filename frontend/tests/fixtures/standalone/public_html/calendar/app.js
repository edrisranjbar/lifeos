import '../../../../../../public_html/assets/vue-dom-fallback.js?v=1';
export function mountCalendar(root, { native = false, active = () => true, signal } = {}) {
const $ = id => root.querySelector('#' + id);
const runtime = globalThis.lifeOsVue || globalThis.lifeOsPlanningDom;
if (!runtime) {
  const status = $('calendarStatus');
  if (status) status.textContent = window.lifeOsI18n?.t('Unable to load your workspace. Reload to retry.');
  root.querySelectorAll('button, input, select').forEach(control => { control.disabled = true; });
  return { activate() {}, deactivate() {} };
}
const alive = () => !signal?.aborted;
const listening = options => signal ? {...options, signal} : options;
const { h, render: patch, Fragment } = runtime;
const rendered = new WeakSet();
function children(id, nodes) {
  const root = $(id);
  if (!rendered.has(root)) { root.replaceChildren(); rendered.add(root); }
  patch(h(Fragment, null, nodes), root);
}
const { t, number: formatNumber, digits } = window.lifeOsI18n;
const dates = window.lifeOsDates;
const displayDate = (date, options) => window.lifeOsI18n.date(date, {...options, calendar:dates.calendar(), timeZone:'UTC'});
const KEY = 'kanban_boards_v1';
const colors = ['#39e6ad', '#7da5ee', '#d5a66b', '#b69ce0', '#e9918c', '#6bc6ce'];
const {clock, iso:dateKey, addDays, calendarDay, monthStart, shiftMonth} = dates;
const gridStart = () => addDays(month, -month.getUTCDay());
function parseDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
  const date = dates.utcDate(value);
  return !Number.isNaN(date.getTime()) && dateKey(date) === value ? date : null;
}
let currentTime = clock();
let today = currentTime.date;
let month = monthStart(parseDate(today));
let selectedDay = today;
let boards = [];
let events = [];
let undated = 0;
let view = matchMedia('(max-width: 800px)').matches ? 'schedule' : 'month';
let overdueOnly = false;
let dayOnly = false;
let query = '';
let refreshing = false;
let lastStorageRaw = null;
let financialEvents = [];
let financialPlans = false;
let financialError = '';
let refreshToken = 0;
let refreshAbort;
const financeBoardId = '__financial_commitments__';
const enabledBoards = new Map();

function boardColor(id) {
  let hash = 0;
  for (const char of String(id)) hash = ((hash << 5) - hash + char.charCodeAt(0)) | 0;
  return colors[(hash >>> 0) % colors.length];
}
function readBoards(raw) {
  const saved = raw ? JSON.parse(raw) : {};
  boards = Array.isArray(saved.boards) ? saved.boards : [];
  events = []; undated = 0;
  for (const board of boards) {
    if (!enabledBoards.has(board.id)) enabledBoards.set(board.id, true);
    for (const column of board.columns || []) {
      for (const card of column.cards || []) {
        if (!parseDate(card.dueDate)) { undated++; continue; }
        const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(card.dueTime || '') ? card.dueTime : '';
        events.push({id: card.id, boardId: board.id, boardName: board.name, columnName: column.name, title: card.title || t('Untitled card'), date: card.dueDate, time, completed: !!card.completed || /^(done|complete|completed)$/i.test(column.name.trim()), color: boardColor(board.id)});
      }
    }
  }
  if (financialPlans) {
    boards.push({id:financeBoardId,name:t('Financial commitments')});
    if(!enabledBoards.has(financeBoardId))enabledBoards.set(financeBoardId,true);
  }
  events.push(...financialEvents);
  events.sort((a, b) => (a.date + (a.time || '00:00')).localeCompare(b.date + (b.time || '00:00')) || a.title.localeCompare(b.title));
}
function isOverdue(event) {
  return !event.completed && (event.time ? dates.wallTime(event.date, event.time) < Date.now() : event.date < today);
}
function visibleEvents() {
  return events.filter(event => enabledBoards.get(event.boardId) && ($('includeCompleted').checked || !event.completed) && (!query || `${event.title} ${event.boardName} ${event.columnName}`.toLocaleLowerCase().includes(query)));
}
function openCard(event) {
  if (native) {
    if (event.source === 'finance') window.lifeOsSpa?.navigate('finance', {payment:event.id, due:event.date});
    else window.lifeOsSpa?.navigate('kanban', {board:event.boardId, card:event.id});
    return;
  }
  if(event.source==='finance'){
    if(window.parent!==window)window.parent.postMessage({type:'calendar-open-payment',occurrenceId:event.id,dueDate:event.date},location.origin);
    else location.href=`../finance/index.html?payment=${encodeURIComponent(event.id)}&due=${encodeURIComponent(event.date)}`;
    return;
  }
  if (window.parent !== window) window.parent.postMessage({type: 'calendar-open-card', boardId: event.boardId, cardId: event.id}, location.origin);
  else location.href = `../kanban/index.html?board=${encodeURIComponent(event.boardId)}&card=${encodeURIComponent(event.id)}`;
}
function taskButton(event, kind) {
  const title = `${event.title} · ${event.boardName} / ${event.columnName} · ${digits(event.date)} ${event.time ? digits(event.time) : t('All day')}`;
  const due = event.time ? dates.wallTime(event.date, event.time) : NaN;
  const timeLabel = event.time ? digits(event.time) : t('All day');
  const overdue = isOverdue(event);
  return h('button', {
    key: JSON.stringify([event.boardId, event.id, event.date]),
    type: 'button', class: [kind, { completed: event.completed, overdue }],
    style: { '--board-color': event.color }, title, 'aria-label': t('Open {item}', { item: title }),
    onClick: () => openCard(event),
  }, kind === 'calendar-event' ? [
    event.time ? h('span', { class: 'event-time' }, digits(event.time)) : null,
    h('span', { class: 'event-title' }, event.title),
  ] : [
    kind === 'day-task' ? h('span', { class: 'board-dot' }) :
      h('time', { datetime: Number.isFinite(due) ? new Date(due).toISOString() : event.date }, timeLabel),
    h('div', null, [h('strong', null, event.title), h('small', null, `${event.boardName} · ${kind === 'day-task' ? timeLabel : event.columnName}`)]),
    kind === 'schedule-task' ? h('span', { class: 'task-status' }, t(event.completed ? 'Completed' : overdue ? 'Overdue' : 'Due')) : null,
  ]);
}
function selectDay(date, showSchedule = false) {
  const previousMonth = dateKey(month);
  selectedDay = dateKey(date);
  month = monthStart(date);
  if (showSchedule) { view = 'schedule'; dayOnly = true; overdueOnly = false; }
  render();
  if (previousMonth !== dateKey(month)) refresh();
}
function renderBoardFilters() {
  const focusedBoard = document.activeElement?.dataset.boardId;
  children('boardFilters', boards.length ? boards.map(board => h('label', {
    key: board.id, class: 'board-filter', style: { '--board-color': boardColor(board.id) },
  }, [
    h('input', { type: 'checkbox', checked: enabledBoards.get(board.id), 'data-board-id': board.id,
      onChange: event => { enabledBoards.set(board.id, event.currentTarget.checked); render(); },
    }),
    h('span', null, board.name),
  ])) : [t('Your Kanban boards will appear here.')]);
  if (focusedBoard) for (const checkbox of $('boardFilters').querySelectorAll('[data-board-id]')) {
    if (checkbox.dataset.boardId === focusedBoard && checkbox !== document.activeElement) checkbox.focus();
  }
}
function renderDays(filtered) {
  const byDate = new Map();
  filtered.forEach(event => { if (!byDate.has(event.date)) byDate.set(event.date, []); byDate.get(event.date).push(event); });
  const first = gridStart();
  const mini = [], grid = [];
  for (let index = 0; index < 42; index++) {
    const date = addDays(first, index);
    const key = dateKey(date);
    const outside = +monthStart(date) !== +month;
    const label = displayDate(date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    const text = formatNumber(calendarDay(date));
    mini.push(h('button', {
      key, type: 'button', class: { outside, today: key === today, selected: key === selectedDay },
      'aria-label': label, 'aria-pressed': String(key === selectedDay), onClick: () => selectDay(date),
    }, text));
    const dayEvents = byDate.get(key) || [];
    grid.push(h('div', { key, class: ['month-cell', { outside, selected: key === selectedDay }] }, [
      h('button', { type: 'button', class: ['day-number', { today: key === today }],
        'aria-label': t('Show tasks for {date}', { date: label }), 'aria-current': key === today ? 'date' : null,
        onClick: () => selectDay(date, true),
      }, text),
      ...dayEvents.slice(0, 3).map(event => taskButton(event, 'calendar-event')),
      dayEvents.length > 3 ? h('button', { type: 'button', class: 'more-events',
        'aria-label': t('Show all {count} tasks for {date}', { count: formatNumber(dayEvents.length), date: label }),
        onClick: () => selectDay(date, true),
      }, t('+{count} more', { count: formatNumber(dayEvents.length - 3) })) : null,
    ]));
  }
  children('miniDays', mini);
  children('monthGrid', grid);
}
function emptyState(title, text) {
  return h('div', { class: 'calendar-empty' }, [
    h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, [
      h('rect', { x: 3, y: 5, width: 18, height: 16, rx: 3 }),
      h('path', { d: 'M7 3v4M17 3v4M3 11h18M8 15h2M14 15h2' }),
    ]),
    h('strong', null, title),
    h('p', null, text),
  ]);
}
function renderSchedule(filtered) {
  const list = filtered.filter(event => overdueOnly ? isOverdue(event) : dayOnly ? event.date === selectedDay : true);
  const grouped = new Map(); list.forEach(event => { if (!grouped.has(event.date)) grouped.set(event.date, []); grouped.get(event.date).push(event); });
  children('scheduleView', list.length ? [...grouped].map(([key, tasks]) => {
    const date = parseDate(key);
    return h('section', { key, class: 'schedule-day' }, [
      h('div', { class: 'schedule-date' }, [
        h('strong', null, formatNumber(calendarDay(date))),
        h('div', null, [
          h('span', null, displayDate(date, { weekday: 'short' }).toUpperCase()),
          h('span', null, displayDate(date, { month: 'short', year: 'numeric' })),
        ]),
      ]),
      h('div', null, tasks.map(event => taskButton(event, 'schedule-task'))),
    ]);
  }) : [emptyState(t(overdueOnly ? 'All caught up' : query ? 'No matching items' : 'A little room to breathe'), t(overdueOnly ? 'No overdue items in the selected calendars.' : query ? 'Try another title, board name, or list name.' : 'No items are due here. Add a Kanban due date or a Finance payment plan.'))]);
}
function render() {
  currentTime = clock(); today = currentTime.date;
  const filtered = visibleEvents();
  $('calendarTimezone').textContent = t('{zone} · Kanban dates & financial dues', {zone:dates.timezone()});
  const monthName = displayDate(month, {month: 'long', year: 'numeric'});
  $('monthTitle').textContent = overdueOnly ? t('Overdue items') : query ? t('Search results') : dayOnly ? displayDate(parseDate(selectedDay), {month: 'long', day: 'numeric'}) : view === 'schedule' ? t('Schedule') : monthName;
  $('miniMonthTitle').textContent = monthName;
  $('viewSelect').value = view;
  const schedule = view === 'schedule' || !!query || overdueOnly || dayOnly;
  $('monthView').hidden = schedule; $('scheduleView').hidden = !schedule;
  $('overdueCount').textContent = formatNumber(filtered.filter(isOverdue).length);
  $('overdueBtn').setAttribute('aria-pressed', String(overdueOnly));
  renderBoardFilters(); renderDays(filtered); renderSchedule(filtered);
  $('selectedDayTitle').textContent = displayDate(parseDate(selectedDay), {month: 'short', day: 'numeric', weekday: 'short'});
  const dayTasks = filtered.filter(event => event.date === selectedDay);
  $('selectedDayCount').textContent = formatNumber(dayTasks.length);
  children('dayTasks', dayTasks.length ? dayTasks.map(event => taskButton(event, 'day-task')) : [h('p', {class:'day-empty'}, t('No tasks or financial dues on this day.'))]);
  $('calendarNote').textContent = `${t('{count} dated items, including {finance} financial dues in the loaded range and earlier unpaid dues.', { count: formatNumber(events.length), finance: formatNumber(financialEvents.length) })}${undated ? ' ' + t('{count} cards have no due date.', { count: formatNumber(undated) }) : ''} ${financialError}`;
  const inMonth = filtered.some(event => event.date >= dateKey(month) && event.date < dateKey(shiftMonth(month, 1)));
  $('calendarStatus').textContent = financialError || (!schedule && !inMonth ? t('No items due this month. Choose another month or add a Kanban date or Finance payment plan.') : '');
}
async function refresh() {
  if (!alive() || !active()) return;
  const token=++refreshToken;
  if (native) refreshAbort?.abort();
  const controller = native ? new AbortController() : null;
  refreshAbort = controller;
  const request = controller ? {signal:controller.signal} : {};
  refreshing = true; $('refreshBtn').disabled = true;
  try {
    const first = gridStart();
    const last = addDays(first, 41);
    const [boardResult,financeResult]=await Promise.allSettled([
      fetch('/state.php', {headers: {Accept: 'application/json'}, cache: 'no-store', redirect: 'error', ...request}),
      fetch(`/finance-obligations.php?start=${dateKey(first)}&end=${dateKey(last)}`,{cache:'no-store',redirect:'error',...request})
    ]);
    if(token!==refreshToken)return;
    if(boardResult.status==='rejected')throw Error(t('Unable to load board tasks.'));
    const response=boardResult.value;
    if (!response.ok) throw new Error(t('Unable to load board tasks. Refresh or sign in again.'));
    try{
      if(financeResult.status==='rejected'||!financeResult.value.ok)throw Error(t('Financial dues unavailable. Refresh to retry.'));
      const finance=(await financeResult.value.json()).data;
      if(token!==refreshToken)return;
      financialPlans=finance.plans.length>0;
      // Credits (money owed to you) read as "Receive" and use green; debts read as "Pay".
      financialEvents=finance.occurrences.filter(o=>!o.skipped).map(o=>{const credit=o.direction==='credit';return {id:o.id,source:'finance',boardId:financeBoardId,boardName:t('Finance'),columnName:t(o.paymentIssue?'Needs reconciliation':o.status==='rejected'?(credit?'Late':'Deferred'):o.status==='paid'?(credit?'Received':'Paid'):(credit?'To receive':'To pay')),title:`${t(credit?'Receive':'Pay')} · ${o.title}${o.count>1?' · '+formatNumber(o.index+1)+'/'+formatNumber(o.count):''} · ${formatNumber(o.amount)} ${window.lifeOsCurrency?.unit()??t('Toman')}`,date:o.date,time:'',completed:o.status==='paid',color:credit?'#39e6ad':'#f3c969'};});
      financialError='';
    }catch(error){if(token!==refreshToken)return;financialEvents=[];financialPlans=false;financialError=error.message;}
    const payload = await response.json();if(token!==refreshToken)return;lastStorageRaw = appStorage.getItem(KEY); readBoards(payload.data[KEY]); render();
  } catch (error) { if (alive() && token === refreshToken) $('calendarStatus').textContent = error.message; }
  finally {if(alive() && token===refreshToken){refreshing = false; $('refreshBtn').disabled = false;}}
}
$('todayBtn').addEventListener('click', () => { overdueOnly = false; dayOnly = false; query = ''; $('searchInput').value = ''; selectDay(parseDate(clock().date)); });
for (const [id, offset] of [['prevBtn', -1], ['nextBtn', 1]]) $(id).addEventListener('click', () => { month = shiftMonth(month, offset); selectedDay = dateKey(month); overdueOnly = false; dayOnly = false; view = 'month'; render(); refresh(); });
$('viewSelect').addEventListener('change', () => { view = $('viewSelect').value; overdueOnly = false; dayOnly = false; render(); });
$('includeCompleted').addEventListener('change', render);
$('allBoardsBtn').addEventListener('click', () => { boards.forEach(board => enabledBoards.set(board.id, true)); render(); });
$('overdueBtn').addEventListener('click', () => { overdueOnly = !overdueOnly; dayOnly = false; query = ''; $('searchInput').value = ''; view = overdueOnly ? 'schedule' : 'month'; render(); });
$('searchInput').addEventListener('input', () => { query = $('searchInput').value.trim().toLocaleLowerCase(); overdueOnly = false; dayOnly = false; if (query) view = 'schedule'; render(); });
$('refreshBtn').addEventListener('click', refresh);
let financialRefreshTimer;
let preference = "";
const datePreference = () => dates.timezone() + "/" + dates.calendar();
function updateVisibleData() {
  if (!alive() || !active()) return;
  try {
    const nextPreference = datePreference();
    if (nextPreference !== preference) {
      preference = nextPreference; today = clock().date; selectedDay = today; month = monthStart(parseDate(today));
    }
    const raw = appStorage.getItem(KEY);
    if (raw !== lastStorageRaw) { lastStorageRaw = raw; readBoards(raw); }
    render();
  } catch { $('calendarStatus').textContent = t('Unable to read board tasks. Try refreshing.'); }
}
addEventListener('app-storage-change', () => {
  if (!active()) return;
  updateVisibleData();
  clearTimeout(financialRefreshTimer);
  financialRefreshTimer = setTimeout(refresh, 250);
}, listening());
if (!native) addEventListener('message', e => { if (e.origin === location.origin && e.source === window.parent && e.data?.type === 'calendar-refresh') refresh(); }, listening());
addEventListener('focus', refresh, listening());
const tick = setInterval(() => { if (alive() && active() && document.visibilityState === 'visible') render(); }, 60000);
function deactivate() {
  if (!native) return;
  ++refreshToken;
  refreshing = false;
  refreshAbort?.abort();
  clearTimeout(financialRefreshTimer);
}
signal?.addEventListener('abort', () => { deactivate(); clearInterval(tick); }, {once:true});
let ready = false;
const initialized = (async () => {
  try {
    await window.appStorageReady;
    if (!alive()) return;
    ready = true;
    preference = datePreference(); today = clock().date; selectedDay = today; month = monthStart(parseDate(today));
    if (!native) document.documentElement.dataset.theme = appStorage.getItem('edi_os_theme') || 'dark';
    lastStorageRaw = appStorage.getItem(KEY); readBoards(lastStorageRaw); render(); await refresh();
  } catch { if (alive()) $('calendarStatus').textContent = t('Unable to load board tasks. Check your connection and refresh.'); }
})();
return {
  ready: initialized,
  activate() { if (ready) { updateVisibleData(); void refresh(); } },
  deactivate,
};
}

const standalone = document.querySelector('[data-lifeos-vue-view="calendar"]');
if (standalone) await mountCalendar(standalone).ready;
