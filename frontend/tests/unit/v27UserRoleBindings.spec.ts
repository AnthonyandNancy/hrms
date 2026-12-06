import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { defineComponent, h } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/stores/session'
import { ElMessage } from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/errors'
import UserRoleDrawer from '@/modules/platform/components/UserRoleDrawer.vue'
import RoleBindingScopeDialog from '@/modules/platform/components/RoleBindingScopeDialog.vue'

const resourceGet = vi.hoisted(() => vi.fn())
const resourcePut = vi.hoisted(() => vi.fn())
vi.mock('@/api/resourceClient', () => ({ resourceGet, resourcePut }))

const current = [
  { binding_id: '01JDEPARTMENT00000000000021', auth_version: 4, role_code: 'HR', role_name: '人事专员', state: 'ACTIVE', parameters: [{ key: 'department', anchor_type: 'ORG_SUBTREE', anchor_id: 21 }], valid_from: '2026-01-01', valid_to: null, granted_by: 4, reason: '合成授权一', source: 'USER_ROLE', row_version: 3 },
  { binding_id: '01JDEPARTMENT00000000000035', auth_version: 4, role_code: 'HR', role_name: '人事专员', state: 'ACTIVE', parameters: [{ key: 'department', anchor_type: 'ORG_SUBTREE', anchor_id: 35 }], valid_from: '2026-01-01', valid_to: null, granted_by: 4, reason: '合成授权二', source: 'USER_ROLE', row_version: 3 },
]
const currentForOtherUser = (id: string) => ({ ...current[0]!, binding_id: id })
const history = [{ ...current[0]!, binding_id: current[0]!.binding_id, auth_version: 3, state: 'REVOKED', valid_from: '2025-11-01', valid_to: '2025-12-01' }]
const currentForValidation = (suffix: string) => current.map((row, index) => ({ ...row, binding_id: `01JVALIDATION${suffix}${String(index + 1).padStart(16, '0')}` }))
function makePickerStub(name: string) {
  // eslint-disable-next-line vue/one-component-per-file -- semantic picker test doubles
  return defineComponent({
    name,
    props: { modelValue: Number, disabled: Boolean, asOf: String, label: String },
    emits: ['update:modelValue'],
    setup(props, { emit }) { return () => h('button', { 'data-picker-value': props.modelValue ?? '', 'aria-label': props.label, onClick: () => emit('update:modelValue', (props.modelValue ?? 20) + 1) }, '搜索并选择对象') },
  })
}
const pickerStub = makePickerStub('DepartmentPicker')
const casePickerStub = makePickerStub('CasePicker')
const payrollPickerStub = makePickerStub('PayrollRunPicker')

