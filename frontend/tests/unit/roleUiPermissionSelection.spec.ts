import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/stores/session'
import RoleAuthorizationDrawer from '@/modules/platform/components/RoleAuthorizationDrawer.vue'
import RoleUiPermissionTree, { type RoleUiSelection } from '@/modules/platform/components/RoleUiPermissionTree.vue'
import {
  applyRoleTreeChange,
  buildRoleTree,
  getRoleTreeCheckState,
  type RoleTreeIndex,
  type RoleTreeUiNode,
} from '@/modules/platform/roleTreeSelection'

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

describe('role tree selection state', () => {
  it('selects one operation and leaves its menu partially checked', () => {
    const add = { kind: 'operation', permission_key: 'demo.menu1', operation_key: 'create' } as const
    const edit = { kind: 'operation', permission_key: 'demo.menu1', operation_key: 'update' } as const
    const page = { kind: 'page', page_code: 'demo-menu1' } as const
    const index: RoleTreeIndex = new Map<string, readonly (typeof page | typeof add | typeof edit)[]>([
      ['add', [add]],
      ['menu-1', [page, add, edit]],
    ])
    const draft = applyRoleTreeChange({ pages: [], ui_permissions: [] }, { nodeKey: 'add', action: 'select' }, index)
    expect(draft).toEqual({ pages: [], ui_permissions: [{ permission_key: 'demo.menu1', operations: ['create'] }] })
    expect(getRoleTreeCheckState(draft, [page, add, edit])).toBe('mixed')
    expect(getRoleTreeCheckState(draft, [edit])).toBe('unchecked')
  })
})

describe('role tree publication projection', () => {
  it('builds directory, page, operation and detail targets with one directory entry pair per branch', () => {
    const nodes: RoleTreeUiNode[] = [
      {
        page_code: 'directory-1', node_type: 'DIRECTORY', name_zh: '目录一', parent_code: null,
        effective_state: 'ACTIVE', grantable_page: false,
        entry_permission: { permission_key: 'nav.directory.entry.directory-1', operation_key: 'read' },
        ui_permissions: [
          { permission_key: 'nav.directory.entry.directory-1', grantable: true, configured: true, operations: [
            { operation_key: 'read', publication_state: 'ACTIVE', grantable: true },
          ] },
          { permission_key: 'demo.directory-control', label: '目录业务操作', kind: 'RESOURCE', grantable: true, configured: true, operations: [
            { operation_key: 'export', label: '导出目录', publication_state: 'ACTIVE', grantable: true },
          ] },
        ],
      },
      {
        page_code: 'menu-1', node_type: 'PAGE', name_zh: '菜单一', parent_code: 'directory-1',
        effective_state: 'ACTIVE', grantable_page: true,
        ui_permissions: [{ permission_key: 'demo.menu1', grantable: true, configured: true, operations: [
          { permission_key: 'demo.menu1', operation_key: 'create', publication_state: 'ACTIVE', grantable: true },
          { permission_key: 'demo.menu1', operation_key: 'update', publication_state: 'ACTIVE', grantable: true },
        ] }],
      },
      {
        page_code: 'menu-1-detail', node_type: 'DETAIL', name_zh: '菜单一详情', parent_code: 'directory-1', detail_of: 'menu-1',
        effective_state: 'ACTIVE', grantable_page: true,
        ui_permissions: [{ permission_key: 'demo.menu1.detail', grantable: true, configured: true, operations: [
          { permission_key: 'demo.menu1.detail', operation_key: 'read', publication_state: 'ACTIVE', grantable: true },
        ] }],
      },
    ]
    const built = buildRoleTree(nodes)
    const directory = built.byKey.get('directory:directory-1')
    const menu = built.byKey.get('page:menu-1')
    const detail = built.byKey.get('page:menu-1-detail')
    expect(directory?.children.map((child) => child.key)).toEqual(expect.arrayContaining(['page:menu-1']))
    expect(menu?.children.map((child) => child.key)).toEqual(expect.arrayContaining([
      'permission:menu-1:demo.menu1',
    ]))
    expect(detail?.detail_of).toBe('menu-1')
    expect(directory?.children.map((child) => child.key)).not.toContain('page:directory-1:nav.directory.entry.directory-1')
    expect(directory?.children.map((child) => child.key)).not.toContain('permission:directory-1:nav.directory.entry.directory-1')
    expect(directory?.children.map((child) => child.label)).not.toContain('read')
    expect(directory?.children.map((child) => child.label)).toContain('目录业务操作')
    const branchTargets = built.index.get('directory:directory-1') ?? []
    expect(branchTargets.filter((target) => target.kind === 'operation' && target.permission_key === 'nav.directory.entry.directory-1')).toHaveLength(1)
    expect(branchTargets).toEqual(expect.arrayContaining([
      { kind: 'page', page_code: 'menu-1' },
      { kind: 'page', page_code: 'menu-1-detail' },
      { kind: 'operation', permission_key: 'demo.menu1', operation_key: 'create' },
      { kind: 'operation', permission_key: 'demo.directory-control', operation_key: 'export' },
    ]))
  })

  it('keeps paused selections visible but excludes them from new branch grants', () => {
    const nodes: RoleTreeUiNode[] = [{
      page_code: 'paused-page', node_type: 'PAGE', name_zh: '暂停页面', effective_state: 'DISABLED', grantable_page: false,
      ui_permissions: [{ permission_key: 'demo.paused', operations: [{ permission_key: 'demo.paused', operation_key: 'read', publication_state: 'DISABLED', grantable: false }] }],
    }]
    const built = buildRoleTree(nodes)
    const key = 'page:paused-page'
    const draft = applyRoleTreeChange({ pages: [], ui_permissions: [] }, { nodeKey: key, action: 'select' }, built.index)
    expect(draft).toEqual({ pages: [], ui_permissions: [] })
    expect(getRoleTreeCheckState({ pages: ['paused-page'], ui_permissions: [{ permission_key: 'demo.paused', operations: ['read'] }] }, built.index.get(key) ?? [])).toBe('disabled')
  })

  it('clears a full branch from the complete index even when presentation is filtered', () => {
    const index: RoleTreeIndex = new Map([
      ['directory:one', [
        { kind: 'page', page_code: 'one' },
        { kind: 'operation', permission_key: 'demo.one', operation_key: 'create' },
        { kind: 'operation', permission_key: 'demo.one', operation_key: 'update' },
      ]],
    ])
    expect(applyRoleTreeChange({ pages: ['one', 'two'], ui_permissions: [{ permission_key: 'demo.one', operations: ['create', 'update'] }, { permission_key: 'demo.two', operations: ['read'] }] }, { nodeKey: 'directory:one', action: 'clear' }, index)).toEqual({
      pages: ['two'], ui_permissions: [{ permission_key: 'demo.two', operations: ['read'] }],
    })
  })
})

