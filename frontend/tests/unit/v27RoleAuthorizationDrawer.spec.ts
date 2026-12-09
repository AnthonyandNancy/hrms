import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import ElementPlus from 'element-plus'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import SystemRolesPage from '@/modules/platform/pages/SystemRolesPage.vue'
import RoleScopeEditor from '@/modules/platform/components/RoleScopeEditor.vue'
import RolePageTree from '@/modules/platform/components/RolePageTree.vue'
import RoleAuthorizationDrawer from '@/modules/platform/components/RoleAuthorizationDrawer.vue'

const resource = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))
vi.mock('@/api/resourceClient', () => ({ resourceGet: resource.get, resourcePut: resource.put, resourcePost: vi.fn(), resourcePatch: vi.fn(), resourceDelete: vi.fn() }))
const capability = 'people.employee.read'
const grants = [21, 35].map((id) => ({ capability, anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_id: id, anchor_key: String(id), field_profile: 'P1_INTERNAL' }))
const pages = [{ page_code: 'hr-employees', path: '/hr/employees', menu_group: '员工档案', menu_label: '员工列表', required_read_code: capability, order: 10 }]
function defaultGet(path: string): Promise<unknown> {
  if (path === '/v1/roles') return Promise.resolve({ roles: [{ code: 'CUSTOM_HR', name: '自定义人事', kind: 'NORMAL', status: 'ACTIVE', version: 7, member_count: 2, capabilities: grants, actions: { edit: true } }] })
  if (path === '/v1/roles/CUSTOM_HR/authorization') return Promise.resolve({ version: 7, catalog_version: 12, page_codes: ['hr-employees'], ui_permissions: [], grants: grants.map((grant) => ({ ...grant })) })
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
  session.uiBusinessPermissions = [{ permission_key: 'platform.system-roles', page_code: 'system-roles', operations: ['read', 'update'] }]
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
async function showEmployeeTree(wrapper: Awaited<ReturnType<typeof mountDrawer>>): Promise<void> {
  await wrapper.get('[data-testid="page-tree-search"]').setValue('hr-employees')
  await flushPromises()
}
async function openReadScope(wrapper: Awaited<ReturnType<typeof mountDrawer>>) {
  await showEmployeeTree(wrapper)
  await wrapper.get('[data-testid="role-grant-settings-page:hr-employees"]').trigger('click')
  return wrapper.findComponent(RoleScopeEditor)
}
async function selectAction(wrapper: Awaited<ReturnType<typeof mountDrawer>>, key: string): Promise<void> {
  await wrapper.get(`[data-testid="role-action-toggle-hr-employees-${key}"] input`).setValue(true)
  await flushPromises()
}
describe('Step 13 authorization drawer', () => {
  it('selects a directory page and its read grant together and retains both while filtering', async () => {
    resource.get.mockImplementation(async (path: string) => {
      if (path === '/v1/roles/CUSTOM_HR/authorization') return { version: 7, catalog_version: 12, page_codes: [], ui_permissions: [], grants: [] }
      if (path === '/v1/pages/catalog') return {
        pages: [{ ...pages[0], parent_code: 'hr' }],
        directories: [{ page_code: 'hr', name_zh: '人事', sort_order: 1 }],
        assignable_page_codes: ['hr-employees'],
        catalog_version: 12,
        action_definitions: { 'hr-employees': [] },
      }
      return defaultGet(path)
    })
    const wrapper = await mountDrawer()
    onTestFinished(() => wrapper.unmount())
    await wrapper.get('.el-collapse-item__header').trigger('click')
    await flushPromises()
    await wrapper.get('[data-key="directory:hr"] .el-tree-node__expand-icon').trigger('click')
    await wrapper.get('[data-testid="role-page-toggle-hr-employees"] input').setValue(true)
    expect(wrapper.get('[data-testid="role-directory-hr"]').attributes('aria-checked')).toBe('true')
    await wrapper.get('[data-testid="role-grant-settings-page:hr-employees"]').trigger('click')
    const scope = wrapper.findComponent(RoleScopeEditor)
    expect(scope.props('grants')).toEqual([expect.objectContaining({ capability, field_profile: 'P0_PUBLIC' })])
    scope.vm.$emit('update-anchor', { capability, anchor_type: 'ORG_UNIT', anchor_id: 21 })
    await wrapper.get('[data-testid="page-tree-search"]').setValue('无匹配结果')
    await wrapper.get('[data-testid="save-role"]').trigger('click')
    expect(document.body.textContent).toContain('新增页面 hr-employees')
    await clickTeleported('[data-testid="confirm-save-role"]')
    expect(resource.put.mock.calls[0]?.[1]).toMatchObject({ pages: ['hr-employees'], capabilities: [{ capability, anchor_id: 21 }] })
  })

  it.each(['X', 'footer', 'Esc on a page', 'Esc on an action'])('shows one shared discard dialog for dirty authorization via %s', async (action) => {
    if (action === 'Esc on an action') {
      resource.get.mockImplementation((path: string) => path === '/v1/pages/catalog'
        ? Promise.resolve({ pages, catalog_version: 12, action_definitions: {
          'hr-employees': [{ key: 'employee.view', label: '查看员工', capability }],
        } })
        : defaultGet(path))
    }
    const wrapper = await mountDrawer()
    onTestFinished(() => wrapper.unmount())
    const scope = await openReadScope(wrapper)
    scope.vm.$emit('update-anchor', {
      grant_key: `${capability}|FIXED|35|ORG_UNIT`, capability, anchor_type: 'ORG_UNIT', anchor_id: 36,
    })
    await flushPromises()
    if (action === 'X') {
      await wrapper.get('.el-drawer__close-btn').trigger('click')
    } else if (action === 'footer') {
      const close = wrapper.findAll('.form-drawer__footer button').find((button) => button.text() === '关闭')
      await close!.trigger('click')
    } else {
      const toggle = action === 'Esc on a page' ? 'role-page-toggle-hr-employees' : 'role-action-toggle-hr-employees-employee.view'
      const input = wrapper.get<HTMLInputElement>(`[data-testid="${toggle}"] input`)
      input.element.focus()
      await input.trigger('keydown', { key: 'Escape', code: 'Escape' })
    }
    await flushPromises()
    const discardDialogs = Array.from(document.querySelectorAll('[role="dialog"]'))
      .filter((dialog) => dialog.querySelector('.el-dialog__title')?.textContent?.includes('放弃未保存'))
    expect(discardDialogs).toHaveLength(1)
    expect(discardDialogs[0]?.textContent).toContain('放弃未保存的修改？')
    expect(wrapper.emitted('update:open')).toBeUndefined()
    const discard = Array.from(discardDialogs[0]!.querySelectorAll('button')).find((button) => button.textContent?.trim() === '放弃并关闭')
    discard!.click()
    await flushPromises()
    expect(wrapper.emitted('update:open')).toEqual([[false]])
  })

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
    expect(wrapper.findAll('[role="tab"]')).toHaveLength(0)
    const scopeEditor = await openReadScope(wrapper)
    expect(scopeEditor.exists()).toBe(true)
    scopeEditor.vm.$emit('update-anchor', { grant_key: `${capability}|FIXED|35|ORG_UNIT`, capability, anchor_type: 'ORG_UNIT', anchor_id: 36 })
    await flushPromises()
    expect(wrapper.text()).toContain('36')
    await wrapper.get('[data-testid="save-role"]').trigger('click')
    await flushPromises()
    await clickTeleported('[data-testid="confirm-save-role"]')
    await flushPromises()
    expect(resource.put).toHaveBeenCalledWith('/v1/roles/CUSTOM_HR/authorization', expect.objectContaining({ expected_version: 7, catalog_version: 12, pages: ['hr-employees'], capabilities: [grants[0], { ...grants[1], anchor_id: 36, anchor_key: '36' }] }), expect.objectContaining({ idempotencyKey: expect.any(String) }))
    expect(wrapper.emitted('saved')).toEqual([[]])
    expect(resource.get.mock.calls.filter(([path]) => path === '/v1/roles/CUSTOM_HR/authorization')).toHaveLength(2)
    expect(wrapper.text()).toContain('角色授权已保存。')
    wrapper.unmount()
  })
  it('preserves current edits after a 409 conflict', async () => {
    const wrapper = await mountDrawer()
    const scope = await openReadScope(wrapper)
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

  it('renders only server-published actions with server risk metadata and scopes the selected action in place', async () => {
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
    await showEmployeeTree(wrapper)
    const safe = wrapper.get('[data-key="action:hr-employees:server.safe.export"]')
    const risky = wrapper.get('[data-key="action:hr-employees:server.high.archive"]')
    expect(safe.text()).toContain('服务端安全导出')
    expect(risky.text()).toContain('服务端高风险归档')
    expect(risky.text()).toContain('高风险')
    expect(wrapper.find('[data-testid="role-action-toggle-hr-employees-hr.employees.contract.create"]').exists()).toBe(false)

    await selectAction(wrapper, 'server.safe.export')
    await wrapper.get('[data-testid="role-grant-settings-action:hr-employees:server.safe.export"]').trigger('click')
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
    await showEmployeeTree(wrapper)
    await selectAction(wrapper, 'server.high.archive')
    await clickTeleported('[data-testid="cancel-high-risk-action"]')
    expect(wrapper.get<HTMLInputElement>('[data-testid="role-action-toggle-hr-employees-server.high.archive"] input').element.checked).toBe(false)
    expect(wrapper.find('[data-testid="role-grant-settings-action:hr-employees:server.high.archive"]').exists()).toBe(false)
    await selectAction(wrapper, 'server.high.archive')
    await clickTeleported('[data-testid="confirm-high-risk-action"]')

    await wrapper.get('[data-testid="role-grant-settings-action:hr-employees:server.high.archive"]').trigger('click')
    const scope = wrapper.findComponent(RoleScopeEditor)
    const archiveRows = () => (scope.props('grants') as Array<Record<string, unknown>>).filter((grant) => grant.capability === 'people.employee.archive')
    expect(archiveRows()).toHaveLength(1)
    scope.vm.$emit('add-anchor', 'people.employee.archive')
    await flushPromises()
    expect(archiveRows()).toHaveLength(1)
    expect(document.body.querySelector('[data-testid="confirm-high-risk-action"]')).not.toBeNull()
    await clickTeleported('[data-testid="confirm-high-risk-action"]')
    expect(archiveRows()).toHaveLength(2)

    await selectAction(wrapper, 'server.high.terminate')
    expect(document.body.querySelector('[data-testid="confirm-high-risk-action"]')).not.toBeNull()
    await clickTeleported('[data-testid="confirm-high-risk-action"]')
    await wrapper.get('[data-testid="role-grant-settings-action:hr-employees:server.high.terminate"]').trigger('click')
    expect((wrapper.findComponent(RoleScopeEditor).props('grants') as Array<Record<string, unknown>>).some((grant) => grant.capability === 'people.employee.terminate')).toBe(true)
    expect(wrapper.text()).not.toContain('高风险动作尚未显式确认')
    wrapper.unmount()
  })

  it('hides a non-assignable saved page but keeps its page code when saving', async () => {
    resource.get.mockImplementation(async (path: string) => {
      if (path === '/v1/roles/CUSTOM_HR/authorization') {
        return { version: 7, catalog_version: 12, page_codes: ['workspace'], ui_permissions: [], grants: [] }
      }
      if (path === '/v1/pages/catalog') {
        return {
          pages: [
            { ...pages[0], page_code: 'hr-employees', menu_label: '员工列表' },
            { page_code: 'workspace', path: '/workspace', menu_group: '工作台', menu_label: '工作台', required_read_code: 'iam.session.manage', order: 1 },
          ],
          directories: [],
          assignable_page_codes: ['hr-employees'],
          catalog_version: 12,
          action_definitions: { 'hr-employees': [] },
          ui_nodes: [
            { page_code: 'hr-employees', node_type: 'PAGE', name_zh: '员工列表', effective_state: 'ACTIVE', grantable_page: true, ui_permissions: [] },
            { page_code: 'workspace', node_type: 'PAGE', name_zh: '工作台', effective_state: 'ACTIVE', grantable_page: true, ui_permissions: [] },
          ],
        }
      }
      return defaultGet(path)
    })
    const wrapper = await mountDrawer()
    onTestFinished(() => wrapper.unmount())

    const tree = wrapper.get('[data-testid="role-ui-permission-tree"]')
    expect(tree.text()).toContain('员工列表')
    expect(tree.text()).not.toContain('工作台')

    await wrapper.get('[data-testid="role-ui-page-hr-employees"] input').setValue(true)
    await flushPromises()
    await wrapper.get('[data-testid="save-role"]').trigger('click')
    await clickTeleported('[data-testid="confirm-save-role"]')

    expect(resource.put.mock.calls.at(-1)?.[1]).toMatchObject({
      pages: ['hr-employees', 'workspace'],
    })
  })

  it('preserves existing UI operations when reopened and omits capabilities for business saves', async () => {
    resource.get.mockImplementation(async (path: string) => {
      if (path === '/v1/roles/CUSTOM_HR/authorization') return {
        version: 7,
        catalog_version: 12,
        pages: [{ page_code: 'hr-employees', page_name: '员工列表' }],
        page_codes: ['hr-employees'],
        ui_permissions: [{ permission_key: 'people.employee', operations: ['read', 'update'] }],
        grants: grants.map((grant) => ({ ...grant })),
      }
      return defaultGet(path)
    })
    const wrapper = await mountDrawer()
    onTestFinished(() => wrapper.unmount())
    await wrapper.setProps({ open: false })
    await flushPromises()
    await wrapper.setProps({ open: true })
    await flushPromises()

    expect(wrapper.get<HTMLInputElement>('[data-testid="role-ui-operation-hr-employees-people.employee-read"] input').element.checked).toBe(true)
    expect(wrapper.get<HTMLInputElement>('[data-testid="role-ui-operation-hr-employees-people.employee-update"] input').element.checked).toBe(true)
    await wrapper.get('[data-testid="role-ui-operation-hr-employees-people.employee-create"] input').setValue(true)
    await flushPromises()
    await wrapper.get('[data-testid="save-role"]').trigger('click')
    await flushPromises()
    await clickTeleported('[data-testid="confirm-save-role"]')
    await flushPromises()

    expect(resource.put.mock.calls.at(-1)?.[1]).toMatchObject({
      expected_version: 7,
      catalog_version: 12,
      pages: ['hr-employees'],
      ui_permissions: [{ permission_key: 'people.employee', operations: ['create', 'read', 'update'] }],
    })
    expect(resource.put.mock.calls.at(-1)?.[1]).not.toHaveProperty('capabilities')
  })

  it('sends an explicit empty capability payload when the technical editor clears grants', async () => {
    resource.get.mockImplementation(async (path: string) => {
      if (path === '/v1/pages/catalog') return {
        pages, catalog_version: 12, action_definitions: { 'hr-employees': [] },
      }
      return defaultGet(path)
    })
    const wrapper = await mountDrawer()
    onTestFinished(() => wrapper.unmount())
    wrapper.findComponent(RolePageTree).vm.$emit('update:modelValue', [])
    await flushPromises()
    await clickTeleported('[data-testid="confirm-clear-page-actions"]')
    await wrapper.get('[data-testid="save-role"]').trigger('click')
    await flushPromises()
    await clickTeleported('[data-testid="confirm-save-role"]')

    expect(resource.put.mock.calls.at(-1)?.[1]).toMatchObject({
      pages: [], ui_permissions: [], capabilities: [],
    })
  })

  it.each([
    ['missing page_codes', { version: 7, catalog_version: 12, pages: [], ui_permissions: [], grants: [] }],
    ['missing ui_permissions', { version: 7, catalog_version: 12, pages: [], page_codes: [], grants: [] }],
    ['old catalog snapshot', { version: 7, catalog_version: 11, pages: [], page_codes: [], ui_permissions: [], grants: [] }],
    ['malformed page codes', { version: 7, catalog_version: 12, pages: [], page_codes: [42], ui_permissions: [], grants: [] }],
    ['malformed UI item', { version: 7, catalog_version: 12, pages: [], page_codes: [], ui_permissions: [{}], grants: [] }],
    ['malformed UI operations', { version: 7, catalog_version: 12, pages: [], page_codes: [], ui_permissions: [{ permission_key: 'people.employee', operations: ['read', 42] }], grants: [] }],
    ['mixed capability catalog', { version: 7, catalog_version: 12, pages: [], page_codes: [], ui_permissions: [], grants: [] }],
    ['empty UI operations', { version: 7, catalog_version: 12, pages: [], page_codes: [], ui_permissions: [{ permission_key: 'people.employee', operations: [] }], grants: [] }],
    ['missing capability catalog version', { version: 7, catalog_version: 12, pages: [], page_codes: [], ui_permissions: [], grants: [] }],
    ['missing role version', { catalog_version: 12, page_codes: [], ui_permissions: [], grants: [] }],
    ['string role version', { version: '7', catalog_version: 12, page_codes: [], ui_permissions: [], grants: [] }],
    ['noninteger role version', { version: 7.5, catalog_version: 12, page_codes: [], ui_permissions: [], grants: [] }],
    ['missing grants', { version: 7, catalog_version: 12, page_codes: [], ui_permissions: [] }],
    ['nonarray grants', { version: 7, catalog_version: 12, page_codes: [], ui_permissions: [], grants: {} }],
    ['malformed grant alongside a valid grant', { version: 7, catalog_version: 12, page_codes: ['hr-employees'], ui_permissions: [], grants: [grants[0], { ...grants[1], capability: null }] }],
    ['grant without anchor type', { version: 7, catalog_version: 12, page_codes: [], ui_permissions: [], grants: [{ capability, anchor_mode: 'FIXED', anchor_key: '21', anchor_id: 21, field_profile: 'P1_INTERNAL' }] }],
    ['grant with invalid anchor mode', { version: 7, catalog_version: 12, page_codes: [], ui_permissions: [], grants: [{ ...grants[0], anchor_mode: 'UNKNOWN' }] }],
    ['grant with array anchor mode', { version: 7, catalog_version: 12, page_codes: [], ui_permissions: [], grants: [grants[0], { ...grants[1], anchor_mode: ['BINDING'] }] }],
    ['grant with noninteger anchor id', { version: 7, catalog_version: 12, page_codes: [], ui_permissions: [], grants: [{ ...grants[0], anchor_id: 21.5 }] }],
    ['grant with mismatched fixed identity', { version: 7, catalog_version: 12, page_codes: [], ui_permissions: [], grants: [{ ...grants[0], anchor_key: '35' }] }],
    ['grant without field profile', { version: 7, catalog_version: 12, page_codes: [], ui_permissions: [], grants: [{ capability, anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: '21', anchor_id: 21 }] }],
  ])('does not enable saving for %s authorization snapshots', async (_label, snapshot) => {
    resource.get.mockImplementation(async (path: string) => {
      if (path === '/v1/roles/CUSTOM_HR/authorization') return snapshot
      if (_label === 'mixed capability catalog' && path === '/v1/capabilities') return { catalog_version: 11, capabilities: [] }
      if (_label === 'missing capability catalog version' && path === '/v1/capabilities') return { capabilities: [] }
      return defaultGet(path)
    })
    const wrapper = await mountDrawer()
    onTestFinished(() => wrapper.unmount())

    const save = wrapper.get<HTMLButtonElement>('[data-testid="save-role"]')
    expect(save.element.disabled).toBe(true)
    expect(resource.put).not.toHaveBeenCalled()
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
          catalog_version: 12,
          ui_permissions: [],
          page_codes: ['hr-employees', 'reports'],
          grants: [
            { capability: sharedCapability, anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', anchor_id: null, field_profile: 'P0_PUBLIC' },
            { capability: exclusiveCapability, anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', anchor_id: null, field_profile: 'P0_PUBLIC' },
            { capability: serviceSharedCapability, anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', anchor_id: null, field_profile: 'P0_PUBLIC' },
          ],
        }
      }
      if (path === '/v1/system/registered-resources') {
        return { items: [], service_actions: [{ capability_code: `reporting.dashboard.read, ${serviceSharedCapability}` }] }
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

    await wrapper.get('[data-testid="page-tree-search"]').setValue('reports')
    await wrapper.get('[data-testid="role-grant-settings-action:reports:shared.report"]').trigger('click')
    await flushPromises()
    const scopedGrants = wrapper.findAllComponents(RoleScopeEditor).flatMap((editor) => editor.props('grants'))
    expect(scopedGrants.some((grant) => grant.capability === sharedCapability)).toBe(true)
    expect(scopedGrants.some((grant) => grant.capability === serviceSharedCapability)).toBe(true)
    expect(scopedGrants.some((grant) => grant.capability === exclusiveCapability)).toBe(false)
    wrapper.unmount()
  })
})
