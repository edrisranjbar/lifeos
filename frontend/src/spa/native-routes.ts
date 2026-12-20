import { computed, markRaw, shallowReactive, type Component } from 'vue'
import { routeNames, type RouteName } from './targets'

const discovered = import.meta.glob<{default: Component}>('./*Route.vue')

export const featureNames = routeNames.filter(name => name !== 'dashboard' && name !== 'focus')
type FeatureName = typeof featureNames[number]
const featureFile: Record<FeatureName,string> = {
  growth: 'Growth', finance: 'Finance', habittify: 'Habittify', todo: 'Todo', kanban: 'Kanban',
  calendar: 'Calendar', goals: 'Goals', notes: 'Notes', notepad: 'Notepad', settings: 'Settings',
}

export function nativeRegistry(flags?: string) {
  const enabled = new Set(flags === undefined ? featureNames : flags.split(',').map(s => s.trim()))
  const views = shallowReactive<Partial<Record<RouteName,Component>>>({})
  const failed = shallowReactive(new Set<RouteName>())
  const mountedSlots = computed(() => featureNames.filter(name => enabled.has(name) &&
    !failed.has(name) && !!discovered['./' + featureFile[name] + 'Route.vue']))
  async function load(name: RouteName): Promise<void> {
    if (name === 'dashboard' || name === 'focus' || !enabled.has(name) || views[name]) return
    const importer = discovered['./' + featureFile[name] + 'Route.vue']
    if (!importer || failed.has(name)) return
    try { views[name] = markRaw((await importer()).default) }
    catch {
      // The untouched frame slot renders only when the component cannot load.
      // No mounted editor is discarded to recover from a chunk error.
      failed.add(name)
    }
  }
  return {views, mountedSlots, load}
}
