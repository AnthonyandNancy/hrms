import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import ElementPlus from 'element-plus'
import { describe, expect, it } from 'vitest'
import RoleScopeEditor from '@/modules/platform/components/RoleScopeEditor.vue'

const capability = {
  code: 'people.employee.archive',
  anchor_types: ['ORG_UNIT', 'ORG_SUBTREE'],
}
const orgUnits = [
  { id: 2, parent_id: null, code: 'HR', name: '人力资源部', type: 'DEPARTMENT' },
]

describe('RoleScopeEditor binding modes', () => {
  it('edits a BINDING anchor key without a concrete anchor id', async () => {
    const grant = {
      capability: capability.code,
      grant_key: 'binding-grant',
      anchor_type: 'ORG_UNIT',
      anchor_mode: 'BINDING',
      anchor_key: 'department_id',
      anchor_id: null,
      field_profile: 'P0_PUBLIC',
    }
    const wrapper = mount(RoleScopeEditor, {
      global: { plugins: [ElementPlus] },
      props: { grants: [grant], capabilities: [capability], orgUnits },
    })
    await flushPromises()
    await nextTick()

    expect(wrapper.text()).toContain('BINDING')
    expect(wrapper.findComponent({ name: 'DepartmentPicker' }).exists()).toBe(false)
    const keyInput = wrapper.get('[data-testid="scope-binding-key-binding-grant"]')
    expect((keyInput.element as HTMLInputElement).value).toBe('department_id')

    await keyInput.setValue('department_primary')
    expect(wrapper.emitted('update-anchor')?.[0]?.[0]).toEqual({
      grant_key: 'binding-grant',
      capability: capability.code,
      anchor_type: 'ORG_UNIT',
      anchor_mode: 'BINDING',
      anchor_key: 'department_primary',
      anchor_id: null,
    })
    wrapper.unmount()
  })

  it('switches an id-backed FIXED anchor to BINDING and clears the concrete id', async () => {
    const grant = {
      capability: capability.code,
      grant_key: 'fixed-grant',
      anchor_type: 'ORG_UNIT',
      anchor_mode: 'FIXED',
      anchor_key: '2',
      anchor_id: 2,
      field_profile: 'P0_PUBLIC',
    }
    const wrapper = mount(RoleScopeEditor, {
      global: { plugins: [ElementPlus] },
      props: { grants: [grant], capabilities: [capability], orgUnits },
    })
    await flushPromises()
    await nextTick()

    const modeSelect = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((component) => component.props('modelValue') === 'FIXED')
    expect(modeSelect).toBeDefined()
    modeSelect?.vm.$emit('update:modelValue', 'BINDING')

    expect(wrapper.emitted('update-anchor')?.[0]?.[0]).toEqual({
      grant_key: 'fixed-grant',
      capability: capability.code,
      anchor_type: 'ORG_UNIT',
      anchor_mode: 'BINDING',
      anchor_key: '',
      anchor_id: null,
    })
    wrapper.unmount()
  })
})
