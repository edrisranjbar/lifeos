import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import KanbanCardEditor from '../src/spa/kanban/KanbanCardEditor.vue'
import { parseDate,recurDate } from '../src/spa/kanban/card-utils'
import { locateCard, type CardTarget, type KanbanCard, type KanbanDocument, type KanbanLabel } from '../src/spa/kanban/model'
import { reactive } from 'vue'

const target:CardTarget = {boardId:'project-a',columnId:'todo',cardId:'ticket'}
const specimen = ():KanbanDocument => ({
  activeBoardId:'project-a',allProjects:false,
  boards:[{
    id:'project-a',name:'First Project',labelDefs:[{id:'red',name:'Red',color:'#bb2323'}],columns:[
      {id:'todo',name:'To Do',cards:[{id:'ticket',title:'Original title',description:'Original description',
        dueDate:'2028-01-31',recurring:'monthly',checklist:[{id:'old',text:'Older checklist',done:false}],
        labelIds:['red'],comments:[{id:'comment',text:'<img src=x onerror=alert(1)>',createdAt:1700000000010}]}]},
      {id:'done',name:'Done',cards:[]},
    ],
  },{
    id:'project-b',name:'Second Project',labelDefs:[],columns:[
      {id:'b-done',name:'Done',cards:[]},{id:'b-todo',name:'To Do',cards:[]},
    ],
  }],
})
let wrapper:VueWrapper|undefined
beforeEach(()=>{
  Object.defineProperties(HTMLDialogElement.prototype,{
    showModal:{configurable:true,value(this:HTMLDialogElement){this.open=true}},
    close:{configurable:true,value(this:HTMLDialogElement){this.open=false}},
  })
  Object.defineProperties(HTMLElement.prototype,{
    showPopover:{configurable:true,value(this:HTMLElement){this.dataset.popoverMock='open'}},
    hidePopover:{configurable:true,value(this:HTMLElement){delete this.dataset.popoverMock}},
  })
  vi.stubGlobal('confirm',()=>true)
  vi.stubGlobal('fetch',vi.fn(async()=>{
    return new Response(JSON.stringify({attachments:[{id:'file & 1',name:'fixture.txt',size:350}],maxSize:16777216}),{headers:{'Content-Type':'application/json'}})
  }))
})
afterEach(()=>{
  wrapper?.unmount()
  wrapper=undefined
  document.body.replaceChildren()
  for (const [proto,keys] of [[HTMLDialogElement.prototype,['showModal','close']],[HTMLElement.prototype,['showPopover','hidePopover']]] as const) {
    for(const key of keys) Reflect.deleteProperty(proto,key)
  }
  vi.unstubAllGlobals()
})
function fixture(initialIntent:'edit'|'move'|'goal'='edit') {
  const doc = reactive(specimen())
  const save = vi.fn(async (requested:CardTarget,patch:Partial<KanbanCard>,labels?:KanbanLabel[],column?:string)=>{
    const located=locateCard(doc,requested)!
    Object.assign(located.card,JSON.parse(JSON.stringify(patch)))
    if(labels)located.board.labelDefs=labels
    if(column&&column!==located.column.id) {
      located.column.cards.splice(located.column.cards.indexOf(located.card),1)
      located.board.columns.find(item=>item.id===column)!.cards.push(located.card)
    }
    return true
  })
  const remove=vi.fn(async()=>true)
  const move=vi.fn(async()=>true)
  const toGoal=vi.fn(async()=>true)
  const component = mount(KanbanCardEditor,{
    attachTo:document.body,
    props:{active:true,target,document:doc,intent:initialIntent,pending:false,conflict:false,save,remove,move,toGoal},
  })
  wrapper=component
  return {component,doc,save,remove,move,toGoal}
}

