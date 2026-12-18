import { readFileSync, writeFileSync, readdirSync } from 'node:fs'

const views = new URL('../src/views/', import.meta.url)
const publicRoot = new URL('../../public_html/', import.meta.url)
let changed = false
for (const file of readdirSync(views).filter(file => file.endsWith('.vue'))) {
  const name = file.slice(0, -4)
  const markup = readFileSync(new URL(file, views), 'utf8')
  const template = markup.match(/^<template>\n([\s\S]*)\n<\/template>\s*$/m)?.[1]
  if (!template || /<script(?:\s|>)/i.test(template)) throw new Error(`Invalid view: ${file}`)
  // Use only the static page and an initial Overview route for rollback.
  const fallback = template.replace(/<slot name="[a-z-]+">([\s\S]*?)<\/slot>/g, '$1').replace(/<slot name="[a-z-]+"\s*\/>/g, '').replace(' :style="focusScene"','').replace(/ :hidden="activeRoute !== '([^']+)'"/g,
    (_, route) => route === 'dashboard' ? '' : ' hidden')
  const fileUrl = new URL(name === 'workspace' ? 'index.html' : `${name}/index.html`, publicRoot)
  const html = readFileSync(fileUrl, 'utf8')
  const opening = `<div data-lifeos-vue-view="${name}" style="display:contents">\n`
  const closing = '\n</div>\n<script src="/assets/vue/workspace-views.js?'
  const start = html.indexOf(opening)
  const end = html.indexOf(name === 'workspace'
    ? '\n</div>\n<script type="module" src="/assets/workspace-boot.mjs?'
    : closing, start + opening.length)
  if (start === -1 || end === -1) throw new Error(`Workspace mount markers missing: ${fileUrl}`)
  const next = html.slice(0, start + opening.length) + fallback + html.slice(end)
  if (next === html) continue
  changed = true
  if (process.argv.includes('--check')) console.error(`Out of date fallback: ${fileUrl}`)
  else writeFileSync(fileUrl, next)
}
if (changed && process.argv.includes('--check')) process.exitCode = 1
