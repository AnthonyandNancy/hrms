import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/errors'

const http = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('axios', () => ({
  default: {
    create: () => ({ get: http.get, interceptors: { request: { use: vi.fn() } } }),
  },
}))

import { createHttpAdapter } from '@/api/http'

function mockMe(fields: Record<string, unknown>): void {
  http.get.mockImplementation((path: string) => {
    if (path === '/me') {
      return Promise.resolve({ data: { code: 'OK', data: {
        id: 17, company_name: '合成公司', username: 'synthetic-training-manager', email: null,
        employment_id: null, is_privileged: false, has_mfa: false, mfa_verified: false,
        auth_version: 1, roles: [], ...fields,
      } } })
    }
    if (path === '/auth/csrf') return Promise.resolve({ data: { code: 'OK', data: { csrf_token: 'synthetic-csrf' } } })
    return Promise.reject(new Error(`Unexpected bootstrap request ${path}`))
  })
}

describe('company timezone session bootstrap', () => {
  beforeEach(() => { http.get.mockReset() })

  it.each(['America/New_York', 'UTC'])('maps /me tenant_timezone %s to the existing principal field', async (zone) => {
    mockMe({ tenant_timezone: zone })
    const session = await createHttpAdapter().auth.bootstrap()
    expect(session.principal?.tenantTimezone).toBe(zone)
    expect(http.get.mock.calls.map(([path]) => path)).toEqual(['/me', '/auth/csrf'])
  })

  it.each([undefined, null, '', 'Mars/Olympus'])('rejects missing or invalid timezone %s with a meaningful ApiError', async (zone) => {
    mockMe(zone === undefined ? {} : { tenant_timezone: zone })
    const failure: unknown = await createHttpAdapter().auth.bootstrap().catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ApiError)
    expect(failure).toMatchObject({ code: 'INTERNAL', status: 502, message: expect.stringMatching(/公司.*时区|时区.*公司/) })
  })
})
