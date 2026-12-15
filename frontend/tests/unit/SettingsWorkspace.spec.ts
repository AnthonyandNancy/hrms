import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import ElementPlus from 'element-plus'
import { defineComponent } from 'vue'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import SettingsCalendarTab from '@/modules/platform/components/SettingsCalendarTab.vue'
import SettingsFileTab from '@/modules/platform/components/SettingsFileTab.vue'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import SystemSettingsPage from '@/modules/platform/pages/SystemSettingsPage.vue'
import BenefitsPage from '@/modules/platform/pages/BenefitsPage.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import { percentToRate, ratePercent } from '@/modules/platform/api/settings'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourcePost: resource.post,
  resourcePut: resource.put,
  resourcePatch: resource.patch,
  resourceDelete: resource.delete,
}))

// eslint-disable-next-line vue/one-component-per-file
const OverlayStub = defineComponent({
  props: { modelValue: Boolean, title: String },
  emits: ['update:modelValue', 'close'],
  template: `<div v-if="modelValue" class="el-overlay-stub" role="dialog">
    <h2>{{ title }}</h2>
    <slot />
    <slot name="footer" />
  </div>`,
})

const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/benefits', name: 'benefits', component: { template: '<div />' } },
    { path: '/system/settings', name: 'system-settings', component: { template: '<div />' } },
    { path: '/hr/employees/:id/files', name: 'hr-employees-by-id-files', component: { template: '<div />' } },
  ],
})

function useCapabilities(capabilities: string[]): void {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    capabilities,
    principal: {
      userId: 9001,
      employmentId: 1001,
      displayName: 'Synthetic Settings Admin',
      email: 'settings@example.invalid',
      employmentNo: 'E-SETTINGS',
      jobTitle: '系统管理员',
      orgName: 'Synthetic Company',
      initials: 'SA',
      isPrivileged: true,
      hasMfa: true,
      authVersion: 1,
      tenantTimezone: 'Asia/Shanghai',
    },
  })
  useSessionStore().uiBusinessPermissions = [{ permission_key: 'benefits.plan', page_code: 'benefits', operations: ['read','create','update','delete'] }]
}

async function mountPage(component: object, capabilities: string[], path = '/benefits') {
  useCapabilities(capabilities)
  await router.push(path)
  await router.isReady()
  return mount(component, {
    global: {
      plugins: [ElementPlus, router],
      stubs: {
        'el-dialog': OverlayStub,
        'el-drawer': OverlayStub,
        // Element Plus pagination's internal select loops under jsdom when
        // many page tables are mounted; the tables only need the rows here.
        'el-pagination': true,
        'el-select': true,
        teleport: true,
      },
    },
  })
}

function listResponse(items: unknown[], overrides: Record<string, unknown> = {}) {
  return { items, page: 1, page_size: 20, total: items.length, as_of: '2026-12-10', ...overrides }
}

const calendar = {
  year: 2027,
  timezone: 'Asia/Shanghai',
  workweek: [1, 2, 3, 4, 5],
  standard_day_minutes: 480,
  version: 4,
  holidays: [
    { date: '2027-10-01', name: '国庆节', type: 'PUBLIC', source: 'ADMIN_PUBLISH' },
    { date: '2027-10-09', name: '调休补班', type: 'MAKEUP', source: 'ADMIN_PUBLISH' },
  ],
}

const plan = {
  id: 10,
  code: 'SOCIAL_INSURANCE',
  name: '社会保险',
  employer_rate: '0.160000',
  employee_rate: '0.080000',
  effective_from: '2026-01-01',
  effective_to: null,
  version: 1,
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.put.mockReset()
  resource.patch.mockReset()
  resource.delete.mockReset()
  resource.patch.mockResolvedValue({})
  resource.put.mockResolvedValue({})
  resource.post.mockResolvedValue({})
})

