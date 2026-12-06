<script setup lang="ts">
import { computed, ref } from 'vue'
import { UI_BUSINESS_PERMISSIONS } from '@/authorization/uiBusinessPermissionCatalog'
import {
  applyRoleTreeChange,
  buildRoleTree,
  getRoleTreeCheckState,
  type RoleTreeDraft,
  type RoleTreeNode,
  type RoleTreeUiNode,
} from '../roleTreeSelection'

export type RoleUiSelection = { permission_key: string; operations: string[] }
export type RoleUiDirectory = { code: string; label: string }

const props = defineProps<{
  directories?: RoleUiDirectory[]
  modelValue: RoleUiSelection[]
  pageCodes: string[]
  explicitPageCodes?: string[]
  pageLabels?: Record<string, string>
  pageGroups?: Record<string, string>
  uiNodes?: readonly RoleTreeUiNode[]
  assignablePageCodes?: string[]
  disabled?: boolean
}>()
const emit = defineEmits<{
  'update:modelValue': [value: RoleUiSelection[]]
  'update:pageCodes': [value: string[]]
  'update:draft': [value: RoleTreeDraft]
}>()

const query = ref('')
const selected = computed(() => new Map(props.modelValue.map((entry) => [entry.permission_key, new Set(entry.operations)])))
const has = (permissionKey: string, operation: string): boolean => selected.value.get(permissionKey)?.has(operation) ?? false
const operationLabel = (permissionKey: string, operation: string): string => UI_BUSINESS_PERMISSIONS.find((entry) => entry.key === permissionKey)?.operations.find((item) => item.key === operation)?.label ?? operation
const pageLabel = (pageCode: string): string => props.pageLabels?.[pageCode] ?? UI_BUSINESS_PERMISSIONS.find((entry) => entry.pageCode === pageCode)?.label ?? pageCode
const cascadeEnabled = computed(() => Array.isArray(props.uiNodes) && props.uiNodes.length > 0)
const assignableUiNodes = computed<RoleTreeUiNode[]>(() => {
  const nodes = props.uiNodes ?? []
  if (!Array.isArray(props.assignablePageCodes)) return [...nodes]

  const assignable = new Set(props.assignablePageCodes)
  const byCode = new Map(nodes.map((node) => [node.page_code, node]))
  const visible = new Set(nodes
    .filter((node) => node.node_type !== 'DIRECTORY' && assignable.has(node.page_code))
    .map((node) => node.page_code))

  for (const pageCode of [...visible]) {
    const page = byCode.get(pageCode)
    let parentCode = page?.detail_of ?? page?.parent_code ?? null
    const visited = new Set<string>()
    while (parentCode && !visited.has(parentCode)) {
      visited.add(parentCode)
      const parent = byCode.get(parentCode)
      if (!parent) break
      if (parent.node_type === 'DIRECTORY') visible.add(parentCode)
      parentCode = parent.parent_code ?? null
    }
  }

  return nodes.filter((node) => visible.has(node.page_code))
})

const filtered = computed(() => {
  const term = query.value.trim().toLowerCase()
  if (term === '') return UI_BUSINESS_PERMISSIONS
  return UI_BUSINESS_PERMISSIONS.filter((entry) => entry.label.toLowerCase().includes(term) || entry.key.toLowerCase().includes(term) || entry.operations.some((operation) => operation.label.toLowerCase().includes(term)))
})

