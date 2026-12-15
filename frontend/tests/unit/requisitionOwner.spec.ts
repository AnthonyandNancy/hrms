import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourcePost: resource.post,
  resourcePatch: resource.patch,
}))

import RequisitionFormDrawer from '@/modules/talent/recruiting/components/RequisitionFormDrawer.vue'
import { useSessionStore } from '@/stores/session'
import {
  createRequisition,
  listRequisitions,
  normaliseRequisition,
  updateRequisition,
  type RequisitionInput,
  type RequisitionPatch,
} from '@/modules/talent/recruiting/api'

enableAutoUnmount(afterEach)
afterEach(() => vi.useRealTimers())

// eslint-disable-next-line vue/one-component-per-file
const PickerStub = defineComponent({
  name: 'EmployeePicker',
  props: { modelValue: { type: Number, default: null }, asOf: { type: String, required: true } },
  emits: ['update:modelValue'],
  template: '<div data-testid="employee-picker" />',
})

// eslint-disable-next-line vue/one-component-per-file
const DepartmentPickerStub = defineComponent({
  name: 'DepartmentPicker',
  props: { modelValue: { type: Number, default: null } },
  emits: ['update:modelValue'],
  template: '<div data-testid="department-picker" />',
})

// eslint-disable-next-line vue/one-component-per-file
const PositionPickerStub = defineComponent({
  name: 'PositionPicker',
  template: '<div data-testid="position-picker" />',
})

// eslint-disable-next-line vue/one-component-per-file
const BusinessDatePickerStub = defineComponent({
  name: 'BusinessDatePicker',
  props: { modelValue: { type: String, default: '' } },
  emits: ['update:modelValue'],
  template: '<input data-testid="business-date-picker" :value="modelValue" />',
})

function rawRequisition(ownerEmploymentId: number | null = null): Record<string, unknown> {
  return {
    requisition_id: 11,
    requisition_no: 'REQ-2026-0011',
    title: '合成工程师',
    org_unit_id: 3,
    org_unit_name: '研发部',
    status: 'APPROVED',
    headcount: 2,
    budget_minor: 1234567,
    budget_currency: 'CNY',
    target_start_date: '2027-01-15',
    opened_at: null,
    case_id: null,
    owner_employment_id: ownerEmploymentId,
  }
}

async function mountDrawer(
  props: Partial<InstanceType<typeof RequisitionFormDrawer>['$props']> = {},
  timezone = 'Asia/Shanghai',
) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().principal = {
    userId: 900,
    employmentId: 999,
    displayName: '合成管理员',
    email: 'owner-actor@example.invalid',
    employmentNo: 'SYNTH-ACTOR-999',
    jobTitle: '合成职位',
    orgName: '合成部门',
    initials: '合',
    isPrivileged: false,
    hasMfa: false,
    authVersion: 1,
    tenantTimezone: timezone,
  }
  const wrapper = mount(RequisitionFormDrawer, {
    props: { modelValue: true, ...props },
    global: {
      plugins: [pinia, ElementPlus],
      stubs: {
        EmployeePicker: PickerStub,
        DepartmentPicker: DepartmentPickerStub,
        PositionPicker: PositionPickerStub,
        BusinessDatePicker: BusinessDatePickerStub,
      },
    },
  })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.patch.mockReset()
})

