<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { listEmployeePickerRows, pickerError, type EmployeePickerRow } from './lookups'

const props = withDefaults(
  defineProps<{
    modelValue: number | number[] | null
    asOf: string
    multiple?: boolean
    orgUnitId?: number | null
    status?: string | null
    disabled?: boolean
    label?: string
  }>(),
  {
    multiple: false,
    orgUnitId: null,
    status: null,
    disabled: false,
    label: '员工',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: number | number[] | null]
}>()

const rows = ref<EmployeePickerRow[]>([])
const selectedRows = ref<EmployeePickerRow[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref<20 | 50>(20)
const q = ref('')
const loading = ref(false)
const error = ref<'forbidden' | 'error' | null>(null)
let sequence = 0
let debounce: ReturnType<typeof setTimeout> | null = null

const selectedIds = computed<number[]>(() => {
  if (Array.isArray(props.modelValue)) return props.modelValue
  return props.modelValue === null ? [] : [props.modelValue]
})
const selectedLabels = computed(() =>
  selectedRows.value
    .filter((row) => selectedIds.value.includes(row.employmentId))
    .map((row) => `${row.displayName}（${row.employeeNo}）`),
)

const selectedSet = computed(() => new Set(selectedIds.value))

function toggled(row: EmployeePickerRow): boolean {
  return selectedSet.value.has(row.employmentId)
}

function emitSelection(row: EmployeePickerRow, checked: boolean): void {
  if (!props.multiple) {
    emit('update:modelValue', row.employmentId)
    selectedRows.value = [row]
    return
  }
  const next = new Set(selectedIds.value)
  if (checked) next.add(row.employmentId)
  else next.delete(row.employmentId)
  if (checked && !selectedRows.value.some((item) => item.employmentId === row.employmentId)) {
    selectedRows.value = [...selectedRows.value, row]
  }
  emit('update:modelValue', Array.from(next))
}

async function load(): Promise<void> {
  const requestId = ++sequence
  loading.value = true
  error.value = null
  try {
    const result = await listEmployeePickerRows({
      asOf: props.asOf,
      q: q.value,
      orgUnitId: props.orgUnitId,
      status: props.status,
      page: page.value,
      pageSize: pageSize.value,
    })
    if (requestId !== sequence) return
    rows.value = result.items
    total.value = result.total
    const known = new Map(selectedRows.value.map((row) => [row.employmentId, row]))
    for (const row of result.items) if (selectedSet.value.has(row.employmentId)) known.set(row.employmentId, row)
    selectedRows.value = Array.from(known.values())
  } catch (caught) {
    if (requestId !== sequence) return
    const parsed = pickerError(caught)
    error.value = parsed.kind
    ElMessage.error(parsed.message)
  } finally {
    if (requestId === sequence) loading.value = false
  }
}

function scheduleSearch(): void {
  if (debounce !== null) clearTimeout(debounce)
  debounce = setTimeout(() => {
    page.value = 1
    void load()
  }, 300)
}

function nextPage(value: number): void {
  page.value = value
  void load()
}

function sizeChange(value: number): void {
  pageSize.value = value === 50 ? 50 : 20
  page.value = 1
  void load()
}

watch(() => [props.asOf, props.orgUnitId, props.status] as const, () => {
  page.value = 1
  void load()
}, { immediate: true })

onBeforeUnmount(() => {
  sequence += 1
  if (debounce !== null) clearTimeout(debounce)
})
</script>

<template>
  <section class="object-picker employee-picker" :aria-label="props.label">
    <el-input
      v-model="q"
      aria-label="搜索员工"
      placeholder="搜索姓名或员工编号"
      clearable
      :disabled="props.disabled"
      @input="scheduleSearch"
    />

    <p v-if="error !== null" class="object-picker__state" role="alert">
      {{ error === 'forbidden' ? '没有读取员工目录的权限' : '无法加载员工，请重试' }}
      <el-button size="small" :disabled="loading" @click="load">重试</el-button>
    </p>
    <p v-else-if="loading" class="object-picker__state" role="status">正在加载员工</p>
    <p v-else-if="rows.length === 0" class="object-picker__state">没有符合条件的员工</p>

    <ul v-else class="object-picker__list" role="listbox" :aria-multiselectable="props.multiple">
      <li
        v-for="row in rows"
        :key="row.employmentId"
        :data-testid="`employee-option-${row.employmentId}`"
        role="option"
        :aria-selected="toggled(row)"
        class="object-picker__option"
        @click="!props.disabled && emitSelection(row, !toggled(row))"
      >
        <el-checkbox
          :model-value="toggled(row)"
          :disabled="props.disabled"
          :aria-label="`选择${row.displayName}`"
          @click.stop
          @change="(checked: boolean) => emitSelection(row, checked)"
        >
          <span class="object-picker__title">{{ row.displayName }}（{{ row.employeeNo }}）</span>
        </el-checkbox>
        <span class="object-picker__meta">
          {{ row.departmentName ?? '未分配部门' }} · {{ row.positionName ?? '未分配岗位' }} · {{ row.status }}
        </span>
      </li>
    </ul>

    <p v-if="selectedLabels.length > 0" class="object-picker__selection">
      {{ props.multiple ? `已选 ${selectedLabels.length} 人：${selectedLabels.join('、')}` : selectedLabels[0] }}
    </p>

    <el-pagination
      v-if="total > pageSize"
      :current-page="page"
      :page-size="pageSize"
      :total="total"
      :page-sizes="[20, 50]"
      layout="prev, pager, next, sizes"
      @current-change="nextPage"
      @size-change="sizeChange"
    />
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
  border-bottom: 1px solid var(--v25-border);
}

.object-picker__option:last-child {
  border-bottom: 0;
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
</style>
