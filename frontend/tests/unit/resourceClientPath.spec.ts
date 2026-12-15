import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/stores/session'

const client = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
  deleteRequest: vi.fn(),
  requestInterceptor: null as unknown,
}))

const { get, post, patch, put, deleteRequest } = client

vi.mock('axios', () => ({
  default: {
    create: () => ({
      get,
      post,
      patch,
      put,
      delete: deleteRequest,
      interceptors: {
        request: {
          use: (handler: unknown) => {
            client.requestInterceptor = handler
          },
        },
      },
    }),
  },
}))

import { ApiError } from '@/api/errors'
import { registerErrorToast, resetErrorToastForTests } from '@/api/errorToast'
import { resourceDelete, resourceGet, resourceGetBlob, resourcePost, resourcePatch, resourcePut, setResourceClient } from '@/api/resourceClient'

const sodReason = 'SOD_RISK_NOT_ACKNOWLEDGED'
const sodMessage = 'This replacement creates a separation-of-duties risk. Confirm to proceed.'
const sodRisks = [{ pair: ['iam.audit.read', 'iam.binding.manage'], kind: 'CUMULATIVE' }]
const shouldSuppressSodToast = (error: ApiError) => error.status === 422
  && error.code === 'VALIDATION_FAILED' && error.serverReason === sodReason
const roleBindingPath = '/v1/users/12/role-bindings'

