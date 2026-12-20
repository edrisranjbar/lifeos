import { nextTick } from 'vue'
import type { createFinanceLedger } from './finance-ledger'

type Action = (...args: unknown[]) => unknown
export function moneyScope(root: HTMLElement, active: () => boolean, params: Record<string,string>, nativeLedger?: ReturnType<typeof createFinanceLedger>) {
  const life = new AbortController()
  const bus = new EventTarget()
  const timers = new Set<number>()
  const observers = new Set<MutationObserver>()
  const windowListeners = new Set(['app-storage-change', 'resize', 'scroll'])
  const restricted = (event: Event) => event.type === 'keydown' || event.type === 'scroll' || event.type === 'resize'
  const listen = (target: EventTarget, name: string, handler: EventListener, options?: AddEventListenerOptions) =>
    target.addEventListener(name, e => { if (!restricted(e) || active()) handler(e) }, {...options,signal:life.signal})
  const owner = window.document
  const document = {
    getElementById: (id: string) => root.querySelector('#'+CSS.escape(id)),
    querySelector: root.querySelector.bind(root),
    querySelectorAll: root.querySelectorAll.bind(root),
    createElement: owner.createElement.bind(owner),
    createElementNS: owner.createElementNS.bind(owner),
    get activeElement() { return owner.activeElement && root.contains(owner.activeElement) ? owner.activeElement : null },
    get visibilityState() { return active() ? owner.visibilityState : 'hidden' },
    documentElement: root,
    body: root,
    addEventListener: (name: string, fn: EventListener, opts?: AddEventListenerOptions) => listen(root,name,fn,opts),
  }
  let handlers: Record<string,Action> = {}
  function delegate(e: Event) {
    if (!active()) return
    const attr = 'data-finance-'+e.type
    for (let node = e.target as HTMLElement|null; node && root.contains(node); node = node.parentElement) {
      const statement = node.getAttribute?.(attr)
      if (!statement) continue
      if (statement === 'event.stopPropagation()') { e.stopPropagation(); return }
      const match = /^(\w+)\((.*)\)$/.exec(statement)
      if (!match || !Object.hasOwn(handlers,match[1])) continue
      const [,fn,arg] = match
      let args: unknown[] = []
      if (arg === 'event') args = [e]
      else if (arg === 'this.value') args = [(node as HTMLInputElement).value]
      else if (arg === '-1' || arg === '1') args = [Number(arg)]
      else if (fn === 'pickCategoryIcon' && /^this,'[\w-]+'$/.test(arg)) args = [node, arg.slice(6,-1)]
      else if (arg.startsWith("'") && arg.endsWith("'")) args = [arg.slice(1,-1)]
      else if (arg) continue
      handlers[fn](...args)
    }
  }
  function delay(fn: ()=>void, ms = 0) {
    const id = window.setTimeout(() => { timers.delete(id); if (!life.signal.aborted) fn() },ms)
    timers.add(id); return id
  }
  class Observer extends MutationObserver {
    constructor(fn: MutationCallback) { super(fn); observers.add(this) }
  }
  return {
    document, MutationObserver:Observer, nativeLedger, afterRender: nextTick,
    location:{ origin:window.location.origin, search:'?'+new URLSearchParams(params) },
    addEventListener:(name:string,fn:EventListener,opts?: AddEventListenerOptions) => listen(windowListeners.has(name)?window:bus,name,fn,opts),
    dispatchEvent: (e:Event) => bus.dispatchEvent(e),
    setInterval(fn:()=>void,ms:number) { const id=window.setInterval(()=>{if(active())fn()},ms);timers.add(id);return id },
    setTimeout:delay,
    clearTimeout(id:number) { window.clearTimeout(id);timers.delete(id) },
    register(actions:Record<string,Action>) {handlers=actions;nativeLedger?.setActions(actions); for(const name of ['click','change','input'])listen(root,name,delegate)},
    dispose() { life.abort(); for(const id of timers)window.clearTimeout(id);for(const ob of observers)ob.disconnect() },
  }
}
