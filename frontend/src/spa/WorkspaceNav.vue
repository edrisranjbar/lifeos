<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {routeLabels,type RouteName} from './targets'
const props=defineProps<{page:RouteName;timer:string}>()
const browser=window as unknown as Window & {lifeOsI18n?:{t(key:string,values?:Record<string,string>):string};appStorageReady:Promise<unknown>;appStorage:{getItem(key:string):string|null;setItem(key:string,value:string):void}}
const t=(key:string,values?:Record<string,string>)=>browser.lifeOsI18n?.t(key,values)??key
const theme=ref('dark')
const account=ref<{username:string;role:string}>()
const pageName=computed(()=>t(routeLabels[props.page]??'Overview'))
const accountTitle=computed(()=>account.value?t(account.value.role==='admin'?'Signed in as {name} (owner)':'Signed in as {name}',{name:account.value.username}):'')
const drawer=ref<HTMLDialogElement>()
const toggle=ref<HTMLButtonElement>()
const mobile=ref(false),opened=ref(false)
const life=new AbortController()
let overflow=''
const themeKeys=['edi_os_theme','edifinance_theme','habittify_theme','edi_kanban_theme','edi_goals_theme','edi_notes_theme']
function setTheme(next:string,persist=true){
  theme.value=next
  document.documentElement.dataset.theme=next
  if(persist)try{for(const key of themeKeys)if(browser.appStorage.getItem(key)!==next)browser.appStorage.setItem(key,next)}catch{/* Shell state remains usable. */}
}
function close(){if(drawer.value?.open)drawer.value.close()}
function closed(){
  if(!opened.value)return
  opened.value=false
  document.documentElement.style.overflow=overflow
}
async function open(){
  if(!mobile.value||!drawer.value||opened.value)return
  overflow=document.documentElement.style.overflow
  document.documentElement.style.overflow='hidden'
  drawer.value.showModal()
  opened.value=true
  await nextTick()
  ;(drawer.value.querySelector<HTMLAnchorElement>('[aria-current=page]')??drawer.value.querySelector<HTMLAnchorElement>('nav a'))?.focus()
}
function outside(event:MouseEvent){
  const box=drawer.value?.getBoundingClientRect()
  if(box&&(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom))close()
}
const navClick=(event:MouseEvent)=>{if((event.target as Element).closest('a'))close()}
watch(()=>props.page,close)
onMounted(async()=>{
  const media=matchMedia('(max-width: 900px)')
  const resize=()=>{close();mobile.value=media.matches}
  resize()
  media.addEventListener('change',resize,{signal:life.signal})
  window.addEventListener('lifeos-theme-changed',e=>{
    const value=(e as CustomEvent<string>).detail
    if(value==='dark'||value==='light')setTheme(value)
  },{signal:life.signal})
  await browser.appStorageReady
  if(life.signal.aborted)return
  setTheme(browser.appStorage.getItem('edi_os_theme')||browser.appStorage.getItem('edifinance_theme')||'dark',false)
  try {
    const response=await fetch('/credentials.php',{headers:{Accept:'application/json'},cache:'no-store',redirect:'error',signal:life.signal})
    const data=response.ok?await response.json():undefined
    if(typeof data?.username==='string')account.value=data
  }catch{/* Logged-out and offline workspaces do not display a stale username. */}
})
onBeforeUnmount(()=>{life.abort();close();closed()})
</script>
<template>
<header class="os-nav"><div class="nav-brand-row"><a class="brand" href="#dashboard" aria-label="Edi Life OS home" title="Edi Life OS"><svg class="brand-logo" width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect width="32" height="32" rx="8" fill="currentColor"/><path d="M9 11h12M9 16h9M9 21h12M9 11v10" stroke="var(--bg)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="24" cy="21" r="1.5" fill="var(--bg)"/></svg><span class="brand-word">Life OS</span></a><div class="nav-brand-actions" id="navBrandActions"><slot/></div></div><Teleport v-if="drawer" :to="drawer" :disabled="!mobile">
<nav id="app-navigation" :aria-label="t('Apps')" @click="navClick">
  <div class="workspace-nav-group" role="group" :aria-label="t('Plan')">
    <p class="workspace-nav-label" aria-hidden="true">{{ t('Plan') }}</p>
    <a href="#dashboard" :aria-current="page==='dashboard'?'page':'false'"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg> <span>{{ t('Overview') }}</span></a>
    <a href="#todo" :aria-current="page==='todo'?'page':'false'"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 6h10M10 12h10M10 18h10"/><path d="m3.5 6 1.5 1.5L7.5 5M3.5 12l1.5 1.5 2.5-2.5M3.5 18l1.5 1.5 2.5-2.5"/></svg> {{ t('Todo') }}</a>
    <a href="#calendar" :aria-current="page==='calendar'?'page':'false'"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 11h18"/></svg> <span>{{ t('Calendar') }}</span></a>
    <a href="#kanban" :aria-current="page==='kanban'?'page':'false'"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="18"/><rect x="14" y="3" width="7" height="10"/><rect x="14" y="17" width="7" height="4"/><rect x="3" y="14" width="7" height="7"/></svg> {{ t('Kanban') }}</a>
  </div>
  <div class="workspace-nav-group" role="group" :aria-label="t('Track')">
    <p class="workspace-nav-label" aria-hidden="true">{{ t('Track') }}</p>
    <a href="#focus" :aria-current="page==='focus'?'page':'false'"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> {{ t('Focus') }} <span id="navTimer">{{ timer }}</span></a>
    <a href="#habittify" :aria-current="page==='habittify'?'page':'false'"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg> {{ t('Habittify') }}</a>
    <a href="#goals" :aria-current="page==='goals'?'page':'false'"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg> {{ t('Goals') }}</a>
    <a href="#growth" :aria-current="page==='growth'?'page':'false'"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 21V11M12 16C3 16 3 6 3 6s9 0 9 10Zm0-5C12 3 21 3 21 3s0 8-9 8Z"/></svg> <span>{{ t('Growth') }}</span></a>
    <a href="#finance" :aria-current="page==='finance'?'page':'false'"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg> {{ t('Finance') }}</a>
  </div>
  <div class="workspace-nav-group" role="group" :aria-label="t('Capture')">
    <p class="workspace-nav-label" aria-hidden="true">{{ t('Capture') }}</p>
    <a href="#notepad" :aria-current="page==='notepad'?'page':'false'"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v16H4z"/><path d="M8 2v4m8-4v4M8 10h8m-8 4h8"/></svg> <span>{{ t('Notepad') }}</span></a>
    <a href="#notes" :aria-current="page==='notes'?'page':'false'"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9" y1="13" x2="15" y2="13"/><line x1="9" y1="17" x2="13" y2="17"/></svg> {{ t('Notes') }}</a>
  </div>
  <div class="workspace-nav-group workspace-nav-settings">
    <a href="#settings" :aria-current="page==='settings'?'page':'false'"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-1.86 1.86-.06-.06A1.7 1.7 0 0 0 16 18.4a1.7 1.7 0 0 0-1 1.56V20H9v-.04A1.7 1.7 0 0 0 8 18.4a1.7 1.7 0 0 0-1.88.34l-.06.06-1.86-1.86.06-.06A1.7 1.7 0 0 0 4.6 15 1.7 1.7 0 0 0 3.04 14H3v-4h.04A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.88L4.2 7.06 6.06 5.2l.06.06A1.7 1.7 0 0 0 8 5.6 1.7 1.7 0 0 0 9 4.04V4h6v.04A1.7 1.7 0 0 0 16 5.6a1.7 1.7 0 0 0 1.88-.34l.06-.06 1.86 1.86-.06.06A1.7 1.7 0 0 0 19.4 9a1.7 1.7 0 0 0 1.56 1H21v4h-.04A1.7 1.7 0 0 0 19.4 15Z"/></svg> {{ t('Settings') }}</a>
  </div>
