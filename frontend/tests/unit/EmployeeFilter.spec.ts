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

async function waitForDebounce(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 350))
  await flushPromises()
}

describe('EmployeeFilter', () => {
  it('keeps leading-zero search text and emits Element Plus date and department values together', async () => {
    const wrapper = mountFilter()

    const search = wrapper.get('input[aria-label="搜索员工"]')
    await search.setValue('0007')
    await search.trigger('input')

    const datePicker = wrapper.getComponent({ name: 'ElDatePicker' })
    datePicker.vm.$emit('update:modelValue', '2026-02-03')

    const department = wrapper.getComponent({ name: 'ElSelect' })
    department.vm.$emit('update:modelValue', '10')
    await flushPromises()
    department.vm.$emit('change', '10')

    await waitForDebounce()

    const events = wrapper.emitted('change')
    expect(events).toBeDefined()
    const last = events!.at(-1)?.[0] as EmployeeFilterValue
    expect(last).toMatchObject({
      as_of: '2026-02-03',
      q: '0007',
      org_unit_id: 10,
      include_archived: false,
    })
  })

  it('uses an Element Plus checkbox and resets every filter without changing the business date', async () => {
    const wrapper = mountFilter()

    const archived = wrapper.get('input[type="checkbox"]')
    await archived.setValue(true)
    await waitForDebounce()

    const reset = wrapper.findAllComponents({ name: 'ElButton' }).find((button) => button.text() === '重置筛选')
    await reset!.trigger('click')
    await waitForDebounce()

    const last = wrapper.emitted('change')?.at(-1)?.[0] as EmployeeFilterValue
    expect(last).toMatchObject({
      as_of: '2026-01-01',
      q: '',
      org_unit_id: undefined,
      include_archived: false,
    })
  })
})
