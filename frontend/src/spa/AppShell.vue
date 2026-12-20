<script setup lang="ts">
import type { Component } from 'vue'
import { useRoute } from 'vue-router'
import Workspace from '../views/workspace.vue'
import { useShellState } from './shell-state'

defineProps<{ todoView: Component | null; todoEnabled: boolean }>()
const route = useRoute()
const state = useShellState()
</script>

<template>
  <Workspace>
    <template v-if="todoEnabled && !state.nativeTodoFailed" #todo>
      <component :is="todoView" v-if="state.nativeTodoVisited && todoView" :active="route.name === 'todo'"
        :task-id="typeof route.query.task === 'string' ? route.query.task : undefined" />
    </template>
  </Workspace>
</template>
