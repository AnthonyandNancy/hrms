import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { grantUi } from './helpers/uiPermissionFixture'
import PayrollWorkspacePage from '@/modules/payroll/pages/PayrollWorkspacePage.vue'
import PayrollPayslipsPanel from '@/modules/payroll/components/PayrollPayslipsPanel.vue'
import { getManagementPayslip } from '@/modules/payroll/api'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourcePost: resource.post,
}))

function page(items: unknown[], overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { items, page: 1, page_size: 20, total: items.length, ...overrides }
}

const payslip = {
  id: 51,
  run_id: 7,
  employment_id: 21,
  version: 1,
  period: '2026-11',
  pay_date: '2026-12-05',
  published_at: '2026-12-05T00:00:00Z',
  gross_cents: 800000,
  deductions_cents: 200000,
  net_cents: 600000,
  employer_cost_cents: 1000000,
}

const lineMetadata = {
  item_code: 'SYNTHETIC_BASE',
  category: 'EARNING',
  quantity_scaled: 1000000,
  unit: 'MONTH',
  taxable: true,
  source_type: 'COMPENSATION',
  source_id: 'synthetic-21',
}

const run = {
  id: 7,
  period: '2026-11',
  run_type: 'REGULAR',
  status: 'PUBLISHED',
  correction_of_run_id: null,
  pay_date: '2026-12-05',
  employee_count: 1,
  created_at: '2026-11-20T02:00:00Z',
  gross_cents: 800000,
  deductions_cents: 200000,
  net_cents: 600000,
  employer_cost_cents: 1000000,
}

function mountWith(capabilities: string[]) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    capabilities,
    principal: { employmentId: null } as never,
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/payroll', name: 'payroll', component: { template: '<div />' } },
      { path: '/payroll/runs/:id', name: 'payroll-run-detail', component: { template: '<div />' } },
    ],
  })
  return { pinia, router }
}

async function mountPanel(capabilities: string[]) {
  const { pinia, router } = mountWith(capabilities)
  await router.push('/payroll?tab=payslips')
  await router.isReady()
  grantUi('payroll.run', ["read","create","update","approve","publish"])
  const wrapper = mount(PayrollWorkspacePage, {
    global: { components: { UiPermissionGate }, plugins: [pinia, router, ElementPlus] },
  })
  await flushPromises()
  return wrapper
}

async function mountDirectPanel(capabilities: string[]) {
  const { pinia, router } = mountWith(capabilities)
  await router.push('/payroll?tab=payslips')
  await router.isReady()
  grantUi('payroll.run', ['read', 'publish'])
  const wrapper = mount(PayrollPayslipsPanel, {
    global: { components: { UiPermissionGate }, plugins: [pinia, router, ElementPlus] },
  })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
})

