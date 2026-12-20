<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,ref,shallowRef,watch} from 'vue'
import {mailboxLink,summaryBlocks,type Digest,type Message} from './dashboard-mail-model'

const props=withDefaults(defineProps<{active?:boolean}>(),{active:true})
const browser=window as unknown as {
  appStorageReady:Promise<unknown>
  appStorage:{csrfToken():Promise<string>}
  lifeOsI18n:{t:(key:string,params?:Record<string,string|number>)=>string;number:(value:number)=>string;locale:()=>string}
}
const {t,number}=browser.lifeOsI18n
const connected=ref(false)
const digest=shallowRef<Digest>()
const mailbox=shallowRef<Message[]>()
const summaryText=ref('')
const summaryLink=ref('')
const inboxText=ref('')
const inboxLink=ref('')
const busySummary=ref(false)
const busyInbox=ref(false)
const life=new AbortController()
let ready=false
let settingsKnown=false
let autoRequested=false
let loadedAt=0
let settingsLoading=false
let interval:ReturnType<typeof setInterval>|undefined
const refreshDelay=10*60*1000
const summary=computed(()=>digest.value?summaryBlocks(digest.value.summary):[])
const messages=computed(()=>mailbox.value?.slice(0,12).map(item=>({...item,href:mailboxLink(item.link)}))||[])
function when(seconds:number){
  if(!seconds)return ''
  const date=new Date(seconds*1000), now=new Date()
  return date.toDateString()===now.toDateString()
    ? date.toLocaleTimeString(browser.lifeOsI18n.locale(),{hour:'2-digit',minute:'2-digit'})
    : date.toLocaleDateString(browser.lifeOsI18n.locale(),{weekday:'short',day:'numeric',month:'short'})
}
const foot=computed(()=>{
  const d=digest.value
  return !d?'':d.count?`${t('{count} emails of {total}',{count:number(d.count),total:number(d.total)})} · ${d.model} · ${when(d.createdAt)}`:t('Checked {time}',{time:when(d.createdAt)})
})
const unread=computed(()=>{
  if(!mailbox.value)return ''
  const total=mailbox.value.filter(item=>item.unread).length
  return total?t('{count} unread',{count:number(total)}):t('All read')
})
async function api<T>(query:string,body?:{action:'digest'}):Promise<T> {
  const headers:Record<string,string>={Accept:'application/json'}
  if(body)Object.assign(headers,{'Content-Type':'application/json','X-CSRF-Token':await browser.appStorage.csrfToken()})
  const response=await fetch('/mail.php'+(body?'':'?'+query),{
    method:body?'POST':'GET',headers,cache:'no-store',redirect:'error',signal:life.signal,
    ...(body?{body:JSON.stringify(body)}:{}),
  })
  let payload
  try{payload=await response.json()}catch{throw Error('Email is unavailable right now.')}
  if(!response.ok)throw Object.assign(Error(payload.error?.message||'Email is unavailable right now.'),{code:payload.error?.code})
  return payload.data as T
}
function settingsLink(error:unknown){
  const code=(error as {code?:string})?.code
  return code==='mail_secret_unreadable'||code==='mail_auth_failed'?'Open Settings':''
}
async function loadSummary(generate=false){
  if(!props.active||life.signal.aborted||!connected.value||busySummary.value)return
  busySummary.value=true
  if(generate){summaryText.value='Reading the last 24 hours of email and writing your summary…';summaryLink.value='';digest.value=undefined}
  let auto=false
  try{
    const data=await api<{digest?:Digest;aiReady:boolean}>('view=digest',generate?{action:'digest'}:undefined)
    if(life.signal.aborted||!connected.value)return
    if(!data.aiReady){digest.value=undefined;summaryText.value='Choose an AI provider and model to get a daily summary.';summaryLink.value='Set up in Settings';return}
    if(!data.digest){
      auto=!generate&&!autoRequested&&props.active
      digest.value=undefined;summaryText.value='No summary yet today.';summaryLink.value='';return
    }
    digest.value=data.digest;summaryText.value='';summaryLink.value=''
  }catch(error){
    if(life.signal.aborted||!connected.value)return
    digest.value=undefined;summaryText.value=(error as Error).message;summaryLink.value=settingsLink(error)
  }finally{
    busySummary.value=false
    // A configured mailbox retains the existing once-per-visit first-digest
    // behavior. A hidden route never starts generation on its own.
    if(auto&&!life.signal.aborted&&props.active){autoRequested=true;void loadSummary(true)}
  }
}
async function loadInbox(refresh=false){
  if(!props.active||life.signal.aborted||!connected.value||busyInbox.value)return
  busyInbox.value=true
  try{
    const data=await api<{messages:Message[]}>('view=inbox'+(refresh?'&refresh=1':''))
    if(life.signal.aborted||!connected.value)return
    mailbox.value=data.messages;loadedAt=Date.now();inboxText.value=data.messages.length?'':'Your inbox is empty.';inboxLink.value=''
  }catch(error){
    if(life.signal.aborted||!connected.value)return
    mailbox.value=undefined;inboxText.value=(error as Error).message;inboxLink.value=settingsLink(error)
  }finally{busyInbox.value=false}
}
async function refresh(force=false){
  if(!ready||!props.active||life.signal.aborted||settingsLoading||(!force&&settingsKnown&&Date.now()-loadedAt<refreshDelay))return
  settingsLoading=true
  try{
    const settings=await api<{connected:boolean}>('view=settings')
    if(life.signal.aborted||!props.active)return
    settingsKnown=true
    connected.value=settings?.connected===true
    if(!connected.value){
      digest.value=undefined;mailbox.value=undefined;summaryText.value=inboxText.value='';summaryLink.value=inboxLink.value=''
      loadedAt=Date.now();autoRequested=false;return
    }
    void loadInbox();void loadSummary()
  }catch{/* Do not expose settings or connection errors in a previously hidden card. */}
  finally{settingsLoading=false}
}
function visible(){if(!document.hidden)void refresh()}
onMounted(async()=>{
  try{
    await browser.appStorageReady
    if(life.signal.aborted)return
    ready=true;document.addEventListener('visibilitychange',visible,{signal:life.signal});interval=setInterval(visible,60000);void refresh(true)
  }catch{/* Dashboard can still render during a session transition. */}
})
watch(()=>props.active,active=>{if(active)void refresh(true)})
onBeforeUnmount(()=>{life.abort();clearInterval(interval)})
defineExpose({refresh})
</script>
<template>
<details class="dash-disclosure"><summary>{{ t('Email & daily summary') }}</summary>
<section class="dash-row two mail-row" :class="{'is-disconnected':!connected}" :aria-label="t('Email')">
  <article class="dash-card mail-card">
    <div class="card-head"><div><span class="card-kicker">{{ t('EMAIL · LAST 24 HOURS') }}</span><h3 class="card-title">{{ t('Morning summary') }}</h3></div>
      <button type="button" class="mail-refresh" :class="{'is-spinning':busySummary}" data-mail-refresh="summary" :disabled="busySummary" :aria-label="t('Write a new summary')" :title="t('Write a new summary')" @click="loadSummary(true)"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/></svg></button>
    </div>
    <div id="mailSummary" class="mail-summary" aria-live="polite" :aria-busy="busySummary">
      <div v-if="digest" class="mail-summary-body" dir="auto">
        <template v-for="(block,index) in summary" :key="index">
          <ul v-if="block.kind==='list'" class="mail-summary-list"><li v-for="(item,key) in block.items" :key="key">{{ item }}</li></ul>
          <h4 v-else-if="block.kind==='heading'" class="mail-summary-head">{{ block.text }}</h4>
          <p v-else :class="block.kind==='lead'?'mail-summary-lead':'mail-summary-text'">{{ block.text }}</p>
        </template>
      </div>
      <div v-else-if="summaryText" class="empty-sm mail-empty">{{ t(summaryText) }}<template v-if="summaryLink"><br><a href="#settings">{{ t(summaryLink) }}</a></template></div>
    </div><p class="mail-foot" id="mailSummaryFoot">{{ foot }}</p>
  </article>
  <article class="dash-card mail-card">
    <div class="card-head"><div><span class="card-kicker">{{ t('INBOX') }}</span><h3 class="card-title">{{ t('Recent email') }}</h3></div><div class="mail-head-side"><span class="card-extra" id="mailUnread">{{ unread }}</span>
      <button type="button" class="mail-refresh" :class="{'is-spinning':busyInbox}" data-mail-refresh="inbox" :disabled="busyInbox" :aria-label="t('Check for new email')" :title="t('Check for new email')" @click="loadInbox(true)"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/></svg></button>
    </div></div>
    <div id="mailInbox" class="mail-inbox" :aria-busy="busyInbox">
      <div v-if="inboxText" class="empty-sm mail-empty">{{ t(inboxText) }}<template v-if="inboxLink"><br><a href="#settings">{{ t(inboxLink) }}</a></template></div>
      <ul v-else-if="messages.length" class="mail-list"><li v-for="(item,index) in messages" :key="item.id??index">
        <component :is="item.href?'a':'div'" :href="item.href" :target="item.href?'_blank':undefined" :rel="item.href?'noopener noreferrer':undefined" class="mail-item" :class="{'is-unread':item.unread}" dir="auto" :aria-label="item.unread?t('Unread: {sender}, {subject}',{sender:item.fromName,subject:item.subject}):undefined">
          <span class="mail-item-top"><span class="mail-from" :title="item.fromEmail">{{ item.fromName }}</span><time class="mail-time" dir="ltr">{{ when(item.receivedAt) }}</time></span>
          <span class="mail-subject">{{ item.subject }}</span><span class="mail-snippet">{{ item.snippet }}</span>
        </component>
      </li></ul>
    </div>
  </article>
  <article class="dash-card mail-connect"><div><span class="card-kicker">{{ t('EMAIL') }}</span><h3 class="card-title">{{ t('Your inbox, summarized') }}</h3><p>{{ t('Connect your mailbox to see recent email here, with an AI summary of the last day each morning.') }}</p></div><a class="mail-connect-link" href="#settings">{{ t('Connect email') }}</a></article>
</section>
</details>
</template>
