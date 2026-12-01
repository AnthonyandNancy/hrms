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
function mountDrawer() {
  return mount(UserRoleDrawer, { props: {
    modelValue: true, userId: 12, username: '合成员工',
    roleChoices: [{ code: 'HR', name: '人事专员', anchor_types: ['ORG_SUBTREE'] }],
  }, global: { plugins: [ElementPlus], stubs: { FormDrawer: Drawer, DepartmentPicker: pickerStub, CasePicker: true, PayrollRunPicker: true } } })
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
        valid_from: '2026-01-01T00:00:00.000Z', valid_to: null,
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
