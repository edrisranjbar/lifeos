<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import type { Translate } from './notepad-model'
type Grant = {id:string; kind:'link'|'email'; mode:'read'|'edit'; status:'active'|'pending'; email?:string}
const props = defineProps<{active:boolean; noteId:string; noteTitle:string; prepare:()=>Promise<boolean>; t:Translate}>()
const emit = defineEmits<{closed:[]; failed:[message:string]}>()
const dialog = ref<HTMLDialogElement>()
const grants = ref<Grant[]>([])
const available = ref(false)
const busy = ref(false)
const status = ref('')
const csrf = ref('')
const link = ref('')
const email = ref('')
const mode = ref<'read'|'edit'>('read')
const pinned = ref('')
let generation = 0

async function request<T>(body?:Record<string,unknown>):Promise<T> {
  const res = await fetch('/notepad-shares.php' + (!body ? '?' + new URLSearchParams({note:pinned.value}) : ''), {
    method:body ? 'POST' : 'GET', cache:'no-store', credentials:'same-origin', redirect:'error', referrerPolicy:'no-referrer',
    headers:body ? {Accept:'application/json','Content-Type':'application/json','X-CSRF-Token':csrf.value} : {Accept:'application/json'},
    body:body ? JSON.stringify(body) : undefined
  })
  const value = await res.json()
  if(!res.ok) throw Error(props.t(typeof value.error==='string' ? value.error : value.error?.message || 'Unable to manage sharing.'))
  return value
}
async function load() {
  const {grants:rows,csrf:token,emailAvailable} = await request<{grants:Grant[];csrf:string;emailAvailable:boolean}>()
  grants.value = rows; csrf.value=token; available.value=emailAvailable
}
async function open() {
  if(busy.value || dialog.value?.open) return
  const current = ++generation
  pinned.value = props.noteId
  busy.value = true; status.value = ''; grants.value=[]; email.value=''; mode.value='read'; link.value=''; csrf.value=''
  try {
    if(!await props.prepare()) throw Error(props.t('Save the note before sharing.'))
    await load()
    await nextTick()
    if(current===generation && props.active && pinned.value===props.noteId && dialog.value?.isConnected) dialog.value.showModal()
  } catch(error) {
    if(current===generation) emit('failed',error instanceof Error ? error.message : props.t('Unable to manage sharing.'))
  } finally {busy.value=false}
}
async function create(kind:'link'|'email') {
  if(busy.value || !csrf.value || pinned.value!==props.noteId || (kind==='email' && (!available.value|| !email.value.trim())))return
  const current = generation
  busy.value=true; status.value=''; link.value=''
  try {
    const data = await request<{grant:Grant;token?:string}>({action:'create',noteId:pinned.value,mode:mode.value,...(kind==='email'?{email:email.value.trim()}: {})})
    if(current!==generation)return
    if(kind==='link' && data.token) {
      // The secret appears only once; never put it in a query or a log.
      link.value = new URL('/shared-note#token='+encodeURIComponent(data.token),window.location.origin).href
      status.value=props.t('Copy this link now. The secret cannot be retrieved later.')
    } else if(kind==='email') {status.value=props.t('Invitation sent. Access begins when the recipient accepts.');email.value=''}
    await load()
  } catch(error) {if(current===generation)status.value=error instanceof Error ? error.message : props.t('Unable to manage sharing.')}
  finally {busy.value=false}
}
async function revoke(id:string) {
  if(busy.value || !csrf.value || pinned.value!==props.noteId)return
  busy.value=true; status.value='';link.value=''
  try {
    await request({action:'revoke',id})
    await load()
    status.value=props.t('Access revoked.')
  } catch(error) {status.value=error instanceof Error ? error.message : props.t('Unable to manage sharing.')}
  finally {busy.value=false}
}
async function copy() {
  if(!link.value)return
  try {await navigator.clipboard.writeText(link.value);status.value=props.t('Link copied.')}
  catch {status.value=props.t('Select and copy the link.')}
}
function reset() {
  generation++; link.value='';email.value='';csrf.value='';status.value='';grants.value=[]
  emit('closed')
}
watch(()=>[props.active,props.noteId],()=> {if(dialog.value?.open)dialog.value.close();else generation++})
defineExpose({open})
</script>
<template>
  <dialog ref="dialog" class="notepad-share-dialog" aria-labelledby="shareNoteHeading" @cancel="busy && $event.preventDefault()" @close="reset">
    <header>
      <h2 id="shareNoteHeading">{{ t('Share note') }}</h2>
      <button type="button" :disabled="busy" @click="dialog?.close()">{{ t('Close') }}</button>
    </header>
    <p class="share-note-name" dir="auto">{{ noteTitle }}</p>
    <p class="share-help">{{ t('Only this note is shared. Other documents and account data stay private.') }}</p>
    <section>
      <label for="shareMode">{{ t('Permission') }}</label>
      <select id="shareMode" v-model="mode" :disabled="busy">
        <option value="read">{{ t('Read only') }}</option><option value="edit">{{ t('Full access (edit this note)') }}</option>
      </select>
      <p class="share-help">{{ t('Only the owner can manage sharing or delete the note.') }}</p>
      <form class="share-email-form" @submit.prevent="create('email')">
        <label for="shareEmail">{{ t('Invite by email') }}</label>
        <div class="share-row"><input id="shareEmail" v-model="email" type="email" maxlength="254" autocomplete="off" :disabled="busy || !available" required :placeholder="t('Recipient email')"><button type="submit" :disabled="busy || !available || !email.trim()">{{ t('Invite') }}</button></div>
        <p v-if="!available" class="share-help">{{ t('Email invitations are unavailable until server email delivery is configured.') }}</p>
      </form>
      <div class="share-link-controls">
        <h3>{{ t('General access') }}</h3>
        <p class="share-help">{{ t('Anyone with an active link can access this note. Keep the link private if you choose edit access.') }}</p>
        <button type="button" class="share-primary" :disabled="busy" @click="create('link')">{{ t('Create share link') }}</button>
        <div v-if="link" class="share-row"><input class="share-url" :value="link" readonly dir="ltr" :aria-label="t('Share link')" @focus="($event.target as HTMLInputElement).select()"><button type="button" @click="copy">{{ t('Copy link') }}</button></div>
      </div>
    </section>
    <section class="share-grants">
      <h3>{{ t('People and links with access') }}</h3>
      <p v-if="!grants.length" class="share-help">{{ t('Private — no active sharing.') }}</p>
      <ul v-else>
        <li v-for="grant in grants" :key="grant.id"><div><span dir="auto">{{ grant.kind==='email' ? grant.email : t('Anyone with the link') }}</span><small>{{ grant.mode==='read' ? t('Read only') : t('Full access (edit this note)') }}{{ grant.status==='pending'?' · '+t('Pending invitation'):'' }}</small></div><button type="button" :disabled="busy" @click="revoke(grant.id)">{{ t('Revoke') }}</button></li>
      </ul>
    </section>
    <p role="status" class="share-status">{{ status }}</p>
  </dialog>
</template>
