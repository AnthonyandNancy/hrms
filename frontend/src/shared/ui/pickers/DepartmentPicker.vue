<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { listDepartmentPickerRows, pickerError, type DepartmentPickerRow } from './lookups'

type DepartmentNode = {
  id: number
  label: string
  code: string
  status: string
  disabled: boolean
  children: DepartmentNode[]
}

const props = withDefaults(
  defineProps<{
    modelValue: number | null
    asOf: string
    excludeSubtreeOf?: number | null
    disabled?: boolean
    label?: string
  }>(),
  { excludeSubtreeOf: null, disabled: false, label: '部门' },
)
const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>()

const rows = ref<DepartmentPickerRow[]>([])
const loading = ref(false)
const loaded = ref(false)
const error = ref<'forbidden' | 'error' | null>(null)

const excludedIds = computed(() => {
  const excluded = new Set<number>()
  if (props.excludeSubtreeOf === null) return excluded
  const children = new Map<number, DepartmentPickerRow[]>()
  for (const row of rows.value) {
    if (row.parentId === null) continue
    const list = children.get(row.parentId) ?? []
    list.push(row)
    children.set(row.parentId, list)
  }
  const visit = (id: number): void => {
    if (excluded.has(id)) return
    excluded.add(id)
    for (const child of children.get(id) ?? []) visit(child.id)
  }
  visit(props.excludeSubtreeOf)
  return excluded
})

const treeData = computed<DepartmentNode[]>(() => {
  const visible = rows.value.filter((row) => !excludedIds.value.has(row.id))
  const byId = new Map(visible.map((row) => [row.id, {
    id: row.id,
    label: row.fullPath || row.name,
    code: row.code,
    status: row.status,
    disabled: row.status !== 'ACTIVE',
    children: [] as DepartmentNode[],
  }]))
  const roots: DepartmentNode[] = []

  for (const row of visible) {
    const node = byId.get(row.id)
    if (node === undefined) continue
    const parent = row.parentId === null ? undefined : byId.get(row.parentId)
    if (parent === undefined) roots.push(node)
    else parent.children.push(node)
  }

  return roots
})

const selectableRows = computed(() => rows.value.filter((row) =>
  row.status === 'ACTIVE' && !excludedIds.value.has(row.id),
))

const historicalRow = computed(() => {
  if (props.modelValue === null) return null
  const row = rows.value.find((entry) => entry.id === props.modelValue)
  return row === undefined || row.status === 'ACTIVE' ? null : row
})

async function load(): Promise<void> {
  loading.value = true
  error.value = null
  try {
    rows.value = await listDepartmentPickerRows(props.asOf)
  } catch (caught) {
    error.value = pickerError(caught).kind
  } finally {
    loading.value = false
  }
}

function ensureLoaded(): void {
  if (loaded.value) return
  loaded.value = true
  void load()
}

/**
 * ElTreeSelect owns the keyword so a closed picker stays a single row. The
 * full path is matched through the raw row because the tree label is the path.
 */
function filterNode(value: string, data: DepartmentNode): boolean {
  const keyword = value.trim().toLowerCase()
  if (keyword === '') return true
  const row = rows.value.find((entry) => entry.id === data.id)
  return data.label.toLowerCase().includes(keyword)
    || data.code.toLowerCase().includes(keyword)
    || (row?.fullPath.toLowerCase().includes(keyword) ?? false)
}

function onVisibleChange(visible: boolean): void {
  if (visible) ensureLoaded()
}

watch(() => props.asOf, () => {
  loaded.value = false
  rows.value = []
  error.value = null
})

watch(() => props.excludeSubtreeOf, () => {
  if (props.modelValue !== null && excludedIds.value.has(props.modelValue)) emit('update:modelValue', null)
})
</script>

<template>
  <section class="object-picker department-picker" :aria-label="props.label" :aria-disabled="props.disabled ? 'true' : undefined">
    <el-tree-select
      :model-value="props.modelValue"
      :data="treeData"
      :props="{ value: 'id', label: 'label', children: 'children', disabled: 'disabled' }"
      :disabled="props.disabled"
      :loading="loading"
      check-strictly
      filterable
      :filter-node-method="filterNode"
      clearable
      default-expand-all
      node-key="id"
      placeholder="搜索并选择部门"
      class="object-picker__control"
      @visible-change="onVisibleChange"
      @update:model-value="(value: number | null) => emit('update:modelValue', value)"
    >
      <template #default="{ data }">
        <span class="object-picker__node" :data-testid="`department-option-${data.id}`" :aria-disabled="data.disabled ? 'true' : undefined">
          {{ data.label }}
          <small class="object-picker__meta">{{ data.code }} · {{ data.status === 'ACTIVE' ? '可用' : '历史' }}</small>
        </span>
      </template>
    </el-tree-select>
    <p v-if="historicalRow !== null" class="object-picker__state">当前项为历史部门，仅用于回显</p>
    <p v-if="error !== null" class="object-picker__state" role="alert">
      {{ error === 'forbidden' ? '没有读取组织结构的权限' : '无法加载部门' }}
      <el-button size="small" @click="load">重试</el-button>
    </p>
    <p v-else-if="loading" class="object-picker__state" role="status">正在加载部门</p>
    <p v-else-if="loaded && selectableRows.length === 0 && historicalRow === null" class="object-picker__state">没有可选部门</p>
  </section>
</template>

<style scoped>
.object-picker {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-2);
  min-width: 0;
  width: 100%;
}

.object-picker__control {
  width: 100%;
}

.object-picker__node {
  display: inline-flex;
  gap: var(--v25-space-2);
  align-items: baseline;
}

.object-picker__meta,
.object-picker__state {
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}

.object-picker__state {
  margin: 0;
}
</style>