describe('Native Vue Kanban card editor',()=>{
  it('retains unsaved edits outside the DOM, escapes comments, and saves fields and recurring list moves',async()=>{
    const {component,doc,save} = fixture()
    await flushPromises()
    expect(component.get('#cardModal').attributes()).toHaveProperty('open')
    expect(component.get('#cardComments').text()).toContain('<img src=x onerror=alert(1)>')
    expect(component.find('#cardComments img').exists()).toBe(false)
    expect(component.get('#cardFileAttachments a').attributes('href')).toBe('/attachments.php?id=file%20%26%201')
    await component.get('#cardTitle').setValue('Unsaved title')
    await component.get('#editDescriptionBtn').trigger('click')
    await component.get('#cardDescription').setValue('Unsaved body')
    expect(component.emitted('dirty')?.at(-1)).toEqual([true])
    await component.setProps({active:false})
    expect(component.find('#cardModal').exists()).toBe(false)
    expect(component.find('[data-lifeos-draft]').exists()).toBe(true)
    await component.setProps({active:true})
    await flushPromises()
    expect((component.get('#cardTitle').element as HTMLTextAreaElement).value).toBe('Unsaved title')
    expect((component.get('#cardDescription').element as HTMLTextAreaElement).value).toBe('Unsaved body')
    await component.get('#cardCompleted').setValue(true)
    await component.get('#cardList').setValue('done')
    await component.get('#cardForm').trigger('submit')
    await flushPromises()
    expect(save).toHaveBeenCalledTimes(1)
    const moved=locateCard(doc,target)!
    expect(moved.column.id).toBe('done')
    expect(moved.card).toMatchObject({title:'Unsaved title',description:'Unsaved body',completed:false,dueDate:'2028-02-29'})
    expect(component.emitted('close')).toHaveLength(1)
  })

  it('saves checklist and comment independently; preserves title; refuses stale draft writes',async()=>{
    const {component,save,doc}=fixture()
    await flushPromises()
    await component.get('#cardTitle').setValue('Draft stays')
    await component.get('#cardChecklistBtn').trigger('click')
    await component.get('#newChecklistTitle').setValue('Acceptance')
    await component.get('#createChecklistBtn').trigger('click')
    await flushPromises()
    const checklist=component.findAll('.named-checklist').at(-1)!
    await checklist.get('.checklist-item-composer textarea').setValue('Verify keyboard access')
    await checklist.get('.checklist-item-composer .btn-primary').trigger('click')
    await flushPromises()
    await checklist.get('.checklist-item input[type=checkbox]').setValue(true)
    await flushPromises()
    expect(checklist.get('progress').attributes('value')).toBe('100')
    expect(locateCard(doc,target)?.card.checklists?.[1].items).toMatchObject([{text:'Verify keyboard access',done:true}])
    await component.get('#cardComment').setValue('A comment')
    await component.get('#saveCommentBtn').trigger('click')
    await flushPromises()
    expect(component.get('#cardComments').text()).toContain('A comment')
    expect(locateCard(doc,target)?.card.title).toBe('Original title')
    expect(save).toHaveBeenCalledTimes(4)
    await component.setProps({conflict:true})
    await component.get('#cardForm').trigger('submit')
    await flushPromises()
    expect(save).toHaveBeenCalledTimes(4)
    expect(component.get('#cardFormError').text()).toContain('changed elsewhere')
    expect((component.get('#cardTitle').element as HTMLTextAreaElement).value).toBe('Draft stays')
  })

  it('selects the like-named transfer list and calls the correct move and goal actions',async()=>{
    const direct=fixture('move')
    await flushPromises()
    expect((direct.component.get('#moveCardProject').element as HTMLSelectElement).value).toBe('project-b')
    expect((direct.component.get('#moveCardList').element as HTMLSelectElement).value).toBe('b-todo')
    await direct.component.get('#moveCardForm').trigger('submit')
    await flushPromises()
    expect(direct.move).toHaveBeenCalledWith(target,'project-b','b-todo')
    expect(direct.save).not.toHaveBeenCalled()
    direct.component.unmount()
    wrapper=undefined
    const fromEditor=fixture()
    await flushPromises()
    await fromEditor.component.get('#cardTitle').setValue('Goal while editing')
    await fromEditor.component.get('#goalCardBtn').trigger('click')
    await flushPromises()
    expect(fromEditor.component.get('#goalCardSummary').text()).toBe('Goal while editing')
    expect(fromEditor.component.get('#goalCardDetails').text()).toContain('checklist items become goal tasks')
    await fromEditor.component.get('#goalCardForm').trigger('submit')
    await flushPromises()
    expect(fromEditor.toGoal).toHaveBeenCalledWith(target)
    expect(fromEditor.save).toHaveBeenCalledWith(target,expect.objectContaining({title:'Goal while editing'}),undefined,'todo')
    expect(fromEditor.component.emitted('close')).toHaveLength(1)
  })
  it('edits labels and persists a validated date without saving private draft fields',async()=>{
    const {component,doc,save}=fixture()
    await flushPromises()
    await component.get('#cardTitle').setValue('Still private')
    await component.get('[aria-label="Edit labels"]').trigger('click')
    await component.get('#newLabelName').setValue('Reviewed')
    await component.get('#addLabelBtn').trigger('click')
    await flushPromises()
    expect(component.get('#cardSelectedLabels').text()).toContain('Reviewed')
    const label=locateCard(doc,target)!.board.labelDefs.find(item=>item.name==='Reviewed')
    expect(label).toBeDefined()
    expect(locateCard(doc,target)!.card.labelIds).not.toContain(label!.id)
    await component.get('#cardDatesBtn').trigger('click')
    await component.get('#dateStartEnabled').setValue(true)
    await component.get('#datePickerStart').setValue('2028-04-02')
    await component.get('#datePickerDue').setValue('2028-04-01')
    await component.get('#saveCardDatesBtn').trigger('click')
    expect(component.get('#datePickerError').text()).toContain('Choose valid dates')
    expect(save).toHaveBeenCalledTimes(1)
    await component.get('#datePickerDue').setValue('2028-04-03')
    await component.get('#datePickerTime').setValue('14:30')
    await component.get('#datePickerRecurring').setValue('weekly')
    await component.get('#datePickerReminder').setValue('60')
    await component.get('#saveCardDatesBtn').trigger('click')
    await flushPromises()
    expect(locateCard(doc,target)?.card).toMatchObject({title:'Original title',startDate:'2028-04-02',dueDate:'2028-04-03',dueTime:'14:30',recurring:'weekly',reminder:'60'})
    await component.get('#cardForm').trigger('submit')
    await flushPromises()
    expect(locateCard(doc,target)?.card).toMatchObject({title:'Still private',labelIds:['red',label!.id]})
  })

  it('removes only the selected attachment after reading the session CSRF token',async()=>{
    const {component}=fixture()
    await flushPromises()
    const fetch=vi.mocked(globalThis.fetch)
    fetch.mockImplementation(async path=>new Response(
      JSON.stringify(path==='/state.php'?{csrf:'attachment-csrf'}:{ok:true}),{headers:{'Content-Type':'application/json'}}))
    await component.get('.card-file-attachment button').trigger('click')
    await flushPromises()
    expect(fetch).toHaveBeenCalledWith('/state.php',expect.objectContaining({cache:'no-store'}))
    expect(fetch).toHaveBeenCalledWith('/attachments.php?id=file%20%26%201',expect.objectContaining({
      method:'DELETE',headers:expect.objectContaining({'X-CSRF-Token':'attachment-csrf'}),
    }))
    expect(component.find('.card-file-attachment').exists()).toBe(false)
  })

  it('does not accept calendar overflow and clamps month-end recurrence',()=>{
    expect(parseDate('2027-02-29')).toBeNull()
    expect(parseDate('2028-02-29')).not.toBeNull()
    expect(recurDate('2028-01-31','monthly')).toBe('2028-02-29')
    expect(recurDate('2027-12-30','weekly')).toBe('2028-01-06')
  })
})
