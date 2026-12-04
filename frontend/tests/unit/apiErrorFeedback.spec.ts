import { AxiosHeaders } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { errorCopy } from '@/api/errors'
import { createHttpAdapter } from '@/api/http'
import { resourceGet, setResourceClient } from '@/api/resourceClient'

const { get } = vi.hoisted(() => ({ get: vi.fn() }))

vi.mock('axios', async (importOriginal) => {
  const axios = await importOriginal<typeof import('axios')>()
  return {
    ...axios,
    default: {
      ...axios.default,
      create: () => ({ get, interceptors: { request: { use: vi.fn() } } }),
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
