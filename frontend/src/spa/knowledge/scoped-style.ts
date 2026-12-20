export function scopeKnowledge(css: string, feature: 'notes' | 'notepad') {
  const name = `.lifeos-spa-${feature}`
  const inner = css.replace(/@import[^;]*;[^\n]*\n/g, '')
    .replaceAll("url('../../assets/", "url('/assets/")
    .replace(/html,\s*body\s*\{/g, ':scope {')
    .replace(/\bhtml:fullscreen/g, ':scope:fullscreen')
    .replace(/\bbody\s*\{/g, ':scope {')
    .replaceAll(':root', ':scope')
    .replaceAll('[data-theme="light"]', 'html[data-theme="light"] :scope')
    .replace(/100d?vh/g, 'var(--knowledge-height)')
  return `@scope (${name}) {\n${inner}\n}
${name} { --knowledge-height:100dvh; height:var(--knowledge-height); position:relative; isolation:isolate; contain:layout; }
${name}:fullscreen { --knowledge-height:100dvh; }
@media (max-width:900px) { ${name}:not(:fullscreen) { --knowledge-height:calc(100dvh - 64px); } }`
}
