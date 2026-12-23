type ChatKey = 'edi_todos_v1' | 'edi_goals_v1' | 'daramd_periods_v1' | 'edi_notes_v1' | 'edi_notepad_v1'
export type Proposal = { id: string; key: ChatKey | 'habit_completion'; label: string }
type Change = { key: ChatKey; value: string; revision: string }
type Mutation = {
  csrf: string
  revisions: Partial<Record<ChatKey, string | null>>
}
export interface BrowserStore {
  flush?(): Promise<unknown>
  csrfToken(): Promise<string>
  mutateItems(keys: ChatKey[], operation: (mutation: Mutation) => Promise<{
    updates: Partial<Record<ChatKey, Change>>
  }>): Promise<unknown>
  sync(): Promise<unknown>
}
export type Translate = (message: string) => string
export interface Chat {
  message(text: string): Promise<{ reply: string; proposal: Proposal | null }>
  decide(apply: boolean, proposal: Proposal): Promise<string>
}
export class ChatResponseError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}
function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null
}
function proposalFrom(value: unknown): Proposal | null {
  const item = object(value)
  if (!item || typeof item.id !== 'string' || typeof item.label !== 'string' ||
      (item.key !== 'edi_todos_v1' && item.key !== 'edi_goals_v1' && item.key !== 'daramd_periods_v1' && item.key !== 'edi_notes_v1' && item.key !== 'edi_notepad_v1' && item.key !== 'habit_completion')) return null
  return { id: item.id, label: item.label, key: item.key }
}

export function createChat(
  store: BrowserStore, t: Translate, request: typeof fetch,
  refreshGoals: () => void,
): Chat {
  const unreachable = () => t('Could not reach LifeOS. Try again.')
  async function post(
    action: 'message' | 'apply' | 'cancel', body: Record<string, unknown>, csrf?: string,
  ): Promise<{ reply: string; changed?: unknown; proposal?: unknown; habitChanged?: unknown }> {
    const token = csrf ?? await store.csrfToken()
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), action==='message'?315000:15000)
    try {
      const response = await request('/assistant-chat.php/' + action, {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': token },
        body: JSON.stringify(body), signal: controller.signal,
      })
      const data = object(await response.json().catch(() => null))
      if (!response.ok) {
        throw new ChatResponseError(typeof data?.error === 'string' ? data.error : unreachable(), response.status)
      }
      if (!data || typeof data.reply !== 'string') throw new Error(unreachable())
      return { reply: data.reply, changed: data.changed, proposal: data.proposal, habitChanged: data.habitChanged }
    } finally { clearTimeout(timeout) }
  }
  return {
    async message(text) {
      await store.flush?.()
      const data = await post('message', { message: text })
      const proposal = proposalFrom(data.proposal)
      if (data.proposal != null && !proposal) throw new Error(t('This change could not be prepared. Send the request again.'))
      return { reply: data.reply, proposal }
    },
    async decide(apply, proposal) {
      if (!apply) return (await post('cancel', { id: proposal.id })).reply

      if (proposal.key === 'habit_completion') {
        const result = await post('apply', {id:proposal.id, revision:null})
        if (result.habitChanged !== true) throw new Error(unreachable())
        window.dispatchEvent(new Event('lifeos-habits-change'))
        return result.reply
      }
      const key = proposal.key
      let confirmedReply: string | undefined
      let applyRequested = false
      try {
        // A Todo/Goals iframe may have saved since this shell read its copy.
        // Pull the committed revision *before* entering the mutation queue:
        // sync protects pending/conflicted local edits, and inside the queue
        // it would skip this very document. The server still checks the
        // original revision captured on the proposal, so a change made after
        // the proposal was prepared cannot be silently rebased or overwritten.
        await store.sync()
        await store.mutateItems([key], async ({csrf, revisions}) => {
          applyRequested = true
          const result = await post('apply', { id: proposal.id, revision: revisions[key] ?? null }, csrf)
          const changed = object(result.changed)
          if (changed?.key !== key || typeof changed.value !== 'string' ||
              typeof changed.revision !== 'string' || !/^[a-f0-9]{64}$/.test(changed.revision)) {
            throw new Error(unreachable())
          }
          confirmedReply = result.reply
          return { updates: {[key]: {key, value: changed.value, revision: changed.revision}} }
        })
      } catch (error) {
        // Keep the existing appStorage queue and conflict protection. If the
        // reply was lost, sync before the user considers submitting again.
        if (applyRequested && (!(error instanceof ChatResponseError) || ![401, 403, 422].includes(error.status))) {
          void Promise.resolve().then(() => store.sync()).catch(() => {})
        }
        throw error
      }
      if (confirmedReply === undefined) throw new Error(unreachable())
      if (proposal.key === 'edi_goals_v1') refreshGoals()
      return confirmedReply
    },
  }
}
