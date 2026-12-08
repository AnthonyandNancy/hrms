import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ElementPlus from 'element-plus'
import DataTable from '@/components/DataTable.vue'
import { ApiError } from '@/api/errors'
import SystemPermissionsPage from '@/modules/platform/pages/SystemPermissionsPage.vue'
import PagePermissionDrawer from '@/modules/platform/components/PagePermissionDrawer.vue'
import PermissionCreateDialog from '@/modules/platform/components/PermissionCreateDialog.vue'
import { useSessionStore } from '@/stores/session'
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { PAGE_REGISTRY } from '@/router/registry'

enableAutoUnmount(afterEach)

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
    related_page_count: 4,
    additional_page_count: 2,
    related_page_codes: ['hr-employees', 'employee-detail', 'hr-movements', 'hr-contracts'],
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

function pageActions(...keys: string[]): Record<string, string[]> {
  return { 'system-permissions': keys }
}

function mountWith(
  capabilitiesGranted: string[],
  actionGrants: Record<string, string[]> = {},
  relatedPage?: { code: string; name: string; catalogVersion: number },
) {
  const pinia = createPinia()
  const session = useSessionStore(pinia)
  session.$patch({
    status: 'authenticated',
    capabilities: capabilitiesGranted,
    pageActions: actionGrants,
  })
  session.uiBusinessPermissions = [{ permission_key: 'platform.system-permissions', page_code: 'system-permissions', operations: ['read', 'create', 'update', 'delete', 'activate', 'deactivate'] }]
  const wrapper = mount(SystemPermissionsPage, {
    props: { relatedPage },
    global: { components: { UiPermissionGate }, plugins: [pinia, ElementPlus] },
    attachTo: document.body,
  })
  return { wrapper, pinia, session }
}

