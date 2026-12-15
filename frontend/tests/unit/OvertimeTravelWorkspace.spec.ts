/* eslint-disable vue/one-component-per-file */
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import ElementPlus from 'element-plus'
import { ApiError } from '@/api/errors'
import OvertimeRequestDrawer from '@/modules/time/overtime/components/OvertimeRequestDrawer.vue'
import OvertimeRecordTable from '@/modules/time/overtime/components/OvertimeRecordTable.vue'
import OvertimeTravelRequestDrawer from '@/modules/time/overtime/components/TravelRequestDrawer.vue'
import TimeTravelRequestDrawer from '@/modules/time/travel/components/TravelRequestDrawer.vue'
import TravelExpensePanel from '@/modules/time/overtime/components/TravelExpensePanel.vue'
import {
  approveOvertimeRequest,
  formatMinorUnits,
  type OvertimePolicy,
  type TravelExpense,
  type TravelRequest,
} from '@/modules/time/overtime/api'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: (...args: unknown[]) => resource.get(...args),
  resourcePost: (...args: unknown[]) => resource.post(...args),
}))

const POLICY: OvertimePolicy = {
  id: 1,
  version: 1,
  status: 'PUBLISHED',
  effectiveFrom: '2026-01-01',
  effectiveTo: '2026-12-31',
  timeUnitMinutes: 30,
  multiplier: '1.500000',
  allowPay: true,
  allowTimeoff: true,
  statutoryHolidayMultiplier: '3.000000',
  allocation: 'EMPLOYEE_CHOICE',
  rounding: 'HALF_UP',
  legalBasis: 'Synthetic policy',
  source: 'COMPANY_VERSION',
  note: '',
  publishedAt: '2026-01-01T00:00:00Z',
  retiredAt: null,
  retireReason: null,
}

function overtimeRequestRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 5,
    employment_id: 21,
    business_date: '2026-11-20',
    declared_minutes: 150,
    confirmed_minutes: null,
    status: 'APPROVED',
    reason: 'Synthetic release support',
    case_id: 31,
    overtime_record_id: null,
    recorded_at: '2026-11-20T10:00:00Z',
    allowed_actions: ['overtime.request.confirm'],
    ...overrides,
  }
}

function travelRequestRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    travel_id: 12,
    employment_id: 21,
    from_date: '2026-12-01',
    to_date: '2026-12-03',
    destination: '苏州',
    purpose: '合成客户现场支持',
    status: 'APPROVED',
    case_id: 61,
    case_no: 'CASE-2026-0061',
    application_status: 'APPROVED',
    ...overrides,
  }
}

function travelExpenseRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 22,
    travel_id: 12,
    employment_id: 21,
    category: 'TRANSPORT',
    amount_cents: 123456,
    currency: 'EUR',
    receipt_file_id: null,
    status: 'CLAIMED',
    payment_status: 'CLAIM_ONLY',
    note: 'Synthetic rail ticket',
    claimed_at: '2026-11-27T02:00:00Z',
    ...overrides,
  }
}

function travelExpense(id: number, amountCents: number, currency: string): TravelExpense {
  return {
    id,
    travelId: 12,
    employmentId: 21,
    category: 'TRANSPORT',
    amountCents,
    currency,
    receiptFileId: null,
    status: 'CLAIMED',
    paymentStatus: 'CLAIM_ONLY',
    note: 'Synthetic expense',
    claimedAt: '2026-11-27T02:00:00Z',
  }
}

function approvedTravelRequest(): TravelRequest {
  return {
    travelId: 12,
    employmentId: 21,
    fromDate: '2026-12-01',
    toDate: '2026-12-03',
    destination: '苏州',
    purpose: '合成客户现场支持',
    status: 'APPROVED',
    caseId: 61,
    caseNo: 'CASE-2026-0061',
    applicationStatus: 'APPROVED',
  }
}


// Render Element Plus controls as native form elements in jsdom. Production
// code still uses the real Element Plus components; this only makes their
// v-model contract directly exercisable.
const OverlayStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: Boolean, title: String },
  emits: ['update:modelValue', 'close'],
  template: `<div v-if="modelValue" v-bind="$attrs" role="dialog"><slot /><slot name="footer" /></div>`,
})

const NativeInputStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: { type: [String, Number], default: '' }, type: { type: String, default: 'text' } },
  emits: ['update:modelValue'],
  setup(_props, { emit }) {
    return {
      onInput: (event: Event) => {
        emit('update:modelValue', (event.target as HTMLInputElement).value)
      },
    }
  },
  template: `<input v-bind="$attrs" :type="type" :value="modelValue" @input="onInput" />`,
})

const NativeSelectStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: { type: [String, Number], default: '' } },
  emits: ['update:modelValue'],
  setup(_props, { emit }) {
    return {
      onChange: (event: Event) => {
        emit('update:modelValue', (event.target as HTMLSelectElement).value)
      },
    }
  },
  template: `<select v-bind="$attrs" :value="modelValue" @change="onChange"><slot /></select>`,
})

const NativeOptionStub = defineComponent({
  props: { value: { type: [String, Number], default: '' }, label: { type: String, default: '' }, disabled: Boolean },
  template: `<option :value="value" :disabled="disabled">{{ label }}<slot /></option>`,
})

function mountComponent(component: unknown, props: Record<string, unknown>) {
  return mount(component as never, {
    props: props as never,
    global: {
      plugins: [ElementPlus],
      stubs: {
        ElDrawer: OverlayStub,
        ElDialog: OverlayStub,
        ElInput: NativeInputStub,
        ElDatePicker: NativeInputStub,
        ElTimePicker: NativeInputStub,
        ElSelect: NativeSelectStub,
        ElOption: NativeOptionStub,
        teleport: true,
      },
    },
  })
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
})

describe('Overtime request drawer', () => {
  it('forwards optional administrator evidence through the dedicated Case decision facade', async () => {
    resource.post.mockResolvedValue(overtimeRequestRaw())
    const reason = 'Synthetic independent administrator review reason.'

    await approveOvertimeRequest(5, 'APPROVE', 'Synthetic approval.', 'overtime-approval-key', reason)

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/time/overtime/requests/5/approve',
      { decision: 'APPROVE', comment: 'Synthetic approval.', reason },
      { idempotencyKey: 'overtime-approval-key' },
    )
  })

  it('shows the applicable policy and submits planned time as integer declared minutes', async () => {
    resource.post.mockResolvedValue(overtimeRequestRaw())
    const wrapper = mountComponent(OvertimeRequestDrawer, { modelValue: true, policy: POLICY })
    await flushPromises()

    expect(wrapper.get('[data-testid="overtime-policy"]').text()).toContain('1.500000')
    expect(wrapper.get('[data-testid="overtime-policy"]').text()).toContain('法定节假日')

    wrapper.findComponent({ name: 'EmployeePicker' }).vm.$emit('update:modelValue', 21)
    await flushPromises()
    await wrapper.get('[data-testid="overtime-date"]').setValue('2026-11-20')
    await wrapper.get('[data-testid="overtime-start"]').setValue('18:00')
    await wrapper.get('[data-testid="overtime-end"]').setValue('20:30')
    await wrapper.get('[data-testid="overtime-reason"]').setValue('Synthetic release support')
    await wrapper.get('[data-testid="overtime-compensation"]').setValue('TIMEOFF')
    await wrapper.get('[data-testid="overtime-request-form"]').trigger('submit')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/time/overtime/requests',
      expect.objectContaining({
        business_date: '2026-11-20',
        declared_minutes: 150,
        reason: 'Synthetic release support',
        employment_id: 21,
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(wrapper.emitted('submitted')?.[0]?.[0]).toMatchObject({ status: 'APPROVED' })
  })

  it('sends the explicit subject employment_id when the drawer is used for management', async () => {
    resource.post.mockResolvedValue(overtimeRequestRaw())
    const wrapper = mountComponent(OvertimeRequestDrawer, { modelValue: true, policy: POLICY, subjectEmploymentId: 21 })
    await flushPromises()

    wrapper.findComponent({ name: 'EmployeePicker' }).vm.$emit('update:modelValue', 21)
    await flushPromises()
    await wrapper.get('[data-testid="overtime-date"]').setValue('2026-11-20')
    await wrapper.get('[data-testid="overtime-start"]').setValue('18:00')
    await wrapper.get('[data-testid="overtime-end"]').setValue('20:30')
    await wrapper.get('[data-testid="overtime-reason"]').setValue('Synthetic release support')
    await wrapper.get('[data-testid="overtime-request-form"]').trigger('submit')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/time/overtime/requests',
      expect.objectContaining({ employment_id: 21 }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('renders a server 422 inline and reuses the same idempotency key when retrying the same form', async () => {
    resource.post
      .mockRejectedValueOnce(
        new ApiError('VALIDATION_FAILED', '申报分钟数不合法。', {
          status: 422,
          requestId: 'req-overtime-422',
          fieldErrors: { declared_minutes: ['申报分钟数不合法。'] },
        }),
      )
      .mockResolvedValueOnce(overtimeRequestRaw())

    const wrapper = mountComponent(OvertimeRequestDrawer, { modelValue: true, policy: POLICY })
    await flushPromises()
    wrapper.findComponent({ name: 'EmployeePicker' }).vm.$emit('update:modelValue', 21)
    await flushPromises()
    await wrapper.get('[data-testid="overtime-date"]').setValue('2026-11-20')
    await wrapper.get('[data-testid="overtime-start"]').setValue('18:00')
    await wrapper.get('[data-testid="overtime-end"]').setValue('20:30')
    await wrapper.get('[data-testid="overtime-reason"]').setValue('Synthetic release support')
    await wrapper.get('[data-testid="overtime-request-form"]').trigger('submit')
    await flushPromises()

    const inline = wrapper.get('[data-testid="overtime-request-error"]')
    expect(inline.text()).toContain('申报分钟数不合法')
    expect(inline.text()).toContain('req-overtime-422')
    expect(wrapper.emitted('submitted')).toBeUndefined()

    await wrapper.get('[data-testid="overtime-request-form"]').trigger('submit')
    await flushPromises()

    const firstKey = resource.post.mock.calls[0]?.[2] as { idempotencyKey?: string }
    const secondKey = resource.post.mock.calls[1]?.[2] as { idempotencyKey?: string }
    expect(secondKey.idempotencyKey).toBe(firstKey.idempotencyKey)
    expect(wrapper.emitted('submitted')).toHaveLength(1)
  })
})

describe('Overtime confirmation and settlement', () => {
  it('settles a record only after explicit confirmation and retries with the same idempotency key', async () => {
    resource.post
      .mockRejectedValueOnce(
        new ApiError('VALIDATION_FAILED', '结算原因未通过校验。', {
          status: 422,
          requestId: 'req-settlement-422',
          fieldErrors: { reason: ['结算原因未通过校验。'] },
        }),
      )
      .mockResolvedValueOnce({
        settlement_id: 9,
        overtime_record_id: 7,
        employment_id: 21,
        method: 'TIMEOFF',
        minutes: 120,
        replayed: false,
      })
    const wrapper = mountComponent(OvertimeRecordTable, {
      records: [{
        id: 7,
        employmentId: 21,
        businessDate: '2026-11-20',
        minutes: 120,
        status: 'APPROVED',
        caseId: 31,
        settlementMethod: null,
        settlementId: null,
      }],
      canSettle: true,
    })
    await flushPromises()

    await wrapper.get('[data-testid="overtime-settle-7"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="overtime-settlement-method-7"]').setValue('TIMEOFF')
    await wrapper.get('[data-testid="overtime-settlement-reason-7"]').setValue('Synthetic time-off choice')
    expect(resource.post).not.toHaveBeenCalled()
    await wrapper.get('[data-testid="overtime-settlement-confirm-7"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('req-settlement-422')

    await wrapper.get('[data-testid="overtime-settlement-confirm-7"]').trigger('click')
    await flushPromises()

    expect(resource.post.mock.calls[0]?.[1]).toEqual({
      method: 'TIMEOFF',
      reason: 'Synthetic time-off choice',
    })
    const firstKey = resource.post.mock.calls[0]?.[2] as { idempotencyKey?: string }
    const secondKey = resource.post.mock.calls[1]?.[2] as { idempotencyKey?: string }
    expect(secondKey.idempotencyKey).toBe(firstKey.idempotencyKey)
    expect(wrapper.emitted('settled')).toHaveLength(1)
  })
})

describe('Travel requests and expenses', () => {
  it('uses the real time travel drawer label for a new request', async () => {
    const wrapper = mountComponent(TimeTravelRequestDrawer, { modelValue: true, mode: 'request' })
    await flushPromises()

    expect(wrapper.text()).toContain('员工')
    expect(wrapper.text()).not.toContain('{{ isChange ?')
  })

  it('uses the real time travel drawer label for a change', async () => {
    const wrapper = mountComponent(TimeTravelRequestDrawer, {
      modelValue: true,
      mode: 'change',
      request: approvedTravelRequest(),
    })
    await flushPromises()

    expect(wrapper.text()).toContain('出差员工')
    expect(wrapper.text()).not.toContain('{{ isChange ?')
  })

  it('formats API currency, rejects decimal minor units and keeps a stable key across a 422 retry', async () => {
    expect(formatMinorUnits(123456, 'EUR')).toBe('€1,234.56')
    expect(formatMinorUnits(4899, 'USD')).toBe('$48.99')
    expect(formatMinorUnits(4899, 'CNY')).toBe('¥48.99')

    resource.post
      .mockRejectedValueOnce(
        new ApiError('VALIDATION_FAILED', '金额必须是最小货币单位的整数。', {
          status: 422,
          requestId: 'req-expense-422',
          fieldErrors: { amount_cents: ['金额必须是最小货币单位的整数。'] },
        }),
      )
      .mockResolvedValueOnce(travelExpenseRaw({ id: 23, amount_cents: 5000, category: 'MEALS' }))

    const wrapper = mountComponent(TravelExpensePanel, {
      requests: [approvedTravelRequest()],
      expenses: [travelExpense(22, 123456, 'EUR')],
      currency: 'EUR',
      canSubmit: true,
      loading: false,
      error: '',
    })
    await flushPromises()

    expect(wrapper.text()).toContain('€1,234.56')
    await wrapper.get('[data-testid="travel-expense-request"]').setValue('12')
    await wrapper.get('[data-testid="travel-expense-category"]').setValue('MEALS')
    await wrapper.get('[data-testid="travel-expense-amount-cents"]').setValue('12.34')
    await wrapper.get('[data-testid="travel-expense-note"]').setValue('Synthetic meal')
    await wrapper.get('[data-testid="travel-expense-form"]').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[data-testid="travel-expense-validation"]').text()).toContain('整数')
    expect(resource.post).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="travel-expense-amount-cents"]').setValue('5000')
    await wrapper.get('[data-testid="travel-expense-form"]').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[data-testid="travel-expense-error"]').text()).toContain('req-expense-422')
    expect(wrapper.get('[data-testid="travel-expense-error"]').text()).toContain('金额必须是')
    expect(wrapper.emitted('submitted')).toBeUndefined()

    await wrapper.get('[data-testid="travel-expense-form"]').trigger('submit')
    await flushPromises()

    expect(resource.post.mock.calls[0]?.[1]).toEqual({
      travel_id: 12,
      amount_cents: 5000,
      category: 'MEALS',
      note: 'Synthetic meal',
    })
    const firstKey = resource.post.mock.calls[0]?.[2] as { idempotencyKey?: string }
    const secondKey = resource.post.mock.calls[1]?.[2] as { idempotencyKey?: string }
    expect(secondKey.idempotencyKey).toBe(firstKey.idempotencyKey)
    expect(wrapper.emitted('submitted')).toHaveLength(1)
  })

  it('shows a travel request 422 inline and reuses the same idempotency key on retry', async () => {
    resource.post
      .mockRejectedValueOnce(
        new ApiError('VALIDATION_FAILED', '出差日期不合法。', {
          status: 422,
          requestId: 'req-travel-422',
          fieldErrors: { to_date: ['出差日期不合法。'] },
        }),
      )
      .mockResolvedValueOnce(travelRequestRaw({ status: 'PENDING_APPROVAL' }))

    const wrapper = mountComponent(OvertimeTravelRequestDrawer, { modelValue: true, currency: 'CNY' })
    await flushPromises()
    await wrapper.get('[data-testid="travel-from-date"]').setValue('2026-12-10')
    await wrapper.get('[data-testid="travel-to-date"]').setValue('2026-12-12')
    await wrapper.get('[data-testid="travel-destination"]').setValue('南京')
    await wrapper.get('[data-testid="travel-purpose"]').setValue('Synthetic supplier review')
    await wrapper.get('[data-testid="travel-request-form"]').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[data-testid="travel-request-error"]').text()).toContain('req-travel-422')
    expect(wrapper.emitted('submitted')).toBeUndefined()

    await wrapper.get('[data-testid="travel-request-form"]').trigger('submit')
    await flushPromises()

    const firstKey = resource.post.mock.calls[0]?.[2] as { idempotencyKey?: string }
    const secondKey = resource.post.mock.calls[1]?.[2] as { idempotencyKey?: string }
    expect(secondKey.idempotencyKey).toBe(firstKey.idempotencyKey)
    expect(wrapper.emitted('submitted')).toHaveLength(1)
  })

  it('keeps planned estimated cost in the UI without inventing an unsupported transport field', async () => {
    resource.post.mockResolvedValue(travelRequestRaw({ status: 'PENDING_APPROVAL' }))
    const wrapper = mountComponent(OvertimeTravelRequestDrawer, { modelValue: true, currency: 'CNY' })
    await flushPromises()

    expect(wrapper.get('[data-testid="travel-estimated-disclosure"]').text()).toContain('接口')
    await wrapper.get('[data-testid="travel-from-date"]').setValue('2026-12-10')
    await wrapper.get('[data-testid="travel-to-date"]').setValue('2026-12-12')
    await wrapper.get('[data-testid="travel-destination"]').setValue('南京')
    await wrapper.get('[data-testid="travel-purpose"]').setValue('Synthetic supplier review')
    await wrapper.get('[data-testid="travel-estimated-cost-cents"]').setValue('88000')
    await wrapper.get('[data-testid="travel-request-form"]').trigger('submit')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/travel/requests',
      {
        from_date: '2026-12-10',
        to_date: '2026-12-12',
        destination: '南京',
        purpose: 'Synthetic supplier review',
      },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(JSON.stringify(resource.post.mock.calls[0]?.[1])).not.toContain('estimated')
  })
})
