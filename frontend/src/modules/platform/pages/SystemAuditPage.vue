<script setup lang="ts">
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import PageShell from '@/shared/ui/PageShell.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import { useSessionStore } from '@/stores/session'
import { ApiError } from '@/api/errors'
import { formatDateTimeInTimezone } from '@/utils/format'
import { isForbidden, platformErrorCopy } from '../api'
import {
  exportAuthEvents,
  listAuthEvents,
  type AuthEvent,
  type AuthEventQuery,
  getAccessReview, listAuthorizationEvents, type AccessReviewData,
} from '../api/audit'
import {
  authEventLabel,
  authEventResource,
  authResultLabel,
  authResultTone,
  metadataRows,
} from '../labels'
import AuditHealthPanel from '../components/AuditHealthPanel.vue'
import { importStatusLabel, listImportHistory, type ImportHistoryRow } from '../api/importHistory'
import ImportWizard from '@/shared/ui/ImportWizard.vue'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const canRead = computed(() => session.can('iam.audit.read'))
const canImport = computed(() => session.can('platform.import.job.manage') && session.can('people.employee.import'))

const loading = ref(true)
const exporting = ref(false)
const loadError = ref<unknown>(null)
const exportError = ref('')
const exportMessage = ref('')
const events = ref<AuthEvent[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const selected = ref<AuthEvent | null>(null)
const importRows = ref<ImportHistoryRow[]>([])
const importTotal = ref(0)
const importPage = ref(1)
const importPageSize = ref(10)
const importLoading = ref(false)
const importError = ref<unknown>(null)
const recoveryOpen = ref(false)
const recoveryJobId = ref<number | null>(null)
const accessReviewOpen = ref(false)
const accessReview = ref<AccessReviewData | null>(null)
const accessReviewLoading = ref(false)
const accessReviewError = ref('')
const authorizationOpen = ref(false)
const authorizationEvents = ref<AuthEvent[]>([])
const authorizationLoading = ref(false)
const authorizationError = ref('')
const authorizationPage = ref(1)
const authorizationPageSize = ref(20)
const authorizationTotal = ref(0)
let accessReviewGeneration = 0
let authorizationGeneration = 0
const canInspectAudit = computed(() => canRead.value && session.uiCan('platform.audit', 'read'))
const highRiskColumns: DataTableColumn[] = [
  { key: 'bindingId', label: '绑定编号' }, { key: 'principalId', label: '操作人编号' },
  { key: 'capability', label: '权限代码', minWidth: '200px' }, { key: 'risk', label: '风险' }, { key: 'createdAt', label: '创建时间' },
]
const sodColumns: DataTableColumn[] = [{ key: 'principalId', label: '操作人编号' }, { key: 'capabilitiesLabel', label: '冲突权限', minWidth: '240px' }, { key: 'kind', label: '风险类型' }]
const sodRows = computed(() => accessReview.value?.sodRisks.map((row) => ({ ...row,
  riskKey: row.principalId + '|' + row.kind + '|' + row.capabilities.join('|'), capabilitiesLabel: row.capabilities.join('、'),
})) ?? [])
const authorizationRows = computed(() => authorizationEvents.value.map((event) => ({ ...event,
  actionLabel: authEventLabel(event.eventType), resourceLabel: authEventResource(event.eventType),
  resultLabel: authResultLabel(event.result), actorLabel: event.actorUserId === null ? '系统' : '用户 ' + event.actorUserId,
  requestLabel: event.requestId ?? '—', timeLabel: formatDateTimeInTimezone(event.occurredAt),
})))

async function toggleAccessReview(): Promise<void> {
  if (!canInspectAudit.value) return
  accessReviewOpen.value = !accessReviewOpen.value
  const generation = ++accessReviewGeneration
  if (!accessReviewOpen.value) { accessReviewLoading.value = false; return }
  accessReviewLoading.value = true
  accessReviewError.value = ''
  try {
    const result = await getAccessReview()
    if (generation === accessReviewGeneration && accessReviewOpen.value && canInspectAudit.value) accessReview.value = result
  } catch (error) {
    if (generation === accessReviewGeneration) { accessReview.value = null; accessReviewError.value = platformErrorCopy(error) }
  } finally { if (generation === accessReviewGeneration) accessReviewLoading.value = false }
}

async function loadAuthorizationEvents(): Promise<void> {
  if (!canInspectAudit.value || !authorizationOpen.value) return
  const generation = ++authorizationGeneration
  authorizationLoading.value = true
  authorizationError.value = ''
  try {
    const result = await listAuthorizationEvents({ page: authorizationPage.value, pageSize: authorizationPageSize.value })
    if (generation !== authorizationGeneration || !canInspectAudit.value || !authorizationOpen.value) return
    authorizationEvents.value = result.items; authorizationTotal.value = result.total
  } catch (error) {
    if (generation === authorizationGeneration) { authorizationEvents.value = []; authorizationTotal.value = 0; authorizationError.value = platformErrorCopy(error) }
  } finally { if (generation === authorizationGeneration) authorizationLoading.value = false }
}

function toggleAuthorizationEvents(): void {
  if (!canInspectAudit.value) return
  authorizationOpen.value = !authorizationOpen.value
  if (authorizationOpen.value) void loadAuthorizationEvents()
  else { ++authorizationGeneration; authorizationLoading.value = false }
}

watch(canInspectAudit, (allowed) => {
  if (allowed) return
  ++accessReviewGeneration; ++authorizationGeneration
  accessReviewOpen.value = false; accessReview.value = null; accessReviewLoading.value = false
  authorizationOpen.value = false; authorizationEvents.value = []; authorizationTotal.value = 0; authorizationLoading.value = false
})
onBeforeUnmount(() => { ++accessReviewGeneration; ++authorizationGeneration })

function queryImportId(): number | null {
  const value = route.query.import
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

function syncRecoveryQuery(): void {
  const id = queryImportId()
  recoveryJobId.value = id
  recoveryOpen.value = id !== null && canImport.value
  if (!canImport.value && route.query.import !== undefined) {
    const query = { ...route.query }
    delete query.import
    void router.replace({ query })
  }
}

const RESULT_FILTERS = [
  { value: '', label: '全部结果' },
  { value: 'SUCCESS', label: '成功' },
  { value: 'FAILURE', label: '失败' },
  { value: 'DENIED', label: '已拒绝' },
]

const filters = reactive({
  actor: '',
  action: '',
  result: '',
  from: '',
  to: '',
})

function query(): AuthEventQuery {
  return {
    page: page.value,
    pageSize: pageSize.value,
    actor: filters.actor.trim(),
    action: filters.action.trim(),
    result: filters.result,
    from: filters.from,
    to: filters.to,
  }
}

const rows = computed(() => events.value.map((event) => ({
  ...event,
  actionLabel: authEventLabel(event.eventType),
  resourceLabel: authEventResource(event.eventType),
  resultLabel: authResultLabel(event.result),
  resultTone: `plain-chip--${authResultTone(event.result)}`,
  actorLabel: event.actorUserId === null ? '系统' : `用户 ${event.actorUserId}`,
  requestLabel: event.requestId ?? '—',
  timeLabel: formatDateTimeInTimezone(event.occurredAt),
})))

const isEmpty = computed(() => !loading.value && loadError.value === null && events.value.length === 0)
const emptyTitle = computed(() => '当前筛选下没有审计事件')

const errorRequestId = computed(() => {
  const error = loadError.value
  return error instanceof ApiError ? error.requestId ?? '' : ''
})

const columns: DataTableColumn[] = [
  { key: 'timeLabel', label: '发生时间', width: '150px' },
  { key: 'actorLabel', label: '操作人', width: '110px' },
  { key: 'actionLabel', label: '动作', minWidth: '150px' },
  { key: 'resourceLabel', label: '资源', width: '120px' },
  { key: 'resultLabel', label: '结果', width: '90px' },
  { key: 'requestLabel', label: '请求编号', minWidth: '170px' },
  { key: 'actions', label: '明细', width: '80px' },
]

const selectedMetadata = computed(() => (selected.value === null ? [] : metadataRows(selected.value.metadata)))

const importColumns: DataTableColumn[] = [
  { key: 'id', label: '批次', width: '90px' },
  { key: 'originalName', label: '文件名', minWidth: '190px' },
  { key: 'type', label: '类型', width: '120px' },
  { key: 'statusLabel', label: '状态', width: '110px' },
  { key: 'counts', label: '成功 / 失败 / 总行', minWidth: '150px' },
  { key: 'createdAt', label: '创建时间', width: '160px' },
]

const importDisplayRows = computed(() => importRows.value.map((row) => ({
  ...row,
  statusLabel: importStatusLabel(row.status),
  counts: `${row.committedRows} / ${row.failedRows} / ${row.totalRows}`,
  createdAt: formatDateTimeInTimezone(row.createdAt),
})))

function importStatusTone(status: string): 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'SUCCEEDED') return 'success'
  if (status === 'PARTIAL') return 'warning'
  if (status === 'FAILED' || status === 'INVALID') return 'danger'
  return 'info'
}

