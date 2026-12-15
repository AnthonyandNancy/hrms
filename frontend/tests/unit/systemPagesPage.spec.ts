import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ElementPlus from 'element-plus'
import DataTable from '@/components/DataTable.vue'
import { ApiError } from '@/api/errors'
import SystemPagesPage from '@/modules/platform/pages/SystemPagesPage.vue'
import PagePermissionDrawer from '@/modules/platform/components/PagePermissionDrawer.vue'
import PageEditDrawer from '@/modules/platform/components/PageEditDrawer.vue'
import { useSessionStore } from '@/stores/session'
import { PAGE_REGISTRY } from '@/router/registry'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourcePost: resource.post,
  resourcePatch: resource.patch,
  resourcePut: resource.put,
  resourceDelete: resource.delete,
}))

const pageRows = [
  {
    id: 7,
    page_code: 'hr-employees',
    type: 'PAGE',
    parent_id: 2,
    parent_code: 'dir-people',
    route_key: 'hr-employees',
    path: '/hr/employees',
    component_key: 'hr/employees/index',
    name_zh: '员工档案',
    label: '员工档案',
    icon_key: 'User',
    description: '合成员工档案页面。',
    sort_order: 16,
    menu_visible: true,
    state: 'ACTIVE',
    required_read_code: 'people.employee.read',
    version: 3,
    action_count: 2,
    catalog_version: 9,
    updated_at: '2026-12-01T01:00:00Z',
  },
  {
    id: 2,
    page_code: 'dir-people',
    type: 'DIRECTORY',
    parent_id: null,
    parent_code: null,
    route_key: null,
    path: '/dir-people',
    component_key: null,
    name_zh: '员工目录',
    label: '员工目录',
    icon_key: 'User',
    description: null,
    sort_order: 10,
    menu_visible: true,
    state: 'ACTIVE',
    required_read_code: null,
    version: 2,
    action_count: 0,
    catalog_version: 9,
    updated_at: '2026-12-01T00:00:00Z',
  },
]

const registeredResources = {
  registry_digest: 'd'.repeat(64),
  catalog_version: 9,
  total: 2,
  publishable_page_codes: ['hr-employees'],
  items: [
    {
      page_code: 'hr-employees',
      route_key: 'hr-employees',
      path: '/hr/employees',
      component_key: 'hr/employees/index',
      kind: 'workspace',
      type: 'PAGE',
      required_read_code: 'people.employee.read',
      required_read_anchor_types: ['COMPANY'],
      required_read_field_profile_max: 'P2_SENSITIVE',
      actions: [
        {
          action_key: 'people.employee.create',
          capability_code: 'people.employee.manage',
          api: 'POST /v1/employments',
          label: '新增员工',
          anchor_types: ['COMPANY'],
          field_profile_max: 'P2_SENSITIVE',
        },
      ],
      apis: ['POST /v1/employments'],
      publication_state: 'ACTIVE',
      active: true,
      publishable: true,
      version: 3,
      compatibility: { actor_mode: 'management', subject_mode: 'managed_subject' },
    },
    {
      page_code: 'hr-departments',
      route_key: 'hr-departments',
      path: '/hr/departments',
      name_zh: '部门管理',
      component_key: 'hr/departments/index',
      kind: 'workspace',
      type: 'PAGE',
      required_read_code: 'org.unit.read',
      required_read_anchor_types: ['COMPANY'],
      required_read_field_profile_max: 'P2_SENSITIVE',
      actions: [],
      apis: [],
      publication_state: 'UNPUBLISHED',
      active: false,
      publishable: false,
      version: null,
      compatibility: { actor_mode: 'management', subject_mode: 'managed_subject' },
    },
    {
      page_code: 'hr-active-page',
      route_key: 'hr-active-page',
      path: '/hr/active-page',
      component_key: 'hr/active-page/index',
      kind: 'workspace',
      type: 'PAGE',
      required_read_code: 'people.employee.read',
      required_read_anchor_types: ['COMPANY'],
      required_read_field_profile_max: 'P2_SENSITIVE',
      actions: [],
      apis: [],
      publication_state: 'ACTIVE',
      active: true,
      publishable: true,
      version: 3,
      compatibility: { actor_mode: 'management', subject_mode: 'managed_subject' },
    },
    {
      page_code: 'hr-existing-draft',
      route_key: 'hr-existing-draft',
      path: '/hr/existing-draft',
      component_key: 'hr/existing-draft/index',
      kind: 'workspace',
      type: 'PAGE',
      required_read_code: 'people.employee.read',
      required_read_anchor_types: ['COMPANY'],
      required_read_field_profile_max: 'P2_SENSITIVE',
      actions: [],
      apis: [],
      publication_state: 'UNPUBLISHED',
      active: false,
      publishable: false,
      version: 1,
      compatibility: { actor_mode: 'management', subject_mode: 'managed_subject' },
    },
    {
      page_code: 'hr-unknown-state',
      route_key: 'hr-unknown-state',
      path: '/hr/unknown-state',
      component_key: 'hr/unknown-state/index',
      kind: 'workspace',
      type: 'PAGE',
      required_read_code: 'people.employee.read',
      required_read_anchor_types: ['COMPANY'],
      required_read_field_profile_max: 'P2_SENSITIVE',
      actions: [],
      apis: [],
      active: false,
      publishable: false,
      version: null,
      compatibility: { actor_mode: 'management', subject_mode: 'managed_subject' },
    },
  ],
}

