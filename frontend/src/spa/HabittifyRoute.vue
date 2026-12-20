<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import View from '../views/habittify.vue'

 // @ts-expect-error The same untyped controller is served directly on the legacy route.
import { mountHabittify } from '../../../public_html/habittify/static/habittify-controller.mjs'
import css from '../../../public_html/habittify/static/style.css?raw'
const props = defineProps<{ active: boolean; params: Record<string, string> }>()
const root = ref<HTMLElement>()
const failed = ref(false)
const lifetime = new AbortController()
let controller: {activate(): void; deactivate(): void; dispose(): void; openGoal?(id?:string, close?:boolean):void} | undefined
let requested: string | undefined
const scoped = '@scope (.lifeos-spa-habittify) {\n' + css
  .replace(/^@import[^\n]*\n/m, '')
  .replaceAll(':root', ':scope')
  .replace(/(^|[}\n])\s*(html|body)(?=\s*{)/g, '$1 :scope')
  .replace(/\[data-theme=(?:"light"|light)\](?=\s*{)/g, 'html[data-theme="light"] :scope')
  + '\n}'
onMounted(async () => {
  const style = document.createElement('style')
  style.textContent = scoped
  document.head.append(style)
  lifetime.signal.addEventListener('abort', () => style.remove(), {once:true})
  try {

    if (lifetime.signal.aborted) return
    requested = props.params.goal
    controller = await mountHabittify(root.value, { native:true, signal:lifetime.signal, active:() => props.active, goalId:requested })
    if (lifetime.signal.aborted) { controller?.dispose(); return }
    if (props.active && requested !== props.params.goal) {
      controller?.openGoal?.(props.params.goal, !!requested)
      requested = props.params.goal
    }
  } catch (error) {
    if (!lifetime.signal.aborted) { console.error(error); failed.value = true }
  }
})
watch([() => props.active, () => props.params.goal], ([active, id], [wasActive]) => {
  if (!active) { controller?.deactivate(); return }
  if (requested !== id) { controller?.openGoal?.(id, wasActive && !!requested); requested = id }
  if (!wasActive) controller?.activate()
})
onBeforeUnmount(() => { lifetime.abort(); controller?.dispose() })
</script>
<template>
  <div ref="root" class="lifeos-spa-habittify" :hidden="!active">
    <p v-if="failed" role="alert">Habittify failed to load. Reopen the workspace to try again.</p>
    <View v-else />
  </div>
</template>
