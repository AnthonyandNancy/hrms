import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import ActionGate from '@/components/ActionGate.vue'
import Can from '@/components/Can.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import CasePicker from '@/shared/ui/pickers/CasePicker.vue'
import PayrollRunPicker from '@/shared/ui/pickers/PayrollRunPicker.vue'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'

const auth = vi.hoisted(() => ({
  bootstrap: vi.fn(),
  permissions: vi.fn(),
  login: vi.fn(),
  verifyTotp: vi.fn(),
}))

vi.mock('@/api', () => ({
  getApi: () => ({ auth }),
}))

const resource = vi.hoisted(() => ({
  get: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourcePost: vi.fn(),
}))

const authenticated = {
  authenticated: true,
  principal: {
    userId: 7,
    employmentId: 1,
    displayName: 'Synthetic User',
    email: 'synthetic@example.test',
    employmentNo: 'E1001',
    jobTitle: 'Tester',
    orgName: 'Synthetic Org',
    initials: 'SU',
    isPrivileged: false,
    hasMfa: true,
    authVersion: 3,
    tenantTimezone: 'Asia/Shanghai',
  },
  capabilities: ['people.employee.read', 'people.employee.manage', 'payroll.run.read'],
  csrfToken: 'csrf',
  sessionExpiresAt: null,
  mfaEnrollmentRequired: false,
}

const employeePage = {
  id: 11,
  page_code: 'hr-employees',
  node_type: 'workspace',
  parent_id: 1,
  parent_code: 'HR',
  route_key: 'hr-employees',
  path: '/hr/employees',
  component_key: 'hr/employees/index',
  name_zh: '员工列表',
  menu_group: '员工档案',
  menu_label: '员工列表',
  label: '员工列表',
  icon_key: 'User',
  icon: 'User',
  sort_order: 10,
  order: 10,
  menu_visible: true,
  state: 'ACTIVE',
  required_read_code: 'people.employee.read',
  required_capability: 'people.employee.read',
  detail_of: null,
  protected: false,
  version: 1,
  actions: ['people.employee.read', 'people.employee.manage'],
  required_apis: ['GET /v1/employees'],
  parent_chain_active: true,
  page_actions: ['hr.employees.create.employment'],
  granted_by_role: ['HR_ADMIN'],
  field_profiles: ['P1_INTERNAL'],
  field_profile_max: 'P1_INTERNAL',
}

function permissions(overrides: Record<string, unknown> = {}) {
  const actions = ['people.employee.read', 'people.employee.manage', 'payroll.run.read']
  return {
    catalog_version: 7,
    auth_version: 3,
    roles: [{ code: 'HR_ADMIN', name: '人事管理员', valid_from: '2026-01-01T00:00:00Z', valid_to: null }],
    accessible_pages: [employeePage],
    menus: [{
      key: 'people',
      label: '员工档案',
      path: '/hr/employees',
      icon: 'User',
      order: 10,
      expandable: true,
      children: [{
        key: 'hr-employees',
        page_code: 'hr-employees',
        label: '员工列表',
        path: '/hr/employees',
        icon: 'User',
        order: 10,
        capability: 'people.employee.read',
      }],
      pages: [],
    }],
    page_actions: {
      'hr-employees': ['hr.employees.create.employment'],
    },
    grants: [{
      capability: 'people.employee.manage',
      anchor_type: 'COMPANY',
      anchor_id: null,
      field_profile: 'P1_INTERNAL',
      purpose_code: 'HR_ADMIN',
      valid_from: '2026-01-01T00:00:00Z',
      valid_to: null,
      source_role: 'HR_ADMIN',
      source_binding_key: 'role:HR_ADMIN',
    }],
    actions,
    action_codes: actions,
    denied: [{
      page_code: 'payroll',
      path: '/payroll',
      reason: 'PAGE_NOT_GRANTED',
    }],
    field_capabilities: ['P1_INTERNAL'],
    scope_labels: [{ anchor_type: 'COMPANY', label: '本公司' }],
    wildcard: false,
    pages: [{ page_code: 'hr-employees', path: '/hr/employees' }],
    ...overrides,
  }
}

