<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { getEmployeePickerRow, listEmployeePickerRows, pickerError, type EmployeePickerRow } from './lookups'

const props = withDefaults(
  defineProps<{
    modelValue: number | number[] | null
    asOf: string
    multiple?: boolean
    orgUnitId?: number | null
    status?: string | null
    purpose?: 'filter' | 'write' | 'historical'
    disabled?: boolean
    label?: string
  }>(),
  {
    multiple: false,
    orgUnitId: null,
    status: null,
    purpose: 'write',
    disabled: false,
    label: '员工',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: number | number[] | null]
}>()

const rows = ref<EmployeePickerRow[]>([])
const selectedRows = ref<EmployeePickerRow[]>([])
const hydratedRows = ref<EmployeePickerRow[]>([])
const hydrating = ref(false)
const loading = ref(false)
const loaded = ref(false)
const error = ref<'forbidden' | 'error' | null>(null)
const q = ref('')
let sequence = 0
let hydrationSequence = 0
let debounce: ReturnType<typeof setTimeout> | null = null

const selectedIds = computed<number[]>(() => {
  if (Array.isArray(props.modelValue)) return props.modelValue
  return props.modelValue === null ? [] : [props.modelValue]
})

function unknownRow(id: number): EmployeePickerRow {
  return {
    employmentId: id,
    employeeNo: '',
    displayName: `未知选项 #${id}`,
    departmentName: null,
    positionName: null,
    status: 'UNKNOWN',
    hireDate: null,
  }
}

const options = computed<EmployeePickerRow[]>(() => {
  if (error.value === 'forbidden') return selectedIds.value.map(unknownRow)
  const known = new Map(rows.value.map((row) => [row.employmentId, row]))
  for (const row of selectedRows.value) known.set(row.employmentId, row)
  for (const row of hydratedRows.value) {
    if (row.status !== 'UNKNOWN' || !known.has(row.employmentId)) known.set(row.employmentId, row)
  }
  for (const id of selectedIds.value) if (!known.has(id)) known.set(id, unknownRow(id))
  return Array.from(known.values())
})

const selectedLabels = computed(() =>
  selectedIds.value.map((id) => {
    const row = options.value.find((entry) => entry.employmentId === id)
    return row === undefined ? `未知选项 #${id}` : optionLabel(row)
  }),
)

function optionLabel(row: EmployeePickerRow): string {
  return row.employeeNo === '' ? row.displayName : `${row.displayName}（${row.employeeNo}）`
}

function statusLabel(status: string): string {
  return ({ ACTIVE: '在职', ARCHIVED: '已归档', PROBATION: '试用期', LEFT: '已离职' } as Record<string, string>)[status] ?? status
}

async function hydrateSelected(): Promise<void> {
  const requestId = ++hydrationSequence
  const known = new Set([...rows.value, ...selectedRows.value, ...hydratedRows.value].map((row) => row.employmentId))
  const ids = [...new Set(selectedIds.value)].filter((id) => !known.has(id))
  hydrating.value = ids.length > 0
  if (ids.length === 0) return
  const asOf = props.asOf
  try {
    const result = await Promise.all(ids.map(async (id) => {
      try {
        return await getEmployeePickerRow(id, asOf) ?? unknownRow(id)
      } catch {
        return unknownRow(id)
      }
    }))
    if (requestId !== hydrationSequence) return
    hydratedRows.value = [...hydratedRows.value, ...result]
  } finally {
    if (requestId === hydrationSequence) hydrating.value = false
  }
}

async function load(): Promise<void> {
  const requestId = ++sequence
  loading.value = true
  error.value = null
  try {
    const result = await listEmployeePickerRows({
      asOf: props.asOf,
      purpose: props.purpose,
      q: q.value,
      orgUnitId: props.orgUnitId,
      status: props.status,
      page: 1,
      pageSize: 50,
    })
    if (requestId !== sequence) return
    rows.value = result.items
    const known = new Map(selectedRows.value.map((row) => [row.employmentId, row]))
    for (const row of result.items) if (selectedIds.value.includes(row.employmentId)) known.set(row.employmentId, row)
    selectedRows.value = Array.from(known.values())
  } catch (caught) {
    if (requestId !== sequence) return
    error.value = pickerError(caught).kind
  } finally {
    if (requestId === sequence) loading.value = false
  }
}

