import { describe, expect, it } from 'vitest'
import router from '@/router'
import { PAGE_REGISTRY } from '@/router/registry'
import {
  NAVIGATION,
  buildMenu,
  navigationFromServer,
  can,
  firstAllowedPath,
  firstNavigationPath,
  visibleCaseActions,
  visibleNavigation,
  visibleNavigationFromProjection,
} from '@/router/navigation'
import { normalisePermissionsProjection } from '@/api/contracts'
import type { PageSpec } from '@/shared/navigation/pageModel'

type NavigationTreeLike = {
  kind?: string
  key: string
  label: string
  path: string
  icon: string
  order: number
  navKey?: string
  capability?: string
  children?: readonly NavigationTreeLike[]
}

function flattenMenuTree(nodes: readonly NavigationTreeLike[]): NavigationTreeLike[] {
  return nodes.flatMap((node) => [node, ...flattenMenuTree(node.children ?? [])])
}

function menuPage(overrides: Pick<PageSpec, 'name' | 'path' | 'menu'> & Partial<PageSpec>): PageSpec {
  return {
    componentKey: overrides.name,
    capability: 'test.page.read',
    kind: 'workspace',
    layer: 'business',
    wave: 'Wave 2',
    requiredApis: [],
    actions: [],
    states: ['loading', 'empty', 'error', 'forbidden', 'partial'],
    e2e: [overrides.name],
    negativeTests: ['unauthenticated', 'no_capability', 'cross_anchor', 'field_or_export'],
    ...overrides,
  }
}

