export async function mountGoals(root, { active = () => true, signal, native = false, goalId } = {}) {
const doc = root.ownerDocument ?? root;
const lifecycle = new AbortController();
const listen = (target, type, callback) => target.addEventListener(type, callback, {signal:lifecycle.signal});
// SMART Goals, persisted through the existing canonical workspace storage.
const $ = (id) => root.querySelector('#' + id);
const $$ = (sel) => root.querySelectorAll(sel);

const KEY = "edi_goals_v1";
// `t` is a task variable in this file, so the translator is `tr`.
const tr = window.lifeOsI18n.t;
const num = value => window.lifeOsI18n.number(value);
const pctText = value => tr("{value}%", { value: num(value) });
const DRAFTS_KEY = "edi_goals_drafts_v1";
const WIZARD_FIELDS = ["gTitle", "gSpecific", "gCategory",
  "gRelevant", "gPriority", "gDeadline", "gStart", "gProgressSource", "gHabit", "gHabitTarget"];
const SMART_STEPS = ["specific", "measurable", "achievable", "relevant", "timebound"];
const STEP_LABELS = {
  specific: "Specific",
  measurable: "Measurable",
  achievable: "Achievable",
  relevant: "Relevant",
  timebound: "Time-bound",
};

let state = {
  goals: [],
  wizardDrafts: {},
  filters: { category: "", status: "" },
  wizard: {
    step: 0,
    draftId: null,           // null = new, else editing existing
    draftTasks: [],          // pending tasks while in wizard
    editGoalId: null,        // when "Edit SMART" from detail
  },
  detailId: null,
};
let wizardDraftSaveTimer = null;
let suspended = [];
let habitContext = null;
const progressResult = goal => LifeGoalProgress.result(goal, habitContext);

const writes = new Map();
let stale = false;
function markDraft() {
  if (native) root.toggleAttribute('data-lifeos-draft', suspended.length > 0 ||
    wizardDraftSaveTimer !== null || [...writes.values()].some(write => write.pending !== undefined));
}
function entry(key) {
  if (!writes.has(key)) writes.set(key, { revision: appStorage.getRevision(key), pending: undefined });
  return writes.get(key);
}
let errorNode;
function reportSaveError(error, key) {
  if (error?.stateConflict) stale = true;
  if (!errorNode) {
    errorNode = doc.createElement('p');
    errorNode.setAttribute('role','alert');
    root.prepend(errorNode);
    errorNode.className = "section-error";
  }
  errorNode.replaceChildren(doc.createTextNode(tr(stale
    ? 'Goals changed in another client. Your changes are still in this view; copy them before reloading.'
    : 'Unable to save goals. Your changes are still in this view.')));
  if (!stale) {
    const retry = doc.createElement('button');
    retry.type = 'button';
    retry.textContent = tr('Retry');
    retry.onclick = () => { void flush(key); };
    errorNode.append(' ',retry);
  }
}
async function flush(key) {
  const write = entry(key);
  if (write.saving || stale) return;
  write.saving = true;
  try {
    while (write.pending !== undefined) {
      const current = write.pending;
      write.revision = await appStorage.writeChecked(key, current, write.revision);
      if (current === write.pending) write.pending = undefined;
    }
    if (![...writes.values()].some(item => item.pending !== undefined)) errorNode?.remove();
    if (!errorNode?.isConnected) errorNode = undefined;
  } catch (error) {
    if (!lifecycle.signal.aborted) reportSaveError(error, key);
  } finally { write.saving = false; markDraft(); }
}
function persist(key, value) {
  if (!native) { appStorage.setItem(key,value); return; }
  entry(key).pending = value;
  markDraft();
  void flush(key);
}

// ── Storage ──────────────────────────────────────────────────────────────────
function load() {
  try {
    const raw = appStorage.getItem(KEY);
    if (raw && (!native || (!stale && entry(KEY).pending === undefined))) {
      if (native) entry(KEY).revision = appStorage.getRevision(KEY);
      const parsed = JSON.parse(raw);
      // Goals saved without a checklist would otherwise break rendering.
      if (Array.isArray(parsed.goals)) state.goals = parsed.goals.map(goal => ({...goal, tasks: Array.isArray(goal.tasks) ? goal.tasks : [], measures: goalMeasures(goal)}));
    }
    const drafts = appStorage.getItem(DRAFTS_KEY);
    if (drafts && (!native || (!stale && entry(DRAFTS_KEY).pending === undefined))) {
      if (native) entry(DRAFTS_KEY).revision = appStorage.getRevision(DRAFTS_KEY);
      const parsedDrafts = JSON.parse(drafts);
      if (parsedDrafts && typeof parsedDrafts === "object" && !Array.isArray(parsedDrafts)) {
        state.wizardDrafts = parsedDrafts;
      }
    }
  } catch (e) {
    console.error("Failed to load goals:", e);
    showToast(tr("Couldn't read saved goals"), "error");
  }
}

function save() {
  try {
    persist(KEY, JSON.stringify({...JSON.parse(appStorage.getItem(KEY) || "{}"), goals: state.goals }));
  } catch (e) {
    console.error("Failed to save goals:", e);
    showToast(tr("Unable to save goals"), "error");
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────
function uid() {
  return globalThis.lifeOsRecordUuid();
}

function goalMeasures(goal) {
  if (Array.isArray(goal.measures)) return goal.measures;
  return goal.metric || goal.target != null || goal.unit
    ? [{id: uid(), metric: goal.metric || '', target: goal.target ?? null, unit: goal.unit || '', current: goal.current ?? null}]
    : [];
}

function readWizardMeasures() {
  return [...$('wizardMeasures').querySelectorAll('.measure-editor')].map(row => ({
    id: row.dataset.id,
    metric: row.querySelector('[data-measure="metric"]').value.trim(),
    target: row.querySelector('[data-measure="target"]').value === '' ? null : Number(row.querySelector('[data-measure="target"]').value),
    unit: row.querySelector('[data-measure="unit"]').value.trim(),
    current: row.querySelector('[data-measure="current"]').value === '' ? null : Number(row.querySelector('[data-measure="current"]').value),
  }));
}

function renderWizardMeasures() {
  const container = $('wizardMeasures');
  if (window.lifeOsVue) {
    const { h } = window.lifeOsVue;
    const field = (measure, key, title, attrs) => h('label', { class: 'field' }, [
      h('span', tr(title)), h('input', { class: 'input', 'data-measure': key, value: measure[key] ?? '', ...attrs }),
    ]);
    vueGoalOutlet(container, state.wizard.measures.map((measure, index) => {
      const id = measure.id || uid();
      const number = num(index + 1);
      const numeric = { type: 'number', step: 'any', min: 0 };
      return h('div', { key: id, class: 'measure-editor', 'data-id': id }, [
        h('div', { class: 'measure-heading' }, [
          h('strong', tr('Measure {number}', { number })),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': tr('Remove measure {number}', { number }), onClick: () => {
            state.wizard.measures = readWizardMeasures().filter(item => item.id !== id);
            renderWizardMeasures(); persistWizardDraft();
          } }, '×'),
        ]),
        field(measure, 'metric', 'Success measure', { maxlength: 120, placeholder: tr('e.g. Books read') }),
        h('div', { class: 'measure-values' }, [
          field(measure, 'current', 'Current value', { ...numeric, placeholder: tr('Not recorded') }),
          field(measure, 'target', 'Target value', { ...numeric, placeholder: tr('e.g. 12') }),
          field(measure, 'unit', 'Unit', { maxlength: 20, placeholder: tr('e.g. books') }),
        ]),
      ]);
    }));
    return;
  }
  container.replaceChildren();
  state.wizard.measures.forEach((measure, index) => {
    const row = document.createElement('div');
    row.className = 'measure-editor';
    row.dataset.id = measure.id || uid();
    row.innerHTML = `<div class="measure-heading"><strong>${escapeHtml(tr("Measure {number}", { number: num(index + 1) }))}</strong><button type="button" class="icon-btn" aria-label="${escapeHtml(tr("Remove measure {number}", { number: num(index + 1) }))}">×</button></div><label class="field"><span>Success measure</span><input class="input" data-measure="metric" maxlength="120" placeholder="e.g. Books read"></label><div class="measure-values"><label class="field"><span>Current value</span><input class="input" data-measure="current" type="number" step="any" min="0" placeholder="Not recorded"></label><label class="field"><span>Target value</span><input class="input" data-measure="target" type="number" step="any" min="0" placeholder="e.g. 12"></label><label class="field"><span>Unit</span><input class="input" data-measure="unit" maxlength="20" placeholder="e.g. books"></label></div>`;
    window.lifeOsI18n.apply(row);
    for (const key of ['metric', 'target', 'unit', 'current']) row.querySelector(`[data-measure="${key}"]`).value = measure[key] ?? '';
    row.querySelector('button').addEventListener('click', () => {
      state.wizard.measures = readWizardMeasures().filter(item => item.id !== row.dataset.id);
      renderWizardMeasures(); persistWizardDraft();
    });
    container.append(row);
  });
}

