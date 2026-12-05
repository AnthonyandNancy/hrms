<script setup lang="ts">
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { computed, onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import PageShell from '@/shared/ui/PageShell.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import { useSessionStore } from '@/stores/session'
import { formatBusinessDate, formatDateTimeInTimezone } from '@/utils/format'
import {
  errorCopy,
  isForbidden,
  listMyWorkflowTasks,
  listWorkflowCases,
  type WorkflowCaseStatus,
  type WorkflowCaseSummary,
  type WorkflowCaseView,
  type WorkflowTask,
} from '../workflow/api'
import {
  caseTypeLabel,
  effectStatusLabel,
  slaStateLabel,
  slaStateTone,
  workflowNodeLabel,
  workflowStatusLabel,
  workflowStatusTone,
} from '../labels'
import WorkflowTemplatePanel from '../workflow/components/WorkflowTemplatePanel.vue'

type ViewKey = WorkflowCaseView | 'templates'

const session = useSessionStore()
const canRead = computed(() => session.can('workflow.case.read'))

const loading = ref(true)
const loadError = ref<unknown>(null)
const cases = ref<WorkflowCaseSummary[]>([])
const tasks = ref<WorkflowTask[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const partial = ref(false)
const partialReason = ref('')

const defaultSearch = { status: '' as WorkflowCaseStatus | '', type: '', businessDate: '' }
/** Draft edited by the filter controls; it never triggers a request itself. */
const searchDraft = reactive({ ...defaultSearch })
/** Applied snapshot read by the list, pagination and the header copy. */
const filters = reactive<{ view: ViewKey; status: WorkflowCaseStatus | ''; type: string; businessDate: string }>({
  view: 'my_approvals',
  ...defaultSearch,
})

const STATUS_FILTERS: Array<{ value: WorkflowCaseStatus | ''; label: string }> = [
  { value: '', label: '全部状态' },
  { value: 'DRAFT', label: '草稿' },
  { value: 'SUBMITTED', label: '已提交' },
  { value: 'IN_REVIEW', label: '审批中' },
  { value: 'APPROVED', label: '已通过' },
  { value: 'REJECTED', label: '已驳回' },
  { value: 'WITHDRAWN', label: '已撤回' },
  { value: 'CANCELLED', label: '已取消' },
]

const CASE_TYPES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'LEAVE_REQUEST', label: '请假申请' },
  { value: 'ATTENDANCE_CORRECTION', label: '考勤更正' },
  { value: 'TRAVEL_REQUEST', label: '出差申请' },
  { value: 'ONBOARDING', label: '入职办理' },
  { value: 'PROBATION_CONFIRM', label: '转正办理' },
  { value: 'ASSIGNMENT_CHANGE', label: '调岗/调部门' },
  { value: 'TERMS_CHANGE', label: '雇佣条款变更' },
  { value: 'CONTRACT_RENEW', label: '合同续签' },
  { value: 'OFFBOARD', label: '离职办理' },
  { value: 'REHIRE', label: '返聘办理' },
  { value: 'NOTICE_APPROVAL', label: '公告审批' },
  { value: 'PAYROLL_APPROVAL', label: '薪资审批' },
  { value: 'REQUISITION_APPROVAL', label: '招聘需求审批' },
  { value: 'OFFER_APPROVAL', label: 'Offer 审批' },
  { value: 'PERFORMANCE_APPEAL', label: '绩效申诉' },
]

/**
 * The four final business views. There is no "all visible" shortcut: broader
 * administrative reading belongs in filters or the template tab, not in a
 * fifth queue that silently changes the data scope.
 */
const VIEWS: ReadonlyArray<{ key: ViewKey; label: string }> = [
  { key: 'my_approvals', label: '我的待办' },
  { key: 'my_requests', label: '我发起的' },
  { key: 'my_decided', label: '我审批的' },
  { key: 'my_cc', label: '抄送我的' },
  { key: 'templates', label: '模板设置' },
]

const templatesView = computed(() => filters.view === 'templates')

const emptyCopy = computed(() => {
  if (filters.view === 'my_approvals') return '当前没有指派给你的待办审批。'
  if (filters.view === 'my_decided') return '你还没有提交过审批决定。'
  if (filters.view === 'my_requests') return '你还没有发起过审批事项。'
  if (filters.view === 'my_cc') return '当前没有抄送给你的审批案例。'
  return '当前条件下没有审批案例。'
})

const columns = computed<DataTableColumn[]>(() => [
  { key: 'caseNo', label: '案例编号', minWidth: '170px' },
  { key: 'type', label: '事项类型', width: '120px' },
  { key: 'title', label: '申请主题', minWidth: '180px' },
  { key: 'requester', label: '申请人', width: '130px' },
  { key: 'status', label: '申请状态', width: '100px' },
  { key: 'effect', label: '生效状态', width: '110px' },
  { key: 'currentNode', label: '当前环节', width: '130px' },
  { key: 'assignee', label: '当前处理人', width: '130px' },
  { key: 'sla', label: '时限', width: '110px' },
  { key: 'dueAt', label: '截止时间', width: '150px' },
  { key: 'actions', label: '操作', width: '90px' },
])

