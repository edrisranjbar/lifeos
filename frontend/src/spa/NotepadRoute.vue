<script setup lang="ts">
import View from '../views/notepad.vue'
import KnowledgeRoute from './KnowledgeRoute.vue'
defineProps<{active: boolean; params: Record<string,string>}>()
</script>
<template><KnowledgeRoute :active="active" feature="notepad" :view="View" /></template>
