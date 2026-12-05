<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ApiError, errorCode, errorCopy } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import LoadingState from '@/components/LoadingState.vue'
import MoneyText from '@/components/MoneyText.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import { todayBusinessDate } from '@/utils/format'
import {
  exportManagementPayslips,
  getManagementPayslip,
  listManagementPayslips,
  listPayrollRuns,
  savePayrollExport,
  type ManagementPayslipDetail,
  type MyPayslip,
  type PayrollRunSummary,
} from '../api'

defineOptions({ name: 'PayrollPayslipsPanel' })

const router = useRouter()
const session = useSessionStore()

const canReadPayslip = computed(() => session.can('payroll.payslip.read'))
const canExport = computed(() => session.uiCan('payroll.run', 'publish') && session.can('payroll.export'))
const canRunRead = computed(() => session.can('payroll.run.read'))

const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')
const errorCodeValue = ref('')
const errorRequestId = ref<string | null>(null)

const payslips = ref<MyPayslip[]>([])
const publishedRuns = ref<PayrollRunSummary[]>([])
const employmentId = ref<number | null>(null)
const runId = ref<number | null>(null)
const period = ref('')
const pickerDate = todayBusinessDate()

const detail = ref<ManagementPayslipDetail | null>(null)
const detailLoading = ref(false)
const detailError = ref('')
const exporting = ref(false)
const exportMessage = ref('')
const exportError = ref('')

const columns: DataTableColumn[] = [
  { key: 'period', label: '工资期间', minWidth: '130px' },
  { key: 'runId', label: '批次', width: '100px' },
  { key: 'employmentId', label: '员工', width: '100px' },
  { key: 'version', label: '工资条版本', width: '110px' },
  { key: 'gross', label: '应发', width: '120px', align: 'right' },
  { key: 'deductions', label: '扣款', width: '120px', align: 'right' },
  { key: 'net', label: '实发', width: '120px', align: 'right' },
  { key: 'publishedAt', label: '发布时间', minWidth: '170px' },
  { key: 'actions', label: '操作', width: '100px', align: 'right' },
]

const runOptions = computed(() => publishedRuns.value.map((run) => ({
  value: run.id,
  label: `${run.period} · 批次 #${run.id} · ${run.employeeCount} 人`,
})))

function capture(reason: unknown): void {
  errorCodeValue.value = errorCode(reason)
  errorRequestId.value = reason instanceof ApiError ? reason.requestId : null
  errorMessage.value =
    reason instanceof ApiError && reason.code === 'FORBIDDEN'
      ? '无权查看管理工资条。当前账号必须具备 payroll.payslip.read，并属于对应工资批次。'
      : errorCopy(reason)
}

async function load(): Promise<void> {
  if (!canReadPayslip.value) {
    loaded.value = true
    return
  }
  if (employmentId.value === null && runId.value === null && period.value === '') {
    // A management payslip query requires an explicit filter. Closing the
    // result set here is safer than issuing a company-wide read.
    payslips.value = []
    loaded.value = true
    errorMessage.value = ''
    return
  }
  loading.value = true
  loaded.value = false
  errorMessage.value = ''
  try {
    payslips.value = await listManagementPayslips({
      employmentId: employmentId.value,
      runId: runId.value,
      period: period.value,
    })
  } catch (reason) {
    payslips.value = []
    capture(reason)
  } finally {
    loading.value = false
    loaded.value = true
  }
}

function resetFilters(): void {
  employmentId.value = null
  runId.value = null
  period.value = ''
  void load()
}

async function loadPublishedRuns(): Promise<void> {
  if (!canRunRead.value) return
  try {
    const page = await listPayrollRuns({ status: 'PUBLISHED' }, 1, 100)
    publishedRuns.value = page.items
  } catch {
    publishedRuns.value = []
  }
}

async function openDetail(row: MyPayslip): Promise<void> {
  detailLoading.value = true
  detailError.value = ''
  detail.value = null
  try {
    detail.value = await getManagementPayslip(row.id)
  } catch (reason) {
    detailError.value = errorCopy(reason)
  } finally {
    detailLoading.value = false
  }
}

