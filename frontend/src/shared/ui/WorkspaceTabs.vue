<script setup lang="ts">
type Tab = { key: string; label: string; disabled?: boolean }

defineProps<{ tabs: Tab[]; modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
</script>

<template>
  <el-tabs
    :model-value="modelValue"
    class="workspace-tabs"
    @update:model-value="emit('update:modelValue', String($event))"
  >
    <el-tab-pane
      v-for="tab in tabs"
      :key="tab.key"
      :name="tab.key"
      :label="tab.label"
      :disabled="tab.disabled"
    />
  </el-tabs>
</template>

<style scoped>
.workspace-tabs :deep(.el-tabs__header) {
  margin-bottom: var(--v25-space-3);
}
</style>
