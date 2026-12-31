import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/stores/session'
import LeaveWorkspacePage from '@/modules/time/leave/pages/LeaveWorkspacePage.vue'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: (...args: unknown[]) => resource.get(...args),
  resourcePost: (...args: unknown[]) => resource.post(...args),
  resourcePatch: (...args: unknown[]) => resource.patch(...args),
}))

const balances = [
  {
    leaveTypeCode: 'ANNUAL',
    leaveTypeName: '年假',
    unit: 'DAY',
    granted: 10,
    used: 2,
    pending: 1,
    available: 7,
    asOf: '2026-11-25',
    leaveTypeId: 11,
    standardDayMinutes: 480,
    expiresOn: null,
  },
]

const types = {
  items: [
    {
      id: 11,
      code: 'ANNUAL',
      name: '年假',
      unit: 'DAY',
      is_statutory: false,
      is_annual: true,
      requires_attachment: false,
      allow_negative: false,
      status: 'ACTIVE',
      policy_version: 2,
      entitlement_minutes: 4800,
      version: 1,
    },
  ],
  page: 1,
  page_size: 20,
  total: 1,
}

const requests = {
  items: [
    {
      id: 33,
      caseId: 33,
      caseNo: 'CASE-000033',
      applicationStatus: 'APPROVED',
      effectStatus: 'APPLIED',
      employment_id: 1,
      actor_user_id: 10,
      leaveTypeId: 11,
      fromDate: '2026-12-01',
      toDate: '2026-12-02',
      minutes: 960,
      state: 'APPROVED',
    },
  ],
  total: 1,
}

const policies = {
  items: [
    {
      id: 5,
      leave_type_id: 11,
      leave_type_code: 'ANNUAL',
      leave_type_name: '年假',
      unit: 'DAY',
      version: 2,
      status: 'PUBLISHED',
      effective_from: '2027-01-01',
      effective_to: '2027-12-31',
      applies_to: { scope: 'COMPANY' },
      accrual: { mode: 'ANNUAL_FIXED', minutes_per_year: 4800 },
      carryover: null,
      min_notice_days: 0,
      max_consecutive_days: null,
      requires_attachment_over_days: null,
      allow_half_day: true,
      legal_basis: 'Synthetic policy.',
      published_at: '2026-11-25T00:00:00.000000Z',
      published_by: 10,
      retired_at: null,
      retire_reason: null,
    },
  ],
  page: 1,
  page_size: 20,
  total: 1,
}

function defaultGet(path: string): Promise<unknown> {
  if (path === '/v1/employees') {
    return Promise.resolve({
      items: [{
        employment_id: 2,
        employee_no: 'E0002',
        person_name: '代申请员工',
        status: 'ACTIVE',
        hire_date: '2026-01-01',
        current_assignment: { org_unit_id: 5, org_unit_name: '人事部', position_id: null, position_title: null },
      }],
      page: 1,
      page_size: 20,
      total: 1,
    })
  }
  if (path === '/v1/time/leave/balances') return Promise.resolve(balances)
  if (path === '/v1/time/leave/types') return Promise.resolve(types)
  if (path === '/v1/time/leave/requests') return Promise.resolve(requests)
  if (path === '/v1/time/leave/policies') return Promise.resolve(policies)
  return Promise.reject(new Error(`Unexpected GET ${path}`))
}

async function mountPage(capabilities: string[], initialPath = '/leave', employmentId: number | null = 1, anchor: 'MANAGED' | 'ORG_UNIT' | 'ORG_SUBTREE' | 'COMPANY' | 'SELF' = 'MANAGED'): Promise<ReturnType<typeof mount>> {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    capabilities,
    principal: { employmentId } as never,
    grants: capabilities.map((capability) => ({ capability, anchor_type: anchor, anchor_id: null, field_profile: 'P1_INTERNAL', purpose_code: 'HR', valid_from: '2026-01-01', valid_to: null, source_role: null, source_binding_key: 'synthetic' })),
  })
  useSessionStore().uiBusinessPermissions = [{ permission_key: 'time.leave', page_code: 'leave', operations: ['read','create','update','delete','approve'] }]
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/leave', name: 'leave', component: { template: '<div />' } },
      { path: '/login', name: 'login', component: { template: '<div />' } },
      { path: '/forbidden', name: 'forbidden', component: { template: '<div />' } },
    ],
  })
  await router.push(initialPath)
  await router.isReady()

  return mount(LeaveWorkspacePage, {
    global: {
      plugins: [pinia, router, ElementPlus],
    },
  })
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.patch.mockReset()
  resource.get.mockImplementation(defaultGet)
})

