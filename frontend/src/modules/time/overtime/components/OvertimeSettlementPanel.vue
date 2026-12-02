<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import { computed, ref } from 'vue'
import { ApiError, errorCopy } from '@/api/errors'
import {
  formatMinutes,
  settleOvertimeRecord,
  stableSubmissionKey,
  type OvertimeRequest,
  type StableSubmissionKey,
} from '../api'

/**
 * Per-record settlement action. The backend's unique overtime_record_id is the
 * authority for single settlement; this UI only offers a method once and
 * surfaces ALREADY_SETTLED / PAYROLL_PERIOD_FROZEN as server errors.
 */
const props = defineProps<{
  requests: OvertimeRequest[]
  canSettle: boolean
}>()

const emit = defineEmits<{
  settled: [message: string]
  error: [message: string]
}>()

const SETTLEMENT_COLUMNS: DataTableColumn[] = [
  { key: 'employee', label: '员工', minWidth: '140px' },
  { key: 'businessDate', label: '业务日期', width: '120px' },
  { key: 'confirmedMinutes', label: '确认分钟', width: '110px' },
  { key: 'payroll', label: '工资期间', width: '130px' },
  { key: 'settlement', label: '结算', minWidth: '240px' },
]

const activeRecordId = ref<number | null>(null)
/** The frozen flag and record belong to the row being settled. */
const frozenPeriod = ref(false)
const activeRequest = ref<OvertimeRequest | null>(null)
const method = ref<'PAY' | 'TIMEOFF'>('TIMEOFF')
const reason = ref('')
const submitting = ref(false)
const validation = ref('')
const serverError = ref<{ message: string; frozen: boolean } | null>(null)
const submissionKey = ref<StableSubmissionKey | null>(null)

const candidates = computed(() =>
  props.requests.filter((request) =>
    request.overtimeRecordId !== null
    && request.settlementMethod === null
    && request.status === 'CONFIRMED',
  ),
)

function start(request: OvertimeRequest): void {
  if (!props.canSettle || request.overtimeRecordId === null) return
  activeRecordId.value = request.overtimeRecordId
  activeRequest.value = request
  frozenPeriod.value = request.payrollPeriodFrozen === true
  // TIMEOFF is the safe default; PAY remains an explicit choice and is
  // disabled when the server marked the target payroll period frozen.
  method.value = 'TIMEOFF'
  reason.value = ''
  validation.value = ''
  serverError.value = null
  submissionKey.value = null
}

function cancel(): void {
  if (submitting.value) return
  activeRecordId.value = null
  activeRequest.value = null
  reason.value = ''
  validation.value = ''
  serverError.value = null
}

function confirmSettle(): void {
  const request = activeRequest.value
  if (request === null) return
  void settle(request)
}

