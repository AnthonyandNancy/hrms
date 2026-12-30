import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus, { ElButton } from 'element-plus'
import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { ApiError } from '@/api/errors'
import AppShell from '@/layouts/AppShell.vue'
import { useAppStore } from '@/stores/app'
import { useSessionStore } from '@/stores/session'
import { runReport } from '@/modules/reporting/api'
import type {
  DashboardSnapshot,
  ExportJob,
  MetricCardMetric,
  OrgUnitOption,
  ReportDefinition,
  ReportResult,
} from '@/modules/reporting/api'
import MetricCard from '@/modules/reporting/components/MetricCard.vue'
import ExportPanel from '@/modules/reporting/components/ExportPanel.vue'
import ReportRunner from '@/modules/reporting/components/ReportRunner.vue'
import NoticeComposer from '@/modules/reporting/components/NoticeComposer.vue'
import type { Notice, NoticeListResult } from '@/modules/reporting/components/noticeApi'
import DashboardPage from '@/modules/reporting/pages/DashboardPage.vue'
import ReportsPage from '@/modules/reporting/pages/ReportsPage.vue'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import NoticesPage from '@/modules/reporting/pages/NoticesPage.vue'

const legacyDashboard = vi.hoisted(() => vi.fn())

vi.mock('@/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/api')>(),
  getApi: () => ({ dashboard: { getDashboard: legacyDashboard } }),
}))

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
  download: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourceGetBlob: resource.download,
  resourcePost: resource.post,
  resourcePatch: resource.patch,
  resourcePut: resource.put,
  resourceDelete: resource.delete,
}))

// Element Plus selects are rendered as labelled native controls so notice
// draft tests do not depend on popper teleports or ElSelect's jsdom render loop.
// eslint-disable-next-line vue/one-component-per-file
const NativeSelectStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: { type: [String, Number, Array], default: '' } },
  emits: ['update:modelValue', 'change'],
  setup(_props, { emit }) {
    return {
      onChange: (event: Event) => {
        const target = event.target as HTMLSelectElement
        const value = target.multiple
          ? Array.from(target.selectedOptions).map((option) => option.value)
          : target.value
        emit('update:modelValue', value)
        emit('change', value)
      },
    }
  },
  template: `<select v-bind="$attrs" :multiple="Array.isArray(modelValue)" :value="modelValue" @change="onChange"><slot /></select>`,
})

// eslint-disable-next-line vue/one-component-per-file
const NativeOptionStub = defineComponent({
  props: { value: { type: [String, Number], default: '' }, label: { type: String, default: '' } },
  template: `<option :value="value">{{ label }}</option>`,
})

type UiGrants = ReturnType<typeof useSessionStore>['uiBusinessPermissions']

function useCapabilities(capabilities: string[], uiGrants?: UiGrants): void {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    capabilities,
    principal: { userId: 101 } as never,
    accessiblePages: [{ page_code: 'reports', path: '/reports', state: 'ACTIVE' }],
    pageActions: {
      notices: [
        'engagementNoticesAcknowledge',
        'engagement.notices.create',
        'engagement.notices.update',
        'engagement.notices.create-revision',
        'engagement.notices.submit',
        'engagement.notices.publish-approved',
        'engagement.notices.archive',
        'engagement.notices.restore',
        'engagement.notices.trash',
        'engagement.notices.restore-trash',
        'engagement.notices.retract',
      ],
      reports: ['reportingExportsStore', 'reportingRun'],
    },
  })
  useSessionStore().uiBusinessPermissions = uiGrants ?? [{ permission_key: 'platform.notice', page_code: 'notices', operations: ['read', 'create', 'update', 'publish', 'archive'] }, { permission_key: 'reporting.report', page_code: 'reports', operations: ['read', 'export'] }]
}

async function mountWithSession<T extends object>(component: T, capabilities: string[], options: Record<string, unknown> = {}, uiGrants?: UiGrants) {
  useCapabilities(capabilities, uiGrants)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: { template: '<div />' } },
      { path: '/dashboard', name: 'dashboard', component: { template: '<div />' } },
      { path: '/hr/employees', name: 'employees', component: { template: '<div />' } },
      { path: '/hr/contracts', name: 'contracts', component: { template: '<div />' } },
      { path: '/notices', name: 'notices', component: { template: '<div />' } },
      { path: '/workflow', name: 'workflow', component: { template: '<div />' } },
      { path: '/payroll', name: 'payroll', component: { template: '<div />' } },
      { path: '/leave', name: 'leave', component: { template: '<div />' } },
      { path: '/recruitment/candidates', name: 'candidates', component: { template: '<div />' } },
      { path: '/:pathMatch(.*)*', name: 'catchall', component: { template: '<div />' } },
    ],
  })
  await router.push('/dashboard')
  await router.isReady()
  const wrapper = mount(component, {
    global: { plugins: [ElementPlus, router] },
    ...options,
  })
  await flushPromises()
  return wrapper
}

function metric(overrides: Partial<MetricCardMetric> = {}): MetricCardMetric {
  return {
    code: 'headcount',
    label: '在职人数',
    value: 1234,
    unit: 'PERSON',
    unitLabel: '人',
    status: 'AVAILABLE',
    reason: null,
    scope: 'AUTHORIZED',
    scopeLabel: '按当前授权范围',
    period: 'AS_OF',
    predicate: '统计日有效任职且在当前授权组织范围内',
    asOf: '2026-11-25',
    drilldown: { route: '/hr/employees', query: { as_of: '2026-11-25' } },
    trend: null,
    sourceHash: 'a'.repeat(64),
    computedAt: '2026-11-25T06:00:00Z',
    preview: [],
    ...overrides,
  }
}

function dashboard(): DashboardSnapshot {
  return {
    asOf: '2026-11-25',
    freshness: '2026-11-25T06:05:00Z',
    freshnessState: 'LIVE',
    metrics: [
      metric(),
      metric({
        code: 'payroll_cost_by_entity',
        label: '薪酬成本',
        value: 0,
        unit: 'CNY_CENT',
        unitLabel: '元',
        status: 'UNCONFIGURED',
        reason: '薪酬成本投影尚未配置：仅统计已发布工资批次的雇主成本，当前不提供估算值。',
        drilldown: { route: '/payroll', query: { as_of: '2026-11-25' } },
      }),
    ],
    sections: {
      departments: [{ label: '合成制造部', count: 1 }],
      workforce: [{ key: 'ACTIVE', label: '在职', count: 1 }],
      recruitment: [],
    },
    pendingApprovals: [],
    recentNotices: [],
    contractAlerts: [],
  }
}

