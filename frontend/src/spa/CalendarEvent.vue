<script setup lang="ts">
defineProps<{
  kind: 'day-task' | 'calendar-event' | 'schedule-task'
  title: string
  board: string
  column: string
  label: string
  accessibleLabel: string
  time: string
  status: string
  datetime: string
  color: string
  completed: boolean
  overdue: boolean
}>()
defineEmits<{ open: [] }>()
</script>

<template>
  <button type="button" :class="[kind, {completed, overdue}]" :style="{'--board-color': color}" :title="label" :aria-label="accessibleLabel" @click="$emit('open')">
    <template v-if="kind === 'calendar-event'">
      <span v-if="time" class="event-time">{{ time }}</span>
      <span class="event-title">{{ title }}</span>
    </template>
    <template v-else>
      <span v-if="kind === 'day-task'" class="board-dot"></span>
      <time v-else :datetime="datetime">{{ time }}</time>
      <div><strong>{{ title }}</strong><small>{{ board }} · {{ kind === 'day-task' ? time : column }}</small></div>
      <span v-if="kind === 'schedule-task'" class="task-status">{{ status }}</span>
    </template>
  </button>
</template>
