<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import RichDocument from '../spa/knowledge/RichDocument.vue'
import { FONTS, SIZES } from '../spa/knowledge/rich-format'
type Shared = {id:string; mode:'read'|'edit'; note:{id:string;title:string;body:string;format:'markdown'|'html'|'rich';updatedAt:number}; revision:string}
const identity = ref<{csrf:string;authenticated:boolean}>()
const note = ref<Shared>()
const title = ref('')
const body = ref('')
const format = ref<Shared['note']['format']>('markdown')
const imageInput = ref<HTMLInputElement>()
const error = ref('')
const status = ref('')
const busy = ref(true)
const conflict = ref(false)
const rich = ref<InstanceType<typeof RichDocument>>()
const t=(key:string)=>key
const editable = computed(()=>note.value?.mode==='edit' && !busy.value && !conflict.value)
const dirty = computed(()=>!!note.value && (note.value.note.title!==title.value || note.value.note.body!==body.value || note.value.note.format!==format.value))
const params = new URLSearchParams(location.hash.slice(1))
const token = ref(params.get('token') || '')
const id = ref(params.get('id') || '')
const invitation = ref(params.get('invite') || '')
const inviteStorage='lifeos-note-invite-return'
try {
  if(!token.value && !id.value && !invitation.value)invitation.value=sessionStorage.getItem(inviteStorage)||''
  sessionStorage.removeItem(inviteStorage)
} catch { /* Optional, only needed across sign-in */ }
const isInvitation=computed(()=>!!invitation.value)
function authPayload(){return token.value ? {token:token.value} : {id:id.value}}
async function api<T>(payload?:Record<string,unknown>):Promise<T> {
  const request = await fetch('/shared-note.php',{method:payload?'POST':'GET',cache:'no-store',credentials:'same-origin',redirect:'error',referrerPolicy:'no-referrer',
    headers:payload?{Accept:'application/json','Content-Type':'application/json','X-CSRF-Token':identity.value?.csrf||''}:{Accept:'application/json'},
    body:payload?JSON.stringify(payload):undefined})
  const result=await request.json()
  if(!request.ok) throw Object.assign(Error(typeof result.error==='string'?result.error:result.error?.message||'This note is unavailable.'), {status:request.status})
  return result
}
function adopt(value:Shared) {
  note.value=value; title.value=value.note.title; body.value=value.note.body; format.value=value.note.format; conflict.value=false
}
async function load() {
  error.value='';status.value='';busy.value=true
  try {
    identity.value=await api<{csrf:string;authenticated:boolean}>()
    if(isInvitation.value)return
    if(!token.value&&!id.value)throw Error('This note is unavailable. Use the complete share link.')
    adopt(await api<Shared>({action:'read',...authPayload()}))
  } catch(e) {error.value=e instanceof Error?e.message:'This note is unavailable.';note.value=undefined}
  finally {busy.value=false}
}
function signIn() {
  try {
    sessionStorage.setItem(inviteStorage,invitation.value)
    location.assign('/login.php?redirect=%2Fshared-note')
  } catch {error.value='Sign in to LifeOS in another tab, then reopen the invitation.'}
}
async function claim(){
  if(!identity.value?.authenticated || !invitation.value || busy.value)return
  busy.value=true;error.value=''
  try {
    const value=await api<Shared>({action:'claim',token:invitation.value})
    id.value=value.id;invitation.value='';token.value=''
    history.replaceState(null,'','/shared-note#id='+encodeURIComponent(id.value))
    adopt(value)
  } catch(e) {error.value=e instanceof Error?e.message:'Unable to accept invitation.'}
  finally {busy.value=false}
}
async function save() {
  if(!editable.value || !dirty.value || !note.value)return
  if(format.value!=='html' && !rich.value?.isReady()){error.value='The document could not be loaded safely. Reload before editing.';return}
  busy.value=true;error.value='';status.value='Saving…'
  try {
    adopt(await api<Shared>({action:'update',...authPayload(),revision:note.value.revision,title:title.value,body:body.value,format:format.value}))
    status.value='Saved'
  } catch(e) {
    status.value='';error.value=e instanceof Error?e.message:'Unable to save.'
    // Keep unsaved edits visible for manual copy after access or revision changes.
    if([401,403,404,409].includes((e as {status?:number})?.status??0))conflict.value=true
  } finally {busy.value=false}
}
function editRich(value:string) {
  if(!editable.value)return
  body.value=value;format.value='rich'
}
async function addImage(event:Event){
  const field=event.target as HTMLInputElement
  const file=field.files?.[0];field.value=''
  if(!file || !editable.value)return
  try {await rich.value?.insertImage(file)}
  catch(e) {error.value=e instanceof Error?e.message:'Unable to insert image.'}
}
function beforeUnload(event:BeforeUnloadEvent){if(dirty.value){event.preventDefault();event.returnValue=''}}
onMounted(()=>{window.addEventListener('beforeunload',beforeUnload);void load()})
onBeforeUnmount(()=>window.removeEventListener('beforeunload',beforeUnload))
</script>
<template>
  <main class="shared-note">
    <header class="shared-header">
      <span class="shared-icon" aria-hidden="true">▤</span><strong>LifeOS · Shared note</strong>
      <span v-if="note" class="shared-permission">{{ note.mode==='edit'?'Can edit':'Read only' }}</span>
    </header>
    <p v-if="error" role="alert" class="shared-error">{{ error }}</p>
    <p v-if="busy && !note" role="status">Loading…</p>
    <section v-else-if="isInvitation && !note" class="shared-paper">
      <h1>Accept note invitation</h1>
      <p>The invitation is single-use and will bind access to your LifeOS account.</p>
      <button v-if="!identity?.authenticated" type="button" class="primary" @click="signIn">Sign in to accept</button>
      <button v-else type="button" class="primary" @click="claim">Accept invitation</button>
    </section>
    <section v-else-if="note" class="shared-paper">
      <label class="sr-only" for="sharedTitle">Note title</label>
      <input id="sharedTitle" v-if="note.mode==='edit'" v-model="title" :readonly="!editable" dir="auto" maxlength="100">
      <h1 v-else dir="auto">{{ title }}</h1>
      <div v-if="note.mode==='edit' && format!=='html'" class="shared-tools" role="toolbar" aria-label="Formatting">
        <button v-for="tool in [{id:'undo',label:'Undo'},{id:'redo',label:'Redo'},{id:'bold',label:'Bold'},{id:'italic',label:'Italic'},{id:'heading',label:'Heading'},{id:'ul',label:'List'},{id:'ol',label:'Numbered list'},{id:'quote',label:'Quote'},{id:'link',label:'Link'}]" :key="tool.id" type="button" :disabled="!editable" @mousedown.prevent @click="rich?.format(tool.id)">{{ tool.label }}</button>
        <button type="button" :disabled="!editable" @mousedown.prevent @click="rich?.format('table')">Insert table</button>
        <template v-if="rich?.isActive('table')">
          <button type="button" :disabled="!editable" @mousedown.prevent @click="rich?.format('row-before')">Add row above</button>
          <button type="button" :disabled="!editable" @mousedown.prevent @click="rich?.format('row-after')">Add row below</button>
          <button type="button" :disabled="!editable" @mousedown.prevent @click="rich?.format('col-before')">Add column before</button>
          <button type="button" :disabled="!editable" @mousedown.prevent @click="rich?.format('col-after')">Add column after</button>
          <button type="button" :disabled="!editable" @mousedown.prevent @click="rich?.format('row-delete')">Delete row</button>
          <button type="button" :disabled="!editable" @mousedown.prevent @click="rich?.format('col-delete')">Delete column</button>
        </template>
        <label class="sr-only" for="sharedFont">Font family</label>
        <select id="sharedFont" :value="rich?.fontValue('fontFamily') || ''" :disabled="!editable" @change="rich?.setFont(($event.target as HTMLSelectElement).value)"><option value="">Default font</option><option v-for="font in FONTS" :key="font" :value="font">{{ font }}</option></select>
        <label class="sr-only" for="sharedSize">Font size</label>
        <select id="sharedSize" :value="rich?.fontValue('fontSize') || ''" :disabled="!editable" @change="rich?.setSize(($event.target as HTMLSelectElement).value)"><option value="">Default size</option><option v-for="size in SIZES" :key="size" :value="size">{{ size }}</option></select>
        <input ref="imageInput" type="file" accept="image/png,image/jpeg,image/webp" hidden @change="addImage">
        <button type="button" :disabled="!editable" @click="imageInput?.click()" title="Up to 2 PNG, JPEG or WebP images, 256 KiB each">Insert image</button>
      </div>
      <p v-if="note.mode==='edit' && format!=='html'" class="shared-image-help">Images: up to 2 per note, 256 KiB each (PNG, JPEG or WebP).</p>
      <RichDocument v-if="format!=='html'" ref="rich" :key="note.id" :body="body" :format="format === 'rich' ? 'rich' : 'markdown'" :active="editable" :label="'Shared note text'" :t="t" @change="editRich" @error="error=$event" />
      <textarea v-else id="sharedBody" v-model="body" :readonly="!editable" aria-label="Shared note text" dir="auto"></textarea>
      <footer v-if="note.mode==='edit'" class="shared-footer">
        <p role="status">{{ status || (dirty ? 'Unsaved changes' : '') }}</p>
        <button class="primary" type="button" :disabled="!editable || !dirty" @click="save">Save changes</button>
      </footer>
      <p v-if="conflict" role="status">Copy any unsaved edits before reloading. The note may have changed or your permission may have been revoked.</p>
    </section>
  </main>
</template>
