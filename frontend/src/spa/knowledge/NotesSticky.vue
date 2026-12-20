<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { COLORS, FONTS, snap, type Sticky, type Translator } from './notes-model'
import { markdown } from './markdown'
import NotesIcon from './NotesIcon.vue'
import VoiceDictation from './VoiceDictation.vue'

const props = defineProps<{ note:Sticky; editing:boolean; active:boolean; dimmed:boolean;
  connected:boolean; connecting:boolean; boardMode:boolean; spaceToPan:boolean; scale:number;
  nextZ:() => number; t:Translator; locale:string; number:(value:number) => string }>()
const emit = defineEmits<{edit:[]; exit:[]; changed:[]; connect:[]; target:[]; delete:[]; draft:[active:boolean];
  gesture:[placement:Pick<Sticky,'x'|'y'|'w'|'h'>|null] }>()
const paper = ref<HTMLElement>(), editor = ref<HTMLTextAreaElement>(), fields = ref<HTMLElement>()
const revealed = ref(false)
type Gesture = { pointer:number; kind:'drag'|'size'; target:HTMLElement; startX:number; startY:number; x:number; y:number; w:number; h:number; z:number }
const position = ref<Pick<Sticky,'x'|'y'|'w'|'h'|'z'>>()
let pointer: Gesture | undefined
const control = 'button, a, textarea, input, select, .note-format, .swatch, .resize-handle'
const locked = computed(() => props.note.secret && !revealed.value)
const rendered = computed(() => locked.value || !props.note.body.trim() ? '' : markdown(props.note.body,props.t,false))
const privacy = computed(() => props.t(props.note.secret ? 'Turn off secret mode' : 'Make note secret'))
const updated = computed(() => new Date(props.note.updated))
const timeText = computed(() => {
  const seconds = (Date.now()-props.note.updated)/1000
  if (!Number.isFinite(updated.value.getTime())) return ''
  if (seconds < 45) return props.t('Just now')
  const relative = new Intl.RelativeTimeFormat(props.locale,{numeric:'auto',style:'short'})
  if (seconds < 3600) return relative.format(-Math.round(seconds/60),'minute')
  if (seconds < 86400) return relative.format(-Math.round(seconds/3600),'hour')
  if (seconds < 604800) return relative.format(-Math.round(seconds/86400),'day')
  return updated.value.toLocaleDateString(props.locale,{month:'short',day:'numeric'})
})
const style = computed(() => {
  const p = position.value ?? props.note
  return {left:p.x+'px',top:p.y+'px',width:p.w+'px',height:p.h+'px',zIndex:p.z,
    '--note-font':FONTS[props.note.fontFace],'--note-size':props.note.fontSize+'px'}
})
const dragging = ref(false), resizing = ref(false), keyboardSizing = ref(false)
const resizeHelp = computed(() => props.t(keyboardSizing.value
  ? 'Use arrow keys to resize. Press Enter to save or Escape to cancel.'
  : 'Press Enter to resize with the keyboard.'))
