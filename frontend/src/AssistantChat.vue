<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ChatResponseError, type Chat, type Proposal, type Translate } from './chat-api'

import { useChatVoice } from './useChatVoice'

const props = defineProps<{ chat: Chat; t: Translate; page?: string }>()
const t = props.t
const voiceOptions = [{code:"fa-IR", name:"فارسی"},{code:"en-US", name:"English"},{code:"fr-FR", name:"Français"}]
const chips = [
  ['Add expense', 'I spent 250000 on groceries at the supermarket.'],
  ['Add income', 'Record 5000000 income from freelance work.'],
  ['Budget category', 'Create a Books budget category with a limit of 500000.'],
  ['Add a task', 'I need to remember to call Alex. Put it on my list.'],
  ['Show my tasks', 'Show my tasks'],
  ['Show my goals', 'Show my goals'],
  ['Update a goal', 'I am 30% through my Reading goal. Can you update it?'],
] as const
const dialog = ref<HTMLDialogElement>()
const launcher = ref<HTMLButtonElement>()
const closeButton = ref<HTMLButtonElement>()
const editor = ref<HTMLTextAreaElement>()
const centre = ref<HTMLElement>()
const proposalNode = ref<HTMLElement>()
const input = ref('')
const busy = ref(false)
const opened = ref(false)
const inNotes = ref(false)
const inEditor = ref(false)
const status = ref('')
const retry = shallowRef<(() => Promise<void>) | null>(null)
const proposal = shallowRef<Proposal | null>(null)
const messages = ref<{id: number; kind: 'user' | 'assistant'; text: string}[]>([])
const voice = useChatVoice(text => { void submit(text) }, message => show(t(message)), text => {
  const combined = [input.value.trim(), text].filter(Boolean).join(' ')
  if (combined.length > 2000) { show(t('Try a shorter voice message.')); return }
  input.value = combined
})
const { listening, speaking, dictating, voiceLanguage } = voice
const blocked = computed(() => listening.value || busy.value || !!proposal.value)
const voiceLabel = computed(() => t(listening.value ? 'Stop listening' : speaking.value ? 'Stop speaking' : 'Voice message'))
let nextId = 0
let previousFocus: HTMLElement | null = null
let previousOverflow = ''
let active = true