function renderDetailMeasures(goal) {
  const container = $('detailMeasures');
  if (window.lifeOsVue) {
    const { h } = window.lifeOsVue;
    const measures = goal.progressSource === 'habit' ? [] : goalMeasures(goal);
    container.hidden = !measures.length;
    vueGoalOutlet(container, measures.length ? [
      h('h4', tr('Success measures')),
      ...measures.map((measure, index) => {
        const number = num(index + 1);
        const label = measure.metric
          ? tr('Current value for {name}', { name: measure.metric })
          : tr('Current value for measure {number}', { number });
        const target = measure.target != null
          ? tr('Target: {value}', { value: num(measure.target) + (measure.unit ? ' ' + measure.unit : '') })
          : tr('No numeric target');
        return h('div', { key: measure.id || index, class: 'measure-result' }, [
          h('div', [
            h('strong', { 'data-i18n-skip': '' }, measure.metric || tr('Measure {number}', { number })),
            h('small', target),
          ]),
          h('label', { class: 'field' }, [
            h('span', tr('Current value')),
            h('input', {
              class: 'input', type: 'number', min: 0, step: 'any', placeholder: tr('Not recorded'),
              value: measure.current ?? '', 'aria-label': label,
              onChange: event => {
                const input = event.currentTarget;
                if (!input.checkValidity()) { input.reportValidity(); return; }
                measures[index].current = input.value === '' ? null : Number(input.value);
                goal.measures = measures;
                goal.updatedAt = Date.now(); save(); render(); renderDetailProgress(goal); renderDetailMeta(goal);
              },
            }),
          ]),
        ]);
      }),
    ] : []);
    return;
  }
  container.replaceChildren();
  const measures = goal.progressSource === "habit" ? [] : goalMeasures(goal);
  container.hidden = !measures.length;
  if (!measures.length) return;
  const heading = document.createElement('h4'); heading.textContent = tr('Success measures'); container.append(heading);
  measures.forEach((measure, index) => {
    const row = document.createElement('div'); row.className = 'measure-result';
    const description = document.createElement('div');
    const name = document.createElement('strong'); name.textContent = measure.metric || tr('Measure {number}', { number: num(index + 1) });
    const target = document.createElement('small'); target.textContent = measure.target != null ? tr('Target: {value}', { value: num(measure.target) + (measure.unit ? ' ' + measure.unit : '') }) : tr('No numeric target');
    description.append(name, target);
    const label = document.createElement('label'); label.className = 'field';
    const title = document.createElement('span'); title.textContent = tr('Current value');
    const input = document.createElement('input'); input.className = 'input'; input.type = 'number'; input.min = '0'; input.step = 'any'; input.placeholder = tr('Not recorded'); input.value = measure.current ?? '';
    input.setAttribute('aria-label', measure.metric ? tr('Current value for {name}', { name: measure.metric }) : tr('Current value for measure {number}', { number: num(index + 1) }));
    input.addEventListener('change', () => {
      if (!input.checkValidity()) { input.reportValidity(); return; }
      measures[index].current = input.value === '' ? null : Number(input.value);
      goal.measures = measures;
      goal.updatedAt = Date.now(); save(); render(); renderDetailProgress(goal); renderDetailMeta(goal);
    });
    label.append(title, input); row.append(description, label); container.append(row);
  });
}

function todayISO() {
  return window.lifeOsDates.day();
}

function daysUntil(iso) {
  if (!iso) return null;
  const target = new Date(iso + "T00:00:00");
  const now = new Date(todayISO() + 'T00:00:00');
  const diff = Math.round((target - now) / (1000 * 60 * 60 * 24));
  return diff;
}