function resetFilters(): void {
  filters.actor = ''
  filters.action = ''
  filters.result = ''
  filters.from = ''
  filters.to = ''
  page.value = 1
  void loadEvents()
}

function applyFilters(): void {
  page.value = 1
  selected.value = null
  void loadEvents()
}

async function loadEvents(): Promise<void> {
  loading.value = true
  loadError.value = null
  try {
    const result = await listAuthEvents(query())
    events.value = result.items
    total.value = result.total
    page.value = result.page
    pageSize.value = result.pageSize
  } catch (error) {
    events.value = []
    total.value = 0
    loadError.value = error
  } finally {
    loading.value = false
  }
}

async function loadImportHistory(): Promise<void> {
  if (!canImport.value) return
  importLoading.value = true
  importError.value = null
  try {
    const result = await listImportHistory(importPage.value, importPageSize.value)
    importRows.value = result.items
    importTotal.value = result.total
    importPage.value = result.page
    importPageSize.value = result.pageSize
  } catch (error) {
    importRows.value = []
    importTotal.value = 0
    importError.value = error
  } finally {
    importLoading.value = false
  }
}

function changeImportPage(next: number): void {
  importPage.value = next
  void loadImportHistory()
}

function changeImportPageSize(next: number): void {
  importPageSize.value = next
  importPage.value = 1
  void loadImportHistory()
}