function definition(overrides: Partial<ReportDefinition> = {}): ReportDefinition {
  return {
    id: 1,
    code: 'WORKFORCE_HEADCOUNT',
    name: 'Workforce headcount',
    description: 'Active employments by organization as of the business date.',
    asOfSupported: true,
    drilldownRoute: '/dashboard/metric/headcount',
    fields: [
      { key: 'employee', label: 'Employee', profile: 'P1_INTERNAL', exportable: true },
      { key: 'employee_no', label: 'Employee no.', profile: 'P0_PUBLIC', exportable: true },
      { key: 'org_path', label: 'Organization', profile: 'P0_PUBLIC', exportable: true },
      { key: 'salary', label: 'Restricted salary detail', profile: 'P3_RESTRICTED', exportable: false },
    ],
    filters: [
      { key: 'org_unit_id', label: 'Organization', type: 'ORG', options: [] },
    ],
    ...overrides,
  }
}

function definitionProjection(items: ReportDefinition[], overrides: Record<string, unknown> = {}) {
  return {
    items,
    page: 1,
    page_size: 20,
    total: items.length,
    as_of: '2026-11-25',
    freshness: 'LIVE',
    source_hash: 'b'.repeat(64),
    partial: false,
    partial_reason: null,
    ...overrides,
  }
}

function reportResult(overrides: Partial<ReportResult> = {}): ReportResult {
  return {
    runId: 9,
    definitionCode: 'WORKFORCE_HEADCOUNT',
    title: 'Workforce headcount',
    columns: [
      { key: 'employee_no', label: '员工编号', profile: 'P0_PUBLIC' },
      { key: 'org_path', label: '组织', profile: 'P0_PUBLIC' },
      { key: 'status', label: '状态', profile: 'P0_PUBLIC' },
    ],
    rows: [
      { employee_no: 'SYNTH-001', org_path: '合成制造部', status: 'ACTIVE' },
      { employee_no: 'SYNTH-002', org_path: '合成研发部', status: 'PROBATION' },
    ],
    asOf: '2026-10-31',
    freshness: 'MATERIALIZED',
    sourceHash: 'c'.repeat(64),
    total: 2,
    partial: false,
    partialReason: null,
    generatedAt: '2026-11-25T06:10:00Z',
    ...overrides,
  }
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((accept) => { resolve = accept })
  return { promise, resolve }
}

function exportJob(overrides: Partial<ExportJob> = {}): ExportJob {
  return {
    id: '17',
    reportCode: 'WORKFORCE_HEADCOUNT',
    reportName: 'Workforce headcount',
    status: 'COMPLETED',
    purpose: 'BUSINESS_OPERATION',
    rowCount: 2,
    createdAt: '2026-11-25T06:10:00Z',
    expiresAt: '2026-11-26T06:10:00Z',
    downloadCount: 0,
    maxDownloads: 5,
    watermark: '101 · 2026-11-25T06:10:00Z · BUSINESS_OPERATION',
    fileName: 'workforce_headcount-17.csv',
    downloadUrl: null,
    downloadToken: 'tok123',
    fields: ['employee_no', 'org_path'],
    sourceHash: 'd'.repeat(64),
    ...overrides,
  }
}

function notice(overrides: Partial<Notice> = {}): Notice {
  return {
    id: 42,
    title: '十一月薪酬发放安排',
    summary: '本月薪酬将在 11 月 28 日发放。',
    body: ['本月薪酬将在 11 月 28 日发放。', '如有疑问请联系人力资源部。'],
    status: 'PUBLISHED',
    storedStatus: 'PUBLISHED',
    trashed: false,
    audience: 'ALL',
    audienceLabel: '全体员工',
    orgUnitIds: [],
    roleCodes: [],
    logicalId: 42,
    revisionNo: 1,
    previousRevisionId: null,
    isCurrent: true,
    publishedAt: '2026-11-24T02:00:00Z',
    scheduledAt: '2026-11-24T02:00:00Z',
    authorName: null,
    requiresAck: true,
    acknowledged: false,
    allowed: { acknowledge: true, history: false },
    acknowledgementCount: 3,
    audienceCount: 20,
    ...overrides,
  }
}

const ORG_UNITS: OrgUnitOption[] = [
  { id: 1, parentId: null, name: '佛山市菁禾包装科技有限公司', label: '佛山市菁禾包装科技有限公司' },
  { id: 12, parentId: 1, name: '人力资源部', label: '　人力资源部' },
]

enableAutoUnmount(afterEach)

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

beforeEach(() => {
  legacyDashboard.mockReset().mockResolvedValue({ metrics: [{ code: 'pending_approvals', value: 999 }] })
  resource.get.mockReset()
  resource.post.mockReset()
  resource.patch.mockReset()
  resource.put.mockReset()
  resource.delete.mockReset()
  resource.download.mockReset()
})


describe('reporting subscription execution deep link', () => {
  it('rebuilds the report for the execution recipient and hides the export panel', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/reporting/definitions') return Promise.resolve(definitionProjection([definition()]))
      if (path === '/v1/reporting/subscription-executions/55') {
        return Promise.resolve({
          executionId: 55,
          subscriptionId: 7,
          definitionCode: 'WORKFORCE_HEADCOUNT',
          asOf: '2026-10-31',
          filters: { org_unit_id: '3' },
          status: 'COMPLETED',
          failureReason: null,
          reportRunId: 91,
          notificationId: 12,
          deliveryStatus: 'FAILED',
          deliveryError: 'No external channel is configured.',
          scheduledFor: '2026-11-20T01:00:00Z',
          completedAt: '2026-11-20T01:00:05Z',
        })
      }
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })
    resource.post.mockResolvedValue(reportResult())

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/reports', name: 'reports', component: { template: '<div />' } }],
    })
    await router.push('/reports?subscription_execution=55')
    await router.isReady()

    useCapabilities(['reporting.report.read'], [{ permission_key: 'reporting.report', page_code: 'reports', operations: ['read'] }])
    const wrapper = mount(ReportsPage, { global: { plugins: [ElementPlus, router] } })
    await flushPromises()
    await flushPromises()

    expect(resource.post).toHaveBeenCalledTimes(1)
    expect(resource.post).toHaveBeenCalledWith(
      '/v1/reporting/run',
      expect.objectContaining({ as_of: '2026-10-31', filters: { org_unit_id: '3' } }),
    )

    const banner = wrapper.get('[data-testid="subscription-execution-banner"]')
    expect(banner.text()).toContain('FAILED')
    expect(banner.text()).toContain('按你当前权限实时重新计算')

    expect(wrapper.findComponent(ExportPanel).exists()).toBe(false)
    wrapper.unmount()
  })

  it('does not fabricate a result when the execution never completed', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/reporting/definitions') return Promise.resolve(definitionProjection([definition()]))
      if (path === '/v1/reporting/subscription-executions/56') {
        return Promise.resolve({
          executionId: 56,
          subscriptionId: 7,
          definitionCode: 'WORKFORCE_HEADCOUNT',
          asOf: '2026-10-31',
          filters: {},
          status: 'FAILED',
          failureReason: 'RECIPIENT_NOT_AUTHORIZED',
          reportRunId: null,
          notificationId: null,
          deliveryStatus: 'UNAVAILABLE',
          deliveryError: null,
          scheduledFor: null,
          completedAt: null,
        })
      }
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/reports', name: 'reports', component: { template: '<div />' } }],
    })
    await router.push('/reports?subscription_execution=56')
    await router.isReady()

    useCapabilities(['reporting.report.read'], [{ permission_key: 'reporting.report', page_code: 'reports', operations: ['read'] }])
    const wrapper = mount(ReportsPage, { global: { plugins: [ElementPlus, router] } })
    await flushPromises()
    await flushPromises()

    expect(resource.post).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="report-result"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="report-error"]').text()).toContain('不再拥有查看权限')
    wrapper.unmount()
  })
})

