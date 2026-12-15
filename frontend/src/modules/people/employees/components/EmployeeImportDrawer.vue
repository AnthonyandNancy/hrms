<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElButton, ElDrawer, ElTag } from 'element-plus'
import { ApiError, errorCopy } from '@/api/errors'
import { requestIdFromError } from '@/utils/renderErrors'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import { importStatusLabel, listImportHistory, type ImportHistoryRow } from '@/modules/platform/api/importHistory'

/**
 * Employee import history from the real Platform import_jobs table. This is a
 * read-only projection; the legacy employee_import_batches list is no longer a
 * UI source. Launching the wizard is owned by the employee list page.
 */
const props = defineProps<{ modelValue: boolean }>()

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

defineOptions({ name: 'EmployeeImportDrawer' })

const rows = ref<ImportHistoryRow[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const loading = ref(false)
const forbidden = ref(false)
const error = ref<string | null>(null)
const requestId = ref<string | null>(null)
const loaded = ref(false)

const columns: DataTableColumn[] = [
  { key: 'id', label: '批次', width: '90px' },
  { key: 'originalName', label: '文件名', minWidth: '190px' },
  { key: 'status', label: '状态', width: '120px' },
  { key: 'counts', label: '成功 / 失败 / 总行', minWidth: '160px' },
  { key: 'validatedAt', label: '校验时间', width: '170px' },
  { key: 'committedAt', label: '提交时间', width: '170px' },
]

const displayRows = computed(() => rows.value.map((row) => ({
  ...row,
  counts: `${row.committedRows} / ${row.failedRows} / ${row.totalRows}`,
  status: importStatusLabel(row.status),
  validatedAt: dateTime(row.validatedAt),
  committedAt: dateTime(row.committedAt),
})))

const isEmpty = computed(
  () => loaded.value && !loading.value && !forbidden.value && error.value === null && rows.value.length === 0,
)

function statusTone(value: unknown): 'success' | 'warning' | 'danger' | 'info' {
  if (value === '全部成功') return 'success'
  if (value === '部分成功') return 'warning'
  if (value === '失败' || value === '校验未通过') return 'danger'
  return 'info'
}

function dateTime(value: string | null): string {
  if (value === null) return '—'
  const date = value.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '—'
  const [year, month, day] = date.split('-')
  const base = `${year}年${Number(month)}月${Number(day)}日`
  const time = value.slice(11, 16)
  return /^\d{2}:\d{2}$/.test(time) ? `${base} ${time}` : base
}

async function load(): Promise<void> {
  loading.value = true
  forbidden.value = false
  error.value = null
  requestId.value = null

  try {
    const result = await listImportHistory(page.value, pageSize.value, 'employees')
    rows.value = result.items
    total.value = result.total
    page.value = result.page
    pageSize.value = result.pageSize
  } catch (reason) {
    rows.value = []
    total.value = 0
    if (reason instanceof ApiError && (reason.status === 403 || reason.code === 'FORBIDDEN')) {
      forbidden.value = true
    } else {
      error.value = errorCopy(reason)
      requestId.value = requestIdFromError(reason)
    }
  } finally {
    loaded.value = true
    loading.value = false
  }
}

function changePage(next: number): void {
  page.value = next
  void load()
}

function changePageSize(next: number): void {
  pageSize.value = next
  page.value = 1
  void load()
}

function close(): void {
  emit('update:modelValue', false)
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) void load()
  },
  { immediate: true },
)
</script>

<template>
  <ElDrawer
    :model-value="modelValue"
    title="员工导入历史"
    size="760px"
    data-testid="employee-import-batches"
    @close="close"
  >
    <section class="import-history">
      <header>
        <h3>导入批次</h3>
        <p>只展示版本化导入平台真实保存的任务、计数与时间；预览不写业务数据。</p>
      </header>

      <div v-if="loading" role="status" data-testid="import-batches-loading">正在加载导入历史…</div>

      <section v-else-if="forbidden" data-testid="import-batches-forbidden">
        无权查看导入历史。
      </section>

      <section v-else-if="error" role="alert">
        <p>{{ error }}</p>
        <p v-if="requestId">请求编号：{{ requestId }}</p>
        <ElButton size="small" @click="load">重试</ElButton>
      </section>

      <p v-else-if="isEmpty" data-testid="import-batches-empty">暂无导入批次。</p>

      <DataTable
        v-else
        :columns="columns"
        :rows="displayRows"
        :total="total"
        :page="page"
        :page-size="pageSize"
        :loading="loading"
        row-key="id"
        :row-test-id="(row) => `import-batch-${row.id}`"
        data-testid="import-batches-table"
        empty-title="暂无导入批次"
        @update:page="changePage"
        @update:page-size="changePageSize"
      >
        <template #cell-id="{ row }">
          <RouterLink :to="`/system/audit?import=${row.id}`" class="mono">#{{ row.id }}</RouterLink>
        </template>
        <template #cell-status="{ row }">
          <ElTag size="small" :type="statusTone(row.status)">{{ row.status }}</ElTag>
        </template>
      </DataTable>
    </section>
  </ElDrawer>
</template>

<style scoped>
.import-history {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-4);
}

.import-history header p {
  margin: var(--v25-space-1) 0 0;
  color: var(--v25-text-muted);
}
</style>
