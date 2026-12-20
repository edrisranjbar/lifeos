<script setup lang="ts">
defineProps<{name:'bell'|'kanban'|'finance'|'goals'}>()
</script>
<template>
<svg viewBox="0 0 24 24" aria-hidden="true">
  <template v-if="name==='bell'"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></template>
  <template v-else-if="name==='kanban'"><rect x="3" y="3" width="7" height="18" rx="1"/><rect x="14" y="3" width="7" height="10" rx="1"/></template>
  <path v-else-if="name==='finance'" d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>
  <template v-else><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></template>
</svg>
</template>