describe('settings workspace', () => {
  it('renders decimal rates as percentages without converting them to floats', () => {
    expect(ratePercent('0.160000')).toBe('16%')
    expect(ratePercent('0.085000')).toBe('8.5%')
    expect(ratePercent('1.000000')).toBe('100%')
    expect(ratePercent('not-a-rate')).toBe('—')
    expect(percentToRate('16')).toBe('0.160000')
    expect(percentToRate('8.5')).toBe('0.085000')
    expect(percentToRate('100')).toBe('1.000000')
    expect(percentToRate('100.000001')).toBeNull()
    expect(percentToRate('abc')).toBeNull()
  })

  it('lists plans with percentage rates and real enrolment counts, then posts decimal strings', async () => {
    resource.get.mockImplementation((path: string, params?: Record<string, unknown>) => {
      if (path === '/v1/benefits/plans') return Promise.resolve(listResponse([plan]))
      if (path === '/v1/benefits/enrollments') {
        return Promise.resolve(listResponse([{
          id: 20,
          plan_id: 10,
          employment_id: 1001,
          base_amount_cents: 1000000,
          employee_rate: '0.080000',
          employer_rate: '0.160000',
          employee_contribution_cents: 80000,
          employer_contribution_cents: 160000,
          effective_from: '2026-01-01',
          effective_to: null,
          version: 1,
        }], { total: params?.plan_id === 10 ? 1 : 1 }))
      }
      if (path === '/v1/payroll/statutory-parameters') {
        return Promise.resolve(listResponse([]))
      }
      if (path === '/v1/benefits/transactions') {
        return Promise.resolve(listResponse([{
          id: 30,
          enrollment_id: 20,
          employment_id: 1001,
          period: '2026-01',
          base_amount_cents: 1000000,
          employee_amount_cents: 80000,
          employer_amount_cents: 160000,
          total_amount_cents: 240000,
          payroll_run_id: 77,
          status: 'RECORDED',
        }]))
      }
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })

    const wrapper = await mountPage(BenefitsPage, ['benefit.read', 'benefit.manage'])
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith('/v1/benefits/plans', expect.any(Object))
    expect(resource.get).toHaveBeenCalledWith('/v1/benefits/enrollments', expect.any(Object))
    expect(wrapper.find('[data-testid="benefits-page"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="benefit-plans-panel"]').text()).toContain('社会保险')
    expect(wrapper.find('[data-testid="benefit-plans-panel"]').text()).toContain('16%')
    expect(wrapper.find('[data-testid="benefit-plans-panel"]').text()).toContain('8%')
    expect(wrapper.find('[data-testid="benefit-plans-panel"]').text()).not.toContain('0.160000')
    expect(wrapper.find('[data-testid="benefit-plans-panel"]').text()).toContain('1 人')

    await wrapper.get('[data-testid="benefit-plan-create"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="benefit-plan-code"]').setValue('HOUSING_FUND')
    await wrapper.get('[data-testid="benefit-plan-name"]').setValue('住房公积金')
    await wrapper.get('[data-testid="benefit-plan-employer-rate"]').setValue('16')
    await wrapper.get('[data-testid="benefit-plan-employee-rate"]').setValue('8')
    await wrapper.get('[data-testid="benefit-plan-submit"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/benefits/plans',
      expect.objectContaining({
        code: 'HOUSING_FUND',
        employer_rate: '0.160000',
        employee_rate: '0.080000',
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('rejects an invalid percentage before the API is called', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/benefits/plans') return Promise.resolve(listResponse([plan]))
      if (path === '/v1/benefits/enrollments') return Promise.resolve(listResponse([]))
      if (path === '/v1/benefits/transactions') return Promise.resolve(listResponse([]))
      if (path === '/v1/payroll/statutory-parameters') return Promise.resolve(listResponse([]))
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })

    const wrapper = await mountPage(BenefitsPage, ['benefit.read', 'benefit.manage'])
    await flushPromises()
    await wrapper.get('[data-testid="benefit-plan-create"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="benefit-plan-code"]').setValue('HOUSING_FUND')
    await wrapper.get('[data-testid="benefit-plan-name"]').setValue('住房公积金')
    await wrapper.get('[data-testid="benefit-plan-employer-rate"]').setValue('abc')
    await wrapper.get('[data-testid="benefit-plan-employee-rate"]').setValue('8')
    await wrapper.get('[data-testid="benefit-plan-submit"]').trigger('click')
    await flushPromises()

    expect(resource.post).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="benefit-action-error"]').text()).toContain('费率')
  })

  it('renders benefit loading, empty, forbidden, error and partial states', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/benefits/plans') return Promise.resolve(listResponse([]))
      if (path === '/v1/benefits/enrollments') return Promise.resolve(listResponse([]))
      if (path === '/v1/benefits/transactions') return Promise.resolve(listResponse([]))
      if (path === '/v1/payroll/statutory-parameters') return Promise.resolve(listResponse([]))
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })
    const loading = await mountPage(BenefitsPage, ['benefit.read'])
    expect(loading.find('[data-testid="benefit-loading"]').exists()).toBe(true)
    await flushPromises()
    expect(loading.find('[data-testid="benefit-empty"]').exists()).toBe(true)

    resource.get.mockRejectedValue(new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }))
    const forbidden = await mountPage(BenefitsPage, ['benefit.read'])
    await flushPromises()
    expect(forbidden.find('[data-testid="benefit-forbidden"]').exists()).toBe(true)

    resource.get.mockRejectedValue(new ApiError('INTERNAL', 'Boom', { status: 500, requestId: 'req-benefit-500' }))
    const failed = await mountPage(BenefitsPage, ['benefit.read'])
    await flushPromises()
    expect(failed.find('[data-testid="benefit-error"]').text()).toContain('req-benefit-500')

    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/benefits/plans') return Promise.resolve(listResponse([plan]))
      if (path === '/v1/benefits/enrollments') {
        return Promise.reject(new ApiError('INTERNAL', 'Boom', { status: 500 }))
      }
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })
    const partial = await mountPage(BenefitsPage, ['benefit.read'])
    await flushPromises()
    expect(partial.find('[data-testid="benefit-partial"]').exists()).toBe(true)
  })

  it('loads the single-company calendar for a chosen year and publishes after confirmation', async () => {
    resource.get.mockResolvedValue({ ...calendar, partial: true, partial_reason: '仅返回所选年度快照' })
    resource.post.mockResolvedValue({ ...calendar, version: 5 })

    const wrapper = await mountPage(SettingsCalendarTab, ['time.calendar.read', 'time.calendar.manage'], '/system/settings')
    await flushPromises()
    await wrapper.get('[data-testid="settings-calendar-year-input"] input').setValue('2027')
    await flushPromises()
    // Typing a year is draft-only; 查询 applies it and loads once.
    await wrapper.get('.calendar-year-search').trigger('submit')
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith('/v1/time/calendars', { year: 2027 })
    const text = wrapper.text()
    expect(text).toContain('中国标准时间（上海）')
    expect(text).toContain('国庆节')
    expect(text).toContain('第 4 版')
    expect(text).toContain('仅返回所选年度快照')
    expect(text).not.toContain('legal_entity')
    expect(text).not.toContain('tenant')

    await wrapper.get('[data-testid="settings-calendar-publish"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="settings-calendar-publish-confirm"]').exists()).toBe(true)
    await wrapper.get('[data-testid="settings-calendar-publish-confirm-ok"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/system/calendars/publish',
      expect.objectContaining({
        timezone: 'Asia/Shanghai',
        workweek: [1, 2, 3, 4, 5],
        standard_day_minutes: 480,
        holidays: expect.any(Array),
      }),
      expect.objectContaining({ idempotencyKey: expect.stringContaining('calendar-publish') }),
    )
    const body = resource.post.mock.calls[0]?.[1] as Record<string, unknown>
    expect(body).not.toHaveProperty('legal_entity_id')
    expect(body).not.toHaveProperty('tenant_id')
  })

  it('hides calendar publication without manage capability and shows forbidden/error/empty states', async () => {
    resource.get.mockResolvedValue({ ...calendar, holidays: [] })
    const readOnly = await mountPage(SettingsCalendarTab, ['time.calendar.read'], '/system/settings')
    await flushPromises()
    expect(readOnly.find('[data-testid="settings-calendar-publish"]').exists()).toBe(false)

    resource.get.mockRejectedValue(new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }))
    const forbidden = await mountPage(SettingsCalendarTab, ['time.calendar.read'], '/system/settings')
    await flushPromises()
    expect(forbidden.find('[data-testid="calendar-forbidden"]').exists()).toBe(true)

    resource.get.mockRejectedValue(new ApiError('INTERNAL', 'Boom', { status: 500, requestId: 'req-calendar-500' }))
    const failed = await mountPage(SettingsCalendarTab, ['time.calendar.read'], '/system/settings')
    await flushPromises()
    expect(failed.find('[data-testid="calendar-error"]').text()).toContain('req-calendar-500')

    resource.get.mockResolvedValue({ ...calendar, version: 0, holidays: [] })
    const empty = await mountPage(SettingsCalendarTab, ['time.calendar.read'], '/system/settings')
    await flushPromises()
    expect(empty.find('[data-testid="calendar-empty"]').exists()).toBe(true)
  })

  it('renders one settings shell with five tabs and only mounts the selected tab', async () => {
    const wrapper = await mountPage(SystemSettingsPage, [
      'system.settings.manage',
      'platform.feature.manage',
      'system.dictionary.manage',
      'system.parameter.manage',
      'time.calendar.read',
    ], '/system/settings')
    await flushPromises()

    const tabs = wrapper.get('[data-testid="settings-tabs"]').text()
    expect(tabs).toContain('公司')
    expect(tabs).toContain('日历')
    expect(tabs).toContain('字典')
    expect(tabs).toContain('参数')
    expect(tabs).toContain('文件')
    expect(wrapper.find('[data-testid="settings-company"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="settings-dictionaries"]').exists()).toBe(false)
  })

  it('edits only existing dictionary entries and typed parameters in their own tabs', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/system/company-profile') {
        return Promise.resolve({ name: 'Synthetic Company', country_code: 'CN', timezone: 'Asia/Shanghai', currency_code: 'CNY', calendar_policy: null })
      }
      if (path === '/v1/platform/features') {
        return Promise.resolve({ items: [{ flag: 'payroll_enabled', enabled: false, risky: true }] })
      }
      if (path === '/v1/system/dictionaries') {
        return Promise.resolve(listResponse([
          { id: 2, type: 'EMPLOYEE_STATUS', code: 'PROBATION', label: '试用', sort_order: 1, active: true },
        ]))
      }
      if (path === '/v1/system/parameters') {
        return Promise.resolve(listResponse([
          { id: 3, key: 'pagination.max_page_size', scope: 'COMPANY', value: 50, sensitive: false, masked: false },
          { id: 4, key: 'mail.password', scope: 'COMPANY', value: null, sensitive: true, masked: true },
        ]))
      }
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })

    const dictionary = await mountPage(SystemSettingsPage, [
      'system.settings.manage',
      'system.dictionary.manage',
      'system.parameter.manage',
      'platform.feature.manage',
    ], '/system/settings?tab=dictionary')
    await flushPromises()
    expect(dictionary.find('[data-testid="settings-dictionaries"]').text()).toContain('试用')
    expect(dictionary.find('[data-testid="settings-parameters"]').exists()).toBe(false)

    await dictionary.get('[data-testid="settings-dictionary-edit-2"]').trigger('click')
    await flushPromises()
    await dictionary.get('[data-testid="dictionary-label"]').setValue('试用期')
    await dictionary.get('[data-testid="dictionary-save"]').trigger('click')
    await flushPromises()
    expect(resource.patch).toHaveBeenCalledWith(
      '/v1/system/dictionaries/2',
      expect.objectContaining({ label: '试用期' }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )

    const parameters = await mountPage(SystemSettingsPage, [
      'system.settings.manage',
      'system.parameter.manage',
      'platform.feature.manage',
    ], '/system/settings?tab=parameter')
    await flushPromises()
    expect(parameters.find('[data-testid="settings-parameters"]').text()).toContain('分页每页上限')
    expect(parameters.find('[data-testid="settings-parameters"]').text()).not.toContain('mail.password')
    expect(parameters.find('[data-testid="parameter-key"]').exists()).toBe(false)
    expect(parameters.find('[data-testid="dictionary-type"]').exists()).toBe(false)

    await parameters.get('[data-testid="settings-parameter-edit-3"]').trigger('click')
    await flushPromises()
    await parameters.get('[data-testid="parameter-value"]').setValue('80')
    await parameters.get('[data-testid="parameter-save"]').trigger('click')
    await flushPromises()
    expect(resource.put).toHaveBeenCalledWith(
      '/v1/system/parameters',
      expect.objectContaining({ key: 'pagination.max_page_size', scope: 'COMPANY', value: 80 }),
      expect.objectContaining({ idempotencyKey: expect.stringContaining('parameter-pagination.max_page_size') }),
    )

    const files = await mountPage(SystemSettingsPage, ['system.settings.manage'], '/system/settings?tab=file')
    await flushPromises()
    expect(files.find('[data-testid="settings-files"]').text()).toContain('员工附件')
    expect(files.findComponent(BusinessField).exists()).toBe(true)
    expect(files.find('.business-field .object-picker').exists()).toBe(true)
    expect(files.find('business-field').exists()).toBe(false)
  })

  it('shows the settings forbidden state without any management capability', async () => {
    resource.get.mockResolvedValue(listResponse([]))
    const wrapper = await mountPage(SystemSettingsPage, [], '/system/settings')
    await flushPromises()

    expect(wrapper.find('[data-testid="settings-forbidden"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="settings-feature-flags"]').exists()).toBe(false)
  })
})