const pagePermissionDetail = {
  page: {
    id: 7,
    page_code: 'hr-employees',
    name_zh: '员工档案',
    node_type: 'PAGE',
    route_key: 'hr-employees',
    path: '/hr/employees',
    component_key: 'hr/employees/index',
    required_read_code: 'people.employee.read',
    state: 'ACTIVE',
    protected: false,
    version: 3,
    catalog_version: 9,
    updated_by: 1,
    updated_at: '2026-12-01T01:00:00Z',
  },
  read_capability: {
    code: 'people.employee.read',
    name_zh: '读取员工',
    exists: true,
    state: 'ACTIVE',
    risk: 'medium',
    field_profile_max: 'P2_SENSITIVE',
    protected: false,
    implemented: true,
  },
  actions: [
    {
      action_key: 'people.employee.create',
      capability_code: 'people.employee.manage',
      label_zh: '新增员工',
      api: 'POST /v1/employments',
      sort_order: 10,
      state: 'ACTIVE',
      registry_ref: 'hr-employees@people.employee.create',
      version: 1,
      capability: {
        code: 'people.employee.manage',
        name_zh: '维护员工',
        exists: true,
        state: 'ACTIVE',
        risk: 'high',
      },
      shared_page_codes: ['employee-detail'],
      shared_page_count: 1,
    },
  ],
  available_actions: [
    {
      action_key: 'people.employee.create',
      capability_code: 'people.employee.manage',
      label: '新增员工',
      api: 'POST /v1/employments',
      selected: true,
      allowed: true,
      capability: { code: 'people.employee.manage', name_zh: '维护员工', exists: true, state: 'ACTIVE' },
    },
    {
      action_key: 'people.employee.archive',
      capability_code: 'people.employee.archive',
      label: '归档员工',
      api: 'DELETE /v1/employees/{employment_id}',
      selected: false,
      allowed: true,
      capability: { code: 'people.employee.archive', name_zh: '归档员工', exists: true, state: 'ACTIVE' },
    },
  ],
  impact: {
    role_count: 2,
    role_codes: ['HR_ADMIN', 'AUDITOR'],
    user_count: 3,
    user_ids: [11, 12, 13],
    shared_page_count: 1,
    shared_page_codes: ['employee-detail'],
    shared_capabilities: [
      {
        capability_code: 'people.employee.manage',
        page_codes: ['employee-detail'],
        service_owned: false,
        shared_page_count: 1,
      },
    ],
    dependency_count: 0,
    unregistered_action_keys: [],
    role_pages_retained: true,
  },
  shared_page_count: 1,
  shared_capabilities: [
    {
      capability_code: 'people.employee.manage',
      page_codes: ['employee-detail'],
      service_owned: false,
      shared_page_count: 1,
    },
  ],
  catalog_version: 9,
  version: 3,
}

const syncPreview = {
  dry_run: true,
  catalog_version: 9,
  diff: {
    pages: { added: ['hr-departments'], changed: [], retired: [] },
    directories: {
      added: ['dir-recruitment'],
      changed: ['dir-people'],
      retired: [],
      reparented_pages: ['hr-positions'],
      published: 17,
    },
    actions: { added: ['hr-departments@org.unit.read'], changed: [], retired: [] },
    capabilities: { added: ['org.unit.read'], changed: ['people.employee.read'], retired: [] },
    page_actions: {
      added: ['hr-departments@org.unit.read'],
      changed: ['hr-employees@people.employee.create'],
      retired: ['hr-movements@people.employee.transfer'],
    },
    node_counts: { pages: 38, directories: 17, published_nodes: 55 },
    menu: {
      digest: 'a'.repeat(64),
      menu_page_count: 27,
      hidden_page_count: 11,
      directory_count: 17,
      page_nodes: [
        {
          page_code: 'employee-detail',
          menu_visible: false,
          directory_page_code: null,
        },
      ],
    },
    security_reduction: {
      role_grants: 2,
      authority_bindings: 1,
      role_codes: ['HR_ADMIN'],
      affected_user_ids: [11],
      replayed_user_ids: [],
      affected_users: 1,
      replayed_users: 0,
    },
  },
}

function pageActions(...keys: string[]): Record<string, string[]> {
  return { 'system-pages': keys }
}

function mountWith(
  capabilitiesGranted: string[],
  actionGrants: Record<string, string[]> = {},
  uiBusinessPermissions: Array<{ permission_key: string; page_code: string; operations: string[] }> = [],
) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    capabilities: capabilitiesGranted,
    pageActions: actionGrants,
    uiBusinessPermissions,
  })
  return mount(SystemPagesPage, {
    global: { plugins: [pinia, ElementPlus] },
    attachTo: document.body,
  })
}