function setSession(state: Record<string, unknown>): void {
  setActivePinia(createPinia())
  useSessionStore().$patch({ status: 'authenticated', ...state })
}

function mountWithElement(component: unknown, options: Record<string, unknown> = {}) {
  return mount(component as never, {
    global: { plugins: [ElementPlus] },
    attachTo: document.body,
    ...options,
  }) as ReturnType<typeof mount>
}

async function openPicker(wrapper: ReturnType<typeof mount>): Promise<void> {
  wrapper.findComponent({ name: 'ElSelect' }).vm.$emit('visible-change', true)
  await flushPromises()
}

function bodyText(): string {
  return document.body.textContent ?? ''
}

const casePage = {
  items: [
    {
      id: 71,
      case_no: 'CASE-0071',
      title: '合成调岗申请',
      type: 'TRANSFER',
      application_status: 'IN_APPROVAL',
      effect_status: 'NONE',
    },
    {
      id: 72,
      case_no: 'CASE-0072',
      title: '合成离职申请',
      type: 'OFFBOARDING',
      application_status: 'SUBMITTED',
      effect_status: 'NONE',
    },
  ],
  page: 1,
  page_size: 50,
  total: 2,
}

const payrollPage = {
  items: [
    {
      id: 81,
      period: '2026-11',
      run_type: 'REGULAR',
      status: 'REVIEWED',
      pay_date: '2026-12-10',
      employee_count: 12,
      created_at: '2026-11-20T00:00:00Z',
    },
  ],
  page: 1,
  page_size: 50,
  total: 1,
}

describe('V2.7 permission projection', () => {
  it('stores the catalog snapshot and supports page and action identities', async () => {
    setActivePinia(createPinia())
    auth.bootstrap.mockResolvedValue(authenticated)
    auth.permissions.mockResolvedValue(permissions())

    const session = useSessionStore()
    await session.bootstrap()

    expect(session.catalogVersion).toBe(7)
    expect(session.authVersion).toBe(3)
    expect(session.accessiblePages.map((page) => page.page_code)).toEqual(['hr-employees'])
    expect(session.serverMenus.map((menu) => menu.key)).toEqual(['people'])
    expect(session.pageActions['hr-employees']).toEqual(['hr.employees.create.employment'])
    expect(session.grants[0]?.capability).toBe('people.employee.manage')
    expect(session.permissionSnapshot).toMatchObject({
      catalogVersion: 7,
      authVersion: 3,
      pageActions: { 'hr-employees': ['hr.employees.create.employment'] },
    })
    expect(Object.keys(session.permissionSnapshot).sort()).toEqual([
      'accessiblePages',
      'authVersion',
      'catalogVersion',
      'menus',
      'pageActions',
    ])
    expect(session.canPage('hr-employees')).toBe(true)
    expect(session.canPage('/hr/employees')).toBe(true)
    expect(session.canPage('payroll')).toBe(false)
    expect(session.canAction('hr-employees', 'hr.employees.create.employment')).toBe(true)
    expect(session.canAction('hr-employees', 'hr.employees.create.employment', ['other.action'])).toBe(false)
    expect(session.canAction('hr-employees', 'hr.employees.import.upload')).toBe(false)
    expect(session.canAction('hr-employees', 'hr.employees.import.upload', ['hr.employees.import.upload'])).toBe(true)
  })

  it('keeps deep links available for hidden menus but denies non-active page states', () => {
    setSession({
      accessiblePages: [
        { ...employeePage, menu_visible: false },
        { ...employeePage, page_code: 'draft-page', path: '/draft', state: 'DRAFT' },
      ],
      pages: [
        { pageCode: 'hr-employees', path: '/hr/employees' },
        { pageCode: 'draft-page', path: '/draft' },
      ],
    })

    const session = useSessionStore()
    expect(session.canPage('hr-employees')).toBe(true)
    expect(session.canPage('/draft')).toBe(false)
  })

  it('migrates legacy pages/actions compatibility fields into the V2.7 projection', async () => {
    setActivePinia(createPinia())
    auth.bootstrap.mockResolvedValue(authenticated)
    auth.permissions.mockResolvedValue({
      pages: [{ page_code: 'hr-employees', path: '/hr/employees' }],
      menus: [],
      actions: ['people.employee.read'],
      field_capabilities: [],
      scope_labels: [],
      auth_version: 3,
      wildcard: false,
    })

    const session = useSessionStore()
    await session.bootstrap()

    expect(session.catalogVersion).toBe(0)
    expect(session.accessiblePages).toHaveLength(1)
    expect(session.accessiblePages[0]?.page_code).toBe('hr-employees')
    expect(session.pageActions).toEqual({})
    expect(session.grants).toEqual([])
    expect(session.canPage('hr-employees')).toBe(true)
    expect(session.canAction('hr-employees', 'hr.employees.create.employment')).toBe(false)
  })
})

