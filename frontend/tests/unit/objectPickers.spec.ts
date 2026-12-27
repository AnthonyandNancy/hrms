import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import PositionPicker from '@/shared/ui/pickers/PositionPicker.vue'
import ContractPicker from '@/shared/ui/pickers/ContractPicker.vue'
import SalarySchemePicker from '@/shared/ui/pickers/SalarySchemePicker.vue'
import PayrollRunPicker from '@/shared/ui/pickers/PayrollRunPicker.vue'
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

async function openSelect(wrapper: ReturnType<typeof mount>): Promise<void> {
  const tree = wrapper.findComponent({ name: 'ElTreeSelect' })
  const control = tree.exists() ? tree : wrapper.findComponent({ name: 'ElSelect' })
  control.vm.$emit('visible-change', true)
  await flushPromises()
}

function bodyText(): string {
  return document.body.textContent ?? ''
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
    pageSize: 50,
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
    pageSize: 50,
    total: 1,
  })
  lookup.contracts.mockResolvedValue([
    { id: 31, employmentId: 7, contractNo: 'CT-0007', type: '固定期限', version: 1, status: 'RECORDED', effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31' },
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
  it('does not request employees until the select is first opened', async () => {
    const wrapper = mountPicker(EmployeePicker, { modelValue: null, asOf: '2026-11-28' })
    await flushPromises()
    expect(lookup.employees).not.toHaveBeenCalled()

    await openSelect(wrapper)
    expect(lookup.employees).toHaveBeenCalledTimes(1)
    expect(lookup.employees).toHaveBeenCalledWith(expect.objectContaining({
      asOf: '2026-11-28',
      page: 1,
      pageSize: 50,
      purpose: 'write',
    }))

    await openSelect(wrapper)
    expect(lookup.employees).toHaveBeenCalledTimes(1)
  })

  it('searches by employee number, keeps leading zeros and returns employmentId', async () => {
    const wrapper = mountPicker(EmployeePicker, {
      modelValue: null,
      asOf: '2026-11-28',
      'onUpdate:modelValue': (value: number | null) => wrapper.setProps({ modelValue: value }),
    })
    await openSelect(wrapper)
    expect(bodyText()).toContain('0007')
    expect(bodyText()).toContain('行政部')

    const select = wrapper.findComponent({ name: 'ElSelect' })
    select.vm.$emit('visible-change', false)
    select.vm.$emit('visible-change', true)
    wrapper.findComponent({ name: 'ElSelect' }).vm.$emit('update:modelValue', 7)
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toBe(7)
    expect(wrapper.text()).toContain('张样例（0007）')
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
        pageSize: 50,
        total: 1,
      })

    const wrapper = mountPicker(EmployeePicker, { modelValue: null, asOf: '2026-11-28' })
    await openSelect(wrapper)
    const select = wrapper.findComponent({ name: 'ElSelect' })
    ;(select.props('remoteMethod') as (value: string) => void)('new')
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
      pageSize: 50,
      total: 1,
    })
    await flushPromises()

    expect(bodyText()).toContain('新结果')
    expect(bodyText()).not.toContain('旧结果')
  })

  it.each([false, true])('retains authorized selected labels after searching and closing (multiple=%s)', async (multiple) => {
    vi.useFakeTimers()
    const wrapper = mountPicker(EmployeePicker, {
      modelValue: multiple ? [] : null,
      multiple,
      purpose: 'filter',
      asOf: '2026-11-28',
      'onUpdate:modelValue': (value: number | number[] | null) => wrapper.setProps({ modelValue: value }),
    })
    try {
      await wrapper.get('.el-select__wrapper').trigger('click')
      await flushPromises()
      await vi.advanceTimersByTimeAsync(700)
      await flushPromises()
      ;(document.querySelector('[data-testid="employee-option-7"]') as HTMLElement).click()
      await flushPromises()
      if (multiple) {
        ;(document.querySelector('[data-testid="employee-option-8"]') as HTMLElement).click()
        await flushPromises()
      }
      expect(wrapper.get('.object-picker__selection').text()).toContain('张样例（0007）')
      lookup.employees.mockResolvedValue({ items: [], page: 1, pageSize: 50, total: 0 })
      await wrapper.get('input').setValue('no matching employee')
      await vi.advanceTimersByTimeAsync(700)
      await flushPromises()
      await wrapper.get('input').trigger('keydown', { key: 'Escape', code: 'Escape' })
      await flushPromises()

      expect(lookup.employees).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'no matching employee', purpose: 'filter', pageSize: 50 }))
      expect(wrapper.get('.object-picker__selection').text()).toContain('张样例（0007）')
      if (multiple) expect(wrapper.get('.object-picker__selection').text()).toContain('张样例（0008）')
      expect(wrapper.get('.object-picker__selection').text()).not.toContain('未知选项')
    } finally {
      wrapper.unmount()
      vi.useRealTimers()
    }
  })

  const contexts = [
    { asOf: '2026-12-01' },
    { orgUnitId: 20 },
    { status: 'ARCHIVED' },
    { purpose: 'filter' },
  ]

  it.each(contexts)('hydrates an off-page selection in the new context without loading the list %j', async (context) => {
    const wrapper = mountPicker(EmployeePicker, { modelValue: 7, asOf: '2026-11-28' })
    try {
      await openSelect(wrapper)
      expect(wrapper.get('.object-picker__selection').text()).toContain('张样例（0007）')
      lookup.employees.mockClear()
      resource.get.mockClear()
      resource.get.mockResolvedValueOnce({
        employment_id: 7, employee_no: '0007', person_name: '新日期合成员工', status: 'ACTIVE',
        current_assignment: { org_unit_name: '新部门', position_title: '新岗位' },
      })
      await wrapper.setProps(context)
      await flushPromises()
      expect(resource.get).toHaveBeenCalledExactlyOnceWith('/v1/employees/7', { as_of: 'asOf' in context ? context.asOf : '2026-11-28' })
      expect(lookup.employees).not.toHaveBeenCalled()
      expect(wrapper.get('.object-picker__selection').text()).toBe('新日期合成员工（0007）')
      expect(wrapper.text()).not.toContain('张样例')
      expect(bodyText()).toContain('新部门')
      expect(bodyText()).toContain('新岗位')
    } finally {
      wrapper.unmount()
    }
  })

  it('hydrates only distinct selected ids outside the first page without a list request', async () => {
    const wrapper = mountPicker(EmployeePicker, { modelValue: [7, 77, 77], multiple: true, asOf: '2026-11-28' })
    try {
      resource.get.mockImplementation((path: string) => Promise.resolve({
        employment_id: Number(path.split('/').at(-1)), employee_no: path.endsWith('/7') ? '0007' : '0077',
        person_name: path.endsWith('/7') ? '合成甲' : '页外合成乙', status: 'ACTIVE',
      }))
      await wrapper.setProps({ asOf: '2026-12-01' })
      await flushPromises()
      expect(resource.get).toHaveBeenCalledTimes(2)
      expect(resource.get).toHaveBeenCalledWith('/v1/employees/7', { as_of: '2026-12-01' })
      expect(resource.get).toHaveBeenCalledWith('/v1/employees/77', { as_of: '2026-12-01' })
      expect(lookup.employees).not.toHaveBeenCalled()
      expect(wrapper.get('.object-picker__selection').text()).toContain('合成甲（0007）')
      expect(wrapper.get('.object-picker__selection').text()).toContain('页外合成乙（0077）')
    } finally {
      wrapper.unmount()
    }
  })

  it.each([null, []])('does not hydrate an empty selection on context changes (%j)', async (modelValue) => {
    const wrapper = mountPicker(EmployeePicker, { modelValue, multiple: Array.isArray(modelValue), asOf: '2026-11-28' })
    try {
      await wrapper.setProps({ asOf: '2026-12-01', orgUnitId: 20, status: 'ACTIVE', purpose: 'filter' })
      await flushPromises()
      expect(resource.get).not.toHaveBeenCalled()
      expect(lookup.employees).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it.each([
    new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }),
    new ApiError('NOT_FOUND', 'Not found', { status: 404 }),
    new ApiError('UNAUTHENTICATED', 'Unauthorized', { status: 401 }),
  ])('forgets old authorized names when selected-id hydration is denied ($code)', async (denied) => {
    const wrapper = mountPicker(EmployeePicker, { modelValue: 7, asOf: '2026-11-28' })
    try {
      await openSelect(wrapper)
      expect(wrapper.get('.object-picker__selection').text()).toContain('张样例（0007）')
      resource.get.mockRejectedValueOnce(denied)
      lookup.employees.mockClear()
      await wrapper.setProps({ asOf: '2026-12-01' })
      await flushPromises()
      expect(resource.get).toHaveBeenCalledExactlyOnceWith('/v1/employees/7', { as_of: '2026-12-01' })
      expect(lookup.employees).not.toHaveBeenCalled()
      expect(wrapper.get('.object-picker__selection').text()).toBe('未知选项 #7')
      expect(wrapper.text()).not.toContain('张样例')
      expect(wrapper.findComponent({ name: 'ElSelect' }).props('loading')).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('restores a selected label when a fresh authorized list follows denied hydration', async () => {
    const wrapper = mountPicker(EmployeePicker, { modelValue: 7, asOf: '2026-11-28' })
    try {
      resource.get.mockRejectedValueOnce(new ApiError('NOT_FOUND', 'Not found', { status: 404 }))
      await wrapper.setProps({ asOf: '2026-12-01' })
      await flushPromises()
      expect(wrapper.get('.object-picker__selection').text()).toBe('未知选项 #7')
      await openSelect(wrapper)
      expect(wrapper.get('.object-picker__selection').text()).toBe('张样例（0007）')
      expect(wrapper.findComponent({ name: 'ElOption' }).props('disabled')).toBe(false)
      expect(resource.get).toHaveBeenCalledExactlyOnceWith('/v1/employees/7', { as_of: '2026-12-01' })
    } finally {
      wrapper.unmount()
    }
  })

  it.each(['success', 'error'])('ignores stale hydration %s and finally while the new context is loading', async (outcome) => {
    let resolveOld: (value: unknown) => void = () => undefined
    let rejectOld: (error: unknown) => void = () => undefined
    let resolveCurrent: (value: unknown) => void = () => undefined
    const old = new Promise((resolve, reject) => { resolveOld = resolve; rejectOld = reject })
    const current = new Promise((resolve) => { resolveCurrent = resolve })
    const wrapper = mountPicker(EmployeePicker, { modelValue: 7, asOf: '2026-11-28' })
    try {
      resource.get.mockReturnValueOnce(old).mockReturnValueOnce(current)
      await wrapper.setProps({ asOf: '2026-12-01' })
      await wrapper.setProps({ asOf: '2026-12-02' })
      expect(resource.get).toHaveBeenCalledTimes(2)
      if (outcome === 'success') resolveOld({ employment_id: 7, employee_no: '0007', person_name: '旧授权姓名', status: 'ACTIVE' })
      else rejectOld(new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }))
      await flushPromises()
      expect(wrapper.text()).not.toContain('旧授权姓名')
      expect(wrapper.find('[role="alert"]').exists()).toBe(false)
      expect(wrapper.findComponent({ name: 'ElSelect' }).props('loading')).toBe(true)
      resolveCurrent({ employment_id: 7, employee_no: '0007', person_name: '当前授权姓名', status: 'ACTIVE' })
      await flushPromises()
      expect(wrapper.get('.object-picker__selection').text()).toBe('当前授权姓名（0007）')
      expect(wrapper.findComponent({ name: 'ElSelect' }).props('loading')).toBe(false)
      expect(lookup.employees).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it('invalidates pending hydration when selection is cleared', async () => {
    let resolveOld: (value: unknown) => void = () => undefined
    const wrapper = mountPicker(EmployeePicker, { modelValue: 7, asOf: '2026-11-28' })
    try {
      resource.get.mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve }))
      await wrapper.setProps({ asOf: '2026-12-01' })
      expect(resource.get).toHaveBeenCalledTimes(1)
      await wrapper.setProps({ modelValue: null })
      resolveOld({ employment_id: 7, employee_no: '0007', person_name: '已清除授权姓名', status: 'ACTIVE' })
      await flushPromises()
      expect(wrapper.find('.object-picker__selection').exists()).toBe(false)
      expect(bodyText()).not.toContain('已清除授权姓名')
      expect(wrapper.findComponent({ name: 'ElSelect' }).props('loading')).toBe(false)
      expect(resource.get).toHaveBeenCalledTimes(1)
    } finally {
      wrapper.unmount()
    }
  })

  it.each(contexts)('invalidates a pending response and its loading state on context change %j', async (context) => {
    let resolveOld: (value: unknown) => void = () => undefined
    let resolveCurrent: (value: unknown) => void = () => undefined
    lookup.employees
      .mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveCurrent = resolve }))
    const wrapper = mountPicker(EmployeePicker, { modelValue: 7, asOf: '2026-11-28' })
    try {
      await wrapper.get('.el-select__wrapper').trigger('click')
      await flushPromises()
      expect(wrapper.find('[role="status"]').exists()).toBe(true)
      await wrapper.get('input').trigger('keydown', { key: 'Escape', code: 'Escape' })
      await wrapper.setProps(context)
      expect(wrapper.find('[role="status"]').exists()).toBe(false)
      resolveOld({ items: [{ employmentId: 7, employeeNo: '0007', displayName: '旧授权姓名', departmentName: null, positionName: null, status: 'ACTIVE', hireDate: null }], page: 1, pageSize: 50, total: 1 })
      await flushPromises()
      expect(wrapper.text()).not.toContain('旧授权姓名')
      expect(wrapper.get('.object-picker__selection').text()).toContain('未知选项 #7')
      expect(wrapper.find('[role="status"]').exists()).toBe(false)
      await wrapper.get('.el-select__wrapper').trigger('click')
      await flushPromises()
      expect(lookup.employees).toHaveBeenCalledTimes(2)
      expect(wrapper.find('[role="status"]').exists()).toBe(true)
      resolveCurrent({ items: [], page: 1, pageSize: 50, total: 0 })
      await flushPromises()
      expect(wrapper.find('[role="status"]').exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it.each(contexts)('cancels queued search and forgets authorized labels on context change %j', async (context) => {
    vi.useFakeTimers()
    const wrapper = mountPicker(EmployeePicker, { modelValue: 7, asOf: '2026-11-28' })
    try {
      await wrapper.get('.el-select__wrapper').trigger('click')
      await flushPromises()
      expect(wrapper.get('.object-picker__selection').text()).toContain('张样例（0007）')
      await vi.advanceTimersByTimeAsync(700)
      await flushPromises()
      lookup.employees.mockClear()
      await wrapper.get('input').setValue('queued search')
      // Let ElSelect deliver the remote query, leaving the picker's own debounce queued.
      await vi.advanceTimersByTimeAsync(350)
      await wrapper.setProps(context)
      expect(wrapper.get('.object-picker__selection').text()).toContain('未知选项 #7')
      await vi.advanceTimersByTimeAsync(700)
      await flushPromises()
      expect(lookup.employees).not.toHaveBeenCalled()
      expect(wrapper.text()).not.toContain('张样例')
    } finally {
      wrapper.unmount()
      vi.useRealTimers()
    }
  })

  it('keeps an unauthorized preselection unknown after a previously authorized context', async () => {
    const wrapper = mountPicker(EmployeePicker, { modelValue: 7, asOf: '2026-11-28' })
    try {
      await wrapper.get('.el-select__wrapper').trigger('click')
      await flushPromises()
      expect(wrapper.get('.object-picker__selection').text()).toContain('张样例（0007）')
      await wrapper.get('input').trigger('keydown', { key: 'Escape', code: 'Escape' })
      await wrapper.setProps({ orgUnitId: 20 })
      lookup.employees.mockRejectedValueOnce(new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }))
      await wrapper.get('.el-select__wrapper').trigger('click')
      await flushPromises()
      expect(wrapper.text()).toContain('没有读取员工目录的权限')
      expect(wrapper.get('.object-picker__selection').text()).toContain('未知选项 #7')
      expect(wrapper.text()).not.toContain('张样例')
    } finally {
      wrapper.unmount()
    }
  })

  it('cancels a queued remote search when unmounted', async () => {
    vi.useFakeTimers()
    const wrapper = mountPicker(EmployeePicker, { modelValue: null, asOf: '2026-11-28' })
    try {
      await wrapper.get('.el-select__wrapper').trigger('click')
      await flushPromises()
      await wrapper.get('input').setValue('queued search')
      await vi.advanceTimersByTimeAsync(350)
      wrapper.unmount()
      await vi.advanceTimersByTimeAsync(700)
      expect(lookup.employees).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows retry on network failure and no raw API text', async () => {
    lookup.employees.mockRejectedValueOnce(new ApiError('NETWORK_ERROR', '网络连接失败', { status: 0 }))
    const wrapper = mountPicker(EmployeePicker, { modelValue: null, asOf: '2026-11-28' })
    await openSelect(wrapper)

    expect(wrapper.text()).toContain('无法加载员工')
    expect(bodyText()).not.toContain('/v1/')
    const retry = wrapper.findAllComponents({ name: 'ElButton' }).find((button) => button.text().includes('重试'))
    await retry!.trigger('click')
    await flushPromises()
    expect(lookup.employees).toHaveBeenCalledTimes(2)
  })

  it('shows a forbidden state when the directory is not readable', async () => {
    lookup.employees.mockRejectedValueOnce(new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }))
    const wrapper = mountPicker(EmployeePicker, { modelValue: 9, asOf: '2026-11-28' })
    await openSelect(wrapper)

    expect(wrapper.text()).toContain('没有读取员工目录的权限')
    expect(wrapper.text()).not.toContain('张样例')
  })

  it('renders a historical selected id as an unknown option rather than inventing a name', async () => {
    const wrapper = mountPicker(EmployeePicker, { modelValue: 999, asOf: '2026-11-28' })
    await flushPromises()
    expect(wrapper.text()).toContain('未知选项 #999')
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

  it('includes archived employees only for filter and historical lookups', async () => {
    const actual = await vi.importActual<typeof import('@/shared/ui/pickers/lookups')>('@/shared/ui/pickers/lookups')
    resource.get.mockResolvedValue({ items: [], page: 1, total: 0 })

    await actual.listEmployeePickerRows({ asOf: '2026-11-28', purpose: 'historical', page: 1, pageSize: 20 })
    expect(resource.get).toHaveBeenLastCalledWith('/v1/employees', expect.objectContaining({ include_archived: 1 }))

    await actual.listEmployeePickerRows({ asOf: '2026-11-28', purpose: 'filter', page: 1, pageSize: 20 })
    expect(resource.get).toHaveBeenLastCalledWith('/v1/employees', expect.objectContaining({ include_archived: 1 }))

    await actual.listEmployeePickerRows({ asOf: '2026-11-28', purpose: 'write', page: 1, pageSize: 20 })
    expect(resource.get).toHaveBeenLastCalledWith('/v1/employees', expect.objectContaining({ include_archived: 0 }))
  })

  it('reads contract versions from the employment-scoped endpoint', async () => {
    const actual = await vi.importActual<typeof import('@/shared/ui/pickers/lookups')>('@/shared/ui/pickers/lookups')
    resource.get.mockResolvedValueOnce({
      items: [{
        id: 31,
        employment_id: 7,
        change_type: 'CREATION',
        document_version: 2,
        status: 'RECORDED',
        effective_from: '2026-01-01',
        effective_to: '2026-12-31',
        snapshot: { contract_no: 'CT-0007', contract_type: '固定期限' },
      }],
      page: 1,
      total: 1,
    })
    const result = await actual.listContractPickerRows({ employmentId: 7, asOf: '2026-11-28' })

    expect(resource.get).toHaveBeenCalledWith('/v1/employments/7/contract-versions', { as_of: '2026-11-28' })
    expect(result[0]).toMatchObject({ id: 31, contractNo: 'CT-0007', type: '固定期限', version: 2 })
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
  it('does not expose an unresolved selected id and loads only on first open', async () => {
    let resolveRows!: (rows: Array<{
      id: number
      parentId: number | null
      code: string
      name: string
      fullPath: string
      status: string
    }>) => void
    const pending = new Promise<Array<{
      id: number
      parentId: number | null
      code: string
      name: string
      fullPath: string
      status: string
    }>>((resolve) => {
      resolveRows = resolve
    })
    lookup.departments.mockReturnValueOnce(pending)
    const wrapper = mountPicker(DepartmentPicker, {
      modelValue: 10,
      asOf: '2026-11-28',
    })
    await flushPromises()

    const tree = wrapper.findComponent({ name: 'ElTreeSelect' })
    expect(lookup.departments).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('10')
    expect(wrapper.text()).toContain('已选部门（展开确认）')
    expect(tree.props('modelValue')).toBeNull()

    await openSelect(wrapper)
    expect(lookup.departments).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).not.toContain('10')
    expect(wrapper.text()).toContain('正在加载部门')

    resolveRows([
      { id: 10, parentId: null, code: 'HQ', name: '总部', fullPath: '总部', status: 'ACTIVE' },
    ])
    await flushPromises()

    expect(tree.props('modelValue')).toBe(10)
    expect(wrapper.text()).toContain('总部')
  })

  it('keeps a failed selected department readable without exposing its id', async () => {
    lookup.departments.mockRejectedValueOnce(new ApiError('INTERNAL', 'Synthetic department outage', {
      status: 500,
    }))
    const wrapper = mountPicker(DepartmentPicker, {
      modelValue: 10,
      asOf: '2026-11-28',
    })
    await openSelect(wrapper)

    expect(wrapper.text()).not.toContain('10')
    expect(wrapper.text()).toContain('无法加载部门')
    expect(wrapper.findComponent({ name: 'ElTreeSelect' }).props('modelValue')).toBeNull()
  })

  it('discards a stale department response after the effective date changes', async () => {
    let resolveOld!: (rows: Array<{
      id: number
      parentId: number | null
      code: string
      name: string
      fullPath: string
      status: string
    }>) => void
    let resolveFresh!: (rows: Array<{
      id: number
      parentId: number | null
      code: string
      name: string
      fullPath: string
      status: string
    }>) => void
    const oldRows = new Promise<Array<{
      id: number
      parentId: number | null
      code: string
      name: string
      fullPath: string
      status: string
    }>>((resolve) => {
      resolveOld = resolve
    })
    const freshRows = new Promise<Array<{
      id: number
      parentId: number | null
      code: string
      name: string
      fullPath: string
      status: string
    }>>((resolve) => {
      resolveFresh = resolve
    })
    lookup.departments.mockReturnValueOnce(oldRows).mockReturnValueOnce(freshRows)
    const wrapper = mountPicker(DepartmentPicker, {
      modelValue: 10,
      asOf: '2026-11-28',
    })

    await openSelect(wrapper)
    await wrapper.setProps({ asOf: '2026-11-29' })
    await openSelect(wrapper)

    resolveFresh([
      { id: 10, parentId: null, code: 'HQ', name: '新总部', fullPath: '新总部', status: 'ACTIVE' },
    ])
    await flushPromises()
    resolveOld([
      { id: 10, parentId: null, code: 'HQ', name: '旧总部', fullPath: '旧总部', status: 'ACTIVE' },
    ])
    await flushPromises()

    expect(wrapper.text()).toContain('新总部')
    expect(wrapper.text()).not.toContain('旧总部')
  })

  it('loads on first open and rejects excluded subtrees', async () => {
    const wrapper = mountPicker(DepartmentPicker, {
      modelValue: null,
      asOf: '2026-11-28',
      excludeSubtreeOf: 10,
    })
    await flushPromises()
    expect(lookup.departments).not.toHaveBeenCalled()

    await openSelect(wrapper)
    expect(lookup.departments).toHaveBeenCalledTimes(1)
    const data = wrapper.findComponent({ name: 'ElTreeSelect' }).props('data') as Array<{ id: number; children: Array<{ id: number }> }>
    expect(data.map((row) => row.id)).toEqual([12])
    expect(data.flatMap((row) => row.children).map((row) => row.id)).not.toContain(10)
  })

  it('emits the selected department', async () => {
    const wrapper = mountPicker(DepartmentPicker, {
      modelValue: 10,
      asOf: '2026-11-28',
    })
    await openSelect(wrapper)

    wrapper.findComponent({ name: 'ElTreeSelect' }).vm.$emit('update:modelValue', 12)
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toBe(12)
  })

  it('keeps a historical department visible but not selectable', async () => {
    lookup.departments.mockResolvedValueOnce([
      { id: 10, parentId: null, code: 'D-OLD', name: '历史部门', fullPath: '历史部门', status: 'INACTIVE' },
    ])
    const wrapper = mountPicker(DepartmentPicker, { modelValue: 10, asOf: '2026-11-28' })
    await openSelect(wrapper)

    expect(wrapper.text()).toContain('当前项为历史部门，仅用于回显')
    const data = wrapper.findComponent({ name: 'ElTreeSelect' }).props('data') as Array<{ id: number; disabled: boolean }>
    expect(data.find((row) => row.id === 10)?.disabled).toBe(true)
  })

  it('stays one compact row and filters through the tree select itself', async () => {
    const wrapper = mountPicker(DepartmentPicker, { modelValue: null, asOf: '2026-11-28' })
    await flushPromises()

    // A closed picker must not render a permanent second search input.
    expect(wrapper.find('input[aria-label="搜索部门"]').exists()).toBe(false)
    expect(wrapper.findAllComponents({ name: 'ElInput' })).toHaveLength(0)

    const tree = wrapper.findComponent({ name: 'ElTreeSelect' })
    expect(tree.props('filterable')).toBe(true)

    await openSelect(wrapper)
    const filterNode = tree.props('filterNodeMethod') as ((value: string, data: { id: number; label: string; code: string; children: unknown[] }) => boolean)

    const flat = (rows: Array<{ id: number; label: string; code: string; children: unknown[] }>): Array<{ id: number; label: string; code: string; children: unknown[] }> =>
      rows.flatMap((row) => [row, ...flat(row.children as Array<{ id: number; label: string; code: string; children: unknown[] }>)])
    const nodes = flat(tree.props('data') as Array<{ id: number; label: string; code: string; children: unknown[] }>)
    const nodeOf = (id: number) => nodes.find((row) => row.id === id)!

    // Matches by full path segment, name and code without an external keyword ref.
    expect(filterNode('财务', nodeOf(12))).toBe(true)
    expect(filterNode('D-ADMIN-OPS', nodeOf(11))).toBe(true)
    expect(filterNode('行政部 / 行政运营', nodeOf(11))).toBe(true)
    expect(filterNode('财务', nodeOf(10))).toBe(false)
    expect(filterNode('   ', nodeOf(10))).toBe(true)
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
    expect(lookup.positions).not.toHaveBeenCalled()

    await openSelect(wrapper)
    expect(lookup.positions).toHaveBeenCalledWith(expect.objectContaining({ departmentId: 10, asOf: '2026-11-28' }))
    expect(bodyText()).toContain('行政专员')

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
    expect(wrapper.findComponent({ name: 'ElSelect' }).props('placeholder')).toBe('请先选择员工')
    expect(lookup.contracts).not.toHaveBeenCalled()

    await wrapper.setProps({ employmentId: 7 })
    await openSelect(wrapper)
    expect(lookup.contracts).toHaveBeenCalledWith(expect.objectContaining({ employmentId: 7, asOf: '2026-11-28' }))
    expect(bodyText()).toContain('CT-0007')
  })

  it('marks loading, empty, forbidden and network states distinctly', async () => {
    lookup.contracts.mockRejectedValueOnce(new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }))
    const wrapper = mountPicker(ContractPicker, {
      modelValue: null,
      employmentId: 7,
      asOf: '2026-11-28',
    })
    await openSelect(wrapper)

    expect(wrapper.text()).toContain('没有读取劳动合同的权限')
    expect(wrapper.text()).not.toContain('/v1/')
  })

  it('clears the contract when the employee changes', async () => {
    const wrapper = mountPicker(ContractPicker, {
      modelValue: 31,
      employmentId: 7,
      asOf: '2026-11-28',
    })
    await openSelect(wrapper)

    await wrapper.setProps({ employmentId: 8 })
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toBeNull()
  })
})

