<script setup lang="ts">
import FinanceIcon from './FinanceIcon.vue'
defineProps<{ glyph: string; title: string; hint: string }>()
</script>
<template>
  <div class="empty-state fade-in" role="status"><div class="empty-state-icon" aria-hidden="true"><FinanceIcon :glyph="glyph" /></div><div class="empty-state-title">{{ title }}</div><div class="empty-state-hint">{{ hint }}</div></div>
</template>
