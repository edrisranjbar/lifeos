// Standalone workspace compatibility renderer. The Vue workspace now uses
// the same due-date and notification rules without mounting this renderer.
import { DAY, SHOWN, tr, num, addDays, workspaceDay, collectDueItems, classify, pendingNotifications,
  readLocal, writeLocal, notificationsSupported, notificationsEnabled, enableNotifications,
  disableNotifications, whenText } from './due-alerts-model.mjs?v=native-due-1';
export { addDays, workspaceDay, collectDueItems, classify, pendingNotifications, NOTIFY_WINDOW,
  notificationsSupported, notificationsEnabled, enableNotifications, disableNotifications } from './due-alerts-model.mjs?v=native-due-1';

const ICONS = {
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  kanban: '<rect x="3" y="3" width="7" height="18" rx="1"/><rect x="14" y="3" width="7" height="10" rx="1"/>',
  finance: '<path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  goals: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
export function mountDueAlerts({ esc, openItem }) {
  const $ = id => document.getElementById(id);
  let payments = [];
  let paymentsError = false;
  let notifyError = '';
  let items = [];
  const goalDone = goal => window.LifeGoalProgress?.result(goal, null)?.pct === 100;
  const readDoc = key => { try { return JSON.parse(appStorage.getItem(key) || 'null') || {}; } catch { return {}; } };

  const bell = document.createElement('button');
  bell.type = 'button'; bell.className = 'due-bell'; bell.id = 'dueBell';
  bell.setAttribute('aria-haspopup', 'dialog'); bell.setAttribute('aria-expanded', 'false'); bell.setAttribute('aria-controls', 'duePanel');
  bell.innerHTML = `${icon('bell')}<span class="due-bell-count" hidden></span>`;
  const panel = document.createElement('section');
  panel.className = 'due-panel'; panel.id = 'duePanel'; panel.hidden = true;
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Due and overdue items');
  const bellSlot = $('navBrandActions');
  if (bellSlot) bellSlot.append(bell); else $('theme').after(bell);
  document.body.append(panel);

  const banner = document.createElement('button');
  banner.type = 'button'; banner.className = 'due-banner'; banner.hidden = true;
  document.querySelector('#dashboard .dash-topbar')?.after(banner);

  function row(item, now) {
    return `<li><button type="button" class="due-item due-${item.source}" data-due-key="${esc(item.key)}">
      <span class="due-item-icon">${icon(item.source)}</span>
      <span class="due-item-text"><strong dir="auto">${esc(item.title)}</strong><small data-i18n-skip>${esc(item.context)}</small></span>
      <span class="due-item-when">${esc(whenText(item, now))}</span></button></li>`;
  }

  function render() {
    const now = Date.now();
    const groups = classify(items, now);
    const urgent = groups.overdue.length + groups.today.length;
    const count = bell.querySelector('.due-bell-count');
    count.hidden = !urgent; count.textContent = urgent > 99 ? '99+' : num(urgent);
    bell.classList.toggle('has-overdue', groups.overdue.length > 0);
    const label = urgent ? tr('{overdue} overdue and {today} due today', {overdue:num(groups.overdue.length),today:num(groups.today.length)}) : tr('Nothing due today');
    bell.title = label; bell.setAttribute('aria-label', tr('Due items: {label}', {label}));

    banner.hidden = !urgent;
    if (urgent) {
      const parts = [groups.overdue.length && tr('{count} overdue', {count:num(groups.overdue.length)}), groups.today.length && tr('{count} due today', {count:num(groups.today.length)})].filter(Boolean);
      banner.className = `due-banner${groups.overdue.length ? ' is-overdue' : ''}`;
      banner.innerHTML = `${icon('bell')}<span><strong>${esc(parts.join(' · '))}</strong> ${esc(tr('across your tasks, goals and payments'))}</span><span class="due-banner-action">${esc(tr('Review'))}</span>`;
    }

    const section = (title, list, kind) => list.length
      ? `<section class="due-group due-group-${kind}"><h3>${esc(tr(title))}<span>${num(list.length)}</span></h3><ul>${list.map(item => row(item, now)).join('')}</ul></section>` : '';
    const body = section('Overdue', groups.overdue, 'overdue') + section('Today', groups.today, 'today') + section('Coming up', groups.soon, 'soon');
    const notify = !notificationsSupported() ? '<p class="due-notify-note">This browser does not support notifications.</p>'
      : notificationsEnabled()
        ? '<div class="due-notify"><span>Browser notifications are on for this device.</span><button type="button" data-due-notify="off">Turn off</button></div>'
        : `<div class="due-notify"><span>${Notification.permission === 'denied' ? 'Notifications are blocked for this site in your browser settings.' : 'Get a notification when something is due.'}</span>${Notification.permission === 'denied' ? '' : '<button type="button" data-due-notify="on">Turn on</button>'}</div>`;
    panel.innerHTML = `<header><div><h2>Due &amp; overdue</h2><p>${esc(label)}</p></div><button type="button" class="due-close" aria-label="Close">×</button></header>
      <div class="due-body">${body || `<div class="due-empty">${icon('bell')}<strong>You're all caught up</strong><span>Nothing is overdue or due soon.</span></div>`}
      ${paymentsError ? '<p class="due-error">Finance payments could not be checked. They will be retried shortly.</p>' : ''}</div>
      <footer>${notify}${notifyError ? `<p class="due-error" role="alert">${esc(notifyError)}</p>` : ''}</footer>`;
    window.lifeOsI18n.apply(panel);
  }

  function notify() {
    if (!notificationsEnabled()) return;
    const now = Date.now();
    const shown = readLocal(SHOWN, {});
    for (const [key, at] of Object.entries(shown)) if (now - at > 14 * DAY) delete shown[key];
    for (const { key, item, stage } of pendingNotifications(items, now, shown)) {
      shown[key] = now;
      const lead = stage === 'due' ? tr(item.timed ? 'Due now' : 'Due today') : tr('Due {date}', {date:whenText(item, now)});
      try {
        const note = new Notification(`${lead}: ${item.title}`, { body: item.context, tag: key });
        note.onclick = () => { window.focus(); openItem(item.open); note.close(); };
      } catch { /* Some browsers only allow notifications from a service worker. */ }
    }
    writeLocal(SHOWN, shown);
  }

  function refresh() {
    items = collectDueItems({
      boards: readDoc('kanban_boards_v1').boards, goals: readDoc('edi_goals_v1').goals,
      payments, goalDone, currency: window.lifeOsCurrency?.unit() || '',
    });
    render();
    notify();
  }

  async function loadPayments() {
    const today = workspaceDay();
    try {
      const response = await fetch(`/finance-obligations.php?start=${today}&end=${addDays(today, 7)}`, { headers: { Accept: 'application/json' }, cache: 'no-store', redirect: 'error' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()).data;
      payments = Array.isArray(data?.occurrences) ? data.occurrences : [];
      paymentsError = false;
    } catch { paymentsError = true; }
    refresh();
  }

  const open = show => {
    panel.hidden = !show; bell.setAttribute('aria-expanded', String(show));
    if (show) { render(); panel.querySelector('.due-close')?.focus(); }
  };
  bell.addEventListener('click', () => open(panel.hidden));
  banner.addEventListener('click', () => open(true));
  panel.addEventListener('click', async event => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.classList.contains('due-close')) { open(false); bell.focus(); return; }
    if (target.dataset.dueNotify === 'on') {
      try { await enableNotifications(); notifyError = ''; } catch (error) { notifyError = error.message; }
      render(); notify(); return;
    }
    if (target.dataset.dueNotify === 'off') { disableNotifications(); notifyError = ''; render(); return; }
    const item = items.find(entry => entry.key === target.dataset.dueKey);
    if (item) { open(false); openItem(item.open); }
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !panel.hidden) { open(false); bell.focus(); } });
  const dismissOutside = event => {
    if (!panel.hidden && !panel.contains(event.target) && !bell.contains(event.target) && !banner.contains(event.target)) open(false);
  };
  document.addEventListener('pointerdown', dismissOutside, true);
  document.addEventListener('click', dismissOutside);
  // Events inside an app iframe do not bubble into the shell document.
  const observedDocuments = new WeakSet();
  const observeFrame = frame => {
    try {
      const doc = frame.contentDocument;
      if (!doc || observedDocuments.has(doc)) return;
      observedDocuments.add(doc);
      const dismissFromApp = () => { if (!panel.hidden) open(false); };
      doc.addEventListener('pointerdown', dismissFromApp, true);
      doc.addEventListener('click', dismissFromApp, true);
    } catch { /* Only the app's same-origin frames are observed. */ }
  };
  document.querySelectorAll('iframe').forEach(frame => {
    frame.addEventListener('load', () => observeFrame(frame));
    observeFrame(frame);
  });

  let storageTimer;
  addEventListener('app-storage-change', () => { clearTimeout(storageTimer); storageTimer = setTimeout(refresh, 300); });
  // Payments come from the server; recheck them every five minutes.
  setInterval(loadPayments, 5 * 60000);
  setInterval(refresh, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  refresh();
  loadPayments();
  return { refresh };
}
