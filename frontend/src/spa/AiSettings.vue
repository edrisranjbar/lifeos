<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { aiConfig, loadAi, updateAi } from './workspace-ai'
import FinanceIcon from './FinanceIcon.vue'
const props=defineProps<{t:(s:string)=>string}>()
const busy = ref(false), error = ref('')
const baseUrl = ref(''), model = ref(''), key = ref(''), models = ref<{id:string}[]>([])
const saved = ref(false)
let csrf = ''
const lifetime = new AbortController()
onBeforeUnmount(()=>lifetime.abort())

function changeHost(){
  key.value=''
  models.value=[]
  model.value=''
  saved.value=false
}
async function request(action:string){
  if(busy.value) return
  busy.value=true
  error.value=''

  const url='/finance-analysis.php'
  try {
    if(action==='load'){
      if(!aiConfig.value) await loadAi()
      const config=aiConfig.value
      if(!config) throw Error()
      csrf=config.csrf
      baseUrl.value=config.baseUrl
      model.value=config.model
      saved.value=!!config.model
      return
    }
    const response=await fetch(url,{method:'POST',cache:'no-store',redirect:'error',signal:lifetime.signal,
      headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
      body:JSON.stringify({action,baseUrl:baseUrl.value,key:key.value,model:model.value})})
    if(!response.ok) throw Error()
    const data=await response.json()
    if(action==='models'){
      models.value=data.models
      if(!models.value.length) error.value=props.t('No models found. Enter a model ID.')
    } else {
      key.value=''

      saved.value=action==='save'
      if(!saved.value){baseUrl.value='';changeHost()}
      updateAi({csrf,baseUrl:baseUrl.value,model:model.value})
    }
  } catch {
    error.value=props.t(action==='load'?'Could not load AI settings.':'Check the API address, key and model.')
  } finally {busy.value=false}
}

onMounted(()=>request('load'))
</script>
<template>
  <section class="settings-card" id="workspace-ai" aria-labelledby="workspaceAiTitle">
    <header class="section-heading">
      <span class="section-number"><FinanceIcon glyph="spark" :size="20"/></span>
      <div><h2 id="workspaceAiTitle">{{ t('AI settings') }}</h2>
      <p>{{ t('One model for chat and Finance. Chat messages and requested financial summaries go to this provider.') }}</p></div>
    </header>
    <p class="hint">{{ t('Use the Manageit OpenAI-compatible API address. Settings last for this session.') }}</p>
        <fieldset :disabled="busy||!csrf">
          <label>{{ t('Base URL') }}<input v-model.trim="baseUrl" type="url" dir="ltr" placeholder="https://…/v1" @input="changeHost"></label>
          <label>{{ t('API key') }}<input v-model.trim="key" type="password" dir="ltr" autocomplete="off" :placeholder="saved?'••••••••':''" @input="saved=false;models=[]"></label>
          <button type="button" class="secondary" :disabled="!baseUrl" @click="request('models')"><FinanceIcon glyph="refresh" :size="16"/> {{ t('Fetch models') }}</button>
          <label>{{ t('Model') }}<input v-model.trim="model" list="fa-models" dir="ltr" @input="saved=false"><datalist id="fa-models"><option v-for="m in models" :key="m.id" :value="m.id"/></datalist></label>
          <select v-if="models.length" :aria-label="t('Model')" v-model="model" @change="saved=false"><option value="" disabled>{{ t('Select model') }}</option><option v-for="m in models" :key="m.id" :value="m.id">{{ m.id }}</option></select>
          <button type="button" class="primary" :disabled="!baseUrl||!model" @click="request('save')"><FinanceIcon glyph="check" :size="16"/> {{ saved?t('Saved'):t('Save') }}</button>
          <button type="button" class="secondary" @click="request('clear')"><FinanceIcon glyph="trash" :size="16"/> {{ t('Clear settings') }}</button>
        </fieldset>
    <p role="status" class="status">{{ busy?t('Loading…'):error }}</p>
    <button v-if="!busy&&!csrf" class="secondary" @click="request('load')"><FinanceIcon glyph="refresh" :size="16"/>{{ t('Retry') }}</button>
  </section>
</template>
<style scoped>
fieldset{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));align-items:end;gap:16px;padding:0;border:0;margin:18px 0;min-width:0}
label,select{min-width:0}
button{display:inline-flex;align-items:center;justify-content:center;gap:8px}
</style>
