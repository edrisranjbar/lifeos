import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dailyTime, dashboardTime} from '../public_html/assets/time-log.mjs';

const ms = value => Date.parse(value);
test('totals clip at local midnight and count an open timer only up to now', () => {
  const split = ms('2026-12-17T20:30:00Z');
  const days = [
    {key:'2026-12-18',start:split,end:split+86400000},
    {key:'2026-12-17',start:split-86400000,end:split},
  ];
  const entries = [
    {id:1,category:'family',started_at:'2026-12-17T20:00:00Z',ended_at:'2026-12-17T21:00:00Z'},
    {id:2,category:null,started_at:'2026-12-17T21:00:00Z',ended_at:null},
  ];
  const [today,yesterday] = dailyTime(entries, days, ms('2026-12-17T21:05:00Z'));
  assert.deepEqual([...today.categories], [['family',1800000],['',300000]]);
  assert.deepEqual([...yesterday.categories], [['family',1800000]]);
  assert.deepEqual(today.rows.map(row => row.duration), [1800000,300000]);
});
test('an immediate stop remains editable without appearing on two days', () => {
  const edge = ms('2026-12-18T00:00:00Z');
  const [current,previous] = dailyTime(
    [{id:1,started_at:'2026-12-18T00:00:00Z',ended_at:'2026-12-18T00:00:00Z'}],
    [{key:'today',start:edge,end:edge+86400000},{key:'yesterday',start:edge-86400000,end:edge}],
    edge,
  );
  assert.equal(current.rows.length,1);
  assert.equal(previous.rows.length,0);
});

test('overnight rows show the full session while daily totals split at Tehran midnight', () => {
  const midnight = ms('2026-12-18T00:00:00+03:30');
  const entry = {category:'work', started_at:'2026-12-17T19:00:00+03:30', ended_at:'2026-12-18T00:23:00+03:30'};
  const days = [{start:midnight-86400000,end:midnight},{start:midnight,end:midnight+86400000}];
  for (const ended_at of [entry.ended_at, null]) {
    const report = dailyTime([{...entry, ended_at}], days, ms(entry.ended_at));
    assert.equal(dashboardTime(report[1].rows).get('work') / 60000, 323);
    assert.deepEqual(report.map(day => day.rows[0].sessionDuration / 60000), [323,323]);
    assert.deepEqual(report.map(day => day.categories.get('work') / 60000), [300,23]);
  }
});
