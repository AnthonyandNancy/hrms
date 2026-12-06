import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ElementPlus from 'element-plus'
import router from '@/router'
import SystemPageUiPermissionsView from '@/modules/platform/pages/SystemPageUiPermissionsView.vue'
import { useSessionStore } from '@/stores/session'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourcePost: resource.post,
  resourcePut: resource.put,
}))

const detail = {
  page_code: 'hr-employees',
  name_zh: '员工档案',
  node_type: 'PAGE',
  node_state: 'ACTIVE',
  catalog_version: 9,
  permissions: [
    {
      permission_key: 'people.employee',
      label: '员工档案',
      kind: 'RESOURCE',
      responsibility: '维护员工档案',
      sort_order: 10,
      configured: true,
      operations: [
        { operation_key: 'read', label: '查看档案', configured: true, publication_state: 'ACTIVE', role_usage_count: 2 },
        { operation_key: 'create', label: '新增员工', configured: false, publication_state: 'ACTIVE', role_usage_count: 0 },
      ],
    },
    {
      permission_key: 'people.employee.detail',
      label: '员工档案详情',
      kind: 'RESOURCE',
      responsibility: '维护员工详情',
      sort_order: 20,
      configured: false,
      operations: [
        { operation_key: 'read', label: '查看详情', configured: false, publication_state: 'ACTIVE', role_usage_count: 0 },
      ],
    },
  ],
}

function mountView(): ReturnType<typeof mount> {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    uiBusinessPermissions: [{
      permission_key: 'platform.page-ui-permissions',
      page_code: 'system-pages',
      operations: ['read', 'create', 'update', 'delete'],
    }],
  })
  return mount(SystemPageUiPermissionsView, {
    props: { pageCode: 'hr-employees' },
    global: { plugins: [pinia, ElementPlus] },
    attachTo: document.body,
  })
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.put.mockReset()
  resource.get.mockResolvedValue(detail)
  resource.post.mockResolvedValue({ allowed: true, impact_hash: 'impact-hash-1', affected_role_count: 2, affected_roles: ['HR_ADMIN'] })
  resource.put.mockResolvedValue({ ...detail, catalog_version: 10 })
})

describe('system page UI permission route', () => {
  it('resolves the named child route with the page code and parent identity', () => {
    const resolved = router.resolve('/system/pages/hr-employees/permissions')

    expect(resolved.name).toBe('system-page-ui-permissions')
    expect(resolved.params.pageCode).toBe('hr-employees')
    expect(resolved.meta.pageCode).toBe('system-pages')
    expect(resolved.meta.navKey).toBe('system-pages')
    expect(resolved.matched.map((record) => record.name)).toContain('system-pages')
    expect(resolved.matched.at(-1)?.path).toBe('/system/pages/:pageCode/permissions')
  })
})

describe('system page UI permission administration', () => {
  it('hides the node editor when the UI read operation is absent even if the API capability exists', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    useSessionStore().$patch({ status: 'authenticated', capabilities: ['iam.permission.read'] })
    const wrapper = mount(SystemPageUiPermissionsView, {
      props: { pageCode: 'hr-employees' },
      global: { plugins: [pinia, ElementPlus] },
      attachTo: document.body,
    })
    await flushPromises()

    expect(resource.get).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="system-page-ui-permissions-view"]').text()).toContain('没有访问此页面的权限')
    wrapper.unmount()
  })

  it('loads the node snapshot and renders configured operations, state, and role usage', async () => {
    const wrapper = mountView()
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith('/v1/system/pages/hr-employees/ui-permissions')
    expect(wrapper.get('[data-testid="system-page-ui-permissions-view"]').text()).toContain('员工档案')
    expect(wrapper.get('[data-testid="system-page-ui-permissions-table"]').text()).toContain('查看档案')
    expect(wrapper.get('[data-testid="system-page-ui-permissions-table"]').text()).toContain('2 个角色')
    expect(wrapper.find('[data-testid="page-ui-permission-create"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('previews a reduction and submits the same complete permissions snapshot with impact hash', async () => {
    const wrapper = mountView()
    await flushPromises()

    await wrapper.get('[data-testid="page-ui-permission-edit-people.employee"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="page-ui-permission-operation-read"]').trigger('click')
    await wrapper.get('[data-testid="page-ui-permission-save"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith('/v1/system/authorization/preview-change', expect.objectContaining({
      change_type: 'UI_PERMISSION',
      catalog_version: 9,
      target: { page_code: 'hr-employees' },
      proposed: { permissions: [] },
    }), expect.objectContaining({ idempotencyKey: expect.any(String) }))
    expect(resource.put).toHaveBeenCalledWith('/v1/system/pages/hr-employees/ui-permissions', expect.objectContaining({
      expected_version: 9,
      catalog_version: 9,
      permissions: [],
      impact_hash: 'impact-hash-1',
      reason: '页面业务权限维护',
    }), expect.objectContaining({ idempotencyKey: expect.any(String) }))
    wrapper.unmount()
  })

  it('saves an edited operation label inside the complete permission snapshot', async () => {
    const wrapper = mountView()
    await flushPromises()

    await wrapper.get('[data-testid="page-ui-permission-edit-people.employee"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="page-ui-permission-operation-label-read"]').setValue('查看员工档案')
    await wrapper.get('[data-testid="page-ui-permission-save"]').trigger('click')
    await flushPromises()

    expect(resource.put).toHaveBeenCalledWith('/v1/system/pages/hr-employees/ui-permissions', expect.objectContaining({
      permissions: [expect.objectContaining({
        permission_key: 'people.employee',
        operations: [expect.objectContaining({ operation_key: 'read', label: '查看员工档案' })],
      })],
    }), expect.objectContaining({ idempotencyKey: expect.any(String) }))
    wrapper.unmount()
  })
})
