<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { listContractPickerRows, pickerError, type ContractPickerRow } from './lookups'

const props = withDefaults(
  defineProps<{
    modelValue: number | null
    employmentId: number | null
    asOf: string
    disabled?: boolean
    label?: string
  }>(),
  { disabled: false, label: '合同' },
)
const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>()

const rows = ref<ContractPickerRow[]>([])
const selectedRow = ref<ContractPickerRow | null>(null)
const loading = ref(false)
const loaded = ref(false)
const error = ref<'forbidden' | 'error' | null>(null)
let sequence = 0

const options = computed<ContractPickerRow[]>(() => {
  const known = new Map(rows.value.map((row) => [row.id, row]))
  if (selectedRow.value !== null) known.set(selectedRow.value.id, selectedRow.value)
  if (props.modelValue !== null && !known.has(props.modelValue)) {
    known.set(props.modelValue, {
      id: props.modelValue,
      employmentId: props.employmentId ?? 0,
      contractNo: `未知选项 #${props.modelValue}`,
      type: '',
      version: 0,
      status: 'UNKNOWN',
      effectiveFrom: '',
      effectiveTo: null,
    })
  }
  return Array.from(known.values())
})

function optionLabel(row: ContractPickerRow): string {
  if (row.status === 'UNKNOWN') return row.contractNo
  return `${row.contractNo} · V${row.version}`
}

async function load(): Promise<void> {
  if (props.employmentId === null) {
    rows.value = []
    loading.value = false
    return
  }
  const requestId = ++sequence
  const requested = props.employmentId
  loading.value = true
  error.value = null
  try {
    const result = await listContractPickerRows({ employmentId: requested, asOf: props.asOf })
    if (requestId !== sequence || requested !== props.employmentId) return
    rows.value = result
    selectedRow.value = result.find((row) => row.id === props.modelValue) ?? selectedRow.value
  } catch (caught) {
    if (requestId !== sequence || requested !== props.employmentId) return
    error.value = pickerError(caught).kind
  } finally {
    if (requestId === sequence && requested === props.employmentId) loading.value = false
  }
}

function ensureLoaded(): void {
  if (loaded.value || props.employmentId === null) return
  loaded.value = true
  void load()
}

function onVisibleChange(visible: boolean): void {
  if (visible) ensureLoaded()
}

watch(() => props.employmentId, () => {
  sequence += 1
  rows.value = []
  selectedRow.value = null
  loaded.value = false
  error.value = null
  if (props.modelValue !== null) emit('update:modelValue', null)
})

watch(() => props.asOf, () => {
  if (!loaded.value) return
  rows.value = []
  void load()
})

onBeforeUnmount(() => {
  sequence += 1
})
</script>

<template>
  <section class="object-picker contract-picker" :aria-label="props.label">
    <el-select
      :model-value="props.modelValue"
      :disabled="props.disabled || props.employmentId === null"
      :loading="loading"
      filterable
      clearable
      :placeholder="props.employmentId === null ? '请先选择员工' : '选择劳动合同版本'"
      class="object-picker__control"
      @visible-change="onVisibleChange"
      @update:model-value="(value: number | null) => emit('update:modelValue', value)"
    >
      <el-option
        v-for="row in options"
        :key="row.id"
        :data-testid="`contract-option-${row.id}`"
        :value="row.id"
        :label="optionLabel(row)"
        :disabled="row.status === 'UNKNOWN'"
      >
        <span class="object-picker__title">{{ optionLabel(row) }}</span>
        <small v-if="row.status !== 'UNKNOWN'" class="object-picker__meta">
          {{ row.type }} · {{ row.effectiveFrom }} 至 {{ row.effectiveTo ?? '长期' }}
        </small>
      </el-option>
    </el-select>
    <p v-if="error !== null" class="object-picker__state" role="alert">
      {{ error === 'forbidden' ? '没有读取劳动合同的权限' : '无法加载劳动合同' }}
      <el-button size="small" @click="load">重试</el-button>
    </p>
    <p v-else-if="loading" class="object-picker__state" role="status">正在加载劳动合同</p>
    <p v-else-if="loaded && props.employmentId !== null && options.length === 0" class="object-picker__state">
      该员工没有可选劳动合同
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
.object-picker__state {
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}

.object-picker__state {
  margin: 0;
}
</style>