describe('requisition owner API boundary', () => {
  it('normalises an employment owner', () => {
    expect(normaliseRequisition(rawRequisition(77)).ownerEmploymentId).toBe(77)
  })

  it('preserves an explicit null owner', () => {
    expect(normaliseRequisition(rawRequisition(null)).ownerEmploymentId).toBeNull()
  })

  it('does not invent an owner for a legacy row without the field', () => {
    const row = rawRequisition()
    delete row.owner_employment_id
    expect(normaliseRequisition(row).ownerEmploymentId).toBeNull()
  })

  it.each([77, null])('sends the explicit owner %s on create and reads it back', async (ownerEmploymentId) => {
    resource.post.mockResolvedValue(rawRequisition(ownerEmploymentId))

    const created = await createRequisition({
      org_unit_id: 3,
      requisition_no: 'REQ-2026-0011',
      title: '合成工程师',
      headcount: 2,
      budget_minor: 1234567,
      budget_currency: 'CNY',
      target_start_date: '2027-01-15',
      owner_employment_id: ownerEmploymentId,
    })

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/recruitment/requisitions',
      expect.objectContaining({ owner_employment_id: ownerEmploymentId }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(created.ownerEmploymentId).toBe(ownerEmploymentId)
  })

  it.each([88, null])('sends the owner patch %s and reads it back', async (ownerEmploymentId) => {
    resource.patch.mockResolvedValue(rawRequisition(ownerEmploymentId))

    const updated = await updateRequisition(11, { owner_employment_id: ownerEmploymentId })
    expect(resource.patch).toHaveBeenLastCalledWith(
      '/v1/recruitment/requisitions/11',
      { owner_employment_id: ownerEmploymentId },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(updated.ownerEmploymentId).toBe(ownerEmploymentId)
  })

  it('keeps an omitted patch owner omitted instead of clearing it', async () => {
    resource.patch.mockResolvedValue(rawRequisition(88))

    const updated = await updateRequisition(11, { title: '保留负责人' })
    expect(resource.patch).toHaveBeenLastCalledWith(
      '/v1/recruitment/requisitions/11',
      { title: '保留负责人' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(updated.ownerEmploymentId).toBe(88)
  })

  it('preserves the owner in a cold list read with unchanged list filters', async () => {
    resource.get.mockResolvedValue({ items: [rawRequisition(77)], page: 2, page_size: 20, total: 21 })

    const result = await listRequisitions({ status: 'APPROVED', search: '合成' }, 2, 20)

    expect(result.items[0]?.ownerEmploymentId).toBe(77)
    expect(result).toMatchObject({ page: 2, pageSize: 20, total: 21 })
    expect(resource.get).toHaveBeenCalledExactlyOnceWith('/v1/recruitment/requisitions', {
      status: 'APPROVED', search: '合成', page: 2, page_size: 20,
    })
  })
})

describe('requisition owner form chain', () => {
  it('posts the selected owner from the real drawer confirmation path', async () => {
    resource.post.mockResolvedValue(rawRequisition(77))
    const save = vi.fn((input: RequisitionInput | RequisitionPatch) => createRequisition(input as RequisitionInput))
    const wrapper = await mountDrawer({ onSave: save })

    await wrapper.get('[data-testid="requisition-title"]').setValue('合成测试工程师')
    wrapper.findComponent({ name: 'DepartmentPicker' }).vm.$emit('update:modelValue', 3)
    wrapper.findComponent({ name: 'EmployeePicker' }).vm.$emit('update:modelValue', 77)
    await wrapper.get('[data-testid="requisition-save"]').trigger('click')
    await flushPromises()

    expect(save).toHaveBeenCalledWith(expect.objectContaining({ owner_employment_id: 77 }))
    expect(resource.post).toHaveBeenCalledExactlyOnceWith(
      '/v1/recruitment/requisitions',
      expect.objectContaining({ owner_employment_id: 77 }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it.each(['untouched', 'cleared'])('creates with a %s null owner without defaulting to the acting employment', async (state) => {
    resource.post.mockResolvedValue(rawRequisition(null))
    const wrapper = await mountDrawer({ onSave: (input) => createRequisition(input as RequisitionInput) })
    await wrapper.get('[data-testid="requisition-title"]').setValue('合成无负责人岗位')
    wrapper.getComponent(DepartmentPickerStub).vm.$emit('update:modelValue', 3)
    const picker = wrapper.getComponent(PickerStub)
    expect(picker.props('modelValue')).toBeNull()
    if (state === 'cleared') {
      picker.vm.$emit('update:modelValue', 77)
      await flushPromises()
      picker.vm.$emit('update:modelValue', null)
    }
    await wrapper.get('[data-testid="requisition-save"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledExactlyOnceWith(
      '/v1/recruitment/requisitions',
      expect.objectContaining({ owner_employment_id: null }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(resource.patch).not.toHaveBeenCalled()
  })

  it.each([88, 77, null])('hydrates the saved edit owner and persists the selected value %s', async (ownerEmploymentId) => {
    resource.patch.mockResolvedValue(rawRequisition(ownerEmploymentId))
    const save = vi.fn((input: RequisitionPatch) => updateRequisition(11, input))
    const wrapper = await mountDrawer({
      mode: 'edit',
      requisition: normaliseRequisition(rawRequisition(88)),
      onSave: save,
    })
    await flushPromises()

    const picker = wrapper.findComponent({ name: 'EmployeePicker' })
    expect(picker.props('modelValue')).toBe(88)
    if (ownerEmploymentId !== 88) picker.vm.$emit('update:modelValue', ownerEmploymentId)
    await wrapper.get('[data-testid="requisition-save"]').trigger('click')
    await flushPromises()

    expect(save).toHaveBeenCalledWith(expect.objectContaining({ owner_employment_id: ownerEmploymentId }))
    expect(resource.patch).toHaveBeenCalledExactlyOnceWith(
      '/v1/recruitment/requisitions/11',
      expect.objectContaining({ owner_employment_id: ownerEmploymentId }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(resource.post).not.toHaveBeenCalled()
  })

  it('uses the company business day for owner validation rather than the target start date', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-13T02:00:00Z'))
    const wrapper = await mountDrawer({}, 'Pacific/Honolulu')
    const picker = wrapper.getComponent(PickerStub)
    expect(picker.props('asOf')).toBe('2026-12-12')

    wrapper.getComponent(BusinessDatePickerStub).vm.$emit('update:modelValue', '2027-01-15')
    await flushPromises()

    expect(picker.props('asOf')).toBe('2026-12-12')
    expect(wrapper.getComponent(DepartmentPickerStub).attributes('as-of')).toBe('2027-01-15')
  })

  it('refreshes the owner business day when a drawer is reopened without retaining a selected owner', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-13T02:00:00Z'))
    const wrapper = await mountDrawer()
    wrapper.getComponent(PickerStub).vm.$emit('update:modelValue', 77)
    await wrapper.setProps({ modelValue: false })
    vi.setSystemTime(new Date('2026-12-14T02:00:00Z'))
    await wrapper.setProps({ modelValue: true })

    expect(wrapper.getComponent(PickerStub).props('asOf')).toBe('2026-12-14')
    expect(wrapper.getComponent(PickerStub).props('modelValue')).toBeNull()
  })
})
