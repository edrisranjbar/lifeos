import {ref,shallowRef} from 'vue'
import '../../../../public_html/assets/record-uuid.js'
import {locateCard, normalizeKanban,type KanbanDocument,type CardTarget} from './model'

const kanbanKey='kanban_boards_v1', goalKey='edi_goals_v1'
interface Pin { raw: string|null; revision: string|null }
interface StateVersion { value: string; revision: string }
interface StateChange { updates: Record<string,StateVersion>; result?: {title?:string} }
interface Storage {
  getItem(key:string):string|null
  getRevision(key:string):string|null
  writeChecked(key:string,value:string,rev:string|null):Promise<string>
  mutateItem(key:string,change:(context:{csrf:string;revision:string|null})=>Promise<StateVersion>):Promise<string>
  mutateItems(key:string[],change:(context:{csrf:string;revisions:Record<string,string|null>})=>Promise<StateChange>):Promise<StateChange>
}
export const browser=window as unknown as Window & { appStorage:Storage; appStorageReady:Promise<unknown>; lifeOsRecordUuid?:()=>string;
  lifeOsDates?: { day():string; wallTime(day:string,time:string):number };
  lifeOsI18n?: { t(key:string,values?:Record<string,string|number>):string; locale():string; number(value:number):string }
}
export const newId=()=>browser.lifeOsRecordUuid?.()??crypto.randomUUID()
export const t=(key:string,values?:Record<string,string|number>)=>browser.lifeOsI18n?.t(key,values)??key.replace(/\{([^}]+)\}/g,(_,name)=>String(values?.[name]??'{'+name+'}'))
export const locale=()=>browser.lifeOsI18n?.locale()??'en-GB'
export const day=()=>browser.lifeOsDates?.day()??new Date().toLocaleDateString('en-CA')
const isConflict=(err:unknown)=>typeof err==='object'&&err!==null&&'stateConflict' in err&&err.stateConflict===true
const conflictError=()=>Object.assign(new Error(t('This document changed elsewhere. Copy your edits and reload.')),{stateConflict:true})
const writeError=()=>t('Unable to save board')
const copy=(doc:KanbanDocument)=>JSON.parse(JSON.stringify(doc)) as KanbanDocument
export type KanbanPin=Pin

export function useKanban() {
  const doc=shallowRef<KanbanDocument>({boards:[],activeBoardId:null,allProjects:false})
  const confirmed=shallowRef<Pin>({raw:null,revision:null})
  const loaded=ref(false), pending=ref(false)
  const error=ref('')
  const storage=()=>browser.appStorage
  function snapshot():Pin {return {raw:storage().getItem(kanbanKey),revision:storage().getRevision(kanbanKey)}}
  const same=(a:Pin,b:Pin)=>a.raw===b.raw && a.revision===b.revision
  function adopt(){
    if(!storage()||pending.value) return
    const saved=snapshot()
    if(loaded.value&&same(saved,confirmed.value)) return
    doc.value=normalizeKanban(saved.raw,newId,t('My Projects'))
    confirmed.value=saved
    loaded.value=true
  }
  function isCurrent(pin:Pin){return same(snapshot(),pin) && same(confirmed.value,pin)}
  async function edit(apply:(next:KanbanDocument)=>boolean,pin=confirmed.value) {
    if(pending.value||!loaded.value)return false
    if(!isCurrent(pin)){error.value=conflictError().message;adopt();return false}
    const next=copy(doc.value)
    if(!apply(next))return false
    const value=JSON.stringify(next)
    if(JSON.stringify(doc.value)===value)return true
    error.value=''
    pending.value=true
    try {
      const revision=await storage().writeChecked(kanbanKey,value,pin.revision)
      confirmed.value={raw:value,revision}
      doc.value=next
      return true
    } catch (reason) { error.value=isConflict(reason)?conflictError().message:writeError();return false }
    finally {pending.value=false;adopt()}
  }
  async function submit(data:object) {
    const response=await fetch('/kanban.php',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{'Content-Type':'application/json',Accept:'application/json','X-CSRF-Token':(data as { csrf:string }).csrf},
      body:JSON.stringify(Object.fromEntries(Object.entries(data).filter(([key])=>key!=='csrf'))),
    })
    let payload
    try{payload=await response.json()}catch{throw new Error(t('The server could not process the move. Please try again.'))}
    if(!response.ok) throw Object.assign(new Error(payload.error?.message||(typeof payload.error==='string'?payload.error:t('Unable to move the card. Please try again.'))),{stateConflict:payload.error?.code==='state_conflict'})
    return payload.data
  }
  async function transfer(target:CardTarget,pin:Pin,destination?:{board:string;column:string}) {
    if(pending.value||!loaded.value)return false
    if(!isCurrent(pin)){error.value=conflictError().message;adopt();return false}
    const item=locateCard(doc.value,target)
    if(!item){error.value=t('Card not found. Reload the board and try again.');return false}
    const {board,column,card}=item
    error.value='';pending.value=true
    try{
      if(destination){
        await storage().mutateItem(kanbanKey,({csrf,revision})=>{
          if(!isCurrent(pin)||revision!==pin.revision)throw conflictError()
          return submit({csrf,revision,source_board_id:board.id,source_column_id:column.id,card_id:card.id,destination_board_id:destination.board,destination_column_id:destination.column})
        })
        return t('Card moved to {value0}',{value0:doc.value.boards.find(b=>b.id===destination.board)?.name??t('Project')})
      }
      const result=await storage().mutateItems([kanbanKey,goalKey],({csrf,revisions})=>{
        if(!isCurrent(pin)||revisions[kanbanKey]!==pin.revision)throw conflictError()
        return submit({csrf,revisions,action:'to_goal',board_id:board.id,column_id:column.id,card_id:card.id})
      })
      return t('“{title}” is now a goal',{title:result.result?.title??card.title})
    }catch(reason){
      error.value=reason instanceof Error
        ? (['TimeoutError','AbortError','TypeError'].includes(reason.name)?t('The move could not be confirmed. Reload to check the card before trying again.'):reason.message)
        : t('Unable to move the card.')
      return false
    }finally{pending.value=false;adopt()}
  }
  return {doc,confirmed,loaded,pending,error,adopt,edit,transfer,same}
}