</nav>
</Teleport>
<span class="mobile-page-name">{{ pageName }}</span>
<div class="nav-footer"><a v-if="account?.username" class="account-chip" href="#settings" :aria-label="t('Account settings for {name}',{name:account.username})" :title="accountTitle"><span class="account-initials" aria-hidden="true">{{ Array.from(account.username).slice(0,2).join('').toUpperCase() }}</span><bdi class="account-name">{{ account.username }}</bdi></a><button id="theme" :aria-label="t('Toggle color theme')" @click="setTheme(theme==='dark'?'light':'dark')"><svg v-show="theme==='dark'" class="sun-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg><svg v-show="theme==='light'" class="moon-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg></button></div><button type="button" class="mobile-menu-toggle" ref="toggle" :aria-label="t('Open navigation')" :aria-expanded="opened" aria-controls="mobile-navigation" @click="open">
<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button></header>
<Teleport to="body">
  <dialog ref="drawer" id="mobile-navigation" class="mobile-menu" aria-labelledby="mobile-menu-title" @close="closed" @click.self="outside">
    <div class="mobile-menu-heading"><div><span class="mobile-menu-kicker">EDI LIFE OS</span><h2 id="mobile-menu-title">{{ t('Your workspace') }}</h2></div>
      <button type="button" class="mobile-menu-close" :aria-label="t('Close navigation')" @click="close">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
    </div>
  </dialog>
</Teleport>
</template>
