<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ChatResponseError, type Chat, type Proposal, type Translate } from './chat-api'

const props = defineProps<{ chat: Chat; t: Translate; page?: string }>()
const t = props.t
const chips = [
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
const blocked = computed(() => busy.value || !!proposal.value)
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
    show()
  } catch (error) {
    if (!active) return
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
        <p id="ac-description">{{ t('Tasks, goals and quick updates') }}</p>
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
      <form class="ac-form" :aria-busy="busy" @submit.prevent="submit(input.trim())">
        <textarea ref="editor" v-model="input" class="ac-input" :disabled="blocked"
          :aria-label="t('Message LifeOS…')" :placeholder="t('Message LifeOS…')"
          dir="auto" rows="1" maxlength="500" @keydown="enter"/>
        <button type="submit" class="ac-send" :disabled="blocked || !input.trim()"
          :aria-label="t('Send message')" :title="t('Send message')">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>
        </button>
      </form>
      <div class="ac-status-row">
        <p class="ac-status" role="status">{{ status }}</p>
        <button v-if="retry" type="button" class="ac-retry" :disabled="busy" @click="retry?.()">{{ t('Retry') }}</button>
      </div>
    </footer>
  </dialog>
</template>
