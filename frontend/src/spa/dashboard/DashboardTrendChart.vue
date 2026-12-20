<script setup lang="ts">
import { computed } from 'vue'
import { smoothPath } from './dashboard-model'
const props = defineProps<{ kind:'focus'|'habit'; days:{key:string;value:number}[]; label:string;
  weekday:(key:string)=>string; number:(value:number)=>string; describe:(amount:number)=>string }>()
const max=computed(()=>props.kind==='habit'?100:Math.max(15,Math.ceil(Math.max(0,...props.days.map(d=>d.value))/15)*15))
const x=(i:number)=>44+(i/Math.max(1,props.days.length-1))*546
const y=(n:number)=>14+160*(1-n/max.value)
const points=computed(()=>props.days.map((d,i)=>({...d,x:x(i),y:y(d.value),labeled:i%2===0||i===props.days.length-1})))
const grid=computed(()=>Array.from({length:5},(_,i)=>{const value=max.value*i/4;return {value,y:y(value)}}))
const line=computed(()=>smoothPath(points.value))
const area=computed(()=>line.value ? `${line.value} L ${x(points.value.length-1)},174 L 44,174 Z` : '')
const barWidth=computed(()=>546/Math.max(1,props.days.length)*.4)
const barHeight=(value:number)=>value>0?Math.max(4,value*160/100):3
</script>
<template>
  <svg class="sv-chart" viewBox="0 0 600 200" role="img" :aria-label="label">
    <defs v-if="kind==='focus'"><linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".28"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
    <g v-for="level in grid" :key="level.value"><line class="sv-gridline" x1="44" :y1="level.y" x2="590" :y2="level.y"/><text class="sv-y" :x="kind==='focus'?36:30" :y="level.y+3">{{ number(Math.round(level.value)) }}</text></g>
    <template v-if="kind==='focus'">
      <path class="sv-area" :d="area"/><path class="sv-line" :d="line"/>
      <circle v-for="p in points.filter(v=>v.value>0)" :key="p.key" class="sv-dot" :cx="p.x" :cy="p.y" r="3"><title>{{ weekday(p.key) }} {{ describe(p.value) }}</title></circle>
    </template>
    <rect v-for="p in kind==='habit'?points:[]" :key="p.key" class="sv-bar" :x="p.x-barWidth/2" :y="174-barHeight(p.value)"
      :width="barWidth" :height="barHeight(p.value)" rx="3" :fill="p.value>0?'var(--accent)':'var(--surface-2)'"
      :stroke="p.value>0?'var(--accent)':'var(--border)'" :stroke-width="p.value>0?0:1"><title>{{ weekday(p.key) }} {{ describe(p.value) }}</title></rect>
    <text v-for="p in points.filter(v=>v.labeled)" :key="p.key" class="sv-x" :x="p.x" y="192" text-anchor="middle">{{ weekday(p.key) }}</text>
  </svg>
</template>
