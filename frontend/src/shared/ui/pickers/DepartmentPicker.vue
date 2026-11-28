<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { listDepartmentPickerRows, pickerError, type DepartmentPickerRow } from './lookups'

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
const error = ref<'forbidden' | 'error' | null>(null)
const q = ref('')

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

const visibleRows = computed(() =>
  rows.value.filter((row) => row.status === 'ACTIVE'
    && !excludedIds.value.has(row.id)
    && (q.value.trim() === '' || row.name.includes(q.value.trim()) || row.code.includes(q.value.trim()))),
)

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

watch(() => props.asOf, () => { void load() })
onMounted(() => { void load() })
</script>

<template>
  <section class="object-picker department-picker" :aria-label="props.label" :aria-disabled="props.disabled ? 'true' : undefined">
    <el-input v-model="q" aria-label="搜索部门" clearable placeholder="搜索部门名称或代码" :disabled="props.disabled" />
    <p v-if="error !== null" class="object-picker__state" role="alert">
      {{ error === 'forbidden' ? '没有读取组织结构的权限' : '无法加载部门' }}
      <el-button size="small" @click="load">重试</el-button>
    </p>
    <p v-else-if="loading" class="object-picker__state" role="status">正在加载部门</p>
    <p v-else-if="visibleRows.length === 0" class="object-picker__state">没有可选部门</p>
    <ul v-else class="object-picker__list" role="listbox">
      <li
        v-for="row in visibleRows"
        :key="row.id"
        :data-testid="`department-option-${row.id}`"
        role="option"
        :aria-selected="props.modelValue === row.id"
        class="object-picker__option"
        @click="!props.disabled && emit('update:modelValue', row.id)"
      >
        <strong>{{ row.fullPath }}</strong>
        <span class="object-picker__meta">{{ row.code }} · {{ row.status }}</span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.object-picker {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-3);
}

.object-picker__list {
  max-height: 280px;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.object-picker__option {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-1);
  padding: var(--v25-space-2) var(--v25-space-3);
  cursor: pointer;
  border-bottom: 1px solid var(--v25-border);
}

.object-picker__option[aria-selected='true'] {
  background: var(--v25-primary-soft);
}

.object-picker__meta,
.object-picker__state {
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}
</style>
