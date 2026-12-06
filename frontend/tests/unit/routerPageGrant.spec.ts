import { describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { RouteLocationNormalized } from 'vue-router'
import { pageAccessGuard } from '@/router'
import { useSessionStore } from '@/stores/session'

vi.mock('@/api', () => ({
  getApi: () => ({ auth: { bootstrap: vi.fn(), permissions: vi.fn() } }),
}))

function route(
  meta: Record<string, unknown>,
  name = 'hr-employees',
  fullPath = '/hr/employees',
): RouteLocationNormalized {
  return {
    name,
    meta,
    query: {},
    fullPath,
  } as unknown as RouteLocationNormalized
}

function authenticate(options: { pages: string[]; capabilities: string[] }) {
  const session = useSessionStore()
  session.$patch({
    status: 'authenticated',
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
    capabilities: options.capabilities,
    pages: options.pages.map((pageCode) => ({ pageCode, path: '' })),
    accessiblePages: options.pages.map((pageCode) => ({
      page_code: pageCode,
      path: pageCode === 'account' ? '/account' : '',
      state: 'ACTIVE',
      menu_visible: true,
      order: 1,
      menu_label: pageCode,
    })),
  })
  return session
}

describe('router page and action gates', () => {
  it('forbids a page that has the action capability but no role page grant', async () => {
    setActivePinia(createPinia())
    const session = authenticate({ pages: ['employee-detail'], capabilities: ['people.employee.read'] })

    const result = await pageAccessGuard(
      route({ pageCode: 'hr-employees', capability: 'people.employee.read' }),
      session,
    )

    expect(result).toMatchObject({ name: 'forbidden', query: { reason: 'PAGE_NOT_GRANTED' } })
  })

  it('allows the server-projected page even when the client capability list is incomplete', async () => {
    setActivePinia(createPinia())
    const session = authenticate({ pages: ['hr-employees'], capabilities: [] })

    const result = await pageAccessGuard(
      route({ pageCode: 'hr-employees', capability: 'people.employee.read' }),
      session,
    )

    expect(result).toBe(true)
  })

  it('allows a page when both the page grant and action capability are present', async () => {
    setActivePinia(createPinia())
    const session = authenticate({ pages: ['hr-employees'], capabilities: ['people.employee.read'] })

    const result = await pageAccessGuard(
      route({ pageCode: 'hr-employees', capability: 'people.employee.read' }),
      session,
    )

    expect(result).toBe(true)
  })

  it('forbids the UI permission child route without its independent UI read grant', async () => {
    setActivePinia(createPinia())
    const session = authenticate({ pages: ['system-pages'], capabilities: ['iam.page.read'] })

    const result = await pageAccessGuard(
      route(
        {
          pageCode: 'system-pages',
          capability: 'iam.page.read',
          uiPermission: { permissionKey: 'platform.page-ui-permissions', operation: 'read' },
        },
        'system-page-ui-permissions',
        '/system/pages/hr-employees/permissions',
      ),
      session,
    )

    expect(result).toMatchObject({ name: 'forbidden', query: { reason: 'UI_PERMISSION_NOT_GRANTED' } })
  })

  it('redirects authenticated login and home routes to the first granted menu page', async () => {
    setActivePinia(createPinia())
    const session = authenticate({ pages: ['account'], capabilities: ['iam.session.manage'] })

    await expect(pageAccessGuard(route({ public: true }, 'login', '/login'), session)).resolves.toEqual({
      path: '/account',
    })
    await expect(pageAccessGuard(route({}, 'home', '/'), session)).resolves.toEqual({
      path: '/account',
    })
  })
})

describe('guard must never redirect a page to itself', () => {
  it('allows /forbidden even when no role grants the forbidden page', async () => {
    setActivePinia(createPinia())
    const session = authenticate({ pages: [], capabilities: [] })

    const result = await pageAccessGuard(route({ pageCode: 'forbidden', public: true }), session)

    expect(result).toBe(true)
  })

  it('allows /not-found even when no role grants the not-found page', async () => {
    setActivePinia(createPinia())
    const session = authenticate({ pages: [], capabilities: [] })

    const result = await pageAccessGuard(route({ pageCode: 'not-found', public: true }), session)

    expect(result).toBe(true)
  })

  it('turns an unauthorized page into PAGE_NOT_GRANTED exactly once', async () => {
    setActivePinia(createPinia())
    const session = authenticate({ pages: ['hr-employees'], capabilities: ['people.employee.read'] })

    const result = await pageAccessGuard(route({ pageCode: 'payroll', capability: 'payroll.run.read' }), session)

    expect(result).toMatchObject({ name: 'forbidden', query: { reason: 'PAGE_NOT_GRANTED' } })
    expect((result as { name: string }).name).not.toBe('payroll')
  })
})
