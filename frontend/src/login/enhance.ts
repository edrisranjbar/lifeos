import { createApp } from 'vue'
import LoginForm from './LoginForm.vue'

export function enhanceLogin(fallback: HTMLElement) {
  const form = fallback.querySelector('form')
  const csrf = form?.querySelector<HTMLInputElement>('input[name="_token"]')?.value
  const redirect = form?.querySelector<HTMLInputElement>('input[name="redirect"]')?.value
  const username = form?.querySelector<HTMLInputElement>('#username')
  const password = form?.querySelector<HTMLInputElement>('#password')
  if (!csrf || redirect === undefined || !username || !password || !fallback.isConnected) return
  // Leave an already-started or autofilled form intact if assets arrived late.
  if (username.value || password.value) return

  const focused = fallback.ownerDocument.activeElement
  const replacement = fallback.cloneNode(false) as HTMLElement
  const app = createApp(LoginForm, {
    csrf, redirect, error: fallback.querySelector('[role="alert"]')?.textContent ?? '',
  })
  // Never remove the working Laravel form before Vue has mounted successfully.
  app.mount(replacement)
  replacement.dataset.lifeosLogin = 'vue'
  fallback.replaceWith(replacement)
  if (focused === username || focused === password || focused === fallback.ownerDocument.body) {
    replacement.querySelector<HTMLElement>(focused === password ? '#password' : '#username')?.focus()
  }
  return app
}
