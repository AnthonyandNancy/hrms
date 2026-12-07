import { describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import router, { pageAccessGuard } from '@/router'

const auth = vi.hoisted(() => ({
  bootstrap: vi.fn(),
  permissions: vi.fn(),
  login: vi.fn(),
  verifyTotp: vi.fn(),
}))

vi.mock('@/api', () => ({
  getApi: () => ({ auth }),
}))

const authenticated = {
  authenticated: true,
  principal: {
    userId: 7,
    employmentId: 1,
    displayName: 'Synthetic User',
    email: 'synthetic@example.test',
    employmentNo: 'E1001',
    jobTitle: 'Tester',
    orgName: 'Synthetic Org',
    initials: 'SU',
    isPrivileged: false,
    hasMfa: true,
    authVersion: 1,
    tenantTimezone: 'Asia/Shanghai',
  },
  capabilities: ['people.employee.read'],
  csrfToken: 'csrf',
  sessionExpiresAt: null,
  mfaEnrollmentRequired: false,
}

function permissions(overrides: Record<string, unknown> = {}) {
  return {
    catalog_version: 12,
    accessible_pages: [{
      page_code: 'hr-employees',
      path: '/hr/employees',
      state: 'ACTIVE',
      menu_group: '员工档案',
      menu_label: '员工列表',
      required_capability: 'people.employee.read',
    }],
    page_actions: {
      'hr-employees': ['hr.employees.create.employment'],
    },
    grants: [],
    menus: [],
    action_codes: ['people.employee.read'],
    actions: ['people.employee.read'],
    field_capabilities: [],
    scope_labels: [],
    auth_version: 1,
    wildcard: false,
    ...overrides,
  }
}

describe('canonical permission projection synchronization', () => {
  it('synchronizes capabilities from the canonical permission projection', async () => {
    setActivePinia(createPinia())
    auth.bootstrap.mockResolvedValue({ ...authenticated, capabilities: [] })
    auth.permissions.mockResolvedValue(permissions({
      action_codes: ['people.employee.manage', 'benefit.manage'],
      actions: ['people.employee.manage', 'benefit.manage'],
      accessible_pages: [
        { page_code: 'hr-employees', path: '/hr/employees', state: 'ACTIVE', menu_group: '员工档案', menu_label: '员工列表', required_capability: 'people.employee.read' },
        { page_code: 'benefits', path: '/benefits', state: 'ACTIVE', menu_group: '薪酬福利', menu_label: '福利管理', required_capability: 'benefit.read' },
      ],
    }))

    const session = useSessionStore()
    await session.bootstrap()

    expect(session.capabilities).toEqual(['people.employee.manage', 'benefit.manage'])
    expect(session.can('people.employee.manage')).toBe(true)
    expect(session.can('benefit.manage')).toBe(true)
    expect(session.pageActions['hr-employees']).toEqual(['hr.employees.create.employment'])
  })

  it('does not let a missing capability bootstrap response erase the permission projection', async () => {
    setActivePinia(createPinia())
    auth.bootstrap.mockResolvedValue({ ...authenticated, capabilities: [] })
    auth.permissions.mockResolvedValue(permissions({
      action_codes: ['people.employee.manage'],
      actions: ['people.employee.manage'],
    }))

    const session = useSessionStore()
    await session.bootstrap()

    expect(session.can('people.employee.manage')).toBe(true)
  })

  it('replaces capabilities on refresh instead of retaining revoked grants', async () => {
    setActivePinia(createPinia())
    auth.bootstrap.mockResolvedValue({ ...authenticated, capabilities: [] })
    auth.permissions.mockResolvedValue(permissions({
      action_codes: ['people.employee.manage', 'benefit.manage'],
      actions: ['people.employee.manage', 'benefit.manage'],
    }))

    const session = useSessionStore()
    await session.bootstrap()
    expect(session.can('people.employee.manage')).toBe(true)

    auth.permissions.mockResolvedValue(permissions({
      action_codes: ['benefit.manage'],
      actions: ['benefit.manage'],
    }))
    await session.loadPermissions()

    expect(session.can('people.employee.manage')).toBe(false)
    expect(session.can('benefit.manage')).toBe(true)
    expect(session.capabilities).toEqual(['benefit.manage'])
  })
})

describe('session page grant projection', () => {
  it('uses the visible workspace for landing while keeping a hidden deep link accessible', async () => {
    setActivePinia(createPinia())
    auth.bootstrap.mockResolvedValue({ ...authenticated, capabilities: ['iam.page.read', 'iam.permission.read'] })
    const projection = permissions({
      action_codes: ['iam.page.read', 'iam.permission.read'],
      actions: ['iam.page.read', 'iam.permission.read'],
      accessible_pages: [
        { page_code: 'system-pages', path: '/system/pages', state: 'ACTIVE', menu_visible: false, required_capability: 'iam.page.read' },
        { page_code: 'system-permissions', path: '/system/permissions', state: 'ACTIVE', menu_visible: true, required_capability: 'iam.permission.read' },
      ],
    })
    const { menus: canonicalMenus, ...legacyProjection } = projection
    auth.permissions.mockResolvedValue(legacyProjection)
    const session = useSessionStore()
    await session.bootstrap()

    expect(session.landingPath).toBe('/system/permissions')
    expect(session.navigation.flatMap((node) => node.children).map((node) => node.path)).toEqual(['/system/permissions'])
    expect(await pageAccessGuard(
      router.resolve('/system/pages') as unknown as Parameters<typeof pageAccessGuard>[0],
      session,
    )).toBe(true)
    auth.permissions.mockResolvedValue({ ...legacyProjection, menus: canonicalMenus })
    await session.loadPermissions()
    expect(session.landingPath).toBe('/forbidden')
    expect(session.navigation).toEqual([])
  })
  it('loads pages from /me/permissions and allows only granted page codes', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    auth.bootstrap.mockResolvedValue(authenticated)
    auth.permissions.mockResolvedValue(permissions())

    const session = useSessionStore()
    await session.bootstrap()

    expect(auth.permissions).toHaveBeenCalledTimes(1)
    expect(session.pages).toEqual([{ pageCode: 'hr-employees', path: '/hr/employees' }])
    expect(session.catalogVersion).toBe(12)
    expect(session.accessiblePages[0]?.page_code).toBe('hr-employees')
    expect(session.pageActions['hr-employees']).toEqual(['hr.employees.create.employment'])
    expect(session.canAction('hr-employees', 'hr.employees.create.employment')).toBe(true)
    expect(session.permissionSnapshot).toMatchObject({
      catalogVersion: 12,
      authVersion: 1,
      pageActions: { 'hr-employees': ['hr.employees.create.employment'] },
    })
    expect(session.canPage('hr-employees')).toBe(true)
    expect(session.canPage('/hr/employees')).toBe(true)
    expect(session.canPage('hr-employees-create')).toBe(false)
    expect(session.permissionsError).toBeNull()
  })

  it('uses legacy pages/actions compatibility fields when the V2.7 projection is absent', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    auth.bootstrap.mockResolvedValue(authenticated)
    auth.permissions.mockResolvedValue({
      pages: [{ page_code: 'hr-employees', path: '/hr/employees' }],
      actions: ['people.employee.read'],
      field_capabilities: [],
      scope_labels: [],
      auth_version: 1,
      wildcard: false,
    })

    const session = useSessionStore()
    await session.bootstrap()

    expect(session.catalogVersion).toBe(0)
    expect(session.canonicalMenusPresent).toBe(false)
    expect(session.pages).toEqual([{ pageCode: 'hr-employees', path: '/hr/employees' }])
    expect(session.canPage('hr-employees')).toBe(true)
    expect(session.pageActions).toEqual({})
    expect(session.canAction('hr-employees', 'hr.employees.create.employment')).toBe(false)
  })

  it('propagates a permissions load failure instead of degrading to an empty menu', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    auth.bootstrap.mockResolvedValue(authenticated)
    auth.permissions.mockRejectedValue(new ApiError('INTERNAL', 'permissions unavailable', { status: 500, requestId: 'req-perm-500' }))

    const session = useSessionStore()
    await expect(session.bootstrap()).rejects.toThrow('permissions unavailable')
    expect(session.status).toBe('authenticated')
    expect(session.permissionsError).toContain('permissions unavailable')
    expect(session.pages).toEqual([])
  })
})

