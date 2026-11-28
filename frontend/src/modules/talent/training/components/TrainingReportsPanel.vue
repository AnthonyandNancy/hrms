<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ApiError, errorCode, errorCopy } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import { formatMoney } from '@/utils/format'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import LoadingState from '@/components/LoadingState.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import { businessDate, listReports, trainingActionErrorCopy, type TrainingReport } from '../api'

defineOptions({ name: 'TrainingReportsPanel' })

const session = useSessionStore()
const canRead = computed(() => session.can('training.report.read'))
const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')
const errorCodeValue = ref('')
const errorRequestId = ref<string | null>(null)
const rows = ref<TrainingReport[]>([])

const columns: DataTableColumn[] = [
  { key: 'plan', label: '计划', minWidth: '220px' },
  { key: 'year', label: '年度', width: '80px' },
  { key: 'budget', label: '预算', minWidth: '120px' },
  { key: 'cost', label: '成本', minWidth: '120px' },
  { key: 'courseSession', label: '课程/场次', width: '110px' },
  { key: 'enrollmentCompletion', label: '报名/完成', width: '110px' },
  { key: 'completionRate', label: '完成率', width: '100px' },
  { key: 'examPass', label: '考试通过', minWidth: '140px' },
  { key: 'studyMinutes', label: '学时', width: '110px' },
  { key: 'feedback', label: '反馈', width: '80px' },
  { key: 'averageRating', label: '平均评分', width: '100px' },
]

const empty = computed(
  () => loaded.value && !loading.value && errorMessage.value === '' && rows.value.length === 0,
)

function captureError(reason: unknown): void {
  errorCodeValue.value = errorCode(reason)
  errorRequestId.value = reason instanceof ApiError ? reason.requestId : null
  errorMessage.value =
    reason instanceof ApiError && reason.code === 'FORBIDDEN'
      ? '无权读取培训报表。请确认已获得 training.report.read 能力。'
      : trainingActionErrorCopy(reason) || errorCopy(reason)
}

async function load(): Promise<void> {
  if (!canRead.value) {
    loaded.value = true
    return
  }

  loading.value = true
  loaded.value = false
  errorMessage.value = ''
  try {
    rows.value = await listReports(null, businessDate())
  } catch (reason) {
    rows.value = []
    captureError(reason)
  } finally {
    loading.value = false
    loaded.value = true
  }
}

function rate(bps: number): string {
  return `${(bps / 100).toFixed(2)}%`
}

onMounted(load)
</script>

<template>
  <section class="training-panel" data-testid="training-reports-panel">
    <header class="training-panel__header">
      <div>
        <h2>培训报表</h2>
        <p>按计划实时聚合报名、完成、考试通过、学时与反馈；比率以基点返回并在页面格式化。</p>
      </div>
      <p class="training-panel__meta">报表中心保留培训类型入口，本 Tab 只展示同一真实聚合。</p>
    </header>

    <section v-if="!canRead" class="training-panel__forbidden" role="alert" data-testid="training-reports-forbidden">
      <h3>无权查看培训报表</h3>
      <p>当前账号缺少 training.report.read 能力，不会发起报表读取。</p>
    </section>
    <template v-else>
      <LoadingState v-if="loading" :rows="4" label="正在加载培训报表" />
      <ErrorState
        v-else-if="errorMessage !== ''"
        title="培训报表暂时无法加载"
        :description="errorMessage"
        :code="errorCodeValue"
        :request-id="errorRequestId"
        @retry="load"
      />
      <EmptyState
        v-else-if="empty"
        title="还没有培训计划报表"
        description="报表只统计真实计划、课程、场次与报名；没有数据时保持为空。"
      />
      <DataTable
        v-else
        :columns="columns"
        :rows="rows as unknown as Array<Record<string, unknown>>"
        :total="rows.length"
        :page="1"
        :page-size="Math.max(1, rows.length)"
        row-key="planId"
        :row-test-id="(row) => `training-report-row-${String(row.planId)}`"
        data-testid="training-reports-table"
        empty-title="还没有培训计划报表"
      >
        <template #cell-plan="{ row }">{{ row.code }} · {{ row.title }}</template>
        <template #cell-budget="{ row }">{{ formatMoney(Number(row.budgetCents)) }}</template>
        <template #cell-cost="{ row }">{{ formatMoney(Number(row.trainingCostCents)) }}</template>
        <template #cell-courseSession="{ row }">{{ row.courseCount }} / {{ row.sessionCount }}</template>
        <template #cell-enrollmentCompletion="{ row }">{{ row.enrolledCount }} / {{ row.completedCount }}</template>
        <template #cell-completionRate="{ row }">{{ rate(Number(row.completionRateBps)) }}</template>
        <template #cell-examPass="{ row }">{{ row.examPassCount }} · {{ rate(Number(row.examPassRateBps)) }}</template>
        <template #cell-studyMinutes="{ row }">{{ row.studyMinutesTotal }} 分钟</template>
        <template #cell-averageRating="{ row }">{{ rate(Number(row.averageFeedbackRatingBps)) }}</template>
      </DataTable>
    </template>
  </section>
</template>

<style scoped>
.training-panel { display: flex; flex-direction: column; gap: 12px; }
.training-panel__header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.training-panel__header h2 { margin: 0 0 4px; font-size: 15px; color: #0f172a; }
.training-panel__header p { margin: 0; color: #64748b; font-size: 12px; line-height: 1.6; }
.training-panel__meta { margin: 0; color: #64748b; font-size: 12px; }
.training-panel__table-wrap { overflow-x: auto; border: 1px solid #e2e8f0; border-radius: 10px; }
.training-panel__table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.training-panel__table th, .training-panel__table td { padding: 9px 11px; text-align: left; border-bottom: 1px solid #e2e8f0; white-space: nowrap; }
.training-panel__table th { background: #f8fafc; color: #64748b; font-weight: 600; }
.training-panel__forbidden { padding: 20px; border: 1px solid #fecaca; border-radius: 10px; background: #fef2f2; color: #991b1b; }
.training-panel__forbidden h3 { margin: 0 0 6px; font-size: 14px; }
.training-panel__forbidden p { margin: 0; font-size: 12px; }
</style>
