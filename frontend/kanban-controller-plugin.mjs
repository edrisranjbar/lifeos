import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'

const publicRoot = new URL('../public_html/', import.meta.url)
const kanbanFiles = [
  'state', 'inline-editor', 'board-tabs', 'column-drag', 'board-view', 'all-projects-view',
  'board-modal', 'card-drag', 'utilities', 'card-modal', 'attachments', 'dates', 'card-fields',
].map(name => 'kanban/assets/scripts/' + name + '.js')
const styles = {
  calendar: ['calendar/style.css'],
  growth: ['growth/style.css', 'growth/review-stepper.css'],
  kanban: ['kanban/assets/styles/style.css'],
}
const kanbanVirtual = 'virtual:lifeosScoped-kanban-controller'
const cssModule = /^virtual:lifeosScoped-(calendar|growth|kanban)\.css$/

export function scopeRouteCss(css, route) {
  const root = postcss.parse(css)
  const scope = `:where([data-lifeos-route="${route}"])`
  // Font styles are already included by the workspace; the direct pages keep
  // their untouched CSS and continue to load their own fonts if opened alone.
  root.walkAtRules('import', rule => rule.remove())
  root.walkRules(rule => {
    if (rule.parent.type === 'atrule' && /keyframes$/i.test(rule.parent.name)) return
    rule.selectors = rule.selectors.map(selector => {
      const match = /^(html|body|:root)(?=$|\s|[:.#\[])/.exec(selector)
      if (match) return scope + selector.slice(match[0].length)
      const context = /^(\[(?:data-theme|dir|lang)[^\]]+\])(.*)$/.exec(selector)
      if (context) return 'html' + context[1] + ' ' + scope + context[2]
      return scope + ' ' + selector
    })
  })
  // Kanban has a document-global keyframe name; namespace it when in the SPA.
  if (route === 'kanban') {
    root.walkAtRules('keyframes', rule => { if (rule.params === 'drift') rule.params = 'lifeosKanbanDrift' })
    root.walkDecls('animation', rule => { rule.value = rule.value.replace(/\bdrift\b/g, 'lifeosKanbanDrift') })
  }
  return root.toString()
}

export function kanbanControllerPlugin() {
  const read = (ctx, path) => {
    const file = fileURLToPath(new URL(path, publicRoot))
    ctx.addWatchFile(file)
    return readFileSync(file, 'utf8')
  }
  return {
    name: 'lifeos-scoped-routes',
    resolveId(id) { return id === kanbanVirtual || cssModule.test(id) ? '\0' + id : undefined },
    load(id) {
      const name = id.startsWith('\0') ? id.slice(1) : ''
      if (name === kanbanVirtual) {
        const source = kanbanFiles.map(file => '\n// ' + file + '\n' + read(this, file)).join('\n')
        // One lexical instance per retained route. Controllers are compiled into
        // the bundle rather than eval'ed, and the standalone assets are untouched.
        return `export function createKanbanModel({ document, window, appStorage, setTimeout }) {
          ${source}
          return { state, loadState, setupEventListeners, render, getBoard, openCardModal, closeCardModal, renderLabelOptions, renderChecklist, renderCustomFields, checkCardReminders, showToast, createBoard };
        }`
      }
      const match = cssModule.exec(name)
      const route = match?.[1]
      if (route) return styles[route].map(file => scopeRouteCss(read(this, file), route)).join('\n')
    },
  }
}
