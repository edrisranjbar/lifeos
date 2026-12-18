<script setup lang="ts">
import { computed } from 'vue'
// @ts-expect-error Shared framework-neutral growth calculations and static icon catalog.
import { dimensionIcon } from '../../../public_html/assets/growth-model.js'

const props = defineProps<{ dimension: string }>()
const geometry = computed(() => {
  // Only the fixed catalog is parsed. User records never become markup.
  const source: string = dimensionIcon(props.dimension)
  return [...new DOMParser().parseFromString(source.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '),'image/svg+xml').documentElement.children]
    .filter(node => ['path','circle'].includes(node.localName))
    .map(node => ({tag:node.localName, attrs:Object.fromEntries([...node.attributes].filter(({name}) => ['d','cx','cy','r'].includes(name)).map(({name,value}) => [name,value]))}))
})
</script>

<template>
<svg class="dimension-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <component v-for="(node,index) in geometry" :key="index" :is="node.tag" v-bind="node.attrs" />
</svg>
</template>
