<script setup>
defineProps({ item:{type:Object,required:true}, inbox:Boolean })
defineEmits(['open'])
const {t,digits} = window.lifeOsI18n
const kind = {todo:'Todo',kanban:'Kanban',goals:'Goals',finance:'Finance'}
</script>

<template>
  <button type="button" class="plan-item" :class="'plan-kind-' + item.source" :aria-label="t('Open {item}',{item:item.title})"
    :data-source="item.source" :data-record="item.key" @click="$emit('open',item.open)">
    <i class="plan-marker" aria-hidden="true"></i>
    <span class="plan-item-content">
      <strong dir="auto" :title="item.title" data-i18n-skip>{{ item.title }}</strong>
      <small dir="auto" data-i18n-skip>{{ item.time ? digits(item.time) + ' · ' : '' }}{{ item.context || t(kind[item.source]) }}</small>
    </span>
    <svg v-if="inbox" class="plan-item-arrow" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5 15 15 5M6 5h9v9"/></svg>
  </button>
</template>
