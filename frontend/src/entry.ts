import { createApp } from 'vue'
import AssistantChat from './AssistantChat.vue'
import { createChat, type BrowserStore, type Translate } from './chat-api'

declare global {
  interface Window {
    appStorage?: BrowserStore
    lifeOsI18n?: { t: Translate }
  }
}

export function mountVueChat(host: HTMLElement): () => void {
  const { appStorage, lifeOsI18n } = window
  if (!appStorage || !lifeOsI18n) throw new Error('LifeOS chat platform is unavailable')

  const t = lifeOsI18n.t
  const chat = createChat(appStorage, t, window.fetch.bind(window), () => {
    document.querySelector<HTMLIFrameElement>('iframe#goals')?.contentWindow
      ?.postMessage({ type: 'goals-refresh' }, location.origin)
  })
  const app = createApp(AssistantChat, { chat, t })
  // Vue logs some initial mount errors instead of throwing; propagate them so
  // the legacy loader can remove this root and start the existing chat.
  app.config.errorHandler = (error) => { throw error }
  app.mount(host)
  return () => app.unmount()
}
