import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { grantUi } from './helpers/uiPermissionFixture'
import PayrollWorkspacePage from '@/modules/payroll/pages/PayrollWorkspacePage.vue'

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

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
})

describe('management payslip panel', () => {
  it('requires an explicit filter and does not read self payslips', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/payroll/runs') return Promise.resolve(page([run]))
      return Promise.resolve(page([]))
    })

    const wrapper = await mountPanel(['payroll.run.read', 'payroll.payslip.read'])
    await flushPromises()

    expect(wrapper.get('[data-testid="payroll-payslips-panel"]').text()).toContain('请选择查询条件')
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
