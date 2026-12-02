import type {
  CaseAction,
  MenuNode,
  PermissionMenuDirectory,
  PermissionMenuPage,
  PermissionPage,
} from '@/api/contracts'
import { PAGE_REGISTRY, type MenuSpec } from '@/router/registry'
import type { PageMenu, PageSpec } from '@/shared/navigation/pageModel'

export type NavigationGroup =
  | 'dashboard'
  | 'reports'
  | 'people'
  | 'organization'
  | 'contracts'
  | 'attendance'
  | 'leave'
  | 'overtime'
  | 'travel'
  | 'payroll'
  | 'performance'
  | 'recruitment'
  | 'candidates'
  | 'training'
  | 'engagement'
  | 'system'

export type NavigationItem = {
  key: string
  label: string
  path: string
  icon: string
  expandable: boolean
  capability?: string
  group: NavigationGroup
  badge?: 'approvals' | 'notices'
  children: NavigationChild[]
}

export type NavigationChild = {
  key: string
  label: string
  path: string
  capability: string
  order: number
  icon: string
}

const GROUP_BY_MENU: Record<string, NavigationGroup> = {
  仪表盘: 'dashboard',
  报表中心: 'reports',
  员工档案: 'people',
  部门管理: 'organization',
  岗位管理: 'organization',
  员工异动: 'people',
  劳动合同: 'contracts',
  考勤打卡: 'attendance',
  请假管理: 'leave',
  加班管理: 'overtime',
  出差管理: 'travel',
  薪资管理: 'payroll',
  绩效考核: 'performance',
  招聘需求: 'recruitment',
  候选人: 'candidates',
  培训管理: 'training',
  公告通知: 'engagement',
  系统管理: 'system',
}

const GROUP_LABEL: Record<NavigationGroup, string> = {
  dashboard: '仪表盘',
  reports: '报表中心',
  people: '员工档案',
  organization: '组织与岗位',
  contracts: '劳动合同',
  attendance: '考勤打卡',
  leave: '请假管理',
  overtime: '加班管理',
  travel: '出差管理',
  payroll: '薪资管理',
  performance: '绩效考核',
  recruitment: '招聘需求',
  candidates: '候选人',
  training: '培训管理',
  engagement: '公告通知',
  system: '系统管理',
}

const ICON_BY_GROUP: Record<NavigationGroup, string> = {
  dashboard: 'DataAnalysis',
  reports: 'Document',
  people: 'User',
  organization: 'Share',
  contracts: 'Files',
  attendance: 'Clock',
  leave: 'Calendar',
  overtime: 'Timer',
  travel: 'Van',
  payroll: 'Money',
  performance: 'TrendCharts',
  recruitment: 'Search',
  candidates: 'UserFilled',
  training: 'Reading',
  engagement: 'Bell',
  system: 'Lock',
}

/**
 * Controlled sidebar order. Business capability groups always precede the
 * system/governance group, regardless of the individual page `menu.order`
 * values. Page order values are only used to order children inside a group.
 */
const GROUP_ORDER: readonly NavigationGroup[] = [
  'dashboard',
  'reports',
  'people',
  'organization',
  'contracts',
  'attendance',
  'leave',
  'overtime',
  'travel',
  'payroll',
  'performance',
  'recruitment',
  'candidates',
  'training',
  'engagement',
  'system',
]

/**
 * Pages whose registry menu group is a business label but which belong to a
 * different sidebar group. Kept explicit so a registry `menu.group` typo or a
 * shared generic label cannot silently reorder or merge business groups.
 */
const GROUP_OVERRIDE_BY_PAGE: Readonly<Record<string, NavigationGroup>> = {
  benefits: 'payroll',
  notifications: 'engagement',
  workflow: 'system',
  account: 'system',
}

const BADGE_BY_GROUP: Partial<Record<NavigationGroup, 'approvals' | 'notices'>> = {
  system: 'approvals',
  engagement: 'notices',
}

function menuGroupKey(menu: MenuSpec): NavigationGroup {
  return GROUP_BY_MENU[menu.group] ?? 'system'
}

function pageGroupKey(page: PageSpec): NavigationGroup {
  return GROUP_OVERRIDE_BY_PAGE[page.name] ?? menuGroupKey(page.menu as MenuSpec)
}

export type MenuGroup = { group: string; label: string; order: number; icon: string; pages: PageSpec[] }

/**
 * Build the plain registry menu: a pure projection of the menu-bearing pages.
 *
 * Unlike `buildNavigation`, this has no shell-specific concepts such as the
 * synthetic workspace item, capability filtering, badges or route grouping.
 * Pages are sorted by menu order then page key; groups carry the smallest
 * member order so callers can render a deterministic sidebar.
 */
