<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import type { incomeTrend } from './finance-analysis'
import FinanceIcon from './FinanceIcon.vue'
import { aiConfig } from './workspace-ai'
import type { LedgerSnapshot, ledgerSummary } from './finance-ledger'

const props = defineProps<{trend?:ReturnType<typeof incomeTrend>; snapshot:LedgerSnapshot; summary:ReturnType<typeof ledgerSummary>; t:(key:string)=>string; number:(n:number)=>string}>()
defineEmits<{print:[]}>()
const colors = ['#199a83','#6485d8','#de9650','#a378d1','#da7079','#76949d']
const rows = computed(() => {
  const items = props.summary.cards.map(c => ({name:c.name, spent:c.spent, cap:c.unlimited ? null : Number(c.category.target)}))
  const other = props.summary.spent - items.reduce((sum,c)=>sum+c.spent,0)
  if (other > 0.001) items.push({name:props.t('Uncategorized'),spent:other,cap:null})
  return items.filter(c=>c.spent>0).sort((a,b)=>b.spent-a.spent)
})
const slices = computed(()=>{
  const list = rows.value.slice(0,5)
  if(rows.value.length>5) list.push({name:props.t('Other'),spent:rows.value.slice(5).reduce((n,r)=>n+r.spent,0),cap:null})
  let offset = 0
  return list.map((row,i)=>{
    const share = row.spent/props.summary.spent*100
    const slice = {...row,share,offset,color:colors[i]}
    offset += share
    return slice
  })
})
const over = computed(()=>props.summary.cards.filter(c=>c.over).sort((a,b)=>a.remaining-b.remaining))
const rate = computed(()=>props.summary.income>0 ? props.number(Math.round(100*props.summary.balance/props.summary.income))+'%' : '—')
const printRows = computed(()=>{
  if(rows.value.length<=10)return rows.value
  const rest=rows.value.slice(9)
  return [...rows.value.slice(0,9),{name:props.t('Other')+' ('+rest.length+')',spent:rest.reduce((n,r)=>n+r.spent,0),cap:rest.every(r=>r.cap!==null)?rest.reduce((n,r)=>n+Number(r.cap),0):null}]
})
const change=computed(()=>{
  const value=props.trend?.percent
  if(value==null)return '—'
  return (value>0?'↑ +':value<0?'↓ −':'')+props.number(Math.abs(value))+'%'
})
const direction=computed(()=>!props.trend?.percent?'flat':props.trend.percent>0?'gain':'loss')
const scale = computed(()=>Math.max(1,props.summary.income,props.summary.spent))
const busy=ref(false),error=ref(''),advice=ref('')
const highlighted=ref(-1)
const lifetime=new AbortController()
onBeforeUnmount(()=>lifetime.abort())
watch([()=>props.snapshot,aiConfig],()=>{ advice.value=''; error.value=''; highlighted.value=-1 })
async function suggest(){
  const config=aiConfig.value
  if(!config?.model || busy.value)return
  const current=props.snapshot
  busy.value=true
  error.value=''
  try {
    const {income,spent,balance,budget,cappedSpent}=props.summary
    const summary={periodCount:current.periods.length,currency:current.currency,income,spent,balance,cappedBudget:budget,cappedSpent,categories:rows.value.slice(0,20)}
    const response=await fetch('/finance-analysis.php',{method:'POST',cache:'no-store',redirect:'error',signal:lifetime.signal,
      headers:{'Content-Type':'application/json','X-CSRF-Token':config.csrf},
      body:JSON.stringify({action:'suggest',provider:config.provider,baseUrl:config.baseUrl,model:config.model,summary,language:document.documentElement.lang.split('-')[0]})})
    if(!response.ok) throw Error()
    const data=await response.json()
    if(current===props.snapshot && config===aiConfig.value) advice.value=data.text
  } catch {
    error.value=props.t('Check the API address, key and model.')
  } finally {busy.value=false}
}
</script>
<template>
  <section class="fa-report">
    <div class="fa-line">
      <h2><FinanceIcon glyph="chart" :size="21"/> {{ t('Analysis') }} <small><span class="print-only">{{ snapshot.period }} · </span>{{ snapshot.currency }}</small></h2>
      <button class="screen-only" @click="$emit('print')"><FinanceIcon glyph="print" :size="19"/> {{ t('Print report') }}</button>
    </div>
    <p v-if="!summary.expenses.length&&!snapshot.state.incomes.length">{{ t('Add income or expenses to see your analysis.') }}</p>
    <div v-else class="fa-grid">
      <article>
        <h3><FinanceIcon glyph="trend" :size="19"/> {{ t('Cash flow') }}</h3>
        <div v-for="(item,i) in [{label:t('Income'),value:summary.income},{label:t('Expenses'),value:summary.spent}]" :key="item.label" class="fa-probe" tabindex="0" @click="($event.currentTarget as HTMLElement).focus()">
          <small class="fa-tip">{{ number(i?summary.expenses.length:snapshot.state.incomes.length) }} {{ t('entries') }} · {{ t('Average') }} {{ number(Math.round(item.value / Math.max(1,i?summary.expenses.length:snapshot.state.incomes.length))) }} {{ snapshot.currency }}</small>
          <div class="fa-line"><span>{{ item.label }}</span><b>{{ number(item.value) }}</b></div>
          <div class="fa-track"><div :style="{width:item.value/scale*100+'%',background:i?'#d87954':colors[0]}"></div></div>
        </div>
        <div v-if="trend" class="fa-change" tabindex="0" :title="trend.current+' · '+number(trend.after)+' / '+trend.previous+' · '+number(trend.before)">
          <b dir="ltr" :class="direction">{{ change }}</b>
          <span>{{ t('Income') }} · <bdi>{{ trend.current }}</bdi> {{ t('vs') }} <bdi>{{ trend.previous }}</bdi></span>
        </div>
        <div class="fa-line"><span>{{ t('Savings rate') }}</span><strong dir="ltr">{{ rate }}</strong></div>
        <p v-if="summary.balance<0">{{ t('Spending exceeds income by') }} <b>{{ number(-summary.balance) }}</b></p>
        <p v-if="summary.expenses.length">{{ t('Average expense') }} · {{ number(Math.round(summary.spent/summary.expenses.length)) }}</p>
      </article>
      <article>
        <h3><FinanceIcon glyph="pie" :size="19"/> {{ t('Spending mix') }}</h3>
        <div v-if="slices.length" class="fa-mix">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle v-for="(s,i) in slices" :key="i" cx="50" cy="50" r="39" pathLength="100" fill="none" @pointerenter="highlighted=i" @pointerleave="highlighted=-1" @click="highlighted=i" :stroke-width="highlighted===i?20:15" :opacity="highlighted<0||highlighted===i?1:0.45" :stroke="s.color" :stroke-dasharray="s.share+' 100'" :stroke-dashoffset="-s.offset" transform="rotate(-90 50 50)" />
            <text x="50" y="54" text-anchor="middle" fill="currentColor" font-size="14">{{ highlighted>=0 ? number(Math.round(slices[highlighted].share))+'%' : number(summary.expenses.length) }}</text>
          </svg>
          <div><div v-for="(s,i) in slices" :key="i" class="fa-line fa-key" tabindex="0" :class="{chosen:highlighted===i}" @mouseenter="highlighted=i" @mouseleave="highlighted=-1" @focus="highlighted=i" @blur="highlighted=-1" @click="highlighted=i"><span><i :style="{background:s.color}"></i>{{ s.name }}</span><b>{{ number(Math.round(s.share)) }}%</b></div></div>
        </div>
        <p v-else>{{ t('No expenses yet') }}</p>
        <p v-if="highlighted>=0" class="screen-only"><b>{{ slices[highlighted].name }}</b> · {{ number(slices[highlighted].spent) }} {{ snapshot.currency }}</p>
        <p v-else-if="rows.length">{{ t('Largest spending category') }} · {{ rows[0].name }} · {{ number(rows[0].spent) }}</p>
      </article>
      <article v-if="rows.length" class="fa-wide">
        <h3><FinanceIcon glyph="wallet" :size="19"/> {{ t('Spending against budget') }}</h3>
        <p v-if="over.length">{{ t('Over budget') }} · {{ number(over.length) }} — {{ over[0].name }} (+{{ number(-over[0].remaining) }})</p>
        <div v-for="(r,i) in rows" :key="i" class="fa-row fa-probe" tabindex="0" @click="($event.currentTarget as HTMLElement).focus()">
          <small class="fa-tip">{{ number(Math.round(r.spent/summary.spent*100)) }}% {{ t('of spending') }}<template v-if="r.cap!==null"> · {{ r.cap>=r.spent?t('remaining'):t('Over limit') }} {{ number(Math.abs(r.cap-r.spent)) }} {{ snapshot.currency }}</template></small>
          <div class="fa-line"><span>{{ r.name }}</span><b>{{ number(r.spent) }} / {{ r.cap===null?t('Unlimited'):number(r.cap) }}</b></div>
          <div v-if="r.cap!==null" class="fa-track"><div :style="{width:(r.cap?Math.min(100,100*r.spent/r.cap):100)+'%',background:r.spent>r.cap?'#d87954':colors[0]}"></div></div>
        </div>
      </article>
    </div>
    <article v-if="aiConfig?.model" :class="{'screen-only':!advice}">
      <div class="fa-line"><h3><FinanceIcon glyph="spark" :size="19"/> {{ t('AI suggestions') }}</h3></div>
      <div class="screen-only">
        <p>{{ t('Generate sends totals, currency and up to 20 category names, amounts and limits to the selected provider.') }}</p>
        <button :disabled="busy||(!summary.spent&&!summary.income)" @click="suggest"><FinanceIcon glyph="spark" :size="19"/> {{ t('Generate suggestions') }} · {{ aiConfig.model }}</button>
        <p role="status">{{ busy?t('Loading…'):error }}</p>
      </div>
      <p v-if="advice" class="fa-advice" dir="auto">{{ advice }}</p>
    </article>
  </section>
  <Teleport to="body">
    <section class="income-sheet">
      <header><b>Life OS</b><span>{{ snapshot.currency }} · {{ t('Periods') }} {{ number(snapshot.periods.length) }}</span></header>
      <h1>{{ t('Financial report') }}</h1>
      <div class="period-caption">{{ snapshot.period }}</div>
      <div class="sheet-totals">
        <div v-for="item in [{name:t('Income'),value:summary.income},{name:t('Expenses'),value:summary.spent},{name:t('Balance'),value:summary.balance}]" :key="item.name">
          {{ item.name }}<strong dir="ltr">{{ number(item.value) }}</strong>
        </div>
      </div>
      <div v-if="trend" class="fa-change">
        <b dir="ltr" :class="direction">{{ change }}</b>
        <span>{{ t('Income') }} · <bdi>{{ trend.current }}</bdi> ({{ number(trend.after) }}) {{ t('vs') }} <bdi>{{ trend.previous }}</bdi> ({{ number(trend.before) }})</span>
      </div>
      <div class="sheet-line"><span>{{ t('Savings rate') }} <b dir="ltr">{{ rate }}</b></span><span>{{ t('Allocated') }} <b>{{ number(summary.budget) }}</b></span><span>{{ t('Expenses') }} <b>{{ number(summary.expenses.length) }} {{ t('entries') }}</b></span></div>
      <h2>{{ t('Spending mix') }}</h2>
      <div class="sheet-bar"><div v-for="s in slices" :key="s.offset" :style="{width:s.share+'%',background:s.color}"></div></div>
      <div class="sheet-row sheet-head"><span>{{ t('Category') }}</span><span>{{ t('Spent') }}</span><span>%</span><span>{{ t('Budget') }}</span></div>
      <div v-for="(r,i) in printRows" :key="i" class="sheet-row">
        <span><i v-if="slices.length" :style="{background:colors[Math.min(i,5)]}"></i>{{ r.name }}</span>
        <b>{{ number(r.spent) }}</b><span>{{ number(Math.round(r.spent/summary.spent*100)) }}%</span>
        <span>{{ r.cap===null?'—':number(r.cap) }}</span>
      </div>
      <p v-if="!printRows.length">{{ t('No expenses yet') }}</p>
      <div v-if="advice" class="sheet-note"><h2>{{ t('AI suggestions') }}</h2><div dir="auto">{{ advice }}</div></div>
    </section>
  </Teleport>
