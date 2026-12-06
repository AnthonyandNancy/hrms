export type UiOperationRef = {
  permission_key: string
  operation_key: string
}

export type GrantTarget =
  | ({ kind: 'page'; page_code: string } & { grantable?: boolean })
  | ({ kind: 'operation' } & UiOperationRef & { grantable?: boolean })

export type RoleTreeDraft = {
  pages: string[]
  ui_permissions: Array<{ permission_key: string; operations: string[] }>
}

export type RoleTreeChange = {
  nodeKey: string
  action: 'select' | 'clear'
}

export type RoleTreeIndex = ReadonlyMap<string, readonly GrantTarget[]>
export type RoleTreeCheckState = 'checked' | 'mixed' | 'unchecked' | 'disabled'
export type RoleTreeNodeType = 'DIRECTORY' | 'PAGE' | 'DETAIL' | 'SYSTEM' | 'PERMISSION' | 'OPERATION'
export type RoleTreePublicationState = 'DRAFT' | 'ACTIVE' | 'DISABLED' | 'RETIRED'

export type RoleTreeUiOperation = {
  permission_key?: string
  operation_key: string
  label?: string
  configured?: boolean
  publication_state?: RoleTreePublicationState | string
  grantable?: boolean
  sort_order?: number
}

export type RoleTreeUiPermission = {
  permission_key: string
  label?: string
  kind?: string
  responsibility?: string
  sort_order?: number
  configured?: boolean
  grantable?: boolean
  operations?: RoleTreeUiOperation[]
}

export type RoleTreeUiNode = {
  page_code: string
  node_type?: RoleTreeNodeType | string
  parent_code?: string | null
  detail_of?: string | null
  logical_menu_code?: string | null
  name_zh?: string
  sort_order?: number
  menu_visible?: boolean
  effective_state?: RoleTreePublicationState | string
  grantable_page?: boolean
  ui_permissions?: RoleTreeUiPermission[]
  entry_permission?: UiOperationRef | null
}

export type RoleTreeNode = {
  key: string
  label: string
  kind: RoleTreeNodeType
  node_type: RoleTreeNodeType | string
  page_code: string
  state: RoleTreePublicationState | string
  disabled: boolean
  grantable: boolean
  detail_of: string | null
  logical_menu_code: string | null
  sort_order: number
  target?: GrantTarget
  children: RoleTreeNode[]
}

export type RoleTreeBuild = {
  tree: RoleTreeNode[]
  nodes: RoleTreeNode[]
  index: RoleTreeIndex
  byKey: ReadonlyMap<string, RoleTreeNode>
}

const ACTIVE = 'ACTIVE'

function sourceNodeKey(node: Pick<RoleTreeUiNode, 'node_type' | 'page_code'>): string {
  return node.node_type === 'DIRECTORY' ? `directory:${node.page_code}` : `page:${node.page_code}`
}

function permissionNodeKey(pageCode: string, permissionKey: string): string {
  return `permission:${pageCode}:${permissionKey}`
}

function operationNodeKey(pageCode: string, operation: UiOperationRef): string {
  return `operation:${pageCode}:${operation.permission_key}:${operation.operation_key}`
}

function targetKey(target: GrantTarget): string {
  return target.kind === 'page'
    ? `page:${target.page_code}`
    : `operation:${target.permission_key}:${target.operation_key}`
}

function normaliseState(value: unknown): RoleTreePublicationState | string {
  return typeof value === 'string' && value !== '' ? value : 'DISABLED'
}

function normaliseOrder(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 999
}

function sortNodes(nodes: RoleTreeNode[]): RoleTreeNode[] {
  nodes.sort((left, right) => left.sort_order - right.sort_order || left.key.localeCompare(right.key))
  for (const node of nodes) sortNodes(node.children)
  return nodes
}

function sortTargets(targets: Iterable<GrantTarget>): GrantTarget[] {
  const unique = new Map<string, GrantTarget>()
  for (const target of targets) unique.set(targetKey(target), target)
  return [...unique.values()].sort((left, right) => targetKey(left).localeCompare(targetKey(right)))
}

function nodeGrantable(node: RoleTreeUiNode): boolean {
  return normaliseState(node.effective_state) === ACTIVE && node.grantable_page === true
}

function operationGrantable(node: RoleTreeUiNode, permission: RoleTreeUiPermission, operation: RoleTreeUiOperation): boolean {
  const directory = node.node_type === 'DIRECTORY'
  return normaliseState(node.effective_state) === ACTIVE
    && (directory || node.grantable_page === true)
    && permission.configured !== false
    && permission.grantable !== false
    && operation.configured !== false
    && operation.grantable !== false
    && normaliseState(operation.publication_state) === ACTIVE
}

