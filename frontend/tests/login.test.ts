import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { enhanceLogin } from '../src/login/enhance'

function bladeForm(error = '') {
  document.body.innerHTML = `
  <main aria-labelledby="sign-in-title">
    <h1 id="sign-in-title">Sign in</h1>
    <div id="lifeos-login">
    <div role="alert"></div>
    <form method="post" action="/login.php">
      <input type="hidden" name="_token" value="laravel-session-token">
      <input type="hidden" name="redirect" value="/?shell=spa&amp;test=ok#/todo">
      <label for="username">Username</label><input id="username" name="username" autocomplete="username" required autofocus>
      <label for="password">Password</label><input id="password" name="password" autocomplete="current-password" type="password" required>
      <button type="submit">Sign in</button>
    </form>
    </div>
  </main>`
  const page = document.querySelector<HTMLElement>('#lifeos-login')!
  page.querySelector('[role="alert"]')!.textContent = error
  return page
}

let dispose: (() => void) | undefined
afterEach(() => { dispose?.(); dispose = undefined; document.body.replaceChildren() })

describe('Vue progressive sign-in', () => {
  it('keeps Laravel CSRF, native semantics, validated redirect, safe error text, focus and autofill fields', () => {
    const fallback = bladeForm('Incorrect <b>username</b> or password.')
    fallback.querySelector<HTMLInputElement>('#username')!.focus()
    const app = enhanceLogin(fallback)!
    dispose = () => app.unmount()
    expect(document.querySelector<HTMLElement>('#lifeos-login')?.dataset.lifeosLogin).toBe('vue')
    expect(document.querySelector('main > h1')?.textContent).toBe('Sign in')
    const form = document.querySelector<HTMLFormElement>('main form')!
    expect(form.method).toBe('post')
    expect(form.getAttribute('action')).toBe('/login.php')
    expect(Object.fromEntries(new FormData(form))).toEqual({
      _token: 'laravel-session-token', redirect: '/?shell=spa&test=ok#/todo', username: '', password: '',
    })
    expect(document.querySelector('[role=alert]')?.textContent).toBe('Incorrect <b>username</b> or password.')
    expect(document.querySelector('[role=alert] b')).toBeNull()
    expect(form.querySelector('#username')).toBe(document.activeElement)
    expect(form.querySelector('#username')?.getAttribute('autocomplete')).toBe('username')
    expect(form.querySelector('#password')?.getAttribute('autocomplete')).toBe('current-password')
    expect(form.querySelector('#password')?.getAttribute('required')).not.toBeNull()
  })

  it('allows one native submission, stops duplicate submits and recovers on Back/Forward', async () => {
    const app = enhanceLogin(bladeForm())!
    dispose = () => app.unmount()
    const form = document.querySelector<HTMLFormElement>('main form')!
    const submit = () => form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
    expect(submit()).toBe(true)
    expect(submit()).toBe(false)
    await nextTick()
    expect(form.getAttribute('aria-busy')).toBe('true')
    expect(form.querySelector('button')?.disabled).toBe(true)
    window.dispatchEvent(new window.Event('pageshow'))
    await nextTick()
    expect(form.getAttribute('aria-busy')).toBeNull()
    expect(form.querySelector('button')?.disabled).toBe(false)
  })

  it('leaves the fallback in place when a user already started or the CSRF token is absent', () => {
    const fallback = bladeForm()
    fallback.querySelector<HTMLInputElement>('#username')!.value = 'already typed'
    expect(enhanceLogin(fallback)).toBeUndefined()
    expect(fallback.querySelector<HTMLInputElement>('#username')!.value).toBe('already typed')
    const noToken = bladeForm()
    noToken.querySelector('[name=_token]')!.remove()
    expect(enhanceLogin(noToken)).toBeUndefined()
    expect(noToken.isConnected).toBe(true)
  })
})
