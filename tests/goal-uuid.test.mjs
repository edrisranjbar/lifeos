import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { runInNewContext } from 'node:vm';

const read = file => readFileSync(new URL('../public_html/' + file, import.meta.url), 'utf8');
const uuidSource = read('assets/record-uuid.js');
function goalContext(crypto) {
  const page = { crypto, window: { lifeOsI18n: { t: value => value } }, document: { addEventListener() {} } };
  runInNewContext(read('assets/html-escape.js'), page);
  runInNewContext(uuidSource, page);
  return {uid: page.lifeOsRecordUuid};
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

test('native Goals and Growth use the shared UUID helper', () => {
  for (const name of ['Goals', 'Growth']) {
    const source = read('../frontend/src/spa/' + name + 'Route.vue');
    assert.match(source, /lifeOsRecordUuid\(\)/);
    assert.doesNotMatch(source, /crypto\.randomUUID/);
  }
});
