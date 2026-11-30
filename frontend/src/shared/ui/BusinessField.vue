<script setup lang="ts">
import type { FormItemRule } from 'element-plus'

type Span = 1 | 2

const props = withDefaults(
  defineProps<{
    label: string
    prop?: string
    rules?: FormItemRule[]
    span?: Span
    help?: string
    error?: string
  }>(),
  {
    prop: '',
    rules: () => [],
    span: 1,
    help: '',
    error: '',
  },
)
</script>

<template>
  <el-form-item
    :label="label"
    :prop="prop"
    :rules="rules"
    :error="props.error"
    class="business-field"
    :class="`business-field--span-${span}`"
  >
    <slot />
    <p v-if="help" class="business-field__help">{{ help }}</p>
    <p v-if="props.error" class="business-field__error" role="alert">{{ props.error }}</p>
  </el-form-item>
</template>

<style scoped>
.business-field {
  min-width: 0;
}

.business-field :deep(.el-form-item__content) {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  min-width: 0;
  width: 100%;
}

/* The field content is the single owner of the control width. A date wrapper
   span or a picker root that keeps its intrinsic width overflows a 176px
   content area, so constrain the control wrappers themselves rather than
   resetting Element Plus internals globally. */
.business-field :deep(.el-form-item__content > .el-input),
.business-field :deep(.el-form-item__content > .el-select),
.business-field :deep(.el-form-item__content > .el-date-editor),
.business-field :deep(.el-form-item__content > .el-input-number),
.business-field :deep(.el-form-item__content > .object-picker) {
  min-width: 0;
  max-width: 100%;
  width: 100%;
}

.business-field :deep(.el-date-editor),
.business-field :deep(.el-input-number),
.business-field :deep(.el-select),
.business-field :deep(.object-picker) {
  width: 100%;
}

.business-field :deep(.el-select__wrapper) {
  min-height: var(--v25-control-height);
}

.business-field--span-2 {
  grid-column: span 2;
}

.business-field__help {
  width: 100%;
  margin: var(--v25-space-1) 0 0;
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
  line-height: 1.4;
}

.business-field__error {
  width: 100%;
  margin: var(--v25-space-1) 0 0;
  color: var(--v25-danger);
  font-size: var(--v25-font-size-small);
  line-height: 1.4;
}

@media (max-width: 879px) {
  .business-field--span-2 {
    grid-column: span 1;
  }
}
</style>
