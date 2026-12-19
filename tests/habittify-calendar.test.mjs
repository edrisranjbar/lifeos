import test from 'node:test';
import assert from 'node:assert/strict';
import { jalaliFromDate, normalizeMonth, getMonthDays } from '../public_html/habittify/static/calendar-math.mjs';

test('Nowruz starts a 31-day month with Gregorian log keys', () => {
  assert.deepEqual(jalaliFromDate(new Date(2026, 2, 21)), {jy:1405, jm:1, jd:1});
  const days = getMonthDays(1405, 1);
  assert.equal(days.length, 31);
  assert.equal(days[0].iso, '2026-03-21');
  assert.equal(days.at(-1).iso, '2026-04-20');
});

test('month navigation crosses the year boundary in both directions', () => {
  assert.deepEqual(normalizeMonth(1404, 13), {jy:1405, jm:1});
  assert.deepEqual(normalizeMonth(2026, 0), {jy:2025, jm:12});
});
