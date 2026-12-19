import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import FinanceCategoryPicker from '../src/spa/FinanceCategoryPicker.vue'

it.each([['fru', 'Fruit'], ['كتاب', 'کتاب']])('selects %s by keyboard without mutating budget data', async (query, expected) => {
  const cards = ['Fruit','Rent','کتاب'].map(name => ({
    name, icon:'cart', remaining:125, unlimited:false, over:false,
    category:{id:name, label:name, target:200},
  }))
  const before = structuredClone(cards)
  const picker = mount(FinanceCategoryPicker, {
    attachTo:document.body, props:{cards, currency:'Toman', id:'expense', modelValue:'Rent'},
  })
  try {
    const trigger = picker.get('#expense-trigger')
    await trigger.trigger('click')
    const search = picker.get('[role="combobox"]')
    await search.setValue(query)
    expect(picker.findAll('[role="option"]')).toHaveLength(1)
    await search.trigger('keydown', {key:'Enter'})
    expect(picker.emitted('update:modelValue')).toEqual([[expected]])
    expect(document.activeElement).toBe(trigger.element)
    await trigger.trigger('click')
    await search.trigger('keydown', {key:'Escape'})
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(picker.emitted('update:modelValue')).toHaveLength(1)
    expect(cards).toEqual(before)
  } finally {
    picker.unmount()
  }
})