function positionDock() {
  const route = (props.page ?? location.hash.replace(/^#\/?/, '').split(/[?&]/)[0]).toLowerCase()
  inNotes.value = route === 'notes'
  inEditor.value = route === 'notepad'
}
watch(() => props.page, positionDock)
onMounted(() => {
  positionDock()
  window.addEventListener('hashchange', positionDock)
})
onBeforeUnmount(() => {
  active = false
  window.removeEventListener('hashchange', positionDock)
  if (opened.value) {
    dialog.value?.close()
    restoreFocus()
  }
})
function bottom() { if (opened.value && centre.value) centre.value.scrollTop = centre.value.scrollHeight }
function append(kind: 'user' | 'assistant', text: string) {
  messages.value = [...messages.value.slice(-19), {id: ++nextId, kind, text}]
  void nextTick(bottom)
}
function show(value = '', action: (() => Promise<void>) | null = null) {
  status.value = value
  retry.value = action
}
async function refocus() {
  await nextTick()
  if (!opened.value || !active) return
  if (proposal.value) proposalNode.value?.focus()
  else if (!window.matchMedia('(pointer:coarse)').matches) editor.value?.focus()
  else closeButton.value?.focus()
  bottom()
}
function restoreFocus() {
  if (!opened.value) return
  voice.stop()
  opened.value = false
  document.documentElement.style.overflow = previousOverflow
  if (previousFocus?.isConnected && previousFocus !== document.body) previousFocus.focus()
  else launcher.value?.focus()
}
async function open() {
  if (!dialog.value || opened.value) return
  previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  previousOverflow = document.documentElement.style.overflow
  dialog.value.showModal()
  opened.value = true
  document.documentElement.style.overflow = 'hidden'
  await nextTick()
  if (!opened.value) return
  if (window.matchMedia('(pointer:coarse)').matches || blocked.value) closeButton.value?.focus()
  else editor.value?.focus()
  bottom()
}
async function fill(prompt: string) {
  if (blocked.value) return
  input.value = t(prompt)
  await nextTick()
  editor.value?.focus()
  editor.value?.setSelectionRange(input.value.length, input.value.length)
}
function enter(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  void submit(input.value.trim())
}
async function submit(message: string, repeat = false): Promise<void> {
  if (blocked.value || !message) return
  busy.value = true
  input.value = ''
  if (!repeat) append('user', message)
  show(t('Sending…'))
  try {
    const result = await props.chat.message(message)
    if (!active) return
    append('assistant', result.reply)
    proposal.value = result.proposal
    if (opened.value) voice.readReply(result.proposal?.label ?? result.reply)
    show()
  } catch (error) {
    if (!active) return
    voice.stop()
    const response = error instanceof ChatResponseError ? error : null
    const canRetry = !response || response.status >= 500 || response.status === 429
    // Preserve the text for non-retriable errors; the user can edit it.
    if (!canRetry) input.value = message
    show(response?.message ?? t('Could not reach LifeOS. Try again.'), canRetry ? () => submit(message, true) : null)
  } finally {
    busy.value = false
    await refocus()
  }
}
async function decide(apply: boolean) {
  const item = proposal.value
  if (busy.value || !item) return
  voice.stop()
  busy.value = true
  show(t(apply ? 'Applying change…' : 'Cancelling…'))
  try {
    const reply = await props.chat.decide(apply, item)
    if (!active) return
    proposal.value = null
    show()
    append('assistant', reply)
  } catch (error) {
    if (!active) return
    // Never replay an apply after a lost response. The server may have
    // consumed the proposal and committed the change before the link failed.
    proposal.value = null
    show(error instanceof ChatResponseError && error.status < 500
      ? error.message
      : t(apply
        ? 'LifeOS could not verify the saved change. Check the workspace before trying again.'
        : 'No confirmation received. Check the workspace before retrying.'))
  } finally {
    busy.value = false
    await refocus()
  }
}
</script>

<template>
  <div class="ac-dock" :class="{'ac-notes': inNotes, 'ac-editor': inEditor}">
    <button ref="launcher" type="button" class="ac-launch" aria-haspopup="dialog"
      :aria-expanded="opened" aria-controls="workspace-assistant"
      :aria-label="t('Open LifeOS chat')" :title="t('Open LifeOS chat')" @click="open">
      <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.5-3A7.5 7.5 0 1 1 20 11.5Z"/><path d="M9 10h6m-6 3h4"/>
      </svg>
    </button>
  </div>
  <dialog ref="dialog" id="workspace-assistant" class="ac-dialog" :class="{'ac-engaged': messages.length}"
    aria-labelledby="ac-title" aria-describedby="ac-description" @close="restoreFocus">
    <header class="ac-header">
      <span class="ac-badge">
        <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.5-3A7.5 7.5 0 1 1 20 11.5Z"/><path d="M9 10h6m-6 3h4"/>
        </svg>
      </span>
      <div class="ac-header-text">
        <h2 id="ac-title">{{ t('LifeOS chat') }}</h2>
        <p id="ac-description">{{ t('Your workspace assistant') }}</p>
      </div>
      <button ref="closeButton" type="button" class="ac-icon-button"
        :aria-label="t('Close LifeOS chat')" :title="t('Close LifeOS chat')" @click="dialog?.close()">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
      </button>
    </header>
    <div ref="centre" class="ac-centre">
      <section v-if="!messages.length" class="ac-intro">
        <p class="ac-intro-copy">{{ t('Describe what you need. Your message goes to your AI provider. Changes require confirmation.') }}</p>
        <div class="ac-chips">
          <button v-for="[label, prompt] in chips" :key="label" type="button" class="ac-chip"
            :disabled="blocked" @click="fill(prompt)">{{ t(label) }}</button>
        </div>
      </section>
      <div class="ac-transcript" role="log" aria-live="polite" :aria-label="t('Conversation')">
        <article v-for="message in messages" :key="message.id" class="ac-message" :class="'ac-' + message.kind">
          <span class="ac-speaker">{{ message.kind === 'user' ? t('You') : 'LifeOS' }}</span>
          <p class="ac-bubble" dir="auto">{{ message.text }}</p>
        </article>
      </div>
      <section v-if="proposal" ref="proposalNode" class="ac-proposal" tabindex="-1">
        <strong>{{ t('Proposed change') }}</strong>
        <p dir="auto">{{ proposal.label }}</p>
        <div class="ac-proposal-actions">
          <button type="button" class="ac-confirm" :disabled="busy" @click="decide(true)">{{ t('Confirm change') }}</button>
          <button type="button" class="ac-cancel" :disabled="busy" @click="decide(false)">{{ t('Cancel') }}</button>
        </div>
      </section>
    </div>
    <footer class="ac-footer">
      <div class="ac-language">
        <label>{{ t('Voice language') }}
          <select v-model="voiceLanguage" :disabled="listening || speaking || busy" :aria-label="t('Voice language')">
            <option value="">{{ t('Automatic') }}</option><option v-for="option in voiceOptions" :key="option.code" :value="option.code">{{ option.name }}</option>
          </select>
        </label>
        <small>{{ t('Relevant workspace data may be sent to your configured AI provider. Secret notes and credentials are excluded.') }}</small>
      </div>
      <form class="ac-form" :aria-busy="busy" @submit.prevent="submit(input.trim())">
        <textarea ref="editor" v-model="input" class="ac-input" :disabled="blocked"
          :aria-label="t('Message LifeOS…')" :placeholder="t('Message LifeOS…')"
          dir="auto" rows="1" maxlength="2000" @keydown="enter"/>
        <button type="button" class="ac-icon-button ac-dictation" :aria-label="t(dictating ? 'Stop dictation' : 'Dictate text')"
          :title="t(dictating ? 'Stop dictation' : 'Dictate text')" :aria-pressed="dictating"
          :disabled="busy || !!proposal || speaking || (listening && !dictating)"
          @click="show(); voice.toggle('dictation')">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h.01M12 9h.01M17 9h.01M7 13h.01M12 13h.01M17 13h.01M8 16h8"/></svg>
        </button>
        <button type="button" class="ac-icon-button ac-voice" :aria-label="voiceLabel" :title="voiceLabel"
          :aria-pressed="(listening && !dictating) || speaking" :disabled="!speaking && (busy || !!proposal || !!input.trim() || dictating)"
          @click="show(); voice.toggle('message')">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
            <rect v-if="(listening && !dictating) || speaking" x="6" y="6" width="12" height="12" rx="3" fill="currentColor"/>
            <g v-else><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-3 0h6"/></g>
          </svg>
        </button>
        <button type="submit" class="ac-send" :disabled="blocked || !input.trim()"
          :aria-label="t('Send message')" :title="t('Send message')">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>
        </button>
      </form>
      <div class="ac-status-row">
        <p class="ac-status" role="status">{{ listening ? t('Listening…') : status }}</p>
        <button v-if="retry" type="button" class="ac-retry" :disabled="busy" @click="retry?.()">{{ t('Retry') }}</button>
      </div>
    </footer>
  </dialog>
</template>

<style scoped>
.ac-voice, .ac-dictation { background:var(--surface-2); color:var(--text); height:43px; }
.ac-voice[aria-pressed="true"], .ac-dictation[aria-pressed="true"] { background:var(--accent); color:var(--bg); }
.ac-voice:disabled, .ac-dictation:disabled { opacity:.45; }
.ac-language { display:flex; flex-wrap:wrap; gap:.3rem .6rem; align-items:center; font-size:.75rem; color:var(--text); margin:.4rem 0; }
.ac-language select { font:inherit; background:var(--surface-2); color:var(--text); border:1px solid var(--border); border-radius:4px; }
.ac-language small { flex:1 1 100%; opacity:.8; }
</style>