async function exportRun(): Promise<void> {
  const id = runId.value
  if (id === null || !canExport.value) return
  exporting.value = true
  exportError.value = ''
  exportMessage.value = ''
  try {
    const file = await exportManagementPayslips(id)
    savePayrollExport(file)
    exportMessage.value = `已导出 ${file.filename}；隐藏字段标记为 HIDDEN，不写入 0。`
  } catch (reason) {
    exportError.value = errorCopy(reason)
  } finally {
    exporting.value = false
  }
}

function publishedAtLabel(value: string | null): string {
  return value === null ? '—' : value.slice(0, 10)
}

function openRun(): void {
  if (runId.value === null) return
  void router.push(`/payroll/runs/${runId.value}?tab=payslips`)
}

// The picker, batch and period are drafts; @query/@reset on the search panel
// are the only paths that load, so editing a field never issues a request.

onMounted(() => {
  void loadPublishedRuns()
  void load()
})
</script>

<template>
  <section class="panel payroll-payslips" data-testid="payroll-payslips-panel">
    <div class="panel__header">
      <div>
        <h2 class="panel__title">管理工资条</h2>
        <p class="panel__subtitle">
          仅显示已发布工资条；查询必须指定员工、批次或期间。金额按字段策略返回，缺失时显示隐藏说明而不是 0。
        </p>
      </div>
      <el-button :disabled="loading" @click="load">刷新</el-button>
    </div>

    <section v-if="!canReadPayslip" class="payroll-payslips__state" role="alert" data-testid="payroll-payslip-forbidden">
      <h2>无管理工资条权限</h2>
      <p>当前账号缺少 payroll.payslip.read 能力，页面不会请求任何工资条。</p>
    </section>

    <template v-else>
      <SearchPanel
        :model-value="{ employmentId, runId, period }"
        :defaults="{ employmentId: null, runId: null, period: '' }"
        :whitelist="['employmentId', 'runId', 'period']"
        :loading="loading"
        aria-label="管理工资条筛选"
        data-testid="payroll-payslip-filters"
        @query="load"
        @reset="resetFilters"
      >
        <SearchField label="员工" prop="employmentId">
          <EmployeePicker v-model="employmentId" :as-of="pickerDate" data-testid="payroll-payslip-employee" label="筛选工资条员工" />
        </SearchField>
        <SearchField label="已发布批次" prop="runId">
          <el-select v-model="runId" clearable placeholder="全部已发布批次" data-testid="payroll-payslip-run">
            <el-option v-for="option in runOptions" :key="option.value" :value="option.value" :label="option.label" />
          </el-select>
        </SearchField>
        <SearchField label="期间" prop="period">
          <el-input v-model="period" placeholder="例如 2026-11" data-testid="payroll-payslip-period" />
        </SearchField>
      </SearchPanel>
      <div class="payroll-payslips__actions">
        <el-button :disabled="runId === null" data-testid="payroll-payslip-open-run" @click="openRun">打开批次</el-button>
        <el-button v-if="canExport" :disabled="runId === null || exporting" :loading="exporting" data-testid="payroll-payslip-export" @click="exportRun">
          导出批次工资条
        </el-button>
      </div>

      <p v-if="exportMessage" class="payroll-payslips__success" role="status" data-testid="payroll-payslip-export-success">{{ exportMessage }}</p>
      <p v-if="exportError" class="payroll-payslips__error" role="alert" data-testid="payroll-payslip-export-error">{{ exportError }}</p>

      <ErrorState
        v-if="errorMessage !== ''"
        title="工资条暂时无法加载"
        :description="errorMessage"
        :code="errorCodeValue"
        :request-id="errorRequestId"
        @retry="load"
      />
      <LoadingState v-else-if="loading" :rows="4" label="正在加载管理工资条" />

      <template v-else>
        <EmptyState
          v-if="employmentId === null && runId === null && period === ''"
          title="请选择查询条件"
          description="管理工资条不会默认显示本人或公司全员；请先选择员工、已发布批次或期间。"
        />
        <EmptyState
          v-else-if="payslips.length === 0"
          title="没有符合条件的已发布工资条"
          description="只有已经发布的工资条会被返回；未发布或不在授权批次内的记录不会显示。"
        />
        <DataTable
          v-else
          :columns="columns"
          :rows="payslips as unknown as Array<Record<string, unknown>>"
          :total="payslips.length"
          :page="1"
          :page-size="Math.max(1, payslips.length)"
          row-key="id"
          data-testid="payroll-payslip-table"
          empty-title="没有符合条件的已发布工资条"
        >
          <template #cell-runId="{ row }">批次 #{{ row.runId }}</template>
          <template #cell-employmentId="{ row }">员工 #{{ row.employmentId }}</template>
          <template #cell-version="{ row }">v{{ row.version }}</template>
          <template #cell-gross="{ row }">
            <MoneyText v-if="row.grossCents !== undefined" :cents="Number(row.grossCents)" size="sm" />
            <span v-else class="payroll-payslips__masked">已按字段权限隐藏</span>
          </template>
          <template #cell-deductions="{ row }">
            <MoneyText v-if="row.deductionsCents !== undefined" :cents="Number(row.deductionsCents)" size="sm" />
            <span v-else class="payroll-payslips__masked">已按字段权限隐藏</span>
          </template>
          <template #cell-net="{ row }">
            <MoneyText v-if="row.netCents !== undefined" :cents="Number(row.netCents)" size="sm" tone="strong" />
            <span v-else class="payroll-payslips__masked">已按字段权限隐藏</span>
          </template>
          <template #cell-publishedAt="{ row }">{{ publishedAtLabel(row.publishedAt as string | null) }}</template>
          <template #cell-actions="{ row }">
            <el-button text size="small" @click="openDetail(row as unknown as MyPayslip)">明细</el-button>
          </template>
        </DataTable>
      </template>

      <FormDrawer
        :model-value="detail !== null || detailLoading || detailError !== ''"
        title="管理工资条明细"
        size="md"
        data-testid="payroll-payslip-detail"
        @update:model-value="(open: boolean) => { if (!open) { detail = null; detailError = '' } }"
      >
        <p v-if="detailLoading" role="status">正在加载工资条明细…</p>
        <p v-else-if="detailError !== ''" role="alert">{{ detailError }}</p>
        <template v-else-if="detail !== null">
          <p>期间：{{ detail.period ?? '—' }} · 批次 #{{ detail.runId }} · 员工 #{{ detail.employmentId }}</p>
          <el-table :data="detail.lines" data-testid="payroll-payslip-lines">
            <el-table-column prop="itemCode" label="项目编码" />
            <el-table-column prop="category" label="类别" />
            <el-table-column prop="unit" label="单位" />
            <el-table-column label="金额">
              <template #default="{ row }">
                <MoneyText :cents="Number(row.amountCents)" size="sm" />
              </template>
            </el-table-column>
          </el-table>
        </template>
      </FormDrawer>
    </template>
  </section>
</template>

<style scoped>
.payroll-payslips {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.payroll-payslips__filters {
  display: grid;
  grid-template-columns: minmax(220px, 1.2fr) minmax(220px, 1.2fr) minmax(150px, 0.8fr) auto auto;
  gap: 12px;
  align-items: end;
  padding: 0 16px;
}

.payroll-payslips__filters label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
}

.payroll-payslips__state {
  margin: 0 16px 16px;
  padding: 20px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
}

.payroll-payslips__state h2 {
  margin: 0 0 6px;
  font-size: 16px;
}

.payroll-payslips__state p {
  margin: 0;
  color: #475569;
  font-size: 12px;
}

.payroll-payslips__masked {
  color: #64748b;
  font-size: 11.5px;
}

.payroll-payslips__success,
.payroll-payslips__error {
  margin: 0 16px;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 12px;
}

.payroll-payslips__success {
  color: #166534;
  background: #f0fdf4;
  border: 1px solid #bbf7d0;
}

.payroll-payslips__error {
  color: #b91c1c;
  background: #fef2f2;
  border: 1px solid #fecaca;
}
</style>
