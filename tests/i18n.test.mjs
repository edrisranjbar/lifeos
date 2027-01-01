import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {collectKeys, dictionaryPath, placeholders} from './i18n-keys.mjs';

const script = fs.readFileSync(new URL('../public_html/assets/i18n.js', import.meta.url), 'utf8');
const inventory = {document: {documentElement: {}}, localStorage: {getItem: () => null}, addEventListener() {}};
inventory.window = inventory;
vm.runInNewContext(script, inventory);
const LANGUAGES = Array.from(inventory.lifeOsI18n.languages, ({code}) => code).filter(code => code !== 'en');

test('each advertised translation has a shipped dictionary and vice versa', () => {
  const dictionaries = fs.readdirSync(new URL('assets/i18n/', new URL('../public_html/', import.meta.url)))
    .filter(file => file.endsWith('.json')).map(file => file.slice(0, -5));
  assert.ok(LANGUAGES.includes('fa'), 'Persian remains a supported locale');
  assert.ok(LANGUAGES.includes('fr'), 'French is a supported locale');
  assert.deepEqual([...LANGUAGES].sort(), dictionaries.sort());
});

test('old preferences for unshipped locales fall back to English', () => {
  for (const locale of ['ar', 'de', 'unsupported']) {
    const context = {...inventory, document: {documentElement: {}}, localStorage: {getItem: () => locale}};
    context.window = context;
    vm.runInNewContext(script, context);
    assert.equal(context.lifeOsI18n.lang(), 'en');
    assert.equal(context.document.documentElement.dir, 'ltr');
  }
});
const keys = collectKeys();
const read = code => JSON.parse(fs.readFileSync(dictionaryPath(code), 'utf8'));

// `I18N_DUMP=fa node tests/i18n.test.mjs` prints the keys still missing from fa.json.
if (process.env.I18N_DUMP) {
  const dictionary = fs.existsSync(dictionaryPath(process.env.I18N_DUMP)) ? read(process.env.I18N_DUMP) : {};
  const missing = Object.fromEntries([...keys].filter(([key]) => !(key in dictionary)));
  console.log(JSON.stringify(missing, null, 1));
}

for (const code of LANGUAGES) {
  test(`${code}: every interface string has a translation`, () => {
    const dictionary = read(code);
    const missing = [...keys].filter(([key]) => typeof dictionary[key] !== 'string' || !dictionary[key].trim()).map(([key, file]) => `${file}: ${key}`);
    assert.deepEqual(missing, [], `${missing.length} missing ${code} translations`);
  });

  test(`${code}: translations keep the same {placeholders}`, () => {
    const dictionary = read(code);
    const broken = Object.entries(dictionary).filter(([key, value]) => placeholders(key).join() !== placeholders(value).join()).map(([key]) => key);
    assert.deepEqual(broken, []);
  });
}

if (LANGUAGES.length > 1) test('all shipped dictionaries cover the same keys', () => {
  const expected = Object.keys(read(LANGUAGES[0])).sort();
  for (const code of LANGUAGES.slice(1)) assert.deepEqual(Object.keys(read(code)).sort(), expected, code);
});

test('t() substitutes values and falls back to English', () => {
  const storage = new Map([['lifeos-language', 'fa']]);
  const context = vm.createContext({
    document: {documentElement: {}, readyState: 'complete'},
    localStorage: {getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value)},
    addEventListener() {}, Intl, Node: {DOCUMENT_NODE: 9}, console,
  });
  context.window = context;
  vm.runInContext(script, context);
  const i18n = context.lifeOsI18n;
  assert.equal(i18n.lang(), 'fa');
  assert.equal(context.document.documentElement.dir, 'rtl');
  assert.equal(i18n.t('{count} soon', {count: '3'}), '3 soon');
  assert.equal(i18n.digits('25:00'), '۲۵:۰۰');
});

