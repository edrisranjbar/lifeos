import { expect, test } from 'vitest'
import { scopeRouteCss } from '../kanban-controller-plugin.mjs'

test('route styles scope root, theme, global control and nested media rules without global keyframes', () => {
  const css = scopeRouteCss('@import url("https://example.test/fonts.css");:root, body{--custom:1} button,input{color:red}[data-theme="light"] button{color:blue}@media(max-width:800px){svg{width:20px}}@keyframes drift{to{opacity:0}}.animate{animation:drift 2s}', 'kanban')
  expect(css).toContain(':where([data-lifeos-route="kanban"]) button')
  expect(css).toContain('html[data-theme="light"] :where([data-lifeos-route="kanban"]) button')
  expect(css).toContain(':where([data-lifeos-route="kanban"]) svg')
  expect(css).toContain('@keyframes lifeosKanbanDrift')
  expect(css).not.toContain('@import')
})
