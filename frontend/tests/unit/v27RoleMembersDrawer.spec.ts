import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ElementPlus from 'element-plus'
import { ApiError } from '@/api/errors'
import RoleMembersDrawer from '@/modules/platform/components/RoleMembersDrawer.vue'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourcePost: resource.post,
}))

const existingBinding = {
  binding_id: '01J00000000000000000000002',
  auth_version: 2,
  user_id: 2,
  username: 'member.two',
  display_name: '成员二',
  scope: { mode: 'FIXED', anchors: [] },
  valid_from: '2026-11-23',
  valid_to: null,
  granted_by: 1,
  state: 'ACTIVE',
  user_auth_version: 2,
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.get.mockImplementation(async (path: string) => {
    if (path === '/v1/roles/MEMBER_ROLE/members') {
      return {
        role_code: 'MEMBER_ROLE',
        expected_role_version: 2,
        catalog_version: 12,
        validity_limits: [
          { role_code: 'MEMBER_ROLE', valid_from: '2026-11-23', max_valid_to: '2027-01-05', unbounded_allowed: false, assignable: true, reason: null },
        ],
        current: [existingBinding],
        history: [{ ...existingBinding, auth_version: 1, state: 'REVOKED' }],
      }
    }
    if (path === '/v1/roles/MEMBER_ROLE') {
      return {
        code: 'MEMBER_ROLE',
        version: 2,
        member_count: 1,
        counts: { members: 1 },
        scope: { mode: 'FIXED', anchors: [{ anchor_type: 'COMPANY', anchor_id: null, label: 'COMPANY' }] },
        capabilities: [
          {
            capability: 'people.employee.read',
            anchor_type: 'COMPANY',
            anchor_mode: 'FIXED',
            anchor_key: '0',
            anchor_id: null,
            field_profile: 'P1_INTERNAL',
          },
        ],
      }
    }
    if (path === '/v1/users') {
      return {
        items: [
          {
            id: 3,
            username: 'member.three',
            display_name: '成员三',
            row_version: 3,
            status: 'ACTIVE',
          },
        ],
      }
    }
    throw new Error(`Unexpected request ${path}`)
  })
  resource.post.mockResolvedValue({})
})

