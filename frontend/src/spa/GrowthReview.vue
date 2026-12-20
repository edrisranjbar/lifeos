<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import GrowthIcon from './GrowthIcon.vue'
import type { Cadence, Dimension, Note, Stats, Translate } from './growth-types'

const props = defineProps<{
  dimensions: Dimension[]
  t: Translate
  number: (value: number) => string
  digits: (value: string) => string
  active: boolean
  habitAvailable: boolean
  stats: Record<string,Stats>
  previous: Record<string,string>
  lastDate: string | null
  busy: boolean
  error: string
}>()
const emit = defineEmits<{save:[cadence:Cadence,notes:Record<string,Note>]; close:[]}>()
const dialog = ref<HTMLDialogElement>()
const stage = ref<HTMLElement>()
const step = ref(0)
const cadence = ref<Cadence>('weekly')
const notes = ref<Record<string,Note>>({})
const steps = computed(() => [props.t('Set your intention'), ...props.dimensions.map(d=>d.name), props.t('Your next chapter')])
const choices = [
  ['weekly','Weekly','A small reset','Every 7 days'],
  ['monthly','Monthly','See the bigger picture','Every 30 days'],
  ['quarterly','Quarterly','Reconnect with your direction','Every 90 days'],
] as const
const final = computed(() => steps.value.length - 1)
const hasNote = (id: string) => !!(notes.value[id]?.reflection.trim() || notes.value[id]?.next.trim())
const count = computed(() => props.dimensions.filter(d => hasNote(d.id)).length)
const position = computed(() => ({current: props.number(step.value+1), total:props.number(steps.value.length)}))
const pct = (value: number | null | undefined) => value == null ? props.t('Not measured') : props.t('{value}%',{value:props.number(value)})
async function selectStep(next: number) {
  if (props.busy || next < 0 || next > final.value) return
  step.value = next
  await nextTick()
  if (stage.value) stage.value.scrollTop = 0
  dialog.value?.querySelector<HTMLElement>(`[data-review-panel="${next}"] h3`)?.focus({preventScroll:true})
}
async function open(type: Cadence) {
  cadence.value = type
  for (const d of props.dimensions) notes.value[d.id] ??= {reflection:'',next:''}
  await nextTick()
  if (!props.active) return
  if (!dialog.value?.open) dialog.value?.showModal()
  await selectStep(count.value ? step.value : 0)
}
function close() { dialog.value?.close() }
function clearDraft() {
  notes.value = Object.fromEntries(props.dimensions.map(d=>[d.id,{reflection:'',next:''}]))
  step.value = 0
}
function submit() {
  if (props.busy) return
  if (step.value !== final.value) { void selectStep(step.value+1); return }
  emit('save',cadence.value,Object.fromEntries(props.dimensions.map(({id})=>[id,{reflection:notes.value[id]?.reflection.trim() || '',next:notes.value[id]?.next.trim() || ''}])))
}
function cancel(event: globalThis.Event) { event.preventDefault(); if (!props.busy) emit('close') }
defineExpose({open,close,clearDraft})
</script>

