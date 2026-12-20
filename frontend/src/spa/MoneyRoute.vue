<script setup lang="ts">
import { onMounted, onBeforeUnmount, watch, ref, provide, type Component } from 'vue'
import { moneyScope } from './money-scope'
import { loadClassicScript } from './classic'
import { createFinanceLedger, financeLedgerKey } from './finance-ledger'

const props = defineProps<{
  active:boolean; params:Record<string,string>; page:'finance'
  view:Component; css:string; mount:(scope:unknown)=>Promise<void>
}>()
const el = ref<HTMLElement>()
const failed = ref(false)
const ledger = createFinanceLedger()
provide(financeLedgerKey, ledger)
let scope: ReturnType<typeof moneyScope>|undefined
let style: HTMLStyleElement|undefined
let themeMonitor: MutationObserver|undefined
let moduleMonitor: MutationObserver|undefined
let opened: HTMLDialogElement[] = []
let latest = ''
let disposed = false

function syncProps() {
  const local = el.value, shell = document.documentElement
  if (!local) return
  local.lang = shell.lang; local.dir = shell.dir
  local.dataset.theme = shell.dataset.theme || 'dark'
}

function revisit() {
  if (!props.active || !scope) return
  const payment = props.params.payment ?? ''
  if (payment && payment !== latest) scope.dispatchEvent(new CustomEvent('finance-open-payment',{detail:{id:payment}}))
  latest = payment
}

onMounted(async () => {
  const root = el.value!
  syncProps()
  themeMonitor = new MutationObserver(syncProps)
  themeMonitor.observe(document.documentElement,{ attributes:true,attributeFilter:['data-theme','dir','lang'] })
  moduleMonitor = new MutationObserver(() => {
    const value = root.dataset.theme
    if (props.active && value && value !== document.documentElement.dataset.theme) {
      document.documentElement.dataset.theme = value
      window.dispatchEvent(new CustomEvent('lifeos-theme-changed',{detail:value}))
    }
  })
  moduleMonitor.observe(root,{attributes:true,attributeFilter:['data-theme']})
  style = document.createElement('style')
  style.textContent = '@scope (.lifeos-spa-'+props.page+') {\n'+props.css
    .replace(/^@import.*$/gm,'')
    .replace(/html\[dir="rtl"\]\s+body/g,':scope[dir="rtl"]')
    .replace(/html\[dir="rtl"\]/g,':scope[dir="rtl"]')
    .replace(/(?<![\w\]])\[data-theme="(dark|light)"\]/g, ':scope[data-theme="$1"]')
    .replace(/:root|(?<![-\w.#])(?:html|body)\b/g,':scope')+'\n}'
  document.head.append(style)
  try {
    await (window as Window & { appStorageReady: Promise<unknown> }).appStorageReady
    if (disposed) return
    await Promise.allSettled([
      loadClassicScript('https://cdn.jsdelivr.net/npm/chart.js'),
      loadClassicScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'),
    ])
    if (disposed) return
    scope = moneyScope(root,()=>props.active,props.params,ledger)
    latest = props.params.payment ?? ''
    await props.mount(scope)
    ;(window.lifeOsI18n as {apply?:(node:HTMLElement)=>void}|undefined)?.apply?.(root)
    revisit()
  } catch (error) { failed.value=true; console.warn('LifeOS route could not start',error) }
})

watch([()=>props.active,()=>props.params], ([active],[wasActive])=>{
  if (!active && wasActive && el.value) {
    opened = [...el.value.querySelectorAll<HTMLDialogElement>('dialog:modal')]
    if (opened.length) el.value.dataset.lifeosDraft = 'true'
    for (const dialog of opened) dialog.close()

  }
  if (active && !wasActive) {
    for (const dialog of opened) if (dialog.isConnected && !dialog.open) dialog.showModal()
    opened=[]
    if (el.value) delete el.value.dataset.lifeosDraft
  }
  revisit()
})
onBeforeUnmount(()=>{disposed=true; scope?.dispose();style?.remove();themeMonitor?.disconnect();moduleMonitor?.disconnect()})
</script>
<template>
  <div ref="el" :class="'lifeos-spa-'+page" :hidden="!active">
    <p v-if="failed" role="alert">This tool could not load. Reload to try again.</p>
    <component :is="view" v-else />
  </div>
</template>

<style>
/* The old Finance document confined its backdrop to the workspace region.
   Keep the shared navigation accessible without dismissing the expense draft. */
.lifeos-spa-finance .modal-overlay { inset-block-start:64px; }
@media (min-width:901px) {
  .lifeos-spa-finance .modal-overlay { inset-block-start:0; inset-inline-start:248px; }
}
</style>
