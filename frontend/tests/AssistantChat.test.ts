import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import AssistantChat from '../src/AssistantChat.vue'
import { ChatResponseError, type Chat, type Proposal } from '../src/chat-api'

let wrapper: VueWrapper
const proposal: Proposal = { id: '1', key: 'edi_todos_v1', label: '<b>تماس با علی</b>' }
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value() { this.open = true } },
    close: { configurable: true, value() { this.open = false; this.dispatchEvent(new Event('close')) } },
  })
})
afterEach(() => {
  wrapper?.unmount()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

function setup(chat: Chat, t = (text: string) => text) {
  wrapper = mount(AssistantChat, {props: { chat, t }, attachTo: document.body})
  return wrapper
}
async function send(w: VueWrapper, text = 'Add task: Call Alex') {
  await w.get('.ac-input').setValue(text)
  await w.get('form').trigger('submit')
  await flushPromises()
}

describe('assistant component', () => {
  it('puts focus back on the launcher and restores the original scroll lock', async () => {
    const w = setup({message: vi.fn(), decide: vi.fn()})
    document.documentElement.style.overflow = 'auto'
    const launcher = w.get<HTMLButtonElement>('.ac-launch')
    launcher.element.focus()
    await launcher.trigger('click')
    await flushPromises()
    expect(launcher.attributes('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(w.get('.ac-input').element)
    expect(document.documentElement.style.overflow).toBe('hidden')
    await w.get('.ac-icon-button').trigger('click')
    expect(launcher.attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(launcher.element)
    expect(document.documentElement.style.overflow).toBe('auto')
  })

  it('does not apply before confirmation, renders proposal text safely and locks double-submit', async () => {
    let finish!: (value: string) => void
    const decide = vi.fn(() => new Promise<string>(resolve => { finish = resolve }))
    const w = setup({message: vi.fn(async () => ({reply: 'Review', proposal})), decide})
    await send(w)
    expect(decide).not.toHaveBeenCalled()
    expect(w.get('.ac-proposal').text()).toContain(proposal.label)
    expect(w.find('.ac-proposal b').exists()).toBe(false)
    expect(w.get('.ac-input').attributes('disabled')).toBeDefined()
    await w.get('.ac-confirm').trigger('click')
    await w.get('.ac-confirm').trigger('click')
    expect(decide).toHaveBeenCalledExactlyOnceWith(true, proposal)
    finish('Task saved')
    await flushPromises()
    expect(w.find('.ac-confirm').exists()).toBe(false)
    expect(w.get('.ac-transcript').text()).toContain('Task saved')
  })

  it('cancels the proposal and exposes localized controls', async () => {
    const decide = vi.fn(async () => 'لغو شد')
    const w = setup({message: vi.fn(async () => ({reply: 'تأیید؟', proposal})), decide},
      text => text === 'Open LifeOS chat' ? 'باز کردن گفت‌وگو' : text)
    expect(w.get('.ac-launch').attributes('aria-label')).toBe('باز کردن گفت‌وگو')
    await send(w,'ثبت تسک: تماس با علی')
    expect(w.get('.ac-input').attributes('dir')).toBe('auto')
    await w.get('.ac-cancel').trigger('click')
    await flushPromises()
    expect(decide).toHaveBeenCalledExactlyOnceWith(false, proposal)
    expect(w.get('.ac-transcript').text()).toContain('لغو شد')
  })

  it.each([new Error('lost response'), new ChatResponseError('Already changed',409)])(
    'does not offer mutation retry after %s', async error => {
      const decide = vi.fn(async () => { throw error })
      const w = setup({message: vi.fn(async () => ({reply: 'Review', proposal})), decide})
      await send(w)
      await w.get('.ac-confirm').trigger('click')
      await flushPromises()
      expect(w.find('.ac-retry').exists()).toBe(false)
      expect(w.find('.ac-confirm').exists()).toBe(false)
      expect(w.get('.ac-status').text()).toMatch(/Check the workspace|Already changed/)
      expect(decide).toHaveBeenCalledOnce()
    },
  )

  it('does not submit IME composition or Shift+Enter', async () => {
    const message = vi.fn(async () => ({reply: 'Ok', proposal: null}))
    const w = setup({message, decide: vi.fn()})
    const input = w.get('.ac-input')
    await input.setValue('کارهای من')
    await input.trigger('keydown', {key: 'Enter', isComposing:true})
    await input.trigger('keydown', {key: 'Enter', shiftKey:true})
    expect(message).not.toHaveBeenCalled()
    await input.trigger('keydown', {key: 'Enter'})
    await flushPromises()
    expect(message).toHaveBeenCalledExactlyOnceWith('کارهای من')
  })
})
