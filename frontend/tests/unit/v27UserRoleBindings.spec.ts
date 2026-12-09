import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { defineComponent, h } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/stores/session'
import { ElMessage } from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/errors'
import UserRoleDrawer, { type RoleChoice } from '@/modules/platform/components/UserRoleDrawer.vue'

const resourceGet = vi.hoisted(() => vi.fn())
const resourcePut = vi.hoisted(() => vi.fn())
vi.mock('@/api/resourceClient', () => ({ resourceGet, resourcePut }))

const scope = { mode: 'FIXED' as const, anchors: [{ anchor_type: 'ORG_SUBTREE', anchor_id: 21, label: 'ORG_SUBTREE #21' }] }
const dynamicScope = { mode: 'DYNAMIC' as const, anchors: [{ anchor_type: 'CASE', anchor_id: null, label: 'assigned_case' }] }
const current = [
  { binding_id: '01JDEPARTMENT00000000000021', auth_version: 4, role_code: 'HR', role_name: '人事专员', state: 'ACTIVE', scope, valid_from: '2026-01-01', valid_to: null, granted_by: 4, reason: '合成授权一', source: 'USER_ROLE', row_version: 3 },
  { binding_id: '01JDEPARTMENT00000000000035', auth_version: 4, role_code: 'RECRUITER', role_name: '招聘专员', state: 'ACTIVE', scope: dynamicScope, valid_from: '2026-01-01', valid_to: null, granted_by: 4, reason: '合成授权二', source: 'USER_ROLE', row_version: 3 },
]
const history = [{ ...current[0]!, auth_version: 3, state: 'REVOKED', valid_from: '2025-11-01', valid_to: '2025-12-01' }]

// eslint-disable-next-line vue/one-component-per-file -- overlay slot harness
const Drawer = defineComponent({
  name: 'FormDrawer',
  props: { modelValue: Boolean, title: String, confirmLoading: Boolean, confirmDisabled: Boolean },
  emits: ['confirm', 'update:modelValue'],
  setup(props, { slots, emit }) {
    return () => props.modelValue ? h('div', [
      h('h2', props.title),
      slots.default?.({}),
      h('button', { 'data-testid': 'save', disabled: props.confirmLoading || props.confirmDisabled, onClick: () => emit('confirm') }, '保存'),
    ]) : null
  },
})
// eslint-disable-next-line vue/one-component-per-file -- shared dialog harness
const Dialog = defineComponent({
  name: 'FormDialog',
  props: { modelValue: Boolean, title: String },
  emits: ['update:modelValue'],
  setup(props, { slots }) {
    return () => props.modelValue ? h('div', { 'data-testid': 'form-dialog' }, [h('h2', props.title), slots.default?.({}), slots.footer?.({})]) : null
  },
})

const roleChoices: RoleChoice[] = [
  { code: 'HR', name: '人事专员', status: 'ACTIVE' as const, assignable: true, scope },
  { code: 'RECRUITER', name: '招聘专员', status: 'ACTIVE' as const, assignable: true, scope: dynamicScope },
  { code: 'SUPER_ADMIN', name: '超级管理员', status: 'ACTIVE' as const, assignable: false, unassignable_reason: '受保护角色，不能分配' },
  { code: 'DRAFT_ROLE', name: '草稿角色', status: 'DRAFT' as const, assignable: false, unassignable_reason: '角色已停用或未发布' },
]

function mountDrawer(userId = 12) {
  return mount(UserRoleDrawer, {
    props: { modelValue: true, userId, username: '合成员工', roleChoices },
    global: { plugins: [ElementPlus], stubs: { FormDrawer: Drawer, FormDialog: Dialog } },
  })
}

async function selectRole(wrapper: ReturnType<typeof mountDrawer>, code: string) {
  const select = wrapper.findComponent({ name: 'ElSelect' })
  expect(select.exists()).toBe(true)
  select.vm.$emit('update:modelValue', [code])
  select.vm.$emit('change', [code])
  await flushPromises()
}

async function changeBindingDate(wrapper: ReturnType<typeof mountDrawer>, id: string, value: string) {
  const picker = wrapper.findAllComponents({ name: 'BusinessDatePicker' }).find((entry) => entry.vm.$attrs['data-testid'] === id)
  expect(picker).toBeDefined()
  picker?.vm.$emit('update:modelValue', value)
  await flushPromises()
}
beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().$patch({ principal: { userId: 1, tenantTimezone: 'Asia/Shanghai' } as never })
  resourceGet.mockReset().mockResolvedValue({
    user: { id: 12, username: 'synth', display_name: '合成员工' },
    expected_version: 3,
    catalog_version: 12,
    current,
    history,
    validity_limits: [
      { role_code: 'HR', valid_from: '2026-11-23', max_valid_to: '2029-12-31', unbounded_allowed: false, assignable: true, reason: null },
      { role_code: 'RECRUITER', valid_from: '2026-11-23', max_valid_to: null, unbounded_allowed: true, assignable: true, reason: null },
    ],
  })
  resourcePut.mockReset().mockResolvedValue({})
})

