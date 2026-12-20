<script setup lang="ts">
import type { Component } from 'vue'
import { useRoute } from 'vue-router'
import Workspace from '../views/workspace.vue'
import { useShellState } from './shell-state'
import type { RouteName } from './targets'

defineProps<{ views: Partial<Record<RouteName,Component>>; nativeSlots: readonly RouteName[] }>()
const route = useRoute()
const state = useShellState()
</script>

<template>
  <Workspace>
    <template v-for="name in nativeSlots" #[name] :key="name">
      <section class="lifeos-native-route" :data-lifeos-native-route="name" :hidden="route.name !== name">
        <component v-if="views[name]" :is="views[name]" :active="route.name === name" :params="state.targetsByRoute[name] ?? {}"
          :task-id="state.targetsByRoute[name]?.task" />
      </section>
    </template>
  </Workspace>
</template>

<style>
.lifeos-native-route[hidden] { display: none !important; }
.lifeos-native-route { min-width: 0; }
</style>