async function exportEvents(): Promise<void> {
  exporting.value = true
  exportError.value = ''
  exportMessage.value = ''
  try {
    const result = await exportAuthEvents(query())
    exportMessage.value = `已导出 ${result.rows.length} 条安全事件；导出字段：${result.fields.join('、')}。`
    ElMessage.success(exportMessage.value)
  } catch (error) {
    exportError.value = platformErrorCopy(error)
    ElMessage.error(exportError.value)
  } finally {
    exporting.value = false
  }
}

function inspect(event: AuthEvent): void {
  selected.value = event
}

function changePage(next: number): void {
  page.value = next
  selected.value = null
  void loadEvents()
}

function changePageSize(next: number): void {
  pageSize.value = next
  page.value = 1
  selected.value = null
  void loadEvents()
}

watch(() => [route.query.import, canImport.value] as const, syncRecoveryQuery, { immediate: true })

function closeRecovery(): void {
  recoveryOpen.value = false
  const query = { ...route.query }
  delete query.import
  void router.replace({ query })
}

onMounted(() => {
  if (!canRead.value) {
    loading.value = false
    return
  }
  void loadEvents()
  void loadImportHistory()
})
</script>

<template>
  <UiPermissionGate permission-key="platform.audit" operation="read">
    <PageShell
      data-testid="system-audit-page"
      title="日志审计与运维"
      description="查阅登录与授权安全事件，按操作人、动作、结果与日期在服务端筛选；导出只包含白名单字段，并记录敏感访问。"
    >
      <template #actions>
        <el-button plain :disabled="loading" @click="loadEvents">刷新</el-button>
        <el-button
          v-if="session.uiCan('platform.audit', 'export') && canRead"
          type="primary"
          plain
          :loading="exporting"
          data-testid="audit-export"
          @click="exportEvents"
        >
          导出安全审计
        </el-button>
      </template>

      <section v-if="!canRead" class="panel" data-testid="audit-forbidden">
        <div class="panel__body">
          <h2 class="panel__title">无权查看审计日志</h2>
          <p class="muted">审计日志包含敏感安全证据，仅授权审计人员可查看。如需访问，请提交授权申请。</p>
        </div>
      </section>

      <template v-else>
        <AuditHealthPanel />

        <section v-if="canInspectAudit" class="panel">
          <div class="panel__header">
            <h2 class="panel__title">访问与授权复核</h2>
            <div>
              <el-button plain :aria-expanded="accessReviewOpen" data-testid="audit-access-review-toggle" @click="toggleAccessReview">访问复核</el-button>
              <el-button plain :aria-expanded="authorizationOpen" data-testid="audit-authorization-events-toggle" @click="toggleAuthorizationEvents">授权事件</el-button>
            </div>
          </div>
          <div v-if="accessReviewOpen" class="panel__body" data-testid="audit-access-review">
            <el-skeleton v-if="accessReviewLoading" :rows="3" animated />
            <p v-if="accessReviewError" role="alert" class="inline-error">{{ accessReviewError }}</p>
            <template v-if="accessReview !== null">
              <p class="muted">生成时间：{{ formatDateTimeInTimezone(accessReview.generatedAt) }}</p>
              <h3 class="panel__title">未使用的高风险绑定</h3>
              <DataTable :columns="highRiskColumns" :rows="accessReview.unusedHighRiskBindings" :total="accessReview.unusedHighRiskBindings.length" :page="1" :page-size="Math.max(1, accessReview.unusedHighRiskBindings.length)" row-key="bindingId" empty-title="没有未使用的高风险绑定" />
              <h3 class="panel__title">职责分离风险</h3>
              <DataTable :columns="sodColumns" :rows="sodRows" :total="sodRows.length" :page="1" :page-size="Math.max(1, sodRows.length)" row-key="riskKey" empty-title="没有职责分离风险" />
            </template>
          </div>
          <DataTable
            v-if="authorizationOpen" data-testid="audit-authorization-events" :columns="columns.filter(column => column.key !== 'actions')" :rows="authorizationRows"
            :total="authorizationTotal" :page="authorizationPage" :page-size="authorizationPageSize" :loading="authorizationLoading" :error="authorizationError || null" empty-title="没有授权事件"
            @update:page="authorizationPage = $event; loadAuthorizationEvents()" @update:page-size="authorizationPageSize = $event; authorizationPage = 1; loadAuthorizationEvents()" @retry="loadAuthorizationEvents"
          />
        </section>

        <section class="panel" data-testid="audit-filters">
          <div class="panel__header">
            <div>
              <h2 class="panel__title">事件筛选</h2>
              <p class="panel__subtitle">筛选在服务端执行，作用于全部审计记录，而不是当前页。</p>
            </div>
            <el-button text @click="resetFilters">清除筛选</el-button>
          </div>
          <SearchPanel
            :model-value="filters"
            :defaults="{ actor: '', action: '', result: '', from: '', to: '' }"
            :whitelist="['actor', 'action', 'result', 'from', 'to']"
            :loading="loading"
            class="audit-filters"
            aria-label="审计事件筛选"
            submit-test-id="audit-filter-apply"
            @query="applyFilters"
            @reset="resetFilters"
          >
            <SearchField label="操作人编号" prop="actor">
              <el-input v-model="filters.actor" data-testid="audit-filter-actor" placeholder="例如 15" clearable />
            </SearchField>
            <SearchField label="动作代码" prop="action">
              <el-input v-model="filters.action" data-testid="audit-filter-action" placeholder="例如 login" clearable />
            </SearchField>
            <SearchField label="结果" prop="result">
              <div class="audit-result-chips" role="group" aria-label="按结果筛选">
                <el-button
                  v-for="option in RESULT_FILTERS"
                  :key="option.value"
                  size="small"
                  class="audit-result-chip"
                  :class="{ 'audit-result-chip--active': filters.result === option.value }"
                  :type="filters.result === option.value ? 'primary' : 'default'"
                  :aria-pressed="filters.result === option.value"
                  :data-testid="`audit-filter-result-${option.value || 'all'}`"
                  @click="filters.result = option.value"
                >
                  {{ option.label }}
                </el-button>
              </div>
            </SearchField>
            <SearchField label="开始日期" prop="from">
              <BusinessDatePicker v-model="filters.from" data-testid="audit-filter-from" placeholder="开始日期" />
            </SearchField>
            <SearchField label="结束日期" prop="to">
              <BusinessDatePicker v-model="filters.to" data-testid="audit-filter-to" placeholder="结束日期" />
            </SearchField>
          </SearchPanel>
        </section>

        <p v-if="exportMessage" class="inline-success" data-testid="audit-export-message">{{ exportMessage }}</p>
        <p v-if="exportError" class="inline-error" role="alert" data-testid="audit-export-error">{{ exportError }}</p>

        <section v-if="loading" class="panel" data-testid="audit-loading">
          <div class="panel__body">
            <el-skeleton :rows="5" animated />
            <span class="visually-hidden">正在加载审计日志</span>
          </div>
        </section>

        <section v-else-if="loadError !== null && isForbidden(loadError)" class="panel" data-testid="audit-forbidden">
          <div class="panel__body">
            <h2 class="panel__title">审计日志不可查看</h2>
            <p class="muted">当前账号没有审计读取权限。审计权限与普通系统管理权限分离，请联系安全管理员。</p>
          </div>
        </section>

        <section v-else-if="loadError !== null" class="panel" data-testid="audit-error">
          <div class="panel__body">
            <h2 class="panel__title">审计日志加载失败</h2>
            <p class="muted">{{ platformErrorCopy(loadError) }}</p>
            <p v-if="errorRequestId" class="muted small">问题反馈编号：<span class="mono">{{ errorRequestId }}</span></p>
            <el-button type="primary" plain @click="loadEvents">重试</el-button>
          </div>
        </section>

        <section v-else-if="isEmpty" class="panel" data-testid="audit-empty">
          <div class="panel__body">
            <h2 class="panel__title">{{ emptyTitle }}</h2>
            <p class="muted">调整操作人、动作、结果或日期后重新筛选。</p>
          </div>
        </section>

        <section v-else class="panel">
          <div class="panel__header">
            <div>
              <h2 class="panel__title">安全审计事件</h2>
              <p class="panel__subtitle">服务端匹配 {{ total }} 条记录；当前页 {{ events.length }} 条。</p>
            </div>
          </div>
          <DataTable
            :columns="columns"
            :rows="rows as unknown as Array<Record<string, unknown>>"
            :total="total"
            :page="page"
            :page-size="pageSize"
            :loading="loading"
            row-key="id"
            :row-test-id="(row) => `audit-row-${row.id}`"
            data-testid="audit-table"
            empty-title="当前筛选下没有审计事件"
            @update:page="changePage"
            @update:page-size="changePageSize"
          >
            <template #cell-timeLabel="{ row }">
              <span class="mono">{{ row.timeLabel }}</span>
            </template>
            <template #cell-resultLabel="{ row }">
              <span class="plain-chip" :class="row.resultTone as string">{{ row.resultLabel }}</span>
            </template>
            <template #cell-requestLabel="{ row }">
              <span class="mono">{{ row.requestLabel }}</span>
            </template>
            <template #cell-actions="{ row }">
              <el-button text size="small" @click="inspect(events.find((entry) => entry.id === row.id) ?? (row as unknown as AuthEvent))">
                查看明细
              </el-button>
            </template>
          </DataTable>
        </section>

        <section v-if="canImport" class="panel" data-testid="import-history">
          <div class="panel__header">
            <div>
              <h2 class="panel__title">导入批次历史</h2>
              <p class="panel__subtitle">来自版本化导入平台的真实任务及逐行结果汇总；预览阶段不写业务数据。</p>
            </div>
            <el-button plain :disabled="importLoading" @click="loadImportHistory">刷新导入历史</el-button>
          </div>

          <p v-if="importError" class="muted" role="alert">{{ platformErrorCopy(importError) }}</p>
          <DataTable
            v-if="!importError"
            :columns="importColumns"
            :rows="importDisplayRows"
            :total="importTotal"
            :page="importPage"
            :page-size="importPageSize"
            :loading="importLoading"
            row-key="id"
            :row-test-id="(row) => `import-history-${row.id}`"
            data-testid="import-history-table"
            empty-title="暂无导入批次"
            @update:page="changeImportPage"
            @update:page-size="changeImportPageSize"
          >
            <template #cell-statusLabel="{ row }">
              <el-tag size="small" :type="importStatusTone(String(row.status))">
                {{ row.statusLabel }}
              </el-tag>
            </template>
            <template #cell-id="{ row }">
              <RouterLink :to="`/system/audit?import=${row.id}`" class="mono">#{{ row.id }}</RouterLink>
            </template>
          </DataTable>
        </section>

        <ImportWizard
          v-if="canImport"
          v-model="recoveryOpen"
          :job-id="recoveryJobId"
          default-type="employees"
          title="恢复导入任务"
          @update:model-value="(open) => { if (!open) closeRecovery() }"
        />

        <FormDialog
          :model-value="selected !== null"
          title="审计事件明细"
          size="md"
          data-testid="audit-detail-dialog"
          confirm-text="关闭"
          @update:model-value="selected = null"
          @confirm="selected = null"
        >
          <div v-if="selected !== null" class="audit-detail">
            <el-descriptions :column="1" border>
              <el-descriptions-item label="发生时间">{{ formatDateTimeInTimezone(selected.occurredAt) }}</el-descriptions-item>
              <el-descriptions-item label="操作人">
                {{ selected.actorUserId === null ? '系统' : `用户 ${selected.actorUserId}` }}
              </el-descriptions-item>
              <el-descriptions-item label="动作">{{ authEventLabel(selected.eventType) }}</el-descriptions-item>
              <el-descriptions-item label="资源">{{ authEventResource(selected.eventType) }}</el-descriptions-item>
              <el-descriptions-item label="结果">{{ authResultLabel(selected.result) }}</el-descriptions-item>
              <el-descriptions-item label="请求编号">
                <span class="mono" data-testid="audit-detail-request-id">{{ selected.requestId ?? '—' }}</span>
              </el-descriptions-item>
              <el-descriptions-item label="事件代码">
                <span class="mono" data-testid="audit-detail-event-code">{{ selected.eventType }}</span>
              </el-descriptions-item>
            </el-descriptions>
            <h3 class="panel__title">上下文</h3>
            <dl v-if="selectedMetadata.length > 0" class="audit-metadata">
              <div v-for="entry in selectedMetadata" :key="entry.label">
                <dt>{{ entry.label }}</dt>
                <dd>{{ entry.value }}</dd>
              </div>
            </dl>
            <p v-else class="muted">该事件没有可展示的上下文字段。</p>
          </div>
        </FormDialog>
      </template>
    </PageShell>
  </UiPermissionGate>
