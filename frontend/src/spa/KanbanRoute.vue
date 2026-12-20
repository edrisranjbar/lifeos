<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import Kanban from '../views/kanban.vue'
import { mountNativeKanban } from './kanban-native'
import 'virtual:lifeosScoped-kanban.css'

const props = defineProps<{ active: boolean; params: Record<string,string> }>()
const root = ref<HTMLElement>()
const failed = ref(false)
const life = new AbortController()
let controller: ReturnType<typeof mountNativeKanban> | undefined
const browser = window as Window & { appStorageReady: Promise<unknown>; lifeOsI18n?: { apply(root: HTMLElement): void } }

onMounted(async () => {
  try {
    await browser.appStorageReady
    if (life.signal.aborted || !root.value) return
    browser.lifeOsI18n?.apply(root.value)
    controller = mountNativeKanban(root.value, { active: () => props.active, params: () => props.params, signal: life.signal })
    if (props.active) controller.activate()
  } catch { if (!life.signal.aborted) failed.value = true }
})
watch([() => props.active, () => props.params.board, () => props.params.card], ([active], [wasActive]) => {
  if (!active) controller?.deactivate()
  else if (!wasActive) controller?.activate()
  else controller?.navigateToCard()
})
onBeforeUnmount(() => life.abort())
</script>

<template>
  <div ref="root" data-lifeos-route="kanban">
    <p v-if="failed" role="alert">Kanban failed to load. Reopen the workspace to try again.</p>
    <Kanban v-else />
  </div>
</template>
