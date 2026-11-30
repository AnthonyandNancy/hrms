<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { listCasePickerRows, pickerError, type CasePickerRow } from './lookups'

const props = withDefaults(
  defineProps<{
    modelValue: number | null
    disabled?: boolean
    label?: string
  }>(),
  {
    disabled: false,
    label: '审批案例',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: number | null]
}>()

const rows = ref<CasePickerRow[]>([])
const loading = ref(false)
const loadingMore = ref(false)
const loaded = ref(false)
const error = ref<'forbidden' | 'error' | null>(null)
const page = ref(1)
const total = ref(0)
let sequence = 0

const canLoadMore = computed(() =>
  loaded.value
  && !loading.value
  && !loadingMore.value
  && rows.value.length < total.value,
)

function unknownRow(id: number): CasePickerRow {
  return {
    id,
    caseNo: '',
    title: `未知选项 #${id}`,
    type: '',
    applicationStatus: 'UNKNOWN',
    effectStatus: null,
    isAwaitingMe: false,
  }
}

const options = computed<CasePickerRow[]>(() => {
  const known = new Map(rows.value.map((row) => [row.id, row]))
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

function optionLabel(row: CasePickerRow): string {
  return row.caseNo === '' ? row.title : `${row.caseNo} · ${row.title}`
}

function statusLabel(status: string): string {
  return ({
    DRAFT: '草稿',
    SUBMITTED: '已提交',
    IN_REVIEW: '审批中',
    IN_APPROVAL: '审批中',
    APPROVED: '已通过',
    REJECTED: '已驳回',
    WITHDRAWN: '已撤回',
    CANCELLED: '已取消',
  } as Record<string, string>)[status] ?? status
}

async function load(targetPage: number, append: boolean): Promise<void> {
  const requestId = ++sequence
  if (append) loadingMore.value = true
  else loading.value = true
  error.value = null
  try {
    const result = await listCasePickerRows({ page: targetPage, pageSize: 50 })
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
  emit(
    'update:modelValue',
    typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null,
  )
}

onBeforeUnmount(() => {
  sequence += 1
})
</script>

<template>
  <section class="object-picker case-picker" :aria-label="props.label">
    <el-select
      :model-value="props.modelValue"
      :disabled="props.disabled"
      :loading="loading"
      filterable
      clearable
      :reserve-keyword="false"
      placeholder="搜索并选择审批案例"
      class="object-picker__control"
      @visible-change="onVisibleChange"
      @update:model-value="emitValue"
    >
      <el-option
        v-for="row in options"
        :key="row.id"
        :data-testid="`case-option-${row.id}`"
        :value="row.id"
        :label="optionLabel(row)"
        :disabled="row.applicationStatus === 'UNKNOWN'"
      >
        <span class="object-picker__title">{{ optionLabel(row) }}</span>
        <small v-if="row.applicationStatus !== 'UNKNOWN'" class="object-picker__meta">
          {{ row.type || '未分类' }} · {{ statusLabel(row.applicationStatus) }}
        </small>
      </el-option>
    </el-select>

    <p v-if="error !== null" class="object-picker__state" role="alert">
      {{ error === 'forbidden' ? '没有读取审批案例的权限' : '无法加载审批案例' }}
      <el-button v-if="error === 'error'" size="small" :disabled="loading" @click="retry">重试</el-button>
    </p>
    <p v-else-if="loading" class="object-picker__state" role="status">正在加载审批案例</p>
    <p v-else-if="loaded && options.length === 0" class="object-picker__state">没有符合条件的审批案例</p>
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
