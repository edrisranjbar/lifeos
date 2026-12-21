<script setup lang="ts">
import { computed, ref } from 'vue'
import FinanceIcon from './FinanceIcon.vue'
import FinanceEmpty from './FinanceEmpty.vue'
import { ledgerSummary, type FinanceState } from './finance-ledger'
const props=defineProps<{state:FinanceState;currency:string;t:(value:string)=>string}>()
const palette=['#1FAE7E','#C9A35F','#E2633E','#5C8AE6','#9B6DFF','#06B6D4','#F0B429','#4ADE80']
const number=(n:number)=>n.toLocaleString(document.documentElement.lang||undefined)
const positive=computed(()=>props.state.incomes.filter(row=>row.amount>0))
const hover=ref<string>()
const circumference=2*Math.PI*46
const segments=computed(()=>{
  const total=positive.value.reduce((sum,row)=>sum+Number(row.amount),0)
  let offset=0
  return positive.value.map((row,i)=>{
    const arc=Number(row.amount)/total*circumference
    const segment={...row,color:palette[i%palette.length],arc,offset}
    offset+=arc
    return segment
  })
})
const categories=computed(()=>ledgerSummary(props.state).cards.filter(row=>row.spent>0).sort((a,b)=>b.spent-a.spent))
const maximum=computed(()=>Math.max(1,...categories.value.flatMap(row=>[row.spent,row.unlimited?0:row.category.target])))
</script>
<template>
  <div class="analytics-section">
    <section class="panel chart-panel" aria-labelledby="incomeChartHeading">
      <div class="panel-head"><h2 id="incomeChartHeading"><FinanceIcon glyph="pie" :size="17"/> {{ t('Income breakdown') }}</h2></div>
      <div v-if="segments.length" class="chart-wrap vue-finance-donut">
        <svg id="incomeChart" viewBox="0 0 128 128" role="img" :aria-label="t('Income breakdown')">
          <circle cx="64" cy="64" r="46" fill="none" stroke="var(--chart-border)" stroke-width="16" />
          <circle v-for="segment in segments" :key="segment.id" cx="64" cy="64" r="46" fill="none" :stroke="segment.color" :stroke-width="hover===segment.id?20:15" @pointerenter="hover=segment.id" @pointerleave="hover=undefined" @click="hover=segment.id" transform="rotate(-90 64 64)" :stroke-dasharray="segment.arc+' '+Math.max(0,circumference-segment.arc)" :stroke-dashoffset="-segment.offset"><title>{{ segment.name }}: {{ number(segment.amount) }} {{ currency }}</title></circle>
        <text v-if="hover" x="64" y="68" text-anchor="middle" fill="currentColor" font-size="14">{{ number(Math.round(100*(segments.find(s=>s.id===hover)?.arc||0)/circumference)) }}%</text>
        </svg>
        <ul class="vue-chart-legend"><li v-for="segment in segments" :key="segment.id" tabindex="0" @mouseenter="hover=segment.id" @mouseleave="hover=undefined" @focus="hover=segment.id" @blur="hover=undefined" @click="hover=segment.id"><span class="vue-chart-dot" :style="{background:segment.color}"></span><bdi>{{ segment.name }}</bdi><span class="num">{{ number(segment.amount) }}</span></li></ul>
      </div>
      <div v-else class="chart-wrap"><FinanceEmpty glyph="coins" :title="t('No income to break down')" :hint="t('Income streams appear here as a donut once you add them.')" /></div>
    </section>
    <section class="panel chart-panel" aria-labelledby="spendChartHeading">
      <div class="panel-head"><h2 id="spendChartHeading"><FinanceIcon glyph="chart" :size="17"/> {{ t('Spending by category') }}</h2></div>
      <div v-if="categories.length" id="spendChart" class="chart-wrap chart-wrap-tall vue-finance-bars">
        <div v-for="row in categories" :key="row.category.id" class="vue-finance-bar-group" tabindex="0" @click="($event.currentTarget as HTMLElement).focus()">
          <small class="bar-detail">{{ row.unlimited?t('Unlimited'):t('Budget')+' '+number(row.category.target)+' · '+(row.over?t('Over limit'):t('remaining'))+' '+number(Math.abs(row.remaining)) }} {{ row.unlimited?'':currency }}</small>
          <div class="vue-finance-bar-label"><bdi>{{ row.name }}</bdi><span class="num">{{ number(row.spent) }} <small>{{ currency }}</small></span></div>
          <div class="vue-finance-bars-bg"><div :style="{width:(row.spent/maximum*100)+'%',background:row.over?'var(--rust)':'var(--jade)'}" :title="t('Spent')+': '+number(row.spent)+' '+currency"></div><div v-if="!row.unlimited" :style="{width:(row.category.target/maximum*100)+'%',background:'var(--chart-bar-dim)'}" :title="t('Budget')+': '+number(row.category.target)+' '+currency"></div><small v-else>{{ t('Unlimited') }}</small></div>
        </div>
      </div>
      <div v-else class="chart-wrap chart-wrap-tall"><FinanceEmpty glyph="receipt" :title="t('Nothing spent yet')" :hint="t('Add an expense to see spending by category.')" /></div>
    </section>
  </div>
</template>
<style scoped>
.vue-finance-donut{display:grid;grid-template-rows:minmax(80px,1fr) auto;justify-items:center;min-height:180px;height:auto;max-height:430px;padding:10px}.vue-finance-donut svg{max-height:190px;width:min(100%,190px);height:auto}.vue-chart-legend{display:grid;gap:.4rem;padding:0;max-height:130px;overflow:auto;width:100%;margin:0;list-style:none;font-size:12px;color:var(--chart-label)}.vue-chart-legend li{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:.5rem;align-items:center}.vue-chart-dot{width:.65rem;height:.65rem;border-radius:50%}.vue-finance-bars{display:grid;align-content:start;gap:12px;overflow:auto;padding:12px}.vue-finance-bar-label{display:flex;justify-content:space-between;gap:8px;font-size:12px;line-height:1.5;color:var(--chart-label)}.vue-finance-bars-bg{display:grid;gap:3px}.vue-finance-bars-bg div{height:6px;border-radius:5px}.vue-finance-bars-bg small{font-size:10px;color:var(--chart-label)}
.chart-panel h2 svg{vertical-align:middle;color:var(--jade-text)}
.vue-chart-legend li,.vue-finance-bar-group,.vue-finance-donut circle{cursor:pointer}
.vue-finance-bar-group{position:relative}
.bar-detail{display:none;position:absolute;inset-inline-end:0;top:0;background:var(--text);color:var(--ink);padding:4px 8px;border-radius:6px;z-index:1}
.vue-finance-bar-group:is(:hover,:focus) .bar-detail{display:block}
</style>
