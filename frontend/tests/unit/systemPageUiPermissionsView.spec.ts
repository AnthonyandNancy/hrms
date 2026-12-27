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
    expect(wrapper.get('h1').classes()).toContain('visually-hidden')
    expect(wrapper.get('h1').text()).toBe('页面业务权限 · 员工档案')
    expect(wrapper.text()).not.toContain('页面编码：hr-employees · PAGE · ACTIVE')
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
    await wrapper.get('[data-testid="page-ui-permission-operation-remove-0"]').trigger('click')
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

  it('creates and saves a custom permission item with free-form key and operation rows', async () => {
    const created = {
      permission_key: 'synthetic.custom.ui',
      label: '自定义导出',
      kind: 'RESOURCE',
      origin: 'CUSTOM',
      responsibility: '导出合成数据',
      sort_order: 30,
      configured: true,
      operations: [
        { operation_key: 'export', label: '导出数据', configured: true, publication_state: 'ACTIVE', role_usage_count: 0 },
      ],
    }
    const persisted = {
      ...detail,
      catalog_version: 10,
      permissions: [...detail.permissions, created],
    }
    resource.get
      .mockResolvedValueOnce(detail)
      .mockImplementation(() => Promise.resolve(resource.put.mock.calls.length > 0 ? persisted : detail))
    resource.put.mockResolvedValue(persisted)

    const wrapper = mountView()
    await flushPromises()

    await wrapper.get('[data-testid="page-ui-permission-create"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="page-ui-permission-key"]').setValue('synthetic.custom.ui')
    await wrapper.get('[data-testid="page-ui-permission-label"]').setValue('自定义导出')
    await wrapper.get('[data-testid="page-ui-permission-responsibility"]').setValue('导出合成数据')
    await wrapper.get('[data-testid="page-ui-permission-operation-add"]').trigger('click')
    await wrapper.get('[data-testid="page-ui-permission-operation-key-0"]').setValue('export')
    await wrapper.get('[data-testid="page-ui-permission-operation-label-0"]').setValue('导出数据')
    await wrapper.get('[data-testid="page-ui-permission-save"]').trigger('click')
    await flushPromises()

    expect(resource.put).toHaveBeenCalledWith('/v1/system/pages/hr-employees/ui-permissions', expect.objectContaining({
      permissions: expect.arrayContaining([
        expect.objectContaining({
          permission_key: 'synthetic.custom.ui',
          label: '自定义导出',
          operations: [
            expect.objectContaining({ operation_key: 'export', label: '导出数据' }),
          ],
        }),
      ]),
    }), expect.objectContaining({ idempotencyKey: expect.any(String) }))
    expect(wrapper.get('[data-testid="system-page-ui-permissions-table"]').text()).toContain('自定义导出')
    wrapper.unmount()
  })

  it('blocks creation until a permission key and operation key are supplied', async () => {
    const wrapper = mountView()
    await flushPromises()

    await wrapper.get('[data-testid="page-ui-permission-create"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="page-ui-permission-save"]').trigger('click')
    await flushPromises()

    expect(resource.put).not.toHaveBeenCalled()
    await vi.waitFor(() => {
      expect(document.body.textContent ?? '').toContain('请输入权限键。')
      expect(document.body.textContent ?? '').toContain('新增权限项至少需要一个操作键。')
    })

    await wrapper.get('[data-testid="page-ui-permission-key"]').setValue('synthetic.custom.ui')
    await wrapper.get('[data-testid="page-ui-permission-save"]').trigger('click')
    await flushPromises()

    expect(resource.put).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="page-ui-permission-key"]').isVisible()).toBe(true)
    await vi.waitFor(() => {
      expect(document.body.textContent ?? '').toContain('新增权限项至少需要一个操作键。')
    })
    wrapper.unmount()
  })

  it('keeps the create dialog open when the refreshed list omits the new item', async () => {
    resource.get.mockResolvedValue(detail)
    resource.put.mockResolvedValue({ ...detail, catalog_version: 10 })

    const wrapper = mountView()
    await flushPromises()

    await wrapper.get('[data-testid="page-ui-permission-create"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="page-ui-permission-key"]').setValue('synthetic.custom.ui')
    await wrapper.get('[data-testid="page-ui-permission-label"]').setValue('自定义导出')
    await wrapper.get('[data-testid="page-ui-permission-operation-key-0"]').setValue('export')
    await wrapper.get('[data-testid="page-ui-permission-operation-label-0"]').setValue('导出数据')
    await wrapper.get('[data-testid="page-ui-permission-save"]').trigger('click')
    await flushPromises()

    expect(resource.put).toHaveBeenCalled()
    expect(wrapper.find('[data-testid="page-ui-permission-key"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="page-ui-permission-key"]').isVisible()).toBe(true)
    expect(document.body.textContent ?? '').toContain('刷新后的权限列表未包含目标权限项')
    expect(wrapper.get('[data-testid="system-page-ui-permissions-table"]').text()).not.toContain('自定义导出')
    wrapper.unmount()
  })

  it('shows custom item origin and the unbound-consumer warning', async () => {
    resource.get.mockResolvedValue({
      ...detail,
      permissions: [
        ...detail.permissions,
        {
          permission_key: 'synthetic.custom.ui',
          label: '自定义导出',
          kind: 'RESOURCE',
          origin: 'CUSTOM',
          responsibility: '导出合成数据',
          sort_order: 50,
          configured: true,
          operations: [
            { operation_key: 'export', label: '导出数据', configured: true, publication_state: 'ACTIVE', role_usage_count: 0 },
          ],
        },
      ],
    })
    const wrapper = mountView()
    await flushPromises()

    const table = wrapper.get('[data-testid="system-page-ui-permissions-table"]').text()
    expect(table).toContain('自定义')
    expect(table).toContain('需前端代码消费')
    wrapper.unmount()
  })

  it('saves an edited operation label inside the complete permission snapshot', async () => {
    const wrapper = mountView()
    await flushPromises()

    await wrapper.get('[data-testid="page-ui-permission-edit-people.employee"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="page-ui-permission-operation-label-0"]').setValue('查看员工档案')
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