test('Persian dictionary loads before application readiness and translates labels and placeholders', async () => {
  const attributes = new Map([['placeholder', 'Search notes']]);
  const input = {closest: () => null, getAttribute: name => attributes.get(name), setAttribute: (name, value) => attributes.set(name, value)};
  const root = {closest: () => null, querySelectorAll: () => [input]};
  const nodes = [{nodeValue: '  Settings  ', parentElement: {closest: () => null}}];
  let index = -1;
  const requests = [];
  const context = vm.createContext({
    document: {documentElement: root, nodeType: 9, readyState: 'complete',
      getElementById: () => ({}), createTreeWalker: () => ({nextNode: () => nodes[++index] || null})},
    localStorage: {getItem: () => null, setItem() {}},
    appStorage: {getItem: () => 'fa'}, appStorageReady: Promise.resolve(),
    fetch: async (url, options) => { requests.push([url, options.redirect]); return {ok: true, json: async () => read('fa')}; },
    addEventListener() {}, Intl, Node: {DOCUMENT_NODE: 9},
    NodeFilter: {SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1}, console,
  });
  context.window = context;
  vm.runInContext(script, context);
  await context.appStorageReady;
  assert.match(requests[0][0], /^\/assets\/i18n\/fa\.json\?v=/);
  assert.equal(requests[0][1], 'error');
  assert.equal(root.lang, 'fa');
  assert.equal(root.dir, 'rtl');
  assert.equal(nodes[0].nodeValue, '  تنظیمات  ');
  assert.equal(attributes.get('placeholder'), 'جست‌وجوی یادداشت‌ها');
  assert.equal(context.lifeOsI18n.t('  Save\n changes '), 'ذخیره تغییرات');
  assert.equal(context.lifeOsI18n.t('DEBTS &amp; CREDITS'), 'بدهی‌ها و طلب‌ها');
  assert.equal(context.lifeOsI18n.t('Signed in as {name}', {name: 'Save'}), 'واردشده با نام Save');
  assert.equal(context.lifeOsI18n.t('Unknown custom title'), 'Unknown custom title');
});


test('French dictionary loads before readiness, keeps LTR and localizes numbers, dates and variable text', async () => {
  const attributes = new Map([['placeholder', 'Search notes']]);
  const input = {closest: () => null, getAttribute: name => attributes.get(name), setAttribute: (name, value) => attributes.set(name, value)};
  const root = {closest: () => null, querySelectorAll: () => [input]};
  const nodes = [{nodeValue: '  Settings  ', parentElement: {closest: () => null}}, {nodeValue: 'Save', parentElement: {closest: () => ({})}}];
  let index = -1;
  let visitedFilter;
  const requests = [];
  const context = vm.createContext({
    document: {documentElement: root, nodeType: 9, readyState: 'complete',
      getElementById: () => ({}), createTreeWalker: (_base, _mode, filter) => { visitedFilter = filter; return {nextNode: () => { while (++index < nodes.length) if (filter.acceptNode(nodes[index]) === 1) return nodes[index]; return null; }}; }},
    localStorage: {getItem: () => null, setItem() {}},
    appStorage: {getItem: () => 'fr'}, appStorageReady: Promise.resolve(),
    fetch: async (url, options) => { requests.push([url, options.redirect]); return {ok: true, json: async () => read('fr')}; },
    addEventListener() {}, Intl, Node: {DOCUMENT_NODE: 9},
    NodeFilter: {SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1}, console,
  });
  context.window = context;
  vm.runInNewContext(script, context);
  await context.appStorageReady;
  assert.equal(requests[0][0], '/assets/i18n/fr.json?v=workspace-type-3');
  assert.equal(requests[0][1], 'error');
  assert.equal(root.lang, 'fr');
  assert.equal(root.dir, 'ltr');
  assert.equal(nodes[0].nodeValue, '  Paramètres  ');
  assert.ok(visitedFilter);
  assert.equal(nodes[1].nodeValue, 'Save', 'custom text excluded by filter stays unchanged');
  assert.equal(attributes.get('placeholder'), 'Rechercher dans les notes');
  const i18n = context.lifeOsI18n;
  assert.equal(i18n.locale(), 'fr-FR');
  assert.equal(i18n.digits('25:00'), '25:00');
  assert.equal(i18n.number(1234.5), new Intl.NumberFormat('fr-FR').format(1234.5));
  assert.equal(i18n.date(new Date('2026-12-24T12:00Z'), {month:'long', timeZone:'UTC'}), 'décembre');
  assert.equal(i18n.t('Signed in as {name}', {name:'Save'}), 'Connecté en tant que Save');
  assert.equal(i18n.t('Unknown custom title'), 'Unknown custom title');
});

test('French native-review terminology and typography remain intact', () => {
  const fr = read('fr');
  assert.equal(fr.Plans, 'Plans');
  assert.equal(fr.Review, 'Consulter');
  assert.equal(fr['Unlimited category spending'], 'Dépenses des catégories sans plafond');
  assert.equal(fr['Good afternoon'], 'Bonjour');
  assert.equal(fr['Your {cadences} reviews are waiting.'], 'Vos bilans vous attendent : {cadences}.');
  assert.equal(fr['Every {count} {unit}'], 'à intervalles de {count} {unit}');
  assert.equal(fr[' (last one {amount})'], ' (dernier : {amount})');
  assert.equal(fr['{count} active'], '{count} actives');
  assert.equal(fr['{name} (archived)'], '{name} (archivée)');
  assert.equal(fr['Over budget'], 'Budget dépassé');
  assert.equal(fr['Saving…'], 'Enregistrement en cours…');
  assert.equal(fr.Todo, 'À faire');
  assert.equal(fr['{value}%'], '{value} %');
});
