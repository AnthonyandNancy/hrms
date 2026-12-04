<script setup lang="ts">
import { computed, ref } from 'vue'
import type { RoleActionDefinition } from './RoleActionMatrix.vue'

export type RolePageOption = {
  page_code: string
  path: string
  menu_group?: string | null
  parent_code?: string | null
  menu_label?: string | null
  order?: number | null
  required_capability?: string
  required_read_code?: string
  detail_of?: string | null
  shared_capability?: boolean
}

export type RoleDirectoryOption = {
  page_code: string
  parent_code?: string | null
  name_zh: string
  sort_order: number
}

type TreeNode = { id: string; label: string; order: number; children: TreeNode[] } & (
  | { kind: 'directory' }
  | { kind: 'page'; page: RolePageOption }
  | { kind: 'action'; action: RoleActionDefinition; pageCode: string }
)

const props = defineProps<{
  pages: RolePageOption[]
  directories?: RoleDirectoryOption[]
  assignablePageCodes?: string[]
  actions?: Record<string, RoleActionDefinition[]>
  selectedCapabilities?: string[]
  modelValue: string[]
  disabled?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string[]]; 'toggle-action': [action: RoleActionDefinition, checked: boolean, pageCode: string] }>()
const query = ref('')
const pageNames = computed(() => new Map(props.pages.map((page) => [page.page_code, page.menu_label || page.page_code])))
const selectedPages = computed(() => new Set(props.modelValue))
const selectedCapabilities = computed(() => new Set(props.selectedCapabilities))
const tree = computed<TreeNode[]>(() => {
  const byCode = new Map<string, TreeNode>()
  const parents = new Map<string, string>()
  for (const row of props.directories ?? []) {
    byCode.set(row.page_code, { id: `directory:${row.page_code}`, kind: 'directory', label: row.name_zh, order: row.sort_order, children: [] })
    if (row.parent_code) parents.set(row.page_code, row.parent_code)
  }
  const assignable = new Set(props.assignablePageCodes ?? props.pages.map((page) => page.page_code))
  for (const page of props.pages) {
    if (!assignable.has(page.page_code)) continue
    const actions = props.actions?.[page.page_code] ?? []
    byCode.set(page.page_code, {
      id: `page:${page.page_code}`,
      kind: 'page',
      page,
      label: page.menu_label || page.page_code,
      order: page.order ?? 999,
      children: actions.map((action): TreeNode => ({
        id: `action:${page.page_code}:${action.key}`,
        kind: 'action',
        pageCode: page.page_code,
        action,
        label: action.label || action.key,
        order: action.sort_order ?? 999,
        children: [],
      })),
    })
    if (page.parent_code) {
      parents.set(page.page_code, page.parent_code)
    } else if (props.directories === undefined && page.menu_group) {
      const fallbackCode = `group:${page.menu_group}`
      if (!byCode.has(fallbackCode)) {
        byCode.set(fallbackCode, { id: fallbackCode, kind: 'directory', label: page.menu_group, order: page.order ?? 999, children: [] })
      }
      parents.set(page.page_code, fallbackCode)
    }
  }
  const roots: TreeNode[] = []
  for (const [code, node] of byCode) {
    const parentCode = parents.get(code)
    const parent = parentCode ? byCode.get(parentCode) : undefined
    if (parent && parent !== node) parent.children.push(node)
    else roots.push(node)
  }
  return sortNodes(roots)
})

function sortNodes(nodes: TreeNode[]): TreeNode[] {
  for (const node of nodes) sortNodes(node.children)
  return nodes.sort((left, right) => left.order - right.order || left.id.localeCompare(right.id))
}

function isSelected(node: TreeNode): boolean {
  if (node.kind === 'page') return selectedPages.value.has(node.page.page_code)
  return node.kind === 'action' && selectedPages.value.has(node.pageCode) && selectedCapabilities.value.has(node.action.capability)
}

const directoryStates = computed(() => {
  const states = new Map<string, 'true' | 'false' | 'mixed'>()
  function count(node: TreeNode): { total: number; selected: number } {
    let total = node.kind === 'directory' ? 0 : 1
    let selected = Number(isSelected(node))
    for (const child of node.children) {
      const tally = count(child)
      total += tally.total
      selected += tally.selected
    }
    if (node.kind === 'directory') states.set(node.id, selected === 0 ? 'false' : selected === total ? 'true' : 'mixed')
    return { total, selected }
  }
  for (const node of tree.value) count(node)
  return states
})
const search = computed(() => query.value.trim().toLocaleLowerCase())
function pageSearchTerms(page: RolePageOption): string[] {
  return [page.menu_label ?? '', page.page_code, page.path, page.menu_group ?? '', page.required_capability ?? '']
}
const visibleTree = computed(() => {
  function visible(node: TreeNode): TreeNode[] {
    const terms = [node.label, node.id]
    if (node.kind === 'page') terms.push(...pageSearchTerms(node.page))
    if (node.kind === 'action') terms.push(node.action.capability, node.action.api ?? '')
    if (terms.some((term) => term.toLocaleLowerCase().includes(search.value))) return [node]
    const children = node.children.flatMap(visible)
    return children.length ? [{ ...node, children }] : []
  }
  return search.value ? tree.value.flatMap(visible) : tree.value
})
const expandedKeys = computed(() => {
  if (!search.value) return []
  function branchKeys(nodes: TreeNode[]): string[] {
    return nodes.flatMap((node) => node.children.length ? [node.id, ...branchKeys(node.children)] : [])
  }
  return branchKeys(visibleTree.value)
})