// Only the Element Plus control is stubbed; selection still runs the real picker.
// eslint-disable-next-line vue/one-component-per-file
const FileEmployeeSelect = defineComponent({
  props: { modelValue: { type: Number, default: null } },
  emits: ['update:modelValue', 'visible-change'],
  setup(_props, { emit }) {
    return {
      choose(event: Event) {
        const value = (event.target as HTMLSelectElement).value
        emit('update:modelValue', value === '' ? null : Number(value))
      },
    }
  },
  template: `<select :value="modelValue ?? ''" @focus="$emit('visible-change', true)" @change="choose"><option value="">请选择员工</option><slot /></select>`,
})

async function mountFilesEntry() {
  useCapabilities(['system.settings.manage', 'people.employee.read', 'people.document.read'])
  useSessionStore().$patch({
    accessiblePages: [{ page_code: 'employee-detail', path: '/hr/employees/:id', state: 'ACTIVE' }] as never,
    uiBusinessPermissions: [{ permission_key: 'people.employee.detail', page_code: 'employee-detail', operations: ['read'] }],
  })
  const filesRouter = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/system/settings', name: 'system-settings', component: { template: '<div />' } },
      { path: String.raw`/hr/employees/:id(\d+)`, name: 'employee-detail', component: { template: '<div />' } },
      { path: '/:pathMatch(.*)*', name: 'not-found', component: { template: '<div />' } },
    ],
  })
  await filesRouter.push('/system/settings?tab=file')
  await filesRouter.isReady()
  resource.get.mockResolvedValue(listResponse([{
    employment_id: 77, employee_no: 'SYNTH-FILES-77', person_name: '合成附件员工', status: 'ACTIVE',
  }]))
  const wrapper = mount(SettingsFileTab, {
    global: {
      plugins: [ElementPlus, filesRouter],
      stubs: {
        ElSelect: FileEmployeeSelect,
        ElOption: {
          props: ['value', 'label'],
          template: '<option :value="value">{{ label }}</option>',
        },
      },
    },
  })
  return { wrapper, filesRouter }
}

