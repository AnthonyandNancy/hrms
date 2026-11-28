<script setup lang="ts">
import { computed, onMounted, onUpdated, ref, useAttrs } from 'vue'

/**
 * Attendance-only adapter for the Element Plus date/time controls.
 *
 * Business date/time values stay strings in the page model, while the
 * `data-testid` belongs to the real input so browser automation and unit tests
 * keep addressing the editable control rather than an overlay wrapper.
 */
defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    modelValue: string
    type?: 'date' | 'time' | 'month'
    disabled?: boolean
    placeholder?: string
  }>(),
  {
    type: 'date',
    disabled: false,
    placeholder: '',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const attrs = useAttrs()
const root = ref<HTMLElement | null>(null)

const valueFormat = computed(() => {
  if (props.type === 'time') return 'HH:mm'
  if (props.type === 'month') return 'YYYY-MM'
  return 'YYYY-MM-DD'
})

const pickerAttrs = computed<Record<string, unknown>>(() => {
  const { 'data-testid': _testId, ...rest } = attrs
  return rest
})

const placeholder = computed(() => {
  if (props.placeholder !== '') return props.placeholder
  if (props.type === 'time') return '请选择时间'
  if (props.type === 'month') return '请选择月份'
  return '请选择日期'
})

function emitValue(value: string | null): void {
  emit('update:modelValue', value ?? '')
}

function syncTestId(): void {
  const testId = attrs['data-testid']
  if (typeof testId !== 'string' || testId === '') return
  root.value?.querySelector<HTMLInputElement>('input')?.setAttribute('data-testid', testId)
}

onMounted(syncTestId)
onUpdated(syncTestId)
</script>

<template>
  <div ref="root" class="attendance-date-time-picker">
    <el-time-picker
      v-if="props.type === 'time'"
      v-bind="pickerAttrs"
      :model-value="props.modelValue"
      :disabled="props.disabled"
      :placeholder="placeholder"
      format="HH:mm"
      :value-format="valueFormat"
      @update:model-value="emitValue"
    />
    <el-date-picker
      v-else
      v-bind="pickerAttrs"
      :model-value="props.modelValue"
      :disabled="props.disabled"
      :placeholder="placeholder"
      :type="props.type"
      :value-format="valueFormat"
      @update:model-value="emitValue"
    />
  </div>
</template>

<style scoped>
.attendance-date-time-picker {
  width: 100%;
}

.attendance-date-time-picker :deep(.el-date-editor) {
  width: 100%;
}
</style>