</template>
<style>
.income-sheet{display:none}
@media print{
  @page lifeosAnalysis{size:A4 portrait;margin:12mm}
  html:has(.lifeos-spa-finance:not([hidden]) .fa-report),body:has(.lifeos-spa-finance:not([hidden]) .fa-report){page:lifeosAnalysis!important;color-scheme:light!important;background:white!important;margin:0!important;padding:0!important;height:auto!important;min-height:0!important;overflow:visible!important;display:block!important}
  body:has(.lifeos-spa-finance:not([hidden]) .fa-report)>:not(.income-sheet),body:has(.lifeos-spa-finance:not([hidden]) .fa-report)::before,body:has(.lifeos-spa-finance:not([hidden]) .fa-report)::after{display:none!important}
  body:has(.lifeos-spa-finance:not([hidden]) .fa-report)>.income-sheet{display:block!important;page:lifeosAnalysis;background:white!important;color:#172b36;--muted:#445667;--jade-text:#087256;--rust-text:#ad3827;--ink-line:#d8e0e4;font:10pt/1.4 Arial,sans-serif;font-variant-numeric:tabular-nums;print-color-adjust:exact;-webkit-print-color-adjust:exact}
}
</style>
<style scoped>
.fa-report{display:grid;gap:16px;margin-block:20px;color:var(--text);overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.fa-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.fa-wide{grid-column:1/-1}
article{background:var(--ink-card);border:1px solid var(--ink-line);padding:clamp(14px,2vw,26px);border-radius:18px;min-width:0}
h2,h3{font-size:1.1rem;margin:0}
.fa-line{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-block:10px}
.fa-track{background:var(--ink-line);height:9px;border-radius:10px;overflow:hidden}
.fa-track div{height:100%;border-radius:inherit}
.fa-mix{display:grid;grid-template-columns:36% 1fr;gap:16px;align-items:center}
.fa-mix>svg{width:100%;overflow:visible}
.fa-mix circle{cursor:pointer;transition:opacity .15s,stroke-width .15s}
i{display:inline-block;border-radius:50%;width:10px;height:10px;margin-inline-end:7px}
strong{font-size:1.65em}
p{color:var(--muted);line-height:1.7;margin-block:10px}
.fa-advice{white-space:pre-wrap;color:inherit}
h2,h3,button{display:flex;align-items:center;gap:9px;line-height:1.4}
h2{font-size:1.35rem;flex-wrap:wrap;flex:1}
h2 small{flex-basis:100%;font-size:.83rem;font-weight:500;color:var(--muted)}
h3{font-weight:650;margin-bottom:16px}
h2 svg,h3 svg{color:var(--jade-text);flex:none}
button{border:1px solid var(--jade);border-radius:10px;background:var(--ink-card);padding:10px 15px;color:var(--jade-text);font:inherit;font-weight:600;cursor:pointer;max-width:100%}
button:hover,.fa-probe:is(:hover,:focus),.chosen{background:color-mix(in srgb,var(--jade) 10%,transparent)}
.fa-probe,.fa-key{cursor:pointer;position:relative;border-radius:8px;padding:5px 8px;margin-inline:-8px}
.fa-key{margin-block:2px;font-size:.92rem}
.fa-probe .fa-line{margin:5px 0 8px}
.fa-tip{display:none;position:absolute;z-index:4;inset-inline-end:0;bottom:100%;background:var(--text);color:var(--ink);padding:8px 12px;border-radius:9px;font-size:.82rem;line-height:1.5;pointer-events:none}
@media screen{.fa-probe:is(:hover,:focus) .fa-tip{display:block}}
.fa-row b{font-size:.9rem;font-weight:600}
.fa-row .fa-track{height:7px}
.fa-report strong{color:var(--jade-text)}
button:disabled{opacity:.55}
@media screen and (max-width:760px){.fa-grid{grid-template-columns:minmax(0,1fr)}.fa-line{flex-wrap:wrap}}
.fa-change{display:flex;gap:10px;align-items:center;margin-block:12px;color:var(--muted);font-size:.87em;line-height:1.5}
.fa-change b{font-size:1.18em;white-space:nowrap;font-weight:700;font-variant-numeric:tabular-nums}
.gain{color:var(--jade-text)}
.loss{color:var(--rust-text)}
.income-sheet header,.sheet-line{display:flex;align-items:center;justify-content:space-between;gap:3mm;padding-block:3mm;border-bottom:1px solid #c7d4d9}
.income-sheet header b{color:#087256;font-size:13pt}
.income-sheet h1{font:bold 23pt/1.2 Arial,sans-serif;margin:5mm 0 2mm}
.income-sheet h2{font:bold 13pt/1.3 Arial,sans-serif;margin:5mm 0 2mm}
.period-caption,.sheet-note>div,.income-sheet .fa-change span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
.sheet-totals{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3mm;margin-top:5mm}
.sheet-totals>div{background:#edf5f4;padding:4mm;border-radius:2mm}
.sheet-totals strong{display:block;font-size:14pt;margin-top:1mm;overflow-wrap:anywhere;text-align:start}
.sheet-bar{display:flex;height:3mm;border-radius:1mm;overflow:hidden}
.sheet-row{display:grid;grid-template-columns:38% 25% 12% 25%;align-items:center;height:10mm;border-bottom:1px solid #dee5e8;text-align:end}
.sheet-row>*{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.sheet-row span:first-child{text-align:start}
.sheet-head{color:#526875;font-size:9pt}
.sheet-note>div{-webkit-line-clamp:5;white-space:pre-line}
</style>
