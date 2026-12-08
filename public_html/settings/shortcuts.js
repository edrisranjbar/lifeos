// Settings → Keyboard shortcuts: list every shortcut, change or switch off any of them.
// The actions, defaults and conflict rules live in /assets/shortcuts.js; the shell runs them.
(() => {
  const $ = id => document.getElementById(id);
  const { t } = window.lifeOsI18n;
  const api = window.lifeOsShortcuts;
  const FOLLOW_UP_MS = 900;
  let overrides = {};
  let capture = null;
  let focusAfter = '';

  const say = (text, kind = '') => { $('shortcutsMessage').textContent = text; $('shortcutsMessage').className = `status ${kind}`; };
  const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };

  function keysNode(keys) {
    const box = el('span', 'shortcut-keys');
    if (!keys) { box.append(el('span', 'shortcut-none', t('Not set'))); return box; }
    api.display(keys).forEach((press, index) => {
      if (index) box.append(el('span', 'then', t('then')));
      press.forEach((part, position) => {
        if (position) box.append(el('span', 'plus', '+'));
        box.append(el('kbd', '', part));
      });
    });
    return box;
  }

  function render() {
    const all = api.resolve(overrides);
    const rows = [];
    let group = '';
    for (const action of all) {
      if (action.group !== group) { group = action.group; rows.push(el('h3', 'shortcut-group', group)); }
      const row = el('div', 'shortcut-row');
      row.dataset.action = action.id;
      const change = el('button', 'secondary', t('Change'));
      change.type = 'button';
      change.setAttribute('aria-label', t('Change shortcut for {action}', { action: action.label }));
      row.append(el('span', 'shortcut-label', action.label), keysNode(action.keys), change);
      if (capture?.action.id === action.id) {
        row.classList.add('capturing');
        row.querySelector('.shortcut-keys').replaceChildren(el('span', 'shortcut-capture', capture.first ? `${api.displayText(capture.first)} …` : t('Press the new keys. Backspace turns it off, Esc cancels.')));
        change.textContent = t('Cancel');
      }
      change.addEventListener('click', () => { if (capture?.action.id === action.id) stopCapture(); else startCapture(action); });
      if (action.custom) {
        const reset = el('button', 'secondary', t('Reset'));
        reset.type = 'button';
        reset.setAttribute('aria-label', t('Reset shortcut for {action}', { action: action.label }));
        reset.addEventListener('click', () => { focusAfter = action.id; const next = { ...overrides }; delete next[action.id]; persist(next, t('Shortcut saved.')); });
        row.append(reset);
      }
      rows.push(row);
    }
    $('shortcutList').replaceChildren(...rows);
    $('shortcutsReset').disabled = !Object.keys(overrides).length;
    // Rebuilding the list drops focus; put it back on the row being edited.
    if (focusAfter) { $('shortcutList').querySelector(`[data-action="${focusAfter}"] .secondary`)?.focus(); focusAfter = ''; }
  }

  async function persist(next, message) {
    const previous = overrides;
    overrides = next;
    render();
    try { await api.save(next); say(message, 'success'); }
    catch (error) { overrides = previous; render(); say(error.message || t('Unable to save the shortcut. Try again.'), 'error'); }
  }

  function startCapture(action) {
    stopCapture(false);
    capture = { action, first: '', timer: 0 };
    focusAfter = action.id;
    say('');
    addEventListener('keydown', onCaptureKey, true);
    document.addEventListener('pointerdown', onOutside, true);
    render();
  }
  function stopCapture(redraw = true) {
    if (!capture) return;
    clearTimeout(capture.timer);
    focusAfter = capture.action.id;
    removeEventListener('keydown', onCaptureKey, true);
    document.removeEventListener('pointerdown', onOutside, true);
    capture = null;
    if (redraw) render();
  }
  function onOutside(event) { if (capture && !event.target.closest('.shortcut-row.capturing')) stopCapture(); }

  function onCaptureKey(event) {
    // Tab keeps working so keyboard users are never trapped; it just ends the capture.
    if (event.key === 'Tab') { stopCapture(); return; }
    // Runs before the shell's shortcuts, which would otherwise act on this very key press.
    event.preventDefault(); event.stopImmediatePropagation();
    if (event.key === 'Escape') { stopCapture(); return; }
    const none = !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;
    if (!capture.first && none && (event.key === 'Backspace' || event.key === 'Delete')) { commit(''); return; }
    const combo = api.comboFromEvent(event);
    if (!combo || event.repeat) return;
    if (capture.first) { commit(`${capture.first} ${combo}`); return; }
    // The first key might begin a sequence such as "g f": wait a moment for a second one.
    capture.first = combo;
    capture.timer = setTimeout(() => commit(combo), FOLLOW_UP_MS);
    render();
  }

  function commit(typed) {
    const { action } = capture;
    stopCapture();
    const keys = api.clean(typed);
    const why = keys ? api.problem(action, keys, api.resolve(overrides)) : '';
    if (why) { say(why, 'error'); return; }
    const next = { ...overrides };
    if (keys === action.defaultKeys) delete next[action.id]; else next[action.id] = keys;
    focusAfter = action.id;
    persist(next, t(keys ? 'Shortcut saved.' : 'Shortcut turned off.'));
  }

  $('shortcutsReset').addEventListener('click', () => {
    if (confirm(t('Reset every shortcut to its default?'))) persist({}, t('Shortcuts reset to their defaults.'));
  });
  // Another tab or device changed them.
  addEventListener('app-storage-change', () => { if (!capture) { overrides = api.load(); render(); } });
  window.appStorageReady.catch(() => {}).then(() => { overrides = api.load(); render(); });
})();