function formatDate(iso) {
  if (!iso) return tr("No deadline");
  return new Date(iso + "T00:00:00").toLocaleDateString(window.lifeOsI18n.lang() === "en" ? undefined : window.lifeOsI18n.locale(), {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

const escapeHtml = globalThis.lifeOsHtml.escapeHtml;

const vueOwnedOutlets = new WeakSet();
const vueGoalOutlet = (element, nodes) => {
  const { h, render, Fragment } = window.lifeOsVue;
  if (!vueOwnedOutlets.has(element)) {
    element.replaceChildren();
    vueOwnedOutlets.add(element);
  }
  render(h(Fragment, null, nodes), element);
};

function calcProgress(goal) { return progressResult(goal).pct; }
function isCompleted(goal) { return progressResult(goal).pct === 100; }
function updateProgressFields() {
  const linked=$('gProgressSource').value==='habit';
  $('habitProgressFields').hidden=!linked;
  $('wizardMeasures').hidden=linked; $('addMeasureBtn').hidden=linked;
  $('habitPlanHelp').hidden=!linked;
  root.querySelector('[data-panel="achievable"] .wizard-help').hidden=linked;
  root.querySelector('.task-editor').hidden=linked; $('taskPreview').hidden=linked;
}
function progressCaption(g) {
  const p=progressResult(g);
  return p.pct===null ? tr('Habit progress unavailable') : p.source==='measure' ? tr('Success measures') : tr(p.unit==='days' ? '{done} / {total} days complete' : '{done} / {total} tasks complete', { done: num(p.done), total: num(p.total) });
}
function effectiveStatus(goal) {
  if (goal.status === "archived") return "archived";
  if (isCompleted(goal)) return "completed";
  return "active";
}

function deadlineClass(goal) {
  if (effectiveStatus(goal) !== "active") return "";
  const d = daysUntil(goal.deadline);
  if (d == null) return "";
  if (d < 0) return "overdue";
  if (d <= 7) return "soon";
  return "";
}

function deadlineText(goal) {
  if (!goal.deadline) return tr("No deadline");
  const d = daysUntil(goal.deadline);
  if (d == null) return formatDate(goal.deadline);
  if (d < 0) return tr("{days}d overdue · {date}", { days: num(Math.abs(d)), date: formatDate(goal.deadline) });
  if (d === 0) return tr("Due today");
  if (d === 1) return tr("Due tomorrow");
  return tr("{days}d left · {date}", { days: num(d), date: formatDate(goal.deadline) });
}

// ── Theme ────────────────────────────────────────────────────────────────────
function applyTheme() {
  try {
    const t = appStorage.getItem("edi_goals_theme") ||
      (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
    document.documentElement.dataset.theme = t;
  } catch (e) {
    document.documentElement.dataset.theme = "dark";
  }
}

// ── Rendering ────────────────────────────────────────────────────────────────
function uniqueCategories() {
  const set = new Set();
  state.goals.forEach((g) => { if (g.category) set.add(g.category); });
  return [...set].sort((a, b) => a.localeCompare(b));
}

function renderCategoryFilter() {
  const sel = $("categoryFilter");
  const current = state.filters.category;
  const cats = uniqueCategories();
  if (window.lifeOsVue) {
    const { h } = window.lifeOsVue;
    vueGoalOutlet(sel, [
      h('option', { key: '', value: '' }, tr('All categories')),
      ...cats.map(c => h('option', { key: c, value: c, 'data-i18n-skip': '' }, c)),
    ]);
    sel.value = current;
    return;
  }
  sel.innerHTML = `<option value="">${escapeHtml(tr("All categories"))}</option>` +
    cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  sel.value = current;
}

function renderStats() {
  const row = $("statsRow");
  const total = state.goals.length;
  const active = state.goals.filter((g) => effectiveStatus(g) === "active").length;
  const completed = state.goals.filter((g) => effectiveStatus(g) === "completed").length;
  const avgProgress = (() => {
    const measurable = state.goals.filter((g) => (g.tasks.length > 0 || progressResult(g).source !== 'checklist') && calcProgress(g)!==null);
    if (!measurable.length) return 0;
    return Math.round(measurable.reduce((n, g) => n + (calcProgress(g) ?? 0), 0) / measurable.length);
  })();

  if (window.lifeOsVue) {
    const { h } = window.lifeOsVue;
    const div = (cls, child) => h('div', { class: cls }, child);
    const figures = [
      ['total', 'Total goals', num(total), '', [h('circle', { cx: 12, cy: 12, r: 9 }), h('circle', { cx: 12, cy: 12, r: 4 }), h('path', { d: 'm15 9 5-5m0 0v4m0-4h-4' })]],
      ['active', 'Active', num(active), 'accent', [h('path', { d: 'M13 2 4.5 13h7L11 22l8.5-12h-7L13 2Z' })]],
      ['completed', 'Completed', num(completed), '', [h('path', { d: 'M20 6 9 17l-5-5' })]],
      ['progress', 'Avg progress', pctText(avgProgress), avgProgress >= 75 ? 'accent' : avgProgress < 25 ? 'warn' : '', [h('path', { d: 'M4 19V9m6 10V5m6 14v-7m4 7H2' })]],
    ];
    vueGoalOutlet(row, figures.map(([id, label, value, cls, shape]) =>
      h('div', { key: id, class: `stat-card stat-${id}` }, [
        h('span', { class: 'stat-icon', 'aria-hidden': 'true' }, [h('svg', { viewBox: '0 0 24 24' }, shape)]),
        h('div', null, [div('label', tr(label)), div(['value', cls], value)]),
      ])));
    return;
  }

  row.innerHTML = `
    <div class="stat-card stat-total"><span class="stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="m15 9 5-5m0 0v4m0-4h-4"/></svg></span><div><div class="label">${escapeHtml(tr("Total goals"))}</div><div class="value">${num(total)}</div></div></div>
    <div class="stat-card stat-active"><span class="stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M13 2 4.5 13h7L11 22l8.5-12h-7L13 2Z"/></svg></span><div><div class="label">${escapeHtml(tr("Active"))}</div><div class="value accent">${num(active)}</div></div></div>
    <div class="stat-card stat-completed"><span class="stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg></span><div><div class="label">${escapeHtml(tr("Completed"))}</div><div class="value">${num(completed)}</div></div></div>
    <div class="stat-card stat-progress"><span class="stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 19V9m6 10V5m6 14v-7m4 7H2"/></svg></span><div><div class="label">${escapeHtml(tr("Avg progress"))}</div><div class="value ${avgProgress >= 75 ? "accent" : avgProgress < 25 ? "warn" : ""}">${escapeHtml(pctText(avgProgress))}</div></div></div>
  `;
}

function renderGoals() {
  const main = $("goalsMain");
  const empty = $("emptyState");
  const { category, status } = state.filters;
  const list = state.goals.filter((g) => {
    if (category && g.category !== category) return false;
    if (status && effectiveStatus(g) !== status) return false;
    return true;
  });
  $('goalListCount').textContent = tr(list.length === 1 ? '{count} goal' : '{count} goals', { count: num(list.length) });

  if (window.lifeOsVue) {
    const { h } = window.lifeOsVue;
    empty.hidden = Boolean(state.goals.length);
    if (!state.goals.length) { vueGoalOutlet(main, []); return; }
    if (!list.length) {
      vueGoalOutlet(main, [h('p', { class: 'empty-state' }, tr('No goals match these filters.'))]);
      return;
    }
    const ongoing = list.filter(g => effectiveStatus(g) !== 'completed');
    const completed = list.filter(g => effectiveStatus(g) === 'completed');
    const grid = goals => h('div', { class: 'goals-grid' }, goals.map(goalCardVNode));
    vueGoalOutlet(main, [
      ongoing.length > 0 && h('section', { key: 'ongoing', class: 'goal-section', 'aria-label': tr('Goals') }, [grid(ongoing)]),
      completed.length > 0 && h('section', { key: 'completed', class: 'goal-section completed-section', 'aria-labelledby': 'completedGoalsHeading' }, [
        h('header', { class: 'completed-heading' }, [
          h('div', null, [
            h('h2', { id: 'completedGoalsHeading' }, [tr('Completed'), ' ', h('span', { 'aria-hidden': 'true' }, '🎉')]),
            h('p', tr('Take a moment to celebrate how far you have come.')),
          ]),
          h('span', { class: 'completed-count' }, num(completed.length)),
        ]),
        grid(completed),
      ]),
    ]);
    return;
  }

  if (!state.goals.length) {
    main.innerHTML = "";
    empty.hidden = false;
    return;
  }
  empty.hidden = true;

  if (!list.length) {
    main.innerHTML = `<p class="empty-state">${escapeHtml(tr("No goals match these filters."))}</p>`;
    return;
  }

  const ongoing = list.filter(g => effectiveStatus(g) !== 'completed');
  const completed = list.filter(g => effectiveStatus(g) === 'completed');
  main.innerHTML = `${ongoing.length ? `<section class="goal-section" aria-label="${escapeHtml(tr('Goals'))}"><div class="goals-grid">${ongoing.map(g => goalCardHTML(g)).join('')}</div></section>` : ''}
    ${completed.length ? `<section class="goal-section completed-section" aria-labelledby="completedGoalsHeading"><header class="completed-heading"><div><h2 id="completedGoalsHeading">${escapeHtml(tr('Completed'))} <span aria-hidden="true">🎉</span></h2><p>${escapeHtml(tr('Take a moment to celebrate how far you have come.'))}</p></div><span class="completed-count">${escapeHtml(num(completed.length))}</span></header><div class="goals-grid">${completed.map(g => goalCardHTML(g)).join('')}</div></section>` : ''}`;

  // bind clicks
  main.querySelectorAll(".goal-card").forEach((el) => {
    el.addEventListener("click", () => openDetail(el.dataset.id));
    el.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault(); openDetail(el.dataset.id);
      }
    });
  });
}

// Compact card: title, progress and when it's due. Everything else lives in the goal's detail view.
function goalCardVNode(g) {
  const { h } = window.lifeOsVue;
  const status = effectiveStatus(g);
  const progress = calcProgress(g);
  const priority = ['low', 'medium', 'high'].includes(g.priority) ? g.priority : 'medium';
  const priorityLabel = tr(`${priority} priority`);
  const title = g.title || tr('Untitled goal');
  const when = status === 'completed' ? tr('✓ Completed') : status === 'archived' ? tr('Archived') : deadlineText(g);
  return h('article', {
    key: g.id, class: ['goal-card', status], 'data-id': g.id, tabindex: 0, role: 'button',
    'aria-label': tr('Open goal: {title}', { title }),
    onClick: () => openDetail(g.id),
    onKeydown: event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault(); openDetail(g.id);
    },
  }, [
    h('div', { class: 'goal-card-context' }, [
      h('span', { class: 'goal-category', 'data-i18n-skip': '' }, g.category || tr('Uncategorized')),
      status === 'completed' && h('span', { class: 'achievement-mark', 'aria-label': tr('Goal achieved') }, '✦'),
    ]),
    h('div', { class: 'goal-card-heading' }, [
      h('span', { class: ['priority-dot', priority], title: priorityLabel, 'aria-label': priorityLabel }),
      h('h3', { dir: 'auto', 'data-i18n-skip': '' }, title),
    ]),
    h('div', {
      class: 'progress-track', role: 'progressbar', 'aria-label': tr('Goal progress'), 'aria-valuemin': 0, 'aria-valuemax': 100,
      ...(progress === null ? { 'aria-valuetext': tr('Unavailable') } : { 'aria-valuenow': progress }),
    }, [h('div', { class: 'progress-fill', style: { width: `${progress ?? 0}%` } })]),
    h('div', { class: 'footer-row' }, [
      h('span', { class: ['deadline', status === 'completed' ? '' : deadlineClass(g)] }, when),
      h('strong', { class: 'goal-card-pct' }, progress === null ? '—' : pctText(progress)),
    ]),
  ]);
}