describe('Leave workspace seven-tab closure', () => {
  it('renders the permitted tabs and falls back to the ledger for an invalid tab', async () => {
    const wrapper = await mountPage(
      [
        'time.leave.read',
        'time.leave.request',
        'time.leave.request.cancel',
        'time.leave.ledger.read',
        'time.leave.type.manage',
        'time.leave.policy.manage',
        'time.leave.admin',
        'time.leave.request.on-behalf',
      ],
      '/leave?tab=unknown',
    )
    await flushPromises()

    expect(wrapper.get('[data-testid="leave-tab-requests"]').attributes('aria-selected')).toBe('true')
    for (const tab of ['requests', 'types', 'policies', 'balances', 'calendar', 'reports']) {
      expect(wrapper.find(`[data-testid="leave-tab-${tab}"]`).exists()).toBe(true)
    }
  })

  it('shows and selects the reports tab with the canonical leave read capability', async () => {
    const wrapper = await mountPage(['time.leave.read'], '/leave?tab=reports', null, 'COMPANY')
    await flushPromises()

    const reportsTab = wrapper.get('[data-testid="leave-tab-reports"]')
    expect(reportsTab.attributes('aria-selected')).toBe('true')
    expect(wrapper.get('section[aria-label="假期汇总"]').isVisible()).toBe(true)
  })

  it('hides configuration tabs while preserving the existing own-request tab', async () => {
    const wrapper = await mountPage(['time.leave.read'], '/leave?view=self', 1, 'SELF')
    await flushPromises()

    expect(wrapper.find('[data-testid="leave-tab-types"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="leave-tab-policies"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="leave-tab-requests"]').exists()).toBe(true)
  })

  it('renders real leave types and policy versions without raw JSON or technical codes', async () => {
    const wrapper = await mountPage(
      ['time.leave.read', 'time.leave.type.manage', 'time.leave.policy.manage', 'time.leave.policy.read'],
      '/leave?tab=policies',
    )
    await flushPromises()

    const policyPanel = wrapper.get('[data-testid="leave-policies-table"]')
    expect(policyPanel.text()).toContain('年假')
    expect(policyPanel.text()).toContain('按年固定额度')
    expect(policyPanel.text()).toContain('已发布')
    expect(policyPanel.text()).not.toContain('ANNUAL_FIXED')
    expect(policyPanel.text()).not.toContain('{')
    expect(policyPanel.text()).not.toContain('expiry_rule')
  })

  it('shows unconfigured state with a direct type-config path instead of four empty headers', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/time/leave/types') return Promise.resolve({ items: [], total: 0 })
      if (path === '/v1/time/leave/balances') return Promise.resolve([])
      if (path === '/v1/time/leave/requests') return Promise.resolve({ items: [], total: 0 })
      if (path === '/v1/time/leave/policies') return Promise.resolve({ items: [], total: 0 })
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })

    const wrapper = await mountPage(['time.leave.read', 'time.leave.type.manage'])
    await flushPromises()

    expect(wrapper.get('[data-testid="leave-unconfigured"]').text()).toContain('尚未配置假期类型')
  })

  it('requires an explicit subject before opening the on-behalf drawer', async () => {
    const wrapper = await mountPage(
      ['time.leave.read', 'time.leave.request.on-behalf', 'time.leave.admin'],
      '/leave?tab=requests',
    )
    await flushPromises()

    const openButton = wrapper.get('[data-testid="leave-on-behalf-open"]')
    expect(openButton.attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-testid="leave-form"]').exists()).toBe(false)

    await flushPromises()
    const beforeDraft = resource.get.mock.calls.length
    wrapper.findComponent({ name: 'EmployeePicker' }).vm.$emit('update:modelValue', 2)
    await flushPromises()
    // Picking a subject is draft-only; the search query applies it once.
    expect(resource.get.mock.calls.slice(beforeDraft).some(([path]) => path === '/v1/time/leave/balances')).toBe(false)
    await wrapper.get('[data-testid="leave-subject-search"]').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[data-testid="leave-on-behalf-open"]').attributes('disabled')).toBeUndefined()
  })

  it('clears the previous employee balances and requests when the managed subject changes', async () => {
    const wrapper = await mountPage(
      ['time.leave.read', 'time.leave.request.on-behalf', 'time.leave.admin'],
      '/leave?tab=requests',
    )
    await flushPromises()

    wrapper.findComponent({ name: 'EmployeePicker' }).vm.$emit('update:modelValue', 2)
    await flushPromises()
    await wrapper.get('[data-testid="leave-subject-search"]').trigger('submit')
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith(
      '/v1/time/leave/balances',
      expect.objectContaining({ employment_id: 2 }),
    )
    expect(resource.get).toHaveBeenCalledWith(
      '/v1/time/leave/requests',
      expect.objectContaining({ scope: 'all', employment_id: 2 }),
    )
    expect(wrapper.find('[data-testid="leave-request-33"]').exists()).toBe(true)

    const beforeClear = resource.get.mock.calls.length
    const picker = wrapper.findComponent({ name: 'EmployeePicker' })
    picker.vm.$emit('update:modelValue', null)
    await flushPromises()
    await wrapper.get('[data-testid="leave-subject-search"]').trigger('submit')
    await flushPromises()

    // Clearing the subject must not start a management read for the old
    // employee; any extra calls are picker/self-refresh reads, not leave data
    // for the previous subject.
    expect(resource.get.mock.calls.slice(beforeClear).some(([path, params]) => (
      path === '/v1/time/leave/balances'
      || path === '/v1/time/leave/requests'
    ) && (params as Record<string, unknown> | undefined)?.employment_id === 2)).toBe(false)
    // Clearing returns to the authorised scope-wide ledger; the important
    // invariant is that the previous employee id is not reused.
    expect(wrapper.findComponent({ name: 'EmployeePicker' }).props('modelValue')).toBeNull()
  })

  it('routes HTML never renders the seven folded leave URLs as menu points', async () => {
    const wrapper = await mountPage(['time.leave.read'], '/leave?tab=reports')
    await flushPromises()

    const text = wrapper.text()
    for (const oldPath of [
      '/leave/requests',
      '/leave/types',
      '/leave/policies',
      '/leave/balances',
      '/leave/calendar',
      '/leave/cancellations',
      '/leave/reports',
    ]) {
      expect(text).not.toContain(oldPath)
    }
  })
})