function defaultGet(path: string, params?: Record<string, unknown>): Promise<unknown> {
  if (path === '/v1/system/pages') {
    return Promise.resolve({
      items: pageRows,
      page: 1,
      page_size: 20,
      total: pageRows.length,
      catalog_version: 9,
      tree: pageRows,
    })
  }
  if (path === '/v1/system/registered-resources') return Promise.resolve(registeredResources)
  if (path === '/v1/system/pages/hr-employees/permissions') return Promise.resolve(pagePermissionDetail)
  if (path === `/v1/system/pages/${String(params?.page ?? '')}`) return Promise.resolve(pageRows[0])
  return Promise.reject(new Error(`Unexpected path ${path}`))
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.patch.mockReset()
  resource.put.mockReset()
  resource.delete.mockReset()
  resource.get.mockImplementation(defaultGet)
  resource.post.mockResolvedValue({ page_code: 'hr-employees', catalog_version: 10 })
  resource.patch.mockResolvedValue({ page_code: 'hr-employees', catalog_version: 10 })
  resource.put.mockResolvedValue(pagePermissionDetail)
  resource.delete.mockResolvedValue({ page_code: 'hr-departments', deleted: true, catalog_version: 10 })
})

  it('renders retired UI operations with publication state and role usage so they can be reselected', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/system/pages/hr-employees/ui-permissions') return Promise.resolve({
        page_code: 'hr-employees',
        catalog_version: 9,
        permissions: [{ permission_key: 'people.employee', label: '员工档案', kind: 'RESOURCE', responsibility: '维护员工档案', operations: [
          { operation_key: 'read', label: '查看档案', publication_state: 'RETIRED', role_usage_count: 3 },
          { operation_key: 'create', label: '新增员工', publication_state: 'ACTIVE', role_usage_count: 0 },
        ] }],
      })
      return Promise.resolve({ page: {}, actions: [], available_actions: [], catalog_version: 9, version: 1 })
    })
    resource.put.mockResolvedValue({ page_code: 'hr-employees', catalog_version: 9, permissions: [] })
    const wrapper = mount(PagePermissionDrawer, {
      props: { modelValue: true, pageCode: 'hr-employees', pageName: '员工档案', canWrite: true },
      global: { plugins: [ElementPlus] },
      attachTo: document.body,
    })
    await flushPromises()
    const business = wrapper.get('[data-testid="page-ui-business-permissions"]')
    expect(business.text()).toContain('已退役');
    expect(business.text()).toContain('3 个角色正在使用');
    await wrapper.get('[data-testid="page-ui-operation-people.employee.read"]').trigger('click')
    await wrapper.get('[data-testid="page-ui-operation-people.employee.create"]').trigger('click');
    await wrapper.get('[data-testid="page-ui-permissions-save"]').trigger('click');
    await flushPromises();
    expect(resource.put).toHaveBeenCalledWith('/v1/system/pages/hr-employees/ui-permissions', expect.objectContaining({ operations: [{ permission_key: 'people.employee', operation_key: 'read' }] }), expect.objectContaining({ idempotencyKey: expect.any(String) }))
    wrapper.unmount()
  })

  it('renders page UI business permissions without technical values and saves exact operations', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/system/pages/hr-employees/ui-permissions') return Promise.resolve({
        page_code: 'hr-employees',
        catalog_version: 9,
        permissions: [{ permission_key: 'people.employee', label: '员工档案', kind: 'RESOURCE', responsibility: '维护员工档案', operations: [{ operation_key: 'read', label: '查看档案' }, { operation_key: 'create', label: '新增员工' }] }],
      })
      return Promise.resolve({ page: {}, actions: [], available_actions: [], catalog_version: 9, version: 1 })
    })
    resource.put.mockResolvedValue({ page_code: 'hr-employees', catalog_version: 9, permissions: [] })
    const wrapper = mount(PagePermissionDrawer, {
      props: { modelValue: true, pageCode: 'hr-employees', pageName: '员工档案', canWrite: true },
      global: { plugins: [ElementPlus] },
      attachTo: document.body,
    })
    await flushPromises()
    const business = wrapper.get('[data-testid="page-ui-business-permissions"]')
    expect(business.text()).toContain('员工档案')
    expect(business.text()).toContain('查看档案')
    expect(business.text()).not.toContain('people.employee.read')
    expect(business.text()).not.toContain('iam.permission')

    await wrapper.get('[data-testid="page-ui-operation-people.employee.create"]').trigger('click')
    await wrapper.get('[data-testid="page-ui-permissions-save"]').trigger('click')
    await flushPromises()
    expect(resource.put).toHaveBeenCalledWith('/v1/system/pages/hr-employees/ui-permissions', expect.objectContaining({ operations: [{ permission_key: 'people.employee', operation_key: 'read' }] }), expect.objectContaining({ idempotencyKey: expect.any(String) }))
    wrapper.unmount()
  })