describe('capability-driven navigation', () => {
  it.each([
    [true, true, '/system/pages'],
    [false, true, '/system/permissions'],
    [true, false, '/system/pages'],
    [false, false, '/forbidden'],
  ])('selects the compatibility workbench menu for visibility %s/%s', (pagesVisible, permissionsVisible, path) => {
    const capabilities = ['iam.page.read', 'iam.permission.read']
    const projection = normalisePermissionsProjection({ accessible_pages: [
      { page_code: 'system-pages', path: '/system/pages', state: 'ACTIVE', menu_visible: pagesVisible, menu_label: '页面管理' },
      { page_code: 'system-permissions', path: '/system/permissions', state: 'ACTIVE', menu_visible: permissionsVisible, menu_label: '合成权限名称' },
    ] })
    const navigation = visibleNavigationFromProjection(capabilities, projection.accessible_pages)
    expect(firstNavigationPath(navigation)).toBe(path)
    const pageLabels = flattenMenuTree(navigation).filter((node) => node.kind === 'page').map((node) => node.label)
    if (pagesVisible && permissionsVisible) expect(pageLabels).toEqual(['页面与权限'])
    else if (!pagesVisible && permissionsVisible) expect(pageLabels).toEqual(['合成权限名称'])
    else if (pagesVisible) expect(pageLabels).toEqual(['页面与权限'])
    else expect(pageLabels).toEqual([])
  })
  it('hides child pages for which the server did not grant the capability', () => {
    const navigation = visibleNavigation(['workflow.case.read'])
    const paths = navigation.flatMap((item) => item.children.map((child) => child.path))
    expect(navigation[0]?.key).toBe('system')
    expect(paths).not.toContain('/hr/employees')
    expect(paths).not.toContain('/reports')
  })

  it('shows the system governance group only with a granted system capability', () => {
    const system = visibleNavigation(['iam.user.read']).find((item) => item.group === 'system')
    expect(system?.children.some((child) => child.path === '/system/users')).toBe(true)

    const roleManager = visibleNavigation(['iam.role.read']).find((item) => item.group === 'system')
    expect(roleManager?.children.some((child) => child.path === '/system/roles')).toBe(true)
    expect(visibleNavigation(['random.capability']).find((item) => item.group === 'system')).toBeUndefined()
  })

  it('keeps the 16-group order stable across capability sets', () => {
    const full = visibleNavigation([
      'workflow.case.read',
      'people.employee.read',
      'org.unit.read',
      'time.leave.read',
      'time.attendance.read',
      'payroll.run.read',
      'payroll.payslip.read.self',
      'reporting.dashboard.read',
      'reporting.export',
      'engagement.notice.read',
      'iam.user.read',
    ]).map((item) => item.key)
    expect(full[0]).toBe('dashboard')
    expect(full.indexOf('people')).toBeLessThan(full.indexOf('leave'))
    expect(full.indexOf('reports')).toBeLessThan(full.indexOf('people'))
    expect(full.indexOf('payroll')).toBeLessThan(full.indexOf('engagement'))
  })


  it('keeps business groups before the system group regardless of page order', () => {
    const all = [
      'workflow.case.read',
      'people.employee.read',
      'org.unit.read',
      'org.position.read',
      'people.contract.read',
      'time.attendance.read',
      'time.leave.read',
      'time.overtime.read',
      'time.travel.read',
      'payroll.run.read',
      'performance.cycle.read',
      'recruitment.requisition.read',
      'recruitment.candidate.read',
      'training.program.read',
      'engagement.notice.read',
      'iam.user.read',
      'iam.role.read',
      'iam.page.read',
      'iam.audit.read',
      'platform.settings.read',
    ]
    const keys = visibleNavigation(all).map((item) => item.key)
    const systemIndex = keys.indexOf('system')
    expect(systemIndex).toBeGreaterThan(-1)
    for (const business of ['people', 'organization', 'contracts', 'attendance', 'leave', 'overtime', 'travel', 'payroll', 'performance', 'recruitment', 'candidates', 'training', 'engagement']) {
      const index = keys.indexOf(business)
      if (index === -1) continue
      expect(index, `${business} must precede system`).toBeLessThan(systemIndex)
    }
  })

  it('groups benefits, notifications and workflow with their business domains', () => {
    const navigation = visibleNavigation([
      'benefit.read',
      'notification.read',
      'workflow.case.read',
    ])
    const byKey = new Map(navigation.map((item) => [item.key, item]))
    expect(byKey.get('payroll')?.children.some((child) => child.path === '/benefits')).toBe(true)
    expect(byKey.get('engagement')?.children.some((child) => child.path === '/notifications')).toBe(true)
    expect(byKey.get('system')?.children.some((child) => child.path === '/workflow')).toBe(true)
    expect(byKey.get('system')?.children.some((child) => child.path === '/benefits')).toBeFalsy()
    expect(byKey.get('system')?.children.some((child) => child.path === '/notifications')).toBeFalsy()
    expect(byKey.has('lifecycle')).toBe(false)
  })

  it('filters case action buttons by the matching capability', () => {
    expect(visibleCaseActions([], ['APPROVE', 'RETRY_EFFECT'])).toEqual([])
    expect(visibleCaseActions(['workflow.case.decide'], ['APPROVE', 'REJECT', 'RETRY_EFFECT'])).toEqual([
      'APPROVE',
      'REJECT',
    ])
    expect(visibleCaseActions(['workflow.case.admin'], ['APPROVE', 'RETRY_EFFECT'])).toEqual(['RETRY_EFFECT'])
  })

  it('merges movement display into people without granting employee pages', () => {
    const employeeOnly = visibleNavigation(
      ['people.employee.read'],
      [{ pageCode: 'hr-employees', path: '/hr/employees' }],
    )
    const movementOnly = visibleNavigation(
      ['lifecycle.case.read'],
      [{ pageCode: 'hr-movements', path: '/hr/movements' }],
    )
    const none = visibleNavigation([], [{ pageCode: 'reports', path: '/reports' }])

    expect(employeeOnly.find((item) => item.group === 'people')?.children.map((child) => child.path)).toEqual(['/hr/employees'])
    expect(movementOnly.find((item) => item.group === 'people')?.children.map((child) => child.path)).toEqual(['/hr/movements'])
    expect(movementOnly.flatMap((item) => item.children).some((child) => child.path === '/hr/employees')).toBe(false)
    expect(none.find((item) => item.group === 'people')).toBeUndefined()
  })

  it('keeps the movement detail URL reachable under the people group', () => {
    const movementPage = PAGE_REGISTRY.find((page) => page.name === 'hr-movements')
    const movementDetail = PAGE_REGISTRY.find((page) => page.name === 'hr-movements-by-id')
    expect(movementPage?.menu?.group).toBe('员工档案')
    expect(movementPage?.path).toBe('/hr/movements')
    expect(movementDetail?.path).toBe('/hr/movements/:id')
    expect(movementDetail?.capability).toBe('lifecycle.case.read')
  })

  it('provides deterministic fallback paths and capability checks', () => {
    expect(firstAllowedPath([])).toBe('/forbidden')
    expect(firstAllowedPath(['people.employee.read'])).toBe('/hr/employees')
    expect(
      firstAllowedPath(
        ['people.employee.read'],
        [{ pageCode: 'hr-employees', path: '/hr/employees' }],
      ),
    ).toBe('/hr/employees')
    expect(firstAllowedPath(['people.employee.read'], [])).toBe('/forbidden')
    expect(can([], undefined)).toBe(true)
    expect(can([], 'people.employee.read')).toBe(false)
  })
})


