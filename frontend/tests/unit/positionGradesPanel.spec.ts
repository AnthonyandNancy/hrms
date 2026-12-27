import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ElementPlus from 'element-plus'
import { ApiError } from '@/api/errors'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourcePost: resource.post,
  resourcePatch: resource.patch,
  resourcePut: resource.put,
  resourceDelete: resource.delete,
}))

import PositionGradesPanel from '@/modules/people/positions/components/PositionGradesPanel.vue'

function page(items: unknown[]) {
  return {
    items,
    page: 1,
    page_size: 100,
    total: items.length,
    partial: false,
    partial_reason: null,
  }
}

function grade(id: number, code: string, name: string, level: number, active = true) {
  return { id, code, name, level, active }
}

function mountPanel(canManage = true) {
  return mount(PositionGradesPanel, {
    props: { asOf: '2026-11-27', canManage },
    global: { plugins: [ElementPlus] },
  })
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.patch.mockReset()
  resource.put.mockReset()
  resource.delete.mockReset()
  resource.get.mockResolvedValue(page([grade(1, 'P5', '专业五级', 5)]))
  resource.post.mockResolvedValue(grade(2, 'P6', '专业六级', 6))
})

describe('PositionGradesPanel Element Plus controls', () => {
  it('renders the catalogue through an Element Plus table and preserves row/edit test ids', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.get('[data-testid="position-grades-table"]').text()).toContain('专业五级')
    expect(wrapper.get('[data-testid="position-grade-row-P5"]').text()).toContain('P5')
    expect(wrapper.get('[data-testid="position-grade-edit-P5"]').text()).toContain('编辑')
    expect(wrapper.find('table').exists()).toBe(true)
  })

  it('creates a grade through Element Plus inputs inside the shared FormDialog', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.get('[data-testid="position-grade-create"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="position-grade-editor"]').text()).toContain('新增职级')
    await wrapper.get('[data-testid="position-grade-code"]').setValue('P6')
    await wrapper.get('[data-testid="position-grade-name"]').setValue('专业六级')
    await wrapper.get('[data-testid="position-grade-level"]').setValue('6')
    await wrapper.get('[data-testid="position-grade-save"]').trigger('click')
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith('/v1/positions/grades', expect.objectContaining({
      as_of: '2026-11-27',
      page: 1,
      page_size: 100,
    }))
    expect(resource.post).toHaveBeenCalledWith(
      '/v1/positions/grades',
      { code: 'P6', name: '专业六级', level: 6, active: true },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('keeps the editor open and reports server validation errors', async () => {
    resource.post.mockRejectedValueOnce(
      new ApiError('VALIDATION_FAILED', '提交内容未通过校验', {
        status: 422,
        fieldErrors: { code: ['职级代码已存在。'] },
      }),
    )
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.get('[data-testid="position-grade-create"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="position-grade-code"]').setValue('P5')
    await wrapper.get('[data-testid="position-grade-name"]').setValue('专业五级')
    await wrapper.get('[data-testid="position-grade-level"]').setValue('5')
    await wrapper.get('[data-testid="position-grade-save"]').trigger('click')
    await flushPromises()

    await vi.waitFor(() => {
      expect(wrapper.get('[data-testid="position-grade-editor"]').text()).toContain('职级代码已存在')
    })
    expect(wrapper.find('[data-testid="position-grade-editor"]').exists()).toBe(true)
  })
})
