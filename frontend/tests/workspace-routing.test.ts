import { describe, expect, it } from 'vitest'
import { activeRoute, resolveWorkspaceRoute, selectWorkspaceRoute } from '../src/workspace-routing'

describe('workspace routing', () => {
  it.each(['dashboard','growth','focus','finance','habittify','todo','kanban','calendar','goals','notes','notepad','settings'])('preserves the #%s route', (route) => {
    expect(resolveWorkspaceRoute('#'+route)).toBe(route)
  })

  it('falls back to Overview and does not permit unknown internal routes', () => {
    expect(resolveWorkspaceRoute('')).toBe('dashboard')
    expect(resolveWorkspaceRoute('#unknown')).toBe('dashboard')
    expect(resolveWorkspaceRoute('#dashboard-heading')).toBe('dashboard')
    selectWorkspaceRoute('todo')
    expect(activeRoute.value).toBe('todo')
    selectWorkspaceRoute('unknown')
    expect(activeRoute.value).toBe('todo')
  })
})
