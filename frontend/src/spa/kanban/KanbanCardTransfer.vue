<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { KanbanBoard, KanbanCard, KanbanColumn } from './model'
import { formatDate, number, type Translator } from './card-utils'
const props = defineProps<{
  mode:'move'|'goal'; card:KanbanCard; projects: KanbanBoard[]; source:KanbanColumn; disabled:boolean; t:Translator;
  proceed:(board:string,column:string)=>Promise<boolean>
}>()
const emit = defineEmits<{ cancel:[]; complete:[] }>()
const modal = ref<HTMLDialogElement>()
const board = ref('')
const column = ref('')
const saving = ref(false)
const error = ref('')
const columns = computed(() => props.projects.find(project=>project.id===board.value)?.columns ?? [])
const title = computed(() => props.t(props.mode==='goal'?'Move to goal':'Move to another project'))
const missing = computed(() => !props.projects.length ? props.t('Create another project first, then move this card.') : !columns.value.length ? props.t('Add a list to this project before moving a card.') : '')
const tasks = computed(() => (props.card.checklists?.flatMap(list=>list.items) ?? props.card.checklist ?? []).filter(item=>item.text.trim()).length)
const details = computed(() => [
  props.card.description?.trim() ? props.t('The description becomes the goal’s specific outcome.') : '',
  props.card.dueDate ? props.t('The due date ({date}) becomes the deadline.',{date:formatDate(props.card.dueDate)}) : props.t('No due date, so the goal starts without a deadline.'),
  tasks.value ? props.t('{count} checklist items become goal tasks.',{count:number(tasks.value)}) : props.t('No checklist items yet; add tasks in Goals.'),
].filter(Boolean))
watch(() => props.projects.map(project=>project.id).join(), () => {
  if (!props.projects.some(project=>project.id===board.value)) board.value = props.projects[0]?.id ?? ''
},{immediate:true})
watch(columns, items => {
  const same = items.find(item=>item.name.trim().toLowerCase()===props.source.name.trim().toLowerCase())
  if (!items.some(item=>item.id===column.value)) column.value = (same ?? items[0])?.id ?? ''
},{immediate:true})
watch(modal, async el => {
  await nextTick()
  if (el?.isConnected && !el.open) el.showModal()
},{flush:'post'})
function cancel() { if (!saving.value) { modal.value?.close(); emit('cancel') } }
async function submit() {
  if (props.disabled || saving.value || (props.mode==='move' && !column.value)) return
  saving.value = true
  error.value = ''
  try {
    if (await props.proceed(board.value,column.value)) { modal.value?.close(); emit('complete') }
    else error.value = props.t('Unable to move the card. Please try again.')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : props.t('Unable to move the card.')
  } finally { saving.value = false }
}
</script>
<template>
  <dialog ref="modal" class="move-card-modal" :id="mode==='goal'?'goalCardModal':'moveCardModal'" :aria-labelledby="mode==='goal'?'goalCardTitle':'moveCardTitle'" @cancel.prevent="cancel" @click.self="cancel">
    <form :id="mode==='goal'?'goalCardForm':'moveCardForm'" @submit.prevent="submit">
      <header><div><p class="move-card-kicker">{{ t('CARD ACTION') }}</p><h2 :id="mode==='goal'?'goalCardTitle':'moveCardTitle'">{{ title }}</h2></div><button type="button" :id="mode==='goal'?'closeGoalCard':'closeMoveCard'" :aria-label="t(mode==='goal'?'Close move to goal':'Close move card')" :disabled="saving" @click="cancel">×</button></header>
      <p :id="mode==='goal'?'goalCardSummary':'moveCardSummary'" class="move-card-summary" dir="auto">{{ card.title || t('Untitled card') }}</p>
      <template v-if="mode==='move'">
        <label class="field"><span>{{ t('Project') }}</span><select id="moveCardProject" v-model="board" class="input" required :disabled="saving||!projects.length"><option v-if="!projects.length" value="">{{ t('No other projects yet') }}</option><option v-for="project in projects" :key="project.id" :value="project.id">{{ project.name }}</option></select></label>
        <label class="field"><span>{{ t('List') }}</span><select id="moveCardList" v-model="column" class="input" required :disabled="saving||!columns.length"><option v-if="!columns.length" value="">{{ t('No lists available') }}</option><option v-for="list in columns" :key="list.id" :value="list.id">{{ list.name }}</option></select></label>
        <p class="move-card-hint">{{ t('The card’s details, checklists, labels and attachments move with it.') }}</p>
      </template>
      <template v-else>
        <ul id="goalCardDetails" class="goal-card-details"><li v-for="detail in details" :key="detail">{{ detail }}</li></ul>
        <p class="move-card-hint">{{ t('The card leaves this board and becomes a goal in Goals. Its priority, start date and labels carry over; comments and activity do not.') }}</p>
      </template>
      <p :id="mode==='goal'?'goalCardError':'moveCardError'" class="move-card-error" role="alert" :hidden="!(error||(mode==='move'&&missing))">{{ error || missing }}</p>
      <footer><button type="button" :id="mode==='goal'?'cancelGoalCard':'cancelMoveCard'" class="btn-ghost" :disabled="saving" @click="cancel">{{ t('Cancel') }}</button><button type="submit" :id="mode==='goal'?'confirmGoalCard':'confirmMoveCard'" class="btn-primary" :disabled="saving||disabled||(mode==='move'&&!column)">{{ t(saving?'Moving…':mode==='goal'?'Move to goal':'Move card') }}</button></footer>
    </form>
  </dialog>
</template>