const taskByCaseId = computed(() => {
  const map = new Map<number, WorkflowTask>()
  for (const task of tasks.value) map.set(task.caseId, task)
  return map
})

const rows = computed(() =>
  cases.value.map((item) => {
    const task = taskByCaseId.value.get(item.id)
    return {
      ...item,
      caseNo: item.caseNo,
      type: item.type,
      title: item.title,
      requester: item.requesterDisplayName ?? '未命名申请人',
      assignee: item.currentAssigneeDisplayName ?? (item.currentAssigneeUserId === null ? '—' : '未命名处理人'),
      duty: task ?? null,
    }
  }),
)

const isEmpty = computed(() => !loading.value && loadError.value === null && cases.value.length === 0)

function statusTone(code: string): string {
  return `plain-chip--${workflowStatusTone(code)}`
}

function effectTone(code: string): string {
  if (code === 'APPLIED') return 'plain-chip--success'
  if (code === 'FAILED') return 'plain-chip--danger'
  if (code === 'NONE') return 'plain-chip--muted'
  return 'plain-chip--info'
}

function taskFor(row: Record<string, unknown>): WorkflowTask | null {
  const task = row.duty
  return task !== null && typeof task === 'object' ? (task as WorkflowTask) : null
}

function slaFor(row: Record<string, unknown>): { label: string; tone: string } {
  const task = taskFor(row)
  if (task === null) return { label: '非当前待办', tone: 'plain-chip--muted' }
  return { label: slaStateLabel(task.slaState), tone: `plain-chip--${slaStateTone(task.slaState)}` }
}

function dueFor(row: Record<string, unknown>): string {
  const task = taskFor(row)
  return task?.dueAt ? formatDateTimeInTimezone(task.dueAt) : '—'
}

function currentNode(row: Record<string, unknown>): string {
  const key = typeof row.currentNodeKey === 'string' ? row.currentNodeKey : ''
  return key === '' ? '已结束' : workflowNodeLabel(key)
}

async function loadCases(): Promise<void> {
  if (filters.view === 'templates') {
    loading.value = false
    loadError.value = null
    partial.value = false
    cases.value = []
    tasks.value = []
    total.value = 0
    return
  }

  loading.value = true
  loadError.value = null
  partial.value = false
  partialReason.value = ''
  try {
    const result = await listWorkflowCases({
      page: page.value,
      pageSize: pageSize.value,
      view: filters.view,
      status: filters.status,
      type: filters.type,
      businessDate: filters.businessDate,
    })
    cases.value = result.items
    total.value = result.total
    await loadTasks()
  } catch (error) {
    loadError.value = error
    cases.value = []
    total.value = 0
    tasks.value = []
  } finally {
    loading.value = false
  }
}

async function loadTasks(): Promise<void> {
  // Only "my_cc" and "my_requests"/"my_decided" have no task semantics. The
  // pending queue is enriched with the real SLA rows from /v1/tasks/my.
  if (filters.view !== 'my_approvals') {
    tasks.value = []
    return
  }

  try {
    tasks.value = await listMyWorkflowTasks()
  } catch (error) {
    tasks.value = []
    partial.value = true
    partialReason.value = isForbidden(error)
      ? '个人待办时限暂不可见，列表中的时限列仅显示已获取的数据。'
      : '个人待办时限加载失败，列表中的时限列可能不完整。'
  }
}

function retry(): void {
  void loadCases()
}

function applyFilters(): void {
  page.value = 1
  void loadCases()
}

function changePage(next: number): void {
  page.value = next
  void loadCases()
}

function changePageSize(next: number): void {
  pageSize.value = next
  page.value = 1
  void loadCases()
}

function changeView(view: ViewKey): void {
  filters.view = view
  applyFilters()
}

/** Query and reset are the only paths that load; both apply the whole draft. */
function querySearch(value: Record<string, unknown>): void {
  applySearch(value)
}

function resetSearch(value: Record<string, unknown>): void {
  applySearch(value)
}

function applySearch(value: Record<string, unknown>): void {
  filters.status = (typeof value.status === 'string' ? value.status : '') as WorkflowCaseStatus | ''
  filters.type = typeof value.type === 'string' ? value.type : ''
  filters.businessDate = typeof value.businessDate === 'string' ? value.businessDate : ''
  Object.assign(searchDraft, {
    status: filters.status,
    type: filters.type,
    businessDate: filters.businessDate,
  })
  applyFilters()
}