// eslint-disable-next-line vue/one-component-per-file -- overlay slot harness
const Drawer = defineComponent({
  name: 'FormDrawer',
  props: { modelValue: Boolean, title: String, confirmLoading: Boolean, confirmDisabled: Boolean },
  emits: ['confirm', 'update:modelValue'],
  setup(props, { slots, emit }) {
    return () => props.modelValue ? h('div', [
      h('h2', props.title),
      slots.default?.({}),
      h('button', { 'data-testid': 'drawer-close', disabled: props.confirmLoading, onClick: () => emit('update:modelValue', false) }, '关闭'),
      h('button', { 'data-testid': 'drawer-cancel', disabled: props.confirmLoading, onClick: () => emit('update:modelValue', false) }, '取消'),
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
function mountDrawer(userId = 12) {
  return mount(UserRoleDrawer, { props: {
    modelValue: true, userId, username: '合成员工',
    roleChoices: [{ code: 'HR', name: '人事专员', parameters: [{ key: 'department', anchor_type: 'ORG_SUBTREE' }] }],
  }, global: { plugins: [ElementPlus], stubs: { FormDrawer: Drawer, FormDialog: Dialog, DepartmentPicker: pickerStub, CasePicker: true, PayrollRunPicker: true } } })
}

async function configureScope(wrapper: ReturnType<typeof mountDrawer>, index: number, pickerName: 'DepartmentPicker' | 'CasePicker' | 'PayrollRunPicker' = 'DepartmentPicker') {
  await wrapper.get(`[data-testid="binding-scope-${index}"]`).trigger('click')
  await flushPromises()
  const scope = wrapper.findComponent(RoleBindingScopeDialog)
  expect(scope.exists()).toBe(true)
  const picker = scope.findComponent({ name: pickerName })
  expect(picker.exists()).toBe(true)
  picker.vm.$emit('update:modelValue', 21)
  await flushPromises()
  await wrapper.get('[data-testid="role-binding-scope-save"]').trigger('click')
  await flushPromises()
}

async function changeBindingDate(wrapper: ReturnType<typeof mountDrawer>, id: string, value: string) {
  const picker = wrapper.findAllComponents({ name: 'BusinessDatePicker' }).find((entry) => entry.vm.$attrs['data-testid'] === id)
  expect(picker).toBeDefined()
  picker?.vm.$emit('update:modelValue', value)
  await flushPromises()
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
  it('shows an Element Plus Toast for non-field failures while keeping the draft', async () => {
    const toast = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-remove-0"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('Synthetic toast classification')
    resourcePut.mockRejectedValueOnce(new ApiError('CONFLICT', 'Conflict.', { status: 409, requestId: 'req-toast-409', details: { reason: 'STALE_VERSION' } }))
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(toast).toHaveBeenCalledOnce()
    expect(String(toast.mock.calls[0]?.[0])).toContain('req-toast-409')
    expect(wrapper.emitted('saved')).toBeUndefined()
    toast.mockRestore()
  })

  it('loads current/history DTO and renders duplicate role instances, scope and validity separately', async () => {
    const wrapper = mountDrawer()
    await flushPromises()
    expect(resourceGet).toHaveBeenCalledExactlyOnceWith('/v1/users/12/role-bindings')
    expect(wrapper.text()).toContain('合成员工')
    expect(wrapper.findAll('[data-testid="role-binding-row"]')).toHaveLength(2)
    expect(wrapper.findAll('[data-testid="role-binding-history-row"]')).toHaveLength(1)
    expect(wrapper.text()).toContain('有效期起（UTC 日期）')
    expect((wrapper.get('[data-testid="binding-from-0"]') as unknown as { element: HTMLInputElement }).element.value).toBe('2026-01-01')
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
    expect(wrapper.get('[data-testid="binding-scope-pending-0"]').text()).toContain('配置后才生效')
    await configureScope(wrapper, 0)
    await wrapper.get('[data-testid="role-reason"]').setValue('添加合成部门授权')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut).toHaveBeenCalledTimes(1)
    const body = resourcePut.mock.calls[0]?.[1]
    expect(body).toMatchObject({
      expected_version: 7, catalog_version: 14, reason: '添加合成部门授权',
      bindings: [expect.objectContaining({
        role_code: 'HR', parameters: [{ key: 'department', anchor_type: 'ORG_SUBTREE', anchor_id: 21 }],
        valid_from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), valid_to: null,
      })],
    })
    expect(body.bindings[0]).not.toHaveProperty('binding_id')
  })

  it('rejects impossible UTC calendar dates with a Toast instead of rolling them forward', async () => {
    const toast = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    const wrapper = mountDrawer()
    await flushPromises()
    await changeBindingDate(wrapper, 'binding-from-0', '2026-02-30')
    await wrapper.get('[data-testid="role-reason"]').setValue('拒绝无效日期')
    await wrapper.get('[data-testid="save"]').trigger('click')
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('有效的 YYYY-MM-DD 日期'))
    expect(resourcePut).not.toHaveBeenCalled()
    toast.mockRestore()
  })

  it('detects overlap using UTC calendar fields rather than browser local parsing', async () => {
    const toast = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    resourceGet.mockResolvedValueOnce({
      user: { id: 12, username: 'synth', display_name: '合成员工' }, expected_version: 3, catalog_version: 12,
      current: [
        { ...current[0]!, valid_from: '2026-01-01', valid_to: '2026-01-02' },
        { ...current[0]!, binding_id: '01JDEPARTMENTSECOND0000000001', valid_from: '2026-01-01', valid_to: null },
      ], history: [],
    })
    const wrapper = mountDrawer()
    await flushPromises()
    await changeBindingDate(wrapper, 'binding-from-1', '2026-01-01')
    await changeBindingDate(wrapper, 'binding-to-1', '2026-01-03')
    await wrapper.get('[data-testid="role-reason"]').setValue('检测UTC时间重叠')
    await wrapper.get('[data-testid="save"]').trigger('click')
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('有效期不能重叠'))
    expect(resourcePut).not.toHaveBeenCalled()
    toast.mockRestore()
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
    newResponse.resolve({ user: { id: 13, username: 'new-user', display_name: '新用户合成' }, expected_version: 13, catalog_version: 23, current: [], history: [] })
    await flushPromises()
    expect(wrapper.text()).toContain('新用户合成')
    oldResponse.resolve({ user: { id: 12, username: 'old-user', display_name: '旧用户不应显示' }, expected_version: 12, catalog_version: 22, current: [current[0]!], history: [] })
    await flushPromises()
    expect(wrapper.text()).not.toContain('旧用户不应显示')
    expect(wrapper.text()).toContain('新用户合成')
    await wrapper.get('[data-testid="role-add-HR"]').trigger('click')
    await configureScope(wrapper, 0)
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
    pending.resolve({ user: { id: 12, username: 'old-user', display_name: '关闭后的旧响应' }, expected_version: 3, catalog_version: 12, current, history })
    await flushPromises()
    expect(wrapper.text()).not.toContain('关闭后的旧响应')
    await wrapper.setProps({ userId: 13 })
    await wrapper.setProps({ modelValue: true })
    next.resolve({ user: { id: 13, username: 'new-user', display_name: '重新打开的新响应' }, expected_version: 13, catalog_version: 23, current: [], history: [] })
    await flushPromises()
    expect(wrapper.text()).toContain('重新打开的新响应')
    expect(wrapper.text()).not.toContain('关闭后的旧响应')
    await wrapper.get('[data-testid="role-add-HR"]').trigger('click')
    await configureScope(wrapper, 0)
    await wrapper.get('[data-testid="role-reason"]').setValue('重新打开后授权')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut.mock.calls.at(-1)?.[0]).toBe('/v1/users/13/role-bindings')
    expect(resourcePut.mock.calls.at(-1)?.[1]).toMatchObject({ expected_version: 13, catalog_version: 23 })
  })

  it('fails closed on malformed binding DTOs and never permits replacement writes', async () => {
    const validResponse = { user: { id: 12, username: 'synth', display_name: '校验合成用户' }, expected_version: 3, catalog_version: 12, current, history }
    const malformedResponses = [
      { ...validResponse, current: undefined }, { ...validResponse, current: null }, { ...validResponse, current: {} },
      { ...validResponse, history: undefined }, { ...validResponse, history: null }, { ...validResponse, history: {} },
      { ...validResponse, expected_version: null }, { ...validResponse, expected_version: 0 },
      { ...validResponse, expected_version: 3.5 }, { ...validResponse, expected_version: Number.MAX_SAFE_INTEGER + 1 },
      { ...validResponse, catalog_version: null }, { ...validResponse, catalog_version: '12' },
      { ...validResponse, catalog_version: Number.NaN }, { ...validResponse, catalog_version: -1 },
      { ...validResponse, user: null }, { ...validResponse, user: { ...validResponse.user, id: 13 } },
      { ...validResponse, user: { ...validResponse.user, user_id: 12 } },
      { ...validResponse, user: { ...validResponse.user, username: '' } },
      { ...validResponse, current: [{ ...current[0]!, binding_id: '' }] },
      { ...validResponse, current: [{ ...current[0]!, role_code: '' }] },
      { ...validResponse, current: [{ ...current[0]!, binding_id: 12 }] },
      { ...validResponse, current: [{ ...current[0]!, role_name: undefined }] },
      { ...validResponse, current: [{ ...current[0]!, role_name: null }] },
      { ...validResponse, current: [{ ...current[0]!, granted_by: '1' }] },
      { ...validResponse, current: [{ ...current[0]!, reason: null }] },
      { ...validResponse, current: [{ ...current[0]!, parameters: [{ key: 'x', anchor_type: ['ORG_UNIT'], anchor_id: 1 }] }] },
      { ...validResponse, current: [{ ...current[0]!, parameters: [{ key: 'x', anchor_type: 'ORG_UNIT', anchor_id: 1, unexpected: true }] }] },
      { ...validResponse, current: [{ ...current[0]! }, { ...current[0]!, role_code: 'ANOTHER_ROLE' }] },
      { ...validResponse, current: currentForValidation('DUPLICATE'), history: [{ ...history[0]!, binding_id: currentForValidation('DUPLICATE')[0]!.binding_id, auth_version: 4 }] },
      { ...validResponse, history: [{ ...history[0]!, auth_version: 4 }] },
      { ...validResponse, current: [{ ...current[0]!, valid_from: 'not-a-date' }] },
      { ...validResponse, current: [{ ...current[0]!, valid_from: '2026-02-30' }] },
      { ...validResponse, current: [{ ...current[0]!, valid_to: '2026-02-30' }] },
      { ...validResponse, current: [{ ...current[0]!, parameters: {} }] },
      { ...validResponse, current: [{ ...current[0]!, parameters: [{ key: '', anchor_type: 'ORG_UNIT', anchor_id: 1 }] }] },
      { ...validResponse, current: [{ ...current[0]!, parameters: [{ key: 'x', anchor_type: 'COMPANY', anchor_id: 1 }] }] },
      { ...validResponse, current: [{ ...current[0]!, parameters: [{ key: 'x', anchor_type: 'ORG_UNIT', anchor_id: null }] }] },
      { ...validResponse, current: [{ ...current[0]!, parameters: [{ key: 'x', anchor_type: 'ORG_UNIT', anchor_id: 1 }, { key: 'x', anchor_type: 'CASE', anchor_id: 1 }] }] },
      { ...validResponse, current: [{ ...current[0]!, valid_to: '2025-12-31' }] },
      { ...validResponse, history: [{ ...history[0]!, valid_from: 'not-a-date' }] },
      { ...validResponse, user: { ...validResponse.user, id: '12' } },
      { ...validResponse, user: { ...validResponse.user, display_name: '' } },
    ]
    for (const invalidResponse of malformedResponses) {
      resourceGet.mockResolvedValueOnce(invalidResponse)
      resourcePut.mockClear()
      const wrapper = mountDrawer()
      await flushPromises()
      expect(wrapper.get('[data-testid="role-error"]').text()).toContain('无法验证')
      expect(wrapper.findAll('[data-testid="role-binding-row"]')).toHaveLength(0)
      expect(wrapper.get('[data-testid="role-add-HR"]').attributes('disabled')).toBeDefined()
      expect(wrapper.find('[data-testid="role-retry"]').exists()).toBe(true)
      await wrapper.get('[data-testid="save"]').trigger('click')
      expect(resourcePut).not.toHaveBeenCalled()
      wrapper.unmount()
    }
  })

  it('disables the footer confirmation while the initial binding response is pending', async () => {
    const pending = deferred<Record<string, unknown>>()
    resourceGet.mockImplementationOnce(() => pending.promise)
    const wrapper = mountDrawer()
    const drawer = wrapper.findComponent({ name: 'FormDrawer' })
    expect(drawer.props('confirmDisabled')).toBe(true)
    expect(drawer.props('confirmLoading')).toBe(false)
    expect(wrapper.get('[data-testid="save"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="drawer-cancel"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('[data-testid="drawer-close"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('[data-testid="drawer-cancel"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([[false]])
    wrapper.unmount()

    const reopenedPending = deferred<Record<string, unknown>>()
    resourceGet.mockImplementationOnce(() => reopenedPending.promise)
    const reopened = mountDrawer()
    const reopenedDrawer = reopened.findComponent({ name: 'FormDrawer' })
    expect(reopenedDrawer.props('confirmDisabled')).toBe(true)
    expect(reopenedDrawer.props('confirmLoading')).toBe(false)
    expect(reopened.get('[data-testid="drawer-cancel"]').attributes('disabled')).toBeUndefined()
    reopenedPending.resolve({ user: { id: 12, username: 'synth', display_name: '加载完成用户' }, expected_version: 3, catalog_version: 12, current: currentForValidation('LOADING'), history: [] })
    await flushPromises()
    expect(reopened.get('[data-testid="save"]').attributes('disabled')).toBeUndefined()
  })

  it('disables confirmation but keeps cancel and retry available after malformed GET response', async () => {
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '坏数据用户' }, expected_version: 3, catalog_version: 12, current: [], history: null })
    const wrapper = mountDrawer()
    await flushPromises()
    expect(wrapper.find('[data-testid="role-retry"]').exists()).toBe(true)
    const drawer = wrapper.findComponent({ name: 'FormDrawer' })
    expect(drawer.props('confirmDisabled')).toBe(true)
    expect(drawer.props('confirmLoading')).toBe(false)
    expect(wrapper.get('[data-testid="save"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="drawer-cancel"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('[data-testid="drawer-close"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('[data-testid="drawer-cancel"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([[false]])
    await wrapper.get('[data-testid="save"]').trigger('click')
    expect(resourcePut).not.toHaveBeenCalled()

    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '重试恢复用户' }, expected_version: 4, catalog_version: 12, current: currentForValidation('RETRY'), history: [] })
    await wrapper.get('[data-testid="role-retry"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('重试恢复用户')
    expect(wrapper.findComponent({ name: 'FormDrawer' }).props('confirmDisabled')).toBe(false)
    expect(wrapper.findComponent({ name: 'FormDrawer' }).props('confirmLoading')).toBe(false)
  })

  it('retry fetch applies a successful response with a fresh request generation', async () => {
    resourceGet.mockRejectedValueOnce(new Error('offline'))
    const wrapper = mountDrawer()
    await flushPromises()
    expect(wrapper.find('[data-testid="role-error"]').exists()).toBe(true)
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '重试成功用户' }, expected_version: 8, catalog_version: 15, current: [currentForOtherUser('01JDEPARTMENTRETRY0000000000001')], history: [] })
    await wrapper.get('[data-testid="role-retry"]').trigger('click')
    await flushPromises()
    expect(resourceGet).toHaveBeenCalledTimes(2)
    expect(wrapper.findComponent({ name: 'FormDrawer' }).props('confirmLoading')).toBe(false)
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

  it('visibly distinguishes default and type-like keys across every picker type', async () => {
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '参数键合成' }, expected_version: 3, catalog_version: 12, current: [], history: [] })
    const wrapper = mount(UserRoleDrawer, { props: {
      modelValue: true, userId: 12, username: '参数键合成',
      roleChoices: [
        { code: 'TWO_DEPARTMENTS', name: '双部门', parameters: [
          { key: 'department', anchor_type: 'ORG_UNIT' }, { key: 'org_unit', anchor_type: 'ORG_UNIT' },
        ] },
        { code: 'TWO_CASES', name: '双案例', parameters: [
          { key: 'department', anchor_type: 'CASE' }, { key: 'case', anchor_type: 'CASE' },
        ] },
        { code: 'TWO_PAYROLL_RUNS', name: '双工资批次', parameters: [
          { key: 'department', anchor_type: 'PAYROLL_RUN' }, { key: 'payroll_run', anchor_type: 'PAYROLL_RUN' },
        ] },
      ],
    }, global: { plugins: [ElementPlus], stubs: { FormDrawer: Drawer, DepartmentPicker: pickerStub, CasePicker: casePickerStub, PayrollRunPicker: payrollPickerStub } } })
    await flushPromises()
    for (const code of ['TWO_DEPARTMENTS', 'TWO_CASES', 'TWO_PAYROLL_RUNS']) await wrapper.get(`[data-testid="role-add-${code}"]`).trigger('click')
    await wrapper.get('[data-testid="binding-scope-0"]').trigger('click')
    await flushPromises()
    const departmentScope = wrapper.findComponent(RoleBindingScopeDialog)
    expect(departmentScope.text()).toContain('部门（department）')
    expect(departmentScope.text()).toContain('部门（org_unit）')
    expect(departmentScope.findAllComponents({ name: 'DepartmentPicker' })).toHaveLength(2)
    await wrapper.get('[data-testid="role-binding-scope-save"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="binding-scope-1"]').trigger('click')
    await flushPromises()
    const caseScope = wrapper.findComponent(RoleBindingScopeDialog)
    expect(caseScope.text()).toContain('审批案例（department）')
    expect(caseScope.text()).toContain('审批案例（case）')
    expect(caseScope.findAllComponents({ name: 'CasePicker' })).toHaveLength(2)
    await wrapper.get('[data-testid="role-binding-scope-save"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="binding-scope-2"]').trigger('click')
    await flushPromises()
    const payrollScope = wrapper.findComponent(RoleBindingScopeDialog)
    expect(payrollScope.text()).toContain('工资批次（department）')
    expect(payrollScope.text()).toContain('工资批次（payroll_run）')
    expect(payrollScope.findAllComponents({ name: 'PayrollRunPicker' })).toHaveLength(2)
    expect(wrapper.findAll('[data-testid="role-binding-row"]')).toHaveLength(3)
  })

  it('requires explicit selection before saving an assigned-case scope', async () => {
    resourceGet.mockResolvedValueOnce({
      user: { id: 12, username: 'synth', display_name: '合成审批员' },
      expected_version: 3, catalog_version: 12, current: [], history: [],
    })
    const wrapper = mountDrawer()
    await wrapper.setProps({ roleChoices: [{
      code: 'HR_ADMIN', name: '人事管理员',
      parameters: [{ key: 'case', anchor_type: 'CASE' }], assigned_case_parameter: 'case',
    }] })
    await flushPromises()
    await wrapper.get('[data-testid="role-add-HR_ADMIN"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('添加当前待办授权')
    await wrapper.get('[data-testid="save"]').trigger('click')
    expect(resourcePut).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="binding-scope-0"]').trigger('click')
    await flushPromises()
    const scope = wrapper.findComponent(RoleBindingScopeDialog)
    const choice = scope.findComponent({ name: 'ElCheckbox' })
    expect(choice.text()).toBe('按当前待办授权')
    choice.vm.$emit('update:modelValue', true)
    await flushPromises()
    await wrapper.get('[data-testid="role-binding-scope-save"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut.mock.calls[0]?.[1].bindings[0].parameters).toEqual([
      { key: 'case', anchor_type: 'CASE', anchor_id: null },
    ])
  })

  it('compares anchor tuples independent of parameter order and ignores parameter keys like the service', async () => {
    const toast = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    const params = [
      { key: 'department_primary', anchor_type: 'ORG_UNIT' as const, anchor_id: 21 },
      { key: 'department_secondary', anchor_type: 'ORG_UNIT' as const, anchor_id: 35 },
    ]
    const first = { ...current[0]!, parameters: params, valid_from: '2026-01-01', valid_to: '2026-01-02' }
    const second = { ...current[0]!, binding_id: '01JDEPARTMENTSECOND0000000001', parameters: [
      { key: 'secondary_alias', anchor_type: 'ORG_UNIT' as const, anchor_id: 35 },
      { key: 'primary_alias', anchor_type: 'ORG_UNIT' as const, anchor_id: 21 },
    ], valid_from: '2026-01-01', valid_to: null }
    const third = { ...current[1]!, role_code: 'OTHER', binding_id: '01JDEPARTMENTTHIRD000000000001' }
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: 'anchor语义合成' }, expected_version: 3, catalog_version: 12, current: [first, second, third], history: [] })
    const wrapper = mountDrawer()
    await flushPromises()
    await changeBindingDate(wrapper, 'binding-to-1', '2026-01-03')
    await wrapper.get('[data-testid="role-reason"]').setValue('只修改别名键但anchor相同')
    await wrapper.get('[data-testid="save"]').trigger('click')
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('有效期不能重叠'))
    expect(resourcePut).not.toHaveBeenCalled()
    toast.mockRestore()
  })

  it('allows adjacent half-open intervals with a shared endpoint', async () => {
    const first = { ...current[0]!, valid_from: '2026-01-01', valid_to: '2026-01-02' }
    const second = { ...current[0]!, binding_id: '01JDEPARTMENTSECOND0000000001', valid_from: '2026-01-02', valid_to: '2026-01-03' }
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

  it('clearing an existing expiration sends null for an open-ended binding', async () => {
    resourceGet.mockResolvedValueOnce({ user: { id: 12, username: 'synth', display_name: '合成员工' }, expected_version: 3, catalog_version: 12, current: [{ ...current[0]!, valid_to: '2026-12-31' }], history: [] })
    const wrapper = mountDrawer()
    await flushPromises()
    await changeBindingDate(wrapper, 'binding-to-0', '')
    await wrapper.get('[data-testid="role-reason"]').setValue('移除授权截止日期')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut).toHaveBeenCalledTimes(1)
    expect(resourcePut.mock.calls[0]?.[1].bindings[0]).toMatchObject({ valid_to: null })
  })

  it('fails closed when a history row contains malformed instants', async () => {
    resourceGet.mockResolvedValueOnce({
      user: { id: 12, username: 'synth', display_name: '合成员工' }, expected_version: 3, catalog_version: 12,
      current: currentForValidation('HISTORY'), history: [{ ...history[0]!, valid_from: 'not-a-date', valid_to: 'also-invalid' }],
    })
    const wrapper = mountDrawer()
    await flushPromises()
    expect(wrapper.find('[data-testid="role-error"]').text()).toContain('无法验证')
    expect(wrapper.find('[data-testid="role-retry"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="role-history"]').exists()).toBe(false)
  })

  it('serializes a changed strict UTC date', async () => {
    const wrapper = mountDrawer()
    await flushPromises()
    await changeBindingDate(wrapper, 'binding-from-0', '2026-01-02')
    await wrapper.get('[data-testid="role-reason"]').setValue('调整授权起始时间')
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(resourcePut.mock.calls[0]?.[1].bindings[0]).toMatchObject({ valid_from: '2026-01-02' })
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
        valid_from: '2026-01-01', valid_to: null,
      }], reason: '撤销合成部门一', acknowledge_sod_risk: false,
    }, expect.objectContaining({ idempotencyKey: expect.any(String) })])
  })
  it('opens the SoD confirmation only for SOD_RISK_NOT_ACKNOWLEDGED and retries the same request with acknowledgement', async () => {
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-remove-0"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('Synthetic SoD assignment')
    resourcePut
      .mockRejectedValueOnce(new ApiError('VALIDATION_FAILED', 'The given data was invalid.', {
        status: 422,
        requestId: 'req-sod-1',
        fieldErrors: { acknowledge_sod_risk: ['This replacement creates a separation-of-duties risk. Confirm to proceed.'] },
        details: {
          reason: 'SOD_RISK_NOT_ACKNOWLEDGED',
          risks: [{ pair: ['iam.audit.read', 'iam.binding.manage'], kind: 'CUMULATIVE' }],
        },
      }))
      .mockResolvedValueOnce({})
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()

    const sosDialog = wrapper.get('[data-testid="user-role-sod-confirmation"]')
    expect(sosDialog.text()).toContain('职责分离')
    expect(wrapper.find('[data-testid="role-error"]').exists()).toBe(false)


    await sosDialog.get('[data-testid="confirm-user-role-sod"]').trigger('click')
    await flushPromises()
    expect(resourcePut).toHaveBeenCalledTimes(2)
    const first = resourcePut.mock.calls[0]
    const second = resourcePut.mock.calls[1]
    expect(first?.[1].acknowledge_sod_risk).toBe(false)
    expect(second?.[1]).toMatchObject({ acknowledge_sod_risk: true })
    expect(second?.[1].bindings).toEqual(first?.[1].bindings)
    expect(second?.[1].expected_version).toBe(first?.[1].expected_version)
    expect(second?.[2]?.idempotencyKey).toBe(first?.[2]?.idempotencyKey)
    expect(wrapper.emitted('saved')).toEqual([[]])
  })

  it('does not open SoD confirmation for an unrelated 422 and shows a Toast', async () => {
    const toast = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-remove-0"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('Synthetic unrelated validation')
    resourcePut.mockRejectedValueOnce(new ApiError('VALIDATION_FAILED', 'The given data was invalid.', {
      status: 422,
      requestId: 'req-fields-1',
      fieldErrors: { bindings: ['Two bindings for the same role, anchors and validity window overlap.'] },
      details: { reason: 'BINDING_OVERLAP' },
    }))
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="user-role-sod-confirmation"]').exists()).toBe(false)
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('范围'))
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('req-fields-1'))
    toast.mockRestore()
  })

  it.each([
    ['forbidden', new ApiError('FORBIDDEN', 'Forbidden.', { status: 403, requestId: 'req-role-403' })],
    ['conflict', new ApiError('CONFLICT', 'Conflict.', { status: 409, requestId: 'req-role-409', details: { reason: 'STALE_VERSION' } })],
    ['network', new ApiError('NETWORK_ERROR', 'network', { status: 0 })],
    ['server', new ApiError('INTERNAL', 'boom', { status: 500, requestId: 'req-role-500' })],
  ])('shows actionable Chinese Toast feedback for %s failures without closing the draft', async (_kind, failure) => {
    const toast = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-remove-0"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('Synthetic failure classification')
    resourcePut.mockRejectedValueOnce(failure)
    await wrapper.get('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(toast).toHaveBeenCalledOnce()
    expect(String(toast.mock.calls[0]?.[0])).not.toBe('')
    expect(String(toast.mock.calls[0]?.[0])).not.toContain('The given data was invalid.')
    expect(wrapper.emitted('saved')).toBeUndefined()
    expect(wrapper.find('[data-testid="role-reason"]').element).toHaveProperty('value', 'Synthetic failure classification')
    toast.mockRestore()
  })

  it('preserves draft and does not emit saved when the atomic replacement fails', async () => {
    const toast = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    const pendingPut = deferred<void>()
    resourcePut.mockImplementationOnce(() => pendingPut.promise)
    const wrapper = mountDrawer()
    await flushPromises()
    await wrapper.get('[data-testid="binding-remove-0"]').trigger('click')
    await wrapper.get('[data-testid="role-reason"]').setValue('测试原子写入失败')
    await wrapper.get('[data-testid="save"]').trigger('click')
    expect(wrapper.findComponent({ name: 'FormDrawer' }).props('confirmLoading')).toBe(true)
    expect(wrapper.findComponent({ name: 'FormDrawer' }).props('confirmDisabled')).toBe(false)
    expect(wrapper.get('[data-testid="drawer-cancel"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="drawer-close"]').attributes('disabled')).toBeDefined()
    pendingPut.reject(new ApiError('CONFLICT', 'Untrusted message', { details: { reason: 'STALE_CATALOG' } }))
    await flushPromises()
    expect(resourcePut).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenCalledOnce()
    expect(wrapper.get('[data-testid="role-reason"]').element).toHaveProperty('value', '测试原子写入失败')
    expect(wrapper.emitted('saved')).toBeUndefined()
    toast.mockRestore()
  })
})
