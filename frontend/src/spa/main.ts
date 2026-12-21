/// <reference types="vite/client" />
import { createApp, h, render, Fragment, nextTick } from 'vue'
import { createPinia } from 'pinia'
import AppShell from './AppShell.vue'
import { mountVueChat } from '../entry'
import { selectWorkspaceRoute } from '../workspace-routing'
import { buildRouter } from './router'
import { useShellState } from './shell-state'
import { featureNames, nativeRegistry } from './native-routes'
import { safeToReload } from './reload-guard'
import { isRoute, parseHash, routeLabels, target, type RouteName } from './targets'

const runtime = { createApp, h, render, Fragment, mountVueChat, selectWorkspaceRoute }

export async function mountSpa(): Promise<void> {
  const root = document.querySelector<HTMLElement>('[data-lifeos-vue-view="workspace"]')
  if (!root) throw new Error('Missing workspace root')
  const oldUrl = location.href
  const router = buildRouter()
  const pinia = createPinia()
  const state = useShellState(pinia)
  const registry = nativeRegistry()
  router.onError((error) => {
    if (!window.lifeOsSpa) return
    console.error('Route load failed', error)
    window.alert(document.documentElement.lang.startsWith('fa')
      ? 'صفحه بارگذاری نشد. دوباره تلاش کنید.'
      : 'Page could not load. Please try again.')
  })
  router.beforeResolve(async ({name}) => {
    if (isRoute(name)) await registry.load(name)
  })
  const app = createApp({render: () => h(AppShell, {views: registry.views, nativeSlots: featureNames})})
  let routeHandler: ((page: RouteName, params: Record<string,string>) => void) | undefined
  let removeGuard: (() => void) | undefined
  const lifetime = new AbortController()
  try {
    app.config.errorHandler = error => { throw error }
    app.use(pinia).use(router)
    await router.isReady()
    function readActive() {
      const current = router.currentRoute.value
      return target(current.name, current.query) ?? {page: 'dashboard', params: {}} as const
    }
    const first = readActive()
    state.targetsByRoute[first.page] = first.params
    selectWorkspaceRoute(first.page)
    window.lifeOsVue = runtime
    document.documentElement.dataset.lifeosRenderer = 'vue'
    document.documentElement.dataset.lifeosShell = 'spa'
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
    window.lifeOsSpa = {
      canReloadForLanguage: () => safeToReload(document, async () => {
        if (!window.appStorage?.flush) throw new Error('Workspace storage unavailable')
        await window.appStorage.flush()
      }),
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
    const nativeBrowser=window as unknown as Window & {appStorage:{sync():Promise<unknown>};lifeOsI18n?:{apply(root:HTMLElement):void;t(key:string):string}}
    const renderedRoute=(page:RouteName)=>{
      document.documentElement.dataset.workspacePage=page
      const t=(key:string)=>nativeBrowser.lifeOsI18n?.t(key)??key
      document.title=t('Edi Life OS')+' · '+t(routeLabels[page])
      dispatchEvent(new Event('lifeos-route-changed'))
      if(page==='dashboard'||page==='todo')void nativeBrowser.appStorage.sync()
    }
    app.mount(root)
    nativeBrowser.lifeOsI18n?.apply(root)
    renderedRoute(first.page)
    const {signal}=lifetime
    const anticipate=(event:Event)=>{
      const link=(event.target as Element|null)?.closest?.('a[href^="#"]')
      const to=link && parseHash(link.getAttribute('href') || '')
      if(to) void registry.preload(to.page)
    }
    for(const type of ['pointerover','focusin','pointerdown']){
      document.addEventListener(type,anticipate,{passive:true,signal})
    }
    const connection=(navigator as Navigator & {connection?:{saveData?:boolean;effectiveType?:string}}).connection
    if(!connection?.saveData && !connection?.effectiveType?.includes('2g')){
      const queue=[...featureNames]
      const next=async()=>{
        while(queue.length && !signal.aborted && !document.hidden){
          const name=queue.shift()
          if(name) await registry.preload(name)
        }
      }
      const warm=()=>{void next();void next()}
      if(window.requestIdleCallback) window.requestIdleCallback(warm,{timeout:1500})
      else window.setTimeout(warm,500)
    }
    addEventListener('focus',()=>void nativeBrowser.appStorage.sync(),{signal:lifetime.signal})
    addEventListener('pageshow',event=>{if(event.persisted)void nativeBrowser.appStorage.sync()},{signal:lifetime.signal})
    addEventListener('lifeos-session-invalidated',()=>{lifetime.abort();app.unmount()},{once:true,signal:lifetime.signal})
    removeGuard = router.afterEach((to, from, failure) => {
      if (failure) return
      if (isRoute(from.name) && from.name !== to.name) {
        state.viewportByRoute[from.name] = window.scrollY
      }
      const current = readActive()
      state.targetsByRoute[current.page] = current.params
      selectWorkspaceRoute(current.page)
      // Let Vue apply hidden states and newly lazy-mounted routes first.
      void nextTick(() => {
        if (router.currentRoute.value !== to) return
        renderedRoute(current.page)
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
    },{signal:lifetime.signal})
  } catch (error) {
    removeGuard?.()
    lifetime.abort()
    app.unmount()
    root.replaceChildren()
    delete window.lifeOsVue
    delete window.lifeOsSpa
    delete document.documentElement.dataset.lifeosShell
    delete document.documentElement.dataset.lifeosRenderer
    history.replaceState(null, '', oldUrl)
    router.options.history.destroy()
    throw error
  }
}

declare global {
  interface Window {
    lifeOsVue?: typeof runtime
    appStorageReady: Promise<unknown>
    lifeOsSpa?: {
      canReloadForLanguage(): Promise<boolean>
      start(handler: (page: RouteName, params: Record<string,string>) => void): void
      navigate(page: string, params?: Record<string, unknown>): void
    }
  }
}
