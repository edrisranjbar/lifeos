<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import css from '../../../public_html/notes/static/style.css?raw'
import { loadClassicScript } from './classic'
import { scopeKnowledge } from './knowledge/scoped-style'
import {
  emptyBoard, linkPath, MAX_DOC_CHARS, MIND_HEIGHT, newSticky, NOTE_HEIGHT, NOTE_WIDTH, NOTES_KEY, parseBoard, snap,
  type Board, type Link, type Mode, type Sticky, type Translator, type Viewport,
} from './knowledge/notes-model'
import NotesSticky from './knowledge/NotesSticky.vue'
import NotesMindMap from './knowledge/NotesMindMap.vue'
import NotesDrawings from './knowledge/NotesDrawings.vue'
import NotesImages from './knowledge/NotesImages.vue'

const props=defineProps<{active:boolean;params:Record<string,string>}>()
const canvas=ref<HTMLElement>(), scene=ref<HTMLElement>(), links=ref<SVGSVGElement>(), tools=ref<HTMLElement>()
const search=ref<HTMLInputElement>(), images=ref<InstanceType<typeof NotesImages>>()
const query=ref(''), board=ref<Board>(), mode=ref<Mode>('board'), editing=ref(''), connectFrom=ref('')
const featureDraft = reactive({mind:false,draw:false,images:false})
const dropTarget=ref(false), space=ref(false), panning=ref(false)
const size=ref({width:1,height:1})
const failed=ref(false), dirty=ref(false), error=ref(''), conflicted=ref(false)
const viewport=reactive<Viewport>({x:0,y:0,scale:1})
const geometry=reactive<Record<string,Pick<Sticky,'x'|'y'|'w'|'h'>>>({})
const dragDraft=reactive(new Set<string>())
const overLink=ref('')
const toast=ref(''), toastKind=ref('')
let toastTimer:number|undefined
const z=ref(1)
type Storage=NonNullable<Window['appStorage']> & {
  getItem(key:string):string|null; getRevision(key:string):string|null
  writeChecked(key:string,value:string,expected:string|null):Promise<string>
}
const storage=() => window.appStorage as Storage | undefined
const i18n=window.lifeOsI18n as {t:Translator; locale?():string; number?(value:number):string} | undefined
const t:Translator=(key,values) => i18n?.t(key,values) ?? key.replace(/\{([^}]+)\}/g,(_,id)=>String(values?.[id]??id))
const number=(value:number) => i18n?.number?.(value) ?? String(value)
const locale=i18n?.locale?.() ?? (document.documentElement.lang || 'en')
const isEmpty=computed(() => !!board.value && !(board.value.notes.length || board.value.mind.nodes.length || board.value.images.length || board.value.strokes.length))
const isFilter=computed(() => query.value.trim().toLocaleLowerCase())
const showIds=computed(() => new Set((board.value?.notes ?? []).filter(note => !isFilter.value ||
  (!note.secret && `${note.title}\n${note.body}`.toLocaleLowerCase().includes(isFilter.value))).map(note => note.id)))
