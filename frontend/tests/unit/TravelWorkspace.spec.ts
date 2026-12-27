/* eslint-disable vue/one-component-per-file */
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import ElementPlus from 'element-plus'
import { defineComponent } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import TravelWorkspacePage from '@/modules/time/travel/pages/TravelWorkspacePage.vue'
import {
  formatMoney,
  normaliseTravelRequest,
  parseMinorUnitsInput,
  type TravelRequest,
} from '@/modules/time/travel/api'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: (...args: unknown[]) => resource.get(...args),
  resourcePost: (...args: unknown[]) => resource.post(...args),
}))

function withUiPermission(operations = ['read','create','update','approve','publish'] as string[]): void {
  useSessionStore().uiBusinessPermissions = [{ permission_key: 'time.travel', page_code: 'travel', operations }]
}

// Element Plus wrappers retain the caller-provided data-testid on their outer
// element. These test-only stubs keep native-control interaction semantics
// while forwarding attributes and v-model so tests do not depend on internals.
const NativeInputStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: { type: [String, Number], default: '' } },
  emits: ['update:modelValue', 'change'],
  setup(_props, { emit }) {
    return {
      onInput: (event: Event) => emit('update:modelValue', (event.target as HTMLInputElement).value),
      onChange: (event: Event) => emit('change', (event.target as HTMLInputElement).value),
    }
  },
  template: `<input v-bind="$attrs" :value="modelValue" @input="onInput" @change="onChange" />`,
})

const NativeSelectStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: { type: [String, Number], default: '' } },
  emits: ['update:modelValue', 'change'],
  setup(_props, { emit }) {
    return {
      onChange: (event: Event) => {
        const value = (event.target as HTMLSelectElement).value
        emit('update:modelValue', value)
        emit('change', value)
      },
    }
  },
  template: `<select v-bind="$attrs" :value="modelValue" @change="onChange"><slot /></select>`,
})

const NativeOptionStub = defineComponent({
  props: { value: { type: [String, Number], default: '' }, label: { type: String, default: '' } },
  template: `<option :value="value">{{ label }}</option>`,
})

const NativeTreeSelectStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: { type: Number, default: null }, data: { type: Array, default: () => [] } },
  emits: ['update:modelValue', 'visible-change'],
  template: `<div v-bind="$attrs" @click="$emit('visible-change', true)"></div>`,
})

const WorkspaceTabsStub = defineComponent({
  inheritAttrs: false,
  props: { tabs: { type: Array, default: () => [] }, modelValue: { type: String, default: '' } },
  emits: ['update:modelValue'],
  template: `<nav v-bind="$attrs"><button v-for="tab in tabs" :key="tab.key" :data-testid="'travel-tab-' + tab.key" :aria-selected="modelValue === tab.key" @click="$emit('update:modelValue', tab.key)">{{ tab.label }}</button></nav>`,
})

const OverlayStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: Boolean, title: String },
  emits: ['update:modelValue'],
  template: `<div v-if="modelValue" v-bind="$attrs" class="el-overlay-stub" role="dialog"><h2 v-if="title">{{ title }}</h2><slot /><slot name="footer" /></div>`,
})

const ALL_CAPABILITIES = [
  'time.travel.read',
  'time.travel.request',
  'time.travel.approve',
  'time.travel.policy.read',
  'time.travel.policy.manage',
  'time.travel.expense',
  'time.travel.expense.manage',
  'time.travel.report.read',
]

function travelRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    travel_id: 12,
    employment_id: 21,
    from_date: '2026-12-01',
    to_date: '2026-12-03',
    destination: '苏州',
    purpose: 'Synthetic customer onsite support',
    status: 'PENDING_APPROVAL',
    case_id: 61,
    case_no: 'CASE-2026-0061',
    application_status: 'SUBMITTED',
    change: null,
    attendance_link: null,
    ...overrides,
  }
}

function policyRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 3,
    city_tier: 'A',
    hotel_cap_cents: 55000,
    transport_cap_cents: 30000,
    effective_from: '2026-01-01',
    version: 2,
    status: 'PUBLISHED',
    ...overrides,
  }
}

function expenseRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 22,
    travel_id: 12,
    employment_id: 21,
    category: 'TRANSPORT',
    amount_cents: 123456,
    currency: 'CNY',
    receipt_file_id: null,
    status: 'CLAIMED',
    payment_status: 'CLAIM_ONLY',
    note: 'Synthetic rail ticket',
    claimed_at: '2026-11-27T02:00:00Z',
    ...overrides,
  }
}

function reportRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    month: '2026-12',
    department_id: 9,
    employment_count: 2,
    approved_trips: 3,
    pending_trips: 1,
    rejected_trips: 0,
    cancelled_trips: 0,
    completed_trips: 0,
    approved_days: 6,
    pending_days: 2,
    expense_cents: 123456,
    travel_ids: [12],
    detail_path: '/travel?tab=reports&travel_id=12',
    ...overrides,
  }
}

function installReads(): void {
  resource.get.mockImplementation((path: string) => {
    if (path === '/v1/travel/requests/12') {
      return Promise.resolve(travelRow({ status: 'APPROVED', application_status: 'APPROVED' }))
    }
    if (path === '/v1/travel/requests') {
      return Promise.resolve({
        items: [travelRow({ status: 'APPROVED', application_status: 'APPROVED' })],
        page: 1,
        page_size: 20,
        total: 1,
        as_of: '2026-11-27',
        source_hash: 'a'.repeat(64),
        partial: false,
        partial_reason: null,
      })
    }
    if (path === '/v1/travel/policies') {
      return Promise.resolve({ items: [policyRow()], page: 1, page_size: 20, total: 1 })
    }
    if (path === '/v1/travel/expenses') {
      return Promise.resolve({ items: [expenseRow()], page: 1, page_size: 100, total: 1 })
    }
    if (path === '/v1/travel/reports/summary') {
      return Promise.resolve({
        rows: [reportRow()],
        total: 1,
        as_of: '2026-11-27',
        source_hash: 'b'.repeat(64),
      })
    }
    return Promise.resolve({ items: [] })
  })
}

