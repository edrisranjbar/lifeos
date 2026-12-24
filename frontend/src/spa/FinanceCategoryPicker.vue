<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import FinanceIcon from './FinanceIcon.vue'
const props = defineProps<{
  id:string; currency:string; cards:{category:{id:string; label:string; target:number};name:string;remaining:number;unlimited:boolean;over:boolean;icon:string}[]
}>()
const model=defineModel<string>({required:true})
const wrapper=ref<HTMLElement>()
const trigger=ref<HTMLButtonElement>()
const input=ref<HTMLInputElement>()
const open=ref(false)
const query=ref('')
const selected=ref(-1)
const i18n=window.lifeOsI18n as (typeof window.lifeOsI18n & {number?:(value:number)=>string}) | undefined
const t=i18n?.t ?? ((key:string)=>key)
const formatNumber=(value:number)=>i18n?.number?.(value) ?? value.toLocaleString()
const text={label:t('Category'),placeholder:t('Choose a category'),search:t('Search categories…'),empty:t('No categories found'),remaining:t('remaining'),noBudget:t('No budget set'),count:t('categories'),unlimited:t('Unlimited')}
const normalize=(value:string)=>value.normalize('NFKC').toLocaleLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک').trim()
const label=computed(()=>props.cards.find(card=>card.category.id===model.value)?.name ?? text.placeholder)
const filtered=computed(()=>props.cards.filter(card=>[card.category.label,card.name].some(name=>normalize(name).includes(normalize(query.value)))))
function close(focus=false) { open.value=false; if(focus)trigger.value?.focus() }
async function toggle() {
  if (open.value) return close()
  query.value=''
  selected.value=filtered.value.findIndex(card=>card.category.id===model.value)
  open.value=true
  await nextTick()
  input.value?.focus()
}
function choose(id:string) { model.value=id; close(true) }
function keydown(event:KeyboardEvent) {
  if (!open.value) return
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close(true)}
  else if(event.key==='Tab')close()
  else if(event.key==='ArrowDown'||event.key==='ArrowUp'){
    event.preventDefault()
    const offset=event.key==='ArrowDown'?1:-1, count=filtered.value.length
    selected.value=count ? ((selected.value<0&&offset<0 ? 0 : selected.value)+offset+count)%count : -1
    wrapper.value?.querySelectorAll<HTMLElement>('[role="option"]')[selected.value]?.scrollIntoView({block:'nearest'})
  } else if(event.key==='Enter'&&event.target===input.value){
    event.preventDefault()
    const item=filtered.value[selected.value] ?? (filtered.value.length===1 ? filtered.value[0] : undefined)
    if(item) choose(item.category.id)
  }
}
function focusout(event:FocusEvent) { if (!wrapper.value?.contains(event.relatedTarget as Node|null)) close() }
</script>
<template>
  <div ref="wrapper" class="category-picker" @keydown="keydown" @focusout="focusout">
    <button :id="id+'-trigger'" ref="trigger" type="button" class="category-trigger" :class="{'is-placeholder': !model}" aria-haspopup="listbox" :aria-controls="id+'-options'" :aria-expanded="open" :aria-label="text.label" @click="toggle"><span class="category-selected">{{ label }}</span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
    <div class="category-popover" :hidden="!open">
      <div class="category-search"><input ref="input" v-model="query" type="text" role="combobox" :aria-label="text.search" :placeholder="text.search" :aria-controls="id+'-options'" aria-autocomplete="list" :aria-expanded="open" :aria-activedescendant="selected>=0?id+'-option-'+selected:undefined" autocomplete="off" @input="selected=-1"></div>
      <div :id="id+'-options'" class="category-options" role="listbox" :aria-label="text.label">
        <div v-for="(card,index) in filtered" :id="id+'-option-'+index" :key="card.category.id" class="category-option" :class="{'is-active':index===selected}" role="option" :aria-selected="model===card.category.id" @mousedown.prevent @click="choose(card.category.id)"><span class="category-icon"><FinanceIcon :glyph="card.icon" :size="15" /></span><span class="category-option-copy"><strong>{{ card.name }}</strong><small :class="{'is-over':card.over}">{{ card.unlimited ? text.unlimited : card.category.target>0 ? formatNumber(Math.abs(card.remaining))+' '+currency+' · '+text.remaining : text.noBudget }}</small></span><span class="category-check">{{ model===card.category.id ? '✓' : '' }}</span></div>
        <div v-if="!filtered.length" class="category-empty">{{ text.empty }}</div>
      </div>
      <div class="category-count">{{ filtered.length }} {{ text.count }}</div>
    </div>
  </div>
</template>
