<script setup lang="ts">
import { computed, nextTick, reactive, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import TodoHabits from './TodoHabits.vue'
import TodoTaskRow from './TodoTaskRow.vue'
import { avoidFriday, nextDue, REPEATS, type Repeat, inView, LIST_COLORS, normalize, sortTasks, VIEWS, type Priority, type Sort, type Subtask, type Task } from './todo-model'
import { loadClassicScript } from './classic'
import css from '../../../public_html/todo/static/style.css?raw'

const props = defineProps<{ active: boolean; taskId?: string }>()
type Revision = string | null
const browser = window as unknown as Window & {
  appStorage: {getItem(key:string):string|null; getRevision(key:string):Revision; writeChecked(key:string,value:string,revision:Revision):Promise<Revision>}
  lifeOsI18n: {t(key:string, params?:Record<string,unknown>):string; number(value:number):string; locale():string}
  lifeOsDates: {localDate():Date}
  lifeOsRecordUuid?: () => string
}
const KEY = 'edi_todos_v1'
const SIDEBAR_KEY = 'lifeos-todo-sidebar-collapsed'
const t = (key:string, params?:Record<string,unknown>) => browser.lifeOsI18n.t(key,params)
const num = (n:number) => browser.lifeOsI18n.number(n)
const localDate = () => browser.lifeOsDates.localDate()
const dayKey = (date=localDate()) => date.toLocaleDateString('en-CA')
const relativeDay = (offset:number) => { const date=localDate(); date.setDate(date.getDate()+offset); return dayKey(date) }
const today = ref(dayKey())
const data = ref(normalize(null))
const ready = ref(false), failed = ref(false)
let disposed = false
let revision:Revision = null, lastSaved = '', dirty = false, writing = false, terminalConflict = false
let saveTimer:ReturnType<typeof setTimeout>|undefined, toastTimer:ReturnType<typeof setTimeout>|undefined
let dayTimer:ReturnType<typeof setInterval>|undefined
const saveState = ref<'saved'|'saving'|'failed'>('saved')
const saveLabel = computed(() => t({saved:'Saved',saving:'Saving…',failed:terminalConflict?'Save conflict. Your edits are still here.':'Save failed. Select to retry.'}[saveState.value]))
const selected = ref<string|null>(null)
const current = computed(() => data.value.tasks.find(task => task.id === selected.value))
const activeList = computed(() => data.value.lists.find(list => list.id === data.value.view))
const activeView = computed(() => VIEWS.find(view => view.id === data.value.view))
const open = computed(() => data.value.tasks.filter(task => !task.done).length)
const search = ref('')
const query = computed(() => search.value.trim().toLocaleLowerCase())
const matchesQuery = (task:Task) => !query.value || [task.title,task.notes,...task.subtasks.map(sub=>sub.title)].join('\n').toLocaleLowerCase().includes(query.value)
const recentFirst = (a:Task,b:Task) => (b.completedAt || 0)-(a.completedAt || 0)
const completed = computed(() => activeList.value || data.value.view === 'inbox' ?
  data.value.tasks.filter(task => task.done && (data.value.view === 'inbox' ? !task.listId : task.listId === data.value.view)) : [])
const filteredCompleted = computed(() => completed.value.filter(matchesQuery).sort(recentFirst))
const visible = computed(() => {
  const view = data.value.view
  const tasks = data.value.tasks.filter(task=>inView(task,view,today.value)&&matchesQuery(task))
  return view==='done' ? tasks.sort(recentFirst) : sortTasks(tasks,view==='upcoming'?'due':data.value.sort)
})
const count = (view:string) => data.value.tasks.filter(task=>inView(task,view,today.value)).length
const overdue = computed(() => data.value.tasks.some(task=>!task.done && !!task.due && task.due<today.value))
const hint = computed(() => {
  if (query.value) return t('Showing matches for “{query}”.',{query:query.value})
  if (activeView.value) return t(activeView.value.hint)
  const taskCount = count(data.value.view)
  return taskCount ? t('{count} open tasks.',{count:num(taskCount)}) : t('Nothing left to do in this list.')
})
const emptyTitle = computed(() => {
  if (query.value) return t('No matching tasks')
  if (data.value.view === 'done') return t('Nothing completed yet')
  if (data.value.view === 'today') return t('Nothing due today')
  return t('All clear')
})
const emptyMessage = computed(() => {
  if (query.value) return t('Try a different search.')
  if (data.value.view === 'done') return t('Finished tasks will collect here.')
  return t('Add a task above to get started.')
})
const subtaskDone = computed(() => current.value?.subtasks.filter(sub=>sub.done).length ?? 0)
const detailMeta = computed(() => {
  const task = current.value
  if (!task) return ''
  const formatted = (date:number,year:boolean) => new Date(date).toLocaleDateString(browser.lifeOsI18n.locale(),{month:'short',day:'numeric',...(year ? {year:'numeric'}:{})})
  return task.done && task.completedAt ? t('Completed {date}',{date:formatted(task.completedAt,false)}) : t('Created {date}',{date:formatted(task.createdAt,true)})
})
function dueLabel(due:string) {
  if (due===today.value) return t('Today')
  if (due===relativeDay(1)) return t('Tomorrow')
  if (due===relativeDay(-1)) return t('Yesterday')
  const date = new Date(due+'T00:00')
  return date.toLocaleDateString(browser.lifeOsI18n.locale(),{month:'short',day:'numeric',...(date.getFullYear()!==localDate().getFullYear()?{year:'numeric'}:{})})
}
const byList = (id:string|null) => data.value.lists.find(list=>list.id===id)

const quickTitle = ref(''), quickDue = ref(''), quickPriority = ref<Priority>('none')
const listName = ref(''), addingList = ref(false)
const subtaskDrafts = reactive(new Map<string,string>())
const subtaskTitle = computed({
  get:() => selected.value ? subtaskDrafts.get(selected.value) ?? '' : '',
  set:(draft:string) => {
    if (!selected.value) return
    if (draft) subtaskDrafts.set(selected.value,draft)
    else subtaskDrafts.delete(selected.value)
  },
})
const parkedSubtask = computed(() => [...subtaskDrafts.values()].some(draft => !!draft.trim()))
const quickInput = ref<HTMLInputElement>(), searchInput = ref<HTMLInputElement>(), subtaskInput = ref<HTMLInputElement>()
const listInput = ref<HTMLInputElement>(), detailTitle = ref<HTMLTextAreaElement>(), viewTitle = ref<HTMLElement>()
const sidebar = ref<HTMLElement>(), sidebarOpenButton = ref<HTMLButtonElement>(), sidebarToggle = ref<HTMLButtonElement>()
const mobile = ref(false), sidebarOpen = ref(false), collapsed = ref(false)
const drawer = computed(() => mobile.value && sidebarOpen.value)
try { collapsed.value = localStorage.getItem(SIDEBAR_KEY) === 'true' } catch { /* Device preferences are optional. */ }
const toast = ref<{text:string; undo?:()=>void}>()
function notify(text:string, undo?:()=>void) {
  clearTimeout(toastTimer); toast.value={text,undo}
  toastTimer=setTimeout(()=>{toast.value=undefined},undo?6000:2600)
}
function undoToast() { const action=toast.value?.undo; toast.value=undefined; clearTimeout(toastTimer); action?.() }

async function save() {
  if (disposed || !ready.value || writing || terminalConflict) return
  if (JSON.stringify(data.value)===lastSaved) { dirty=false; saveState.value='saved'; return }
  writing=true; saveState.value='saving'
  try {
    while (!disposed && JSON.stringify(data.value)!==lastSaved) {
      const next=JSON.stringify(data.value)
      revision=await browser.appStorage.writeChecked(KEY,next,revision)
      lastSaved=next
    }
    dirty=false; saveState.value='saved'
  } catch (error) {
    terminalConflict=!!(error && typeof error==='object' && 'stateConflict' in error && error.stateConflict===true)
    saveState.value='failed'
  } finally { writing=false }
}
function edit(debounce=false) {
  dirty=true
  clearTimeout(saveTimer)
  if (debounce) {
    if (!terminalConflict) saveState.value='saving'
    saveTimer=setTimeout(()=>{void save()},300)
  } else void save()
}
const touch = (task:Task) => { task.updatedAt=Date.now() }
function setDone(task:Task, done:boolean) {
  if (task.done===done) return
  if (done && task.repeat && !task.nextId) {
    const now=Date.now()
    const anchorDay=task.repeat==='Monthly' ? task.anchorDay || Number((task.due||today.value).slice(-2)) : undefined
    const id=newId()
    data.value.tasks.push({...task,id,anchorDay,createdAt:now,updatedAt:now,
      due:nextDue(task.due,task.repeat,today.value,anchorDay,task.skipFriday),
      subtasks:task.subtasks.map(sub=>({...sub,id:newId(),done:false}))})
    task.nextId=id
  } else if (!done && task.nextId) {
    // Undo only an untouched successor. Preserve later work as its own series.
    const next=data.value.tasks.find(item=>item.id===task.nextId)
    if (next && !next.done && next.updatedAt===next.createdAt)
      data.value.tasks=data.value.tasks.filter(item=>item.id!==next.id)
    else task.repeat=undefined
    task.nextId=undefined
  }
  task.done=done; task.completedAt=done ? Date.now() : null; touch(task); edit()
  if (done) notify(t('Task completed'),()=>{ const live=data.value.tasks.find(item=>item.id===task.id); if(live) setDone(live,false) })
}
function selectTask(id:string|null) { selected.value=id }
function selectView(view:string) {
  data.value.view=view; edit()
  if(mobile.value) { sidebarOpen.value=false; void nextTick(()=>viewTitle.value?.focus()) }
}
function toggleSidebar() {
  if (mobile.value) return closeSidebar(true)
  collapsed.value=!collapsed.value
  try { localStorage.setItem(SIDEBAR_KEY,String(collapsed.value)) } catch { /* Device preferences are optional. */ }
}
function closeSidebar(restore=false) {
  sidebarOpen.value=false
  if (restore && mobile.value) void nextTick(()=>sidebarOpenButton.value?.focus())
}
function openSidebar() { sidebarOpen.value=true; void nextTick(()=>sidebarToggle.value?.focus()) }
function newList() { listName.value=''; addingList.value=true; void nextTick(()=>listInput.value?.focus()) }
function finishList() {
  if (!addingList.value) return
  const name=listName.value.trim()
  addingList.value=false
  if (!name) return
  const list={id:newId(),name,color:LIST_COLORS[data.value.lists.length%LIST_COLORS.length]}
  data.value.lists.push(list); data.value.view=list.id; edit()
  if (mobile.value) closeSidebar()
  void nextTick(()=>quickInput.value?.focus())
}
function renameList() {
  const list=activeList.value
  const name=list && window.prompt(t('Rename list'),list.name)?.trim()
  if (list && name) { list.name=name.slice(0,60); edit() }
}
function deleteList() {
  const list=activeList.value
  if (!list) return
  const n=data.value.tasks.filter(task=>task.listId===list.id).length
  if (!window.confirm(n ? t('Delete “{name}”? Its {count} tasks will move to the Inbox.',{name:list.name,count:num(n)}) : t('Delete “{name}”?',{name:list.name}))) return
  for (const task of data.value.tasks) if(task.listId===list.id) task.listId=null
  data.value.lists=data.value.lists.filter(item=>item.id!==list.id); data.value.view='inbox'; edit()
}
const newId = () => browser.lifeOsRecordUuid ? browser.lifeOsRecordUuid() : crypto.randomUUID()
function addTask() {
  const title=quickTitle.value.trim()
  if(!title) return
  const now=Date.now()
  data.value.tasks.push({id:newId(),title,notes:'',due:quickDue.value || (data.value.view==='today'?today.value:''),priority:quickPriority.value,listId:activeList.value?.id ?? null,done:false,subtasks:[],createdAt:now,updatedAt:now,completedAt:null})
  quickTitle.value=''; quickDue.value=''; quickPriority.value='none'; edit()
}
function clearCompleted() {
  const done=completed.value.slice()
  if (!done.length || !window.confirm(t('Delete {count} completed tasks?',{count:num(done.length)}))) return
  const ids=new Set(done.map(task=>task.id))
  data.value.tasks=data.value.tasks.filter(task=>!ids.has(task.id))
  if(selected.value && ids.has(selected.value)) selectTask(null)
  const drafts = new Map(done.flatMap(task => {
    const draft = subtaskDrafts.get(task.id)
    subtaskDrafts.delete(task.id)
    return draft ? [[task.id,draft] as const] : []
  }))
  edit(); notify(t('Deleted')+' · '+num(done.length),()=>{
    const existing=new Set(data.value.tasks.map(task=>task.id))
    for(const task of done) if(!existing.has(task.id)){
      data.value.tasks.push(task); existing.add(task.id)
      const draft = drafts.get(task.id)
      if(draft)subtaskDrafts.set(task.id,draft)
    }
    edit()
  })
}
function changeDetail<K extends 'skipFriday'|'repeat'|'title'|'due'|'notes'|'priority'|'listId'>(field:K,value:Task[K]) {
  const task=current.value
  if (!task || task[field]===value) return
  if(field==='due'||field==='repeat') task.anchorDay=undefined
  if(field==='repeat' && value && !task.due) task.due=today.value
  if(field==='due' && !value) task.repeat=undefined
  task[field]=value
  if (!task.repeat) task.skipFriday=undefined
  avoidFriday(task)
  touch(task); edit(field==='title'||field==='notes')
}
function finishTitle() {
  const task=current.value
  if (!task) return
  const title=task.title.trim()||'Untitled task'
  if(task.title!==title){ task.title=title; touch(task) }
  if (dirty || JSON.stringify(data.value)!==lastSaved) edit()
}
function deleteTask() {
  const task=current.value
  if(!task) return
  const index=data.value.tasks.findIndex(item=>item.id===task.id)
  const draft = subtaskDrafts.get(task.id)
  subtaskDrafts.delete(task.id)
  data.value.tasks.splice(index,1); selectTask(null); edit()
  notify(t('Task deleted'),()=>{
    if (!data.value.tasks.some(item=>item.id===task.id)) data.value.tasks.splice(index,0,task)
    if(draft)subtaskDrafts.set(task.id,draft)
    selectTask(task.id); edit()
  })
}
function addSubtask() {
  const title=subtaskTitle.value.trim(), task=current.value
  if(!title || !task) return
  task.subtasks.push({id:newId(),title,done:false})
  subtaskTitle.value=''; touch(task); edit()
}
function changeSubtask(sub:Subtask, content:Partial<Pick<Subtask,'title'|'done'>>) {
  const task=current.value
  if(!task || !task.subtasks.some(item=>item.id===sub.id)) return
  Object.assign(sub,content); touch(task); edit('title' in content)
}
function finishSubtask(sub:Subtask) {
  const title=sub.title.trim()
  if(!title){ removeSubtask(sub); return }
  if(title!==sub.title) changeSubtask(sub,{title})
  if (dirty) edit()
}
function removeSubtask(sub:Subtask) {
  const task=current.value
  if(!task || !task.subtasks.some(item=>item.id===sub.id)) return
  task.subtasks=task.subtasks.filter(item=>item.id!==sub.id); touch(task); edit()
}
function fitTitle() {
  const el=detailTitle.value
  if(el && props.active){ el.style.height='auto'; el.style.height=el.scrollHeight+'px' }
}
const value=(event:Event)=>(event.target as HTMLInputElement).value
const checked=(event:Event)=>(event.target as HTMLInputElement).checked
const blur=(event:Event)=>(event.target as HTMLElement).blur()
function onKey(event:KeyboardEvent) {
  if(!props.active || !ready.value) return
  if(drawer.value){
    if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();closeSidebar(true);return}
    if(event.key==='Tab'){
      const stops=[...(sidebar.value?.querySelectorAll<HTMLElement>('button,input,select,[tabindex="0"]')??[])]
        .filter(el=>!el.hasAttribute('disabled') && el.getClientRects().length)
      const first=stops[0],last=stops.at(-1)
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}
    }
    return
  }
  const typing=event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')
  if(event.key==='/'&&!typing){event.preventDefault();searchInput.value?.focus()}
  else if(event.key.toLowerCase()==='n'&&!typing&&!event.metaKey&&!event.ctrlKey){event.preventDefault();quickInput.value?.focus()}
  else if(event.key==='Escape'&&event.target===searchInput.value){search.value='';searchInput.value?.blur()}
  else if(event.key==='Escape'&&selected.value&&!typing)selectTask(null)
}
const smallScreen = matchMedia('(max-width: 760px)')
function size() {
  const focused=!!sidebar.value?.contains(document.activeElement)
  mobile.value=smallScreen.matches; sidebarOpen.value=false
  if(mobile.value&&focused)void nextTick(()=>sidebarOpenButton.value?.focus())
}
function adopt() {
  if (!ready.value || dirty || writing) return
  const raw=browser.appStorage.getItem(KEY), next=browser.appStorage.getRevision(KEY)
  if (!raw || next===revision) return
  try { const canonical=normalize(JSON.parse(raw)); data.value=canonical; lastSaved=JSON.stringify(canonical); revision=next }
  catch { return }
  if(selected.value && !current.value)selectTask(null)
}
function applyTarget(id?:string, clear=false){
  if(id && data.value.tasks.some(task=>task.id===id))selectTask(id)
  else if(clear)selectTask(null)
}
let routedTaskId:string|undefined
watch([()=>props.active,()=>props.taskId],([active,id],[wasActive])=>{
  if(!active){closeSidebar();return}
  if(!ready.value)return
  if(routedTaskId!==id){applyTarget(id,wasActive&&!!routedTaskId);routedTaskId=id}
  today.value=dayKey(); void nextTick(fitTitle)
})
watch(()=>[current.value?.id,current.value?.title],()=>void nextTick(fitTitle))
const lifetime=new AbortController()
const scopedCss='@scope (.lifeos-spa-todo) {\n'+css.replace(/^@import[^;]*;[^\n]*\n/m,'')
  .replace('html, body {',':scope {').replace(':root',':scope')
  .replace('[data-theme="light"]','html[data-theme="light"] :scope').replace('html[dir="rtl"]','html[dir="rtl"] :scope')
  .replaceAll('.todo-sidebar-open',':scope.todo-sidebar-open')+'\n}'
