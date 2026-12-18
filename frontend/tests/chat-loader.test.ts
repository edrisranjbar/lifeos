import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.resetModules()
  document.head.replaceChildren()
  document.body.replaceChildren()
})

describe('opt-in loader', () => {
  it('does not fetch Vue unless explicitly opted in', async () => {
    const { mountWorkspaceChat } = await import('../../public_html/assets/assistant-chat-pilot.mjs')
    const loadVue = vi.fn()
    const mountLegacy = vi.fn()
    expect(await mountWorkspaceChat({search: '?ui-chat=legacy', loadVue, mountLegacy})).toBe('legacy')
    expect(mountLegacy).toHaveBeenCalledOnce()
    expect(loadVue).not.toHaveBeenCalled()
  })

  it('mounts one Vue root with two simultaneous callers', async () => {
    const { mountWorkspaceChat } = await import('../../public_html/assets/assistant-chat-pilot.mjs')
    const mountVueChat = vi.fn()
    const mountLegacy = vi.fn()
    const opts = {search: '?ui-chat=vue', loadVue: async () => ({mountVueChat}), mountLegacy}
    expect(await Promise.all([mountWorkspaceChat(opts), mountWorkspaceChat(opts)])).toEqual(['vue','vue'])
    expect(mountVueChat).toHaveBeenCalledOnce()
    expect(mountLegacy).not.toHaveBeenCalled()
    expect(document.querySelectorAll('[data-lifeos-chat="vue"][data-i18n-skip]')).toHaveLength(1)
  })

  it.each(['missing bundle', 'failed Vue mount'])('uses only one legacy instance after %s', async reason => {
    const { mountWorkspaceChat } = await import('../../public_html/assets/assistant-chat-pilot.mjs')
    const mountLegacy = vi.fn()
    const loadVue = async () => {
      if (reason === 'missing bundle') throw new Error(reason)
      return {mountVueChat: (host: HTMLElement) => {host.textContent = 'partial'; throw new Error(reason)}}
    }
    expect(await mountWorkspaceChat({search: '?ui-chat=vue', loadVue, mountLegacy})).toBe('legacy')
    expect(mountLegacy).toHaveBeenCalledOnce()
    expect(document.querySelector('[data-lifeos-chat]')).toBeNull()
    expect(document.querySelector('link')).toBeNull()
  })
})
