<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { errorCopy } from '@/api/errors'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import { todayBusinessDate } from '@/utils/format'
import {
  formatLeaveNumber,
  formatLedgerMinutes,
  getLeaveBalances,
  getLeaveLedger,
  getLeaveSummary,
  LEDGER_ENTRY_LABEL,
  leaveUnitLabel,
  type LeaveBalance,
  type LeaveLedger,
  type LeaveSummary,
  type LeaveTypeOption,
} from '../api'

const props = withDefaults(
  defineProps<{
    types: LeaveTypeOption[]
    balances: LeaveBalance[]
    employmentId?: number | null
    asOf?: string
    canReadLedger?: boolean
    initialMode?: 'balance' | 'ledger' | 'summary'
  }>(),
  { asOf: '', canReadLedger: false, initialMode: 'balance' },
)

const mode = ref<'balance' | 'ledger' | 'summary'>(props.initialMode)
// When employmentId is supplied (including null), the parent owns application.
// Standalone callers use a local draft and must explicitly query/reset it.
const controlled = computed(() => props.employmentId !== undefined)
const subjectDefaults = { employmentId: null }
const subjectDraft = reactive<{ employmentId: number | null }>({ ...subjectDefaults })
const localEmploymentId = ref<number | null>(null)
const selectedEmploymentId = computed(() => controlled.value ? props.employmentId ?? null : localEmploymentId.value)
const pickerDate = todayBusinessDate()
const selectedCode = ref('')
const ledger = ref<LeaveLedger | null>(null)
const ledgerLoading = ref(false)
const ledgerError = ref('')
const summary = ref<LeaveSummary | null>(null)
const summaryLoading = ref(false)
const summaryError = ref('')
const summaryFrom = ref('')
const summaryTo = ref('')
const scopedBalances = ref<LeaveBalance[]>([])
const scopedLoading = ref(false)
const scopedError = ref('')

const localApplied = ref(false)
const visibleBalances = computed(() => {
  if (controlled.value) return selectedEmploymentId.value === null ? [] : props.balances
  // Existing standalone balances may be displayed before any subject query;
  // they are never used to interpret an explicitly selected employee's data.
  return localApplied.value ? scopedBalances.value : props.balances
})
const currentBalance = computed(() =>
  visibleBalances.value.find((balance) => balance.leaveTypeCode === selectedCode.value) ?? null,
)
const context = computed(() => JSON.stringify([
  selectedEmploymentId.value, props.asOf,
  visibleBalances.value.map((balance) => [balance.leaveTypeCode, balance.asOf, balance.standardDayMinutes]),
]))
let scopedSequence = 0
let ledgerSequence = 0
let summarySequence = 0

function clearDetails(): void {
  ledgerSequence += 1
  summarySequence += 1
  ledger.value = null
  summary.value = null
  ledgerLoading.value = false
  summaryLoading.value = false
  ledgerError.value = ''
  summaryError.value = ''
}

watch(context, () => {
  clearDetails()
  if (!visibleBalances.value.some((balance) => balance.leaveTypeCode === selectedCode.value)) {
    selectedCode.value = visibleBalances.value[0]?.leaveTypeCode ?? ''
  }
}, { immediate: true })
watch(selectedCode, () => {
  ledgerSequence += 1
  ledger.value = null
  ledgerLoading.value = false
  ledgerError.value = ''
}, { flush: 'sync' })
watch([summaryFrom, summaryTo], () => {
  summarySequence += 1
  summary.value = null
  summaryLoading.value = false
  summaryError.value = ''
}, { flush: 'sync' })
watch(() => props.employmentId, () => {
  scopedSequence += 1
  scopedBalances.value = []
  scopedLoading.value = false
  scopedError.value = ''
})
onBeforeUnmount(() => {
  scopedSequence += 1
  clearDetails()
})

