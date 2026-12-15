import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h, nextTick, onMounted } from 'vue'
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import NavigationTabs from '@/shared/ui/NavigationTabs.vue'
import { useTabsStore } from '@/stores/tabs'
import AppShell from '@/layouts/AppShell.vue'
import { useSessionStore } from '@/stores/session'
import type { Principal } from '@/api/contracts'

const counterApi = vi.hoisted(() => ({ get: vi.fn(), dashboard: vi.fn() }))
vi.mock('@/api', () => ({
  getApi: () => ({ dashboard: { getDashboard: counterApi.dashboard } }),
}))
vi.mock('@/api/resourceClient', () => ({ resourceGet: counterApi.get }))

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

const loads = vi.hoisted(() => ({ workspace: 0, detail: 0, mountedIds: [] as string[] }))

// eslint-disable-next-line vue/one-component-per-file
const WorkspacePage = defineComponent({
  name: 'WorkspacePage',
  setup() {
    const state = { marker: 'preserved' }
    onMounted(() => { loads.workspace += 1 })
    return () => h('div', { 'data-testid': 'workspace-page' }, state.marker)
  },
})

// eslint-disable-next-line vue/one-component-per-file
const DetailPage = defineComponent({
  name: 'DetailPage',
  props: { id: { type: String, required: true } },
  setup(props) {
    onMounted(() => {
      loads.detail += 1
      loads.mountedIds.push(props.id)
    })
    return () => h('div', { 'data-testid': `detail-page-${props.id}` }, `详情 ${props.id}`)
  },
})

// eslint-disable-next-line vue/one-component-per-file
const RoutePage = defineComponent({
  name: 'RoutePage',
  setup() {
    return () => h('div', { 'data-testid': 'route-page' }, '页面内容')
  },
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

async function mountShell(path: string, capabilities = ['people.employee.read']): Promise<{ wrapper: ReturnType<typeof mount>; router: Router }> {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    principal: PRINCIPAL,
    capabilities,
    pages: [{ pageCode: 'workspace', path: '/workspace' }, { pageCode: 'employee-detail', path: '/hr/employees/:id' }],
    csrfToken: 'test-csrf',
    sessionExpiresAt: null,
    mfaEnrollmentRequired: false,
    canonicalMenusPresent: false,
    serverMenus: [],
    accessiblePages: [],
  })

  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{
      path: '/',
      component: AppShell,
      children: [
        { path: 'workspace', name: 'workspace', component: WorkspacePage, meta: { title: '管理工作台', pageCode: 'workspace' } },
        { path: 'reports', name: 'reports', component: RoutePage, meta: { title: '报表目录', pageCode: 'reports' } },
        { path: 'payroll', name: 'payroll', component: RoutePage, meta: { title: '薪资概览', pageCode: 'payroll' } },
        { path: 'performance', name: 'performance', component: RoutePage, meta: { title: '绩效周期', pageCode: 'performance' } },
        { path: 'hr/employees', name: 'hr-employees', component: RoutePage, meta: { title: '员工列表', pageCode: 'hr-employees', menu: { group: '员工档案', label: '员工列表', order: 16, icon: 'User' } } },
        { path: 'hr/employees/:id', name: 'employee-detail', component: DetailPage, props: true, meta: { title: '员工档案详情', pageCode: 'employee-detail', detailOf: 'hr-employees' } },
      ],
    }],
  })
  await router.push(path)
  await router.isReady()

  const wrapper = mount(ShellHost, {
    global: { plugins: [pinia, router], stubs: elementStubs },
  })
  await flushPromises()
  return { wrapper, router }
}

beforeEach(() => {
  counterApi.get.mockReset().mockImplementation(async (path: string) => {
    if (path === '/v1/tasks/my') return { items: [], total: 0, page: 1, page_size: 0 }
    if (path === '/v1/engagement/notices') return { items: [], total: 17, page: 1, page_size: 1 }
    throw new Error(`Unexpected shell request: ${path}`)
  })
  counterApi.dashboard.mockReset().mockResolvedValue({ metrics: [] })
  loads.workspace = 0
  loads.detail = 0
  loads.mountedIds = []
})

