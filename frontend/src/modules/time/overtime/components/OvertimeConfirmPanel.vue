<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import { computed, ref } from 'vue'
import { errorCopy } from '@/api/errors'
import { formatBusinessDate } from '@/utils/format'
import {
  confirmOvertimeRequest,
  formatMinutes,
  overtimeStatusLabel,
  stableSubmissionKey,
  type OvertimeRequest,
  type StableSubmissionKey,
} from '../api'

/**
 * Confirmation queue. Actual minutes are a distinct command from the employee
 * declaration; confirmation writes the policy snapshot server-side.
 */
const props = defineProps<{
  requests: OvertimeRequest[]
  canConfirm: boolean
  policyConfigured: boolean
}>()

const emit = defineEmits<{
  confirmed: [message: string]
  error: [message: string]
}>()

const CONFIRM_COLUMNS: DataTableColumn[] = [
  { key: 'employee', label: '员工', minWidth: '140px' },
  { key: 'businessDate', label: '业务日期', width: '120px' },
  { key: 'declaredMinutes', label: '申报分钟', width: '110px' },
  { key: 'attendance', label: '打卡事实', minWidth: '210px' },
  { key: 'status', label: '状态', width: '100px' },
  { key: 'confirm', label: '确认', minWidth: '210px' },
]

const activeId = ref<number | null>(null)
const minutes = ref('')
const submitting = ref(false)
const validation = ref('')
const submissionKey = ref<StableSubmissionKey | null>(null)

const pending = computed(() => props.requests.filter((request) => request.status === 'APPROVED'))

function start(request: OvertimeRequest): void {
  if (!props.canConfirm) return
  activeId.value = request.id
  minutes.value = String(request.declaredMinutes)
  validation.value = ''
  submissionKey.value = null
}

function cancel(): void {
  if (submitting.value) return
  activeId.value = null
  minutes.value = ''
  validation.value = ''
}