function ensureLoaded(): void {
  if (loaded.value) return
  loaded.value = true
  void load()
}

function onVisibleChange(visible: boolean): void {
  if (visible) ensureLoaded()
}

function search(value: string): void {
  q.value = value
  if (debounce !== null) clearTimeout(debounce)
  debounce = setTimeout(() => {
    loaded.value = true
    void load()
  }, 300)
}

function emitValue(value: number | number[] | null): void {
  const ids = Array.isArray(value) ? value : value === null ? [] : [value]
  selectedRows.value = options.value.filter((row) => ids.includes(row.employmentId) && row.status !== 'UNKNOWN')
  if (props.multiple && typeof value === 'number') {
    emit('update:modelValue', [value])
    return
  }
  emit('update:modelValue', value)
}

watch(() => [props.asOf, props.orgUnitId, props.status, props.purpose] as const, () => {
  if (debounce !== null) clearTimeout(debounce)
  debounce = null
  sequence += 1
  loading.value = false
  rows.value = []
  selectedRows.value = []
  hydratedRows.value = []
  hydrationSequence += 1
  hydrating.value = false
  loaded.value = false
  error.value = null
})

watch(
  () => [props.asOf, props.orgUnitId, props.status, props.purpose, selectedIds.value] as const,
  () => {
    selectedRows.value = selectedRows.value.filter((row) => selectedIds.value.includes(row.employmentId))
    hydratedRows.value = hydratedRows.value.filter((row) => selectedIds.value.includes(row.employmentId))
    void hydrateSelected()
  },
  { deep: true },
)

onBeforeUnmount(() => {
  sequence += 1
  hydrationSequence += 1
  if (debounce !== null) clearTimeout(debounce)
})
</script>

<template>
  <section class="object-picker employee-picker" :aria-label="props.label">
    <el-select
      :model-value="props.modelValue ?? (props.multiple ? [] : null)"
      :multiple="props.multiple"
      :disabled="props.disabled"
      :loading="loading || hydrating"
      filterable
      remote
      clearable
      :remote-method="search"
      :reserve-keyword="false"
      placeholder="搜索并选择员工"
      class="object-picker__control"
      @visible-change="onVisibleChange"
      @update:model-value="emitValue"
    >
      <el-option
        v-for="row in options"
        :key="row.employmentId"
        :data-testid="`employee-option-${row.employmentId}`"
        :value="row.employmentId"
        :label="optionLabel(row)"
        :disabled="row.status === 'UNKNOWN'"
      >
        <span class="object-picker__title">{{ optionLabel(row) }}</span>
        <small v-if="row.status !== 'UNKNOWN'" class="object-picker__meta">
          {{ row.departmentName ?? '未分配部门' }} · {{ row.positionName ?? '未分配岗位' }} · {{ statusLabel(row.status) }}
        </small>
      </el-option>
    </el-select>

    <p v-if="error !== null" class="object-picker__state" role="alert">
      {{ error === 'forbidden' ? '没有读取员工目录的权限' : '无法加载员工，请重试' }}
      <el-button size="small" :disabled="loading" @click="load">重试</el-button>
    </p>
    <p v-else-if="loading" class="object-picker__state" role="status">正在加载员工</p>
    <p v-else-if="loaded && options.length === 0" class="object-picker__state">没有符合条件的员工</p>
    <p v-if="selectedLabels.length > 0" class="object-picker__selection">
      {{ props.multiple ? `已选 ${selectedLabels.length} 人：${selectedLabels.join('、')}` : selectedLabels[0] }}
    </p>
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

.object-picker__title {
  font-weight: 500;
}

.object-picker__meta,
.object-picker__state,
.object-picker__selection {
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}

.object-picker__state {
  margin: 0;
}
</style>