describe('shell keepalive route cache', () => {
  it('updates one identity with the latest complete query and hash without duplicating tabs', async () => {
    const { wrapper, router } = await mountShell('/hr/employees/1?as_of=2026-01-01&tab=contracts')
    await router.push('/hr/employees/1?as_of=2026-02-03&tab=employment#history')
    await flushPromises()
    await flushPromises()
    const tabs = useTabsStore()
    expect(tabs.tabs).toHaveLength(1)
    expect(tabs.tabs[0]?.path).toBe('/hr/employees/1?as_of=2026-02-03&tab=employment#history')
    wrapper.unmount()
  })

  it('activates a saved full path through the router guard', async () => {
    const { wrapper, router } = await mountShell('/workspace')
    const saved = '/hr/employees/1?as_of=2026-02-03&tab=contracts'
    await router.push(saved)
    await flushPromises()
    await router.push('/workspace')
    await flushPromises()
    const guards = vi.fn(() => true)
    router.beforeEach(guards)
    const key = useTabsStore().tabs.find((tab) => tab.routeName === 'employee-detail')!.key
    wrapper.findComponent(NavigationTabs).vm.$emit('activate', key)
    await flushPromises()
    expect(guards).toHaveBeenCalled()
    expect(router.currentRoute.value.fullPath).toBe(saved)
    expect(loads.detail).toBe(1)
    wrapper.unmount()
  })

  it('restores a neighboring full path when the active tab closes', async () => {
    const { wrapper, router } = await mountShell('/workspace?tab=summary')
    await router.push('/hr/employees/1?as_of=2026-02-03')
    await flushPromises()
    await router.push('/hr/employees/2?as_of=2026-03-04')
    await flushPromises()
    wrapper.findComponent(NavigationTabs).vm.$emit('close', useTabsStore().activeKey)
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/hr/employees/1?as_of=2026-02-03')
    wrapper.unmount()
  })

  it('does not bypass a guard that refuses saved-path activation', async () => {
    const { wrapper, router } = await mountShell('/workspace')
    await router.push('/hr/employees/1?as_of=2026-02-03')
    await flushPromises()
    await router.push('/workspace')
    await flushPromises()
    router.beforeEach((to) => to.name !== 'employee-detail')
    const key = useTabsStore().tabs.find((tab) => tab.routeName === 'employee-detail')!.key
    wrapper.findComponent(NavigationTabs).vm.$emit('activate', key)
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/workspace')
    expect(useTabsStore().activeKey).toBe('workspace')
    wrapper.unmount()
  })

  it('loads counters once without reloading on query changes or tab navigation', async () => {
    const { wrapper, router } = await mountShell('/workspace', ['workflow.case.read', 'engagement.notice.read'])
    expect(counterApi.get.mock.calls.map(([path]) => path)).toEqual(['/v1/tasks/my', '/v1/engagement/notices'])
    expect(counterApi.dashboard).not.toHaveBeenCalled()
    await router.push('/workspace?tab=summary')
    await flushPromises()
    await router.push('/hr/employees/1')
    await flushPromises()
    await router.push('/workspace')
    await flushPromises()
    expect(counterApi.get).toHaveBeenCalledTimes(2)
    expect(counterApi.dashboard).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('keeps the previous page instance when switching between tabs', async () => {
    const { wrapper, router } = await mountShell('/workspace')
    expect(loads.workspace).toBe(1)

    await router.push('/hr/employees/1')
    await flushPromises()
    await router.push('/workspace')
    await flushPromises()

    expect(loads.workspace).toBe(1)
    expect(wrapper.find('[data-testid="workspace-page"]').exists()).toBe(true)
  })

  it('does not remount for query-only changes', async () => {
    const { router } = await mountShell('/workspace')
    expect(loads.workspace).toBe(1)

    await router.push('/workspace?tab=summary')
    await flushPromises()

    expect(loads.workspace).toBe(1)
  })

  it('does not reuse one detail instance across different ids', async () => {
    const { router } = await mountShell('/hr/employees/1')
    await router.push('/hr/employees/2')
    await flushPromises()

    expect(loads.mountedIds).toEqual(['1', '2'])
  })

  it('keeps a visible page root after four consecutive route changes', async () => {
    const { wrapper, router } = await mountShell('/workspace')

    for (const path of ['/reports', '/payroll', '/performance', '/reports']) {
      await router.push(path)
      await flushPromises()
      await nextTick()
      expect(wrapper.find('#main-content').text(), path).not.toBe('')
      expect(wrapper.find('[data-testid="route-page"]').exists(), path).toBe(true)
    }
  })
})
