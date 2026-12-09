import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.fn()
const post = vi.fn()
const patch = vi.fn()
const put = vi.fn()
const deleteRequest = vi.fn()

vi.mock('axios', () => ({
  default: {
    create: () => ({
      get,
      post,
      patch,
      put,
      delete: deleteRequest,
      interceptors: { request: { use: vi.fn() } },
    }),
  },
}))

import { ApiError } from '@/api/errors'
import { registerErrorToast, resetErrorToastForTests } from '@/api/errorToast'
import { resourceDelete, resourceGet, resourcePost, resourcePatch, resourcePut } from '@/api/resourceClient'

const sodReason = 'SOD_RISK_NOT_ACKNOWLEDGED'
const sodMessage = 'This replacement creates a separation-of-duties risk. Confirm to proceed.'
const sodRisks = [{ pair: ['iam.audit.read', 'iam.binding.manage'], kind: 'CUMULATIVE' }]
const shouldSuppressSodToast = (error: ApiError) => error.status === 422
  && error.code === 'VALIDATION_FAILED' && error.serverReason === sodReason
const roleBindingPath = '/v1/users/12/role-bindings'

describe('resource client path normalisation', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue({ data: { data: { ok: true } } })
    post.mockReset().mockResolvedValue({ data: { data: { ok: true } } })
    patch.mockReset().mockResolvedValue({ data: { data: { ok: true } } })
    deleteRequest.mockReset().mockResolvedValue({ data: { data: { ok: true } } })
    put.mockReset()
    resetErrorToastForTests()
  })

  afterEach(resetErrorToastForTests)

  it('strips a leading /v1 so the axios base URL is not duplicated', async () => {
    await resourceGet('/v1/me/permissions')
    expect(get).toHaveBeenCalledWith('/me/permissions', expect.any(Object))
  })

  it('keeps paths that are already relative to the API base', async () => {
    await resourceGet('/time/leave/types')
    expect(get).toHaveBeenCalledWith('/time/leave/types', expect.any(Object))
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

    expect(deleteRequest).toHaveBeenCalledWith('/system/pages/hr-draft', {
      data: { expected_version: 4, catalog_version: 12 },
      headers: { 'Idempotency-Key': 'delete-draft' },
    })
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