describe('Leave request business date filter', () => {
  it('omits as_of by default and sends the explicitly chosen business date on reload', async () => {
    const wrapper = await mountPage(['time.leave.read', 'time.leave.ledger.read'], '/leave', null, 'COMPANY')
    await flushPromises()

    const requestCalls = () => resource.get.mock.calls.filter(([path]) => path === '/v1/time/leave/requests')
    expect(requestCalls().length).toBeGreaterThan(0)
    expect(requestCalls().at(-1)?.[1]).toMatchObject({ scope: 'all' })
    expect(requestCalls().at(-1)?.[1]).not.toHaveProperty('as_of')

    const picker = wrapper.findAllComponents(BusinessDatePicker).find((item) => item.props('modelValue') === '')
    expect(picker).toBeTruthy()
    picker!.findComponent({ name: 'ElDatePicker' }).vm.$emit('update:modelValue', '2027-01-05')
    await flushPromises()

    expect(requestCalls().at(-1)?.[1]).toMatchObject({ scope: 'all', as_of: '2027-01-05' })
    wrapper.unmount()
  })
})

describe('Leave managed read subject application', () => {
  it('keeps existing nonmanagement requests visible on the default tab', async () => {
    const wrapper = await mountPage(['time.leave.read', 'time.leave.request.cancel'], '/leave?view=self', 1, 'SELF')
    await flushPromises()
    expect(wrapper.find('[data-testid="leave-request-33"]').isVisible()).toBe(true)
    expect(wrapper.get('[data-testid="leave-tab-requests"]').attributes('aria-selected')).toBe('true')
    wrapper.unmount()
  })

  it('preserves existing nonmanagement balances and linked-employment ledger on the balance tab', async () => {
    resource.get.mockImplementation((path: string) => path === '/v1/time/leave/ledger'
      ? Promise.resolve({ leave_type_code: 'ANNUAL', leave_type_name: '年假', unit: 'DAY', as_of: '2026-11-25', opening_minutes: 0, closing_minutes: 3360, entries: [] })
      : defaultGet(path))
    const wrapper = await mountPage(['time.leave.read', 'time.leave.ledger.read'], '/leave?tab=balances&view=self', 1, 'SELF')
    await flushPromises()
    const panel = wrapper.findAllComponents({ name: 'LeaveBalancePanel' })[0]!
    expect(panel.find('[data-testid="leave-balance-ANNUAL"]').exists()).toBe(true)
    expect(panel.text()).toContain('7 天 可用')
    expect(wrapper.find('[data-testid="leave-on-behalf-subject"]').exists()).toBe(false)
    await panel.findAll('button').find((button) => button.text() === '查看流水')!.trigger('click')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledWith('/v1/time/leave/ledger', { leave_type: 'ANNUAL', employment_id: 1 })
    wrapper.unmount()
  })

  it.each(['MANAGED', 'ORG_UNIT', 'ORG_SUBTREE', 'COMPANY'] as const)('allows %s read-only actors without employment to query an explicit subject', async (anchor) => {
    const wrapper = await mountPage(['time.leave.read', 'time.leave.ledger.read'], '/leave', null, anchor)
    await flushPromises()
    expect(wrapper.find('[data-testid="leave-tab-requests"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="leave-tab-balances"]').exists()).toBe(true)
    const picker = wrapper.findComponent({ name: 'EmployeePicker' })
    expect(picker.exists()).toBe(true)
    expect(picker.props('purpose')).toBe('filter')
    expect(resource.get).toHaveBeenCalledWith('/v1/time/leave/requests', expect.objectContaining({ scope: 'all' }))
    expect(resource.get.mock.calls.some(([path]) => path === '/v1/time/leave/balances')).toBe(false)
    expect(wrapper.find('[data-testid="leave-on-behalf-open"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="open-leave-on-behalf"]').exists()).toBe(false)
    picker.vm.$emit('update:modelValue', 2)
    await flushPromises()
    expect(resource.get.mock.calls.some(([path]) => path === '/v1/time/leave/balances')).toBe(false)
    await wrapper.get('[data-testid="leave-subject-search"]').trigger('submit')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledWith('/v1/time/leave/balances', expect.objectContaining({ employment_id: 2 }))
    wrapper.unmount()
  })

  it('does not use the actor employment or permit registration without UI create', async () => {
    const wrapper = await mountPage(['time.leave.read', 'time.leave.ledger.read', 'time.leave.request.on-behalf'], '/leave', 1)
    useSessionStore().uiBusinessPermissions = [{ permission_key: 'time.leave', page_code: 'leave', operations: ['read'] }]
    await flushPromises()
    expect(resource.get.mock.calls.some(([path]) => path === '/v1/time/leave/balances')).toBe(false)
    expect(resource.get.mock.calls.some(([path, params]) => path === '/v1/time/leave/requests' && (params as Record<string, unknown>)?.employment_id === 1)).toBe(false)
    expect(wrapper.find('[data-testid="open-leave-request"]').exists()).toBe(false)
    wrapper.findComponent({ name: 'EmployeePicker' }).vm.$emit('update:modelValue', 2)
    await flushPromises()
    await wrapper.get('[data-testid="leave-subject-search"]').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[data-testid="open-leave-on-behalf"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="leave-on-behalf-open"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('keeps the real picker and selected name mounted while querying and discards slow A after B or clear', async () => {
    let resolveA: ((value: unknown) => void) | undefined
    resource.get.mockImplementation((path: string, params?: Record<string, unknown>) => {
      if (path === '/v1/time/leave/balances' && params?.employment_id === 2) return new Promise((resolve) => { resolveA = resolve })
      if (path === '/v1/time/leave/balances' && params?.employment_id === 3) return Promise.resolve([])
      return defaultGet(path)
    })
    const wrapper = await mountPage(['time.leave.read', 'time.leave.admin'], '/leave')
    await flushPromises()
    const picker = wrapper.findComponent({ name: 'EmployeePicker' })
    picker.findComponent({ name: 'ElSelect' }).vm.$emit('visible-change', true)
    await flushPromises()
    picker.findComponent({ name: 'ElSelect' }).vm.$emit('update:modelValue', 2)
    await flushPromises()
    expect(picker.text()).toContain('代申请员工')
    await wrapper.get('[data-testid="leave-subject-search"]').trigger('submit')
    await flushPromises()
    expect(wrapper.findComponent({ name: 'EmployeePicker' }).element === picker.element).toBe(true)
    expect(picker.text()).toContain('代申请员工')
    expect(wrapper.get('[data-testid="leave-subject-reset"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('[data-testid="leave-subject-submit"]').attributes('disabled')).toBeUndefined()
    picker.vm.$emit('update:modelValue', 3)
    await flushPromises()
    expect(wrapper.findComponent({ name: 'LeaveBalancePanel' }).props('employmentId')).toBe(2)
    await wrapper.get('[data-testid="leave-subject-search"]').trigger('submit')
    await flushPromises()
    expect(wrapper.findComponent({ name: 'LeaveBalancePanel' }).props('employmentId')).toBe(3)
    resolveA?.(balances)
    await flushPromises()
    expect(wrapper.findComponent({ name: 'LeaveBalancePanel' }).props('balances')).toEqual([])
    await wrapper.get('[data-testid="leave-subject-reset"]').trigger('click')
    await flushPromises()
    expect(wrapper.findComponent({ name: 'LeaveBalancePanel' }).props('employmentId')).toBeNull()
    expect(wrapper.find('[data-testid="leave-balance-ANNUAL"]').exists()).toBe(false)
    wrapper.unmount()
  })
})
