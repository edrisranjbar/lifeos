<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,ref} from 'vue'
const browser=window as unknown as Window & {lifeOsDates:{timezone():string;calendar():string;clock():{time:string}};lifeOsI18n?:{t(key:string):string;date(date:Date,options:Intl.DateTimeFormatOptions):string}}
const t=(key:string)=>browser.lifeOsI18n?.t(key)??key
const now=ref(new Date())
const update=()=>{now.value=new Date()}
const life=new AbortController()
let timer:number
onMounted(()=>{timer=window.setInterval(update,30000);window.addEventListener('app-storage-change',update,{signal:life.signal})})
onBeforeUnmount(()=>{window.clearInterval(timer);life.abort()})
const timeZone=computed(()=>{void now.value;return browser.lifeOsDates.timezone()})
const print=(options:Intl.DateTimeFormatOptions)=>browser.lifeOsI18n?.date(now.value,{...options,timeZone:timeZone.value})??now.value.toLocaleDateString(undefined,{...options,timeZone:timeZone.value})
const heading=computed(()=>{
  void now.value
  const hour=Number(browser.lifeOsDates.clock().time.slice(0,2))
  const key=hour<6?'Working late':hour<12?'Good morning':hour<17?'Good afternoon':hour<21?'Good evening':'Winding down'
  return (browser.lifeOsI18n?.t(key)??key)+'.'
})
</script>
<template>
  <div class="dash-greeting">
    <p class="dash-dateline">
      <span id="dashboard-weekday">{{ print({weekday:'long'}) }}</span>
      <span class="dash-dot" aria-hidden="true">/</span>
      <time id="dashboard-date">{{ print({month:'long',day:'numeric',year:'numeric',calendar:browser.lifeOsDates.calendar()}) }}</time>
    </p>
    <h1 id="dashboard-heading" tabindex="-1">{{ heading }}</h1>
    <div class="dashboard-shortcuts">
      <a href="#todo" class="dashboard-shortcut">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 7 2 2 4-4M12 7h8M3 16l2 2 4-4M12 16h8"/></svg>
        {{ t('Open Todo') }}
      </a>
      <slot />
    </div>
  </div>
</template>