function goalCardHTML(g, index = 0) {
  const status = effectiveStatus(g);
  const progress = calcProgress(g);
  const priority = ['low', 'medium', 'high'].includes(g.priority) ? g.priority : 'medium';
  const when = status === 'completed' ? tr('✓ Completed') : status === 'archived' ? tr('Archived') : deadlineText(g);
  return `
    <article class="goal-card ${status}" data-id="${escapeHtml(g.id)}" tabindex="0" role="button" aria-label="${escapeHtml(tr('Open goal: {title}', { title: g.title || tr('Untitled goal') }))}">
      <div class="goal-card-context"><span class="goal-category">${escapeHtml(g.category || tr('Uncategorized'))}</span>${status === 'completed' ? `<span class="achievement-mark" aria-label="${escapeHtml(tr('Goal achieved'))}">✦</span>` : ''}</div>
      <div class="goal-card-heading"><span class="priority-dot ${priority}" title="${escapeHtml(tr(`${priority} priority`))}" aria-label="${escapeHtml(tr(`${priority} priority`))}"></span><h3 dir="auto">${escapeHtml(g.title || tr("Untitled goal"))}</h3></div>
      <div class="progress-track" role="progressbar" aria-label="${escapeHtml(tr('Goal progress'))}" aria-valuemin="0" aria-valuemax="100" ${progress===null ? `aria-valuetext="${escapeHtml(tr('Unavailable'))}"` : `aria-valuenow="${progress}"`}><div class="progress-fill" style="width:${progress ?? 0}%"></div></div>
      <div class="footer-row">
        <span class="deadline ${status === 'completed' ? '' : deadlineClass(g)}">${escapeHtml(when)}</span>
        <strong class="goal-card-pct">${progress === null ? '—' : escapeHtml(pctText(progress))}</strong>
      </div>
    </article>
  `;
}

function render() {
  renderCategoryFilter();
  renderStats();
  renderGoals();
}

// ── Wizard ───────────────────────────────────────────────────────────────────
function openWizard(editGoalId = null) {
  const draftKey = editGoalId || "new";
  const savedDraft = state.wizardDrafts[draftKey];
  state.wizard = {
    step: savedDraft?.step ?? 0,
    draftId: editGoalId,
    draftTasks: savedDraft?.tasks?.map((task) => ({ ...task })) || [],
    measures: savedDraft?.measures?.map(measure => ({...measure})) || (savedDraft ? goalMeasures({metric: savedDraft.fields?.gMetric, target: savedDraft.fields?.gTarget === '' ? null : savedDraft.fields?.gTarget, unit: savedDraft.fields?.gUnit}) : []),
    editGoalId,
    draftKey,
  };

  const form = $("wizardForm");
  form.reset();
  $('gHabit').replaceChildren();
  const placeholder=new Option(tr(habitContext ? 'Choose a habit' : 'Habits unavailable — refresh to retry'), ''); $('gHabit').add(placeholder);
  for(const h of habitContext?.habits || []) $('gHabit').add(new Option(h.name,String(h.id)));
  const linked=state.goals.find(g=>g.id===editGoalId)?.habitProgress;
  if(linked && ![...$('gHabit').options].some(o=>o.value===String(linked.habitId))) $('gHabit').add(new Option(tr('{name} (archived)', { name: linked.habitName || tr('Habit') }),String(linked.habitId)));
  $("goalId").value = editGoalId || "";
  $("wizardEyebrow").textContent = tr(editGoalId ? "Edit Goal" : "New Goal");
  $("wizardTitle").textContent = tr(editGoalId ? "Refine this SMART goal" : "Define a SMART goal");

  if (savedDraft) {
    for (const field of WIZARD_FIELDS) {
      if (Object.hasOwn(savedDraft.fields || {}, field)) $(field).value = savedDraft.fields[field];
    }
  } else if (editGoalId) {
    const g = state.goals.find((x) => x.id === editGoalId);
    if (g) {
      $('gProgressSource').value=LifeGoalProgress.source(g);
      $('gHabit').value=g.habitProgress?.habitId||'';
      $('gHabitTarget').value=g.habitProgress?.targetDays||24;
      $("gTitle").value = g.title || "";
      $("gSpecific").value = g.specific || "";
      $("gCategory").value = g.category || "";
      state.wizard.measures = goalMeasures(g).map(measure => ({...measure}));
      $("gRelevant").value = g.relevant || "";
      $("gPriority").value = g.priority || "medium";
      $("gDeadline").value = g.deadline || "";
      $("gStart").value = g.startDate || "";
      state.wizard.draftTasks = g.tasks.map((t) => ({ ...t }));
    }
  } else {
    // sensible default start date
    $("gStart").value = todayISO();
  }

  if (!state.wizard.measures.length) state.wizard.measures.push({id: uid(), metric: '', target: null, unit: '', current: null});
  renderWizardMeasures();
  updateProgressFields();
  renderCategoryDatalist();
  renderWizardTasks();
  clearWizardError();
  showWizardStep(state.wizard.step);
  $("wizardModal").showModal();
  setTimeout(() => $("gTitle").focus(), 60);
}

function persistWizardDraft() {
  if (!state.wizard.draftKey) return;
  state.wizardDrafts[state.wizard.draftKey] = {
    step: state.wizard.step,
    fields: Object.fromEntries(WIZARD_FIELDS.map((field) => [field, $(field).value])),
    tasks: state.wizard.draftTasks.map((task) => ({ ...task })),
    measures: readWizardMeasures(),
  };
  clearTimeout(wizardDraftSaveTimer);
  wizardDraftSaveTimer = setTimeout(() => {
    wizardDraftSaveTimer = null;
    persist(DRAFTS_KEY, JSON.stringify(state.wizardDrafts));
  }, 250);
  markDraft();
}

function closeWizard({ preserve = true } = {}) {
  if (preserve) {
    persistWizardDraft();
    clearTimeout(wizardDraftSaveTimer);
    wizardDraftSaveTimer = null;
    persist(DRAFTS_KEY, JSON.stringify(state.wizardDrafts));
  }
  $("wizardModal").close();
}

function renderCategoryDatalist() {
  const list = $("categoryList");
  if (window.lifeOsVue) {
    const { h } = window.lifeOsVue;
    vueGoalOutlet(list, uniqueCategories().map(c => h('option', { key: c, value: c })));
    return;
  }
  list.innerHTML = uniqueCategories()
    .map((c) => `<option value="${escapeHtml(c)}">`)
    .join("");
}

function enableTaskDrag(list, tasks, onReorder) {
  let from = null;
  const clearDropMarks = () => {
    list.querySelectorAll(".drop-before, .drop-after").forEach((row) => {
      row.classList.remove("drop-before", "drop-after");
    });
  };
  list.querySelectorAll("[data-drag-index]").forEach((handle) => {
    handle.addEventListener("dragstart", (event) => {
      from = Number(handle.dataset.dragIndex);
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", String(from));
    });
    handle.addEventListener("dragend", () => {
      from = null;
      clearDropMarks();
    });
  });
  list.querySelectorAll("[data-task-index]").forEach((row) => {
    row.addEventListener("dragover", (event) => {
      if (from === null) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      clearDropMarks();
      const before = event.clientY < row.getBoundingClientRect().top + row.offsetHeight / 2;
      row.classList.add(before ? "drop-before" : "drop-after");
    });
    row.addEventListener("drop", (event) => {
      if (from === null) return;
      event.preventDefault();
      const target = Number(row.dataset.taskIndex);
      const before = event.clientY < row.getBoundingClientRect().top + row.offsetHeight / 2;
      let to = target + (before ? 0 : 1);
      if (from < to) to--;
      clearDropMarks();
      if (from !== to) {
        tasks.splice(to, 0, tasks.splice(from, 1)[0]);
        onReorder();
      }
      from = null;
    });
  });
}

