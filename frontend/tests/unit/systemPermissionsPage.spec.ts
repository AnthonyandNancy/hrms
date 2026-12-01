import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ElementPlus from 'element-plus'
import DataTable from '@/components/DataTable.vue'
import { ApiError } from '@/api/errors'
import SystemPermissionsPage from '@/modules/platform/pages/SystemPermissionsPage.vue'
import PagePermissionDrawer from '@/modules/platform/components/PagePermissionDrawer.vue'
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

const permissionRows = [
  {
    code: 'people.employee.manage',
    name_zh: '维护员工',
    module_code: 'PEOPLE',
    resource: 'people.employee',
    actions: ['manage'],
    anchor_types: ['COMPANY', 'ORG_UNIT'],
    field_profile_max: 'P2_SENSITIVE',
    risk: 'high',
    state: 'ACTIVE',
    status: 'ACTIVE',
    protected: false,
    version: 4,
    related_pages: [
      { page_code: 'hr-employees', name_zh: '员工档案', state: 'ACTIVE', source: 'PUBLISHED', relations: ['ACTION'], read_capability: false, action_keys: ['people.employee.create'], action_count: 1 },
      { page_code: 'employee-detail', name_zh: '员工详情', state: 'ACTIVE', source: 'PUBLISHED', relations: ['ACTION'], read_capability: false, action_keys: ['people.employee.update'], action_count: 1 },
      { page_code: 'hr-movements', name_zh: '异动列表', state: 'ACTIVE', source: 'PUBLISHED', relations: ['ACTION'], read_capability: false, action_keys: ['people.employee.transfer'], action_count: 1 },
    ],
    related_page_count: 3,
    additional_page_count: 1,
    related_page_codes: ['hr-employees', 'employee-detail', 'hr-movements'],
    role_count: 2,
    role_codes: ['HR_ADMIN', 'AUDITOR'],
    user_count: 3,
    user_ids: [11, 12, 13],
    direct_binding_count: 0,
    references: { role_capabilities: 2, authority_bindings: 0, total: 2 },
    apis: ['POST /v1/employments', 'PATCH /v1/employments/{employment_id}/assignments'],
    api_details: [
      { api: 'POST /v1/employments', method: 'POST', path: '/v1/employments', implemented: true },
      { api: 'PATCH /v1/employments/{employment_id}/assignments', method: 'PATCH', path: '/v1/employments/{employment_id}/assignments', implemented: true },
    ],
    implemented: true,
    implementation_state: 'IMPLEMENTED',
    catalog_version: 9,
    can_activate: false,
    can_retire: true,
    can_delete: false,
    synced_at: '2026-12-01T01:00:00Z',
    usage: { role_count: 2, user_count: 3, page_count: 3, api_count: 2 },
  },
  {
    code: 'people.employee.read',
    name_zh: '读取员工',
    module_code: 'PEOPLE',
    resource: 'people.employee',
    actions: ['read'],
    anchor_types: ['COMPANY'],
    field_profile_max: 'P2_SENSITIVE',
    risk: 'medium',
    state: 'DRAFT',
    status: 'DRAFT',
    protected: false,
    version: 1,
    related_pages: [],
    related_page_count: 0,
    additional_page_count: 0,
    related_page_codes: [],
    role_count: 0,
    role_codes: [],
    user_count: 0,
    user_ids: [],
    direct_binding_count: 0,
    references: { total: 0 },
    apis: ['GET /v1/employees'],
    api_details: [{ api: 'GET /v1/employees', method: 'GET', path: '/v1/employees', implemented: true }],
    implemented: true,
    implementation_state: 'IMPLEMENTED',
    catalog_version: 9,
    can_activate: false,
    can_retire: true,
    can_delete: true,
    usage: { role_count: 0, user_count: 0, page_count: 0, api_count: 1 },
  },
]

