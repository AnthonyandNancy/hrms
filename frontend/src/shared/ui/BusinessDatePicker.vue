<script setup lang="ts">
import { nextTick, onMounted, onUpdated, ref, useAttrs } from 'vue'

defineOptions({ inheritAttrs: false })

const props = defineProps<{
  modelValue: string
  disabled?: boolean
  error?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  change: [value: string]
}>()

function emitValue(value: string | null): void {
  emit('update:modelValue', value ?? '')
}

function emitChange(value: string | null): void {
  emit('change', value ?? '')
}

const attrs = useAttrs()
const root = ref<HTMLElement | null>(null)

function syncTestId(): void {
  const testId = attrs['data-testid']
  if (typeof testId !== 'string' || testId === '') return
  const input = root.value?.querySelector('input')
  input?.setAttribute('data-testid', testId)
}

function syncAfterRender(): void {
  void nextTick(syncTestId)
}

onMounted(syncAfterRender)
onUpdated(syncAfterRender)
</script>

<template>
  <div ref="root" class="business-date-picker">
    <el-date-picker
      v-bind="$attrs"
      :class="{ 'is-error': Boolean(props.error) }"
      :model-value="props.modelValue"
      :disabled="props.disabled"
      type="date"
      value-format="YYYY-MM-DD"
      @update:model-value="emitValue"
      @change="emitChange"
    />
    <p v-if="props.error" class="business-date-picker__error" role="alert">{{ props.error }}</p>
  </div>
</template>

<style scoped>
.business-date-picker {
  width: 100%;
}

.business-date-picker :deep(.el-date-editor) {
  width: 100%;
}

.business-date-picker__error {
  margin: var(--v25-space-1) 0 0;
  color: var(--v25-danger);
  font-size: var(--v25-font-size-small);
}
</style>
