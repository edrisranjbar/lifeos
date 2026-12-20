<script setup lang="ts">
import MoneyRoute from './MoneyRoute.vue'
import Finance from '../views/finance.vue'
import css from '../../../public_html/finance/assets/styles/style.css?raw'
import obligations from '../../../public_html/finance/assets/styles/obligations.css?raw'
import { mountMoney } from 'virtual:lifeos-finance-controller'
defineProps<{active:boolean;params:Record<string,string>}>()
</script>
<template><MoneyRoute page="finance" :view="Finance" :css="css+'\n'+obligations" :active="active" :params="params" :mount="mountMoney" /></template>
<style>
@media print {
  html[data-workspace-page="finance"] .os-nav,
  html[data-workspace-page="finance"] .ac-launch { display: none !important }
}
</style>