watch(() => props.editing, async editing => {
  if (editing && props.active) {
    await nextTick()
    if (!props.editing || !props.active || locked.value) return
    const input = editor.value
    input?.focus()
    input?.setSelectionRange(input.value.length,input.value.length)
  }
}, {immediate:true})
watch(() => props.active, active => { if (!active) { finish(undefined,true); finishKeyboardSize(false); revealed.value = false; if (props.note.secret) emit('exit') } })
watch(() => props.note.secret, () => { revealed.value = false })
function change<K extends 'title'|'body'|'fontFace'|'fontSize'|'color'|'secret'>(key:K,value:Sticky[K]) {
  if (props.note[key] === value) return
  props.note[key] = value
  props.note.updated = Date.now()
  emit('changed')
}
function onClick(event:MouseEvent) {
  if (props.connecting && !(event.target as Element).closest(control)) emit('target')
}
function key(event:KeyboardEvent) {
  if (event.target !== paper.value || !['Enter','F2'].includes(event.key) || !props.boardMode) return
  event.preventDefault()
  if (props.connecting) emit('target')
  else if (!locked.value) emit('edit')
}
function dblclick(event:MouseEvent) {
  if (!props.boardMode || locked.value || props.connecting || (event.target as Element).closest(control)) return
  emit('edit')
}
function begin(event:PointerEvent,kind:'drag'|'size') {
  if (!props.boardMode || props.spaceToPan || event.button !== 0 || pointer || props.connecting || keyboardSizing.value) return
  if (kind==='drag' && (props.editing || (event.target as Element).closest(control))) return
  const target = event.currentTarget as HTMLElement
  // Do not intercept native clicks before gesture distance distinguishes an edit/selection.
  if (kind === 'size') { event.preventDefault(); event.stopPropagation() }
  const {x,y,w,h,z} = props.note
  pointer = {pointer:event.pointerId,kind,target,startX:event.clientX,startY:event.clientY,x,y,w,h,z}
  target.setPointerCapture?.(event.pointerId)
}
function move(event:PointerEvent) {
  if (!pointer || pointer.pointer!==event.pointerId || event.currentTarget!==pointer.target) return
  const dx=(event.clientX-pointer.startX)/props.scale,dy=(event.clientY-pointer.startY)/props.scale
  if (!position.value && Math.hypot(dx,dy)<3) return
  if (!position.value) {
    position.value = {x:pointer.x,y:pointer.y,w:pointer.w,h:pointer.h,z:props.nextZ()}
    dragging.value = pointer.kind==='drag'
    resizing.value = pointer.kind==='size'
    emit('draft',true)
  }
  if (pointer.kind==='drag') { position.value.x=pointer.x+dx; position.value.y=pointer.y+dy }
  else { position.value.w=Math.max(120,pointer.w+dx); position.value.h=Math.max(80,pointer.h+dy) }
  emit('gesture',position.value)
}
function finish(event?:PointerEvent,canceled=false) {
  const p = pointer
  if (!p || event && (p.pointer!==event.pointerId || event.currentTarget!==p.target)) return
  pointer=undefined
  if (p.target.hasPointerCapture?.(p.pointer)) p.target.releasePointerCapture?.(p.pointer)
  if (position.value && !canceled) {
    const pos=position.value
    if (p.kind==='drag') { pos.x=snap(pos.x); pos.y=snap(pos.y) }
    else { pos.w=Math.max(120,snap(pos.w));pos.h=Math.max(80,snap(pos.h)) }
    Object.assign(props.note,pos,{updated:Date.now()})
    emit('changed')
  }
  position.value=undefined; dragging.value=false; resizing.value=false
  emit('gesture',null); emit('draft',false)
}
function finishKeyboardSize(save:boolean) {
  if (!keyboardSizing.value) return
  const p=position.value
  if (save && p && (p.w!==props.note.w || p.h!==props.note.h)) {
    Object.assign(props.note,{w:p.w,h:p.h,updated:Date.now()})
    emit('changed')
  }
  keyboardSizing.value=false
  position.value=undefined
  resizing.value=false
  emit('gesture',null)
  emit('draft',false)
}
function keyboardResizeClick(event:MouseEvent) {
  if (event.detail!==0 || !props.boardMode || props.connecting || pointer) return
  if (keyboardSizing.value) { finishKeyboardSize(true); return }
  const {x,y,w,h,z}=props.note
  position.value={x,y,w,h,z}
  keyboardSizing.value=true
  resizing.value=true
  emit('draft',true)
}
function keyboardResizeKey(event:KeyboardEvent) {
  const p=position.value
  if (!keyboardSizing.value || !p) return
  if (event.key==='Escape') {
    event.preventDefault(); event.stopPropagation(); finishKeyboardSize(false); return
  }
  if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return
  event.preventDefault()
  const step=32
  if (event.key==='ArrowRight') p.w+=step
  if (event.key==='ArrowLeft') p.w=Math.max(120,p.w-step)
  if (event.key==='ArrowDown') p.h+=step
  if (event.key==='ArrowUp') p.h=Math.max(80,p.h-step)
  emit('gesture',p)
}
function editorBlur(event:FocusEvent) {
  if (!fields.value?.contains(event.relatedTarget as Node|null)) emit('exit')
}
function toolsBlur(event:FocusEvent) {
  const target=event.relatedTarget as Node|null
  if (target!==editor.value && !fields.value?.contains(target)) emit('exit')
}
function privacyToggle() { emit('exit'); revealed.value=false; change('secret',!props.note.secret) }
function dictate(value:string) {
  const field = editor.value
  if (!field) return
  const {selectionStart:start,selectionEnd:end} = field
  const before=field.value.slice(0,start),after=field.value.slice(end)
  const prefix=before && !/\s$/.test(before) ? ' ' : ''
  const suffix=after && !/^\s/.test(after) ? ' ' : ''
  field.setRangeText(prefix+value+suffix,start,end,'end')
  change('body',field.value)
}
</script>
<template>
  <article ref="paper" class="sticky" :class="{editing, dimmed, dragging, resizing, 'secret-locked':locked, 'connect-source':connected}"
    tabindex="0" :data-id="note.id" :data-color="note.color" :style="style"
    :title="t('Double-click to edit note')" :aria-label="t(locked ? 'Secret note, content hidden' : 'Note, double-click or press Enter to edit')"
    @click="onClick" @dblclick="dblclick" @keydown="key"
    @pointerdown="begin($event,'drag')" @pointermove="move" @pointerup="finish($event)"
    @pointercancel="finish($event,true)" @lostpointercapture="finish($event,true)">
    <header class="sticky-head">
      <h3 v-if="!locked && note.title.trim()" class="sticky-title" dir="auto">{{ note.title }}</h3>
      <time v-if="Number.isFinite(updated.getTime())" class="sticky-edited"
        :title="t('Last edited {date}',{date:updated.toLocaleString(locale)})" :datetime="updated.toISOString()">{{ timeText }}</time>
    </header>
    <div v-if="!locked" ref="fields" class="note-format" @focusout="toolsBlur">
      <input class="sticky-title-input" dir="auto" maxlength="500" :placeholder="t('Title')" :aria-label="t('Note title')" :value="note.title"
        @input="change('title',($event.target as HTMLInputElement).value)" @keydown.enter.prevent="editor?.focus()"
        @keydown.esc.prevent.stop="emit('exit'); paper?.focus()" />
      <div class="note-format-row">
        <select :aria-label="t('Note font face')" :value="note.fontFace" @change="change('fontFace',($event.target as HTMLSelectElement).value as Sticky['fontFace'])">
          <option value="sans">{{ t('Sans') }}</option><option value="serif">{{ t('Serif') }}</option><option value="mono">{{ t('Mono') }}</option>
        </select>
        <select :aria-label="t('Note font size')" :value="note.fontSize" @change="change('fontSize', Number(($event.target as HTMLSelectElement).value))">
          <option v-for="size in [11,12,14,16,18,20,24,28]" :key="size" :value="size">{{ t('{size}px',{size:number(size)}) }}</option>
        </select>
      </div>
    </div>
    <div v-if="locked" class="markdown-preview" aria-hidden="true"></div>
    <p v-if="!locked && !rendered && !editing" class="markdown-preview preview-empty">{{ t("Double-click to write Markdown.") }}</p>
    <div v-if="!locked && rendered" class="markdown-preview" dir="auto" role="group" :aria-label="t('Preview')" tabindex="0" :hidden="editing" v-html="rendered"></div>
    <textarea v-if="!locked" ref="editor" class="sticky-body" dir="auto" :hidden="!editing" spellcheck="true"
      :placeholder="t('Write Markdown…')" :aria-label="t('Markdown source')" :value="note.body"
      @input="change('body',($event.target as HTMLTextAreaElement).value)" @blur="editorBlur"
      @keydown.esc.prevent.stop="emit('exit'); paper?.focus()"></textarea>
    <VoiceDictation v-if="!locked" :active="active && editing" label-class="sticky-voice-input" @dictated="dictate"/>
    <button v-if="locked" type="button" class="reveal-note" @click="revealed=true"><NotesIcon name="lock"/><span>{{ t('Reveal note') }}</span></button>
    <footer class="sticky-footer">
      <div class="swatch"><button v-for="color in COLORS" :key="color" type="button" :data-color="color" :aria-pressed="color===note.color"
        :title="t('Color {color}',{color:t(color)})" :aria-label="t('Color {color}',{color:t(color)})" @click="change('color',color)"></button></div>
      <div class="actions">
        <button type="button" class="connect-note" :aria-pressed="connected" :title="t('Connect this note to another')"
          :aria-label="t('Connect this note to another')" @click="emit('connect')"><NotesIcon name="connect"/></button>
        <button type="button" :aria-pressed="note.secret" :title="privacy" :aria-label="privacy" @click="privacyToggle"><NotesIcon :name="note.secret ? 'lock' : 'unlock'"/></button>
        <button v-if="note.secret && revealed" type="button" :title="t('Hide secret note')" :aria-label="t('Hide secret note')"
          @click="emit('exit'); revealed=false"><NotesIcon name="hide"/></button>
        <button type="button" class="delete-note" :title="t('Delete note')" :aria-label="t('Delete note')" @click.stop="emit('delete')"><NotesIcon name="delete"/></button>
      </div>
    </footer>
    <p v-if="keyboardSizing" class="resize-help" role="status">{{ resizeHelp }}</p>
    <button type="button" class="resize-handle" :disabled="!boardMode || connecting" :title="t('Resize')"
      :aria-label="t('Resize note')" :aria-description="resizeHelp" :aria-pressed="keyboardSizing"
      @click.stop="keyboardResizeClick" @keydown="keyboardResizeKey" @blur="finishKeyboardSize(false)"
      @pointerdown="begin($event,'size')" @pointermove.stop="move" @pointerup.stop="finish($event)"
      @pointercancel.stop="finish($event,true)" @lostpointercapture.stop="finish($event,true)"></button>
  </article>
</template>
