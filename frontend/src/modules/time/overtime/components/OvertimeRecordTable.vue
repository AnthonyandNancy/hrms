<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import { computed, ref } from 'vue'
import { ApiError, errorCopy } from '@/api/errors'
import { formatBusinessDate } from '@/utils/format'
import {
  SETTLEMENT_METHOD_LABELS,
  overtimeStatusLabel,
  recordNextStep,
  settleOvertimeRecord,
  stableSubmissionKey,
  type OvertimeRecord,
  type StableSubmissionKey,
} from '../api'

const props = withDefaults(
  defineProps<{
    records: OvertimeRecord[]
    canSettle: boolean
    loading?: boolean
    error?: string
  }>(),
  {
    loading: false,
    error: '',
  },
)

const emit = defineEmits<{
  settled: [method: 'PAY' | 'TIMEOFF']
}>()

const RECORD_COLUMNS: DataTableColumn[] = [
  { key: 'businessDate', label: '业务日期', width: '120px' },
  { key: 'minutes', label: '确认分钟', minWidth: '150px' },
  { key: 'status', label: '状态', width: '100px' },
  { key: 'settlement', label: '结算', width: '120px' },
  { key: 'nextStep', label: '下一步', minWidth: '260px' },
]

const activeRecordId = ref<number | null>(null)
const method = ref<'PAY' | 'TIMEOFF'>('TIMEOFF')
const reason = ref('')
const submitting = ref(false)
const validationMessage = ref('')
const serverError = ref<string | null>(null)
const submissionKey = ref<StableSubmissionKey | null>(null)

const methodOptions = [
  { value: 'TIMEOFF' as const, label: SETTLEMENT_METHOD_LABELS.TIMEOFF },
  { value: 'PAY' as const, label: SETTLEMENT_METHOD_LABELS.PAY },
]

const hasRecords = computed(() => props.records.length > 0)

function minutesLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest} 分钟`
  if (rest === 0) return `${hours} 小时`
  return `${hours} 小时 ${rest} 分钟`
}

function startSettle(record: OvertimeRecord): void {
  activeRecordId.value = record.id
  method.value = 'TIMEOFF'
  reason.value = ''
  validationMessage.value = ''
  serverError.value = null
  submissionKey.value = null
}

function cancelSettle(): void {
  if (submitting.value) return
  activeRecordId.value = null
  reason.value = ''
  validationMessage.value = ''
}

async function confirmSettle(record: OvertimeRecord): Promise<void> {
  serverError.value = null
  if (reason.value.trim().length < 3) {
    validationMessage.value = '结算原因至少需要 3 个字符。'
    return
  }
  validationMessage.value = ''
  const payload = {
    overtime_record_id: record.id,
    method: method.value,
    reason: reason.value.trim(),
  }
  submissionKey.value = stableSubmissionKey(submissionKey.value, 'overtime-settlement', payload)

  submitting.value = true
  try {
    await settleOvertimeRecord(
      { recordId: record.id, method: method.value, reason: reason.value.trim() },
      submissionKey.value.key,
    )
    emit('settled', method.value)
    activeRecordId.value = null
    reason.value = ''
    submissionKey.value = null
  } catch (reasonValue) {
    serverError.value =
      reasonValue instanceof ApiError
        ? `${errorCopy(reasonValue)}${reasonValue.requestId ? ` 请求编号：${reasonValue.requestId}` : ''}`
        : errorCopy(reasonValue)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section class="overtime-records" aria-labelledby="overtime-records-title" data-testid="overtime-records">
    <header class="overtime-records__header">
      <div>
        <h3 id="overtime-records-title">已确认加班记录</h3>
        <p class="overtime-records__muted">每条记录只能结算一次：调休或折算加班费，二选一。</p>
      </div>
      <span class="overtime-records__count">{{ props.records.length }} 条</span>
    </header>

    <p v-if="props.error" class="overtime-records__error" role="alert">{{ props.error }}</p>

    <p v-if="!hasRecords && !props.loading" class="overtime-records__empty" role="status">
      暂无加班记录。确认加班申请后，服务端会生成可结算记录。
    </p>

    <DataTable
      v-else
      :columns="RECORD_COLUMNS"
      :rows="props.records as unknown as Array<Record<string, unknown>>"
      :total="props.records.length"
      :page="1"
      :page-size="Math.max(1, props.records.length)"
      row-key="id"
      :row-test-id="(row) => `overtime-record-${String(row.id)}`"
      data-testid="overtime-record-table"
      empty-title="暂无加班记录"
    >
      <template #cell-businessDate="{ row }">{{ formatBusinessDate(String(row.businessDate)) }}</template>
      <template #cell-minutes="{ row }">
        <span class="mono">{{ row.minutes }}</span>
        <small class="overtime-records__muted">（{{ minutesLabel(Number(row.minutes)) }}）</small>
      </template>
      <template #cell-status="{ row }">{{ overtimeStatusLabel(String(row.status)) }}</template>
      <template #cell-settlement="{ row }">
        <span v-if="row.settlementMethod !== null" class="overtime-records__settled">
          {{ SETTLEMENT_METHOD_LABELS[row.settlementMethod as 'PAY' | 'TIMEOFF'] }}
        </span>
        <span v-else class="overtime-records__pending">未结算</span>
      </template>
      <template #cell-nextStep="{ row }">
        <div v-if="activeRecordId === Number(row.id)" class="overtime-records__form">
          <BusinessForm :model="({ method, reason } as unknown as Record<string, unknown>)" :columns="1">
            <BusinessField label="结算方式" prop="method">
              <el-select v-model="method" :data-testid="`overtime-settlement-method-${String(row.id)}`">
                <el-option
                  v-for="option in methodOptions"
                  :key="option.value"
                  :value="option.value"
                  :label="option.label"
                />
              </el-select>
            </BusinessField>
            <BusinessField label="结算原因" prop="reason">
              <el-input
                v-model="reason"
                :data-testid="`overtime-settlement-reason-${String(row.id)}`"
                maxlength="255"
                placeholder="例如：本月选择调休"
              />
            </BusinessField>
          </BusinessForm>
          <p v-if="validationMessage" class="overtime-records__error" role="alert">
            {{ validationMessage }}
          </p>
          <p v-if="serverError" class="overtime-records__error" role="alert">
            {{ serverError }}
          </p>
          <div class="overtime-records__actions">
            <el-button size="small" :disabled="submitting" @click="cancelSettle">取消</el-button>
            <el-button
              type="primary"
              size="small"
              :disabled="submitting"
              :data-testid="`overtime-settlement-confirm-${String(row.id)}`"
              @click="confirmSettle(row as unknown as OvertimeRecord)"
            >
              {{ submitting ? '结算中…' : '确认结算' }}
            </el-button>
          </div>
        </div>
        <template v-else-if="props.canSettle && row.settlementMethod === null">
          <span class="overtime-records__pending">{{ recordNextStep(row as unknown as OvertimeRecord) }}</span>
          <el-button
            size="small"
            :data-testid="`overtime-settle-${String(row.id)}`"
            @click="startSettle(row as unknown as OvertimeRecord)"
          >
            结算
          </el-button>
        </template>
        <span v-else class="overtime-records__muted">{{ recordNextStep(row as unknown as OvertimeRecord) }}</span>
      </template>
    </DataTable>
  </section>
</template>

<style scoped>
.overtime-records {
  margin-top: 16px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
}

.overtime-records__header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid #e2e8f0;
}

.overtime-records__header h3 {
  margin: 0;
  font-size: 14px;
}

.overtime-records__muted {
  margin: 3px 0 0;
  color: #64748b;
  font-size: 11px;
}

.overtime-records__count {
  align-self: flex-start;
  padding: 3px 8px;
  color: #1d4ed8;
  font-size: 11px;
  background: #eff6ff;
  border-radius: 999px;
}

.overtime-records__empty {
  margin: 0;
  padding: 18px 16px;
  color: #64748b;
  font-size: 12px;
}

.overtime-records__settled {
  color: #047857;
}

.overtime-records__pending {
  color: #b45309;
}

.overtime-records__form {
  display: grid;
  gap: 6px;
  min-width: 220px;
}

.overtime-records__form label {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 10.5px;
}

.overtime-records__actions {
  display: flex;
  gap: 6px;
}

.overtime-records__error {
  margin: 0;
  color: #b91c1c;
  font-size: 11px;
  line-height: 1.5;
}

.mono {
  font-family: ui-monospace, monospace;
}
</style>
