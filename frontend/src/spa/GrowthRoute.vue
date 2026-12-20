<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import Growth from '../views/growth.vue'
import { retainRouteDialogs } from './retained-dialogs'
import 'virtual:lifeosScoped-growth.css'

const props = defineProps<{ active: boolean; params: Record<string,string> }>()
const root = ref<HTMLElement>()
const failed = ref(false)
const life = new AbortController()
let controller: { activate(): void; selectDimension(value: string): void } | undefined
let dialogs: ReturnType<typeof retainRouteDialogs> | undefined
const browser = window as Window & { appStorageReady: Promise<unknown>; lifeOsI18n?: { apply(root: HTMLElement): void } }

onMounted(async () => {
  try {
    await browser.appStorageReady
    // @ts-expect-error The same portable controller is also served directly.
    const { mountGrowth } = await import('../../../public_html/growth/app.js')
    if (life.signal.aborted || !root.value) return
    browser.lifeOsI18n?.apply(root.value)
    dialogs = retainRouteDialogs(root.value)
    controller = mountGrowth(root.value, { native: true, dimension: props.params.dimension, active: () => props.active, signal: life.signal })
  } catch { if (!life.signal.aborted) failed.value = true }
})
watch([() => props.active, () => props.params.dimension], ([active, dimension], [previous]) => {
  if (!active) { dialogs?.suspend(); return }
  if (dimension) controller?.selectDimension(dimension)
  if (!previous) { dialogs?.restore(); controller?.activate() }
})
onBeforeUnmount(() => { life.abort(); dialogs?.dispose() })
</script>

<template>
  <div ref="root" data-lifeos-route="growth">
    <p v-if="failed" role="alert">Growth failed to load. Reopen the workspace to try again.</p>
    <Growth v-else />
  </div>
</template>
