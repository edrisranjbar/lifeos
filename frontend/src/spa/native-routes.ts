import { markRaw, shallowReactive, type Component } from 'vue'
import { routeNames, type RouteName } from './targets'

const discovered = import.meta.glob<{default: Component}>('./*Route.vue')

export const featureNames = routeNames.filter(name => name !== 'dashboard' && name !== 'focus')
type FeatureName = typeof featureNames[number]
const featureFile: Record<FeatureName,string> = {
  growth: 'Growth', finance: 'Finance', habittify: 'Habittify', todo: 'Todo', kanban: 'Kanban',
  calendar: 'Calendar', goals: 'Goals', notes: 'Notes', notepad: 'Notepad', settings: 'Settings',
}

export function nativeRegistry() {
  const views = shallowReactive<Partial<Record<RouteName, Component>>>({})
  // Fetch and evaluate code without mounting a view or starting its data requests.
  const modules = new Map<RouteName, Promise<Component>>()
  function prepare(name: RouteName): Promise<Component> | undefined {
    if (name === 'dashboard' || name === 'focus' || views[name]) return
    const cached = modules.get(name)
    if (cached) return cached
    const importer = discovered['./' + featureFile[name] + 'Route.vue']
    if (!importer) return Promise.reject(new Error('Missing Vue route: ' + name))
    const pending = importer().then(module => markRaw(module.default)).catch(error => {
      modules.delete(name)
      throw error
    })
    modules.set(name, pending)
    return pending
  }
  async function load(name: RouteName): Promise<void> {
    const pending = prepare(name)
    if (pending) views[name] = await pending
  }
  async function preload(name: RouteName) {
    try { await prepare(name) } catch { /* A real visit retries and reports errors. */ }
  }
  return {views, load, preload}
}
