import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const script = fs.readFileSync(new URL('../public_html/assets/shortcuts.js', import.meta.url), 'utf8');
function load(saved = null) {
  const storage = new Map(saved === null ? [] : [['edi_shortcuts_v1', saved]]);
  const context = {
    appStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), flush: async () => {} },
    lifeOsI18n: { t: (text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (match, name) => vars[name] ?? match) : text) },
  };
  context.window = context;
  vm.runInNewContext(script, context);
  return { api: context.lifeOsShortcuts, storage };
}
// Objects built inside the vm have another prototype, so compare through JSON.
const plain = value => JSON.parse(JSON.stringify(value));
const { api } = load();

test('key presses become the same text the Settings page stores', () => {
  assert.equal(api.comboFromEvent({ key: 'Enter' }), 'Enter');
  assert.equal(api.comboFromEvent({ key: 'Enter', shiftKey: true }), 'Shift+Enter');
  assert.equal(api.comboFromEvent({ key: 'T', code: 'KeyT', shiftKey: true }), 'Shift+t');
  assert.equal(api.comboFromEvent({ key: 'g', code: 'KeyG' }), 'g');
  assert.equal(api.comboFromEvent({ key: ' ', code: 'Space' }), 'Space');
  assert.equal(api.comboFromEvent({ key: 'k', code: 'KeyK', ctrlKey: true }), 'Ctrl+k');
  // "?" already includes Shift, so it is not stored as Shift+?.
  assert.equal(api.comboFromEvent({ key: '?', code: 'Slash', shiftKey: true }), '?');
  // A Persian layout still reaches the physical key.
  assert.equal(api.comboFromEvent({ key: 'ا', code: 'KeyG' }), 'g');
  assert.equal(api.comboFromEvent({ key: '[', code: 'BracketLeft' }), '[');
  assert.equal(api.comboFromEvent({ key: 'Shift', shiftKey: true }), null);
});

test('stored bindings are cleaned and invalid ones dropped', () => {
  assert.equal(api.clean('  g   f '), 'g f');
  assert.equal(api.clean('Shift+Enter'), 'Shift+Enter');
  assert.equal(api.clean('a b c'), '');
  assert.equal(api.clean('Hyper+x'), '');
  assert.equal(api.clean(42), '');
  const { api: loaded } = load(JSON.stringify({ bindings: { 'timer.reset': 'x', 'nope.unknown': 'y', 'timer.long': '', 'timer.short': 'a b c' } }));
  assert.equal(JSON.stringify(loaded.load()), JSON.stringify({ 'timer.reset': 'x', 'timer.long': '' }));
  assert.equal(JSON.stringify(load('{not json').api.load()), '{}');
});

test('saved changes override defaults, an empty one switches the shortcut off', () => {
  const list = api.resolve({ 'timer.toggle': 'Space', 'timer.long': '' });
  const find = id => list.find(action => action.id === id);
  assert.equal(find('timer.toggle').keys, 'Space');
  assert.equal(find('timer.toggle').custom, true);
  assert.equal(find('timer.toggle').defaultKeys, 'Enter');
  assert.equal(find('timer.long').keys, '');
  assert.equal(find('timer.reset').keys, 'r');
  assert.equal(find('timer.reset').custom, false);
});

test('the Focus tab starts and pauses on Enter and takes a break on Shift+Enter', () => {
  const find = id => api.resolve({}).find(action => action.id === id);
  assert.equal(find('timer.toggle').keys, 'Enter');
  assert.equal(find('timer.break').keys, 'Shift+Enter');
});

test('sequences wait for the second key and plain keys run at once', () => {
  const active = api.resolve({}).filter(action => action.scope === 'global' || action.scope === 'focus');
  assert.equal(api.decide('', 'g', active).type, 'pending');
  assert.equal(api.decide('', 'g', active).prefix, 'g');
  const go = api.decide('g', 'f', active);
  assert.equal(go.type, 'run');
  assert.equal(go.action.id, 'go.focus');
  assert.equal(api.decide('', 'Enter', active).action.id, 'timer.toggle');
  assert.equal(api.decide('', 'Shift+Enter', active).action.id, 'timer.break');
  // A second key that completes nothing matches nothing.
  assert.equal(api.decide('g', 'z', active).type, 'none');
  assert.equal(api.decide('', 'q', active).type, 'none');
});

test('tab shortcuts only run on their tab', () => {
  const on = tab => api.resolve({}).filter(action => action.scope === 'global' || action.scope === tab);
  assert.equal(api.decide('', 'n', on('todo')).action.id, 'todo.new');
  assert.equal(api.decide('', 'n', on('notes')).action.id, 'notes.new');
  assert.equal(api.decide('', 'n', on('focus')).action.id, 'sound.next');
  assert.equal(api.decide('', 'n', on('dashboard')).type, 'none');
});

test('the defaults never clash with each other', () => {
  const all = api.resolve({});
  for (const action of all) assert.equal(api.problem(action, action.keys, all), '', `${action.id} (${action.keys})`);
  assert.equal(new Set(all.map(action => action.id)).size, all.length, 'action ids are unique');
});

test('conflicts, reserved keys and non-conflicts are told apart', () => {
  const all = api.resolve({});
  const find = id => all.find(action => action.id === id);
  assert.match(api.problem(find('timer.reset'), 's', all), /already used/);
  // A global sequence start blocks a single key in every tab…
  assert.match(api.problem(find('todo.new'), 'g', all), /already used/);
  // …but two different tabs can share a key.
  assert.equal(api.problem(find('todo.new'), 'x', all), '');
  assert.equal(api.problem(find('notes.new'), 'n', all), '');
  assert.match(api.problem(find('timer.reset'), 'Escape', all), /Escape/);
  assert.match(api.problem(find('timer.reset'), '7', all), /Digits/);
  assert.equal(api.problem(find('todo.new'), '7', all), '');
  assert.equal(api.problem(find('timer.reset'), '', all), '');
});

test('shortcuts that also work while typing need a modifier and one key', () => {
  const all = api.resolve({});
  const find = id => all.find(action => action.id === id);
  for (const id of ['app.search', 'app.save', 'app.submit']) assert.equal(find(id).typing, true, id);
  assert.equal(find('app.submit').keys, 'Ctrl+Enter');
  assert.match(api.problem(find('app.save'), 's', all), /Ctrl, Alt or Meta/);
  assert.match(api.problem(find('app.save'), 'Ctrl+x y', all), /Ctrl, Alt or Meta/);
  assert.equal(api.problem(find('app.save'), 'Alt+s', all), '');
  // Space is a second way to start and pause on the Focus tab.
  const focus = all.filter(action => action.scope === 'global' || action.scope === 'focus');
  assert.equal(api.decide('', 'Space', focus).action.id, 'timer.toggleAlt');
  assert.equal(api.decide('', 'Ctrl+k', focus).action.id, 'app.search');
});

test('keys are shown the way people read them', () => {
  assert.equal(api.displayText('Shift+Enter'), 'Shift+Enter');
  assert.equal(api.displayText('g f'), 'G F');
  assert.equal(JSON.stringify(api.display('Shift+t')), JSON.stringify([['Shift', 'T']]));
});
