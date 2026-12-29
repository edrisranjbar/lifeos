<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import css from '../../../public_html/notepad/static/style.css?raw'
import { scopeKnowledge } from './knowledge/scoped-style'
import { FONTS, SIZES, richPlainText } from './knowledge/rich-format'
import { htmlDocument } from './knowledge/notepad-model'
import { noteDirection } from './knowledge/markdown'
import { hasNotes, newNote, normalizeBook, NOTEPAD, parseJSON,
  type Note, type NoteBook, type Sort } from './knowledge/notepad-model'
import NotepadHistory from './knowledge/NotepadHistory.vue'
import VoiceDictation from './knowledge/VoiceDictation.vue'
import RichDocument from './knowledge/RichDocument.vue'
import NotepadShare from './knowledge/NotepadShare.vue'

const props = defineProps<{active:boolean; params:Record<string,string>}>()
const root = ref<HTMLElement>()
const pageHeader = ref<HTMLElement>()
const input = ref<HTMLTextAreaElement>()
const rich = ref<InstanceType<typeof RichDocument>>()
const plainText = ref('')
const imageInput=ref<HTMLInputElement>()
function onImage(event:Event){const field=event.target as HTMLInputElement;const file=field.files?.[0];if(file)void rich.value?.insertImage(file);field.value=''}
const toggle = ref<HTMLButtonElement>()
const historyToggle = ref<HTMLButtonElement>()
const shareToggle = ref<HTMLButtonElement>()
const share = ref<InstanceType<typeof NotepadShare>>()
const history = ref<InstanceType<typeof NotepadHistory>>()
const state = ref<NoteBook>()
type BrowserStore = NonNullable<Window['appStorage']>
type HistoryStore = BrowserStore & {
  getItem(key: string):string | null; getRevision(key: string):string | null;
  writeChecked(key: string,value: string,revision: string | null):Promise<string>;
  mutateItem(key: string,
  action: (context: {csrf: string; revision: string | null}) => Promise<Record<string, unknown>>):Promise<unknown> }
