<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { listPositionPickerRows, pickerError, type PositionPickerRow } from './lookups'

const props = withDefaults(
  defineProps<{
    modelValue: number | null
    departmentId?: number | null
    asOf: string
    disabled?: boolean
    label?: string
  }>(),
  { departmentId: null, disabled: false, label: '岗位' },
)
const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>()

const rows = ref<PositionPickerRow[]>([])
const selectedRow = ref<PositionPickerRow | null>(null)
const loading = ref(false)
const loaded = ref(false)
const error = ref<'forbidden' | 'error' | null>(null)
const q = ref('')
let sequence = 0
let debounce: ReturnType<typeof setTimeout> | null = null

const options = computed<PositionPickerRow[]>(() => {
  const known = new Map(rows.value.map((row) => [row.id, row]))
  if (selectedRow.value !== null) known.set(selectedRow.value.id, selectedRow.value)
  if (props.modelValue !== null && !known.has(props.modelValue)) {
    known.set(props.modelValue, {
      id: props.modelValue,
      orgUnitId: props.departmentId,
      code: '',
      title: `未知选项 #${props.modelValue}`,
      grade: null,
      status: 'UNKNOWN',
    })
  }
  return Array.from(known.values())
})

async function load(): Promise<void> {
  const requestId = ++sequence
  const requested = props.departmentId
  loading.value = true
  error.value = null
  try {
    const result = await listPositionPickerRows({
      asOf: props.asOf,
      departmentId: requested,
      q: q.value,
      page: 1,
      pageSize: 50,
    })
    if (requestId !== sequence || requested !== props.departmentId) return
    rows.value = result.items
    selectedRow.value = result.items.find((row) => row.id === props.modelValue) ?? selectedRow.value
  } catch (caught) {
    if (requestId !== sequence || requested !== props.departmentId) return
    error.value = pickerError(caught).kind
  } finally {
    if (requestId === sequence && requested === props.departmentId) loading.value = false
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

watch(() => [props.asOf, props.departmentId] as const, () => {
  sequence += 1
  rows.value = []
  selectedRow.value = null
  loaded.value = false
  error.value = null
  if (props.modelValue !== null) emit('update:modelValue', null)
  if (props.departmentId !== null) ensureLoaded()
})

onBeforeUnmount(() => {
  sequence += 1
  if (debounce !== null) clearTimeout(debounce)
})
</script>

<template>
  <section class="object-picker position-picker" :aria-label="props.label">
    <el-select
      :model-value="props.modelValue"
      :disabled="props.disabled || props.departmentId === null"
      :loading="loading"
      filterable
      remote
      clearable
      :remote-method="search"
      :reserve-keyword="false"
      :placeholder="props.departmentId === null ? '请先选择部门' : '搜索并选择岗位'"
      class="object-picker__control"
      @visible-change="onVisibleChange"
      @update:model-value="(value: number | null) => emit('update:modelValue', value)"
    >
      <el-option
        v-for="row in options"
        :key="row.id"
        :data-testid="`position-option-${row.id}`"
        :value="row.id"
        :label="row.title"
        :disabled="row.status === 'UNKNOWN'"
      >
        <span class="object-picker__title">{{ row.title }}（{{ row.code }}）</span>
        <small v-if="row.status !== 'UNKNOWN'" class="object-picker__meta">{{ row.grade ?? '无职级' }} · {{ row.status }}</small>
      </el-option>
    </el-select>
    <p v-if="error !== null" class="object-picker__state" role="alert">
      {{ error === 'forbidden' ? '没有读取岗位目录的权限' : '无法加载岗位' }}
      <el-button size="small" @click="load">重试</el-button>
    </p>
    <p v-else-if="loading" class="object-picker__state" role="status">正在加载岗位</p>
    <p v-else-if="loaded && props.departmentId !== null && options.length === 0" class="object-picker__state">当前部门没有可选岗位</p>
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
.object-picker__state {
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}

.object-picker__state {
  margin: 0;
}
</style>
