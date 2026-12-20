// Due-date alerts for Kanban cards, finance payments and goal deadlines.
// In-app: a bell with a badge and grouped list, plus an Overview banner.
// Browser notifications fire at the due time (and a card's own earlier reminder)
// while LifeOS is open. Already-shown alerts are remembered per device, so the
// shared Kanban document is never written from here.

export const tr = (...args) => globalThis.window?.lifeOsI18n?.t(...args) ?? args[0];
const defaultNumber = new Intl.NumberFormat('en-US');
export const num = value => globalThis.window?.lifeOsI18n?.number(value) ?? defaultNumber.format(value);
export const DAY = 86400000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DONE_COLUMN = /^(done|complete|completed)$/i;
// Date-only items (goals, payments) alert at the same default time Kanban uses.
const DEFAULT_TIME = '09:00';
// An alert older than this is listed in the panel but never pops up, so turning
// notifications on does not replay old overdue items.
export const NOTIFY_WINDOW = 6 * 3600000;

/** Today's YYYY-MM-DD in the workspace timezone. */
export function workspaceDay(now = Date.now()) {
  return globalThis.lifeOsDates?.day(now) ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
}
export function addDays(day, delta) {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + delta));
  return date.toISOString().slice(0, 10);
}
// The browser uses the same workspace wall clock as Kanban.
const dueAtOf = (date, time) => {
  const hour = TIME.test(time || '') ? time : DEFAULT_TIME;
  return globalThis.lifeOsDates?.wallTime(date, hour) ?? new Date(`${date}T${hour}`).getTime();
};

/**
 * Normalize every source into one list of open, dated items.
 * `goalDone(goal)` reports whether a goal is complete (progress is computed elsewhere).
 */
export function collectDueItems({ boards = [], goals = [], payments = [], goalDone = () => false, currency = '' } = {}) {
  const items = [];
  for (const board of Array.isArray(boards) ? boards : []) {
    for (const column of Array.isArray(board?.columns) ? board.columns : []) {
      const columnDone = DONE_COLUMN.test(String(column?.name || '').trim());
      for (const card of Array.isArray(column?.cards) ? column.cards : []) {
        if (!card || card.completed || columnDone || !DATE.test(card.dueDate || '')) continue;
        const reminder = Number(card.reminder);
        items.push({
          key: `card:${board.id}:${card.id}`, source: 'kanban', title: card.title || 'Untitled card',
          context: [board.name, column.name].filter(Boolean).join(' · '),
          date: card.dueDate, time: TIME.test(card.dueTime || '') ? card.dueTime : '', timed: true,
          dueAt: dueAtOf(card.dueDate, card.dueTime),
          reminderMinutes: [5, 60, 1440].includes(reminder) ? reminder : 0,
          open: { page: 'kanban', boardId: String(board.id), cardId: String(card.id) },
        });
      }
    }
  }
  for (const goal of Array.isArray(goals) ? goals : []) {
    if (!goal || goal.status === 'archived' || !DATE.test(goal.deadline || '') || goalDone(goal)) continue;
    items.push({
      key: `goal:${goal.id}`, source: 'goals', title: goal.title || 'Untitled goal', context: tr('Goal deadline'),
      date: goal.deadline, time: '', timed: false, dueAt: dueAtOf(goal.deadline), reminderMinutes: 0,
      open: { page: 'goals', goalId: String(goal.id) },
    });
  }
  for (const payment of Array.isArray(payments) ? payments : []) {
    if (!payment || payment.skipped || payment.status === 'paid' || !DATE.test(payment.date || '')) continue;
    const credit = payment.direction === 'credit';
    const amount = Number(payment.amount);
    items.push({
      key: `payment:${payment.id}`, source: 'finance', title: `${tr(credit ? 'Receive' : 'Pay')} · ${payment.title || 'Payment'}`,
      context: Number.isFinite(amount) ? `${num(amount)}${currency ? ` ${currency}` : ''}` : 'Finance',
      date: payment.date, time: '', timed: false, dueAt: dueAtOf(payment.date), reminderMinutes: 0,
      open: { page: 'finance', occurrenceId: String(payment.id), dueDate: payment.date },
    });
  }
  return items;
}

/** Group items into overdue, today and coming up (next 24 h for cards, 3 days otherwise). */
export function classify(items, now = Date.now()) {
  const today = workspaceDay(now);
  const soonLimit = addDays(today, 3);
  const groups = { overdue: [], today: [], soon: [] };
  for (const item of items) {
    const overdue = item.timed ? item.dueAt < now : item.date < today;
    if (overdue) groups.overdue.push(item);
    else if (item.date === today) groups.today.push(item);
    else if (item.timed ? item.dueAt - now <= DAY : item.date <= soonLimit) groups.soon.push(item);
  }
  for (const list of Object.values(groups)) list.sort((a, b) => a.dueAt - b.dueAt || a.title.localeCompare(b.title));
  return groups;
}

/**
 * Notifications that are due now and not yet shown on this device. Timed items
 * notify within NOTIFY_WINDOW of their time; date-only items any time on their
 * due day, so opening LifeOS in the afternoon still reports today's payment.
 */
export function pendingNotifications(items, now, shown) {
  const pending = [];
  const today = workspaceDay(now);
  for (const item of items) {
    const stages = [{ stage: 'due', at: item.dueAt }];
    if (item.reminderMinutes) stages.push({ stage: `before-${item.reminderMinutes}`, at: item.dueAt - item.reminderMinutes * 60000 });
    for (const { stage, at } of stages) {
      // The date is part of the key, so a rescheduled or recurring item alerts again.
      const key = `${item.key}|${item.date}|${item.time}|${stage}`;
      const current = item.timed || stage !== 'due' ? now - at <= NOTIFY_WINDOW : item.date === today;
      if (now >= at && current && !shown[key]) pending.push({ key, item, stage });
    }
  }
  return pending;
}

// ── Browser side ─────────────────────────────────────────────────
const NOTIFY_PREF = 'lifeos-due-notifications';
export const SHOWN = 'lifeos-due-notified';
export const readLocal = (name, fallback) => { try { return JSON.parse(localStorage.getItem(name)) ?? fallback; } catch { return fallback; } };
export const writeLocal = (name, value) => { try { localStorage.setItem(name, JSON.stringify(value)); } catch { /* Storage may be unavailable. */ } };
export const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window;
export const notificationsEnabled = () => notificationsSupported() && Notification.permission === 'granted' && readLocal(NOTIFY_PREF, false) === true;

/** Ask for permission and remember the choice for this device. */
export async function enableNotifications() {
  if (!notificationsSupported()) throw new Error('This browser does not support notifications.');
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications are blocked. Allow them for this site in your browser settings.');
  writeLocal(NOTIFY_PREF, true);
  window.dispatchEvent(new Event('lifeos-due-preference'));
}
export function disableNotifications() { writeLocal(NOTIFY_PREF, false); window.dispatchEvent(new Event('lifeos-due-preference')); }

export function whenText(item, now) {
  const today = workspaceDay(now);
  const day = item.date === today ? tr('Today') : item.date === addDays(today, 1) ? tr('Tomorrow') : item.date === addDays(today, -1) ? tr('Yesterday')
    : new Date(`${item.date}T12:00:00`).toLocaleDateString(window.lifeOsI18n.locale('en-US'), { month: 'short', day: 'numeric' });
  return item.time ? `${day} · ${window.lifeOsI18n.digits(item.time)}` : day;
}

