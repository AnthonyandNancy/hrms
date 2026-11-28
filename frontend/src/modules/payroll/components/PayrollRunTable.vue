<script setup lang="ts">
import { computed } from 'vue'
import { formatBusinessDate } from '@/utils/format'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import MoneyText from '@/components/MoneyText.vue'
import {
  PAYROLL_STATUS_LABELS,
  payrollRunTypeLabel,
  payrollStage,
  payrollStageTone,
  type PayrollRunSummary,
} from '../api'

const props = withDefaults(
  defineProps<{
    runs: PayrollRunSummary[]
    loading?: boolean
    total?: number
    page?: number
    pageSize?: number
  }>(),
  {
    loading: false,
    total: 0,
    page: 1,
    pageSize: 20,
  },
)

const emit = defineEmits<{
  open: [run: PayrollRunSummary]
  'page-change': [page: number]
  'page-size-change': [pageSize: number]
}>()

const totalPages = computed(() => Math.max(1, Math.ceil(props.total / Math.max(1, props.pageSize))))

const columns: DataTableColumn[] = [
  { key: 'period', label: '期间', minWidth: '150px' },
  { key: 'runType', label: '批次类型', minWidth: '110px' },
  { key: 'status', label: '阶段', minWidth: '150px' },
  { key: 'employeeSummary', label: '明细状态', width: '110px' },
  { key: 'employeeCount', label: '人数', width: '90px', align: 'right' },
  { key: 'grossCents', label: '应发合计', width: '120px', align: 'right' },
  { key: 'deductionsCents', label: '扣款合计', width: '120px', align: 'right' },
  { key: 'netCents', label: '实发合计', width: '120px', align: 'right' },
  { key: 'payDate', label: '发放日', width: '120px' },
  { key: 'actions', label: '操作', width: '100px', align: 'right' },
]

function asRun(row: Record<string, unknown>): PayrollRunSummary {
  return row as unknown as PayrollRunSummary
}

function moneyOrNull(value: number | undefined): number | null {
  return value === undefined ? null : value
}

function rowTestId(row: Record<string, unknown>): string {
  return `payroll-run-${String(row.id)}`
}

function changePage(next: number): void {
  emit('page-change', next)
}

function changePageSize(next: number): void {
  emit('page-size-change', next)
}
</script>

<template>
  <section class="panel payroll-runs" data-testid="payroll-run-table">
    <div class="panel__header payroll-runs__header">
      <div>
        <h2 class="panel__title">工资批次</h2>
        <p class="panel__subtitle">只显示当前账号所属的批次；金额为服务端整数分，仅在渲染时格式化。</p>
      </div>
      <span class="plain-chip">共 {{ total }} 批</span>
    </div>

    <DataTable
      :columns="columns"
      :rows="runs as unknown as Array<Record<string, unknown>>"
      :total="total"
      :page="page"
      :page-size="pageSize"
      :loading="loading"
      row-key="id"
      :row-test-id="rowTestId"
      empty-title="没有匹配的工资批次"
      @update:page="changePage"
      @update:page-size="changePageSize"
    >
      <template #toolbar>
        <span class="payroll-runs__page-status">第 {{ page }} / {{ totalPages }} 页</span>
      </template>

      <template #cell-period="{ row }">
        <el-button link type="primary" class="payroll-runs__link" @click="emit('open', asRun(row))">
          {{ row.period }}
        </el-button>
        <span class="payroll-runs__period-note">{{ payrollRunTypeLabel(asRun(row).runType) }}</span>
      </template>

      <template #cell-runType="{ row }">{{ payrollRunTypeLabel(asRun(row).runType) }}</template>

      <template #cell-status="{ row }">
        <span class="payroll-runs__stage" :data-tone="payrollStageTone(payrollStage(asRun(row).status))">
          {{ payrollStage(asRun(row).status) }}
        </span>
        <span class="payroll-runs__status">{{ PAYROLL_STATUS_LABELS[asRun(row).status] }}</span>
      </template>

      <template #cell-employeeSummary="{ row }">
        <span class="payroll-runs__count">{{ asRun(row).employeeCount }} 人</span>
      </template>

      <template #cell-grossCents="{ row }">
        <MoneyText v-if="asRun(row).grossCents !== undefined" :cents="moneyOrNull(asRun(row).grossCents)" size="sm" />
        <span v-else class="payroll-runs__masked">已按字段权限隐藏</span>
      </template>

      <template #cell-deductionsCents="{ row }">
        <MoneyText
          v-if="asRun(row).deductionsCents !== undefined"
          :cents="moneyOrNull(asRun(row).deductionsCents)"
          size="sm"
        />
        <span v-else class="payroll-runs__masked">已按字段权限隐藏</span>
      </template>

      <template #cell-netCents="{ row }">
        <MoneyText
          v-if="asRun(row).netCents !== undefined"
          :cents="moneyOrNull(asRun(row).netCents)"
          size="sm"
          tone="strong"
        />
        <span v-else class="payroll-runs__masked">已按字段权限隐藏</span>
      </template>

      <template #cell-payDate="{ row }">{{ formatBusinessDate(asRun(row).payDate) }}</template>

      <template #cell-actions="{ row }">
        <el-button link type="primary" @click="emit('open', asRun(row))">打开详情</el-button>
      </template>
    </DataTable>
  </section>
</template>

<style scoped>
.payroll-runs__header {
  align-items: flex-start;
}

.payroll-runs__page-status {
  color: var(--color-muted);
  font-size: 12px;
}

.payroll-runs__link {
  font-weight: 600;
}

.payroll-runs__period-note,
.payroll-runs__status {
  display: block;
  margin-top: 2px;
  color: var(--color-muted);
  font-size: 11.5px;
}

.payroll-runs__count {
  font-variant-numeric: tabular-nums;
}

.payroll-runs__stage {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 600;
}

.payroll-runs__stage[data-tone='draft'] {
  color: #475569;
  background: #eef2f7;
}

.payroll-runs__stage[data-tone='submitted'] {
  color: #92400e;
  background: #fef3c7;
}

.payroll-runs__stage[data-tone='approved'] {
  color: #1e40af;
  background: #dbeafe;
}

.payroll-runs__stage[data-tone='published'] {
  color: #166534;
  background: #dcfce7;
}

.payroll-runs__stage[data-tone='cancelled'] {
  color: #7f1d1d;
  background: #fee2e2;
}

.payroll-runs__masked {
  color: var(--color-muted);
  font-size: 11.5px;
}
</style>
