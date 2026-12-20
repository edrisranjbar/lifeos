<script setup lang="ts">
import {computed,ref} from 'vue'
import {formatter,words,type Occurrence,type Translate,type ActionKind} from './finance-obligations'
const props=defineProps<{due:Occurrence;month:string;today:string;selected:string;disabled:boolean;tr:Translate;money:(n:number)=>string;format:(d:string,opts:Intl.DateTimeFormatOptions)=>string;longDate:(d:string)=>string}>()
const emit=defineEmits<{pay:[id:string];edit:[id:string];action:[kind:ActionKind,id:string];ledger:[period:string,id:string,kind:'income'|'expense']}>()
const menu=ref<HTMLDetailsElement>()
const w=computed(()=>words(props.tr,props.due.direction))
const paid=computed(()=>props.due.decision?.status==='paid'||props.due.status==='paid')
const state=computed(()=>{
  const o=props.due
  if(o.paymentIssue)return {label:props.tr('Check ledger'),tone:'late'}
  if(o.status==='paid')return {label:w.value.paid,tone:'done'}
  if(o.skipped)return {label:props.tr('Skipped'),tone:'muted'}
  if(o.status==='rejected')return {label:props.tr(o.overdue?'Late · overdue':o.direction==='credit'?'Late':'Deferred'),tone:'late'}
  if(o.overdue)return {label:props.tr('Overdue'),tone:'late'}
  return {label:props.tr(o.date===props.today?'Due today':'Upcoming'),tone:'soon'}
})
const schedule=computed(()=>{
  const o=props.due
  if(o.type==='once')return props.tr('One-time')
  const repeat=formatter(props.tr,props.money)(o.frequency,o.interval)
  return o.count?props.tr('{repeat} · {current} of {total}',{repeat,current:props.money(o.index+1),total:props.money(o.count)}):repeat
})
const linkedId=computed(()=>props.due.decision?.incomeId??props.due.decision?.expenseId??'')
function close(){if(menu.value)menu.value.open=false}
function ledger(){
  close()
  if(props.due.decision?.period&&linkedId.value)emit('ledger',props.due.decision.period,linkedId.value,props.due.direction==='credit'?'income':'expense')
}
</script>
<template>
<article class="ob-row" :class="['tone-'+state.tone,{'ob-selected':due.id===selected}]" :data-id="due.id">
  <div class="ob-when" :aria-label="longDate(due.date)"><strong>{{ format(due.date,{day:'numeric'}) }}</strong><span>{{ format(due.date,{month:'short'}) }}{{ due.date.slice(0,4)!==month.slice(0,4)?' '+due.date.slice(0,4):'' }}</span></div>
  <div class="ob-info"><h4 dir="auto">{{ due.title }}</h4><p><template v-if="due.payee"><span dir="auto">{{ due.payee }}</span> · </template>{{ schedule }}{{ due.optional?' · '+tr('optional'):'' }}</p>
    <p v-if="due.decision?.note" class="ob-row-note" dir="auto">{{ due.decision.note }}</p>
    <p v-if="paid && due.decision?.paymentDate" class="ob-row-note">{{ w.paid }} {{ longDate(due.decision.paymentDate) }} · {{ due.decision.period }}</p>
  </div>
  <div class="ob-amount"><strong>{{ money(due.amount) }}</strong><span class="ob-pill" :class="state.tone">{{ state.label }}</span></div>
  <div class="ob-row-actions">
    <button v-if="!paid" type="button" class="ob-pay" :class="due.date>today?'btn-ghost':'btn-primary'" :disabled="disabled" :data-pay="due.id" @click="$emit('pay',due.id)">{{ w.pay }}</button>
    <details ref="menu" class="ob-more"><summary :aria-label="'More actions for '+due.title">⋯</summary><div class="ob-menu">
      <button type="button" :disabled="disabled" :data-edit="due.planId" @click="close();$emit('edit',due.planId)">{{ tr('Edit details') }}</button>
      <template v-if="paid"><button v-if="due.decision?.period && linkedId" type="button" :disabled="disabled" :data-ledger="due.decision.period" :data-entry="linkedId" :data-kind="due.direction==='credit'?'income':'expense'" @click="ledger">{{ tr('View in ledger') }}</button>
        <button type="button" :disabled="disabled" data-action="undo" :data-occurrence="due.id" @click="close();$emit('action','undo',due.id)">{{ tr('Undo') }}</button>
      </template>
      <button v-else-if="due.status==='rejected'" type="button" :disabled="disabled" data-action="restore" :data-occurrence="due.id" @click="close();$emit('action','restore',due.id)">{{ tr('Mark as expected again') }}</button>
      <button v-else type="button" :disabled="disabled" data-action="reject" :data-occurrence="due.id" @click="close();$emit('action','reject',due.id)">{{ due.optional?tr('Skip this period'):w.defer }}</button>
      <button type="button" class="danger" :disabled="disabled" :data-delete="due.planId" @click="close();$emit('action','delete',due.planId)">{{ tr('Delete') }}</button>
    </div></details>
  </div>
</article>
</template>
