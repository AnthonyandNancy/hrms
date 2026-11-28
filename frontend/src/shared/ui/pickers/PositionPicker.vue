<script setup lang="ts">
import { ref, watch } from 'vue'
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
const loading = ref(false)
const error = ref<'forbidden' | 'error' | null>(null)
const q = ref('')

async function load(): Promise<void> {
  loading.value = true
  error.value = null
  const requested = props.departmentId
  try {
    const result = await listPositionPickerRows({
      asOf: props.asOf,
      departmentId: requested,
      q: q.value,
      page: 1,
      pageSize: 50,
    })
    if (requested !== props.departmentId) return
    rows.value = result.items
    if (props.modelValue !== null && !result.items.some((row) => row.id === props.modelValue)) {
      emit('update:modelValue', null)
    }
  } catch (caught) {
    if (requested !== props.departmentId) return
    error.value = pickerError(caught).kind
  } finally {
    if (requested === props.departmentId) loading.value = false
  }
}

watch(() => [props.asOf, props.departmentId] as const, () => {
  if (props.modelValue !== null) emit('update:modelValue', null)
  void load()
}, { immediate: true })
</script>

<template>
  <section class="object-picker position-picker" :aria-label="props.label">
    <el-input v-model="q" aria-label="搜索岗位" clearable placeholder="搜索岗位名称或代码" :disabled="props.disabled" @change="load" />
    <p v-if="error !== null" class="object-picker__state" role="alert">
      {{ error === 'forbidden' ? '没有读取岗位目录的权限' : '无法加载岗位' }}
      <el-button size="small" @click="load">重试</el-button>
    </p>
    <p v-else-if="loading" class="object-picker__state" role="status">正在加载岗位</p>
    <p v-else-if="rows.length === 0" class="object-picker__state">当前部门没有可选岗位</p>
    <ul v-else class="object-picker__list" role="listbox">
      <li
        v-for="row in rows"
        :key="row.id"
        :data-testid="`position-option-${row.id}`"
        role="option"
        :aria-selected="props.modelValue === row.id"
        class="object-picker__option"
        @click="!props.disabled && row.status === 'ACTIVE' && emit('update:modelValue', row.id)"
      >
        <strong>{{ row.title }}（{{ row.code }}）</strong>
        <span class="object-picker__meta">{{ row.grade ?? '无职级' }} · {{ row.status }}</span>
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