async function chooseFileEmployee(wrapper: ReturnType<typeof mount>) {
  const control = wrapper.getComponent(EmployeePicker).get('select')
  await control.trigger('focus')
  await flushPromises()
  await control.setValue('77')
}

describe('Step22 employee files entry', () => {
  it('starts without a subject even when the management actor has an employment', async () => {
    const { wrapper } = await mountFilesEntry()
    expect(useSessionStore().principal?.employmentId).toBe(1001)
    expect(wrapper.getComponent(EmployeePicker).props('modelValue')).toBeNull()
    expect(wrapper.find('[data-testid="settings-files-link"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('选择员工')
    expect(resource.get).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('uses a lazy filter lookup that includes archived employee references', async () => {
    const { wrapper } = await mountFilesEntry()
    expect(resource.get).not.toHaveBeenCalled()
    await chooseFileEmployee(wrapper)
    expect(wrapper.getComponent(EmployeePicker).props('purpose')).toBe('filter')
    expect(resource.get).toHaveBeenCalledExactlyOnceWith('/v1/employees', expect.objectContaining({ include_archived: 1 }))
    wrapper.unmount()
  })

  it('navigates to the named employee detail files tab for the explicitly selected employee', async () => {
    const { wrapper, filesRouter } = await mountFilesEntry()
    await chooseFileEmployee(wrapper)
    expect(wrapper.getComponent(RouterLink).props('to')).toEqual({ name: 'employee-detail', params: { id: 77 }, query: { tab: 'files' } })
    await wrapper.get('[data-testid="settings-files-link"]').trigger('click')
    await flushPromises()
    expect(filesRouter.currentRoute.value.name).toBe('employee-detail')
    expect(filesRouter.currentRoute.value.params.id).toBe('77')
    expect(filesRouter.currentRoute.value.query.tab).toBe('files')
    expect(filesRouter.currentRoute.value.path).toBe('/hr/employees/77')
    expect(filesRouter.resolve('/hr/employees/77/files').name).toBe('not-found')
    wrapper.unmount()
  })

  it.each(['page', 'UI read', 'employee read', 'document read'] as const)('removes the file navigation and explains missing %s permission', async (missing) => {
    const { wrapper } = await mountFilesEntry()
    await chooseFileEmployee(wrapper)
    const session = useSessionStore()
    if (missing === 'page') session.accessiblePages = []
    if (missing === 'UI read') session.uiBusinessPermissions = []
    if (missing === 'employee read') session.capabilities = session.capabilities.filter((value) => value !== 'people.employee.read')
    if (missing === 'document read') session.capabilities = session.capabilities.filter((value) => value !== 'people.document.read')
    await flushPromises()
    expect(wrapper.find('[data-testid="settings-files-link"]').exists()).toBe(false)
    expect(wrapper.findAll('[role="status"], [role="alert"]').map((node) => node.text()).join(' ')).toMatch(/无权|没有.*权限|需要.*权限/)
    wrapper.unmount()
  })
})
