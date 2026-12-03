import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ElementPlus from 'element-plus'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import SystemRolesPage from '@/modules/platform/pages/SystemRolesPage.vue'
import RoleScopeEditor from '@/modules/platform/components/RoleScopeEditor.vue'
import RolePageTree from '@/modules/platform/components/RolePageTree.vue'
import RoleAuthorizationDrawer from '@/modules/platform/components/RoleAuthorizationDrawer.vue'
import RoleActionMatrix from '@/modules/platform/components/RoleActionMatrix.vue'

const resource = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))
vi.mock('@/api/resourceClient', () => ({ resourceGet: resource.get, resourcePut: resource.put, resourcePost: vi.fn(), resourcePatch: vi.fn(), resourceDelete: vi.fn() }))
const capability = 'people.employee.read'
const grants = [21, 35].map((id) => ({ capability, anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_id: id, anchor_key: String(id), field_profile: 'P1_INTERNAL' }))
const pages = [{ page_code: 'hr-employees', path: '/hr/employees', menu_group: '员工档案', menu_label: '员工列表', required_read_code: capability, order: 10 }]
function defaultGet(path: string): Promise<unknown> {
  if (path === '/v1/roles') return Promise.resolve({ roles: [{ code: 'CUSTOM_HR', name: '自定义人事', kind: 'NORMAL', status: 'ACTIVE', version: 7, member_count: 2, capabilities: grants, actions: { edit: true } }] })
  if (path === '/v1/roles/CUSTOM_HR/authorization') return Promise.resolve({ version: 7, page_codes: ['hr-employees'], grants: grants.map((grant) => ({ ...grant })) })
  if (path === '/v1/roles/CUSTOM_HR') return Promise.resolve({ version: 7, member_count: 2, counts: { members: 2 }, capabilities: [] })
  if (path === '/v1/pages/catalog') return Promise.resolve({ pages: pages.map((page) => ({ ...page })), catalog_version: 12, action_definitions: {} })
  if (path === '/v1/capabilities') return Promise.resolve({ catalog_version: 12, capabilities: [{ code: capability, anchor_types: ['ORG_UNIT'], field_profile_max: 'P1_INTERNAL', risk: 'medium' }] })
  if (path === '/v1/org-units/tree') return Promise.resolve({ items: [{ id: 21, name: '人事部' }, { id: 35, name: '财务部' }, { id: 36, name: '法务部' }] })
  if (path === '/v1/system/registered-resources') return Promise.resolve({ items: [], service_actions: [] })
  return Promise.reject(new Error(`Unexpected request ${path}`))
}
beforeEach(() => {
  vi.resetAllMocks()
  resource.get.mockImplementation(defaultGet)
  resource.put.mockResolvedValue({ role: { version: 8 } })
})
function authorizedPinia() {
  const pinia = createPinia(); setActivePinia(pinia)
  const session = useSessionStore()
  session.$patch({ status: 'authenticated', capabilities: ['iam.role.read', 'iam.page.read', 'iam.permission.read'] })
  session.pageActions['system-roles'] = ['system.roles.save-authorization']
  return pinia
}
async function mountDrawer() {
  const wrapper = mount(RoleAuthorizationDrawer, { attachTo: document.body, props: { roleCode: 'CUSTOM_HR', roleVersion: 7, open: true, editable: true }, global: { plugins: [authorizedPinia(), ElementPlus] } })
  await flushPromises(); return wrapper
}
async function mountPage() {
  const wrapper = mount(SystemRolesPage, { attachTo: document.body, global: { plugins: [authorizedPinia(), ElementPlus] } })
  await flushPromises(); await wrapper.get('[data-testid="role-authorize-CUSTOM_HR"]').trigger('click'); await flushPromises(); return wrapper
}
async function clickTeleported(selector: string): Promise<void> {
  const target = document.body.querySelector<HTMLElement>(selector)
  if (!target) throw new Error(`Missing teleported control: ${selector}`)
  target.click()
  await flushPromises()
}
describe('Step 13 authorization drawer', () => {
  it('opens from the role list and loads role and catalog versions', async () => {
    const wrapper = await mountPage()
    expect(wrapper.findComponent(RoleAuthorizationDrawer).exists()).toBe(true)
    expect(document.body.textContent).toContain('角色版本 7 · 目录版本 12')
    expect(resource.get).toHaveBeenCalledWith('/v1/roles/CUSTOM_HR/authorization')
    expect(resource.get).toHaveBeenCalledWith('/v1/pages/catalog')
    wrapper.unmount()
  })
  it('sends Step 9A expected_version, catalog_version and an idempotency key', async () => {
    const wrapper = await mountDrawer()
    const scope = wrapper.findComponent(RoleScopeEditor)
    expect(scope.exists()).toBe(false)
    const tab = wrapper.findAll('[role="tab"]')[2]
    await tab?.trigger('click')
    const scopeEditor = wrapper.findComponent(RoleScopeEditor)
    expect(scopeEditor.exists()).toBe(true)
    scopeEditor.vm.$emit('update-anchor', { grant_key: `${capability}|FIXED|35|ORG_UNIT`, capability, anchor_type: 'ORG_UNIT', anchor_id: 36 })
    await flushPromises()
    expect(wrapper.text()).toContain('36')
    await wrapper.get('[data-testid="save-role"]').trigger('click')
    await flushPromises()
    await clickTeleported('[data-testid="confirm-save-role"]')
    await flushPromises()
    expect(resource.put).toHaveBeenCalledWith('/v1/roles/CUSTOM_HR/authorization', expect.objectContaining({ expected_version: 7, catalog_version: 12, pages: ['hr-employees'], capabilities: [grants[0], { ...grants[1], anchor_id: 36, anchor_key: '36' }] }), expect.objectContaining({ idempotencyKey: expect.any(String) }))
    wrapper.unmount()
  })
  it('preserves current edits after a 409 conflict', async () => {
    const wrapper = await mountDrawer()
    await wrapper.findAll('[role="tab"]')[2]?.trigger('click')
    const scope = wrapper.findComponent(RoleScopeEditor)
    scope.vm.$emit('update-anchor', { grant_key: `${capability}|FIXED|35|ORG_UNIT`, capability, anchor_type: 'ORG_UNIT', anchor_id: 36 })
    await flushPromises()
    resource.put.mockRejectedValueOnce(new ApiError('CONFLICT', 'Conflict', { status: 409 }))
    await wrapper.get('[data-testid="save-role"]').trigger('click')
    await flushPromises()
    await clickTeleported('[data-testid="confirm-save-role"]')
    await flushPromises()
    expect(wrapper.text()).toContain('输入已保留')
    expect(resource.put.mock.calls[0]?.[1].capabilities).toEqual([grants[0], { ...grants[1], anchor_id: 36, anchor_key: '36' }])
    expect(resource.put).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('renders only server-published actions with server risk metadata and excludes privileged risks from bulk select', async () => {
    resource.get.mockImplementation(async (path: string) => {
      if (path === '/v1/pages/catalog') {
        return {
          pages: pages.map((page) => ({ ...page })),
          catalog_version: 12,
          action_definitions: {
            'hr-employees': [
              { key: 'server.safe.export', label: '服务端安全导出', capability: 'people.employee.export' },
              { key: 'server.high.archive', label: '服务端高风险归档', capability: 'people.employee.archive' },
            ],
          },
        }
      }
      if (path === '/v1/capabilities') {
        return {
          catalog_version: 12,
          capabilities: [
            { code: capability, anchor_types: ['ORG_UNIT'], field_profile_max: 'P1_INTERNAL', risk: 'medium' },
            { code: 'people.employee.export', anchor_types: ['ORG_UNIT'], field_profile_max: 'P1_INTERNAL', risk: 'low' },
            { code: 'people.employee.archive', anchor_types: ['ORG_UNIT'], field_profile_max: 'P2_SENSITIVE', risk: 'critical' },
          ],
        }
      }
      return defaultGet(path)
    })
    const wrapper = await mountDrawer()
    await wrapper.get('[data-testid="role-tab-actions"]').trigger('click')
    await flushPromises()

    const safe = wrapper.get('[data-testid="action-row-server.safe.export"]')
    const risky = wrapper.get('[data-testid="action-row-server.high.archive"]')
    expect(safe.text()).toContain('服务端安全导出')
    expect(risky.text()).toContain('服务端高风险归档')
    expect(risky.text()).toContain('高风险')
    expect(wrapper.find('[data-action-key="hr.employees.contract.create"]').exists()).toBe(false)

    await wrapper.get('[data-testid="select-safe-page-actions"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="role-tab-scopes"]').trigger('click')
    await flushPromises()
    const scopedGrants = wrapper.findComponent(RoleScopeEditor).props('grants') as Array<Record<string, unknown>>
    expect(scopedGrants.some((grant) => grant.capability === 'people.employee.export')).toBe(true)
    expect(scopedGrants.some((grant) => grant.capability === 'people.employee.archive')).toBe(false)
    wrapper.unmount()
  })

  it('requires a separate confirmation for each high-risk action and newly added high-risk scope', async () => {
    resource.get.mockImplementation(async (path: string) => {
      if (path === '/v1/pages/catalog') {
        return {
          pages: pages.map((page) => ({ ...page })),
          catalog_version: 12,
          action_definitions: {
            'hr-employees': [
              { key: 'server.high.archive', label: '服务端高风险归档', capability: 'people.employee.archive' },
              { key: 'server.high.terminate', label: '服务端高风险离职', capability: 'people.employee.terminate' },
            ],
          },
        }
      }
      if (path === '/v1/capabilities') {
        return {
          catalog_version: 12,
          capabilities: [
            { code: capability, anchor_types: ['ORG_UNIT'], field_profile_max: 'P1_INTERNAL', risk: 'medium' },
            { code: 'people.employee.archive', anchor_types: ['ORG_UNIT', 'COMPANY'], field_profile_max: 'P2_SENSITIVE', risk: 'critical' },
            { code: 'people.employee.terminate', anchor_types: ['COMPANY'], field_profile_max: 'P3_RESTRICTED', risk: 'high' },
          ],
        }
      }
      return defaultGet(path)
    })
    const wrapper = await mountDrawer()
    await wrapper.get('[data-testid="role-tab-actions"]').trigger('click')
    await flushPromises()
    const matrix = wrapper.findComponent(RoleActionMatrix)

    matrix.vm.$emit('toggle', { key: 'server.high.archive', capability: 'people.employee.archive' }, true, 'hr-employees')
    await flushPromises()
    await clickTeleported('[data-testid="confirm-high-risk-action"]')

    await wrapper.get('[data-testid="role-tab-scopes"]').trigger('click')
    await flushPromises()
    const scope = wrapper.findComponent(RoleScopeEditor)
    const archiveRows = () => (scope.props('grants') as Array<Record<string, unknown>>).filter((grant) => grant.capability === 'people.employee.archive')
    expect(archiveRows()).toHaveLength(1)
    scope.vm.$emit('add-anchor', 'people.employee.archive')
    await flushPromises()
    expect(archiveRows()).toHaveLength(1)
    expect(document.body.querySelector('[data-testid="confirm-high-risk-action"]')).not.toBeNull()
    await clickTeleported('[data-testid="confirm-high-risk-action"]')
    expect(archiveRows()).toHaveLength(2)

    await wrapper.get('[data-testid="role-tab-actions"]').trigger('click')
    await flushPromises()
    wrapper.findComponent(RoleActionMatrix).vm.$emit('toggle', { key: 'server.high.terminate', capability: 'people.employee.terminate' }, true, 'hr-employees')
    await flushPromises()
    expect(document.body.querySelector('[data-testid="confirm-high-risk-action"]')).not.toBeNull()
    await clickTeleported('[data-testid="confirm-high-risk-action"]')
    await wrapper.get('[data-testid="role-tab-scopes"]').trigger('click')
    await flushPromises()
    expect((wrapper.findComponent(RoleScopeEditor).props('grants') as Array<Record<string, unknown>>).some((grant) => grant.capability === 'people.employee.terminate')).toBe(true)
    expect(wrapper.text()).not.toContain('高风险动作尚未显式确认')
    wrapper.unmount()
  })

  it('saves a BINDING grant with an exact parameter key and no concrete anchor id', async () => {
    const wrapper = await mountDrawer()
    await wrapper.findAll('[role="tab"]')[2]?.trigger('click')
    await flushPromises()
    const scope = wrapper.findComponent(RoleScopeEditor)
    scope.vm.$emit('update-anchor', {
      grant_key: `${capability}|FIXED|21|ORG_UNIT`,
      capability,
      anchor_type: 'ORG_UNIT',
      anchor_mode: 'BINDING',
      anchor_key: 'department_primary',
      anchor_id: null,
    })
    await flushPromises()
    await wrapper.get('[data-testid="save-role"]').trigger('click')
    await flushPromises()
    await clickTeleported('[data-testid="confirm-save-role"]')
    await flushPromises()

    expect(resource.put).toHaveBeenCalledWith(
      '/v1/roles/CUSTOM_HR/authorization',
      expect.objectContaining({
        capabilities: expect.arrayContaining([
          expect.objectContaining({
            capability,
            anchor_mode: 'BINDING',
            anchor_key: 'department_primary',
            anchor_id: null,
          }),
        ]),
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    wrapper.unmount()
  })

  it('blocks saving a BINDING grant without a nonempty parameter key', async () => {
    const wrapper = await mountDrawer()
    await wrapper.findAll('[role="tab"]')[2]?.trigger('click')
    await flushPromises()
    const scope = wrapper.findComponent(RoleScopeEditor)
    scope.vm.$emit('update-anchor', {
      grant_key: `${capability}|FIXED|21|ORG_UNIT`,
      capability,
      anchor_type: 'ORG_UNIT',
      anchor_mode: 'BINDING',
      anchor_key: '',
      anchor_id: null,
    })
    await flushPromises()
    await wrapper.get('[data-testid="save-role"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('BINDING 参数键不能为空')
    expect(resource.put).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('removes only exclusive grants when sharing cannot be proven safe', async () => {
    const sharedCapability = 'people.contract.manage'
    const exclusiveCapability = 'people.employee.archive'
    const serviceSharedCapability = 'people.employee.terminate'
    resource.get.mockImplementation(async (path: string) => {
      if (path === '/v1/pages/catalog') {
        return {
          pages: [
            { ...pages[0] },
            { page_code: 'reports', path: '/reports', menu_group: '报表中心', menu_label: '报表中心', required_capability: 'reporting.dashboard.read', order: 20 },
          ],
          catalog_version: 12,
          action_definitions: {
            'hr-employees': [
              { key: 'shared.contract', label: '共享合同动作', capability: sharedCapability },
              { key: 'exclusive.archive', label: '独占归档动作', capability: exclusiveCapability },
              { key: 'service.shared', label: '服务动作共享', capability: serviceSharedCapability },
            ],
            reports: [
              { key: 'shared.report', label: '报表共享合同动作', capability: sharedCapability },
            ],
          },
        }
      }
      if (path === '/v1/capabilities') {
        return {
          catalog_version: 12,
          capabilities: [
            { code: capability, anchor_types: ['ORG_UNIT'], field_profile_max: 'P1_INTERNAL', risk: 'medium' },
            { code: sharedCapability, anchor_types: ['COMPANY'], field_profile_max: 'P1_INTERNAL', risk: 'high' },
            { code: exclusiveCapability, anchor_types: ['COMPANY'], field_profile_max: 'P2_SENSITIVE', risk: 'critical' },
            { code: serviceSharedCapability, anchor_types: ['COMPANY'], field_profile_max: 'P2_SENSITIVE', risk: 'high' },
          ],
        }
      }
      if (path === '/v1/roles/CUSTOM_HR/authorization') {
        return {
          version: 7,
          page_codes: ['hr-employees', 'reports'],
          grants: [
            { capability: sharedCapability, anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', anchor_id: null, field_profile: 'P0_PUBLIC' },
            { capability: exclusiveCapability, anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', anchor_id: null, field_profile: 'P0_PUBLIC' },
            { capability: serviceSharedCapability, anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', anchor_id: null, field_profile: 'P0_PUBLIC' },
          ],
        }
      }
      if (path === '/v1/system/registered-resources') {
        return { items: [], service_actions: [{ capability_code: serviceSharedCapability }] }
      }
      return defaultGet(path)
    })
    const wrapper = await mountDrawer()
    const tree = wrapper.findComponent(RolePageTree)
    tree.vm.$emit('update:modelValue', ['reports'])
    await flushPromises()

    const prompt = document.body.querySelector<HTMLElement>('[data-testid="page-action-removal-prompt"]')
    expect(prompt?.textContent).toContain(exclusiveCapability)
    expect(prompt?.textContent).not.toContain(sharedCapability)
    expect(prompt?.textContent).not.toContain(serviceSharedCapability)
    const confirm = document.body.querySelector<HTMLElement>('[data-testid="confirm-clear-page-actions"]')
    confirm?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await flushPromises()

    await wrapper.get('[data-testid="role-tab-scopes"]').trigger('click')
    await flushPromises()
    const scopedGrants = wrapper.findComponent(RoleScopeEditor).props('grants') as Array<Record<string, unknown>>
    expect(scopedGrants.some((grant) => grant.capability === sharedCapability)).toBe(true)
    expect(scopedGrants.some((grant) => grant.capability === serviceSharedCapability)).toBe(true)
    expect(scopedGrants.some((grant) => grant.capability === exclusiveCapability)).toBe(false)
    wrapper.unmount()
  })
})