export function buildMenu(pages: PageSpec[]): MenuGroup[] {
  const groups = new Map<string, MenuGroup>()

  for (const page of pages) {
    const menu: PageMenu = page.menu
    if (menu === null) continue

    const group = groups.get(menu.group) ?? {
      group: menu.group,
      label: menu.group,
      order: menu.order,
      icon: menu.icon,
      pages: [],
    }
    group.order = Math.min(group.order, menu.order)
    group.pages.push(page)
    groups.set(menu.group, group)
  }

  return [...groups.values()]
    .sort((left, right) => left.order - right.order || left.group.localeCompare(right.group))
    .map((group) => ({
      ...group,
      pages: [...group.pages].sort(
        (left, right) => (left.menu?.order ?? 0) - (right.menu?.order ?? 0) || left.name.localeCompare(right.name),
      ),
    }))
}

/**
 * Build the 16 top-level menu groups from the controlled registry.
 *
 * A parent menu is never sufficient to see a child: every child keeps its own
 * capability and is filtered independently. The workspace base entry is the
 * only non-menu item exposed at the top.
 */
function workspaceNavigationItem(): NavigationItem {
  return {
    key: 'workspace',
    label: '管理工作台',
    path: '/workspace',
    icon: 'HomeFilled',
    expandable: false,
    group: 'dashboard',
    children: [],
  }
}

export function buildNavigation(grantedPageCodes?: readonly { pageCode: string; path: string }[]): NavigationItem[] {
  const groups = new Map<NavigationGroup, NavigationChild[]>()
  const groupOrder = new Map<NavigationGroup, number>()

  const pageSet = grantedPageCodes === undefined
    ? null
    : new Set(grantedPageCodes.flatMap((entry) => [entry.pageCode, entry.path]))

  for (const page of PAGE_REGISTRY) {
    if (page.menu === null) {
      continue
    }
    if (pageSet !== null && page.capability !== 'public' && !pageSet.has(page.name) && !pageSet.has(page.path)) {
      continue
    }
    const group = pageGroupKey(page)
    const children = groups.get(group) ?? []
    children.push({
      key: page.name,
      label: page.menu.label,
      path: page.path,
      capability: page.capability,
      order: page.menu.order,
      icon: page.menu.icon,
    })
    groups.set(group, children)
    groupOrder.set(group, GROUP_ORDER.indexOf(group))
  }

  return [
    workspaceNavigationItem(),
    ...[...groups.entries()]
      .sort(([a], [b]) => (groupOrder.get(a) ?? Number.MAX_SAFE_INTEGER) - (groupOrder.get(b) ?? Number.MAX_SAFE_INTEGER))
      .map(([group, children]) => {
        const first = children[0]
        return {
          key: group,
          label: GROUP_LABEL[group],
          path: first?.path ?? '/workspace',
          icon: ICON_BY_GROUP[group],
          expandable: children.length > 0,
          group,
          badge: BADGE_BY_GROUP[group],
          children: children.sort((a, b) => a.order - b.order),
        }
      }),
  ]
}

export const NAVIGATION: NavigationItem[] = buildNavigation()

export { GROUP_LABEL }

export function visibleNavigation(
  capabilities: readonly string[],
  pages?: readonly { pageCode: string; path: string }[],
): NavigationItem[] {
  const granted = new Set(capabilities)
  const source = buildNavigation(pages)

  return source
    .map((item) => ({
      ...item,
      children: item.children.filter((child) => granted.has(child.capability)),
    }))
    .filter((item) => item.children.length > 0 || item.key === 'workspace')
}

function projectedPageGroup(
  pageCode: string,
  pagesByCode: ReadonlyMap<string, PermissionPage>,
  directoryGroup: NavigationGroup = 'system',
): NavigationGroup {
  const registryPage = PAGE_REGISTRY.find((entry) => entry.name === pageCode)
  if (registryPage?.menu) return pageGroupKey(registryPage)
  const page = pagesByCode.get(pageCode)
  if (page?.menu_group) return GROUP_BY_MENU[page.menu_group] ?? directoryGroup
  return directoryGroup
}

/**
 * Build the sidebar from the canonical Step 5 page/menu projection.
 *
 * Directory nodes and page identities are distinguished by `kind`; hidden
 * pages are excluded here but remain available to `canPage` for deep links.
 * Legacy callers without a canonical projection keep using `visibleNavigation`.
 */
