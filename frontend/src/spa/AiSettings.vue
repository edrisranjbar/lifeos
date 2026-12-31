<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import { aiConfig, loadAi, updateAi, type AiConfig } from './workspace-ai'
import FinanceIcon from './FinanceIcon.vue'
const props=defineProps<{t:(s:string)=>string}>()
const busy = ref(false), error = ref('')
const provider = ref(''), baseUrl = ref(''), model = ref(''), key = ref('')
const models = ref<{id:string}[]>([])
const saved = ref(false)
const csrf = ref('')
const lifetime = new AbortController()
onBeforeUnmount(()=>lifetime.abort())

const compatible = computed(()=>provider.value==='openai_compatible')
const address = computed(()=>compatible.value?baseUrl.value.replace(/\/+$/,''):'')
const local = computed(()=>/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(address.value))
// The server keeps a saved key only for the provider and address it was saved with.
const keepsKey = computed(()=>{
  const config=aiConfig.value
  return !!config?.hasKey && config.provider===provider.value && config.baseUrl===address.value
})
const ready = computed(()=>!!provider.value && (!compatible.value||!!address.value) && (!!key.value||keepsKey.value||local.value))
const keyNote = computed(()=>keepsKey.value?'saved · leave blank to keep':compatible.value?'optional for local servers':'')

function changeHost(){
  key.value=''
  models.value=[]
  model.value=''
  saved.value=false
}
function show(config:AiConfig){
  csrf.value=config.csrf
  provider.value=config.provider
  baseUrl.value=config.baseUrl
  model.value=config.model
  key.value=''
  saved.value=!!config.model
}
async function request(action:string){
  if(busy.value) return
  busy.value=true
  error.value=''
  try {
    if(action==='load'){
      if(!aiConfig.value) await loadAi()
      if(!aiConfig.value) throw Error()
      show(aiConfig.value)
      return
    }
    const response=await fetch('/finance-analysis.php',{method:'POST',cache:'no-store',redirect:'error',signal:lifetime.signal,
      headers:{'Content-Type':'application/json','X-CSRF-Token':csrf.value},
      body:JSON.stringify({action,provider:provider.value,baseUrl:address.value,key:key.value,model:model.value})})
    if(!response.ok) throw Error()
    const data=await response.json()
    if(action==='models'){
      models.value=data.models
      if(!models.value.length) error.value=props.t('No models found. Enter a model ID.')
    } else {
      updateAi(data)
      if(action==='clear') models.value=[]
      show(data)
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
    <p class="hint">{{ t('Saved to your account until you clear them. Your key is stored encrypted on this server and is never shown again.') }}</p>
    <fieldset :disabled="busy||!csrf">
      <div class="form-grid">
        <div><label for="wsAiProvider">{{ t('Provider') }}</label><select id="wsAiProvider" v-model="provider" @change="baseUrl='';changeHost()"><option value="" disabled>{{ t('Choose a provider') }}</option><option v-for="p in aiConfig?.providers" :key="p.id" :value="p.id">{{ p.name }}</option></select></div>
        <div v-if="compatible"><label for="wsAiBaseUrl">{{ t('Base URL') }}</label><input id="wsAiBaseUrl" v-model.trim="baseUrl" type="url" dir="ltr" maxlength="255" placeholder="https://…/v1" @input="changeHost"></div>
      </div>
      <label for="wsAiKey">{{ t('API key') }} <span id="wsAiKeyNote" class="optional">{{ keyNote && t(keyNote) }}</span></label>
      <input id="wsAiKey" v-model.trim="key" type="password" dir="ltr" maxlength="2048" autocomplete="off" :placeholder="keepsKey?'••••••••':''" @input="saved=false;models=[]">
      <div class="model-row">
        <div><label for="wsAiModel">{{ t('Model') }}</label><input id="wsAiModel" v-model.trim="model" list="fa-models" dir="ltr" maxlength="200" @input="saved=false"><datalist id="fa-models"><option v-for="m in models" :key="m.id" :value="m.id"/></datalist></div>
        <button type="button" class="secondary" :disabled="!ready" @click="request('models')"><FinanceIcon glyph="refresh" :size="16"/> {{ t('Fetch models') }}</button>
      </div>
      <select v-if="models.length" :aria-label="t('Model')" v-model="model" @change="saved=false"><option value="" disabled>{{ t('Select model') }}</option><option v-for="m in models" :key="m.id" :value="m.id">{{ m.id }}</option></select>
      <div class="form-footer">
        <p role="status" class="status">{{ busy?t('Loading…'):error }}</p>
        <div class="footer-actions">
          <button type="button" class="secondary" @click="request('clear')"><FinanceIcon glyph="trash" :size="16"/> {{ t('Clear settings') }}</button>
          <button type="button" class="primary" :disabled="!ready||!model" @click="request('save')"><FinanceIcon glyph="check" :size="16"/> {{ saved?t('Saved'):t('Save') }}</button>
        </div>
      </div>
    </fieldset>
    <button v-if="!busy&&!csrf" class="secondary" @click="request('load')"><FinanceIcon glyph="refresh" :size="16"/>{{ t('Retry') }}</button>
  </section>
</template>
<style scoped>
fieldset{padding:0;border:0;margin:0;min-width:0}
button{display:inline-flex;align-items:center;justify-content:center;gap:8px}
.form-grid select{margin-top:0}
</style>
