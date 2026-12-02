<script setup lang="ts">
withDefaults(
  defineProps<{
    label: string
    prop?: string
    labelWidth?: string
  }>(),
  {
    prop: '',
    labelWidth: '80px',
  },
)
</script>

<template>
  <el-form-item :label="label" :prop="prop" :label-width="labelWidth" class="search-field">
    <slot />
  </el-form-item>
</template>

<style scoped>
.search-field {
  min-width: 0;
  margin-bottom: 0;
}

.search-field :deep(.el-form-item__content) {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  min-width: 0;
  width: 100%;
}

/* Filter controls must fill the content area so a date editor and a select in
   the same row share one width and one height. */
.search-field :deep(.el-form-item__content > .el-input),
.search-field :deep(.el-form-item__content > .el-select),
.search-field :deep(.el-form-item__content > .el-date-editor),
.search-field :deep(.el-form-item__content > .el-input-number),
.search-field :deep(.el-form-item__content > .object-picker) {
  min-width: 0;
  max-width: 100%;
  width: 100%;
}

.search-field :deep(.el-date-editor),
.search-field :deep(.el-input-number),
.search-field :deep(.el-select),
.search-field :deep(.object-picker) {
  width: 100%;
}

.search-field :deep(.el-select__wrapper) {
  min-height: var(--v25-control-height);
}
</style>