export function navigationFromServer(menus: readonly MenuNode[]): NavigationItem[] {
  const pageCodes = new Set<string>()
  const nodes: Array<{ key: string; label: string; icon: string; order: number; pages: NavigationChild[] }> = []
  const append = (page: PermissionMenuPage, target: NavigationChild[]): void => {
    if (pageCodes.has(page.page_code)) return
    pageCodes.add(page.page_code)
    target.push({ key: page.key, label: page.label, path: page.path, icon: page.icon, order: page.order, capability: page.capability })
  }
  const directory = (node: PermissionMenuDirectory, target: NavigationChild[]): void => {
    for (const child of node.children) {
      if (child.kind === 'page') append(child, target)
      else directory(child, target)
    }
    node.pages.forEach((page) => append(page, target))
  }
  for (const menu of menus) {
    if (menu.kind === 'page') {
      const pages: NavigationChild[] = []
      append(menu, pages)
      if (pages.length) nodes.push({ key: 'server-pages', label: '导航', icon: 'Menu', order: menu.order, pages })
    } else {
      const pages: NavigationChild[] = []
      directory(menu, pages)
      if (pages.length) nodes.push({ key: menu.key, label: menu.label, icon: menu.icon, order: menu.order, pages })
    }
  }
  return [workspaceNavigationItem(), ...nodes.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key)).map((node): NavigationItem => ({
    key: node.key, label: node.label, path: node.pages[0]?.path ?? '/workspace', icon: node.icon, expandable: true,
    group: (GROUP_BY_MENU[node.label] ?? node.key) as NavigationGroup, badge: BADGE_BY_GROUP[GROUP_BY_MENU[node.label] ?? 'system'],
    children: node.pages.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key)),
  }))]
}

export function visibleNavigationFromProjection(
  capabilities: readonly string[],
  accessiblePages: readonly PermissionPage[],
  menus: readonly MenuNode[],
): NavigationItem[] {
  const granted = new Set(capabilities)
  const pagesByCode = new Map(accessiblePages.map((page) => [page.page_code, page]))
  const childrenByGroup = new Map<NavigationGroup, NavigationChild[]>()
  const seenPageCodes = new Set<string>()

  const appendPage = (page: PermissionMenuPage, directoryGroup: NavigationGroup): void => {
    if (seenPageCodes.has(page.page_code)) return
    const projectedPage = pagesByCode.get(page.page_code)
    if (
      projectedPage === undefined
      || projectedPage.state !== 'ACTIVE'
      || projectedPage.menu_visible !== true
    ) {
      return
    }
    if (page.capability !== 'public' && !granted.has(page.capability)) return

    seenPageCodes.add(page.page_code)
    const group = projectedPageGroup(page.page_code, pagesByCode, directoryGroup)
    const children = childrenByGroup.get(group) ?? []
    children.push({
      key: page.page_code,
      label: page.label,
      path: page.path,
      capability: page.capability,
      order: page.order,
      icon: page.icon,
    })
    childrenByGroup.set(group, children)
  }

  const visitDirectory = (
    directory: PermissionMenuDirectory,
    inheritedGroup?: NavigationGroup,
  ): void => {
    const group = inheritedGroup ?? (GROUP_BY_MENU[directory.label] ?? 'system')
    for (const child of directory.children) {
      if (child.kind === 'directory') visitDirectory(child, group)
      else appendPage(child, group)
    }
    for (const page of directory.pages) appendPage(page, group)
  }

  for (const menu of menus) {
    if (menu.kind === 'directory') {
      visitDirectory(menu)
    } else {
      appendPage(menu, 'system')
    }
  }

  const groups = [...childrenByGroup.entries()]
    .map(([group, children]) => ({
      group,
      children: children.sort(
        (left, right) => left.order - right.order || left.key.localeCompare(right.key),
      ),
    }))
    .sort(
      (left, right) => GROUP_ORDER.indexOf(left.group) - GROUP_ORDER.indexOf(right.group),
    )

  return [
    workspaceNavigationItem(),
    ...groups.map(({ group, children }): NavigationItem => {
      const first = children[0]
      return {
        key: group,
        label: GROUP_LABEL[group],
        path: first?.path ?? '/workspace',
        icon: ICON_BY_GROUP[group],
        expandable: children.length > 0,
        group,
        badge: BADGE_BY_GROUP[group],
        children,
      }
    }),
  ]
}

export function can(capabilities: readonly string[], capability: string | undefined): boolean {
  return !capability || capabilities.includes(capability)
}

const CASE_ACTION_CAPABILITY: Record<CaseAction, string> = {
  APPROVE: 'workflow.case.decide',
  REJECT: 'workflow.case.decide',
  RETURN: 'workflow.case.decide',
  RETRY_EFFECT: 'workflow.case.admin',
}

export function visibleCaseActions(
  capabilities: readonly string[],
  actions: readonly CaseAction[],
): CaseAction[] {
  return actions.filter((action) => capabilities.includes(CASE_ACTION_CAPABILITY[action]))
}

export function firstAllowedPath(capabilities: readonly string[]): string {
  const navigation = visibleNavigation(capabilities)
  return navigation[0]?.path ?? '/workspace'
}