async function mountTravel(
  path = '/travel',
  capabilities: string[] = ALL_CAPABILITIES,
  employmentId: number | null = 1,
): Promise<{ wrapper: ReturnType<typeof mount>; router: Router }> {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    capabilities,
    principal: employmentId === null ? null : { employmentId } as never,
  })

  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/travel', name: 'travel', component: { template: '<div />' } },
      { path: '/forbidden', name: 'forbidden', component: { template: '<div />' } },
      { path: '/login', name: 'login', component: { template: '<div />' } },
    ],
  })
  await router.push(path)
  await router.isReady()

  withUiPermission()


  const wrapper = mount(TravelWorkspacePage, {
    global: {
      components: { UiPermissionGate }, plugins: [pinia, router, ElementPlus],
      stubs: {
        ElButton: defineComponent({
          inheritAttrs: false,
          props: {
            type: { type: String, default: 'default' },
            nativeType: { type: String, default: 'button' },
            disabled: Boolean,
            loading: Boolean,
          },
          template: '<button v-bind="$attrs" :type="nativeType" :disabled="disabled || loading"><slot /></button>',
        }),
        ElInput: NativeInputStub,
        ElDatePicker: NativeInputStub,
        ElSelect: NativeSelectStub,
        ElOption: NativeOptionStub,
        ElDrawer: OverlayStub,
        ElDialog: OverlayStub,
        ElTreeSelect: NativeTreeSelectStub,
        WorkspaceTabs: WorkspaceTabsStub,
        'el-alert': { template: '<div><slot /></div>' },
        'el-pagination': { template: '<div />' },
        teleport: true,
      },
    },
  })

  return { wrapper, router }
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
})

  it('hides travel policy and approval tabs when only the entry is granted', async () => {
    const { wrapper } = await mountTravel('/travel')
    withUiPermission(['read'])
    await flushPromises()
    expect(wrapper.find('[data-testid="travel-tab-policies"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="travel-tab-approval"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('shows travel approval only with the exact approve operation', async () => {
    const { wrapper } = await mountTravel('/travel')
    withUiPermission(['read', 'approve'])
    await flushPromises()
    expect(wrapper.find('[data-testid="travel-tab-approval"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="travel-tab-policies"]').exists()).toBe(false)
    wrapper.unmount()
  })

describe('Travel workspace tabs and capability guards', () => {
  it('renders the four authorized tabs and hides approval without capability', async () => {
    installReads()
    const { wrapper } = await mountTravel('/travel?tab=reports', [
      'time.travel.read',
      'time.travel.request',
      'time.travel.policy.read',
      'time.travel.expense',
      'time.travel.report.read',
    ])
    await flushPromises()

    expect(wrapper.findAll('[data-testid^="travel-tab-"]')).toHaveLength(4)
    expect(wrapper.find('[data-testid="travel-tab-approval"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="travel-tab-reports"]').attributes('aria-selected')).toBe('true')
    expect(wrapper.find('[data-testid="travel-reports-panel"]').exists()).toBe(true)
    await wrapper.find('[data-testid="travel-report-from"]').setValue('2026-12-01')
    await wrapper.find('[data-testid="travel-report-to"]').setValue('2026-12-31')
    await wrapper.find('[data-testid="travel-report-filters"]').trigger('submit')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledWith('/v1/travel/reports/summary', { from: '2026-12-01', to: '2026-12-31' })
    expect(wrapper.find('[data-testid="travel-report-table"]').exists()).toBe(true)
  })

  it('renders all five tabs when every travel capability is granted', async () => {
    installReads()
    const { wrapper } = await mountTravel('/travel?tab=mine', ALL_CAPABILITIES)
    await flushPromises()

    expect(wrapper.findAll('[data-testid^="travel-tab-"]')).toHaveLength(5)
    expect(wrapper.find('[data-testid="travel-tab-approval"]').exists()).toBe(true)
  })

  it('falls back to the management ledger for an invalid tab query and shows a forbidden state without read', async () => {
    const fallback = await mountTravel('/travel?tab=unknown')
    await flushPromises()
    expect(fallback.wrapper.find('[data-testid="travel-tab-requests"]').exists()).toBe(true)

    resource.get.mockClear()
    const forbidden = await mountTravel('/travel?tab=reports', ['time.travel.request'])
    await flushPromises()
    expect(forbidden.wrapper.find('[data-testid="travel-forbidden"]').text()).toContain('无权查看出差')
    expect(forbidden.wrapper.find('[data-testid="travel-tabs"]').exists()).toBe(false)
    expect(resource.get).not.toHaveBeenCalled()
  })
})

describe('Travel report metadata lifecycle', () => {
  async function loadReport(wrapper: ReturnType<typeof mount>, from = '2026-12-01', to = '2026-12-31'): Promise<void> {
    await wrapper.get('[data-testid="travel-report-from"]').setValue(from)
    await wrapper.get('[data-testid="travel-report-to"]').setValue(to)
    await wrapper.get('[data-testid="travel-report-filters"]').trigger('submit')
    await flushPromises()
  }

  it('restores the neutral report state without requesting when reset removes the date range', async () => {
    installReads()
    const { wrapper } = await mountTravel('/travel?tab=reports')
    await flushPromises()

    await loadReport(wrapper)
    expect(wrapper.get('[data-testid="travel-report-as-of"]').text()).toContain('2026-11-27')
    expect(wrapper.get('[data-testid="travel-report-table"]').text()).toContain('2026-12')
    expect(wrapper.text()).toContain('1 行')

    const reset = wrapper.findAll('button').find((button) => button.text() === '重置')
    expect(reset).toBeTruthy()
    const requestsBeforeReset = resource.get.mock.calls.length
    await reset!.trigger('click')
    await flushPromises()

    expect(resource.get.mock.calls).toHaveLength(requestsBeforeReset)
    expect(wrapper.find('[data-testid="travel-report-as-of"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="travel-report-table"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="travel-report-load-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="travel-report-error"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="travel-report-empty"]').text()).toContain('所选期间没有出差记录')
    expect(wrapper.text()).toContain('0 行')
  })

  it('shows one filter validation message and recovers after reset and a valid query', async () => {
    installReads()
    const { wrapper } = await mountTravel('/travel?tab=reports')
    await flushPromises()
    const panel = wrapper.get('[data-testid="travel-reports-panel"]')
    const reportRequests = () => resource.get.mock.calls
      .filter(([path]) => path === '/v1/travel/reports/summary')
      .length

    await panel.get('[data-testid="travel-report-filters"]').trigger('submit')
    await flushPromises()

    expect(reportRequests()).toBe(0)
    expect(panel.findAll('[role="alert"]')).toHaveLength(1)
    expect(panel.get('[data-testid="travel-report-error"]').text()).toContain('请选择统计开始日期与结束日期')
    expect(panel.find('[data-testid="travel-report-load-error"]').exists()).toBe(false)

    const reset = panel.findAll('button').find((button) => button.text() === '重置')
    await reset!.trigger('click')
    await flushPromises()
    expect(panel.findAll('[role="alert"]')).toHaveLength(0)
    expect(panel.find('[data-testid="travel-report-empty"]').exists()).toBe(true)

    await panel.get('[data-testid="travel-report-from"]').setValue('2026-12-01')
    await panel.get('[data-testid="travel-report-to"]').setValue('2026-12-31')
    await panel.get('[data-testid="travel-report-filters"]').trigger('submit')
    await flushPromises()

    expect(reportRequests()).toBe(1)
    expect(panel.find('[data-testid="travel-report-table"]').exists()).toBe(true)
  })

  it('clears stale report metadata after failure and restores the new success metadata', async () => {
    let reportReads = 0
    resource.get.mockImplementation((path: string) => {
      if (path !== '/v1/travel/reports/summary') return Promise.resolve({ items: [] })
      reportReads += 1
      if (reportReads === 2) {
        return Promise.reject(new ApiError('INTERNAL', '合成出差统计失败', {
          status: 500,
          requestId: 'req-travel-report-stale',
        }))
      }
      if (reportReads === 3) {
        return Promise.resolve({
          rows: [reportRow({ month: '2027-01', approved_trips: 7 })],
          total: 4,
          as_of: '2027-01-31',
          source_hash: 'c'.repeat(64),
        })
      }
      return Promise.resolve({
        rows: [reportRow()],
        total: 1,
        as_of: '2026-11-27',
        source_hash: 'b'.repeat(64),
      })
    })
    const { wrapper } = await mountTravel('/travel?tab=reports')
    await flushPromises()

    await loadReport(wrapper)
    const firstMeta = wrapper.get('[data-testid="travel-report-as-of"]').text()
    expect(firstMeta).toContain('2026-11-27')
    expect(firstMeta).toContain('bbbbbbbbbbbb')

    await loadReport(wrapper)
    expect(wrapper.get('[data-testid="travel-report-load-error"]').text()).toContain('req-travel-report-stale')
    expect(wrapper.find('[data-testid="travel-report-as-of"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="travel-report-table"]').exists()).toBe(false)

    await loadReport(wrapper)
    const restoredMeta = wrapper.get('[data-testid="travel-report-as-of"]').text()
    expect(restoredMeta).toContain('2027-01-31')
    expect(restoredMeta).toContain('cccccccccccc')
    expect(restoredMeta).not.toContain('2026-11-27')
    expect(wrapper.text()).toContain('4 行')
  })
})

describe('Travel request ledger rendering', () => {
  it('renders the attendance link and the change projection from the server payload', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/travel/requests') {
        return Promise.resolve({
          items: [travelRow({
            status: 'APPROVED',
            application_status: 'APPROVED',
            attendance_link: {
              travel_id: 12,
              employment_id: 21,
              from_date: '2026-12-01',
              to_date: '2026-12-03',
              source_case_id: 61,
              status: 'ACTIVE',
              retired_at: null,
              retire_reason: null,
            },
            change: { change_id: 5, status: 'PENDING', case_id: 77, reason: 'Synthetic change' },
          })],
          page: 1,
          page_size: 20,
          total: 1,
        })
      }
      return Promise.resolve({ items: [] })
    })
    const { wrapper } = await mountTravel('/travel?tab=requests&employee=12')
    await flushPromises()

    expect(wrapper.find('[data-testid="travel-request-table"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="travel-attendance-link-12"]').text()).toContain('考勤关联生效')
    expect(wrapper.text()).toContain('已批准')
    expect(wrapper.text()).toContain('已通过')
  })

  it('reads the authorized ledger without a selected employee and opens detail by id', async () => {
    installReads()
    const { wrapper } = await mountTravel('/travel?tab=requests&travel_id=12')
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith('/v1/travel/requests/12')
    expect(resource.get.mock.calls.some(([path, params]) => (
      path === '/v1/travel/requests' && (params as Record<string, unknown>).view === 'team'
    ))).toBe(true)
    expect(wrapper.find('[data-testid="travel-detail-drawer"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="travel-subject"]').exists()).toBe(false)
  })

  it('fetches fresh detail facts when opening a list row', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/travel/requests') {
        return Promise.resolve({
          items: [travelRow({ destination: '列表旧目的地', status: 'APPROVED', application_status: 'APPROVED' })],
          page: 1,
          page_size: 20,
          total: 1,
        })
      }
      if (path === '/v1/travel/requests/12') {
        return Promise.resolve(travelRow({ destination: '详情新目的地', status: 'APPROVED', application_status: 'APPROVED' }))
      }
      return Promise.resolve({ items: [] })
    })

    const { wrapper } = await mountTravel('/travel?tab=requests&employee=12')
    await flushPromises()
    await wrapper.find('[data-testid="travel-detail-12"]').trigger('click')
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith('/v1/travel/requests/12')
    expect(wrapper.find('[data-testid="travel-detail-drawer"]').text()).toContain('详情新目的地')
    expect(wrapper.find('[data-testid="travel-detail-drawer"]').text()).not.toContain('列表旧目的地')
  })

  it('closes detail instead of showing stale list data when the detail read fails', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/travel/requests') {
        return Promise.resolve({
          items: [travelRow({ destination: '列表旧目的地', status: 'APPROVED', application_status: 'APPROVED' })],
          page: 1,
          page_size: 20,
          total: 1,
        })
      }
      if (path === '/v1/travel/requests/12') {
        return Promise.reject(new ApiError('INTERNAL', '详情读取失败', { status: 500, requestId: 'req-travel-detail' }))
      }
      return Promise.resolve({ items: [] })
    })

    const { wrapper } = await mountTravel('/travel?tab=requests&employee=12')
    await flushPromises()
    await wrapper.find('[data-testid="travel-detail-12"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="travel-detail-drawer"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="travel-requests-error"]').text()).toContain('req-travel-detail')
  })

  it('keeps the ledger filter separate from the registration employee', async () => {
    installReads()
    resource.post.mockResolvedValue(travelRow({ travel_id: 44 }))
    const { wrapper } = await mountTravel('/travel?tab=requests')
    await flushPromises()

    const ledgerPicker = wrapper.find('[data-testid="travel-employment-filter"]').findComponent({ name: 'EmployeePicker' })
    ledgerPicker.vm.$emit('update:modelValue', 21)
    await wrapper.find('[data-testid="travel-requests-filters"]').trigger('submit')
    await flushPromises()
    expect(resource.get.mock.calls.some(([path, params]) => (
      path === '/v1/travel/requests' && (params as Record<string, unknown>).employment_id === 21
    ))).toBe(true)

    await wrapper.find('[data-testid="travel-request-open"]').trigger('click')
    await flushPromises()
    const registration = wrapper.find('[data-testid="travel-request-employee"]').findComponent({ name: 'EmployeePicker' })
    registration.vm.$emit('update:modelValue', 88)
    await wrapper.find('[data-testid="travel-from-date"]').setValue('2026-12-10')
    await wrapper.find('[data-testid="travel-to-date"]').setValue('2026-12-12')
    await wrapper.find('[data-testid="travel-destination"]').setValue('南京')
    await wrapper.find('[data-testid="travel-purpose"]').setValue('Synthetic customer visit')
    await wrapper.find('[data-testid="travel-request-form"]').trigger('submit')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/travel/requests',
      expect.objectContaining({ employment_id: 88 }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('shows new-request feedback for a request drawer submission without a change id', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/travel/requests') {
        return Promise.resolve({
          items: [travelRow({ status: 'APPROVED', application_status: 'APPROVED' })],
          page: 1,
          page_size: 20,
          total: 1,
        })
      }
      return Promise.resolve({ items: [] })
    })
    resource.post.mockResolvedValue(travelRow({ status: 'PENDING_APPROVAL', application_status: 'SUBMITTED' }))
    const { wrapper } = await mountTravel('/travel?tab=requests')
    await flushPromises()

    await wrapper.find('[data-testid="travel-request-open"]').trigger('click')
    wrapper.find('[data-testid="travel-request-employee"]').findComponent({ name: 'EmployeePicker' }).vm.$emit('update:modelValue', 21)
    await wrapper.find('[data-testid="travel-from-date"]').setValue('2026-12-10')
    await wrapper.find('[data-testid="travel-to-date"]').setValue('2026-12-12')
    await wrapper.find('[data-testid="travel-destination"]').setValue('南京')
    await wrapper.find('[data-testid="travel-purpose"]').setValue('Synthetic customer visit')
    await wrapper.find('[data-testid="travel-request-form"]').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('出差申请已提交审批')
    expect(wrapper.text()).not.toContain('出差变更已提交审批')
  })

  it('sends server-side filters for the ledger and opens detail via travel_id', async () => {
    installReads()
    const { wrapper } = await mountTravel('/travel?tab=requests&travel_id=12&employee=12')
    await flushPromises()

    expect(wrapper.find('[data-testid="travel-detail-drawer"]').exists()).toBe(true)
    await wrapper.find('[data-testid="travel-detail-close"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="travel-detail-drawer"]').exists()).toBe(false)
  })
})

