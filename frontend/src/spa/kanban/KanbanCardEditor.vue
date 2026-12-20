<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import KanbanCardChecklists from './KanbanCardChecklists.vue'
import KanbanCardDates from './KanbanCardDates.vue'
import KanbanCardTransfer from './KanbanCardTransfer.vue'
import { attachmentSize, useCardFiles } from './useCardFiles'
import { formatDate, hidePopover, locale, newId, recurDate, showAt, tCard, type Translator } from './card-utils'
import {
  cardKey, labelTextColor, locateCard, safeLabelColor,
  type CardTarget, type KanbanCard, type KanbanChecklist, type KanbanCustomField, type KanbanDocument, type KanbanLabel,
} from './model'

type Intent = 'edit'|'move'|'goal'
const props = withDefaults(defineProps<{
  active: boolean; target:CardTarget|null; document: KanbanDocument; intent?:Intent; pending:boolean; conflict:boolean; t?:Translator;
  save:(target:CardTarget,patch:Partial<KanbanCard>,labelDefs?:KanbanLabel[],destinationColumn?:string)=>Promise<boolean>;
  remove:(target:CardTarget)=>Promise<boolean>;
  move:(target:CardTarget,destBoard:string,destColumn:string)=>Promise<boolean>;
  toGoal:(target:CardTarget)=>Promise<boolean>;
}>(),{intent:'edit'})
const emit = defineEmits<{ close:[]; dirty:[value:boolean] }>()
const t: Translator = (key, values) => props.t?.(key,values) ?? tCard(key,values)
const current = computed(() => props.target ? locateCard(props.document,props.target) : undefined)
const source = ():CardTarget|null => current.value && props.target ? {...props.target,columnId:current.value.column.id} : null
const intent = ref<'move'|'goal'|null>(null)
const dialog = ref<HTMLDialogElement>()
const title = ref<HTMLTextAreaElement>()
const description = ref<HTMLTextAreaElement>()
const attachmentInput = ref<HTMLInputElement>()
const labelOptions = ref<HTMLElement>()
const customFields = ref<HTMLElement>()
const membersInput = ref<HTMLInputElement>()
const attachmentUrl = ref<HTMLInputElement>()
const addMenu = ref<HTMLElement>()
const addBtn = ref<HTMLButtonElement>()
const attachMenu = ref<HTMLElement>()
const attachAnchor = ref<HTMLElement>()
const dates = ref<InstanceType<typeof KanbanCardDates>>()
const checklist = ref<InstanceType<typeof KanbanCardChecklists>>()
const openAdd = ref(false)
const openAttach = ref(false)
const openDates = ref(false)
const openChecklist = ref(false)
const showExtra = ref(false)
const showMembers = ref(false)
const showLinks = ref(false)
const showLabels = ref(false)
const showDescription = ref(false)
const showActivity = ref(false)
const draggingFile = ref(false)
const loadedFiles = ref(false)
const busy = ref(false)
const localError = ref('')
const comment = ref('')
const checklistTitle = ref('')
const labelName = ref('')
const labelColor = ref('#2563eb')
const labelDraft = reactive<Record<string,string>>({})
const composers = reactive<Record<string,{text:string;open:boolean}>>({})
const draft = reactive({
  title:'',description:'',priority:'medium',dueDate:'',completed:false,members:'',attachmentUrl:'',column:'',
  labelIds:[] as string[],checklists:[] as KanbanChecklist[],customFields:[] as KanbanCustomField[],
})
const {
  files,maxSize,error:fileError,status:fileStatus,progress:fileProgress,uploading,uploadFailed,removals,load:loadFiles,remove:removeFile,upload,
} = useCardFiles(source,t)
const labelDefs = computed(() => current.value?.board.labelDefs ?? [])
const chips = computed(() => labelDefs.value.filter(label=>draft.labelIds.includes(label.id)))
const projects = computed(() => props.document.boards.filter(board=>board.id!==props.target?.boardId))
const comments = computed(() => [...(current.value?.card.comments ?? [])].reverse())
const validDate = (value: unknown) => {
  if (!value) return null
  const date = new Date(typeof value==='number' ? value : String(value))
  return Number.isFinite(date.getTime()) ? date : null
}
const detailDates = computed(() => {
  const card = current.value?.card
  const created = validDate(card?.createdAt)
  const updated = validDate(card?.updatedAt)
  return [created ? t('Created {date}',{date:created.toLocaleString(locale())}) : '',
    updated ? t('Last updated {date}',{date:updated.toLocaleString(locale())}) : ''].filter(Boolean).join('\n') || t('No earlier activity recorded.')
})
const dateSummary = computed(() => {
  const card = current.value?.card
  return [card?.startDate ? t('Start {date}',{date:formatDate(card.startDate)}) : '',
    draft.dueDate ? t('Due {date}',{date:formatDate(draft.dueDate)}) + (card?.dueTime?' · '+card.dueTime:'') : ''].filter(Boolean).join(' → ')
})
const disabled = computed(() => busy.value || props.pending)
const busyWithFiles = computed(() => disabled.value || uploading.value || !!removals.value.size)
const newDocumentError = computed(() => props.conflict ? t('This document changed elsewhere. Copy your edits and reload.') : localError.value)
const attachmentSection = computed(() => showLinks.value || !!files.value.length || !!fileError.value || !!draft.attachmentUrl)
const serializedLists = () => draft.checklists.map(list=>({id:list.id,title:list.title.trim()||t('Checklist'),
  items:list.items.filter(item=>item.text.trim()).map(item=>({...item,text:item.text.trim()}))}))
