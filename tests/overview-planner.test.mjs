import test from 'node:test';
import assert from 'node:assert/strict';
import { isPlannerDay, overviewEntries, plannerMatches } from '../public_html/assets/overview-planner.mjs';

test('planner rejects invalid civil dates, including normalized overflow days', () => {
  for (const date of ['2025-02-29', '2026-02-31', '2026-00-05', '2026-11-31', '', null]) {
    assert.equal(isPlannerDay(date), false, String(date));
  }
  assert.equal(isPlannerDay('2024-02-29'), true);
});

test('planner uses canonical records, keeps undated Todo Inbox separate, and never modifies data', () => {
  const sources = {
    tasks:[
      {id:'todo',title:'Prepare draft',due:'2026-10-30'},
      {id:'inbox',title:'Read notes',notes:'کتاب',listId:null},
      {id:'custom',title:'Custom list',listId:'work'},
      {id:'done',title:'Done',due:'2026-10-30',done:true},
      {id:null,title:'Broken record',due:'2026-10-30'},
    ],
    boards:[{id:'board',name:'Project',columns:[
      {name:'Doing',cards:[{id:'card',title:'Early meeting',dueDate:'2026-10-30',dueTime:'07:15'}]},
      {name:'Done',cards:[{id:'done',title:'Done',dueDate:'2026-10-30'}]},
      {name:'Doing',cards:[{id:null,title:'Unaddressable',dueDate:'2026-10-30'}]},
    ]}],
    goals:[{id:'goal',title:'Finish',deadline:'2026-11-01'},{id:'completed',title:'Complete',deadline:'2026-10-30'}],
    payments:[{id:'bill',title:'Hosting',amount:20,date:'2026-10-31'},{id:'paid',status:'paid',date:'2026-10-30'}],
  };
  const cloned = structuredClone(sources);
  const { schedule, inbox } = overviewEntries({...sources, goalDone: goal => goal.id === 'completed'});
  assert.deepEqual(schedule.map(({key}) => key), ['todo:todo','card:board:card','payment:bill','goal:goal']);
  assert.deepEqual(inbox.map(({key}) => key), ['todo:inbox']);
  assert.deepEqual(schedule.map(({open}) => open), [
    {page:'todo',taskId:'todo'}, {page:'kanban',boardId:'board',cardId:'card'},
    {page:'finance',occurrenceId:'bill',dueDate:'2026-10-31'}, {page:'goals',goalId:'goal'},
  ]);
  assert.equal(plannerMatches(inbox[0], ' كتاب '), true);
  assert.equal(plannerMatches(schedule[1], 'project'), true);
  assert.equal(plannerMatches(schedule[1], 'unrelated'), false);
  assert.deepEqual(sources,cloned);
});
