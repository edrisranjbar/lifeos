<script setup lang="ts">
defineProps<{name:string}>()
</script>
<template>
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <template v-if="name === 'connect'"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></template>
    <template v-if="name === 'lock'"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></template>
    <template v-if="name === 'unlock'"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.7"/></template>
    <path v-if="name === 'hide'" d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.8 3.5M7 7C3.8 9 2 12 2 12s3.5 7 10 7a10 10 0 0 0 5-1.3"/>
    <path v-if="name === 'delete'" d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>
  </svg>
</template>
