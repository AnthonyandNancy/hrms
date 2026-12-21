import { AxiosError, AxiosHeaders } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, errorCopy } from '@/api/errors'
import { createHttpAdapter } from '@/api/http'
import { resourceGet, setResourceClient } from '@/api/resourceClient'

const { get, post, requestInterceptor } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  requestInterceptor: vi.fn(),
}))

vi.mock('axios', async (importOriginal) => {
  const axios = await importOriginal<typeof import('axios')>()
  return {
    ...axios,
    default: {
      ...axios.default,
     create: () => ({ get, post, interceptors: { request: { use: (handler: (config: unknown) => unknown) => requestInterceptor.mockImplementation(handler) } } }),
    },
  }
})

const readers = [
  ['resource client', () => resourceGet('/v1/health')],
  ['legacy adapter', () => createHttpAdapter().dashboard.getDashboard()],
] as const

describe.each(readers)('%s error feedback', (_name, read) => {
  afterEach(() => {
    get.mockReset()
    setResourceClient(null)
  })

  it.each([
    [401, 'UNAUTHENTICATED'],
    [419, 'CSRF_FAILED'],
    [429, 'RATE_LIMITED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [405, 'METHOD_NOT_ALLOWED'],
    [409, 'CONFLICT'],
    [422, 'VALIDATION_FAILED'],
    [500, 'INTERNAL'],
    [503, 'SERVICE_UNAVAILABLE'],
  ])('maps HTTP %s without an error envelope', async (status, code) => {
    get.mockRejectedValue({
      response: { status, headers: new AxiosHeaders({ 'X-Request-Id': 'header-request' }) },
    })
    await expect(read()).rejects.toMatchObject({ code, status, requestId: 'header-request' })
  })

  it('keeps the envelope reason and gives its request ID priority', async () => {
    get.mockRejectedValue({
      response: {
        status: 409,
        headers: new AxiosHeaders({ 'X-Request-Id': 'header-request' }),
        data: {
          code: 'CONFLICT',
          message: 'Approval node has no eligible assignee.',
          request_id: 'body-request',
          data: { reason: 'WORKFLOW_ASSIGNEE_UNRESOLVED' },
        },
      },
    })
    const error = await read().catch((reason: unknown) => reason)
    expect(error).toMatchObject({
      code: 'CONFLICT',
      requestId: 'body-request',
      serverReason: 'WORKFLOW_ASSIGNEE_UNRESOLVED',
    })
    expect(errorCopy(error)).toBe('当前审批节点没有可用审批人。请联系管理员检查审批配置后重试。')
  })
})


describe('HTTP login error boundary', () => {
  afterEach(() => { get.mockReset(); post.mockReset() })

  it.each([
    [401, 'UNAUTHENTICATED', '登录状态已失效，请重新登录后继续。'],
    [419, 'CSRF_FAILED', '会话安全校验失败，请刷新会话后重试。'],
    [429, 'RATE_LIMITED', '操作过于频繁，请稍后再试。'],
  ] as const)('translates login HTTP %s and retains the request ID without retry', async (status, code, copy) => {
    post.mockRejectedValue({ response: { status, headers: new AxiosHeaders({ 'X-Request-Id': 'login-header-request' }), data: { code, message: 'Transport text', request_id: 'login-body-request' } } })
    const error = await createHttpAdapter().auth.login({ username: 'synthetic.operator', password: 'Synthetic-Pass-2026!' }).catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status, code, requestId: 'login-body-request' })
    expect(errorCopy(error)).toBe(copy)
    expect(post).toHaveBeenCalledTimes(1)
    expect(get).not.toHaveBeenCalled()
  })

  it('translates login network errors without exposing Axios text', async () => {
    post.mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'))
    const error = await createHttpAdapter().auth.login({ username: 'synthetic.operator', password: 'Synthetic-Pass-2026!' }).catch((reason: unknown) => reason)
    expect(error).toMatchObject({ code: 'NETWORK_ERROR', status: 0, requestId: null })
    expect(errorCopy(error)).toBe('网络连接失败，请检查网络后重试。')
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('keeps the successful login identity and session flow', async () => {
    post.mockResolvedValue({ data: { data: { csrf_token: 'login-csrf', session: { absolute_expires_at: '2026-12-08T00:00:00Z' } } } })
    get.mockResolvedValue({ data: { data: { id: 12, username: 'synthetic.operator', employment_id: null, is_privileged: false, has_mfa: false, mfa_verified: false, auth_version: 3, company_name: '合成公司', tenant_timezone: 'Asia/Shanghai' } } })
    const result = await createHttpAdapter().auth.login({ username: ' Synthetic.Operator ', password: 'Synthetic-Pass-2026!' })
    expect(result).toMatchObject({ status: 'AUTHENTICATED', session: { authenticated: true, principal: { userId: 12, employmentId: null, authVersion: 3 }, csrfToken: 'login-csrf', sessionExpiresAt: '2026-12-08T00:00:00Z' } })
    expect(post).toHaveBeenCalledWith('/auth/login', { username: 'synthetic.operator', password: 'Synthetic-Pass-2026!' })
    expect(get).toHaveBeenCalledWith('/me')
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('keeps the MFA challenge union without reading identity', async () => {
    post.mockResolvedValue({ data: { data: { status: 'MFA_REQUIRED', challenge_id: 'challenge-1', masked_destination: 'TOTP' } } })
    await expect(createHttpAdapter().auth.login({ username: 'synthetic.operator', password: 'Synthetic-Pass-2026!' })).resolves.toEqual({ status: 'MFA_REQUIRED', challengeId: 'challenge-1', maskedDestination: 'TOTP' })
    expect(get).not.toHaveBeenCalled()
  })
})

describe('HTTP mutation idempotency boundary', () => {
  afterEach(() => {
    requestInterceptor.mockReset()
  })

  it('adds a key to business mutations while preserving explicit keys and excluding auth actions', () => {
    createHttpAdapter()

    const businessMutation = { method: 'post', url: '/users', headers: new AxiosHeaders() }
    const explicitKeyMutation = { method: 'put', url: '/roles/7', headers: new AxiosHeaders({ 'Idempotency-Key': 'caller-key' }) }
    const loginMutation = { method: 'post', url: '/auth/login', headers: new AxiosHeaders() }
    const readRequest = { method: 'get', url: '/users', headers: new AxiosHeaders() }

    requestInterceptor(businessMutation)
    requestInterceptor(explicitKeyMutation)
    requestInterceptor(loginMutation)
    requestInterceptor(readRequest)

    expect(businessMutation.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/)
    expect(explicitKeyMutation.headers.get('Idempotency-Key')).toBe('caller-key')
    expect(loginMutation.headers.has('Idempotency-Key')).toBe(false)
    expect(readRequest.headers.has('Idempotency-Key')).toBe(false)
  })
})
