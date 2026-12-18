import { describe, expect, it } from 'vitest'
import { parseHash, routePath, target } from '../src/spa/targets'

describe('workspace SPA targets', () => {
  it('accepts old hashes and new aliases with the same serialized target', () => {
    expect(parseHash('#todo')).toEqual(parseHash('#/todo'))
    expect(routePath(parseHash('#/kanban?boardId=x%26y&cardId=z&source=overview')!))
      .toBe('/kanban?board=x%26y&card=z&source=overview')
  })
  it('keeps only explicit route identifiers and never accepts a URL as a route', () => {
    expect(target('https://example.com')).toBeNull()
    expect(parseHash('#dashboard-heading')).toBeNull()
    expect(target('finance',{occurrenceId:'a',dueDate:'today',next:'private',source:'unknown'}))
      .toEqual({page:'finance',params:{payment:'a'}})
    expect(parseHash('#/todo?taskId=%00&__proto__=x'))
      .toEqual({page:'todo',params:{}})
  })
})
