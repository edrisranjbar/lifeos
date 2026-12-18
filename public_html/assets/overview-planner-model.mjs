import { collectDueItems } from './due-alerts-model.mjs?v=native-due-1';

const array = value => Array.isArray(value) ? value : [];
const id = value => (typeof value === 'string' && value !== '' && !['null','undefined'].includes(value)) || Number.isFinite(value);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function isPlannerDay(value) {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const stamp = new Date(value + 'T12:00:00Z');
  return Number.isFinite(stamp.getTime()) && stamp.toISOString().slice(0, 10) === value;
}

export function overviewEntries({ tasks, boards, goals, payments, goalDone, currency }) {
  const todo = array(tasks).filter(task => task && !task.done && id(task.id) && typeof task.title === 'string' && task.title.trim()).map(task => ({
    key: 'todo:' + task.id,
    source: 'todo',
    date: isPlannerDay(task.due) ? task.due : '',
    time: '',
    title: task.title,
    context: '',
    notes: typeof task.notes === 'string' ? task.notes : '',
    listId: task.listId,
    open: { page: 'todo', taskId: String(task.id) },
  }));
  const schedule = [
    ...todo.filter(item => item.date),
    ...collectDueItems({ boards, goals, payments, goalDone, currency }).filter(item => isPlannerDay(item.date) && (
      item.open.page === 'kanban' ? id(item.open.boardId) && id(item.open.cardId) :
      item.open.page === 'goals' ? id(item.open.goalId) :
      item.open.page === 'finance' ? id(item.open.occurrenceId) : false
    )),
  ];
  schedule.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.title.localeCompare(b.title));
  return { schedule, inbox: todo.filter(item => !item.date && !item.listId) };
}

export function plannerMatches(item, query) {
  const fold = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک');
  return !query || fold([item.title, item.context, item.notes].join(' ')).includes(fold(query.trim()));
}
