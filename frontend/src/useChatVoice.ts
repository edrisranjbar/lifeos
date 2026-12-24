import { onBeforeUnmount, ref } from 'vue'

interface Recognizer {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: (event: {resultIndex?: number; results: ArrayLike<ArrayLike<{transcript:string}> & {isFinal?: boolean}>}) => void
  onerror: (event?: {error?: string}) => void
  onend: () => void
  start(): void
  stop?(): void
  abort(): void
}

export function useChatVoice(send: (message:string) => void, error: (message:string) => void, dictate: (message:string) => void = () => {}) {
  const browser = window as Window & {
    SpeechRecognition?: new() => Recognizer
    webkitSpeechRecognition?: new() => Recognizer
  }
  const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
  const listening = ref(false)
  const speaking = ref(false)
  const dictating = ref(false)
  const voiceLanguage = ref('')
  const language = () => voiceLanguage.value || (/^fa(?:-|$)/i.test(document.documentElement.lang) ? 'fa-IR' : document.documentElement.lang === 'fr' ? 'fr-FR' : document.documentElement.lang || navigator.language || 'en-US')
  let current: Recognizer | undefined
  let voiceTurn = false
  let speechGeneration = 0

  function clearSession() {
    const session = current
    current = undefined
    listening.value = false
    dictating.value = false
    return session
  }

  function stop() {
    voiceTurn = false
    const session = clearSession()
    try { session?.abort() } catch { /* Already stopped. */ }
    speechGeneration++
    if (speaking.value) window.speechSynthesis?.cancel()
    speaking.value = false
  }

  function toggle(mode: 'message' | 'dictation' = 'message') {
    if (speaking.value) return stop()
    if (listening.value) {
      // A deliberate stop keeps finalized dictation. Closing/unmounting aborts.
      if (dictating.value && current?.stop) {
        try { current.stop() } catch { stop() }
      } else stop()
      return
    }
    if (!Recognition) return error('Voice input is unavailable in this browser.')
    voiceTurn = false
    let session: Recognizer
    try { session = new Recognition() } catch { error('Check microphone access and try again.'); return }
    current = session
    listening.value = true
    dictating.value = mode === 'dictation'
    session.lang = language()
    session.continuous = mode === 'dictation'
    session.interimResults = false
    let received = false
    session.onend = () => {
      if (current !== session) return
      clearSession()
      if (!received) error('No speech detected. Try again.')
    }
    session.onerror = event => {
      if (current !== session) return
      clearSession()
      if (event?.error === 'aborted') return
      if (event?.error === 'no-speech') return error('No speech detected. Try again.')
      if (event?.error === 'network') return error('Voice recognition could not connect. Try again or type your message.')
      error('Check microphone access and try again.')
    }
    session.onresult = event => {
      if (current !== session) return
      const parts: string[] = []
      for (let i = event.resultIndex ?? 0; i < event.results.length; i++) {
        const result = event.results[i]
        if (result?.isFinal !== false && result?.[0]?.transcript.trim()) parts.push(result[0].transcript.trim())
      }
      const text = parts.join(' ')
      if (!text) return
      received = true
      if (mode === 'dictation') { dictate(text); return }
      stop()
      if (text.length > 2000) return error('Try a shorter voice message.')
      voiceTurn = true
      send(text)
    }
    try { session.start() } catch { session.onerror() }
  }

  function readReply(text:string) {
    if (!voiceTurn) return
    voiceTurn = false
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return
    const speech = new SpeechSynthesisUtterance(text)
    speech.lang = /[\u0600-\u06ff]/.test(text) ? 'fa-IR' : language()
    const generation = ++speechGeneration
    speaking.value = true
    speech.onend = speech.onerror = () => { if (speechGeneration === generation) speaking.value = false }
    try { window.speechSynthesis.speak(speech) } catch { speaking.value = false }
  }

  onBeforeUnmount(stop)
  return { listening, speaking, dictating, voiceLanguage, toggle, stop, readReply }
}
