import { onBeforeUnmount, ref } from 'vue'

interface Recognizer {
  lang: string
  onresult: (event: {results: ArrayLike<ArrayLike<{transcript:string}>>}) => void
  onerror: () => void
  onend: () => void
  start(): void
  abort(): void
}

export function useChatVoice(send: (message:string) => void, error: (message:string) => void) {
  const browser = window as Window & {
    SpeechRecognition?: new() => Recognizer
    webkitSpeechRecognition?: new() => Recognizer
  }
  const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
  const listening = ref(false)
  const speaking = ref(false)
  const language = () => document.documentElement.lang === 'fa' ? 'fa-IR' : document.documentElement.lang || navigator.language
  let current: Recognizer | undefined
  let voiceTurn = false

  function stop() {
    voiceTurn = false
    const session = current
    current = undefined
    listening.value = false
    session?.abort()
    if (speaking.value) window.speechSynthesis?.cancel()
    speaking.value = false
  }

  function toggle() {
    if (listening.value || speaking.value) return stop()
    if (!Recognition) return error('Voice input is unavailable in this browser.')
    const session = new Recognition()
    current = session
    listening.value = true
    session.lang = language()
    session.onend = () => {
      if (current !== session) return
      current = undefined
      listening.value = false
      error('No speech detected. Try again.')
    }
    session.onerror = () => {
      if (current !== session) return
      stop()
      error('Check microphone access and try again.')
    }
    session.onresult = event => {
      if (current !== session) return
      const text = event.results[0]?.[0]?.transcript.trim()
      stop()
      if (!text || text.length > 500) return error('Try a shorter voice message.')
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
    speech.lang = language()
    speaking.value = true
    speech.onend = speech.onerror = () => { speaking.value = false }
    window.speechSynthesis.speak(speech)
  }

  onBeforeUnmount(stop)
  return { listening, speaking, toggle, stop, readReply }
}