describe('role member drawer', () => {
  it('shows the role-owned dynamic scope and updates member validity without parameters', async () => {
    const existingAssigned = {
      ...existingBinding,
      scope: { mode: 'DYNAMIC', anchors: [{ anchor_type: 'CASE', anchor_id: null, label: 'assigned_case' }] },
    }
    resource.get.mockResolvedValueOnce({
      role_code: 'HR_ADMIN', expected_role_version: 2, catalog_version: 12,
      current: [existingAssigned], history: [],
    }).mockResolvedValueOnce({
      code: 'HR_ADMIN',
      scope: { mode: 'DYNAMIC', anchors: [{ anchor_type: 'CASE', anchor_id: null, label: 'assigned_case' }] },
      capabilities: [{ capability: 'workflow.case.decide', anchor_type: 'CASE', anchor_mode: 'DYNAMIC', anchor_key: 'assigned_case' }],
    })
    const wrapper = mount(RoleMembersDrawer, {
      attachTo: document.body,
      props: { roleCode: 'HR_ADMIN', roleName: '人事管理员', roleVersion: 2, open: true },
      global: { plugins: [ElementPlus] },
    })
    await flushPromises()
    expect(wrapper.text()).toContain('按当前待办')
    await wrapper.get('[data-testid="member-update-validity"]').trigger('click')
    await wrapper.get('[data-testid="member-reason"]').setValue('更新待办授权有效期')
    await wrapper.get('[data-testid="member-save"]').trigger('click')
    await flushPromises()
    const change = resource.post.mock.calls[0]?.[1].changes[0] as Record<string, unknown>
    expect(change).not.toHaveProperty('parameters')
    expect(change.operation).toBe('UPSERT')
    wrapper.unmount()
  })


  it('fails closed when the member role has no verified validity limit', async () => {
    resource.get.mockImplementation(async (path: string) => {
      if (path === '/v1/roles/MEMBER_ROLE/members') {
        return {
          role_code: 'MEMBER_ROLE', expected_role_version: 2, catalog_version: 12,
          validity_limits: [],
          current: [], history: [],
        }
      }
      if (path === '/v1/roles/MEMBER_ROLE') {
        return { code: 'MEMBER_ROLE', scope: { mode: 'FIXED', anchors: [] }, capabilities: [] }
      }
      return { items: [{ id: 3, username: 'member.three', display_name: '成员三', row_version: 3, status: 'ACTIVE' }] }
    })
    const wrapper = mount(RoleMembersDrawer, {
      attachTo: document.body,
      props: { roleCode: 'MEMBER_ROLE', roleName: '成员角色', roleVersion: 2, open: true },
      global: { plugins: [ElementPlus] },
    })
    await flushPromises()
    const userSelect = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((select) => String(select.props('placeholder') ?? '').includes('输入账号'))
    await userSelect?.props('remoteMethod')('成员三')
    await flushPromises()
    userSelect?.vm.$emit('update:modelValue', 3)
    await wrapper.get('[data-testid="member-add"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('无法确认该角色的可授予期限')
    expect(wrapper.find('[data-testid="member-pending"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('uses the server validity limit for the add form default and reloads when the start date changes', async () => {
    const wrapper = mount(RoleMembersDrawer, {
      attachTo: document.body,
      props: { roleCode: 'MEMBER_ROLE', roleName: '成员角色', roleVersion: 2, open: true },
      global: { plugins: [ElementPlus] },
    })
    await flushPromises()
    const select = wrapper.findAllComponents({ name: 'ElSelect' }).find((entry) => String(entry.props('placeholder') ?? '').includes('输入账号'))
    await select?.props('remoteMethod')('成员三')
    await flushPromises()
    const user = wrapper.findAllComponents({ name: 'ElOption' }).find((entry) => String(entry.props('value')) === '3')
    expect(user).toBeDefined()
    const selectRoot = wrapper.findAllComponents({ name: 'ElSelect' })[0]!
    selectRoot.vm.$emit('update:modelValue', 3)
    await flushPromises()
    await wrapper.get('[data-testid="member-add"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="member-pending-validity"]').text()).toContain('2027-01-05')
    wrapper.unmount()
  })

  it('does not queue a member change when the role has no assignable validity limit', async () => {
    resource.get.mockImplementation(async (path: string) => {
      if (path === '/v1/roles/MEMBER_ROLE/members') {
        return {
          role_code: 'MEMBER_ROLE', expected_role_version: 2, catalog_version: 12,
          validity_limits: [{ role_code: 'MEMBER_ROLE', valid_from: '2026-11-23', max_valid_to: null, unbounded_allowed: false, assignable: false, reason: 'ANCHOR_NOT_COVERED' }],
          current: [], history: [],
        }
      }
      return { scope: { mode: 'FIXED', anchors: [] }, capabilities: [] }
    })
    const wrapper = mount(RoleMembersDrawer, {
      attachTo: document.body,
      props: { roleCode: 'MEMBER_ROLE', roleName: '成员角色', roleVersion: 2, open: true },
      global: { plugins: [ElementPlus] },
    })
    await flushPromises()
    expect(wrapper.text()).toContain('ANCHOR_NOT_COVERED')
    wrapper.unmount()
  })
  it('shows the role scope read-only and never asks the operator to configure it', async () => {
    resource.get.mockResolvedValueOnce({
      role_code: 'SCOPED_ROLE', expected_role_version: 2, catalog_version: 12,
      validity_limits: [{ role_code: 'SCOPED_ROLE', valid_from: '2026-11-23', max_valid_to: '2027-01-05', unbounded_allowed: false, assignable: true, reason: null }],
      current: [], history: [],
    }).mockResolvedValueOnce({
      code: 'SCOPED_ROLE',
      scope: { mode: 'FIXED', anchors: [{ anchor_type: 'ORG_SUBTREE', anchor_id: 21, label: 'ORG_SUBTREE #21' }] },
      capabilities: [{ capability: 'people.employee.read', anchor_type: 'ORG_SUBTREE', anchor_mode: 'FIXED', anchor_key: '21', anchor_id: 21 }],
    })
    const wrapper = mount(RoleMembersDrawer, {
      attachTo: document.body,
      props: { roleCode: 'SCOPED_ROLE', roleName: '范围角色', roleVersion: 2, open: true, editable: true },
      global: { plugins: [ElementPlus] },
    })
    await flushPromises()
    expect(wrapper.get('[data-testid="member-scope-summary"]').text()).toContain('部门及子部门')
    expect(wrapper.get('[data-testid="member-scope-summary"]').text()).toContain('范围由角色定义维护')
    expect(wrapper.find('[data-testid="member-scope-open"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="member-scope-pending"]').exists()).toBe(false)

    const userSelect = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((select) => String(select.props('placeholder') ?? '').includes('输入账号'))
    await userSelect?.props('remoteMethod')('成员三')
    await flushPromises()
    userSelect?.vm.$emit('update:modelValue', 3)
    await wrapper.get('[data-testid="member-add"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="member-pending"]').text()).toContain('1 项')
    wrapper.unmount()
  })

  it('warns about an existing over-ceiling member and preserves the stored dates', async () => {
    const aboveCeiling = { ...existingBinding, valid_from: '2026-11-23', valid_to: '2027-12-08' }
    resource.get.mockImplementation(async (path: string) => {
      if (path === '/v1/roles/MEMBER_ROLE/members') {
        return {
          role_code: 'MEMBER_ROLE', expected_role_version: 2, catalog_version: 12,
          validity_limits: [{ role_code: 'MEMBER_ROLE', valid_from: '2026-11-23', max_valid_to: '2027-01-05', unbounded_allowed: false, assignable: true, reason: null }],
          current: [aboveCeiling], history: [],
        }
      }
      if (path === '/v1/roles/MEMBER_ROLE') {
        return { code: 'MEMBER_ROLE', scope: { mode: 'FIXED', anchors: [] }, capabilities: [] }
      }
      return { items: [] }
    })
    const wrapper = mount(RoleMembersDrawer, {
      attachTo: document.body,
      props: { roleCode: 'MEMBER_ROLE', roleName: '成员角色', roleVersion: 2, open: true },
      global: { plugins: [ElementPlus] },
    })
    await flushPromises()
    const warning = wrapper.get(`[data-testid="member-over-ceiling-${aboveCeiling.binding_id}"]`)
    expect(warning.text()).toContain('原样保存不会扩大权限')
    await wrapper.get('[data-testid="member-update-validity"]').trigger('click')
    await wrapper.get('[data-testid="member-reason"]').setValue('保留历史超限成员')
    await wrapper.get('[data-testid="member-save"]').trigger('click')
    await flushPromises()
    const change = resource.post.mock.calls[0]?.[1].changes[0] as Record<string, unknown>
    expect(change).toMatchObject({ binding_id: aboveCeiling.binding_id, valid_from: '2026-11-23', valid_to: '2027-12-08' })
    wrapper.unmount()
  })

  it('shows the ceiling explanation and request id when member assignment is forbidden', async () => {
    const wrapper = mount(RoleMembersDrawer, {
      attachTo: document.body,
      props: { roleCode: 'MEMBER_ROLE', roleName: '成员角色', roleVersion: 2, open: true },
      global: { plugins: [ElementPlus] },
    })
    await flushPromises()
    const userSelect = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((select) => String(select.props('placeholder') ?? '').includes('输入账号'))
    await userSelect?.props('remoteMethod')('成员三')
    await flushPromises()
    userSelect?.vm.$emit('update:modelValue', 3)
    await wrapper.get('[data-testid="member-add"]').trigger('click')
    await wrapper.get('[data-testid="member-reason"]').setValue('触发上限拒绝')
    resource.post.mockRejectedValueOnce(new ApiError('FORBIDDEN', '授权范围不能超过操作者自身的授权范围。', {
      status: 403,
      requestId: 'req-member-ceiling',
      details: { reason: 'ANCHOR_NOT_COVERED' },
    }))
    await wrapper.get('[data-testid="member-save"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="role-members-error"]').text()).toContain('授权范围不能超过')
    expect(wrapper.get('[data-testid="role-members-error"]').text()).toContain('req-member-ceiling')
    wrapper.unmount()
  })

  it('loads current members, adds and revokes users, and saves one atomic change set', async () => {
    const wrapper = mount(RoleMembersDrawer, {
      attachTo: document.body,
      props: {
        roleCode: 'MEMBER_ROLE',
        roleName: '成员角色',
        roleVersion: 2,
        open: true,
        editable: true,
      },
      global: { plugins: [ElementPlus] },
    })
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith('/v1/roles/MEMBER_ROLE/members', { valid_from: expect.any(String) })
    expect(resource.get).toHaveBeenCalledWith('/v1/roles/MEMBER_ROLE')
    expect(wrapper.text()).toContain('成员二')
    expect(wrapper.text()).toContain('当前成员 1 人')

    const userSelect = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((select) => String(select.props('placeholder') ?? '').includes('输入账号'))
    expect(userSelect).toBeDefined()
    await userSelect?.props('remoteMethod')('成员三')
    await flushPromises()
    userSelect?.vm.$emit('update:modelValue', 3)
    await flushPromises()
    await wrapper.get('[data-testid="member-add"]').trigger('click')
    await flushPromises()

    await wrapper.get(`[data-testid="member-revoke-${existingBinding.binding_id}"]`).trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="member-pending"]').text()).toContain('2 项')

    await wrapper.get('[data-testid="member-reason"]').setValue('调整角色成员')
    await wrapper.get('[data-testid="member-save"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledTimes(1)
    const [path, body, options] = resource.post.mock.calls[0] as [
      string,
      {
        expected_role_version: number
        catalog_version: number
        reason: string
        changes: Array<Record<string, unknown>>
      },
      Record<string, unknown>,
    ]
    expect(path).toBe('/v1/roles/MEMBER_ROLE/member-changes')
    expect(body.expected_role_version).toBe(2)
    expect(body.catalog_version).toBe(12)
    expect(body.reason).toBe('调整角色成员')
    expect(options.idempotencyKey).toEqual(expect.any(String))
    expect(body.changes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        user_id: 3,
        expected_user_version: 3,
        operation: 'UPSERT',
        valid_from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        valid_to: '2027-01-05',
      }),
      {
        user_id: 2,
        expected_user_version: 2,
        operation: 'REVOKE',
        binding_id: existingBinding.binding_id,
      },
    ]))
    expect(wrapper.emitted('saved')).toHaveLength(1)
    wrapper.unmount()
  })
})
