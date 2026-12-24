import { describe, expect, it, vi } from 'vitest'
import { createChat, type BrowserStore, type Proposal } from '../src/chat-api'

const todo: Proposal = { id: 'todo-proposal', key: 'edi_todos_v1', label: 'Add task' }
const goal: Proposal = { id: 'goal-proposal', key: 'edi_goals_v1', label: 'Set goal' }
const revision = 'a'.repeat(64)
const updated = 'b'.repeat(64)
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json'}})

function setup() {
  const request = vi.fn<typeof fetch>()
  const publish = vi.fn()
  const sync = vi.fn(async () => {})
  let currentRevision = revision
  const store: BrowserStore = {
    csrfToken: vi.fn(async () => 'browser-token'),
    sync,
    async mutateItems(keys, operation) {
      expect(keys).toHaveLength(1)
      const patch = await operation({csrf: 'queued-token', revisions: {[keys[0]]: currentRevision}})
      publish(patch.updates)
    },
  }
  const refresh = vi.fn()
  return { request, publish, sync, store, refresh, setRevision(value: string) { currentRevision = value }, chat: createChat(store, x => x, request, refresh) }
}

describe('Vue chat browser contract', () => {
  it('only prepares a proposal for a message, with same-origin session and CSRF', async () => {
    const {chat, request, publish} = setup()
    request.mockResolvedValue(response({reply: 'Review', proposal: todo}))
    expect(await chat.message('Add task: Call Alex')).toEqual({reply: 'Review', proposal: todo})
    expect(request).toHaveBeenCalledOnce()
    const [url, opts] = request.mock.calls[0]
    expect(url).toBe('/assistant-chat.php/message')
    expect(opts).toMatchObject({
      method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      headers: {'X-CSRF-Token': 'browser-token'},
      body: JSON.stringify({message: 'Add task: Call Alex'}),
    })
    expect(publish).not.toHaveBeenCalled()
  })

  it('uses the queued revision and publishes the canonical Todo update', async () => {
    const {chat, request, publish, refresh} = setup()
    const changed = { ...todo, revision: updated, value: '{"tasks":[]}' }
    request.mockResolvedValue(response({reply: 'Saved', changed}))
    expect(await chat.decide(true, todo)).toBe('Saved')
    expect(request).toHaveBeenCalledOnce()
    expect(request.mock.calls[0]).toMatchObject([
      '/assistant-chat.php/apply',
      {headers: {'X-CSRF-Token': 'queued-token'}, body: JSON.stringify({id: todo.id, revision})},
    ])
    expect(publish).toHaveBeenCalledWith({[todo.key]: {key: todo.key, revision: updated, value: changed.value}})
    expect(refresh).not.toHaveBeenCalled()
  })

  it('reads the committed iframe revision before opening the queued mutation', async () => {
    const {chat, request, sync, setRevision} = setup()
    sync.mockImplementationOnce(async () => { setRevision(updated) })
    request.mockResolvedValue(response({reply: 'Saved', changed: {key: todo.key, revision, value: '{}'}}))
    await chat.decide(true, todo)
    expect(sync).toHaveBeenCalledOnce()
    expect(sync.mock.invocationCallOrder[0]).toBeLessThan(request.mock.invocationCallOrder[0])
    expect(request.mock.calls[0][1]?.body).toBe(JSON.stringify({id: todo.id, revision: updated}))
  })

  it('does not send an apply if the revision refresh throws', async () => {
    const {chat, request, sync} = setup()
    sync.mockRejectedValueOnce(new Error('Workspace unavailable'))
    await expect(chat.decide(true, todo)).rejects.toThrow('Workspace unavailable')
    expect(request).not.toHaveBeenCalled()
  })

  it('refreshes legacy Goals after the typed update has been accepted', async () => {
    const {chat, request, publish, refresh} = setup()
    request.mockResolvedValue(response({reply: 'Updated', changed: {key: goal.key, revision: updated, value: '{}'}}))
    await chat.decide(true, goal)
    expect(refresh).toHaveBeenCalledOnce()
    expect(refresh.mock.invocationCallOrder[0]).toBeGreaterThan(publish.mock.invocationCallOrder[0])
  })

  it('cancels without publishing a state update', async () => {
    const {chat, request, publish} = setup()
    request.mockResolvedValue(response({reply: 'Cancelled'}))
    expect(await chat.decide(false, todo)).toBe('Cancelled')
    expect(request.mock.calls[0]).toMatchObject([
      '/assistant-chat.php/cancel', {body: JSON.stringify({id: todo.id})},
    ])
    expect(publish).not.toHaveBeenCalled()
  })

  it('rejects unknown proposal keys and malformed changed revisions', async () => {
    const {chat, request, publish, sync} = setup()
    request.mockResolvedValueOnce(response({reply: 'review', proposal: {...todo, key: 'unexpected'}}))
    await expect(chat.message('test')).rejects.toThrow('could not be prepared')
    request.mockResolvedValueOnce(response({reply: 'Saved', changed: {key: todo.key, revision: 'no', value: '{}'}}))
    await expect(chat.decide(true, todo)).rejects.toThrow()
    expect(publish).not.toHaveBeenCalled()
    expect(sync).toHaveBeenCalledTimes(2)
  })

  it.each([401, 403, 409, 503])('surfaces %s without replaying and keeps the cache unchanged', async status => {
    const {chat, request, publish, sync} = setup()
    request.mockResolvedValue(response({error: 'Not applied'}, status))
    await expect(chat.decide(true, todo)).rejects.toMatchObject({status, message: 'Not applied'})
    expect(request).toHaveBeenCalledOnce()
    expect(publish).not.toHaveBeenCalled()
    expect(sync).toHaveBeenCalledTimes(status === 409 || status === 503 ? 2 : 1)
  })

  it('reconciles an ambiguous network error without sending a second apply', async () => {
    const {chat, request, publish, sync} = setup()
    request.mockRejectedValue(new TypeError('Response lost'))
    await expect(chat.decide(true, todo)).rejects.toThrow('Response lost')
    expect(sync).toHaveBeenCalledTimes(2)
    expect(request).toHaveBeenCalledOnce()
    expect(publish).not.toHaveBeenCalled()
  })
})

