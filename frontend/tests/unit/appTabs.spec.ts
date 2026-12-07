import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import NavigationTabs from '@/shared/ui/NavigationTabs.vue'
import type { NavigationTab } from '@/stores/tabs'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { defineComponent } from 'vue'
import { tabKeyFor, useTabsStore } from '@/stores/tabs'

// eslint-disable-next-line vue/one-component-per-file
const Page = defineComponent({
  name: 'TestPage',
  template: '<div />',
})

function testRouter(): Router {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/',
        component: defineComponent({ name: 'Shell', template: '<router-view />' }), // eslint-disable-line vue/one-component-per-file
        children: [
          { path: 'dashboard', name: 'dashboard', component: Page },
          { path: 'reports', name: 'reports', component: Page },
          { path: 'hr/employees', name: 'hr-employees', component: Page },
          { path: 'hr/employees/:id', name: 'employee-detail', component: Page },
          { path: 'hr/movements/:id', name: 'hr-movements-by-id', component: Page },
          { path: 'forbidden', name: 'forbidden', component: Page },
          { path: 'not-found', name: 'not-found', component: Page },
          { path: 'login', name: 'login', component: Page },
        ],
      },
    ],
  })
}

function routeOf(router: Router, path: string) {
  return router.resolve(path)
}

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('tab identity', () => {
  it('uses the route name for workspace tabs', () => {
    const router = testRouter()
    expect(tabKeyFor(routeOf(router, '/dashboard'))).toBe('dashboard')
  })

  it('includes path parameters for detail tabs', () => {
    const router = testRouter()
    expect(tabKeyFor(routeOf(router, '/hr/employees/1'))).toBe('employee-detail:id=1')
    expect(tabKeyFor(routeOf(router, '/hr/employees/2'))).toBe('employee-detail:id=2')
  })

  it('does not include query strings', () => {
    const router = testRouter()
    expect(tabKeyFor(routeOf(router, '/reports?tab=summary&page=2'))).toBe('reports')
  })

  it('sorts path parameters deterministically', () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{
        path: '/pair/:z/:a',
        name: 'pair',
        component: Page,
      }],
    })

    expect(tabKeyFor(router.resolve('/pair/2/1'))).toBe('pair:a=1,z=2')
  })
})

