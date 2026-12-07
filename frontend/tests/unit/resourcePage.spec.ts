import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ElementPlus from 'element-plus'
import ResourcePage from '@/components/ResourcePage.vue'
import DataTable from '@/components/DataTable.vue'
import type { PageSpec } from '@/router/registry'
import { ApiError } from '@/api/errors'

const resourceGet = vi.fn()

vi.mock('@/api/resourceClient', () => ({
  resourceGet: (...args: unknown[]) => resourceGet(...args),
}))

const page: PageSpec = {
  path: '/hr/departments/list',
  name: 'hr-departments-list',
  componentKey: 'hr/departments/list',
  capability: 'org.unit.read',
  kind: 'workspace',
  menu: { group: '部门管理', label: '部门列表', order: 28, icon: 'Menu' },
  layer: 'business',
  wave: 'Wave 2',
  requiredApis: ['GET /v1/departments'],
  actions: [],
  states: ['loading', 'empty', 'error', 'forbidden', 'partial'],
  e2e: ['28-hr-departments-list'],
  negativeTests: ['unauthenticated', 'no_capability', 'cross_anchor', 'field_or_export'],
}

async function mountPage(spec: PageSpec = page) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/hr/departments/list', name: 'page', component: { template: '<div />' } },
      { path: '/login', name: 'login', component: { template: '<div />' } },
      { path: '/forbidden', name: 'forbidden', component: { template: '<div />' } },
    ],
  })
  await router.push('/hr/departments/list')
  await router.isReady()

  return mount(ResourcePage, {
    props: { page: spec },
    global: { plugins: [pinia, router, ElementPlus] },
  })
}

