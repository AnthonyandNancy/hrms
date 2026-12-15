import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ElementPlus, { ElMessage } from 'element-plus'
import { defineComponent, h } from 'vue'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { grantUi } from './helpers/uiPermissionFixture'
import SystemUsersPage from '@/modules/platform/pages/SystemUsersPage.vue'
import DataTable from '@/components/DataTable.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'

const resourceGet = vi.fn()
const resourcePost = vi.fn()
const resourcePatch = vi.fn()
const resourceDelete = vi.fn()
const resourcePut = vi.fn()

vi.mock('@/api/resourceClient', () => ({
  resourceGet: (...args: unknown[]) => resourceGet(...args),
  resourcePost: (...args: unknown[]) => resourcePost(...args),
  resourcePatch: (...args: unknown[]) => resourcePatch(...args),
  resourceDelete: (...args: unknown[]) => resourceDelete(...args),
  resourcePut: (...args: unknown[]) => resourcePut(...args),
}))

const users = [
  {
    id: 12,
    username: 'alice.synthetic',
    display_name: '爱丽丝（合成）',
    email: 'alice.synthetic@example.test',
    status: 'ACTIVE',
    is_privileged: false,
    mfa_enrolled: true,
    auth_version: 3,
    last_login_at: '2026-11-25T02:10:00Z',
    roles: [{ role_code: 'HR_SPECIALIST', valid_from: '2026-01-01', valid_to: '2027-01-01' }],
    employment_binding: {
      employment_id: 88,
      employee_no: 'E1001',
      person_name: '爱丽丝（合成）',
    },
  },
]

const fixedScope = { mode: 'FIXED', anchors: [{ anchor_type: 'COMPANY', anchor_id: null, label: 'COMPANY' }] }
const roles = [
  { code: 'HR_SPECIALIST', name: '人事专员', status: 'ACTIVE', actions: { assign_users: true }, last_superadmin_safe: { can_assign_users: true }, scope: fixedScope },
  { code: 'HR_ADMIN', name: '人事管理员', status: 'ACTIVE', actions: { assign_users: true }, last_superadmin_safe: { can_assign_users: true }, scope: fixedScope },
  { code: 'PAYROLL_SPECIALIST', name: '薪酬专员', status: 'ACTIVE', actions: { assign_users: true }, last_superadmin_safe: { can_assign_users: true }, scope: fixedScope },
]

const preview = {
  user: { id: 12, username: 'alice.synthetic' },
  roles: [{ code: 'HR_SPECIALIST', name: '人事专员', valid_from: '2026-01-01', valid_to: null }],
  grants: [
    {
      capability: 'people.employee.read', anchor_type: 'COMPANY', anchor_id: null,
      field_profile: 'P1_INTERNAL', purpose_code: 'HR_SPECIALIST', valid_from: '2026-01-01', valid_to: null,
      source_role: 'HR_SPECIALIST', source_binding_key: 'role:HR_SPECIALIST',
    },
    {
      capability: 'people.employee.manage', anchor_type: 'COMPANY', anchor_id: null,
      field_profile: 'P2_SENSITIVE', purpose_code: 'HR_SPECIALIST', valid_from: '2026-01-01', valid_to: null,
      source_role: 'HR_SPECIALIST', source_binding_key: 'role:HR_SPECIALIST',
    },
    {
      capability: 'time.leave.read', anchor_type: 'SELF', anchor_id: null,
      field_profile: 'P1_INTERNAL', purpose_code: 'HR_SPECIALIST', valid_from: '2026-01-01', valid_to: null,
      source_role: 'HR_SPECIALIST', source_binding_key: 'role:HR_SPECIALIST',
    },
  ],
  pages: [
    {
      page_code: 'hr-employees',
      path: '/hr/employees',
      menu_label: '员工列表',
      required_capability: 'people.employee.read',
      field_profile_max: 'P2_SENSITIVE',
    },
  ],
  actions: [
    {
      capability: 'people.employee.read', anchor_type: 'COMPANY', anchor_id: null,
      field_profile: 'P1_INTERNAL', purpose_code: 'HR_SPECIALIST', valid_from: '2026-01-01', valid_to: null,
      source_role: 'HR_SPECIALIST', source_binding_key: 'role:HR_SPECIALIST',
    },
    {
      capability: 'people.employee.manage', anchor_type: 'COMPANY', anchor_id: null,
      field_profile: 'P2_SENSITIVE', purpose_code: 'HR_SPECIALIST', valid_from: '2026-01-01', valid_to: null,
      source_role: 'HR_SPECIALIST', source_binding_key: 'role:HR_SPECIALIST',
    },
    {
      capability: 'time.leave.read', anchor_type: 'SELF', anchor_id: null,
      field_profile: 'P1_INTERNAL', purpose_code: 'HR_SPECIALIST', valid_from: '2026-01-01', valid_to: null,
      source_role: 'HR_SPECIALIST', source_binding_key: 'role:HR_SPECIALIST',
    },
  ],
  action_codes: ['people.employee.read', 'people.employee.manage', 'time.leave.read'],
  field_capabilities: ['P1_INTERNAL', 'P2_SENSITIVE'],
  scope_labels: [
    { anchor_type: 'COMPANY', label: '本公司' },
    { anchor_type: 'SELF', label: '仅本人' },
  ],
  denied: [{ page_code: 'payroll', path: '/payroll', reason: 'PAGE_NOT_GRANTED' }],
  wildcard: false,
}

const ALL_CAPABILITIES = ['iam.user.read', 'iam.user.manage', 'iam.role.read', 'people.employee.read']
const ALL_USER_ACTION_KEYS = [
  'system.users.assign.roles',
  'system.users.create',
  'system.users.edit',
  'system.users.disable',
  'system.users.enable',
  'system.users.reset-password',
  'system.users.revoke-sessions',
]

// Overlays need a teleport-free DOM in jsdom. These stubs expose the same
// slot contract as the real components so user-visible behavior stays testable.
// eslint-disable-next-line vue/one-component-per-file -- jsdom overlay harness, not an SFC.
const FormDrawerStub = defineComponent({
  props: { modelValue: Boolean, title: String },
  emits: ['update:modelValue', 'confirm'],
  setup(props, { emit, slots }) {
    return () =>
      props.modelValue
        ? h('div', { 'data-testid': 'form-drawer-stub' }, [
            h('h2', props.title),
            slots.default?.(),
            slots.footer?.({ cancel: () => emit('update:modelValue', false) })
              ?? h('button', { type: 'button', onClick: () => emit('confirm') }, '保存'),
          ])
        : null
  },
})

