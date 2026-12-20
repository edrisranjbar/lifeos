/// <reference types="vite/client" />
import { createApp, h, render, Fragment, markRaw, nextTick, shallowRef, type Component, type ShallowRef } from 'vue'
import { createPinia } from 'pinia'
import AppShell from './AppShell.vue'
import { mountVueChat } from '../entry'
import { selectWorkspaceRoute } from '../workspace-routing'
import { buildRouter } from './router'
import { useShellState } from './shell-state'
import { isRoute, parseHash, target, type RouteName } from './targets'

const todoEnabled = import.meta.env.VITE_LIFEOS_SPA_TODO !== '0'
const runtime = { createApp, h, render, Fragment, mountVueChat, selectWorkspaceRoute }

export async function mountSpa(): Promise<void> {
  const root = document.querySelector<HTMLElement>('[data-lifeos-vue-view="workspace"]')
  if (!root) throw new Error('Missing workspace root')
  const fallback = root.cloneNode(true)
  const oldUrl = location.href
  const router = buildRouter()
  const pinia = createPinia()
  const state = useShellState(pinia)
  const todoView: ShallowRef<Component | null> = shallowRef(null)
  router.beforeResolve(async ({name}) => {
    if (name !== 'todo' || !todoEnabled || todoView.value || state.nativeTodoFailed) return
    try {
      todoView.value = markRaw((await import('./TodoRoute.vue')).default)
      state.nativeTodoVisited = true
    } catch {
      // No Todo has mounted yet; the existing isolated frame is safe.
      state.nativeTodoFailed = true
    }
  })
  const app = createApp({render: () => h(AppShell, {todoView: todoView.value, todoEnabled})})
  let routeHandler: ((page: RouteName, params: Record<string,string>) => void) | undefined
  let removeGuard: (() => void) | undefined
  try {
    app.config.errorHandler = error => { throw error }
    app.use(pinia).use(router)
    await router.isReady()
    function readActive() {
      const current = router.currentRoute.value
      return target(current.name, current.query) ?? {page: 'dashboard', params: {}} as const
    }
    selectWorkspaceRoute(readActive().page)
    app.mount(root)
    window.lifeOsVue = runtime
    document.documentElement.dataset.lifeosRenderer = 'vue'
    document.documentElement.dataset.lifeosShell = 'spa'
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
    window.lifeOsSpa = {
      start(handler) {
        routeHandler = handler
        const current = readActive()
        handler(current.page, current.params)
      },
      navigate(page, params) {
        const to = target(page, params)
        if (to) void router.push({name: to.page, query: to.params})
      },
    }
    removeGuard = router.afterEach((to, from, failure) => {
      if (failure) return
      if (isRoute(from.name) && from.name !== to.name) {
        state.viewportByRoute[from.name] = window.scrollY
      }
      const current = readActive()
      selectWorkspaceRoute(current.page)
      // Let Vue apply hidden states and newly lazy-mounted routes first.
      void nextTick(() => {
        if (router.currentRoute.value !== to) return
        routeHandler?.(current.page, current.params)
        if (from.name !== to.name) window.scrollTo(0, state.viewportByRoute[current.page] ?? 0)
      })
    })
    document.addEventListener('click', event => {
      if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = (event.target as Element | null)?.closest?.('a[href^="#"]')
      if (!link || link.hasAttribute('download') || link.getAttribute('target')) return
      const to = parseHash(link.getAttribute('href') || '')
      if (!to) return
      event.preventDefault()
      window.lifeOsSpa?.navigate(to.page, to.params)
    })
  } catch (error) {
    removeGuard?.()
    app.unmount()
    root.replaceWith(fallback)
    history.replaceState(null, '', oldUrl)
    router.options.history.destroy()
    throw error
  }
}

declare global {
  interface Window {
    lifeOsSpa?: {
      start(handler: (page: RouteName, params: Record<string,string>) => void): void
      navigate(page: string, params?: Record<string, unknown>): void
    }
  }
}
