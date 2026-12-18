import { addDays, collectDueItems } from './due-alerts.js?v=workspace-dates-1';
import './vue-dom-fallback.js?v=1';

const array = value => Array.isArray(value) ? value : [];
const id = value => (typeof value === 'string' && value !== '' && !['null','undefined'].includes(value)) || Number.isFinite(value);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isPlannerDay(value) {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const stamp = new Date(value + 'T12:00:00Z');
  return Number.isFinite(stamp.getTime()) && stamp.toISOString().slice(0, 10) === value;
}

export function overviewEntries({ tasks, boards, goals, payments, goalDone, currency }) {
  const todo = array(tasks).filter(task => task && !task.done && id(task.id) && typeof task.title === 'string' && task.title.trim()).map(task => ({
    key: 'todo:' + task.id,
    source: 'todo',
    date: isPlannerDay(task.due) ? task.due : '',
    time: '',
    title: task.title,
    context: '',
    notes: typeof task.notes === 'string' ? task.notes : '',
    listId: task.listId,
    open: { page: 'todo', taskId: String(task.id) },
  }));
  const schedule = [
    ...todo.filter(item => item.date),
    ...collectDueItems({ boards, goals, payments, goalDone, currency }).filter(item => isPlannerDay(item.date) && (
      item.open.page === 'kanban' ? id(item.open.boardId) && id(item.open.cardId) :
      item.open.page === 'goals' ? id(item.open.goalId) :
      item.open.page === 'finance' ? id(item.open.occurrenceId) : false
    )),
  ];
  schedule.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.title.localeCompare(b.title));
  return { schedule, inbox: todo.filter(item => !item.date && !item.listId) };
}

export function plannerMatches(item, query) {
  const fold = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک');
  return !query || fold([item.title, item.context, item.notes].join(' ')).includes(fold(query.trim()));
}

