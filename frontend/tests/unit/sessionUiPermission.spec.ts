import { describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/stores/session'
import { normalisePermissionsProjection } from '@/api/contracts'

function sessionWith(ui: unknown, pages: unknown[] = [], status: 'idle' | 'authenticated' | 'expired' = 'authenticated') {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.$patch({ status })
  const projection = normalisePermissionsProjection({
    accessible_pages: pages,
    ui_business_permissions: ui,
  })
  session.accessiblePages = projection.accessible_pages
  session.uiBusinessPermissions = projection.ui_business_permissions
  return session
}

describe('session UI permission checks', () => {
  it('allows the exact permission and operation only', () => {
    const session = sessionWith([
      { permission_key: 'people.employee', page_code: 'hr-employees', operations: ['create'] },
    ])
    expect(session.uiCan('people.employee', 'create')).toBe(true)
    expect(session.uiCan('people.employee', 'read')).toBe(false)
    expect(session.uiCan('time.attendance', 'create')).toBe(false)
  })

  it('uses effective server pages for page access', () => {
    const session = sessionWith([
      { permission_key: 'people.employee', page_code: 'hr-employees', operations: ['create'] },
    ], [{ page_code: 'hr-employees', path: '/hr/employees', state: 'ACTIVE' }])
    expect(session.uiCanPage('hr-employees')).toBe(true)
    expect(session.uiCanPage('/hr/employees')).toBe(true)
    expect(session.uiCanPage('attendance')).toBe(false)
  })

  it('keeps an explicit page usable without any UI operations', () => {
    const session = sessionWith([], [{ page_code: 'attendance', path: '/attendance', state: 'ACTIVE' }])
    expect(session.uiCanPage('attendance')).toBe(true)
    expect(session.uiCan('time.attendance', 'read')).toBe(false)
  })

  it('fails closed for retired and malformed rows', () => {
    const session = sessionWith([
      { permission_key: '', page_code: '', operations: [] },
      { permission_key: 'people.employee', page_code: 'hr-employees', operations: [] },
    ], [{ page_code: 'hr-employees', path: '/hr/employees', state: 'RETIRED' }])
    expect(session.uiCan('people.employee', 'retired')).toBe(false)
    expect(session.uiCanPage('hr-employees')).toBe(false)
  })

  it('does not become permissive while idle or expired', () => {
    const idle = sessionWith([
      { permission_key: 'people.employee', page_code: 'hr-employees', operations: ['read'] },
    ], [{ page_code: 'hr-employees', path: '/hr/employees', state: 'ACTIVE' }], 'idle')
    expect(idle.uiCan('people.employee', 'read')).toBe(false)
    expect(idle.uiCanPage('hr-employees')).toBe(false)

    const expired = sessionWith([
      { permission_key: 'people.employee', page_code: 'hr-employees', operations: ['read'] },
    ], [{ page_code: 'hr-employees', path: '/hr/employees', state: 'ACTIVE' }], 'expired')
    expect(expired.uiCan('people.employee', 'read')).toBe(false)
    expect(expired.uiCanPage('hr-employees')).toBe(false)
  })
})
