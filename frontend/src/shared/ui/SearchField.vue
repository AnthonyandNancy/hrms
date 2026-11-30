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
  min-width: 0;
  width: 100%;
}
</style>
