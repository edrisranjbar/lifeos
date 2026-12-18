<script setup lang="ts">
import { FINANCE_GLYPHS } from './finance-icons'
withDefaults(defineProps<{ glyph: string; size?: number }>(), { size: 24 })
</script>
<template>
  <svg viewBox="0 0 24 24" :width="size" :height="size" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <component :is="tag" v-for="([tag, attrs], index) in FINANCE_GLYPHS[glyph] || FINANCE_GLYPHS.tag" :key="index" v-bind="attrs" />
  </svg>
</template>
