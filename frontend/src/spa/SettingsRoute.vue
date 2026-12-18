<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import SettingsView from './SettingsView.vue'
import css from '../../../public_html/settings/style.css?raw'

defineProps<{ active: boolean; params: Record<string, string> }>()
let style: HTMLStyleElement | undefined
onMounted(() => {
  style = document.createElement('style')
  style.textContent = '@scope (.lifeos-spa-settings) {\n' + css + '\n}'
  document.head.append(style)
})
onBeforeUnmount(() => style?.remove())
</script>

<template>
  <SettingsView :active="active" :params="params" />
</template>
