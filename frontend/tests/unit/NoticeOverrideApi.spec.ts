import { beforeEach, describe, expect, it, vi } from 'vitest'
import { decideNotice } from '@/modules/reporting/components/noticeApi'

const resource = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('@/api/resourceClient', () => ({ resourcePost: resource.post }))

beforeEach(() => resource.post.mockReset())

describe('notice administrator override request', () => {
  it('transmits a separate override reason without using the comment as a substitute', async () => {
    resource.post.mockResolvedValue({
      id: 7, title: 'Synthetic notice', body: 'Synthetic body', status: 'APPROVED',
      audience: 'ALL', approval_case_id: 31, application_status: 'APPROVED', notice_status: 'APPROVED',
    })

    await decideNotice(7, 'APPROVE', 'Synthetic comment', 'Synthetic independent override reason')

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/engagement/notices/7/decision',
      { action: 'APPROVE', comment: 'Synthetic comment', reason: 'Synthetic independent override reason' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('keeps assigned reviewer requests free of an unnecessary override reason', async () => {
    resource.post.mockResolvedValue({ id: 7, title: 'Synthetic notice', body: 'Synthetic body', status: 'REJECTED', audience: 'ALL' })

    await decideNotice(7, 'REJECT', 'Synthetic HR comment')

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/engagement/notices/7/decision', { action: 'REJECT', comment: 'Synthetic HR comment' }, expect.any(Object),
    )
  })
})
