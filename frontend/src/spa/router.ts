import { createRouter, createWebHashHistory, type Router } from 'vue-router'
import { parseHash, routeNames, routePath, target } from './targets'

const Empty = { render: () => null }

export function buildRouter(): Router {
  const first = parseHash(location.hash) ?? {page: 'dashboard', params: {}} as const
  const hash = '#' + routePath(first)
  if (location.hash !== hash) history.replaceState(history.state, '', hash)
  const router = createRouter({
    history: createWebHashHistory(),
    routes: [
      ...routeNames.map(name => ({path: '/' + name, name, component: Empty})),
      {path: '/:pathMatch(.*)*', component: Empty},
    ],
  })
  router.beforeEach(to => {
    const valid = target(to.name, to.query) ?? parseHash('#' + to.fullPath)
    if (!valid) return {name: 'dashboard', replace: true}
    // Vue Router can use different but equivalent percent-encoding. Normalize
    // using its own resolver so aliases never create a second history entry.
    const normalized = router.resolve({name: valid.page, query: valid.params})
    if (to.name !== valid.page || to.fullPath !== normalized.fullPath) {
      return {path: normalized.path, query: normalized.query, replace: true}
    }
  })
  return router
}