const fieldsSnapshot = () => JSON.stringify({
  title:draft.title,description:draft.description,priority:draft.priority,dueDate:draft.dueDate,completed:draft.completed,
  members:draft.members,attachmentUrl:draft.attachmentUrl,column:draft.column,labelIds:draft.labelIds,fields:draft.customFields,
})
const baseFields = ref('')
const baseLists = ref('')
const edited = computed(() => !!baseFields.value && (fieldsSnapshot()!==baseFields.value ||
  JSON.stringify(draft.checklists)!==baseLists.value || !!comment.value.trim() || !!labelName.value.trim() ||
  Object.keys(labelDraft).length > 0 || Object.values(composers).some(item=>item.text.trim()) || uploading.value || !!removals.value.size))
watch(edited,value=>emit('dirty',value))
watch(() => props.target ? cardKey(props.target) : '', () => {
  const card = current.value?.card
  if (!card) return
  const checklists = card.checklists ?? (card.checklist?.length?[{id:'legacy-'+card.id,title:card.checklistTitle||t('Checklist'),items:card.checklist}]:[])
  Object.assign(draft,{
    title:card.title,description:card.description||'',priority:card.priority||'medium',dueDate:card.dueDate||'',
    completed:!!card.completed,members:(card.members||[]).join(', '),attachmentUrl:card.attachmentUrl||'',
    column:current.value?.column.id||'',labelIds:[...(card.labelIds||[])],
    checklists:checklists.map(list=>({...list,items:(list.items||[]).map(item=>({...item}))})),
    customFields:(card.customFields||[]).map(field=>({...field})),
  })
  showExtra.value = !!draft.customFields.length
  showMembers.value = !!draft.members
  showLinks.value = !!draft.attachmentUrl
  comment.value = ''
  checklistTitle.value = t('Checklist')
  baseFields.value = fieldsSnapshot()
  baseLists.value = JSON.stringify(draft.checklists)
},{immediate:true})
watch(() => props.intent, mode => { intent.value = mode === 'edit' ? null : mode },{immediate:true})
watch(dialog, async el => {
  if (!el?.isConnected || !props.active) return
  if (!el.open) el.showModal()
  await nextTick()
  title.value?.focus()
  if (!loadedFiles.value) { loadedFiles.value = true; void loadFiles() }
},{flush:'post'})
watch(() => props.active, active => {
  if (active) return
  openAdd.value = openAttach.value = openDates.value = openChecklist.value = false
})
function resetError() { localError.value = '' }
function dismiss() {
  if (busyWithFiles.value) return
  hidePopover(addMenu.value)
  hidePopover(attachMenu.value)
  dates.value?.close()
  checklist.value?.close()
  dialog.value?.close()
  emit('close')
}
function cancelEditor() {
  if (openDates.value) return dates.value?.close()
  if (openChecklist.value) return checklist.value?.close()
  if (openAttach.value) return closeAttach()
  if (openAdd.value) return closeAdd()
  dismiss()
}
function closeAdd() { hidePopover(addMenu.value); addBtn.value?.focus(); openAdd.value = false }
function closeAttach() { hidePopover(attachMenu.value); attachAnchor.value?.focus(); openAttach.value = false }
function closeMenus() { if(openAdd.value)closeAdd(); if(openAttach.value)closeAttach(); if(openDates.value)dates.value?.close(); if(openChecklist.value)checklist.value?.close() }
onMounted(() => window.addEventListener('resize',closeMenus))
onBeforeUnmount(() => window.removeEventListener('resize',closeMenus))
async function openPanel(which:string, event?:Event) {
  if(openAdd.value) closeAdd()
  const anchor = event?.currentTarget instanceof HTMLElement ? event.currentTarget : addBtn.value
  if (which==='dates') { if(openDates.value) dates.value?.close(); else dates.value?.open(anchor); return }
  if (which==='checklist') { if(openChecklist.value) checklist.value?.close(); else checklist.value?.open(anchor); return }
  if (which==='attach') {
    if (openAttach.value) { closeAttach(); return }
    if (!attachMenu.value) return
    attachAnchor.value = anchor
    showLinks.value = true
    showAt(attachMenu.value,anchor)
    attachmentInput.value?.focus()
    return
  }
  if (which==='members') {
    showMembers.value = !event || showMembers.value===false
    if (showMembers.value) { await nextTick(); membersInput.value?.focus() }
  } else if (which==='labels') {
    showLabels.value = !event || showLabels.value===false
    if (showLabels.value) { await nextTick(); labelOptions.value?.querySelector('input')?.focus() }
  } else if (which==='extra') { showExtra.value = true; await nextTick(); customFields.value?.previousElementSibling?.querySelector('select')?.focus() }
}
function toggleLabel(id:string,value:boolean) {
  draft.labelIds = value ? [...new Set([...draft.labelIds,id])] : draft.labelIds.filter(other=>other!==id)
}
async function editLabel(id:string,patch:Partial<KanbanLabel>) {
  if (disabled.value) return
  const existing = labelDefs.value.find(item=>item.id===id)
  if (!existing) return
  const name = patch.name===undefined ? existing.name : patch.name.trim()
  if (!name || labelDefs.value.some(item=>item.id!==id && item.name.toLowerCase()===name.toLowerCase())) {
    localError.value = t('Label names must be unique')
    return
  }
  if (await persist({},labelDefs.value.map(item=>item.id===id ? {...item,...patch,name} : {...item}))) delete labelDraft[id]
}
async function addLabel() {
  const name = labelName.value.trim()
  if (!name || labelDefs.value.some(label=>label.name.toLowerCase()===name.toLowerCase())) {
    localError.value = t('Enter a unique label name')
    return
  }
  const label = {id:newId(),name,color:safeLabelColor(labelColor.value)}
  if (await persist({},[...labelDefs.value,label])) {
    toggleLabel(label.id,true)
    labelName.value = ''
  }
}
async function deleteLabel(label:KanbanLabel) {
  if (disabled.value || !confirm(t('Delete label "{value0}" from this board and all cards?',{value0:label.name}))) return
  if (await persist({},labelDefs.value.filter(item=>item.id!==label.id))) {
    toggleLabel(label.id,false)
    delete labelDraft[label.id]
  }
}
async function persist(patch:Partial<KanbanCard>,labels?:KanbanLabel[],column?:string) {
  const target = source()
  if (!target || disabled.value) return false
  if (props.conflict) return false
  localError.value = ''
  busy.value = true
  try {
    const ok = await props.save(target,patch,labels,column)
    if (!ok) localError.value = t('Unable to save the card. Please try again.')
    return ok
  } catch (cause) {
    localError.value = cause instanceof Error ? cause.message : t('Unable to save the card. Please try again.')
    return false
  } finally { busy.value = false }
}
async function persistChecklists() {
  const lists = serializedLists()
  if (await persist({checklists:lists,checklist:lists.flatMap(list=>list.items),updatedAt:Date.now()})) baseLists.value = JSON.stringify(lists)
}
async function persistDates(fields:Partial<KanbanCard>) {
  const ok = await persist({...fields,updatedAt:Date.now()})
  if (ok) {
    draft.dueDate = fields.dueDate || ''
    // Instant date changes are already saved; preserve any other unsaved fields.
    if (baseFields.value) baseFields.value = JSON.stringify({...JSON.parse(baseFields.value),dueDate:draft.dueDate})
  }
  return ok
}
async function saveComment() {
  const text = comment.value.trim()
  if (!text) return
  const entry = {id:newId(),text,createdAt:Date.now()}
  if (await persist({comments:[...(current.value?.card.comments??[]),entry]}) && comment.value.trim()===text) comment.value = ''
}
async function addField() {
  draft.customFields.push({id:newId(), name:'',value:''})
  await nextTick()
  customFields.value?.lastElementChild?.querySelector('input')?.focus()
}
async function editDescription() {
  showDescription.value = !showDescription.value
  if (showDescription.value) { await nextTick(); description.value?.focus() }
}
async function saveDraft(close:boolean) {
  const card = current.value?.card
  if (!card || busyWithFiles.value || props.conflict) return false
  if (!draft.title.trim()) {
    localError.value = t('Give the card a title.')
    title.value?.focus()
    return false
  }
  const link = draft.attachmentUrl.trim()
  if (link && !/^https?:\/\//i.test(link)) {
    showLinks.value = true
    localError.value = t('Use an http or https attachment link.')
    await nextTick()
    attachmentUrl.value?.focus()
    return false
  }
  const lists = serializedLists()
  const rule = typeof card.recurring === 'string' ? card.recurring : 'never'
  const next = !card.completed && draft.completed && draft.dueDate ? recurDate(draft.dueDate,rule) : null
  const patch: Partial<KanbanCard> = {
    title:draft.title.trim(),description:draft.description.trim(),priority:draft.priority,dueDate:next ?? draft.dueDate,
    labelIds:draft.labelIds.filter(id=>labelDefs.value.some(label=>label.id===id)),checklists:lists,checklist:lists.flatMap(list=>list.items),
    updatedAt:Date.now(),completed:next?false:draft.completed,members:draft.members.split(',').map(name=>name.trim()).filter(Boolean),
    customFields:draft.customFields.filter(field=>field.name.trim()).map(field=>({...field,name:field.name.trim(),value:field.value.trim()})),
    attachmentUrl:link,
  }
  const beforeFields = fieldsSnapshot()
  const beforeLists = JSON.stringify(draft.checklists)
  const beforeComment = comment.value
  const beforeLabel = labelName.value
  if (!await persist(patch,undefined,draft.column)) return false
  const changed = fieldsSnapshot()!==beforeFields || JSON.stringify(draft.checklists)!==beforeLists ||
    comment.value!==beforeComment || labelName.value!==beforeLabel
  const before = JSON.parse(beforeFields)
  if (draft.dueDate===before.dueDate) draft.dueDate = patch.dueDate || ''
  if (draft.completed===before.completed) draft.completed = !!patch.completed
  baseFields.value = JSON.stringify({...before,dueDate:patch.dueDate || '',completed:!!patch.completed})
  baseLists.value = JSON.stringify(lists)
  if (changed) return false
  if (close) dismiss()
  return true
}
async function deleteCard() {
  const target = source()
  if (!target || busyWithFiles.value || props.conflict || !confirm(t('Delete card "{value0}"?',{value0:current.value?.card.title || ''}))) return
  busy.value = true
  let ok = false
  try { ok = await props.remove(target) }
  catch (cause) { localError.value = cause instanceof Error ? cause.message : t('Unable to delete card.') }
  finally { busy.value = false }
  if (ok) dismiss()
}
function cancelTransfer() { intent.value = null; if (props.intent !== 'edit') dismiss() }
function previewCard() {
  const card = current.value!.card
  return props.intent!=='edit' ? card : {...card,title:draft.title,description:draft.description,dueDate:draft.dueDate,checklists:draft.checklists}
}
async function transfer(board:string,column:string) {
  if (!intent.value || busyWithFiles.value || props.conflict) return false
  if (props.intent==='edit' && !await saveDraft(false)) { intent.value=null; return false }
  const target = source()
  if (!target) return false
  return intent.value==='goal' ? props.toGoal(target) : props.move(target,board,column)
}
async function selectFiles(event:Event) {
  const input = event.target as HTMLInputElement
  await upload(Array.from(input.files ?? []))
  input.value = ''
}
</script>

