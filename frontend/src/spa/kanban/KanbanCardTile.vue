<script setup lang="ts">
import {computed} from 'vue'
import {labelTextColor,safeLabelColor,type KanbanBoard,type KanbanCard,type KanbanColumn} from './model'
const props=defineProps<{board:KanbanBoard;column:KanbanColumn;card:KanbanCard;index:number;showProject:boolean;today:string;locale:string;disabled:boolean;t:(key:string,values?:Record<string,string|number>)=>string;dragging:boolean}>()
const emit=defineEmits<{open:[intent:'edit'|'move'|'goal'];remove:[];drag:[event:DragEvent];end:[]}>()
const priority=computed(()=>['low','medium','high'].includes(props.card.priority||'')?props.card.priority:'medium')
const labels=computed(()=>props.board.labelDefs.filter(label=>props.card.labelIds?.includes(label.id)))
const checklist=computed(()=>props.card.checklist??[])
const checked=computed(()=>checklist.value.filter(item=>item.done).length)
const due=computed(()=>/^\d{4}-\d{2}-\d{2}$/.test(props.card.dueDate||'')?props.card.dueDate!:'')
const dueText=computed(()=> {
  if(!due.value)return ''
  const date=new Date(due.value+'T12:00:00Z')
  return Number.isNaN(date.getTime())?due.value:new Intl.DateTimeFormat(props.locale,{day:'numeric',month:'long',timeZone:'UTC'}).format(date)
})
const dueClass=computed(()=>due.value && props.column.name.toLowerCase()!=='done'?(due.value===props.today?'due-today':due.value<props.today?'overdue':''):'')
function action(event:MouseEvent,intent:'edit'|'move'|'goal'|'delete') {
  const details=(event.currentTarget as HTMLElement).closest('details')
  if(details) details.open=false
  if(intent==='delete')emit('remove')
  else emit('open',intent)
}
</script>

<template>
  <article class="card" :class="{dragging}" :data-card-id="card.id" :data-board-id="board.id" :data-card-index="index"
      :draggable="!disabled" @click="emit('open','edit')" @dragstart.stop="emit('drag',$event)" @dragend.stop="emit('end')">
    <div class="card-header">
      <span :class="['priority-dot','priority-'+priority]" role="img" :title="t(priority+' priority')" :aria-label="t(priority+' priority')"/>
      <h3 class="card-title">
        <button type="button" class="native-card-title" :disabled="disabled" @click.stop="emit('open','edit')">{{ card.title || t('Untitled card') }}</button>
      </h3>
      <details class="card-menu" @click.stop @dragstart.stop.prevent>
        <summary :aria-label="t('Card actions')" :title="t('Card actions')">⋯</summary>
        <div class="card-actions-menu">
          <button type="button" data-action="edit" :disabled="disabled" @click="action($event,'edit')">{{ t('Edit card') }}</button>
          <button type="button" data-action="move" :disabled="disabled" @click="action($event,'move')">{{ t('Move to another project') }}</button>
          <button type="button" data-action="goal" :disabled="disabled" @click="action($event,'goal')">{{ t('Move to goal') }}</button>
          <button type="button" data-action="delete" class="menu-danger" :disabled="disabled" @click="action($event,'delete')">{{ t('Delete card') }}</button>
        </div>
      </details>
    </div>
    <span v-if="showProject" class="card-project" :title="t('Project')">{{ board.name }}</span>
    <p v-if="card.description" class="card-desc">{{ card.description }}</p>
    <div v-if="labels.length" class="card-meta"><div class="card-labels">
      <span v-for="label in labels" :key="label.id" class="label-tag" :style="{background:safeLabelColor(label.color),color:labelTextColor(label.color)}">{{ label.name }}</span>
    </div></div>
    <div v-if="due || checklist.length" class="card-details-meta">
      <span v-if="due" :class="['due-badge',dueClass]" :title="t('Due {date}',{date:due})">◷ {{ dueText }}</span>
      <span v-if="checklist.length" class="checklist-badge" :title="t('Checklist progress')">☑ {{ checked }}/{{ checklist.length }}</span>
    </div>
  </article>
</template>

<style scoped>
.native-card-title{background:none;color:inherit;border:0;text-align:start;padding:0;font:inherit;cursor:pointer;overflow-wrap:anywhere;width:100%}
.native-card-title:focus-visible{outline:2px solid currentColor;outline-offset:3px}
</style>
