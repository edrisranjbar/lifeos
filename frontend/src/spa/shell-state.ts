import { defineStore } from 'pinia'
import { reactive } from 'vue'
import type { RouteName } from './targets'

export const useShellState = defineStore('lifeos-shell', () => {
  const targetsByRoute = reactive<Partial<Record<RouteName, Record<string,string>>>>({})
  const viewportByRoute = reactive<Partial<Record<RouteName, number>>>({})
  return { targetsByRoute, viewportByRoute }
})