describe('Travel policy, approval and expense commands', () => {
  it('publishes a policy version with integer cents and an idempotency key', async () => {
    installReads()
    resource.post.mockResolvedValue(policyRow({ version: 3 }))
    const { wrapper } = await mountTravel('/travel?tab=policies')
    await flushPromises()

    await wrapper.find('[data-testid="travel-policy-publish"]').trigger('click')
    await wrapper.find('[data-testid="travel-policy-city-tier"]').setValue('B')
    await wrapper.find('[data-testid="travel-policy-effective-from"]').setValue('2026-07-01')
    await wrapper.find('[data-testid="travel-policy-hotel-cents"]').setValue('90000')
    await wrapper.find('[data-testid="travel-policy-transport-cents"]').setValue('35000')
    await wrapper.get('[data-testid="travel-policy-form"]').trigger('submit')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/travel/policies',
      {
        city_tier: 'B',
        hotel_cap_cents: 90000,
        transport_cap_cents: 35000,
        effective_from: '2026-07-01',
      },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(wrapper.text()).toContain('差旅政策版本已发布')
  })

  it('keeps an approved trip with a pending change in the approval queue', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/travel/requests') {
        return Promise.resolve({
          items: [travelRow({
            status: 'APPROVED',
            application_status: 'APPROVED',
            change: { change_id: 9, status: 'PENDING', case_id: 88, reason: 'Synthetic schedule change' },
          })],
          page: 1,
          page_size: 100,
          total: 1,
        })
      }
      return Promise.resolve({ items: [] })
    })
    const { wrapper } = await mountTravel('/travel?tab=approval')
    await flushPromises()

    expect(wrapper.find('[data-testid="travel-approval-row-12"]').exists()).toBe(true)
  })

  it('shows change approval feedback separately from new request approval', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/travel/requests') {
        return Promise.resolve({
          items: [travelRow({
            status: 'APPROVED',
            application_status: 'APPROVED',
            change: { change_id: 9, status: 'PENDING', case_id: 88, reason: 'Synthetic schedule change' },
          })],
          page: 1,
          page_size: 100,
          total: 1,
        })
      }
      return Promise.resolve({ items: [] })
    })
    resource.post.mockResolvedValue(travelRow({ status: 'APPROVED', application_status: 'APPROVED' }))
    const { wrapper } = await mountTravel('/travel?tab=approval')
    await flushPromises()

    await wrapper.find('[data-testid="travel-approve-start-12"]').trigger('click')
    await wrapper.find('[data-testid="travel-approve-12"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="travel-approval-success"]').text()).toContain('出差变更 #12 已批准')
  })

  it('approves through the workflow decision endpoint with the actor comment', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/travel/requests') {
        return Promise.resolve({
          items: [travelRow({ status: 'PENDING_APPROVAL', application_status: 'SUBMITTED' })],
          page: 1,
          page_size: 100,
          total: 1,
        })
      }
      return Promise.resolve({ items: [] })
    })
    resource.post.mockResolvedValue(travelRow({ status: 'APPROVED', application_status: 'APPROVED' }))
    const { wrapper } = await mountTravel('/travel?tab=approval')
    await flushPromises()

    await wrapper.find('[data-testid="travel-approve-start-12"]').trigger('click')
    await wrapper.find('[data-testid="travel-decision-comment-12"]').setValue('Synthetic approval')
    await wrapper.find('[data-testid="travel-approve-12"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/travel/requests/12/approve',
      { decision: 'APPROVE', comment: 'Synthetic approval' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('includes a nonblank reason and rotates the idempotency key when the reason changes', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/travel/requests') {
        return Promise.resolve({
          items: [travelRow({ status: 'PENDING_APPROVAL', application_status: 'SUBMITTED' })],
          page: 1,
          page_size: 100,
          total: 1,
        })
      }
      return Promise.resolve({ items: [] })
    })
    resource.post.mockRejectedValue(new ApiError('VALIDATION_FAILED', '审批理由需要更具体。', { status: 422 }))
    const { wrapper } = await mountTravel('/travel?tab=approval')
    await flushPromises()

    await wrapper.find('[data-testid="travel-approve-start-12"]').trigger('click')
    await wrapper.find('[data-testid="travel-decision-comment-12"]').setValue('Synthetic approval')
    const reasonInput = wrapper.find('[data-testid="travel-decision-reason-12"]')
    expect(reasonInput.attributes('maxlength')).toBe('2000')
    await reasonInput.setValue('Synthetic first approval reason')
    await wrapper.find('[data-testid="travel-approve-12"]').trigger('click')
    await flushPromises()

    await reasonInput.setValue('Synthetic revised approval reason')
    await wrapper.find('[data-testid="travel-approve-12"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenNthCalledWith(
      1,
      '/v1/travel/requests/12/approve',
      { decision: 'APPROVE', comment: 'Synthetic approval', reason: 'Synthetic first approval reason' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(resource.post).toHaveBeenNthCalledWith(
      2,
      '/v1/travel/requests/12/approve',
      { decision: 'APPROVE', comment: 'Synthetic approval', reason: 'Synthetic revised approval reason' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    const firstOptions = resource.post.mock.calls[0]?.[2] as { idempotencyKey?: string }
    const secondOptions = resource.post.mock.calls[1]?.[2] as { idempotencyKey?: string }
    expect(secondOptions.idempotencyKey).not.toBe(firstOptions.idempotencyKey)
  })

  it('registers expenses only as integer-cent claims', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/travel/requests') {
        return Promise.resolve({
          items: [travelRow({ status: 'APPROVED', application_status: 'APPROVED' })],
          page: 1,
          page_size: 100,
          total: 1,
        })
      }
      if (path === '/v1/travel/expenses') {
        return Promise.resolve({ items: [expenseRow()], page: 1, page_size: 100, total: 1 })
      }
      return Promise.resolve({ items: [] })
    })
    resource.post.mockResolvedValue(expenseRow({ id: 23, amount_cents: 5000, category: 'MEALS' }))
    const { wrapper } = await mountTravel('/travel?tab=expenses')
    await flushPromises()

    await wrapper.get('[data-testid="travel-expense-open"]').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="travel-expense-request"]').setValue('12')
    await wrapper.find('[data-testid="travel-expense-category"]').setValue('MEALS')
    await wrapper.find('[data-testid="travel-expense-amount-cents"]').setValue('12.34')
    await wrapper.find('[data-testid="travel-expense-form"]').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[data-testid="travel-expenses-error"]').text()).toContain('整数')
    expect(resource.post).not.toHaveBeenCalled()

    await wrapper.find('[data-testid="travel-expense-amount-cents"]').setValue('5000')
    await wrapper.find('[data-testid="travel-expense-form"]').trigger('submit')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/travel/expenses',
      { travel_id: 12, amount_cents: 5000, category: 'MEALS' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(wrapper.text()).toContain('¥1,234.56')
  })
})