type Locale = NonNullable<Window['lifeOsI18n']> & { t(key:string, values?:Record<string,unknown>):string; number(n: number): string; locale(fallback?:string): string }
const i18n = window.lifeOsI18n as Locale | undefined
const store = () => window.appStorage as HistoryStore | undefined
const t = (key:string, values?:Record<string,unknown>) => i18n?.t(key, values) ?? key
const number = (value:number) => i18n?.number(value) ?? String(value)
const failed = ref(false)
const dirty = ref(false)
const saving = ref(false)
const conflicted = ref(false)
const restoring = ref(false)
const saveError = ref('')
const query = ref('')
const filtersOpen = ref(false)
const noteMenu = ref('')
const outlineOpen = ref(true)
const sharedOpen = ref(false)
const sharedLoading = ref(false)
const sharedError = ref('')
const sharedNotes = ref<{id:string; mode:'read'|'edit';title:string}[]>([])
async function loadShared() {
  sharedOpen.value = !sharedOpen.value
  if (!sharedOpen.value) return
  sharedLoading.value=true;sharedError.value='';sharedNotes.value=[]
  try {
    const bootstrap=await fetch('/shared-note.php',{cache:'no-store',credentials:'same-origin',redirect:'error',headers:{Accept:'application/json'}})
    if(!bootstrap.ok)throw Error()
    const {csrf,authenticated}=await bootstrap.json()
    if(!authenticated)throw Error()
    const result=await fetch('/shared-note.php',{method:'POST',cache:'no-store',credentials:'same-origin',redirect:'error',headers:{Accept:'application/json','Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({action:'list'})})
    if(!result.ok)throw Error()
    sharedNotes.value=(await result.json()).notes
  } catch {sharedError.value=t('Unable to load shared notes.')}
  finally {sharedLoading.value=false}
}
const outline = ref<{position:number;level:number;label:string}[]>([])
const caret = ref(0)
const media = matchMedia('(max-width:760px)')
const mobile = ref(media.matches)
let sidebarPreference = false
try { sidebarPreference = localStorage.getItem('lifeos-notepad-sidebar') === 'open' } catch { /* Optional UI preference. */ }
const sidebar = ref(!mobile.value && sidebarPreference)
const fullscreen = ref(false)
const headerHeight = ref(0)
const drag = ref('')
const dragOver = ref('')
let stopped = false
let styles:HTMLStyleElement | undefined
let observer:ResizeObserver | undefined
let timer:number | undefined
let snapshot:string | null = null
let revision:string | null = null
let pending = 0
let writes:Promise<boolean> = Promise.resolve(true)

const note = computed(() => state.value?.notes.find(row => row.id === state.value?.activeId))
const body = computed(() => note.value?.body ?? '')
const format = computed(() => note.value?.format ?? 'markdown')
const direction = computed(() => noteDirection(format.value==='rich'?richPlainText(body.value):body.value))
const notice = computed(() => saveError.value || t(saving.value ? 'Saving…' : 'Saved'))
const saveState = computed(() => saveError.value ? 'failed' : saving.value ? 'saving' : 'saved')
const titleFor = (row:Note) => row.title.trim() || t('Untitled note')
const tabs = computed(() => {
  const notes = [...(state.value?.notes ?? [])]
  if (state.value?.sort === 'title') notes.sort((a,b) => titleFor(a).localeCompare(titleFor(b),undefined,{sensitivity:'base'}))
  if (state.value?.sort === 'recent') notes.sort((a,b) => b.updatedAt - a.updatedAt)
  return notes
})
const matched = (row:Note) => `${row.title}\n${row.format==='rich'?richPlainText(row.body):row.body}`.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())
const writingStats = computed(() => {
  const text = format.value === 'html' ? body.value : plainText.value
  const words = text.trim() ? text.trim().split(/\s+/u).length : 0
  return t('{words} words · {characters} characters',{words:number(words),characters:number(Array.from(text).length)}) +
    (words ? t(' · {minutes} min read',{minutes:number(Math.max(1, Math.round(words/220)))}) : '')
})
const cursor = computed(() => {
  const lines = body.value.slice(0,caret.value).split('\n')
  return t('Ln {line}, Col {column}',{line:number(lines.length), column:number(Array.from(lines.at(-1) ?? '').length+1)})
})
function historyDate(value:string) {
  const dates = (window as Window & {lifeOsDates?: {timezone():string; calendar():string}}).lifeOsDates
  return new Intl.DateTimeFormat(i18n?.locale('en-GB'),{dateStyle:'medium', timeStyle:'medium', timeZone:dates?.timezone(), calendar:dates?.calendar()}).format(new Date(value))
}
function setSidebar(open:boolean, remember = false) {
  sidebar.value = open
  if (remember && !mobile.value) {
    sidebarPreference = open
    try { localStorage.setItem('lifeos-notepad-sidebar',open ? 'open' : 'closed') } catch { /* Optional. */ }
  }
}
function closeSidebar() { setSidebar(false); noteMenu.value = ''; toggle.value?.focus() }
function toggleFilters() {
  filtersOpen.value = !filtersOpen.value
  if(!filtersOpen.value)query.value = ''
  else void nextTick(()=>document.getElementById('noteSearch')?.focus())
}
function toggleNoteMenu(id:string) { noteMenu.value = noteMenu.value === id ? '' : id }
function closeNoteMenu(event:PointerEvent) {
  if(noteMenu.value && !(event.target as Element | null)?.closest?.('.note-tab-options'))noteMenu.value = ''
}
function goToHeading(position:number) {
  if (mobile.value) closeSidebar()
  void nextTick(()=>rich.value?.jumpToHeading(position))
}
function mediaChange() {
  mobile.value = media.matches
  setSidebar(!mobile.value && sidebarPreference)
}
function windowKey(event:KeyboardEvent) {
  if (!props.active || event.key !== 'Escape') return
  if (noteMenu.value) {noteMenu.value='';return}
  if (mobile.value && sidebar.value) closeSidebar()
}
function fullscreenChange() { fullscreen.value = document.fullscreenElement === root.value }
async function toggleFullscreen() {
  try {
    if (fullscreen.value) await document.exitFullscreen()
    else await root.value?.requestFullscreen()
  } catch { saveError.value = t('Fullscreen unavailable in this browser.') }
}
function updateCaret() { caret.value = input.value?.selectionStart ?? 0 }
function focusEditor() { void nextTick(() => format.value === 'html' ? input.value?.focus() : rich.value?.focus()) }
function warnConflict() {
  conflicted.value = true
  saveError.value = t('This document changed elsewhere. Copy your edits and reload.')
}
function markDirty() {
  dirty.value = true
  saving.value = true
  if (!conflicted.value) saveError.value = ''
}
function schedule() {
  markDirty()
  clearTimeout(timer)
  timer = window.setTimeout(() => { void save() },220)
}
async function save() {
  clearTimeout(timer)
  const storage = store()
  if (!storage || !state.value || conflicted.value) return false
  if (!dirty.value) return await writes
  const next = JSON.stringify(state.value)
  pending++
  const appended = writes.then(async () => {
    try {
      if (conflicted.value) return false
      if (next !== snapshot) {
        revision = await storage.writeChecked(NOTEPAD, next, revision)
        snapshot = next
      }
      if (JSON.stringify(state.value) === next) {
        dirty.value = false
        saveError.value = ''
      }
      return true
    } catch (error) {
      if ((error as {stateConflict?:boolean})?.stateConflict) warnConflict()
      else saveError.value = t('Save failed')
      return false
    } finally {
      pending--
      saving.value = pending > 0 || (dirty.value && !saveError.value)
    }
  })
  writes = appended
  return appended
}
function adopt(preferred?:string) {
  const storage = store()
  if (!storage) return
  const raw = storage.getItem(NOTEPAD)
  state.value = normalizeBook(parseJSON(raw), t, parseJSON(storage.getItem('edi_notes_v1')), preferred)
  revision = storage.getRevision(NOTEPAD)
  snapshot = raw
}
function adoptClean() {
  const storage = store()
  if (!storage || !state.value || !props.active || dirty.value || pending || conflicted.value) return
  if (storage.getRevision(NOTEPAD) !== revision && hasNotes(parseJSON(storage.getItem(NOTEPAD)))) adopt(state.value.activeId)
}
async function restoreVersion(id:string) {
  const storage = store()
  if (!storage || !await save()) throw Error(t('Save failed. Copy your edits and reload before restoring.'))
  const pinned = revision
  if (storage.getRevision(NOTEPAD) !== pinned) throw Error(t('This document changed elsewhere. Copy your edits and reload.'))
  pending++
  restoring.value = true
  try {
    await storage.mutateItem(NOTEPAD,async ({csrf, revision:current}) => {
      if (current !== pinned) throw Error(t('This document changed elsewhere. Copy your edits and reload.'))
      const response = await fetch('/notepad-history.php',{method:'POST',redirect:'error',
        headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
        body:JSON.stringify({revision:id,expectedRevision:current})})
      const value = await response.json()
      if (!response.ok) throw Object.assign(Error(value.error || t('Restore failed.')), {stateConflict: response.status === 409})
      return value
    })
    adopt()
  } finally { pending--; restoring.value = false }
}
function openNote(id:string) {
  if (!state.value || conflicted.value || !state.value.notes.some(row => row.id === id)) return
  caret.value = 0
  noteMenu.value = ''
  if (state.value.activeId !== id) { state.value.activeId = id; markDirty(); void save() }
  if (mobile.value) closeSidebar()
}
function createNote() {
  if (!state.value || conflicted.value) return
  query.value = ''
  const row = newNote(t('Untitled note'))
  state.value.notes.push(row)
  state.value.sort = 'manual'
  openNote(row.id)
  focusEditor()
}
function touch() { if (note.value) note.value.updatedAt = Date.now() }
function renameTab(row:Note) {
  if (conflicted.value) return
  const title = prompt(t('Rename note'),row.title)?.trim()
  if (!title) return
  row.title = title.slice(0,100); row.updatedAt = Date.now()
  markDirty(); void save()
}
function inputTitle(event:Event) {
  if (!note.value) return
  note.value.title = (event.target as HTMLInputElement).value
  touch(); schedule()
}
function inputBody(event:Event) {
  if (!note.value) return
  note.value.body = (event.target as HTMLTextAreaElement).value
  touch(); updateCaret(); schedule()
}
function editBody(value:string) {
  if (!note.value) return
  note.value.body = value
  if(note.value.format!=='html')note.value.format='rich'
  touch(); schedule()
}
watch(()=>note.value?.id,()=>{outline.value = []; outlineOpen.value = true; noteMenu.value = ''})
function chooseSort(event:Event) {
  if (!state.value || conflicted.value) return
  state.value.sort = (event.target as HTMLSelectElement).value as Sort
  markDirty(); void save()
}
function deleteNote(id:string) {
  if (!state.value || state.value.notes.length <= 1 || conflicted.value) return
  const from = state.value.notes.findIndex(row => row.id === id)
  if (from < 0 || !confirm(t('Delete this note? This cannot be undone.'))) return
  state.value.notes.splice(from,1)
  if (state.value.activeId === id) state.value.activeId = state.value.notes[Math.max(0,from-1)].id
  markDirty(); void save()
}
function reorder(id:string, to:number) {
  if (!state.value || state.value.sort !== 'manual' || conflicted.value) return
  const notes = state.value.notes
  const from = notes.findIndex(row => row.id === id)
  if (from < 0 || to < 0 || to >= notes.length || from === to) return
  const [row] = notes.splice(from,1)
  notes.splice(to,0,row)
  markDirty(); void save()
}
function dragStart(event:DragEvent, id:string) {
  if (state.value?.sort !== 'manual' || !event.dataTransfer || conflicted.value) return
  drag.value = id
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain',id)
}
function dragTarget(event:DragEvent,id:string) {
  if (!drag.value || drag.value === id) return
  event.preventDefault()
  dragOver.value = id
}
function dragEnd() { drag.value = ''; dragOver.value = '' }
function drop(event:DragEvent,id:string) {
  if (!drag.value || drag.value === id || !state.value) return
  event.preventDefault()
  reorder(drag.value,state.value.notes.findIndex(row => row.id === id))
  dragEnd()
}
async function prepareShare() {
  if (!state.value) return false
  if (!hasNotes(parseJSON(snapshot))) markDirty()
  return save()
}
function exportNote() {
  if (!note.value) return
  const html = format.value !== 'markdown'
  if(format.value==='rich'&&!rich.value?.isReady()){saveError.value=t('Unable to load workspace data.');return}
  const outgoing=format.value==='rich'?htmlDocument(rich.value?.exportHTML()??''):body.value
  const url = URL.createObjectURL(new Blob([outgoing],{type:html ? 'text/html;charset=utf-8' : 'text/markdown;charset=utf-8'}))
  const link = document.createElement('a')
  link.href = url
  link.download = titleFor(note.value).replace(/[\\/:*?"<>|]/g,'-') + (html ? '.html' : '.md')
  link.click()
  setTimeout(() => URL.revokeObjectURL(url),1000)
}
function replaceSelection(value:string, start:number,end:number,selectStart?:number,selectEnd?:number) {
  const field = input.value
  if (!field) return
  field.focus()
  field.setSelectionRange(start,end)
  let nativeUndo = false
  try { nativeUndo = document.execCommand('insertText',false,value) } catch { /* Fallback to the standard selection API. */ }
  if (!nativeUndo) field.setRangeText(value,start,end,'end')
  if (note.value?.body !== field.value) editBody(field.value)
  if (selectStart !== undefined) field.setSelectionRange(selectStart,selectEnd ?? selectStart)
  updateCaret()
}
function markdownFormat(kind:string) { rich.value?.format(kind) }
function keyEdit(event:KeyboardEvent) {
  const field = input.value
  if (!field || event.isComposing) return
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault(); void save()
  }
  if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault(); replaceSelection('  ',field.selectionStart,field.selectionEnd)
  }
}
function dictate(text:string) {
  if (format.value !== 'html') { rich.value?.dictate(text); return }
  const field = input.value
  if (!field) return
  const start = field.selectionStart, end = field.selectionEnd
  const before = field.value.slice(0,start), after = field.value.slice(end)
  replaceSelection((before && !/\s$/.test(before) ? ' ' : '') + text + (after && !/^\s/.test(after) ? ' ' : ''),start,end)
}
watch(() => props.active, active => {
  if (active) void store()?.sync().then(adoptClean).catch(() => {})
  else {
    dragEnd()
    if (document.fullscreenElement === root.value) void document.exitFullscreen().catch(() => {})
  }
})
onMounted(async () => {
  styles = document.createElement('style')
  styles.textContent = scopeKnowledge(css,'notepad')
  document.head.append(styles)
  document.addEventListener('fullscreenchange',fullscreenChange)
  document.addEventListener('keydown',windowKey)
  document.addEventListener('pointerdown',closeNoteMenu)
  media.addEventListener('change',mediaChange)
  window.addEventListener('app-storage-change',adoptClean)
  try {
    await window.appStorageReady
    if (stopped) return
    if (!store()) throw new Error('Notepad state unavailable')
    adopt()
    await nextTick()
    if (stopped || !pageHeader.value || !globalThis.ResizeObserver) return
    observer = new ResizeObserver(([row]) => { headerHeight.value = row?.target.getBoundingClientRect().height ?? 0 })
    observer.observe(pageHeader.value)
  } catch { if (!stopped) failed.value = true }
})
onBeforeUnmount(() => {
  stopped = true
  clearTimeout(timer)
  document.removeEventListener('fullscreenchange',fullscreenChange)
  document.removeEventListener('keydown',windowKey)
  document.removeEventListener('pointerdown',closeNoteMenu)
  window.removeEventListener('app-storage-change',adoptClean)
  media.removeEventListener('change',mediaChange)
  observer?.disconnect()
  styles?.remove()
})
</script>

<template>
<div ref="root" class="lifeos-spa-notepad" :data-lifeos-draft="dirty || restoring ? 'true' : undefined">
  <p v-if="failed" role="alert">{{ t('Unable to load workspace data.') }}</p>
  <p v-else-if="!state || !note" role="status">{{ t('Loading…') }}</p>
  <main v-else class="app" :inert="restoring" :class="{'sidebar-closed': !sidebar}" :style="{'--notepad-header-height': headerHeight ? headerHeight + 'px' : undefined}">
    <header ref="pageHeader" class="page-header">
      <div class="page-title">
        <button type="button" id="toggleNotes" ref="toggle" @click="setSidebar(!sidebar, true)" class="sidebar-toggle" aria-controls="notesSidebar" :aria-expanded="sidebar" :aria-label="t(sidebar ? 'Close notes sidebar' : 'Open notes sidebar')" :title="t(sidebar ? 'Close notes sidebar' : 'Open notes sidebar')"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></svg></button>
        <span class="document-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6M8 13h8M8 17h6"/></svg></span>
        <div class="document-identity"><label class="sr-only" for="noteTitle">{{ t('Note name') }}</label><input id="noteTitle" :value="note.title" @input="inputTitle" @blur="save" class="note-title-input" dir="auto" maxlength="100" :placeholder="t('Untitled note')" autocomplete="off"><span class="save-status" id="saveStatus" role="status" :data-state="saveState">{{ notice }}</span></div>
      </div>
      <div class="header-actions">
        <button type="button" id="shareNote" ref="shareToggle" class="document-action share-note-button" @click="share?.open()" aria-haspopup="dialog" :aria-label="t('Share note')" :title="t('Share note')"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m9 10 6-4m-6 8 6 4"/></svg><span>{{ t('Share') }}</span></button>
        <button type="button" id="noteHistory" ref="historyToggle" @click="history?.open()" class="document-action" :title="t('Version history')" :aria-label="t('Version history')" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5l3 2"/></svg><span>{{ t('Version history') }}</span></button>
        <button type="button" id="fullscreenNote" class="document-action" :aria-pressed="fullscreen" :title="t(fullscreen ? 'Exit fullscreen' : 'Fullscreen')" :aria-label="t(fullscreen ? 'Exit fullscreen' : 'Fullscreen')" @click="toggleFullscreen"><svg viewBox="0 0 24 24" aria-hidden="true"><path v-if="!fullscreen" d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/><path v-else d="M4 9h5V4m11 5h-5V4M9 20v-5H4m11 5v-5h5"/></svg><span>{{ t(fullscreen ? 'Exit fullscreen' : 'Fullscreen') }}</span></button>
      </div>
    </header>
    <section class="notepad-workspace">
      <button id="notesBackdrop" class="notes-backdrop" type="button" tabindex="-1" :aria-label="t('Close notes sidebar')" :hidden="!(sidebar && mobile)" @click="closeSidebar"></button>
      <aside id="notesSidebar" class="notes-sidebar" :hidden="!sidebar" :aria-label="t('Saved notes')">
        <div class="notes-sidebar-heading">
          <h2>{{ t('Document tabs') }}</h2>
          <div class="notes-sidebar-tools">
            <button type="button" class="sidebar-tool" :title="t('Search and sort notes')" :aria-label="t('Search and sort notes')" :aria-expanded="filtersOpen" aria-controls="noteFilters" @click="toggleFilters"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg></button>
            <button type="button" class="new-note-btn" id="newNoteBtn" @click="createNote" :title="t('New note')" :aria-label="t('New note')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
            <button type="button" class="sidebar-tool hide-note-tabs" :title="t('Close notes sidebar')" :aria-label="t('Close notes sidebar')" @click="closeSidebar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6M8 12h13"/></svg></button>
          </div>
        </div>
        <div class="notes-filters" id="noteFilters" :hidden="!filtersOpen">
          <label class="sr-only" for="noteSearch">{{ t('Search notes') }}</label><input type="search" id="noteSearch" v-model="query" class="note-search" :placeholder="t('Search notes')" autocomplete="off">
          <label class="sr-only" for="noteSort">{{ t('Sort by') }}</label>
          <select id="noteSort" :value="state.sort" @change="chooseSort" class="note-sort" :aria-label="t('Sort by')">
            <option value="manual">{{ t('Custom order') }}</option><option value="title">{{ t('Name') }}</option><option value="recent">{{ t('Recently edited') }}</option>
          </select>
        </div>
        <ol class="note-tabs" id="noteTabs" :aria-label="t('Document tabs')">
          <li v-for="(row, index) in tabs" :key="row.id" class="note-tab"
            :class="{active: row.id === note.id, dragging: drag === row.id, 'drag-over': dragOver === row.id}"
            :data-note-id="row.id" :hidden="!matched(row)" :draggable="state.sort === 'manual'"
            @dragstart="dragStart($event, row.id)" @dragover="dragTarget($event, row.id)" @drop="drop($event, row.id)" @dragend="dragEnd">
            <div class="note-tab-row">
              <button type="button" class="note-tab-open" :data-open-note="row.id" :aria-current="row.id === note.id ? 'page' : 'false'"
                :title="titleFor(row)" @click="openNote(row.id)" @dblclick="renameTab(row)">
                <svg class="note-tab-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4"/></svg>
                <span class="note-tab-name" :dir="noteDirection(titleFor(row))">{{ titleFor(row) }}</span>
              </button>
              <button type="button" class="note-tab-options" :data-note-options="row.id" :aria-label="t('Tab options') + ': ' + titleFor(row)" :title="t('Tab options')" :aria-expanded="noteMenu === row.id" @click="toggleNoteMenu(row.id)"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.25"/><circle cx="12" cy="12" r="1.25"/><circle cx="12" cy="19" r="1.25"/></svg></button>
            </div>
            <div v-if="noteMenu === row.id" class="note-tab-menu note-tab-options">
              <button type="button" @click="noteMenu = ''; renameTab(row)">{{ t('Rename') }}</button>
              <button type="button" data-move-note="up" :data-note-id="row.id" :aria-label="t('Move {name} up', {name: titleFor(row)})" :disabled="state.sort !== 'manual' || index === 0" @click="noteMenu = ''; reorder(row.id,index-1)">{{ t('Move {name} up', {name:titleFor(row)}) }}</button>
              <button type="button" data-move-note="down" :data-note-id="row.id" :aria-label="t('Move {name} down', {name: titleFor(row)})" :disabled="state.sort !== 'manual' || index === tabs.length - 1" @click="noteMenu = ''; reorder(row.id,index+1)">{{ t('Move {name} down', {name:titleFor(row)}) }}</button>
              <button type="button" :data-delete-note="row.id" :aria-label="t('Delete {name}', {name: titleFor(row)})" :disabled="tabs.length <= 1" @click="noteMenu = ''; deleteNote(row.id)">{{ t('Delete') }}</button>
            </div>
            <div v-if="row.id === note.id && outline.length" class="note-outline">
              <button type="button" class="outline-toggle" :aria-expanded="outlineOpen" @click="outlineOpen = !outlineOpen"><svg viewBox="0 0 24 24" aria-hidden="true" :class="{collapsed: !outlineOpen}"><path d="m7 10 5 5 5-5"/></svg>{{ t('Document outline') }}</button>
              <ol v-if="outlineOpen" class="outline-entries">
                <li v-for="entry in outline" :key="entry.position"><button type="button" :style="{'--outline-depth':Math.min(3,entry.level-1)}" :title="entry.label" :dir="noteDirection(entry.label)" @click="goToHeading(entry.position)">{{ entry.label }}</button></li>
              </ol>
            </div>
          </li>
        </ol>
        <p id="noNoteMatches" class="no-note-matches" :hidden="tabs.some(matched)">{{ t('No notes found.') }}</p>
        <section class="shared-notes-list">
          <button type="button" class="outline-toggle" :aria-expanded="sharedOpen" @click="loadShared"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>{{ t('Shared with me') }}</button>
          <div v-if="sharedOpen">
            <p v-if="sharedLoading" role="status">{{ t('Loading.') }}</p>
            <p v-else-if="sharedError" role="alert">{{ sharedError }}</p>
            <p v-else-if="!sharedNotes.length">{{ t('No shared notes.') }}</p>
            <ul v-else><li v-for="row in sharedNotes" :key="row.id"><a :href="'/shared-note#id='+encodeURIComponent(row.id)" target="_blank" rel="noopener noreferrer" dir="auto">{{ row.title || t('Untitled note') }}</a><small>{{ row.mode==='edit' ? t('Full access (edit this note)') : t('Read only') }}</small></li></ul>
          </div>
        </section>
      </aside>
      <div class="note-work-area" :inert="sidebar && mobile">
        <div class="document-toolbar">
          <div class="md-toolbar" :hidden="format === 'html'" role="toolbar" :aria-label="t('Document')">
              <button type="button" data-md="undo" @mousedown.prevent @click="markdownFormat('undo')" :title="t('Undo')" :aria-label="t('Undo')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 10 5 6l4-4M5 6h9a5 5 0 0 1 0 10h-3"/></svg></button>
              <button type="button" data-md="redo" @mousedown.prevent @click="markdownFormat('redo')" :title="t('Redo')" :aria-label="t('Redo')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 10 4-4-4-4m4 4h-9a5 5 0 0 0 0 10h3"/></svg></button>
              <span class="md-toolbar-separator" aria-hidden="true"></span>
              <select class="document-font-select" :aria-label="t('Font family')" :title="t('Font family')" :value="rich?.fontValue('fontFamily') || ''" @change="rich?.setFont(($event.target as HTMLSelectElement).value)"><option value="">{{ t('Default font') }}</option><option v-for="font in FONTS" :key="font" :value="font">{{ font }}</option></select>
              <select class="document-size-select" :aria-label="t('Font size')" :title="t('Font size')" :value="rich?.fontValue('fontSize') || ''" @change="rich?.setSize(($event.target as HTMLSelectElement).value)"><option value="">{{ t('Default size') }}</option><option v-for="size in SIZES" :key="size" :value="size">{{ size.replace('pt','') }}</option></select>
              <span class="md-toolbar-separator" aria-hidden="true"></span>
              <button type="button" data-md="bold" :aria-pressed="rich?.isActive('bold') || false" @mousedown.prevent @click="markdownFormat('bold')" :title="t('Bold (Ctrl+B)')" :aria-label="t('Bold')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/></svg></button>
              <button type="button" data-md="italic" :aria-pressed="rich?.isActive('italic') || false" @mousedown.prevent @click="markdownFormat('italic')" :title="t('Italic (Ctrl+I)')" :aria-label="t('Italic')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 4h-9M14 20H5M15 4 9 20"/></svg></button>
              <button type="button" data-md="strike" :aria-pressed="rich?.isActive('strike') || false" @mousedown.prevent @click="markdownFormat('strike')" :title="t('Strikethrough')" :aria-label="t('Strikethrough')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 5H9.5a3 3 0 0 0-1.4 5.6M14 13a3.5 3.5 0 0 1-1 6H6M4 12h16"/></svg></button>
              <span class="md-toolbar-separator" aria-hidden="true"></span>
              <button type="button" data-md="heading" :aria-pressed="rich?.isActive('heading') || false" @mousedown.prevent @click="markdownFormat('heading')" :title="t('Heading')" :aria-label="t('Heading')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4v16M18 4v16M6 12h12"/></svg></button>
              <button type="button" data-md="quote" :aria-pressed="rich?.isActive('quote') || false" @mousedown.prevent @click="markdownFormat('quote')" :title="t('Quote')" :aria-label="t('Quote')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h5v5c0 3-1.5 5-4 5M14 7h5v5c0 3-1.5 5-4 5"/></svg></button>
              <span class="md-toolbar-separator" aria-hidden="true"></span>
              <button type="button" data-md="ul" :aria-pressed="rich?.isActive('ul') || false" @mousedown.prevent @click="markdownFormat('ul')" :title="t('Bullet list')" :aria-label="t('Bullet list')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r=".6"/><circle cx="4.5" cy="12" r=".6"/><circle cx="4.5" cy="18" r=".6"/></svg></button>
              <button type="button" data-md="ol" :aria-pressed="rich?.isActive('ol') || false" @mousedown.prevent @click="markdownFormat('ol')" :title="t('Numbered list')" :aria-label="t('Numbered list')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M3.5 14.5c.4-.6 1-.9 1.6-.9.8 0 1.4.5 1.4 1.2 0 1.2-3 2.3-3 3.7h3"/></svg></button>
              <button type="button" data-md="task" :aria-pressed="rich?.isActive('task') || false" @mousedown.prevent @click="markdownFormat('task')" :title="t('Task checklist')" :aria-label="t('Task checklist')"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="6" height="6" rx="1.2"/><path d="m4.8 16.5 1.6 1.6 3-3.2M13 7.5h7.5M13 16.5h7.5"/></svg></button>
              <span class="md-toolbar-separator" aria-hidden="true"></span>
              <button type="button" data-md="code" :aria-pressed="rich?.isActive('code') || false" @mousedown.prevent @click="markdownFormat('code')" :title="t('Inline code')" :aria-label="t('Inline code')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/></svg></button>
              <button type="button" data-md="codeblock" :aria-pressed="rich?.isActive('codeblock') || false" @mousedown.prevent @click="markdownFormat('codeblock')" :title="t('Code block')" :aria-label="t('Code block')"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 9.5-2.5 2.5 2.5 2.5M14 9.5l2.5 2.5-2.5 2.5"/></svg></button>
              <button type="button" data-md="link" :aria-pressed="rich?.isActive('link') || false" @mousedown.prevent @click="markdownFormat('link')" :title="t('Link')" :aria-label="t('Link')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg></button>
              <span class="md-toolbar-separator" aria-hidden="true"></span>
              <button type="button" data-md="table" :aria-pressed="rich?.isActive('table') || false" @mousedown.prevent @click="markdownFormat('table')" :title="t('Insert table')" :aria-label="t('Insert table')"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M10 10v10"/></svg></button>
              <button type="button" data-md="image" @mousedown.prevent @click="imageInput?.click()" :title="t('Insert image (PNG, JPEG or WebP; up to 2 images, 256 KB each)')" :aria-label="t('Insert image')"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m3 18 5-5 4 4 4-5 5 5"/></svg></button>
              <input ref="imageInput" type="file" accept="image/png,image/jpeg,image/webp" hidden @change="onImage">
              <button type="button" data-md="divider" @mousedown.prevent @click="markdownFormat('divider')" :title="t('Horizontal divider')" :aria-label="t('Horizontal divider')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h18"/><path d="M8 6h8M8 18h8" opacity=".4"/></svg></button>
            </div>
          <div v-if="format !== 'html' && rich?.isActive('table')" class="table-actions" role="toolbar" :aria-label="t('Table options')">
            <button v-for="[action,label] in [['row-before','Insert row above'],['row-after','Insert row below'],['col-before','Insert column left'],['col-after','Insert column right'],['row-delete','Delete row'],['col-delete','Delete column']]" :key="action" :data-md="action" type="button" @mousedown.prevent @click="markdownFormat(action)" :title="t(label)">{{ t(label) }}</button>
          </div>
          <div class="document-toolbar-options">
            <VoiceDictation :active="active" label-class="notepad-voice-input" @dictated="dictate" />
          </div>
        </div>
        <section class="editor-shell" data-view="write" id="editorShell">
          <div class="pane write-pane">
            <RichDocument v-if="format !== 'html'" :key="note.id" ref="rich" :body="body" :format="format === 'rich' ? 'rich' : 'markdown'" :active="active && !restoring" :label="t('Document')" :t="t" @change="editBody" @text="plainText = $event" @outline="outline = $event" @save="save" @error="saveError = $event" />
            <textarea v-else id="notepadInput" ref="input" :dir="direction" :value="body" @input="inputBody" @blur="save" @click="updateCaret" @keyup="updateCaret" @select="updateCaret" @keydown="keyEdit" spellcheck="true" :aria-label="t('Document')" :placeholder="t('Write')"></textarea>
          </div>
        </section>
        <footer class="editor-status">
          <span id="writingStats">{{ writingStats }}</span>
          <span v-if="format === 'html'" class="status-dot" aria-hidden="true">·</span>
          <span v-if="format === 'html'" id="cursorPosition">{{ cursor }}</span>
          <button type="button" id="downloadNote" :title="format !== 'markdown' ? t('Download this note as HTML') : t('Download this note as Markdown')" @click="exportNote"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/></svg>{{ t('Export') }}</button>
        </footer>
      </div>
    </section>
  </main>
  <NotepadShare v-if="state && note" ref="share" :active="active" :note-id="note.id" :note-title="titleFor(note)" :prepare="prepareShare" :t="t" @failed="saveError = $event" @closed="shareToggle?.focus()" />
  <NotepadHistory v-if="state && note" ref="history" :active="active" :active-id="note.id" :t="t"
    :prepare="save" :restore-version="restoreVersion" :date="historyDate"
    @failed="saveError = $event" @closed="historyToggle?.focus()" />
</div>
</template>
