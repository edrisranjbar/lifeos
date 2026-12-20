<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import css from '../../../public_html/notepad/static/style.css?raw'
import { scopeKnowledge } from './knowledge/scoped-style'
import { markdown, noteDirection } from './knowledge/markdown'
import { hasNotes, htmlDocument, newNote, normalizeBook, noteSnippet, NOTEPAD, parseJSON,
  type Format, type Note, type NoteBook, type Sort } from './knowledge/notepad-model'
import NotepadHistory from './knowledge/NotepadHistory.vue'
import VoiceDictation from './knowledge/VoiceDictation.vue'

const props = defineProps<{active:boolean; params:Record<string,string>}>()
const root = ref<HTMLElement>()
const pageHeader = ref<HTMLElement>()
const input = ref<HTMLTextAreaElement>()
const toggle = ref<HTMLButtonElement>()
const historyToggle = ref<HTMLButtonElement>()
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
const layout = ref<'write' | 'split' | 'preview'>('split')
const caret = ref(0)
const media = matchMedia('(max-width:760px)')
const mobile = ref(media.matches)
let sidebarPreference = true
try { sidebarPreference = localStorage.getItem('lifeos-notepad-sidebar') !== 'closed' } catch { /* Optional UI preference. */ }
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
const direction = computed(() => noteDirection(body.value))
const preview = computed(() => format.value === 'markdown' ? markdown(body.value, t) : '')
const previewDocument = computed(() => format.value === 'html' ? htmlDocument(body.value) : undefined)
const notice = computed(() => saveError.value || t(saving.value ? 'Saving…' : 'Saved'))
const saveState = computed(() => saveError.value ? 'failed' : saving.value ? 'saving' : 'saved')
const titleFor = (row:Note) => row.title.trim() || t('Untitled note')
const tabs = computed(() => {
  const notes = [...(state.value?.notes ?? [])]
  if (state.value?.sort === 'title') notes.sort((a,b) => titleFor(a).localeCompare(titleFor(b),undefined,{sensitivity:'base'}))
  if (state.value?.sort === 'recent') notes.sort((a,b) => b.updatedAt - a.updatedAt)
  return notes
})
const matched = (row:Note) => `${row.title}\n${row.body}`.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())
const writingStats = computed(() => {
  const words = body.value.trim() ? body.value.trim().split(/\s+/u).length : 0
  return t('{words} words · {characters} characters',{words:number(words),characters:number(Array.from(body.value).length)}) +
    (words ? t(' · {minutes} min read',{minutes:number(Math.max(1, Math.round(words/220)))}) : '')
})
const cursor = computed(() => {
  const lines = body.value.slice(0,caret.value).split('\n')
  return t('Ln {line}, Col {column}',{line:number(lines.length), column:number(Array.from(lines.at(-1) ?? '').length+1)})
})
function editedAgo(value:number) {
  if (!Number.isFinite(new Date(value).getTime())) return ''
  const seconds = (Date.now() - value) / 1000
  if (seconds < 45) return t('Just now')
  const relative = new Intl.RelativeTimeFormat(i18n?.locale(),{numeric:'auto'})
  if (seconds < 3600) return relative.format(-Math.round(seconds/60),'minute')
  if (seconds < 86400) return relative.format(-Math.round(seconds/3600),'hour')
  if (seconds < 604800) return relative.format(-Math.round(seconds/86400),'day')
  return new Date(value).toLocaleDateString(i18n?.locale(),{month:'short', day:'numeric'})
}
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
function closeSidebar() { setSidebar(false); toggle.value?.focus() }
function mediaChange() {
  mobile.value = media.matches
  setSidebar(!mobile.value && sidebarPreference)
}
function windowKey(event:KeyboardEvent) {
  if (props.active && event.key === 'Escape' && mobile.value && sidebar.value) closeSidebar()
}
function fullscreenChange() { fullscreen.value = document.fullscreenElement === root.value }
async function toggleFullscreen() {
  try {
    if (fullscreen.value) await document.exitFullscreen()
    else await root.value?.requestFullscreen()
  } catch { saveError.value = t('Fullscreen unavailable in this browser.') }
}
function updateCaret() { caret.value = input.value?.selectionStart ?? 0 }
function focusEditor() { void nextTick(() => input.value?.focus()) }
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
  touch(); schedule()
}
function chooseFormat(event:Event) {
  if (!note.value || conflicted.value) return
  note.value.format = (event.target as HTMLSelectElement).value as Format
  touch(); markDirty(); void save()
}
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
function exportNote() {
  if (!note.value) return
  const html = format.value === 'html'
  const url = URL.createObjectURL(new Blob([body.value],{type:html ? 'text/html;charset=utf-8' : 'text/markdown;charset=utf-8'}))
  const link = document.createElement('a')
  link.href = url
  link.download = titleFor(note.value).replace(/[\\/:*?"<>|]/g,'-') + (html ? '.html' : '.md')
  link.click()
  setTimeout(() => URL.revokeObjectURL(url),1000)
}
function checkTask(event:Event) {
  const checkbox = event.target as HTMLInputElement
  if (!checkbox.matches('input[data-task-line]')) return
  const lines = body.value.replace(/\r\n?/g,'\n').split('\n'), index = Number(checkbox.dataset.taskLine)
  if (typeof lines[index] !== 'string') return
  lines[index] = lines[index].replace(/^(\s*[-*+]\s+)\[[ xX]\]/,`$1[${checkbox.checked ? 'x' : ' '}]`)
  editBody(lines.join('\n'))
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
const formats:Record<string,{wrap?:[string,string];prefix?:string;text:string}> = {
  bold:{wrap:['**','**'],text:'bold text'},italic:{wrap:['*','*'],text:'italic text'},
  strike:{wrap:['~~','~~'],text:'strikethrough'},code:{wrap:['`','`'],text:'code'},
  link:{wrap:['[','](https://)'],text:'link text'},codeblock:{wrap:['```\n','\n```'],text:'code'},
  heading:{prefix:'## ',text:'Heading'},quote:{prefix:'> ',text:'Quote'},ul:{prefix:'- ',text:'List item'},
  ol:{prefix:'1. ',text:'List item'},task:{prefix:'- [ ] ',text:'Task'},
  table:{wrap:['\n','\n'],text:'| Column | Column |\n| --- | --- |\n| Text | Text |'},divider:{wrap:['\n','\n'],text:'---'},
}
function markdownFormat(kind:string) {
  const rule = formats[kind], field = input.value
  if (!rule || !field || format.value === 'html') return
  let start = field.selectionStart, end = field.selectionEnd
  if (rule.prefix) {
    start = start === 0 ? 0 : field.value.lastIndexOf('\n',start-1)+1
    const after = field.value.indexOf('\n',end)
    end = after < 0 ? field.value.length : after
    const value = (field.value.slice(start,end) || t(rule.text)).split('\n').map(line => rule.prefix + line).join('\n')
    replaceSelection(value,start,end,start,start+value.length)
  } else if (rule.wrap) {
    const value = field.value.slice(start,end) || t(rule.text)
    const left = start + rule.wrap[0].length
    replaceSelection(rule.wrap[0] + value + rule.wrap[1],start,end,left,left+value.length)
  }
}
function keyEdit(event:KeyboardEvent) {
  const field = input.value
  if (!field || event.isComposing) return
  const key = event.key.toLowerCase(), start = field.selectionStart, end = field.selectionEnd
  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
    if (key === 's') { event.preventDefault(); void save(); return }
    const kind = ({b:'bold',i:'italic',k:'link'} as Record<string,string>)[key]
    if (kind && format.value !== 'html') { event.preventDefault(); markdownFormat(kind); return }
  }
  if (key === 'tab' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault(); replaceSelection('  ',start,end); return
  }
  if (key !== 'enter' || event.shiftKey || start !== end || format.value === 'html') return
  const lineStart = start === 0 ? 0 : field.value.lastIndexOf('\n',start-1)+1
  const match = field.value.slice(lineStart,start).match(/^(\s*)([-*+] |\d+\. |> )(\[[ xX]\] )?(.*)$/)
  const fenced = field.value.slice(0,start).split('\n').filter(line => /^\s*```/.test(line)).length % 2
  if (!match || fenced) return
  event.preventDefault()
  if (!match[4].trim()) replaceSelection('\n',lineStart,start)
  else {
    const marker = /^\d/.test(match[2]) ? `${parseInt(match[2],10)+1}. ` : match[2]
    replaceSelection('\n' + match[1] + marker + (match[3] ? '[ ] ' : ''),start,start)
  }
}
function dictate(text:string) {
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
        <div class="document-identity"><label class="sr-only" for="noteTitle">{{ t('Note name') }}</label><input id="noteTitle" :value="note.title" @input="inputTitle" @blur="save" class="note-title-input" dir="auto" maxlength="100" :placeholder="t('Untitled note')" autocomplete="off"><span class="document-caption">{{ t('Private document · Autosaved') }}</span></div>
      </div>
      <div class="header-actions">
        <button type="button" id="noteHistory" ref="historyToggle" @click="history?.open()" class="fullscreen-btn" aria-haspopup="dialog">{{ t('Version history') }}</button>
        <label class="format-picker"><span class="sr-only">{{ t('Note format') }}</span><select id="noteFormat" :value="format" @change="chooseFormat" :aria-label="t('Note format')"><option value="markdown">{{ t('Markdown') }}</option><option value="html">{{ t('HTML') }}</option></select></label>
        <button type="button" id="fullscreenNote" class="fullscreen-btn" :aria-pressed="fullscreen" @click="toggleFullscreen">{{ t(fullscreen ? 'Exit fullscreen' : 'Fullscreen') }}</button>
        <span class="save-status" id="saveStatus" role="status" :data-state="saveState">{{ notice }}</span>
        <div class="view-switch" role="group" :aria-label="t('Notepad layout')">
          <button type="button" data-view="write" :aria-pressed="layout === 'write'" @click="layout = 'write'; focusEditor()"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>{{ t('Write') }}</button>
          <button type="button" data-view="split" :aria-pressed="layout === 'split'" @click="layout = 'split'; focusEditor()"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/></svg>{{ t('Split') }}</button>
          <button type="button" data-view="preview" :aria-pressed="layout === 'preview'" @click="layout = 'preview'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>{{ t('Preview') }}</button>
        </div>
      </div>
    </header>
    <section class="notepad-workspace">
      <button id="notesBackdrop" class="notes-backdrop" type="button" tabindex="-1" :aria-label="t('Close notes sidebar')" :hidden="!(sidebar && mobile)" @click="closeSidebar"></button>
      <aside id="notesSidebar" class="notes-sidebar" :hidden="!sidebar" :aria-label="t('Saved notes')">
        <div class="notes-sidebar-heading">
          <h2>{{ t('Your notes') }}</h2>
          <button type="button" class="new-note-btn" id="newNoteBtn" @click="createNote" :title="t('New note')" :aria-label="t('New note')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>{{ t('New') }}</span></button>
        </div>
        <label class="sr-only" for="noteSearch">{{ t('Search notes') }}</label><input type="search" id="noteSearch" v-model="query" class="note-search" :placeholder="t('Search notes')" autocomplete="off">
        <label class="sort-label" for="noteSort">{{ t('Sort by') }}</label>
        <select id="noteSort" :value="state.sort" @change="chooseSort" class="note-sort">
          <option value="manual">{{ t('Custom order') }}</option>
          <option value="title">{{ t('Name') }}</option>
          <option value="recent">{{ t('Recently edited') }}</option>
        </select>
        <ol class="note-tabs" id="noteTabs" :aria-label="t('Note tabs')">
          <li v-for="(row, index) in tabs" :key="row.id" class="note-tab"
            :class="{active: row.id === note.id, dragging: drag === row.id, 'drag-over': dragOver === row.id}"
            :data-note-id="row.id" :hidden="!matched(row)" :draggable="state.sort === 'manual'"
            @dragstart="dragStart($event, row.id)" @dragover="dragTarget($event, row.id)" @drop="drop($event, row.id)" @dragend="dragEnd">
            <button type="button" class="note-tab-open" :data-open-note="row.id" :aria-current="row.id === note.id ? 'page' : 'false'"
              :title="titleFor(row)" @click="openNote(row.id)" @dblclick="renameTab(row)">
              <span class="note-tab-name" :dir="noteDirection(titleFor(row))">{{ titleFor(row) }}</span>
              <span class="note-tab-preview" :dir="noteDirection(row.body)">{{ noteSnippet(row,t) }}</span>
              <span class="note-tab-meta">{{ editedAgo(row.updatedAt) }}</span>
            </button>
            <span class="note-tab-actions">
              <button type="button" data-move-note="up" :data-note-id="row.id" :aria-label="t('Move {name} up', {name: titleFor(row)})"
                :disabled="state.sort !== 'manual' || index === 0" @click="reorder(row.id,index-1)">↑</button>
              <button type="button" data-move-note="down" :data-note-id="row.id" :aria-label="t('Move {name} down', {name: titleFor(row)})"
                :disabled="state.sort !== 'manual' || index === tabs.length - 1" @click="reorder(row.id,index+1)">↓</button>
              <button type="button" :data-delete-note="row.id" :aria-label="t('Delete {name}', {name: titleFor(row)})"
                :disabled="tabs.length <= 1" @click="deleteNote(row.id)">×</button>
            </span>
          </li>
        </ol>
        <p id="noNoteMatches" class="no-note-matches" :hidden="tabs.some(matched)">{{ t('No notes found.') }}</p>
      </aside>
      <div class="note-work-area" :inert="sidebar && mobile">
        <section class="editor-shell" :data-view="layout" id="editorShell">
          <div class="pane write-pane">
            <div class="md-toolbar" :hidden="format === 'html'" role="toolbar" :aria-label="t('Format markdown')">
              <button type="button" data-md="bold" @mousedown.prevent @click="markdownFormat('bold')" :title="t('Bold (Ctrl+B)')" :aria-label="t('Bold')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/></svg></button>
              <button type="button" data-md="italic" @mousedown.prevent @click="markdownFormat('italic')" :title="t('Italic (Ctrl+I)')" :aria-label="t('Italic')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 4h-9M14 20H5M15 4 9 20"/></svg></button>
              <button type="button" data-md="strike" @mousedown.prevent @click="markdownFormat('strike')" :title="t('Strikethrough')" :aria-label="t('Strikethrough')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 5H9.5a3 3 0 0 0-1.4 5.6M14 13a3.5 3.5 0 0 1-1 6H6M4 12h16"/></svg></button>
              <span class="md-toolbar-separator" aria-hidden="true"></span>
              <button type="button" data-md="heading" @mousedown.prevent @click="markdownFormat('heading')" :title="t('Heading')" :aria-label="t('Heading')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4v16M18 4v16M6 12h12"/></svg></button>
              <button type="button" data-md="quote" @mousedown.prevent @click="markdownFormat('quote')" :title="t('Quote')" :aria-label="t('Quote')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h5v5c0 3-1.5 5-4 5M14 7h5v5c0 3-1.5 5-4 5"/></svg></button>
              <span class="md-toolbar-separator" aria-hidden="true"></span>
              <button type="button" data-md="ul" @mousedown.prevent @click="markdownFormat('ul')" :title="t('Bullet list')" :aria-label="t('Bullet list')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r=".6"/><circle cx="4.5" cy="12" r=".6"/><circle cx="4.5" cy="18" r=".6"/></svg></button>
              <button type="button" data-md="ol" @mousedown.prevent @click="markdownFormat('ol')" :title="t('Numbered list')" :aria-label="t('Numbered list')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M3.5 14.5c.4-.6 1-.9 1.6-.9.8 0 1.4.5 1.4 1.2 0 1.2-3 2.3-3 3.7h3"/></svg></button>
              <button type="button" data-md="task" @mousedown.prevent @click="markdownFormat('task')" :title="t('Task checklist')" :aria-label="t('Task checklist')"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="6" height="6" rx="1.2"/><path d="m4.8 16.5 1.6 1.6 3-3.2M13 7.5h7.5M13 16.5h7.5"/></svg></button>
              <span class="md-toolbar-separator" aria-hidden="true"></span>
              <button type="button" data-md="code" @mousedown.prevent @click="markdownFormat('code')" :title="t('Inline code')" :aria-label="t('Inline code')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/></svg></button>
              <button type="button" data-md="codeblock" @mousedown.prevent @click="markdownFormat('codeblock')" :title="t('Code block')" :aria-label="t('Code block')"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 9.5-2.5 2.5 2.5 2.5M14 9.5l2.5 2.5-2.5 2.5"/></svg></button>
              <button type="button" data-md="link" @mousedown.prevent @click="markdownFormat('link')" :title="t('Link')" :aria-label="t('Link')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg></button>
              <span class="md-toolbar-separator" aria-hidden="true"></span>
              <button type="button" data-md="table" @mousedown.prevent @click="markdownFormat('table')" :title="t('Insert table')" :aria-label="t('Insert table')"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M10 10v10"/></svg></button>
              <button type="button" data-md="divider" @mousedown.prevent @click="markdownFormat('divider')" :title="t('Horizontal divider')" :aria-label="t('Horizontal divider')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h18"/><path d="M8 6h8M8 18h8" opacity=".4"/></svg></button>
            </div>
            <textarea id="notepadInput" ref="input" :dir="direction" :value="body" @input="inputBody" @blur="save" @click="updateCaret" @keyup="updateCaret" @select="updateCaret" @keydown="keyEdit" spellcheck="true" :aria-label="t('Markdown notepad')" :placeholder="t('Start writing… Markdown works here: # heading, **bold**, - list')"></textarea>
            <VoiceDictation :active="active" label-class="notepad-voice-input" @dictated="dictate" />
          </div>
          <article class="pane preview-pane"><div class="pane-label"><span>{{ t('Preview') }}</span></div><div class="markdown-preview" id="notepadPreview" :dir="direction" :hidden="format === 'html'" v-html="preview" @change="checkTask"></div><iframe id="htmlPreview" class="html-preview" :title="t('HTML preview')" sandbox="" referrerpolicy="no-referrer" :hidden="format !== 'html'" :srcdoc="previewDocument"></iframe></article>
        </section>
        <footer class="editor-status">
          <span id="writingStats">{{ writingStats }}</span>
          <span class="status-dot" aria-hidden="true">·</span>
          <span id="cursorPosition">{{ cursor }}</span>
          <button type="button" id="downloadNote" :title="t(format === 'html' ? 'Download this note as HTML' : 'Download this note as Markdown')" @click="exportNote"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/></svg>{{ t(format === 'html' ? 'Export .html' : 'Export .md') }}</button>
        </footer>
      </div>
    </section>
  </main>
  <NotepadHistory v-if="state && note" ref="history" :active="active" :active-id="note.id" :t="t"
    :prepare="save" :restore-version="restoreVersion" :date="historyDate"
    @failed="saveError = $event" @closed="historyToggle?.focus()" />
</div>
</template>
