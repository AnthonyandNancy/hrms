import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import ElementPlus from 'element-plus'
import { describe, expect, it } from 'vitest'
import RoleScopeEditor, { type ScopeCapability, type ScopeGrant } from '@/modules/platform/components/RoleScopeEditor.vue'

const orgCapability: ScopeCapability = {
  code: 'people.employee.archive',
  anchor_types: ['ORG_UNIT', 'ORG_SUBTREE'],
}
const caseCapability: ScopeCapability = {
  code: 'workflow.case.decide',
  anchor_types: ['CASE'],
}
const orgUnits = [
  { id: 2, parent_id: null, code: 'HR', name: '人力资源部', type: 'DEPARTMENT' },
]

function mountEditor(grants: ScopeGrant[], capabilities: ScopeCapability[]) {
  return mount(RoleScopeEditor, {
    global: { plugins: [ElementPlus] },
    props: { grants, capabilities, orgUnits },
  })
}

describe('RoleScopeEditor', () => {
  it('renders one row per concrete anchor so the same capability may cover two departments', async () => {
    const grants = [
      { capability: orgCapability.code, grant_key: 'grant-a', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: '2', anchor_id: 2, field_profile: 'P0_PUBLIC' },
      { capability: orgCapability.code, grant_key: 'grant-b', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: '7', anchor_id: 7, field_profile: 'P0_PUBLIC' },
    ]
    const wrapper = mountEditor(grants, [orgCapability])
    await flushPromises()
    await nextTick()

    expect(wrapper.findAll('[data-scope-capability="people.employee.archive"]')).toHaveLength(2)
    expect(wrapper.findAllComponents({ name: 'DepartmentPicker' })).toHaveLength(2)
    expect(wrapper.text()).toContain('同一能力可以有多个范围')
    wrapper.unmount()
  })

  it('offers another range for the same anchor type instead of hiding it', async () => {
    const grant = { capability: orgCapability.code, grant_key: 'grant-a', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: '2', anchor_id: 2, field_profile: 'P0_PUBLIC' }
    const wrapper = mountEditor([grant], [orgCapability])
    await flushPromises()
    await nextTick()

    const addButton = wrapper.get('[data-testid="scope-add-anchor-people.employee.archive"]')
    await addButton.trigger('click')
    expect(wrapper.emitted('add-anchor')?.[0]).toEqual(['people.employee.archive'])
    wrapper.unmount()
  })

  it('switches a CASE anchor to the assigned-case resolver and clears the concrete id', async () => {
    const grant = { capability: caseCapability.code, grant_key: 'case-grant', anchor_type: 'CASE', anchor_mode: 'FIXED', anchor_key: '60', anchor_id: 60, field_profile: 'P1_INTERNAL' }
    const wrapper = mountEditor([grant], [caseCapability])
    await flushPromises()
    await nextTick()

    const modeSelect = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((component) => component.props('modelValue') === 'FIXED')
    expect(modeSelect).toBeDefined()
    modeSelect?.vm.$emit('update:modelValue', 'DYNAMIC')
    await flushPromises()

    expect(wrapper.emitted('update-anchor')?.[0]?.[0]).toEqual({
      grant_key: 'case-grant',
      capability: caseCapability.code,
      anchor_type: 'CASE',
      anchor_mode: 'DYNAMIC',
      anchor_key: 'assigned_case',
      anchor_id: null,
    })
    wrapper.unmount()
  })

  it('shows the resolver label and hides the picker for a dynamic grant', async () => {
    const grant = { capability: caseCapability.code, grant_key: 'case-grant', anchor_type: 'CASE', anchor_mode: 'DYNAMIC', anchor_key: 'assigned_case', anchor_id: null, field_profile: 'P1_INTERNAL' }
    const wrapper = mountEditor([grant], [caseCapability])
    await flushPromises()
    await nextTick()

    expect(wrapper.findComponent({ name: 'CasePicker' }).exists()).toBe(false)
    expect(wrapper.get('[data-testid="scope-dynamic-case-grant"]').text()).toContain('按当前待办')
    wrapper.unmount()
  })

  it('resets a dynamic declaration to a fixed anchor when the anchor type changes', async () => {
    const grant = { capability: 'payroll.run.read', grant_key: 'run-grant', anchor_type: 'PAYROLL_RUN', anchor_mode: 'DYNAMIC', anchor_key: 'assigned_run', anchor_id: null, field_profile: 'P2_SENSITIVE' }
    const capability = { code: 'payroll.run.read', anchor_types: ['PAYROLL_RUN', 'COMPANY'] }
    const wrapper = mountEditor([grant], [capability])
    await flushPromises()
    await nextTick()

    const typeSelect = wrapper.findAllComponents({ name: 'ElSelect' })
      .find((component) => component.props('modelValue') === 'PAYROLL_RUN')
    typeSelect?.vm.$emit('update:modelValue', 'COMPANY')
    await flushPromises()

    expect(wrapper.emitted('update-anchor')?.[0]?.[0]).toEqual({
      grant_key: 'run-grant',
      capability: 'payroll.run.read',
      anchor_type: 'COMPANY',
      anchor_mode: 'FIXED',
      anchor_key: '',
      anchor_id: null,
    })
    wrapper.unmount()
  })
})