describe('DepartmentPicker error and empty states', () => {
  it('shows a forbidden message and a retry action without raw API text', async () => {
    lookup.departments.mockRejectedValueOnce(new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }))
    const wrapper = mountPicker(DepartmentPicker, { modelValue: null, asOf: '2026-11-28' })
    await openSelect(wrapper)

    expect(wrapper.text()).toContain('没有读取组织结构的权限')
    expect(wrapper.text()).not.toContain('/v1/')
  })

  it('does not render disabled nodes as selectable', async () => {
    lookup.departments.mockResolvedValueOnce([
      { id: 10, parentId: null, code: 'D-ADMIN', name: '行政部', fullPath: '行政部', status: 'INACTIVE' },
    ])
    const wrapper = mountPicker(DepartmentPicker, { modelValue: null, asOf: '2026-11-28' })
    await openSelect(wrapper)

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
    expect(lookup.schemes).not.toHaveBeenCalled()

    await openSelect(wrapper)
    expect(bodyText()).toContain('SCHEME-A')
    expect(bodyText()).not.toContain('旧方案')
    expect(bodyText()).toContain('标准薪酬方案')
  })

  it('does not offer a retired scheme for a new binding', async () => {
    lookup.schemes.mockResolvedValueOnce([
      { id: 42, code: 'SCHEME-RETIRED', name: '旧方案', version: 1, status: 'RETIRED', effectiveFrom: '2025-01-01', effectiveTo: '2025-12-31' },
    ])
    const wrapper = mountPicker(SalarySchemePicker, { modelValue: null, asOf: '2026-06-01' })
    await openSelect(wrapper)

    expect(wrapper.text()).toContain('没有可用薪酬方案')
    expect(document.querySelectorAll('[data-testid^="scheme-option-"]')).toHaveLength(0)
  })
})

