// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { moneyScope } from '../src/spa/money-scope'

it('keeps finance selectors, handlers and events local without evaluating inline code', () => {
  vi.stubGlobal('CSS', {escape: (value: string) => value})
  const view = document.createElement('section')
  document.body.innerHTML='<button id="outside">outside</button>'
  view.innerHTML='<button id="entry" data-finance-click="gotoPeriod(1)">entry</button><button id="ignored" data-finance-click="alert(window.password)">ignore</button><button id="sheet">sheet</button>'
  document.body.append(view)
  let active = true
  const scope = moneyScope(view,()=>active,{payment:'id:date'})
  const gotoPeriod=vi.fn(), importFromSheet=vi.fn(), outside=vi.fn()
  scope.register({gotoPeriod,importFromSheet})
  expect(scope.document.getElementById('outside')).toBeNull()
  expect(scope.location.search).toBe('?payment=id%3Adate')
  window.addEventListener('finance-open-payment',outside)
  scope.dispatchEvent(new CustomEvent('finance-open-payment'))
  expect(outside).not.toHaveBeenCalled()
  view.querySelector<HTMLElement>('#entry')!.click()
  expect(gotoPeriod).toHaveBeenCalledWith(1)
  view.querySelector<HTMLElement>('#ignored')!.click()
  const sheet = view.querySelector<HTMLElement>('#sheet')!
  sheet.setAttribute('data-finance-click',"importFromSheet('quote'); alert('not code')")
  sheet.click()
  expect(importFromSheet).toHaveBeenCalledWith("quote'); alert('not code")
  active = false
  view.querySelector<HTMLElement>('#entry')!.click()
  expect(gotoPeriod).toHaveBeenCalledTimes(1)
  scope.dispose()
  active=true
  view.querySelector<HTMLElement>('#entry')!.click()
  expect(gotoPeriod).toHaveBeenCalledTimes(1)
  window.removeEventListener('finance-open-payment',outside)
  vi.unstubAllGlobals()
})
