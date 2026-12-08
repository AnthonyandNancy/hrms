import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { ArrowDown, ArrowRight } from '@element-plus/icons-vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AppShell from '@/layouts/AppShell.vue'
import type {
  PermissionMenuDirectory,
  PermissionPage,
  Principal,
} from '@/api/contracts'
import { PAGE_REGISTRY } from '@/router/registry'
import { useSessionStore } from '@/stores/session'
import { useTabsStore } from '@/stores/tabs'
import { useAppStore } from '@/stores/app'
import type { Notice } from '@/modules/reporting/components/noticeApi'

const counterApi = vi.hoisted(() => ({ get: vi.fn(), dashboard: vi.fn() }))
vi.mock('@/api', () => ({
  getApi: () => ({ dashboard: { getDashboard: counterApi.dashboard } }),
}))
vi.mock('@/api/resourceClient', () => ({ resourceGet: counterApi.get }))

const TASKS = [1, 2].map((id) => ({
  task_id: id, case_id: 100 + id, case_no: `TEST-${id}`, title: `待办 ${id}`,
  node_key: 'review', application_status: 'IN_APPROVAL', effect_status: null,
  due_at: null, sla_state: 'NONE',
}))
const UNREAD_NOTICE: Notice = {
  id: 11, title: '测试公告', summary: '公告摘要', body: ['测试正文'],
  status: 'PUBLISHED', storedStatus: 'PUBLISHED', trashed: false,
  audience: 'ALL', audienceLabel: '全部账号', orgUnitIds: [],
  logicalId: 11, revisionNo: 1, previousRevisionId: null, isCurrent: true,
  publishedAt: '2026-12-01T00:00:00Z', scheduledAt: '2026-12-01T00:00:00Z', authorName: '测试发布人',
  requiresAck: true, acknowledged: false, acknowledgementCount: 0, audienceCount: 20,
}
function unreadResult(total = 17) {
  return { items: [UNREAD_NOTICE], total, page: 1, page_size: 1, partial: false, partial_reason: null }
}
function counterResult(path: string): unknown {
  if (path === '/v1/tasks/my') return { items: TASKS, total: 2, page: 1, page_size: 2 }
  if (path === '/v1/engagement/notices') return unreadResult()
  throw new Error(`Unexpected shell request: ${path}`)
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

beforeEach(() => {
  counterApi.get.mockReset().mockImplementation(async (path: string) => counterResult(path))
  counterApi.dashboard.mockReset().mockResolvedValue({ metrics: [{ code: 'pending_approvals', value: 99 }] })
})

const NAV_EXPANDED_KEY = 'hrms.nav.expanded'
const ALL_MENU_CAPABILITIES = [
  ...new Set(PAGE_REGISTRY.flatMap((page) => (page.menu === null ? [] : [page.capability]))),
]
const ALL_MENU_PAGES = PAGE_REGISTRY
  .filter((page) => page.menu !== null)
  .map((page) => ({ pageCode: page.name, path: page.path }))
// Registry menu labels map to navigation groups; 岗位管理 folds into 组织与岗位.
const EXPECTED_MENU_GROUPS = 16

const PRINCIPAL: Principal = {
  userId: 101,
  employmentId: 5001,
  displayName: '林若桐',
  email: 'ruotong.lin@demo.example',
  employmentNo: 'DEMO-0101',
  jobTitle: '人力资源业务伙伴',
  orgName: '人力资源部',
  initials: '林',
  isPrivileged: true,
  hasMfa: true,
  authVersion: 7,
  tenantTimezone: 'Asia/Shanghai',
}

function projectedPage(overrides: Partial<PermissionPage> & Pick<PermissionPage, 'page_code' | 'path' | 'label' | 'required_capability'>): PermissionPage {
  return {
    id: 1,
    node_type: 'workspace',
    parent_id: null,
    parent_code: null,
    route_key: overrides.page_code,
    component_key: null,
    name_zh: overrides.label,
    menu_group: null,
    menu_label: overrides.label,
    icon_key: 'Lock',
    icon: 'Lock',
    sort_order: overrides.order ?? 1,
    order: overrides.order ?? 1,
    menu_visible: true,
    state: 'ACTIVE',
    required_read_code: overrides.required_capability,
    detail_of: null,
    protected: false,
    version: 1,
    actions: [],
    required_apis: [],
    parent_chain_active: true,
    page_actions: [],
    granted_by_role: [],
    field_profiles: [],
    field_profile_max: null,
    ...overrides,
  }
}

/** Shared test doubles; one file, so the test fixture stays explicit. */
// eslint-disable-next-line vue/one-component-per-file
const RoutePage = defineComponent({
  name: 'RoutePage',
  template: '<div data-testid="route-page">页面</div>',
})

// eslint-disable-next-line vue/one-component-per-file
const ShellHost = defineComponent({
  components: { RouterView },
  template: '<RouterView />',
})

const elementStubs = {
  'el-button': { template: '<button type="button"><slot /></button>' },
  'el-icon': { template: '<span><slot /></span>' },
  'el-badge': { template: '<span><slot /></span>' },
  'el-dropdown': { template: '<div><slot /><slot name="dropdown" /></div>' },
  'el-dropdown-menu': { template: '<div><slot /></div>' },
  'el-dropdown-item': { template: '<div><slot /></div>' },
}

async function mountShell(options: {
  path?: string
  capabilities?: string[]
  canonicalMenus?: PermissionMenuDirectory[]
  accessiblePages?: PermissionPage[]
} = {}): Promise<ReturnType<typeof mount>> {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    principal: PRINCIPAL,
    capabilities: options.capabilities ?? ALL_MENU_CAPABILITIES,
    pages: ALL_MENU_PAGES,
    csrfToken: 'test-csrf',
    sessionExpiresAt: null,
    mfaEnrollmentRequired: false,
    canonicalMenusPresent: options.canonicalMenus !== undefined,
    serverMenus: options.canonicalMenus ?? [],
    accessiblePages: options.accessiblePages ?? [],
  })

  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/',
        component: AppShell,
        children: [
          {
            path: 'workspace',
            name: 'workspace',
            component: RoutePage,
            meta: { title: '我的工作台', navKey: 'workspace' },
          },
          {
            path: 'system/roles',
            name: 'system-roles',
            component: RoutePage,
            meta: { title: '角色管理', navKey: 'system-roles', pageCode: 'system-roles', menu: { group: '系统管理', label: '角色管理', order: 103, icon: 'Lock' } },
          },
          {
            path: 'hr/employees',
            name: 'hr-employees',
            component: RoutePage,
            meta: { title: '员工列表', navKey: 'hr-employees', pageCode: 'hr-employees', menu: { group: '员工档案', label: '员工列表', order: 16, icon: 'User' } },
          },
          {
            path: 'hr/employees/:id',
            name: 'employee-detail',
            component: RoutePage,
            props: true,
            meta: {
              title: '员工档案详情',
              navKey: 'employee-detail',
              pageCode: 'employee-detail',
              detailOf: 'hr-employees',
            },
          },
          {
            path: 'payroll',
            name: 'payroll',
            component: RoutePage,
            meta: { title: '薪资概览', navKey: 'payroll', pageCode: 'payroll', menu: { group: '薪资管理', label: '薪资概览', order: 86, icon: 'Money' } },
          },
        ],
      },
    ],
  })
  await router.push(options.path ?? '/workspace')
  await router.isReady()

  const wrapper = mount(ShellHost, {
    global: {
      plugins: [pinia, router],
      stubs: elementStubs,
    },
  })
  await flushPromises()
  return wrapper
}

