<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { releasePointer, sceneCenter, type BoardMode } from './notes-geometry'
import { snap, uniqueId, type NoteImage, type Translator, type Viewport } from './notes-model'
const props=defineProps<{images:NoteImage[];active:boolean;mode:BoardMode;viewport:Viewport;canvas?:HTMLElement;t:Translator;spaceToPan?:boolean;nextZ:()=>number;sizeRemaining:()=>number}>()
const emit=defineEmits<{changed:[];draft:[boolean];toast:[string,kind?:'error'];dropTarget:[boolean]}>()
const input=ref<HTMLInputElement>(), fresh=ref<string>()
const dragging=shallowRef<{item:NoteImage;type:'dragging'|'resizing';id:number;target:Element;x:number;y:number;origin:NoteImage}>()
let mounted=true, importing=0
let queued=Promise.resolve()
function draft(){emit('draft',!!dragging.value||importing>0)}
async function downscale(file:File){
  let bitmap:ImageBitmap|undefined
  let url:string|undefined
  try{
    if(typeof createImageBitmap==='function')bitmap=await createImageBitmap(file).catch(()=>undefined)
    let source:ImageBitmap|HTMLImageElement
    let w:number,h:number
    if(bitmap){source=bitmap;w=bitmap.width;h=bitmap.height}
    else{url=URL.createObjectURL(file);const img=new Image();img.src=url;await img.decode();source=img;w=img.naturalWidth;h=img.naturalHeight}
    if(!w||!h)throw Error('Image has no pixels')
    const factor=Math.min(1,1400/Math.max(w,h))
    w=Math.max(1,Math.round(w*factor));h=Math.max(1,Math.round(h*factor))
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d')
    if(!ctx)throw Error('Canvas is unavailable')
    ctx.drawImage(source,0,0,w,h)
    let src=canvas.toDataURL('image/webp',.85)
    if(!src.startsWith('data:image/webp'))src=canvas.toDataURL('image/jpeg',.82)
    if(!/^data:image\/(?:webp|jpeg);base64,/.test(src))throw Error('Encoding failed')
    return {src,w,h}
  }finally{if(url)URL.revokeObjectURL(url);bitmap?.close()}
}
function addFiles(files: FileList|readonly File[]){
  const list=[...files].filter(file=>file.type.startsWith('image/'))
  if(!list.length){emit('toast',props.t('Only image files can be added.'),'error');return Promise.resolve()}
  importing++;draft()
  queued=queued.then(async()=>{
    for(const file of list){
      if(!mounted||!props.canvas)return
      try{
        const elapsed=await downscale(file)
        if(!mounted||!props.canvas)return
        if(elapsed.src.length+300>props.sizeRemaining()){emit('toast',props.t('Board is full. Remove some images first.'),'error');return}
        const scale=Math.min(1,400/elapsed.w,320/elapsed.h)
        const w=Math.max(80, Math.round(elapsed.w*scale)),h=Math.max(60, Math.round(elapsed.h*scale))
        const offset=(props.images.length%5)*24,c=sceneCenter(props.canvas,props.viewport)
        const id=uniqueId()
        props.images.push({id,src:elapsed.src,x:snap(c.x-w/2+offset),y:snap(c.y-h/2+offset),w,h,z:props.nextZ(),updated:Date.now()})
        fresh.value=id;emit('changed')
      }catch{emit('toast',props.t('That image could not be added.'),'error')}
    }
  }).finally(()=>{importing--;if(mounted)draft()})
  return queued
}
function selected(e:Event){const target=e.target as HTMLInputElement;if(target.files?.length)void addFiles(target.files);target.value=''}
function choose(){input.value?.click()}
defineExpose({choose,addFiles})
function remove(item:NoteImage){
  const index=props.images.findIndex(image=>image.id===item.id)
  if(index!==-1&&confirm(props.t('Delete this image?'))){props.images.splice(index,1);emit('changed')}
}
async function open(item:NoteImage){
  if(!/^data:image\/(?:webp|png|jpeg|gif|avif|bmp);base64,/i.test(item.src))return
  const newTab=window.open('','_blank')
  if(newTab)newTab.opener=null
  try{
    const blob=await (await fetch(item.src)).blob()
    const url=URL.createObjectURL(blob)
    if(newTab)newTab.location.href=url
    else{
      const link=document.createElement('a');link.href=url;link.download='board-image';link.click()
    }
    setTimeout(()=>URL.revokeObjectURL(url),60_000)
  }catch{newTab?.close();emit('toast',props.t('That image could not be added.'),'error')}
}
function start(e:PointerEvent,item:NoteImage,type:'dragging'|'resizing'){
  if(!props.active||props.mode==='draw'||props.spaceToPan||e.button!==0||dragging.value||!(e.currentTarget instanceof Element))return
  if(type==='dragging'&&e.target instanceof Element&&e.target.closest('button,a'))return
  e.stopPropagation();e.preventDefault()
  dragging.value={item,type,id:e.pointerId,target:e.currentTarget,x:e.clientX,y:e.clientY,origin:{...item}}
  e.currentTarget.setPointerCapture?.(e.pointerId)
  item.z=props.nextZ();draft()
}
function move(e:PointerEvent){
  const drag=dragging.value
  if(!drag||drag.id!==e.pointerId)return
  const {item,origin}=drag
  const x=(e.clientX-drag.x)/props.viewport.scale,y=(e.clientY-drag.y)/props.viewport.scale
  if(drag.type==='dragging'){item.x=origin.x+x;item.y=origin.y+y;return}
  const sx=(origin.w+x)/origin.w,sy=(origin.h+y)/origin.h
  const resize=Math.min(4000/Math.max(origin.w,origin.h),Math.max(.15,Math.abs(sx-1)>=Math.abs(sy-1)?sx:sy))
  item.w=Math.max(80,Math.round(origin.w*resize));item.h=Math.max(60,Math.round(origin.h*resize))
}
function finish(e?:PointerEvent,save=true){
  const drag=dragging.value
  if(!drag||(e&&e.pointerId!==drag.id))return
  dragging.value=undefined;releasePointer(drag.target,drag.id)
  if(save){
    if(drag.type==='dragging'){drag.item.x=snap(drag.item.x);drag.item.y=snap(drag.item.y)}
    drag.item.updated=Date.now();emit('changed')
  }
  else Object.assign(drag.item,drag.origin)
  draft()
}
function paste(e:ClipboardEvent){
  if(!props.active||e.defaultPrevented||(e.target instanceof Element&&e.target.closest('textarea,input,[contenteditable]')))return
  const files=[...(e.clipboardData?.files??[])].filter(item=>item.type.startsWith('image/'))
  if(files.length){e.preventDefault();void addFiles(files)}
}
onMounted(()=>document.addEventListener('paste',paste))
onUnmounted(()=>{mounted=false;document.removeEventListener('paste',paste);finish(undefined,false)})
watch(()=>props.active,active=>{if(!active){finish(undefined,false);emit('dropTarget',false)}})
watch(()=>props.canvas,(canvas,_old,onCleanup)=>{
  if(!canvas)return
  const life=new AbortController(),options={signal:life.signal}
  canvas.addEventListener('dragover',e=>{if(props.active&&e.dataTransfer?.types.includes('Files')){e.preventDefault();emit('dropTarget',true)}},options)
  canvas.addEventListener('dragleave',e=>{if(!(e.relatedTarget instanceof Node)||!canvas.contains(e.relatedTarget))emit('dropTarget',false)},options)
  canvas.addEventListener('drop',e=>{
    emit('dropTarget',false)
    if(props.active&&e.dataTransfer?.files.length){e.preventDefault();void addFiles(e.dataTransfer.files)}
  },options)
  onCleanup(()=>life.abort())
},{immediate:true})
</script>
<template>
  <input ref="input" id="imageInput" type="file" accept="image/*" multiple hidden @change="selected"/>
  <figure v-for="image in images" :key="image.id" class="board-image" :class="{[dragging?.type??'']:dragging?.item.id===image.id,fresh:fresh===image.id}"
    :data-id="image.id" :style="{left:image.x+'px',top:image.y+'px',width:image.w+'px',height:image.h+'px',zIndex:image.z}"
    @pointerdown="e=>start(e,image,'dragging')" @pointermove="move" @pointerup="e=>finish(e)" @pointercancel="e=>finish(e,false)" @lostpointercapture="e=>finish(e,false)">
    <img :src="image.src" :alt="t('Board image')" draggable="false"/>
    <div class="image-bar">
      <button type="button" class="open-image" :title="t('Open image')" :aria-label="t('Open image')" @click.stop="open(image)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 5h6v6m0-6-8 8m6 0v6H5V7h6"/></svg></button>
      <button type="button" class="delete-image" :title="t('Delete image')" :aria-label="t('Delete image')" @click.stop="remove(image)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg></button>
    </div>
    <span class="resize-handle" aria-hidden="true" :title="t('Resize')" @pointerdown.stop="e=>start(e,image,'resizing')"></span>
  </figure>
</template>
