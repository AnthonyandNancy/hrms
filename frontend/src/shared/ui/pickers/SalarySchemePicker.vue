<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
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
const loading = ref(false)
const error = ref<'forbidden' | 'error' | null>(null)
const availableRows = computed(() => rows.value.filter((row) =>
  row.status === 'ACTIVE'
  && (row.effectiveFrom === '' || row.effectiveFrom <= props.asOf)
  && (row.effectiveTo === null || row.effectiveTo >= props.asOf),
))

async function load(): Promise<void> {
  loading.value = true
  error.value = null
  try {
    rows.value = await listSalarySchemePickerRows(props.asOf)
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
  <section class="object-picker scheme-picker" :aria-label="props.label">
    <p v-if="error !== null" class="object-picker__state" role="alert">
      {{ error === 'forbidden' ? '没有读取薪酬方案的权限' : '无法加载薪酬方案' }}
      <el-button size="small" @click="load">重试</el-button>
    </p>
    <p v-else-if="loading" class="object-picker__state" role="status">正在加载薪酬方案</p>
    <p v-else-if="availableRows.length === 0" class="object-picker__state">没有可用薪酬方案</p>
    <ul v-else class="object-picker__list" role="listbox">
      <li
        v-for="row in availableRows"
        :key="row.id"
        :data-testid="`scheme-option-${row.id}`"
        role="option"
        :aria-selected="props.modelValue === row.id"
        class="object-picker__option"
        @click="!props.disabled && emit('update:modelValue', row.id)"
      >
        <strong>{{ row.code }} · {{ row.name }}</strong>
        <span class="object-picker__meta">版本 {{ row.version }} · {{ row.effectiveFrom }} 至 {{ row.effectiveTo ?? '长期' }}</span>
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
