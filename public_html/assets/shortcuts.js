// Keyboard shortcuts shared by the shell (which runs them) and Settings (which edits
// them). Load after storage.js and i18n.js. Only changes from the defaults are saved,
// so new shortcuts reach everyone and "Reset" simply deletes an entry.
//
// A binding is one or two space-separated keys: "Enter", "Shift+Enter", "g f".
// "g f" is a sequence: press g, then f. Modifiers come in the order Ctrl+Alt+Meta+Shift.
(() => {
  const KEY = 'edi_shortcuts_v1';
  const t = (text, vars) => (window.lifeOsI18n ? window.lifeOsI18n.t(text, vars) : text);
  const MODIFIERS = ['Ctrl', 'Alt', 'Meta', 'Shift'];

  // Tab ids match the iframe ids and URL hashes in index.html.
  const tabs = () => [
    ['dashboard', t('Overview'), 'o'], ['growth', t('Growth'), 'r'], ['goals', t('Goals'), 'g'],
    ['habittify', t('Habittify'), 'h'], ['focus', t('Focus'), 'f'], ['finance', t('Finance'), 'm'],
    ['todo', t('Todo'), 't'], ['kanban', t('Kanban'), 'k'], ['calendar', t('Calendar'), 'c'],
    ['notes', t('Notes'), 'n'], ['notepad', t('Notepad'), 'p'], ['settings', t('Settings'), 's'],
  ];

  // `target` actions press a control inside the tab's page: click it, or focus a field.
  // The first visible match wins. Everything else is run by the shell (os.js).
  const click = selector => ({ selector, mode: 'click' });
  const focus = selector => ({ selector, mode: 'focus' });

  function actions() {
    const list = [];
    const goTo = t('Go to');
    for (const [id, name, key] of tabs()) list.push({ id: `go.${id}`, scope: 'global', group: goTo, label: name, keys: `g ${key}` });
    list.push(
      { id: 'app.shortcuts', scope: 'global', group: t('Anywhere'), label: t('Show keyboard shortcuts'), keys: '?' },
      { id: 'app.theme', scope: 'global', group: t('Anywhere'), label: t('Switch between dark and light'), keys: 'Shift+t' },
      // `typing` shortcuts also work inside text fields and dialogs, so they use Ctrl.
      { id: 'app.search', scope: 'global', group: t('Anywhere'), label: t('Search in the current tab'), keys: 'Ctrl+k', typing: true },
      { id: 'app.save', scope: 'global', group: t('Anywhere'), label: t('Save now'), keys: 'Ctrl+s', typing: true },
      { id: 'app.submit', scope: 'global', group: t('Anywhere'), label: t('Submit the form you are typing in'), keys: 'Ctrl+Enter', typing: true },

      { id: 'timer.toggle', scope: 'focus', group: t('Focus timer'), label: t('Start or pause'), keys: 'Enter' },
      { id: 'timer.toggleAlt', scope: 'focus', group: t('Focus timer'), label: t('Start or pause (second key)'), keys: 'Space' },
      { id: 'timer.break', scope: 'focus', group: t('Focus timer'), label: t('Take a break now'), keys: 'Shift+Enter' },
      { id: 'timer.reset', scope: 'focus', group: t('Focus timer'), label: t('Reset this interval'), keys: 'r' },
      { id: 'timer.focus', scope: 'focus', group: t('Focus timer'), label: t('Switch to Pomodoro'), keys: 'p' },
      { id: 'timer.short', scope: 'focus', group: t('Focus timer'), label: t('Switch to short break'), keys: 's' },
      { id: 'timer.long', scope: 'focus', group: t('Focus timer'), label: t('Switch to long break'), keys: 'l' },
      { id: 'sound.toggle', scope: 'focus', group: t('Focus timer'), label: t('Play or pause the soundtrack'), keys: 'm' },
      { id: 'sound.next', scope: 'focus', group: t('Focus timer'), label: t('Next track'), keys: 'n' },

      { id: 'growth.new', scope: 'growth', group: t('Growth'), label: t('New plan'), keys: 'n', target: click('#addPlan') },
      { id: 'growth.review', scope: 'growth', group: t('Growth'), label: t('Start a review'), keys: 'r', target: click('#reviewBtn') },
      { id: 'goals.new', scope: 'goals', group: t('Goals'), label: t('New goal'), keys: 'n', target: click('#newGoalBtn') },
      { id: 'habit.new', scope: 'habittify', group: t('Habittify'), label: t('New habit'), keys: 'n', target: click('#gridAddHabit') },
      { id: 'habit.today', scope: 'habittify', group: t('Habittify'), label: t('Jump to today'), keys: 't', target: click('#todayBtn') },
      { id: 'habit.prev', scope: 'habittify', group: t('Habittify'), label: t('Previous month'), keys: '[', target: click('#prevMonth') },
      { id: 'habit.next', scope: 'habittify', group: t('Habittify'), label: t('Next month'), keys: ']', target: click('#nextMonth') },
      { id: 'todo.new', scope: 'todo', group: t('Todo'), label: t('New task'), keys: 'n', target: focus('#quickTitle') },
      { id: 'todo.search', scope: 'todo', group: t('Todo'), label: t('Search tasks'), keys: '/', target: focus('#searchInput') },
      { id: 'calendar.today', scope: 'calendar', group: t('Calendar'), label: t('Jump to today'), keys: 't', target: click('#todayBtn') },
      { id: 'calendar.prev', scope: 'calendar', group: t('Calendar'), label: t('Previous month'), keys: '[', target: click('#prevBtn') },
      { id: 'calendar.next', scope: 'calendar', group: t('Calendar'), label: t('Next month'), keys: ']', target: click('#nextBtn') },
      { id: 'calendar.search', scope: 'calendar', group: t('Calendar'), label: t('Search the calendar'), keys: '/', target: focus('#searchInput') },
      { id: 'notes.new', scope: 'notes', group: t('Notes'), label: t('New note'), keys: 'n', target: click('#newNoteBtn, #emptyNewNote') },
      { id: 'notepad.new', scope: 'notepad', group: t('Notepad'), label: t('New note'), keys: 'n', target: click('#newNoteBtn') },
      { id: 'notepad.search', scope: 'notepad', group: t('Notepad'), label: t('Search notes'), keys: '/', target: focus('#noteSearch') },
    );
    return list;
  }

  // "Shift+Enter" is written the same way whatever the keyboard layout, so match on the
  // physical key when the layout produces a non-Latin character (Persian, Arabic, …).
  const CODE_KEYS = { BracketLeft: '[', BracketRight: ']', Slash: '/', Minus: '-', Equal: '=', Comma: ',', Period: '.', Semicolon: ';', Quote: "'", Backquote: '`', Backslash: '\\' };
  function comboFromEvent(event) {
    const k = event.key;
    if (!k || ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'Dead', 'Process', 'Unidentified'].includes(k)) return null;
    let key = k === ' ' ? 'Space' : k.length === 1 ? k.toLowerCase() : k;
    const code = event.code || '';
    const fromCode = /^Key[A-Z]$/.test(code) ? code.slice(3).toLowerCase() : /^Digit\d$/.test(code) ? code.slice(5) : CODE_KEYS[code];
    if (key.length === 1 && fromCode && (key.charCodeAt(0) > 127 || event.altKey)) key = code === 'Slash' && event.shiftKey ? '?' : fromCode;
    // Symbols such as "?" already include Shift; only letters and named keys carry it.
    const shift = event.shiftKey && !(key.length === 1 && !/[a-z]/.test(key));
    const parts = [];
    if (event.ctrlKey) parts.push('Ctrl');
    if (event.altKey) parts.push('Alt');
    if (event.metaKey) parts.push('Meta');
    if (shift) parts.push('Shift');
    parts.push(key);
    return parts.join('+');
  }

  // Normalise stored text; returns '' for anything that is not a valid binding.
  function clean(value) {
    if (typeof value !== 'string') return '';
    const steps = value.trim().split(/\s+/).filter(Boolean);
    if (!steps.length || steps.length > 2) return '';
    for (const step of steps) {
      const parts = step.split('+');
      const key = parts.pop();
      if (!key || key.length > 12 || !parts.every(part => MODIFIERS.includes(part))) return '';
    }
    return steps.join(' ');
  }

  function load() {
    let saved = null;
    try { saved = JSON.parse(window.appStorage.getItem(KEY)); } catch { /* No saved shortcuts yet. */ }
    const out = {};
    const known = new Set(actions().map(action => action.id));
    const stored = saved && typeof saved === 'object' && saved.bindings && typeof saved.bindings === 'object' ? saved.bindings : {};
    for (const [id, keys] of Object.entries(stored)) if (known.has(id) && typeof keys === 'string' && (keys === '' || clean(keys))) out[id] = clean(keys);
    return out;
  }
  function save(overrides) {
    window.appStorage.setItem(KEY, JSON.stringify({ version: 1, bindings: overrides }));
    return window.appStorage.flush();
  }
  // Defaults with the saved changes applied. An empty `keys` means switched off.
  function resolve(overrides = load()) {
    return actions().map(action => ({
      ...action, defaultKeys: action.keys, custom: Object.prototype.hasOwnProperty.call(overrides, action.id),
      keys: Object.prototype.hasOwnProperty.call(overrides, action.id) ? overrides[action.id] : action.keys,
    }));
  }

  // Pick what a key press does. `pending` is the first key of a sequence already pressed.
  function decide(pending, combo, active) {
    if (pending) {
      const sequence = active.find(action => action.keys === `${pending} ${combo}`);
      if (sequence) return { type: 'run', action: sequence };
    }
    const single = active.find(action => action.keys === combo);
    if (single) return { type: 'run', action: single };
    if (active.some(action => action.keys.startsWith(`${combo} `))) return { type: 'pending', prefix: combo };
    return { type: 'none' };
  }

  const overlap = (a, b) => a.scope === b.scope || a.scope === 'global' || b.scope === 'global';
  const isDigit = keys => /^\d( |$)/.test(keys);
  // Why `keys` cannot be used for `action`, or '' if it can. `all` is the resolved list.
  function problem(action, keys, all) {
    if (!keys) return '';
    if (keys.split(' ').some(part => part === 'Escape')) return t('Escape is reserved for closing things.');
    // These also run while typing, so they need a modifier and cannot be a sequence.
    if (action.typing && (keys.includes(' ') || !/^(Ctrl|Alt|Meta)\+/.test(keys))) return t('This one works while you type, so it needs Ctrl, Alt or Meta and a single key.');
    if ((action.scope === 'focus' || action.scope === 'global') && isDigit(keys)) return t('Digits on the Focus tab set the timer length, so they cannot be shortcuts.');
    for (const other of all) {
      if (other.id === action.id || !other.keys || !overlap(action, other)) continue;
      const clash = other.keys === keys || other.keys.startsWith(`${keys} `) || keys.startsWith(`${other.keys} `);
      if (clash) return t('{keys} is already used for “{action}”.', { keys: displayText(other.keys), action: other.label });
    }
    return '';
  }

  const NAMES = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: 'Space', Escape: 'Esc' };
  // [['Shift','Enter']] or [['G'],['F']]: one inner list per key press.
  function display(keys) {
    return (keys || '').split(' ').filter(Boolean).map(press => press.split('+').map(part => NAMES[part] || (part.length === 1 ? part.toUpperCase() : part)));
  }
  const displayText = keys => display(keys).map(press => press.join('+')).join(' ');

  window.lifeOsShortcuts = { KEY, actions, tabs, comboFromEvent, clean, load, save, resolve, decide, problem, display, displayText };
})();