const pageDirectory = (pageCode: string): RoleUiDirectory | undefined => {
  const group = props.pageGroups?.[pageCode] ?? ''
  return props.directories?.find((directory) => directory.label === group || directory.code === group)
}
const groupedDirectories = computed(() => {
  const groups = new Map<string, { code: string; label: string; pages: Map<string, typeof UI_BUSINESS_PERMISSIONS> }>()
  for (const entry of filtered.value) {
    const directory = pageDirectory(entry.pageCode)
    const key = directory?.code ?? 'page:' + entry.pageCode
    const group = groups.get(key) ?? { code: key, label: directory?.label ?? '', pages: new Map() }
    const list = group.pages.get(entry.pageCode) ?? []
    list.push(entry)
    group.pages.set(entry.pageCode, list)
    groups.set(key, group)
  }
  return [...groups.values()].map((group) => ({ code: group.code, label: group.label, pages: [...group.pages.entries()] }))
})
function pageSelected(pageCode: string): boolean { return props.pageCodes.includes(pageCode) }
function pageOperationCount(pageCode: string): number {
  return UI_BUSINESS_PERMISSIONS.filter((entry) => entry.pageCode === pageCode).reduce((sum, entry) => sum + (selected.value.get(entry.key)?.size ?? 0), 0)
}
function pageOperationTotal(pageCode: string): number {
  return UI_BUSINESS_PERMISSIONS.filter((entry) => entry.pageCode === pageCode).reduce((sum, entry) => sum + entry.operations.length, 0)
}
function togglePage(pageCode: string, checked: boolean): void {
  if (props.disabled) return
  emit('update:pageCodes', checked ? [...new Set([...props.pageCodes, pageCode])].sort() : props.pageCodes.filter((code) => code !== pageCode))
}
function toggleOperation(permissionKey: string, operation: string, checked: boolean): void {
  if (props.disabled) return
  const next = new Map(props.modelValue.map((entry) => [entry.permission_key, new Set(entry.operations)]))
  const selectedOperations = next.get(permissionKey) ?? new Set<string>()
  if (checked) selectedOperations.add(operation)
  else selectedOperations.delete(operation)
  if (selectedOperations.size === 0) next.delete(permissionKey)
  else next.set(permissionKey, selectedOperations)
  emit('update:modelValue', [...next.entries()].map(([key, operations]) => ({ permission_key: key, operations: [...operations].sort() })))
}

function fallbackUiNodes(): RoleTreeUiNode[] {
  const directories = props.directories ?? []
  const directoryByLabel = new Map(directories.map((directory) => [directory.label, directory.code]))
  const rows: RoleTreeUiNode[] = directories.map((directory) => ({
    page_code: directory.code,
    node_type: 'DIRECTORY',
    name_zh: directory.label,
    sort_order: 0,
    effective_state: 'ACTIVE',
    grantable_page: false,
  }))
  for (const entry of UI_BUSINESS_PERMISSIONS) {
    const parentCode = directoryByLabel.get(props.pageGroups?.[entry.pageCode] ?? '') ?? null
    rows.push({
      page_code: entry.pageCode,
      node_type: 'PAGE',
      parent_code: parentCode,
      name_zh: pageLabel(entry.pageCode),
      sort_order: entry.sortOrder,
      effective_state: 'ACTIVE',
      grantable_page: true,
      ui_permissions: [{
        permission_key: entry.key,
        label: entry.label,
        kind: entry.kind,
        responsibility: entry.responsibility,
        sort_order: entry.sortOrder,
        configured: true,
        grantable: true,
        operations: entry.operations.map((operation) => ({
          permission_key: entry.key,
          operation_key: operation.key,
          label: operation.label,
          configured: true,
          publication_state: 'ACTIVE',
          grantable: true,
        })),
      }],
    })
  }
  return rows
}

const syntheticDirectoryEntryPrefix = 'nav.directory.entry.'
const roleTree = computed(() => buildRoleTree(cascadeEnabled.value ? assignableUiNodes.value : fallbackUiNodes()))
function isSyntheticDirectoryEntry(node: RoleTreeNode): boolean {
  return node.kind === 'PERMISSION' && node.key.includes(syntheticDirectoryEntryPrefix)
}
const roleTreeDraft = computed<RoleTreeDraft>(() => ({
  pages: [...(props.explicitPageCodes ?? props.pageCodes)],
  ui_permissions: props.modelValue.map((entry) => ({ permission_key: entry.permission_key, operations: [...entry.operations] })),
}))
const searchTerm = computed(() => query.value.trim().toLocaleLowerCase())
function searchable(node: RoleTreeNode): string[] {
  const targetText = node.target?.kind === 'operation'
    ? [node.target.permission_key, node.target.operation_key]
    : node.target?.kind === 'page' ? [node.target.page_code] : []
  return [node.label, node.page_code, node.key, node.detail_of ?? '', ...targetText]
}
function visibleNodes(nodes: RoleTreeNode[]): RoleTreeNode[] {
  const withoutSyntheticEntries = nodes
    .filter((node) => !isSyntheticDirectoryEntry(node))
    .map((node) => ({ ...node, children: visibleNodes(node.children) }))
  if (!searchTerm.value) return withoutSyntheticEntries
  const term = searchTerm.value
  return withoutSyntheticEntries.flatMap((node) => {
    const children = node.children
    return searchable(node).some((entry) => entry.toLocaleLowerCase().includes(term)) || children.length > 0
      ? [{ ...node, children }]
      : []
  })
}
const visibleTree = computed(() => visibleNodes(roleTree.value.tree))
const expandedKeys = computed(() => {
  const collect = (nodes: RoleTreeNode[]): string[] => nodes.flatMap((node) => node.children.length ? [node.key, ...collect(node.children)] : [])
  return collect(visibleTree.value)
})