// eslint-disable-next-line vue/one-component-per-file -- jsdom overlay harness, not an SFC.
const OverlayStub = defineComponent({
  props: { modelValue: Boolean, title: String },
  emits: ['update:modelValue', 'close'],
  setup(props, { slots }) {
    return () =>
      props.modelValue
        ? h('div', { class: 'el-overlay-stub', role: 'dialog' }, [
            h('h2', props.title),
            slots.default?.(),
            slots.footer?.(),
          ])
        : null
  },
})

function sessionWith(capabilities: string[]): void {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    capabilities,
    pageActions: { 'system-users': capabilities.includes('iam.user.manage') ? ALL_USER_ACTION_KEYS : [] },
    principal: { userId: 1, tenantTimezone: 'Asia/Shanghai' } as never,
  })
}

beforeEach(() => {
  resourceGet.mockReset()
  resourcePost.mockReset()
  resourcePatch.mockReset()
  resourceDelete.mockReset()
  resourcePut.mockReset()
  resourceGet.mockImplementation((path: string) => {
    if (path === '/v1/users') return Promise.resolve({ items: users, page: 1, page_size: 20, total: 1 })
    if (path === '/v1/users/12/role-bindings') return Promise.resolve({
      user: { id: 12, username: 'alice.synthetic', display_name: '爱丽丝（合成）' },
      expected_version: 3, catalog_version: 12,
      current: users[0]!.roles.map((role, index) => ({ binding_id: `01JROLE0000000000000000000${index + 1}`, auth_version: 3, role_code: role.role_code, role_name: '人事专员', state: 'ACTIVE', scope: fixedScope, valid_from: role.valid_from, valid_to: role.valid_to, granted_by: 1, reason: '合成', source: 'USER_ROLE', row_version: 3 })),
      history: [],
      validity_limits: roles.map((role) => ({ role_code: role.code, valid_from: '2026-11-23', max_valid_to: '2029-12-31', unbounded_allowed: false, assignable: true, reason: null })),
    })
    if (path === '/v1/roles') return Promise.resolve({ roles })
    if (path === '/v1/users/12/permissions-preview') return Promise.resolve(preview)
    if (path === '/v1/employees') {
      return Promise.resolve({ items: [{ employment_id: 88, employee_no: 'E1001', person_name: '爱丽丝（合成）' }] })
    }
    return Promise.resolve({})
  })
  resourcePost.mockResolvedValue({})
  resourcePatch.mockResolvedValue({})
  resourceDelete.mockResolvedValue({})
  resourcePut.mockResolvedValue({})
})

async function mountPage(capabilities = ALL_CAPABILITIES, realPagination = false) {
  sessionWith(capabilities)
  grantUi('platform.system-users', ["read","create","update","assign","activate","deactivate","reset_password","revoke_sessions"])
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/login', name: 'login', component: { template: '<div />' } },
      { path: '/system/users', name: 'system-users', component: { template: '<div />' } },
    ],
  })
  await router.push('/system/users')
  await router.isReady()
  const wrapper = mount(SystemUsersPage, {
    global: {
      components: { UiPermissionGate }, plugins: [ElementPlus, router],
      stubs: {
        ElDialog: OverlayStub,
        ElPagination: !realPagination,
        FormDrawer: FormDrawerStub,
        DepartmentPicker: true,
        CasePicker: true,
        PayrollRunPicker: true,
      },
    },
  })
  await flushPromises()
  return wrapper
}


async function selectRoles(wrapper: Awaited<ReturnType<typeof mountPage>>, codes: string[]) {
  const host = wrapper.find('[data-testid="role-select"]')
  expect(host.exists()).toBe(true)
  const select = host.findComponent({ name: 'ElSelect' })
  expect(select.exists()).toBe(true)
  select.vm.$emit('update:modelValue', codes)
  select.vm.$emit('change', codes)
  await flushPromises()
}

/** Element Plus teleports its dropdown; rows are counted from the actual binding table. */
function bindingRows(wrapper: Awaited<ReturnType<typeof mountPage>>) {
  return wrapper.get('[data-testid="role-binding-table"]').findAll('tbody tr')
}

function limitsFor(codes: string[]) {
  return codes.map((roleCode) => ({ role_code: roleCode, valid_from: '2026-11-23', max_valid_to: '2029-12-31', unbounded_allowed: true, assignable: true, reason: null }))
}

function roleOptions(wrapper: Awaited<ReturnType<typeof mountPage>>) {
  const options = wrapper.findAllComponents({ name: 'ElOption' })
  return new Map(options.map((option) => [String(option.props('value')), option]))
}

function buttonByText(wrapper: Awaited<ReturnType<typeof mountPage>>, text: string) {
  const button = wrapper.findAll('button').find((candidate) => candidate.text().trim() === text)
  if (button === undefined) throw new Error(`Button not found: ${text}`)
  return button
}

  it('hides system user writes when only the entry is granted', async () => {
    const wrapper = await mountPage()
    grantUi('platform.system-users', ['read'])
    await flushPromises()
    expect(wrapper.find('[data-testid="user-create"]').exists()).toBe(false)
    expect(wrapper.find('.el-table__body [data-testid="assign-roles"]').exists()).toBe(false)
    wrapper.unmount()
  })

