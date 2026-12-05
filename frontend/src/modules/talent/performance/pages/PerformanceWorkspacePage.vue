<script setup lang="ts">
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import { computed, onMounted, ref } from 'vue'
import { ApiError, errorCode, errorCopy } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import LoadingState from '@/components/LoadingState.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import PerformanceBonusMappingDialog from '../components/PerformanceBonusMappingDialog.vue'
import { DISPLAY_CODES, translate } from '@/shared/display/dictionary'
import {
  createPerformanceCycle,
  listPerformanceCycles,
  performanceCycleStage,
  type PerformanceCycleSummary,
} from '../api'

defineOptions({ name: 'PerformanceWorkspacePage' })

const session = useSessionStore()

const canRead = computed(() => session.can('performance.cycle.read'))
const canManage = computed(() => session.can('performance.cycle.manage'))
const canMapBonus = computed(() => session.can('performance.result.publish'))

const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')
const errorRequestId = ref<string | null>(null)
const errorCodeValue = ref('')

const cycles = ref<PerformanceCycleSummary[]>([])
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const partial = ref(false)
const bonusDialogOpen = ref(false)

const statusFilter = ref('')
const nameFilter = ref('')
const searchModel = ref<Record<string, unknown>>({ name: '', status: '' })
const createOpen = ref(false)
const createSaving = ref(false)
const createError = ref('')
const cycleForm = ref({ name: '', periodFrom: '', periodTo: '' })

const STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: '全部状态' },
  { value: DISPLAY_CODES.performanceCycleStatus.draft, label: translate('talent', 'performanceCycleStatus', DISPLAY_CODES.performanceCycleStatus.draft).label },
  { value: DISPLAY_CODES.performanceCycleStatus.active, label: translate('talent', 'performanceCycleStatus', DISPLAY_CODES.performanceCycleStatus.active).label },
  { value: DISPLAY_CODES.performanceCycleStatus.scoring, label: translate('talent', 'performanceCycleStatus', DISPLAY_CODES.performanceCycleStatus.scoring).label },
  { value: DISPLAY_CODES.performanceCycleStatus.published, label: translate('talent', 'performanceCycleStatus', DISPLAY_CODES.performanceCycleStatus.published).label },
]

const cycleColumns: DataTableColumn[] = [
  { key: 'name', label: '周期名称', minWidth: '160px' },
  { key: 'period', label: '考核期间', minWidth: '180px' },
  { key: 'stage', label: '状态', width: '120px' },
  { key: 'participants', label: '参与人数', width: '100px', align: 'right' },
  { key: 'submitted', label: '已提交', width: '100px', align: 'right' },
  { key: 'progress', label: '进度', minWidth: '150px' },
  { key: 'actions', label: '操作', width: '110px' },
]

const filtersActive = computed(() => statusFilter.value !== '' || nameFilter.value.trim() !== '')
const showEmpty = computed(
  () => loaded.value && !loading.value && errorMessage.value === '' && cycles.value.length === 0,
)
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))
const createFormModel = computed<Record<string, unknown>>(() => ({
  name: cycleForm.value.name,
  periodFrom: cycleForm.value.periodFrom,
  periodTo: cycleForm.value.periodTo,
}))

function captureError(reason: unknown): void {
  errorCodeValue.value = errorCode(reason)
  if (reason instanceof ApiError) {
    errorRequestId.value = reason.requestId
    errorMessage.value =
      reason.code === 'FORBIDDEN'
        ? '无权读取绩效周期。请确认已获得 performance.cycle.read 能力，并且当前账号在授权范围内。'
        : reason.message || errorCopy(reason)
  } else {
    errorRequestId.value = null
    errorMessage.value = reason instanceof Error ? reason.message : '绩效工作台暂时无法加载。'
  }
}

async function load(): Promise<void> {
  if (!canRead.value) {
    loaded.value = true
    return
  }

  loading.value = true
  loaded.value = false
  errorMessage.value = ''
  errorRequestId.value = null
  errorCodeValue.value = ''
  partial.value = false

  try {
    const result = await listPerformanceCycles(
      { status: statusFilter.value, q: nameFilter.value },
      page.value,
      pageSize.value,
    )
    cycles.value = result.items
    page.value = result.page
    pageSize.value = result.pageSize
    total.value = result.total
    partial.value = result.partial
  } catch (reason) {
    cycles.value = []
    total.value = 0
    captureError(reason)
  } finally {
    loading.value = false
    loaded.value = true
  }
}

