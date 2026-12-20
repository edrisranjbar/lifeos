<script setup lang="ts">
import {computed,ref} from 'vue'
import {formatter,words,type ActionKind,type Plan,type Translate} from './finance-obligations'
const props=defineProps<{plan:Plan;today:string;disabled:boolean;tr:Translate;money:(n:number)=>string;longDate:(d:string)=>string;shortDate:(d:string)=>string}>()
defineEmits<{edit:[id:string];action:[kind:ActionKind,id:string]}>()
const menu=ref<HTMLDetailsElement>()
const finite=computed(()=>props.plan.type!=='recurring'&&(props.plan.count||0)>1)
const percent=computed(()=>finite.value&&props.plan.totalAmount?Math.round(props.plan.progress.paid/props.plan.totalAmount*100):0)
const w=computed(()=>words(props.tr,props.plan.direction))
const late=computed(()=>!!props.plan.nextDue&&props.plan.nextDue.date<props.today)
const terms=computed(()=>{
  const p=props.plan
  if(p.type==='once')return 'One-time · due '+props.longDate(p.startDate)
  return `${formatter(props.tr,props.money)(p.frequency,p.interval)} · from ${props.longDate(p.startDate)}${p.count&&p.type==='recurring'?' · '+p.count+' payments':''}${p.endDate?' · until '+props.longDate(p.endDate):''}${p.cancelFrom?' · stopped from '+props.longDate(p.cancelFrom):''}`
})
function close(){if(menu.value)menu.value.open=false}
</script>
<template>
<article class="ob-plan">
  <div class="ob-plan-main"><h4 dir="auto">{{ plan.title }}</h4><p><template v-if="plan.payee"><span dir="auto">{{ plan.payee }}</span> · </template>{{ terms }}</p>
  <div v-if="finite" class="ob-progress" role="progressbar" :aria-label="plan.title+' progress'" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100"><span :style="{width:percent+'%'}"></span></div>
  <p v-if="finite" class="ob-progress-text">{{ money(plan.progress.paid) }} {{ w.done }} · {{ money(plan.progress.remaining) }} left{{ (plan.count||0)>1?' · '+plan.progress.paidCount+' of '+plan.count:'' }}</p><p v-if="plan.notes" class="ob-row-note" dir="auto">{{ plan.notes }}</p></div>
  <div class="ob-plan-side"><div class="ob-plan-figures"><strong>{{ money(plan.type==='recurring'?(plan.currentAmount??plan.amount):plan.totalAmount) }} <small>{{ tr(plan.type==='recurring'?'each':'total') }}</small></strong>
    <span v-if="plan.nextDue" class="ob-pill" :class="late?'late':'soon'">{{ tr(late?'Overdue':'Next') }} · {{ shortDate(plan.nextDue.date) }}</span><span v-else class="ob-pill" :class="plan.cancelFrom?'muted':'done'">{{ plan.cancelFrom?tr('Stopped'):'All '+w.done }}</span></div>
    <details ref="menu" class="ob-more"><summary :aria-label="'Plan actions for '+plan.title">⋯</summary><div class="ob-menu">
      <button type="button" :disabled="disabled" :data-edit="plan.id" @click="close();$emit('edit',plan.id)">{{ tr('Edit details') }}</button>
      <button v-if="plan.type==='recurring'&&!plan.cancelFrom" type="button" :disabled="disabled" :data-cancel="plan.id" @click="close();$emit('action','cancel',plan.id)">{{ tr('Stop future dues') }}</button>
      <button type="button" class="danger" :disabled="disabled" :data-delete="plan.id" @click="close();$emit('action','delete',plan.id)">{{ tr('Delete') }}</button>
    </div></details>
  </div>
</article>
</template>