onMounted(() => {
  if (!canRead.value) {
    loading.value = false
    loadError.value = null
    return
  }
  void loadCases()
})
</script>

<template>
  <UiPermissionGate permission-key="platform.workflow" operation="read">
    <PageShell
      data-testid="workflow-center-page"
      title="审批流程中心"
      description="我的待办、我发起的、我审批的与抄送我的四个业务视图；时限来自当前审批任务，申请状态与生效状态分别展示。"
    >
      <section v-if="!canRead" class="panel" data-testid="workflow-forbidden">
        <div class="panel__body">
          <h2 class="panel__title">无权查看审批流程</h2>
          <p class="muted">当前账号没有审批流程查看权限。如需处理审批，请联系系统管理员授予流程查看能力。</p>
        </div>
      </section>

      <template v-else>
        <section class="panel" data-testid="workflow-filters">
          <div class="panel__header">
            <div>
              <h2 class="panel__title">审批工作台</h2>
              <p class="panel__subtitle">“我的待办”只返回服务端指派给我的待办；查看申请人/处理人显示名由服务端投影返回。</p>
            </div>
            <el-button v-if="!templatesView" plain :loading="loading" @click="retry">刷新</el-button>
          </div>
          <div class="workspace-filters">
            <div class="workspace-filter-tabs" role="group" aria-label="案例范围">
              <el-button
                v-for="view in VIEWS"
                :key="view.key"
                native-type="button"
                text
                class="workspace-filter-tab"
                :class="{ 'workspace-filter-tab--active': filters.view === view.key }"
                :aria-pressed="filters.view === view.key"
                :data-testid="`workflow-view-${view.key}`"
                @click="changeView(view.key)"
              >
                {{ view.label }}
              </el-button>
            </div>
            <SearchPanel
              v-if="!templatesView"
              :model-value="searchDraft"
              :defaults="defaultSearch"
              :loading="loading"
              submit-test-id="workflow-filter-apply"
              reset-test-id="workflow-filter-reset"
              class="workspace-filter-search"
              @query="querySearch"
              @reset="resetSearch"
            >
              <SearchField label="状态" prop="status">
                <el-select v-model="searchDraft.status" data-testid="workflow-status-filter" placeholder="全部状态">
                  <el-option
                    v-for="option in STATUS_FILTERS"
                    :key="option.value"
                    :value="option.value"
                    :label="option.label"
                    :data-testid="`workflow-status-${option.value || 'all'}`"
                  />
                </el-select>
              </SearchField>
              <SearchField label="类型" prop="type">
                <el-select v-model="searchDraft.type" data-testid="workflow-type-filter" placeholder="全部类型">
                  <el-option value="" label="全部" data-testid="workflow-type-all" />
                  <el-option
                    v-for="type in CASE_TYPES"
                    :key="type.value"
                    :value="type.value"
                    :label="type.label"
                    :data-testid="`workflow-type-${type.value}`"
                  />
                </el-select>
              </SearchField>
              <SearchField label="业务日期" prop="businessDate">
                <BusinessDatePicker
                  v-model="searchDraft.businessDate"
                  data-testid="workflow-business-date"
                  aria-label="业务日期"
                  placeholder="按业务日期筛选"
                />
              </SearchField>
            </SearchPanel>
          </div>
        </section>

        <WorkflowTemplatePanel v-if="templatesView" />

        <template v-else>
          <p v-if="partial" class="inline-warning" data-testid="workflow-partial">
            {{ partialReason }}
          </p>

          <section v-if="loading" class="panel" data-testid="workflow-loading">
            <div class="panel__body">
              <el-skeleton :rows="5" animated />
              <span class="visually-hidden">正在加载审批案例</span>
            </div>
          </section>

          <section
            v-else-if="loadError !== null && isForbidden(loadError)"
            class="panel"
            data-testid="workflow-forbidden"
          >
            <div class="panel__body">
              <h2 class="panel__title">无权查看这些审批案例</h2>
              <p class="muted">案例可能不在你的数据范围内，或流程查看权限已被收回。请联系系统管理员确认授权范围。</p>
            </div>
          </section>

          <section v-else-if="loadError !== null" class="panel" data-testid="workflow-error">
            <div class="panel__body">
              <h2 class="panel__title">审批案例加载失败</h2>
              <p class="muted">{{ errorCopy(loadError) }}</p>
              <el-button type="primary" plain @click="retry">重试</el-button>
            </div>
          </section>

          <section v-else-if="isEmpty" class="panel" data-testid="workflow-empty">
            <div class="panel__body">
              <h2 class="panel__title">{{ emptyCopy }}</h2>
              <p class="muted">可以切换视图或调整状态与事项类型后重试。</p>
            </div>
          </section>

          <section v-else class="panel">
            <div class="panel__header">
              <div>
                <h2 class="panel__title">审批案例</h2>
                <p class="panel__subtitle">共 {{ total }} 条可见案例；业务日期 {{ filters.businessDate === '' ? '不限' : formatBusinessDate(filters.businessDate) }}。</p>
              </div>
            </div>
            <DataTable
              :columns="columns"
              :rows="rows as unknown as Array<Record<string, unknown>>"
              :total="total"
              :page="page"
              :page-size="pageSize"
              :row-test-id="(row) => `workflow-case-row-${row.id}`"
              data-testid="workflow-case-table"
              empty-title="当前条件下没有审批案例"
              @update:page="changePage"
              @update:page-size="changePageSize"
            >
              <template #cell-caseNo="{ row }">
                <span class="mono">{{ row.caseNo }}</span>
              </template>
              <template #cell-type="{ row }">
                {{ caseTypeLabel(String(row.type)) }}
              </template>
              <template #cell-title="{ row }">
                <span>{{ row.title }}</span>
              </template>
              <template #cell-requester="{ row }">
                <span>{{ row.requester }}</span>
              </template>
              <template #cell-status="{ row }">
                <span class="plain-chip" :class="statusTone(String(row.applicationStatus))">
                  {{ workflowStatusLabel(String(row.applicationStatus)) }}
                </span>
              </template>
              <template #cell-effect="{ row }">
                <span class="plain-chip" :class="effectTone(String(row.effectStatus))">
                  {{ effectStatusLabel(String(row.effectStatus)) }}
                </span>
              </template>
              <template #cell-currentNode="{ row }">
                {{ currentNode(row as unknown as Record<string, unknown>) }}
              </template>
              <template #cell-assignee="{ row }">
                {{ row.assignee }}
              </template>
              <template #cell-sla="{ row }">
                <span class="plain-chip" :class="slaFor(row as unknown as Record<string, unknown>).tone">
                  {{ slaFor(row as unknown as Record<string, unknown>).label }}
                </span>
              </template>
              <template #cell-dueAt="{ row }">
                {{ dueFor(row as unknown as Record<string, unknown>) }}
              </template>
              <template #cell-actions="{ row }">
                <RouterLink
                  :to="`/workflow/cases/${row.id}`"
                  class="workspace-link"
                  :data-testid="`workflow-case-link-${row.id}`"
                >
                  查看详情
                </RouterLink>
              </template>
            </DataTable>
          </section>
        </template>
      </template>
    </PageShell>
  </UiPermissionGate>