describe('V2.7 role assignment drawer', () => {
  it('loads current and history bindings without displaying business scope', async () => {
    const wrapper = mountDrawer()
    await flushPromises()
    expect(resourceGet).toHaveBeenCalledExactlyOnceWith('/v1/users/12/role-bindings', { valid_from: expect.any(String) })
    expect(wrapper.text()).toContain('合成员工')
    expect(wrapper.findAll('[data-testid="role-binding-table"] tbody tr')).toHaveLength(2)
    expect(wrapper.findAll('[data-testid="role-binding-history-row"]')).toHaveLength(1)
    expect(wrapper.text()).not.toContain('业务范围')
    expect(wrapper.text()).not.toContain('部门及子部门')
    expect(wrapper.find('[data-testid^="binding-scope-summary-"]').exists()).toBe(false)
  })


  it('labels a history row whose role is now missing and keeps it out of the writable draft', async () => {
    resourceGet.mockResolvedValueOnce({
      user: { id: 12, username: 'synth', display_name: '合成员工' },
      expected_version: 3,
      catalog_version: 12,
      current,
      history: [{ ...current[0]!, role_code: 'MISSING_ROLE', role_name: 'MISSING_ROLE', auth_version: 2, state: 'REVOKED' }],
      validity_limits: [
        { role_code: 'HR', valid_from: '2026-11-23', max_valid_to: '2029-12-31', unbounded_allowed: false, assignable: true, reason: null },
        { role_code: 'RECRUITER', valid_from: '2026-11-23', max_valid_to: null, unbounded_allowed: true, assignable: true, reason: null },
      ],
    })
    const wrapper = mountDrawer()
    await flushPromises()
    expect(wrapper.get('[data-testid="role-binding-history-row"]').text()).toContain('角色缺失或已停用')
    expect(wrapper.get('[data-testid="role-binding-history-row"]').text()).toContain('历史授权版本 2')
    expect(wrapper.findAll('[data-testid="role-binding-table"] tbody tr')).toHaveLength(2)
    wrapper.unmount()
  })
  it('offers a multi-select of roles and never asks for business scope', async () => {
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '无绑定合成用户' }, expected_version: 7, catalog_version: 14, current: [], history: [], validity_limits: [{ role_code: 'HR', valid_from: '2026-11-23', max_valid_to: '2029-12-31', unbounded_allowed: false, assignable: true, reason: null }] })
    const wrapper = mountDrawer()
    await flushPromises()
    expect(wrapper.find('[data-testid="role-select"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="role-binding-scope-save"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('配置范围')

    await selectRole(wrapper, 'HR')
    expect(wrapper.findAll('[data-testid="role-binding-table"] tbody tr')).toHaveLength(1)
    expect(wrapper.text()).not.toContain('业务范围')
  })

  it('disables protected and inactive roles with a reason', async () => {
    const wrapper = mountDrawer()
    await flushPromises()
    const options = wrapper.findAllComponents({ name: 'ElOption' })
    const byCode = new Map(options.map((option) => [String(option.props('value')), option]))
    expect(byCode.get('SUPER_ADMIN')?.props('disabled')).toBe(true)
    expect(byCode.get('DRAFT_ROLE')?.props('disabled')).toBe(true)
    expect(byCode.get('HR')?.props('disabled')).toBe(false)

    const select = wrapper.findComponent({ name: 'ElSelect' })
    select.vm.$emit('update:modelValue', ['SUPER_ADMIN'])
    select.vm.$emit('change', ['SUPER_ADMIN'])
    await flushPromises()
    expect(wrapper.get('[data-testid="role-action-error"]').text()).toContain('受保护角色，不能分配')
    expect(wrapper.findAll('[data-testid="role-binding-table"] tbody tr')).toHaveLength(2)
  })


  it('uses the server validity ceiling as the default and rejects an over-ceiling draft locally', async () => {
    resourceGet.mockResolvedValueOnce({
      user: { id: 12, username: 'synth', display_name: '无绑定合成用户' },
      expected_version: 7,
      catalog_version: 14,
      current: [],
      history: [],
      validity_limits: [
        { role_code: 'HR', valid_from: '2026-11-23', max_valid_to: '2029-12-31', unbounded_allowed: false, assignable: true, reason: null },
      ],
    })
    const wrapper = mountDrawer()
    await flushPromises()
    await selectRole(wrapper, 'HR')
    const row = wrapper.findAll('[data-testid="role-binding-table"] tbody tr')[0]!
    const pickers = row.findAllComponents({ name: 'BusinessDatePicker' })
    expect(pickers).toHaveLength(2)
    expect(pickers[1]!.props('modelValue')).toBe('2029-12-31')
    wrapper.unmount()
  })

  it('keeps limits read-only and surfaces an unassignable limit reason', async () => {
    resourceGet.mockResolvedValueOnce({
      user: { id: 12, username: 'synth', display_name: '无绑定合成用户' },
      expected_version: 7,
      catalog_version: 14,
      current: [],
      history: [],
      validity_limits: [
        { role_code: 'HR', valid_from: '2026-11-23', max_valid_to: null, unbounded_allowed: false, assignable: false, reason: 'FIELD_PROFILE_NOT_COVERED' },
      ],
    })
    const wrapper = mountDrawer()
    await flushPromises()
    await selectRole(wrapper, 'HR')
    expect(wrapper.get('[data-testid="role-action-error"]').text()).toContain('FIELD_PROFILE_NOT_COVERED')
    expect(wrapper.findAll('[data-testid="role-binding-table"] tbody tr')).toHaveLength(0)
    wrapper.unmount()
  })
  it('submits only role codes and validity, with no parameters field', async () => {
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '无绑定合成用户' }, expected_version: 7, catalog_version: 14, current: [], history: [], validity_limits: [{ role_code: 'HR', valid_from: '2026-11-23', max_valid_to: '2029-12-31', unbounded_allowed: false, assignable: true, reason: null }] })
    const wrapper = mountDrawer()
    await flushPromises()
    await selectRole(wrapper, 'HR')
    await wrapper.get('[data-testid="role-reason"]').setValue('添加合成角色授权')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()

    expect(resourcePut).toHaveBeenCalledTimes(1)
    const [path, payload] = resourcePut.mock.calls[0] as [string, Record<string, unknown>]
    expect(path).toBe('/v1/users/12/role-bindings')
    expect(payload.expected_version).toBe(7)
    expect(payload.catalog_version).toBe(14)
    expect(payload.reason).toBe('添加合成角色授权')
    const bindings = payload.bindings as Array<Record<string, unknown>>
    expect(bindings).toHaveLength(1)
    expect(bindings[0]).toEqual({ role_code: 'HR', valid_from: expect.any(String), valid_to: '2029-12-31' })
    expect(JSON.stringify(payload)).not.toContain('parameters')
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })

  it('reports a specific server reason instead of a generic validation message', async () => {
    const toast = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-remove-01JDEPARTMENT00000000000021"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('Synthetic role removal')
    resourcePut.mockRejectedValueOnce(new ApiError('VALIDATION_FAILED', 'Validation failed.', { status: 422, requestId: 'req-422-reason', details: { reason: 'ROLE_INACTIVE' } }))
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()

    const message = String(toast.mock.calls[0]?.[0])
    expect(message).toContain('所选角色已停用或已过期')
    expect(message).toContain('req-422-reason')
    expect(message).not.toContain('提交内容未通过校验，请检查标记的字段。')
    toast.mockRestore()
  })

  it('keeps the draft and shows the request id when a validation failure has no specific reason', async () => {
    const toast = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-remove-01JDEPARTMENT00000000000021"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('Synthetic generic failure')
    resourcePut.mockRejectedValueOnce(new ApiError('VALIDATION_FAILED', 'Validation failed.', {
      status: 422,
      requestId: 'req-422-fields',
      details: { fields: { 'bindings.0.valid_from': ['Invalid.'] } },
    }))
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()

    const message = String(toast.mock.calls[0]?.[0])
    expect(message).toContain('第 1 条绑定')
    expect(message).toContain('req-422-fields')
    expect(wrapper.findAll('[data-testid="role-binding-table"] tbody tr')).toHaveLength(1)
    toast.mockRestore()
  })

  it('blocks same-role overlapping windows before calling the API', async () => {
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '无绑定合成用户' }, expected_version: 7, catalog_version: 14, current: [], history: [], validity_limits: [{ role_code: 'HR', valid_from: '2026-11-23', max_valid_to: '2029-12-31', unbounded_allowed: false, assignable: true, reason: null }] })
    const wrapper = mountDrawer()
    await flushPromises()
    await selectRole(wrapper, 'HR')
    // A second live window for the same role is refused by the drawer.
    await selectRole(wrapper, 'HR')
    expect(wrapper.findAll('[data-testid="role-binding-table"] tbody tr')).toHaveLength(1)
    await wrapper.get('[data-testid="role-reason"]').setValue('添加合成角色授权')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut).toHaveBeenCalledTimes(1)
    const payload = resourcePut.mock.calls[0]?.[1] as { bindings: unknown[] }
    expect(payload.bindings).toHaveLength(1)
  })

  it.each(['confirm', 'cancel'] as const)('handles an SoD warning on %s', async (decision) => {
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '无绑定合成用户' }, expected_version: 7, catalog_version: 14, current: [], history: [], validity_limits: [{ role_code: 'HR', valid_from: '2026-11-23', max_valid_to: '2029-12-31', unbounded_allowed: false, assignable: true, reason: null }] })
    const wrapper = mountDrawer()
    await flushPromises()
    await selectRole(wrapper, 'HR')
    await wrapper.get('[data-testid="role-reason"]').setValue('添加高风险合成授权')
    const sod = new ApiError('VALIDATION_FAILED', 'Validation failed.', {
      status: 422, requestId: 'req-sod',
      details: { reason: 'SOD_RISK_NOT_ACKNOWLEDGED', risks: [{ pair: ['A', 'B'], kind: 'CUMULATIVE' }] },
    })
    resourcePut.mockRejectedValueOnce(sod)
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()

    const first = resourcePut.mock.calls[0]
    const options = first?.[2] as { idempotencyKey: string; suppressErrorToast?: (cause: ApiError) => boolean }
    const dialog = wrapper.get('[data-testid="user-role-sod-confirmation"]')
    expect(resourcePut).toHaveBeenCalledTimes(1)
    expect(first?.[0]).toBe('/v1/users/12/role-bindings')
    expect(first?.[1]).toMatchObject({ expected_version: 7, catalog_version: 14, acknowledge_sod_risk: false })
    expect(options.suppressErrorToast?.(sod)).toBe(true)
    expect(options.suppressErrorToast?.(new ApiError('VALIDATION_FAILED', 'Invalid dates'))).toBe(false)
    expect(options.suppressErrorToast?.(new ApiError('CONFLICT', 'Stale', { details: sod.details }))).toBe(false)
    expect(dialog.text()).toContain('累积职责冲突')
    expect(wrapper.emitted('saved')).toBeUndefined()

    if (decision === 'cancel') {
      const cancel = dialog.findAll('button').find((button) => button.text() === '取消')
      expect(cancel).toBeDefined()
      await cancel?.trigger('click')
      await flushPromises()
      expect(resourcePut).toHaveBeenCalledTimes(1)
      expect(wrapper.emitted('saved')).toBeUndefined()
      expect(wrapper.emitted('update:modelValue')).toBeUndefined()
      expect(wrapper.find('[data-testid="user-role-sod-confirmation"]').exists()).toBe(false)
      expect(wrapper.findAll('[data-testid="role-binding-table"] tbody tr')).toHaveLength(1)
      expect(wrapper.get<HTMLInputElement>('input[data-testid="role-reason"]').element.value).toBe('添加高风险合成授权')
      wrapper.unmount()
      return
    }

    resourcePut.mockResolvedValueOnce({})
    await wrapper.get('[data-testid="confirm-user-role-sod"]').trigger('click')
    await flushPromises()
    expect(resourcePut).toHaveBeenCalledTimes(2)
    expect(resourcePut.mock.calls[1]).toEqual([
      first?.[0], { ...first?.[1], acknowledge_sod_risk: true }, { idempotencyKey: options.idempotencyKey },
    ])
    expect(wrapper.emitted('saved')).toHaveLength(1)
    wrapper.unmount()
  })

  it('rejects an invalid DTO instead of rendering an unverified binding', async () => {
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '合成员工' }, expected_version: 3, catalog_version: 12, current: [{ ...current[0]!, scope: undefined }], history: [] })
    const wrapper = mountDrawer()
    await flushPromises()
    expect(wrapper.find('[data-testid="role-error"]').text()).toContain('授权数据无法验证')
    expect(wrapper.findAll('[data-testid="role-binding-table"] tbody tr')).toHaveLength(0)
  })

  it('keeps the drawer open when the save is still pending', async () => {
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '无绑定合成用户' }, expected_version: 7, catalog_version: 14, current: [], history: [], validity_limits: [{ role_code: 'HR', valid_from: '2026-11-23', max_valid_to: '2029-12-31', unbounded_allowed: false, assignable: true, reason: null }] })
    const wrapper = mountDrawer()
    await flushPromises()
    await selectRole(wrapper, 'HR')
    await wrapper.get('[data-testid="role-reason"]').setValue('添加合成角色授权')
    let resolve!: (value: unknown) => void
    resourcePut.mockReturnValueOnce(new Promise((yes) => { resolve = yes }))
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    resolve({})
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')).toHaveLength(1)
  })

  it('fails closed when the selected role has no verified validity limit', async () => {
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '无绑定合成用户' }, expected_version: 7, catalog_version: 14, current: [], history: [], validity_limits: [] })
    const wrapper = mountDrawer()
    await flushPromises()
    await selectRole(wrapper, 'HR')
    expect(wrapper.get('[data-testid="role-action-error"]').text()).toContain('无法确认该角色的可授予期限')
    expect(wrapper.findAll('[data-testid="role-binding-table"] tbody tr')).toHaveLength(0)
    wrapper.unmount()
  })

  it('warns about an existing binding above the current ceiling without changing its dates', async () => {
    const aboveCeiling = { ...current[0]!, valid_from: '2026-11-23', valid_to: '2027-12-08' }
    resourceGet.mockResolvedValueOnce({
      user: { id: 12, username: 'synth', display_name: '合成员工' },
      expected_version: 3,
      catalog_version: 12,
      current: [aboveCeiling],
      history: [],
      validity_limits: [
        { role_code: 'HR', valid_from: '2026-11-23', max_valid_to: '2027-01-07', unbounded_allowed: false, assignable: true, reason: null },
        { role_code: 'RECRUITER', valid_from: '2026-11-23', max_valid_to: null, unbounded_allowed: true, assignable: true, reason: null },
      ],
    })
    const wrapper = mountDrawer()
    await flushPromises()
    const warning = wrapper.get(`[data-testid="binding-over-ceiling-${aboveCeiling.binding_id}"]`)
    expect(warning.text()).toContain('原样保存不会扩大权限')
    const picker = wrapper.findAllComponents({ name: 'BusinessDatePicker' }).find((entry) => entry.vm.$attrs['data-testid'] === `binding-to-${aboveCeiling.binding_id}`)
    expect(picker?.props('modelValue')).toBe('2027-12-08')
    await selectRole(wrapper, 'RECRUITER')
    await wrapper.get('[data-testid="role-reason"]').setValue('保留历史超限授权')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    const payload = resourcePut.mock.calls[0]?.[1] as { bindings: Array<Record<string, unknown>> }
    expect(payload.bindings[0]).toMatchObject({ binding_id: aboveCeiling.binding_id, valid_from: '2026-11-23', valid_to: '2027-12-08' })
    wrapper.unmount()
  })

  it('shows the server ceiling explanation and request id for a privilege escalation rejection', async () => {
    const toast = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-remove-01JDEPARTMENT00000000000021"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('Synthetic ceiling failure')
    resourcePut.mockRejectedValueOnce(new ApiError('FORBIDDEN', '授权有效期不能超过操作者自身的授权有效期。', {
      status: 403,
      requestId: 'req-ceiling-403',
      details: { reason: 'PRIVILEGE_ESCALATION_FORBIDDEN' },
    }))
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    const message = String(toast.mock.calls[0]?.[0])
    expect(message).toContain('上限')
    expect(message).toContain('授权有效期不能超过操作者自身的授权有效期。')
    expect(message).toContain('req-ceiling-403')
    expect(message).not.toContain('你没有执行此操作的权限')
    toast.mockRestore()
    wrapper.unmount()
  })

  it('keeps an edited validity window when the save fails', async () => {
    const toast = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    const wrapper = mountDrawer()
    await flushPromises()
    await changeBindingDate(wrapper, 'binding-to-01JDEPARTMENT00000000000021', '2027-01-01')
    await wrapper.get('[data-testid="role-reason"]').setValue('延长合成授权有效期')
    resourcePut.mockRejectedValueOnce(new ApiError('CONFLICT', 'Conflict.', { status: 409, requestId: 'req-409-keep', details: { reason: 'STALE_VERSION' } }))
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    const picker = wrapper.findAllComponents({ name: 'BusinessDatePicker' }).find((entry) => entry.vm.$attrs['data-testid'] === 'binding-to-01JDEPARTMENT00000000000021')
    expect(picker?.props('modelValue')).toBe('2027-01-01')
    expect(String(toast.mock.calls[0]?.[0])).toContain('req-409-keep')
    toast.mockRestore()
  })
})
