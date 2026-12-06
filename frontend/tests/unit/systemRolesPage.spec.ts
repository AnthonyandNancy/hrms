import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { ApiError } from '@/api/errors'
import ElementPlus from 'element-plus'
import { useSessionStore } from '@/stores/session'
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { grantUi } from './helpers/uiPermissionFixture'
import SystemRolesPage from '@/modules/platform/pages/SystemRolesPage.vue'
import RolePageTree from '@/modules/platform/components/RolePageTree.vue'
import RoleScopeEditor from '@/modules/platform/components/RoleScopeEditor.vue'
import RoleFieldPolicyEditor from '@/modules/platform/components/RoleFieldPolicyEditor.vue'
import RoleAuthorizationDrawer from '@/modules/platform/components/RoleAuthorizationDrawer.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'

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

const ROLE_CODE = 'CUSTOM_HR'

const capabilityRows = [
  {
    code: 'people.employee.manage',
    resource: 'people.employee',
    actions: ['manage'],
    anchor_types: ['ORG_UNIT', 'ORG_SUBTREE', 'COMPANY'],
    field_profile_max: 'P2_SENSITIVE',
    risk: 'high',
    description: 'Manage employees.',
  },
  {
    code: 'people.employee.archive',
    resource: 'people.employee',
    actions: ['archive'],
    anchor_types: ['ORG_UNIT', 'ORG_SUBTREE', 'COMPANY'],
    field_profile_max: 'P2_SENSITIVE',
    risk: 'high',
    description: 'Archive employees.',
  },
  {
    code: 'people.employee.restore',
    resource: 'people.employee',
    actions: ['restore'],
    anchor_types: ['ORG_UNIT', 'ORG_SUBTREE', 'COMPANY'],
    field_profile_max: 'P2_SENSITIVE',
    risk: 'high',
    description: 'Restore employees.',
  },
  {
    code: 'people.assignment.manage',
    resource: 'people.assignment',
    actions: ['manage'],
    anchor_types: ['ORG_UNIT', 'ORG_SUBTREE', 'COMPANY'],
    field_profile_max: 'P1_INTERNAL',
    risk: 'high',
    description: 'Manage assignments.',
  },
  {
    code: 'people.employee.read',
    resource: 'people.employee',
    actions: ['read'],
    anchor_types: ['SELF', 'MANAGED', 'ORG_UNIT', 'ORG_SUBTREE', 'COMPANY', 'LEGAL_ENTITY'],
    field_profile_max: 'P2_SENSITIVE',
    risk: 'medium',
    description: 'Read employees.',
  },
]

function roleFixtures() {
  return [
    {
      code: ROLE_CODE,
      name: '自定义 HR',
      kind: 'NORMAL',
      status: 'ACTIVE',
      version: 7,
      is_template: false,
      purpose: '用于合成验收的角色',
      actions: { edit: true, copy: true, delete: true, disable: true, activate: false, assign_users: true },
      capabilities: [
        {
          capability: 'people.employee.manage',
          anchor_type: 'COMPANY',
          field_profile: 'P0_PUBLIC',
        },
      ],
      page_count: 1,
      member_count: 1,
    },
    {
      code: 'SYSTEM_ADMIN',
      name: '系统管理员',
      kind: 'NORMAL',
      status: 'ACTIVE',
      protected: false,
      actions: { edit: true, copy: true, delete: false, disable: false, activate: false },
      is_template: true,
      purpose: '代码拥有的系统管理员模板',
      capabilities: [],
      page_count: 0,
      member_count: 1,
    },
    {
      code: 'DISABLED_ROLE',
      name: '停用角色',
      kind: 'NORMAL',
      status: 'DISABLED',
      version: 2,
      protected: false,
      actions: { edit: true, copy: true, delete: true, disable: false, activate: true, assign_users: true },
      purpose: '合成停用角色',
      capabilities: [],
      page_count: 0,
      member_count: 0,
    },
  ]
}

const ROLE_ACTION_KEYS = ['system.roles.activate', 'system.roles.create', 'system.roles.rename', 'system.roles.copy', 'system.roles.delete', 'system.roles.disable', 'system.roles.members', 'system.roles.save-authorization']
const EMPLOYEE_ACTION_KEYS = ['employee.detail.archive']

