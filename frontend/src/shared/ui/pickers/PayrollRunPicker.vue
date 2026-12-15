<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { getPayrollRunPickerRow, listPayrollRunPickerRows, pickerError, type PayrollRunPickerRow } from './lookups'

const props = withDefaults(
  defineProps<{
    modelValue: number | null
    disabled?: boolean
    label?: string
  }>(),
  {
    disabled: false,
    label: '工资批次',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: number | null]
}>()

const rows = ref<PayrollRunPickerRow[]>([])
const loading = ref(false)
const loadingMore = ref(false)
const loaded = ref(false)
const error = ref<'forbidden' | 'error' | null>(null)
const page = ref(1)
const total = ref(0)
const hydratedRows = ref<PayrollRunPickerRow[]>([])
const hydrating = ref(false)
let sequence = 0
let hydrationSequence = 0

const canLoadMore = computed(() =>
  loaded.value
  && !loading.value
  && !loadingMore.value
  && rows.value.length < total.value,
)

function unknownRow(id: number): PayrollRunPickerRow {
  return {
    id,
    period: `未知选项 #${id}`,
    runType: '',
    status: 'UNKNOWN',
    payDate: '',
    employeeCount: 0,
  }
}

const options = computed<PayrollRunPickerRow[]>(() => {
  const known = new Map(rows.value.map((row) => [row.id, row]))
  for (const row of hydratedRows.value) known.set(row.id, row)
  if (props.modelValue !== null && !known.has(props.modelValue)) {
    known.set(props.modelValue, unknownRow(props.modelValue))
  }
  return Array.from(known.values())
})

const selectedLabel = computed(() => {
  if (props.modelValue === null) return ''
  const row = options.value.find((entry) => entry.id === props.modelValue)
  return row === undefined ? `未知选项 #${props.modelValue}` : optionLabel(row)
})

function optionLabel(row: PayrollRunPickerRow): string {
  return row.status === 'UNKNOWN'
    ? row.period
    : `${row.period} · ${statusLabel(row.status)} · #${row.id}`
}

function statusLabel(status: string): string {
  return ({
    DRAFT: '草稿',
    INPUT_LOCKED: '已锁输入',
    CALCULATED: '已计算',
    CALCULATED_WITH_BLOCKERS: '计算有阻塞',
    REVIEWED: '已复核',
    APPROVED: '已审批',
    PUBLISHED: '已发布',
    PAID: '已发放',
    CLOSED: '已关闭',
    CANCELLED: '已取消',
  } as Record<string, string>)[status] ?? status
}

async function load(targetPage: number, append: boolean): Promise<void> {
  const requestId = ++sequence
  if (append) loadingMore.value = true
  else loading.value = true
  error.value = null
  try {
    const result = await listPayrollRunPickerRows({ page: targetPage, pageSize: 50 })
    if (requestId !== sequence) return
    if (append) {
      const merged = new Map(rows.value.map((row) => [row.id, row]))
      for (const row of result.items) merged.set(row.id, row)
      rows.value = Array.from(merged.values())
    } else {
      rows.value = result.items
    }
    page.value = result.page
    total.value = result.total
  } catch (caught) {
    if (requestId !== sequence) return
    error.value = pickerError(caught).kind
    if (!append) rows.value = []
  } finally {
    if (requestId === sequence) {
      loading.value = false
      loadingMore.value = false
      loaded.value = true
    }
  }
}

async function hydrateSelected(): Promise<void> {
  const requestId = ++hydrationSequence
  const id = props.modelValue
  if (id === null) {
    hydrating.value = false
    return
  }

  if (rows.value.some((row) => row.id === id) || hydratedRows.value.some((row) => row.id === id)) {
    hydrating.value = false
    return
  }

  hydrating.value = true
  try {
    const row = await getPayrollRunPickerRow(id)
    if (requestId !== hydrationSequence) return
    hydratedRows.value = row === null ? [unknownRow(id)] : [row]
  } catch (caught) {
    if (requestId !== hydrationSequence) return
    hydratedRows.value = [unknownRow(id)]
    error.value = pickerError(caught).kind
  } finally {
    if (requestId === hydrationSequence) hydrating.value = false
  }
}

function ensureLoaded(): void {
  if (loaded.value) return
  loaded.value = true
  void load(1, false)
}

function loadMore(): void {
  if (!canLoadMore.value) return
  void load(page.value + 1, true)
}

function retry(): void {
  if (rows.value.length === 0) void load(1, false)
  else if (canLoadMore.value) loadMore()
}

function onVisibleChange(visible: boolean): void {
  if (visible) ensureLoaded()
}

function emitValue(value: number | null | undefined): void {
  if (typeof value === 'number' && options.value.some((row) => row.id === value && row.status === 'UNKNOWN')) return
  emit(
    'update:modelValue',
    typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null,
  )
}

onBeforeUnmount(() => {
  sequence += 1
  hydrationSequence += 1
})

watch(() => props.modelValue, () => {
  hydrationSequence += 1
  hydratedRows.value = []
  error.value = null
  void hydrateSelected()
}, { immediate: true })
</script>

<template>
  <section class="object-picker payroll-run-picker" :aria-label="props.label">
    <el-select
      :model-value="props.modelValue"
      :disabled="props.disabled"
      :loading="loading || hydrating"
      filterable
      clearable
      :reserve-keyword="false"
      placeholder="搜索并选择工资批次"
      class="object-picker__control"
      @visible-change="onVisibleChange"
      @update:model-value="emitValue"
    >
      <el-option
        v-for="row in options"
        :key="row.id"
        :data-testid="`payroll-run-option-${row.id}`"
        :value="row.id"
        :label="optionLabel(row)"
        :disabled="row.status === 'UNKNOWN'"
      >
        <span class="object-picker__title">{{ optionLabel(row) }}</span>
        <small v-if="row.status !== 'UNKNOWN'" class="object-picker__meta">
          {{ row.runType || '批次' }} · 发薪日 {{ row.payDate || '—' }} · {{ row.employeeCount }} 人
        </small>
      </el-option>
    </el-select>

    <p v-if="error !== null" class="object-picker__state" role="alert">
      {{ error === 'forbidden' ? '没有读取工资批次的权限' : '无法加载工资批次' }}
      <el-button v-if="error === 'error'" size="small" :disabled="loading" @click="retry">重试</el-button>
    </p>
    <p v-else-if="loading || hydrating" class="object-picker__state" role="status">正在加载工资批次</p>
    <p v-else-if="loaded && options.length === 0" class="object-picker__state">没有符合条件的工资批次</p>
    <el-button
      v-if="canLoadMore"
      class="object-picker__more"
      size="small"
      :loading="loadingMore"
      @click="loadMore"
    >
      加载更多（{{ rows.length }} / {{ total }}）
    </el-button>
    <p v-if="selectedLabel !== ''" class="object-picker__selection">{{ selectedLabel }}</p>
  </section>
</template>

<style scoped>
.object-picker {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-2);
  min-width: 0;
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

.object-picker__more {
  align-self: flex-start;
}
</style>
