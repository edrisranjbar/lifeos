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
  async function load(name: RouteName): Promise<void> {
    if (name === 'dashboard' || name === 'focus' || views[name]) return
    const importer = discovered['./' + featureFile[name] + 'Route.vue']
    if (!importer) throw new Error('Missing Vue route: ' + name)
    views[name] = markRaw((await importer()).default)
  }
  return {views, load}
}
