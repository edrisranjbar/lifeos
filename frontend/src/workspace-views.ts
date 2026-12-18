import { createApp, h, render, Fragment } from 'vue'
import type { Component } from 'vue'
import { selectWorkspaceRoute } from './workspace-routing'
import { mountVueChat } from './entry'
import Workspace from './views/workspace.vue'
import Calendar from './views/calendar.vue'
import Finance from './views/finance.vue'
import Goals from './views/goals.vue'
import Growth from './views/growth.vue'
import Habits from './views/habittify.vue'
import Kanban from './views/kanban.vue'
import Notepad from './views/notepad.vue'
import Notes from './views/notes.vue'
import Settings from './views/settings.vue'
import Todo from './views/todo.vue'

const views = new Map<string, Component>([
  ['workspace', Workspace], ['calendar', Calendar], ['finance', Finance], ['goals', Goals],
  ['growth', Growth], ['habittify', Habits], ['kanban', Kanban], ['notepad', Notepad],
  ['notes', Notes], ['settings', Settings], ['todo', Todo],
])

const runtime = { createApp, h, render, Fragment, mountVueChat, selectWorkspaceRoute }
declare global {
  interface Window { lifeOsVue?: typeof runtime }
}

export function mountWorkspaceView(doc: Document, search: string): boolean {
  if (new URLSearchParams(search).get('ui') === 'legacy') return false
  const root = doc.querySelector<HTMLElement>('[data-lifeos-vue-view]')
  const View = views.get(root?.dataset.lifeosVueView ?? '')
  if (!root || !View) return false
  if (doc.documentElement.dataset.lifeosRenderer === 'vue') return true
  const fallback = root.cloneNode(true)
  try {
    const app = createApp(View)
    // An app initialization error must restore the working parser-rendered markup.
    app.config.errorHandler = (error) => { throw error }
    app.mount(root)
    doc.documentElement.dataset.lifeosRenderer = 'vue'
    if (doc.defaultView) doc.defaultView.lifeOsVue = runtime
    return true
  } catch (error) {
    root.replaceWith(fallback)
    doc.defaultView?.console.warn('LifeOS could not mount the Vue view; using its static fallback.', error)
    return false
  }
}

// The classic script is placed after the fallback markup and before the route
// controllers. Run synchronously to preserve DOMContentLoaded, i18n and boot order.
mountWorkspaceView(document, document.location.search)
