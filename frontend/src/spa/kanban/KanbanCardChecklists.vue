<script setup lang="ts">
import { nextTick, ref } from 'vue'
import type { KanbanChecklist } from './model'
import { hidePopover, newId, showAt, type Translator } from './card-utils'

type Composer = {text:string;open:boolean}
const props = defineProps<{
  lists: KanbanChecklist[]; composers: Record<string,Composer>; title: string; t: Translator; disabled: boolean
}>()
const emit = defineEmits<{ change:[]; 'update:title':[title:string]; toggle:[open:boolean] }>()
const menu = ref<HTMLElement>()
const root = ref<HTMLElement>()
const anchor = ref<HTMLElement>()
const titleInput = ref<HTMLInputElement>()
const invalid = ref(false)
function open(trigger?: HTMLElement) {
  if (!menu.value) return
  anchor.value = trigger
  invalid.value = false
  showAt(menu.value,trigger)
  titleInput.value?.focus()
  titleInput.value?.select()
}
function close() { hidePopover(menu.value); anchor.value?.focus(); emit('toggle',false) }
function find(id: string, selector: string) {
  const el = Array.from(root.value?.querySelectorAll<HTMLElement>('.named-checklist') ?? [])
    .find(section => section.dataset.checklist === id)
  return el?.querySelector<HTMLElement>(selector)
}
function percent(list: KanbanChecklist) {
  return list.items.length ? Math.round(100*list.items.filter(item=>item.done).length/list.items.length) : 0
}
function composer(id: string) {
  return props.composers[id] ?? (props.composers[id] = { text:'',open:false })
}
async function openComposer(id: string) {
  composer(id).open = true
  await nextTick()
  find(id,'.checklist-item-composer textarea')?.focus()
}
async function closeComposer(id: string) {
  Object.assign(composer(id),{text:'',open:false})
  await nextTick()
  find(id,'.checklist-open-add')?.focus()
}
async function createList() {
  if (props.disabled) return
  const title = props.title.trim()
  if (!title) { invalid.value = true; titleInput.value?.focus(); return }
  const id = newId()
  props.lists.push({id,title,items:[]})
  emit('change')
  emit('update:title',props.t('Checklist'))
  close()
  await openComposer(id)
  find(id,'textarea')?.scrollIntoView?.({block:'nearest'})
}
function removeList(list: KanbanChecklist) {
  if (props.disabled || !confirm(props.t('Delete checklist "{value0}" and its items?', {value0:list.title}))) return
  props.lists.splice(props.lists.indexOf(list),1)
  delete props.composers[list.id]
  emit('change')
}
function addItem(list: KanbanChecklist) {
  if (props.disabled) return
  const input = composer(list.id)
  const text = input.text.trim()
  if (!text) return
  list.items.push({id:newId(),text,done:false})
  input.text = ''
  emit('change')
  void openComposer(list.id)
}
defineExpose({open,close})
</script>

<template>
  <section id="cardChecklistSection" class="trello-checklist" :aria-label="t('Card checklists')" :hidden="!lists.length">
    <div id="cardChecklist" ref="root">
      <section v-for="list in lists" :key="list.id" class="named-checklist" :data-checklist="list.id">
        <div class="trello-section-heading">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 3 3 5-6"/></svg>
          <input v-model="list.title" class="checklist-name" maxlength="60" :aria-label="t('Checklist title')" @change="list.title=list.title.trim() || t('Checklist'); emit('change')" />
          <button type="button" class="delete-checklist" :disabled="disabled" @click="removeList(list)">{{ t('Delete') }}</button>
        </div>
        <div class="checklist-progress-row"><span>{{ percent(list) }}%</span><progress max="100" :value="percent(list)" :aria-label="t('{value0}: {value1} of {value2} complete',{value0:list.title,value1:list.items.filter(item=>item.done).length,value2:list.items.length})" /></div>
        <div class="checklist-items">
          <div v-for="(item,index) in list.items" :key="item.id" class="checklist-item">
            <input v-model="item.done" type="checkbox" :aria-label="t('Complete {value0}',{value0:item.text})" :disabled="disabled" @change="emit('change')" />
            <input v-model="item.text" class="input" maxlength="120" :aria-label="t('Checklist item')" @change="item.text=item.text.trim()||t('Untitled item'); emit('change')" />
            <button type="button" class="checklist-remove-item" :aria-label="t('Remove {value0}',{value0:item.text})" :disabled="disabled" @click="list.items.splice(index,1); emit('change')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/></svg></button>
          </div>
        </div>
        <button type="button" class="checklist-open-add" :hidden="composer(list.id).open" @click="openComposer(list.id)">{{ t('Add an item') }}</button>
        <div class="checklist-item-composer" :hidden="!composer(list.id).open">
          <textarea v-model="composer(list.id).text" class="input" rows="2" maxlength="120" :aria-label="t('New item in {value0}',{value0:list.title})" :placeholder="t('Add an item…')" @keydown.enter.exact.prevent="addItem(list)" @keydown.esc.stop.prevent="closeComposer(list.id)" />
          <div><button type="button" class="btn-primary" :disabled="disabled" @click="addItem(list)">{{ t('Add') }}</button><button type="button" class="btn-ghost" @click="closeComposer(list.id)">{{ t('Cancel') }}</button></div>
        </div>
      </section>
    </div>
  </section>
  <div id="cardChecklistMenu" ref="menu" class="card-checklist-menu" popover="auto" role="dialog" aria-labelledby="cardChecklistMenuTitle" @toggle="emit('toggle', ($event as ToggleEvent).newState === 'open')">
    <header><h3 id="cardChecklistMenuTitle">{{ t('Add checklist') }}</h3><button type="button" id="closeCardChecklistMenu" :aria-label="t('Close Add checklist')" @click="close"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>
    <label class="field"><span>{{ t('Title') }}</span><input ref="titleInput" id="newChecklistTitle" class="input" maxlength="60" :value="title" autocomplete="off" @input="emit('update:title',($event.target as HTMLInputElement).value);invalid=false" @keydown.enter.prevent="createList" /></label>
    <p id="checklistTitleError" role="alert" :hidden="!invalid">{{ t('Enter a checklist title.') }}</p>
    <button type="button" id="createChecklistBtn" class="date-picker-save" :disabled="disabled" @click="createList">{{ t('Add') }}</button>
  </div>
</template>
