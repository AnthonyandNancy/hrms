import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { grantUi } from './helpers/uiPermissionFixture'
import PayrollWorkspacePage from '@/modules/payroll/pages/PayrollWorkspacePage.vue'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import SalarySchemePicker from '@/shared/ui/pickers/SalarySchemePicker.vue'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourcePost: resource.post,
  resourcePatch: vi.fn(),
}))

const CAPABILITIES = [
  'payroll.run.read',
  'payroll.run.prepare',
  'payroll.compensation.read',
  'payroll.compensation.manage',
  'people.employee.read',
]

function page(items: unknown[], overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { items, page: 1, page_size: 100, total: items.length, ...overrides }
}

function mockReads(): void {
  resource.get.mockImplementation((path: string) => {
    if (path === '/v1/payroll/items') return Promise.resolve(page([]))
    if (path === '/v1/payroll/schemes') {
      return Promise.resolve(page([{
        id: 41,
        code: 'SCHEME-A',
        name: '标准薪酬方案',
        currency: 'CNY',
        version: 1,
        status: 'ACTIVE',
        proration_divisor: 'ANNUAL_DAYS_365',
        rounding_mode: 'HALF_UP',
        overtime_multiplier: '1.500000',
        base_salary_cents: 0,
        items: [],
        valid_from: '2026-01-01',
        valid_to: '9999-12-31',
      }]))
    }
    if (path === '/v1/payroll/employee-plans') return Promise.resolve(page([]))
    if (path === '/v1/payroll/salary-adjustments') return Promise.resolve(page([]))
    if (path === '/v1/employees') {
      return Promise.resolve(page([{
        employment_id: 21,
        employee_no: 'E0021',
        person_name: '合成薪资员工',
        status: 'ACTIVE',
        hire_date: '2026-01-01',
        current_assignment: { org_unit_id: 4, org_unit_name: '平台部', position_id: null, position_title: null },
      }]))
    }
    if (path === '/v1/payroll/statutory-parameters') return Promise.resolve(page([]))
    return Promise.resolve(page([]))
  })
}

async function mountConfig(): Promise<ReturnType<typeof mount>> {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({ status: 'authenticated', capabilities: CAPABILITIES })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/payroll', name: 'payroll', component: { template: '<div />' } },
      { path: '/payroll/runs/:id', name: 'payroll-run-detail', component: { template: '<div />' } },
    ],
  })
  await router.push('/payroll?tab=employee-plans')
  await router.isReady()
  grantUi('payroll.run', ["read","create","update","approve","publish"])
  const wrapper = mount(PayrollWorkspacePage, {
    attachTo: document.body,
    global: { components: { UiPermissionGate }, plugins: [pinia, router, ElementPlus] },
  })
  await flushPromises()
  return wrapper
}

afterEach(() => {
  document.body.innerHTML = ''
})

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.post.mockResolvedValue({})
  mockReads()
})

describe('payroll compensation reference pickers', () => {
  it('submits only a selected employee and active payroll scheme ID', async () => {
    const wrapper = await mountConfig()

    const create = wrapper.get('[data-testid="payroll-compensation-create"]')
    await create.trigger('click')
    await flushPromises()

    const employeePicker = wrapper.findComponent(EmployeePicker)
    expect(employeePicker.exists()).toBe(true)
    employeePicker.vm.$emit('update:modelValue', 21)
    await flushPromises()

    const schemePicker = wrapper.findComponent(SalarySchemePicker)
    expect(schemePicker.exists()).toBe(true)
    schemePicker.vm.$emit('update:modelValue', 41)
    await flushPromises()

    const effective = document.querySelector<HTMLInputElement>('[data-testid="payroll-compensation-effective-from"]')
    expect(effective).not.toBeNull()
    if (effective !== null) {
      effective.value = '2026-12-01'
      effective.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const salary = document.querySelector<HTMLInputElement>('[data-testid="payroll-compensation-salary"]')
    if (salary !== null) {
      salary.value = '8000.00'
      salary.dispatchEvent(new Event('input', { bubbles: true }))
    }
    await flushPromises()

    document.querySelector<HTMLElement>('[data-testid="payroll-compensation-save"]')?.click()
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/payroll/employee-plans',
      expect.objectContaining({
        employment_id: 21,
        payroll_scheme_id: 41,
        effective_from: '2026-12-01',
        base_salary_cents: 800000,
        currency: 'CNY',
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(document.querySelector('[data-testid="payroll-compensation-employment"]')).toBeNull()
    expect(document.querySelector('[data-testid="payroll-compensation-scheme"]')).toBeNull()
  })

  it('does not submit without an explicit employee and scheme selection', async () => {
    const wrapper = await mountConfig()
    await wrapper.get('[data-testid="payroll-compensation-create"]').trigger('click')
    await flushPromises()

    document.querySelector<HTMLElement>('[data-testid="payroll-compensation-save"]')?.click()
    await flushPromises()

    expect(resource.post).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('请选择员工')
  })
})