it('accepts finance proposals and publishes only the confirmed ledger revision', async () => {
  const {chat, request, publish} = setup()
  const item: Proposal = {id:'expense', key:'daramd_periods_v1', label:'Supermarket'}
  request.mockResolvedValueOnce(response({reply:'Review', proposal:item}))
  expect((await chat.message('Record supermarket purchase')).proposal).toEqual(item)
  expect(publish).not.toHaveBeenCalled()
  const changed = {key:item.key, revision:updated, value:'{"Current":{"expenses":[{"amount":250000}]}}'}
  request.mockResolvedValueOnce(response({reply:'Saved', changed}))
  await chat.decide(true, item)
  expect(publish).toHaveBeenCalledWith({[item.key]:changed})
})

it('confirms a habit check-in without treating it as an app state document', async () => {
  const {chat, request, publish} = setup()
  const item: Proposal = {id:'habit', key:'habit_completion', label:'Reading today'}
  request.mockResolvedValueOnce(response({reply:'Review', proposal:item}))
  expect((await chat.message('Mark reading done')).proposal).toEqual(item)
  const refresh = vi.fn()
  window.addEventListener('lifeos-habits-change', refresh, {once:true})
  request.mockResolvedValueOnce(response({reply:'Saved', habitChanged:true}))
  expect(await chat.decide(true, item)).toBe('Saved')
  expect(request.mock.calls[1][1]?.body).toBe(JSON.stringify({id:'habit',revision:null}))
  expect(publish).not.toHaveBeenCalled()
  expect(refresh).toHaveBeenCalledOnce()
})