describe('management payslip panel', () => {
  it('reads only PUBLISHED, PAID and CLOSED run candidates with bounded exact status filters', async () => {
    const candidates = [
      run,
      { ...run, id: 8, status: 'PAID' },
      { ...run, id: 9, status: 'CLOSED' },
      { ...run, id: 10, status: 'APPROVED' },
      { ...run, id: 11, status: 'DRAFT' },
    ]
    resource.get.mockImplementation((path: string, params?: Record<string, unknown>) => {
      if (path === '/v1/payroll/runs') {
        return Promise.resolve(page(candidates.filter((candidate) => candidate.status === params?.status)))
      }
      return Promise.resolve(page([]))
    })

    const wrapper = await mountDirectPanel(['payroll.run.read', 'payroll.payslip.read'])
    const runReads = resource.get.mock.calls.filter(([path]) => path === '/v1/payroll/runs')
    expect(runReads).toEqual([
      ['/v1/payroll/runs', { page: 1, page_size: 100, status: 'PUBLISHED' }],
      ['/v1/payroll/runs', { page: 1, page_size: 100, status: 'PAID' }],
      ['/v1/payroll/runs', { page: 1, page_size: 100, status: 'CLOSED' }],
    ])
    const runSelect = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((select) => select.attributes('data-testid') === 'payroll-payslip-run')!
    expect(runSelect.findAllComponents({ name: 'ElOption' }).map((option) => option.props('value'))).toEqual([7, 8, 9])
    expect(resource.post).not.toHaveBeenCalled()
    expect(resource.get.mock.calls.some(([path]) => path === '/v1/payroll/payslips')).toBe(false)
    wrapper.unmount()
  })

  it.each([
    { label: 'period-only', period: '2026-11', employmentId: null, runId: null },
    { label: 'employee-only', period: '', employmentId: 21, runId: null },
    { label: 'employee and period', period: '2026-11', employmentId: 21, runId: null },
    { label: 'cleared run with supplementary filters', period: '2026-11', employmentId: 21, runId: undefined },
    { label: 'empty-string run with supplementary filters', period: '2026-11', employmentId: 21, runId: '' },
  ])('never requests management payslips for $label without a run', async ({ period, employmentId, runId }) => {
    resource.get.mockResolvedValue(page([]))
    const wrapper = await mountDirectPanel(['payroll.payslip.read'])
    const runSelect = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((select) => select.attributes('data-testid') === 'payroll-payslip-run')!
    runSelect.vm.$emit('update:modelValue', runId)
    await wrapper.get('input[data-testid="payroll-payslip-period"]').setValue(period)
    wrapper.findComponent({ name: 'EmployeePicker' }).vm.$emit('update:modelValue', employmentId)
    await flushPromises()
    await wrapper.get('form[role="search"]').trigger('submit')
    await flushPromises()

    expect(resource.get.mock.calls.some(([path]) => path.startsWith('/v1/payroll/management/payslips'))).toBe(false)
    expect(resource.get.mock.calls.some(([path]) => path === '/v1/payroll/runs' || path === '/v1/payroll/payslips')).toBe(false)
    expect(resource.post).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('请选择工资批次')
    wrapper.unmount()
  })

  it('queries a CLOSED candidate with supplementary filters and preserves P2 hidden amounts', async () => {
    const masked = { ...payslip, run_id: 9 }
    for (const key of ['gross_cents', 'deductions_cents', 'net_cents', 'employer_cost_cents']) {
      delete (masked as Record<string, unknown>)[key]
    }
    resource.get.mockImplementation((path: string, params?: Record<string, unknown>) => {
      if (path === '/v1/payroll/runs') {
        return Promise.resolve(page(params?.status === 'CLOSED' ? [{ ...run, id: 9, status: 'CLOSED' }] : []))
      }
      if (path === '/v1/payroll/management/payslips') return Promise.resolve(page([masked]))
      if (path === '/v1/payroll/management/payslips/51') return Promise.resolve({ ...masked, lines: [lineMetadata] })
      return Promise.resolve(page([]))
    })
    const wrapper = await mountDirectPanel(['payroll.run.read', 'payroll.payslip.read'])
    const runSelect = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((select) => select.attributes('data-testid') === 'payroll-payslip-run')!
    expect(runSelect.findAllComponents({ name: 'ElOption' }).map((option) => option.props('value'))).toEqual([9])
    runSelect.vm.$emit('update:modelValue', 9)
    wrapper.findComponent({ name: 'EmployeePicker' }).vm.$emit('update:modelValue', 21)
    await wrapper.get('input[data-testid="payroll-payslip-period"]').setValue('2026-11')
    await flushPromises()
    expect(resource.get.mock.calls.some(([path]) => path === '/v1/payroll/management/payslips')).toBe(false)
    await wrapper.get('form[role="search"]').trigger('submit')
    await flushPromises()

    expect(resource.get.mock.calls.filter(([path]) => path === '/v1/payroll/management/payslips')).toEqual([
      ['/v1/payroll/management/payslips', { run_id: 9, employment_id: 21, period: '2026-11' }],
    ])
    const table = wrapper.get('[data-testid="payroll-payslip-table"]')
    expect(table.text()).toContain('批次 #9')
    expect(table.text()).toContain('员工 #21')
    expect(table.findAll('.payroll-payslips__masked')).toHaveLength(3)
    expect(table.text()).not.toContain('¥0.00')
    await table.get('tbody button').trigger('click')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledWith('/v1/payroll/management/payslips/51')
    const drawer = wrapper.findComponent({ name: 'FormDrawer' })
    expect(drawer.text()).toContain('批次 #9')
    expect(drawer.find('[role="alert"]').exists()).toBe(false)
    const lines = drawer.get('[data-testid="payroll-payslip-lines"]')
    expect(lines.text()).toContain('SYNTHETIC_BASE')
    expect(lines.text()).toContain('EARNING')
    expect(lines.text()).toContain('MONTH')
    expect(lines.findAll('.payroll-payslips__masked')).toHaveLength(1)
    expect(lines.text()).toContain('已按字段权限隐藏')
    expect(lines.find('.money-text').exists()).toBe(false)
    expect(drawer.text()).not.toContain('¥0.00')
    expect(drawer.text()).not.toContain('NaN')
    expect(resource.get.mock.calls.some(([path]) => path === '/v1/payroll/payslips')).toBe(false)
    expect(resource.post).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it.each([
    { label: 'both keys', money: {}, expected: {} },
    { label: 'rate only', money: { amount_cents: 123456 }, expected: { amountCents: 123456 } },
    { label: 'amount only', money: { rate_scaled: 123456789 }, expected: { rateScaled: 123456789 } },
  ])('preserves omitted management line $label while normalising nonempty metadata', async ({ money, expected }) => {
    resource.get.mockResolvedValue({ ...payslip, lines: [{ ...lineMetadata, ...money }] })

    const detail = await getManagementPayslip(51)
    expect(detail.lines).toEqual([{
      itemCode: 'SYNTHETIC_BASE', category: 'EARNING', quantityScaled: 1000000,
      unit: 'MONTH', taxable: true, sourceType: 'COMPENSATION', sourceId: 'synthetic-21', ...expected,
    }])
    if (!('rate_scaled' in money)) expect(detail.lines[0]).not.toHaveProperty('rateScaled')
    if (!('amount_cents' in money)) expect(detail.lines[0]).not.toHaveProperty('amountCents')
    expect(resource.get).toHaveBeenCalledWith('/v1/payroll/management/payslips/51')
  })

  it('preserves P3 integer line values and renders an explicit zero instead of hiding it', async () => {
    const lines = [
      { ...lineMetadata, rate_scaled: 123456789, amount_cents: 123456 },
      { ...lineMetadata, item_code: 'SYNTHETIC_ZERO', rate_scaled: 0, amount_cents: 0 },
    ]
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/payroll/management/payslips') return Promise.resolve(page([payslip]))
      if (path === '/v1/payroll/management/payslips/51') return Promise.resolve({ ...payslip, lines })
      return Promise.resolve(page([]))
    })
    const detail = await getManagementPayslip(51)
    expect(detail.lines.map(({ rateScaled, amountCents }) => ({ rateScaled, amountCents }))).toEqual([
      { rateScaled: 123456789, amountCents: 123456 }, { rateScaled: 0, amountCents: 0 },
    ])

    const wrapper = await mountDirectPanel(['payroll.payslip.read'])
    const runSelect = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((select) => select.attributes('data-testid') === 'payroll-payslip-run')!
    runSelect.vm.$emit('update:modelValue', 7)
    await flushPromises()
    await wrapper.get('form[role="search"]').trigger('submit')
    await flushPromises()
    await wrapper.get('[data-testid="payroll-payslip-table"] tbody button').trigger('click')
    await flushPromises()

    const drawer = wrapper.findComponent({ name: 'FormDrawer' })
    expect(drawer.find('[role="alert"]').exists()).toBe(false)
    const lineTable = drawer.get('[data-testid="payroll-payslip-lines"]')
    expect(lineTable.text()).toContain('SYNTHETIC_BASE')
    expect(lineTable.text()).toContain('SYNTHETIC_ZERO')
    expect(lineTable.findAll('.money-text__value').map((value) => value.text())).toEqual(['¥1,234.56', '¥0.00'])
    expect(lineTable.text()).not.toContain('已按字段权限隐藏')
    expect(resource.post).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it.each([
    ['amount_cents', null], ['rate_scaled', null],
    ['amount_cents', '123456'], ['rate_scaled', '123456789'],
    ['amount_cents', 1.25], ['rate_scaled', 1.25],
    ['amount_cents', Number.MAX_SAFE_INTEGER + 1], ['rate_scaled', Number.MAX_SAFE_INTEGER + 1],
  ])('rejects malformed-present management line %s=%s', async (field, value) => {
    resource.get.mockResolvedValue({
      ...payslip, lines: [{ ...lineMetadata, rate_scaled: 123456789, amount_cents: 123456, [field]: value }],
    })

    await expect(getManagementPayslip(51)).rejects.toMatchObject({ code: 'INTERNAL', status: 502 })
  })

  it('retains the independent UI publish gate for payroll.export', async () => {
    resource.get.mockResolvedValue(page([]))
    const wrapper = await mountDirectPanel(['payroll.payslip.read', 'payroll.export'])
    useSessionStore().uiBusinessPermissions = [
      { permission_key: 'payroll.run', page_code: 'payroll', operations: ['read'] },
    ]
    await flushPromises()
    expect(wrapper.find('[data-testid="payroll-payslip-export"]').exists()).toBe(false)
    expect(resource.post).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('requires an explicit filter and does not read self payslips', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/payroll/runs') return Promise.resolve(page([run]))
      return Promise.resolve(page([]))
    })

    const wrapper = await mountPanel(['payroll.run.read', 'payroll.payslip.read'])
    await flushPromises()

    expect(wrapper.get('[data-testid="payroll-payslips-panel"]').text()).toContain('请选择工资批次')
    expect(resource.get.mock.calls.some(([path]) => path === '/v1/payroll/payslips')).toBe(false)
    expect(resource.get).toHaveBeenCalledWith('/v1/payroll/runs', expect.anything())
    expect(wrapper.find('[data-testid="payroll-payslip-employee"]').exists()).toBe(true)
  })

  it('loads management rows only after a run is selected and masks missing amounts', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/payroll/runs') return Promise.resolve(page([run]))
      if (path === '/v1/payroll/management/payslips') {
        const masked = { ...payslip }
        delete (masked as Record<string, unknown>).gross_cents
        delete (masked as Record<string, unknown>).net_cents
        return Promise.resolve(page([masked]))
      }
      return Promise.resolve(page([]))
    })

    const wrapper = await mountPanel(['payroll.run.read', 'payroll.payslip.read'])
    await flushPromises()
    const runSelect = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((select) => select.attributes('data-testid') === 'payroll-payslip-run')
    runSelect?.vm.$emit('update:modelValue', 7)
    await wrapper.get('form[role="search"]').trigger('submit')
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith(
      '/v1/payroll/management/payslips',
      expect.objectContaining({ run_id: 7 }),
    )
    expect(wrapper.get('[data-testid="payroll-payslip-table"]').text()).toContain('员工 #21')
    expect(wrapper.get('[data-testid="payroll-payslip-table"]').text()).toContain('已按字段权限隐藏')
    expect(wrapper.get('[data-testid="payroll-payslip-table"]').text()).not.toContain('¥0.00')
  })

  it('exports through the management endpoint only with payroll.export', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/payroll/runs') return Promise.resolve(page([run]))
      if (path === '/v1/payroll/management/payslips') return Promise.resolve(page([payslip]))
      if (path === '/v1/payroll/management/payslips/export') {
        return Promise.resolve({ filename: 'payslips-2026-11-run-7.csv', content: 'csv', sha256: 'a'.repeat(64) })
      }
      return Promise.resolve(page([]))
    })

    const wrapper = await mountPanel(['payroll.run.read', 'payroll.payslip.read'])
    await flushPromises()
    expect(wrapper.find('[data-testid="payroll-payslip-export"]').exists()).toBe(false)

    const exportWrapper = await mountPanel(['payroll.run.read', 'payroll.payslip.read', 'payroll.export'])
    await flushPromises()
    const runSelect = exportWrapper.findAllComponents({ name: 'ElSelect' })
      .find((select) => select.attributes('data-testid') === 'payroll-payslip-run')
    runSelect?.vm.$emit('update:modelValue', 7)
    await flushPromises()
    await exportWrapper.get('[data-testid="payroll-payslip-export"]').trigger('click')
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith(
      '/v1/payroll/management/payslips/export',
      { run_id: 7 },
    )
  })

  it('shows an honest forbidden state without calling the management endpoint', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/payroll/runs') return Promise.resolve(page([]))
      return Promise.resolve(page([]))
    })

    const { pinia, router } = mountWith(['payroll.run.read'])
    await router.push('/payroll?tab=payslips')
    await router.isReady()
    grantUi('payroll.run', ["read","create","update","approve","publish"])
    const wrapper = mount(PayrollWorkspacePage, {
      global: { components: { UiPermissionGate }, plugins: [pinia, router, ElementPlus] },
    })
    await flushPromises()

    // Without payroll.payslip.read the tab is hidden; a deep link falls back
    // to an authorized tab and never issues a management payslip read.
    expect(wrapper.find('[data-testid="payroll-payslip-forbidden"]').exists()).toBe(false)
    expect(resource.get.mock.calls.some(([path]) => path === '/v1/payroll/management/payslips')).toBe(false)
  })
})