function applyFilters(): void {
  const name = typeof searchModel.value.name === 'string' ? searchModel.value.name : ''
  const status = typeof searchModel.value.status === 'string' ? searchModel.value.status : ''
  nameFilter.value = name
  statusFilter.value = status
  page.value = 1
  void load()
}

function clearFilters(): void {
  searchModel.value = { name: '', status: '' }
  nameFilter.value = ''
  statusFilter.value = ''
  page.value = 1
  void load()
}

function resetFilters(): void {
  clearFilters()
}

function changePage(next: number): void {
  if (next < 1 || next > totalPages.value) return
  page.value = next
  void load()
}

function changePageSize(next: number): void {
  pageSize.value = next
  page.value = 1
  void load()
}

function periodLabel(cycle: PerformanceCycleSummary): string {
  return `${cycle.periodFrom} 至 ${cycle.periodTo}`
}

function stageTone(cycle: PerformanceCycleSummary): string {
  const stage = performanceCycleStage(cycle)
  switch (stage) {
    case '草稿':
      return 'draft'
    case '进行中':
      return 'active'
    case '评分中':
      return 'scoring'
    case '已结束':
      return 'published'
    default:
      return 'active'
  }
}

function openCreateCycle(): void {
  createError.value = ''
  cycleForm.value = { name: '', periodFrom: '', periodTo: '' }
  createOpen.value = true
}

