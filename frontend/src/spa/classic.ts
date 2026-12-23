// Only shared, framework-neutral browser functions and explicitly named vendors.
const loaded = new Map<string, Promise<void>>()
const sameOrigin = new Set([
  '/assets/goal-progress.js', '/assets/record-uuid.js', '/assets/voice-input.js',
  '/assets/third-party/xlsx-0.20.3.full.min.js',
])

export function loadClassicScript(src: string): Promise<void> {
  const url = new URL(src, location.origin)
  const own = url.origin === location.origin && sameOrigin.has(url.pathname)
  if (url.username || url.password || !own) return Promise.reject(new Error('Unapproved feature dependency'))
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
