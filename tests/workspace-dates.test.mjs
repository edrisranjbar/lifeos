import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { collectDueItems, classify } from '../public_html/assets/due-alerts.js';

const source = readFileSync(new URL('../public_html/assets/dates.js', import.meta.url), 'utf8');
const fixture = Date.parse('2027-07-01T03:30:00Z');
function workspace(defaultZone, values = {}) {
  const window = {appStorage:{defaultTimezone:() => defaultZone, getItem:key => values[key]}};
  runInNewContext(source, {window, Intl, Date});
  return window.lifeOsDates;
}
test('midnight fixture follows workspace timezone, not the browser or Tehran', () => {
  const defaults = workspace('America/New_York');
  assert.equal(defaults.clock(fixture).date, '2027-06-30');
  assert.equal(defaults.clock(fixture).time, '23:30');
  assert.equal(workspace('America/New_York',{edi_timezone_v1:'Asia/Tehran'}).clock(fixture).date, '2027-07-01');
  assert.equal(workspace('America/New_York',{edi_timezone_v1:'system'}).timezone(), 'America/New_York');
});
test('Gregorian and Jalali month navigation leaves the date key unchanged', () => {
  const calendar = workspace('America/New_York',{edi_calendar_v1:'jalali'});
  const selected = calendar.utcDate('2027-06-30');
  assert.equal(calendar.calendar(), 'persian');
  assert.equal(calendar.iso(calendar.monthStart(selected)), '2027-06-22');
  assert.equal(calendar.calendarDay(selected), 9);
  assert.equal(calendar.iso(calendar.shiftMonth(selected, 1)), '2027-07-23');
  assert.equal(calendar.iso(calendar.shiftMonth(selected, -1)), '2027-05-22');
  assert.equal(calendar.iso(calendar.monthStart(selected, 'gregory')), '2027-06-01');
  assert.equal(calendar.iso(selected), '2027-06-30');
});
test('timed reminders use workspace local time, including DST gaps and overlaps', () => {
  const dates = workspace('America/New_York');
  assert.equal(dates.wallTime('2027-06-30','23:45'), Date.parse('2027-07-01T03:45:00Z'));
  assert.equal(dates.wallTime('2027-03-14','02:30'), Date.parse('2027-03-14T07:30:00Z'));
  assert.equal(dates.wallTime('2027-11-07','01:30'), Date.parse('2027-11-07T05:30:00Z'));
  globalThis.lifeOsDates = dates;
  try {
    const boards = [{id:'b',columns:[{name:'Open',cards:[{id:'item',dueDate:'2027-06-30',dueTime:'23:45'}]}]}];
    const items = collectDueItems({boards});
    assert.equal(items[0].dueAt, Date.parse('2027-07-01T03:45:00Z'));
    assert.equal(classify(items, fixture).today.length, 1);
  } finally { delete globalThis.lifeOsDates; }
});