function applySubject(value: Record<string, unknown>): void {
  const next = typeof value.employmentId === 'number' && Number.isInteger(value.employmentId) && value.employmentId > 0
    ? value.employmentId : null
  subjectDraft.employmentId = next
  localEmploymentId.value = next
  localApplied.value = true
  scopedBalances.value = []
  scopedError.value = ''
  clearDetails()
  scopedSequence += 1
  scopedLoading.value = false
  if (next !== null) void loadScoped()
}

async function loadScoped(): Promise<void> {
  const employmentId = selectedEmploymentId.value
  if (employmentId === null || controlled.value) return
  const requestSequence = ++scopedSequence
  scopedLoading.value = true
  scopedError.value = ''
  scopedBalances.value = []
  try {
    const result = await getLeaveBalances(employmentId)
    if (requestSequence !== scopedSequence || employmentId !== selectedEmploymentId.value) return
    scopedBalances.value = result
  } catch (reason) {
    if (requestSequence !== scopedSequence || employmentId !== selectedEmploymentId.value) return
    scopedError.value = errorCopy(reason)
    scopedBalances.value = []
  } finally {
    if (requestSequence === scopedSequence) scopedLoading.value = false
  }
}

async function loadLedger(): Promise<void> {
  const employmentId = selectedEmploymentId.value
  const balance = currentBalance.value
  if (!props.canReadLedger || employmentId === null || employmentId <= 0 || balance === null) return
  const requestSequence = ++ledgerSequence
  const requestedContext = context.value
  const code = selectedCode.value
  const isCurrent = (): boolean => requestSequence === ledgerSequence && requestedContext === context.value && code === selectedCode.value
  ledgerLoading.value = true
  ledgerError.value = ''
  ledger.value = null
  try {
    const result = await getLeaveLedger(code, balance.standardDayMinutes ?? null, employmentId)
    if (isCurrent()) ledger.value = result
  } catch (reason) {
    if (!isCurrent()) return
    ledgerError.value = errorCopy(reason)
  } finally {
    if (isCurrent()) ledgerLoading.value = false
  }
}

async function loadSummary(): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(summaryFrom.value) || !/^\d{4}-\d{2}-\d{2}$/.test(summaryTo.value)) {
    summaryError.value = '请填写汇总开始日期与结束日期。'
    return
  }
  const requestSequence = ++summarySequence
  const requestedContext = context.value
  const from = summaryFrom.value
  const to = summaryTo.value
  const employmentId = selectedEmploymentId.value
  const isCurrent = (): boolean => requestSequence === summarySequence && requestedContext === context.value
    && from === summaryFrom.value && to === summaryTo.value
  summaryLoading.value = true
  summaryError.value = ''
  summary.value = null
  try {
    const params: Record<string, unknown> = { from, to }
    if (props.asOf) params.as_of = props.asOf
    if (employmentId !== null) params.employment_id = employmentId
    const result = await getLeaveSummary(params)
    if (isCurrent()) summary.value = result
  } catch (reason) {
    if (isCurrent()) summaryError.value = errorCopy(reason)
  } finally {
    if (isCurrent()) summaryLoading.value = false
  }
}

function openLedger(): void {
  mode.value = 'ledger'
  void loadLedger()
}

function openSummary(): void {
  mode.value = 'summary'
  if (summary.value === null && !summaryLoading.value) void loadSummary()
}

function entryLabel(entry: LeaveLedger['entries'][number]): string {
  return LEDGER_ENTRY_LABEL[entry.entryType] ?? entry.entryType
}

function quantityText(entry: LeaveLedger['entries'][number]): string {
  return formatLedgerMinutes(entry.quantityMinutes, ledger.value?.unit ?? 'DAY', ledger.value?.standardDayMinutes ?? null, true)
}

function balanceText(entry: LeaveLedger['entries'][number]): string {
  return formatLedgerMinutes(entry.balanceAfterMinutes, ledger.value?.unit ?? 'DAY', ledger.value?.standardDayMinutes ?? null)
}
</script>