describe('V2.7 action-aware Can and ActionGate', () => {
  it('uses an action key ahead of a still-valid capability', () => {
    setSession({
      capabilities: ['people.employee.manage'],
      pageActions: { 'hr-employees': ['hr.employees.create.employment'] },
    })

    const denied = mount(Can, {
      props: {
        capability: 'people.employee.manage',
        pageCode: 'hr-employees',
        actionKey: 'hr.employees.import.upload',
      },
      slots: { default: '<button data-testid="create">新增</button>' },
    })
    expect(denied.find('button').exists()).toBe(false)

    const allowed = mount(Can, {
      props: {
        capability: 'people.employee.manage',
        pageCode: 'hr-employees',
        actionKey: 'hr.employees.create.employment',
      },
      slots: { default: '<button data-testid="create">新增</button>' },
    })
    expect(allowed.find('button').exists()).toBe(true)
  })

  it('honours an explicit server allowed_actions list for page and action identity', () => {
    setSession({
      capabilities: ['payroll.run.read'],
      pageActions: {},
    })

    const wrapper = mount(ActionGate, {
      props: {
        pageCode: 'payroll',
        actionKey: 'payroll.run.publish',
        allowedActions: ['payroll.run.publish'],
      },
      slots: { default: '<button>发布</button>' },
    })

    expect(wrapper.find('button').exists()).toBe(true)
  })

  it('does not render an action control when the page projects no action', () => {
    setSession({
      capabilities: ['payroll.run.publish'],
      pageActions: {},
    })

    const wrapper = mount(ActionGate, {
      props: {
        capability: 'payroll.run.publish',
        pageCode: 'payroll',
        actionKey: 'payroll.run.publish',
        mode: 'disable',
      },
      slots: { default: '<button>发布</button>' },
    })

    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.text()).toContain('缺少动作权限 payroll.run.publish')
  })
})

describe('V2.7 shared table and drawer primitives', () => {
  it('normalises numeric widths to px, keeps legacy strings and defaults to auto layout', async () => {
    const columns: DataTableColumn[] = [
      { key: 'name', label: '姓名', width: 180 },
      { key: 'code', label: '编号', minWidth: 140 },
      { key: 'status', label: '状态', width: '96px' },
    ]
    const wrapper = mountWithElement(DataTable, {
      props: {
        columns,
        rows: [{ id: 1, name: '合成员工', code: '0001', status: 'ACTIVE' }],
        total: 1,
        page: 1,
        pageSize: 20,
      },
    })
    await flushPromises()

    const columnsRendered = wrapper.findAllComponents({ name: 'ElTableColumn' })
    expect(columnsRendered[0]?.props('width')).toBe('180px')
    expect(columnsRendered[1]?.props('minWidth')).toBe('140px')
    expect(columnsRendered[2]?.props('width')).toBe('96px')
    expect(wrapper.findComponent({ name: 'ElTable' }).props('tableLayout')).toBe('auto')
  })

  it('allows governance pages to opt into a fixed layout without changing the default', async () => {
    const wrapper = mountWithElement(DataTable, {
      props: {
        columns: [{ key: 'name', label: '姓名', width: 180 }],
        rows: [{ id: 1, name: '合成员工' }],
        total: 1,
        page: 1,
        pageSize: 20,
        layout: 'fixed',
      },
    })
    await flushPromises()

    expect(wrapper.findComponent({ name: 'ElTable' }).props('tableLayout')).toBe('fixed')
    expect(wrapper.find('.data-table__scroller').exists()).toBe(true)
  })

  it('adds the xl authorization drawer width while preserving the body and footer regions', async () => {
    mountWithElement(FormDrawer, {
      props: { modelValue: true, title: '角色授权', size: 'xl' },
      slots: { default: '<p>authorization body</p>' },
    })
    await flushPromises()

    expect(document.querySelector('.form-drawer__body')?.textContent).toContain('authorization body')
    expect(document.querySelector('.form-drawer__footer')).not.toBeNull()
    const drawer = mount(FormDrawer, {
      global: { plugins: [ElementPlus] },
      props: { modelValue: true, title: '角色授权', size: 'xl' },
      attachTo: document.body,
    })
    await flushPromises()
    expect(drawer.findComponent({ name: 'ElDrawer' }).props('size')).toBe('1100px')
  })
})