function vueTaskDrag(list, tasks, onReorder) {
  let from = null;
  const clear = () => list.querySelectorAll('.drop-before, .drop-after')
    .forEach(row => row.classList.remove('drop-before', 'drop-after'));
  const before = (event, row) => event.clientY < row.getBoundingClientRect().top + row.offsetHeight / 2;
  return {
    handle: index => ({
      onDragstart: event => {
        if (!event.dataTransfer) return;
        from = index; event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(index));
      },
      onDragend: () => { from = null; clear(); },
    }),
    row: index => ({
      onDragover: event => {
        if (from === null || !event.dataTransfer) return;
        event.preventDefault(); event.dataTransfer.dropEffect = 'move'; clear();
        event.currentTarget.classList.add(before(event, event.currentTarget) ? 'drop-before' : 'drop-after');
      },
      onDrop: event => {
        if (from === null) return;
        event.preventDefault();
        const start = from; from = null;
        let to = index + (before(event, event.currentTarget) ? 0 : 1);
        if (start < to) to--;
        clear();
        if (start !== to) { tasks.splice(to, 0, tasks.splice(start, 1)[0]); onReorder(); }
      },
    }),
  };
}

function vueTaskHandle(h, index, drag) {
  return h('button', {
    type: 'button', class: 'task-drag', draggable: 'true', 'data-drag-index': index,
    'aria-label': tr('Drag checklist item {number} to reorder', { number: num(index + 1) }),
    title: tr('Drag to reorder'), ...drag.handle(index),
  }, '⠿');
}

function vueWizardTasks(ul) {
  const { h } = window.lifeOsVue;
  const tasks = state.wizard.draftTasks;
  const update = () => { renderWizardTasks(); persistWizardDraft(); };
  const drag = vueTaskDrag(ul, tasks, update);
  const control = (action, index, text, label, disabled = false) => h('button', {
    type: 'button', 'data-action': action, 'data-i': index, 'aria-label': tr(label), disabled,
    onClick: () => {
      if (action === 'remove') tasks.splice(index, 1);
      else {
        const to = index + (action === 'up' ? -1 : 1);
        if (to < 0 || to >= tasks.length) return;
        [tasks[index], tasks[to]] = [tasks[to], tasks[index]];
      }
      update();
    },
  }, text);
  const empty = $('gProgressSource').value === 'checklist' && !tasks.length;
  vueGoalOutlet(ul, empty
    ? [h('li', { style: { color: 'var(--text-tertiary)', fontSize: '13px', justifyContent: 'center' } }, tr('No tasks yet. Add at least one to make this goal actionable.'))]
    : tasks.map((task, index) => h('li', { key: task.id, 'data-task-index': index, ...drag.row(index) }, [
        vueTaskHandle(h, index, drag),
        h('input', {
          class: 'input task-edit-input', 'data-i': index, 'aria-label': tr('Checklist item {number}', {number: num(index + 1)}),
          maxlength: 150, value: task.title,
          onInput: event => { task.title = event.currentTarget.value; persistWizardDraft(); },
        }),
        h('span', { class: 'task-order-actions' }, [
          control('up', index, '↑', 'Move item up', index === 0),
          control('down', index, '↓', 'Move item down', index === tasks.length - 1),
          control('remove', index, '×', 'Remove item'),
        ]),
      ])));
}

function renderWizardTasks() {
  const ul = $("taskPreview");
  if (window.lifeOsVue) { vueWizardTasks(ul); return; }
  if ($('gProgressSource').value==='checklist' && !state.wizard.draftTasks.length) {
    ul.innerHTML = `<li style="color:var(--text-tertiary);font-size:13px;justify-content:center;">${escapeHtml(tr("No tasks yet. Add at least one to make this goal actionable."))}</li>`;
    return;
  }
  ul.innerHTML = state.wizard.draftTasks
    .map(
      (t, i) => `
      <li data-task-index="${i}">
        <button type="button" class="task-drag" draggable="true" data-drag-index="${i}" aria-label="${escapeHtml(tr("Drag checklist item {number} to reorder", { number: num(i + 1) }))}" title="${escapeHtml(tr("Drag to reorder"))}">⠿</button>
        <input class="input task-edit-input" data-i="${i}" aria-label="${escapeHtml(tr("Checklist item {number}", { number: num(i + 1) }))}" maxlength="150" value="${escapeHtml(t.title)}">
        <span class="task-order-actions">
          <button type="button" data-action="up" data-i="${i}" aria-label="${escapeHtml(tr("Move item up"))}" ${i === 0 ? "disabled" : ""}>↑</button>
          <button type="button" data-action="down" data-i="${i}" aria-label="${escapeHtml(tr("Move item down"))}" ${i === state.wizard.draftTasks.length - 1 ? "disabled" : ""}>↓</button>
          <button type="button" data-action="remove" data-i="${i}" aria-label="${escapeHtml(tr("Remove item"))}">×</button>
        </span>
      </li>
    `
    )
    .join("");
  ul.querySelectorAll(".task-edit-input").forEach((input) => {
    input.addEventListener("input", () => {
      state.wizard.draftTasks[Number(input.dataset.i)].title = input.value;
      persistWizardDraft();
    });
  });
  ul.querySelectorAll("[data-action]").forEach((b) => {
    b.addEventListener("click", () => {
      const i = Number(b.dataset.i);
      const action = b.dataset.action;
      if (action === "remove") state.wizard.draftTasks.splice(i, 1);
      else {
        const destination = action === "up" ? i - 1 : i + 1;
        [state.wizard.draftTasks[i], state.wizard.draftTasks[destination]] =
          [state.wizard.draftTasks[destination], state.wizard.draftTasks[i]];
      }
      renderWizardTasks();
      persistWizardDraft();
    });
  });
  enableTaskDrag(ul, state.wizard.draftTasks, () => {
    renderWizardTasks();
    persistWizardDraft();
  });
}

function addWizardTask() {
  const input = $("taskTitle");
  const title = input.value.trim();
  if (!title) return;
  state.wizard.draftTasks.push({ id: uid(), title, done: false });
  input.value = "";
  clearWizardError();
  renderWizardTasks();
  persistWizardDraft();
  input.focus();
}

function showWizardStep(step) {
  const previousStep = state.wizard.step;
  state.wizard.step = step;
  $$(".wizard-panel").forEach((p) => {
    p.hidden = p.dataset.panel !== SMART_STEPS[step];
    p.classList.toggle("step-forward", step >= previousStep && !p.hidden);
    p.classList.toggle("step-back", step < previousStep && !p.hidden);
  });
  $$(".wizard-steps li").forEach((li, index) => {
    li.classList.toggle("is-complete", index < step);
    if (li.dataset.step === SMART_STEPS[step]) {
      li.setAttribute("aria-current", "step");
    } else {
      li.removeAttribute("aria-current");
    }
  });
  $("wizardProgress").textContent = tr("Step {current} of {total} · {name}", { current: num(step + 1), total: num(SMART_STEPS.length), name: tr(STEP_LABELS[SMART_STEPS[step]]) });
  $("prevStepBtn").hidden = step === 0;
  const isLast = step === SMART_STEPS.length - 1;
  $("nextStepBtn").hidden = isLast;
  $("wizardSubmit").hidden = !isLast;
  clearWizardError();
  persistWizardDraft();
}

function setWizardError(message) {
  const el = $("wizardError");
  el.textContent = message;
  el.hidden = false;
}

function clearWizardError() {
  const el = $("wizardError");
  if (!el) return;
  el.textContent = "";
  el.hidden = true;
}

function wizardStepValid(step) {
  if (step === 0) return $("gTitle").value.trim().length > 0;
  if (step === 1 && $('gProgressSource').value==='habit') return !!$('gHabit').value && $('gHabitTarget').checkValidity() && Number($('gHabitTarget').value)>0;
  if (step === 1 && $('gProgressSource').value==='measure' && !readWizardMeasures().some(m=>Number(m.target)>0)) return false;
  if (step === 1) return [...$('wizardMeasures').querySelectorAll('input')].every(input => input.checkValidity()) && readWizardMeasures().every(measure => measure.metric || (measure.target == null && measure.current == null && !measure.unit));
  if (step === 2) return $('gProgressSource').value!=='checklist' || state.wizard.draftTasks.length > 0;
  return true;
}

function nextStep() {
  if (!wizardStepValid(state.wizard.step)) {
    if (state.wizard.step === 0) setWizardError(tr("Give your goal a title before continuing."));
    else if (state.wizard.step === 1) setWizardError(tr("Choose a habit and whole-day target, or name each measure and use valid numbers."));
    else if (state.wizard.step === 2) setWizardError(tr("Add at least one task before continuing."));
    return;
  }
  showWizardStep(Math.min(state.wizard.step + 1, SMART_STEPS.length - 1));
}

