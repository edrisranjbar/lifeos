<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import RichDocument from './RichDocument.vue'
import type { Translate } from './notepad-model'

type Summary = { id: string; created_at: string; event: string }
type Version = Summary & { note: {title: string; body: string; format?: string} }
type HistoryDoc = {note_id: string; title: string}
const props = defineProps<{
  active: boolean; activeId: string; t: Translate; prepare(): Promise<boolean>;
  restoreVersion(id: string): Promise<void>; date(value: string): string
}>()
const emit = defineEmits<{ failed:[message: string]; closed:[] }>()
const dialog = ref<HTMLDialogElement>()
const documents = ref<HistoryDoc[]>([])
const revisions = ref<Summary[]>([])
const documentId = ref('')
const selected = ref<Version>()
const status = ref('')
const more = ref(false)
const busy = ref(false)
const loading = ref(false)
let generation = 0
function errorMessage(error: unknown, fallback: string) { return error instanceof Error ? error.message : props.t(fallback) }
async function get<T>(params?: URLSearchParams): Promise<T> {
  const response = await fetch('/notepad-history.php' + (params ? '?' + params.toString() : ''),
    {cache:'no-store', headers:{Accept:'application/json'}, redirect:'error'})
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || props.t('Unable to load history.'))
  return data as T
}
async function load(before?: string) {
  const current = ++generation
  if (!before) { revisions.value = []; selected.value = undefined; more.value = false }
  if (!documentId.value) { loading.value = false; status.value = props.t('No saved versions yet.'); return }
  const params = new URLSearchParams({note:documentId.value})
  if (before) params.set('before',before)
  loading.value = true
  status.value = props.t('Loading…')
  try {
    const {revisions:next} = await get<{revisions:Summary[]}>(params)
    if (current !== generation) return
    revisions.value = before ? [...revisions.value, ...next] : next
    more.value = next.length === 50
    status.value = !revisions.value.length ? props.t('No saved versions yet.') : ''
  } catch (error) { if (current === generation) status.value = errorMessage(error, 'Unable to load history.') }
  finally { if (current === generation) loading.value = false }
}
async function pick(id:string) {
  const current = ++generation
  loading.value = true
  status.value = props.t('Loading…')
  try {
    const version = await get<Version>(new URLSearchParams({revision:id}))
    if (current !== generation) return
    selected.value = version
    status.value = props.date(version.created_at) + ' · ' + props.t('Tehran time')
  } catch (error) { if (current === generation) status.value = errorMessage(error, 'Unable to load history.') }
  finally { if (current === generation) loading.value = false }
}
async function open() {
  if (busy.value || dialog.value?.open) return
  const current = ++generation
  busy.value = true
  try {
    if (!await props.prepare()) throw new Error(props.t('Save failed. Copy your edits and reload before restoring.'))
    const data = await get<{documents:HistoryDoc[]}>()
    if (current !== generation || !props.active) return
    documents.value = data.documents
    documentId.value = data.documents.find(row => row.note_id === props.activeId)?.note_id ?? data.documents[0]?.note_id ?? ''
    await nextTick()
    if (current !== generation || !props.active || !dialog.value?.isConnected) return
    dialog.value.showModal()
    void load()
  } catch (error) { if (current === generation) emit('failed',errorMessage(error, 'Unable to load history.')) }
  finally { busy.value = false }
}
async function restore() {
  if (!selected.value || busy.value || loading.value ||
      !confirm(props.t('Restore this version? Your current version will remain in history.'))) return
  busy.value = true
  try { await props.restoreVersion(selected.value.id); dialog.value?.close() }
  catch (error) { status.value = errorMessage(error, 'Restore failed.') }
  finally { busy.value = false }
}
function reset(focus = true) {
  generation++
  loading.value = false
  if (focus && props.active) emit('closed')
}
watch(() => props.active, active => {
  if (!active) { reset(false); if (dialog.value?.open) dialog.value.close() }
})
onBeforeUnmount(() => reset(false))
defineExpose({open})
</script>

<template>
  <dialog ref="dialog" class="revision-dialog" aria-labelledby="revisionHeading"
    @cancel="busy && $event.preventDefault()" @close="reset()">
    <header><h2 id="revisionHeading">{{ t('Version history') }}</h2><button type="button" :disabled="busy" @click="dialog?.close()">{{ t('Close') }}</button></header>
    <p class="revision-help">{{ t('Preview a saved version. Restoring keeps your current text in history.') }}</p>
    <label for="revisionDocument">{{ t('Document') }}</label>
    <select id="revisionDocument" v-model="documentId" :disabled="busy" @change="load()">
      <option v-for="row in documents" :key="row.note_id" :value="row.note_id">{{ row.title || t('Untitled note') }}</option>
    </select>
    <div class="revision-layout">
      <div class="revision-list" :aria-label="t('Saved versions')">
        <button v-for="row in revisions" :key="row.id" type="button" :data-revision="row.id"
          :aria-pressed="selected?.id === row.id" :disabled="busy || loading" @click="pick(row.id)">{{ date(row.created_at) }}{{ row.event === 'deleted' ? ' · ' + t('Deleted') : '' }}</button>
        <button v-if="more" type="button" :disabled="busy || loading" @click="load(revisions.at(-1)?.id)">{{ t('Load older versions') }}</button>
      </div>
      <div class="revision-detail">
        <h3>{{ selected ? selected.note.title || t('Untitled note') : '' }}</h3>
        <RichDocument v-if="selected?.note.format === 'rich'" :body="selected.note.body" format="rich" input-id="notepadVersionInput" :active="false" :label="t('Version preview')" :t="t" />
        <textarea v-else readonly dir="auto" :aria-label="t('Version preview')" :value="selected?.note.body || ''"></textarea>
        <button type="button" class="revision-restore" :disabled="busy || loading || !selected" @click="restore">{{ t('Restore this version') }}</button>
      </div>
    </div>
    <p class="revision-status" role="status">{{ status }}</p>
  </dialog>
</template>