function groupButton(wrapper: ReturnType<typeof mount>, label: string) {
  const button = wrapper.findAll('button.nav-link--group').find((candidate) => candidate.text().includes(label))
  expect(button, `${label} menu group`).toBeDefined()
  return button!
}

describe('V1.1 expandable shell menu', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('registers the current protected route as one active tab without changing the search query', async () => {
    await mountShell({ path: '/hr/employees' })
    const tabs = useTabsStore()

    expect(tabs.tabs.map((tab) => tab.key)).toEqual(['hr-employees'])
    expect(tabs.activeKey).toBe('hr-employees')
    expect(tabs.tabs[0]?.title).toBe('员工列表')
  })

  it('renders one accessible shell breadcrumb instead of a duplicate page title', async () => {
    const wrapper = await mountShell({ path: '/system/roles' })

    const breadcrumb = wrapper.get('nav.topbar__breadcrumb')
    expect(breadcrumb.attributes('aria-label')).toBe('面包屑')
    expect(breadcrumb.text()).toContain('系统管理')
    expect(breadcrumb.text()).toContain('角色管理')
    expect(breadcrumb.get('[aria-current="page"]').text()).toBe('角色管理')
    expect(wrapper.find('.topbar__title').exists()).toBe(false)
  })

  it('links the detail parent breadcrumb to the list route', async () => {
    const wrapper = await mountShell({ path: '/hr/employees/1' })
    const breadcrumb = wrapper.get('nav.topbar__breadcrumb')
    const parentLink = breadcrumb.get('a.topbar__breadcrumb-link')

    expect(parentLink.text()).toBe('员工列表')
    expect(parentLink.attributes('href')).toBe('/hr/employees')
    expect(breadcrumb.get('[aria-current="page"]').text()).toBe('员工档案详情')
  })

  it('clears tabs when the session expires', async () => {
    await mountShell({ path: '/hr/employees' })
    const session = useSessionStore()
    const tabs = useTabsStore()
    expect(tabs.tabs.map((tab) => tab.key)).toEqual(['hr-employees'])

    session.$patch({ status: 'expired', principal: null })
    await flushPromises()

    expect(tabs.tabs).toEqual([])
    expect(tabs.activeKey).toBeNull()
  })

  it('removes a tab after its page access is revoked and falls back to the landing page', async () => {
    const wrapper = await mountShell({ path: '/hr/employees', capabilities: ['payroll.run.read'] })
    const session = useSessionStore()
    const tabs = useTabsStore()

    session.$patch({
      capabilities: ['payroll.run.read'],
      pages: [{ pageCode: 'payroll', path: '/payroll' }],
      accessiblePages: [projectedPage({
        page_code: 'payroll',
        path: '/payroll',
        label: '薪资概览',
        required_capability: 'payroll.run.read',
      })],
    })
    await flushPromises()
    await flushPromises()

    expect(tabs.tabs.some((tab) => tab.key === 'hr-employees')).toBe(false)
    expect(wrapper.vm.$route.path).toBe('/payroll')
  })

  it('renders the Jinghe Packaging brand across the sidebar, topbar and footer', async () => {
    const wrapper = await mountShell()

    expect(wrapper.get('.sidebar__mark').text()).toBe('菁')
    expect(wrapper.get('.sidebar__name').text()).toBe('菁禾包装 HR')
    expect(wrapper.find('.topbar__eyebrow').exists()).toBe(false)
    expect(wrapper.get('footer.app-footer').text()).toContain('菁禾包装 HRMS')
    expect(wrapper.text()).not.toContain('澄明')
  })

  it('renders a chevron on every parent and flips aria-expanded/aria-controls when toggled', async () => {
    const wrapper = await mountShell()
    const system = groupButton(wrapper, '系统管理')

    expect(system.findAll('.nav-link__chevron')).toHaveLength(1)
    expect(system.attributes('aria-expanded')).toBe('false')
    expect(system.attributes('aria-controls')).toBe('nav-group-system')
    expect(wrapper.find('#nav-group-system').exists()).toBe(false)
    expect(system.findComponent(ArrowRight).exists()).toBe(true)

    await system.trigger('click')

    expect(system.attributes('aria-expanded')).toBe('true')
    expect(wrapper.find('#nav-group-system').exists()).toBe(true)
    expect(system.findComponent(ArrowDown).exists()).toBe(true)
    expect(system.findComponent(ArrowRight).exists()).toBe(false)

    await system.trigger('click')

    expect(system.attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('#nav-group-system').exists()).toBe(false)
    expect(system.findComponent(ArrowRight).exists()).toBe(true)
  })

  it('renders the chevron and an explicit child icon for every expandable group', async () => {
    window.localStorage.setItem(
      NAV_EXPANDED_KEY,
      JSON.stringify([
        'dashboard',
        'reports',
        'people',
        'organization',
        'contracts',
        'attendance',
        'leave',
        'overtime',
        'travel',
        'payroll',
        'performance',
        'recruitment',
        'candidates',
        'training',
        'engagement',
        'system',
      ]),
    )
    const wrapper = await mountShell()
    const groups = wrapper.findAll('button.nav-link--group')
    const children = wrapper.findAll('.nav-link--child')

    expect(groups).toHaveLength(EXPECTED_MENU_GROUPS)
    expect(groups.every((group) => group.find('.nav-link__chevron').exists())).toBe(true)
    expect(groups.every((group) => group.attributes('aria-expanded') === 'true')).toBe(true)
    expect(groups.every((group) => group.attributes('aria-controls')?.startsWith('nav-group-'))).toBe(true)
    // V2.3 folds 155 legacy pages into workspaces. The sidebar renders only the
    // menu-bearing workspace entries; the 7 detail routes are deep links.
    expect(children).toHaveLength(ALL_MENU_PAGES.length)
    expect(ALL_MENU_PAGES.length).toBe(27)
    expect(PAGE_REGISTRY).toHaveLength(38)
    expect(children.every((child) => child.find('.nav-link__child-icon').exists())).toBe(true)
  })

  it('opens the group containing the active route without persisting permission state', async () => {
    const wrapper = await mountShell({ path: '/system/roles', capabilities: ['iam.role.read'] })
    const system = groupButton(wrapper, '系统管理')
    const active = wrapper.find('.nav-link--child[aria-current="page"]')

    expect(system.attributes('aria-expanded')).toBe('true')
    expect(wrapper.find('#nav-group-system').exists()).toBe(true)
    expect(active.text()).toContain('角色管理')
    expect(active.attributes('href')).toBe('/system/roles')
    expect(window.localStorage.getItem(NAV_EXPANDED_KEY)).toBeNull()
  })

  it('does not render the hidden workspace route in the sidebar or account menu', async () => {
    const wrapper = await mountShell()

    expect(wrapper.find('a.nav-link[href="/workspace"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('管理工作台')
  })

  it('restores and persists the expanded-group preference under hrms.nav.expanded', async () => {
    window.localStorage.setItem(NAV_EXPANDED_KEY, JSON.stringify(['payroll']))
    const wrapper = await mountShell()
    const payroll = groupButton(wrapper, '薪资管理')

    expect(payroll.attributes('aria-expanded')).toBe('true')
    expect(wrapper.find('#nav-group-payroll').exists()).toBe(true)

    await payroll.trigger('click')

    expect(payroll.attributes('aria-expanded')).toBe('false')
    expect(JSON.parse(window.localStorage.getItem(NAV_EXPANDED_KEY) ?? 'null')).toEqual([])

    await payroll.trigger('click')

    expect(JSON.parse(window.localStorage.getItem(NAV_EXPANDED_KEY) ?? 'null')).toEqual(['payroll'])
  })

  it('never writes capability decisions to storage when a group is toggled', async () => {
    const wrapper = await mountShell({ capabilities: ['iam.role.read'] })
    const system = groupButton(wrapper, '系统管理')

    await system.trigger('click')

    expect(Object.keys(window.localStorage)).toEqual([NAV_EXPANDED_KEY])
    const stored = window.localStorage.getItem(NAV_EXPANDED_KEY) ?? ''
    expect(JSON.parse(stored)).toEqual(['system'])
    expect(stored).not.toContain('iam.role.read')
    expect(stored.toLowerCase()).not.toContain('permission')
  })

  it('ignores malformed or non-string persisted expansion values', async () => {
    window.localStorage.setItem(NAV_EXPANDED_KEY, '{"not":"an array"}')
    const wrapper = await mountShell()
    const groups = wrapper.findAll('button.nav-link--group')

    expect(groups.every((group) => group.attributes('aria-expanded') === 'false')).toBe(true)

    window.localStorage.setItem(NAV_EXPANDED_KEY, JSON.stringify(['payroll', 2, null, { key: 'system' }]))
    const rebuilt = await mountShell()
    const payroll = groupButton(rebuilt, '薪资管理')

    expect(payroll.attributes('aria-expanded')).toBe('true')
  })

  it('keeps a canonical empty directory entry with an explicit empty state and no route', async () => {
    const emptyDirectory: PermissionMenuDirectory = {
      kind: 'directory',
      key: 'EMPTY_ROOT',
      label: '待配置目录',
      path: '',
      icon: 'Menu',
      order: 1,
      expandable: true,
      pages: [],
      children: [],
    }

    const wrapper = await mountShell({
      capabilities: [],
      canonicalMenus: [emptyDirectory],
      accessiblePages: [],
    })

    const directoryButton = groupButton(wrapper, '待配置目录')
    expect(directoryButton.attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('a.nav-link').exists()).toBe(false)

    await directoryButton.trigger('click')

    expect(wrapper.get('#nav-group-EMPTY_ROOT [role="status"]').text()).toContain('此目录暂无可用页面')
    expect(wrapper.find('#nav-group-EMPTY_ROOT a').exists()).toBe(false)
  })

  it('renders the canonical server menu tree recursively while hidden pages remain deep-linkable', async () => {
    const rolePage = projectedPage({
      page_code: 'system-roles',
      path: '/system/roles',
      label: '服务端角色菜单',
      required_capability: 'iam.role.read',
      order: 30,
    })
    const hiddenPayroll = projectedPage({
      page_code: 'payroll',
      path: '/payroll',
      label: '隐藏薪资菜单',
      required_capability: 'payroll.run.read',
      menu_visible: false,
      order: 20,
    })
    const disabledPage = projectedPage({
      page_code: 'hr-employees',
      path: '/hr/employees',
      label: '停用员工菜单',
      required_capability: 'people.employee.read',
      state: 'DISABLED',
      order: 10,
    })
    const nested: PermissionMenuDirectory = {
      kind: 'directory',
      key: 'NESTED_SECURITY',
      label: '服务端嵌套目录',
      path: '/system/roles',
      icon: 'Share',
      order: 20,
      expandable: true,
      pages: [],
      children: [{
        kind: 'page',
        key: 'system-roles',
        page_code: 'system-roles',
        label: '服务端角色菜单',
        path: '/system/roles',
        icon: 'Lock',
        order: 30,
        capability: 'iam.role.read',
      }],
    }
    const root: PermissionMenuDirectory = {
      kind: 'directory',
      key: 'ROOT',
      label: '服务端根目录',
      path: '/system/roles',
      icon: 'Lock',
      order: 10,
      expandable: true,
      pages: [],
      children: [nested],
    }

    const wrapper = await mountShell({
      path: '/system/roles',
      capabilities: ['iam.role.read', 'payroll.run.read', 'people.employee.read'],
      canonicalMenus: [root],
      accessiblePages: [rolePage, hiddenPayroll, disabledPage],
    })

    expect(wrapper.text()).toContain('服务端根目录')
    expect(wrapper.text()).toContain('服务端嵌套目录')
    expect(wrapper.text()).toContain('服务端角色菜单')
    const rootGroup = wrapper.get('#nav-group-ROOT')
    const nestedGroup = rootGroup.get('#nav-group-NESTED_SECURITY')
    const roleLink = nestedGroup.get('a.nav-link--child')
    expect(roleLink.attributes('href')).toBe('/system/roles')
    expect(roleLink.text()).toContain('服务端角色菜单')
    expect(roleLink.find('span.nav-link__child-icon').exists()).toBe(true)
    expect(wrapper.find('a[href="/payroll"]').exists()).toBe(false)
    expect(wrapper.find('a[href="/hr/employees"]').exists()).toBe(false)

    const session = useSessionStore()
    expect(session.canPage('/payroll')).toBe(true)
    expect(session.canPage('/hr/employees')).toBe(false)
  })
})

describe('shell personal counters', () => {
  const bothCapabilities = ['workflow.case.read', 'engagement.notice.read']

  it('loads personal tasks and one unread row using the server notice total', async () => {
    const wrapper = await mountShell({ capabilities: bothCapabilities })
    const app = useAppStore()
    expect(app.pendingApprovalCount).toBe(2)
    expect(app.unreadNoticeCount).toBe(17)
    expect(counterApi.get.mock.calls).toEqual([
      ['/v1/tasks/my'],
      ['/v1/engagement/notices', { filter: 'unread', status: undefined, q: undefined, page: 1, page_size: 1 }],
    ])
    expect(counterApi.dashboard).not.toHaveBeenCalled()
    expect(wrapper.get('.nav-link__badge[aria-label="待我处理 2 条"]').text()).toBe('待我处理 2')
    expect(wrapper.get('.nav-link__badge[aria-label="未读公告 17 条"]').text()).toBe('17')
    expect('dashboardCache' in app).toBe(false)
    wrapper.unmount()
  })

  it.each([
    { capabilities: ['workflow.case.read'], paths: ['/v1/tasks/my'], pending: 2, unread: 0 },
    { capabilities: ['engagement.notice.read'], paths: ['/v1/engagement/notices'], pending: 0, unread: 17 },
    { capabilities: [], paths: [], pending: 0, unread: 0 },
  ])('only requests permitted resources for $capabilities', async ({ capabilities, paths, pending, unread }) => {
    const wrapper = await mountShell({ capabilities })
    expect(counterApi.get.mock.calls.map(([path]) => path)).toEqual(paths)
    expect(counterApi.dashboard).not.toHaveBeenCalled()
    expect(useAppStore().pendingApprovalCount).toBe(pending)
    expect(useAppStore().unreadNoticeCount).toBe(unread)
    wrapper.unmount()
  })

  it('does not request counters for an unauthenticated session with residual capabilities', async () => {
    setActivePinia(createPinia())
    useSessionStore().$patch({ status: 'anonymous', capabilities: bothCapabilities })
    const app = useAppStore()
    await app.loadShellCounters()
    expect(counterApi.get).not.toHaveBeenCalled()
    expect(counterApi.dashboard).not.toHaveBeenCalled()
    expect(app.pendingApprovalCount).toBe(0)
    expect(app.unreadNoticeCount).toBe(0)
  })

  it.each(['tasks', 'notices'])('keeps the other counter when %s fail', async (failedResource) => {
    counterApi.get.mockImplementation(async (path: string) => {
      if (path === (failedResource === 'tasks' ? '/v1/tasks/my' : '/v1/engagement/notices')) {
        throw new Error('counter unavailable')
      }
      return counterResult(path)
    })
    const wrapper = await mountShell({ capabilities: bothCapabilities })
    expect(useAppStore().pendingApprovalCount).toBe(failedResource === 'tasks' ? 0 : 2)
    expect(useAppStore().unreadNoticeCount).toBe(failedResource === 'notices' ? 0 : 17)
    wrapper.unmount()
  })

  it('decrements the server total once per unique acknowledgement including notices outside the sample', async () => {
    const wrapper = await mountShell({ capabilities: bothCapabilities })
    const app = useAppStore()
    app.markNoticeRead({ ...UNREAD_NOTICE, id: 12, acknowledged: true })
    expect(app.unreadNoticeCount).toBe(16)
    app.markNoticeRead({ ...UNREAD_NOTICE, id: 12, acknowledged: true })
    expect(app.unreadNoticeCount).toBe(16)
    app.markNoticeRead(UNREAD_NOTICE)
    expect(app.notices[0]?.acknowledged).toBe(true)
    expect(app.unreadNoticeCount).toBe(15)
    app.markNoticeRead(UNREAD_NOTICE)
    expect(app.unreadNoticeCount).toBe(15)
    wrapper.unmount()
  })

  it.each(['actor', 'authVersion', 'principalAuthVersion', 'session', 'capabilities', 'logout'])('clears and invalidates old responses on %s change', async (change) => {
    const wrapper = await mountShell({ capabilities: bothCapabilities })
    const app = useAppStore()
    const session = useSessionStore()
    const oldTasks = deferred<unknown>()
    const oldNotices = deferred<unknown>()
    const nextTasks = deferred<unknown>()
    const nextNotices = deferred<unknown>()
    counterApi.get.mockImplementationOnce(() => oldTasks.promise).mockImplementationOnce(() => oldNotices.promise)
    const staleRequest = app.loadShellCounters()
    counterApi.get.mockImplementation((path: string) => path === '/v1/tasks/my' ? nextTasks.promise : nextNotices.promise)

    if (change === 'actor') session.principal = { ...PRINCIPAL, userId: 202 }
    if (change === 'authVersion') session.authVersion = 8
    if (change === 'principalAuthVersion') session.principal = { ...PRINCIPAL, authVersion: 8 }
    if (change === 'session') session.csrfToken = 'replacement-session'
    if (change === 'capabilities') session.capabilities = []
    if (change === 'logout') session.expire()
    await nextTick()

    expect(app.pendingApprovalCount).toBe(0)
    expect(app.unreadNoticeCount).toBe(0)
    expect(app.notices).toEqual([])
    const canReload = change !== 'capabilities' && change !== 'logout'
    nextTasks.resolve({ items: TASKS.slice(0, 1), total: 1, page: 1, page_size: 1 })
    nextNotices.resolve(unreadResult(9))
    await flushPromises()
    expect(app.pendingApprovalCount).toBe(canReload ? 1 : 0)
    expect(app.unreadNoticeCount).toBe(canReload ? 9 : 0)

    oldTasks.resolve(counterResult('/v1/tasks/my'))
    oldNotices.resolve(unreadResult())
    await staleRequest
    expect(app.pendingApprovalCount).toBe(canReload ? 1 : 0)
    expect(app.unreadNoticeCount).toBe(canReload ? 9 : 0)
    expect(counterApi.get).toHaveBeenCalledTimes(canReload ? 6 : 4)
    wrapper.unmount()
  })
})
