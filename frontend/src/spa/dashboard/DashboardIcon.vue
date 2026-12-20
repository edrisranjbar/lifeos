<script setup lang="ts">
defineProps<{name:string}>()
</script>
<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
    <template v-if="name==='focus'"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></template>
    <polyline v-else-if="name==='habit'" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" points="20 6 9 17 4 12"/>
    <template v-else-if="name==='goal'"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></template>
    <template v-else-if="name==='work'"><rect x="3" y="4" width="5" height="16" rx="1"/><rect x="9.5" y="4" width="5" height="11" rx="1"/><rect x="16" y="4" width="5" height="7" rx="1"/></template>
    <polygon v-else-if="name==='star'" stroke-linejoin="round" points="12 3 14.5 9 21 9.5 16 14 17.5 21 12 17.5 6.5 21 8 14 3 9.5 9 9"/>
    <path v-else-if="name==='bolt'" stroke-linejoin="round" d="M13 2L5 14h6l-2 8 8-12h-6l2-8z"/>
    <path v-else-if="name==='arrow'" d="M5 12h14M13 6l6 6-6 6"/>
  </svg>
</template>
