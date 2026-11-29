<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { PageSpec } from '@/router/registry'
import { resourceGet } from '@/api/resourceClient'
import { usePageError } from '@/composables/usePageError'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import LoadingState from '@/components/LoadingState.vue'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import NoActiveEmploymentState from '@/components/NoActiveEmploymentState.vue'

type ResourceRow = Record<string, unknown>
type ResourceColumn = DataTableColumn & { slotName: string }

const ROW_KEY = '__v25ResourceRowKey'
const DEFAULT_PAGE_SIZE = 20
const PARTIAL_FALLBACK = '部分数据暂时不可用；当前仅展示服务端已返回的内容。'

const props = withDefaults(
  defineProps<{
    page: PageSpec
    title?: string
    description?: string
    query?: Record<string, unknown>
  }>(),
  { title: '', description: '', query: () => ({}) },
)

const route = useRoute()
const router = useRouter()
const pageError = usePageError()
const loading = ref(false)
const items = ref<unknown[]>([])
const total = ref(0)
const loaded = ref(false)
const partial = ref(false)
const partialReason = ref('')

function positiveInteger(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const parsed = Number(value)
    if (Number.isInteger(parsed) && parsed > 0) return parsed
  }
  return fallback
}

const currentPage = ref(positiveInteger(props.query.page, 1))
const currentPageSize = ref(positiveInteger(props.query.page_size ?? props.query.pageSize, DEFAULT_PAGE_SIZE))

const readOperation = computed(() => props.page.requiredApis.find((operation) => operation.startsWith('GET ')))
const endpoint = computed(() => readOperation.value?.slice(4).trim() ?? '')
const hasReadOperation = computed(() => endpoint.value !== '')
const pageTitle = computed(() => props.title || props.page.menu?.label || props.page.name)
const pageDescription = computed(
  () => props.description || '此页面按当前权限展示服务端返回的数据。',
)
const errorMessage = computed(() => pageError.message.value)
const errorRequestId = computed(() => pageError.requestId.value)
const errorCode = computed(() => pageError.code.value)
const forbidden = computed(() => pageError.feedback.value.kind === 'forbidden')
const partialMessage = computed(() => partialReason.value || PARTIAL_FALLBACK)

const queryParams = computed<Record<string, unknown>>(() => ({
  ...(route.params.id ? { employment_id: Number(route.params.id) } : {}),
  ...props.query,
  page: currentPage.value,
  page_size: currentPageSize.value,
}))

function isRecord(value: unknown): value is ResourceRow {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

const columns = computed<ResourceColumn[]>(() => {
  const first = items.value.find(isRecord)
  if (first === undefined) return []
  return Object.keys(first)
    .slice(0, 12)
    .map((key) => ({ key, label: key, slotName: `cell-${key}` }))
})

/**
 * Preserve arbitrary projection rows without mutating server values. A stable
 * synthetic key is added only for Element Plus row identity; every visible cell
 * is still rendered from the unmodified source projection by the cell slots.
 */
const tableRows = computed<ResourceRow[]>(() =>
  items.value.map((item, index) => {
    const source = isRecord(item) ? item : {}
    return { ...source, [ROW_KEY]: String(index) }
  }),
)

function cellValue(row: unknown, key: string): string {
  if (!isRecord(row)) return '—'
  const value = row[key]
  if (value === null || value === undefined) return '—'
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    if ('display' in record) return typeof record.display === 'string' ? record.display : '已脱敏'
    if ('name' in record) return String(record.name)
    return '—'
  }
  return String(value)
}

function optionalText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function normalise(data: unknown): void {
  partial.value = false
  partialReason.value = ''

  if (Array.isArray(data)) {
    items.value = data
    total.value = data.length
    currentPage.value = 1
    return
  }

  if (isRecord(data) && Array.isArray(data.items)) {
    items.value = data.items
    total.value = positiveInteger(data.total, data.items.length)
    currentPage.value = positiveInteger(data.page, currentPage.value)
    currentPageSize.value = positiveInteger(data.page_size ?? data.pageSize, currentPageSize.value)
    partial.value = data.partial === true || data.freshness === 'STALE'
    if (partial.value) {
      partialReason.value = optionalText(data.partial_reason) || optionalText(data.partialReason)
    }
    return
  }

  items.value = []
  total.value = 0
}

let requestSequence = 0

