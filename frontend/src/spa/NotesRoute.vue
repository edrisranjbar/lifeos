<script setup lang="ts">
import View from '../views/notes.vue'
import KnowledgeRoute from './KnowledgeRoute.vue'
defineProps<{active: boolean; params: Record<string,string>}>()
</script>
<template><KnowledgeRoute :active="active" feature="notes" :view="View" /></template>
