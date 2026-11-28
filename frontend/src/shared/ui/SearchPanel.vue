<script setup lang="ts">
import { ref, watch } from 'vue'
import { Search, RefreshLeft } from '@element-plus/icons-vue'

const props = withDefaults(
  defineProps<{
    modelValue: Record<string, string>
    whitelist?: string[]
    loading?: boolean
    queryText?: string
  }>(),
  {
    whitelist: () => [],
    loading: false,
    queryText: '',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: Record<string, string>]
  query: [value: Record<string, string>]
  reset: []
}>()

const draft = ref<Record<string, string>>({ ...props.modelValue })

watch(
  () => props.modelValue,
  (value) => {
    draft.value = { ...value }
  },
  { deep: true },
)

function serialized(value: Record<string, string>): Record<string, string> {
  const allowed = props.whitelist.length === 0 ? undefined : new Set(props.whitelist)
  return Object.fromEntries(
    Object.entries(value)
      .map(([key, entry]) => [key, entry.trim()] as const)
      .filter(([key, entry]) => entry !== '' && (allowed === undefined || allowed.has(key))),
  )
}

function query(): void {
  const value = serialized(draft.value)
  emit('update:modelValue', value)
  emit('query', value)
}

function reset(): void {
  draft.value = {}
  emit('update:modelValue', {})
  emit('reset')
}
</script>

<template>
  <form class="search-panel" role="search" @submit.prevent="query">
    <div class="search-panel__filters">
      <slot />
    </div>
    <div class="search-panel__actions">
      <el-button type="primary" native-type="submit" :icon="Search" :loading="props.loading">查询</el-button>
      <el-button :icon="RefreshLeft" :disabled="props.loading" @click="reset">重置</el-button>
    </div>
    <p v-if="props.queryText" class="search-panel__query">{{ props.queryText }}</p>
  </form>
</template>

<style scoped>
.search-panel {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--v25-space-3);
  padding: var(--v25-space-4);
  background: var(--v25-surface);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.search-panel__filters {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--v25-space-3);
  min-width: 0;
}

.search-panel__actions {
  display: flex;
  gap: var(--v25-space-2);
}

.search-panel__query {
  flex-basis: 100%;
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}
</style>