async function settle(request: OvertimeRequest): Promise<void> {
  if (!props.canSettle || request.overtimeRecordId === null) return
  if (reason.value.trim().length < 3) {
    validation.value = '结算原因至少需要 3 个字符。'
    return
  }
  validation.value = ''
  serverError.value = null
  const payload = {
    overtime_record_id: request.overtimeRecordId,
    method: method.value,
    reason: reason.value.trim(),
  }
  submissionKey.value = stableSubmissionKey(submissionKey.value, 'overtime-settlement', payload)
  submitting.value = true
  try {
    const settlement = await settleOvertimeRecord(
      { recordId: request.overtimeRecordId, method: method.value, reason: reason.value.trim() },
      submissionKey.value.key,
    )
    emit('settled', `加班记录已结算为${settlement.method === 'PAY' ? '折算加班费' : '调休'}。`)
    activeRecordId.value = null
    submissionKey.value = null
  } catch (caught) {
    const frozen = caught instanceof ApiError
    && (caught.serverReason === 'PAYROLL_PERIOD_FROZEN' || caught.details.reason === 'PAYROLL_PERIOD_FROZEN')
    serverError.value = {
      message: frozen
        ? '该工资期间已冻结，折算加班费被拒绝；当前仅可选择调休。'
        : errorCopy(caught),
      frozen,
    }
    emit('error', serverError.value.message)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section class="overtime-settlement-panel" data-testid="overtime-settlement-actions" aria-labelledby="overtime-settlement-title">
    <header class="overtime-settlement-panel__header">
      <div>
        <h2 id="overtime-settlement-title">待结算加班</h2>
        <p>每条加班记录只能结算一次；不同方式再次结算由服务端返回 409 ALREADY_SETTLED。</p>
      </div>
      <span class="overtime-settlement-panel__badge">{{ candidates.length }} 条</span>
    </header>

    <p v-if="!props.canSettle" class="overtime-settlement-panel__empty" role="status">当前账号没有加班结算权限。</p>
    <p v-else-if="candidates.length === 0" class="overtime-settlement-panel__empty" data-testid="overtime-settlement-empty" role="status">
      暂无待结算加班记录。
    </p>
    <DataTable
      v-else
      :columns="SETTLEMENT_COLUMNS"
      :rows="candidates as unknown as Array<Record<string, unknown>>"
      :total="candidates.length"
      :page="1"
      :page-size="Math.max(1, candidates.length)"
      row-key="overtimeRecordId"
      :row-test-id="(row) => `overtime-record-row-${String(row.overtimeRecordId)}`"
      data-testid="overtime-settlement-table"
      empty-title="暂无待结算加班记录"
    >
      <template #cell-employee="{ row }">
        {{ row.employeeName ?? row.employeeNo ?? `#${String(row.employmentId)}` }}
      </template>
      <template #cell-businessDate="{ row }">{{ row.businessDate }}</template>
      <template #cell-confirmedMinutes="{ row }">{{ formatMinutes(Number(row.confirmedMinutes)) }}</template>
      <template #cell-payroll="{ row }">
        {{ row.payrollPeriodFrozen === true ? '已冻结（仅调休）' : '未冻结' }}
      </template>
      <template #cell-settlement="{ row }">
        <el-button
          size="small"
          :data-testid="`overtime-settle-${String(row.overtimeRecordId)}`"
          @click="start(row as unknown as OvertimeRequest)"
        >
          结算
        </el-button>
      </template>
    </DataTable>

    <FormDialog
      :model-value="activeRecordId !== null"
      title="加班结算"
      size="sm"
      :data-testid="activeRecordId !== null ? `overtime-settlement-dialog-${String(activeRecordId)}` : 'overtime-settlement-dialog'"
      @update:model-value="(open: boolean) => { if (!open) cancel() }"
    >
      <BusinessForm v-if="activeRecordId !== null" :model="({ method, reason } as unknown as Record<string, unknown>)" :columns="1">
        <BusinessField label="结算方式" prop="method">
          <el-select v-model="method" :data-testid="`overtime-settlement-method-${String(activeRecordId)}`">
            <el-option value="TIMEOFF" label="调休" />
            <el-option value="PAY" label="折算加班费" :disabled="frozenPeriod" />
          </el-select>
        </BusinessField>
        <BusinessField label="结算原因" prop="reason">
          <el-input
            v-model="reason"
            :data-testid="`overtime-settlement-reason-${String(activeRecordId)}`"
            maxlength="255"
            placeholder="例如：本月选择调休"
          />
        </BusinessField>
      </BusinessForm>
      <p v-if="validation" class="overtime-settlement-panel__error" role="alert">{{ validation }}</p>
      <p v-if="serverError" class="overtime-settlement-panel__error" role="alert">
        {{ serverError.message }}
        <span v-if="serverError.frozen">（仅调休，不再计薪）</span>
      </p>
      <template #footer>
        <el-button size="small" :disabled="submitting" @click="cancel">取消</el-button>
        <el-button
          type="primary"
          size="small"
          :disabled="submitting"
          :data-testid="activeRecordId !== null ? `overtime-settlement-confirm-${String(activeRecordId)}` : 'overtime-settlement-confirm'"
          @click="confirmSettle()"
        >
          {{ submitting ? '结算中…' : '确认结算' }}
        </el-button>
      </template>
    </FormDialog>
  </section>
</template>

<style scoped>
.overtime-settlement-panel {
  display: grid;
  gap: 12px;
  padding: 16px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
}

.overtime-settlement-panel__header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
}

.overtime-settlement-panel__header h2 {
  margin: 0;
  font-size: 16px;
}

.overtime-settlement-panel__header p {
  margin: 4px 0 0;
  color: #64748b;
  font-size: 11.5px;
}

.overtime-settlement-panel__badge {
  padding: 3px 8px;
  color: #1d4ed8;
  font-size: 11px;
  background: #eff6ff;
  border-radius: 999px;
}

.overtime-settlement-panel__empty {
  margin: 0;
  padding: 14px;
  color: #64748b;
  font-size: 12px;
  background: #f8fafc;
  border-radius: 7px;
}

.overtime-settlement-panel__form {
  display: grid;
  gap: 5px;
  min-width: 190px;
}

.overtime-settlement-panel__form label {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 10.5px;
}

.overtime-settlement-panel__actions {
  display: flex;
  gap: 6px;
}

.overtime-settlement-panel__error {
  margin: 0;
  color: #b91c1c;
  font-size: 11px;
  line-height: 1.5;
}
</style>
