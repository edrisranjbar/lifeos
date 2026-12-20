<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'

interface SpeechResult { isFinal: boolean; [index: number]: { transcript: string } }
interface SpeechRecognizer {
  lang: string; continuous: boolean; interimResults: boolean
  onresult: ((event: { resultIndex: number; results: ArrayLike<SpeechResult> }) => void) | null
  onend: (() => void) | null; onerror: (() => void) | null
  start(): void; abort(): void
}
const props = defineProps<{active: boolean; labelClass?: string}>()
const emit = defineEmits<{ dictated: [text: string] }>()
const browser = window as Window & { SpeechRecognition?: new() => SpeechRecognizer; webkitSpeechRecognition?: new() => SpeechRecognizer }
const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
const t = (key:string) => window.lifeOsI18n?.t(key) ?? key
const recording = ref(false)
let current: SpeechRecognizer | undefined
function stop() {
  const session = current
  current = undefined
  recording.value = false
  try { session?.abort() } catch { /* Already stopped. */ }
}
function toggle() {
  if (recording.value) { stop(); return }
  if (!props.active || !Recognition) return
  const session = new Recognition()
  current = session
  session.lang = document.documentElement.lang || navigator.language || 'en-US'
  session.continuous = true
  session.interimResults = false
  session.onresult = event => {
    if (current !== session || !props.active) return
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i]
      if (result.isFinal && result[0].transcript.trim()) emit('dictated', result[0].transcript.trim())
    }
  }
  session.onend = session.onerror = () => { if (current === session) { current = undefined; recording.value = false } }
  try { session.start(); recording.value = true } catch { stop() }
}
watch(() => props.active, active => { if (!active) stop() })
onBeforeUnmount(stop)
</script>

<template>
  <button type="button" :class="['voice-input', labelClass, {recording}]" :disabled="!Recognition"
    :aria-pressed="recording" :aria-label="t(!Recognition ? 'Voice input is not supported in this browser' : recording ? 'Stop dictation' : 'Dictate text')"
    :title="t(!Recognition ? 'Voice input is not supported in this browser' : recording ? 'Stop dictation' : 'Dictate text')"
    @pointerdown.prevent @click="toggle">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z"/><path d="M19 11a7 7 0 0 1-14 0m7 7v3m-4 0h8"/></svg>
  </button>
</template>