function nodeState(node: RoleTreeNode) {
  return getRoleTreeCheckState(roleTreeDraft.value, roleTree.value.index.get(node.key) ?? [])
}
function nodeOwnSelected(node: RoleTreeNode): boolean {
  if (!node.target) return false
  const targets = roleTree.value.index.get(node.key) ?? []
  return targets.some((target) => target.kind === node.target?.kind
    && (target.kind === 'page' ? node.target?.kind === 'page' && target.page_code === node.target.page_code : node.target?.kind === 'operation' && target.permission_key === node.target.permission_key && target.operation_key === node.target.operation_key)
    && targetSelected(target))
}
function targetSelected(target: NonNullable<RoleTreeNode['target']>): boolean {
  if (target.kind === 'page') return roleTreeDraft.value.pages.includes(target.page_code)
  return roleTreeDraft.value.ui_permissions.some((entry) => entry.permission_key === target.permission_key && entry.operations.includes(target.operation_key))
}
function hasSelectedDescendant(node: RoleTreeNode): boolean {
  return node.children.some((child) => nodeState(child) !== 'unchecked' && nodeState(child) !== 'disabled' || hasSelectedDescendant(child))
}
function entryDerived(node: RoleTreeNode): boolean {
  const state = nodeState(node)
  return !nodeOwnSelected(node) && state !== 'unchecked' && state !== 'disabled' && hasSelectedDescendant(node)
}
function changeCascade(node: RoleTreeNode, action: 'select' | 'clear'): void {
  if (props.disabled || (nodeState(node) === 'disabled' && action === 'select')) return
  const next = applyRoleTreeChange(roleTreeDraft.value, { nodeKey: node.key, action }, roleTree.value.index)
  emit('update:modelValue', next.ui_permissions)
  emit('update:pageCodes', next.pages)
  emit('update:draft', next)
}
function toggleCascade(node: RoleTreeNode): void {
  const state = nodeState(node)
  changeCascade(node, state === 'checked' ? 'clear' : 'select')
}
function clearCascade(node: RoleTreeNode): void { changeCascade(node, 'clear') }
function nodeTestId(node: RoleTreeNode): string {
  if (node.kind === 'DIRECTORY') return `role-ui-directory-${node.page_code}`
  if (node.kind === 'PAGE' || node.kind === 'DETAIL') return `role-ui-page-${node.page_code}`
  if (node.kind === 'OPERATION' && node.target?.kind === 'operation') return `role-ui-operation-${node.page_code}-${node.target.permission_key}-${node.target.operation_key}`
  return `role-ui-tree-node-${node.key}`
}
</script>