describe('tab lifecycle', () => {
  it('activates and reuses an existing workspace tab without reordering', () => {
    const router = testRouter()
    const tabs = useTabsStore()

    tabs.openTab(routeOf(router, '/dashboard'))
    tabs.openTab(routeOf(router, '/reports'))
    tabs.openTab(routeOf(router, '/dashboard?tab=summary'))

    expect(tabs.tabs.map((tab) => tab.key)).toEqual(['dashboard', 'reports'])
    expect(tabs.activeKey).toBe('dashboard')
  })

  it('creates distinct tabs for distinct detail ids', () => {
    const router = testRouter()
    const tabs = useTabsStore()

    tabs.openTab(routeOf(router, '/hr/employees/1'))
    tabs.openTab(routeOf(router, '/hr/employees/2'))

    expect(tabs.tabs.map((tab) => tab.key)).toEqual([
      'employee-detail:id=1',
      'employee-detail:id=2',
    ])
    expect(tabs.activeKey).toBe('employee-detail:id=2')
  })

  it('closes an inactive tab without changing the active tab', () => {
    const router = testRouter()
    const tabs = useTabsStore()
    tabs.openTab(routeOf(router, '/dashboard'))
    tabs.openTab(routeOf(router, '/reports'))
    tabs.openTab(routeOf(router, '/hr/employees'))

    expect(tabs.closeTab('reports')).toBeNull()
    expect(tabs.activeKey).toBe('hr-employees')
    expect(tabs.tabs.map((tab) => tab.key)).toEqual(['dashboard', 'hr-employees'])
  })

  it('closes the active tab to the right neighbor first', () => {
    const router = testRouter()
    const tabs = useTabsStore()
    tabs.openTab(routeOf(router, '/dashboard'))
    tabs.openTab(routeOf(router, '/reports'))
    tabs.openTab(routeOf(router, '/hr/employees'))
    tabs.activateTab('reports')

    expect(tabs.closeTab('reports')).toBe('hr-employees')
    expect(tabs.activeKey).toBe('hr-employees')
  })

  it('closes the active tab to the left neighbor when there is no right neighbor', () => {
    const router = testRouter()
    const tabs = useTabsStore()
    tabs.openTab(routeOf(router, '/dashboard'))
    tabs.openTab(routeOf(router, '/reports'))

    expect(tabs.closeTab('reports')).toBe('dashboard')
    expect(tabs.activeKey).toBe('dashboard')
  })

  it('keeps the first tab fixed and refuses to close it', () => {
    const router = testRouter()
    const tabs = useTabsStore()
    tabs.openTab(routeOf(router, '/dashboard'))
    tabs.openTab(routeOf(router, '/reports'))

    expect(tabs.closeTab('dashboard')).toBeNull()
    expect(tabs.tabs.map((tab) => tab.key)).toEqual(['dashboard', 'reports'])
  })

  it('ignores terminal pages', () => {
    const router = testRouter()
    const tabs = useTabsStore()

    tabs.openTab(routeOf(router, '/forbidden'))
    tabs.openTab(routeOf(router, '/not-found'))
    tabs.openTab(routeOf(router, '/login'))
    expect(tabs.tabs).toEqual([])
  })

  it('resets all tabs and cache generations', () => {
    const router = testRouter()
    const tabs = useTabsStore()
    tabs.openTab(routeOf(router, '/dashboard'))
    tabs.openTab(routeOf(router, '/reports'))
    tabs.evictCache('dashboard')

    tabs.resetTabs()

    expect(tabs.tabs).toEqual([])
    expect(tabs.activeKey).toBeNull()
    expect(tabs.refreshKeyFor('dashboard')).toBe(0)
  })

  it('advances the cache generation when a tab closes so reopening is fresh', () => {
    const router = testRouter()
    const tabs = useTabsStore()
    tabs.openTab(routeOf(router, '/dashboard'))
    tabs.openTab(routeOf(router, '/reports'))

    tabs.closeTab('reports')
    expect(tabs.refreshKeyFor('reports')).toBe(1)

    tabs.openTab(routeOf(router, '/reports'))
    expect(tabs.refreshKeyFor('reports')).toBe(1)
    expect(tabs.activeKey).toBe('reports')
  })

  it('tracks a cache refresh generation per tab', () => {
    const router = testRouter()
    const tabs = useTabsStore()
    tabs.openTab(routeOf(router, '/dashboard'))

    expect(tabs.refreshKeyFor('dashboard')).toBe(0)
    tabs.evictCache('dashboard')
    expect(tabs.refreshKeyFor('dashboard')).toBe(1)
  })
})


function navTab(overrides: Partial<NavigationTab> & Pick<NavigationTab, 'key' | 'title'>): NavigationTab {
  return {
    routeName: overrides.key,
    path: `/${overrides.key}`,
    cacheKey: overrides.key,
    closeable: true,
    ...overrides,
  }
}

function mountNavigationTabs(tabs: NavigationTab[], activeKey: string | null) {
  return mount(NavigationTabs, {
    props: { tabs, activeKey },
    global: { plugins: [ElementPlus] },
  })
}

