<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'

const choices = [
  ['default','Classic'], ['mint','Mint'], ['ocean','Ocean'],
  ['sunset','Sunset'], ['violet','Violet'], ['slate','Slate'],
] as const

export interface BoardInput { id: string; name: string; description: string; background: string }
const props = defineProps<{ apply(value: BoardInput, remove: boolean): Promise<boolean>; t(value: string): string; active:boolean; pending:boolean; error:string }>()
const dialog = ref<HTMLDialogElement>()
const nameField = ref<HTMLInputElement>()
const shown = ref(false)
const fields = ref<BoardInput>({ id:'',name:'',description:'',background:'default' })
const title = computed(() => fields.value.id ? props.t('Edit Board') : props.t('New Board'))
async function show() {
  await nextTick()
  if (props.active && shown.value && dialog.value?.isConnected && !dialog.value.open) dialog.value.showModal()
}
async function open(value: BoardInput) {
  fields.value = { ...value, background: choices.some(([id]) => id === value.background) ? value.background : 'default' }
  shown.value=true
  await show()
  nameField.value?.focus()
}
function close() { if(props.pending)return;shown.value=false;dialog.value?.close() }
async function apply(remove: boolean) {
  if (props.pending)return
  if (await props.apply({...fields.value},remove)) close()
}
watch(()=>props.active,active=>{if(active)void show();else dialog.value?.close()})
defineExpose({open})
</script>

<template>
  <dialog ref="dialog" class="board-modal" id="boardModal" aria-labelledby="boardModalTitle" :data-lifeos-draft="shown?'':undefined" @cancel.prevent="close" @click.self="close">
    <form class="board-form" :aria-busy="pending" id="boardForm" method="dialog" @submit.prevent="apply(false)">
      <div class="modal-header">
        <h3 id="boardModalTitle">{{ title }}</h3>
        <button type="button" class="icon-btn modal-close" id="closeBoardModal" :aria-label="t('Close')" :title="t('Close')" @click="close">×</button>
      </div>
      <label class="field">
        <span>{{ t('Board Name') }}</span>
        <input ref="nameField" v-model="fields.name" class="input" id="boardName" maxlength="60"
          :placeholder="t('My Project…')" autocomplete="off" required />
      </label>
      <label class="field">
        <span>{{ t('Description') }}</span>
        <textarea v-model="fields.description" class="input textarea" id="boardDescriptionInput" maxlength="500" rows="3"
          :placeholder="t('What is this board for?')" />
      </label>
      <fieldset class="background-field">
        <legend>{{ t('Board background') }}</legend>
        <div class="background-options">
          <label v-for="[key,label] in choices" :key="key" class="background-choice" :data-background="key">
            <input v-model="fields.background" type="radio" name="boardBackground" :value="key" /><span>{{ t(label) }}</span>
          </label>
        </div>
      </fieldset>
      <p v-if="error" role="alert">{{ error }}</p>
        <div class="modal-actions">
        <button type="button" class="btn-ghost btn-danger" id="deleteBoardBtn" :hidden="!fields.id" :disabled="pending" @click="apply(true)">{{ t('Delete Board') }}</button>
        <button type="submit" class="btn-primary" :disabled="pending">{{ t('Save') }}</button>
      </div>
    </form>
  </dialog>
</template>