<template>
  <section class="role-ui-tree" data-testid="role-ui-permission-tree">
    <p v-if="!cascadeEnabled" class="role-ui-tree__note">勾选页面只授予页面入口，不授予页面内操作；勾选操作会自动带入其所属页面，但不会勾选同页其他操作。</p>
    <p v-else class="role-ui-tree__note">页面、目录和业务操作按当前发布目录级联选择；目录是展示节点，保存时只写明确页面与精确操作配对。</p>
    <div data-testid="role-ui-tree-search-wrapper">
      <el-input v-model="query" clearable placeholder="搜索业务页面或操作" data-testid="role-ui-tree-search" />
    </div>
    <el-tree
      v-if="cascadeEnabled"
      :data="visibleTree"
      :default-expanded-keys="expandedKeys"
      node-key="key"
      :expand-on-click-node="false"
      class="role-ui-tree__tree"
      empty-text="没有匹配的业务页面或操作。"
    >
      <template #default="{ data }">
        <div class="role-ui-tree__node" :data-testid="nodeTestId(data)">
          <el-checkbox
            :model-value="nodeState(data) === 'checked' || nodeState(data) === 'mixed'"
            :indeterminate="nodeState(data) === 'mixed'"
            :disabled="props.disabled || nodeState(data) === 'disabled'"
            @change="toggleCascade(data)"
          >
            {{ data.label }}
          </el-checkbox>
          <span v-if="entryDerived(data)" class="role-ui-tree__derived">入口由下级带入</span>
          <el-button
            v-if="['DIRECTORY', 'PAGE', 'DETAIL', 'PERMISSION'].includes(data.kind)"
            text
            size="small"
            :disabled="props.disabled"
            :data-testid="`role-tree-clear-${data.key}`"
            @click.stop="clearCascade(data)"
          >
            清空分支
          </el-button>
        </div>
      </template>
    </el-tree>
    <div v-else>
      <div v-for="directory in groupedDirectories" :key="directory.code" class="role-ui-tree__directory-group" :data-testid="'role-ui-directory-' + directory.code">
        <h4 v-if="directory.label" class="role-ui-tree__directory">{{ directory.label }}</h4>
        <div v-for="[pageCode, entries] in directory.pages" :key="pageCode" class="role-ui-tree__page" :data-testid="'role-ui-page-' + pageCode">
          <div class="role-ui-tree__page-head">
            <el-checkbox :model-value="pageSelected(pageCode) || pageOperationCount(pageCode) > 0" :indeterminate="!pageSelected(pageCode) && pageOperationCount(pageCode) > 0 && pageOperationCount(pageCode) < pageOperationTotal(pageCode)" :disabled="props.disabled" :data-testid="'role-ui-page-toggle-' + pageCode" @change="togglePage(pageCode, Boolean($event))">{{ pageLabel(pageCode) }}</el-checkbox>
          </div>
          <article v-for="entry in entries" :key="entry.key" class="role-ui-tree__permission">
            <div class="role-ui-tree__permission-head"><strong>{{ entry.label }}（{{ entry.kind === 'TAB' ? '页签' : entry.kind === 'SECTION' ? '区块' : '资源' }}）</strong></div>
            <p class="muted small">{{ entry.responsibility }}</p>
            <div class="role-ui-tree__operations">
              <el-checkbox v-for="operation in entry.operations" :key="entry.key + '.' + operation.key" :model-value="has(entry.key, operation.key)" :disabled="props.disabled" :data-testid="'role-ui-operation-' + entry.pageCode + '-' + entry.key + '-' + operation.key" @change="toggleOperation(entry.key, operation.key, Boolean($event))">{{ operationLabel(entry.key, operation.key) }}</el-checkbox>
            </div>
          </article>
        </div>
      </div>
      <el-empty v-if="groupedDirectories.length === 0" description="没有匹配的业务权限" />
    </div>
  </section>
</template>

<style scoped>
.role-ui-tree { display: grid; gap: 12px; min-width: 0; }
.role-ui-tree__note { margin: 0; padding: 8px 12px; border-left: 3px solid var(--el-color-info); background: var(--el-color-info-light-9); }
.role-ui-tree__tree { min-width: 0; }
.role-ui-tree__node { display: flex; align-items: center; gap: 8px; min-width: 0; }
.role-ui-tree__derived { color: var(--el-color-info); font-size: var(--el-font-size-small); }
.role-ui-tree__page { display: grid; gap: 8px; padding: 10px; border: 1px solid var(--v25-border); border-radius: var(--v25-radius-card); }
.role-ui-tree__directory-group { display: grid; gap: 8px; min-width: 0; }
.role-ui-tree__directory { margin: 0; padding: 4px 8px; color: var(--el-text-color-secondary); font-size: var(--el-font-size-base); }
.role-ui-tree__page-head, .role-ui-tree__permission-head, .role-ui-tree__operations { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.role-ui-tree__permission { display: grid; gap: 6px; padding: 8px 10px; background: var(--v25-layout); border-radius: var(--v25-radius-card); }
.role-ui-tree__permission p { margin: 0; }
</style>