function restoreCheckbox(event: Event, checked: boolean): void {
  if (event.target instanceof HTMLInputElement) event.target.checked = checked
}

function changePage(pageCode: string, checked: boolean, event: Event): void {
  if (props.disabled) return
  restoreCheckbox(event, selectedPages.value.has(pageCode))
  const next = new Set(props.modelValue)
  if (checked) next.add(pageCode)
  else next.delete(pageCode)
  emit('update:modelValue', [...next].sort())
}

function changeAction(action: RoleActionDefinition, pageCode: string, checked: boolean, event: Event): void {
  if (props.disabled) return
  restoreCheckbox(event, selectedPages.value.has(pageCode) && selectedCapabilities.value.has(action.capability))
  emit('toggle-action', action, checked, pageCode)
}

function handleNodeKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') event.stopPropagation()
}

function actionRisk(action: RoleActionDefinition): 'privileged' | 'unknown' | 'normal' {
  const risk = action.risk?.trim().toLowerCase() ?? ''
  if (['high', 'critical', 'high_risk', 'p0', 'p1'].includes(risk)) return 'privileged'
  return ['low', 'medium', 'normal', 'p2', 'p3'].includes(risk) ? 'normal' : 'unknown'
}
</script>

<template>
  <section class="role-page-tree" data-testid="role-page-tree">
    <p class="inline-note" data-testid="page-action-separation-note">勾选页面会同时准备查看能力。勾选动作会同时准备所属页面和查看能力。目录显示下级授权状态。</p>
    <el-input v-model="query" clearable placeholder="搜索页面或动作" aria-label="搜索页面或动作" data-testid="page-tree-search" />
    <el-tree
      :data="visibleTree"
      :default-expanded-keys="expandedKeys"
      node-key="id"
      empty-text="没有匹配的可授权页面或动作。"
      class="role-page-tree__tree"
      data-testid="role-page-tree-control"
    >
      <template #default="{ data }">
        <span v-if="data.kind === 'directory'" class="role-page-tree__directory">
          <el-checkbox
            :model-value="directoryStates.get(data.id) === 'true'"
            :indeterminate="directoryStates.get(data.id) === 'mixed'"
            :aria-label="`${data.label} 授权状态`"
            :aria-checked="directoryStates.get(data.id)"
            :data-testid="`role-directory-${data.id.replace(/^directory:/, '').replace(/^group:/, '')}`"
            disabled
          />
          {{ data.label }} <span class="muted small">（仅目录）</span>
        </span>
        <div v-else-if="data.kind === 'page'" class="role-page-tree__body" @click.stop @keydown="handleNodeKeydown">
          <div class="role-page-tree__node">
            <el-checkbox
              :model-value="selectedPages.has(data.page.page_code)"
              :disabled="props.disabled"
              :data-testid="`role-page-toggle-${data.page.page_code}`"
              @change="(checked: boolean | string | number, event: Event) => changePage(data.page.page_code, Boolean(checked), event)"
            >
              {{ data.label }}
            </el-checkbox>
            <code>{{ data.page.page_code }}</code>
            <span class="muted small">{{ data.page.path }}</span>
            <el-tag v-if="data.page.detail_of" size="small" effect="plain">依赖 {{ pageNames.get(data.page.detail_of) ?? data.page.detail_of }}</el-tag>
            <el-tag v-if="data.page.shared_capability" size="small" type="info" effect="plain">共享查看能力</el-tag>
            <span v-if="data.page.required_capability && data.page.required_capability !== 'public'" class="muted small">查看能力 {{ data.page.required_capability }}</span>
          </div>
          <slot v-if="selectedPages.has(data.page.page_code)" name="grant" :node-id="data.id" :capability="data.page.required_capability" />
        </div>
        <div v-else class="role-page-tree__body" @click.stop @keydown="handleNodeKeydown">
          <div class="role-page-tree__node">
            <el-checkbox
              :model-value="selectedPages.has(data.pageCode) && selectedCapabilities.has(data.action.capability)"
              :disabled="props.disabled"
              :data-testid="`role-action-toggle-${data.pageCode}-${data.action.key}`"
              @change="(checked: boolean | string | number, event: Event) => changeAction(data.action, data.pageCode, Boolean(checked), event)"
            >
              {{ data.label }}
            </el-checkbox>
            <code class="muted small">{{ data.action.capability }}</code>
            <el-tag v-if="actionRisk(data.action) === 'privileged'" type="danger" size="small">高风险</el-tag>
            <el-tag v-else-if="actionRisk(data.action) === 'unknown'" type="warning" size="small">未知风险（需单项确认）</el-tag>
          </div>
          <slot v-if="selectedPages.has(data.pageCode) && selectedCapabilities.has(data.action.capability)" name="grant" :node-id="data.id" :capability="data.action.capability" />
        </div>
      </template>
    </el-tree>
  </section>
</template>

<style scoped>
.role-page-tree { display: grid; gap: 12px; min-width: 0; }
.role-page-tree__tree { min-width: 0; }
.role-page-tree__tree :deep(.el-tree-node__content) { height: auto; min-height: 36px; align-items: flex-start; }
.role-page-tree__tree :deep(.el-tree-node__expand-icon) { margin-top: 6px; flex: none; }
.role-page-tree__body { min-width: 0; width: 100%; white-space: normal; padding: 2px 8px 2px 0; }
.role-page-tree__node, .role-page-tree__directory { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.role-page-tree__node code { overflow-wrap: anywhere; }
.role-page-tree__directory { font-weight: 600; }
.inline-note { margin: 0; padding: 8px 12px; border-left: 3px solid var(--el-color-info); background: var(--el-color-info-light-9); }
</style>
