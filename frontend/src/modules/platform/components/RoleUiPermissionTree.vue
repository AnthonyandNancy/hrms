<script setup lang="ts">
import { computed, ref } from 'vue'
import { UI_BUSINESS_PERMISSIONS } from '@/authorization/uiBusinessPermissionCatalog'

export type RoleUiSelection = { permission_key: string; operations: string[] }
export type RoleUiDirectory = { code: string; label: string }
const props = defineProps<{
  directories?: RoleUiDirectory[]
  modelValue: RoleUiSelection[]
  pageCodes: string[]
  pageLabels?: Record<string, string>
  pageGroups?: Record<string, string>
  disabled?: boolean
}>()
const emit = defineEmits<{
  'update:modelValue': [value: RoleUiSelection[]]
  'update:pageCodes': [value: string[]]
}>()
const query = ref('')
const selected = computed(() => new Map(props.modelValue.map((entry) => [entry.permission_key, new Set(entry.operations)])))
const has = (permissionKey: string, operation: string): boolean => selected.value.get(permissionKey)?.has(operation) ?? false
const operationLabel = (permissionKey: string, operation: string): string => UI_BUSINESS_PERMISSIONS.find((entry) => entry.key === permissionKey)?.operations.find((entry) => entry.key === operation)?.label ?? operation
const pageLabel = (pageCode: string): string => props.pageLabels?.[pageCode] ?? UI_BUSINESS_PERMISSIONS.find((entry) => entry.pageCode === pageCode)?.label ?? pageCode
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
function pageSelected(pageCode: string): boolean {
  return props.pageCodes.includes(pageCode)
}
function pageOperationCount(pageCode: string): number {
  return UI_BUSINESS_PERMISSIONS
    .filter((entry) => entry.pageCode === pageCode)
    .reduce((sum, entry) => sum + (selected.value.get(entry.key)?.size ?? 0), 0)
}
function pageOperationTotal(pageCode: string): number {
  return UI_BUSINESS_PERMISSIONS
    .filter((entry) => entry.pageCode === pageCode)
    .reduce((sum, entry) => sum + entry.operations.length, 0)
}
function togglePage(pageCode: string, checked: boolean): void {
  if (props.disabled) return
  emit('update:pageCodes', checked
    ? [...new Set([...props.pageCodes, pageCode])].sort()
    : props.pageCodes.filter((code) => code !== pageCode))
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
</script>

<template>
  <section class="role-ui-tree" data-testid="role-ui-permission-tree">
    <p class="role-ui-tree__note">勾选页面只授予页面入口，不授予页面内操作；勾选操作会自动带入其所属页面，但不会勾选同页其他操作。</p>
    <el-input v-model="query" clearable placeholder="搜索业务页面或操作" data-testid="role-ui-tree-search" />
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
  </section>
</template>

<style scoped>
.role-ui-tree { display: grid; gap: 12px; min-width: 0; }
.role-ui-tree__note { margin: 0; padding: 8px 12px; border-left: 3px solid var(--el-color-info); background: var(--el-color-info-light-9); }
.role-ui-tree__page { display: grid; gap: 8px; padding: 10px; border: 1px solid var(--v25-border); border-radius: var(--v25-radius-card); }
.role-ui-tree__directory-group { display: grid; gap: 8px; min-width: 0; }
.role-ui-tree__directory { margin: 0; padding: 4px 8px; color: var(--el-text-color-secondary); font-size: var(--el-font-size-base); }
.role-ui-tree__page-head, .role-ui-tree__permission-head, .role-ui-tree__operations { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.role-ui-tree__permission { display: grid; gap: 6px; padding: 8px 10px; background: var(--v25-layout); border-radius: var(--v25-radius-card); }
.role-ui-tree__permission p { margin: 0; }
.role-ui-tree__directories { display: none; }
</style>