describe('resource client path normalisation', () => {
  beforeEach(() => {
    setResourceClient(null)
    setActivePinia(createPinia())
    useSessionStore().$patch({ status: 'authenticated', csrfToken: 'csrf-synthetic-token' })
    client.requestInterceptor = null
    get.mockReset().mockResolvedValue({ data: { data: { ok: true } } })
    post.mockReset().mockResolvedValue({ data: { data: { ok: true } } })
    patch.mockReset().mockResolvedValue({ data: { data: { ok: true } } })
    put.mockReset()
    deleteRequest.mockReset().mockImplementation(
      (_path: string, config: { headers?: Record<string, unknown>; method?: string }) => {
        const headers = {
          ...(config.headers ?? {}),
          set(name: string, value: string) {
            Object.assign(this, { [name]: value })
          },
        }
        config.headers = headers
        config.method = 'delete'
        const interceptor = client.requestInterceptor as
          | ((request: typeof config) => typeof config)
          | null
        interceptor?.(config)
        return Promise.resolve({ data: { data: { ok: true } } })
      },
    )
    resetErrorToastForTests()
  })

  afterEach(() => {
    setResourceClient(null)
    resetErrorToastForTests()
  })

  it('strips a leading /v1 so the axios base URL is not duplicated', async () => {
    await resourceGet('/v1/me/permissions')
    expect(get).toHaveBeenCalledWith('/me/permissions', expect.any(Object))
  })

  it('keeps paths that are already relative to the API base', async () => {
    await resourceGet('/time/leave/types')
    expect(get).toHaveBeenCalledWith('/time/leave/types', expect.any(Object))
  })

  it('translates a safe JSON error envelope returned as a Blob', async () => {
    const toast = vi.fn()
    registerErrorToast(toast)
    const body = new Blob([JSON.stringify({
      code: 'CONFLICT',
      message: 'The export download limit has been reached.',
      data: { reason: 'EXPORT_DOWNLOAD_LIMIT_REACHED' },
      request_id: 'req-synthetic-export',
    })], { type: 'application/json' })
    const originalError = {
      response: {
        status: 409,
        headers: { 'content-type': 'application/json' },
        config: { url: '/reporting/exports/17/download' },
        data: body,
      },
    }
    get.mockRejectedValueOnce(originalError)

    await expect(resourceGetBlob('/reporting/exports/17/download')).rejects.toMatchObject({
      code: 'CONFLICT',
      status: 409,
      requestId: 'req-synthetic-export',
      serverReason: 'EXPORT_DOWNLOAD_LIMIT_REACHED',
    })
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('translates non-JSON Blob errors through the existing generic path', async () => {
    const toast = vi.fn()
    registerErrorToast(toast)
    const originalError = {
      response: {
        status: 409,
        headers: { 'content-type': 'text/csv' },
        data: new Blob(['not a JSON error'], { type: 'text/csv' }),
      },
    }
    get.mockRejectedValueOnce(originalError)

    await expect(resourceGetBlob('/reporting/exports/17/download')).rejects.toMatchObject({
      code: 'CONFLICT',
      status: 409,
      requestId: null,
    })
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('translates unreadable JSON Blob errors through the existing generic path', async () => {
    const toast = vi.fn()
    registerErrorToast(toast)
    const body = new Blob(['{}'], { type: 'application/json' })
    Object.defineProperty(body, 'text', { value: vi.fn().mockRejectedValueOnce(new Error('unreadable')) })
    const originalError = {
      response: {
        status: 409,
        headers: { 'content-type': 'application/json' },
        data: body,
      },
    }
    get.mockRejectedValueOnce(originalError)

    await expect(resourceGetBlob('/reporting/exports/17/download')).rejects.toMatchObject({
      code: 'CONFLICT',
      status: 409,
      requestId: null,
    })
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('translates malformed JSON Blob errors through the existing generic path', async () => {
    const toast = vi.fn()
    registerErrorToast(toast)
    const originalError = {
      response: {
        status: 409,
        headers: { 'content-type': 'application/json' },
        data: new Blob(['not-json'], { type: 'application/json' }),
      },
    }
    get.mockRejectedValueOnce(originalError)

    await expect(resourceGetBlob('/reporting/exports/17/download')).rejects.toMatchObject({
      code: 'CONFLICT',
      status: 409,
      requestId: null,
    })
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('translates an oversized JSON Blob without reading its contents', async () => {
    const toast = vi.fn()
    registerErrorToast(toast)
    const body = new Blob(['x'.repeat(64 * 1024 + 1)], { type: 'application/json' })
    const text = vi.fn()
    Object.defineProperty(body, 'text', { value: text })
    const originalError = {
      response: {
        status: 409,
        headers: { 'content-type': 'application/json' },
        data: body,
      },
    }
    get.mockRejectedValueOnce(originalError)

    await expect(resourceGetBlob('/reporting/exports/17/download')).rejects.toMatchObject({
      code: 'CONFLICT',
      status: 409,
    })
    expect(text).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('returns successful binary response bytes unchanged', async () => {
    const bytes = new Blob(['synthetic csv bytes'], { type: 'text/csv' })
    get.mockResolvedValueOnce({ data: bytes })

    await expect(resourceGetBlob('/reporting/exports/17/download')).resolves.toBe(bytes)
  })

  it('normalises writes and patches the same way', async () => {
    await resourcePost('/v1/time/leave/requests', {}, { idempotencyKey: 'k1' })
    await resourcePatch('/v1/positions/1', { name: 'x' })
    expect(post).toHaveBeenCalledWith('/time/leave/requests', {}, expect.any(Object))
    expect(patch).toHaveBeenCalledWith('/positions/1', { name: 'x' }, expect.any(Object))
  })

  it('sends DELETE request data and idempotency headers in Axios data/config shape', async () => {
    await resourceDelete(
      '/v1/system/pages/hr-draft',
      { body: { expected_version: 4, catalog_version: 12 }, idempotencyKey: 'delete-draft' },
    )

    expect(deleteRequest).toHaveBeenCalledWith('/system/pages/hr-draft', expect.objectContaining({
      data: { expected_version: 4, catalog_version: 12 },
      headers: expect.objectContaining({
        'Idempotency-Key': 'delete-draft',
        'X-CSRF-Token': 'csrf-synthetic-token',
        'X-Requested-With': 'XMLHttpRequest',
      }),
    }))
  })

  it('skips an opted-in SoD Toast without swallowing or changing the ApiError', async () => {
    const toast = vi.fn()
    registerErrorToast(toast)
    const fields = { acknowledge_sod_risk: [sodMessage] }
    const details = { reason: sodReason, risks: sodRisks, fields }
    put.mockRejectedValueOnce({ response: { status: 422, data: {
      code: 'VALIDATION_FAILED', message: 'The given data was invalid.',
      request_id: 'req-synthetic-sod', data: details,
    } } })

    const result = resourcePut(roleBindingPath, { acknowledge_sod_risk: false }, {
      idempotencyKey: 'synthetic-role-bindings', suppressErrorToast: shouldSuppressSodToast,
    })
    await expect(result).rejects.toBeInstanceOf(ApiError)
    await expect(result).rejects.toMatchObject({
      code: 'VALIDATION_FAILED', status: 422, serverReason: sodReason,
      requestId: 'req-synthetic-sod', fieldErrors: fields, details,
    })
    expect(toast).not.toHaveBeenCalled()
    expect(put).toHaveBeenCalledWith('/users/12/role-bindings', { acknowledge_sod_risk: false }, {
      headers: { 'Idempotency-Key': 'synthetic-role-bindings' },
    })
  })

  it.each([
    { name: 'default SoD', status: 422, code: 'VALIDATION_FAILED', reason: sodReason, optIn: false },
    { name: 'field validation', status: 422, code: 'VALIDATION_FAILED', reason: null, optIn: true },
    { name: 'forbidden', status: 403, code: 'FORBIDDEN', reason: sodReason, optIn: true },
    { name: 'version conflict', status: 409, code: 'CONFLICT', reason: 'USER_VERSION_CONFLICT', optIn: true },
    { name: 'wrong error code', status: 422, code: 'INTERNAL', reason: sodReason, optIn: true },
    { name: 'server failure', status: 500, code: 'INTERNAL', reason: null, optIn: true },
    { name: 'network failure', status: 0, code: 'NETWORK_ERROR', reason: null, optIn: true },
  ])('keeps the error Toast for $name', async ({ status, code, reason, optIn }) => {
    const toast = vi.fn()
    registerErrorToast(toast)
    const fields = reason === sodReason ? { acknowledge_sod_risk: [sodMessage] } : { reason: ['请输入变更原因。'] }
    put.mockRejectedValueOnce(status === 0 ? new Error('offline') : {
      response: { status, data: { code, request_id: 'req-synthetic-other', data: { reason, fields } } },
    })
    await expect(resourcePut(roleBindingPath, {}, optIn ? { suppressErrorToast: shouldSuppressSodToast } : {}))
      .rejects.toMatchObject({ status, code })
    expect(toast).toHaveBeenCalledTimes(1)
  })
})