describe('Travel change command', () => {
  it('submits a change with the reason and a stable idempotency key without mutating the row locally', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/travel/requests') {
        return Promise.resolve({
          items: [travelRow({ status: 'APPROVED', application_status: 'APPROVED' })],
          page: 1,
          page_size: 20,
          total: 1,
        })
      }
      return Promise.resolve({ items: [] })
    })
    resource.post.mockResolvedValue({
      change_id: 9,
      travel_id: 12,
      case_id: 88,
      change_status: 'PENDING',
      reason: 'Synthetic schedule change',
    })
    const { wrapper } = await mountTravel('/travel?tab=requests&employee=12')
    await flushPromises()

    await wrapper.find('[data-testid="travel-change-12"]').trigger('click')
    await wrapper.find('[data-testid="travel-change-reason"]').setValue('Synthetic schedule change')
    await wrapper.find('[data-testid="travel-request-form"]').trigger('submit')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/travel/requests/12/change',
      expect.objectContaining({
        from_date: '2026-12-01',
        to_date: '2026-12-03',
        destination: '苏州',
        reason: 'Synthetic schedule change',
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(wrapper.text()).toContain('出差变更已提交审批')
  })
})

describe('Travel API normalisation and money helpers', () => {
  it('normalises change and attendance link projections exactly as the server provides', () => {
    const request: TravelRequest = normaliseTravelRequest(travelRow({
      status: 'APPROVED',
      application_status: 'APPROVED',
      attendance_link: {
        travel_id: 12,
        employment_id: 21,
        from_date: '2026-12-01',
        to_date: '2026-12-03',
        source_case_id: 61,
        status: 'ACTIVE',
        retired_at: null,
        retire_reason: null,
      },
      change: {
        change_id: 5,
        status: 'PENDING',
        case_id: 77,
        reason: 'Synthetic schedule change',
      },
    }))

    expect(request.change).toEqual({
      changeId: 5,
      status: 'PENDING',
      caseId: 77,
      reason: 'Synthetic schedule change',
    })
    expect(request.attendanceLink?.status).toBe('ACTIVE')
  })

  it('formats integer cents and rejects decimal minor units', () => {
    expect(formatMoney(123456)).toBe('¥1,234.56')
    expect(formatMoney(5000, 'EUR')).toBe('€50.00')
    expect(parseMinorUnitsInput('5000')).toBe(5000)
    expect(parseMinorUnitsInput('12.34')).toBeNull()
  })

  it('renders an error state with the request id when the ledger read fails', async () => {
    resource.get.mockRejectedValue(new ApiError('INTERNAL', 'synthetic travel failure', {
      status: 500,
      requestId: 'req-travel-load',
    }))
    const { wrapper } = await mountTravel('/travel?tab=requests&employee=12')
    await flushPromises()

    expect(wrapper.find('[data-testid="travel-requests-error"]').text()).toContain('req-travel-load')
  })
})

describe('TravelWorkspace no-employment gating', () => {
  it('does not request self travel when the principal has no employment', async () => {
    const { wrapper } = await mountTravel('/travel', ['time.travel.read'], null)
    await flushPromises()

    // Management travel never substitutes the signed-in account; the scoped
    // team ledger is allowed without an employee and writes still require one.
    expect(wrapper.find('[data-testid="travel-subject"]').exists()).toBe(false)
    expect(resource.get).toHaveBeenCalledWith('/v1/travel/requests', expect.objectContaining({ view: 'team' }))
  })
})