<template>
  <section class="leave-account" aria-label="假期余额与流水">
    <header class="leave-account__header">
      <div>
        <h2 class="leave-account__title">假期余额</h2>
        <p class="leave-account__subtitle">
          余额只能由发放、占用、结算、释放与冲正流水变化。代查看员工余额需具备对应数据范围权限。
        </p>
      </div>
      <div class="leave-account__toolbar">
        <el-button :disabled="!canReadLedger || selectedEmploymentId === null || currentBalance === null" @click="openLedger">查看流水</el-button>
        <el-button @click="openSummary">假期汇总</el-button>
      </div>
    </header>

    <SearchPanel
      v-if="!controlled"
      :model-value="subjectDraft"
      :defaults="subjectDefaults"
      data-testid="leave-balance-subject-search"
      submit-test-id="leave-balance-subject-submit"
      reset-test-id="leave-balance-subject-reset"
      @query="applySubject"
      @reset="applySubject"
    >
      <SearchField label="查看员工" prop="employmentId">
        <EmployeePicker v-model="subjectDraft.employmentId" :as-of="pickerDate" purpose="filter" data-testid="leave-balance-employee" label="选择员工" />
      </SearchField>
    </SearchPanel>

    <el-alert v-if="scopedError" type="error" :closable="false" show-icon :title="scopedError" />

    <div class="leave-account__cards">
      <el-button
        v-for="balance in visibleBalances"
        :key="`${balance.leaveTypeCode}-${balance.leaveTypeId}`"
        class="leave-account__card"
        :class="{ 'leave-account__card--active': selectedCode === balance.leaveTypeCode }"
        :data-testid="`leave-balance-${balance.leaveTypeCode}`"
        @click="selectedCode = balance.leaveTypeCode"
      >
        <span class="leave-account__code">{{ balance.leaveTypeName }}</span>
        <strong>{{ formatLeaveNumber(balance.available) }} {{ leaveUnitLabel(balance.unit) }} 可用</strong>
        <span class="leave-account__meta">
          应享 {{ formatLeaveNumber(balance.entitled) }} · 已用 {{ formatLeaveNumber(balance.used) }} · 待占用 {{ formatLeaveNumber(balance.pending) }}
        </span>
        <span class="leave-account__asof">截至 {{ balance.asOf || asOf || '服务端日期' }}</span>
      </el-button>
    </div>

    <p v-if="visibleBalances.length === 0 && !scopedLoading" class="leave-account__empty">
      服务端未返回假期余额。若已入职，请联系人力资源确认假期账户。
    </p>

    <section v-if="mode === 'ledger'" class="leave-account__panel" aria-label="假期流水">
      <header class="leave-account__panel-header">
        <div>
          <h3>假期流水</h3>
          <p>{{ currentBalance?.leaveTypeName || '所选假别' }} · 截至 {{ ledger?.asOf || asOf || '服务端日期' }}</p>
        </div>
        <el-select v-model="selectedCode" style="width: 160px" @change="loadLedger">
          <el-option v-for="balance in visibleBalances" :key="balance.leaveTypeCode" :label="balance.leaveTypeName" :value="balance.leaveTypeCode" />
        </el-select>
      </header>

      <el-alert v-if="ledgerError" type="error" :closable="false" show-icon :title="ledgerError" />
      <div v-if="ledgerLoading" class="leave-account__state">正在加载流水…</div>
      <p v-else-if="ledger && ledger.entries.length === 0" class="leave-account__state" data-testid="leave-ledger-empty">
        该假别暂无流水记录。
      </p>
      <el-table v-else-if="ledger" :data="ledger.entries" row-key="id" data-testid="leave-ledger-table">
        <el-table-column label="业务日期" prop="businessDate" width="120" />
        <el-table-column label="类型" width="100">
          <template #default="{ row }">{{ entryLabel(row) }}</template>
        </el-table-column>
        <el-table-column label="数量" width="130">
          <template #default="{ row }">{{ quantityText(row) }}</template>
        </el-table-column>
        <el-table-column label="累计余额" width="130">
          <template #default="{ row }">{{ balanceText(row) }}</template>
        </el-table-column>
        <el-table-column label="原因 / 来源" min-width="200">
          <template #default="{ row }">
            {{ row.reason }}
            <span v-if="row.sourceCaseNo" class="mono">{{ row.sourceCaseNo }}</span>
          </template>
        </el-table-column>
      </el-table>
    </section>

    <section v-if="mode === 'summary'" class="leave-account__panel" aria-label="假期汇总">
      <header class="leave-account__panel-header">
        <div>
          <h3>假期汇总</h3>
          <p>按假别、部门与月份汇总授权范围内的真实申请与流水；选择员工后按该员工筛选。</p>
        </div>
        <div class="leave-account__toolbar">
          <el-date-picker v-model="summaryFrom" type="date" value-format="YYYY-MM-DD" placeholder="开始日期" style="width: 145px" />
          <el-date-picker v-model="summaryTo" type="date" value-format="YYYY-MM-DD" placeholder="结束日期" style="width: 145px" />
          <el-button :loading="summaryLoading" @click="loadSummary">汇总</el-button>
        </div>
      </header>

      <el-alert v-if="summaryError" type="error" :closable="false" show-icon :title="summaryError" />
      <div v-if="summaryLoading" class="leave-account__state">正在汇总…</div>
      <p v-else-if="summary && summary.rows.length === 0" class="leave-account__state">
        所选范围内没有请假记录或流水。
      </p>
      <el-table v-else-if="summary" :data="summary.rows" row-key="month" data-testid="leave-summary-table">
        <el-table-column label="月份" prop="month" width="100" />
        <el-table-column label="假别" prop="leaveTypeName" min-width="120" />
        <el-table-column label="部门编号" width="100">
          <template #default="{ row }">{{ row.orgUnitId ?? '全公司' }}</template>
        </el-table-column>
        <el-table-column label="申请额度" width="120">
          <template #default="{ row }">{{ formatLeaveNumber(row.requestedMinutes / 480) }} 天</template>
        </el-table-column>
        <el-table-column label="已结算" width="120">
          <template #default="{ row }">{{ formatLeaveNumber(row.consumedMinutes / 480) }} 天</template>
        </el-table-column>
        <el-table-column label="余额" width="120">
          <template #default="{ row }">{{ formatLeaveNumber(row.balanceMinutes / 480) }} 天</template>
        </el-table-column>
        <el-table-column label="真实单据" min-width="180">
          <template #default="{ row }">
            <span class="mono">{{ (row.caseIds as number[]).slice(0, 3).map((id) => `CASE-${id}`).join('、') }}</span>
          </template>
        </el-table-column>
      </el-table>
    </section>
  </section>
