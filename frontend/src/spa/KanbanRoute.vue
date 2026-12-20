<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,shallowReactive,watch} from 'vue'
import KanbanBoardEditor,{type BoardInput} from './KanbanBoardEditor.vue'
import KanbanCardTile from './kanban/KanbanCardTile.vue'
import KanbanCardEditor from './kanban/KanbanCardEditor.vue'
import {cardKey,defaultColumns,keyForColumn,locateCard,makeBoard,moveWithinBoard,type CardTarget,type KanbanBoard,type KanbanCard,type KanbanColumn,type KanbanLabel} from './kanban/model'
import {browser,day,locale,newId,t,useKanban,type KanbanPin} from './kanban/useKanban'
import 'virtual:lifeosScoped-kanban.css'

type Intent='edit'|'move'|'goal'
type CardEntry={board:KanbanBoard;column:KanbanColumn;card:KanbanCard;index:number}
type Lane={id:string;name:string;column:KanbanColumn|null;entries:CardEntry[]}
type EditSession={target:CardTarget;intent:Intent;routeOwned:boolean;pin:KanbanPin;dirty:boolean}

const props=defineProps<{active:boolean;params:Record<string,string>}>()
const {doc,confirmed,loaded,pending,error,adopt,edit,transfer,same}=useKanban()
const root=ref<HTMLElement>()
const editor=ref<InstanceType<typeof KanbanBoardEditor>>()
const editors=shallowReactive(new Map<string,EditSession>())
const current=ref('')
const dismissed=ref('')
const boardOverlay=ref('')
const today=ref(day())
const notice=ref('')
const failed=ref(false)
const mounted=new AbortController()
let reminderTimer:number|undefined
let toastTimer:number|undefined
let boardPin:KanbanPin|undefined
const columnMenu=ref('')
const nameDialog=ref<HTMLDialogElement>()
const nameInput=ref<HTMLInputElement>()
const naming=ref<{kind:'lane'|'rename'|'card';id:string;name:string;pin:KanbanPin}|null>(null)
const dragCard=ref<CardTarget>()
const dragColumn=ref('')
const dragOver=ref('')
const authorized=()=>props.active&&!mounted.signal.aborted
const allProjects=computed(()=>!boardOverlay.value&&doc.value.allProjects)
const board=computed(()=>doc.value.boards.find(b=>b.id===(boardOverlay.value||doc.value.activeBoardId))??doc.value.boards[0])
const laneTitle=(name:string)=>defaultColumns.includes(name)?t(name):name
const lanes=computed<Lane[]>(()=>{
  if(!allProjects.value) return (board.value?.columns??[]).map(column=>({
    id:column.id,name:column.name,column,entries:column.cards.map((card,index)=>({board:board.value!,column,card,index})),
  }))
  const merged=new Map<string,Lane>()
  for(const board of doc.value.boards) for(const column of board.columns){
    const id=keyForColumn(column.name)
    if(!merged.has(id))merged.set(id,{id,name:column.name.trim()||'Untitled',column:null,entries:[]})
    merged.get(id)!.entries.push(...column.cards.map((card,index)=>({board,column,card,index})))
  }
  return [...merged.values()]
})
const total=computed(()=>lanes.value.reduce((sum,lane)=>sum+lane.entries.length,0))
const toast=(message:string)=>{notice.value=message;window.clearTimeout(toastTimer);toastTimer=window.setTimeout(()=>{notice.value=''},3000)}
const targetFor=({board,column,card}:CardEntry):CardTarget=>({boardId:board.id,columnId:column.id,cardId:card.id})
const getSession=(target:CardTarget)=>editors.get(cardKey(target))
const pinFor=(target:CardTarget)=>getSession(target)?.pin??confirmed.value
const syncSession=(target:CardTarget)=> {
  const identity=cardKey(target)
  const session=getSession(target)
  const found=locateCard(doc.value,target)
  if(session&&found)editors.set(identity,{...session,target:{...target,columnId:found.column.id},pin:confirmed.value})
}
function openCard(target:CardTarget,intent:Intent='edit',routeOwned=false){
  if(!authorized()||pending.value||!locateCard(doc.value,target))return
  const identity=cardKey(target)
  const existing=editors.get(identity)
  if(existing)editors.set(identity,{...existing,intent,routeOwned})
  else editors.set(identity,{target,intent,routeOwned,pin:confirmed.value,dirty:false})
  current.value=identity
}
function closeCard(identity:string){
  const session=editors.get(identity)
  if(session?.routeOwned)dismissed.value=identity
  editors.delete(identity)
  if(current.value===identity)current.value=''
}
function markDirty(identity:string,dirty:boolean){
  const session=editors.get(identity)
  if(session && session.dirty!==dirty)editors.set(identity,{...session,dirty})
}
function navigateToCard(){
  if(!authorized()||!loaded.value)return
  const {board:boardId,card:cardId}=props.params
  const next=boardId&&cardId?cardKey({boardId,cardId}):''
  const was=editors.get(current.value)
  if(was?.routeOwned&&current.value!==next){
    if(!was.dirty)editors.delete(current.value)
    current.value=''
  }
  if(!next){ boardOverlay.value=''; dismissed.value=''; return }
  if(boardId!==boardOverlay.value&&doc.value.boards.some(b=>b.id===boardId))boardOverlay.value=boardId
  if(dismissed.value&&dismissed.value!==next)dismissed.value=''
  if(next===dismissed.value||next===current.value||pending.value)return
  const found=locateCard(doc.value,{boardId,cardId})
  if(found)openCard({boardId,cardId,columnId:found.column.id},'edit',true)
}
async function saveCard(target:CardTarget,patch:Partial<KanbanCard>,labels?:KanbanLabel[],destinationColumn?:string){
  if(!authorized())return false
  const saved=await edit(next=>{
    const item=locateCard(next,target)
    if(!item)return false
    const {board,column,card}=item
    if(labels){
      board.labelDefs=labels.map(label=>({...label}))
      const allowed=new Set(labels.map(label=>label.id))
      for(const lane of board.columns)for(const card of lane.cards)card.labelIds=card.labelIds?.filter(id=>allowed.has(id))??[]
    }
    const clean=JSON.parse(JSON.stringify(patch)) as Partial<KanbanCard>
    Object.assign(card,clean,{id:target.cardId,updatedAt:Date.now()})
    if(labels)card.labelIds=card.labelIds?.filter(id=>labels.some(label=>label.id===id))??[]
    if(destinationColumn&&destinationColumn!==column.id&&!moveWithinBoard(next,target,destinationColumn))return false
    return true
  },pinFor(target))
  if(saved)syncSession(target)
  return saved
}
const confirmRemove=(target:CardTarget)=>{if(confirm(t('Delete this card?')))void removeCard(target)}
async function removeCard(target:CardTarget){
  if(!authorized())return false
  const saved=await edit(next=>{
    const item=locateCard(next,target)
    if(!item)return false
    item.column.cards=item.column.cards.filter(c=>c.id!==target.cardId)
    return true
  },pinFor(target))
  if(saved)toast(t('Card deleted'))
  return saved
}
async function transferCard(target:CardTarget,destination?:{board:string;column:string}){
  if(!authorized())return false
  const result=await transfer(target,pinFor(target),destination)
  if(result){toast(result);return true}
  if(error.value)throw new Error(error.value)
  return false
}
function openBoard(selected?:KanbanBoard){
  if(pending.value)return
  error.value=''
  boardPin=confirmed.value
  void editor.value?.open({id:selected?.id??'',name:selected?.name??'',description:selected?.description??'',background:selected?.background??'default'})
}
async function applyBoard(input:BoardInput,remove:boolean){
  const name=input.name.trim()
  if(!remove&&!name){error.value=t('Please enter a board name');return false}
  if(remove){
    if(doc.value.boards.length<=1){error.value=t('Cannot delete the last board');return false}
    if(!confirm(t('Delete this board and all its cards?')))return false
  }
  const done=await edit(next=>{
    const selected=input.id?next.boards.find(b=>b.id===input.id):undefined
    if(input.id&&!selected)return false
    if(remove){
      if(!selected||next.boards.length<=1)return false
      next.boards=next.boards.filter(b=>b.id!==selected.id)
      if(next.activeBoardId===selected.id)next.activeBoardId=next.boards[0].id
    }else if(selected)Object.assign(selected,{name,description:input.description.trim(),background:input.background})
    else{
      const created={...makeBoard(name,newId),description:input.description.trim(),background:input.background}
      next.boards.push(created);next.activeBoardId=created.id;next.allProjects=false
    }
    return true
  },boardPin)
  if(done){boardOverlay.value='';toast(t(remove?'Board deleted':input.id?'Board settings saved':'Board created'))}
  return done
}
async function selectBoard(id:string|null){
  if(pending.value)return
  if(await edit(next=>{next.allProjects=id===null;if(id!==null)next.activeBoardId=id;return true})){
    boardOverlay.value=''
    if(props.params.card && props.params.board)dismissed.value=cardKey({boardId:props.params.board,cardId:props.params.card})
  }
}
async function startName(kind:'lane'|'rename'|'card',id='',name=''){
  if(pending.value||!board.value)return
  columnMenu.value=''
  naming.value={kind,id,name,pin:confirmed.value}
  await nextTick();nameDialog.value?.showModal();nameInput.value?.focus();nameInput.value?.select()
}
function cancelName(){if(pending.value)return;naming.value=null;nameDialog.value?.close()}
async function submitName(){
  const input=naming.value
  const selected=board.value
  if(!input||!selected)return
  const name=input.name.trim()
  if(!name)return
  const ok=await edit(next=>{
    const board=next.boards.find(b=>b.id===selected.id)
    if(!board)return false
    if(input.kind==='lane'){board.columns.push({id:newId(),name,cards:[]});return true}
    const lane=board.columns.find(c=>c.id===input.id)
    if(!lane)return false
    if(input.kind==='rename')lane.name=name
    else lane.cards.push({id:newId(),title:name,description:'',priority:'medium',labelIds:[],dueDate:'',checklist:[],createdAt:Date.now()})
    return true
  },input.pin)
  if(ok){cancelName();toast(t(input.kind==='card'?'Card added':input.kind==='rename'?'Column renamed':'Column added'))}
}
async function deleteLane(lane:KanbanColumn){
  columnMenu.value=''
  const selected=board.value
  if(!selected||!confirm(t(lane.cards.length?'Delete column "{value0}" and all its {value1} card(s)?':'Delete column "{value0}"?',{value0:lane.name,value1:lane.cards.length})))return
  if(await edit(next=>{
    const target=next.boards.find(b=>b.id===selected.id)
    if(!target)return false
    target.columns=target.columns.filter(c=>c.id!==lane.id);return true
  }))toast(t('Column deleted'))
}
function beginCard(entry:CardEntry,event:DragEvent){
  if(pending.value||!event.dataTransfer){event.preventDefault();return}
  dragCard.value=targetFor(entry)
  event.dataTransfer.effectAllowed='move'
  event.dataTransfer.setData('text/x-card-id',entry.card.id)
}
function beginLane(lane:Lane,event:DragEvent){
  if(!lane.column||pending.value||!event.dataTransfer){event.preventDefault();return}
  dragColumn.value=lane.id
  event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/x-column-id',lane.id)
}
function endDrag(){dragCard.value=undefined;dragColumn.value='';dragOver.value=''}
function dragInto(lane:Lane,event:DragEvent){
  if(!dragCard.value&&!dragColumn.value)return
  event.preventDefault()
  if(event.dataTransfer)event.dataTransfer.dropEffect='move'
  dragOver.value=lane.id
}
async function drop(lane:Lane,event:DragEvent,entry?:CardEntry){
  event.preventDefault();event.stopPropagation()
  const card=dragCard.value,from=dragColumn.value
  const selected=board.value
  endDrag()
  if(card){
    const own=doc.value.boards.find(board=>board.id===card.boardId)
    const column=lane.column??own?.columns.find(column=>keyForColumn(column.name)===lane.id)
    if(!column){if(own)toast(t('{board} has no "{list}" list',{board:own.name,list:lane.name}));return}
    const before=entry?.board.id===card.boardId?entry.card.id:undefined
    if(await edit(next=>moveWithinBoard(next,card,column.id,before)))toast(t('Card moved'))
  }else if(selected&&from&&from!==lane.id&&lane.column){
    if(await edit(next=>{
      const columns=next.boards.find(b=>b.id===selected.id)?.columns
      if(!columns)return false
      const old=columns.findIndex(c=>c.id===from), at=columns.findIndex(c=>c.id===lane.id)
      if(old<0||at<0)return false
      columns.splice(at,0,columns.splice(old,1)[0]);return true
    }))toast(t('Column moved'))
  }
}
function cycleMenu(event:KeyboardEvent){
  if(event.key==='Escape'){
    columnMenu.value=''
    ;((event.currentTarget as HTMLElement).previousElementSibling as HTMLElement|null)?.focus()
    event.stopPropagation();return
  }
  if(!['ArrowUp','ArrowDown'].includes(event.key))return
  event.preventDefault()
  const items=[...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
  if(!items.length)return
  const i=items.indexOf(document.activeElement as HTMLButtonElement)
  items[(i+(event.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus()
}
async function toggleMenu(id:string,event:MouseEvent){
  const button=event.currentTarget as HTMLElement
  columnMenu.value=columnMenu.value===id?'':id
  if(columnMenu.value){await nextTick();button.nextElementSibling?.querySelector('button')?.focus()}
}
async function reminder(){
  today.value=day()
  if(!authorized()||pending.value||current.value||document.visibilityState!=='visible')return
  const now=Date.now()
  for(const board of doc.value.boards)for(const column of board.columns)for(const card of column.cards){
    if(!card.dueDate||card.completed||card.reminder==null||card.reminder==='none')continue
    const time=card.dueTime||'09:00',due=browser.lifeOsDates?.wallTime(card.dueDate,time),minutes=Number(card.reminder)
    if(due===undefined||!Number.isFinite(due)||![0,5,60,1440].includes(minutes))continue
    const marker=card.dueDate+'/'+card.dueTime+'/'+card.reminder
    if(now<due-minutes*60000||now>due+86400000||marker===card.reminderShown)continue
    const saved=await edit(next=>{
      const stored=locateCard(next,{boardId:board.id,cardId:card.id})?.card
      if(!stored)return false
      stored.reminderShown=marker;return true
    })
    if(saved)toast(t('Reminder: {value0} · due {value1} {value2}',{value0:card.title,value1:card.dueDate,value2:time}))
    return
  }
}
onMounted(async()=>{
  try{
    await browser.appStorageReady
    if(mounted.signal.aborted)return
    adopt();navigateToCard()
    window.addEventListener('app-storage-change',()=>{adopt();navigateToCard()},{signal:mounted.signal})
    document.addEventListener('visibilitychange',()=>void reminder(),{signal:mounted.signal})
    reminderTimer=window.setInterval(()=>void reminder(),60000)
    void reminder()
  }catch{if(!mounted.signal.aborted)failed.value=true}
})
watch([()=>props.active,()=>props.params.board,()=>props.params.card,loaded],async([active],[wasActive])=>{
  if(!active){columnMenu.value='';endDrag();if(nameDialog.value?.open)nameDialog.value.close();return}
  adopt();navigateToCard()
  if(!wasActive){
    if(naming.value){await nextTick();if(!nameDialog.value?.open)nameDialog.value?.showModal()}
    void reminder()
  }
})
onBeforeUnmount(()=>{mounted.abort();window.clearInterval(reminderTimer);window.clearTimeout(toastTimer)})
</script>

<template>
  <div ref="root" data-lifeos-route="kanban" :data-lifeos-draft="naming||[...editors.values()].some(e=>e.dirty)?'':undefined" @click="columnMenu=''">
    <p v-if="failed" role="alert">{{ t('Kanban failed to load. Reopen the workspace to try again.') }}</p>
    <template v-else>
      <div class="aurora" aria-hidden="true"><span/><span/><span/></div>
      <div class="app-container">
        <header class="board-toolbar">
          <h1 id="boardHeading">{{ allProjects?t('All projects'):board?.name }}</h1>
          <nav class="board-tabs" id="boardTabs" :aria-label="t('Board navigation')">
            <div class="board-tab-group all-projects-tab" :class="{active:allProjects}">
              <button type="button" class="board-tab" :disabled="pending||!loaded" :aria-current="allProjects?'page':'false'" @click="selectBoard(null)"><span class="tab-name">{{ t('All projects') }}</span></button>
            </div>
            <div v-for="project in doc.boards" :key="project.id" class="board-tab-group" :class="{active:!allProjects&&project.id===board?.id}">
              <button type="button" class="board-tab" :disabled="pending" :data-board-id="project.id" :aria-current="!allProjects&&project.id===board?.id?'page':'false'" @click="selectBoard(project.id)"><span class="tab-name" :data-board-id="project.id">{{ project.name }}</span></button>
              <button type="button" class="board-settings" :disabled="pending" :title="t('Board settings')" :aria-label="t('Settings for {value0}',{value0:project.name})" @click="openBoard(project)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m9.5 3-.5 2-2 1.2-2-.6L3 9l1.5 1.5v3L3 15l2 3.4 2-.6L9 19l.5 2h5l.5-2 2-1.2 2 .6 2-3.4-1.5-1.5v-3L21 9l-2-3.4-2 .6L15 5l-.5-2Z"/><circle cx="12" cy="12" r="3"/></svg></button>
            </div>
            <button type="button" class="board-add-tab" :title="t('Add new board')" :disabled="pending||!loaded" @click="openBoard()">{{ t('+ New board') }}</button>
          </nav>
        </header>
        <main class="board-main" id="boardMain" :data-background="allProjects?'default':board?.background||'default'">
          <header class="board-overview">
            <p id="boardDescription" :hidden="!allProjects&&!board?.description">{{ allProjects?t('Tasks from every project, grouped by list. Drag a card to move it to that list in its own project.'):board?.description }}</p>
            <span class="board-summary" id="boardSummary">{{ allProjects?t('{projects} projects · {cards} cards',{projects:doc.boards.length,cards:total}):t('{value0} lists · {value1} cards',{value0:lanes.length,value1:total}) }}</span>
          </header>
          <p v-if="error && !current" role="alert">{{ error }}</p>
          <div class="columns-container" id="columnsContainer">
            <div v-if="loaded&&!lanes.length&&(allProjects||!board)" class="empty-board">
              <h3>{{ t(allProjects?'No lists':'No boards') }}</h3>
              <p>{{ t(allProjects?'Add lists to a project to see its tasks here':'Create a board to get started') }}</p>
            </div>
            <div v-for="lane in lanes" :key="lane.id" class="column"
                :class="{'all-projects-column':allProjects,'column-dragging':dragColumn===lane.id,'column-drop-target':dragOver===lane.id&&!!dragColumn}"
                :data-column-id="lane.column?.id" :data-column-key="!lane.column?lane.id:undefined" :draggable="!!lane.column&&!pending"
                @dragstart="beginLane(lane,$event)" @dragend="endDrag" @dragover="dragInto(lane,$event)" @drop="drop(lane,$event)">
              <div class="column-header">
                <div class="column-title-wrap"><span class="column-title" @dblclick="lane.column&&startName('rename',lane.id,lane.name)">{{ laneTitle(lane.name) }}</span><span class="column-count">{{ lane.entries.length }}</span></div>
                <div v-if="lane.column" class="column-menu" @click.stop @dragstart.stop.prevent>
                  <button class="icon-btn column-actions" type="button" :aria-label="t('Actions for {value0}',{value0:laneTitle(lane.name)})" :title="t('Column actions')" aria-haspopup="menu" :aria-expanded="columnMenu===lane.id" @click="toggleMenu(lane.id,$event)">⋯</button>
                  <div class="column-actions-menu" role="menu" :hidden="columnMenu!==lane.id" @keydown="cycleMenu">
                    <button type="button" role="menuitem" data-action="add" @click="startName('card',lane.id)">{{ t('Add card') }}</button>
                    <button type="button" role="menuitem" data-action="rename" @click="startName('rename',lane.id,lane.name)">{{ t('Rename column') }}</button>
                    <div class="menu-divider" role="separator"/>
                    <button type="button" role="menuitem" data-action="delete" class="menu-danger" @click="deleteLane(lane.column)">{{ t('Delete column') }}</button>
                  </div>
                </div>
              </div>
              <div class="column-cards" :id="lane.column?'column-'+lane.id:undefined" :class="{'drag-over':dragOver===lane.id&&!!dragCard}">
                <div v-for="entry in lane.entries" :key="cardKey(targetFor(entry))" @drop="drop(lane,$event,entry)">
                  <KanbanCardTile :board="entry.board" :column="entry.column" :card="entry.card" :index="entry.index" :show-project="allProjects"
                    :today="today" :locale="locale()" :t="t" :disabled="pending" :dragging="!!dragCard&&cardKey(dragCard)===cardKey(targetFor(entry))"
                    @open="openCard(targetFor(entry),$event)" @drag="beginCard(entry,$event)" @end="endDrag"
                    @remove="confirmRemove(targetFor(entry))"/>
                </div>
              </div>
              <div v-if="lane.column" class="column-footer"><button class="add-card-btn" type="button" :aria-label="t('Add card to {value0}',{value0:laneTitle(lane.name)})" :disabled="pending" @click="startName('card',lane.id)"><span>{{ t('+ Add card') }}</span></button></div>
            </div>
            <div v-if="!allProjects&&board" class="add-column-card"><button class="add-column-btn" type="button" :aria-label="t('Add new column')" :disabled="pending" @click="startName('lane')"><span aria-hidden="true">＋</span><span>{{ t('Add Column') }}</span></button></div>
          </div>
        </main>
      </div>
      <KanbanBoardEditor ref="editor" :t="t" :active="active" :pending="pending" :error="error" :apply="applyBoard"/>
      <dialog ref="nameDialog" class="board-modal" id="kanbanNameDialog" aria-labelledby="kanbanNameTitle" @cancel.prevent="cancelName" @click.self="cancelName">
        <form v-if="naming" class="board-form" method="dialog" @submit.prevent="submitName">
          <h3 id="kanbanNameTitle">{{ t(naming.kind==='card'?'Add card':naming.kind==='rename'?'Rename column':'Add Column') }}</h3>
          <label class="field"><span>{{ t(naming.kind==='card'?'Card title':'Column name') }}</span><input ref="nameInput" v-model="naming.name" class="input" required :maxlength="naming.kind==='card'?120:60" dir="auto" :disabled="pending"/></label>
          <p v-if="error" role="alert">{{ error }}</p>
          <div class="modal-actions"><button type="button" class="btn-ghost" :disabled="pending" @click="cancelName">{{ t('Cancel') }}</button><button type="submit" class="btn-primary" :disabled="pending">{{ t('Save') }}</button></div>
        </form>
      </dialog>
      <KanbanCardEditor v-for="[identity,session] in editors" :key="identity" :active="active&&current===identity" :target="session.target"
          :intent="session.intent" :document="doc" :pending="pending" :conflict="!same(session.pin,confirmed)" :t="t"
          :save="saveCard" :remove="removeCard" :move="(target,board,column)=>transferCard(target,{board,column})"
          :to-goal="target=>transferCard(target)" @close="closeCard(identity)" @dirty="markDirty(identity,$event)"/>
      <div class="toast" :class="{show:notice}" id="toast" role="status">{{ notice }}</div>
    </template>
  </div>
</template>
