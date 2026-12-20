export const FOCUS_KEY = 'edi_focus_v1'
export const FOCUS_MODES = ['focus','short','long'] as const
export type FocusMode = typeof FOCUS_MODES[number]
export type Lengths = Record<FocusMode,number>
export const defaultLengths: Lengths = {focus:25,short:5,long:15}
export const maximumLengths: Lengths = {focus:180,short:60,long:90}
export type AudioSettings = {tracks:string[];volume:number}
export const TRACKS = [
  ['comfortable-mystery','Comfortable Mystery'],['inspired','Inspired'],['dreamy-flashback','Dreamy Flashback'],
  ['water-lily','Water Lily'],['winter-reflections','Winter Reflections'],['carefree','Carefree'],
  ['friendly-day','Friendly Day'],['thinking-music','Thinking Music'],['luminous-rain','Luminous Rain'],
  ['touching-story','Touching Story'],
] as const
export const playlistIds: ReadonlySet<string> = new Set(TRACKS.map(([id])=>id))
type Entry = {day:string;minutes:number}
export type FocusState = {history:Entry[];lengths:Lengths;mode:FocusMode;remaining:number;deadline:number|null;round:number;soundtrack?:AudioSettings}
const object=(value:unknown)=>value&&typeof value==='object'?value as Record<string,unknown>:{}
const safeNumber=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)
export function normalizeSoundtrack(value:unknown):AudioSettings {
  const saved=object(value)
  return {tracks:Array.isArray(saved.tracks)?[...new Set(saved.tracks.filter((id):id is string=>typeof id==='string'&&playlistIds.has(id)))]:[TRACKS[0][0]],volume:safeNumber(saved.volume)?Math.max(0,Math.min(1,saved.volume as number)):.5}
}
export function normalizeFocus(raw:string|null):FocusState {
  let saved:Record<string,unknown>={}
  try { saved=object(JSON.parse(raw??'null')) } catch { /* Older or damaged records are optional. */ }
  const lengths=object(saved.lengths)
  const duration=(mode:FocusMode)=>{
    const n=lengths[mode]
    return typeof n==='number'&&Number.isInteger(n)&&n>=1&&n<=maximumLengths[mode]?n:defaultLengths[mode]
  }
  const normalized={focus:duration('focus'),short:duration('short'),long:duration('long')}
  const mode=FOCUS_MODES.includes(saved.mode as FocusMode)?saved.mode as FocusMode:'focus'
  const history=Array.isArray(saved.history)?saved.history.flatMap((entry):Entry[]=>{
    const {day,minutes}=object(entry)
    return typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&typeof minutes==='number'&&Number.isFinite(minutes)&&minutes>=0?[{day,minutes}]:[]
  }):[]
  return {history,lengths:normalized,mode,
    remaining:safeNumber(saved.remaining)?Math.max(0,Math.round(saved.remaining as number)):normalized[mode]*60,
    deadline:safeNumber(saved.deadline)&&(saved.deadline as number)>0?saved.deadline as number:null,
    round:Number.isSafeInteger(saved.round)&&(saved.round as number)>=0?saved.round as number:0,
    ...(saved.soundtrack!==undefined?{soundtrack:normalizeSoundtrack(saved.soundtrack)}:{}),
  }
}
export function remainingSeconds(state:FocusState,now:number){
  return state.deadline===null?state.remaining:Math.max(0,Math.ceil((state.deadline-now)/1000))
}
export function resetInterval(state:FocusState,mode=state.mode):FocusState {
  return {...state,mode,deadline:null,remaining:state.lengths[mode]*60}
}
export function completeInterval(state:FocusState,now:number,day:(time:number)=>string) {
  if(state.deadline===null||remainingSeconds(state,now)!==0)return null
  const focus=state.mode==='focus', round=state.round+(focus?1:0)
  const mode:FocusMode = focus ? (round%4===0?'long':'short') : 'focus'
  return resetInterval({...state,round,history:focus?[...state.history,{day:day(state.deadline),minutes:state.lengths.focus}]:state.history},mode)
}
