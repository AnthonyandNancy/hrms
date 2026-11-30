import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { describe, expect, it } from 'vitest'
import EmployeeFilter, { type EmployeeFilterValue } from '@/modules/people/employees/components/EmployeeFilter.vue'

function mountFilter() {
  return mount(EmployeeFilter, {
    props: {
      asOf: '2026-01-01',
      q: '',
      includeArchived: false,
      orgUnits: [{ id: 10, name: '研发部', code: 'DEV' }],
    },
    global: { plugins: [ElementPlus] },
  })
}

describe('EmployeeFilter', () => {
  it('keeps leading-zero search text and emits Element Plus date and department values on explicit query', async () => {
    const wrapper = mountFilter()

    await wrapper.get('input[aria-label="搜索员工"]').setValue('0007')
    wrapper.getComponent({ name: 'ElDatePicker' }).vm.$emit('update:modelValue', '2026-02-03')
    wrapper.getComponent({ name: 'ElSelect' }).vm.$emit('update:modelValue', '10')
    await flushPromises()

    expect(wrapper.emitted('change')).toBeUndefined()
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    const last = wrapper.emitted('change')?.at(-1)?.[0] as EmployeeFilterValue
    expect(last).toMatchObject({
      as_of: '2026-02-03',
      q: '0007',
      org_unit_id: 10,
      include_archived: false,
    })
  })

  it('resets every filter through the explicit reset action without changing the business date', async () => {
    const wrapper = mountFilter()

    await wrapper.get('input[type="checkbox"]').setValue(true)
    const reset = wrapper.findAllComponents({ name: 'ElButton' }).find((button) => button.text() === '重置')
    await reset!.trigger('click')
    await flushPromises()

    const last = wrapper.emitted('change')?.at(-1)?.[0] as EmployeeFilterValue
    expect(last).toMatchObject({
      as_of: '2026-01-01',
      q: '',
      org_unit_id: undefined,
      include_archived: false,
    })
  })
})
