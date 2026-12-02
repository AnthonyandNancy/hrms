import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ElementPlus from 'element-plus'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import SystemRolesPage from '@/modules/platform/pages/SystemRolesPage.vue'
import RoleScopeEditor from '@/modules/platform/components/RoleScopeEditor.vue'
import RoleAuthorizationDrawer from '@/modules/platform/components/RoleAuthorizationDrawer.vue'

const resource = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))
vi.mock('@/api/resourceClient', () => ({ resourceGet: resource.get, resourcePut: resource.put, resourcePost: vi.fn(), resourcePatch: vi.fn(), resourceDelete: vi.fn() }))
const capability = 'people.employee.read'
const grants = [21, 35].map((id) => ({ capability, anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_id: id, anchor_key: String(id), field_profile: 'P1_INTERNAL' }))
const pages = [{ page_code: 'hr-employees', path: '/hr/employees', menu_group: '员工档案', menu_label: '员工列表', required_read_code: capability, order: 10 }]
beforeEach(() => {
  vi.resetAllMocks()
  resource.get.mockImplementation(async (path: string) => {
    if (path === '/v1/roles') return { roles: [{ code: 'CUSTOM_HR', name: '自定义人事', kind: 'NORMAL', status: 'ACTIVE', version: 7, member_count: 2, capabilities: grants, actions: { edit: true } }] }
    if (path === '/v1/roles/CUSTOM_HR/authorization') return { version: 7, page_codes: ['hr-employees'], grants: grants.map((grant) => ({ ...grant })) }
    if (path === '/v1/roles/CUSTOM_HR') return { version: 7, member_count: 2, counts: { members: 2 }, capabilities: [] }
    if (path === '/v1/pages/catalog') return { pages: pages.map((page) => ({ ...page })), catalog_version: 12, action_definitions: {} }
    if (path === '/v1/capabilities') return { catalog_version: 12, capabilities: [{ code: capability, anchor_types: ['ORG_UNIT'], field_profile_max: 'P1_INTERNAL', risk: 'medium' }] }
    if (path === '/v1/org-units/tree') return { items: [{ id: 21, name: '人事部' }, { id: 35, name: '财务部' }, { id: 36, name: '法务部' }] }
    throw new Error(`Unexpected request ${path}`)
  })
  resource.put.mockResolvedValue({ role: { version: 8 } })
})
function authorizedPinia() {
  const pinia = createPinia(); setActivePinia(pinia)
  const session = useSessionStore()
  session.$patch({ status: 'authenticated', capabilities: ['iam.role.manage', 'iam.page.read', 'iam.permission.read'] })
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
})