async function submit(request: OvertimeRequest): Promise<void> {
  if (!props.canConfirm) return
  const confirmedMinutes = Number(minutes.value)
  if (!Number.isSafeInteger(confirmedMinutes) || confirmedMinutes < 1) {
    validation.value = '确认分钟数必须是正整数。'
    return
  }
  const payload = {
    overtime_request_id: request.id,
    confirmed_minutes: confirmedMinutes,
  }
  submissionKey.value = stableSubmissionKey(submissionKey.value, 'overtime-confirm', payload)
  submitting.value = true
  validation.value = ''
  try {
    const confirmed = await confirmOvertimeRequest(
      { requestId: request.id, confirmedMinutes },
      submissionKey.value.key,
    )
    emit('confirmed', `加班已确认 ${formatMinutes(confirmed.confirmedMinutes ?? confirmedMinutes)}，已按确认时公司规则快照。`)
    activeId.value = null
    submissionKey.value = null
  } catch (reason) {
    emit('error', `确认未完成：${errorCopy(reason)}`)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section class="overtime-confirm-panel" data-testid="overtime-panel-confirm" aria-labelledby="overtime-confirm-title">
    <header class="overtime-confirm-panel__header">
      <div>
        <h2 id="overtime-confirm-title">加班确认</h2>
        <p>核对已批准申请与打卡事实；确认实际分钟并在同一事务内快照公司规则。</p>
      </div>
      <span class="overtime-confirm-panel__badge">{{ pending.length }} 条待确认</span>
    </header>

    <p v-if="!canConfirm" class="overtime-confirm-panel__empty" role="status">
      当前账号没有加班确认权限。
    </p>
    <p v-else-if="!policyConfigured" class="overtime-confirm-panel__empty" data-testid="overtime-confirm-unconfigured" role="status">
      公司尚未配置加班规则，服务端将以 OVERTIME_POLICY_UNCONFIGURED 拒绝确认。
    </p>
    <p v-else-if="pending.length === 0" class="overtime-confirm-panel__empty" data-testid="overtime-confirm-empty" role="status">
      暂无待确认的加班申请。
    </p>

    <DataTable
      v-else
      :columns="CONFIRM_COLUMNS"
      :rows="pending as unknown as Array<Record<string, unknown>>"
      :total="pending.length"
      :page="1"
      :page-size="Math.max(1, pending.length)"
      row-key="id"
      :row-test-id="(row) => `overtime-confirm-row-${String(row.id)}`"
      data-testid="overtime-confirm-table"
      empty-title="暂无待确认的加班申请"
    >
      <template #cell-employee="{ row }">
        {{ row.employeeName ?? row.employeeNo ?? `#${String(row.employmentId)}` }}
      </template>
      <template #cell-businessDate="{ row }">{{ formatBusinessDate(String(row.businessDate)) }}</template>
      <template #cell-declaredMinutes="{ row }">{{ formatMinutes(Number(row.declaredMinutes)) }}</template>
      <template #cell-attendance="{ row }">
        <template v-if="row.attendanceStatus !== null && row.attendanceStatus !== undefined">
          {{ String(row.attendanceStatus) }}；工作 {{ formatMinutes(Number(row.attendanceWorkedMinutes)) }}；
          加班 {{ formatMinutes(Number(row.attendanceOvertimeMinutes)) }}
        </template>
        <template v-else>尚无打卡事实</template>
      </template>
      <template #cell-status="{ row }">{{ overtimeStatusLabel(String(row.status)) }}</template>
      <template #cell-confirm="{ row }">
        <div v-if="activeId === Number(row.id)" class="overtime-confirm-panel__form">
          <BusinessForm :model="({ minutes } as unknown as Record<string, unknown>)" :columns="1">
            <BusinessField label="确认分钟" prop="minutes">
              <el-input
                v-model="minutes"
                :data-testid="`overtime-confirm-minutes-${String(row.id)}`"
                inputmode="numeric"
                maxlength="5"
              />
            </BusinessField>
          </BusinessForm>
          <p v-if="validation" class="overtime-confirm-panel__error" role="alert">{{ validation }}</p>
          <div class="overtime-confirm-panel__actions">
            <el-button size="small" :disabled="submitting" @click="cancel">取消</el-button>
            <el-button
              type="primary"
              size="small"
              :disabled="submitting"
              :data-testid="`overtime-confirm-submit-${String(row.id)}`"
              @click="submit(row as unknown as OvertimeRequest)"
            >
              {{ submitting ? '确认中…' : '确认加班' }}
            </el-button>
          </div>
        </div>
        <el-button
          v-else
          size="small"
          :data-testid="`overtime-confirm-${String(row.id)}`"
          @click="start(row as unknown as OvertimeRequest)"
        >
          确认实际分钟
        </el-button>
      </template>
    </DataTable>
  </section>
</template>

<style scoped>
.overtime-confirm-panel {
  display: grid;
  gap: 12px;
  padding: 16px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
}

.overtime-confirm-panel__header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
}

.overtime-confirm-panel__header h2 {
  margin: 0;
  font-size: 16px;
}

.overtime-confirm-panel__header p {
  margin: 4px 0 0;
  color: #64748b;
  font-size: 11.5px;
}

.overtime-confirm-panel__badge {
  padding: 3px 8px;
  color: #1d4ed8;
  font-size: 11px;
  background: #eff6ff;
  border-radius: 999px;
}

.overtime-confirm-panel__empty {
  margin: 0;
  padding: 14px;
  color: #64748b;
  font-size: 12px;
  background: #f8fafc;
  border-radius: 7px;
}

.overtime-confirm-panel__form {
  display: grid;
  gap: 5px;
  min-width: 190px;
}

.overtime-confirm-panel__form label {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 10.5px;
}

.overtime-confirm-panel__actions {
  display: flex;
  gap: 6px;
}

.overtime-confirm-panel__error {
  margin: 0;
  color: #b91c1c;
  font-size: 11px;
}
</style>