describe('login must load the page projection', () => {
  it('loads /me/permissions immediately after a password login', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    auth.bootstrap.mockResolvedValue({ ...authenticated, authenticated: false, principal: null })
    auth.login.mockResolvedValue({ status: 'AUTHENTICATED', session: authenticated })
    auth.permissions.mockResolvedValue(permissions())

    const session = useSessionStore()
    await session.login({ username: 'demo.hr', password: 'Demo!2026Synthetic' })

    expect(auth.permissions).toHaveBeenCalledTimes(1)
    expect(session.canPage('hr-employees')).toBe(true)
  })

  it('loads /me/permissions after an MFA challenge is verified', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    auth.bootstrap.mockResolvedValue({ ...authenticated, authenticated: false, principal: null })
    auth.login.mockResolvedValue({ status: 'MFA_REQUIRED', challengeId: 'c1', maskedDestination: 'app' })
    auth.verifyTotp.mockResolvedValue(authenticated)
    auth.permissions.mockResolvedValue(permissions())

    const session = useSessionStore()
    await session.login({ username: 'demo.hr', password: 'Demo!2026Synthetic' })
    await session.verifyTotp('123456')

    expect(auth.permissions).toHaveBeenCalledTimes(1)
    expect(session.canPage('hr-employees')).toBe(true)
  })
})