onMounted(async()=>{
  const style=document.createElement('style')
  style.textContent=scopedCss;document.head.append(style)
  lifetime.signal.addEventListener('abort',()=>style.remove(),{once:true})
  try{
    await Promise.all([browser.appStorageReady,browser.lifeOsRecordUuid ? Promise.resolve() : loadClassicScript('/assets/record-uuid.js?v=goal-uuid-1')])
    if(disposed)return
    const raw=browser.appStorage.getItem(KEY)
    try{data.value=normalize(raw ? JSON.parse(raw):null)}catch{data.value=normalize(null)}
    revision=browser.appStorage.getRevision(KEY);lastSaved=JSON.stringify(data.value)
    routedTaskId=props.taskId;applyTarget(routedTaskId)
    size();ready.value=true
    dayTimer=setInterval(()=>{if(props.active)today.value=dayKey()},60000)
    const signal=lifetime.signal
    window.addEventListener('app-storage-change',adopt,{signal})
    window.addEventListener('resize',fitTitle,{signal})
    smallScreen.addEventListener('change',size,{signal})
    document.addEventListener('keydown',onKey,{capture:true,signal})
  }catch{if(!disposed)failed.value=true}
})
onBeforeUnmount(()=>{disposed=true;lifetime.abort();clearTimeout(saveTimer);clearTimeout(toastTimer);clearInterval(dayTimer)})
</script>

