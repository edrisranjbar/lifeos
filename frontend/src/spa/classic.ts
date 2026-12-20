// Some route controllers still depend on narrow, established classic-script
// APIs. Never use a query parameter or content record to construct a URL here.
const loaded = new Map<string, Promise<void>>()
const sameOrigin = new Set([
  '/assets/goal-progress.js', '/assets/record-uuid.js', '/assets/voice-input.js',
  '/assets/vue-dom-fallback.js',
  '/notes/static/app.js', '/notepad/static/app.js', '/notepad/static/history.js',
])

export function loadClassicScript(src: string): Promise<void> {
  const url = new URL(src, location.origin)
  const own = url.origin === location.origin && sameOrigin.has(url.pathname)
  const library = url.origin === 'https://cdn.jsdelivr.net' &&
    /^\/npm\/(?:chart\.js(?:@[0-9.]+)?(?:\/dist\/chart\.umd(?:\.min)?\.js)?|xlsx@0\.18\.5\/dist\/xlsx\.full\.min\.js)$/.test(url.pathname)
  if (url.username || url.password || (!own && !library)) return Promise.reject(new Error('Unapproved feature dependency'))
  if (loaded.has(url.href)) return loaded.get(url.href)!
  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = url.href
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      script.remove()
      loaded.delete(url.href)
      reject(new Error('Feature dependency could not load'))
    }
    document.head.append(script)
  })
  loaded.set(url.href, promise)
  return promise
}
