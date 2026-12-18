import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'

const publicRoot = new URL('../public_html/', import.meta.url)
const styles = {
  calendar: ['calendar/style.css'],
  growth: ['growth/style.css', 'growth/review-stepper.css'],
  kanban: ['kanban/assets/styles/style.css'],
}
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
    resolveId(id) { return cssModule.test(id) ? '\0' + id : undefined },
    load(id) {
      const name = id.startsWith('\0') ? id.slice(1) : ''
      const match = cssModule.exec(name)
      const route = match?.[1]
      if (route) return styles[route].map(file => scopeRouteCss(read(this, file), route)).join('\n')
    },
  }
}
