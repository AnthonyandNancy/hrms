import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ElementPlus from 'element-plus'
import UserPermissionPreview from '@/modules/platform/components/UserPermissionPreview.vue'

describe('UserPermissionPreview effective grant details', () => {
  it('keeps same-capability grants distinct and shows source, validity, scope and field ceiling', async () => {
    const wrapper = mount(UserPermissionPreview, {
      props: {
        preview: {
          user: { id: 12, username: 'preview.synthetic' },
          wildcard: false,
          action_codes: ['people.employee.read'],
          roles: [
            { code: 'HR_ADMIN', name: '人事管理员', valid_from: '2026-01-01', valid_to: null },
            { code: 'AUDITOR', name: '审计员', valid_from: '2026-02-01', valid_to: '2026-12-31' },
          ],
          grants: [
            {
              capability: 'people.employee.read',
              anchor_type: 'ORG_UNIT',
              anchor_id: 21,
              field_profile: 'P1_INTERNAL',
              purpose_code: 'HR_ADMIN',
              valid_from: '2026-01-01',
              valid_to: null,
              source_role: 'HR_ADMIN',
              source_binding_key: 'role:HR_ADMIN',
            },
            {
              capability: 'people.employee.read',
              anchor_type: 'ORG_UNIT',
              anchor_id: 35,
              field_profile: 'P2_SENSITIVE',
              purpose_code: 'AUDITOR',
              valid_from: '2026-02-01',
              valid_to: '2026-12-31',
              source_role: 'AUDITOR',
              source_binding_key: 'role:AUDITOR',
            },
          ],
          pages: [],
          actions: [],
          denied: [],
          field_capabilities: [],
          scope_labels: [
            { anchor_type: 'ORG_UNIT', label: '指定部门' },
          ],
        },
      },
      global: { plugins: [ElementPlus] },
    })

    const groups = wrapper.findAll('[data-testid="permission-grant-group"]')
    expect(groups).toHaveLength(1)
    const header = groups[0]!.get('[role="button"]')
    expect(header.text()).toContain('2 条授权')
    expect(header.attributes('aria-expanded')).toBe('false')
    await header.trigger('click')
    expect(header.attributes('aria-expanded')).toBe('true')
    const rows = wrapper.findAll('[data-testid="permission-grant-row"]')
    expect(rows).toHaveLength(2)
    expect(wrapper.get('[data-testid="permission-preview-panel"]').text()).toContain('人事管理员（HR_ADMIN）')
    expect(wrapper.get('[data-testid="permission-preview-panel"]').text()).toContain('审计员（AUDITOR）')
    const roles = wrapper.findAll('[data-testid="permission-preview-role"]')
    expect(roles).toHaveLength(2)
    expect(roles[0]?.text()).toContain('2026-01-01 至 长期有效')
    expect(roles[1]?.text()).toContain('2026-02-01 至 2026-12-31')
    expect(rows[0]?.text()).toContain('HR_ADMIN')
    expect(rows[0]?.text()).toContain('role:HR_ADMIN')
    expect(rows[0]?.text()).toContain('指定部门 #21')
    expect(rows[0]?.text()).toContain('P1 内部')
    expect(rows[0]?.text()).toContain('2026-01-01 至 长期有效')
    expect(rows[1]?.text()).toContain('AUDITOR')
    expect(rows[1]?.text()).toContain('role:AUDITOR')
    expect(rows[1]?.text()).toContain('指定部门 #35')
    expect(rows[1]?.text()).toContain('P2 敏感')
    expect(rows[1]?.text()).toContain('2026-02-01 至 2026-12-31')
    expect(wrapper.text()).toContain('有效授权明细')
    expect(wrapper.get('[data-testid="permission-preview-counts"]').text()).toContain('1 项能力')
    expect(wrapper.get('[data-testid="permission-preview-counts"]').text()).toContain('2 条授权')
    wrapper.unmount()
  })
})