</template>

<style scoped>
.audit-filters {
  padding: 0 16px 16px;
}
.audit-result-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.audit-result-chip {
  height: 28px;
  padding: 0 10px;
  font-size: 12px;
  border-radius: 999px;
}
.audit-detail {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.audit-metadata {
  display: grid;
  gap: 8px;
  margin: 0;
}
.audit-metadata div {
  display: flex;
  gap: 10px;
  font-size: 12px;
}
.audit-metadata dt {
  min-width: 90px;
  color: var(--color-ink-muted);
}
.audit-metadata dd {
  margin: 0;
}
.plain-chip--success {
  color: #146c43;
  background: #e8f6ee;
  border-color: #b7dcc7;
}
.plain-chip--danger {
  color: #a12828;
  background: #fdecec;
  border-color: #efc2c2;
}
.plain-chip--warning {
  color: #8a5a00;
  background: #fff6e5;
  border-color: #ead49f;
}
.plain-chip--muted {
  color: var(--color-ink-muted);
}
.inline-success,
.inline-error {
  padding: 9px 12px;
  margin: 0;
  font-size: 12px;
  border-radius: 7px;
}
.inline-success {
  color: #146c43;
  background: #e8f6ee;
  border: 1px solid #b7dcc7;
}
.inline-error {
  color: #a12828;
  background: #fdecec;
  border: 1px solid #efc2c2;
}
</style>