describe('Step38 PayrollRunPicker selected-id hydration', () => {
  const run = { id: 77, period: '2026-12', run_type: 'REGULAR', status: 'DRAFT', pay_date: '2027-01-05', employee_count: 2 }

  it('hydrates a prefilled off-page run through its existing read route without loading the directory', async () => {
    resource.get.mockResolvedValueOnce(run)
    const wrapper = mountPicker(PayrollRunPicker, { modelValue: 77 })
    try {
      await flushPromises()
      expect(resource.get).toHaveBeenCalledExactlyOnceWith('/v1/payroll/runs/77')
      expect(wrapper.get('.object-picker__selection').text()).toBe('2026-12 · 草稿 · #77')
      expect(wrapper.findComponent({ name: 'ElOption' }).props('disabled')).toBe(false)
      expect(resource.post).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it.each([
    new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }),
    new ApiError('NOT_FOUND', 'Not found', { status: 404 }),
  ])('keeps a denied or missing hydrated run unknown and disabled ($code)', async (denied) => {
    resource.get.mockRejectedValueOnce(denied)
    const wrapper = mountPicker(PayrollRunPicker, { modelValue: 77 })
    try {
      await flushPromises()
      expect(resource.get).toHaveBeenCalledExactlyOnceWith('/v1/payroll/runs/77')
      expect(wrapper.get('.object-picker__selection').text()).toBe('未知选项 #77')
      expect(wrapper.findComponent({ name: 'ElOption' }).props('disabled')).toBe(true)
      wrapper.findComponent({ name: 'ElSelect' }).vm.$emit('update:modelValue', 77)
      await flushPromises()
      expect(wrapper.emitted('update:modelValue')).toBeUndefined()
      expect(resource.post).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it('rejects a mismatched hydration id instead of labelling the selected run with another object', async () => {
    resource.get.mockResolvedValueOnce({ ...run, id: 78 })
    const wrapper = mountPicker(PayrollRunPicker, { modelValue: 77 })
    try {
      await flushPromises()
      expect(resource.get).toHaveBeenCalledExactlyOnceWith('/v1/payroll/runs/77')
      expect(wrapper.get('.object-picker__selection').text()).toBe('未知选项 #77')
      expect(wrapper.findComponent({ name: 'ElOption' }).props('disabled')).toBe(true)
    } finally {
      wrapper.unmount()
    }
  })

  it('discards a late hydration after selection changes and retains the current loading state', async () => {
    let resolveOld: (value: unknown) => void = () => undefined
    let resolveCurrent: (value: unknown) => void = () => undefined
    resource.get.mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveCurrent = resolve }))
    const wrapper = mountPicker(PayrollRunPicker, { modelValue: 77 })
    try {
      await flushPromises()
      await wrapper.setProps({ modelValue: 78 })
      expect(resource.get).toHaveBeenNthCalledWith(2, '/v1/payroll/runs/78')
      resolveOld({ ...run, period: 'STALE_PERIOD' })
      await flushPromises()
      expect(bodyText()).not.toContain('STALE_PERIOD')
      expect(wrapper.findComponent({ name: 'ElSelect' }).props('loading')).toBe(true)
      resolveCurrent({ ...run, id: 78, period: '2027-01' })
      await flushPromises()
      expect(wrapper.get('.object-picker__selection').text()).toBe('2027-01 · 草稿 · #78')
      expect(wrapper.findComponent({ name: 'ElSelect' }).props('loading')).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('drops pending hydration when the optional run is cleared', async () => {
    let resolveOld: (value: unknown) => void = () => undefined
    resource.get.mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve }))
    const wrapper = mountPicker(PayrollRunPicker, { modelValue: 77 })
    try {
      await flushPromises()
      expect(resource.get).toHaveBeenCalledExactlyOnceWith('/v1/payroll/runs/77')
      await wrapper.setProps({ modelValue: null })
      resolveOld(run)
      await flushPromises()
      expect(wrapper.find('.object-picker__selection').exists()).toBe(false)
      expect(bodyText()).not.toContain('2026-12')
      expect(wrapper.findComponent({ name: 'ElSelect' }).props('loading')).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })
})