describe('paused role tree selections', () => {
  it('clears a saved paused branch while keeping it unavailable for new grants', async () => {
    const uiNodes: RoleTreeUiNode[] = [{
      page_code: 'paused-page',
      node_type: 'PAGE',
      name_zh: '暂停页面',
      effective_state: 'DISABLED',
      grantable_page: false,
      ui_permissions: [{
        permission_key: 'demo.paused',
        configured: true,
        grantable: false,
        operations: [{ operation_key: 'read', publication_state: 'DISABLED', grantable: false }],
      }],
    }]
    const wrapper = mount(RoleUiPermissionTree, {
      props: {
        modelValue: [{ permission_key: 'demo.paused', operations: ['read'] }],
        pageCodes: ['paused-page'],
        explicitPageCodes: ['paused-page'],
        uiNodes,
      },
      global: { plugins: [ElementPlus] },
    })

    await wrapper.get('[data-testid="role-tree-clear-page:paused-page"]').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('update:draft')?.at(-1)?.[0]).toEqual({ pages: [], ui_permissions: [] })
    wrapper.unmount()
  })
})

describe('controlled published role tree', () => {
  it('applies an exact child operation and clears the complete branch after filtering', async () => {
    const uiNodes: RoleTreeUiNode[] = [
      {
        page_code: 'directory-1', node_type: 'DIRECTORY', name_zh: '目录一', effective_state: 'ACTIVE', grantable_page: false,
        entry_permission: { permission_key: 'nav.directory.entry.directory-1', operation_key: 'read' },
        ui_permissions: [{ permission_key: 'nav.directory.entry.directory-1', configured: true, grantable: true, operations: [{ operation_key: 'read', publication_state: 'ACTIVE', grantable: true }] }],
      },
      {
        page_code: 'menu-1', node_type: 'PAGE', parent_code: 'directory-1', name_zh: '菜单一', effective_state: 'ACTIVE', grantable_page: true,
        ui_permissions: [{ permission_key: 'demo.menu1', label: '权限一', configured: true, grantable: true, operations: [
          { operation_key: 'create', label: '新增', publication_state: 'ACTIVE', grantable: true },
          { operation_key: 'update', label: '编辑', publication_state: 'ACTIVE', grantable: true },
        ] }],
      },
      {
        page_code: 'menu-2', node_type: 'PAGE', parent_code: 'directory-1', name_zh: '菜单二', effective_state: 'ACTIVE', grantable_page: true,
        ui_permissions: [{ permission_key: 'demo.menu2', label: '权限二', configured: true, grantable: true, operations: [{ operation_key: 'read', label: '查看', publication_state: 'ACTIVE', grantable: true }] }],
      },
    ]
    const wrapper = mount(RoleUiPermissionTree, {
      props: { modelValue: [], pageCodes: [], explicitPageCodes: [], uiNodes },
      global: { plugins: [ElementPlus] },
    })
    const operation = wrapper.get('[data-testid="role-ui-operation-menu-1-demo.menu1-create"] input')
    await operation.setValue(true)
    await flushPromises()
    const childDraft = wrapper.emitted('update:draft')?.at(-1)?.[0] as { pages: string[]; ui_permissions: RoleUiSelection[] }
    expect(childDraft).toEqual({
      pages: [], ui_permissions: [{ permission_key: 'demo.menu1', operations: ['create'] }],
    })
    await wrapper.setProps({ modelValue: childDraft.ui_permissions, pageCodes: childDraft.pages, explicitPageCodes: childDraft.pages })
    expect(wrapper.get('[data-testid="role-ui-page-menu-1"] input').element).toHaveProperty('indeterminate', true)

    await wrapper.find('input[data-testid="role-ui-tree-search"]').setValue('新增')
    await flushPromises()
    await wrapper.get('[data-testid="role-tree-clear-page:menu-1"]').trigger('click')
    await flushPromises()
    expect(wrapper.emitted('update:draft')?.at(-1)?.[0]).toEqual({ pages: [], ui_permissions: [] })
    wrapper.unmount()
  })
})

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

