<script setup lang="ts">
import { ref, watch } from 'vue'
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
const loading = ref(false)
const error = ref<'forbidden' | 'error' | null>(null)

async function load(): Promise<void> {
  if (props.employmentId === null) {
    rows.value = []
    return
  }
  const requested = props.employmentId
  loading.value = true
  error.value = null
  try {
    const result = await listContractPickerRows({ employmentId: requested, asOf: props.asOf })
    if (requested === props.employmentId) rows.value = result
  } catch (caught) {
    if (requested === props.employmentId) error.value = pickerError(caught).kind
  } finally {
    if (requested === props.employmentId) loading.value = false
  }
}

watch(() => props.employmentId, () => {
  if (props.modelValue !== null) emit('update:modelValue', null)
  void load()
}, { immediate: true })
</script>

<template>
  <section class="object-picker contract-picker" :aria-label="props.label">
    <p v-if="props.employmentId === null" class="object-picker__state">请先选择员工</p>
    <p v-else-if="error !== null" class="object-picker__state" role="alert">
      {{ error === 'forbidden' ? '没有读取劳动合同的权限' : '无法加载劳动合同' }}
      <el-button size="small" @click="load">重试</el-button>
    </p>
    <p v-else-if="loading" class="object-picker__state" role="status">正在加载劳动合同</p>
    <p v-else-if="rows.length === 0" class="object-picker__state">该员工没有可选劳动合同</p>
    <ul v-else class="object-picker__list" role="listbox">
      <li
        v-for="row in rows"
        :key="row.id"
        :data-testid="`contract-option-${row.id}`"
        role="option"
        :aria-selected="props.modelValue === row.id"
        class="object-picker__option"
        @click="!props.disabled && emit('update:modelValue', row.id)"
      >
        <strong>{{ row.contractNo }}</strong>
        <span class="object-picker__meta">{{ row.type }} · V{{ row.version }} · {{ row.effectiveFrom }} 至 {{ row.effectiveTo ?? '长期' }}</span>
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
  max-height: 240px;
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