async function submitCreateCycle(): Promise<void> {
  createError.value = ''
  const form = cycleForm.value

  if (form.name.trim() === '' || form.periodFrom === '' || form.periodTo === '') {
    createError.value = '请填写周期名称、开始日期和结束日期。'
    return
  }
  if (form.periodTo <= form.periodFrom) {
    createError.value = '结束日期必须晚于开始日期。'
    return
  }

  createSaving.value = true
  try {
    await createPerformanceCycle(form)
    createOpen.value = false
    page.value = 1
    await load()
  } catch (reason) {
    createError.value = errorCopy(reason)
  } finally {
    createSaving.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <UiPermissionGate permission-key="talent.performance" operation="read">
    <div class="performance-workspace" data-page="performance-workspace">
      <header class="performance-workspace__header">
        <div>
          <p class="performance-workspace__breadcrumb">人才 · 绩效考核</p>
          <h1 class="performance-workspace__title">绩效考核工作台</h1>
          <p class="performance-workspace__description">
            按周期查看参与人数、已提交评估与完成进度。进入周期详情可为直接下属评分；最终等级与结果发布由服务端计算和控制。
          </p>
        </div>
        <div class="performance-workspace__header-actions">
          <el-button
            v-if="session.uiCan('talent.performance', 'publish') && canMapBonus"
            data-testid="performance-bonus-mapping-open"
            @click="bonusDialogOpen = true"
          >
            绩效奖金映射
          </el-button>
          <el-button
            v-if="session.uiCan('talent.performance', 'create') && canManage"
            type="primary"
            data-testid="performance-cycle-create"
            @click="openCreateCycle"
          >
            创建周期
          </el-button>
          <el-button :disabled="loading" @click="load">
            刷新
          </el-button>
        </div>
      </header>

      <section v-if="!canRead" class="performance-workspace__state" role="alert" data-testid="performance-forbidden">
        <h2>无权访问绩效考核</h2>
        <p>当前账号缺少 performance.cycle.read 能力，页面不会发起任何绩效周期读取请求。</p>
      </section>

      <template v-else>
        <SearchPanel
          v-model="searchModel"
          :defaults="{ name: '', status: '' }"
          :whitelist="['name', 'status']"
          :loading="loading"
          aria-label="绩效周期筛选"
          data-testid="performance-filters"
          @query="applyFilters"
          @reset="resetFilters"
        >
          <SearchField label="周期名称" prop="name">
            <el-input
              v-model="searchModel.name as string"
              type="text"
              maxlength="120"
              placeholder="例如 2026"
              data-testid="performance-name-filter"
            />
          </SearchField>
          <SearchField label="状态" prop="status">
            <el-select v-model="searchModel.status as string" data-testid="performance-status-filter">
              <el-option
                v-for="option in STATUS_OPTIONS"
                :key="option.value"
                :value="option.value"
                :label="option.label"
              />
            </el-select>
          </SearchField>
        </SearchPanel>

        <ErrorState
          v-if="errorMessage !== ''"
          title="绩效考核工作台暂时无法加载"
          :description="errorMessage"
          :code="errorCodeValue"
          :request-id="errorRequestId"
          @retry="load"
        />
        <LoadingState v-else-if="loading" :rows="6" label="正在加载绩效周期" />

        <template v-else>
          <p v-if="partial" class="performance-workspace__partial" role="status" data-testid="performance-partial">
            部分数据：服务端标记本次绩效周期投影不完整，页面只展示已返回的周期，不会补造行或人数。
          </p>

          <EmptyState
            v-if="showEmpty"
            :title="filtersActive ? '当前筛选没有绩效周期' : '还没有绩效周期'"
            :description="
              filtersActive
                ? '没有匹配该名称或状态的周期。清除筛选后可查看当前账号范围内的全部周期。'
                : '人力资源创建绩效周期后，这里会展示参与人数、提交进度与周期状态。'
            "
            :action-label="filtersActive ? '清除筛选' : undefined"
            @action="clearFilters"
          />

          <section v-else class="panel performance-table-panel" aria-label="绩效周期列表">
            <header class="panel__header">
              <div>
                <h2 class="panel__title">绩效周期</h2>
                <p class="panel__subtitle">共 {{ total }} 个周期 · 进度 = 已提交评估 / 参与人数（服务端聚合）</p>
              </div>
            </header>
            <div class="panel__body panel__body--flush">
              <DataTable
                :columns="cycleColumns"
                :rows="cycles as unknown as Array<Record<string, unknown>>"
                :total="total"
                :page="page"
                :page-size="pageSize"
                row-key="id"
                :row-test-id="(row) => `performance-cycle-${String(row.id)}`"
                data-testid="performance-cycle-table"
                empty-title="还没有绩效周期"
                @update:page="changePage"
                @update:page-size="changePageSize"
              >
                <template #cell-name="{ row }">{{ row.name }}</template>
                <template #cell-period="{ row }">
                  <span data-testid="performance-cycle-period">{{ periodLabel(row as unknown as PerformanceCycleSummary) }}</span>
                </template>
                <template #cell-stage="{ row }">
                  <span class="performance-stage" :data-tone="stageTone(row as unknown as PerformanceCycleSummary)">
                    {{ performanceCycleStage(row as unknown as PerformanceCycleSummary) }}
                  </span>
                </template>
                <template #cell-participants="{ row }">{{ row.participantCount }} 人</template>
                <template #cell-submitted="{ row }">{{ row.submittedCount }} 人</template>
                <template #cell-progress="{ row }">
                  <div class="performance-progress" :aria-label="`完成进度 ${String(row.progress)}%`">
                    <span class="performance-progress__bar" :style="{ width: `${Math.min(100, Math.max(0, Number(row.progress)))}%` }" />
                    <span class="performance-progress__text">{{ row.progress }}%</span>
                  </div>
                </template>
                <template #cell-actions="{ row }">
                  <router-link
                    class="performance-table__link"
                    :to="`/performance/cycles/${(row as unknown as PerformanceCycleSummary).id}`"
                    data-testid="performance-open-cycle"
                  >
                    查看详情
                  </router-link>
                </template>
              </DataTable>
            </div>
            <footer class="panel__footer performance-pagination">
              <span>第 {{ page }} / {{ totalPages }} 页 · 每页 {{ pageSize }} 条</span>
              <div class="performance-pagination__actions">
                <el-button size="small" :disabled="page <= 1 || loading" @click="changePage(page - 1)">上一页</el-button>
                <el-button size="small" :disabled="page >= totalPages || loading" @click="changePage(page + 1)">下一页</el-button>
              </div>
            </footer>
          </section>
        </template>
      </template>

      <FormDialog
        v-model="createOpen"
        title="创建绩效周期"
        size="sm"
        :confirm-loading="createSaving"
        data-testid="performance-cycle-create-dialog"
      >
        <BusinessForm :model="createFormModel" :columns="1" @submit="submitCreateCycle">
          <BusinessField label="周期名称 *" prop="name">
            <el-input v-model="cycleForm.name" data-testid="performance-cycle-name" maxlength="120" placeholder="例如 2026 年度绩效" />
          </BusinessField>
          <BusinessField label="开始日期" prop="periodFrom">
            <BusinessDatePicker v-model="cycleForm.periodFrom" data-testid="performance-cycle-from" aria-label="周期开始日期" placeholder="选择周期开始日期" />
          </BusinessField>
          <BusinessField label="结束日期" prop="periodTo">
            <BusinessDatePicker v-model="cycleForm.periodTo" data-testid="performance-cycle-to" aria-label="周期结束日期" placeholder="选择周期结束日期" />
          </BusinessField>
          <p v-if="createError" class="performance-create-form__error" role="alert" data-testid="performance-cycle-create-error">{{ createError }}</p>
        </BusinessForm>
        <template #footer>
          <el-button @click="createOpen = false">取消</el-button>
          <el-button type="primary" :loading="createSaving" data-testid="performance-cycle-create-submit" @click="submitCreateCycle">创建</el-button>
        </template>
      </FormDialog>
      <PerformanceBonusMappingDialog v-if="canMapBonus" v-model="bonusDialogOpen" />
    </div>
  </UiPermissionGate>
</template>

<style scoped>
.performance-create-form {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-1);
}

.performance-create-form__error {
  grid-column: 1 / -1;
  margin: 0;
  color: var(--v25-danger);
  font-size: var(--v25-font-size-small);
}

.performance-workspace {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-4);
}