describe('CasePicker', () => {
  beforeEach(() => {
    resource.get.mockReset()
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('loads lazily, renders only caller-scoped rows and returns the case id', async () => {
    resource.get.mockResolvedValue(casePage)
    const wrapper: ReturnType<typeof mount> = mountWithElement(CasePicker, {
      props: {
        modelValue: null,
        'onUpdate:modelValue': (value: number | null) => wrapper.setProps({ modelValue: value }),
      },
    })
    await flushPromises()
    expect(resource.get).not.toHaveBeenCalled()

    await openPicker(wrapper)
    expect(resource.get).toHaveBeenCalledTimes(1)
    expect(resource.get).toHaveBeenCalledWith('/v1/cases', { page: 1, page_size: 50 })
    expect(bodyText()).toContain('CASE-0071')
    expect(bodyText()).toContain('CASE-0072')
    expect(bodyText()).not.toContain('CASE-9999')

    wrapper.findComponent({ name: 'ElSelect' }).vm.$emit('update:modelValue', 71)
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toBe(71)
    expect(wrapper.text()).toContain('CASE-0071')
  })

  it('shows a forbidden state without falling back to manual identifiers', async () => {
    resource.get.mockRejectedValue(new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }))
    const wrapper = mountWithElement(CasePicker, { props: { modelValue: null } })
    await openPicker(wrapper)

    expect(wrapper.text()).toContain('没有读取审批案例的权限')
    expect(wrapper.findAll('[data-testid^="case-option-"]')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('未知选项')
  })

  it('shows an honest empty state', async () => {
    resource.get.mockResolvedValue({ items: [], page: 1, page_size: 50, total: 0 })
    const wrapper = mountWithElement(CasePicker, { props: { modelValue: null } })
    await openPicker(wrapper)

    expect(wrapper.text()).toContain('没有符合条件的审批案例')
  })

  it('shows an error state and retries without inventing a selection', async () => {
    resource.get
      .mockRejectedValueOnce(new ApiError('INTERNAL', 'Unavailable', { status: 500 }))
      .mockResolvedValueOnce(casePage)
    const wrapper = mountWithElement(CasePicker, { props: { modelValue: null } })
    await openPicker(wrapper)

    expect(wrapper.text()).toContain('无法加载审批案例')
    const retry = wrapper.findAllComponents({ name: 'ElButton' }).find((button) => button.text().includes('重试'))
    await retry?.trigger('click')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledTimes(2)
    expect(bodyText()).toContain('CASE-0071')
  })
})

describe('PayrollRunPicker', () => {
  beforeEach(() => {
    resource.get.mockReset()
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('loads lazily from the visible payroll runs and returns the run id', async () => {
    resource.get.mockResolvedValue(payrollPage)
    const wrapper: ReturnType<typeof mount> = mountWithElement(PayrollRunPicker, {
      props: {
        modelValue: null,
        'onUpdate:modelValue': (value: number | null) => wrapper.setProps({ modelValue: value }),
      },
    })
    await flushPromises()
    expect(resource.get).not.toHaveBeenCalled()

    await openPicker(wrapper)
    expect(resource.get).toHaveBeenCalledWith('/v1/payroll/runs', { page: 1, page_size: 50 })
    expect(bodyText()).toContain('2026-11')
    expect(bodyText()).toContain('已复核')
    wrapper.findComponent({ name: 'ElSelect' }).vm.$emit('update:modelValue', 81)
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toBe(81)
  })

  it('shows forbidden, empty and retryable error states', async () => {
    resource.get.mockRejectedValueOnce(new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }))
    const forbidden = mountWithElement(PayrollRunPicker, { props: { modelValue: null } })
    await openPicker(forbidden)
    expect(forbidden.text()).toContain('没有读取工资批次的权限')

    resource.get.mockResolvedValueOnce({ items: [], page: 1, page_size: 50, total: 0 })
    const empty = mountWithElement(PayrollRunPicker, { props: { modelValue: null } })
    await openPicker(empty)
    expect(empty.text()).toContain('没有符合条件的工资批次')

    resource.get
      .mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Network', { status: 0 }))
      .mockResolvedValueOnce(payrollPage)
    const failed = mountWithElement(PayrollRunPicker, { props: { modelValue: null } })
    await openPicker(failed)
    expect(failed.text()).toContain('无法加载工资批次')
    const retry = failed.findAllComponents({ name: 'ElButton' }).find((button) => button.text().includes('重试'))
    await retry?.trigger('click')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledTimes(4)
    expect(bodyText()).toContain('2026-11')
  })
})

describe('case and payroll lookup boundaries', () => {
  beforeEach(() => {
    resource.get.mockReset()
  })

  it('strictly maps the server case page to picker rows', async () => {
    resource.get.mockResolvedValueOnce(casePage)
    const actual = await vi.importActual<typeof import('@/shared/ui/pickers/lookups')>('@/shared/ui/pickers/lookups')
    const page = await actual.listCasePickerRows({ page: 1, pageSize: 50 })

    expect(resource.get).toHaveBeenCalledWith('/v1/cases', { page: 1, page_size: 50 })
    expect(page.items[0]).toMatchObject({
      id: 71,
      caseNo: 'CASE-0071',
      title: '合成调岗申请',
      applicationStatus: 'IN_APPROVAL',
    })
  })

  it('strictly maps the server payroll page to picker rows', async () => {
    resource.get.mockResolvedValueOnce(payrollPage)
    const actual = await vi.importActual<typeof import('@/shared/ui/pickers/lookups')>('@/shared/ui/pickers/lookups')
    const page = await actual.listPayrollRunPickerRows({ page: 1, pageSize: 50 })

    expect(resource.get).toHaveBeenCalledWith('/v1/payroll/runs', { page: 1, page_size: 50 })
    expect(page.items[0]).toMatchObject({
      id: 81,
      period: '2026-11',
      runType: 'REGULAR',
      status: 'REVIEWED',
    })
  })

  it('rejects malformed case and payroll responses instead of inventing rows', async () => {
    const actual = await vi.importActual<typeof import('@/shared/ui/pickers/lookups')>('@/shared/ui/pickers/lookups')
    resource.get.mockResolvedValueOnce({ items: [{ id: 71 }], page: 1, page_size: 50, total: 1 })
    await expect(actual.listCasePickerRows({ page: 1, pageSize: 50 })).rejects.toThrow()

    resource.get.mockResolvedValueOnce({ items: [{ id: 81 }], page: 1, page_size: 50, total: 1 })
    await expect(actual.listPayrollRunPickerRows({ page: 1, pageSize: 50 })).rejects.toThrow()
  })
})

describe('DataTable internal scrolling shell', () => {
  it('keeps a bounded scroller without replacing Element Plus semantics', async () => {
    const wrapper = mountWithElement(DataTable, {
      props: {
        columns: [{ key: 'name', label: '姓名', width: 180 }],
        rows: [{ id: 1, name: '合成员工' }],
        total: 1,
        page: 1,
        pageSize: 20,
      },
    })
    await flushPromises()
    await nextTick()

    const scroller = wrapper.get('.data-table__scroller')
    expect(scroller.attributes('role')).toBe('region')
    expect(scroller.attributes('tabindex')).toBe('0')
  })
})