export function mountOverviewPlanner({ openItem }) {
  const $ = id => document.getElementById(id);
  const planner = $('overview-planner');
  const runtime = window.lifeOsVue || window.lifeOsPlanningDom;
  if (!planner || !runtime) return;
  const { h, render, Fragment } = runtime;
  const { t, date, digits, number, locale } = window.lifeOsI18n;
  const dates = window.lifeOsDates;
  const search = $('overview-search');
  const daysOutlet = $('overview-days');
  const inboxOutlet = $('overview-inbox-list');
  const kindLabels = { todo: 'Todo', kanban: 'Kanban', goals: 'Goals', finance: 'Finance' };
  const doc = key => {
    try { return JSON.parse(appStorage.getItem(key) || '{}') || {}; } catch { return {}; }
  };
  const pretty = (key, options) => date(dates.utcDate(key), { timeZone: 'UTC', calendar: dates.calendar(), ...options });
  const buttonTitle = item => t('Open {item}', { item: item.title });
  const children = (outlet, nodes) => render(h(Fragment, null, nodes), outlet);

  let today = dates.day();
  let first = today;
  let payments = [];
  let paymentRange = '';
  let paymentClock = 0;
  let pending = null;
  let financeTimer;
  let financeFailed = false;
  const range = () => first + '/' + addDays(first, 2);
  const query = () => search.value.trim();
  const dayCounts = entries => {
    const grouped = new Map();
    for (const item of entries) {
      if (!grouped.has(item.date)) grouped.set(item.date, { allDay: [], hours: new Map() });
      const day = grouped.get(item.date);
      if (!item.time) day.allDay.push(item);
      else {
        const hour = Number(item.time.slice(0, 2));
        if (!day.hours.has(hour)) day.hours.set(hour, []);
        day.hours.get(hour).push(item);
      }
    }
    return grouped;
  };

  function card(item, isInbox = false) {
    return h('button', {
      key: item.key, type: 'button', class: ['plan-item', 'plan-kind-' + item.source],
      'aria-label': buttonTitle(item), 'data-source': item.source, 'data-record': item.key,
      onClick: () => openItem(item.open),
    }, [
      h('i', { class: 'plan-marker', 'aria-hidden': 'true' }),
      h('span', { class: 'plan-item-content' }, [
        h('strong', { dir: 'auto', title: item.title, 'data-i18n-skip': '' }, item.title),
        h('small', { dir: 'auto', 'data-i18n-skip': '' }, item.time ? digits(item.time) + ' · ' + (item.context || t(kindLabels[item.source])) : item.context || t(kindLabels[item.source])),
      ]),
      isInbox ? h('svg', { class: 'plan-item-arrow', viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'aria-hidden': 'true' }, [
        h('path', { d: 'M5 15 15 5M6 5h9v9' }),
      ]) : null,
    ]);
  }

  function paint() {
    const { schedule, inbox } = overviewEntries({
      tasks: doc('edi_todos_v1').tasks,
      boards: doc('kanban_boards_v1').boards,
      goals: doc('edi_goals_v1').goals,
      payments: paymentRange === range() ? payments : [],
      goalDone: goal => goal.status === 'completed' || window.LifeGoalProgress?.result(goal, null).pct === 100,
      currency: window.lifeOsCurrency?.unit(),
    });
    const text = query();
    const clock = dates.clock();
    const currentTime = TIME.exec(clock.time || '');
    const currentHour = currentTime ? Number(currentTime[1]) : -1;
    const currentPosition = currentTime ? Number(currentTime[2]) / 60 * 100 : 0;
    const last = addDays(first, 2);
    const groups = dayCounts(schedule.filter(item => item.date >= first && item.date <= last && plannerMatches(item, text)));
    const datesToShow = [first, addDays(first, 1), last];
    const maxForHour = new Map();
    for (const day of groups.values()) for (const [hour, items] of day.hours) {
      maxForHour.set(hour, Math.max(items.length, maxForHour.get(hour) || 0));
    }
    const hours = [];
    for (let hour = Math.min(8, ...maxForHour.keys()); hour <= Math.max(17, ...maxForHour.keys()); hour++) hours.push(hour);
    const maxAllDay = Math.max(1, ...Array.from(groups.values(), group => group.allDay.length));
    // Keep the sizing in step with the 44px card and 5px card gap.
    const cardPitch = 50;
    const allDaySize = Math.min(3, maxAllDay) * cardPitch + 13;
    daysOutlet.style.setProperty('--plan-allday-size', allDaySize + 'px');
    const heightFor = hour => Math.max(35, (maxForHour.get(hour) || 0) * cardPitch + 8) + 'px';
    const hourText = hour => digits(String(hour).padStart(2, '0') + ':00');
    const rail = h('div', { key: 'rail', class: 'plan-time-rail', 'aria-hidden': 'true' }, [
      h('span', { class: 'plan-day-heading plan-rail-heading' }, t('Time')),
      h('span', { class: 'plan-allday plan-rail-allday' }, t('All day')),
      ...hours.map(hour => h('span', { key: hour, class: 'plan-hour-rail', style: { minHeight: heightFor(hour) } }, hourText(hour))),
    ]);
    const columns = datesToShow.map(key => {
      const day = groups.get(key);
      const isToday = key === today;
      const count = day ? day.allDay.length + [...day.hours.values()].reduce((sum, items) => sum + items.length, 0) : 0;
      return h('section', { key, class: ['plan-day', { 'is-today': isToday }], 'data-day': key, 'aria-label': pretty(key, { weekday: 'long', month: 'long', day: 'numeric' }) }, [
        h('header', { class: 'plan-day-heading' }, [
          h('span', { class: 'plan-day-date' }, [
            h('span', { class: 'plan-weekday' }, pretty(key, { weekday: 'short' })),
            h('time', { datetime: key, 'aria-current': isToday ? 'date' : null }, pretty(key, { day: 'numeric' })),
          ]),
          count ? h('span', {
            class: 'plan-day-load',
            'aria-label': t('Scheduled items: {count}', { count: number(count) }),
          }, number(count)) : null,
        ]),
        h('div', { class: 'plan-allday', 'aria-label': t('All day') }, day?.allDay.length
          ? day.allDay.map(item => card(item))
          : [h('p', { class: 'plan-empty-day' }, t(day?.hours.size ? 'No all-day items' : text ? 'No matching items' : 'No items due'))]),
        ...hours.map(hour => {
          const items = day?.hours.get(hour) || [];
          const now = clock.date === key && currentHour === hour;
          return h('div', { key: hour, class: ['plan-hour', { 'has-items': items.length }], style: { minHeight: heightFor(hour) } }, [
            now ? h('time', {
              class: 'plan-current-time',
              datetime: clock.time,
              style: { '--plan-current-position': currentPosition + '%' },
              'aria-label': t('Current time: {time}', { time: digits(clock.time) }),
            }, [h('span', null, digits(clock.time))]) : null,
            ...items.map(item => card(item)),
          ]);
        }),
      ]);
    });
    children(daysOutlet, [rail, ...columns]);
    const short = { month: 'short', day: 'numeric' };
    const rangeFormatter = new Intl.DateTimeFormat(locale(), { ...short, year: 'numeric', calendar: dates.calendar(), timeZone: 'UTC' });
    const displayed = typeof rangeFormatter.formatRange === 'function'
      ? rangeFormatter.formatRange(dates.utcDate(first), dates.utcDate(last))
      : pretty(first, short) + ' – ' + pretty(last, { ...short, year: 'numeric' });
    if ($('overview-range').textContent !== displayed) $('overview-range').textContent = displayed;
    const visibleInbox = inbox.filter(item => plannerMatches(item, text));
    const overdue = schedule.filter(item =>
      (item.date < today || (item.date === today && item.time && dates.wallTime(item.date, item.time) < Date.now())) &&
      plannerMatches(item, text));
    $('overview-overdue').hidden = !overdue.length;
    children($('overview-overdue-list'), overdue.map(item => h('li', { key: item.key }, [card(item, true)])));
    $('overview-inbox-count').textContent = number(visibleInbox.length + overdue.length);
    children(inboxOutlet, visibleInbox.length ? visibleInbox.map(item => h('li', { key: item.key }, [card(item, true)])) : [
      h('li', { class: 'plan-inbox-empty' }, [
        h('strong', null, t(text ? 'No matching items' : 'Nothing in your inbox')),
        h('span', null, t(text ? 'Try another search.' : 'Unscheduled Todo items will appear here.')),
      ]),
    ]);
    const status = $('overview-finance-status');
    status.hidden = !financeFailed;
    status.textContent = financeFailed ? t('Financial dues unavailable. Refresh to retry.') : '';
  }

  function refreshCalendar(force = false) {
    const key = range();
    if (pending?.key === key || (!force && paymentRange === key)) return;
    pending?.controller.abort();
    const controller = new AbortController();
    const request = { key, controller };
    pending = request;
    financeFailed = false;
    const queryString = new URLSearchParams({ start: first, end: addDays(first, 2) });
    fetch('/finance-obligations.php?' + queryString, {
      signal: controller.signal, cache: 'no-store', redirect: 'error', headers: { Accept: 'application/json' },
    }).then(response => {
      if (!response.ok) throw new Error('Finance schedule unavailable');
      return response.json();
    }).then(body => {
      if (pending !== request || range() !== key) return;
      if (!Array.isArray(body?.data?.occurrences)) throw new Error('Unexpected finance schedule response');
      payments = body.data.occurrences;
      paymentRange = key;
      paymentClock = Date.now();
    }).catch(error => {
      if (pending === request && error.name !== 'AbortError') financeFailed = true;
    }).finally(() => {
      if (pending !== request) return;
      pending = null;
      if (range() === key) paint();
    });
  }

  function showDay(day) {
    first = day; financeFailed = false; paint(); daysOutlet.scrollLeft = 0; refreshCalendar();
  }
  $('overview-prev').onclick = () => showDay(addDays(first, -3));
  $('overview-next').onclick = () => showDay(addDays(first, 3));
  $('overview-today').onclick = () => showDay(today);
  search.addEventListener('input', paint);
  document.addEventListener('keydown', event => {
    if (event.key !== '/' || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (planner.closest('[hidden]') || document.querySelector('dialog[open]') || event.target?.closest?.('input,textarea,select,[contenteditable],[role="textbox"]')) return;
    event.preventDefault(); search.focus();
  });
  const syncDisplay = () => {
    const now = dates.day();
    if (now !== today) { if (first === today) first = now; today = now; }
    if (planner.closest('[hidden]')) return;
    paint();
    clearTimeout(financeTimer);
    financeTimer = setTimeout(() => refreshCalendar(Date.now() - paymentClock > 10000), 250);
  };
  addEventListener('app-storage-change', syncDisplay);
  addEventListener('focus', syncDisplay);
  // The main shell's hash handler runs before the next animation frame, so
  // Vue and the static fallback have both committed the route's visibility.
  addEventListener('hashchange', () => requestAnimationFrame(syncDisplay));
  setInterval(syncDisplay, 60000);
  paint();
  if (!planner.closest('[hidden]')) refreshCalendar();
}