describe('ResourcePage', () => {
  beforeEach(() => {
    resourceGet.mockReset()
  })

  it('calls the first GET operation declared in the registry and renders a readable table', async () => {
    resourceGet.mockResolvedValue({
      items: [{ id: 1, code: 'DEP-001', name: 'Synthetic Department', headcount: 3 }],
      page: 1,
      page_size: 20,
      total: 1,
    })

    const wrapper = await mountPage()
    await flushPromises()

    expect(resourceGet).toHaveBeenCalledWith('/v1/departments', expect.any(Object))
    expect(wrapper.text()).toContain('部门列表')
    expect(wrapper.get('h1').classes()).toContain('visually-hidden')
    expect(wrapper.text()).toContain('DEP-001')
    expect(wrapper.text()).toContain('Synthetic Department')
    expect(wrapper.text()).toContain('共 1 条记录')
    expect(wrapper.find('table').exists()).toBe(true)
    expect(wrapper.findComponent(DataTable).exists()).toBe(true)
    expect(wrapper.findComponent(DataTable).props('total')).toBe(1)
  })

  it('uses the first declared GET operation when the registry also declares writes and later reads', async () => {
    resourceGet.mockResolvedValue({ items: [], total: 0 })

    const wrapper = await mountPage({
      ...page,
      requiredApis: ['POST /v1/departments', 'GET /v1/org-units/tree', 'GET /v1/departments'],
    })
    await flushPromises()

    expect(resourceGet).toHaveBeenCalledWith('/v1/org-units/tree', expect.any(Object))
    expect(wrapper.text()).toContain('当前没有数据')
  })

  it('keeps the canonical GET fallback empty when a page declares no read operation', async () => {
    const wrapper = await mountPage({ ...page, requiredApis: ['POST /v1/departments'] })
    await flushPromises()

    expect(resourceGet).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('此页面暂无可展示的列表接口')
    expect(wrapper.findComponent(DataTable).exists()).toBe(false)
  })

  it('pages through the canonical projection without slicing rows client-side', async () => {
    resourceGet.mockResolvedValueOnce({
      items: [{ id: 1, code: 'DEP-001', name: '第一页部门' }],
      page: 1,
      page_size: 20,
      total: 42,
    })

    const wrapper = await mountPage()
    await flushPromises()

    const table = wrapper.findComponent(DataTable)
    expect(table.props('total')).toBe(42)
    expect(table.props('page')).toBe(1)

    resourceGet.mockResolvedValueOnce({
      items: [{ id: 21, code: 'DEP-021', name: '第二页部门' }],
      page: 2,
      page_size: 20,
      total: 42,
    })
    table.vm.$emit('update:page', 2)
    await flushPromises()

    expect(resourceGet).toHaveBeenLastCalledWith(
      '/v1/departments',
      expect.objectContaining({ page: 2, page_size: 20 }),
    )
    expect(wrapper.text()).toContain('第二页部门')
    expect(wrapper.text()).not.toContain('第一页部门')
  })

  it('renders server partial projections with the returned rows', async () => {
    resourceGet.mockResolvedValue({
      items: [{ id: 1, code: 'DEP-001', name: 'Synthetic Department' }],
      page: 1,
      page_size: 20,
      total: 1,
      partial: true,
      partial_reason: '部门投影仍在物化',
    })

    const wrapper = await mountPage()
    await flushPromises()

    expect(wrapper.get('[data-testid="resource-page-partial"]').text()).toContain('部门投影仍在物化')
    expect(wrapper.findComponent(DataTable).exists()).toBe(true)
    expect(wrapper.text()).toContain('DEP-001')
  })

  it('renders a forbidden state with the request id and no projection rows', async () => {
    resourceGet.mockRejectedValue(
      new ApiError('FORBIDDEN', 'forbidden', { status: 403, requestId: 'req-403-page' }),
    )

    const wrapper = await mountPage()
    await flushPromises()

    expect(wrapper.find('[data-testid="resource-page-forbidden"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('没有访问此页面的权限')
    expect(wrapper.text()).toContain('req-403-page')
    expect(wrapper.findComponent(DataTable).exists()).toBe(false)
  })

  it('renders projected display and masked values without stringifying objects', async () => {
    resourceGet.mockResolvedValue({
      items: [{
        id: 1,
        code: 'DEP-001',
        parent: { name: 'Synthetic Parent' },
        owner: { display: null, masked: true, profile: 'P2_SENSITIVE' },
      }],
      page: 1,
      page_size: 20,
      total: 1,
    })

    const wrapper = await mountPage()
    await flushPromises()

    const table = wrapper.findComponent(DataTable)
    expect(table.text()).toContain('Synthetic Parent')
    expect(table.text()).toContain('已脱敏')
    expect(table.text()).not.toContain('[object Object]')
  })


  it('renders the loading state until the canonical GET resolves', async () => {
    let resolveRequest: ((value: unknown) => void) | undefined
    resourceGet.mockReturnValue(new Promise((resolve) => {
      resolveRequest = resolve
    }))

    const wrapper = await mountPage()
    await flushPromises()

    expect(wrapper.find('[role="status"]').exists()).toBe(true)
    expect(wrapper.findComponent(DataTable).exists()).toBe(false)

    resolveRequest?.({ items: [], page: 1, page_size: 20, total: 0 })
    await flushPromises()

    expect(wrapper.text()).toContain('当前没有数据')
    expect(wrapper.findComponent(DataTable).exists()).toBe(false)
  })

  it('shows an explicit empty state when the API returns an empty page', async () => {
    resourceGet.mockResolvedValue({ items: [], page: 1, page_size: 20, total: 0 })

    const wrapper = await mountPage()
    await flushPromises()

    expect(wrapper.text()).toContain('当前没有数据')
    expect(wrapper.find('table').exists()).toBe(false)
  })

  it('renders the dedicated no-active-employment state for a 409 business conflict', async () => {
    resourceGet.mockRejectedValue(
      new ApiError('NO_ACTIVE_EMPLOYMENT', 'No active employment', {
        status: 409,
        requestId: 'req-empty-self',
      }),
    )

    const wrapper = await mountPage()
    await flushPromises()

    expect(wrapper.find('[data-testid="no-active-employment"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('当前账号未绑定员工')
    expect(wrapper.text()).toContain('req-empty-self')
  })

  it('keeps the request id on a 5xx page error', async () => {
    resourceGet.mockRejectedValue(new ApiError('INTERNAL', 'boom', { status: 500, requestId: 'req-500-page' }))

    const wrapper = await mountPage()
    await flushPromises()

    expect(wrapper.text()).toContain('暂时无法加载')
    expect(wrapper.text()).toContain('req-500-page')
    expect(wrapper.text()).not.toContain('当前账号未绑定员工')
  })
})
