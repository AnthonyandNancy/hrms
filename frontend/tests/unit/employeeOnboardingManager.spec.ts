import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import ElementPlus from 'element-plus'
import { ApiError } from '@/api/errors'
import EmployeeCreateDrawer from '@/modules/people/employees/components/EmployeeCreateDrawer.vue'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import { useSessionStore } from '@/stores/session'

const resource = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/api/resourceClient', () => ({ resourceGet: resource.get, resourcePost: resource.post }))

// eslint-disable-next-line vue/one-component-per-file
const NativeInput = defineComponent({
  props: { modelValue: { type: [String, Number], default: '' } },
  emits: ['update:modelValue'],
  template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
})

// Keep the real picker and its remote lookup; replace only the Element Plus control.
// eslint-disable-next-line vue/one-component-per-file
const NativeSelect = defineComponent({
  props: { modelValue: { type: [String, Number], default: null }, remote: Boolean },
  emits: ['update:modelValue', 'visible-change'],
  setup(props, { emit }) {
    return {
      choose(event: Event) {
        const value = (event.target as HTMLSelectElement).value
        emit('update:modelValue', props.remote ? (value === '' ? null : Number(value)) : value)
      },
    }
  },
  template: `<select :value="modelValue ?? ''" @focus="$emit('visible-change', true)" @change="choose"><option value="">请选择</option><slot /></select>`,
})

// eslint-disable-next-line vue/one-component-per-file
const NativeOption = defineComponent({
  props: { value: { type: [String, Number], default: '' }, label: { type: String, default: '' } },
  template: '<option :value="value">{{ label }}</option>',
})

function mountDrawer() {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({ principal: { employmentId: 999 } as never })
  return mount(EmployeeCreateDrawer, {
    props: { modelValue: true, orgUnits: [{ id: 10, name: '合成部门', code: 'SYNTH' }] },
    global: {
      plugins: [pinia, ElementPlus],
      stubs: {
        FormDrawer: {
          props: ['modelValue', 'confirmLoading'],
          emits: ['confirm'],
          template: `<section v-if="modelValue"><slot /><button data-testid="employee-save" :disabled="confirmLoading" @click="$emit('confirm')">保存</button></section>`,
        },
        ElInput: NativeInput,
        ElDatePicker: NativeInput,
        ElSelect: NativeSelect,
        ElOption: NativeOption,
        DepartmentPicker: {
          props: ['modelValue'],
          emits: ['update:modelValue'],
          template: `<select :value="modelValue" @change="$emit('update:modelValue', Number($event.target.value))"><option value="10">合成部门</option></select>`,
        },
        PositionPicker: { template: '<span />' },
      },
    },
  })
}

async function fillDrawer(wrapper: ReturnType<typeof mount>) {
  await wrapper.get('input[aria-label="姓"]').setValue('合成')
  await wrapper.get('input[aria-label="名"]').setValue('员工')
  await wrapper.get('input[aria-label="员工编号"]').setValue('SYNTH-ONBOARD-20')
  await wrapper.get('input[aria-label="入职日期"]').setValue('2027-01-02')
  await wrapper.get('[data-testid="employee-department"]').setValue('10')
  await wrapper.get('[data-testid="employee-salary-yuan"]').setValue('15000.00')
}

async function selectManager(wrapper: ReturnType<typeof mount>) {
  const picker = wrapper.getComponent(EmployeePicker)
  expect(picker.props('purpose')).toBe('write')
  const control = picker.get('select')
  await control.trigger('focus')
  await flushPromises()
  await control.setValue('77')
  expect(picker.text()).toContain('合成主管')
}

beforeEach(() => {
  resource.get.mockReset().mockResolvedValue({
    items: [{
      employment_id: 77,
      employee_no: 'SYNTH-MANAGER-77',
      person_name: '合成主管',
      status: 'ACTIVE',
      current_assignment: { id: 501, org_unit_id: 10 },
    }],
    total: 1,
  })
  resource.post.mockReset().mockResolvedValue({
    case_id: 20,
    case_no: 'SYNTH-CASE-20',
    case_type: 'ONBOARDING',
    application_status: 'SUBMITTED',
    effect_status: 'NONE',
    canonical_endpoint: '/v1/lifecycle/onboarding',
    replayed: false,
  })
})

