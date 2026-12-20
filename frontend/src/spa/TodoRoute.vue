<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import Todo from '../views/todo.vue'
// The shared controller is also served directly by the framed fallback.
// @ts-expect-error The portable legacy controller is an untyped ES module.
import { mountTodo } from '../../../public_html/todo/static/todo-controller.mjs'
import css from '../../../public_html/todo/static/style.css?raw'

const props = defineProps<{ active: boolean; taskId?: string }>()
const root = ref<HTMLElement>()
const failed = ref(false)
const lifecycle = new AbortController()
let routedTaskId: string | undefined
let controller: { openTask(id?: string, clear?: boolean): void; activate(): void; deactivate(): void; dispose(): void } | undefined
const scopedCss = '@scope (.lifeos-spa-todo) {\n' + css
  .replace(/^@import[^;]*;[^\n]*\n/m, '')
  .replace('html, body {', ':scope {')
  .replace(':root', ':scope')
  .replace('[data-theme="light"]', 'html[data-theme="light"] :scope')
  .replace('html[dir="rtl"]', 'html[dir="rtl"] :scope')
  .replaceAll('.todo-sidebar-open', ':scope.todo-sidebar-open') + '\n}'

onMounted(async () => {
  const style = document.createElement('style')
  style.textContent = scopedCss
  document.head.append(style)
  lifecycle.signal.addEventListener('abort', () => style.remove(), { once: true })
  try {
    routedTaskId = props.taskId
    controller = await mountTodo(root.value, {
      native: true, active: () => props.active, taskId: props.taskId, signal: lifecycle.signal,
    })
    if (props.active && props.taskId !== routedTaskId) {
      controller?.openTask(props.taskId, !!routedTaskId)
      routedTaskId = props.taskId
    }
  } catch { failed.value = true }
})
watch([() => props.active, () => props.taskId], ([active, id], [wasActive]) => {
  if (!active) { controller?.deactivate(); return }
  if (routedTaskId !== id) {
    controller?.openTask(id, wasActive && !!routedTaskId)
    routedTaskId = id
  }
  if (!wasActive) controller?.activate()
})
onBeforeUnmount(() => { lifecycle.abort(); controller?.dispose() })
</script>

<template>
  <div ref="root" class="lifeos-spa-todo" :hidden="!active">
    <p v-if="failed" role="alert">Todo failed to load. Reopen the workspace to try again.</p>
    <Todo v-else />
  </div>
</template>