function defaultGet(path: string, params?: Record<string, unknown>): Promise<unknown> {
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
  if (path === '/v1/system/permissions/people.employee.manage') {
    return Promise.resolve(params?.include === 'page_options' ? {
      ...permissionRows[0],
      page_options: [
        { page_code: 'hr-employees', name_zh: '员工档案' },
        { page_code: 'hr-movements', name_zh: '已改名异动页' },
        { page_code: 'employee-detail', name_zh: '员工档案详情' },
        { page_code: 'workspace', name_zh: '工作台' },
        { page_code: 'login', name_zh: '登录' },
        { page_code: 'unregistered-route', name_zh: '未注册选项' },
      ],
    } : permissionRows[0])
  }
  if (path.startsWith('/v1/system/pages/') && path.endsWith('/permissions')) {
    const pageCode = decodeURIComponent(path.split('/')[4] ?? '')
    return Promise.resolve({
      ...pagePermissionDetail,
      page: {
        ...pagePermissionDetail.page,
        page_code: pageCode,
        name_zh: pageCode === 'hr-movements' ? '异动列表' : pagePermissionDetail.page.name_zh,
        path: pageCode === 'hr-movements' ? '/hr/movements' : pagePermissionDetail.page.path,
      },
    })
  }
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
  it('previews a move to a matching published action and sets confirmation only on the write', async () => {
    const code = 'people.employee.manage'
    const api = 'POST /v1/employments'
    resource.get.mockImplementation((path: string, params?: Record<string, unknown>) => {
      if (path === `/v1/system/permissions/${code}` && params?.include === 'page_options') {
        return Promise.resolve({ ...permissionRows[0], page_options: [
          { page_code: 'hr-employees', name_zh: '员工档案', published: true, version: 5, actions: [{ action_key: 'source', api, capability_code: code, state: 'ACTIVE' }] },
          { page_code: 'employee-detail', name_zh: '员工详情', published: true, version: 3, actions: [{ action_key: 'target', api, capability_code: code, state: 'ACTIVE' }] },
        ] })
      }
      if (path === '/v1/system/pages/employee-detail/permissions') {
        const action = { action_key: 'target', capability_code: code, state: 'ACTIVE', sort_order: 30, api }
        return Promise.resolve({ ...pagePermissionDetail, actions: [action], available_actions: [action] })
      }
      return defaultGet(path, params)
    })
    resource.post.mockResolvedValue({ affected_roles: ['HR_ADMIN'], blockers: [] })
    const { wrapper, session } = mountWith(['iam.permission.read'], pageActions('system.permissions.bind-page'))
    vi.spyOn(session, 'loadPermissions').mockResolvedValue()
    await flushPromises()
    await wrapper.get(`[data-testid="permission-move-${code}"]`).trigger('click')
    await flushPromises()
    const source = wrapper.getComponent('[data-testid="permission-owner-source"]') as VueWrapper
    source.vm.$emit('update:modelValue', JSON.stringify(['hr-employees', 'source']))
    await flushPromises()
    const target = wrapper.getComponent('[data-testid="permission-owner-target"]') as VueWrapper
    target.vm.$emit('update:modelValue', JSON.stringify(['employee-detail', 'target']))
    await wrapper.vm.$nextTick()
    await wrapper.get('[data-testid="permission-owner-preview"]').trigger('click')
    await flushPromises()
    expect(resource.put).not.toHaveBeenCalled()
    expect(resource.post).toHaveBeenCalledWith('/v1/system/authorization/preview-change', expect.objectContaining({
      change_type: 'PAGE', page_code: 'employee-detail', expected_version: 3, catalog_version: 9,
      move_from: { page_code: 'hr-employees', action_key: 'source', expected_version: 5, target_action_key: 'target' },
    }))
    expect(resource.post.mock.calls[0]?.[1]).not.toHaveProperty('confirm_move')
    expect(wrapper.get('[data-testid="permission-owner-impact"]').text()).toContain('HR_ADMIN')
    await wrapper.get('[data-testid="permission-owner-commit"]').trigger('click')
    await flushPromises()
    expect(resource.put).toHaveBeenCalledTimes(1)
    expect(resource.put).toHaveBeenCalledWith('/v1/system/pages/employee-detail/permissions', expect.objectContaining({
      confirm_move: true, actions: [{ action_key: 'target', capability_code: code, state: 'ACTIVE', sort_order: 30 }],
    }), expect.objectContaining({ idempotencyKey: expect.any(String) }))
  })

  it('loads the permission list with server filters, pagination and sort', async () => {
    const { wrapper } = mountWith(['iam.permission.read'])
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
    expect(tableText).toContain('+2')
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
    const { wrapper: forbidden } = mountWith(['iam.user.read'])
    await flushPromises()
    expect(forbidden.get('[data-testid="system-permissions-forbidden"]').text()).toContain('无权')
    expect(resource.get).not.toHaveBeenCalled()

    resource.get.mockRejectedValueOnce(new ApiError('INTERNAL', 'boom', { status: 500 }))
    const { wrapper: failed } = mountWith(['iam.permission.read'])
    await flushPromises()
    expect(failed.get('[data-testid="system-permissions-error"]').text()).toContain('暂时无法')
  })

  it('shows a read-only capability summary and only allows Chinese metadata editing', async () => {
    const { wrapper, session } = mountWith(['iam.permission.read'], pageActions('system.permissions.update'))
    await flushPromises()
    const operationOrder: string[] = []
    const refreshProjection = vi.spyOn(session, 'loadPermissions').mockImplementation(async () => {
      operationOrder.push('projection')
    })
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/system/permissions') operationOrder.push('list')
      return defaultGet(path)
    })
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

    expect(refreshProjection).toHaveBeenCalledTimes(1)
    expect(operationOrder).toEqual(['projection', 'list'])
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

  it('does not report the metadata update as fully successful when projection refresh fails', async () => {
    const { wrapper, session } = mountWith(['iam.permission.read'], pageActions('system.permissions.update'))
    await flushPromises()
    vi.spyOn(session, 'loadPermissions').mockRejectedValue(new Error('projection unavailable'))

    await wrapper.get('[data-testid="permission-edit-people.employee.manage"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="permission-edit-name"]').setValue('更新后的名称')
    await wrapper.get('[data-testid="permission-edit-save"]').trigger('click')
    await flushPromises()

    expect(resource.patch).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="system-permissions-message"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="system-permissions-action-error"]').text()).toContain('projection unavailable')
  })

  it('offers the explicit activation action for DRAFT permissions', async () => {
    const { wrapper } = mountWith(
      ['iam.permission.read'],
      pageActions('system.permissions.activate'),
    )
    await flushPromises()

    const button = wrapper.find('[data-testid="permission-activate-people.employee.read"]')
    expect(button.exists()).toBe(true)
    await button.trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/system/permissions/people.employee.read/activate',
      {
        expected_version: 1,
        catalog_version: 9,
        reason: '权限管理恢复',
      },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('retires, activates and deletes a draft through the confirmation flow', async () => {
    const retiredPermission = {
      ...permissionRows[0],
      code: 'people.employee.disabled',
      name_zh: '停用权限',
      state: 'RETIRED',
      status: 'RETIRED',
      version: 5,
      related_pages: [],
      related_page_codes: [],
      related_page_count: 0,
      additional_page_count: 0,
    }
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/system/permissions') {
        return Promise.resolve({
          items: [...permissionRows, retiredPermission],
          page: 1,
          page_size: 20,
          total: 3,
          catalog_version: 9,
        })
      }
      return Promise.resolve(permissionRows[0])
    })
    const { wrapper, session } = mountWith(
      ['iam.permission.read'],
      pageActions(
        'deleteAdminPermissionDraft',
        'system.permissions.retire',
        'system.permissions.activate',
      ),
    )
    await flushPromises()
    const refreshProjection = vi.spyOn(session, 'loadPermissions').mockResolvedValue(undefined)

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

    resource.post.mockResolvedValueOnce({ ...retiredPermission, state: 'ACTIVE', version: 6, catalog_version: 11 })
    await wrapper.get('[data-testid="permission-activate-people.employee.disabled"]').trigger('click')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledWith(
      '/v1/system/permissions/people.employee.disabled/activate',
      {
        expected_version: 5,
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
    expect(refreshProjection).toHaveBeenCalledTimes(3)
  })

  it('opens the same page-permission drawer as the page workspace after choosing a related page', async () => {
    const { wrapper, session } = mountWith(
      ['iam.permission.read'],
      pageActions('system.permissions.bind-page'),
    )
    await flushPromises()
    const refreshProjection = vi.spyOn(session, 'loadPermissions').mockResolvedValue(undefined)

    await wrapper.get('[data-testid="permission-bind-page-people.employee.manage"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="permission-bind-page-dialog"]').text()).toContain('选择需要打开的页面')
    expect(resource.get).toHaveBeenCalledWith('/v1/system/permissions/people.employee.manage', { include: 'page_options' })
    expect(wrapper.get('[data-testid="permission-bind-page-select"]').text()).toContain('员工档案')
    ;(wrapper.getComponent('[data-testid="permission-bind-page-select"]') as VueWrapper)
      .vm.$emit('update:modelValue', 'hr-movements')
    await wrapper.get('[data-testid="permission-bind-page-open"]').trigger('click')
    await flushPromises()
    expect(wrapper.getComponent(PagePermissionDrawer).props('pageCode')).toBe('hr-movements')
    expect(wrapper.getComponent(PagePermissionDrawer).props('pageName')).toBe('已改名异动页')
    expect(resource.get).toHaveBeenCalledWith('/v1/system/pages/hr-movements/permissions')

    await wrapper.get('[data-testid="page-permission-save"]').trigger('click')
    await flushPromises()
    expect(resource.put).toHaveBeenCalledWith(
      '/v1/system/pages/hr-movements/permissions',
      expect.objectContaining({
        expected_version: 3,
        catalog_version: 9,
        read_capability: 'people.employee.read',
        reason: '页面权限关系保存',
        confirm_remove_orphans: false,
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(refreshProjection).toHaveBeenCalledTimes(1)
  })

  it('reloads the drawer relations after a 409 and exposes role navigation', async () => {
    resource.put.mockRejectedValueOnce(new ApiError('CONFLICT', 'changed', { status: 409 }))
    const { wrapper } = mountWith(['iam.permission.read'], pageActions('system.permissions.bind-page'))
    await flushPromises()

    await wrapper.get('[data-testid="permission-bind-page-people.employee.manage"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="permission-bind-page-open"]').trigger('click')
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

  it('gates permission writes on page actions while keeping the permission list readable', async () => {
    const retiredRow = {
      ...permissionRows[0],
      code: 'time.shift.manage',
      name_zh: '班次维护',
      state: 'RETIRED',
      status: 'RETIRED',
      version: 5,
      related_pages: [],
      related_page_codes: [],
      related_page_count: 0,
      additional_page_count: 0,
    }
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/system/permissions') {
        return Promise.resolve({
          items: [...permissionRows, retiredRow],
          page: 1,
          page_size: 20,
          total: 3,
          catalog_version: 9,
        })
      }
      return defaultGet(path)
    })
    const writeCapabilities = [
      'iam.permission.create',
      'iam.permission.update',
      'iam.permission.retire',
      'iam.permission.activate',
      'iam.page.bind-permission',
    ]

    const { wrapper: withoutActions } = mountWith(['iam.permission.read', ...writeCapabilities])
    await flushPromises()
    expect(withoutActions.get('[data-testid="system-permissions-table"]').text()).toContain('维护员工')
    for (const testId of [
      'system-permissions-create',
      'permission-edit-people.employee.manage',
      'permission-bind-page-people.employee.manage',
      'permission-retire-people.employee.manage',
      'permission-activate-time.shift.manage',
      'permission-delete-people.employee.read',
    ]) {
      expect(withoutActions.find(`[data-testid="${testId}"]`).exists()).toBe(false)
    }

    const actionGrants = [
      'deleteAdminPermissionDraft',
      'system.permissions.create',
      'system.permissions.update',
      'system.permissions.retire',
      'system.permissions.activate',
      'system.permissions.bind-page',
    ]
    const { wrapper: withActions, session } = mountWith(
      ['iam.permission.read'],
      pageActions(...actionGrants),
    )
    await flushPromises()
    for (const testId of [
      'system-permissions-create',
      'permission-edit-people.employee.manage',
      'permission-bind-page-people.employee.manage',
      'permission-retire-people.employee.manage',
      'permission-activate-time.shift.manage',
      'permission-delete-people.employee.read',
    ]) {
      expect(withActions.find(`[data-testid="${testId}"]`).exists()).toBe(true)
    }

    session.$patch({
      pageActions: pageActions(...actionGrants.filter((key) => key !== 'system.permissions.update')),
    })
    await flushPromises()
    expect(withActions.find('[data-testid="permission-edit-people.employee.manage"]').exists()).toBe(false)
    expect(withActions.get('[data-testid="system-permissions-table"]').text()).toContain('维护员工')
  })

  it('creates a permission draft from compiled capability options and refreshes the projection', async () => {
    const { wrapper, session } = mountWith(
      ['iam.permission.read'],
      pageActions('system.permissions.create'),
    )
    await flushPromises()
    const refreshProjection = vi.spyOn(session, 'loadPermissions').mockResolvedValue(undefined)
    await wrapper.get('[data-testid="system-permissions-create"]').trigger('click')
    await flushPromises()

    const createDialog = wrapper.getComponent(PermissionCreateDialog)
    const candidates = createDialog.props('resources') as Array<{ code: string }>
    expect(candidates.map((candidate) => candidate.code)).toContain('time.shift.manage')
    expect(candidates.map((candidate) => candidate.code)).not.toContain('invented.arbitrary.permission')
    expect(wrapper.find('[data-testid="permission-create-code"]').exists()).toBe(true)

    ;(wrapper.getComponent('[data-testid="permission-create-code"]') as VueWrapper)
      .vm.$emit('update:modelValue', 'time.shift.manage')
    await flushPromises()
    await wrapper.get('[data-testid="permission-create-name"]').setValue('合成班次权限')
    await wrapper.get('[data-testid="permission-create-module"]').setValue('TIME')
    await wrapper.get('[data-testid="permission-create-reason"]').setValue('注册编译合同中的权限草稿')
    await wrapper.get('[data-testid="permission-create-save"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/system/permissions',
      {
        code: 'time.shift.manage',
        name_zh: '合成班次权限',
        module_code: 'TIME',
        state: 'DRAFT',
        catalog_version: 9,
        reason: '注册编译合同中的权限草稿',
      },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(refreshProjection).toHaveBeenCalledTimes(1)
  })

  it('limits new permission candidates to the selected page and rejects stale selections', async () => {
    const { wrapper } = mountWith(
      ['iam.permission.read'],
      pageActions('system.permissions.create'),
      { code: 'hr-employees', name: '员工档案', catalogVersion: 9 },
    )
    await flushPromises()
    await wrapper.get('[data-testid="system-permissions-create"]').trigger('click')
    const dialog = wrapper.getComponent(PermissionCreateDialog)
    const candidates = dialog.props('resources').map((candidate) => candidate.code)
    expect(candidates).toContain('people.employee.read')
    expect(candidates).toContain('people.employee.manage')
    expect(candidates).not.toContain('time.shift.manage')

    dialog.vm.$emit('save', { code: 'time.shift.manage' })
    await flushPromises()
    expect(resource.post).not.toHaveBeenCalled()
  })

  it('keeps the create dialog open and reports a server rejection without refreshing', async () => {
    resource.post.mockRejectedValueOnce(new ApiError('VALIDATION_FAILED', 'unknown capability', {
      status: 422,
      details: { reason: 'UNKNOWN_CAPABILITY_CODE', code: 'time.shift.manage' },
    }))
    const { wrapper, session } = mountWith(
      ['iam.permission.read'],
      pageActions('system.permissions.create'),
    )
    await flushPromises()
    const refreshProjection = vi.spyOn(session, 'loadPermissions').mockResolvedValue(undefined)
    await wrapper.get('[data-testid="system-permissions-create"]').trigger('click')
    await flushPromises()
    ;(wrapper.getComponent('[data-testid="permission-create-code"]') as VueWrapper)
      .vm.$emit('update:modelValue', 'time.shift.manage')
    await flushPromises()
    await wrapper.get('[data-testid="permission-create-name"]').setValue('合成班次权限')
    await wrapper.get('[data-testid="permission-create-module"]').setValue('TIME')
    await wrapper.get('[data-testid="permission-create-reason"]').setValue('注册失败测试')
    await wrapper.get('[data-testid="permission-create-save"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-testid="system-permissions-action-error"]').text()).toContain('提交内容未通过校验')
    expect(wrapper.getComponent(PermissionCreateDialog).props('modelValue')).toBe(true)
    expect(refreshProjection).not.toHaveBeenCalled()
  })

  it('registers the 38th page with its loader, read capability and six actions', async () => {
    const page = PAGE_REGISTRY.find((candidate) => candidate.name === 'system-permissions')
    expect(page).toBeDefined()
    expect(page?.path).toBe('/system/permissions')
    expect(page?.componentKey).toBe('system/system-permissions')
    expect(page?.capability).toBe('iam.permission.read')
    expect(page?.layer).toBe('platform')
    expect(page?.actions.map((action) => action.key)).toEqual([
      'deleteAdminPermissionDraft',
      'system.permissions.activate',
      'system.permissions.bind-page',
      'system.permissions.create',
      'system.permissions.retire',
      'system.permissions.update',
    ])
    const { platformPageLoader } = await import('@/router/pageComponents')
    const permissionsLoader = platformPageLoader('system/system-permissions')
    const pagesLoader = platformPageLoader('system/system-pages')
    expect(permissionsLoader).not.toBeNull()
    expect(pagesLoader).not.toBeNull()
  })
})