describe('system users permissions management', () => {
  it('assigns a role through the multi-select with no business scope input', async () => {
    resourceGet.mockImplementation((path: string) => {
      if (path === '/v1/users') return Promise.resolve({ items: users, page: 1, page_size: 20, total: 1 })
      if (path === '/v1/roles') return Promise.resolve({ roles: [{ code: 'GLOBAL_ZERO_CATALOG', name: '零版本全局角色', status: 'ACTIVE', actions: { assign_users: true }, last_superadmin_safe: { can_assign_users: true }, scope: fixedScope }] })
      if (path === '/v1/users/12/role-bindings') return Promise.resolve({ user: { id: 12, username: 'alice.synthetic', display_name: '爱丽丝（合成）' }, expected_version: 3, catalog_version: 0, current: [], history: [], validity_limits: limitsFor(['GLOBAL_ZERO_CATALOG']) })
      return Promise.resolve({})
    })
    const wrapper = await mountPage()
    await wrapper.find('.el-table__body [data-testid="assign-roles"]').trigger('click')
    await flushPromises()
    await selectRoles(wrapper, ['GLOBAL_ZERO_CATALOG'])
    expect(bindingRows(wrapper)).toHaveLength(1)
    expect(wrapper.text()).not.toContain('业务范围')
    await wrapper.get('[data-testid="role-reason"]').setValue('使用零版本目录')
    await buttonByText(wrapper, '保存').trigger('click')
    await flushPromises()
    expect(resourcePut).toHaveBeenCalledWith('/v1/users/12/role-bindings', expect.objectContaining({
      expected_version: 3,
      catalog_version: 0,
      bindings: [expect.objectContaining({ role_code: 'GLOBAL_ZERO_CATALOG', valid_from: expect.any(String), valid_to: '2029-12-31' })],
    }), expect.any(Object))
    const payload = resourcePut.mock.calls[0]?.[1]
    expect(JSON.stringify(payload)).not.toContain('parameters')
    wrapper.unmount()
  })

  it('assigns multiple roles without displaying business scope and sends only the relationship', async () => {
    resourceGet.mockImplementation((path: string) => {
      if (path === '/v1/users') return Promise.resolve({ items: users, page: 1, page_size: 20, total: 1 })
      if (path === '/v1/roles') return Promise.resolve({ roles: [
        { code: 'MULTI_SCOPE', name: '合成多范围角色', status: 'ACTIVE', actions: { assign_users: true }, last_superadmin_safe: { can_assign_users: true }, scope: { mode: 'FIXED', anchors: [
          { anchor_type: 'ORG_UNIT', anchor_id: 21, label: 'ORG_UNIT #21' },
          { anchor_type: 'ORG_SUBTREE', anchor_id: 35, label: 'ORG_SUBTREE #35' },
        ] } },
        { code: 'DYNAMIC_SCOPE', name: '动态范围角色', status: 'ACTIVE', actions: { assign_users: true }, last_superadmin_safe: { can_assign_users: true }, scope: { mode: 'DYNAMIC', anchors: [{ anchor_type: 'CASE', anchor_id: null, label: 'assigned_case' }] } },
      ] })
      if (path === '/v1/users/12/role-bindings') return Promise.resolve({
        user: { id: 12, username: 'alice.synthetic', display_name: '爱丽丝（合成）' }, expected_version: 3, catalog_version: 12, current: [], history: [],
        validity_limits: limitsFor(['MULTI_SCOPE', 'DYNAMIC_SCOPE']),
      })
      return Promise.resolve({})
    })
    const wrapper = await mountPage()
    await wrapper.find('.el-table__body [data-testid="assign-roles"]').trigger('click')
    await flushPromises()
    await selectRoles(wrapper, ['MULTI_SCOPE', 'DYNAMIC_SCOPE'])
    expect(bindingRows(wrapper)).toHaveLength(2)
    expect(wrapper.text()).not.toContain('业务范围')
    expect(wrapper.findAll('[data-testid^="binding-scope-summary-"]')).toHaveLength(0)
    expect(wrapper.findAllComponents({ name: 'DepartmentPicker' })).toHaveLength(0)
    expect(wrapper.findAllComponents({ name: 'CasePicker' })).toHaveLength(0)
    await wrapper.get('[data-testid="role-reason"]').setValue('多范围角色只分配关系')
    await buttonByText(wrapper, '保存').trigger('click')
    await flushPromises()
    const payload = resourcePut.mock.calls[0]?.[1]
    expect(payload.bindings.map((row: { role_code: string }) => row.role_code)).toEqual(['MULTI_SCOPE', 'DYNAMIC_SCOPE'])
    expect(JSON.stringify(payload)).not.toContain('parameters')
    wrapper.unmount()
  })

  it('lists only roles the server marks assignable and explains the rest', async () => {
    resourceGet.mockImplementation((path: string) => {
      if (path === '/v1/users') return Promise.resolve({ items: users, page: 1, page_size: 20, total: 1 })
      if (path === '/v1/roles') return Promise.resolve({ roles: [
        { code: 'DISABLED_ROLE', name: '停用角色', status: 'DISABLED', actions: { assign_users: false }, last_superadmin_safe: { can_assign_users: false } },
        { code: 'PROTECTED_ROLE', name: '受保护角色', status: 'ACTIVE', actions: { assign_users: false }, last_superadmin_safe: { can_assign_users: false } },
        { code: 'VALID_SCOPE', name: '有效范围', status: 'ACTIVE', actions: { assign_users: true }, last_superadmin_safe: { can_assign_users: true }, scope: fixedScope },
      ] })
      if (path === '/v1/users/12/role-bindings') return Promise.resolve({ user: { id: 12, username: 'alice.synthetic', display_name: '爱丽丝（合成）' }, expected_version: 3, catalog_version: 12, current: [], history: [], validity_limits: limitsFor(['VALID_SCOPE', 'FIXED_ONLY']) })
      return Promise.resolve({})
    })
    const wrapper = await mountPage()
    await wrapper.find('.el-table__body [data-testid="assign-roles"]').trigger('click')
    await flushPromises()
    const byCode = roleOptions(wrapper)
    expect(byCode.get('DISABLED_ROLE')?.props('disabled')).toBe(true)
    expect(byCode.get('PROTECTED_ROLE')?.props('disabled')).toBe(true)
    expect(byCode.get('VALID_SCOPE')?.props('disabled')).toBe(false)
    expect(wrapper.vm).toBeDefined()

    await selectRoles(wrapper, ['VALID_SCOPE'])
    await wrapper.get('[data-testid="role-reason"]').setValue('只保存可分配角色')
    await buttonByText(wrapper, '保存').trigger('click')
    await flushPromises()
    expect(resourcePut).toHaveBeenCalledTimes(1)
    expect(resourcePut.mock.calls[0]?.[1].bindings).toEqual([expect.objectContaining({ role_code: 'VALID_SCOPE' })])
    wrapper.unmount()
  })

  it('does not offer a role the server cannot assign', async () => {
    resourceGet.mockImplementation((path: string) => {
      if (path === '/v1/users') return Promise.resolve({ items: users, page: 1, page_size: 20, total: 1 })
      if (path === '/v1/roles') return Promise.resolve({ roles: [
        { code: 'UNKNOWN_MODE', name: '草稿角色', status: 'DRAFT' },
        { code: 'MISSING_STATUS', name: '受保护角色', actions: { assign_users: false } },
        { code: 'FIXED_ONLY', name: '固定范围', status: 'ACTIVE', actions: { assign_users: true }, last_superadmin_safe: { can_assign_users: true }, scope: fixedScope },
      ] })
      if (path === '/v1/users/12/role-bindings') return Promise.resolve({ user: { id: 12, username: 'alice.synthetic', display_name: '爱丽丝（合成）' }, expected_version: 3, catalog_version: 12, current: [], history: [], validity_limits: limitsFor(['FIXED_ONLY']) })
      return Promise.resolve({})
    })
    const wrapper = await mountPage()
    await wrapper.find('.el-table__body [data-testid="assign-roles"]').trigger('click')
    await flushPromises()
    const byCode = roleOptions(wrapper)
    expect(byCode.get('UNKNOWN_MODE')?.props('disabled')).toBe(true)
    expect(byCode.get('MISSING_STATUS')?.props('disabled')).toBe(true)
    expect(byCode.get('FIXED_ONLY')?.props('disabled')).toBe(false)

    await selectRoles(wrapper, ['FIXED_ONLY'])
    expect(bindingRows(wrapper)).toHaveLength(1)
    await wrapper.get('[data-testid="role-reason"]').setValue('绑定固定范围角色')
    await buttonByText(wrapper, '保存').trigger('click')
    await flushPromises()
    expect(resourcePut.mock.calls[0]?.[1].bindings).toEqual([expect.objectContaining({ role_code: 'FIXED_ONLY' })])
    wrapper.unmount()
  })

  it('shows real roles from the user list instead of the privileged flag', async () => {
    const wrapper = await mountPage()
    expect(wrapper.find('[data-testid="user-roles"]').text()).toBe('HR_SPECIALIST')
    expect(wrapper.text()).not.toContain('特权：是')
    expect(wrapper.find('[data-testid="user-roles"]').text()).not.toBe('未分配')
  })

  it('loads user binding current and history then persists a whole replacement with one versioned PUT', async () => {
    const wrapper = await mountPage()
    await wrapper.find('.el-table__body [data-testid="assign-roles"]').trigger('click')
    await flushPromises()
    expect(resourceGet).toHaveBeenCalledWith('/v1/users/12/role-bindings', { valid_from: new Date().toISOString().slice(0, 10) })
    expect(resourceGet.mock.calls.filter(([path]) => path === '/v1/users/12/role-bindings')).toHaveLength(1)
    expect(bindingRows(wrapper)).toHaveLength(1)
    const datePicker = wrapper.findAllComponents({ name: 'BusinessDatePicker' }).find((picker) => String(picker.vm.$attrs['data-testid'] ?? '').startsWith('binding-to-01JROLE'))
    expect(datePicker).toBeDefined()
    datePicker?.vm.$emit('update:modelValue', '2027-02-01')
    await flushPromises()
    await wrapper.get('[data-testid="role-reason"]').setValue('Synthetic atomic assignment')
    await buttonByText(wrapper, '保存').trigger('click')
    await flushPromises()
    expect(resourcePut).toHaveBeenCalledTimes(1)
    expect(resourcePut.mock.calls[0]?.[0]).toBe('/v1/users/12/role-bindings')
    expect(resourcePut.mock.calls[0]?.[1]).toMatchObject({
      expected_version: 3, catalog_version: 12, reason: 'Synthetic atomic assignment',
      bindings: [expect.objectContaining({
        binding_id: '01JROLE00000000000000000001', role_code: 'HR_SPECIALIST', valid_from: '2026-01-01', valid_to: '2027-02-01',
      })],
    })
    expect(resourcePut.mock.calls[0]?.[2]).toMatchObject({ idempotencyKey: expect.any(String) })
  })

  it('refreshes the current permission projection after changing another user roles', async () => {
    const wrapper = await mountPage()
    const session = useSessionStore()
    const loadPermissions = vi.spyOn(session, 'loadPermissions').mockResolvedValue()

    await wrapper.find('.el-table__body [data-testid="assign-roles"]').trigger('click')
    await flushPromises()
    await selectRoles(wrapper, ['HR_ADMIN'])
    await wrapper.get('[data-testid="role-reason"]').setValue('Synthetic role refresh')
    await buttonByText(wrapper, '保存').trigger('click')
    await flushPromises()

    expect(loadPermissions).toHaveBeenCalledTimes(1)
    expect(session.status).toBe('authenticated')
  })

  it('expires the current session when the current user roles are changed', async () => {
    const wrapper = await mountPage()
    const session = useSessionStore()

    await wrapper.find('.el-table__body [data-testid="assign-roles"]').trigger('click')
    await flushPromises()
    session.principal = { ...session.principal!, userId: 12 } as never
    await selectRoles(wrapper, ['HR_ADMIN'])
    await wrapper.get('[data-testid="role-reason"]').setValue('Synthetic self role refresh')
    await buttonByText(wrapper, '保存').trigger('click')
    await flushPromises()

    expect(session.status).toBe('expired')
    expect(wrapper.vm.$router.currentRoute.value.name).toBe('login')
    expect(wrapper.vm.$router.currentRoute.value.query.expired).toBe('1')
  })

  it('assigns a selected role with a reason and idempotency key', async () => {
    const wrapper = await mountPage()
    await wrapper.find('.el-table__body [data-testid="assign-roles"]').trigger('click')
    await flushPromises()

    await selectRoles(wrapper, ['HR_ADMIN'])
    await wrapper.find('[data-testid="role-reason"]').setValue('Synthetic acceptance assignment')
    await buttonByText(wrapper, '保存').trigger('click')
    await flushPromises()

    expect(resourcePut).toHaveBeenCalledWith('/v1/users/12/role-bindings', expect.objectContaining({
      expected_version: 3, catalog_version: 12, reason: 'Synthetic acceptance assignment',
      bindings: expect.arrayContaining([expect.objectContaining({ role_code: 'HR_ADMIN' })]),
    }), expect.objectContaining({ idempotencyKey: expect.any(String) }))
    expect(resourcePost).not.toHaveBeenCalled()
    expect(resourceDelete).not.toHaveBeenCalled()
  })

  it('submits a scoped role without anchors because the role already owns its scope', async () => {
    const wrapper = await mountPage()
    await wrapper.find('.el-table__body [data-testid="assign-roles"]').trigger('click')
    await flushPromises()

    await selectRoles(wrapper, ['PAYROLL_SPECIALIST'])
    await wrapper.get('[data-testid="binding-remove-01JROLE00000000000000000001"]').trigger('click')
    await wrapper.find('[data-testid="role-reason"]').setValue('Synthetic scoped role assignment')
    await buttonByText(wrapper, '保存').trigger('click')
    await flushPromises()

    expect(resourcePut).toHaveBeenCalledWith(
      '/v1/users/12/role-bindings',
      expect.objectContaining({
        expected_version: 3,
        catalog_version: 12,
        bindings: expect.arrayContaining([expect.objectContaining({ role_code: 'PAYROLL_SPECIALIST' })]),
        reason: 'Synthetic scoped role assignment',
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    const payload = resourcePut.mock.calls[0]?.[1]
    expect(JSON.stringify(payload)).not.toContain('parameters')
    expect(payload.bindings).toHaveLength(1)
    wrapper.unmount()
  })

  it('keeps a late response from a previous account out of the preview and only offers close', async () => {
    const defaultGet = resourceGet.getMockImplementation()!
    const otherUser = { ...users[0]!, id: 13, display_name: '小白（合成）', username: 'other.synthetic' }
    let resolvePrevious: (value: unknown) => void = () => {}
    const previous = new Promise((resolve) => { resolvePrevious = resolve })
    resourceGet.mockImplementation((path: string, ...args: unknown[]) => {
      if (path === '/v1/users') return Promise.resolve({ items: [...users, otherUser], total: 2 })
      if (path === '/v1/users/12/permissions-preview') return previous
      if (path === '/v1/users/13/permissions-preview') {
        return Promise.resolve({ ...preview, user: otherUser, pages: [{ page_code: 'org-tree', menu_label: '组织树' }] })
      }
      return defaultGet(path, ...args)
    })
    const wrapper = await mountPage()
    const triggers = wrapper.findAll('.el-table__body [data-testid="permission-preview"]')
    await triggers[0]!.trigger('click')
    await triggers[1]!.trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="permission-preview-panel"]').text()).toContain('组织树')
    resolvePrevious(preview)
    await flushPromises()
    const drawer = wrapper.get('[data-testid="form-drawer-stub"]')
    expect(drawer.text()).toContain('组织树')
    expect(drawer.text()).not.toContain('员工列表')
    expect(drawer.findAll('button').map((button) => button.text())).toEqual(['关闭'])
    await drawer.get('button').trigger('click')
    expect(wrapper.find('[data-testid="permission-preview-panel"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('retries a failed preview inside the open drawer', async () => {
    const defaultGet = resourceGet.getMockImplementation()!
    resourceGet.mockImplementation((path: string, ...args: unknown[]) =>
      path === '/v1/users/12/permissions-preview'
        ? Promise.reject(new Error('synthetic'))
        : defaultGet(path, ...args))
    const wrapper = await mountPage()
    await wrapper.get('.el-table__body [data-testid="permission-preview"]').trigger('click')
    await flushPromises()
    const drawer = wrapper.get('[data-testid="form-drawer-stub"]')
    expect(drawer.get('[role="alert"]').text()).toBeTruthy()
    resourceGet.mockImplementation(defaultGet)
    await drawer.get('[data-testid="permission-preview-retry"]').trigger('click')
    await flushPromises()
    expect(drawer.find('[role="alert"]').exists()).toBe(false)
    expect(drawer.text()).toContain('员工列表')
    wrapper.unmount()
  })

  it('revokes a role and shows immediate denial reasons in the preview', async () => {
    const wrapper = await mountPage()
    await wrapper.find('.el-table__body [data-testid="permission-preview"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="permission-preview-panel"]').text()).toContain('员工列表')
    expect(wrapper.find('[data-testid="permission-preview-panel"]').text()).toContain('人事专员（HR_SPECIALIST）')
    expect(wrapper.find('[data-testid="permission-grant-row"]').text()).toContain('role:HR_SPECIALIST')
    expect(wrapper.find('[data-testid="permission-grant-row"]').text()).toContain('2026-01-01 至 长期有效')
    expect(wrapper.find('[data-testid="denied-list"]').text()).toContain('角色未授予该页面')

    await wrapper.find('.el-table__body [data-testid="permission-preview"]').trigger('click')
    await wrapper.find('.el-table__body [data-testid="assign-roles"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="role-reason"]').setValue('Synthetic revocation')
    await wrapper.get('[data-testid="binding-remove-01JROLE00000000000000000001"]').trigger('click')
    await buttonByText(wrapper, '保存').trigger('click')
    await flushPromises()

    expect(resourcePut).toHaveBeenCalledWith('/v1/users/12/role-bindings', expect.objectContaining({
      expected_version: 3, catalog_version: 12, bindings: [], reason: 'Synthetic revocation',
    }), expect.objectContaining({ idempotencyKey: expect.any(String) }))
    expect(resourcePost).not.toHaveBeenCalled()
    expect(resourceDelete).not.toHaveBeenCalled()
  })

  it('shows Chinese status, display name, employee binding and last login without tenant or legal-entity columns', async () => {
    const wrapper = await mountPage()

    expect(wrapper.text()).toContain('在职')
    expect(wrapper.text()).not.toContain('ACTIVE')
    expect(wrapper.find('[data-testid="user-display-name"]').text()).toBe('爱丽丝（合成）')
    expect(wrapper.find('[data-testid="user-employment"]').text()).toContain('E1001')
    expect(wrapper.find('[data-testid="user-last-login"]').text()).toContain('2026-11-25')
    expect(wrapper.text()).not.toContain('租户')
    expect(wrapper.text()).not.toContain('法人')
  })

  it('opens the create dialog and refetches the list after a successful create', async () => {
    const wrapper = await mountPage()
    await wrapper.find('[data-testid="user-create"]').trigger('click')
    await flushPromises()

    await wrapper.find('[data-testid="user-username"]').setValue('demo.hr')
    await wrapper.find('[data-testid="user-email"]').setValue('demo.hr@example.test')
    await wrapper.find('[data-testid="user-display-name-input"]').setValue('演示人事')
    await wrapper.find('[data-testid="user-password"]').setValue('Synthetic-Password-9!')
    await wrapper.findComponent({ name: 'EmployeePicker' }).vm.$emit('update:modelValue', 88)
    await flushPromises()
    await buttonByText(wrapper, '保存').trigger('click')
    await flushPromises()

    expect(resourcePost).toHaveBeenCalledWith(
      '/v1/users',
      expect.objectContaining({
        username: 'demo.hr',
        email: 'demo.hr@example.test',
        display_name: '演示人事',
        password: 'Synthetic-Password-9!',
        employment_id: 88,
      }),
      expect.objectContaining({ idempotencyKey: expect.stringContaining('user-create-demo.hr') }),
    )
    expect(resourceGet.mock.calls.filter(([path]) => path === '/v1/users')).toHaveLength(2)
    expect(wrapper.find('[data-testid="user-username"]').exists()).toBe(false)
  })

  it('edits display name and email through the dedicated profile dialog', async () => {
    const wrapper = await mountPage()
    await wrapper.find('.el-table__body [data-testid="user-edit"]').trigger('click')
    await flushPromises()

    await wrapper.get('[data-testid="user-edit-display-name"]').setValue('爱丽丝（更新）')
    await wrapper.get('[data-testid="user-edit-email"]').setValue('alice.updated@example.test')
    await wrapper.get('[data-testid="user-edit-reason"]').setValue('Synthetic profile update')
    const dialog = wrapper.findAllComponents(FormDialog).find((entry) => entry.props('title') === '编辑用户')
    expect(dialog).toBeDefined()
    dialog?.vm.$emit('confirm')
    await flushPromises()

    expect(resourcePatch).toHaveBeenCalledWith(
      '/v1/users/12',
      {
        display_name: '爱丽丝（更新）',
        email: 'alice.updated@example.test',
        reason: 'Synthetic profile update',
      },
      expect.objectContaining({ idempotencyKey: expect.stringContaining('user-edit-12') }),
    )
    expect(resourceGet.mock.calls.filter(([path]) => path === '/v1/users')).toHaveLength(2)
  })

  it('resets a password through the dedicated dialog without rendering the old password', async () => {
    const wrapper = await mountPage()
    await wrapper.find('.el-table__body [data-testid="user-reset-password-action"]').trigger('click')
    await flushPromises()

    await wrapper.get('[data-testid="user-reset-password"]').setValue('New-Synthetic-Password-9!')
    await wrapper.get('[data-testid="user-reset-password-confirm"]').setValue('New-Synthetic-Password-9!')
    await wrapper.get('[data-testid="user-reset-reason"]').setValue('Synthetic password reset')
    const dialog = wrapper.findAllComponents(FormDialog).find((entry) => entry.props('title') === '重置用户密码')
    expect(dialog).toBeDefined()
    expect(dialog?.text()).not.toContain('旧密码：')
    dialog?.vm.$emit('confirm')
    await flushPromises()

    expect(resourcePost).toHaveBeenCalledWith(
      '/v1/users/12/reset-password',
      {
        new_password: 'New-Synthetic-Password-9!',
        reason: 'Synthetic password reset',
      },
      expect.objectContaining({ idempotencyKey: expect.stringContaining('user-reset-password-12') }),
    )
  })

  it('maps server-side validation errors to Chinese field messages', async () => {
    resourcePost.mockRejectedValueOnce(
      new ApiError('VALIDATION_FAILED', 'The given data was invalid.', {
        status: 422,
        fieldErrors: {
          username: ['The username has already been taken.'],
          password: ['The password field must be at least 12 characters.'],
        },
      }),
    )
    const wrapper = await mountPage()
    await wrapper.find('[data-testid="user-create"]').trigger('click')
    await flushPromises()

    await wrapper.find('[data-testid="user-username"]').setValue('demo.hr')
    await wrapper.find('[data-testid="user-display-name-input"]').setValue('演示人事')
    await wrapper.find('[data-testid="user-password"]').setValue('Synthetic-Password-9!')
    await buttonByText(wrapper, '保存').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="field-error-username"]').text()).toContain('用户名')
    expect(wrapper.find('[data-testid="field-error-password"]').text()).toContain('密码')
    expect(wrapper.text()).not.toContain('The username has already been taken')
    expect(wrapper.find('[data-testid="user-username"]').exists()).toBe(true)
  })

  it('shows a clear role diff before saving additions and removals', async () => {
    const wrapper = await mountPage()
    await wrapper.find('.el-table__body [data-testid="assign-roles"]').trigger('click')
    await flushPromises()

    await selectRoles(wrapper, ['HR_ADMIN'])
    await wrapper.find('[data-testid="binding-remove-01JROLE00000000000000000001"]').trigger('click')
    await flushPromises()

    const diff = wrapper.find('[data-testid="role-diff"]').text()
    expect(diff).toContain('新增 1 项')
    expect(diff).toContain('撤销 1 项')

    await wrapper.find('[data-testid="role-reason"]').setValue('Synthetic role diff')
    await buttonByText(wrapper, '保存').trigger('click')
    await flushPromises()

    expect(resourcePut).toHaveBeenCalledExactlyOnceWith('/v1/users/12/role-bindings', expect.objectContaining({
      expected_version: 3, catalog_version: 12, reason: 'Synthetic role diff',
      bindings: expect.arrayContaining([expect.objectContaining({ role_code: 'HR_ADMIN' })]),
    }), expect.objectContaining({ idempotencyKey: expect.any(String) }))
    expect(resourcePost).not.toHaveBeenCalled()
    expect(resourceDelete).not.toHaveBeenCalled()
    expect(resourceGet.mock.calls.filter(([path]) => path === '/v1/users')).toHaveLength(2)
  })

  it('groups effective capabilities by module and summarises anchors and field profiles', async () => {
    const wrapper = await mountPage()
    await wrapper.find('.el-table__body [data-testid="permission-preview"]').trigger('click')
    await flushPromises()

    const panel = wrapper.find('[data-testid="permission-preview-panel"]')
    expect(panel.text()).toContain('人事')
    expect(panel.text()).toContain('考勤与假勤')
    expect(panel.text()).toContain('本公司')
    expect(panel.text()).toContain('仅本人')
    expect(panel.text()).toContain('内部')
    expect(panel.text()).toContain('敏感')
    expect(panel.findAll('[data-testid="permission-grant-row"]')).toHaveLength(3)
    expect(panel.findAll('[data-testid^="preview-group-"]')).toHaveLength(2)
    expect(panel.find('[data-testid="preview-group-people"]').text()).toContain('查看')
    expect(panel.find('[data-testid="preview-group-time"]').text()).toContain('请假')
  })

  it('confirms disabling a user by display name and surfaces last-admin protection', async () => {
    resourcePost.mockRejectedValueOnce(
      new ApiError('VALIDATION_FAILED', 'The given data was invalid.', {
        status: 422,
        details: { reason: 'LAST_ENABLED_ADMIN_PROTECTED' },
      }),
    )
    const wrapper = await mountPage()
    await wrapper.find('[data-testid="user-disable"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="confirm-message"]').text()).toContain('爱丽丝（合成）')

    await wrapper.get('[data-testid="confirm-reason"]').setValue('Synthetic disable')
    await wrapper.find('[data-testid="confirm-ok"]').trigger('click')
    await flushPromises()

    expect(resourcePost).toHaveBeenCalledWith(
      '/v1/users/12/disable',
      { reason: 'Synthetic disable' },
      expect.objectContaining({ idempotencyKey: expect.stringContaining('user-disable-12') }),
    )
    expect(wrapper.text()).toContain('最后一名可用系统管理员')
    expect(resourceGet.mock.calls.filter(([path]) => path === '/v1/users')).toHaveLength(2)
  })

  it('shows a Chinese role conflict and refreshes the list after a conflict', async () => {
    const toast = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    resourcePut.mockRejectedValueOnce(
      new ApiError('CONFLICT', 'Conflict.', {
        status: 409,
        details: { reason: 'STALE_VERSION' },
      }),
    )
    const wrapper = await mountPage()
    await wrapper.find('.el-table__body [data-testid="assign-roles"]').trigger('click')
    await flushPromises()

    await wrapper.get('[data-testid="binding-remove-01JROLE00000000000000000001"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('Synthetic conflict')
    await buttonByText(wrapper, '保存').trigger('click')
    await flushPromises()

    expect(toast).toHaveBeenCalledWith(expect.stringContaining('授权已发生变化'))
    expect(wrapper.text()).not.toContain('Conflict.')
    expect(resourcePut).toHaveBeenCalledWith('/v1/users/12/role-bindings', expect.objectContaining({ bindings: [], reason: 'Synthetic conflict' }), expect.any(Object))
    expect(resourceGet).toHaveBeenCalledWith('/v1/users/12/role-bindings', { valid_from: new Date().toISOString().slice(0, 10) })
    expect(resourceGet.mock.calls.filter(([path]) => path === '/v1/users')).toHaveLength(1)
    toast.mockRestore()
  })

  it('confirms revoking every session by display name and uses the dedicated endpoint', async () => {
    const wrapper = await mountPage()
    await wrapper.find('.el-table__body [data-testid="user-revoke-sessions"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="confirm-message"]').text()).toContain('爱丽丝（合成）')

    await wrapper.get('[data-testid="confirm-reason"]').setValue('Synthetic session reset')
    await wrapper.find('[data-testid="confirm-ok"]').trigger('click')
    await flushPromises()

    expect(resourcePost).toHaveBeenCalledWith(
      '/v1/users/12/revoke-sessions',
      { reason: 'Synthetic session reset' },
      expect.objectContaining({ idempotencyKey: expect.stringContaining('user-revoke-sessions-12') }),
    )
    expect(wrapper.find('[data-testid="users-action-message"]').text()).toContain('全部登录会话')
  })

  it('clears all filters from page two and reloads page one exactly once through the real form', async () => {
    const defaultGet = resourceGet.getMockImplementation()!
    resourceGet.mockImplementation((path: string, params?: Record<string, unknown>) =>
      path === '/v1/users'
        ? Promise.resolve({ items: users, page: params?.page ?? 1, page_size: 20, total: 40 })
        : defaultGet(path, params))
    const wrapper = await mountPage(ALL_CAPABILITIES, true)
    resourceGet.mockClear()

    await wrapper.get('[data-testid="user-search"]').setValue('alice.synthetic')
    const selects = wrapper.findAllComponents({ name: 'ElSelect' })
    const status = selects.find((component) => component.attributes('data-testid') === 'filter-status')!
    const role = selects.find((component) => component.attributes('data-testid') === 'filter-role')!
    await status.findAllComponents({ name: 'ElOption' }).find((option) => option.props('value') === 'DISABLED')!.get('li').trigger('click')
    await role.findAllComponents({ name: 'ElOption' }).find((option) => option.props('value') === 'HR_SPECIALIST')!.get('li').trigger('click')
    await flushPromises()
    expect(resourceGet).not.toHaveBeenCalled()

    await wrapper.get('form[role="search"]').trigger('submit')
    await flushPromises()
    expect(resourceGet).toHaveBeenCalledExactlyOnceWith('/v1/users', {
      q: 'alice.synthetic', status: 'DISABLED', role_code: 'HR_SPECIALIST', page: 1, page_size: 20,
    })
    await wrapper.get('.el-pagination .btn-next').trigger('click')
    await flushPromises()
    expect(wrapper.getComponent(DataTable).props('page')).toBe(2)
    expect(resourceGet).toHaveBeenLastCalledWith('/v1/users', {
      q: 'alice.synthetic', status: 'DISABLED', role_code: 'HR_SPECIALIST', page: 2, page_size: 20,
    })
    resourceGet.mockClear()

    await wrapper.get('[data-testid="user-filter-reset"]').trigger('click')
    await flushPromises()
    expect(wrapper.getComponent(SearchPanel).emitted('reset')?.at(-1)).toEqual([{}])
    expect.soft(resourceGet).toHaveBeenCalledExactlyOnceWith('/v1/users', { page: 1, page_size: 20 })
    expect.soft(wrapper.getComponent(DataTable).props('page')).toBe(1)
    expect.soft((wrapper.get('[data-testid="user-search"]').element as HTMLInputElement).value).toBe('')
    expect.soft(status.props('modelValue')).toBe('')
    expect.soft(role.props('modelValue')).toBe('')
    wrapper.unmount()
  })

  it.each([1, 2])('clears all user filters and reloads page 1 once when resetting page %i', async (currentPage) => {
    const wrapper = await mountPage()
    await wrapper.get('[data-testid="user-search"]').setValue('alice')
    const statusSelect = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((item) => item.attributes('data-testid') === 'filter-status')!
    const roleSelect = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((item) => item.attributes('data-testid') === 'filter-role')!
    statusSelect.vm.$emit('update:modelValue', 'LOCKED')
    roleSelect.vm.$emit('update:modelValue', 'HR_SPECIALIST')
    await flushPromises()
    expect(resourceGet.mock.calls.filter(([path]) => path === '/v1/users')).toHaveLength(1)

    await wrapper.get('[data-testid="user-filters"]').trigger('submit')
    await flushPromises()
    if (currentPage > 1) {
      wrapper.findComponent({ name: 'DataTable' }).vm.$emit('update:page', currentPage)
      await flushPromises()
    }
    resourceGet.mockClear()

    await wrapper.get('[data-testid="user-filter-reset"]').trigger('click')
    await flushPromises()

    const calls = resourceGet.mock.calls.filter(([path]) => path === '/v1/users')
    expect(calls.at(-1)?.[1]).toEqual({ page: 1, page_size: 20 })
    expect(calls).toHaveLength(1)
    expect((wrapper.get('[data-testid="user-search"]').element as HTMLInputElement).value).toBe('')
    expect(statusSelect.props('modelValue')).toBe('')
    expect(roleSelect.props('modelValue')).toBe('')
    wrapper.unmount()
  })

  it('applies user filter drafts once when returning from page 2', async () => {
    const wrapper = await mountPage()
    wrapper.findComponent({ name: 'DataTable' }).vm.$emit('update:page', 2)
    await flushPromises()
    resourceGet.mockClear()

    await wrapper.get('[data-testid="user-search"]').setValue('alice')
    await flushPromises()
    expect(resourceGet.mock.calls.filter(([path]) => path === '/v1/users')).toHaveLength(0)
    await wrapper.get('[data-testid="user-filters"]').trigger('submit')
    await flushPromises()

    const calls = resourceGet.mock.calls.filter(([path]) => path === '/v1/users')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.[1]).toEqual({ page: 1, page_size: 20, q: 'alice' })
    wrapper.unmount()
  })

  it('sends active filters and renders a dedicated empty state', async () => {
    resourceGet.mockImplementation((path: string, params?: Record<string, unknown>) => {
      if (path === '/v1/users') {
        if (params?.status === 'DISABLED') {
          return Promise.resolve({ items: [], page: 1, page_size: 20, total: 0 })
        }
        return Promise.resolve({ items: users, page: 1, page_size: 20, total: 1 })
      }
      if (path === '/v1/roles') return Promise.resolve({ roles })
      return Promise.resolve({})
    })
    const wrapper = await mountPage()

    const statusSelect = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((item) => item.attributes('data-testid') === 'filter-status')
    statusSelect!.vm.$emit('update:modelValue', 'DISABLED')
    await flushPromises()
    wrapper.findComponent({ name: 'SearchPanel' }).vm.$emit('query', {})
    await flushPromises()

    expect(resourceGet.mock.calls.some(([path, params]) =>
      path === '/v1/users'
      && (params as Record<string, unknown> | undefined)?.status === 'DISABLED',
    )).toBe(true)
    expect(wrapper.text()).toContain('当前筛选下没有用户')
  })

  it('explains that the role catalog is unavailable instead of offering empty choices', async () => {
    sessionWith(ALL_CAPABILITIES)
    resourceGet.mockImplementation((path: string) => {
      if (path === '/v1/users') return Promise.resolve({ items: users, page: 1, page_size: 20, total: 1 })
      if (path === '/v1/roles') {
        return Promise.reject(new ApiError('FORBIDDEN', 'Forbidden.', { status: 403 }))
      }
      return Promise.resolve({})
    })
    const wrapper = await mountPage()
    await wrapper.find('.el-table__body [data-testid="assign-roles"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="user-role-drawer"]').text()).toContain('没有读取角色目录的权限')
  })

  it('keeps only the permission preview when the caller has read capability but no write operations', async () => {
    const wrapper = await mountPage(['iam.user.read'])
    grantUi('platform.system-users', ['read'])
    await flushPromises()

    expect(wrapper.find('[data-testid="user-create"]').exists()).toBe(false)
    expect(wrapper.find('.el-table__body [data-testid="assign-roles"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="user-disable"]').exists()).toBe(false)
    expect(wrapper.find('.el-table__body [data-testid="user-edit"]').exists()).toBe(false)
    expect(wrapper.find('.el-table__body [data-testid="user-reset-password-action"]').exists()).toBe(false)
    expect(wrapper.find('.el-table__body [data-testid="user-revoke-sessions"]').exists()).toBe(false)
    expect(wrapper.find('.el-table__body [data-testid="permission-preview"]').exists()).toBe(true)
  })

  it('keeps tenant and legal-entity vocabulary out of the user workbench sources', () => {
    const root = resolve(__dirname, '../..')
    const files = [
      'src/modules/platform/pages/SystemUsersPage.vue',
      'src/modules/platform/components/UserCreateDialog.vue',
      'src/modules/platform/components/UserRoleDrawer.vue',
      'src/modules/platform/components/UserPermissionPreview.vue',
    ]
    for (const file of files) {
      const source = readFileSync(resolve(root, file), 'utf8')
      expect(source, file).not.toMatch(/tenant|legal[_ -]?entit|租户|法人/i)
    }
  })

  it('renders a dedicated Chinese forbidden state when the list is denied', async () => {
    resourceGet.mockRejectedValueOnce(new ApiError('FORBIDDEN', 'Forbidden.', { status: 403, requestId: 'req-1' }))
    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="users-forbidden"]').text()).toContain('无权访问用户管理')
    expect(wrapper.text()).not.toContain('Forbidden')
  })
})
