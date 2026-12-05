import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/stores/session'
import RoleAuthorizationDrawer from '@/modules/platform/components/RoleAuthorizationDrawer.vue'
import RoleUiPermissionTree from '@/modules/platform/components/RoleUiPermissionTree.vue'

const resource = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))
vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourcePut: resource.put,
  resourcePost: vi.fn(),
  resourcePatch: vi.fn(),
  resourceDelete: vi.fn(),
}))

function pinia() {
  const p = createPinia(); setActivePinia(p)
  useSessionStore().$patch({ status: 'authenticated', capabilities: ['iam.role.read', 'iam.role.authorize'] })
  useSessionStore().pageActions['system-roles'] = ['system.roles.save-authorization']
  return p
}

function mockGet() {
  resource.get.mockImplementation((path: string) => {
    if (path === '/v1/roles/CUSTOM_HR/authorization') return Promise.resolve({
      version: 7,
      catalog_version: 12,
      page_codes: [],
      ui_permissions: [],
      grants: [],
    })
    if (path === '/v1/roles/CUSTOM_HR') return Promise.resolve({ version: 7, member_count: 0, counts: { members: 0 }, capabilities: [] })
    if (path === '/v1/pages/catalog') return Promise.resolve({
      pages: [
        { page_code: 'hr-employees', path: '/hr/employees', menu_group: '员工档案', menu_label: '员工列表', required_read_code: 'people.employee.read', order: 10 },
      ],
      directories: [{ page_code: 'people', name_zh: '员工档案', sort_order: 1 }],
      catalog_version: 12,
      action_definitions: {},
    })
    if (path === '/v1/capabilities') return Promise.resolve({ catalog_version: 12, capabilities: [] })
    if (path === '/v1/org-units/tree') return Promise.resolve({ items: [] })
    if (path === '/v1/system/registered-resources') return Promise.resolve({ items: [], service_actions: [] })
    return Promise.reject(new Error(`Unexpected ${path}`))
  })
}

async function mountDrawer() {
  const wrapper = mount(RoleAuthorizationDrawer, {
    attachTo: document.body,
    props: { roleCode: 'CUSTOM_HR', roleVersion: 7, open: true, editable: true },
    global: { plugins: [pinia(), ElementPlus] },
  })
  await flushPromises()
  return wrapper
}

beforeEach(() => { vi.resetAllMocks(); mockGet(); resource.put.mockResolvedValue({ role: { version: 8 } }) })

describe('role UI operation selection', () => {
  it('renders the directory to page to permission to operation hierarchy without raw page codes', async () => {
    const wrapper = await mountDrawer()
    const tree = wrapper.get('[data-testid="role-ui-permission-tree"]')
    expect(tree.text()).toContain('员工档案')
    expect(tree.text()).toContain('员工列表')
    expect(tree.text()).toContain('员工档案（资源）')
    expect(tree.text()).toContain('查看档案')
    expect(tree.text()).not.toContain('hr-employees')
    expect(tree.get('[data-testid="role-ui-directory-people"]').text()).toContain('员工档案')
    wrapper.unmount()
  })

  it('keeps explicit pages and UI operations separate and never persists a directory', async () => {
    const wrapper = await mountDrawer()
    expect(wrapper.get('[data-testid="role-ui-permission-tree"]').text()).toContain('员工档案')
    const uiTree = wrapper.findComponent(RoleUiPermissionTree)
    expect(uiTree.exists()).toBe(true)
    await wrapper.get('[data-testid="role-ui-page-toggle-hr-employees"] input').setValue(true)
    await flushPromises()
    await wrapper.get('[data-testid="role-ui-operation-hr-employees-people.employee-create"] input').setValue(true)
    await flushPromises()
    await wrapper.get('[data-testid="save-role"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).not.toContain('没有需要保存的授权差异')
    const save = document.body.querySelector<HTMLElement>('[data-testid="confirm-save-role"]')
    expect(save).not.toBeNull()
    save?.click()
    await flushPromises()
    const payload = resource.put.mock.calls.at(-1)?.[1] as Record<string, unknown>
    expect(payload).toMatchObject({
      pages: ['hr-employees'],
      ui_permissions: [{ permission_key: 'people.employee', operations: ['create'] }],
    })
    expect(payload).not.toHaveProperty('capabilities')
    expect(JSON.stringify(payload)).not.toContain('directory:people')
    wrapper.unmount()
  })

  it('shows only the exact operation and its owning page entry when one UI operation is granted', async () => {
    const wrapper = await mountDrawer()
    await wrapper.get('[data-testid="role-ui-operation-hr-employees-people.employee-create"] input').setValue(true)
    await flushPromises()
    expect(wrapper.get('[data-testid="role-ui-operation-hr-employees-people.employee-read"] input').element).toHaveProperty('checked', false)
    expect(wrapper.get('[data-testid="role-ui-page-toggle-hr-employees"] input').element).toHaveProperty('checked', true)
    wrapper.unmount()
  })

  it('does not persist an operation-derived page as an explicit page grant', async () => {
    const wrapper = await mountDrawer()
    await wrapper.get('[data-testid="role-ui-operation-hr-employees-people.employee-create"] input').setValue(true)
    await flushPromises()
    await wrapper.get('[data-testid="save-role"]').trigger('click')
    await flushPromises()
    const save = document.body.querySelector<HTMLElement>('[data-testid="confirm-save-role"]')
    expect(save).not.toBeNull()
    save?.click()
    await flushPromises()
    const payload = resource.put.mock.calls.at(-1)?.[1] as Record<string, unknown>
    expect(payload).toMatchObject({
      pages: [],
      ui_permissions: [{ permission_key: 'people.employee', operations: ['create'] }],
    })
    wrapper.unmount()
  })

  it('keeps an explicit page when the last operation is unchecked', async () => {
    const wrapper = await mountDrawer()
    await wrapper.get('[data-testid="role-ui-page-toggle-hr-employees"] input').setValue(true)
    await wrapper.get('[data-testid="role-ui-operation-hr-employees-people.employee-create"] input').setValue(true)
    await flushPromises()
    await wrapper.get('[data-testid="role-ui-operation-hr-employees-people.employee-create"] input').setValue(false)
    await flushPromises()
    await wrapper.get('[data-testid="save-role"]').trigger('click')
    await flushPromises()
    const save = document.body.querySelector<HTMLElement>('[data-testid="confirm-save-role"]')
    save?.click()
    await flushPromises()
    const payload = resource.put.mock.calls.at(-1)?.[1] as Record<string, unknown>
    expect(payload).toMatchObject({ pages: ['hr-employees'], ui_permissions: [] })
    wrapper.unmount()
  })

  it('removes a non-explicit derived page when all its operations are unchecked', async () => {
    const wrapper = await mountDrawer()
    await wrapper.get('[data-testid="role-ui-operation-hr-employees-people.employee-create"] input').setValue(true)
    await flushPromises()
    await wrapper.get('[data-testid="role-ui-operation-hr-employees-people.employee-create"] input').setValue(false)
    await flushPromises()
    await wrapper.get('[data-testid="save-role"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('没有需要保存的授权差异')
    expect(resource.put).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})
