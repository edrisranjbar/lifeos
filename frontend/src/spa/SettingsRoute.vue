<script setup lang="ts">
import MoneyRoute from './MoneyRoute.vue'
import Settings from '../views/settings.vue'
import css from '../../../public_html/settings/style.css?raw'
import { mountMoney } from 'virtual:lifeos-settings-controller'
defineProps<{active:boolean;params:Record<string,string>}>()
</script>
<template><MoneyRoute page="settings" :view="Settings" :css="css" :active="active" :params="params" :mount="mountMoney" /></template>