describe('DB-published page management workspace', () => {
  it('selects a directory by its Chinese label and submits its exact page code', async () => {
    const wrapper = mountWith(['iam.page.read'])
    await flushPromises()
    resource.get.mockClear()

    const parent = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((component) => component.attributes('data-testid') === 'system-pages-filter-parent')!
    expect(parent.vm.$options.name).toBe('ElSelect')
    const options = parent.findAllComponents({ name: 'ElOption' })
    expect(options.map((option) => ({ label: option.props('label'), value: option.props('value') })))
      .toEqual([{ label: '员工目录', value: 'dir-people' }])
    await options[0]!.get('li').trigger('click')
    await flushPromises()
    expect(resource.get).not.toHaveBeenCalled()
    expect(parent.props('modelValue')).toBe('dir-people')

    await wrapper.get('[data-testid="system-pages-search-submit"]').trigger('click')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledExactlyOnceWith('/v1/system/pages', {
      parent: 'dir-people', page: 1, page_size: 20, sort: 'sort_order', direction: 'asc',
    })
    wrapper.unmount()
  })

  it('restores a filtered result under its same-version directory without granting actions on the locator', async () => {
    const [employee, directory] = pageRows
    resource.get.mockImplementation((path: string, params?: Record<string, unknown>) => {
      if (path !== '/v1/system/pages') return defaultGet(path, params)
      const filtered = params?.name === '员工档案'
      return Promise.resolve({
        items: filtered ? [employee] : [directory, employee],
        tree: filtered ? [employee] : [{ ...directory, children: [employee] }],
        total: filtered ? 1 : 2,
        page: 1,
        page_size: 20,
        catalog_version: 9,
      })
    })
    const wrapper = mountWith(['iam.page.read'], pageActions('system.pages.update'))
    await flushPromises()
    await wrapper.get('[data-testid="system-pages-filter-name"]').setValue('员工档案')
    await wrapper.get('[data-testid="system-pages-search-submit"]').trigger('click')
    await flushPromises()

    const table = wrapper.getComponent(DataTable)
    expect(table.props('total')).toBe(1)
    expect(table.props('rows')).toMatchObject([{ page_code: 'dir-people', locator: true, children: [{ page_code: 'hr-employees', locator: false }] }])
    expect(wrapper.find('[data-testid="page-edit-dir-people"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="page-edit-hr-employees"]').exists()).toBe(true)
  })
  it('selects same-named directories by code and clears the parent filter on reset', async () => {
    resource.get.mockImplementation((path: string, params?: Record<string, unknown>) => {
      if (path !== '/v1/system/pages') return defaultGet(path, params)
      const rows = [...pageRows, { ...pageRows[1], id: 3, page_code: 'dir-people-other' }]
      return Promise.resolve({ items: rows, tree: rows, total: rows.length, page: 1, page_size: 20, catalog_version: 9 })
    })
    const wrapper = mountWith(['iam.page.read'])
    await flushPromises()
    const select = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((component) => component.attributes('data-testid') === 'system-pages-filter-parent')!
    expect(select).toBeDefined()
    expect(select.vm.$options.name).toBe('ElSelect')
    const options = select.findAllComponents({ name: 'ElOption' })
    expect(options.map((option) => ({ label: option.props('label'), value: option.props('value') })))
      .toEqual([
        { label: '员工目录', value: 'dir-people' },
        { label: '员工目录', value: 'dir-people-other' },
      ])
    resource.get.mockClear()
    select.vm.$emit('update:modelValue', 'dir-people-other')
    await flushPromises()
    expect(resource.get).not.toHaveBeenCalled()
    await wrapper.get('[data-testid="system-pages-search-submit"]').trigger('click')
    await flushPromises()
    expect(resource.get).toHaveBeenLastCalledWith('/v1/system/pages', expect.objectContaining({ parent: 'dir-people-other' }))
    await wrapper.get('[data-testid="system-pages-search-reset"]').trigger('click')
    await flushPromises()
    expect(resource.get.mock.calls.at(-1)?.[1]).not.toHaveProperty('parent')
    expect(select.props('modelValue')).toBe('')
    wrapper.unmount()
  })

  it('loads the page list with server filters, pagination and server sort keys', async () => {
    const wrapper = mountWith(['iam.page.read'])
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith(
      '/v1/system/pages',
      expect.objectContaining({ page: 1, page_size: 20, sort: 'sort_order', direction: 'asc' }),
    )
    expect(wrapper.get('[data-testid="system-pages-table"]').text()).toContain('员工档案')
    expect(wrapper.get('[data-testid="system-pages-table"]').text()).toContain('目录')
    expect(wrapper.text()).not.toContain('POST /v1/system')
    expect(wrapper.text()).not.toContain('people.employee.read')

    await wrapper.get('[data-testid="system-pages-filter-name"]').setValue('员工')
    await wrapper.get('[data-testid="system-pages-technical-toggle"] input').setValue(true)
    await wrapper.get('[data-testid="system-pages-filter-module"]').setValue('people')
    ;(wrapper.getComponent('[data-testid="system-pages-filter-type"]') as VueWrapper).vm.$emit('update:modelValue', 'PAGE')
    ;(wrapper.getComponent('[data-testid="system-pages-filter-state"]') as VueWrapper).vm.$emit('update:modelValue', 'ACTIVE')
    ;(wrapper.getComponent('[data-testid="system-pages-filter-parent"]') as VueWrapper).vm.$emit('update:modelValue', 'dir-people')
    await wrapper.get('[data-testid="system-pages-search-submit"]').trigger('click')
    await flushPromises()

    expect(resource.get).toHaveBeenLastCalledWith(
      '/v1/system/pages',
      expect.objectContaining({
        name: '员工',
        module: 'people',
        type: 'PAGE',
        state: 'ACTIVE',
        parent: 'dir-people',
        page: 1,
        page_size: 20,
      }),
    )

    const table = wrapper.getComponent(DataTable)
    table.vm.$emit('sort-change', { prop: 'menu_visible', order: 'descending' })
    await flushPromises()
    expect(resource.get).toHaveBeenLastCalledWith(
      '/v1/system/pages',
      expect.objectContaining({ sort: 'menu_visible', direction: 'desc' }),
    )
    // A sort reload can replace the table child; re-query before pagination.
    wrapper.getComponent(DataTable).vm.$emit('update:page', 2)
    await flushPromises()
    expect(resource.get).toHaveBeenLastCalledWith('/v1/system/pages', expect.objectContaining({ page: 2, page_size: 20 }))
  })

  it('renders empty, error and forbidden states without inventing local data', async () => {
    resource.get.mockResolvedValueOnce({
      items: [],
      page: 1,
      page_size: 20,
      total: 0,
      catalog_version: 9,
      tree: [],
    })
    const empty = mountWith(['iam.page.read'])
    await flushPromises()
    expect(empty.get('[data-testid="system-pages-empty"]').text()).toContain('暂无页面')

    resource.get.mockRejectedValueOnce(new ApiError('INTERNAL', 'boom', { status: 500 }))
    const failed = mountWith(['iam.page.read'])
    await flushPromises()
    expect(failed.get('[data-testid="system-pages-error"]').text()).toContain('暂时无法')

    resource.get.mockReset()
    const forbidden = mountWith(['iam.user.read'])
    await flushPromises()
    expect(forbidden.get('[data-testid="system-pages-forbidden"]').text()).toContain('无权')
    expect(resource.get).not.toHaveBeenCalled()
  })

  it('creates a directory through the drawer with only presentation metadata', async () => {
    const wrapper = mountWith(['iam.page.read'], pageActions('system.pages.create'))
    await flushPromises()
    const refreshProjection = vi.spyOn(useSessionStore(), 'loadPermissions').mockResolvedValue(undefined)
    await wrapper.get('[data-testid="system-pages-create-directory"]').trigger('click')
    await flushPromises()

    await wrapper.get('[data-testid="page-edit-name"]').setValue('合成目录')
    ;(wrapper.getComponent('[data-testid="page-edit-sort"]') as VueWrapper).vm.$emit('update:modelValue', 30)
    await wrapper.get('[data-testid="page-edit-icon"]').setValue('Files')
    ;(wrapper.getComponent('[data-testid="page-edit-parent"]') as VueWrapper).vm.$emit('update:modelValue', 2)
    await wrapper.get('[data-testid="page-edit-save"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/system/pages',
      {
        type: 'DIRECTORY',
        name_zh: '合成目录',
        parent_id: 2,
        sort_order: 30,
        icon_key: 'Files',
        menu_visible: true,
        catalog_version: 9,
      },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(resource.post.mock.calls[0]?.[1]).not.toHaveProperty('component_key')
    expect(refreshProjection).toHaveBeenCalledTimes(1)
    const refreshOrder = refreshProjection.mock.invocationCallOrder[0]!
    const pageReloadOrder = resource.get.mock.invocationCallOrder[
      resource.get.mock.calls.findIndex((call) => call[0] === '/v1/system/pages')
    ]!
    const resourceReloadOrder = resource.get.mock.invocationCallOrder[
      resource.get.mock.calls.findIndex((call) => call[0] === '/v1/system/registered-resources')
    ]!
    expect(pageReloadOrder).toBeLessThan(refreshOrder)
    expect(resourceReloadOrder).toBeLessThan(refreshOrder)
  })

  it('creates a registered page by selecting a real resource and derives identity fields', async () => {
    const wrapper = mountWith(['iam.page.read'], pageActions('system.pages.create'))
    await flushPromises()
    const refreshProjection = vi.spyOn(useSessionStore(), 'loadPermissions').mockResolvedValue(undefined)
    await wrapper.get('[data-testid="system-pages-create-page"]').trigger('click')
    await flushPromises()

    ;(wrapper.getComponent('[data-testid="page-edit-resource"]') as VueWrapper).vm.$emit('update:modelValue', 'hr-departments')
    await flushPromises()
    expect(wrapper.get('[data-testid="page-edit-path"]').text()).toContain('/hr/departments')
    expect(wrapper.get('[data-testid="page-edit-component"]').text()).toContain('hr/departments/index')
    expect(wrapper.get('[data-testid="page-edit-read-code"]').text()).toContain('org.unit.read')

    await wrapper.get('[data-testid="page-edit-name"]').setValue('部门管理')
    await wrapper.get('[data-testid="page-edit-save"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/system/pages',
      expect.objectContaining({
        type: 'PAGE',
        page_code: 'hr-departments',
        route_key: 'hr-departments',
        component_key: 'hr/departments/index',
        required_read_code: 'org.unit.read',
        name_zh: '部门管理',
        catalog_version: 9,
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(refreshProjection).toHaveBeenCalledTimes(1)
  })

  it('edits page metadata from the drawer without resubmitting immutable identity', async () => {
    const wrapper = mountWith(['iam.page.read'], pageActions('system.pages.update'))
    await flushPromises()
    const refreshProjection = vi.spyOn(useSessionStore(), 'loadPermissions').mockResolvedValue(undefined)
    await wrapper.get('[data-testid="page-edit-hr-employees"]').trigger('click')
    await flushPromises()

    await wrapper.get('[data-testid="page-edit-name"]').setValue('员工名册')
    ;(wrapper.getComponent('[data-testid="page-edit-menu-visible"]') as VueWrapper).vm.$emit('update:modelValue', false)
    await wrapper.get('[data-testid="page-edit-save"]').trigger('click')
    await flushPromises()

    expect(resource.patch).toHaveBeenCalledWith(
      '/v1/system/pages/hr-employees',
      {
        expected_version: 3,
        catalog_version: 9,
        name_zh: '员工名册',
        menu_visible: false,
        parent_id: 2,
        sort_order: 16,
        icon_key: 'User',
        description: '合成员工档案页面。',
      },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(resource.patch.mock.calls[0]?.[1]).not.toHaveProperty('page_code')
    expect(resource.patch.mock.calls[0]?.[1]).not.toHaveProperty('required_read_code')
    expect(refreshProjection).toHaveBeenCalledTimes(1)
  })

  it('publishes, disables and deletes drafts through row actions', async () => {
    const draftPage = { ...pageRows[0], page_code: 'hr-draft-page', name_zh: '合成草稿页', state: 'DRAFT', catalog_version: 9 }
    const activePage = { ...pageRows[0], page_code: 'hr-active-page', name_zh: '合成活动页', state: 'ACTIVE', catalog_version: 9 }
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/system/pages') {
        return Promise.resolve({
          items: [draftPage, activePage],
          page: 1,
          page_size: 20,
          total: 2,
          catalog_version: 9,
          tree: [draftPage, activePage],
        })
      }
      if (path === '/v1/system/registered-resources') return Promise.resolve(registeredResources)
      return Promise.resolve(pagePermissionDetail)
    })
    const wrapper = mountWith(
      ['iam.page.read'],
      pageActions('system.pages.publish', 'system.pages.disable', 'system.pages.delete'),
    )
    await flushPromises()
    const refreshProjection = vi.spyOn(useSessionStore(), 'loadPermissions').mockResolvedValue(undefined)

    await wrapper.get('[data-testid="page-publish-hr-draft-page"]').trigger('click')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledWith(
      '/v1/system/pages/hr-draft-page/publish',
      { expected_version: 3, catalog_version: 9 },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )

    await wrapper.get('[data-testid="page-disable-hr-active-page"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="page-disable-confirm"]').trigger('click')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledWith(
      '/v1/system/pages/hr-active-page/disable',
      { expected_version: 3, catalog_version: 9, reason: '页面管理停用' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )

    expect(wrapper.find('[data-testid="page-delete-hr-active-page"]').exists()).toBe(false)
    expect(resource.delete).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="page-delete-hr-draft-page"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="page-delete-confirm"]').trigger('click')
    await flushPromises()
    expect(resource.delete).toHaveBeenCalledWith(
      '/v1/system/pages/hr-draft-page',
      expect.objectContaining({
        body: { expected_version: 3, catalog_version: 9 },
        idempotencyKey: expect.any(String),
      }),
    )
    expect(refreshProjection).toHaveBeenCalledTimes(3)
  })

  it('previews and applies resource synchronization only with the sync capability', async () => {
    resource.post.mockResolvedValueOnce(syncPreview)
    const readOnly = mountWith(['iam.page.read'])
    await flushPromises()
    expect(readOnly.find('[data-testid="system-pages-sync"]').exists()).toBe(false)

    const wrapper = mountWith(['iam.page.read'], pageActions('system.pages.sync'))
    await flushPromises()
    const refreshProjection = vi.spyOn(useSessionStore(), 'loadPermissions').mockResolvedValue(undefined)
    await wrapper.get('[data-testid="system-pages-sync"]').trigger('click')
    await flushPromises()

    const previewText = wrapper.text()
    for (const label of ['页面', '目录', '动作', '能力', '页面动作', '目录节点数量', '菜单变化', '安全降级影响']) {
      expect(previewText).toContain(label)
    }
    for (const value of [
      'hr-departments',
      'dir-recruitment',
      'hr-departments@org.unit.read',
      'org.unit.read',
      'hr-employees@people.employee.create',
      'published_nodes：55',
      'menu_visible：否',
      'role_grants：2',
      'HR_ADMIN',
    ]) {
      expect(previewText).toContain(value)
    }
    expect(previewText).not.toContain('[object Object]')
    expect(refreshProjection).not.toHaveBeenCalled()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/system/pages/sync',
      { reason: '页面资源同步预览', dry_run: true, catalog_version: 9 },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    await wrapper.get('[data-testid="sync-preview-apply"]').trigger('click')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledWith(
      '/v1/system/pages/sync',
      { reason: '页面资源同步', dry_run: false, catalog_version: 9 },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(refreshProjection).toHaveBeenCalledTimes(1)
  })

  it('offers directory rows the same node permission entry without requesting legacy relations', async () => {
    const wrapper = mountWith(
      ['iam.page.read', 'iam.permission.read'],
      pageActions('system.pages.configure-permissions'),
      [{ permission_key: 'platform.page-ui-permissions', page_code: 'system-pages', operations: ['read'] }],
    )
    await flushPromises()

    expect(wrapper.find('[data-testid="page-permissions-hr-employees"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="page-permissions-dir-people"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="page-ui-permissions-dir-people"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="page-ui-permissions-hr-employees"]').exists()).toBe(true)
    expect(resource.get.mock.calls.filter((call) => call[0] === '/v1/system/pages/hr-employees/permissions')).toHaveLength(0)

    await wrapper.get('[data-testid="page-ui-permissions-dir-people"]').trigger('click')
    expect(wrapper.emitted('open-ui-permissions')?.at(-1)).toEqual(['dir-people'])
  })

  it('keeps the expand arrow and the page name on the same visual row', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/system/pages') {
        return Promise.resolve({
          items: [{ ...pageRows[0], name_zh: '非常长的员工档案页面名称用于验证单行省略与完整标题' }],
          page: 1,
          page_size: 20,
          total: 1,
          catalog_version: 9,
          tree: [{ ...pageRows[0], name_zh: '非常长的员工档案页面名称用于验证单行省略与完整标题' }],
        })
      }
      if (path === '/v1/system/registered-resources') return Promise.resolve(registeredResources)
      return Promise.resolve(pagePermissionDetail)
    })
    const wrapper = mountWith(['iam.page.read'])
    await flushPromises()
    const cell = wrapper.findAll('.page-name-cell').find((entry) => entry.attributes('title') === '非常长的员工档案页面名称用于验证单行省略与完整标题')
    expect(cell).toBeDefined()

    // Element Plus puts `.el-table__expand-icon` next to the cell content. A
    // block-level name container pushes the arrow onto its own line, so the
    // component style must keep it inline-level. Scoped SFC styles are not
    // applied under jsdom, so assert the authored rule in the component source.
    const source = readFileSync(resolve(process.cwd(), 'src/modules/platform/pages/SystemPagesPage.vue'), 'utf8')
    expect(source).toMatch(/\.page-name-cell\s*\{[^}]*display:\s*inline-flex/)
    expect(source).toMatch(/\.page-name-cell\s*\{[^}]*vertical-align:\s*top/)
    expect(source).toMatch(/\.page-name-cell\s*\{[^}]*flex-wrap:\s*wrap/)
    expect(source).toMatch(/\.page-name-cell__text\s*\{[^}]*text-overflow:\s*ellipsis/)
    expect(source).toMatch(/\.page-name-cell__technical\s*\{[^}]*flex:\s*0 0 100%/)
  })

  it('keeps the page name icon and title in one inline row with a readable full title', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/system/pages') {
        return Promise.resolve({
          items: [{ ...pageRows[0], name_zh: '非常长的员工档案页面名称用于验证单行省略与完整标题' }],
          page: 1,
          page_size: 20,
          total: 1,
          catalog_version: 9,
          tree: [{ ...pageRows[0], name_zh: '非常长的员工档案页面名称用于验证单行省略与完整标题' }],
        })
      }
      if (path === '/v1/system/registered-resources') return Promise.resolve(registeredResources)
      return Promise.resolve(pagePermissionDetail)
    })
    const wrapper = mountWith(['iam.page.read'])
    await flushPromises()
    const cell = wrapper.findAll('.page-name-cell').find((entry) => entry.attributes('title') === '非常长的员工档案页面名称用于验证单行省略与完整标题')
    expect(cell).toBeDefined()
    expect(cell?.get('.page-name-cell__text').text()).toBe('非常长的员工档案页面名称用于验证单行省略与完整标题')
  })

  it('gates every write control on the page action projection while keeping read access independent', async () => {
    const draftPage = {
      ...pageRows[0],
      page_code: 'hr-draft-page',
      name_zh: '合成草稿页',
      state: 'DRAFT',
    }
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/system/pages') {
        return Promise.resolve({
          items: [pageRows[0], draftPage, pageRows[1]],
          page: 1,
          page_size: 20,
          total: 3,
          catalog_version: 9,
          tree: [pageRows[0], draftPage, pageRows[1]],
        })
      }
      if (path === '/v1/system/registered-resources') return Promise.resolve(registeredResources)
      return Promise.resolve(pagePermissionDetail)
    })
    const writeCapabilities = [
      'iam.page.create',
      'iam.page.update',
      'iam.page.publish',
      'iam.page.disable',
      'iam.page.delete',
      'iam.page.sync',
      'iam.page.bind-permission',
    ]

    const withoutActions = mountWith(['iam.page.read', 'iam.permission.read', ...writeCapabilities])
    await flushPromises()
    expect(withoutActions.get('[data-testid="system-pages-table"]').text()).toContain('员工档案')
    for (const testId of [
      'system-pages-create-directory',
      'system-pages-create-page',
      'system-pages-sync',
      'page-edit-hr-employees',
      'page-ui-permissions-hr-employees',
      'page-disable-hr-employees',
      'page-publish-hr-draft-page',
      'page-delete-hr-draft-page',
    ]) {
      expect(withoutActions.find(`[data-testid="${testId}"]`).exists()).toBe(false)
    }

    const actionGrants = [
      'system.pages.create',
      'system.pages.update',
      'system.pages.publish',
      'system.pages.disable',
      'system.pages.delete',
      'system.pages.sync',
      'system.pages.configure-permissions',
    ]
    const withActions = mountWith(
      ['iam.page.read', 'iam.permission.read'],
      pageActions(...actionGrants),
      [{ permission_key: 'platform.page-ui-permissions', page_code: 'system-pages', operations: ['read'] }],
    )
    await flushPromises()
    for (const testId of [
      'system-pages-create-directory',
      'system-pages-create-page',
      'system-pages-sync',
      'page-edit-hr-employees',
      'page-ui-permissions-hr-employees',
      'page-disable-hr-employees',
      'page-publish-hr-draft-page',
      'page-delete-hr-draft-page',
    ]) {
      expect(withActions.find(`[data-testid="${testId}"]`).exists()).toBe(true)
    }
    expect(withActions.find('[data-testid="page-delete-hr-employees"]').exists()).toBe(false)

    useSessionStore().$patch({
      pageActions: pageActions(...actionGrants.filter((key) => key !== 'system.pages.publish')),
    })
    await flushPromises()
    expect(withActions.find('[data-testid="page-publish-hr-draft-page"]').exists()).toBe(false)
    expect(withActions.get('[data-testid="system-pages-table"]').text()).toContain('员工档案')
  })

  it('offers only genuinely creatable registered resources in the create-page drawer', async () => {
    const existingDraft = {
      ...pageRows[0],
      page_code: 'hr-existing-draft',
      name_zh: '已有草稿页',
      state: 'DRAFT',
    }
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/system/pages') {
        return Promise.resolve({
          items: [...pageRows, existingDraft],
          page: 1,
          page_size: 20,
          total: 3,
          catalog_version: 9,
          tree: [...pageRows, existingDraft],
        })
      }
      if (path === '/v1/system/registered-resources') return Promise.resolve(registeredResources)
      return Promise.resolve(pagePermissionDetail)
    })
    const wrapper = mountWith(['iam.page.read'], pageActions('system.pages.create'))
    await flushPromises()
    await wrapper.get('[data-testid="system-pages-create-page"]').trigger('click')
    await flushPromises()

    const options = wrapper.getComponent(PageEditDrawer).props('resources') as Array<{ page_code: string }>
    expect(options.map((entry) => entry.page_code)).toEqual(['hr-departments'])
  })

  it('preserves retired relations and their sort order while assigning stable new relation order', async () => {
    const activeAction = pagePermissionDetail.actions[0]
    const retiredAction = {
      ...activeAction,
      action_key: 'people.employee.archive',
      capability_code: 'people.employee.archive',
      label_zh: '归档员工',
      sort_order: 70,
      state: 'RETIRED',
      shared_page_codes: [],
      shared_page_count: 0,
    }
    const detailWithRetired = {
      ...pagePermissionDetail,
      actions: [{ ...activeAction, sort_order: 40 }, retiredAction],
      available_actions: [
        { ...pagePermissionDetail.available_actions[0], selected: true },
        {
          action_key: 'people.employee.archive',
          capability_code: 'people.employee.archive',
          label: '归档员工',
          api: 'DELETE /v1/employees/{employment_id}',
          selected: true,
          allowed: true,
          capability: { code: 'people.employee.archive', name_zh: '归档员工', exists: true, state: 'ACTIVE' },
        },
        {
          action_key: 'people.employee.export',
          capability_code: 'people.employee.export',
          label: '导出员工',
          api: 'GET /v1/employees/export',
          selected: false,
          allowed: true,
          capability: { code: 'people.employee.export', name_zh: '导出员工', exists: true, state: 'ACTIVE' },
        },
      ],
    }
    resource.get.mockResolvedValue(detailWithRetired)
    resource.put.mockResolvedValue(detailWithRetired)
    const wrapper = mount(PagePermissionDrawer, {
      props: {
        modelValue: true,
        pageCode: 'hr-employees',
        pageName: '员工档案',
        canWrite: true,
      },
      global: { plugins: [ElementPlus] },
      attachTo: document.body,
    })
    await flushPromises()

    expect(wrapper.get('[data-testid="page-permission-summary"]').text()).toContain('员工档案')
    expect(wrapper.get('[data-testid="page-permission-selected-list"]').text()).toContain('已退役')
    await wrapper.get('[data-testid="page-permission-add-people.employee.export"]').trigger('click')
    await wrapper.get('[data-testid="page-permission-save"]').trigger('click')
    await flushPromises()

    expect(resource.put).toHaveBeenCalledWith(
      '/v1/system/pages/hr-employees/permissions',
      expect.objectContaining({
        actions: [
          {
            action_key: 'people.employee.create',
            capability_code: 'people.employee.manage',
            sort_order: 40,
            state: 'ACTIVE',
          },
          {
            action_key: 'people.employee.archive',
            capability_code: 'people.employee.archive',
            sort_order: 70,
            state: 'RETIRED',
          },
          {
            action_key: 'people.employee.export',
            capability_code: 'people.employee.export',
            sort_order: 80,
            state: 'ACTIVE',
          },
        ],
        confirm_remove_orphans: false,
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('shows uncompiled retired relations as read-only history without resubmitting them', async () => {
    const historicalAction = {
      ...pagePermissionDetail.actions[0],
      action_key: 'people.employee.legacy-import',
      label_zh: '旧版员工导入',
      sort_order: 30,
      state: 'RETIRED',
    }
    const detailWithHistory = {
      ...pagePermissionDetail,
      actions: [...pagePermissionDetail.actions, historicalAction],
    }
    const archiveRelation = {
      action_key: 'people.employee.archive',
      capability_code: 'people.employee.archive',
      sort_order: 40,
      state: 'ACTIVE',
    }
    const archiveCandidate = pagePermissionDetail.available_actions[1]
    resource.get.mockResolvedValue(detailWithHistory)
    resource.put.mockResolvedValue({
      ...detailWithHistory,
      page: { ...detailWithHistory.page, version: 4 },
      version: 4,
      actions: [...detailWithHistory.actions, { ...archiveCandidate, ...archiveRelation }],
      available_actions: [pagePermissionDetail.available_actions[0], { ...archiveCandidate, selected: true }],
    })
    const wrapper = mount(PagePermissionDrawer, {
      props: { modelValue: true, pageCode: 'hr-employees', canWrite: true },
      global: { plugins: [ElementPlus] },
      attachTo: document.body,
    })
    await flushPromises()

    const historyBadge = `[data-testid="page-permission-retired-${historicalAction.action_key}"]`
    const historyRow = () => wrapper.get(historyBadge).element.closest('li')
    expect.soft(historyRow()?.textContent).toContain('旧版员工导入')
    expect.soft(wrapper.get(historyBadge).text()).toContain('历史保留（只读）')
    expect.soft(historyRow()?.querySelector('button')).toBeNull()
    expect(wrapper.find(`[data-testid="page-permission-add-${historicalAction.action_key}"]`).exists()).toBe(false)

    await wrapper.get('[data-testid="page-permission-add-people.employee.archive"]').trigger('click')
    await wrapper.get('[data-testid="page-permission-save"]').trigger('click')
    await flushPromises()

    expect(resource.put).toHaveBeenCalledWith(
      '/v1/system/pages/hr-employees/permissions',
      expect.objectContaining({
        actions: [
          {
            action_key: 'people.employee.create',
            capability_code: 'people.employee.manage',
            sort_order: 10,
            state: 'ACTIVE',
          },
          archiveRelation,
        ],
        confirm_remove_orphans: false,
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(wrapper.get('[data-testid="page-permission-add-people.employee.archive"]').text()).toBe('已关联')
    expect(wrapper.get(historyBadge).text()).toContain('历史保留（只读）')
    expect(historyRow()?.querySelector('button')).toBeNull()
    wrapper.unmount()
  })

  it('requires an explicit confirmation before retrying an orphaned capability removal', async () => {
    resource.get.mockResolvedValue(pagePermissionDetail)
    resource.put.mockRejectedValueOnce(new ApiError('VALIDATION_FAILED', 'orphan confirmation required', {
      status: 422,
      details: {
        reason: 'ORPHANED_CAPABILITY_CONFIRMATION_REQUIRED',
        orphaned_capabilities: ['people.employee.manage'],
        affected_roles: ['HR_ADMIN', 'AUDITOR'],
        affected_users: [11, 12],
        shared_pages: [
          {
            capability_code: 'people.employee.manage',
            page_codes: ['employee-detail'],
            shared_page_count: 1,
          },
        ],
      },
    }))
    const wrapper = mount(PagePermissionDrawer, {
      props: {
        modelValue: true,
        pageCode: 'hr-employees',
        pageName: '员工档案',
        canWrite: true,
      },
      global: { plugins: [ElementPlus] },
      attachTo: document.body,
    })
    await flushPromises()

    await wrapper.get('[data-testid="page-permission-remove-selected"]').trigger('click')
    await wrapper.get('[data-testid="page-permission-save"]').trigger('click')
    await flushPromises()

    const firstPayload = resource.put.mock.calls[0]?.[1] as Record<string, unknown>
    expect(firstPayload).toMatchObject({ actions: [], confirm_remove_orphans: false })
    expect(resource.put).toHaveBeenCalledTimes(1)
    const confirmation = wrapper.get('[data-testid="page-permission-orphan-confirmation"]')
    expect(confirmation.text()).toContain('people.employee.manage')
    expect(confirmation.text()).toContain('HR_ADMIN')
    expect(confirmation.text()).toContain('AUDITOR')
    expect(confirmation.text()).toContain('11')
    expect(confirmation.text()).toContain('12')
    expect(confirmation.text()).toContain('employee-detail')
    expect(wrapper.find('[data-testid="page-permission-confirm-orphans"]').exists()).toBe(true)

    await wrapper.get('[data-testid="page-permission-confirm-orphans"]').trigger('click')
    await flushPromises()

    expect(resource.put).toHaveBeenCalledTimes(2)
    expect(resource.put.mock.calls[1]?.[1]).toEqual({
      ...firstPayload,
      confirm_remove_orphans: true,
    })
  })

  it('registers /system/pages and /system/permissions as distinct IAM entry pages', () => {
    const paths = PAGE_REGISTRY.map((page) => page.path)
    expect(paths).toContain('/system/pages')
    expect(paths).toContain('/system/permissions')
    expect(paths).not.toContain('/system/menus')
  })
})