afterEach(() => vi.clearAllMocks())

describe('EmployeeCreateDrawer onboarding manager', () => {
  it('loads manager choices only when opened and submits the employment ID using assignment valid_from', async () => {
    const wrapper = mountDrawer()
    await fillDrawer(wrapper)
    await wrapper.get('[data-testid="employee-valid-from"]').setValue('2027-02-03')
    expect(resource.get).not.toHaveBeenCalled()

    await selectManager(wrapper)
    expect(resource.get).toHaveBeenCalledExactlyOnceWith('/v1/employees', expect.objectContaining({
      as_of: '2027-02-03', include_archived: 0, page_size: 50,
    }))
    await wrapper.get('[data-testid="employee-save"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledExactlyOnceWith('/v1/employees/onboard', expect.objectContaining({
      employment: expect.objectContaining({ hire_date: '2027-01-02' }),
      assignment: {
        org_unit_id: 10, position_id: null, valid_from: '2027-02-03', manager_employment_id: 77,
      },
    }), expect.objectContaining({ idempotencyKey: expect.any(String) }))
    expect(wrapper.emitted('created')).toHaveLength(1)
    wrapper.unmount()
  })

  it('uses hire_date when assignment valid_from is empty and reloads after the effective date changes', async () => {
    const wrapper = mountDrawer()
    await fillDrawer(wrapper)
    await selectManager(wrapper)
    expect(resource.get).toHaveBeenLastCalledWith('/v1/employees', expect.objectContaining({ as_of: '2027-01-02' }))

    await wrapper.get('[data-testid="employee-valid-from"]').setValue('2027-03-04')
    await flushPromises()
    // Changing the effective date rehydrates the already-selected manager for
    // the new as_of; it must not reload the manager list until asked again.
    expect(resource.get).toHaveBeenCalledWith('/v1/employees/77', { as_of: '2027-03-04' })
    await selectManager(wrapper)
    expect(resource.get).toHaveBeenCalledWith('/v1/employees', expect.objectContaining({ as_of: '2027-03-04' }))
    await wrapper.get('[data-testid="employee-save"]').trigger('click')
    await flushPromises()
    expect(resource.post.mock.calls[0]?.[1].assignment).toEqual(expect.objectContaining({
      valid_from: '2027-03-04', manager_employment_id: 77,
    }))
    wrapper.unmount()
  })

  it.each(['untouched', 'cleared'] as const)('keeps the %s manager explicitly null without defaulting to the actor', async (state) => {
    const wrapper = mountDrawer()
    await fillDrawer(wrapper)
    if (state === 'cleared') {
      await selectManager(wrapper)
      await wrapper.getComponent(EmployeePicker).get('select').setValue('')
    }
    await wrapper.get('[data-testid="employee-save"]').trigger('click')
    await flushPromises()

    expect(resource.post.mock.calls[0]?.[1].assignment).toEqual(expect.objectContaining({ manager_employment_id: null }))
    if (state === 'untouched') expect(resource.get).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it.each(['assignment.manager_employment_id', 'manager_employment_id', 'manager_assignment_id'])('maps server %s errors beside the selected manager and preserves the draft', async (field) => {
    resource.post.mockRejectedValueOnce(new ApiError('VALIDATION_FAILED', 'Invalid manager', {
      fieldErrors: { [field]: ['主管在任职生效日没有有效主任职，请重新选择。'] },
    }))
    const wrapper = mountDrawer()
    await fillDrawer(wrapper)
    await selectManager(wrapper)
    await wrapper.get('[data-testid="employee-save"]').trigger('click')
    await flushPromises()

    const picker = wrapper.getComponent(EmployeePicker)
    await vi.waitFor(() => {
      expect(picker.element.closest('.el-form-item')?.textContent).toContain('主管在任职生效日没有有效主任职，请重新选择。')
    })
    expect(picker.props('modelValue')).toBe(77)
    expect(wrapper.emitted('created')).toBeUndefined()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    wrapper.unmount()
  })
})
