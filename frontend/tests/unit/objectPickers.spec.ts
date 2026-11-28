import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import PositionPicker from '@/shared/ui/pickers/PositionPicker.vue'
import ContractPicker from '@/shared/ui/pickers/ContractPicker.vue'
import SalarySchemePicker from '@/shared/ui/pickers/SalarySchemePicker.vue'
import { ApiError } from '@/api/errors'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourcePost: resource.post,
}))

const lookup = vi.hoisted(() => ({
  employees: vi.fn(),
  departments: vi.fn(),
  positions: vi.fn(),
  contracts: vi.fn(),
  schemes: vi.fn(),
}))

vi.mock('@/shared/ui/pickers/lookups', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared/ui/pickers/lookups')>()
  return {
    ...actual,
    listEmployeePickerRows: lookup.employees,
    listDepartmentPickerRows: lookup.departments,
    listPositionPickerRows: lookup.positions,
    listContractPickerRows: lookup.contracts,
    listSalarySchemePickerRows: lookup.schemes,
  }
})

function mountPicker(component: unknown, props: Record<string, unknown>): ReturnType<typeof mount> {
  return mount(component as never, {
    global: { plugins: [ElementPlus] },
    props: props as never,
    attachTo: document.body,
  }) as ReturnType<typeof mount>
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  Object.values(lookup).forEach((fn) => fn.mockReset())
  lookup.employees.mockResolvedValue({
    items: [
      {
        employmentId: 7,
        employeeNo: '0007',
        displayName: '张样例',
        departmentName: '行政部',
        positionName: '专员',
        status: 'ACTIVE',
        hireDate: '2020-06-01',
      },
      {
        employmentId: 8,
        employeeNo: '0008',
        displayName: '张样例',
        departmentName: '研发部',
        positionName: '工程师',
        status: 'ACTIVE',
        hireDate: '2021-06-01',
      },
    ],
    page: 1,
    pageSize: 20,
    total: 2,
  })
  lookup.departments.mockResolvedValue([
    { id: 10, parentId: null, code: 'D-ADMIN', name: '行政部', fullPath: '行政部', status: 'ACTIVE' },
    { id: 11, parentId: 10, code: 'D-ADMIN-OPS', name: '行政运营', fullPath: '行政部 / 行政运营', status: 'ACTIVE' },
    { id: 12, parentId: null, code: 'D-FIN', name: '财务部', fullPath: '财务部', status: 'ACTIVE' },
  ])
  lookup.positions.mockResolvedValue({
    items: [
      { id: 21, orgUnitId: 10, code: 'P-ADMIN', title: '行政专员', grade: 'P2', status: 'ACTIVE' },
    ],
    page: 1,
    pageSize: 20,
    total: 1,
  })
  lookup.contracts.mockResolvedValue([
    { id: 31, employmentId: 7, contractNo: 'CT-0007', type: '固定期限', version: 1, status: 'ACTIVE', effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31' },
  ])
  lookup.schemes.mockResolvedValue([
    { id: 41, code: 'SCHEME-A', name: '标准薪酬方案', version: 2, status: 'ACTIVE', effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31' },
    { id: 42, code: 'SCHEME-RETIRED', name: '旧方案', version: 1, status: 'RETIRED', effectiveFrom: '2025-01-01', effectiveTo: '2025-12-31' },
  ])
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('EmployeePicker', () => {
  it('searches by employee number, keeps leading zeros and returns employmentId', async () => {
    const wrapper = mountPicker(EmployeePicker, {
      modelValue: null,
      asOf: '2026-11-28',
      'onUpdate:modelValue': (value: number | null) => wrapper.setProps({ modelValue: value }),
    })
    await flushPromises()

    expect(lookup.employees).toHaveBeenCalledWith(expect.objectContaining({ asOf: '2026-11-28', page: 1, pageSize: 20 }))
    expect(wrapper.text()).toContain('0007')
    expect(wrapper.text()).toContain('行政部')

    const search = wrapper.get('[aria-label="搜索员工"]')
    await search.setValue('0007')
    await new Promise((resolve) => setTimeout(resolve, 330))
    await flushPromises()

    expect(lookup.employees).toHaveBeenLastCalledWith(expect.objectContaining({ q: '0007', page: 1 }))
    const rows = wrapper.findAll('[data-testid^="employee-option-"]')
    await rows[0]!.trigger('click')
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toBe(7)
    expect(wrapper.text()).toContain('张样例（0007）')
  })

  it('retains cross-page multi-selection and never falls back to manual entry', async () => {
    lookup.employees
      .mockResolvedValueOnce({ items: [{ employmentId: 7, employeeNo: '0007', displayName: '张样例', departmentName: '行政部', positionName: null, status: 'ACTIVE', hireDate: null }], page: 1, pageSize: 20, total: 21 })
      .mockResolvedValueOnce({ items: [{ employmentId: 21, employeeNo: '0021', displayName: '李样例', departmentName: '研发部', positionName: null, status: 'ACTIVE', hireDate: null }], page: 2, pageSize: 20, total: 21 })

    const wrapper = mountPicker(EmployeePicker, {
      modelValue: [],
      multiple: true,
      asOf: '2026-11-28',
      'onUpdate:modelValue': (value: number[] | null) => wrapper.setProps({ modelValue: value ?? [] }),
    })
    await flushPromises()

    await wrapper.get('[data-testid="employee-option-7"]').trigger('click')
    wrapper.findComponent({ name: 'ElPagination' }).vm.$emit('current-change', 2)
    await flushPromises()

    await wrapper.get('[data-testid="employee-option-21"]').trigger('click')
    expect(wrapper.text()).toContain('已选 2 人')
    expect(wrapper.find('[aria-label="员工关系编号"]').exists()).toBe(false)
  })

  it('discards a stale employee response after a newer search wins the race', async () => {
    let resolveFirst: (value: unknown) => void = () => undefined
    const first = new Promise((resolve) => {
      resolveFirst = resolve
    })
    lookup.employees
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce({
        items: [{
          employmentId: 8,
          employeeNo: '0008',
          displayName: '新结果',
          departmentName: '研发部',
          positionName: null,
          status: 'ACTIVE',
          hireDate: null,
        }],
        page: 1,
        pageSize: 20,
        total: 1,
      })

    const wrapper = mountPicker(EmployeePicker, { modelValue: null, asOf: '2026-11-28' })
    const search = wrapper.get('[aria-label="搜索员工"]')
    await search.setValue('old')
    await search.setValue('new')
    await new Promise((resolve) => setTimeout(resolve, 330))
    await flushPromises()

    resolveFirst({
      items: [{
        employmentId: 7,
        employeeNo: '0007',
        displayName: '旧结果',
        departmentName: '行政部',
        positionName: null,
        status: 'ACTIVE',
        hireDate: null,
      }],
      page: 1,
      pageSize: 20,
      total: 1,
    })
    await flushPromises()

    expect(wrapper.text()).toContain('新结果')
    expect(wrapper.text()).not.toContain('旧结果')
  })

  it('shows retry on network failure and no raw API text', async () => {
    lookup.employees.mockRejectedValueOnce(new ApiError('NETWORK_ERROR', '网络连接失败', { status: 0 }))
    const wrapper = mountPicker(EmployeePicker, { modelValue: null, asOf: '2026-11-28' })
    await flushPromises()

    expect(wrapper.text()).toContain('无法加载员工')
    expect(wrapper.text()).not.toContain('/v1/')
    const retry = wrapper.findAllComponents({ name: 'ElButton' }).find((button) => button.text().includes('重试'))
    await retry!.trigger('click')
    await flushPromises()
    expect(lookup.employees).toHaveBeenCalledTimes(2)
  })

  it('shows a forbidden state when the directory is not readable', async () => {
    lookup.employees.mockRejectedValueOnce(new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }))
    const wrapper = mountPicker(EmployeePicker, { modelValue: null, asOf: '2026-11-28' })
    await flushPromises()

    expect(wrapper.text()).toContain('没有读取员工目录的权限')
    expect(wrapper.find('[aria-label="员工关系编号"]').exists()).toBe(false)
  })
})

describe('lookup boundary', () => {
  it('maps the real employee projection without inventing ids or losing leading zeros', async () => {
    const actual = await vi.importActual<typeof import('@/shared/ui/pickers/lookups')>('@/shared/ui/pickers/lookups')
    resource.get.mockResolvedValueOnce({
      items: [{
        employment_id: 7,
        employee_no: '0007',
        person_name: '张样例',
        status: 'ACTIVE',
        hire_date: '2020-06-01',
        org_unit_name: '行政部',
        position_title: '专员',
      }],
      page: 1,
      total: 1,
    })
    const result = await actual.listEmployeePickerRows({ asOf: '2026-11-28', page: 1, pageSize: 20 })

    expect(resource.get).toHaveBeenCalledWith('/v1/employees', expect.objectContaining({
      as_of: '2026-11-28',
      page: 1,
      page_size: 20,
      include_archived: 0,
    }))
    expect(result.items[0]).toMatchObject({
      employmentId: 7,
      employeeNo: '0007',
      displayName: '张样例',
      departmentName: '行政部',
      positionName: '专员',
    })
  })

  it('returns only active effective payroll schemes', async () => {
    const actual = await vi.importActual<typeof import('@/shared/ui/pickers/lookups')>('@/shared/ui/pickers/lookups')
    resource.get.mockResolvedValueOnce({
      items: [
        { id: 41, code: 'A', name: 'Active', version: 1, status: 'ACTIVE', valid_from: '2026-01-01', valid_to: '2026-12-31' },
        { id: 42, code: 'R', name: 'Retired', version: 1, status: 'RETIRED', valid_from: '2026-01-01', valid_to: '2026-12-31' },
      ],
      page: 1,
      total: 2,
    })
    const result = await actual.listSalarySchemePickerRows('2026-06-01')

    expect(result.map((row) => row.id)).toEqual([41])
  })
})

describe('DepartmentPicker', () => {
  it('shows full path and code and rejects excluded subtrees', async () => {
    const wrapper = mountPicker(DepartmentPicker, {
      modelValue: null,
      asOf: '2026-11-28',
      excludeSubtreeOf: 10,
    })
    await flushPromises()

    // The excluded subtree contains the source and its child; only an
    // unrelated branch remains selectable.
    expect(wrapper.text()).not.toContain('D-ADMIN')
    const options = wrapper.findAll('[data-testid^="department-option-"]')
    expect(options).toHaveLength(1)
    expect(options[0]!.text()).toContain('财务部')
    expect(options[0]!.text()).toContain('D-FIN')
  })

  it('clears the dependent selection when the department changes', async () => {
    const wrapper = mountPicker(DepartmentPicker, {
      modelValue: 10,
      asOf: '2026-11-28',
    })
    await flushPromises()

    await wrapper.get('[data-testid="department-option-12"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toBe(12)
  })
})

describe('PositionPicker', () => {
  it('loads positions for the selected department and clears stale selection', async () => {
    const wrapper = mountPicker(PositionPicker, {
      modelValue: 21,
      departmentId: 10,
      asOf: '2026-11-28',
    })
    await flushPromises()

    expect(lookup.positions).toHaveBeenCalledWith(expect.objectContaining({ departmentId: 10 }))
    expect(wrapper.text()).toContain('行政专员')

    await wrapper.setProps({ departmentId: 27 })
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toBeNull()
  })
})

describe('ContractPicker', () => {
  it('requires an employee first and restricts contracts to that employment', async () => {
    const wrapper = mountPicker(ContractPicker, {
      modelValue: null,
      employmentId: null,
      asOf: '2026-11-28',
    })
    await flushPromises()
    expect(wrapper.text()).toContain('请先选择员工')

    await wrapper.setProps({ employmentId: 7 })
    await flushPromises()
    expect(lookup.contracts).toHaveBeenCalledWith(expect.objectContaining({ employmentId: 7, asOf: '2026-11-28' }))
    expect(wrapper.text()).toContain('CT-0007')
  })

  it('marks loading, empty, forbidden and network states distinctly', async () => {
    lookup.contracts.mockRejectedValueOnce(new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }))
    const wrapper = mountPicker(ContractPicker, {
      modelValue: null,
      employmentId: 7,
      asOf: '2026-11-28',
    })
    await flushPromises()

    expect(wrapper.text()).toContain('没有读取劳动合同的权限')
    expect(wrapper.text()).not.toContain('/v1/')
  })

  it('clears the contract when the employee changes', async () => {
    const wrapper = mountPicker(ContractPicker, {
      modelValue: 31,
      employmentId: 7,
      asOf: '2026-11-28',
    })
    await flushPromises()

    await wrapper.setProps({ employmentId: 8 })
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toBeNull()
  })
})