.performance-workspace__breadcrumb {
  margin: 0;
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
  letter-spacing: 0.08em;
}

.performance-workspace__title {
  margin: var(--v25-space-1) 0 0;
  font-size: var(--v25-font-size-title);
}

.performance-workspace__description {
  max-width: 760px;
  margin: var(--v25-space-2) 0 0;
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-body);
  line-height: 1.65;
}

.performance-workspace__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--v25-space-4);
}

.performance-workspace__header-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--v25-space-2);
}

.performance-workspace__state {
  padding: var(--v25-space-4);
  border: 1px solid var(--v25-danger-soft);
  border-radius: var(--v25-radius-card);
  background: var(--v25-danger-soft);
  color: var(--v25-danger);
}

.performance-workspace__state h2 {
  margin: 0 0 var(--v25-space-1);
  font-size: var(--v25-font-size-body);
}

.performance-workspace__state p {
  margin: 0;
  font-size: var(--v25-font-size-small);
}

.performance-workspace__partial {
  margin: 0;
  padding: var(--v25-space-2) var(--v25-space-3);
  border: 1px solid var(--v25-info-soft);
  border-radius: var(--v25-radius-card);
  background: var(--v25-info-soft);
  color: var(--v25-info);
  font-size: var(--v25-font-size-small);
}

.performance-stage {
  display: inline-flex;
  padding: 2px var(--v25-space-2);
  border-radius: 999px;
  background: var(--v25-surface-muted);
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
  font-weight: 600;
}

.performance-stage[data-tone='active'] {
  background: var(--v25-info-soft);
  color: var(--v25-info);
}

.performance-stage[data-tone='scoring'] {
  background: var(--v25-warning-soft);
  color: var(--v25-warning);
}

.performance-stage[data-tone='published'] {
  background: var(--v25-success-soft);
  color: var(--v25-success);
}

.performance-progress {
  position: relative;
  min-width: 110px;
  height: 16px;
  border-radius: 999px;
  background: var(--v25-surface-muted);
  overflow: hidden;
}

.performance-progress__bar {
  display: block;
  height: 100%;
  background: var(--v25-info-soft);
}

.performance-progress__text {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--v25-font-size-small);
  font-weight: 600;
  color: var(--v25-text);
}

.performance-table__link {
  border: 0;
  background: none;
  color: var(--v25-info);
  font-size: var(--v25-font-size-small);
  cursor: pointer;
}

.performance-pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--v25-space-3);
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}

.performance-pagination__actions {
  display: flex;
  gap: var(--v25-space-2);
}
</style>