const pagePermissionDetail = {
  page: { id: 7, page_code: 'hr-employees', name_zh: '员工档案', node_type: 'PAGE', route_key: 'hr-employees', path: '/hr/employees', component_key: 'hr/employees/index', required_read_code: 'people.employee.read', state: 'ACTIVE', protected: false, version: 3, catalog_version: 9, updated_by: 1, updated_at: '2026-12-01T01:00:00Z' },
  read_capability: { code: 'people.employee.read', name_zh: '读取员工', exists: true, state: 'ACTIVE', risk: 'medium', field_profile_max: 'P2_SENSITIVE', protected: false, implemented: true },
  actions: [],
  available_actions: [
    { action_key: 'people.employee.create', capability_code: 'people.employee.manage', label: '新增员工', api: 'POST /v1/employments', selected: false, allowed: true, capability: { code: 'people.employee.manage', name_zh: '维护员工', exists: true, state: 'ACTIVE' } },
  ],
  impact: { role_count: 1, role_codes: ['HR_ADMIN'], user_count: 1, user_ids: [11], shared_page_count: 1, shared_page_codes: ['employee-detail'], shared_capabilities: [], dependency_count: 0, unregistered_action_keys: [], role_pages_retained: true },
  shared_page_count: 1,
  shared_capabilities: [],
  catalog_version: 9,
  version: 3,
}

function mountWith(capabilitiesGranted: string[]) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({ status: 'authenticated', capabilities: capabilitiesGranted })
  return mount(SystemPermissionsPage, {
    global: { plugins: [pinia, ElementPlus] },
    attachTo: document.body,
  })
}

function defaultGet(path: string): Promise<unknown> {
  if (path === '/v1/system/permissions') {
    return Promise.resolve({
      items: permissionRows,
      page: 1,
      page_size: 20,
      total: permissionRows.length,
      catalog_version: 9,
      sort: 'code',
      direction: 'asc',
      source_hash: 'a'.repeat(64),
      freshness: 'LIVE',
      partial: false,
    })
  }
  if (path === '/v1/system/permissions/people.employee.manage') return Promise.resolve(permissionRows[0])
  if (path === '/v1/system/pages/hr-employees/permissions') return Promise.resolve(pagePermissionDetail)
  return Promise.reject(new Error(`Unexpected path ${path}`))
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.patch.mockReset()
  resource.put.mockReset()
  resource.delete.mockReset()
  resource.get.mockImplementation(defaultGet)
  resource.patch.mockResolvedValue({ ...permissionRows[0], name_zh: '员工维护', version: 5, catalog_version: 10 })
  resource.post.mockResolvedValue({ ...permissionRows[0], state: 'RETIRED', version: 5, catalog_version: 10 })
  resource.put.mockResolvedValue(pagePermissionDetail)
})

