/** @vitest-environment jsdom */
import {describe,expect,it,vi} from 'vitest'
import {locateCard,moveWithinBoard,normalizeKanban} from '../src/spa/kanban/model'
import {browser,useKanban} from '../src/spa/kanban/useKanban'

const source={boardId:'work',columnId:'todo',cardId:'a'}
const original=JSON.stringify({boards:[{id:'work',name:'Work',labelDefs:[],columns:[
  {id:'todo',name:'To Do',cards:[{id:'a',title:'Keep this',labels:'urgent, Blue',notes_extension:'saved'}]},
  {id:'doing',name:'In Progress',cards:[{id:'b',title:'Second'}]},
]}],activeBoardId:'work',allProjects:false})
const id=(()=>{let next=0;return ()=>`fixture-${++next}`})()

describe('Vue-owned Kanban document',()=>{
  it('keeps canonical IDs and unrecognized record metadata when normalizing historic labels',()=>{
    const board=normalizeKanban(original,id,'First')
    const card=locateCard(board,source)?.card
    expect(card).toMatchObject({id:'a',notes_extension:'saved'})
    expect(card?.labelIds).toHaveLength(2)
    expect(board.boards[0].labelDefs.map(label=>label.name)).toEqual(['urgent','Blue'])
    expect(board.boards[0].columns).toHaveLength(2)
  })
  it('inserts a dragged card at the intended row and treats a self-drop as no-op',()=>{
    const board=normalizeKanban(original,id,'First')
    expect(moveWithinBoard(board,source,'todo','a')).toBe(false)
    expect(moveWithinBoard(board,source,'doing','b')).toBe(true)
    expect(board.boards[0].columns[0].cards).toEqual([])
    expect(board.boards[0].columns[1].cards.map(item=>item.id)).toEqual(['a','b'])
  })
  it('checks the exact editor revision and retains canonical updates without rebasing stale edits',async()=>{
    let value=original, revision='old'
    const write=vi.fn(async(_key,valueIn:string,expected:string|null)=>{
      expect(expected).toBe(revision)
      value=valueIn;revision='new'
      return revision
    })
    Object.assign(browser,{appStorage:{getItem:()=>value,getRevision:()=>revision,writeChecked:write}})
    const state=useKanban();state.adopt()
    const old=state.confirmed.value
    expect(await state.edit(next=>{next.allProjects=true;return true})).toBe(true)
    expect(state.doc.value.allProjects).toBe(true)
    expect(await state.edit(next=>{next.allProjects=false;return true},old)).toBe(false)
    expect(state.doc.value.allProjects).toBe(true)
    expect(write).toHaveBeenCalledTimes(1)
    expect(state.error.value).toMatch(/changed elsewhere/)
  })
})
