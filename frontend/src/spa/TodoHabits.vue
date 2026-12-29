<script setup lang="ts">
import {computed,ref,onBeforeUnmount,onMounted,watch} from 'vue'
import type {HabitOptions} from './todo-model'
type Habit={id:number;name:string}
const props=defineProps<{day:string;options?:HabitOptions;query:string;t:(key:string)=>string;num:(n:number)=>string}>()
const habits=ref<Habit[]>([]), done=ref<number[]>([]), pending=ref<number[]>([])
const failed=ref(false)
const visible=computed(()=>habits.value.filter(h=>{
  const option=props.options?.[h.id]
  if(option?.skipFriday && new Date(props.day).getUTCDay()===5) return false
  return [h.name,option?.target].join(' ').toLocaleLowerCase().includes(props.query)
}))
let version=0
async function request(route:string,init:RequestInit={}){
  const response=await fetch('/habittify/api.php?route='+route,{redirect:'error',cache:'no-store',...init})
  if(!response.ok) throw Error()
  return response.json()
}
async function refresh(){
  if(pending.value.length) return
  const ticket=++version,day=props.day
  try{
    const [all,log]=await Promise.all([request('habits'),request('logs&start='+day+'&end='+day)])
    if(ticket!==version) return
    habits.value=all.habits.map((h:Habit)=>({id:Number(h.id),name:h.name}))
    done.value=(log.logs[day]||[]).map(Number)
    failed.value=false
  }catch{if(ticket===version) failed.value=true}
}
async function check(id:number,event:Event){
  const input=event.target as HTMLInputElement
  const day=props.day,desired=input.checked
  input.checked=!desired
  if(pending.value.includes(id)) return
  pending.value.push(id)
  version++
  try{
    const storage=(window as unknown as {appStorage:{csrfToken():Promise<string>}}).appStorage
    const result=await request('logs%2Ftoggle',{method:'POST',
      headers:{'Content-Type':'application/json','X-CSRF-Token':await storage.csrfToken()},
      body:JSON.stringify({habit_id:id,date:day,done:desired})})
    if(result.done!==desired) throw Error()
    if(day===props.day) done.value=desired?[...done.value,id]:done.value.filter(i=>i!==id)
    window.dispatchEvent(new Event('lifeos-todo-checkin'))
  }catch{failed.value=true}
  finally{
    pending.value=pending.value.filter(i=>i!==id)
    if(day!==props.day) void refresh()
  }
}
const events=['focus','lifeos-habit-changed','lifeos-todo-checkin']
onMounted(()=>{events.forEach(e=>window.addEventListener(e,refresh));void refresh()})
onBeforeUnmount(()=>{version++;events.forEach(e=>window.removeEventListener(e,refresh))})
watch(()=>props.day,()=>{done.value=[];habits.value=[];void refresh()})
</script>
<template>
  <details v-if="visible.length || failed" class="todo-habits" open>
    <summary>{{t('Habits')}} · {{num(visible.filter(h=>done.includes(h.id)).length)}} / {{num(visible.length)}}</summary>
    <div v-if="failed" role="alert">{{t('Habits unavailable right now.')}} <button type="button" @click="refresh">{{t('Retry')}}</button></div>
    <div class="habit-grid">
      <label v-for="h in visible" :key="h.id" :class="{logged:done.includes(h.id)}">
        <input type="checkbox" :checked="done.includes(h.id)" :disabled="pending.includes(h.id)||failed" @change="check(h.id,$event)">
        <span dir="auto">{{h.name}}<small v-if="options?.[h.id]?.target">{{options[h.id].target}}</small></span>
      </label>
    </div>
  </details>
</template>
<style scoped>
.todo-habits{border:1px solid var(--border);background:var(--surface);padding:12px 16px;border-radius:14px;margin-bottom:16px}
summary{cursor:pointer;font-size:14px;font-weight:650;color:var(--text)}
.habit-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:6px;margin-top:10px}
.habit-grid label{cursor:pointer;display:flex;align-items:center;gap:8px;font-size:13px;padding:8px;border-radius:8px;overflow-wrap:anywhere;background:var(--surface-2)}
.habit-grid input{accent-color:var(--accent);width:17px;height:17px;flex-shrink:0}
.habit-grid small{display:block;color:var(--muted);margin-top:3px}
.habit-grid .logged{background:var(--accent-soft);color:var(--text-secondary)}
</style>
