<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { releasePointer, sceneCenter, scenePoint, type BoardMode } from './notes-geometry'
import { uniqueId, type Mind, type MindNode, type Point, type Translator, type Viewport } from './notes-model'
const props=defineProps<{mind:Mind;active:boolean;mode:BoardMode;viewport:Viewport;canvas?:HTMLElement;toolsHost?:HTMLElement;t:Translator;query?:string;layerZ?:number;spaceToPan?:boolean}>()
const emit=defineEmits<{changed:[];draft:[boolean];exit:[];toast:[string,kind?:'error']}>()
const H=30,GAP_X=56,GAP_Y=10
const palette=[['amber','Amber','#e8a33d'],['blue','Blue','#4c8dff'],['red','Red','#e5484d'],['green','Green','#3fa265'],['purple','Purple','#8b5cf6']]
const mapMode=()=>props.active&&props.mode==='map'
const selected=ref<string|null>(null)
const editing=ref<string|null>(null)
const initial=ref('')
const ghost=ref<{node:MindNode;after?:string}>()
const nodes=computed(()=>ghost.value?[...props.mind.nodes,ghost.value.node]:props.mind.nodes)
const byId=computed(()=>new Map(nodes.value.map(item=>[item.id,item])))
const children=computed(()=>{
  const result=new Map<string,MindNode[]>()
  for(const item of nodes.value){
    if(!item.parent)continue
    const list=result.get(item.parent)??[]
    list.push(item);result.set(item.parent,list)
  }
  return result
})
const current=computed(()=>selected.value?byId.value.get(selected.value):undefined)
const labels=new Map<string,HTMLElement>()
function registerLabel(id:string, el:unknown){
  if(el instanceof HTMLElement)labels.set(id,el)
  else labels.delete(id)
}
const dragging=shallowRef<{id:number;element:Element;node:MindNode;from:Point;branch:{item:MindNode;x:number;y:number}[];moved:boolean}>()
const dragged=ref<string|null>(null)
let deselect:ReturnType<typeof setTimeout>|undefined
let measure:CanvasRenderingContext2D|null|undefined
function measureText(text:string){
  if(measure===undefined)measure=document.createElement('canvas').getContext('2d')
  if(measure)measure.font='600 13px Inter, system-ui, sans-serif'
  return Math.min(280,Math.max(76,Math.ceil(measure?.measureText(text || ' ').width??text.length*8)+30))
}
function subtree(node:MindNode){
  const result:MindNode[]=[],pending=[node],seen=new Set<string>()
  while(pending.length){
    const item=pending.pop()!
    if(seen.has(item.id))continue
    seen.add(item.id);result.push(item);pending.push(...(children.value.get(item.id)??[]))
  }
  return result
}
function tidy(){
  const roots=props.mind.nodes.filter(item=>!item.parent)
  if(!roots.length)return
  const sizes=new Map<string,number>(), anchor=roots[0].x
  let top=roots[0].y
  for(const root of roots){
    for(const item of subtree(root).reverse()){
      const kids=children.value.get(item.id)??[]
      sizes.set(item.id,Math.max(H,kids.reduce((sum,kid)=>sum+(sizes.get(kid.id)??H)+GAP_Y,-GAP_Y)))
    }
    root.x=anchor;root.y=top
    top+=(sizes.get(root.id)??H)+GAP_Y*3
    for(const parent of subtree(root)){
      let edge=parent.y+H/2-(sizes.get(parent.id)??H)/2
      for(const kid of children.value.get(parent.id)??[]){
        const size=sizes.get(kid.id)??H
        kid.x=parent.x+parent.w+GAP_X;kid.y=edge+size/2-H/2
        edge+=size+GAP_Y
      }
    }
  }
  props.mind.manual=false
}
function place(parent:MindNode){
  let bottom=parent.y+H
  for(const item of subtree(parent))bottom=Math.max(bottom,item.y+H)
  return {x:parent.x+parent.w+GAP_X,y:bottom+GAP_Y}
}
const curves=computed(()=>nodes.value.flatMap(node=>{
  const parent=node.parent?byId.value.get(node.parent):undefined
  if(!parent)return []
  const from=parent.x+parent.w,to=node.x,y1=parent.y+H/2,y2=node.y+H/2
  const reach=Math.max(Math.abs(to-from)*.55,40)*(to>=from?1:-1)
  return [{id:node.id,d:`M ${from} ${y1} C ${from+reach} ${y1}, ${to-reach} ${y2}, ${to} ${y2}`,color:palette.find(entry=>entry[0]===node.color)?.[2]??palette[0][2]}]
}))
function reportDraft(){emit('draft',!!editing.value||!!dragging.value)}
function edit(node:MindNode,seed?:string){
  if(!mapMode()||editing.value===node.id)return
  finishEdit()
  selected.value=node.id;initial.value=seed??node.text;editing.value=node.id;reportDraft()
  void nextTick(()=>{const label=labels.get(node.id);if(!label||editing.value!==node.id)return
    label.focus();const range=document.createRange(),selection=window.getSelection()
    range.selectNodeContents(label);if(seed!==undefined)range.collapse(false)
    selection?.removeAllRanges();selection?.addRange(range)
  })
}
function finishEdit(cancel=false){
  const id=editing.value
  if(!id)return
  const node=byId.value.get(id), label=labels.get(id)
  const value=(label?.textContent ?? initial.value).replace(/\s+/g,' ').trim().slice(0,300)
  const pending=ghost.value
  editing.value=null;ghost.value=undefined
  if(node&&!cancel&&value){
    const changed=node.text!==value||!!pending
    if(changed){
      node.text=value;node.w=measureText(value)
      if(pending){
        const at=pending.after?props.mind.nodes.findIndex(item=>item.id===pending.after):-1
        if(at>=0)props.mind.nodes.splice(at+1,0,node)
        else props.mind.nodes.push(node)
      }
      if(!props.mind.manual)tidy()
      emit('changed')
    }
  }else if(pending)selected.value=null
  reportDraft()
}
function grow(kind:'root'|'child'|'sibling',node?:MindNode,origin?:Point){
  if(!props.canvas)return
  finishEdit()
  const base=node?byId.value.get(node.id):undefined
  const parent=kind==='child'?base:kind==='sibling'&&base?.parent?byId.value.get(base.parent):undefined
  const center=sceneCenter(props.canvas,props.viewport)
  const rootPosition=origin ? {x:origin.x-40,y:origin.y-H/2}:base&&kind==='sibling'?{x:base.x,y:base.y+H+GAP_Y*3}:{x:center.x-60,y:center.y-H/2}
  const childPosition=parent?(props.mind.manual?place(parent):{x:parent.x+parent.w+GAP_X,y:base&&kind==='sibling'?base.y+H+GAP_Y:parent.y}):undefined
  const draft:MindNode={id:uniqueId(),parent:parent?.id??null,text:'',color:parent?.color??palette[props.mind.nodes.filter(item=>!item.parent).length%palette.length][0],w:76,...(childPosition??rootPosition)}
  ghost.value={node:draft,after:kind==='sibling'?base?.id:undefined}
  edit(draft)
}
function remove(){
  const node=current.value
  if(!node)return
  if(ghost.value?.node.id===node.id){finishEdit(true);return}
  const branch=subtree(node)
  if(branch.length>1&&!confirm(props.t('Delete this node and its branches?')))return
  const ids=new Set(branch.map(item=>item.id))
  if(editing.value&&ids.has(editing.value))finishEdit(true)
  for(let i=props.mind.nodes.length-1;i>=0;i--)if(ids.has(props.mind.nodes[i].id))props.mind.nodes.splice(i,1)
  selected.value=null
  if(!props.mind.manual)tidy()
  emit('changed');emit('toast',props.t('Node deleted'))
}
function recolor(color:string){if(current.value){for(const item of subtree(current.value))item.color=color;emit('changed')}}
function arrange(){if(!props.mind.nodes.length)return;finishEdit();tidy();emit('changed');emit('toast',props.t('Map arranged'))}
function start(e:PointerEvent,node:MindNode){
  if(!mapMode()||props.spaceToPan||e.button!==0||dragging.value||!(e.currentTarget instanceof Element)||!(e.target instanceof Element)||e.target.closest('.mind-add'))return
  if(editing.value&&editing.value!==node.id)finishEdit()
  selected.value=node.id
  if(editing.value===node.id)return
  e.stopPropagation();e.preventDefault()
  dragging.value={id:e.pointerId,element:e.currentTarget,node,from:{x:e.clientX,y:e.clientY},branch:subtree(node).map(item=>({item,x:item.x,y:item.y})),moved:false}
  e.currentTarget.setPointerCapture?.(e.pointerId);reportDraft()
}
function move(e:PointerEvent){
  const gesture=dragging.value
  if(!gesture||gesture.id!==e.pointerId)return
  const x=e.clientX-gesture.from.x,y=e.clientY-gesture.from.y
  if(!gesture.moved&&Math.hypot(x,y)<3)return
  gesture.moved=true;dragged.value=gesture.node.id
  for(const item of gesture.branch){item.item.x=item.x+x/props.viewport.scale;item.item.y=item.y+y/props.viewport.scale}
}
function end(e?:PointerEvent,commit=true){
  const gesture=dragging.value
  if(!gesture||(e&&e.pointerId!==gesture.id))return
  dragging.value=undefined;dragged.value=null;releasePointer(gesture.element,gesture.id)
  if(gesture.moved&&commit){props.mind.manual=true;emit('changed')}
  else if(gesture.moved)for(const item of gesture.branch){item.item.x=item.x;item.item.y=item.y}
  reportDraft()
}
function blank(e:Event){
  return e.target===props.canvas||(e.target instanceof HTMLElement&&e.target.id==='canvasScene')||(e.target instanceof SVGElement&&e.target.id==='connectionsLayer')
}
function blankDouble(e:MouseEvent){
  if(mapMode()&&blank(e)&&props.canvas){clearTimeout(deselect);e.preventDefault();grow(current.value?'child':'root',current.value,scenePoint(e,props.canvas,props.viewport))}
}
function blankClick(e:Event){
  if(!mapMode()||editing.value||!blank(e))return
  clearTimeout(deselect);deselect=setTimeout(()=>{if(!editing.value)selected.value=null},260)
}
function editingKey(e:KeyboardEvent,node:MindNode){
  e.stopPropagation()
  if(e.isComposing)return
  if(e.key==='Escape'){e.preventDefault();finishEdit(true)}
  else if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();finishEdit()}
  else if(e.key==='Tab'){e.preventDefault();finishEdit();const saved=byId.value.get(node.id);if(saved)grow('child',saved)}
}
function keydown(e:KeyboardEvent){
  if(e.defaultPrevented||!mapMode()||e.isComposing||e.metaKey||e.ctrlKey||e.target instanceof Element&&e.target.closest('input,textarea,button,[contenteditable]'))return
  if(e.key==='Escape'){e.preventDefault();emit('exit')}
  else if(e.key==='Tab'){e.preventDefault();grow('child',current.value)}
  else if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();grow('sibling',current.value)}
  else if((e.key==='Delete'||e.key==='Backspace')&&current.value){e.preventDefault();remove()}
  else if(current.value&&e.key.length===1&&e.key!==' '&&!e.altKey&&!e.shiftKey){e.preventDefault();edit(current.value,e.key)}
}
onMounted(()=>document.addEventListener('keydown',keydown,true))
onUnmounted(()=>{document.removeEventListener('keydown',keydown,true);clearTimeout(deselect);end(undefined,false)})
watch(()=>props.mode,(mode,previous)=>{
  if(mode==='map'&&previous!=='map'&&!props.mind.nodes.length&&!ghost.value)grow('root')
  if(mode!=='map'){finishEdit();selected.value=null;end(undefined,false)}
})
watch(()=>props.active,active=>{if(!active)end(undefined,false)})
watch(()=>props.canvas,(canvas,_old,onCleanup)=>{
  if(!canvas)return
  const life=new AbortController()
  canvas.addEventListener('dblclick',blankDouble,{signal:life.signal})
  canvas.addEventListener('click',blankClick,{signal:life.signal})
  if(mapMode()&&!props.mind.nodes.length&&!ghost.value)grow('root')
  onCleanup(()=>life.abort())
},{immediate:true})
</script>
<template>
  <svg class="mind-edges" id="mindEdges" aria-hidden="true"><path v-for="edge in curves" :key="edge.id" :d="edge.d" :stroke="edge.color"/></svg>
  <div v-for="node in nodes" :key="node.id" class="mind-node" :class="{selected:selected===node.id,editing:editing===node.id,dragging:dragged===node.id,dimmed:!!query&&!node.text.toLocaleLowerCase().includes(query.toLocaleLowerCase())}"
    :data-id="node.id" :data-color="node.color"
    :style="{left:node.x+'px',top:node.y+'px',width:editing===node.id?'auto':node.w+'px',maxWidth:editing===node.id?'320px':undefined,zIndex:layerZ??500}"
    @pointerdown="e=>start(e,node)" @pointermove="move" @pointerup="e=>end(e)" @pointercancel="e=>end(e,false)" @lostpointercapture="e=>end(e,false)" @dblclick.stop="edit(node)">
    <span v-if="editing===node.id" :ref="el=>registerLabel(node.id,el)" class="mind-label" data-lifeos-draft data-i18n-skip
      :data-ph="t('Idea…')" role="textbox" :aria-label="t('Idea…')" contenteditable="plaintext-only" v-text="initial"
      @keydown="e=>editingKey(e,node)" @blur="()=>{if(active)finishEdit()}"/>
    <span v-else class="mind-label" data-i18n-skip :data-ph="t('Idea…')">{{node.text}}</span>
    <button type="button" class="mind-add" :title="t('Add child node')" :aria-label="t('Add child node')" @click.stop="grow('child',node)" @dblclick.stop>+</button>
  </div>
  <Teleport v-if="toolsHost" :to="toolsHost">
    <div class="map-panel" id="mapPanel" :hidden="mode!=='map'" role="group" :aria-label="t('Mind map tools')">
      <div class="map-inks" role="group" :aria-label="t('Branch color')">
        <button v-for="[id,label] in palette" :key="id" type="button" class="map-ink" :data-color="id" :aria-pressed="current?.color===id" :disabled="!current" :title="t(label)" :aria-label="t(label)" @click="recolor(id)"/>
      </div>
      <button type="button" class="map-action" id="mapArrange" :title="t('Tidy the map')" @click="arrange"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg><span>{{t('Arrange')}}</span></button>
      <button type="button" class="map-action" id="mapDelete" :title="t('Delete node')" :disabled="!current" @click="remove"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg><span>{{t('Delete')}}</span></button>
      <span class="map-hint">{{t('Double-click to add · type to edit · Tab for a child · Enter for a sibling · Esc to exit')}}</span>
    </div>
  </Teleport>
</template>