function prevStep() {
  showWizardStep(Math.max(state.wizard.step - 1, 0));
}

function handleWizardSubmit(e) {
  e.preventDefault();
  // Final validation
  if (!$("gTitle").value.trim()) {
    showWizardStep(0);
    setWizardError(tr("Give your goal a title before saving."));
    $("gTitle").focus();
    return;
  }
  if ($('gProgressSource').value==='checklist' && !state.wizard.draftTasks.length) {
    showWizardStep(2);
    setWizardError(tr("Add at least one task before saving."));
    return;
  }

  if($('gProgressSource').value==='habit' && (!$('gStart').value || !$('gDeadline').value || $('gStart').value>$('gDeadline').value || Number($('gHabitTarget').value)>(new Date($('gDeadline').value)-new Date($('gStart').value))/86400000+1)) {
    showWizardStep(4); setWizardError(tr('Choose a valid date window with enough days for your target.')); return;
  }
  const id = $("goalId").value || uid();
  if (!wizardStepValid(1)) {
    showWizardStep(1);
    setWizardError(tr('Choose a habit and whole-day target, or name each measure and use valid numbers.'));
    return;
  }
  const measures = readWizardMeasures().filter(measure => measure.metric);
  const existing = state.goals.find((g) => g.id === id);
  const data = {
    id,
    progressSource: $('gProgressSource').value,
    habitProgress: $('gProgressSource').value==='habit' ? {habitId:$('gHabit').value,habitName:$('gHabit').selectedOptions[0].textContent,targetDays:Number($('gHabitTarget').value)} : null,
    title: $("gTitle").value.trim(),
    specific: $("gSpecific").value.trim(),
    category: $("gCategory").value.trim(),
    measures,
    metric: measures[0]?.metric || '',
    target: measures[0]?.target ?? null,
    unit: measures[0]?.unit || '',
    relevant: $("gRelevant").value.trim(),
    priority: $("gPriority").value,
    deadline: $("gDeadline").value || null,
    startDate: $("gStart").value || null,
    notes: existing?.notes || "",
    status: existing?.status || "active",
    createdAt: existing?.createdAt || Date.now(),
    updatedAt: Date.now(),
    tasks: state.wizard.draftTasks.map((t) => ({ ...t })),
  };

  if (existing) {
    Object.assign(existing, data);
    showToast(tr("Goal updated"), "success");
  } else {
    state.goals.push(data);
    showToast(tr("Goal created"), "success");
  }
  save();
  LifeGoalProgress.load(state.goals,true).then(context=>{habitContext=context;render();}).catch(()=>{habitContext=null;render();});
  render();
  delete state.wizardDrafts[state.wizard.draftKey];
  clearTimeout(wizardDraftSaveTimer);
  wizardDraftSaveTimer = null;
  persist(DRAFTS_KEY, JSON.stringify(state.wizardDrafts));
  closeWizard({ preserve: false });

  // If we opened from detail, refresh detail panel
  if (state.detailId === id) openDetail(id);
}

// ── Detail modal ─────────────────────────────────────────────────────────────
function openDetail(id) {
  const goal = state.goals.find((g) => g.id === id);
  if (!goal) return;
  state.detailId = id;
  $("detailCategory").textContent = goal.category || tr("Uncategorized");
  $("detailTitle").textContent = goal.title;
  renderDetailMeta(goal);
  renderSmartSummary(goal);
  renderDetailMeasures(goal);
  renderDetailTasks(goal);
  renderDetailProgress(goal);
  $("goalNotes").value = goal.notes || "";
  $("detailModal").showModal();
}

function closeDetail() {
  $("detailModal").close();
  vueEditingGoalTask = null;
  state.detailId = null;
}

function renderDetailMeta(g) {
  const status = effectiveStatus(g);
  if (window.lifeOsVue) {
    const { h } = window.lifeOsVue;
    const count = goalMeasures(g).length;
    vueGoalOutlet($('detailMeta'), [
      h('span', [h('strong', status)]),
      h('span', [tr('Priority:'), ' ', h('strong', tr(g.priority || 'medium'))]),
      h('span', g.startDate ? tr('Started {date}', { date: formatDate(g.startDate) }) : ''),
      h('span', g.deadline ? tr('Due {date}', { date: formatDate(g.deadline) }) : tr('No deadline')),
      count > 0 && h('span', [h('strong', tr(count === 1 ? '{count} success measure' : '{count} success measures', {count: num(count)}))]),
    ]);
    return;
  }
  $("detailMeta").innerHTML = `
    <span><strong>${status}</strong></span>
    <span>${escapeHtml(tr("Priority:"))} <strong>${escapeHtml(tr(g.priority || "medium"))}</strong></span>
    <span>${g.startDate ? escapeHtml(tr("Started {date}", { date: formatDate(g.startDate) })) : ""}</span>
    <span>${escapeHtml(g.deadline ? tr("Due {date}", { date: formatDate(g.deadline) }) : tr("No deadline"))}</span>
    ${goalMeasures(g).length ? `<span><strong>${escapeHtml(tr(goalMeasures(g).length === 1 ? '{count} success measure' : '{count} success measures', { count: num(goalMeasures(g).length) }))}</strong></span>` : ''}
  `;
}

function renderSmartSummary(g) {
  const fields = [
    [tr("S · Specific"), g.specific || g.title, true],
    [tr("M · Measurable"), goalMeasures(g).map(measure => `${measure.metric}${measure.target != null ? ' ' + tr('(target {value})', { value: num(measure.target) + (measure.unit ? ' ' + measure.unit : '') }) : ''}`).join(' · ') || null, true],
    [tr("A · Achievable"), g.progressSource === "habit" ? (g.habitProgress?.habitName || tr("Daily habit")) : tr(g.tasks.length === 1 ? "{count} task planned" : "{count} tasks planned", { count: num(g.tasks.length) }), true],
    [tr("R · Relevant"), g.relevant, true],
    [tr("T · Time-bound"), g.deadline ? tr("Due {date}", { date: formatDate(g.deadline) }) : tr("No deadline"), true],
  ];
  if (window.lifeOsVue) {
    const { h } = window.lifeOsVue;
    vueGoalOutlet($('smartSummary'), fields.filter(([, value]) => value).flatMap(([label, value, full]) => [
      h('dt', { class: { full } }, label),
      h('dd', { class: { full }, 'data-i18n-skip': '' }, value),
    ]));
    return;
  }
  $("smartSummary").innerHTML = fields
    .filter(([, v]) => v)
    .map(([k, v, full]) => `<dt class="${full ? "full" : ""}">${k}</dt><dd class="${full ? "full" : ""}">${escapeHtml(v)}</dd>`)
    .join("");
}

function renderDetailProgress(g) {
  const pct = calcProgress(g);
  const done = g.tasks.filter((t) => t.done).length;
  $("progressLabel").textContent = pct === null ? "—" : pctText(pct);
  $("progressCount").textContent = progressCaption(g);
  $('bumpProgressBtn').hidden=progressResult(g).source!=='checklist';
  $('detailTaskSection').hidden=g.progressSource==='habit';
  const p=progressResult(g); $('habitMilestones').hidden=p.source!=='habit';
  if (window.lifeOsVue) {
    const { h } = window.lifeOsVue;
    const milestones = [...new Set([.25,.5,.75,1].map(n => Math.ceil(p.total * n)))];
    vueGoalOutlet($('habitMilestones'), p.source === 'habit' ? [
      h('a', { href: '/habittify/' }, tr('Open Habittify ↗')),
      h('div', milestones.map(n => {
        const reached = p.done !== null && p.done >= n;
        return h('span', { key: n, class: { reached } }, (reached ? '✓ ' : '') + tr('{count} days', {count: num(n)}));
      })),
    ] : []);
  } else $('habitMilestones').innerHTML=p.source==='habit' ? `<a href="/habittify/">${escapeHtml(tr("Open Habittify ↗"))}</a><div>${[...new Set([.25,.5,.75,1].map(n=>Math.ceil(p.total*n)))].map(n=>`<span class="${p.done!==null && p.done>=n?'reached':''}">${p.done!==null && p.done>=n?'✓ ':''}${escapeHtml(tr("{count} days", { count: num(n) }))}</span>`).join('')}</div>` : '';
  $("progressFill").style.width = (pct ?? 0) + "%";
}

