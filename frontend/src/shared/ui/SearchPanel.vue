<script setup lang="ts">
import { toRaw } from 'vue'
import { Search, RefreshLeft } from '@element-plus/icons-vue'

export type SearchModel = Record<string, unknown>

const props = withDefaults(
  defineProps<{
    modelValue: SearchModel
    defaults: SearchModel
    whitelist?: string[]
    loading?: boolean
    submitTestId?: string
    resetTestId?: string
  }>(),
  {
    whitelist: () => [],
    loading: false,
    submitTestId: '',
    resetTestId: '',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: SearchModel]
  query: [value: SearchModel]
  reset: [value: SearchModel]
}>()

function normalise(value: SearchModel): SearchModel {
  const allowed = props.whitelist.length === 0 ? undefined : new Set(props.whitelist)

  return Object.fromEntries(
    Object.entries(value).filter(([key, entry]) => {
      if (allowed !== undefined && !allowed.has(key)) return false
      return entry !== undefined && entry !== null && entry !== ''
    }),
  )
}

function cloneDefaults(): SearchModel {
  const plain = toRaw(props.defaults) as SearchModel
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(plain)
    } catch {
      // Vue reactive proxies and DOM-backed values can reject structuredClone;
      // the search contract uses plain JSON-safe values.
    }
  }
  return JSON.parse(JSON.stringify(plain)) as SearchModel
}

function query(): void {
  const value = normalise(props.modelValue)
  emit('update:modelValue', value)
  emit('query', value)
}

function reset(): void {
  const value = normalise(cloneDefaults())
  emit('update:modelValue', value)
  emit('reset', value)
}
</script>

<template>
  <el-form
    :model="props.modelValue"
    label-position="left"
    class="search-panel"
    role="search"
    @submit.prevent="query"
  >
    <div class="search-panel__grid">
      <slot />
    </div>
    <div class="search-panel__actions">
      <el-button
        type="primary"
        native-type="submit"
        :icon="Search"
        :loading="props.loading"
        :data-testid="props.submitTestId || undefined"
      >
        查询
      </el-button>
      <el-button
        :icon="RefreshLeft"
        :disabled="props.loading"
        :data-testid="props.resetTestId || undefined"
        @click="reset"
      >
        重置
      </el-button>
    </div>
  </el-form>
</template>

<style scoped>
.search-panel {
  display: grid;
  /* Conditions first, actions on their own row below: the panel is the layout
     owner so no caller has to reorder or re-wrap the buttons. */
  grid-template-columns: minmax(0, 1fr);
  gap: var(--v25-space-3);
  padding: var(--v25-space-4);
  background: var(--v25-surface);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
  /* Fill the content column by default. A caller that nests the panel in a
     narrow slot (header action, side pane) must opt in explicitly, so the
     filter area never silently collapses to a squeezed column. */
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  /* The panel may render narrower than the viewport (Drawer, split pane), so
     its grid follows the panel width instead of the window width. */
  container-type: inline-size;
}

.search-panel__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--v25-space-3) var(--v25-space-4);
  min-width: 0;
}

/* A field that is the only child of a multi-column grid should not be
   stretched to a third of the row and then squeezed by its own label; give a
   lone condition the full row so the label and control keep their rhythm. */
.search-panel__grid > :only-child {
  grid-column: 1 / -1;
}

.search-panel__actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: var(--v25-space-2);
  min-height: var(--v25-control-height);
}

.search-panel :deep(.el-form-item__label) {
  width: 80px;
  padding-right: var(--v25-space-2);
}

.search-panel :deep(.el-form-item__content) {
  min-width: 0;
  width: 100%;
}

.search-panel__actions :deep(.el-button) {
  min-height: var(--v25-control-height);
}

@container (max-width: 1199px) {
  .search-panel__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container (max-width: 839px) {
  .search-panel__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 1199px) {
  .search-panel__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 839px) {
  .search-panel__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
