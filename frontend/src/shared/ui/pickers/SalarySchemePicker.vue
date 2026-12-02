<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { listSalarySchemePickerRows, pickerError, type SalarySchemePickerRow } from './lookups'

const props = withDefaults(
  defineProps<{
    modelValue: number | null
    asOf: string
    disabled?: boolean
    label?: string
  }>(),
  { disabled: false, label: '薪酬方案' },
)
const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>()

const rows = ref<SalarySchemePickerRow[]>([])
const selectedRow = ref<SalarySchemePickerRow | null>(null)
const loading = ref(false)
const loaded = ref(false)
const error = ref<'forbidden' | 'error' | null>(null)
let sequence = 0

const availableRows = computed(() =>
  rows.value.filter((row) =>
    row.status === 'ACTIVE'
    && (row.effectiveFrom === '' || row.effectiveFrom <= props.asOf)
    && (row.effectiveTo === null || row.effectiveTo >= props.asOf),
  ),
)

const options = computed<SalarySchemePickerRow[]>(() => {
  const known = new Map(availableRows.value.map((row) => [row.id, row]))
  if (selectedRow.value !== null) known.set(selectedRow.value.id, selectedRow.value)
  if (props.modelValue !== null && !known.has(props.modelValue)) {
    known.set(props.modelValue, {
      id: props.modelValue,
      code: '',
      name: `未知选项 #${props.modelValue}`,
      version: 0,
      status: 'UNKNOWN',
      effectiveFrom: '',
      effectiveTo: null,
    })
  }
  return Array.from(known.values())
})

async function load(): Promise<void> {
  const requestId = ++sequence
  loading.value = true
  error.value = null
  try {
    const result = await listSalarySchemePickerRows(props.asOf)
    if (requestId !== sequence) return
    rows.value = result
    selectedRow.value = result.find((row) => row.id === props.modelValue) ?? selectedRow.value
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

watch(() => props.asOf, () => {
  sequence += 1
  rows.value = []
  selectedRow.value = null
  loaded.value = false
  error.value = null
})

onBeforeUnmount(() => {
  sequence += 1
})
</script>

<template>
  <section class="object-picker scheme-picker" :aria-label="props.label">
    <el-select
      :model-value="props.modelValue"
      :disabled="props.disabled"
      :loading="loading"
      filterable
      clearable
      placeholder="选择薪酬方案"
      class="object-picker__control"
      @visible-change="onVisibleChange"
      @update:model-value="(value: number | null) => emit('update:modelValue', value)"
    >
      <el-option
        v-for="row in options"
        :key="row.id"
        :data-testid="`scheme-option-${row.id}`"
        :value="row.id"
        :label="`${row.code} · ${row.name}`"
        :disabled="row.status === 'UNKNOWN'"
      >
        <span class="object-picker__title">{{ row.code }} · {{ row.name }}</span>
        <small v-if="row.status !== 'UNKNOWN'" class="object-picker__meta">
          版本 {{ row.version }} · {{ row.effectiveFrom }} 至 {{ row.effectiveTo ?? '长期' }}
        </small>
      </el-option>
    </el-select>
    <p v-if="error !== null" class="object-picker__state" role="alert">
      {{ error === 'forbidden' ? '没有读取薪酬方案的权限' : '无法加载薪酬方案' }}
      <el-button size="small" @click="load">重试</el-button>
    </p>
    <p v-else-if="loading" class="object-picker__state" role="status">正在加载薪酬方案</p>
    <p v-else-if="loaded && options.length === 0" class="object-picker__state">没有可用薪酬方案</p>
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
