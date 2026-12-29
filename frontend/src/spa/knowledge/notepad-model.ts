import { richPlainText } from './rich-format'
export const NOTEPAD = 'edi_notepad_v1'
export type Sort = 'manual' | 'title' | 'recent'
export type Format = 'markdown' | 'html' | 'rich'
export type Note = { id: string; title: string; body: string; format: Format; updatedAt: number }
export type NoteBook = { notes: Note[]; activeId: string; sort: Sort }
export type Translate = (key: string, values?: Record<string, unknown>) => string

export function newNote(title: string, body = ''): Note {
  const browser = globalThis as typeof globalThis & {lifeOsRecordUuid?(): string}
  return { id: browser.lifeOsRecordUuid?.() ?? crypto.randomUUID(), title, body, format: 'markdown', updatedAt: Date.now() }
}

export function parseJSON(raw: string | null): unknown {
  try { return raw ? JSON.parse(raw) : null } catch { return null }
}
const asRecord = (value:unknown):Record<string,unknown> => value && typeof value === 'object' ? value as Record<string,unknown> : {}
export const hasNotes = (value:unknown) => Array.isArray(asRecord(value).notes)
export function normalizeBook(raw:unknown, t: Translate, legacy?:unknown, preferred?:string): NoteBook {
  const data = asRecord(raw), files = asRecord(legacy)
  const seen = new Set<string>()
  const notes = (Array.isArray(data.notes) ? data.notes : []).flatMap(item => {
    const note = asRecord(item)
    if (typeof note.id !== 'string' || !note.id || seen.has(note.id)) return []
    seen.add(note.id)
    return [{
      id: note.id, title: typeof note.title === 'string' ? note.title : t('Untitled note'),
      body: typeof note.body === 'string' ? note.body : '',
      format: (note.format === 'html' ? 'html' : note.format === 'rich' ? 'rich' : 'markdown') as Format,
      updatedAt: Number.isFinite(Number(note.updatedAt)) && Number(note.updatedAt) > 0 ? Number(note.updatedAt) : Date.now(),
    }]
  })
  if (!notes.length) {
    const body = !Array.isArray(data.notes) ? ((typeof data.body === 'string' && data.body) ||
      (typeof files.notepad === 'string' ? files.notepad : '')) : ''
    notes.push(newNote(t('My note'), body))
  }
  const activeId = (notes.some(note => note.id === preferred) ? preferred
    : notes.find(note => note.id === data.activeId)?.id) ?? notes[0].id
  return {notes, activeId, sort: data.sort === 'title' || data.sort === 'recent' ? data.sort : 'manual'}
}

export function noteSnippet(note: Note, t: Translate) {
  const title = note.title.trim().toLowerCase()
  return (note.format==='rich'?richPlainText(note.body):note.body).split(/\r?\n/).map(line => line
    .replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)/, '')
    .replace(/[*_~`]/g, '').trim())
    .find(line => line && line.toLowerCase() !== title) || t('Empty note')
}

export function htmlDocument(text:string) {
  const policy = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src https: data:; font-src data:; form-action 'none'; base-uri 'none'"
  return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + policy + '"></head><body>' + text + '</body></html>'
}