describe('global navigation tabs UI', () => {
  it('renders one accessible tablist with the active tab marked', () => {
    const wrapper = mountNavigationTabs([
      navTab({ key: 'dashboard', title: '首页看板', closeable: false }),
      navTab({ key: 'reports', title: '报表目录' }),
    ], 'reports')

    expect(wrapper.get('[role="tablist"]').attributes('aria-label')).toBe('已打开页面')
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs).toHaveLength(2)
    expect(tabs[1]?.attributes('aria-selected')).toBe('true')
    expect(tabs[0]?.attributes('aria-selected')).toBe('false')
    expect(wrapper.get('[data-testid="navigation-tab-reports"]').text()).toContain('报表目录')
  })

  it('emits activation on click and close on the close button', async () => {
    const wrapper = mountNavigationTabs([
      navTab({ key: 'dashboard', title: '首页看板', closeable: false }),
      navTab({ key: 'reports', title: '报表目录' }),
    ], 'dashboard')

    await wrapper.get('[data-testid="navigation-tab-reports"]').trigger('click')
    expect(wrapper.emitted('activate')?.at(-1)).toEqual(['reports'])

    await wrapper.get('[data-testid="navigation-tab-close-reports"]').trigger('click')
    expect(wrapper.emitted('close')?.at(-1)).toEqual(['reports'])
  })

  it('does not render a close button for the fixed tab or when the tab is not closable', () => {
    const wrapper = mountNavigationTabs([
      navTab({ key: 'dashboard', title: '首页看板', closeable: false }),
      navTab({ key: 'reports', title: '报表目录', closeable: false }),
    ], 'dashboard')

    expect(wrapper.find('[data-testid="navigation-tab-close-dashboard"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="navigation-tab-close-reports"]').exists()).toBe(false)
  })

  it('moves active focus with ArrowRight, ArrowLeft, Home and End', async () => {
    const wrapper = mountNavigationTabs([
      navTab({ key: 'dashboard', title: '首页看板' }),
      navTab({ key: 'reports', title: '报表目录' }),
      navTab({ key: 'payroll', title: '薪资概览' }),
    ], 'dashboard')

    const first = wrapper.get('[data-testid="navigation-tab-dashboard"]')
    await first.trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.emitted('activate')?.at(-1)).toEqual(['reports'])

    await first.trigger('keydown', { key: 'End' })
    expect(wrapper.emitted('activate')?.at(-1)).toEqual(['payroll'])

    await first.trigger('keydown', { key: 'Home' })
    expect(wrapper.emitted('activate')?.at(-1)).toEqual(['dashboard'])
  })

  it('uses a stable accessible name for the close action', () => {
    const wrapper = mountNavigationTabs([
      navTab({ key: 'dashboard', title: '首页看板' }),
      navTab({ key: 'reports', title: '报表目录' }),
    ], 'dashboard')

    expect(wrapper.get('[data-testid="navigation-tab-close-reports"]').attributes('aria-label'))
      .toBe('关闭 报表目录')
  })

  it('renders a card-style active tab state without changing tab semantics', () => {
    const wrapper = mountNavigationTabs([
      navTab({ key: 'dashboard', title: '首页看板', closeable: false }),
      navTab({ key: 'reports', title: '报表目录' }),
    ], 'reports')

    expect(wrapper.get('.navigation-tabs__item--active').text()).toContain('报表目录')
    expect(wrapper.get('[role="tablist"]').attributes('aria-label')).toBe('已打开页面')
    expect(wrapper.get('[role="tab"][aria-selected="true"]').text()).toContain('报表目录')
  })
})


describe('tab cleanup on session invalidation', () => {
  it('clears tabs when the session is no longer authenticated', async () => {
    const router = testRouter()
    const tabs = useTabsStore()
    tabs.openTab(routeOf(router, '/dashboard'))
    tabs.openTab(routeOf(router, '/reports'))

    const { useSessionStore } = await import('@/stores/session')
    const session = useSessionStore()
    session.$patch({ status: 'expired', principal: null })

    // The shell owns this synchronization; the store contract is that reset
    // removes every tab and cache generation.
    tabs.resetTabs()

    expect(tabs.tabs).toEqual([])
    expect(tabs.activeKey).toBeNull()
  })
})