let vueEditingGoalTask = null;

function vueDetailTasks(g, ul) {
  const { h } = window.lifeOsVue;
  const afterChange = (refresh = false) => {
    vueEditingGoalTask = null;
    save(); renderDetailTasks(g);
    if (refresh) { renderDetailProgress(g); render(); }
  };
  const drag = vueTaskDrag(ul, g.tasks, afterChange);
  if (!g.tasks.length) {
    vueGoalOutlet(ul, [h('li', { class: 'task-item', style: { justifyContent: 'center', color: 'var(--text-tertiary)' } }, tr('No tasks yet.'))]);
    return;
  }
  vueGoalOutlet(ul, g.tasks.map((task, index) => {
    const editing = vueEditingGoalTask?.goalId === g.id && vueEditingGoalTask?.taskId === task.id;
    const restoreButton = () => [...ul.querySelectorAll('.task-item')]
      .find(row => row.dataset.id === task.id)?.querySelector('.task-title-edit')?.focus();
    const startEditing = () => {
      vueEditingGoalTask = { goalId: g.id, taskId: task.id, value: task.title };
      renderDetailTasks(g);
      const input = ul.querySelector('.task-item.editing .task-edit-input');
      input?.focus(); input?.select();
    };
    const finish = commit => {
      const input = ul.querySelector('.task-item.editing .task-edit-input');
      const value = input?.value.trim();
      if (commit && !value) {
        input?.setCustomValidity(tr('Enter a task title.')); input?.reportValidity(); input?.focus();
        return;
      }
      const changed = commit && value !== task.title;
      if (changed) { task.title = value; save(); render(); }
      vueEditingGoalTask = null;
      renderDetailTasks(g); restoreButton();
    };
    const move = direction => {
      const to = index + direction;
      if (to < 0 || to >= g.tasks.length) return;
      [g.tasks[index], g.tasks[to]] = [g.tasks[to], g.tasks[index]];
      afterChange();
    };
    const item = num(index + 1);
    const moveButton = (direction, text, label) => h('button', {
      type: 'button', 'data-move': direction, 'aria-label': tr(label, {number: item}),
      disabled: direction < 0 ? index === 0 : index === g.tasks.length - 1,
      onClick: () => move(direction),
    }, text);
    return h('li', {
      key: task.id, class: ['task-item', { done: task.done, editing }], 'data-id': task.id, 'data-task-index': index, ...drag.row(index),
    }, [
      vueTaskHandle(h, index, drag),
      h('input', {
        type: 'checkbox', checked: task.done, 'aria-label': tr('Mark complete'),
        onChange: event => { task.done = event.currentTarget.checked; afterChange(true); },
      }),
      h('span', { class: 'task-title' }, editing ? [
        h('input', {
          class: 'input task-edit-input', value: vueEditingGoalTask.value, maxlength: 150, 'aria-label': tr('Task title'),
          onInput: event => {
            event.currentTarget.setCustomValidity(''); vueEditingGoalTask.value = event.currentTarget.value;
          },
          onKeydown: event => {
            if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
            event.preventDefault(); event.stopPropagation(); finish(event.key === 'Enter');
          },
        }),
        h('span', { class: 'task-edit-actions' }, [
          h('button', { type: 'button', onClick: () => finish(true) }, tr('Save')),
          h('button', { type: 'button', onClick: () => finish(false) }, tr('Cancel')),
        ]),
      ] : [
        h('button', { type: 'button', class: 'task-title-edit', 'aria-label': tr('Edit checklist item {number}', {number: item}),
          'data-i18n-skip': '', onClick: startEditing }, task.title),
      ]),
      h('span', { class: 'task-order-actions' }, [
        moveButton(-1, '↑', 'Move checklist item {number} up'), moveButton(1, '↓', 'Move checklist item {number} down'),
      ]),
      h('button', {
        type: 'button', class: 'task-remove', 'aria-label': tr('Remove'),
        onClick: () => { g.tasks = g.tasks.filter(item => item.id !== task.id); afterChange(true); },
      }, '×'),
    ]);
  }));
}

function renderDetailTasks(g) {
  const ul = $("tasksList");
  if (window.lifeOsVue) { vueDetailTasks(g, ul); return; }
  if (!g.tasks.length) {
    ul.innerHTML = `<li class="task-item" style="justify-content:center;color:var(--text-tertiary);">${escapeHtml(tr("No tasks yet."))}</li>`;
    return;
  }
  ul.innerHTML = g.tasks
    .map(
      (t, i) => `
      <li class="task-item ${t.done ? "done" : ""}" data-id="${escapeHtml(t.id)}" data-task-index="${i}">
        <button type="button" class="task-drag" draggable="true" data-drag-index="${i}" aria-label="${escapeHtml(tr("Drag checklist item {number} to reorder", { number: num(i + 1) }))}" title="${escapeHtml(tr("Drag to reorder"))}">⠿</button>
        <input type="checkbox" ${t.done ? "checked" : ""} aria-label="${escapeHtml(tr("Mark complete"))}">
        <span class="task-title"><button type="button" class="task-title-edit" aria-label="${escapeHtml(tr("Edit checklist item {number}", { number: num(i + 1) }))}">${escapeHtml(t.title)}</button></span>
        <span class="task-order-actions">
          <button type="button" data-move="-1" aria-label="${escapeHtml(tr("Move checklist item {number} up", { number: num(i + 1) }))}" ${i === 0 ? "disabled" : ""}>↑</button>
          <button type="button" data-move="1" aria-label="${escapeHtml(tr("Move checklist item {number} down", { number: num(i + 1) }))}" ${i === g.tasks.length - 1 ? "disabled" : ""}>↓</button>
        </span>
        <button type="button" class="task-remove" aria-label="${escapeHtml(tr("Remove"))}">×</button>
      </li>
    `
    )
    .join("");

  ul.querySelectorAll(".task-item").forEach((li) => {
    const taskId = li.dataset.id;
    li.querySelector(".task-title-edit").addEventListener("click", () => editDetailTask(g, taskId, li));
    li.querySelector("input").addEventListener("change", (e) => {
      const task = g.tasks.find((t) => t.id === taskId);
      if (task) {
        task.done = e.target.checked;
        save();
        renderDetailTasks(g);
        renderDetailProgress(g);
        render();
      }
    });
    li.querySelector(".task-remove").addEventListener("click", () => {
      g.tasks = g.tasks.filter((t) => t.id !== taskId);
      save();
      renderDetailTasks(g);
      renderDetailProgress(g);
      render();
    });
    li.querySelectorAll("[data-move]").forEach((button) => {
      button.addEventListener("click", () => {
        const from = Number(li.dataset.taskIndex);
        const to = from + Number(button.dataset.move);
        if (to < 0 || to >= g.tasks.length) return;
        [g.tasks[from], g.tasks[to]] = [g.tasks[to], g.tasks[from]];
        save();
        renderDetailTasks(g);
      });
    });
  });
  enableTaskDrag(ul, g.tasks, () => {
    save();
    renderDetailTasks(g);
  });
}

function editDetailTask(g, taskId, row) {
  const task = g.tasks.find((item) => item.id === taskId);
  if (!task) return;
  const title = row.querySelector(".task-title");
  const input = document.createElement("input");
  input.className = "input task-edit-input";
  input.value = task.title;
  input.maxLength = 150;
  input.setAttribute("aria-label", tr("Task title"));
  const actions = document.createElement("span");
  actions.className = "task-edit-actions";
  const saveButton = document.createElement("button");
  saveButton.type = "button";
  saveButton.textContent = tr("Save");
  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.textContent = tr("Cancel");
  actions.append(saveButton, cancelButton);
  title.replaceChildren(input, actions);
  row.classList.add("editing");
  const finish = (commit) => {
    if (!row.isConnected) return;
    const value = input.value.trim();
    if (commit && !value) {
      input.setCustomValidity(tr("Enter a task title."));
      input.reportValidity();
      input.focus();
      return;
    }
    if (commit && task.title !== value) {
      task.title = value;
      save();
      render();
    }
    renderDetailTasks(g);
    $("tasksList").querySelectorAll(".task-item").forEach((item) => {
      if (item.dataset.id === taskId) item.querySelector(".task-title-edit")?.focus();
    });
  };
  input.addEventListener("input", () => input.setCustomValidity(""));
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      finish(event.key === "Enter");
    }
  });
  saveButton.addEventListener("click", () => finish(true));
  cancelButton.addEventListener("click", () => finish(false));
  input.focus();
  input.select();
}

