export const PRIORITIES = { high: 3, medium: 2, low: 1, none: 0 } as const
export type Priority = keyof typeof PRIORITIES
export const LIST_COLORS = ['#39e6ad', '#7dbafa', '#f3c969', '#ff9ec4', '#b79cff', '#ff8060']
export const VIEWS = [
  {id:'inbox', name:'Inbox', hint:'Tasks that are not in a list yet.'},
  {id:'today', name:'Today', hint:'Due today, plus anything overdue.'},
  {id:'upcoming', name:'Upcoming', hint:'Everything with a due date, soonest first.'},
  {id:'all', name:'All tasks', hint:'Every open task across your lists.'},
  {id:'done', name:'Completed', hint:'Finished tasks, most recent first.'},
]
const SORTS = ['smart', 'due', 'priority', 'created', 'title'] as const
export type Sort = typeof SORTS[number]
export type Subtask = {id:string; title:string; done:boolean}
export const REPEATS = ['Daily','Weekly','Monthly'] as const
export type Repeat = typeof REPEATS[number]
export type Task = {
  skipFriday?:boolean; repeat?:Repeat; anchorDay?:number; nextId?:string
  id:string; title:string; notes:string; due:string; priority:Priority; listId:string|null
  done:boolean; subtasks:Subtask[]; createdAt:number; updatedAt:number; completedAt:number|null
}
export type TaskList = {id:string; name:string; color:string}
export type HabitOptions = Record<string,{target?:string;skipFriday?:boolean}>
export type Todo = {habitOptions?:HabitOptions; tasks:Task[]; lists:TaskList[]; view:string; sort:Sort}

const record = (value:unknown): Record<string,unknown> => value && typeof value === 'object' ? value as Record<string,unknown> : {}
const array = (value:unknown): Record<string,unknown>[] => Array.isArray(value) ? value.map(record) : []
const text = (value:unknown, max:number) => typeof value === 'string' ? value.slice(0,max) : ''
export function normalize(value: unknown): Todo {
  const data = record(value)
  const lists = array(data.lists).filter(list => typeof list.id === 'string').map((list,index) => ({
    id:String(list.id), name:text(list.name,60) || 'Untitled list',
    color:typeof list.color === 'string' && LIST_COLORS.includes(list.color) ? list.color : LIST_COLORS[index % LIST_COLORS.length],
  }))
  const tasks = array(data.tasks).filter(task => typeof task.id === 'string').map((task):Task => ({
    skipFriday:task.skipFriday===true || undefined,
    repeat:REPEATS.find(r=>r===task.repeat),
    anchorDay:typeof task.anchorDay==='number' && Number.isInteger(task.anchorDay) && task.anchorDay>=1 && task.anchorDay<=31 ? task.anchorDay : undefined,
    nextId:typeof task.nextId==='string' ? task.nextId : undefined,
    id:String(task.id), title:text(task.title,300), notes:text(task.notes,20000),
    due:typeof task.due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(task.due) ? task.due : '',
    priority:typeof task.priority === 'string' && Object.hasOwn(PRIORITIES,task.priority) ? task.priority as Priority : 'none',
    listId:lists.find(list => list.id === task.listId)?.id ?? null, done:task.done === true,
    subtasks:array(task.subtasks).filter(sub => typeof sub.id === 'string').map(sub => ({id:String(sub.id),title:text(sub.title,300),done:sub.done === true})),
    createdAt:Number(task.createdAt) || Date.now(), updatedAt:Number(task.updatedAt) || Date.now(), completedAt:Number(task.completedAt) || null,
  }))
  const known = VIEWS.some(view => view.id === data.view) || lists.some(list => list.id === data.view)
  const habitOptions:HabitOptions={}
  for (const [id,raw] of Object.entries(record(data.habitOptions))) {
    if (!/^\d+$/.test(id)) continue
    const option=record(raw)
    habitOptions[id]={target:text(option.target,150),skipFriday:option.skipFriday===true}
  }
  return {habitOptions,tasks, lists, view:known ? String(data.view) : 'inbox', sort:SORTS.includes(data.sort as Sort) ? data.sort as Sort : 'smart'}
}

// Use UTC for calendar arithmetic only. Today comes from the account timezone.
export function nextDue(due:string, repeat:Repeat, today:string, anchorDay?:number, skipFriday=false) {
  const date = new Date(due || today)
  if (!Number.isFinite(date.getTime())) date.setTime(Date.parse(today))
  const anchor = anchorDay ?? date.getUTCDate()
  let candidate:Date
  do {
    if (repeat === 'Monthly') {
      date.setUTCMonth(date.getUTCMonth()+2,0)
      date.setUTCDate(Math.min(anchor,date.getUTCDate()))
    } else date.setUTCDate(date.getUTCDate()+(repeat==='Weekly'?7:1))
    candidate = new Date(date)
    if (skipFriday && candidate.getUTCDay()===5) candidate.setUTCDate(candidate.getUTCDate()+1)
  } while (candidate.getTime() <= Date.parse(today))
  return candidate.toISOString().slice(0,10)
}

export function avoidFriday(task:Task) {
  if (!task.skipFriday || !task.repeat || !task.due) return
  const date = new Date(task.due)
  if (date.getUTCDay()!==5) return
  if (task.repeat==='Monthly') task.anchorDay=date.getUTCDate()
  date.setUTCDate(date.getUTCDate()+1)
  task.due=date.toISOString().slice(0,10)
}

export function inView(task:Task, view:string, today:string) {
  if (view === 'done') return task.done
  if (task.done) return false
  if (view === 'inbox') return !task.listId
  if (view === 'today') return !(task.skipFriday && new Date(today).getUTCDay()===5) && !!task.due && task.due <= today
  if (view === 'upcoming') return !!task.due
  if (view === 'all') return true
  return task.listId === view
}
export function sortTasks(tasks:Task[], sort:Sort) {
  const byDue = (a:Task,b:Task) => (a.due || '9999').localeCompare(b.due || '9999')
  const byPriority = (a:Task,b:Task) => PRIORITIES[b.priority] - PRIORITIES[a.priority]
  const compare: Record<Sort,(a:Task,b:Task)=>number> = {
    smart:(a,b) => byDue(a,b) || byPriority(a,b) || a.createdAt-b.createdAt,
    due:(a,b) => byDue(a,b) || a.createdAt-b.createdAt,
    priority:(a,b) => byPriority(a,b) || byDue(a,b),
    created:(a,b) => b.createdAt-a.createdAt,
    title:(a,b) => a.title.localeCompare(b.title,undefined,{sensitivity:'base'}),
  }
  return [...tasks].sort(compare[sort])
}
