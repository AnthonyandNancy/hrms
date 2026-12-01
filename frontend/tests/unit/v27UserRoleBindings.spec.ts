import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { defineComponent, h } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/stores/session'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/errors'
import UserRoleDrawer from '@/modules/platform/components/UserRoleDrawer.vue'

const resourceGet = vi.hoisted(() => vi.fn())
const resourcePut = vi.hoisted(() => vi.fn())
vi.mock('@/api/resourceClient', () => ({ resourceGet, resourcePut }))

const current = [
  { binding_id: '01JDEPARTMENT00000000000021', role_code: 'HR', role_name: '人事专员', state: 'ACTIVE', parameters: [{ key: 'department', anchor_type: 'ORG_SUBTREE', anchor_id: 21 }], valid_from: '2026-01-01T00:00:00Z', valid_to: null, granted_by: 4, reason: '合成授权一', source: 'USER_ROLE', row_version: 3 },
  { binding_id: '01JDEPARTMENT00000000000035', role_code: 'HR', role_name: '人事专员', state: 'ACTIVE', parameters: [{ key: 'department', anchor_type: 'ORG_SUBTREE', anchor_id: 35 }], valid_from: '2026-01-01T00:00:00Z', valid_to: null, granted_by: 4, reason: '合成授权二', source: 'USER_ROLE', row_version: 3 },
]
const history = [{ ...current[0]!, binding_id: '01JDEPARTMENTHISTORY000000001', state: 'REVOKED', valid_to: '2025-12-01T00:00:00Z' }]
// eslint-disable-next-line vue/one-component-per-file -- semantic object picker test double
const pickerStub = defineComponent({
  name: 'DepartmentPicker',
  props: { modelValue: Number, disabled: Boolean, asOf: String, label: String },
  emits: ['update:modelValue'],
  setup(props, { emit }) { return () => h('button', { 'data-picker-value': props.modelValue ?? '', onClick: () => emit('update:modelValue', (props.modelValue ?? 20) + 1) }, props.label) },
})
// eslint-disable-next-line vue/one-component-per-file -- overlay slot harness
const Drawer = defineComponent({
  props: { modelValue: Boolean }, emits: ['confirm'],
  setup(props, { slots, emit }) { return () => props.modelValue ? h('div', [slots.default?.(), h('button', { 'data-testid': 'save', onClick: () => emit('confirm') }, '保存')]) : null },
})
function mountDrawer(userId = 12) {
  return mount(UserRoleDrawer, { props: {
    modelValue: true, userId, username: '合成员工',
    roleChoices: [{ code: 'HR', name: '人事专员', parameters: [{ key: 'department', anchor_type: 'ORG_SUBTREE' }] }],
  }, global: { plugins: [ElementPlus], stubs: { FormDrawer: Drawer, DepartmentPicker: pickerStub, CasePicker: true, PayrollRunPicker: true } } })
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().$patch({ principal: { userId: 1, tenantTimezone: 'Asia/Shanghai' } as never })
  resourceGet.mockReset().mockResolvedValue({ user: { id: 12, username: 'synth', display_name: '合成员工' }, expected_version: 3, catalog_version: 12, current, history })
  resourcePut.mockReset().mockResolvedValue({})
})
describe('V2.7 role binding editor', () => {
  it('loads current/history DTO and renders duplicate role instances, scope and validity separately', async () => {
    const wrapper = mountDrawer()
    await flushPromises()
    expect(resourceGet).toHaveBeenCalledExactlyOnceWith('/v1/users/12/role-bindings')
    expect(wrapper.text()).toContain('合成员工')
    expect(wrapper.findAll('[data-testid="role-binding-row"]')).toHaveLength(2)
    expect(wrapper.findAll('[data-testid="role-binding-history-row"]')).toHaveLength(1)
    expect(wrapper.text()).toContain('有效期起（UTC）')
    expect(wrapper.text()).toContain('2026-01-01')
    expect(wrapper.text()).toContain('部门及子部门')
  })
  it('renders and saves a scoped role when the user has no current bindings', async () => {
    resourceGet.mockResolvedValueOnce({
      user: { id: 12, username: 'synth', display_name: '无绑定合成用户' }, expected_version: 7, catalog_version: 14,
      current: [], history: [],
    })
    const wrapper = mountDrawer()
    await flushPromises()
    expect(wrapper.findAll('[data-testid="role-binding-row"]')).toHaveLength(0)
    await wrapper.get('[data-testid="role-add-HR"]').trigger('click')
    expect(wrapper.findAll('[data-testid="role-binding-row"]')).toHaveLength(1)
    const picker = wrapper.findComponent({ name: 'DepartmentPicker' })
    expect(picker.exists()).toBe(true)
    picker.vm.$emit('update:modelValue', 21)
    await wrapper.get('[data-testid="role-reason"]').setValue('添加合成部门授权')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut).toHaveBeenCalledTimes(1)
    const body = resourcePut.mock.calls[0]?.[1]
    expect(body).toMatchObject({
      expected_version: 7, catalog_version: 14, reason: '添加合成部门授权',
      bindings: [expect.objectContaining({
        role_code: 'HR', parameters: [{ key: 'department', anchor_type: 'ORG_SUBTREE', anchor_id: 21 }],
        valid_from: expect.stringMatching(/Z$/), valid_to: null,
      })],
    })
    expect(body.bindings[0]).not.toHaveProperty('binding_id')
  })

  it('rejects impossible UTC calendar dates instead of rolling them forward', async () => {
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-from-0"]').setValue('2026-02-30T10:00')
    await wrapper.get('[data-testid="role-reason"]').setValue('拒绝无效日期')
    await wrapper.get('[data-testid="save"]').trigger('click')
    expect(wrapper.get('[data-testid="role-error"]').text()).toContain('有效的 UTC 日期时间')
    expect(resourcePut).not.toHaveBeenCalled()
  })

  it('detects overlap using UTC calendar fields rather than browser local parsing', async () => {
    resourceGet.mockResolvedValueOnce({
      user: { id: 12, username: 'synth', display_name: '合成员工' }, expected_version: 3, catalog_version: 12,
      current: [
        { ...current[0]!, valid_from: '2026-01-01T00:00:00Z', valid_to: '2026-01-01T02:00:00Z' },
        { ...current[0]!, binding_id: '01JDEPARTMENTSECOND0000000001', valid_from: '2026-01-01T01:00:00Z', valid_to: null },
      ], history: [],
    })
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-from-1"]').setValue('2026-01-01T01:30')
    await wrapper.get('[data-testid="role-reason"]').setValue('检测UTC时间重叠')
    await wrapper.get('[data-testid="save"]').trigger('click')
    expect(wrapper.get('[data-testid="role-error"]').text()).toContain('有效期不能重叠')
    expect(resourcePut).not.toHaveBeenCalled()
  })

  it('ignores an older request response after switching users', async () => {
    const oldResponse = deferred<Record<string, unknown>>()
    const newResponse = deferred<Record<string, unknown>>()
    resourceGet.mockImplementation((path: string) => path === '/v1/users/12/role-bindings' ? oldResponse.promise : newResponse.promise)
    const wrapper = mountDrawer(12)
    await flushPromises()
    await wrapper.setProps({ modelValue: false })
    await wrapper.setProps({ userId: 13 })
    await wrapper.setProps({ modelValue: true })
    newResponse.resolve({ user: { id: 13, display_name: '新用户合成' }, expected_version: 13, catalog_version: 23, current: [], history: [] })
    await flushPromises()
    expect(wrapper.text()).toContain('新用户合成')
    oldResponse.resolve({ user: { id: 12, display_name: '旧用户不应显示' }, expected_version: 12, catalog_version: 22, current: [current[0]!], history: [] })
    await flushPromises()
    expect(wrapper.text()).not.toContain('旧用户不应显示')
    expect(wrapper.text()).toContain('新用户合成')
    await wrapper.get('[data-testid="role-add-HR"]').trigger('click')
    const picker = wrapper.findComponent({ name: 'DepartmentPicker' })
    expect(picker.exists()).toBe(true)
    picker.vm.$emit('update:modelValue', 21)
    await wrapper.get('[data-testid="role-reason"]').setValue('为新用户授权')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut.mock.calls.at(-1)?.[0]).toBe('/v1/users/13/role-bindings')
    expect(resourcePut.mock.calls.at(-1)?.[1]).toMatchObject({ expected_version: 13, catalog_version: 23 })
  })

  it('ignores a pending response after close and reopen for another user', async () => {
    const pending = deferred<Record<string, unknown>>()
    const next = deferred<Record<string, unknown>>()
    resourceGet.mockImplementation((path: string) => path === '/v1/users/12/role-bindings' ? pending.promise : next.promise)
    const wrapper = mountDrawer(12)
    await flushPromises()
    await wrapper.setProps({ modelValue: false })
    pending.resolve({ user: { id: 12, display_name: '关闭后的旧响应' }, expected_version: 3, catalog_version: 12, current, history })
    await flushPromises()
    expect(wrapper.text()).not.toContain('关闭后的旧响应')
    await wrapper.setProps({ userId: 13 })
    await wrapper.setProps({ modelValue: true })
    next.resolve({ user: { id: 13, display_name: '重新打开的新响应' }, expected_version: 13, catalog_version: 23, current: [], history: [] })
    await flushPromises()
    expect(wrapper.text()).toContain('重新打开的新响应')
    expect(wrapper.text()).not.toContain('关闭后的旧响应')
    await wrapper.get('[data-testid="role-add-HR"]').trigger('click')
    const picker = wrapper.findComponent({ name: 'DepartmentPicker' })
    expect(picker.exists()).toBe(true)
    picker.vm.$emit('update:modelValue', 21)
    await wrapper.get('[data-testid="role-reason"]').setValue('重新打开后授权')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut.mock.calls.at(-1)?.[0]).toBe('/v1/users/13/role-bindings')
    expect(resourcePut.mock.calls.at(-1)?.[1]).toMatchObject({ expected_version: 13, catalog_version: 23 })
  })

  it('retry fetch applies a successful response with a fresh request generation', async () => {
    resourceGet.mockRejectedValueOnce(new Error('offline'))
    const wrapper = mountDrawer()
    await flushPromises()
    expect(wrapper.find('[data-testid="role-error"]').exists()).toBe(true)
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '重试成功用户' }, expected_version: 8, catalog_version: 15, current: [current[0]!], history: [] })
    await wrapper.get('[data-testid="role-retry"]').trigger('click')
    await flushPromises()
    expect(resourceGet).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('重试成功用户')
    expect(wrapper.findAll('[data-testid="role-binding-row"]')).toHaveLength(1)
    await wrapper.get('[data-testid="binding-remove-0"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('验证重试版本')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut.mock.calls[0]?.[1]).toMatchObject({ expected_version: 8, catalog_version: 15, bindings: [] })
  })

  it('retry fetch surfaces its own failure and clears loading', async () => {
    resourceGet.mockRejectedValueOnce(new Error('first failure'))
    const wrapper = mountDrawer()
    await flushPromises()
    resourceGet.mockRejectedValueOnce(new Error('retry failure'))
    await wrapper.get('[data-testid="role-retry"]').trigger('click')
    await flushPromises()
    expect(resourceGet).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-testid="role-error"]').text()).toContain('retry failure')
    expect(wrapper.text()).not.toContain('正在读取授权')
  })

  it('uses anchor keys to distinguish same-type Department pickers', async () => {
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '参数键合成' }, expected_version: 3, catalog_version: 12, current: [], history: [] })
    const wrapper = mount(UserRoleDrawer, { props: {
      modelValue: true, userId: 12, username: '参数键合成',
      roleChoices: [{ code: 'MULTI_ANCHOR_KEYS', name: '多范围键合成角色', parameters: [
        { key: 'department_primary', anchor_type: 'ORG_UNIT' },
        { key: 'department_secondary', anchor_type: 'ORG_UNIT' },
        { key: 'case_primary', anchor_type: 'CASE' },
        { key: 'case_secondary', anchor_type: 'CASE' },
        { key: 'payroll_primary', anchor_type: 'PAYROLL_RUN' },
        { key: 'payroll_secondary', anchor_type: 'PAYROLL_RUN' },
      ] }],
    }, global: { plugins: [ElementPlus], stubs: { FormDrawer: Drawer, DepartmentPicker: pickerStub, CasePicker: pickerStub, PayrollRunPicker: pickerStub } } })
    await flushPromises()
    await wrapper.get('[data-testid="role-add-MULTI_ANCHOR_KEYS"]').trigger('click')
    const labels = wrapper.findAll('button').map((button) => button.text()).filter((text) => /^(部门|审批案例|工资批次)（/.test(text))
    expect(labels).toHaveLength(6)
    for (const key of ['department_primary', 'department_secondary', 'case_primary', 'case_secondary', 'payroll_primary', 'payroll_secondary']) {
      expect(labels.some((label) => label.includes(key))).toBe(true)
    }
    expect(new Set(labels).size).toBe(6)
  })

  it('compares anchor tuples independent of parameter order and ignores parameter keys like the service', async () => {
    const params = [
      { key: 'department_primary', anchor_type: 'ORG_UNIT' as const, anchor_id: 21 },
      { key: 'department_secondary', anchor_type: 'ORG_UNIT' as const, anchor_id: 35 },
    ]
    const first = { ...current[0]!, parameters: params, valid_from: '2026-01-01T00:00:00Z', valid_to: '2026-01-02T00:00:00Z' }
    const second = { ...current[0]!, binding_id: '01JDEPARTMENTSECOND0000000001', parameters: [
      { key: 'secondary_alias', anchor_type: 'ORG_UNIT' as const, anchor_id: 35 },
      { key: 'primary_alias', anchor_type: 'ORG_UNIT' as const, anchor_id: 21 },
    ], valid_from: '2026-01-01T12:00:00Z', valid_to: null }
    const third = { ...current[1]!, role_code: 'OTHER', binding_id: '01JDEPARTMENTTHIRD000000000001' }
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: 'anchor语义合成' }, expected_version: 3, catalog_version: 12, current: [first, second, third], history: [] })
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-from-1"]').setValue('2026-01-01T13:00')
    await wrapper.get('[data-testid="binding-to-1"]').setValue('2026-01-01T23:00')
    await wrapper.get('[data-testid="role-reason"]').setValue('只修改别名键但anchor相同')
    await wrapper.get('[data-testid="save"]').trigger('click')
    expect(wrapper.get('[data-testid="role-error"]').text()).toContain('有效期不能重叠')
    expect(resourcePut).not.toHaveBeenCalled()
  })

  it('accepts an untouched sub-minute binding interval while replacing another binding', async () => {
    const precise = { ...current[0]!, valid_from: '2026-01-01T00:00:12.345Z', valid_to: '2026-01-01T00:00:56.789Z' }
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '亚分钟合成' }, expected_version: 3, catalog_version: 12, current: [precise, current[1]!], history: [] })
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-remove-1"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('移除第二实例而保留短期授权')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut).toHaveBeenCalledTimes(1)
    expect(resourcePut.mock.calls[0]?.[1].bindings).toEqual([expect.objectContaining({ valid_from: precise.valid_from, valid_to: precise.valid_to })])
  })

  it('allows adjacent half-open intervals with a shared endpoint', async () => {
    const first = { ...current[0]!, valid_from: '2026-01-01T00:00:12.345Z', valid_to: '2026-01-01T00:00:56.789Z' }
    const second = { ...current[0]!, binding_id: '01JDEPARTMENTSECOND0000000001', valid_from: '2026-01-01T00:00:56.789Z', valid_to: '2026-01-01T00:00:59.999Z' }
    const third = { ...current[1]!, role_code: 'OTHER', binding_id: '01JDEPARTMENTTHIRD000000000001' }
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '边界合成' }, expected_version: 3, catalog_version: 12, current: [first, second, third], history: [] })
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-remove-2"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('删除其他角色，保留相邻授权')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="role-error"]').exists()).toBe(false)
    expect(resourcePut).toHaveBeenCalledTimes(1)
    expect(resourcePut.mock.calls[0]?.[1].bindings).toHaveLength(2)
  })

  it('does not treat distinct precise windows in the same minute as overlapping', async () => {
    const first = { ...current[0]!, valid_from: '2026-01-01T00:00:12.345Z', valid_to: '2026-01-01T00:00:56.789Z' }
    const second = { ...current[0]!, binding_id: '01JDEPARTMENTSECOND0000000001', valid_from: '2026-01-01T00:00:57.000Z', valid_to: '2026-01-01T00:00:59.999Z' }
    const third = { ...current[1]!, role_code: 'OTHER', binding_id: '01JDEPARTMENTTHIRD000000000001' }
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '同分钟合成' }, expected_version: 3, catalog_version: 12, current: [first, second, third], history: [] })
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-remove-2"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('仅删除其他角色实例')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="role-error"]').exists()).toBe(false)
    expect(resourcePut).toHaveBeenCalledTimes(1)
    expect(resourcePut.mock.calls[0]?.[1].bindings).toHaveLength(2)
  })

  it('clearing an existing expiration sends null for an open-ended binding', async () => {
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '合成员工' }, expected_version: 3, catalog_version: 12, current: [{ ...current[0]!, valid_to: '2026-12-31T00:00:00Z' }], history: [] })
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-to-0"]').setValue('')
    await wrapper.get('[data-testid="role-reason"]').setValue('移除授权截止日期')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut).toHaveBeenCalledTimes(1)
    expect(resourcePut.mock.calls[0]?.[1].bindings[0]).toMatchObject({ valid_to: null })
  })

  it('renders an unavailable label instead of throwing for malformed history instants', async () => {
    resourceGet.mockResolvedValueOnce({
      user: { id: 12, username: 'synth', display_name: '合成员工' }, expected_version: 3, catalog_version: 12,
      current, history: [{ ...history[0]!, valid_from: 'not-a-date', valid_to: 'also-invalid' }],
    })
    const wrapper = mountDrawer()
    await flushPromises()
    expect(wrapper.text()).toContain('日期不可用')
  })

  it('preserves seconds and milliseconds for an untouched retained binding', async () => {
    const precise = { ...current[0]!, valid_from: '2026-01-01T00:00:12.345Z', valid_to: '2026-01-01T12:34:56.789Z' }
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '合成员工' }, expected_version: 3, catalog_version: 12, current: [precise, current[1]!], history })
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-remove-1"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('移除另一个实例')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut).toHaveBeenCalledTimes(1)
    expect(resourcePut.mock.calls[0]?.[1].bindings).toEqual([expect.objectContaining({
      binding_id: precise.binding_id, valid_from: precise.valid_from, valid_to: precise.valid_to,
    })])
  })

  it('serializes a changed UTC minute without losing the Z suffix', async () => {
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-from-0"]').setValue('2026-01-01T00:01')
    await wrapper.get('[data-testid="role-reason"]').setValue('调整授权起始时间')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut.mock.calls[0]?.[1].bindings[0]).toMatchObject({ valid_from: '2026-01-01T00:01:00.000Z' })
  })

  it('sends only the retained binding in one whole replacement PUT with both versions and reason', async () => {
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-remove-0"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('撤销合成部门一')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut).toHaveBeenCalledTimes(1)
    expect(resourcePut.mock.calls[0]).toEqual(['/v1/users/12/role-bindings', {
      expected_version: 3, catalog_version: 12, bindings: [{
        binding_id: current[1]!.binding_id, role_code: 'HR', parameters: current[1]!.parameters,
        valid_from: '2026-01-01T00:00:00Z', valid_to: null,
      }], reason: '撤销合成部门一',
    }, expect.objectContaining({ idempotencyKey: expect.any(String) })])
  })
  it('preserves draft and does not emit saved when the atomic replacement fails', async () => {
    resourcePut.mockRejectedValueOnce(new ApiError('CONFLICT', 'Untrusted message', { details: { reason: 'STALE_CATALOG' } }))
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-remove-0"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('测试原子写入失败')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="role-error"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="role-reason"]').element).toHaveProperty('value', '测试原子写入失败')
    expect(wrapper.emitted('saved')).toBeUndefined()
  })
})