<template>
<div class="lifeos-spa-todo" :class="{'todo-sidebar-open':drawer}" :data-lifeos-draft="parkedSubtask ? 'todo-subtask' : undefined" :hidden="!active">
  <p v-if="failed" role="alert">{{ t('Unable to load your workspace. Reload to retry.') }}</p>
  <template v-else-if="ready">
<main class="app">
    <header class="page-header" :inert="drawer">
      <div class="page-title">
        <div class="title-line">
          <button type="button" class="icon-btn sidebar-open-button" id="sidebarOpen" ref="sidebarOpenButton" :aria-label="t('Show lists')" :title="t('Show lists')" aria-controls="todoSidebar" :aria-expanded="drawer" @click="openSidebar"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M13 9h4M13 13h4"/></svg></button>
          <h1>{{t('Todo')}}</h1>
          <span class="count-pill" id="openCount">{{ t('{count} open',{count:num(open)}) }}</span>
        </div>
      </div>
      <div class="header-actions">
        <span class="save-status" id="saveStatus" role="status" tabindex="0" :data-state="saveState" @click="dirty && save()" @keydown.enter="dirty && save()">{{saveLabel}}</span>
        <label class="search-field">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input id="searchInput" ref="searchInput" v-model="search" type="search" :placeholder="t('Search tasks')" :aria-label="t('Search tasks')" autocomplete="off">
          <kbd>/</kbd>
        </label>
      </div>
    </header>

    <section class="todo-workspace" :class="{'has-detail':current,'sidebar-collapsed':!mobile&&collapsed}">
      <aside class="todo-sidebar" id="todoSidebar" ref="sidebar" :aria-label="t('Task views and lists')" :role="mobile?'dialog':'complementary'" :aria-modal="drawer?true:undefined" :inert="mobile&&!drawer">
        <div class="sidebar-top"><h2>{{t('Views')}}</h2><button type="button" class="icon-btn" id="sidebarToggle" ref="sidebarToggle" :aria-label="t(!mobile&&collapsed?'Show lists':'Hide lists')" :title="t(!mobile&&collapsed?'Show lists':'Hide lists')" aria-controls="sidebarContent" :aria-expanded="mobile?drawer:!collapsed" @click="toggleSidebar"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 9l-3 3 3 3"/></svg></button></div>
        <div class="sidebar-content" id="sidebarContent" :hidden="!mobile&&collapsed">
        <nav class="view-list" id="viewList" :aria-label="t('Views')">
          <button v-for="view in VIEWS" :key="view.id" type="button" class="view-item" :data-view="view.id" :aria-current="data.view===view.id" @click="selectView(view.id)">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path v-if="view.id==='inbox'" d="M22 12h-6l-2 3h-4l-2-3H2M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1Z"/>
              <template v-else-if="view.id==='today'"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></template>
              <template v-else-if="view.id==='upcoming'"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 11h18"/></template>
              <path v-else-if="view.id==='all'" d="M9 6h11M9 12h11M9 18h11M3 6l1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2"/>
              <template v-else><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></template>
            </svg>
            <span class="view-name">{{t(view.name)}}</span>
            <span class="view-count" :class="{alert:view.id==='today'&&overdue}">{{view.id!=='done'&&count(view.id)?num(count(view.id)):''}}</span>
          </button>
        </nav>
        <div class="sidebar-heading">
          <h2>{{t('Lists')}}</h2>
          <button type="button" class="icon-btn" id="newListBtn" @click="newList" :title="t('New list')" :aria-label="t('New list')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
        </div>
        <nav class="view-list" id="customLists" :aria-label="t('Lists')">
          <button v-for="list in data.lists" :key="list.id" type="button" class="view-item" :data-view="list.id" :aria-current="data.view===list.id" @click="selectView(list.id)">
            <i class="list-dot" :style="{background:list.color}"></i>
            <span class="view-name" dir="auto" data-i18n-skip>{{list.name}}</span>
            <span class="view-count">{{count(list.id)?num(count(list.id)):''}}</span>
          </button>
        </nav>
        <form class="new-list-form" id="newListForm" :hidden="!addingList" @submit.prevent="finishList">
          <label class="sr-only" for="newListName">{{t('List name')}}</label>
          <input id="newListName" ref="listInput" v-model="listName" @blur="finishList" @keydown.esc.stop.prevent="listName=''; blur($event)" maxlength="60" :placeholder="t('List name')" autocomplete="off" dir="auto">
        </form>
        </div>
      </aside>

      <section class="task-column" aria-labelledby="viewTitle" :inert="drawer">
        <div class="task-column-head">
          <div>
            <h2 id="viewTitle" ref="viewTitle" tabindex="-1" dir="auto" data-i18n-skip>{{activeView?t(activeView.name):activeList?.name}}</h2>
            <p id="viewHint">{{hint}}</p>
          </div>
          <div class="column-actions">
            <label class="sr-only" for="sortSelect">{{t('Sort tasks')}}</label>
            <select id="sortSelect" class="select" :value="data.sort" :hidden="data.view==='upcoming'" @change="data.sort=value($event) as Sort; edit()">
              <option value="smart">{{t('Smart order')}}</option>
              <option value="due">{{t('Due date')}}</option>
              <option value="priority">{{t('Priority')}}</option>
              <option value="created">{{t('Newest first')}}</option>
              <option value="title">{{t('Name')}}</option>
            </select>
            <button type="button" class="ghost-btn" id="listMenuBtn" :hidden="!activeList" @click="renameList">{{t('Rename list')}}</button>
            <button type="button" class="ghost-btn danger" id="deleteListBtn" :hidden="!activeList" @click="deleteList">{{t('Delete list')}}</button>
          </div>
        </div>

        <form class="quick-add" id="quickAdd" :hidden="data.view==='done'" @submit.prevent="addTask">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
          <label class="sr-only" for="quickTitle">{{t('New task')}}</label>
          <input id="quickTitle" v-model="quickTitle" ref="quickInput" maxlength="300" :placeholder="t('Add a task… press Enter to save')" autocomplete="off" dir="auto">
          <label class="sr-only" for="quickDue">{{t('Due date')}}</label>
          <input id="quickDue" v-model="quickDue" type="date" :title="t('Due date')">
          <label class="sr-only" for="quickPriority">{{t('Priority')}}</label>
          <select id="quickPriority" v-model="quickPriority" class="select" :title="t('Priority')">
            <option value="none">{{t('No priority')}}</option>
            <option value="low">{{t('Low')}}</option>
            <option value="medium">{{t('Medium')}}</option>
            <option value="high">{{t('High')}}</option>
          </select>
          <button type="submit" class="btn-primary">{{t('Add')}}</button>
        </form>

        <TodoHabits v-if="active && (data.view==='today'||data.view==='all')" :day="today" :options="data.habitOptions" :query="query" :t="t" :num="num"/>
        <ol class="task-list" id="taskList" :aria-label="t('Tasks')">
          <TodoTaskRow v-for="task in visible" :key="task.id" :task="task" :selected="selected===task.id" :list="task.listId!==data.view?byList(task.listId):undefined" :today="today" :due-label="dueLabel" :t="t" :num="num" @open="force=>selectTask(force||selected!==task.id?task.id:null)" @done="done=>setDone(task,done)"/>
        </ol>
        <div class="empty-state" id="emptyState" :hidden="!!visible.length">
          <div class="empty-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4 10-10"/></svg></div>
          <strong id="emptyTitle">{{emptyTitle}}</strong>
          <span id="emptyText">{{emptyMessage}}</span>
        </div>

        <details class="done-section" id="doneSection" :hidden="!filteredCompleted.length">
          <summary><span id="doneLabel">{{t('Completed · {count}',{count:num(filteredCompleted.length)})}}</span><button type="button" class="ghost-btn" id="clearDoneBtn" @click.prevent="clearCompleted">{{t('Clear completed')}}</button></summary>
          <ol class="task-list" id="doneList" :aria-label="t('Completed tasks')">
            <TodoTaskRow v-for="task in filteredCompleted" :key="task.id" :task="task" :selected="selected===task.id" :list="task.listId!==data.view?byList(task.listId):undefined" :today="today" :due-label="dueLabel" :t="t" :num="num" @open="force=>selectTask(force||selected!==task.id?task.id:null)" @done="done=>setDone(task,done)"/>
          </ol>
        </details>
      </section>

      <aside class="task-detail" id="taskDetail" :aria-label="t('Task details')" :hidden="!current" :inert="drawer">
        <template v-if="current">
        <div class="detail-head">
          <label class="check" :title="t('Mark complete')">
            <input type="checkbox" id="detailDone" :checked="current.done" @change="setDone(current,checked($event))">
            <span aria-hidden="true"></span>
            <span class="sr-only">{{t('Completed')}}</span>
          </label>
          <label class="sr-only" for="detailTitle">{{t('Task name')}}</label>
          <textarea id="detailTitle" ref="detailTitle" :value="current.title" class="detail-title" :class="{done:current.done}" @input="changeDetail('title',value($event).replace(/\n/g,' '))" @keydown.enter.prevent="blur" @blur="finishTitle" rows="1" maxlength="300" dir="auto" :placeholder="t('Task name')"></textarea>
          <button type="button" class="icon-btn" id="closeDetail" @click="selectTask(null)" :title="t('Close')" :aria-label="t('Close details')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
        </div>

        <div class="detail-fields">
          <label class="field">
            <span>{{t('Due date')}}</span>
            <input type="date" id="detailDue" :value="current.due" @change="changeDetail('due',value($event))">
          </label>
          <label class="field">
            <span>{{t('Repeat')}}</span>
            <select id="detailRepeat" class="select" :disabled="current.done" :value="current.repeat || ''" @change="changeDetail('repeat',(value($event)||undefined) as Repeat|undefined)">
              <option value="">{{t('Does not repeat')}}</option>
              <option v-for="r in REPEATS" :key="r" :value="r">{{t(r)}}</option>
            </select>
          </label>
          <label v-if="current.repeat && !current.done">
            <input id="skipFriday" type="checkbox" :checked="current.skipFriday" @change="changeDetail('skipFriday',checked($event))">
            {{t('Skip Fridays')}}
          </label>
          <label class="field">
            <span>{{t('Priority')}}</span>
            <select id="detailPriority" class="select" :value="current.priority" @change="changeDetail('priority',value($event) as Priority)">
              <option value="none">{{t('None')}}</option>
              <option value="low">{{t('Low')}}</option>
              <option value="medium">{{t('Medium')}}</option>
              <option value="high">{{t('High')}}</option>
            </select>
          </label>
          <label class="field">
            <span>{{t('List')}}</span>
            <select id="detailList" class="select" :value="current.listId??''" @change="changeDetail('listId',value($event)||null)"><option value="">{{t('Inbox')}}</option><option v-for="list in data.lists" :key="list.id" :value="list.id" dir="auto" data-i18n-skip>{{list.name}}</option></select>
          </label>
        </div>

        <section class="detail-block">
          <div class="detail-block-head">
            <h3>{{t('Subtasks')}}</h3>
            <span class="subtask-count" id="subtaskCount">{{current.subtasks.length?t('{done} of {total}',{done:num(subtaskDone),total:num(current.subtasks.length)}):''}}</span>
          </div>
          <div class="progress" id="subtaskProgress" :hidden="!current.subtasks.length"><span :style="{width:(current.subtasks.length?subtaskDone/current.subtasks.length*100:0)+'%'}"></span></div>
          <ul class="subtask-list" id="subtaskList">
            <li v-for="sub in current.subtasks" :key="sub.id" class="subtask" :class="{done:sub.done}" :data-sub="sub.id">
              <label class="check small"><input type="checkbox" :checked="sub.done" @change="changeSubtask(sub,{done:checked($event)})"><span aria-hidden="true"></span><span class="sr-only">{{t('Done')}}</span></label>
              <input type="text" :value="sub.title" maxlength="300" dir="auto" :aria-label="t('Subtask')" @input="changeSubtask(sub,{title:value($event)})" @keydown.enter.prevent="subtaskInput?.focus()" @blur="finishSubtask(sub)">
              <button type="button" class="icon-btn" data-remove-sub :aria-label="t('Remove subtask')" :title="t('Remove subtask')" @click="removeSubtask(sub)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
            </li>
          </ul>
          <form class="subtask-add" id="subtaskAdd" @submit.prevent="addSubtask">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
            <label class="sr-only" for="subtaskTitle">{{t('New subtask')}}</label>
            <input id="subtaskTitle" v-model="subtaskTitle" ref="subtaskInput" maxlength="300" :placeholder="t('Add a subtask')" autocomplete="off" dir="auto">
          </form>
        </section>

        <section class="detail-block">
          <div class="detail-block-head"><h3><label for="detailNotes">{{t('Description')}}</label></h3></div>
          <textarea id="detailNotes" :value="current.notes" @input="changeDetail('notes',value($event))" @blur="dirty && edit()" class="detail-notes" maxlength="20000" dir="auto" :placeholder="t('Add details, links or context…')"></textarea>
        </section>

        <footer class="detail-foot">
          <span id="detailMeta">{{detailMeta}}</span>
          <button type="button" class="ghost-btn danger" id="deleteTask" @click="deleteTask"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>{{t('Delete')}}</button>
        </footer>
        </template>
      </aside>
    </section>
  </main>
  <button type="button" class="sidebar-backdrop" id="sidebarBackdrop" :aria-label="t('Close lists')" tabindex="-1" :hidden="!drawer" @click="closeSidebar(true)"></button>
  <div class="toast" id="toast" role="status" aria-live="polite" :class="{show:toast}"><span v-if="toast">{{toast.text}}</span><button v-if="toast?.undo" type="button" @click="undoToast">{{t('Undo')}}</button></div>
  </template>
</div>
</template>
