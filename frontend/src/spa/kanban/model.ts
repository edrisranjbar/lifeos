export interface KanbanLabel { id: string; name: string; color: string }
export interface KanbanChecklistItem { id: string; text: string; done: boolean }
export interface KanbanChecklist { id: string; title: string; items: KanbanChecklistItem[] }
export interface KanbanComment { id: string; text: string; createdAt: number }
export interface KanbanCustomField { id: string; name: string; value: string }
export type KanbanField = KanbanCustomField
export interface KanbanCard {
  id: string; title: string; description?: string; priority?: string; labelIds?: string[];
  dueDate?: string; startDate?: string; dueTime?: string; reminder?: string; completed?: boolean;
  checklist?: KanbanChecklistItem[]; checklists?: KanbanChecklist[]; checklistTitle?: string;
  members?: string[]; comments?: KanbanComment[]; customFields?: KanbanCustomField[];
  attachmentUrl?: string; createdAt?: number; updatedAt?: number;
  reminderShown?: string; recurring?: string;
  [key: string]: unknown;
}
export interface KanbanColumn { id: string; name: string; cards: KanbanCard[]; [key: string]: unknown }
export interface KanbanBoard { id: string; name: string; description?: string; background?: string; columns: KanbanColumn[]; labelDefs: KanbanLabel[]; [key: string]: unknown }
export interface KanbanDocument { boards: KanbanBoard[]; activeBoardId: string|null; allProjects: boolean; [key: string]: unknown }
export interface CardTarget { boardId: string; columnId: string; cardId: string }
export type IdFactory = () => string

export const defaultColumns = ['Backlog','To Do','In Progress','To Review','Done']
export const keyForColumn = (name:string) => name.trim().toLowerCase()
export const cardKey = (target:Pick<CardTarget,'boardId'|'cardId'>) => JSON.stringify([target.boardId,target.cardId])
export const safeLabelColor = (value:unknown) => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value : '#2563eb'
export function labelTextColor(value:unknown) {
  const color = safeLabelColor(value).slice(1)
  const [r,g,b] = [0,2,4].map(i=>parseInt(color.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
  return .2126*r+.7152*g+.0722*b > .36 ? '#172033' : '#ffffff'
}
export function makeBoard(name:string, id:IdFactory):KanbanBoard {
  return {id:id(),name,createdAt:Date.now(),labelDefs:[],columns:defaultColumns.map(name=>({id:id(),name,cards:[]}))}
}
export function locateCard(doc:KanbanDocument, target:Pick<CardTarget,'boardId'|'cardId'>) {
  const board = doc.boards.find(b=>b.id===target.boardId)
  const column = board?.columns.find(c=>c.cards.some(card=>card.id===target.cardId))
  const card = column?.cards.find(card=>card.id===target.cardId)
  return board&&column&&card ? {board,column,card} : undefined
}
export function normalizeKanban(raw:string|null,id:IdFactory,firstBoard:string):KanbanDocument {
  const empty = ():KanbanDocument => {
    const board=makeBoard(firstBoard,id)
    return {boards:[board],activeBoardId:board.id,allProjects:false}
  }
  if(raw===null) return empty()
  try {
    const saved=JSON.parse(raw) as KanbanDocument
    if(!Array.isArray(saved?.boards)) return empty()
    const boards=saved.boards.filter(b=>b && typeof b.id==='string' && Array.isArray(b.columns))
    for (const board of boards) {
      board.name=String(board.name||firstBoard)
      board.labelDefs=Array.isArray(board.labelDefs)?board.labelDefs:[]
      if(board.columns.length===3 && board.columns.every(c=>c && Array.isArray(c.cards))) {
        // Preserve the migration performed by the framed board for old data.
        const names=board.columns.map(c=>keyForColumn(String(c.name||'')))
        if(names[0]==='to do' && names[1]==='in progress' && names[2]==='done') {
          board.columns.unshift({id:id(),name:'Backlog',cards:[]})
          board.columns.splice(3,0,{id:id(),name:'To Review',cards:[]})
        }
      }
      board.columns=board.columns.filter(c=>c && typeof c.id==='string' && Array.isArray(c.cards))
      for(const column of board.columns) {
        column.name=String(column.name||'Untitled')
        column.cards=column.cards.filter(card=>card && typeof card.id==='string')
        for(const card of column.cards) {
          card.title=String(card.title||'')
          if(!Array.isArray(card.labelIds)) {
            card.labelIds=String(card.labels||'').split(',').map(name=>name.trim()).filter(Boolean).map(name=>{
              const lower=name.toLowerCase()
              const found=board.labelDefs.find(item=>item.name.toLowerCase()===lower)
              if(found) return found.id
              const label={id:id(),name,color:lower.includes('urgent')||lower.includes('high')?'#dc2626':lower.includes('low')?'#16a34a':'#d97706'}
              board.labelDefs.push(label)
              return label.id
            })
            delete card.labels
          }
          card.checklist=Array.isArray(card.checklist)?card.checklist:[]
          card.dueDate=typeof card.dueDate==='string'?card.dueDate:''
        }
      }
    }
    return {...saved,boards,activeBoardId:boards.some(b=>b.id===saved.activeBoardId)?saved.activeBoardId:boards[0]?.id??null,allProjects:saved.allProjects===true}
  } catch { return empty() }
}
export function moveWithinBoard(doc:KanbanDocument,source:CardTarget,destination:string,before?:string):boolean {
  const current=locateCard(doc,source)
  const column=current?.board.columns.find(c=>c.id===destination)
  if(!current||!column||before===source.cardId) return false
  current.column.cards.splice(current.column.cards.findIndex(c=>c.id===source.cardId),1)
  const index=column.cards.findIndex(c=>c.id===before)
  if(index<0) column.cards.push(current.card)
  else column.cards.splice(index,0,current.card)
  return true
}