describe('reporting workspace', () => {
  it('keeps the page shell and denies requests when page and capability exist without UI read', async () => {
    resource.get.mockResolvedValue(definitionProjection([definition()]))
    const wrapper = await mountWithSession(ReportsPage, ['reporting.report.read', 'reporting.export'], {}, [])

    expect(useSessionStore().uiCanPage('reports')).toBe(true)
    expect(wrapper.find('[data-testid="reports-forbidden"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="reports-forbidden"]').text()).toContain('无权查看报表')
    expect(wrapper.get('h1').text()).toBe('报表与导出')
    expect(wrapper.get('h1').classes()).toContain('visually-hidden')
    expect(wrapper.find('[data-testid="report-runner"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="export-panel"]').exists()).toBe(false)
    expect(resource.get).not.toHaveBeenCalled()
    expect(resource.post).not.toHaveBeenCalled()

    await wrapper.get('.page-header__actions button').trigger('click')
    await flushPromises()
    expect(resource.get).not.toHaveBeenCalled()
    expect(resource.post).not.toHaveBeenCalled()
  })

  it('keeps report execution read-only available while hiding export without its operation', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/reporting/definitions') return Promise.resolve(definitionProjection([definition()]))
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })
    resource.post.mockResolvedValue(reportResult())
    const wrapper = await mountWithSession(ReportsPage, ['reporting.report.read', 'reporting.export'], {}, [
      { permission_key: 'reporting.report', page_code: 'reports', operations: ['read'] },
    ])

    expect(wrapper.find('[data-testid="export-panel"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="report-runner"]').exists()).toBe(true)
    expect(resource.get.mock.calls.map(([path]) => path)).toEqual([
      '/v1/reporting/definitions',
      '/v1/reporting/subscription-executions',
    ])
    expect(wrapper.find('[data-testid="reports-partial"]').exists()).toBe(false)
    await wrapper.get('.report-parameters').trigger('submit')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledTimes(1)
    expect(resource.post).toHaveBeenCalledWith('/v1/reporting/run', expect.objectContaining({ definition_code: 'WORKFORCE_HEADCOUNT' }))
    expect(wrapper.find('[data-testid="report-result"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="export-panel"]').exists()).toBe(false)
  })

  it.each(['capability', 'UI read'])('refuses report execution after losing %s', async (authority) => {
    resource.get.mockResolvedValue(definitionProjection([definition()]))
    const wrapper = await mountWithSession(ReportsPage, ['reporting.report.read'])
    const runner = wrapper.getComponent(ReportRunner)
    if (authority === 'capability') useSessionStore().capabilities = []
    else useSessionStore().uiBusinessPermissions = []

    runner.vm.$emit('run', { asOf: '2026-10-31', filters: {} })
    await flushPromises()
    expect(resource.post).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="report-result"]').exists()).toBe(false)
  })

  it('keeps a lazy DepartmentPicker 403 local while reports remain usable', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/reporting/definitions') return Promise.resolve(definitionProjection([definition()]))
      if (path === '/v1/departments') return Promise.reject(new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }))
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })
    resource.post.mockResolvedValue(reportResult())
    const wrapper = await mountWithSession(ReportsPage, ['reporting.report.read'])

    expect(resource.get.mock.calls.map(([path]) => path)).toEqual([
      '/v1/reporting/definitions',
      '/v1/reporting/subscription-executions',
    ])
    const picker = wrapper.getComponent(DepartmentPicker)
    picker.getComponent({ name: 'ElTreeSelect' }).vm.$emit('visible-change', true)
    await flushPromises()
    expect(resource.get).toHaveBeenCalledTimes(3)
    expect(resource.get.mock.calls.map(([path]) => path)).toEqual([
      '/v1/reporting/definitions',
      '/v1/reporting/subscription-executions',
      '/v1/departments',
    ])
    expect(picker.get('[role="alert"]').text()).toContain('没有读取组织结构的权限')
    expect(wrapper.find('[data-testid="reports-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="reports-partial"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="report-empty"]').exists()).toBe(false)
    await wrapper.get('.report-parameters').trigger('submit')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="report-result"]').exists()).toBe(true)
    expect(picker.get('[role="alert"]').text()).toContain('没有读取组织结构的权限')
  })

  it('uses the Jinghe Packaging legal company name in mock-facing data', async () => {
    const { createMockAdapter } = await import('@/mocks/adapter')
    const adapter = createMockAdapter({ delay: 0 })

    const login = await adapter.auth.login({ username: 'admin@demo.example', password: 'Demo!2026' })
    expect(login.status).toBe('AUTHENTICATED')
    if (login.status !== 'AUTHENTICATED') throw new Error('Expected an authenticated mock session')
    expect(login.session.principal?.companyName).toBe('佛山市菁禾包装科技有限公司')

    const organizations = await adapter.organization.getOrgTree('2026-11-23')
    expect(organizations[0]?.name).toBe('佛山市菁禾包装科技有限公司')

    const report = await adapter.reporting.runReport('PAYROLL_COST', {})
    expect(report.subtitle).toContain('佛山市菁禾包装科技有限公司')
    expect(report.rows[0]?.legal_entity).toBe('佛山市菁禾包装科技有限公司')
  })

  it('renders a metric card with exact value, unit, as-of, freshness and partial reason', async () => {
    const wrapper = await mountWithSession(MetricCard, ['reporting.dashboard.read'], {
      props: {
        metric: metric(),
        asOf: '2026-11-25',
        freshness: 'MATERIALIZED',
        freshnessAt: '2026-11-25T06:00:00Z',
        partialReason: '部分组织尚在计算，人数可能偏低。',
      },
    })

    expect(wrapper.text()).toContain('在职人数')
    expect(wrapper.text()).toContain('1,234')
    expect(wrapper.text()).toContain('人')
    expect(wrapper.text()).toContain('2026年11月25日')
    expect(wrapper.text()).toContain('缓存')
    expect(wrapper.get('[data-testid="metric-partial"]').text()).toContain('部分组织尚在计算')
    expect(wrapper.text()).not.toContain('1,234.0')
    expect(wrapper.text()).toContain('按当前授权范围')
    expect(wrapper.text()).not.toContain('PERSON')

    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('drill')?.[0]).toEqual([expect.objectContaining({ code: 'headcount' })])
  })

  it('loads the dashboard snapshot and navigates with the server drilldown target', async () => {
    resource.get.mockResolvedValue(dashboard())

    const wrapper = await mountWithSession(DashboardPage, ['reporting.dashboard.read', 'people.employee.read'])
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith('/v1/reporting/dashboard', { as_of: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
    expect(wrapper.text()).toContain('在职人数')
    expect(wrapper.text()).toContain('1,234')
    expect(wrapper.get('[data-testid="dashboard-partial"]').text()).toContain('薪酬成本')
    expect(wrapper.text()).not.toContain('Payroll run tables exist')
    expect(wrapper.text()).not.toContain('MINOR_UNITS')
    expect(wrapper.text()).toContain('实时快照')

    await wrapper.get('[data-testid="metric-drill-headcount"]').trigger('click')
    await flushPromises()

    const router = wrapper.vm.$router
    expect(router.currentRoute.value.path).toBe('/hr/employees')
    expect(router.currentRoute.value.query).toEqual({ as_of: '2026-11-25' })
    expect(resource.get).toHaveBeenCalledTimes(1)
  })

  it('Step7 keeps shell counters independent of the dated dashboard projection', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    useSessionStore().$patch({
      status: 'authenticated',
      principal: {
        userId: 101, employmentId: null, displayName: '合成经理', email: 'manager@example.invalid',
        employmentNo: '', jobTitle: '经理', orgName: '合成组织', initials: '合',
        isPrivileged: false, hasMfa: false, authVersion: 1, tenantTimezone: 'Asia/Shanghai',
      },
      capabilities: ['workflow.case.read', 'engagement.notice.read', 'reporting.dashboard.read'],
      pages: [{ pageCode: 'dashboard', path: '/dashboard' }],
      accessiblePages: [{ page_code: 'dashboard', path: '/dashboard', state: 'ACTIVE' }],
    })
    resource.get.mockImplementation(async (path: string) => {
      if (path === '/v1/reporting/dashboard') return dashboard()
      if (path === '/v1/tasks/my') return { items: [{ task_id: 1, case_id: 1 }] }
      if (path === '/v1/engagement/notices') return { items: [notice()], total: 17, page: 1, page_size: 1 }
      throw new Error(`Unexpected request ${path}`)
    })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{
        path: '/', component: AppShell,
        children: [
          { path: 'dashboard', name: 'dashboard', component: DashboardPage, meta: { title: '管理仪表盘', pageCode: 'dashboard' } },
          { path: 'notices', name: 'notices', component: { template: '<div />' } },
          { path: 'workflow', name: 'workflow', component: { template: '<div />' } },
        ],
      }],
    })
    await router.push('/dashboard')
    await router.isReady()
    const wrapper = mount(AppShell, { global: { plugins: [pinia, ElementPlus, router] } })
    await flushPromises()

    expect(wrapper.findComponent(DashboardPage).exists()).toBe(true)
    expect(wrapper.get('[data-testid="dashboard-page"]').text()).toContain('1,234')
    expect(legacyDashboard).not.toHaveBeenCalled()
    const dashboardRequests = () => resource.get.mock.calls.filter(([path]) => path === '/v1/reporting/dashboard')
    expect(dashboardRequests()).toHaveLength(1)
    const defaultDate = dashboardRequests()[0]![1].as_of
    expect(defaultDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(resource.get.mock.calls.filter(([path]) => path === '/v1/tasks/my')).toEqual([['/v1/tasks/my']])
    expect(resource.get.mock.calls.filter(([path]) => path === '/v1/engagement/notices')).toEqual([
      ['/v1/engagement/notices', { filter: 'unread', status: undefined, q: undefined, page: 1, page_size: 1 }],
    ])
    expect(useAppStore().pendingApprovalCount).toBe(1)
    expect(useAppStore().unreadNoticeCount).toBe(17)

    wrapper.getComponent(BusinessDatePicker).vm.$emit('update:modelValue', '2026-12-06')
    await flushPromises()
    expect(dashboardRequests()).toHaveLength(1)
    await wrapper.get('.dashboard-search').trigger('submit')
    await flushPromises()
    expect(dashboardRequests()).toHaveLength(2)
    expect(dashboardRequests()[1]![1]).toEqual({ as_of: '2026-12-06' })
    await wrapper.get('[data-testid="dashboard-search-reset"]').trigger('click')
    await flushPromises()
    expect(dashboardRequests()).toHaveLength(3)
    expect(dashboardRequests()[2]![1]).toEqual({ as_of: defaultDate })
    expect(dashboardRequests().every(([, query]) => /^\d{4}-\d{2}-\d{2}$/.test(query.as_of))).toBe(true)
    expect(resource.get.mock.calls.filter(([path]) => path === '/v1/tasks/my')).toHaveLength(1)
    expect(resource.get.mock.calls.filter(([path]) => path === '/v1/engagement/notices')).toHaveLength(1)
    expect(legacyDashboard).not.toHaveBeenCalled()
  })

  it('only reloads the dashboard when the business-date filter is queried', async () => {
    resource.get.mockResolvedValue(dashboard())

    const wrapper = await mountWithSession(DashboardPage, ['reporting.dashboard.read'])
    await flushPromises()
    expect(resource.get).toHaveBeenCalledTimes(1)

    // Changing the draft date alone must not issue a request.
    wrapper.findComponent(BusinessDatePicker).vm.$emit('update:modelValue', '2026-10-31')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledTimes(1)

    await wrapper.get('.dashboard-search').trigger('submit')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledTimes(2)
    expect(resource.get.mock.calls.at(-1)?.[1]).toEqual(expect.objectContaining({ as_of: '2026-10-31' }))

    // Reset returns to the applied default business date with one request.
    await wrapper.findAll('.dashboard-search button')[1]!.trigger('click')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledTimes(3)

    // Pagination and metric drilldown read the applied snapshot, not the draft.
    wrapper.findComponent(BusinessDatePicker).vm.$emit('update:modelValue', '2026-12-01')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledTimes(3)
  })

  it('shows a Chinese forbidden state and makes no dashboard request without its capability', async () => {
    const wrapper = await mountWithSession(DashboardPage, [])
    await flushPromises()

    expect(wrapper.get('[data-testid="dashboard-forbidden"]').text()).toContain('无权查看仪表盘')
    expect(wrapper.text()).not.toContain('reporting.dashboard.read')
    expect(resource.get).not.toHaveBeenCalled()
  })

  it('runs a report with as-of and filters and renders projection metadata', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/reporting/definitions') return Promise.resolve(definitionProjection([definition()]))
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })
    resource.post.mockResolvedValue({
      ...reportResult(),
      subtitle: '按统计日与组织范围统计在职员工及其组织、状态分布。',
    })

    const wrapper = await mountWithSession(ReportsPage, ['reporting.report.read', 'reporting.export'])
    await flushPromises()

    wrapper.findComponent(BusinessDatePicker).vm.$emit('update:modelValue', '2026-10-31')
    wrapper.findComponent(DepartmentPicker).vm.$emit('update:modelValue', 12)
    await flushPromises()
    await wrapper.get('.report-parameters').trigger('submit')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith('/v1/reporting/run', {
      definition_code: 'WORKFORCE_HEADCOUNT',
      filters: { org_unit_id: '12' },
      as_of: '2026-10-31',
    })
    const result = wrapper.get('[data-testid="report-result"]').text()
    expect(result).toContain('2026年10月31日')
    expect(result).toContain('c'.repeat(64))
    expect(result).toContain('2')
    expect(result).toContain('SYNTH-001')
    expect(result).toContain('合成制造部')
    expect(result).toContain('在职')
    expect(result).not.toContain('ACTIVE')
  })

  it('preserves the real server subtitle at the report API boundary', async () => {
    resource.post.mockResolvedValue({ ...reportResult(), subtitle: '合成目录说明，来自服务端。' })
    const result = await runReport({ definition_code: 'WORKFORCE_HEADCOUNT', filters: {}, as_of: '2026-10-31' })
    expect(result.subtitle).toBe('合成目录说明，来自服务端。')
    expect(result.rows).toEqual(reportResult().rows)
  })

  it('runs the report once per query and restores definition defaults on reset', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/reporting/definitions') return Promise.resolve(definitionProjection([definition()]))
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })
    resource.post.mockResolvedValue(reportResult())

    const wrapper = await mountWithSession(ReportsPage, ['reporting.report.read'])
    await flushPromises()
    expect(resource.post).not.toHaveBeenCalled()

    // Editing parameters is draft-only: no run is issued.
    wrapper.findComponent(BusinessDatePicker).vm.$emit('update:modelValue', '2026-10-31')
    wrapper.findComponent(DepartmentPicker).vm.$emit('update:modelValue', 12)
    await flushPromises()
    expect(resource.post).not.toHaveBeenCalled()

    await wrapper.get('.report-parameters').trigger('submit')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledTimes(1)

    await wrapper.get('[data-testid="report-reset"]').trigger('click')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledTimes(2)
    const [path, payload] = resource.post.mock.calls.at(-1) ?? []
    expect(path).toBe('/v1/reporting/run')
    expect(payload).toEqual(expect.objectContaining({
      definition_code: 'WORKFORCE_HEADCOUNT',
      filters: {},
    }))
  })

  it('renders honest partial and empty report states without inventing rows', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/reporting/definitions') {
        return Promise.resolve(definitionProjection([definition()], {
          partial: true,
          partial_reason: '部分报表定义暂未同步。',
        }))
      }
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })
    resource.post.mockResolvedValue(reportResult({
      rows: [],
      total: 0,
      partial: true,
      partialReason: '组织投影仍在物化，结果可能不完整。',
    }))

    const wrapper = await mountWithSession(ReportsPage, ['reporting.report.read'])
    await flushPromises()

    expect(wrapper.get('[data-testid="reports-partial"]').text()).toContain('部分报表定义暂未同步')
    await wrapper.get('.report-parameters').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[data-testid="report-partial"]').text()).toContain('组织投影仍在物化')
    expect(wrapper.get('[data-testid="report-empty"]').text()).toContain('当前报表没有数据')
    expect(wrapper.findAll('[data-testid="report-row"]')).toHaveLength(0)
  })

  it('shows a Chinese forbidden state and makes no report request without report read', async () => {
    const wrapper = await mountWithSession(ReportsPage, [])
    await flushPromises()

    expect(wrapper.get('[data-testid="reports-forbidden"]').text()).toContain('无权查看报表')
    expect(wrapper.text()).not.toContain('reporting.report.read')
    expect(resource.get).not.toHaveBeenCalled()
  })

  it('maps EXPORT_FIELD_NOT_ALLOWED to readable Chinese without leaking the raw code', async () => {
    resource.post.mockRejectedValue(new ApiError('VALIDATION_FAILED', 'The given data was invalid.', {
      status: 422,
      details: { reason: 'EXPORT_FIELD_NOT_ALLOWED' },
    }))

    const wrapper = await mountWithSession(ExportPanel, ['reporting.export'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    await wrapper.get('[data-testid="export-submit"]').trigger('click')
    await flushPromises()

    const denial = wrapper.get('[data-testid="export-denial"]').text()
    expect(denial).toContain('不在该报表的可导出字段白名单内')
    expect(denial).not.toContain('EXPORT_FIELD_NOT_ALLOWED')
    expect(denial).not.toContain('VALIDATION_FAILED')
  })

  it('maps EXPORT_FIELD_HIDDEN to readable Chinese without leaking the raw code', async () => {
    resource.post.mockRejectedValue(new ApiError('VALIDATION_FAILED', 'The given data was invalid.', {
      status: 422,
      details: { reason: 'EXPORT_FIELD_HIDDEN' },
    }))

    const wrapper = await mountWithSession(ExportPanel, ['reporting.export'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    await wrapper.get('[data-testid="export-submit"]').trigger('click')
    await flushPromises()

    const denial = wrapper.get('[data-testid="export-denial"]').text()
    expect(denial).toContain('受限字段')
    expect(denial).toContain('不可导出')
    expect(denial).not.toContain('EXPORT_FIELD_HIDDEN')
  })

  it('submits reportCode/purpose/asOf with an idempotency key and links a completed download', async () => {
    resource.post.mockResolvedValue(exportJob())
    resource.get.mockResolvedValue({ items: [exportJob()] })

    const wrapper = await mountWithSession(ExportPanel, ['reporting.export', 'reporting.export.read'], {
      props: { definition: definition(), asOf: '2026-10-31', filters: { org_unit_id: '12' } },
    })

    // Element Plus renders an el-select as a div in unit tests. Drive its model
    // through the component contract and verify the request payload.
    wrapper.findComponent({ name: 'ElSelect' }).vm.$emit('update:modelValue', 'AUDIT')
    await flushPromises()
    await wrapper.get('[data-testid="export-submit"]').trigger('click')
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith('/v1/reporting/exports', { page: 1, page_size: 50 })
    expect(resource.post).toHaveBeenCalledWith(
      '/v1/reporting/exports',
      {
        definition_code: 'WORKFORCE_HEADCOUNT',
        purpose: 'AUDIT',
        fields: ['employee', 'employee_no', 'org_path'],
        asOf: '2026-10-31',
        filters: { org_unit_id: '12' },
      },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(wrapper.text()).toContain('导出任务已创建')
    expect(wrapper.text()).toContain('已完成')
    const download = wrapper.get('[data-testid="export-download"]')
    expect(download.element.tagName).toBe('BUTTON')
  })


  it('restores owner history on reload and report switch without creating a new task', async () => {
    const first = exportJob({ downloadCount: 2 })
    const second = exportJob({ id: '23', reportCode: 'CONTRACT_EXPIRY', fileName: 'contract-23.csv' })
    resource.get.mockResolvedValue({ items: [second, first] })
    const wrapper = await mountWithSession(ExportPanel, ['reporting.export', 'reporting.export.read'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    await flushPromises()
    expect(wrapper.get('[data-testid="export-job"]').text()).toContain('下载 2 / 5')
    expect(wrapper.get('[data-testid="export-job"]').text()).toContain('workforce_headcount-17.csv')
    await wrapper.setProps({ definition: definition({ code: 'CONTRACT_EXPIRY' }) })
    await flushPromises()
    expect(wrapper.get('[data-testid="export-job"]').text()).toContain('contract-23.csv')
    expect(resource.get).toHaveBeenCalledTimes(2)
    expect(resource.post).not.toHaveBeenCalled()
  })

  it('does not call owner history without the separate export-read capability', async () => {
    resource.post.mockResolvedValue(exportJob())
    const wrapper = await mountWithSession(ExportPanel, ['reporting.export'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    await wrapper.get('[data-testid="export-submit"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="export-download"]').exists()).toBe(true)
    expect(resource.get).not.toHaveBeenCalled()
    expect(resource.post).toHaveBeenCalledTimes(1)
  })

  it('re-reads the exact job count after download without locally incrementing it', async () => {
    const history = deferred<{ items: ExportJob[] }>()
    resource.get.mockResolvedValueOnce({ items: [exportJob({ downloadCount: 2 })] })
      .mockReturnValueOnce(history.promise)
    resource.download.mockResolvedValue(new Blob(['synthetic,csv']))
    const createObjectURL = vi.fn().mockReturnValue('blob:synthetic-export')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const wrapper = await mountWithSession(ExportPanel, ['reporting.export', 'reporting.export.read'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    await flushPromises()
    await wrapper.get('[data-testid="export-download"]').trigger('click')
    await flushPromises()
    expect(resource.download).toHaveBeenCalledWith('/v1/reporting/exports/17/download?token=tok123')
    expect(resource.get).toHaveBeenCalledTimes(2)
    expect(wrapper.get('[data-testid="export-job"]').text()).toContain('下载 2 / 5')
    history.resolve({ items: [exportJob({ id: '99', downloadCount: 5 }), exportJob({ downloadCount: 4 })] })
    await flushPromises()
    expect(wrapper.get('[data-testid="export-job"]').text()).toContain('下载 4 / 5')
    expect(click).toHaveBeenCalledTimes(1)
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:synthetic-export')
  })

  it('blocks same-report creation until a pending download is saved and its authoritative count is read', async () => {
    const pendingDownload = deferred<Blob>()
    const newest = exportJob({ id: '23', fileName: 'newest-23.csv', downloadToken: 'new-token' })
    resource.get.mockResolvedValueOnce({ items: [exportJob()] })
      .mockResolvedValueOnce({ items: [exportJob({ downloadCount: 1 })] })
    resource.post.mockResolvedValue(newest)
    resource.download.mockReturnValue(pendingDownload.promise)
    const createObjectURL = vi.fn().mockReturnValue('blob:old-export')
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const wrapper = await mountWithSession(ExportPanel, ['reporting.export', 'reporting.export.read'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    await wrapper.get('[data-testid="export-download"]').trigger('click')
    const createButton = wrapper.getComponent<typeof ElButton>('[data-testid="export-submit"]')
    createButton.vm.$emit('click', new MouseEvent('click'))
    await flushPromises()
    expect(resource.post).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="export-submit"]').attributes('disabled')).toBeDefined()
    pendingDownload.resolve(new Blob(['old,csv']))
    await flushPromises()
    expect(click).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-testid="export-job"]').text()).toContain('下载 1 / 5')
    expect(resource.get).toHaveBeenCalledTimes(2)
    expect(wrapper.get('[data-testid="export-submit"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('[data-testid="export-submit"]').trigger('click')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-testid="export-job"]').text()).toContain('newest-23.csv')
  })

  it('saves an already claimed download after a same-owner report switch without changing the new report job', async () => {
    const pendingDownload = deferred<Blob>()
    const nextJob = exportJob({ id: '23', reportCode: 'CONTRACT_EXPIRY', fileName: 'next-23.csv' })
    resource.get.mockResolvedValueOnce({ items: [exportJob()] })
      .mockResolvedValueOnce({ items: [nextJob] })
    resource.download.mockReturnValue(pendingDownload.promise)
    const createObjectURL = vi.fn().mockReturnValue('blob:original-export')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }))
    let savedFileName = ''
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      savedFileName = this.download
    })
    const wrapper = await mountWithSession(ExportPanel, ['reporting.export', 'reporting.export.read'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    await wrapper.get('[data-testid="export-download"]').trigger('click')
    await wrapper.setProps({ definition: definition({ code: 'CONTRACT_EXPIRY' }) })
    await flushPromises()
    expect(wrapper.get('[data-testid="export-job"]').text()).toContain('next-23.csv')
    const bytes = new Blob(['original,csv'])
    pendingDownload.resolve(bytes)
    await flushPromises()
    expect(createObjectURL).toHaveBeenCalledWith(bytes)
    expect(savedFileName).toBe(exportJob().fileName)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:original-export')
    expect(wrapper.get('[data-testid="export-job"]').text()).toContain('next-23.csv')
    expect(resource.get).toHaveBeenCalledTimes(2)
    expect(resource.post).not.toHaveBeenCalled()
  })

  it.each(['owner', 'logout', 'auth-version', 'export-read'])('does not save a pending download after %s authority changes', async (change) => {
    const pendingDownload = deferred<Blob>()
    resource.get.mockResolvedValue({ items: [exportJob()] })
    resource.download.mockReturnValue(pendingDownload.promise)
    const createObjectURL = vi.fn()
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL: vi.fn() }))
    const wrapper = await mountWithSession(ExportPanel, ['reporting.export', 'reporting.export.read'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    await wrapper.get('[data-testid="export-download"]').trigger('click')
    const session = useSessionStore()
    if (change === 'owner' && session.principal !== null) session.principal.userId += 1
    if (change === 'logout') session.status = 'anonymous'
    if (change === 'auth-version') session.authVersion = (session.authVersion ?? 0) + 1
    if (change === 'export-read') session.capabilities = ['reporting.export']
    await flushPromises()
    pendingDownload.resolve(new Blob(['previous-owner,csv']))
    await flushPromises()
    expect(createObjectURL).not.toHaveBeenCalled()
  })

  it('does not deliver a captured download after an owner ABA transition', async () => {
    const pendingDownload = deferred<Blob>()
    resource.get.mockResolvedValue({ items: [exportJob()] })
    resource.download.mockReturnValue(pendingDownload.promise)
    const createObjectURL = vi.fn()
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL: vi.fn() }))
    const wrapper = await mountWithSession(ExportPanel, ['reporting.export', 'reporting.export.read'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    await wrapper.get('[data-testid="export-download"]').trigger('click')
    const session = useSessionStore()
    if (session.principal === null) throw new Error('Expected authenticated test principal')
    const owner = session.principal.userId
    session.principal.userId = owner + 1
    session.principal.userId = owner
    pendingDownload.resolve(new Blob(['prior-session,csv']))
    await flushPromises()
    expect(createObjectURL).not.toHaveBeenCalled()
  })

  it('does not deliver a pending download after unmount and an authenticated owner change', async () => {
    const pendingDownload = deferred<Blob>()
    resource.get.mockResolvedValue({ items: [exportJob()] })
    resource.download.mockReturnValue(pendingDownload.promise)
    const createObjectURL = vi.fn()
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL: vi.fn() }))
    const wrapper = await mountWithSession(ExportPanel, ['reporting.export', 'reporting.export.read'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    await wrapper.get('[data-testid="export-download"]').trigger('click')
    wrapper.unmount()
    const session = useSessionStore()
    if (session.principal === null) throw new Error('Expected authenticated test principal')
    session.principal.userId += 1
    pendingDownload.resolve(new Blob(['previous-owner,csv']))
    await flushPromises()
    expect(createObjectURL).not.toHaveBeenCalled()
  })

  it('keeps a successful download successful if its authoritative count read fails', async () => {
    resource.get.mockResolvedValueOnce({ items: [exportJob({ downloadCount: 2 })] })
      .mockRejectedValueOnce(new Error('history unavailable'))
    resource.download.mockResolvedValue(new Blob(['synthetic,csv']))
    const createObjectURL = vi.fn().mockReturnValue('blob:synthetic-export')
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const wrapper = await mountWithSession(ExportPanel, ['reporting.export', 'reporting.export.read'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    await wrapper.get('[data-testid="export-download"]').trigger('click')
    await flushPromises()
    expect(click).toHaveBeenCalledTimes(1)
    expect(resource.get).toHaveBeenCalledTimes(2)
    expect(wrapper.get('[data-testid="export-job"]').text()).toContain('下载 2 / 5')
    expect(wrapper.find('[data-testid="export-denial"]').exists()).toBe(false)
  })

  it('refreshes count after quota denial and keeps limit distinct from expiry', async () => {
    resource.get.mockResolvedValueOnce({ items: [exportJob({ downloadCount: 4 })] })
      .mockResolvedValueOnce({ items: [exportJob({ downloadCount: 5 })] })
    resource.download.mockRejectedValue(new ApiError('CONFLICT', 'quota', {
      status: 409, details: { reason: 'EXPORT_DOWNLOAD_LIMIT_REACHED' },
    }))
    const wrapper = await mountWithSession(ExportPanel, ['reporting.export', 'reporting.export.read'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    await flushPromises()
    await wrapper.get('[data-testid="export-download"]').trigger('click')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledTimes(2)
    expect(wrapper.get('[data-testid="export-job"]').text()).toContain('下载 5 / 5')
    expect(wrapper.get('[data-testid="export-denial"]').text()).toContain('下载次数上限')
    expect(wrapper.get('[data-testid="export-denial"]').text()).not.toContain('已过期')
  })

  it('shows a download-specific fallback and preserves a completed job when history fails', async () => {
    resource.get.mockResolvedValueOnce({ items: [] }).mockRejectedValue(new Error('history unavailable'))
    resource.post.mockResolvedValue(exportJob())
    resource.download.mockRejectedValue(new ApiError('INTERNAL', 'unreadable binary response', { status: 500 }))
    const wrapper = await mountWithSession(ExportPanel, ['reporting.export', 'reporting.export.read'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    await wrapper.get('[data-testid="export-submit"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="export-success"]').text()).toContain('导出任务已创建')
    await wrapper.get('[data-testid="export-download"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="export-denial"]').text()).toContain('下载未完成')
    expect(wrapper.get('[data-testid="export-denial"]').text()).not.toContain('任务未创建')
    expect(wrapper.get('[data-testid="export-job"]').text()).toContain('已完成')
  })

  it('ignores stale report history and a create response from the previously selected report', async () => {
    const initial = deferred<{ items: ExportJob[] }>()
    const created = deferred<ExportJob>()
    resource.get.mockReturnValueOnce(initial.promise).mockResolvedValue({ items: [] })
    resource.post.mockReturnValue(created.promise)
    const wrapper = await mountWithSession(ExportPanel, ['reporting.export', 'reporting.export.read'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    await wrapper.get('[data-testid="export-submit"]').trigger('click')
    await wrapper.setProps({ definition: definition({ code: 'CONTRACT_EXPIRY' }) })
    initial.resolve({ items: [exportJob()] })
    created.resolve(exportJob())
    await flushPromises()
    expect(wrapper.find('[data-testid="export-job"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="export-success"]').exists()).toBe(false)
    expect(wrapper.emitted('created')).toBeUndefined()
  })

  it('clears the previous owner job and ignores that owner pending history', async () => {
    const pending = deferred<{ items: ExportJob[] }>()
    resource.get.mockReturnValueOnce(pending.promise).mockResolvedValue({ items: [] })
    const wrapper = await mountWithSession(ExportPanel, ['reporting.export', 'reporting.export.read'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    useSessionStore().$patch({ principal: { userId: 202 } as never })
    await flushPromises()
    pending.resolve({ items: [exportJob()] })
    await flushPromises()
    expect(resource.get).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-testid="export-job"]').exists()).toBe(false)
  })

  it('serializes polling and stops after the authoritative terminal history result', async () => {
    resource.get.mockResolvedValueOnce({ items: [exportJob({ status: 'QUEUED' })] })
    const wrapper = await mountWithSession(ExportPanel, ['reporting.export', 'reporting.export.read'], {
      props: { definition: definition(), asOf: '2026-10-31' },
    })
    await flushPromises()
    vi.useFakeTimers()
    // Re-enter the same report under a new owner so the poll timer is controlled.
    resource.get.mockResolvedValueOnce({ items: [exportJob({ status: 'QUEUED' })] })
    useSessionStore().$patch({ principal: { userId: 202 } as never })
    await flushPromises()
    const pending = deferred<{ items: ExportJob[] }>()
    resource.get.mockReturnValueOnce(pending.promise)
    await vi.advanceTimersByTimeAsync(2500)
    expect(resource.get).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(7500)
    expect(resource.get).toHaveBeenCalledTimes(3)
    pending.resolve({ items: [exportJob({ status: 'COMPLETED', downloadCount: 3 })] })
    await flushPromises()
    expect(wrapper.get('[data-testid="export-job"]').text()).toContain('下载 3 / 5')
    await vi.advanceTimersByTimeAsync(7500)
    expect(resource.get).toHaveBeenCalledTimes(3)
  })

  it('loads notice detail and marks a notice acknowledged after the real command', async () => {
    const unread = notice()
    const alreadyAcknowledged = notice({
      id: 43,
      title: '办公区消防演练',
      requiresAck: true,
      acknowledged: true,
      acknowledgementCount: 19,
    })
    const list: NoticeListResult = {
      items: [unread, alreadyAcknowledged],
      total: 2,
      page: 1,
      pageSize: 20,
      partial: false,
      partialReason: null,
    }
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/engagement/notices') return Promise.resolve(list)
      if (path === '/v1/engagement/notices/42') return Promise.resolve(unread)
      if (path === '/v1/engagement/notices/42/revisions') return Promise.resolve({ items: [unread], total: 1 })
      if (path === '/v1/org-units/tree') return Promise.resolve({ items: ORG_UNITS })
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })
    resource.post.mockResolvedValue(notice({ acknowledged: true, acknowledgementCount: 4 }))

    const wrapper = await mountWithSession(NoticesPage, ['engagement.notice.read'])
    await flushPromises()

    expect(wrapper.text()).toContain('十一月薪酬发放安排')
    expect(wrapper.text()).toContain('已确认')
    expect(wrapper.findAll('.notices-page__ack')).toHaveLength(2)

    await wrapper.get('[data-testid="notice-detail-42"]').trigger('click')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledWith('/v1/engagement/notices/42')
    expect(wrapper.get('[data-testid="notice-detail-overlay"]').text()).toContain('本月薪酬将在 11 月 28 日发放')

    await wrapper.get('[data-testid="notice-acknowledge-42"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/engagement/notices/42/acknowledge',
      {},
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(wrapper.get('[data-testid="notice-detail-acknowledged"]').text()).toContain('已确认')
    expect(wrapper.findAll('.notices-page__ack')).toHaveLength(2)
  })

  it('saves a notice draft explicitly without publishing', async () => {
    resource.post.mockResolvedValue(notice({
      id: 77,
      title: '新的合成公告',
      status: 'DRAFT',
      storedStatus: 'DRAFT',
      audience: 'ORG',
      audienceLabel: '人力资源部',
      orgUnitIds: [12],
    }))

    const wrapper = await mountWithSession(NoticeComposer, ['engagement.notice.manage'], {
      props: { open: true, orgUnits: ORG_UNITS },
      global: {
        plugins: [ElementPlus],
        stubs: {
          teleport: true,
          ElSelect: NativeSelectStub,
          ElOption: NativeOptionStub,
        },
      },
    })
    await flushPromises()

    await wrapper.get('[data-testid="notice-title"]').setValue('新的合成公告')
    await wrapper.get('[data-testid="notice-body"]').setValue('这是一条至少十个字的合成公告正文。')
    await wrapper.get('[data-testid="notice-audience"]').setValue('ORG')
    await wrapper.get('[data-testid="notice-org-unit"]').setValue('12')
    await flushPromises()
    await wrapper.get('[data-testid="notice-save-draft"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/engagement/notices',
      expect.objectContaining({
        title: '新的合成公告',
        body: '这是一条至少十个字的合成公告正文。',
        audience: 'ORG',
        audienceLabel: '人力资源部',
        orgUnitIds: [12],
        requiresAck: true,
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(resource.post).not.toHaveBeenCalledWith(
      '/v1/engagement/notices/77/publish',
      expect.anything(),
      expect.anything(),
    )
    expect(wrapper.emitted('saved')).toHaveLength(1)
    expect(wrapper.emitted('created')).toBeUndefined()
  })

  it('shows a Chinese forbidden state and no fake notices without notice read', async () => {
    const wrapper = await mountWithSession(NoticesPage, [])
    await flushPromises()

    expect(wrapper.get('[data-testid="page-shell-forbidden"]').text()).toContain('没有访问此页面的权限')
    expect(wrapper.findAll('[data-testid^="notice-item-"]')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('engagement.notice.read')
    expect(resource.get).not.toHaveBeenCalled()
  })
})