async function load(): Promise<void> {
  const sequence = ++requestSequence
  pageError.clear()
  loaded.value = false
  partial.value = false
  partialReason.value = ''

  if (!hasReadOperation.value) {
    items.value = []
    total.value = 0
    loaded.value = true
    return
  }

  loading.value = true
  try {
    const data = await resourceGet(endpoint.value, queryParams.value)
    if (sequence !== requestSequence) return
    normalise(data)
  } catch (reason) {
    if (sequence !== requestSequence) return
    items.value = []
    total.value = 0
    pageError.capture(reason)
  } finally {
    if (sequence === requestSequence) {
      loading.value = false
      loaded.value = true
    }
  }
}

function changePage(next: number): void {
  if (!Number.isInteger(next) || next < 1 || next === currentPage.value) return
  currentPage.value = next
  void load()
}

function changePageSize(next: number): void {
  if (!Number.isInteger(next) || next < 1 || next === currentPageSize.value) return
  currentPageSize.value = next
  currentPage.value = 1
  void load()
}

function goBack(): void {
  if (window.history.length > 1) {
    router.back()
    return
  }
  void router.push('/workspace')
}

onMounted(load)
</script>

<template>
  <div class="page resource-page" :data-page="props.page.name">
    <header class="page-header">
      <div class="page-header__copy">
        <p class="page-header__breadcrumb">{{ props.page.menu?.group ?? '工作台' }}</p>
        <h1 class="page-header__title">{{ pageTitle }}</h1>
        <p class="page-header__description">{{ pageDescription }}</p>
      </div>
      <div class="page-header__actions">
        <el-button :loading="loading" @click="load">刷新</el-button>
      </div>
    </header>

    <NoActiveEmploymentState
      v-if="pageError.noActiveEmployment.value"
      :request-id="errorRequestId"
      :links="pageError.safeLinks.value"
    />
    <section
      v-else-if="forbidden"
      class="state-panel error-state"
      role="alert"
      data-testid="resource-page-forbidden"
    >
      <div class="state-panel__mark" aria-hidden="true">!</div>
      <div class="state-panel__content">
        <h2 class="state-panel__title">没有访问此页面的权限</h2>
        <p class="state-panel__body">当前账号缺少访问该页面所需的授权，请联系权限管理员。</p>
        <p v-if="errorRequestId" class="state-panel__request" data-testid="request-id">
          请求编号：<span class="mono">{{ errorRequestId }}</span>
        </p>
      </div>
      <el-button plain @click="goBack">返回上一页</el-button>
    </section>
    <ErrorState
      v-else-if="errorMessage"
      :title="`${pageTitle}暂时无法加载`"
      :description="errorMessage"
      :code="errorCode"
      :request-id="errorRequestId"
      @retry="load"
    />
    <LoadingState v-else-if="loading" :rows="5" :label="`正在加载${pageTitle}`" />
    <template v-else>
      <el-alert
        v-if="partial"
        type="warning"
        :closable="false"
        show-icon
        class="resource-page__partial"
        data-testid="resource-page-partial"
      >
        <template #title>{{ partialMessage }}</template>
      </el-alert>

      <EmptyState
        v-if="loaded && items.length === 0"
        :title="hasReadOperation ? '当前没有数据' : '此页面暂无可展示的列表接口'"
        :description="hasReadOperation ? '当前筛选条件下没有记录。' : '请通过本页面的操作入口维护数据。'"
      />
      <section v-else-if="items.length > 0" class="resource-page__content">
        <p class="resource-page__summary">共 {{ total }} 条记录</p>
        <DataTable
          data-testid="resource-page-table"
          :columns="columns"
          :rows="tableRows"
          :total="total"
          :page="currentPage"
          :page-size="currentPageSize"
          :row-key="ROW_KEY"
          empty-title="当前没有数据"
          @update:page="changePage"
          @update:page-size="changePageSize"
        >
          <template v-for="column in columns" :key="column.key" #[column.slotName]="{ row }">
            {{ cellValue(row, column.key) }}
          </template>
        </DataTable>
      </section>
    </template>
  </div>
</template>

<style scoped>
.resource-page__content {
  min-width: 0;
}

.resource-page__summary {
  margin-bottom: var(--v25-space-2);
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}

.resource-page__partial {
  margin-bottom: var(--v25-space-3);
  border-radius: var(--v25-radius-card);
}
</style>