describe('expandable navigation affordance', () => {
  it('marks every menu group expandable and does not expose the hidden workspace entry', () => {
    const parents = NAVIGATION.filter((item) => item.children.length > 0)
    expect(parents.length).toBeGreaterThan(0)
    expect(parents.every((item) => item.expandable === true)).toBe(true)
    expect(NAVIGATION.some((item) => item.key === 'workspace' || item.path === '/workspace')).toBe(false)
  })

  it('gives every child an explicit icon inherited from its registry page', () => {
    const children = new Map(NAVIGATION.flatMap((item) => item.children).map((child) => [child.key, child]))

    for (const page of PAGE_REGISTRY) {
      if (page.menu === null) continue
      const child = children.get(page.name)
      expect(child, page.name).toBeDefined()
      expect(child?.icon, page.name).toBe(page.menu.icon)
      expect(child?.icon, page.name).not.toBe('')
    }
  })

  it('uses a distinct semantic icon for every registry menu group', () => {
    const iconByGroup = new Map<string, string>()

    for (const page of PAGE_REGISTRY) {
      if (page.menu === null) continue
      const existing = iconByGroup.get(page.menu.group)
      if (existing !== undefined) {
        expect(page.menu.icon, page.menu.group).toBe(existing)
      } else {
        iconByGroup.set(page.menu.group, page.menu.icon)
      }
    }

    expect(iconByGroup.size).toBe(17)
    expect([...iconByGroup.values()].every((icon) => icon !== 'Menu')).toBe(true)
    expect(new Set(iconByGroup.values()).size).toBe(iconByGroup.size)
  })

  it('stamps meta.navKey on every registry-backed route', () => {
    for (const page of PAGE_REGISTRY) {
      const resolved = router.resolve(page.path.replace(/:id/g, '1'))
      expect(resolved.meta.navKey, page.path).toBe(page.name)
    }
  })

  it('exposes stable breadcrumb metadata for every protected route', () => {
    for (const page of PAGE_REGISTRY) {
      const resolved = router.resolve(page.path.replace(/:id/g, '1'))

      if (page.capability !== 'public') {
        expect(resolved.meta.pageCode, page.path).toBe(page.name)
      }
      if (page.kind === 'detail') {
        expect(resolved.meta.detailOf, page.path).toBe(page.detailOf)
      }
    }
  })
})

