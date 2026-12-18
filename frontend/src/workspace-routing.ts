import { shallowRef } from 'vue'

const routes = new Set([
  'dashboard', 'growth', 'focus', 'finance', 'habittify', 'todo', 'kanban',
  'calendar', 'goals', 'notes', 'notepad', 'settings',
])

export function resolveWorkspaceRoute(hash: string): string {
  const section = hash.slice(1)
  return routes.has(section) ? section : 'dashboard'
}

export const activeRoute = shallowRef(resolveWorkspaceRoute(globalThis.location?.hash ?? ''))

export function selectWorkspaceRoute(route: string): void {
  if (routes.has(route)) activeRoute.value = route
}