</template>

<style scoped>
.leave-account {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
  background: #fff;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.leave-account__header,
.leave-account__panel-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.leave-account__title,
.leave-account__panel-header h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 680;
}

.leave-account__subtitle,
.leave-account__panel-header p {
  max-width: 720px;
  margin: 4px 0 0;
  color: var(--color-ink-muted);
  font-size: 11.5px;
  line-height: 1.55;
}

.leave-account__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.leave-account__cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 10px;
}

.leave-account__card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  height: auto;
  padding: 12px 14px;
  text-align: left;
  white-space: normal;
}

.leave-account__card--active {
  border-color: var(--color-primary, #1f5f8b);
  box-shadow: 0 0 0 1px var(--color-primary, #1f5f8b);
}

.leave-account__code {
  font-size: 12px;
  font-weight: 620;
}

.leave-account__card strong {
  font-size: 18px;
  font-variant-numeric: tabular-nums;
}

.leave-account__meta,
.leave-account__asof {
  color: var(--color-ink-muted);
  font-size: 10.5px;
}

.leave-account__panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--color-line);
}

.leave-account__state,
.leave-account__empty {
  margin: 0;
  padding: 20px 14px;
  color: var(--color-ink-muted);
  font-size: 12px;
  text-align: center;
  background: var(--color-canvas);
  border: 1px dashed var(--color-line-strong);
  border-radius: 6px;
}
</style>