describe('menu-only navigation model', () => {
  it('exposes only menu-bearing pages, ordered by menu order then page name', () => {
    const pages = [
      menuPage({
        path: '/system/roles',
        name: 'system-roles',
        kind: 'governance',
        layer: 'platform',
        menu: { group: '系统管理', label: '角色管理', order: 103, icon: 'Lock' },
      }),
      menuPage({
        path: '/hr/employees',
        name: 'hr-employees',
        menu: { group: '员工档案', label: '员工列表', order: 16, icon: 'User' },
      }),
      menuPage({
        path: '/hr/employees/:id',
        name: 'employee-detail',
        kind: 'detail',
        menu: null,
        detailOf: 'hr-employees',
      }),
      menuPage({
        path: '/hr/departments',
        name: 'hr-departments',
        menu: { group: '员工档案', label: '组织架构树', order: 16, icon: 'User' },
      }),
      menuPage({
        path: '/login',
        name: 'login',
        kind: 'base',
        layer: 'base',
        menu: null,
      }),
    ]

    const menu = buildMenu(pages)

    expect(menu.map((group) => group.group)).toEqual(['员工档案', '系统管理'])
    expect(menu[0]?.pages.map((page) => page.name)).toEqual(['hr-departments', 'hr-employees'])
    expect(menu[1]?.pages.map((page) => page.name)).toEqual(['system-roles'])
    expect(menu.flatMap((group) => group.pages.map((page) => page.name))).not.toContain('employee-detail')
    expect(menu.flatMap((group) => group.pages.map((page) => page.name))).not.toContain('login')
  })

  it('derives the effective menu from the V2.7 38-entry registry without dropping menu groups', () => {
    const menu = buildMenu(PAGE_REGISTRY)
    const children = menu.flatMap((group) => group.pages)

    // ADR-0035: seven create/edit/archive form routes became workspace actions.
    expect(PAGE_REGISTRY).toHaveLength(38)
    expect(children).toHaveLength(27)
    expect(menu).toHaveLength(17)
    expect(new Set(children.map((page) => page.name)).size).toBe(children.length)
    expect(children.every((page) => page.menu !== null)).toBe(true)
    expect(children.some((page) => page.name === 'system-pages')).toBe(true)
    expect(children.some((page) => page.name === 'system-permissions')).toBe(true)
  })
})

describe('server navigation adapter', () => {
  it('keeps server labels, routes and visible membership without static grouping inference', () => {
    const page = { kind: 'page' as const, key: 'custom', page_code: 'custom', path: '/custom', label: '服务器菜单标题', icon: 'Lock', order: 3, capability: 'unrelated.capability' }
    const directory = { kind: 'directory' as const, key: 'CUSTOM', label: '服务端自定义分组', path: '/custom', icon: 'Lock', order: 11, expandable: true, pages: [], children: [page] }
    const navigation = navigationFromServer([directory])
    expect(navigation).toHaveLength(1)
    expect(navigation[0]).toMatchObject({
      kind: 'directory',
      key: 'CUSTOM',
      label: '服务端自定义分组',
      path: '/custom',
      icon: 'Lock',
      order: 11,
      children: [{
        kind: 'page',
        key: 'custom',
        label: '服务器菜单标题',
        path: '/custom',
        icon: 'Lock',
        order: 3,
        capability: 'unrelated.capability',
      }],
    })
  })

  it('preserves recursive server directory depth and server ordering', () => {
    const first = { kind: 'page' as const, key: 'first-page', page_code: 'first-page', path: '/first', label: '第一页', icon: 'Document', order: 2, capability: 'first.read' }
    const second = { kind: 'page' as const, key: 'second-page', page_code: 'second-page', path: '/second', label: '第二页', icon: 'Lock', order: 1, capability: 'second.read' }
    const nested = { kind: 'directory' as const, key: 'NESTED', label: '服务端嵌套目录', path: '/second', icon: 'Share', order: 20, expandable: true, pages: [], children: [first, second] }
    const root = { kind: 'directory' as const, key: 'ROOT', label: '服务端根目录', path: '/', icon: 'Menu', order: 5, expandable: true, pages: [], children: [nested] }

    const navigation = navigationFromServer([root])
    expect(navigation[0]).toMatchObject({ kind: 'directory', key: 'ROOT', label: '服务端根目录', order: 5 })
    expect(navigation[0]?.children?.[0]).toMatchObject({ kind: 'directory', key: 'NESTED', label: '服务端嵌套目录', order: 20 })
    expect(navigation[0]?.children?.[0]?.children?.map((node) => node.path)).toEqual(['/second', '/first'])
  })
})