</template>

<style scoped>
.workspace-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 0 16px 16px;
}
.workspace-filter-tabs {
  display: inline-flex;
  flex-wrap: wrap;
  padding: 3px;
  background: var(--color-canvas);
  border: 1px solid var(--color-line);
  border-radius: 8px;
}
.workspace-filter-tab {
  height: auto;
  padding: 6px 12px;
  margin-left: 0;
  color: var(--color-ink-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: 6px;
}
.workspace-filter-tab--active {
  color: var(--color-brand-deep, #0f4956);
  font-weight: 650;
  background: #fff;
  box-shadow: 0 1px 3px rgb(14 55 65 / 12%);
}
.workspace-filter-group {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
}
.workspace-filter-label {
  margin-right: 3px;
  color: var(--color-ink-muted);
  font-size: 11px;
  font-weight: 600;
}
.workspace-filter-chip {
  height: auto;
  padding: 4px 9px;
  margin-left: 0;
  color: var(--color-ink-secondary);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
  background: var(--color-canvas);
  border: 1px solid var(--color-line);
  border-radius: 999px;
}
.workspace-filter-chip--active {
  color: var(--color-brand-deep, #0f4956);
  background: #eaf4f7;
  border-color: #a8d2dc;
}
.workspace-filter-date {
  display: inline-flex;
  align-items: center;
  margin: 0;
}
.workspace-filter-button {
  height: 28px;
  padding: 4px 10px;
  font-size: 11px;
}
.workspace-link {
  color: var(--color-brand);
  font-size: 12px;
  text-decoration: none;
}
.workspace-link:hover,
.workspace-link:focus-visible {
  text-decoration: underline;
}
.plain-chip--success {
  color: #146c43;
  background: #e8f6ee;
  border-color: #b7dcc7;
}
.plain-chip--warning {
  color: #8a5a00;
  background: #fff6e5;
  border-color: #ead49f;
}
.plain-chip--danger {
  color: #a12828;
  background: #fdecec;
  border-color: #efc2c2;
}
.plain-chip--info {
  color: #0f5466;
  background: #eaf4f7;
  border-color: #c4dde4;
}
.plain-chip--muted {
  color: var(--color-ink-muted);
}
.inline-warning {
  padding: 9px 12px;
  margin: 0;
  color: #8a5a00;
  font-size: 12px;
  background: #fff6e5;
  border: 1px solid #ead49f;
  border-radius: 7px;
}
</style>
