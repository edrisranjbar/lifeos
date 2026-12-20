<script setup lang="ts">
import { onBeforeUnmount, onMounted, nextTick, ref, watch, type Component } from 'vue'
import { loadClassicScript } from './classic'

type Controller = { activate?():void; deactivate?():void; dispose?():void }
type Mount = (root: HTMLElement, options: {signal: AbortSignal; active: () => boolean}) => Promise<Controller | undefined>
const props = defineProps<{ active:boolean; feature:'notes'|'notepad'; view:Component }>()
const root = ref<HTMLElement>()
const failed = ref(false)
const ready = ref(false)
const lifetime = new AbortController()
let controller: Controller | undefined
let style: HTMLStyleElement | undefined
const localText = (key:string) => window.lifeOsI18n?.t(key) ?? key
const routes = {
  notes: { mount:'mountLifeOsNotes' as const, deps:[] },
  notepad: { mount:'mountLifeOsNotepad' as const, deps:['/notepad/static/history.js?v=spa-knowledge-1'] },
}
function scoped(css: string) {
  const name = `.lifeos-spa-${props.feature}`
  const inner = css.replace(/@import[^;]*;[^\n]*\n/g, '')
    .replaceAll("url('../../assets/", "url('/assets/")
    .replace(/html,\s*body\s*\{/g, ':scope {')
    .replace(/\bhtml:fullscreen/g, ':scope:fullscreen')
    .replace(/\bbody\s*\{/g, ':scope {')
    .replaceAll(':root', ':scope')
    .replaceAll('[data-theme="light"]', 'html[data-theme="light"] :scope')
    .replace(/100d?vh/g, 'var(--knowledge-height)')
  return `@scope (${name}) {\n${inner}\n}\n
${name} { --knowledge-height:100dvh; height:var(--knowledge-height); position:relative; isolation:isolate; contain:layout; }
${name}:fullscreen { --knowledge-height:100dvh; }
@media (max-width:900px) { ${name}:not(:fullscreen) { --knowledge-height:calc(100dvh - 64px); } }`
}
onMounted(async () => {
  const { feature } = props
  try {
    const css = await fetch(`/${feature}/static/style.css?v=spa-knowledge-1`, {signal:lifetime.signal})
    if (!css.ok || !/^text\/css\b/i.test(css.headers.get('content-type') || '')) throw new Error('Styles unavailable')
    const cssText = await css.text()
    await Promise.all([
      loadClassicScript('/assets/voice-input.js?v=spa-knowledge-1'),
      ...routes[feature].deps.map(loadClassicScript),
    ])
    await loadClassicScript(`/${feature}/static/app.js?v=spa-knowledge-2`)
    if (lifetime.signal.aborted || !root.value) return
    style = document.createElement('style'); style.textContent = scoped(cssText); document.head.append(style)
    ready.value = true
    await nextTick()
    const mount = (window as unknown as Record<string, Mount>)[routes[feature].mount]
    ;(window.lifeOsI18n as unknown as {apply?(root:HTMLElement):void})?.apply?.(root.value!)
    if (lifetime.signal.aborted || !root.value) return
    controller = await mount(root.value, { signal:lifetime.signal, active:() => props.active })
    if (props.active) controller?.activate?.()
  } catch {
    if (!lifetime.signal.aborted) failed.value = true
  }
})
watch(() => props.active, async active => {
  if (!active) controller?.deactivate?.()
  else { await nextTick(); if (props.active) controller?.activate?.() }
})
onBeforeUnmount(() => { lifetime.abort(); controller?.dispose?.(); style?.remove() })
</script>
<template>
  <div ref="root" :class="'lifeos-spa-' + feature">
    <p v-if="failed" role="alert">{{ localText('Unable to load workspace data.') }}</p>
    <component :is="view" v-else-if="ready" />
    <p v-else role="status">{{ localText('Loading…') }}</p>
  </div>
</template>