describe('canonical V2.7 menu projection', () => {
  it('keeps a server-accessible page visible without rechecking its capability', () => {
    const projection = normalisePermissionsProjection({
      accessible_pages: [{
        id: 1,
        page_code: 'projected-page',
        path: '/projected',
        name_zh: '已投影页面',
        menu_label: '已投影页面',
        state: 'ACTIVE',
        menu_visible: true,
        required_capability: 'server-only.page.read',
      }],
      menus: [{
        key: 'PROJECTED',
        label: '投影目录',
        path: '/projected',
        icon: 'Document',
        order: 1,
        expandable: true,
        pages: [],
        children: [{
          kind: 'page',
          key: 'projected-page',
          page_code: 'projected-page',
          label: '已投影页面',
          path: '/projected',
          icon: 'Document',
          order: 1,
          capability: 'server-only.page.read',
        }],
      }],
    })

    const navigation = visibleNavigationFromProjection([], projection.accessible_pages, projection.menus)

    expect(flattenMenuTree(navigation).map((entry) => entry.path)).toContain('/projected')
  })

  it('hides canonical pages whose parent chain is inactive', () => {
    const projection = normalisePermissionsProjection({
      accessible_pages: [{
        id: 2,
        page_code: 'orphan-page',
        path: '/orphan',
        name_zh: '父链失效页面',
        menu_label: '父链失效页面',
        state: 'ACTIVE',
        menu_visible: true,
        parent_chain_active: false,
        required_capability: 'server-only.page.read',
      }],
      menus: [{
        key: 'ORPHAN_ROOT',
        label: '父链目录',
        path: '/orphan',
        icon: 'Document',
        order: 1,
        expandable: true,
        pages: [],
        children: [{
          kind: 'page',
          key: 'orphan-page',
          page_code: 'orphan-page',
          label: '父链失效页面',
          path: '/orphan',
          icon: 'Document',
          order: 1,
          capability: 'server-only.page.read',
        }],
      }],
    })

    const navigation = visibleNavigationFromProjection([], projection.accessible_pages, projection.menus)

    expect(flattenMenuTree(navigation).some((entry) => entry.kind === 'page' && entry.path === '/orphan')).toBe(false)
  })

  it('preserves mixed directory/page identity and canonical order', () => {
    const page = (
      pageCode: string,
      path: string,
      label: string,
      capability: string,
      order: number,
    ): Record<string, unknown> => ({
      id: order,
      page_code: pageCode,
      path,
      label,
      name_zh: label,
      menu_group: '系统管理',
      menu_label: label,
      icon: 'Lock',
      order,
      sort_order: order,
      menu_visible: true,
      state: 'ACTIVE',
      required_read_code: capability,
      required_capability: capability,
    })
    const child = (
      pageCode: string,
      path: string,
      label: string,
      capability: string,
      order: number,
    ): Record<string, unknown> => ({
      key: pageCode,
      page_code: pageCode,
      path,
      label,
      icon: 'Lock',
      order,
      capability,
    })

    const projection = normalisePermissionsProjection({
      catalog_version: 5,
      auth_version: 2,
      accessible_pages: [
        page('system-users', '/system/users', '用户管理', 'iam.user.read', 100),
        page('system-roles', '/system/roles', '角色管理', 'iam.role.read', 101),
        page('system-audit', '/system/audit', '审计日志', 'iam.audit.read', 104),
      ],
      menus: [{
        key: 'SYSTEM',
        label: '系统管理',
        path: '/system/users',
        icon: 'Lock',
        order: 100,
        expandable: true,
        pages: [child('system-users', '/system/users', '用户管理', 'iam.user.read', 100)],
        children: [
          child('system-audit', '/system/audit', '审计日志', 'iam.audit.read', 104),
          {
            key: 'SYSTEM_SECURITY',
            label: '安全管理',
            path: '/system/roles',
            icon: 'Lock',
            order: 101,
            expandable: true,
            pages: [child('system-roles', '/system/roles', '角色管理', 'iam.role.read', 101)],
            children: [child('system-roles', '/system/roles', '角色管理', 'iam.role.read', 101)],
          },
          child('system-users', '/system/users', '用户管理', 'iam.user.read', 100),
        ],
      }],
      page_actions: {},
      grants: [],
      action_codes: ['iam.user.read', 'iam.role.read', 'iam.audit.read'],
      actions: ['iam.user.read', 'iam.role.read', 'iam.audit.read'],
      denied: [],
      field_capabilities: [],
      scope_labels: [],
      action_definitions: {},
      wildcard: false,
    })

    const directory = projection.menus[0]
    expect(directory?.kind).toBe('directory')
    if (directory?.kind !== 'directory') throw new Error('expected a canonical menu directory')
    const nested = directory.children.find((entry) => entry.kind === 'directory' && entry.key === 'SYSTEM_SECURITY')
    expect(nested?.kind).toBe('directory')
    const audit = directory.children.find((entry) => entry.kind === 'page' && entry.page_code === 'system-audit')
    expect(audit).toMatchObject({
      kind: 'page',
      page_code: 'system-audit',
      path: '/system/audit',
      capability: 'iam.audit.read',
      order: 104,
    })

    const all = visibleNavigationFromProjection(
      ['iam.user.read', 'iam.role.read', 'iam.audit.read'],
      projection.accessible_pages,
      projection.menus,
    )
    expect(all).toHaveLength(1)
    const system = all[0]
    expect(system).toMatchObject({
      kind: 'directory',
      key: 'SYSTEM',
      label: '系统管理',
      path: '/system/users',
      icon: 'Lock',
      order: 100,
    })
    expect(system?.children?.map((entry) => ({
      kind: entry.kind,
      key: entry.key,
      path: entry.path,
      navKey: entry.navKey,
    }))).toEqual([
      { kind: 'page', key: 'system-users', path: '/system/users', navKey: 'system-users' },
      { kind: 'directory', key: 'SYSTEM_SECURITY', path: '/system/roles', navKey: 'SYSTEM_SECURITY' },
      { kind: 'page', key: 'system-audit', path: '/system/audit', navKey: 'system-audit' },
    ])
    const security = system?.children?.find((entry) => entry.key === 'SYSTEM_SECURITY')
    expect(security).toMatchObject({
      kind: 'directory',
      label: '安全管理',
      path: '/system/roles',
      icon: 'Lock',
      order: 101,
    })
    expect(security?.children?.[0]).toMatchObject({
      kind: 'page',
      key: 'system-roles',
      page_code: 'system-roles',
      label: '角色管理',
      path: '/system/roles',
      icon: 'Lock',
      order: 101,
      capability: 'iam.role.read',
      navKey: 'system-roles',
    })
    expect(flattenMenuTree(all).filter((entry) => entry.kind === 'page').map((entry) => entry.path))
      .toEqual(['/system/users', '/system/roles', '/system/audit'])

    const auditOnly = visibleNavigationFromProjection(
      ['iam.audit.read'],
      projection.accessible_pages,
      projection.menus,
    )
    expect(auditOnly).toHaveLength(1)
    expect(auditOnly[0]?.children?.map((entry) => entry.path)).toEqual([
      '/system/users',
      '/system/roles',
      '/system/audit',
    ])
    expect(auditOnly[0]?.children?.[2]).toMatchObject({ kind: 'page', navKey: 'system-audit' })
  })

  it('applies stable page registry overrides before custom directory labels', () => {
    const page = (
      pageCode: string,
      path: string,
      label: string,
      capability: string,
      order: number,
      menuGroup: string | null,
    ): Record<string, unknown> => ({
      id: order,
      page_code: pageCode,
      path,
      label,
      name_zh: label,
      menu_group: menuGroup,
      menu_label: label,
      icon: 'Lock',
      order,
      sort_order: order,
      menu_visible: true,
      state: 'ACTIVE',
      required_read_code: capability,
      required_capability: capability,
    })
    const child = (
      pageCode: string,
      path: string,
      label: string,
      capability: string,
      order: number,
    ): Record<string, unknown> => ({
      key: pageCode,
      page_code: pageCode,
      path,
      label,
      icon: 'Lock',
      order,
      capability,
    })

    const projection = normalisePermissionsProjection({
      catalog_version: 5,
      auth_version: 2,
      accessible_pages: [
        page('benefits', '/benefits', '福利', 'benefit.read', 110, '自定义导航'),
        page('notifications', '/notifications', '通知', 'notification.read', 113, '自定义导航'),
        page('synthetic-payroll-page', '/synthetic-payroll', '自定义薪资页', 'synthetic.payroll.read', 120, '薪资管理'),
        page('synthetic-directory-page', '/synthetic-directory', '目录回退页', 'synthetic.directory.read', 121, null),
      ],
      menus: [
        {
          key: 'CUSTOM_NAVIGATION',
          label: '自定义导航',
          path: '/benefits',
          icon: 'Lock',
          order: 100,
          expandable: true,
          pages: [],
          children: [
            child('benefits', '/benefits', '福利', 'benefit.read', 110),
            child('notifications', '/notifications', '通知', 'notification.read', 113),
            child('synthetic-payroll-page', '/synthetic-payroll', '自定义薪资页', 'synthetic.payroll.read', 120),
          ],
        },
        {
          key: 'CUSTOM_DIRECTORY_FALLBACK',
          label: '薪资管理',
          path: '/synthetic-directory',
          icon: 'Money',
          order: 101,
          expandable: true,
          pages: [],
          children: [
            child('synthetic-directory-page', '/synthetic-directory', '目录回退页', 'synthetic.directory.read', 121),
          ],
        },
      ],
      page_actions: {},
      grants: [],
      action_codes: ['benefit.read', 'notification.read', 'synthetic.payroll.read', 'synthetic.directory.read'],
      actions: ['benefit.read', 'notification.read', 'synthetic.payroll.read', 'synthetic.directory.read'],
      denied: [],
      field_capabilities: [],
      scope_labels: [],
      action_definitions: {},
      wildcard: false,
    })

    const navigation = visibleNavigationFromProjection(
      ['benefit.read', 'notification.read', 'synthetic.payroll.read', 'synthetic.directory.read'],
      projection.accessible_pages,
      projection.menus,
    )
    expect(navigation.map((node) => ({
      kind: node.kind,
      key: node.key,
      label: node.label,
      path: node.path,
      icon: node.icon,
      order: node.order,
    }))).toEqual([
      { kind: 'directory', key: 'CUSTOM_NAVIGATION', label: '自定义导航', path: '/benefits', icon: 'Lock', order: 100 },
      { kind: 'directory', key: 'CUSTOM_DIRECTORY_FALLBACK', label: '薪资管理', path: '/synthetic-directory', icon: 'Money', order: 101 },
    ])
    expect(navigation[0]?.children?.map((entry) => ({
      key: entry.key,
      label: entry.label,
      path: entry.path,
      icon: entry.icon,
      order: entry.order,
      navKey: entry.navKey,
    }))).toEqual([
      { key: 'benefits', label: '福利', path: '/benefits', icon: 'Lock', order: 110, navKey: 'benefits' },
      { key: 'notifications', label: '通知', path: '/notifications', icon: 'Lock', order: 113, navKey: 'notifications' },
      { key: 'synthetic-payroll-page', label: '自定义薪资页', path: '/synthetic-payroll', icon: 'Lock', order: 120, navKey: 'synthetic-payroll-page' },
    ])
    expect(navigation[1]?.children?.[0]).toMatchObject({
      key: 'synthetic-directory-page',
      label: '目录回退页',
      path: '/synthetic-directory',
      icon: 'Lock',
      order: 121,
      navKey: 'synthetic-directory-page',
    })
  })
})
