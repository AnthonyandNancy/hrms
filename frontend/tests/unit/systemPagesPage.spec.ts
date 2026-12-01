import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ElementPlus from 'element-plus'
import DataTable from '@/components/DataTable.vue'
import { ApiError } from '@/api/errors'
import SystemPagesPage from '@/modules/platform/pages/SystemPagesPage.vue'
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
    directories: { added: [], changed: [], retired: [] },
    actions: { added: ['hr-departments@org.unit.read'], changed: [], retired: [] },
  },
}

function mountWith(capabilitiesGranted: string[]) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({ status: 'authenticated', capabilities: capabilitiesGranted })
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

async function openPermissionDrawer(wrapper: ReturnType<typeof mountWith>): Promise<void> {
  await wrapper.get('[data-testid="page-permissions-hr-employees"]').trigger('click')
  await flushPromises()
}

describe('DB-published page management workspace', () => {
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
    await wrapper.get('[data-testid="system-pages-filter-module"]').setValue('people')
    ;(wrapper.getComponent('[data-testid="system-pages-filter-type"]') as VueWrapper).vm.$emit('update:modelValue', 'PAGE')
    ;(wrapper.getComponent('[data-testid="system-pages-filter-state"]') as VueWrapper).vm.$emit('update:modelValue', 'ACTIVE')
    await wrapper.get('[data-testid="system-pages-filter-parent"]').setValue('dir-people')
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
    const wrapper = mountWith(['iam.page.read', 'iam.page.create'])
    await flushPromises()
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
  })

  it('creates a registered page by selecting a real resource and derives identity fields', async () => {
    const wrapper = mountWith(['iam.page.read', 'iam.page.create'])
    await flushPromises()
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
  })

  it('edits page metadata from the drawer without resubmitting immutable identity', async () => {
    const wrapper = mountWith(['iam.page.read', 'iam.page.update'])
    await flushPromises()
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
    const wrapper = mountWith([
      'iam.page.read',
      'iam.page.publish',
      'iam.page.disable',
      'iam.page.delete',
    ])
    await flushPromises()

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

    await wrapper.get('[data-testid="page-delete-hr-active-page"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="page-delete-confirm"]').trigger('click')
    await flushPromises()
    expect(resource.delete).toHaveBeenCalledWith(
      '/v1/system/pages/hr-active-page',
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('previews and applies resource synchronization only with the sync capability', async () => {
    resource.post.mockResolvedValueOnce(syncPreview)
    const readOnly = mountWith(['iam.page.read'])
    await flushPromises()
    expect(readOnly.find('[data-testid="system-pages-sync"]').exists()).toBe(false)

    const wrapper = mountWith(['iam.page.read', 'iam.page.sync'])
    await flushPromises()
    await wrapper.get('[data-testid="system-pages-sync"]').trigger('click')
    await flushPromises()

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
  })

  it('opens the shared permission drawer and saves the exact Step 8 payload', async () => {
    const wrapper = mountWith(['iam.page.read', 'iam.permission.read', 'iam.page.bind-permission'])
    await flushPromises()
    await openPermissionDrawer(wrapper)

    expect(wrapper.get('[data-testid="page-permission-drawer"]').text()).toContain('该页面已关联权限')
    expect(wrapper.get('[data-testid="page-permission-drawer"]').text()).toContain('员工档案')
    expect(wrapper.get('[data-testid="page-permission-drawer"]').text()).toContain('共享页面 1 个')
    await wrapper.get('[data-testid="page-permission-add-people.employee.archive"]').trigger('click')
    await wrapper.get('[data-testid="page-permission-save"]').trigger('click')
    await flushPromises()

    expect(resource.put).toHaveBeenCalledWith(
      '/v1/system/pages/hr-employees/permissions',
      {
        expected_version: 3,
        catalog_version: 9,
        read_capability: 'people.employee.read',
        actions: [
          {
            action_key: 'people.employee.create',
            capability_code: 'people.employee.manage',
            sort_order: 10,
            state: 'ACTIVE',
          },
          {
            action_key: 'people.employee.archive',
            capability_code: 'people.employee.archive',
            sort_order: 20,
            state: 'ACTIVE',
          },
        ],
        reason: '页面权限关系保存',
        confirm_remove_orphans: false,
      },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('reloads page permission relations and keeps the drawer open on a 409 conflict', async () => {
    resource.put.mockRejectedValueOnce(new ApiError('CONFLICT', 'changed', { status: 409 }))
    const wrapper = mountWith(['iam.page.read', 'iam.permission.read', 'iam.page.bind-permission'])
    await flushPromises()
    await openPermissionDrawer(wrapper)
    const readsBefore = resource.get.mock.calls.filter(
      (call) => call[0] === '/v1/system/pages/hr-employees/permissions',
    ).length

    await wrapper.get('[data-testid="page-permission-save"]').trigger('click')
    await flushPromises()

    expect(
      resource.get.mock.calls.filter((call) => call[0] === '/v1/system/pages/hr-employees/permissions'),
    ).toHaveLength(readsBefore + 1)
    expect(wrapper.get('[data-testid="page-permission-conflict"]').text()).toContain('重新加载')
    expect(wrapper.find('[data-testid="page-permission-drawer"]').exists()).toBe(true)
  })

  it('registers /system/pages and /system/permissions as distinct IAM entry pages', () => {
    const paths = PAGE_REGISTRY.map((page) => page.path)
    expect(paths).toContain('/system/pages')
    expect(paths).toContain('/system/permissions')
    expect(paths).not.toContain('/system/menus')
  })
})
