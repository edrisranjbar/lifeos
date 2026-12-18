<script setup>
import { nextTick, ref } from 'vue'

const props = defineProps({ tasks:{type:Array,required:true}, wizard:Boolean })
const emit = defineEmits(['change','editing'])
const { t, number } = window.lifeOsI18n
const editingId = ref(null), editText = ref(''), dragged = ref(null), target = ref(null), list = ref(null)
function update(id, patch) { emit('change',props.tasks.map(task => task.id === id ? {...task,...patch} : task)) }
function remove(id) { emit('change',props.tasks.filter(task => task.id !== id)) }
function reorder(from,to) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || to >= props.tasks.length || from === to) return
  const tasks = props.tasks.slice()
  tasks.splice(to,0,tasks.splice(from,1)[0])
  emit('change',tasks)
}
function startDrag(index,event) {
  dragged.value = index
  if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'move';event.dataTransfer.setData('text/plain',String(index)) }
}
function dragAt(index,event) {
  if (dragged.value === null) return
  event.preventDefault()
  target.value = index
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
}
function drop(index,event) {
  if (dragged.value === null) return
  event.preventDefault()
  reorder(dragged.value,index)
  stopDrag()
}
function stopDrag() { target.value = null; dragged.value = null }
function findRow(id) { return [...(list.value?.children || [])].find(row => row.dataset.id === String(id)) }
function edit(task) {
  editText.value = task.title
  editingId.value = task.id
  emit('editing',true)
  void nextTick(() => { const field = findRow(task.id)?.querySelector('.task-edit-input'); field?.focus(); field?.select() })
}
function finish(save) {
  const id = editingId.value, title = editText.value.trim()
  if (save && !title) {
    const field = findRow(id)?.querySelector('.task-edit-input'); field?.setCustomValidity(t('Enter a task title.'));field?.reportValidity();field?.focus()
    return
  }
  if (save) update(id,{title})
  editingId.value = null
  emit('editing',false)
  void nextTick(() => findRow(id)?.querySelector('.task-title-edit')?.focus())
}
function editKey(event) {
  if (event.isComposing || !['Escape','Enter'].includes(event.key)) return
  event.preventDefault()
  event.stopPropagation()
  finish(event.key === 'Enter')
}
</script>

<template>
  <ul ref="list" :id="wizard ? 'taskPreview' : 'tasksList'" :class="wizard ? 'task-preview' : 'tasks-list'">
    <li v-if="!tasks.length" :class="{'task-item':!wizard}" style="justify-content:center;color:var(--text-tertiary)">
      {{ t(wizard ? 'No tasks yet. Add at least one to make this goal actionable.' : 'No tasks yet.') }}
    </li>
    <li v-for="(task,index) in tasks" :key="task.id" :data-id="task.id" :data-task-index="index"
      :class="{'task-item':!wizard,done:!wizard && task.done,editing:editingId === task.id,dragging:dragged === index,'drag-over':target === index && dragged !== index}"
      @dragover="dragAt(index,$event)" @drop="drop(index,$event)" @dragend="stopDrag">
      <button type="button" class="task-drag" draggable="true" :data-drag-index="index" :aria-label="t('Drag checklist item {number} to reorder',{number:number(index + 1)})"
        :title="t('Drag to reorder')" @dragstart="startDrag(index,$event)">⠿</button>
      <input v-if="wizard" class="input task-edit-input" :data-i="index" maxlength="150" :aria-label="t('Checklist item {number}',{number:number(index + 1)})"
        :value="task.title" @input="update(task.id,{title:$event.target.value})">
      <template v-else>
        <input type="checkbox" :checked="task.done" :aria-label="t('Mark complete')" @change="update(task.id,{done:$event.target.checked})">
        <span class="task-title">
          <template v-if="editingId === task.id">
            <input v-model="editText" class="input task-edit-input" maxlength="150" :aria-label="t('Task title')"
              @input="$event.currentTarget.setCustomValidity('')" @keydown="editKey">
            <span class="task-edit-actions"><button type="button" @click="finish(true)">{{ t('Save') }}</button><button type="button" @click="finish(false)">{{ t('Cancel') }}</button></span>
          </template>
          <button v-else type="button" class="task-title-edit" :aria-label="t('Edit checklist item {number}',{number:number(index + 1)})" data-i18n-skip @click="edit(task)">{{ task.title }}</button>
        </span>
      </template>
      <span class="task-order-actions">
        <button type="button" data-move="-1" :data-action="wizard ? 'up' : undefined" :aria-label="t(wizard ? 'Move item up' : 'Move checklist item {number} up',{number:number(index + 1)})" :disabled="index === 0" @click="reorder(index,index - 1)">↑</button>
        <button type="button" data-move="1" :data-action="wizard ? 'down' : undefined" :aria-label="t(wizard ? 'Move item down' : 'Move checklist item {number} down',{number:number(index + 1)})" :disabled="index === tasks.length - 1" @click="reorder(index,index + 1)">↓</button>
        <button v-if="wizard" type="button" data-action="remove" :aria-label="t('Remove item')" @click="remove(task.id)">×</button>
      </span>
      <button v-if="!wizard" type="button" class="task-remove" :aria-label="t('Remove')" @click="remove(task.id)">×</button>
    </li>
  </ul>
</template>
