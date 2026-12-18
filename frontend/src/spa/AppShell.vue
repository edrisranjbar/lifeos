<script setup lang="ts">
import {ref,shallowRef,onMounted,onBeforeUnmount,type Component} from 'vue'
import { useRoute } from 'vue-router'
import Workspace from '../views/workspace.vue'
import WorkspaceNav from './WorkspaceNav.vue'
import FocusRoute from './FocusRoute.vue'
import DashboardGreeting from './DashboardGreeting.vue'
import WorkspaceTimeLog from './WorkspaceTimeLog.vue'
import WorkspaceDue from './WorkspaceDue.vue'
import DashboardMetrics from './dashboard/DashboardMetrics.vue'
import DashboardWeather from './DashboardWeather.vue'
import DashboardMail from './DashboardMail.vue'
import { focusColors } from './focus-colors'
import AssistantChat from '../AssistantChat.vue'
import {createChat,type Chat} from '../chat-api'
import { useShellState } from './shell-state'
import type { RouteName } from './targets'
import '../../../public_html/assets/goal-progress.js'
import '../../../public_html/assets/assistant-chat.css'
import '../../../public_html/assets/time-log.css'

const { './OverviewPlanner.vue': {default:OverviewPlanner} } = import.meta.glob<{default:Component}>('./OverviewPlanner.vue',{eager:true})
defineProps<{ views: Partial<Record<RouteName,Component>>; nativeSlots: readonly RouteName[] }>()
const route = useRoute()
const state = useShellState()
const timer=ref('')
const sceneStyle=shallowRef<Record<string,string>>({})
let sceneTimer:number
const sceneLife=new AbortController()
function updateScene(){
  const env=window as unknown as Window & {lifeOsDates?:{clock():{time:string}}}
  const [hours=0,minutes=0]=(env.lifeOsDates?.clock().time??'00:00').split(':').map(Number)
  sceneStyle.value=focusColors(hours+minutes/60)
}
const chat=shallowRef<Chat>()
const flags=new URLSearchParams(location.search)
const t=(key:string)=>window.lifeOsI18n?.t(key)??key
onMounted(async()=>{
  updateScene()
  sceneTimer=window.setInterval(updateScene,30000)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateScene()},{signal:sceneLife.signal})
  addEventListener('app-storage-change',updateScene,{signal:sceneLife.signal})
  await window.appStorageReady
  if(sceneLife.signal.aborted)return
  if(flags.get('ui-chat')==='legacy'){
    // Explicit rollback only; normal SPA never requests the old chat UI.
    const url='/assets/assistant-chat.mjs?v=1'
    const {mountAssistantChat}=await import(/* @vite-ignore */ url)
    mountAssistantChat()
    return
  }
  if(window.appStorage)chat.value=createChat(window.appStorage,t,window.fetch.bind(window),()=>{
    document.querySelector<HTMLIFrameElement>('iframe#goals')?.contentWindow?.postMessage({type:'goals-refresh'},location.origin)
  })
})
onBeforeUnmount(()=>{sceneLife.abort();window.clearInterval(sceneTimer)})
</script>

<template>
  <Workspace :focus-scene="sceneStyle">
    <template #workspace-nav><WorkspaceNav :page="route.name as RouteName" :timer="timer"><span id="vue-due-nav" style="display:contents"/><span id="vue-log-nav" style="display:contents"/></WorkspaceNav></template>
    <template #dashboard-greeting><DashboardGreeting /></template>
    <template #dashboard-weather><DashboardWeather :active="route.name==='dashboard'" /></template>
    <template #overview-planner><div id="vue-due-banner" style="display:contents"/><OverviewPlanner :active="route.name==='dashboard'" /></template>
    <template #dashboard-metrics>
      <DashboardMetrics :active="route.name==='dashboard'"><template #time-log><div id="vue-log-overview" style="display:contents"/></template></DashboardMetrics>
    </template>
    <template #dashboard-tail><DashboardMail :active="route.name==='dashboard'"/></template>
    <template #focus><div id="vue-log-focus" style="display:contents"/><FocusRoute @timer="timer=$event" /></template>
    <template v-for="name in nativeSlots" #[name] :key="name">
      <section class="lifeos-native-route" :data-lifeos-native-route="name" :hidden="route.name !== name">
        <component v-if="views[name]" :is="views[name]" :active="route.name === name" :params="state.targetsByRoute[name] ?? {}"
          :task-id="state.targetsByRoute[name]?.task" />
      </section>
    </template>
  </Workspace>
  <WorkspaceDue />
  <WorkspaceTimeLog />
  <Teleport to="body"><div v-if="chat" data-lifeos-chat="vue" data-i18n-skip><AssistantChat :chat="chat" :t="t"/></div></Teleport>
</template>

<style>
.lifeos-native-route[hidden] { display: none !important; }
.lifeos-native-route { min-width: 0; }
</style>
