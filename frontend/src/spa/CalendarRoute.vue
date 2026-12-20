<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import Calendar from '../views/calendar.vue'
import 'virtual:lifeosScoped-calendar.css'

const props = defineProps<{ active: boolean; params: Record<string,string> }>()
const root = ref<HTMLElement>()
const failed = ref(false)
const life = new AbortController()
let controller: { activate(): void; deactivate(): void } | undefined
const browser = window as Window & { appStorageReady: Promise<unknown>; lifeOsI18n?: { apply(root: HTMLElement): void } }

onMounted(async () => {
  try {
    await browser.appStorageReady
    // @ts-expect-error The same portable controller is also served directly.
    const { mountCalendar } = await import('../../../public_html/calendar/app.js')
    if (life.signal.aborted || !root.value) return
    browser.lifeOsI18n?.apply(root.value)
    controller = mountCalendar(root.value, { native: true, active: () => props.active, signal: life.signal })
  } catch { if (!life.signal.aborted) failed.value = true }
})
watch(() => props.active, active => { if (active) controller?.activate(); else controller?.deactivate() })
onBeforeUnmount(() => life.abort())
</script>

<template>
  <div ref="root" data-lifeos-route="calendar">
    <p v-if="failed" role="alert">Calendar failed to load. Reopen the workspace to try again.</p>
    <Calendar v-else />
  </div>
</template>