<template>
<dialog ref="dialog" id="reviewDialog" aria-labelledby="reviewHeading" :aria-busy="busy" :style="{'--review-tone':dimensions[step-1]?.color || 'var(--accent)'}" @cancel="cancel">
<form id="reviewForm" :data-lifeos-draft="count ? '' : undefined" :inert="busy" @submit.prevent="submit">
  <header class="review-modal-heading"><div><span class="eyebrow">{{ t('PAUSE · REFLECT · RESET') }}</span><h2 id="reviewHeading">{{ t('Life review') }}</h2></div><button type="button" class="review-close" data-close :aria-label="t('Close review and keep draft')" @click="$emit('close')">✕</button></header>
  <div class="review-modal-layout">
    <aside class="review-sidebar"><div class="review-sidebar-caption"><strong id="reviewPosition">{{ digits(String(step+1).padStart(2,'0')) }}</strong><span>/ {{ digits('08') }} {{ t('steps') }}</span></div>
      <nav id="reviewStepNav" :aria-label="t('Life review steps')">
        <button v-for="(name,i) in steps" :key="i" type="button" :data-review-step="i" :aria-label="t('Step {number}: {name}',{number:number(i+1),name})" :aria-current="i===step?'step':'false'" :class="{'has-note':i>0 && i<final && hasNote(dimensions[i-1].id)}" @click="selectStep(i)">
          <span class="review-step-number">{{ i>0 && i<final && i!==step && hasNote(dimensions[i-1].id) ? '✓' : number(i+1) }}</span><span>{{ name }}</span>
        </button>
      </nav><p class="review-sidebar-note">{{ t('One dimension at a time.') }}<br>{{ t('A small, honest reflection is enough.') }}<br><br>{{ t('Your draft stays here while this page is open.') }}</p></aside>
    <div ref="stage" id="reviewStage" class="review-stage">
      <section data-review-panel="0" :hidden="step!==0">
        <div class="review-welcome"><span class="review-welcome-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/></svg></span><span class="review-kicker">{{ t('A LITTLE ROOM FOR YOURSELF') }}</span><h3 tabindex="-1">{{ t('Look back gently.') }}<br>{{ t('Move forward with intention.') }}</h3><p>{{ t('Notice what is working, make room for what matters, and leave with a small next step for each part of your life.') }}</p><span class="review-last-date" id="reviewLastDate">{{ lastDate ? t('Last review · {date}',{date:lastDate}) : t('Your first review starts here') }}</span></div>
        <h4 class="review-cadence-heading">{{ t('Choose your rhythm') }}</h4><div id="reviewCadences" role="group" :aria-label="t('Review cadence')">
          <label v-for="[value,title,description,interval] in choices" :key="value" class="review-cadence-choice"><input type="radio" name="reviewCadenceChoice" :value="value" v-model="cadence"><span><strong>{{ t(title) }}</strong><small>{{ t(description) }}</small><em>{{ t(interval) }}</em></span></label>
        </div>
        <select id="cadence" v-model="cadence" :aria-label="t('Review cadence')" hidden><option v-for="[value,title] in choices" :key="value" :value="value">{{ t(title) }}</option></select>
        <p class="review-quiet">{{ t('You can leave a dimension blank or return to it later. Nothing is saved until you finish your review.') }}</p>
      </section>
      <div id="reviewFields">
        <section v-for="(d,index) in dimensions" v-show="notes[d.id]" :key="d.id" class="review-dimension-panel" :data-review-panel="index+1" :hidden="step!==index+1" :style="{'--review-tone':d.color}">
          <div class="review-dimension-heading"><span class="review-dimension-icon" aria-hidden="true"><GrowthIcon :dimension="d.id" /></span><div><span class="review-kicker">{{ t('A MOMENT FOR {name}',{name:d.name.toUpperCase()}) }}</span><h3 tabindex="-1">{{ d.name }}</h3><p>{{ d.hint }}</p></div></div>
          <div class="review-evidence">
            <div><span>{{ t('SMART goals') }}</span><strong>{{ pct(stats[d.id]?.goalPct) }}</strong><small>{{ t('{count} connected goals',{count:number(stats[d.id]?.goals.length || 0)}) }}</small></div>
            <div><span>{{ t('Habits · 7 days') }}</span><strong>{{ habitAvailable ? pct(stats[d.id]?.habitPct) : t('Unavailable') }}</strong><small>{{ t('Daily consistency') }}</small></div>
          </div>
          <aside v-if="previous[d.id]" class="review-previous"><span>{{ t('YOUR PREVIOUS NEXT STEP') }}</span><p dir="auto">{{ previous[d.id] }}</p></aside><p v-else class="review-quiet review-first-note">{{ t('A fresh start. Choose one small step that matters to you.') }}</p>
          <template v-if="notes[d.id]">
            <label class="review-prompt" :for="'review-reflection-'+d.id"><span>{{ t('Pause & reflect') }}</span><small>{{ t('What went well? What made it difficult? What would you change?') }}</small></label>
            <textarea :id="'review-reflection-'+d.id" :name="'reflection-'+d.id" rows="4" maxlength="3000" dir="auto" :placeholder="t('A small win, an honest observation…')" v-model="notes[d.id].reflection"></textarea>
            <label class="review-prompt" :for="'review-next-'+d.id"><span>{{ t('One small next step') }}</span><small>{{ t('Make it specific enough to act on.') }}</small></label>
            <input :id="'review-next-'+d.id" :name="'next-'+d.id" maxlength="500" dir="auto" :placeholder="t('What will you do next?')" v-model="notes[d.id].next">
          </template>
        </section>
      </div>
      <section :data-review-panel="final" :hidden="step!==final"><header class="review-summary-heading"><span class="review-kicker">{{ t('SMALL STEPS, A CLEARER DIRECTION') }}</span><h3 tabindex="-1">{{ t('Your next chapter.') }}</h3><span id="reviewSummaryCadence">{{ t('{cadence} review',{cadence:t(cadence)}) }}</span><p id="reviewSummaryCount">{{ t('{count} of {total} dimensions have a reflection or next step',{count:number(count),total:number(dimensions.length)}) }}</p><p>{{ t('Read through your reflections and next steps. Edit anything that needs another moment.') }}</p></header>
        <div id="reviewSummary"><article v-for="(d,index) in dimensions" :key="d.id" class="review-recap" :style="{'--review-tone':d.color}"><header><span class="review-recap-icon" aria-hidden="true"><GrowthIcon :dimension="d.id" /></span><h4>{{ d.name }}</h4><button type="button" :data-review-step="index+1" :aria-label="t('Edit {name}',{name:d.name})" @click="selectStep(index+1)">{{ t('Edit') }}</button></header><p v-if="notes[d.id]?.reflection.trim()" dir="auto">{{ notes[d.id].reflection }}</p><p v-else class="review-quiet">{{ t('No reflection added.') }}</p><div v-if="notes[d.id]?.next.trim()" class="review-recap-next"><span>{{ t('NEXT STEP') }}</span><p dir="auto">{{ notes[d.id].next }}</p></div><small v-else class="review-quiet">{{ t('No next step added.') }}</small></article></div>
        <p class="review-quiet">{{ t('Your progress snapshot is captured when you save. Reflections remain optional; add at least one reflection or next step to complete a review.') }}</p>
      </section>
    </div>
  </div>
  <footer class="review-modal-footer"><p id="reviewError" role="alert">{{ error }}</p><div class="review-footer-row"><div class="review-footer-status"><span id="reviewStepLabel" aria-live="polite">{{ t('Step {current} of {total} · {name}',{...position,name:steps[step]}) }}</span><div id="reviewProgress" role="progressbar" :aria-label="t('Review position')" aria-valuemin="1" :aria-valuemax="steps.length" :aria-valuenow="step+1" :aria-valuetext="t('Step {current} of {total}',position)"><span id="reviewProgressFill" :style="{width:((step+1)/steps.length*100)+'%'}"></span></div></div><div class="review-footer-actions"><button type="button" id="reviewBack" :hidden="step===0" @click="selectStep(step-1)">{{ t('← Back') }}</button><button type="button" id="reviewNext" class="primary" :hidden="step===final" @click="selectStep(step+1)">{{ t(step===0?'Begin review →':step===final-1?'See your summary →':'Continue →') }}</button><button type="submit" class="primary" id="saveReview" :hidden="step!==final" :disabled="busy">{{ t(busy?'Saving your review…':'Save review') }}</button></div></div></footer>
</form>
</dialog>
</template>
