import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import UserPermissionPreview from '@/modules/platform/components/UserPermissionPreview.vue'

describe('UserPermissionPreview effective grant details', () => {
  it('keeps same-capability grants distinct and shows source, validity, scope and field ceiling', () => {
    const wrapper = mount(UserPermissionPreview, {
      props: {
        preview: {
          roles: ['HR_ADMIN', 'AUDITOR'],
          grants: [
            {
              capability: 'people.employee.read',
              anchor_type: 'ORG_UNIT',
              anchor_id: 21,
              field_profile: 'P1_INTERNAL',
              purpose_code: 'HR_ADMIN',
              valid_from: '2026-01-01T00:00:00Z',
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
              valid_from: '2026-02-01T00:00:00Z',
              valid_to: '2026-12-31T23:59:59Z',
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
    })

    const rows = wrapper.findAll('[data-testid="permission-grant-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0]?.text()).toContain('HR_ADMIN')
    expect(rows[0]?.text()).toContain('role:HR_ADMIN')
    expect(rows[0]?.text()).toContain('指定部门 #21')
    expect(rows[0]?.text()).toContain('P1 内部')
    expect(rows[0]?.text()).toContain('2026-01-01T00:00:00Z')
    expect(rows[1]?.text()).toContain('AUDITOR')
    expect(rows[1]?.text()).toContain('role:AUDITOR')
    expect(rows[1]?.text()).toContain('指定部门 #35')
    expect(rows[1]?.text()).toContain('P2 敏感')
    expect(rows[1]?.text()).toContain('2026-12-31T23:59:59Z')
    expect(wrapper.text()).toContain('有效授权明细')
    wrapper.unmount()
  })
})