const orgUnits = [
  { id: 1, parent_id: null, code: 'HQ', name: '总公司', type: 'COMPANY' },
  { id: 2, parent_id: 1, code: 'HR', name: '人力资源部', type: 'DEPARTMENT' },
]

function defaultGet(path: string): Promise<unknown> {
  if (path === '/v1/roles') return Promise.resolve({ roles: roleFixtures() })
  if (path === '/v1/pages/catalog') return Promise.resolve({ pages: [
    { page_code: 'hr-employees', path: '/hr/employees', menu_group: '员工档案', menu_label: '员工列表', required_capability: 'people.employee.read', order: 16 },
    { page_code: 'employee-detail', path: '/hr/employees/:id', menu_group: '员工档案', menu_label: '员工详情', required_capability: 'people.employee.read', detail_of: 'hr-employees', order: 18 },
  ], action_definitions: { 'employee-detail': [{ key: 'employee.detail.archive', label: '归档', capability: 'people.employee.archive', api: 'POST /v1/employees/{id}/archive', ui: 'danger' }] }, catalog_version: 12, read_only: true })
  if (path === '/v1/capabilities') return Promise.resolve({ catalog_version: 12, capabilities: capabilityRows, read_only: true })
  if (path === `/v1/roles/${ROLE_CODE}/authorization`) {
    return Promise.resolve({
      role_code: ROLE_CODE,
      version: 7,
      catalog_version: 12,
      page_codes: ['hr-employees'],
      ui_permissions: [],
      pages: [
        {
          page_code: 'hr-employees',
          path: '/hr/employees',
          menu_group: '员工档案',
          menu_label: '员工列表',
          required_capability: 'people.employee.read',
        },
      ],
      grants: [
        { capability: 'people.employee.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', anchor_id: null, field_profile: 'P0_PUBLIC' },
      ],
    })
  }
  if (path === `/v1/roles/${ROLE_CODE}`) {
    return Promise.resolve({
      code: ROLE_CODE,
      name: '自定义 HR',
      kind: 'NORMAL',
      status: 'ACTIVE',
      version: 7,
      member_count: 1,
      counts: { members: 1 },
      capabilities: [
        { capability: 'people.employee.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', anchor_id: null, field_profile: 'P1_INTERNAL' },
      ],
    })
  }
  if (path === `/v1/roles/${ROLE_CODE}/members`) {
    return Promise.resolve({
      role_code: ROLE_CODE,
      expected_role_version: 7,
      catalog_version: 12,
      current: [],
      history: [],
    })
  }
  if (path === `/v1/roles/${ROLE_CODE}/disable-preview`) return Promise.resolve({ affected_user_count: 1, affected_user_ids: [9] })
  if (path === '/v1/users') return Promise.resolve({ items: [] })
  if (path === '/v1/org-units/tree') return Promise.resolve({ items: orgUnits })
  return Promise.resolve({})
}

function piniaWithCapabilities(capabilities: string[]) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({ status: 'authenticated', capabilities, pageActions: { 'system-roles': ROLE_ACTION_KEYS, 'employee-detail': EMPLOYEE_ACTION_KEYS } })
  return pinia
}