describe('assignable role tree filtering', () => {
  it('hides non-assignable pages and empty system directories before building the tree', async () => {
    const uiNodes: RoleTreeUiNode[] = [
      {
        page_code: 'directory-people', node_type: 'DIRECTORY', name_zh: '人员', effective_state: 'ACTIVE', grantable_page: false,
      },
      {
        page_code: 'directory-system', node_type: 'DIRECTORY', name_zh: '系统管理', effective_state: 'ACTIVE', grantable_page: false,
      },
      {
        page_code: 'hr-employees', node_type: 'PAGE', parent_code: 'directory-people', name_zh: '员工列表', effective_state: 'ACTIVE', grantable_page: true,
        ui_permissions: [{
          permission_key: 'people.employee', label: '员工档案', configured: true, grantable: true,
          operations: [{ operation_key: 'read', label: '查看', publication_state: 'ACTIVE', grantable: true }],
        }],
      },
      {
        page_code: 'system-roles', node_type: 'PAGE', parent_code: 'directory-system', name_zh: '角色管理', effective_state: 'ACTIVE', grantable_page: true,
        ui_permissions: [{
          permission_key: 'platform.system-roles', label: '角色管理', configured: true, grantable: true,
          operations: [{ operation_key: 'read', label: '查看', publication_state: 'ACTIVE', grantable: true }],
        }],
      },
    ]
    const wrapper = mount(RoleUiPermissionTree, {
      props: {
        modelValue: [], pageCodes: [], explicitPageCodes: [], uiNodes,
        assignablePageCodes: ['hr-employees'],
      },
      global: { plugins: [ElementPlus] },
    })

    expect(wrapper.find('[data-testid="role-ui-page-hr-employees"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="role-ui-page-system-roles"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="role-ui-directory-directory-people"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="role-ui-directory-directory-system"]').exists()).toBe(false)

    await wrapper.find('input[data-testid="role-ui-tree-search"]').setValue('角色管理')
    await flushPromises()
    expect(wrapper.text()).not.toContain('角色管理')

    wrapper.unmount()
  })
})
