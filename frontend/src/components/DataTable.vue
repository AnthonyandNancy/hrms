<script setup lang="ts">
import { computed, nextTick, onMounted, onUpdated, ref, watch } from 'vue'
import { Search } from '@element-plus/icons-vue'

export type DataTableColumn = {
  key: string
  label: string
  width?: number | string
  minWidth?: number | string
  align?: 'left' | 'center' | 'right'
  sortable?: boolean
  fixed?: 'left' | 'right'
}

const props = withDefaults(
  defineProps<{
    columns: DataTableColumn[]
    rows: Array<Record<string, unknown>>
    total: number
    page: number
    pageSize: number
    loading?: boolean
    error?: string | null
    emptyTitle?: string
    searchPlaceholder?: string
    searchValue?: string
    showSearch?: boolean
    rowKey?: string
    layout?: 'auto' | 'fixed'
    rowTestId?: (row: Record<string, unknown>) => string
  }>(),
  {
    loading: false,
    error: null,
    emptyTitle: '没有匹配的记录',
    searchPlaceholder: '搜索姓名、编号或组织',
    searchValue: '',
    showSearch: false,
    rowKey: 'id',
    layout: 'auto',
  },
)

const emit = defineEmits<{
  'update:page': [page: number]
  'update:pageSize': [pageSize: number]
  'update:searchValue': [value: string]
  'sort-change': [payload: { prop: string; order: 'ascending' | 'descending' | null }]
  retry: []
}>()

const localSearch = ref(props.searchValue)
const tableRoot = ref<HTMLElement | null>(null)
const searchModel = computed({
  get: () => localSearch.value,
  set: (value: string) => {
    localSearch.value = value
    emit('update:searchValue', value)
  },
})

function valueOf(row: Record<string, unknown>, key: string): unknown {
  return key.split('.').reduce<unknown>((value, segment) => {
    if (value && typeof value === 'object') return (value as Record<string, unknown>)[segment]
    return undefined
  }, row)
}

function display(row: Record<string, unknown>, key: string): string {
  const value = valueOf(row, key)
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'object') return '—'
  return String(value)
}

const pageCount = computed(() => Math.max(1, Math.ceil(props.total / props.pageSize)))

function cssWidth(value: number | string | undefined): string | undefined {
  return typeof value === 'number' ? `${value}px` : value
}

/**
 * Element Plus does not expose per-row DOM attributes. Preserve the Step 4
 * DataTable contract by tagging rendered body rows from the same rowTestId
 * callback that callers already declare. The index mapping is deterministic
 * because non-virtualized tables render props.rows in order.
 */
function rowClassName({ rowIndex }: { rowIndex: number }): string {
  return props.rowTestId === undefined ? 'data-table__row' : `data-table__row v25-row-${rowIndex}`
}

function syncRowAttributes(): void {
  void nextTick(() => {
    const table = tableRoot.value?.querySelector<HTMLElement>('.el-table')
    if (!table || props.rowTestId === undefined) return
    table.querySelectorAll<HTMLElement>('tbody > tr[class*="v25-row-"]').forEach((row) => {
      const match = /v25-row-(\d+)/.exec(row.className)
      const index = match === null ? -1 : Number(match[1])
      const source = props.rows[index]
      if (source !== undefined) {
        row.setAttribute('data-testid', props.rowTestId?.(source) ?? '')
      }
    })
  })
}

watch(() => props.rows, syncRowAttributes, { deep: false })
onMounted(syncRowAttributes)
onUpdated(syncRowAttributes)
</script>

<template>
  <div ref="tableRoot" class="data-table">
    <div v-if="showSearch" class="data-table__toolbar">
      <el-input
        v-model="searchModel"
        :placeholder="searchPlaceholder"
        clearable
        :prefix-icon="Search"
        aria-label="搜索列表"
        class="data-table__search"
      />
      <slot name="toolbar" />
    </div>
    <div v-else class="data-table__toolbar data-table__toolbar--end">
      <slot name="toolbar" />
    </div>

    <el-alert v-if="error" type="error" :closable="false" show-icon class="data-table__error">
      <template #title>{{ error }}</template>
      <el-button text size="small" @click="emit('retry')">重试</el-button>
    </el-alert>

    <div class="data-table__scroller" role="region" aria-label="数据表格，可横向滚动" tabindex="0">
      <p v-if="!error" class="visually-hidden data-table__caption">
        共 {{ total }} 条记录，第 {{ page }} 页，共 {{ pageCount }} 页
      </p>
      <el-table
        :data="loading ? [] : rows"
        :row-key="rowKey"
        :row-class-name="rowClassName"
        class="data-table__el"
        border
        stripe
        :table-layout="layout"
        @sort-change="(payload: { prop: string; order: 'ascending' | 'descending' | null }) => emit('sort-change', payload)"
      >
        <template #empty>
          <div v-if="!error" class="data-table__empty">
            <p>{{ emptyTitle }}</p>
            <slot name="empty-action" />
          </div>
        </template>

        <el-table-column
          v-for="column in columns"
          :key="column.key"
          :prop="column.key"
          :label="column.label"
          :width="cssWidth(column.width)"
          :min-width="cssWidth(column.minWidth)"
          :align="column.align ?? 'left'"
          :sortable="column.sortable === true ? 'custom' : false"
          :fixed="column.fixed"
        >
          <template #default="{ row }">
            <slot :name="`cell-${column.key}`" :row="row" :value="valueOf(row, column.key)">
              {{ display(row, column.key) }}
            </slot>
          </template>
        </el-table-column>
      </el-table>

      <div v-if="loading" class="data-table__loading" data-testid="data-table-loading" aria-live="polite">
        <el-skeleton :rows="3" animated />
      </div>
    </div>

    <div v-if="!error" class="data-table__pagination">
      <span class="data-table__count">共 {{ total }} 条</span>
      <el-pagination
        :current-page="page"
        :page-size="pageSize"
        :total="total"
        :page-sizes="[10, 20, 50]"
        layout="sizes, prev, pager, next"
        background
        size="small"
        @current-change="emit('update:page', $event)"
        @size-change="emit('update:pageSize', $event)"
      />
    </div>
  </div>
</template>

<style scoped>
.data-table,
.data-table__scroller {
  min-width: 0;
  max-width: 100%;
}

.data-table__scroller {
  overflow-x: auto;
}
</style>