function bumpProgress() {
  const g = state.goals.find((x) => x.id === state.detailId);
  if (!g) return;
  const open = g.tasks.filter((t) => !t.done);
  if (!open.length) {
    showToast(tr("All tasks complete — nice."), "success");
    return;
  }
  // Find longest open task, or first
  const next = open[0];
  if (confirm(tr('Mark "{title}" complete?', { title: next.title }))) {
    next.done = true;
    save();
    renderDetailTasks(g);
    renderDetailProgress(g);
    render();
    showToast(tr("Task complete"), "success");
  }
}

function handleAddTask(e) {
  e.preventDefault();
  const g = state.goals.find((x) => x.id === state.detailId);
  if (!g) return;
  const title = $("newTaskInput").value.trim();
  if (!title) return;
  g.tasks.push({ id: uid(), title, done: false });
  save();
  $("newTaskInput").value = "";
  renderDetailTasks(g);
  renderDetailProgress(g);
  render();
  showToast(tr("Task added"), "success");
}

function handleGoalNotesInput() {
  const g = state.goals.find((x) => x.id === state.detailId);
  if (!g) return;
  g.notes = $("goalNotes").value;
  save();
}

function editCurrentGoal() {
  if (!state.detailId) return;
  const goalId = state.detailId;
  closeDetail();
  openWizard(goalId);
}

function deleteCurrentGoal() {
  if (!state.detailId) return;
  const g = state.goals.find((x) => x.id === state.detailId);
  if (!g) return;
  if (!confirm(tr('Delete "{title}" and all its tasks?', { title: g.title }))) return;
  state.goals = state.goals.filter((x) => x.id !== state.detailId);
  save();
  closeDetail();
  render();
  showToast(tr("Goal deleted"), "success");
}

// ── Toast ────────────────────────────────────────────────────────────────────
function showToast(message, type = "info") {
  const toast = $("toast");
  toast.textContent = message;
  toast.className = `toast ${type}`;
  void toast.offsetWidth;
  toast.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove("show"), 2400);
}

// ── Event wiring ─────────────────────────────────────────────────────────────
function setupEventListeners() {
  if (!native) applyTheme();
  $("gProgressSource").addEventListener("change", updateProgressFields);

  $("newGoalBtn").addEventListener("click", () => openWizard());
  $('addMeasureBtn').addEventListener('click', () => {
    state.wizard.measures = readWizardMeasures();
    state.wizard.measures.push({id: uid(), metric: '', target: null, unit: '', current: null});
    renderWizardMeasures(); persistWizardDraft();
    $('wizardMeasures').lastElementChild.querySelector('input').focus();
  });

  $("closeWizard").addEventListener("click", closeWizard);
  $("wizardForm").addEventListener("submit", handleWizardSubmit);
  $("wizardForm").addEventListener("input", persistWizardDraft);
  $("wizardForm").addEventListener("change", persistWizardDraft);
  $("wizardForm").addEventListener("click", (e) => {
    if (e.target === $("wizardForm")) closeWizard();
  });
  $("wizardModal").addEventListener("click", (e) => {
    if (e.target === $("wizardModal")) closeWizard();
  });
  $("wizardModal").addEventListener("cancel", (e) => {
    e.preventDefault();
    closeWizard();
  });

  $("prevStepBtn").addEventListener("click", prevStep);
  $("nextStepBtn").addEventListener("click", nextStep);
  $("addTaskBtn").addEventListener("click", addWizardTask);
  $("taskTitle").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addWizardTask();
    }
  });
  $("gTitle").addEventListener("input", clearWizardError);

  // Allow Enter to advance in single-input panels
  $("wizardForm").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.tagName !== "TEXTAREA" && e.target.id !== "taskTitle") {
      const submit = $("wizardSubmit");
      if (!submit.hidden) {
        e.preventDefault();
        handleWizardSubmit(e);
      } else {
        e.preventDefault();
        nextStep();
      }
    }
  });

  $("categoryFilter").addEventListener("change", (e) => {
    state.filters.category = e.target.value;
    renderGoals();
  });
  $("statusFilter").addEventListener("change", (e) => {
    state.filters.status = e.target.value;
    renderGoals();
  });

  // Detail modal
  $("closeDetail").addEventListener("click", closeDetail);
  $("detailModal").addEventListener("click", (e) => {
    if (e.target === $("detailModal")) closeDetail();
  });
  $("bumpProgressBtn").addEventListener("click", bumpProgress);
  $("editGoalBtn").addEventListener("click", editCurrentGoal);
  $("deleteGoalBtn").addEventListener("click", deleteCurrentGoal);
  $("addTaskForm").addEventListener("submit", handleAddTask);
  $("goalNotes").addEventListener("input", handleGoalNotesInput);

  // Escape closes dialogs
  listen(doc, "keydown", (e) => {
    if (active() && e.key === "Escape") {
      if ($("wizardModal")?.open) closeWizard();
      else if ($("detailModal")?.open) closeDetail();
    }
  });
}

await window.appStorageReady;
if (signal?.aborted) return;
if (native) { entry(KEY); entry(DRAFTS_KEY); }
load();
try { habitContext=await LifeGoalProgress.load(state.goals,true); } catch (e) {
  if (!signal?.aborted) showToast(tr(e.message), 'error');
}
if (signal?.aborted) return;
setupEventListeners();
let refreshRunning = false;
let requested = native ? goalId : new URLSearchParams(location.search).get('goal');
function openRequested(id, close = false) {
  requested = id;
  if (!active()) return;
  if (!id) { if (close && $("detailModal").open) closeDetail(); return; }
  const linked = state.goals.find(goal => String(goal.id) === id);
  if (linked && (!$("detailModal").open || linked.id !== state.detailId)) openDetail(linked.id);
}
async function refreshHabitProgress() {
  if (!active() || stale || refreshRunning || $("wizardModal").open || suspended.length || doc.activeElement === $("goalNotes") || doc.activeElement?.closest?.(".editing")) return;
  refreshRunning = true;
  try {
    await appStorage.sync();
    if (lifecycle.signal.aborted || !active() || $("wizardModal").open || doc.activeElement === $("goalNotes") || doc.activeElement?.closest?.(".editing")) return;
    load();
    habitContext=await LifeGoalProgress.load(state.goals,true);
  } catch (e) {
    if (lifecycle.signal.aborted || !active()) return;
    habitContext=null; showToast(tr(e.message),'error');
  } finally { refreshRunning = false; }
  if (lifecycle.signal.aborted || !active()) return;
  render();
  const g=state.goals.find(g=>g.id===state.detailId);
  if(g) {renderDetailProgress(g);renderDetailMeta(g);}
}
if (!native) listen(window,'message',e=>{if(e.origin===location.origin && e.source===parent && e.data?.type==='goals-refresh')refreshHabitProgress();});
listen(window,'focus',refreshHabitProgress);
listen(doc,'visibilitychange',()=>{if(!doc.hidden)refreshHabitProgress();});
const interval = setInterval(()=>{if(!doc.hidden)refreshHabitProgress();},60000);
render();
openRequested(requested);
return {
  openGoal: openRequested,
  activate() {
    for (const id of suspended) $(id).showModal();
    suspended = [];
    markDraft();
    openRequested(requested);
    void refreshHabitProgress();
  },
  deactivate() {
    suspended = ['detailModal','wizardModal'].filter(id => $(id).open);
    markDraft();
    for(const id of suspended.slice().reverse()) $(id).close();
  },
  dispose() {
    lifecycle.abort();
    if (native) root.removeAttribute('data-lifeos-draft');
    clearInterval(interval);
    clearTimeout(wizardDraftSaveTimer);
    clearTimeout(showToast._t);
    for (const id of ['wizardModal','detailModal']) if ($(id).open) $(id).close();
    if (window.lifeOsVue) for (const el of root.querySelectorAll('*')) if (vueOwnedOutlets.has(el)) window.lifeOsVue.render(null,el);
  },
};

}
