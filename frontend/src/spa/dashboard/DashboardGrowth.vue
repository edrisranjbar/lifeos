<script setup lang="ts">
import GrowthIcon from '../GrowthIcon.vue'
import type { Translate } from '../knowledge/notepad-model'
defineProps<{ rows:{id:string;name:string;color:string;count:number;pct:number|null}[]|null; due:string[];
  t:Translate; number:(value:number)=>string; locale:string }>()
</script>
<template>
  <section class="dash-card growth-summary" :aria-label="t('Personal growth dimensions')">
    <div class="card-head">
      <div><span class="card-kicker">{{ t('PERSONAL GROWTH') }}</span><h3 class="card-title">{{ t('Six dimensions. One direction.') }}</h3></div>
      <a class="growth-open" href="#growth">{{ t('Open Growth') }} <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>
    </div>
    <div id="growthSummary" class="growth-summary-grid">
      <span v-if="rows===null">{{ t('Unable to read your growth connections. Open Growth to review.') }}</span>
      <a v-for="row in rows ?? []" :key="row.id" :href="'#/growth?dimension='+encodeURIComponent(row.id)" class="growth-dim"
        :class="{'is-empty':!row.count}" :data-growth-dimension="row.id" :style="{'--tone':row.color}"
        :aria-label="row.name+': '+(row.pct===null ? t('No measured goals') : t('{percent} SMART progress',{percent:t('{value}%',{value:number(row.pct)})}))+', '+(row.count ? t('{count} long-term goals',{count:number(row.count)}) : t('No long-term goals yet'))">
        <span class="growth-dim-icon"><GrowthIcon :dimension="row.id"/></span>
        <span class="growth-dim-text"><span class="growth-dim-name">{{ row.name }}</span><span class="growth-dim-meta">{{ row.count ? t('{count} long-term goals',{count:number(row.count)}) : t('Set a direction') }}</span></span>
        <span class="growth-dim-score" :class="{'is-empty':row.pct===null}">{{ row.pct===null ? '—' : number(row.pct) }}<small v-if="row.pct!==null">{{ t('%') }}</small></span>
        <span class="growth-dim-track" aria-hidden="true"><span :style="{width:(row.pct??0)+'%'}"></span></span>
      </a>
    </div>
    <div v-if="rows!==null" id="growthReviewHint" class="growth-review" role="status">
      <template v-if="due.length">
        <span class="growth-review-badge">{{ t('Review due') }}</span>
        <span>{{ t('Your {cadences} reviews are waiting.',{cadences:new Intl.ListFormat(locale,{style:'long',type:'conjunction'}).format(due.map(c=>t(c)))}) }}</span>
        <a href="#growth">{{ t('Start a review') }} <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>
      </template>
      <template v-else><span class="growth-review-badge is-done">{{ t('Up to date') }}</span><span>{{ t('Your periodic reviews are complete.') }}</span></template>
    </div>
  </section>
</template>
