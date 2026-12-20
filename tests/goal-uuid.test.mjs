import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { runInNewContext } from 'node:vm';

const read = file => readFileSync(new URL('../public_html/' + file, import.meta.url), 'utf8');
const uuidSource = read('assets/record-uuid.js');
const goalsSource = read('goals/assets/scripts/goals-controller.mjs');
const growthSource = read('growth/app.js');

function goalContext(crypto) {
  const page = { crypto, window: { lifeOsI18n: { t: value => value } }, document: { addEventListener() {} } };
  runInNewContext(read('assets/html-escape.js'), page);
  runInNewContext(uuidSource, page);
  const uidSource = goalsSource.match(/function uid\(\) \{[^}]+\}/)?.[0];
  assert.ok(uidSource, 'Goal controller should use the existing record ID helper');
  runInNewContext(uidSource, page);
  return page;
}

test('SMART Goals preserves the native UUID path', () => {
  const crypto = {
    randomUUID() { assert.equal(this, crypto); return '00000000-0000-4000-8000-000000000001'; },
    getRandomValues() { assert.fail('native UUID should be preferred'); },
  };
  assert.equal(goalContext(crypto).uid(), '00000000-0000-4000-8000-000000000001');
});

test('SMART Goals generates valid v4 UUIDs with HTTP-style browser crypto', () => {
  const { uid } = goalContext({ getRandomValues: webcrypto.getRandomValues.bind(webcrypto) });
  const ids = Array.from({ length: 64 }, () => uid());
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(new Set(ids).size, ids.length);
});

test('sets version and variant bits without altering the other random bits', () => {
  const { uid } = goalContext({ getRandomValues: bytes => bytes.fill(255) });
  assert.equal(uid(), 'ffffffff-ffff-4fff-bfff-ffffffffffff');
});

test('does not silently use weak randomness if browser crypto is missing', () => {
  assert.throws(goalContext(undefined).uid, /cannot generate secure record IDs/);
});

test('both goal pages load the compatibility helper and Growth uses it for new records', () => {
  const html = read('goals/index.html');
  assert.match(html, /record-uuid\.js\?v=goal-uuid-1" defer[^]*type="module" src="assets\/scripts\/app\.js\?v=[^"]+"/);
  assert.match(read('growth/index.html'), /src="app\.js\?v=[^"]+"/);
  assert.match(growthSource, /import '\.\.\/assets\/record-uuid\.js\?v=goal-uuid-1'/);
  assert.match(growthSource, /id:editing\?\.id\|\|globalThis\.lifeOsRecordUuid\(\)/);
  assert.match(growthSource, /id:globalThis\.lifeOsRecordUuid\(\),cadence:/);
  assert.doesNotMatch(growthSource, /crypto\.randomUUID/);
});