function makeNode(
  key: string,
  kind: RoleTreeNodeType,
  source: RoleTreeUiNode,
  label: string,
  state: string,
  grantable: boolean,
  target?: GrantTarget,
  sortOrder?: number,
): RoleTreeNode {
  return {
    key,
    kind,
    node_type: source.node_type ?? 'PAGE',
    page_code: source.page_code,
    label,
    state,
    disabled: !grantable,
    grantable,
    detail_of: source.detail_of ?? null,
    logical_menu_code: source.logical_menu_code ?? null,
    sort_order: normaliseOrder(sortOrder ?? source.sort_order),
    ...(target ? { target } : {}),
    children: [],
  }
}

/**
 * Build the complete published UI tree. Paused rows are retained as disabled
 * targets so a role can display and clear an old exact choice; select skips
 * those targets and therefore cannot create a new grant from a paused row.
 */
export function buildRoleTree(uiNodes: readonly RoleTreeUiNode[]): RoleTreeBuild {
  const sourceByPage = new Map(uiNodes.map((node) => [node.page_code, node]))
  const pageNodes = new Map<string, RoleTreeNode>()
  const targetByNode = new Map<string, GrantTarget[]>()
  const seenDirectoryEntryTargets = new Set<string>()
  const seenOperationTargets = new Set<string>()

  for (const source of uiNodes) {
    const nodeType = typeof source.node_type === 'string' ? source.node_type : 'PAGE'
    const state = normaliseState(source.effective_state)
    const isDirectory = nodeType === 'DIRECTORY'
    const pageGrantable = !isDirectory && nodeGrantable(source)
    const pageTarget: GrantTarget | undefined = isDirectory
      ? undefined
      : { kind: 'page', page_code: source.page_code, ...(pageGrantable ? {} : { grantable: false }) }
    const pageNode = makeNode(
      sourceNodeKey(source),
      isDirectory ? 'DIRECTORY' : nodeType === 'DETAIL' ? 'DETAIL' : 'PAGE',
      source,
      source.name_zh ?? source.page_code,
      state,
      isDirectory ? state === ACTIVE : pageGrantable,
      pageTarget,
    )
    pageNodes.set(source.page_code, pageNode)
    const ownTargets: GrantTarget[] = pageTarget ? [pageTarget] : []

    if (isDirectory && source.entry_permission) {
      const entryTarget: GrantTarget = {
        kind: 'operation',
        permission_key: source.entry_permission.permission_key,
        operation_key: source.entry_permission.operation_key,
        ...(state === ACTIVE ? {} : { grantable: false }),
      }
      const entryKey = targetKey(entryTarget)
      if (!seenDirectoryEntryTargets.has(entryKey)) {
        seenDirectoryEntryTargets.add(entryKey)
        seenOperationTargets.add(entryKey)
        ownTargets.push(entryTarget)
        const entryNode = makeNode(
          operationNodeKey(source.page_code, source.entry_permission),
          'OPERATION',
          source,
          source.entry_permission.operation_key,
          state,
          entryTarget.grantable !== false,
          entryTarget,
          source.sort_order,
        )
        pageNode.children.push(entryNode)
        targetByNode.set(entryNode.key, [entryTarget])
      }
    }

    for (const permission of source.ui_permissions ?? []) {
      const permissionGrantable = nodeGrantable(source)
        && permission.configured !== false
        && permission.grantable !== false
      const permissionNode = makeNode(
        permissionNodeKey(source.page_code, permission.permission_key),
        'PERMISSION',
        source,
        permission.label ?? permission.permission_key,
        state,
        permissionGrantable,
        undefined,
        permission.sort_order,
      )
      const permissionTargets: GrantTarget[] = []
      for (const operation of permission.operations ?? []) {
        const grantable = operationGrantable(source, permission, operation)
        const operationTarget = targetForOperation(permission.permission_key, operation, grantable)
        const key = targetKey(operationTarget)
        if (!seenOperationTargets.has(key)) {
          seenOperationTargets.add(key)
          permissionTargets.push(operationTarget)
          const operationNode = makeNode(
            operationNodeKey(source.page_code, { permission_key: permission.permission_key, operation_key: operation.operation_key }),
            'OPERATION',
            source,
            operation.label ?? operation.operation_key,
            operation.publication_state ?? state,
            grantable,
            operationTarget,
            operation.sort_order,
          )
          permissionNode.children.push(operationNode)
          targetByNode.set(operationNode.key, [operationTarget])
        }
      }
      targetByNode.set(permissionNode.key, permissionTargets)
      const isDirectoryEntryPermission = isDirectory
        && source.entry_permission?.permission_key === permission.permission_key
      if (!isDirectoryEntryPermission || permissionTargets.length > 0) pageNode.children.push(permissionNode)
      ownTargets.push(...permissionTargets)
    }
    targetByNode.set(pageNode.key, ownTargets)
  }

  // A detail page is deliberately attached to detail_of before parent_code;
  // it is still reachable through its list page but does not become a new
  // menu entry. Ordinary nodes use their published parent_code.
  for (const source of uiNodes) {
    const child = pageNodes.get(source.page_code)
    if (!child) continue
    const parentCode = source.detail_of ?? source.parent_code ?? null
    const parent = parentCode ? pageNodes.get(parentCode) : undefined
    if (parent && parent !== child) parent.children.push(child)
  }

  const roots = [...pageNodes.values()].filter((node) => {
    const source = sourceByPage.get(node.page_code)
    const parentCode = source?.detail_of ?? source?.parent_code ?? null
    return !parentCode || !pageNodes.has(parentCode)
  })
  sortNodes(roots)

  const index = new Map<string, readonly GrantTarget[]>()
  const byKey = new Map<string, RoleTreeNode>()
  function collect(node: RoleTreeNode): GrantTarget[] {
    byKey.set(node.key, node)
    const targets = [...(targetByNode.get(node.key) ?? [])]
    for (const child of node.children) targets.push(...collect(child))
    const deduped = sortTargets(targets)
    index.set(node.key, deduped)
    return deduped
  }
  for (const root of roots) collect(root)
  for (const node of pageNodes.values()) if (!byKey.has(node.key)) collect(node)

  return { tree: roots, nodes: [...byKey.values()], index, byKey }
}

