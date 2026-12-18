<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { releasePointer, scenePoint, strokePath, type BoardMode } from './notes-geometry'
import type { Stroke, Translator, Viewport } from './notes-model'
const props=defineProps<{strokes:Stroke[]; active:boolean; mode:BoardMode; viewport:Viewport;canvas?:HTMLElement;toolsHost?:HTMLElement;t:Translator;spaceToPan?:boolean;layerZ:number}>()
const emit=defineEmits<{changed:[];draft:[boolean];exit:[];toast:[string,kind?:'error']}>()
const colors=[['ink','Ink'],['red','Red','#e5484d'],['blue','Blue','#4c8dff'],['amber','Amber','#e8a33d']]
const widths=[[2,5,'Thin'],[4,8,'Medium'],[8,12,'Thick']] as const
const ink=ref('ink'), width=ref(4), eraser=ref(false), pending=ref<Stroke>()
const erasePreview=shallowRef<Set<Stroke>>()
const size=ref({w:1,h:1})
let pointer:number|undefined
const drawing=()=>props.active&&props.mode==='draw'
function eraseAt(x:number,y:number){
  const removed=new Set(erasePreview.value), radius=(14/props.viewport.scale)**2
  for(const stroke of props.strokes){
    if(removed.has(stroke))continue
    for(let i=0;i<stroke.p.length;i+=2)if((stroke.p[i]-x)**2+(stroke.p[i+1]-y)**2<=radius){removed.add(stroke);break}
  }
  erasePreview.value=removed
}
function start(e:PointerEvent){
  if(!drawing()||props.spaceToPan||e.defaultPrevented||e.button!==0||pointer!==undefined||!props.canvas||!(e.target instanceof Element)||e.target.closest('button,a,input,select,textarea'))return
  e.preventDefault();e.stopPropagation();pointer=e.pointerId
  props.canvas.setPointerCapture?.(e.pointerId);emit('draft',true)
  const p=scenePoint(e,props.canvas,props.viewport)
  if(eraser.value){erasePreview.value=new Set();eraseAt(p.x,p.y);return}
  const color=colors.find(c=>c[0]===ink.value)?.[2] ?? (document.documentElement.dataset.theme==='light'?'#27251f':'#f2efe6')
  pending.value={color,width:width.value,p:[Math.round(p.x*10)/10,Math.round(p.y*10)/10]}
}
function move(e:PointerEvent){
  if(pointer!==e.pointerId||!props.canvas)return
  const p=scenePoint(e,props.canvas,props.viewport)
  if(erasePreview.value){eraseAt(p.x,p.y);return}
  if(!pending.value)return
  const x=Math.round(p.x*10)/10,y=Math.round(p.y*10)/10,points=pending.value.p
  if((points.at(-2)!==x||points.at(-1)!==y)&&points.length<2000)points.push(x,y)
}
function finish(e?:PointerEvent,commit=true){
  if(pointer===undefined||(e&&pointer!==e.pointerId))return
  const id=pointer;pointer=undefined
  if(props.canvas)releasePointer(props.canvas,id)
  const completed=pending.value,removed=erasePreview.value
  pending.value=undefined;erasePreview.value=undefined
  if(commit){
    if(completed){props.strokes.push(completed);emit('changed')}
    if(removed?.size){for(let i=props.strokes.length-1;i>=0;i--)if(removed.has(props.strokes[i]))props.strokes.splice(i,1);emit('changed')}
  }
  emit('draft',false)
}
function swallow(e:Event){
  if(drawing()&&e.target instanceof Element&&!e.target.closest('button,a')){e.stopPropagation();e.preventDefault()}
}
function undo(){if(props.strokes.length){props.strokes.pop();emit('changed')}}
function clear(){if(props.strokes.length&&confirm(props.t('Clear all drawings?'))){props.strokes.splice(0);emit('changed');emit('toast',props.t('Drawing cleared'))}}
function keyboard(e:KeyboardEvent){
  if(!drawing()||e.defaultPrevented||(e.target instanceof Element&&e.target.closest('textarea,input,[contenteditable]')))return
  if(e.key==='Escape'){e.preventDefault();emit('exit');return}
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo()}
}
onMounted(()=>document.addEventListener('keydown',keyboard,true))
onUnmounted(()=>{document.removeEventListener('keydown',keyboard,true);finish(undefined,false)})
watch(drawing,on=>{if(!on)finish(undefined,false);else eraser.value=false})
watch(()=>props.canvas,(canvas,_prior,onCleanup)=>{
  if(!canvas)return
  const life=new AbortController()
  const binding={signal:life.signal}
  const capture={capture:true,...binding}
  canvas.addEventListener('pointerdown',start,capture)
  canvas.addEventListener('pointermove',move,binding)
  canvas.addEventListener('pointerup',e=>finish(e),binding)
  canvas.addEventListener('pointercancel',e=>finish(e,false),binding)
  canvas.addEventListener('lostpointercapture',e=>finish(e,false),binding)
  canvas.addEventListener('click',swallow,capture);canvas.addEventListener('dblclick',swallow,capture)
  const update=()=>{size.value={w:Math.max(1,canvas.clientWidth),h:Math.max(1,canvas.clientHeight)}}
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(update):undefined
  observer?.observe(canvas);update()
  onCleanup(()=>{life.abort();observer?.disconnect();finish(undefined,false)})
},{immediate:true})
</script>
<template>
  <svg class="drawings-layer" id="drawingsLayer" aria-hidden="true" :style="{zIndex:layerZ,width:size.w+'px',height:size.h+'px'}">
    <template v-for="(stroke,index) in strokes" :key="index">
      <path v-if="!erasePreview?.has(stroke)" :d="strokePath(stroke.p)" :stroke="stroke.color" :stroke-width="stroke.width"/>
    </template>
    <path v-if="pending" data-lifeos-draft :d="strokePath(pending.p)" :stroke="pending.color" :stroke-width="pending.width"/>
  </svg>
  <Teleport v-if="toolsHost" :to="toolsHost">
    <div class="draw-panel" id="drawPanel" :hidden="mode!=='draw'" role="group" :aria-label="t('Drawing tools')">
      <div class="draw-inks" role="group" :aria-label="t('Pen color')">
        <button v-for="[id,label] in colors" :key="id" type="button" class="draw-ink" :data-ink="id" :aria-pressed="id===ink" :title="t(label)" :aria-label="t(label)" @click="ink=id;eraser=false"/>
      </div>
      <div class="draw-widths" role="group" :aria-label="t('Stroke thickness')">
        <button v-for="[value,pixels,label] in widths" :key="value" type="button" class="draw-width" :data-width="value" :aria-pressed="value===width" :title="t(label)" :aria-label="t(label)" @click="width=value;eraser=false"><span :style="{width:pixels+'px',height:pixels+'px'}"/></button>
      </div>
      <div class="draw-actions">
        <button type="button" id="eraserBtn" :aria-pressed="eraser" :title="t('Eraser')" :aria-label="t('Eraser')" @click="eraser=!eraser"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21M22 21H7m-2-10 9 9"/></svg></button>
        <button type="button" id="undoStroke" :title="t('Undo')" :aria-label="t('Undo')" @click="undo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg></button>
        <button type="button" id="clearStrokes" :title="t('Clear drawing')" :aria-label="t('Clear drawing')" @click="clear"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg></button>
      </div>
      <span class="draw-hint">{{t('Esc to exit')}}</span>
    </div>
  </Teleport>
</template>
