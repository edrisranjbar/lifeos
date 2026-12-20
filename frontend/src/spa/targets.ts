export const routeNames = [
  'dashboard', 'focus', 'growth', 'finance', 'habittify', 'todo', 'kanban',
  'calendar', 'goals', 'notes', 'notepad', 'settings',
] as const
export type RouteName = typeof routeNames[number]
export type RouteTarget = { page: RouteName; params: Record<string, string> }

// Shared page titles for the mobile top bar and document title.
export const routeLabels: Record<RouteName, string> = {
  dashboard: 'Overview', focus: 'Focus', growth: 'Growth', finance: 'Finance',
  habittify: 'Habittify', todo: 'Todo', kanban: 'Kanban', calendar: 'Calendar',
  goals: 'Goals', notes: 'Notes', notepad: 'Notepad', settings: 'Settings',
}

const keys: Partial<Record<RouteName, Record<string, string>>> = {
  growth: { dimension: 'dimension' },
  todo: { taskId: 'task', task: 'task' },
  goals: { goalId: 'goal', goal: 'goal' },
  kanban: { boardId: 'board', cardId: 'card', board: 'board', card: 'card' },
  finance: { occurrenceId: 'payment', dueDate: 'due', payment: 'payment', due: 'due' },
}

export function isRoute(value: unknown): value is RouteName {
  return typeof value === 'string' && (routeNames as readonly string[]).includes(value)
}

export function target(page: unknown, raw: Record<string, unknown> = {}): RouteTarget | null {
  if (!isRoute(page)) return null
  const allowed = keys[page] ?? {}
  const params: Record<string, string> = {}
  for (const [key, val] of Object.entries(raw)) {
    const name = Object.hasOwn(allowed, key) ? allowed[key] : key === 'source' ? key : undefined
    if (!name || typeof val !== 'string' || !val || val.length > 200 || /[\x00-\x1f\x7f]/.test(val)) continue
    if (name === 'source' && val !== 'overview') continue
    if (name === 'due' && !/^\d{4}-\d{2}-\d{2}$/.test(val)) continue
    params[name] = val
  }
  return { page, params }
}

export function parseHash(hash: string): RouteTarget | null {
  const match = /^#\/?([a-z]+)(?:\?([^#]*))?$/.exec(hash)
  return match ? target(match[1], Object.fromEntries(new URLSearchParams(match[2]))) : null
}

export function routePath({page, params}: RouteTarget): string {
  const query = new URLSearchParams(params).toString()
  return '/' + page + (query ? '?' + query : '')
}
