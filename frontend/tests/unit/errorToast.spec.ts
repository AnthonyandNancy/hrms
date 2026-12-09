import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, errorCopy, translateHttpError } from '@/api/errors'
import { emitErrorToast, registerErrorToast, resetErrorToastForTests } from '@/api/errorToast'

describe('backend error toast', () => {
  beforeEach(() => {
    resetErrorToastForTests()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('emits the translated backend copy', () => {
    const seen: string[] = []
    registerErrorToast((message) => seen.push(message))

    emitErrorToast('数据状态已发生变化，请刷新后重试。')

    expect(seen).toEqual(['数据状态已发生变化，请刷新后重试。'])
  })

  it('deduplicates the same message inside the window but allows it later', () => {
    const seen: string[] = []
    registerErrorToast((message) => seen.push(message))

    emitErrorToast('数据状态已发生变化，请刷新后重试。')
    emitErrorToast('数据状态已发生变化，请刷新后重试。')
    expect(seen).toHaveLength(1)

    vi.advanceTimersByTime(2000)
    emitErrorToast('数据状态已发生变化，请刷新后重试。')
    expect(seen).toHaveLength(2)
  })

  it('keeps distinct messages visible for the same burst', () => {
    const seen: string[] = []
    registerErrorToast((message) => seen.push(message))

    emitErrorToast('你没有执行此操作的权限。如确需访问，请提交授权申请。')
    emitErrorToast('系统暂时无法完成该操作，请稍后重试并联系管理员。')

    expect(seen).toHaveLength(2)
  })

  it('translates ApiError status into user-facing copy', async () => {
    const { errorCopy } = await import('@/api/errors')
    expect(errorCopy(new ApiError('CONFLICT', 'raw server message'))).toBe('数据状态已发生变化，请刷新后重试。')
  })

  it('prefers the field-level validation message over the generic backend one', () => {
    const error = new ApiError('VALIDATION_FAILED', 'The given data was invalid.', {
      status: 422,
      requestId: 'req-1',
      fieldErrors: { code: ['部门编码已存在。'] },
      details: {},
    })

    expect(errorCopy(error)).toBe('部门编码已存在。')
  })

  it('maps an INTERNAL 500 to the localized retry copy', () => {
    const error = new ApiError('INTERNAL', 'An unexpected error occurred.', {
      status: 500,
      requestId: 'req-500',
      fieldErrors: {},
      details: {},
    })

    const copy = errorCopy(error)

    expect(copy).toContain('系统暂时无法完成该操作')
    expect(copy).not.toBe('')
  })

  it('emits a toast when a 500 response is translated', () => {
    const seen: string[] = []
    registerErrorToast((message) => seen.push(message))

    const error = new ApiError('INTERNAL', 'An unexpected error occurred.', {
      status: 500,
      requestId: 'req-500-emit',
      fieldErrors: {},
      details: {},
    })

    expect(() => translateHttpError(error)).toThrow()
    expect(seen).toHaveLength(1)
    expect(seen[0]).toContain('系统暂时无法完成该操作')
  })
})