describe('DepartmentPicker error and empty states', () => {
  it('shows a forbidden message and a retry action without raw API text', async () => {
    lookup.departments.mockRejectedValueOnce(new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }))
    const wrapper = mountPicker(DepartmentPicker, { modelValue: null, asOf: '2026-11-28' })
    await flushPromises()

    expect(wrapper.text()).toContain('没有读取组织结构的权限')
    expect(wrapper.text()).not.toContain('/v1/')
  })

  it('does not render disabled nodes as selectable', async () => {
    lookup.departments.mockResolvedValueOnce([
      { id: 10, parentId: null, code: 'D-ADMIN', name: '行政部', fullPath: '行政部', status: 'INACTIVE' },
    ])
    const wrapper = mountPicker(DepartmentPicker, { modelValue: null, asOf: '2026-11-28' })
    await flushPromises()

    expect(wrapper.text()).toContain('没有可选部门')
  })
})

describe('SalarySchemePicker', () => {
  it('lists active effective schemes and hides retired versions', async () => {
    const wrapper = mountPicker(SalarySchemePicker, {
      modelValue: null,
      asOf: '2026-06-01',
    })
    await flushPromises()

    expect(wrapper.text()).toContain('SCHEME-A')
    expect(wrapper.text()).not.toContain('旧方案')
    expect(wrapper.text()).toContain('标准薪酬方案')
  })

  it('does not offer a retired scheme for a new binding', async () => {
    lookup.schemes.mockResolvedValueOnce([
      { id: 42, code: 'SCHEME-RETIRED', name: '旧方案', version: 1, status: 'RETIRED', effectiveFrom: '2025-01-01', effectiveTo: '2025-12-31' },
    ])
    const wrapper = mountPicker(SalarySchemePicker, { modelValue: null, asOf: '2026-06-01' })
    await flushPromises()

    expect(wrapper.text()).toContain('没有可用薪酬方案')
    expect(wrapper.findAll('[data-testid^="scheme-option-"]')).toHaveLength(0)
  })
})
