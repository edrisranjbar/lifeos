import type { Translate } from './notepad-model'
export type Translator = Translate
export type Point = { x:number; y:number }
export type Position = Point & { w:number; h:number; z:number }
export type NoteImage = Position & { id:string; src:string; updated:number }
export type Stroke = { color:string; width:number; p:number[] }
export type MindNode = Point & {id:string; parent:string|null; text:string; color:string; w:number}
export type Mind = { nodes:MindNode[]; manual:boolean }
export type Viewport = Point & { scale:number }
export type Mode = 'board'|'draw'|'map'
export type Sticky = Position & {id:string; title:string; body:string; color:string; fontFace: keyof typeof FONTS; fontSize:number; secret:boolean; updated:number}
export type Link = {a:string; b:string}
export type Board = {notes:Sticky[]; connections:Link[]; images:NoteImage[]; strokes:Stroke[]; mind:Mind}
export const COLORS = ['yellow','pink','blue','green','lavender','peach']
export const FONTS = {sans:'Inter, system-ui, sans-serif',serif:'Georgia, "Times New Roman", serif',mono:'"JetBrains Mono", ui-monospace, monospace'}
export const MIND_COLORS = {amber:'#e8a33d',blue:'#4c8dff',red:'#e5484d',green:'#3fa265',purple:'#8b5cf6'}
export const NOTE_WIDTH = 220, NOTE_HEIGHT = 200, MIND_HEIGHT = 30, MAX_DOC_CHARS = 1400000
export const NOTES_KEY = 'edi_notes_v1'
export const snap = (n:number) => Math.round(n/32)*32
export function uniqueId() {
  // Record IDs are not authentication tokens. The established fallback handles HTTP.
  const browser = globalThis as typeof globalThis & {lifeOsRecordUuid?(): string}
  return browser.lifeOsRecordUuid?.() ?? crypto.randomUUID()
}
const obj = (v:unknown) => v && typeof v === 'object' ? v as Record<string,unknown> : {}
const arr = (v:unknown) => Array.isArray(v) ? v as unknown[] : []
const text = (v:unknown,fallback='') => typeof v === 'string' ? v : fallback
const num = (v:unknown,fallback:number) => typeof v === 'number' && Number.isFinite(v) ? v : fallback
const clamp = (n:number,min:number,max:number) => Math.min(max,Math.max(min,n))
const placement = (record:Record<string,unknown>, w:number,h:number):Position => ({
  x:num(record.x,80),y:num(record.y,80),w:num(record.w,w),h:num(record.h,h),z:num(record.z,1),
})
export function parseBoard(raw:string|null, ink = '#f2efe6') {
  let data:Record<string,unknown>
  try { data = obj(JSON.parse(raw ?? 'null')) } catch { return null }
  if (!Array.isArray(data.notes)) return null
  const ids = new Set<string>()
  const notes = arr(data.notes).flatMap((candidate):Sticky[] => {
    const n = obj(candidate),id = text(n.id)
    if (!id || ids.has(id)) return []
    ids.add(id)
    return [{...placement(n,NOTE_WIDTH,NOTE_HEIGHT),id,title:text(n.title),body:text(n.body),
      color:COLORS.includes(text(n.color)) ? text(n.color) : COLORS[0],
      fontFace:Object.hasOwn(FONTS,text(n.fontFace)) ? n.fontFace as Sticky['fontFace'] : 'sans',
      fontSize:Number.isInteger(n.fontSize) ? clamp(n.fontSize as number,11,28) : 14,
      secret:n.secret===true,updated:num(n.updated,Date.now())}]
  })
  const seenLinks = new Set<string>()
  const connections = arr(data.connections).flatMap((candidate):Link[] => {
    const l = obj(candidate), a = text(l.a), b = text(l.b)
    const key = JSON.stringify([a,b].sort())
    if (!ids.has(a) || !ids.has(b) || a===b || seenLinks.has(key)) return []
    seenLinks.add(key)
    return [{a,b}]
  })
  const imageIds = new Set<string>()
  const images = arr(data.images).flatMap((candidate):NoteImage[] => {
    const i = obj(candidate),id=text(i.id),src=text(i.src)
    if (!id || imageIds.has(id) || !src.startsWith('data:image/')) return []
    imageIds.add(id)
    const position = placement(i,320,240)
    return [{...position,id,src,w:clamp(position.w,80,4000),h:clamp(position.h,60,4000),updated:num(i.updated,Date.now())}]
  })
  const strokes = arr(data.strokes).flatMap((candidate):Stroke[] => {
    const s = obj(candidate), p = arr(s.p)
    if (p.length<2 || p.some(n => typeof n !== 'number' || !Number.isFinite(n))) return []
    const color = /^#[0-9a-f]{6}$/i.test(text(s.color)) ? text(s.color) : ink
    return [{color,width:clamp(num(s.width,4),1,24),p:(p as number[]).slice(0,p.length-p.length%2).map(n=>Math.round(n*10)/10)}]
  })
  const m = obj(data.mind), mindIds = new Set<string>()
  const nodes = arr(m.nodes).flatMap((candidate):MindNode[] => {
    const n = obj(candidate), id = text(n.id)
    if (!id || mindIds.has(id)) return []
    mindIds.add(id)
    const label = text(n.text).replace(/\s+/g,' ').trim().slice(0,300)
    return [{id,parent:text(n.parent)||null,text:label,color:Object.hasOwn(MIND_COLORS,text(n.color)) ? text(n.color):'amber',
      x:num(n.x,100),y:num(n.y,100),w:clamp(num(n.w,label.length*8+26),48,400)}]
  })
  const index = new Map(nodes.map(n => [n.id,n]))
  for (const node of nodes) {
    if (node.parent && !index.has(node.parent)) node.parent = null
    const seen = new Set([node.id])
    for (let parent = node.parent; parent; parent = index.get(parent)?.parent ?? null) {
      if (seen.has(parent)) { node.parent = null; break }
      seen.add(parent)
    }
  }
  return {notes, connections, images, strokes, mind:{nodes,manual:m.manual===true}} satisfies Board
}
export const emptyBoard = ():Board => ({notes:[],connections:[],images:[],strokes:[],mind:{nodes:[],manual:false}})
export function newSticky(title:string,body:string, position:Point, z:number, index:number):Sticky {
  return {id:uniqueId(),title,body,...position,w:NOTE_WIDTH,h:NOTE_HEIGHT,z,updated:Date.now(),
    color:COLORS[index%COLORS.length],fontFace:'sans',fontSize:14,secret:false}
}
export function linkPath(a:Sticky,b:Sticky) {
  const ax = a.x+a.w/2, ay = a.y+a.h/2, bx = b.x+b.w/2, by = b.y+b.h/2
  if (Math.abs(bx-ax) >= Math.abs(by-ay)) {
    const s = bx>=ax ? 1 : -1, x1=ax+s*a.w/2, x2=bx-s*b.w/2
    return `M ${x1} ${ay} C ${x1+s*56} ${ay}, ${x2-s*56} ${by}, ${x2} ${by}`
  }
  const s = by>=ay ? 1 : -1,y1=ay+s*a.h/2,y2=by-s*b.h/2
  return `M ${ax} ${y1} C ${ax} ${y1+s*56}, ${bx} ${y2-s*56}, ${bx} ${y2}`
}
