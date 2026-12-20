import { defineStore } from 'pinia'
import { reactive, ref } from 'vue'
import type { RouteName } from './targets'

export const useShellState = defineStore('lifeos-shell', () => {
  const nativeTodoVisited = ref(false)
  const nativeTodoFailed = ref(false)
  const viewportByRoute = reactive<Partial<Record<RouteName, number>>>({})
  return { nativeTodoVisited, nativeTodoFailed, viewportByRoute }
})
