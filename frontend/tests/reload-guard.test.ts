// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { hasReloadDraft, safeToReload } from '../src/spa/reload-guard'

it('protects the value of an unsubmitted task even when its route is parked', async () => {
  const panel = document.createElement('div')
  panel.innerHTML = '<section hidden class="lifeos-spa-todo"><input id="quickTitle"></section>'
  const field = panel.querySelector('input')!
  field.value = 'unsubmitted local edit'
  const flush = vi.fn(async () => {})
  expect(await safeToReload(panel, flush)).toBe(false)
  expect(flush).not.toHaveBeenCalled()
  expect(field.value).toBe('unsubmitted local edit')
  field.value = ''
  expect(await safeToReload(panel, flush)).toBe(true)
  expect(flush).toHaveBeenCalledOnce()
})

it('rejects a reload if an edit begins while a write is settling or when saving fails', async () => {
  const panel = document.createElement('div')
  const form = document.createElement('section')
  panel.append(form)
  const flush = async () => { form.setAttribute('data-lifeos-draft','') }
  expect(await safeToReload(panel, flush)).toBe(false)
  expect(hasReloadDraft(panel)).toBe(true)
  form.removeAttribute('data-lifeos-draft')
  expect(await safeToReload(panel, async () => { throw Error('rejected') })).toBe(false)
})