function targetForOperation(permissionKey: string, operation: RoleTreeUiOperation, grantable: boolean): GrantTarget {
  return {
    kind: 'operation',
    permission_key: operation.permission_key ?? permissionKey,
    operation_key: operation.operation_key,
    ...(grantable ? {} : { grantable: false }),
  }
}

function selectedTarget(draft: RoleTreeDraft, target: GrantTarget): boolean {
  if (target.kind === 'page') return draft.pages.includes(target.page_code)
  return draft.ui_permissions.some((entry) => entry.permission_key === target.permission_key && entry.operations.includes(target.operation_key))
}

function canonicalDraft(draft: RoleTreeDraft): RoleTreeDraft {
  const pages = [...new Set(draft.pages)].sort((left, right) => left.localeCompare(right))
  const grouped = new Map<string, Set<string>>()
  for (const entry of draft.ui_permissions) {
    const operations = grouped.get(entry.permission_key) ?? new Set<string>()
    for (const operation of entry.operations) operations.add(operation)
    if (operations.size > 0) grouped.set(entry.permission_key, operations)
  }
  const ui_permissions = [...grouped.entries()]
    .map(([permission_key, operations]) => ({ permission_key, operations: [...operations].sort((left, right) => left.localeCompare(right)) }))
    .sort((left, right) => left.permission_key.localeCompare(right.permission_key))
  return { pages, ui_permissions }
}

/** Apply one exact branch operation without mutating the caller's draft. */
export function applyRoleTreeChange(draft: RoleTreeDraft, change: RoleTreeChange, index: RoleTreeIndex): RoleTreeDraft {
  const targets = index.get(change.nodeKey) ?? []
  const pages = new Set(draft.pages)
  const permissions = new Map<string, Set<string>>()
  for (const entry of draft.ui_permissions) permissions.set(entry.permission_key, new Set(entry.operations))

  for (const target of targets) {
    if (change.action === 'select' && target.grantable === false) continue
    if (target.kind === 'page') {
      if (change.action === 'select') pages.add(target.page_code)
      else pages.delete(target.page_code)
      continue
    }
    const operations = permissions.get(target.permission_key) ?? new Set<string>()
    if (change.action === 'select') operations.add(target.operation_key)
    else operations.delete(target.operation_key)
    if (operations.size === 0) permissions.delete(target.permission_key)
    else permissions.set(target.permission_key, operations)
  }

  return canonicalDraft({
    pages: [...pages],
    ui_permissions: [...permissions.entries()].map(([permission_key, operations]) => ({ permission_key, operations: [...operations] })),
  })
}

export function getRoleTreeCheckState(draft: RoleTreeDraft, targets: readonly GrantTarget[]): RoleTreeCheckState {
  if (targets.length === 0) return 'disabled'
  const grantable = targets.filter((target) => target.grantable !== false)
  if (grantable.length === 0) return 'disabled'
  const selected = grantable.filter((target) => selectedTarget(draft, target)).length
  if (selected === 0) return 'unchecked'
  if (selected === grantable.length) return 'checked'
  return 'mixed'
}

export function grantTargetKey(target: GrantTarget): string {
  return targetKey(target)
}

export function roleTreeNodeKey(node: Pick<RoleTreeUiNode, 'node_type' | 'page_code'>): string {
  return sourceNodeKey(node)
}

export function roleTreePermissionNodeKey(pageCode: string, permissionKey: string): string {
  return permissionNodeKey(pageCode, permissionKey)
}

export function roleTreeOperationNodeKey(pageCode: string, operation: UiOperationRef): string {
  return operationNodeKey(pageCode, operation)
}