<template>
  <div :data-lifeos-draft="edited?'kanban-card':undefined">
    <template v-if="active && current">
      <dialog v-if="props.intent==='edit'" ref="dialog" class="card-modal trello-card" id="cardModal" aria-labelledby="cardModalTitle" @cancel.prevent="cancelEditor" @click.self="dismiss">
        <form class="card-form" id="cardForm" @submit.prevent="saveDraft(true)">
          <h2 id="cardModalTitle" class="visually-hidden">{{ t('Card details') }}</h2>
          <header class="trello-topbar">
            <select id="cardList" v-model="draft.column" :aria-label="t('Card list')"><option v-for="list in current.board.columns" :key="list.id" :value="list.id">{{ list.name }}</option></select>
            <div class="trello-top-actions">
              <button type="button" :aria-label="t('Card attachments')" @click="openPanel('attach',$event)"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="9" cy="9" r="1"/><path d="m5 18 5-6 3 3 3-4 3 7"/></svg></button>
              <details class="editor-more"><summary :aria-label="t('More card actions')">⋯</summary><div><button type="button" id="moveCardBtn" :disabled="busyWithFiles" @click="intent='move'">{{ t('Move to another project') }}</button><button type="button" id="goalCardBtn" :disabled="busyWithFiles" @click="intent='goal'">{{ t('Move to goal') }}</button><button type="button" id="deleteCardBtn" class="menu-danger" :disabled="busyWithFiles" @click="deleteCard">{{ t('Delete card') }}</button></div></details>
              <button type="button" id="closeCardModal" :aria-label="t('Close card')" :disabled="busyWithFiles" @click="dismiss"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
            </div>
          </header>
          <div class="trello-body">
            <div class="trello-details">
              <div class="trello-title-row"><input type="checkbox" id="cardCompleted" v-model="draft.completed" :aria-label="t('Mark card complete')" /><textarea ref="title" id="cardTitle" v-model="draft.title" rows="2" maxlength="120" required :aria-label="t('Card title')" dir="auto" :placeholder="t('Card title')" @input="resetError"></textarea></div>
              <div class="trello-action-row">
                <button ref="addBtn" type="button" id="cardAddBtn" aria-haspopup="dialog" :aria-expanded="openAdd" aria-controls="cardAddMenu" @click="openAdd?closeAdd():addMenu&&showAt(addMenu,addBtn)"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>{{ t('Add') }}</button>
                <button type="button" id="cardDatesBtn" aria-haspopup="dialog" :aria-expanded="openDates" aria-controls="cardDatesMenu" @click="openPanel('dates',$event)"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>{{ t('Dates') }}</button>
                <button type="button" id="cardChecklistBtn" aria-haspopup="dialog" :aria-expanded="openChecklist" aria-controls="cardChecklistMenu" @click="openPanel('checklist',$event)"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 3 3 5-6"/></svg>{{ t('Checklist') }}</button>
                <button type="button" data-editor-target="cardMembersSection" :aria-expanded="showMembers" @click="openPanel('members',$event)"><svg viewBox="0 0 24 24"><circle cx="9" cy="7" r="3"/><path d="M3 20v-3a6 6 0 0 1 12 0M19 11v8M15 15h8"/></svg>{{ t('Members') }}</button>
                <button type="button" data-editor-target="cardAttachmentsSection" :aria-expanded="openAttach" @click="openPanel('attach',$event)"><svg viewBox="0 0 24 24"><path d="m9 14 6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l9-9M7 16l9-9"/></svg>{{ t('Attachment') }}</button>
              </div>

              <div id="cardExtra" class="trello-inline-panel" :hidden="!showExtra"><h4>{{ t('Custom fields') }}</h4><label class="field"><span>{{ t('Priority') }}</span><select v-model="draft.priority" class="input" id="cardPriority"><option v-for="[value,label] in [['low','Low'],['medium','Medium'],['high','High']]" :key="value" :value="value">{{ t(label) }}</option></select></label>
                <div id="cardCustomFields" ref="customFields"><div v-for="(field,index) in draft.customFields" :key="field.id" class="custom-field-row">
                  <input v-model="field.name" class="input" maxlength="60" :aria-label="t('Custom field name')" :placeholder="t('Field name')" />
                  <input v-model="field.value" class="input" maxlength="500" :aria-label="t('Custom field value')" :placeholder="t('Value')" />
                  <button type="button" class="btn-ghost" :aria-label="t('Remove {value0}',{value0:field.name||t('Custom field')})" @click="draft.customFields.splice(index,1)">{{ t('Remove') }}</button>
                </div></div>
                <button type="button" class="btn-ghost" id="addCustomFieldBtn" @click="addField">{{ t('+ Add field') }}</button>
              </div>
              <div id="cardDates" class="trello-date-summary" :hidden="!dateSummary"><span>{{ t('Dates') }}</span><button type="button" id="cardDateSummary" @click="openPanel('dates',$event)">{{ dateSummary }}</button></div><input id="cardDueDate" type="hidden" :value="draft.dueDate" />
              <div id="cardMembersSection" class="trello-inline-panel" :hidden="!showMembers"><label class="field"><span>{{ t('Members') }}</span><input ref="membersInput" v-model="draft.members" class="input" id="cardMembers" maxlength="240" :placeholder="t('Names, separated by commas')" /></label></div>
              <section id="cardAttachmentsSection" class="trello-file-section" :hidden="!attachmentSection">
                <div class="trello-section-heading"><svg viewBox="0 0 24 24"><path d="m9 14 6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l9-9M7 16l9-9"/></svg><h4>{{ t('Attachments') }}</h4></div>
                <div id="cardFileAttachments">
                  <template v-if="fileError"><p class="attachment-error" role="alert">{{ fileError }}</p><button class="btn-ghost" type="button" @click="loadFiles">{{ t('Retry') }}</button></template>
                  <div v-for="file in files" :key="file.id" class="card-file-attachment">
                    <span class="card-file-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 3h9l5 5v13H5V3Z"/><path d="M14 3v6h5M8 13h8M8 17h5"/></svg></span>
                    <div><a :href="'/attachments.php?id='+encodeURIComponent(file.id)" :download="file.name">{{ file.name }}</a><small>{{ t('{value0} · Download',{value0:attachmentSize(file.size)}) }}</small></div>
                    <button class="btn-ghost" type="button" :disabled="removals.has(file.id)" @click="removeFile(file)">{{ t('Remove') }}</button>
                  </div>
                </div>
                <label class="field legacy-attachment-link" id="legacyAttachmentField" :hidden="!showLinks&&!draft.attachmentUrl"><span>{{ t('Attachment link') }}</span><input ref="attachmentUrl" v-model="draft.attachmentUrl" class="input" id="cardAttachmentUrl" type="url" placeholder="https://…" /></label>
              </section>
              <section class="trello-labels" aria-labelledby="labelsHeading">
                <h4 id="labelsHeading">{{ t('Labels') }}</h4>
                <div class="trello-label-chips"><div id="cardSelectedLabels"><span v-for="label in chips" :key="label.id" :style="{background:safeLabelColor(label.color),color:labelTextColor(label.color)}">{{ label.name }}</span></div><button type="button" data-editor-target="cardLabelsEditor" :aria-label="t('Edit labels')" :aria-expanded="showLabels" @click="openPanel('labels',$event)">+</button></div>
                <div id="cardLabelsEditor" :hidden="!showLabels"><div id="cardLabelOptions" ref="labelOptions" class="label-options">
                  <div v-for="label in labelDefs" :key="label.id" class="label-option">
                    <input type="checkbox" :checked="draft.labelIds.includes(label.id)" :aria-label="t('Assign {value0}',{value0:label.name})" @change="toggleLabel(label.id,($event.target as HTMLInputElement).checked)" />
                    <input type="color" :value="safeLabelColor(label.color)" :disabled="disabled" :aria-label="t('Color for {value0}',{value0:label.name})" @change="editLabel(label.id,{color:($event.target as HTMLInputElement).value})" />
                    <input class="input" :value="labelDraft[label.id]??label.name" :aria-label="t('Label name')" maxlength="30" @input="labelDraft[label.id]=($event.target as HTMLInputElement).value" @change="editLabel(label.id,{name:labelDraft[label.id]??label.name})" @keydown.enter.prevent="editLabel(label.id,{name:labelDraft[label.id]??label.name})" />
                    <button type="button" class="icon-btn" :disabled="disabled" :aria-label="t('Delete {value0} label',{value0:label.name})" @click="deleteLabel(label)">×</button>
                  </div>
                </div><div class="label-editor"><input v-model="labelName" class="input" id="newLabelName" maxlength="30" :placeholder="t('New label name')" :aria-label="t('New label name')" @keydown.enter.prevent="addLabel" /><input v-model="labelColor" id="newLabelColor" type="color" :aria-label="t('New label color')" /><button class="btn-ghost" id="addLabelBtn" type="button" :disabled="disabled" @click="addLabel">{{ t('Add label') }}</button></div></div>
              </section>
              <section class="trello-description">
                <div class="trello-section-heading"><svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg><h4>{{ t('Description') }}</h4><button type="button" id="editDescriptionBtn" @click="editDescription">{{ t(showDescription?'Done':'Edit') }}</button></div>
                <div id="cardDescriptionPreview" dir="auto" :hidden="showDescription">{{ draft.description || t('Add a more detailed description…') }}</div>
                <textarea ref="description" v-model="draft.description" class="input textarea" id="cardDescription" rows="6" maxlength="2000" dir="auto" :aria-label="t('Description')" :placeholder="t('Add a more detailed description…')" :hidden="!showDescription" @input="resetError"></textarea>
              </section>
              <KanbanCardChecklists ref="checklist" :lists="draft.checklists" :composers="composers" v-model:title="checklistTitle" :disabled="disabled" :t="t" @toggle="openChecklist=$event" @change="persistChecklists" />
              <p class="card-form-error" id="cardFormError" role="alert" :hidden="!newDocumentError">{{ newDocumentError }}</p>
              <div class="trello-save-row"><span id="cardFormMeta" class="card-form-meta">{{ current.column.name }}{{ validDate(current.card.updatedAt) ? ' · '+t('Last updated {date}',{date:validDate(current.card.updatedAt)!.toLocaleDateString(locale())}) : '' }}</span><button type="submit" class="btn-primary" :disabled="busyWithFiles">{{ t('Save changes') }}</button></div>
            </div>
            <aside class="trello-activity" aria-labelledby="activityHeading">
              <div class="trello-activity-heading"><svg viewBox="0 0 24 24"><path d="M4 4h16v13H9l-5 4V4Z"/><path d="M8 8h8M8 12h5"/></svg><h4 id="activityHeading">{{ t('Comments and activity') }}</h4><button type="button" id="toggleActivityDetails" :aria-expanded="showActivity" @click="showActivity=!showActivity">{{ t(showActivity?'Hide details':'Show details') }}</button></div>
              <textarea v-model="comment" id="cardComment" rows="1" maxlength="2000" :placeholder="t('Write a comment…')" :aria-label="t('Write a comment')" dir="auto"></textarea>
              <button type="button" id="saveCommentBtn" class="btn-primary" :hidden="!comment.trim()" :disabled="disabled" @click="saveComment">{{ t('Save comment') }}</button>
              <div id="cardComments" class="trello-comments"><article v-for="item in comments" :key="item.id" class="trello-comment"><span class="comment-avatar">E</span><div><strong>{{ t('You') }}</strong><time :datetime="validDate(item.createdAt)?.toISOString()">{{ validDate(item.createdAt)?.toLocaleString(locale()) }}</time><p dir="auto">{{ item.text }}</p></div></article></div>
              <div id="cardActivityDetails" :hidden="!showActivity">{{ detailDates }}</div>
            </aside>
          </div>

          <div id="cardAddMenu" ref="addMenu" class="card-add-menu" popover="auto" role="dialog" aria-labelledby="cardAddMenuTitle" @toggle="openAdd=($event as ToggleEvent).newState==='open'">
            <header><h3 id="cardAddMenuTitle">{{ t('Add to card') }}</h3><button type="button" id="closeCardAddMenu" :aria-label="t('Close Add to card')" @click="closeAdd"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>
            <button v-for="[id,name,helper,symbol] in [['labels','Labels','Organize, categorize, and prioritize','◈'],['dates','Dates','Start dates, due dates, and reminders','◷'],['checklist','Checklist','Add subtasks','☑'],['members','Members','Assign members','♙'],['attach','Attachment','Add links, files, and documents','↗'],['extra','Custom Fields','Create your own fields','≡']]" :key="id" type="button" @click="openPanel(id)"><span class="add-item-icon" aria-hidden="true">{{ symbol }}</span><span><strong>{{ t(name) }}</strong><small>{{ t(helper) }}</small></span></button>
          </div>
          <KanbanCardDates ref="dates" :card="current.card" :t="t" :persist="persistDates" :disabled="disabled" @toggle="openDates=$event" />
          <div id="cardAttachMenu" ref="attachMenu" class="card-attach-menu" popover="auto" role="dialog" aria-labelledby="cardAttachMenuTitle" @toggle="openAttach=($event as ToggleEvent).newState==='open'">
            <header><h3 id="cardAttachMenuTitle">{{ t('Attach') }}</h3><button type="button" id="closeCardAttachMenu" :aria-label="t('Close Attach')" @click="closeAttach"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>
            <div id="attachmentDropZone" class="attachment-drop-zone" :class="{'drag-over':draggingFile}" @dragover.prevent.stop="draggingFile=true" @dragenter.prevent.stop="draggingFile=true" @dragleave.prevent.stop="draggingFile=false" @drop.prevent.stop="draggingFile=false; upload(Array.from($event.dataTransfer?.files??[]))"><h4>{{ t('Attach a file from your computer') }}</h4><p>{{ t('You can also drag and drop files to upload them.') }}</p><label class="attachment-choose-file" for="uploadCardFiles">{{ t('Choose a file') }}</label><input ref="attachmentInput" type="file" id="uploadCardFiles" multiple class="visually-hidden" :disabled="uploading" @change="selectFiles" /><small id="attachmentSizeLimit">{{ t('Up to {value0} per file',{value0:attachmentSize(maxSize)}) }}</small></div>
            <progress id="attachmentUploadProgress" max="100" :value="fileProgress" :aria-label="t('File upload progress')" :hidden="!uploading"></progress><p id="attachmentUploadStatus" role="status" aria-live="polite" :class="{'attachment-error':uploadFailed}">{{ fileStatus }}</p>
          </div>
        </form>
      </dialog>
      <KanbanCardTransfer v-if="intent" :key="intent" :mode="intent" :card="previewCard()" :projects="projects" :source="current.column" :t="t" :proceed="transfer" :disabled="busyWithFiles||conflict" @cancel="cancelTransfer" @complete="dismiss" />
    </template>
  </div>
</template>