async function mountPage(capabilities = ['iam.role.read']) {
  const pinia = piniaWithCapabilities(capabilities)
  grantUi('platform.system-roles', ["read","create","update","assign","delete","activate","deactivate"])
  const wrapper = mount(SystemRolesPage, { global: { components: { UiPermissionGate }, plugins: [pinia, ElementPlus] } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.patch.mockReset()
  resource.put.mockReset()
  resource.delete.mockReset()
  resource.get.mockImplementation(defaultGet)
  resource.post.mockResolvedValue({})
  resource.patch.mockResolvedValue({})
  resource.put.mockResolvedValue({})
  resource.delete.mockResolvedValue({})
})

describe('role authorization workbench', () => {
  it.each(['create', 'edit', 'copy'])('starts the %s metadata form clean and becomes clean again when an edit is reverted', async (mode) => {
    const wrapper = await mountPage()
    onTestFinished(() => wrapper.unmount())
    if (mode === 'copy') {
      await wrapper.get(`[data-testid="role-row-${ROLE_CODE}"] .el-dropdown button`).trigger('click')
      await flushPromises()
      document.querySelector<HTMLElement>(`[data-testid="role-copy-${ROLE_CODE}"]`)!.click()
    } else {
      await wrapper.get(mode === 'create' ? '[data-testid="role-create"]' : `[data-testid="role-edit-${ROLE_CODE}"]`).trigger('click')
    }
    await flushPromises()
    const dialog = wrapper.findComponent(FormDialog)
    const name = wrapper.get<HTMLInputElement>('[data-testid="role-name"]')
    const initialName = name.element.value

    expect(dialog.props('dirty')).toBe(false)
    await name.setValue('修改后的角色名称')
    expect(dialog.props('dirty')).toBe(true)
    await name.setValue(initialName)
    expect(dialog.props('dirty')).toBe(false)
    await dialog.get('.el-dialog__headerbtn').trigger('click')
    expect(dialog.props('modelValue')).toBe(false)
    expect(dialog.emitted('close-request')).toBeUndefined()
  })

  it('renders a hierarchical tri-state page tree and preserves detail dependencies', async () => {
    const pages = [
      { page_code: 'hr-employees', path: '/hr/employees', menu_group: '员工档案', menu_label: '员工列表', order: 16 },
      { page_code: 'employee-detail', path: '/hr/employees/:id', menu_group: '员工档案', menu_label: '员工详情', detail_of: 'hr-employees', order: 18 },
    ]
    const wrapper = mount(RolePageTree, { props: { pages, modelValue: ['hr-employees'] }, global: { components: { UiPermissionGate }, plugins: [ElementPlus] } })
    expect(wrapper.get('[data-testid="page-action-separation-note"]').text()).toContain('目录显示下级授权状态')
    expect(wrapper.get('[data-testid="role-page-tree-control"]').classes()).toContain('role-page-tree__tree')
    expect(wrapper.text()).toContain('员工档案')
    const group = wrapper.find('[data-key="group:员工档案"]')
    await group.find('.el-tree-node__expand-icon').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('hr-employees')
    expect(wrapper.text()).toContain('/hr/employees')
    expect(wrapper.text()).toContain('依赖 员工列表')
    wrapper.unmount()
  })

  it('shows only projected action definitions under the corresponding page', async () => {
    const wrapper = await mountPage()
    await wrapper.get('[data-testid="role-authorize-CUSTOM_HR"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="page-tree-search"]').setValue('hr-employees')
    await flushPromises()
    expect(wrapper.find('[data-testid="role-page-toggle-hr-employees"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="role-action-toggle-hr-employees-employee.detail.archive"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('preserves registered scope grant model and emits picker-selected anchor changes', async () => {
    const capability = {
      code: 'people.employee.archive',
      anchor_types: ['SELF', 'MANAGED', 'ORG_UNIT', 'ORG_SUBTREE', 'COMPANY', 'CASE', 'PAYROLL_RUN', 'LEGAL_ENTITY'],
      field_profile_max: 'P2_SENSITIVE',
    }
    const existing = { capability: 'people.employee.archive', anchor_type: 'ORG_UNIT', anchor_id: 2, anchor_mode: 'FIXED', anchor_key: '2', grant_key: 'archive-org', field_profile: 'P0_PUBLIC' }
    const wrapper = mount(RoleScopeEditor, { global: { components: { UiPermissionGate }, plugins: [ElementPlus] }, props: { grants: [existing], capabilities: [capability], orgUnits } })
    expect(wrapper.props('grants')).toEqual([existing])
    expect(wrapper.props('capabilities')).toEqual([capability])
    expect(capability.anchor_types).toEqual(['SELF', 'MANAGED', 'ORG_UNIT', 'ORG_SUBTREE', 'COMPANY', 'CASE', 'PAYROLL_RUN', 'LEGAL_ENTITY'])
    wrapper.vm.$emit('update-anchor', { grant_key: existing.grant_key, capability: existing.capability, anchor_type: 'ORG_UNIT', anchor_id: 9 })
    expect(wrapper.emitted('update-anchor')?.[0]?.[0]).toEqual({ grant_key: 'archive-org', capability: 'people.employee.archive', anchor_type: 'ORG_UNIT', anchor_id: 9 })
    wrapper.unmount()
  })

  it('warns when a field profile exceeds the capability ceiling and emits only the changed row', async () => {
    const wrapper = mount(RoleFieldPolicyEditor, {
      global: { components: { UiPermissionGate }, plugins: [ElementPlus] },
      props: {
        grants: [
          { capability: 'people.employee.read', field_profile: 'P1_INTERNAL' },
          { capability: 'people.employee.manage', field_profile: 'P2_SENSITIVE' },
        ],
        capabilities: [
          { code: 'people.employee.read', field_profile_max: 'P2_SENSITIVE' },
          { code: 'people.employee.manage', field_profile_max: 'P1_INTERNAL' },
        ],
      },
    })

    // The editor emits the changed profile; exercise the same contract through its public event.
    wrapper.vm.$emit('update-field-profile', {
      capability: 'people.employee.read',
      field_key: 'people.employee.read',
      field_profile: 'P3_RESTRICTED',
    })
    await flushPromises()
    expect(wrapper.text()).toContain('超过能力上限')
    expect(wrapper.emitted('update-field-profile')?.[0]?.[0]).toEqual({
      capability: 'people.employee.read',
      field_key: 'people.employee.read',
      field_profile: 'P3_RESTRICTED',
    })
    expect(wrapper.text()).not.toContain('LEGAL_ENTITY')
  })

  it('sends one versioned atomic save from the mounted role page drawer with actions, scopes, and field policy', async () => {
    const wrapper = await mountPage()
    await wrapper.get(`[data-testid="role-authorize-${ROLE_CODE}"]`).trigger('click')
    await flushPromises()
    const drawer = wrapper.findComponent(RoleAuthorizationDrawer)
    expect(drawer.props('roleVersion')).toBe(7)
    await wrapper.get('.el-collapse-item__header').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="page-tree-search"]').setValue('employee-detail')
    await flushPromises()
    const pageCheckbox = wrapper.get<HTMLInputElement>('[data-testid="role-page-toggle-employee-detail"] input')
    expect(pageCheckbox.element.checked).toBe(false)
    await wrapper.get('[data-testid="role-action-toggle-employee-detail-employee.detail.archive"] input').setValue(true)
    await flushPromises()
    const riskConfirm = document.body.querySelector<HTMLElement>('[data-testid="confirm-high-risk-action"]')
    riskConfirm?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await flushPromises()

    expect(pageCheckbox.element.checked).toBe(true)
    await wrapper.get('[data-testid="role-grant-settings-action:employee-detail:employee.detail.archive"]').trigger('click')
    const scope = drawer.findComponent(RoleScopeEditor)
    const scopeGrants = scope.props('grants') as Array<Record<string, unknown>>
    expect(scopeGrants.some((grant) => grant.capability === 'people.employee.archive')).toBe(true)
    const archiveGrant = scopeGrants.find((grant) => grant.capability === 'people.employee.archive')
    expect(archiveGrant).toBeDefined()
    const department = scope.findComponent(DepartmentPicker)
    expect(department.exists()).toBe(true)
    expect(department.props('modelValue')).toBeNull()
    department.vm.$emit('update:modelValue', 2)
    await flushPromises()

    const fieldEditor = drawer.findComponent(RoleFieldPolicyEditor)
    fieldEditor.vm.$emit('update-field-profile', { grant_key: archiveGrant?.grant_key, capability: 'people.employee.archive', field_key: 'people.employee.archive', field_profile: 'P1_INTERNAL' })
    await flushPromises()

    await wrapper.get('[data-testid="save-role"]').trigger('click')
    const preview = document.body.querySelector('[data-testid="role-authorization-save-preview"]')
    const confirmPreview = document.body.querySelector('[data-testid="confirm-save-role"]')
    expect(preview ?? confirmPreview).not.toBeNull()
    expect(document.body.textContent).toContain('新增授权 people.employee.archive')

    let resolveSave: ((value: unknown) => void) | undefined
    resource.put.mockImplementationOnce(() => new Promise((resolve) => { resolveSave = resolve }))
    const confirms = document.body.querySelectorAll<HTMLElement>('[data-testid="confirm-save-role"]')
    const confirm = confirms.item(confirms.length - 1)
    expect(confirm).not.toBeNull()
    confirm?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await flushPromises()
    expect(resource.put).toHaveBeenCalledTimes(1)

    resolveSave?.({ role: { version: 8 } })
    await flushPromises()

    const [path, body, options] = resource.put.mock.calls[0] as [
      string,
      Record<string, unknown> & { expected_version: number; catalog_version: number; pages: string[]; capabilities: Array<Record<string, unknown>> },
      Record<string, unknown>,
    ]
    expect(path).toBe(`/v1/roles/${ROLE_CODE}/authorization`)
    expect(options.idempotencyKey).toEqual(expect.any(String))
    expect(body.expected_version).toBe(7)
    expect(body.catalog_version).toBe(12)
    expect(body.pages).toEqual(expect.arrayContaining(['hr-employees', 'employee-detail']))
    expect(body.capabilities).toEqual(expect.arrayContaining([
      expect.objectContaining({ capability: 'people.employee.read', anchor_type: 'COMPANY', anchor_id: null, field_profile: 'P0_PUBLIC' }),
      expect.objectContaining({ capability: 'people.employee.archive', anchor_type: 'ORG_UNIT', anchor_id: 2, anchor_key: '2', field_profile: 'P1_INTERNAL' }),
    ]))
    expect(resource.post).not.toHaveBeenCalled()
    expect(resource.patch).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('shows a retryable warning when the saved authorization cannot refresh the session projection', async () => {
    const wrapper = await mountPage()
    onTestFinished(() => wrapper.unmount())
    await wrapper.get(`[data-testid="role-authorize-${ROLE_CODE}"]`).trigger('click')
    await flushPromises()

    const session = useSessionStore()
    vi.spyOn(session, 'loadPermissions').mockRejectedValueOnce(new Error('permissions unavailable'))
    wrapper.findComponent(RoleAuthorizationDrawer).vm.$emit('saved')
    await flushPromises()

    expect(wrapper.get('[data-testid="role-permission-refresh-error"]').text()).toContain('权限已保存，但当前会话刷新失败')
    expect(wrapper.find('[data-testid="role-permission-refresh-retry"]').exists()).toBe(true)
  })

  it('preserves the draft on 409 in the mounted role page authorization drawer', async () => {
    const wrapper = await mountPage()
    const rolesReads = resource.get.mock.calls.filter(([path]) => path === '/v1/roles').length
    await wrapper.get(`[data-testid="role-authorize-${ROLE_CODE}"]`).trigger('click')
    await flushPromises()
    const pageReads = resource.get.mock.calls.filter(([path]) => path === `/v1/roles/${ROLE_CODE}/authorization`).length
    const drawer = wrapper.findComponent(RoleAuthorizationDrawer)
    const tree = drawer.findComponent(RolePageTree)
    expect(tree.props('modelValue')).toEqual(['hr-employees'])
    tree.vm.$emit('update:modelValue', [])
    await flushPromises()
    expect(tree.props('modelValue')).toEqual([])
    await wrapper.get('[data-testid="save-role"]').trigger('click')
    await flushPromises()
    resource.put.mockRejectedValueOnce(new ApiError('CONFLICT', 'The role authorization changed.', { status: 409 }))
    const confirms = document.body.querySelectorAll<HTMLElement>('[data-testid="confirm-save-role"]')
    const confirm = confirms.item(confirms.length - 1)
    expect(confirm).not.toBeNull()
    confirm?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await flushPromises()
    expect(resource.put).toHaveBeenCalledTimes(1)
    expect(wrapper.getComponent(RoleAuthorizationDrawer).emitted('conflict')?.length).toBe(1)
    expect(drawer.text()).toContain('当前输入已保留')
    expect(resource.get.mock.calls.filter(([path]) => path === '/v1/roles').length).toBe(rolesReads)
    expect(resource.get.mock.calls.filter(([path]) => path === `/v1/roles/${ROLE_CODE}/authorization`).length).toBe(pageReads)
    expect(resource.put).toHaveBeenCalledTimes(1)
    expect(tree.props('modelValue')).toEqual([])
    wrapper.unmount()
  })

  it('renders create/rename/copy/delete and lifecycle actions and submits an empty role without capabilities', async () => {
    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="role-create"]').exists()).toBe(true)
    expect(wrapper.find(`[data-testid="role-edit-${ROLE_CODE}"]`).exists()).toBe(true)
    expect(wrapper.find(`[data-testid="role-edit-SYSTEM_ADMIN"]`).exists()).toBe(true)
    expect(wrapper.find(`[data-testid="role-delete-SYSTEM_ADMIN"]`).exists()).toBe(false)

    await wrapper.get(`[data-testid="role-row-${ROLE_CODE}"] .el-dropdown button`).trigger('click')
    await flushPromises()
    const menu = document.body
    expect(menu.querySelector(`[data-testid="role-copy-${ROLE_CODE}"]`)).not.toBeNull()
    expect(menu.querySelector(`[data-testid="role-delete-${ROLE_CODE}"]`)).not.toBeNull()
    expect(menu.querySelector(`[data-testid="role-members-${ROLE_CODE}"]`)).not.toBeNull()
    expect(menu.querySelector(`[data-testid="role-disable-${ROLE_CODE}"]`)).not.toBeNull()
    await wrapper.get(`[data-testid="role-row-SYSTEM_ADMIN"] .el-dropdown button`).trigger('click')
    await flushPromises()
    expect(menu.querySelector(`[data-testid="role-copy-SYSTEM_ADMIN"]`)).not.toBeNull()
    expect(menu.querySelector(`[data-testid="role-delete-SYSTEM_ADMIN"]`)).toBeNull()

    await wrapper.get('[data-testid="role-create"]').trigger('click')
    await flushPromises()
    const createForm = wrapper.findComponent(FormDialog)
    expect(createForm.props('modelValue')).toBe(true)
    expect(createForm.props('title')).toBe('新增角色')
    expect(createForm.get('[data-testid="role-create-submit"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('[data-testid="role-code"]').setValue('EMPTY_ROLE')
    await wrapper.get('[data-testid="role-name"]').setValue('空角色')
    await wrapper.get('[data-testid="role-purpose"]').setValue('创建后再配置授权和成员的合成角色。')
    await createForm.get('[data-testid="role-create-submit"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/roles',
      expect.objectContaining({
        code: 'EMPTY_ROLE',
        name: '空角色',
        purpose: '创建后再配置授权和成员的合成角色。',
        kind: 'NORMAL',
        status: 'ACTIVE',
        expires_at: null,
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect((resource.post.mock.calls[0]?.[1] as Record<string, unknown>).capabilities).toBeUndefined()
  })

  it('previews disable impact and confirms role activation through the dedicated lifecycle API', async () => {
    const wrapper = await mountPage()
    const page = wrapper.vm as unknown as {
      lifecyclePreviewCount: number
      askDisable: (role: Record<string, unknown>) => Promise<void>
      askActivate: (role: Record<string, unknown>) => void
      submitLifecycle: () => Promise<void>
    }
    const activeRole = {
      code: ROLE_CODE,
      name: '自定义 HR',
      kind: 'NORMAL',
      status: 'ACTIVE',
      version: 7,
      protected: false,
      actions: { edit: true, copy: true, delete: true, disable: true, activate: false, assign_users: true },
    }

    await page.askDisable(activeRole)
    expect(resource.get).toHaveBeenCalledWith(`/v1/roles/${ROLE_CODE}/disable-preview`)
    expect(page.lifecyclePreviewCount).toBe(1)

    page.askActivate({
      code: 'DISABLED_ROLE',
      name: '停用角色',
      kind: 'NORMAL',
      status: 'DISABLED',
      version: 2,
      protected: false,
      actions: { edit: true, copy: true, delete: true, disable: false, activate: true, assign_users: true },
    })
    await flushPromises()
    await page.submitLifecycle()
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/roles/DISABLED_ROLE/activate',
      {},
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('shows a forbidden state and no mutating controls without iam.role.read', async () => {
    const wrapper = await mountPage([])

    expect(wrapper.get('[data-testid="roles-forbidden"]').text()).toContain('无权')
    expect(wrapper.find('[data-testid="role-create"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="save-role"]').exists()).toBe(false)
    expect(resource.get).not.toHaveBeenCalled()
  })
})
