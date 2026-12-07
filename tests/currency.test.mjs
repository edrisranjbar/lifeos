import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../public_html/assets/currency.js', import.meta.url), 'utf8');
test('UYU is selectable and live labels never mislabel unknown ISO codes as Toman', () => {
  let value = null;
  let onChange;
  const label = {textContent:''};
  const window = {appStorage:{getItem:()=>value}};
  const document = {readyState:'complete', querySelectorAll:()=>[label]};
  runInNewContext(source, {window, document, addEventListener:(name, fn) => {if (name === 'app-storage-change') onChange = fn;}});
  const currency = window.lifeOsCurrency;
  assert.equal(currency.unit(), 'Toman');
  value = 'UYU';
  onChange();
  assert.equal(currency.current().name, 'Uruguayan peso');
  assert.equal(label.textContent, 'UYU');
  value = 'XTS';
  onChange();
  assert.equal(label.textContent, 'XTS');
  value = '<invalid>';
  onChange();
  assert.equal(label.textContent, 'Toman');
});