const countText=computed(() => {
  const n=board.value?.notes.length ?? 0
  return isFilter.value ? t('{count} of {total} match',{count:number(showIds.value.size),total:number(n)})
    : t(n===1 ? '{count} note' : '{count} notes',{count:number(n)})
})
function toastText(message:string, kind?:string) {
  toast.value=message;toastKind.value=kind ?? ''
  clearTimeout(toastTimer);toastTimer=window.setTimeout(() => {toast.value=''},1800)
}
const overlayStyle=computed(() => ({backgroundSize:`${viewport.scale*24}px ${viewport.scale*24}px`,backgroundPosition:`${viewport.x}px ${viewport.y}px`}))
const sceneStyle=computed(() => ({transform:`translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`}))
const drawnLinks=computed(() => {
  const index=new Map(board.value?.notes.map(note => [note.id,note]))
  return (board.value?.connections ?? []).flatMap(link => {
    const a=index.get(link.a),b=index.get(link.b)
    return a && b ? [{link,key:JSON.stringify([link.a,link.b]),path:linkPath({...a,...geometry[a.id]},{...b,...geometry[b.id]})}] : []
  })
})
const transient=computed(() => !!editing.value || dragDraft.size>0 || Object.values(featureDraft).some(Boolean))
const nextZ=() => ++z.value
const sizeRemaining=() => MAX_DOC_CHARS-JSON.stringify(board.value).length
const ink=()=>document.documentElement.dataset.theme==='light' ? '#27251f' : '#f2efe6'
let revision:string|null=null, queued:string|undefined, writing=false, alive=true, observer:ResizeObserver|undefined, styles:HTMLStyleElement|undefined
function readBoard(value:string|null) {
  board.value=parseBoard(value,ink()) ?? emptyBoard()
  z.value=Math.max(1,...board.value.notes.map(n=>n.z),...board.value.images.map(i=>i.z))
  if (connectFrom.value && !board.value.notes.some(n=>n.id===connectFrom.value)) connectFrom.value=''
}
function loadChanged() {
  const io=storage()
  if (!io || !alive || !props.active || !board.value || dirty.value || transient.value || writing) return
  if (io.getRevision(NOTES_KEY) === revision) return
  const raw=io.getItem(NOTES_KEY)
  if (!parseBoard(raw,ink())) return
  readBoard(raw)
  revision=io.getRevision(NOTES_KEY)
}
async function drain() {
  const io=storage()
  if (writing || !io || conflicted.value) return
  writing=true
  try {
    while (queued !== undefined && alive) {
      const snapshot=queued
      revision=await io.writeChecked(NOTES_KEY,snapshot,revision)
      if (queued===snapshot) queued=undefined
      error.value=''
    }
  } catch (e) {
    conflicted.value=!!(e as {stateConflict?:boolean})?.stateConflict
    error.value=t(conflicted.value ? 'This document changed elsewhere. Copy your edits and reload.' : 'Unable to save note.')
    toastText(error.value,'error')
  } finally {
    writing=false
    dirty.value=queued!==undefined || conflicted.value
  }
}
function persist() {
  if (!board.value) return
  queued=JSON.stringify(board.value)
  dirty.value=true
  void drain()
}
function seed() {
  if (!board.value) return
  for (const [name,body,x,y] of [
    ['Today list',"Capture your first thought.\n\n• What did you ship?\n• What's next?",80,80],
    ['Reading','Atomic Habits — ch. 3 takeaways\n\n1) Habit stacking\n2) Environment design',340,60],
    ['Idea 💡','What if the timer app linked to notes so you could dump stray thoughts mid-session?',600,140],
  ] as const) board.value.notes.push(newSticky(t(name),t(body),{x,y},nextZ(),board.value.notes.length))
  persist()
}
function createNote() {
  if (!board.value || !canvas.value || conflicted.value) return
  setMode('board')
  const x=snap((canvas.value.clientWidth/2-viewport.x)/viewport.scale-NOTE_WIDTH/2+Math.random()*32)
  const y=snap((canvas.value.clientHeight/2-viewport.y)/viewport.scale-NOTE_HEIGHT/2+Math.random()*32)
  const note=newSticky('','',{x,y},nextZ(),board.value.notes.length)
  board.value.notes.push(note);editing.value=note.id
  persist()
}
function removeNote(id:string) {
  if (!board.value || conflicted.value || !confirm(t('Delete this note?'))) return
  board.value.notes=board.value.notes.filter(note=>note.id!==id)
  board.value.connections=board.value.connections.filter(link=>link.a!==id && link.b!==id)
  if (editing.value===id) editing.value=''
  if (connectFrom.value===id) connectFrom.value=''
  persist()
}
function setMode(next:Mode) {
  if (mode.value===next) return
  mode.value=next
  if (next!=='board') { editing.value='';connectFrom.value='' }
}
function beginLink(id:string) {
  if (conflicted.value) return
  setMode('board'); editing.value=''
  connectFrom.value=connectFrom.value===id ? '' : id
  if (connectFrom.value) toastText(t('Select another note to connect · Esc to cancel'))
}
function connect(id:string) {
  const a=connectFrom.value
  if (!board.value || !a || a===id || conflicted.value) return
  if (board.value.connections.some(l => (l.a===a && l.b===id)||(l.a===id && l.b===a))) toastText(t('These notes are already connected'))
  else {board.value.connections.push({a,b:id});persist();toastText(t('Notes connected'))}
  connectFrom.value=''
}
function removeLink(link:Link) {
  if (!board.value || conflicted.value || !confirm(t('Remove this connection?'))) return
  board.value.connections=board.value.connections.filter(other=>other!==link)
  persist();toastText(t('Connection removed'))
}
function measure() {
  if (!canvas.value || !props.active) return
  size.value={width:Math.max(canvas.value.clientWidth,1),height:Math.max(canvas.value.clientHeight,1)}
}
function zoom(scale:number,x=size.value.width/2,y=size.value.height/2) {
  const s=Math.min(4,Math.max(.1,scale)), ratio=s/viewport.scale
  viewport.x=x-(x-viewport.x)*ratio;viewport.y=y-(y-viewport.y)*ratio;viewport.scale=s
}
function fit() {
  if (!board.value) return
  const bound=[...board.value.notes.filter(note=>showIds.value.has(note.id)),
    ...board.value.images,...board.value.mind.nodes.map(n=>({...n,h:MIND_HEIGHT}))]
  const rects: {x:number;y:number;w:number;h:number}[]=[...bound]
  for (const {p,width} of board.value.strokes) {
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity
    for(let i=0;i<p.length;i+=2) {
      left=Math.min(left,p[i]);right=Math.max(right,p[i]);top=Math.min(top,p[i+1]);bottom=Math.max(bottom,p[i+1])
    }
    if (Number.isFinite(left)) rects.push({x:left-width,y:top-width,w:right-left+width*2,h:bottom-top+width*2})
  }
  if (!rects.length) {Object.assign(viewport,{x:0,y:0,scale:1});return}
  const l=Math.min(...rects.map(r=>r.x)),r=Math.max(...rects.map(y=>y.x+y.w))
  const t=Math.min(...rects.map(r=>r.y)),b=Math.max(...rects.map(r=>r.y+r.h))
  viewport.scale=Math.min(1,Math.max(.1,Math.min((size.value.width-80)/Math.max(r-l,1),(size.value.height-100)/Math.max(b-t,1))))
  viewport.x=(size.value.width-(r-l)*viewport.scale)/2-l*viewport.scale
  viewport.y=(size.value.height-(b-t)*viewport.scale)/2-t*viewport.scale
}
function wheel(event:WheelEvent) {
  if (!props.active || !canvas.value || (!(event.ctrlKey || event.metaKey) && (event.target as Element).closest('textarea,.markdown-preview,select'))) return
  event.preventDefault()
  const unit=event.deltaMode===1 ? 16 : event.deltaMode===2 ? size.value.height : 1
  if (event.ctrlKey || event.metaKey) {
    const r=canvas.value.getBoundingClientRect()
    zoom(viewport.scale*Math.exp(-event.deltaY*unit*.002),event.clientX-r.left,event.clientY-r.top)
  } else {
    viewport.x-=(event.shiftKey&&!event.deltaX ? event.deltaY:event.deltaX)*unit
    viewport.y-=(event.shiftKey&&!event.deltaX ? 0:event.deltaY)*unit
  }
}
let pan:{id:number;x:number;y:number;originX:number;originY:number}|undefined
function beginPan(event:PointerEvent) {
  const elm=canvas.value
  if (!elm || pan || !props.active || event.defaultPrevented) return
  const blank=event.target===elm || event.target===scene.value || event.target===links.value
  if (event.button!==1 && !(event.button===0 && (space.value || (mode.value==='board' && blank)))) return
  event.preventDefault();event.stopPropagation()
  pan={id:event.pointerId,x:event.clientX,y:event.clientY,originX:viewport.x,originY:viewport.y}
  elm.setPointerCapture?.(event.pointerId);panning.value=true
}
function movePan(event:PointerEvent) {
  if (!pan || event.pointerId!==pan.id) return
  viewport.x=pan.originX+event.clientX-pan.x;viewport.y=pan.originY+event.clientY-pan.y
}
function finishPan(event?:PointerEvent) {
  if (!pan || (event && event.pointerId!==pan.id)) return
  const id=pan.id;pan=undefined;panning.value=false
  if (canvas.value?.hasPointerCapture?.(id)) canvas.value.releasePointerCapture(id)
}
function releasePan() {space.value=false;finishPan()}
function keyDown(event:KeyboardEvent) {
  if (!props.active || event.defaultPrevented || event.isComposing) return
  if (event.key==='Escape' && connectFrom.value) {connectFrom.value='';toastText(t('Connection canceled'));return}
  const field=event.target instanceof Element ? event.target : null
  if (field?.closest('input, textarea, select, [contenteditable="true"]')) return
  const meta=event.ctrlKey||event.metaKey
  if (event.code==='Space' && !field?.closest('button,a,[role="button"]') && !meta) {event.preventDefault();space.value=true;return}
  if (meta && event.key.toLowerCase()==='n') {event.preventDefault();createNote();return}
  if (event.key==='/' && !meta) {event.preventDefault();search.value?.focus();return}
  if (meta || event.altKey || event.shiftKey) return
  if (event.key.toLowerCase()==='d') {event.preventDefault();setMode(mode.value==='draw' ? 'board':'draw')}
  if (event.key.toLowerCase()==='m') {event.preventDefault();setMode(mode.value==='map' ? 'board':'map')}
}
function keyUp(event:KeyboardEvent) { if (event.code==='Space') space.value=false }
watch(() => props.active, active => {
  if (!active) releasePan()
  else { void nextTick(measure); void storage()?.sync().then(loadChanged).catch(()=>{}) }
})
watch(transient, active => { if (!active) loadChanged() })
watch(canvas,(next,previous) => {
  observer?.disconnect()
  previous?.removeEventListener('wheel',wheel)
  if (!next) return
  next.addEventListener('wheel',wheel,{passive:false})
  if (globalThis.ResizeObserver) {observer=new ResizeObserver(measure);observer.observe(next)}
  measure()
})
onMounted(async () => {
  styles=document.createElement('style');styles.textContent=scopeKnowledge(css,'notes');document.head.append(styles)
  window.addEventListener('keydown',keyDown)
  window.addEventListener('keyup',keyUp)
  window.addEventListener('blur',releasePan)
  window.addEventListener('app-storage-change',loadChanged)
  try {
    if (!crypto.randomUUID) await loadClassicScript('/assets/record-uuid.js')
    await window.appStorageReady
    if (!alive) return
    const io=storage()
    if (!io) throw Error('Workspace storage unavailable')
    const raw=io.getItem(NOTES_KEY)
    readBoard(raw); revision=io.getRevision(NOTES_KEY)
    if (!raw) seed()
  } catch {if (alive) failed.value=true}
})
onBeforeUnmount(() => {
  alive=false;styles?.remove();clearTimeout(toastTimer);observer?.disconnect();canvas.value?.removeEventListener('wheel',wheel)
  window.removeEventListener('keydown',keyDown);window.removeEventListener('keyup',keyUp)
  window.removeEventListener('blur',releasePan);window.removeEventListener('app-storage-change',loadChanged)
})
</script>
<template>
  <div class="lifeos-spa-notes" :data-lifeos-draft="dirty || transient ? 'true' : undefined">
    <p v-if="failed" role="alert">{{ t('Unable to load workspace data.') }}</p>
    <p v-else-if="!board" role="status">{{ t('Loading…') }}</p>
    <template v-else>
      <header class="notes-toolbar">
        <div class="toolbar-left"><span class="count-pill" id="notesCount">{{ countText }}</span></div>
        <div class="toolbar-right">
          <button class="btn-ghost" id="drawBtn" type="button" :aria-pressed="mode==='draw'" :title="t('Draw on the board (D)')" @click="setMode(mode==='draw'?'board':'draw')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="M15 5l4 4"/></svg><span>{{ t('Draw') }}</span>
          </button>
          <button class="btn-ghost" id="mapBtn" type="button" :aria-pressed="mode==='map'" :title="t('Mind map (M)')" @click="setMode(mode==='map'?'board':'map')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2.5"/><circle cx="18.5" cy="5.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/><path d="M7.5 11.1 16.2 6.7M7.5 12.9l8.7 4.4"/></svg><span>{{ t('Map') }}</span>
          </button>
          <button class="btn-ghost" id="addImageBtn" type="button" :title="t('Add an image to the board')" @click="images?.choose()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/></svg><span>{{ t('Image') }}</span>
          </button>
          <label class="search-field">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
            <input ref="search" class="search" id="searchInput" type="search" v-model="query" :placeholder="t('Search notes')" :aria-label="t('Search notes')"/><kbd>/</kbd>
          </label>
          <button class="btn-primary" id="newNoteBtn" type="button" :title="t('Add a new sticky note (⌘N)')" :disabled="conflicted" @click="createNote">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>{{ t('New note') }}
          </button>
        </div>
      </header>
      <p v-if="error" class="notes-save-error" role="alert">{{ error }}</p>
      <main ref="canvas" class="canvas" id="canvas" :aria-label="t('Sticky notes canvas')"
        :class="{panning,'pan-ready':space,connecting:!!connectFrom,'drawing-mode':mode==='draw','map-mode':mode==='map','drop-target':dropTarget}" :style="overlayStyle"
        @pointerdown.capture="beginPan" @pointermove="movePan" @pointerup="finishPan" @pointercancel="finishPan" @lostpointercapture="finishPan">
        <div ref="scene" class="canvas-scene" id="canvasScene" :style="sceneStyle">
          <svg ref="links" class="connections-layer" id="connectionsLayer" :aria-label="t('Note connections')"
            :width="size.width" :height="size.height" :viewBox="`0 0 ${size.width} ${size.height}`">
            <g v-for="item in drawnLinks" :key="item.key">
              <path class="connection-line" :class="{'connection-hover':overLink===item.key}" :d="item.path"/>
              <path class="connection-hit" :d="item.path" role="button" tabindex="0" :aria-label="t('Remove connection between notes')"
                @click="removeLink(item.link)" @keydown.enter.prevent.stop="removeLink(item.link)" @keydown.space.prevent.stop="removeLink(item.link)"
                @pointerenter="overLink=item.key" @pointerleave="overLink=''" @focus="overLink=item.key" @blur="overLink=''">
                <title>{{ t('Click to remove connection') }}</title>
              </path>
            </g>
          </svg>
          <NotesSticky v-for="note in board.notes" :key="note.id" :note="note" :editing="editing===note.id" :active="active"
            :dimmed="!showIds.has(note.id)" :connected="connectFrom===note.id" :connecting="!!connectFrom"
            :board-mode="mode==='board'" :space-to-pan="space" :scale="viewport.scale" :next-z="nextZ" :t="t" :locale="locale" :number="number"
            @edit="editing=note.id" @exit="editing===note.id && (editing='')" @changed="persist"
            @draft="$event ? dragDraft.add(note.id) : dragDraft.delete(note.id)"
            @gesture="$event ? geometry[note.id]=$event : delete geometry[note.id]"
            @connect="beginLink(note.id)" @target="connect(note.id)" @delete="removeNote(note.id)" />
          <NotesImages ref="images" :images="board.images" :active="active" :mode="mode" :viewport="viewport" :canvas="canvas"
            :t="t" :space-to-pan="space" :next-z="nextZ" :size-remaining="sizeRemaining"
            @draft="featureDraft.images=$event" @toast="toastText" @changed="persist" @drop-target="dropTarget=$event" />
          <NotesDrawings :strokes="board.strokes" :active="active" :mode="mode" :viewport="viewport" :canvas="canvas" :tools-host="tools"
            :t="t" :space-to-pan="space" :layer-z="z+1000" @draft="featureDraft.draw=$event" @toast="toastText" @changed="persist" @exit="setMode('board')" />
          <NotesMindMap :mind="board.mind" :active="active" :mode="mode" :viewport="viewport" :canvas="canvas" :tools-host="tools"
            :t="t" :space-to-pan="space" :query="query" :layer-z="z+500" @draft="featureDraft.mind=$event" @toast="toastText" @changed="persist" @exit="setMode('board')" />
        </div>
        <div id="emptyState" class="empty-state" :hidden="!isEmpty || mode!=='board'">
          <div class="empty-card">
            <span class="empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5Z"/><path d="M15 3v6h6"/></svg></span>
            <strong>{{ t('Your canvas is empty') }}</strong>
            <span>{{ t('Capture a thought, a list or an idea. Notes support Markdown and can be linked together.') }}</span>
            <button class="btn-primary" type="button" id="emptyNewNote" :disabled="conflicted" @click="createNote">{{ t('Create your first note') }}</button>
          </div>
        </div>
      </main>
      <div ref="tools"></div>
      <div class="canvas-controls" role="group" :aria-label="t('Canvas zoom')">
        <button type="button" id="zoomOut" :aria-label="t('Zoom out')" @click="zoom(viewport.scale/1.2)">−</button>
        <button type="button" id="resetZoom" :title="t('Reset zoom')" @click="zoom(1)">{{ Math.round(viewport.scale*100) }}%</button>
        <button type="button" id="zoomIn" :aria-label="t('Zoom in')" @click="zoom(viewport.scale*1.2)">+</button>
        <button type="button" id="fitNotes" @click="fit">{{ t('Fit notes') }}</button>
      </div>
      <div class="toast" id="toast" role="status" :class="{show:!!toast,error:toastKind==='error'}">{{ toast }}</div>
    </template>
  </div>
</template>
<style scoped>
.notes-save-error { margin: 0; padding: 6px 18px; color: var(--danger); font-size: 13px; }
</style>