describe('permission administration workspace', () => {
  it('loads the permission list with server filters, pagination and sort', async () => {
    const wrapper = mountWith(['iam.permission.read'])
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith(
      '/v1/system/permissions',
      expect.objectContaining({ page: 1, page_size: 20, sort: 'code', direction: 'asc' }),
    )
    const tableText = wrapper.get('[data-testid="system-permissions-table"]').text()
    expect(tableText).toContain('维护员工')
    expect(tableText).toContain('PEOPLE')
    expect(tableText).toContain('高风险')
    expect(tableText).toContain('员工档案')
    expect(tableText).toContain('员工详情')
    expect(tableText).toContain('+1')
    // Capability codes belong only in secondary/technical details.
    expect(tableText).not.toContain('people.employee.manage')
    expect(tableText).not.toContain('>manage<')

    await wrapper.get('[data-testid="system-permissions-filter-name"]').setValue('员工')
    await wrapper.get('[data-testid="system-permissions-filter-code"]').setValue('people.employee')
    await wrapper.get('[data-testid="system-permissions-filter-module"]').setValue('PEOPLE')
    await wrapper.get('[data-testid="system-permissions-filter-action"]').setValue('manage')
    ;(wrapper.getComponent('[data-testid="system-permissions-filter-state"]') as VueWrapper).vm.$emit('update:modelValue', 'ACTIVE')
    ;(wrapper.getComponent('[data-testid="system-permissions-filter-risk"]') as VueWrapper).vm.$emit('update:modelValue', 'high')
    await wrapper.get('[data-testid="system-permissions-search-submit"]').trigger('click')
    await flushPromises()

    expect(resource.get).toHaveBeenLastCalledWith(
      '/v1/system/permissions',
      expect.objectContaining({
        name: '员工',
        code: 'people.employee',
        module: 'PEOPLE',
        action: 'manage',
        state: 'ACTIVE',
        risk: 'high',
        page: 1,
        page_size: 20,
      }),
    )

    const table = wrapper.getComponent(DataTable)
    table.vm.$emit('sort-change', { prop: 'role_count', order: 'descending' })
    await flushPromises()
    expect(resource.get).toHaveBeenLastCalledWith(
      '/v1/system/permissions',
      expect.objectContaining({ sort: 'role_count', direction: 'desc' }),
    )
    wrapper.getComponent(DataTable).vm.$emit('update:page', 2)
    await flushPromises()
    expect(resource.get).toHaveBeenLastCalledWith(
      '/v1/system/permissions',
      expect.objectContaining({ page: 2 }),
    )
  })

  it('renders forbidden and error states without local fallback data', async () => {
    resource.get.mockReset()
    const forbidden = mountWith(['iam.user.read'])
    await flushPromises()
    expect(forbidden.get('[data-testid="system-permissions-forbidden"]').text()).toContain('无权')
    expect(resource.get).not.toHaveBeenCalled()

    resource.get.mockRejectedValueOnce(new ApiError('INTERNAL', 'boom', { status: 500 }))
    const failed = mountWith(['iam.permission.read'])
    await flushPromises()
    expect(failed.get('[data-testid="system-permissions-error"]').text()).toContain('暂时无法')
  })

  it('shows a read-only capability summary and only allows Chinese metadata editing', async () => {
    const wrapper = mountWith(['iam.permission.read', 'iam.permission.update'])
    await flushPromises()
    await wrapper.get('[data-testid="permission-detail-people.employee.manage"]').trigger('click')
    await flushPromises()

    const detail = wrapper.get('[data-testid="permission-detail-panel"]')
    expect(detail.text()).toContain('people.employee.manage')
    expect(detail.text()).toContain('维护员工')
    expect(detail.text()).toContain('COMPANY')
    expect(detail.text()).toContain('P2_SENSITIVE')
    expect(detail.text()).toContain('POST /v1/employments')

    await wrapper.get('[data-testid="permission-edit-people.employee.manage"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="permission-edit-code"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="permission-edit-resource"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="permission-edit-anchors"]').exists()).toBe(false)
    await wrapper.get('[data-testid="permission-edit-name"]').setValue('员工维护')
    await wrapper.get('[data-testid="permission-edit-description"]').setValue('合成中文说明。')
    await wrapper.get('[data-testid="permission-edit-save"]').trigger('click')
    await flushPromises()

    expect(resource.patch).toHaveBeenCalledWith(
      '/v1/system/permissions/people.employee.manage',
      {
        expected_version: 4,
        catalog_version: 9,
        name_zh: '员工维护',
        module_code: 'PEOPLE',
        description_zh: '合成中文说明。',
        reason: '权限中文元数据更新',
      },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('retires, activates and deletes a draft through the confirmation flow', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/system/permissions') {
        return Promise.resolve({
          items: permissionRows,
          page: 1,
          page_size: 20,
          total: 2,
          catalog_version: 9,
        })
      }
      return Promise.resolve(permissionRows[0])
    })
    const wrapper = mountWith([
      'iam.permission.read',
      'iam.permission.retire',
      'iam.permission.activate',
    ])
    await flushPromises()

    await wrapper.get('[data-testid="permission-retire-people.employee.manage"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="permission-confirm-retire"]').trigger('click')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledWith(
      '/v1/system/permissions/people.employee.manage/retire',
      {
        expected_version: 4,
        catalog_version: 9,
        reason: '权限管理停用',
      },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )

    resource.post.mockResolvedValueOnce({ ...permissionRows[0], state: 'ACTIVE', version: 6, catalog_version: 11 })
    await wrapper.get('[data-testid="permission-activate-people.employee.manage"]').trigger('click')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledWith(
      '/v1/system/permissions/people.employee.manage/activate',
      {
        expected_version: 4,
        catalog_version: 9,
        reason: '权限管理恢复',
      },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )

    await wrapper.get('[data-testid="permission-delete-people.employee.read"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="permission-confirm-delete"]').trigger('click')
    await flushPromises()
    expect(resource.delete).toHaveBeenCalledWith(
      '/v1/system/permissions/people.employee.read',
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('opens the same page-permission drawer as the page workspace', async () => {
    const wrapper = mountWith([
      'iam.permission.read',
      'iam.page.bind-permission',
    ])
    await flushPromises()

    await wrapper.get('[data-testid="permission-bind-page-people.employee.manage"]').trigger('click')
    await flushPromises()
    expect(wrapper.getComponent(PagePermissionDrawer).props('pageCode')).toBe('hr-employees')
    expect(resource.get).toHaveBeenCalledWith('/v1/system/pages/hr-employees/permissions')

    await wrapper.get('[data-testid="page-permission-save"]').trigger('click')
    await flushPromises()
    expect(resource.put).toHaveBeenCalledWith(
      '/v1/system/pages/hr-employees/permissions',
      expect.objectContaining({
        expected_version: 3,
        catalog_version: 9,
        read_capability: 'people.employee.read',
        reason: '页面权限关系保存',
        confirm_remove_orphans: false,
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('reloads the drawer relations after a 409 and exposes role navigation', async () => {
    resource.put.mockRejectedValueOnce(new ApiError('CONFLICT', 'changed', { status: 409 }))
    const wrapper = mountWith(['iam.permission.read', 'iam.page.bind-permission'])
    await flushPromises()

    await wrapper.get('[data-testid="permission-bind-page-people.employee.manage"]').trigger('click')
    await flushPromises()
    const before = resource.get.mock.calls.filter(
      (call) => call[0] === '/v1/system/pages/hr-employees/permissions',
    ).length
    await wrapper.get('[data-testid="page-permission-save"]').trigger('click')
    await flushPromises()
    expect(
      resource.get.mock.calls.filter((call) => call[0] === '/v1/system/pages/hr-employees/permissions'),
    ).toHaveLength(before + 1)
    expect(wrapper.get('[data-testid="page-permission-conflict"]').text()).toContain('重新加载')

    await wrapper.get('[data-testid="permission-roles-people.employee.manage"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="permission-role-list"]').text()).toContain('HR_ADMIN')
    expect(wrapper.get('[data-testid="permission-role-list"]').text()).toContain('AUDITOR')
  })

  it('registers the 38th page with its loader, read capability and five actions', async () => {
    const page = PAGE_REGISTRY.find((candidate) => candidate.name === 'system-permissions')
    expect(page).toBeDefined()
    expect(page?.path).toBe('/system/permissions')
    expect(page?.componentKey).toBe('system/system-permissions')
    expect(page?.capability).toBe('iam.permission.read')
    expect(page?.layer).toBe('platform')
    expect(page?.actions.map((action) => action.key)).toEqual([
      'system.permissions.activate',
      'system.permissions.bind-page',
      'system.permissions.create',
      'system.permissions.retire',
      'system.permissions.update',
    ])
    const { platformPageLoader } = await import('@/router/pageComponents')
    expect(platformPageLoader('system/system-permissions')).not.toBeNull()
  })
})
