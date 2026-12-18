import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Fragment, h, render } from 'vue'

const root = resolve(process.cwd(), 'tests/fixtures/standalone/public_html')
const source = (path: string) => readFileSync(resolve(root, path), 'utf8')
const esc = (x: string) => String(x).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const t = (message: string, values: Record<string, unknown> = {}) => message.replace(/\{([^}]+)\}/g, (original, key) => String(values[key] ?? original))
const $ = (id: string) => document.getElementById(id)
const urls = ['board-tabs.js', 'board-view.js', 'all-projects-view.js'].map(name => 'kanban/assets/scripts/' + name)

beforeEach(() => {
  vi.stubGlobal('lifeOsVue', { Fragment, h, render })
  vi.stubGlobal('lifeOsHtml', {escapeHtml: esc})
  vi.stubGlobal('lifeOsI18n', { t, number: String, locale: () => 'en-US' })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }))
  vi.stubGlobal('ResizeObserver', class { observe() {} })
  vi.stubGlobal('confirm', vi.fn(() => true))
})

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Vue widgets with the production page controllers', () => {
  it('switches, filters and reorders Notepad tabs, without interpreting note text as markup', async () => {
    const view = source('notepad/index.html')
    const body = view.split('<body>')[1].split('</body>')[0]
    document.body.innerHTML = body
    const saved = new Map([
      ['edi_notepad_v1', JSON.stringify({
        notes: [{ id: 'one', title: 'سلام <b>literal</b>', body: '# Hello', updatedAt: Date.now() },
                { id: 'two', title: 'Second', body: 'Different body', updatedAt: Date.now() }],
        activeId: 'one', sort: 'manual'
      })],
    ])
    vi.stubGlobal('appStorage', { getItem: (key: string) => saved.get(key), setItem: (key: string, value: string) => saved.set(key, value), flush: async () => {} })
    vi.stubGlobal('appStorageReady', Promise.resolve())
    vi.stubGlobal('addVoiceInputButton', () => document.createElement('button'))
    vi.stubGlobal('mountNotepadHistory', () => {})
    let init: (() => Promise<void>) | undefined
    const add = document.addEventListener.bind(document)
    const spy = vi.spyOn(document, 'addEventListener').mockImplementation((type, callback, options) => {
      if (type === 'DOMContentLoaded') init = callback as () => Promise<void>
      else add(type, callback, options)
    })
    new Function(source('notepad/static/app.js'))()
    expect(init).toBeTypeOf('function')
    await init!()
    spy.mockRestore()
    expect(document.querySelector('.note-tab-name')?.textContent).toBe('سلام <b>literal</b>')
    expect(document.querySelector('.note-tab-name b')).toBeNull()
    ;(document.querySelector('[data-open-note="two"]') as HTMLElement).click()
    expect(($('notepadInput') as HTMLTextAreaElement).value).toBe('Different body')
    expect(document.querySelector('[data-open-note="two"]')?.getAttribute('aria-current')).toBe('page')
    ;(document.querySelector('[data-note-id="two"] [data-move-note="up"]') as HTMLElement).click()
    expect($('noteTabs')?.firstElementChild?.getAttribute('data-note-id')).toBe('two')
    const search = $('noteSearch') as HTMLInputElement
    search.value = 'hello'
    search.dispatchEvent(new Event('input'))
    expect(document.querySelector('[data-note-id="two"]')?.hasAttribute('hidden')).toBe(true)
    expect(document.querySelector('[data-note-id="one"]')?.hasAttribute('hidden')).toBe(false)
    // Deleting the currently open note must never write its body into the surviving note.
    search.value = ''
    search.dispatchEvent(new Event('input'))
    ;(document.querySelector('[data-delete-note="two"]') as HTMLElement).click()
    expect(($('notepadInput') as HTMLTextAreaElement).value).toBe('# Hello')
    expect(JSON.parse(saved.get('edi_notepad_v1')!).notes).toEqual([
      expect.objectContaining({id: 'one', body: '# Hello'}),
    ])
  })

  it('scopes native Notepad to its own root and preserves stale drafts and the sandbox', async () => {
    const body = source('notepad/index.html').split('<body>')[1].split('</body>')[0]
    document.body.innerHTML = '<div data-lifeos-vue-view="workspace"></div><input id="saveStatus"> <section id="feature">' + body + '</section>'
    const root = $('feature')!
    let remoteBody = '<p>Preview me</p>'
    const getSaved = () => JSON.stringify({
      notes: [{id:'one', title:'Document', body:remoteBody,format:'html'}],
      activeId:'one',sort:'manual'
    })
    let revision = 'r1'
    const write = vi.fn(async (_key, _next, expected) => {
      if (expected !== revision) throw Object.assign(new Error('stale'), {stateConflict:true})
      return revision
    })
    vi.stubGlobal('appStorageReady', Promise.resolve())
    vi.stubGlobal('addVoiceInputButton', () => document.createElement('button'))
    vi.stubGlobal('mountNotepadHistory', () => ({}))
    const lifecycle = new AbortController()
    let active = true
    const sync = vi.fn(async () => { window.dispatchEvent(new Event('app-storage-change')) })
    vi.stubGlobal('appStorage', { getItem:getSaved, getRevision:()=>revision, writeChecked:write, sync })
    const mount = new Function(source('notepad/static/app.js') + '\nreturn window.mountLifeOsNotepad;')()
    const controller = await mount(root, {signal:lifecycle.signal, active:()=>active})
    const frame = root.querySelector('iframe')!
    expect(frame.getAttribute('sandbox')).toBe('')
    expect(frame.srcdoc).toContain('Content-Security-Policy')
    expect(root.querySelector('#notepadPreview p')).toBeNull()
    const editor = root.querySelector<HTMLTextAreaElement>('#notepadInput')!
    active = false; controller.deactivate()
    revision = 'r2'; remoteBody = '<p>Updated while hidden</p>'
    window.dispatchEvent(new Event('app-storage-change'))
    expect(editor.value).toBe('<p>Preview me</p>')
    active = true; controller.activate()
    await vi.waitFor(() => expect(editor.value).toBe(remoteBody))
    expect(sync).toHaveBeenCalledOnce()
    editor.value = '<p>Draft survives</p>'
    editor.dispatchEvent(new Event('input',{bubbles:true}))
    revision = 'r3'; remoteBody = '<p>Do not overwrite draft</p>'
    window.dispatchEvent(new Event('app-storage-change'))
    expect(editor.value).toBe('<p>Draft survives</p>')
    editor.dispatchEvent(new Event('blur'))
    await vi.waitFor(() => expect(root.querySelector<HTMLElement>('#saveStatus')?.dataset.state).toBe('failed'))
    expect(($('saveStatus') as HTMLInputElement).value).toBe('')
    expect(editor.value).toBe('<p>Draft survives</p>')
    expect(write.mock.calls[0][2]).toBe('r2')
    controller.dispose()
    lifecycle.abort()
  })

  it('uses the Kanban tab, card and column contracts with safe data and shared project navigation', () => {
    document.body.innerHTML = '<div id="boardTabs"></div><main id="boardMain"><h1 id="boardHeading"></h1><p id="boardDescription"></p><p id="boardSummary"></p><div id="columnsContainer"></div></main>'
    const open = vi.fn()
    const save = vi.fn()
    const settings = vi.fn()
    const drag = vi.fn()
    const state = {
      activeBoardId: 'b-one', allProjects: false,
      boards: [{ id: 'b-one', name: 'Board <b>safe</b>', labelDefs: [{ id: 'l', name: 'Label <img>', color: '#000000' }],
        columns: [{ id: 'c-one', name: 'To Do', cards: [{ id: 'card', title: 'Card <img>', description: 'Memo', labelIds: ['l'], dueDate: '2026-01-03', checklist: [{ done: true }] }] }] }],
    }
    vi.stubGlobal('lifeOsDates', { day: () => '2026-01-04' })
    const mount = new Function('$', 'state', 'openCardModal', 'openBoardModal', 'saveState', 'handleDragStart', `
      const getActiveBoard = () => state.boards.find(b => b.id === state.activeBoardId);
      const safeLabelColor = value => value;
      const labelTextColor = () => "white";
      const formatCardDueDate = value => value;
      const safeBoardBackground = () => "default";
      const columnDragState = {};
      const handleColumnDragStart = handleDragStart;
      const handleColumnDragEnd = handleDragEnd;
      function handleDragEnd() {}
      function handleColumnDropOnColumn() {}
      function handleColumnDragEnter() {}
      function handleColumnDragLeave() {}
      ${urls.map(source).join('\n')}
      render();
    `)
    mount($, state, open, settings, save, drag)
    expect(document.querySelector('.card-title')?.textContent).toBe('Card <img>')
    expect(document.querySelector('.card img')).toBeNull()
    expect(document.querySelector('.due-badge')?.classList.contains('overdue')).toBe(true)
    ;(document.querySelector('.card-title') as HTMLElement).click()
    expect(open).toHaveBeenLastCalledWith({boardId: 'b-one', columnId: 'c-one', cardId: 'card'})
    document.querySelector('.card')?.dispatchEvent(new Event('dragstart', { bubbles: true }))
    expect(drag).toHaveBeenCalled()
    ;(document.querySelector('.all-projects-tab button') as HTMLElement).click()
    expect(state.allProjects).toBe(true)
    expect($('boardHeading')?.textContent).toBe('All projects')
    expect(document.querySelector('.card-project')?.textContent).toBe('Board <b>safe</b>')
    ;(document.querySelector('.board-settings') as HTMLElement).click()
    expect(settings).toHaveBeenCalledWith('b-one')
  })

  it('preserves Kanban checklist toggles and text-only comments in the Vue card editor', () => {
    document.body.innerHTML = '<section id="cardChecklistSection"><div id="cardChecklist"></div></section><div id="cardCustomFields"></div><div id="cardComments"></div><p id="cardActivityDetails"></p>'
    const card = { comments: [{ id: 'm', text: '<img> safe', createdAt: 1234 }] }
    const state = {
      draftChecklists: [{ id: 'l', title: 'Release', items: [{ id: 'i', text: 'Write tests', done: false }] }],
      draftCustomFields: [{ id: 'field', name: 'Owner', value: 'Example' }],
    }
    const save = vi.fn()
    const mount = new Function('$', 'state', 'saveState', 'card', `
      const currentModalCard = () => card;
      const renderBoardContent = () => {};
      ${source('kanban/assets/scripts/card-modal.js')}
      ${source('kanban/assets/scripts/card-fields.js')}
      renderChecklist();
      renderCustomFields();
      renderCardActivity(card);
    `)
    mount($, state, save, card)
    expect(document.querySelector('progress')?.value).toBe(0)
    ;(document.querySelector('.checklist-items [type="checkbox"]') as HTMLInputElement).click()
    expect(state.draftChecklists[0].items[0].done).toBe(true)
    expect(document.querySelector('progress')?.value).toBe(100)
    expect(save).toHaveBeenCalled()
    ;(document.querySelector('.custom-field-row button') as HTMLButtonElement).click()
    expect(state.draftCustomFields).toHaveLength(0)
    expect(document.querySelector('.trello-comment p')?.textContent).toBe('<img> safe')
    expect(document.querySelector('.trello-comment img')).toBeNull()
  })

  it('refreshes a clean retained Notes route without writing back the server document', async () => {
    const body = source('notes/index.html').split('<body>')[1].split('</body>')[0]
    document.body.innerHTML = '<div data-lifeos-vue-view="workspace"></div><section id="feature">' + body + '</section>'
    const root = $('feature')!
    let revision = 'r1'
    let label = 'First revision'
    let active = true
    const getItem = () => JSON.stringify({notes:[{id:'one',title:label,body:'Sticky body',x:10,y:15,width:200,height:160}]})
    const writeChecked = vi.fn()
    const sync = vi.fn(async () => { window.dispatchEvent(new Event('app-storage-change')) })
    vi.stubGlobal('appStorage', { getItem, getRevision:()=>revision, writeChecked, sync })
    vi.stubGlobal('appStorageReady', Promise.resolve())
    vi.stubGlobal('addVoiceInputButton', () => document.createElement('button'))
    const lifecycle = new AbortController()
    const mount = new Function(source('notes/static/app.js') + '\nreturn window.mountLifeOsNotes;')()
    const controller = await mount(root, {signal:lifecycle.signal, active:()=>active})
    try {
      expect(root.textContent).toContain(label)
      active = false; controller.deactivate()
      revision = 'r2'; label = 'Refreshed revision'
      window.dispatchEvent(new Event('app-storage-change'))
      expect(root.textContent).not.toContain(label)
      active = true; controller.activate()
      await vi.waitFor(() => expect(root.textContent).toContain(label))
      expect(writeChecked).not.toHaveBeenCalled()
    } finally { controller.dispose(); lifecycle.abort() }
  })

  it('keeps Notes graph handles as SVG and preserves keyed mind-map nodes during a refresh', async () => {
    document.body.innerHTML = '<div id="canvas"><section id="canvasScene"><svg id="connectionsLayer"></svg><svg id="mindEdges"></svg></section></div><div id="toast"></div>'
    const save = vi.fn()
    vi.stubGlobal('appStorage', { setItem: save })
    const add = document.addEventListener.bind(document)
    const spy = vi.spyOn(document, 'addEventListener').mockImplementation((type, callback, options) => {
      if (type !== 'DOMContentLoaded') add(type, callback, options)
    })
    const getGraph = new Function(source('notes/static/app.js')
      .replace('  await window.appStorageReady;', '  return {state, renderConnections, renderMind};')
      + '\nreturn window.mountLifeOsNotes();')
    const graph = await getGraph()
    spy.mockRestore()
    graph.state.notes = [
      { id: 'a', x: 0, y: 0, h: 150, w: 200 },
      { id: 'b', x: 250, y: 40, h: 150, w: 200 },
    ]
    graph.state.connections = [{ a: 'a', b: 'b' }]
    graph.state.mind.nodes = [
      { id: 'root', x: 10, y: 10, w: 80, text: '<img> Idea', color: 'blue' },
      { id: 'child', parent: 'root', x: 160, y: 15, w: 90, text: 'Child', color: 'blue' },
    ]
    graph.renderConnections()
    graph.renderMind()
    const connector = document.querySelector('.connection-hit')!
    expect(connector.namespaceURI).toBe('http://www.w3.org/2000/svg')
    expect(connector.getAttribute('tabindex')).toBe('0')
    connector.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(save).toHaveBeenCalled()
    expect(document.querySelector('.connection-hit')).toBeNull()
    const root = document.querySelector('.mind-node[data-id="root"]')!
    expect(root.querySelector('.mind-label')?.textContent).toBe('<img> Idea')
    expect(root.querySelector('img')).toBeNull()
    expect(document.querySelector('#mindEdges path')?.namespaceURI).toBe('http://www.w3.org/2000/svg')
    graph.state.mind.nodes[0].x += 10
    graph.renderMind()
    expect(document.querySelector('.mind-node[data-id="root"]')).toBe(root)
  })
})
