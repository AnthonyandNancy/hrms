<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import ActionGate from '@/components/ActionGate.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import EmptyState from '@/components/EmptyState.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import AttendanceDateTimePicker from './AttendanceDateTimePicker.vue'
import { ApiError, errorCopy } from '@/api/errors'
import {
  closeAttendancePeriod,
  getAttendanceRecalculation,
  newAttendanceIdempotencyKey,
  recalculateAttendancePeriod,
  reopenAttendancePeriod,
  retryAttendanceRecalculation,
  type AttendanceClosure,
  type AttendanceRecalculationJob,
} from '../api'

const props = defineProps<{
  closures: AttendanceClosure[]
  loading: boolean
  error: string
  employmentId?: number | null
}>()

const emit = defineEmits<{
  changed: [message: string]
}>()

const saving = ref(false)
const actionMessage = ref('')
const actionError = ref('')
const reopenReason = ref('')
const closeForm = reactive({ month: '' })

const latestClosure = computed(() => props.closures[0] ?? null)
const recalculationJob = ref<AttendanceRecalculationJob | null>(null)
let pollTimer: ReturnType<typeof setTimeout> | null = null
let pollGeneration = 0
let disposed = false
const refreshing = ref(false)
const pendingKeys = new Map<string, string>()
const retryable = computed(() => {
  const job = recalculationJob.value
  return job !== null && ['FAILED', 'BLOCKED'].includes(job.status)
    && !['AUTH_VERSION_CHANGED', 'REQUESTER_DISABLED', 'CURRENT_DAY_BOUNDARY_REQUIRED', 'FUTURE_DATES'].includes(job.failureReason ?? '')
})

watch([() => closeForm.month, () => props.employmentId], () => pendingKeys.clear())

function intentKey(intent: string, prefix: string): string {
  let key = pendingKeys.get(intent)
  if (key === undefined) {
    key = newAttendanceIdempotencyKey(prefix)
    pendingKeys.set(intent, key)
  }
  return key
}

function jobStatus(status: AttendanceRecalculationJob['status']): string {
  return { QUEUED: '排队中', RUNNING: '执行中', COMPLETED: '已完成', FAILED: '失败', BLOCKED: '受阻' }[status]
}

function jobReason(reason: string | null): string {
  const labels: Record<string, string> = {
    AUTH_VERSION_CHANGED: '提交人的授权版本已变化，请重新提交任务。',
    REQUESTER_DISABLED: '提交人账号已停用，请由有权限的管理人员重新提交。',
    CAPABILITY_REVOKED: '重算权限已撤销，请核对授权后再试。',
    SCOPE_REVOKED: '员工已超出当前授权范围，请核对授权后再试。',
    PERIOD_CLOSED: '考勤月已关账，请按流程重开后重试。',
    LEAVE_PERIOD_FROZEN: '相关期间已冻结，请核对期间状态后重试。',
    CURRENT_DAY_BOUNDARY_REQUIRED: '尚未确定当日结算边界，当前月暂不处理；月份结束后可重新提交。',
    FUTURE_DATES: '所选月份尚未发生，请在月份结束后重新提交。',
    DISPATCH_FAILED: '任务投递失败，可重试重算。',
    DISPATCH_UNCONFIRMED: '未确认任务投递，可从已处理进度重试。',
    WORKER_INTERRUPTED: '任务执行中断，可从已处理进度重试。',
    RECALCULATION_FAILED: '任务执行失败，可从已处理进度重试。',
    RECALCULATION_BLOCKED: '任务暂时受阻，请核对授权和期间状态后重试。',
  }
  return reason === null ? '' : labels[reason] ?? '任务暂时无法继续，请核对任务状态后重试。'
}

const columns: DataTableColumn[] = [
  { key: 'month', label: '月份', width: '110px' },
  { key: 'status', label: '状态', width: '100px' },
  { key: 'closedAt', label: '关账时间', minWidth: '180px' },
  { key: 'reopenReason', label: '重开原因', minWidth: '180px' },
  { key: 'actions', label: '重开', width: '280px' },
]

function statusLabel(status: string): string {
  return status === 'CLOSED' ? '已关账' : status === 'REOPENED' ? '已重开' : status
}

async function closeMonthAction(): Promise<void> {
  actionMessage.value = ''
  actionError.value = ''

  if (!/^\d{4}-\d{2}$/.test(closeForm.month)) {
    actionError.value = '请选择有效的考勤月（YYYY-MM）。'
    return
  }

  saving.value = true
  try {
    const result = await closeAttendancePeriod(closeForm.month, newAttendanceIdempotencyKey('attendance-close'))
    actionMessage.value = result.replayed ? `${closeForm.month} 已关账（幂等重放）` : `${closeForm.month} 已关账`
    emit('changed', actionMessage.value)
  } catch (reason) {
    actionError.value = formatActionError(reason)
  } finally {
    saving.value = false
  }
}

async function reopen(closure: AttendanceClosure): Promise<void> {
  actionMessage.value = ''
  actionError.value = ''

  const reason = reopenReason.value.trim()
  if (reason.length < 5) {
    actionError.value = '重开原因至少需要 5 个字符，并会记录到审计日志。'
    return
  }

  saving.value = true
  try {
    const result = await reopenAttendancePeriod(closure.id, reason, newAttendanceIdempotencyKey('attendance-reopen'))
    actionMessage.value = result.replayed
      ? `${closure.month} 已重开（幂等重放）`
      : `${closure.month} 已重开，后续重算将重新校验关账状态。`
    reopenReason.value = ''
    emit('changed', actionMessage.value)
  } catch (reasonValue) {
    actionError.value = formatActionError(reasonValue)
  } finally {
    saving.value = false
  }
}

async function recalculate(): Promise<void> {
  actionMessage.value = ''
  actionError.value = ''

  if (!/^\d{4}-\d{2}$/.test(closeForm.month)) {
    actionError.value = '请选择有效的考勤月（YYYY-MM）。'
    return
  }

  const month = closeForm.month
  const employmentId = props.employmentId ?? null
  const intent = `recalculate:${month}:${employmentId ?? 'company'}`
  saving.value = true
  stopPoll()
  try {
    const job = await recalculateAttendancePeriod(month, employmentId, intentKey(intent, 'attendance-recalculate'))
    pendingKeys.delete(intent)
    if (disposed) return
    applyJob(job)
  } catch (reason) {
    if (reason instanceof ApiError && reason.serverReason === 'PERIOD_CLOSED') {
      actionError.value = '该考勤月已关账；普通重算被拒绝。请先按流程填写原因并重开。'
    } else {
      actionError.value = formatActionError(reason)
    }
  } finally {
    saving.value = false
  }
}

function applyJob(job: AttendanceRecalculationJob): void {
  const previous = recalculationJob.value
  recalculationJob.value = job
  actionMessage.value = job.status === 'COMPLETED'
    ? `${job.month} 可处理范围重算完成：处理 ${job.processedUnits} 个单元`
    : `${job.month} 重算${jobStatus(job.status)}`
  if (job.status === 'COMPLETED' && (previous?.id !== job.id || previous.status !== job.status)) {
    emit('changed', actionMessage.value)
  }
  schedulePoll()
}

function schedulePoll(): void {
  stopPoll()
  const job = recalculationJob.value
  if (disposed || job === null || !['QUEUED', 'RUNNING'].includes(job.status)) return
  const generation = pollGeneration
  pollTimer = setTimeout(() => { void loadJob(job.id, generation) }, 1500)
}

async function loadJob(jobId: number, generation: number): Promise<void> {
  refreshing.value = true
  try {
    const next = await getAttendanceRecalculation(jobId)
    if (disposed || generation !== pollGeneration) return
    actionError.value = ''
    applyJob(next)
  } catch (reason) {
    if (!disposed && generation === pollGeneration) actionError.value = formatActionError(reason)
  } finally {
    if (!disposed) refreshing.value = false
  }
}

async function refreshRecalculation(): Promise<void> {
  if (recalculationJob.value === null || refreshing.value) return
  stopPoll()
  await loadJob(recalculationJob.value.id, pollGeneration)
}

function stopPoll(): void {
  pollGeneration++
  if (pollTimer !== null) {
    clearTimeout(pollTimer)
    pollTimer = null
  }
}

async function retryRecalculation(): Promise<void> {
  const job = recalculationJob.value
  if (job === null || saving.value || refreshing.value) return
  const intent = `retry:${job.id}`
  actionError.value = ''
  saving.value = true
  stopPoll()
  try {
    const next = await retryAttendanceRecalculation(job.id, intentKey(intent, 'attendance-recalculation-retry'))
    pendingKeys.delete(intent)
    if (disposed) return
    applyJob(next)
  } catch (reason) {
    if (!disposed) actionError.value = formatActionError(reason)
  } finally {
    saving.value = false
  }
}

onBeforeUnmount(() => {
  disposed = true
  stopPoll()
})

function formatActionError(reason: unknown): string {
  if (reason instanceof ApiError) {
    return `${errorCopy(reason)}${reason.requestId ? ` 请求编号：${reason.requestId}` : ''}`
  }
  return errorCopy(reason)
}
</script>

<template>
  <section class="attendance-closing" data-testid="attendance-closing-tab" aria-labelledby="attendance-closing-title">
    <header class="attendance-closing__header">
      <div>
        <h2 id="attendance-closing-title">考勤月结</h2>
        <p class="muted">已关账月份需先按流程重开；重算任务会记录处理进度和未处理范围。</p>
      </div>
      <span class="attendance-closing__count">{{ closures.length }} 条记录</span>
    </header>

    <p v-if="error" class="attendance-closing__error" role="alert">{{ error }}</p>
    <p v-if="actionMessage" class="attendance-closing__success" role="status">{{ actionMessage }}</p>
    <p v-if="actionError" class="attendance-closing__error" role="alert">{{ actionError }}</p>
    <div v-if="recalculationJob" class="attendance-closing__job" data-testid="attendance-recalculation-job">
      <span>重算任务 #{{ recalculationJob.id }} · {{ jobStatus(recalculationJob.status) }}</span>
      <span class="muted">{{ recalculationJob.processedUnits }} / {{ recalculationJob.totalUnits }} 单元</span>
      <span v-if="recalculationJob.failureReason" class="attendance-closing__error">{{ jobReason(recalculationJob.failureReason) }}</span>
      <span v-if="recalculationJob.notProcessed.length" class="muted">未处理：{{ recalculationJob.notProcessed.join('、') }}</span>
      <el-button
        :loading="refreshing"
        :disabled="saving"
        data-testid="attendance-recalculation-refresh"
        @click="refreshRecalculation"
      >
        刷新状态
      </el-button>
      <ActionGate v-if="retryable" page-code="attendance" action-key="attendance.recalculation.retry">
        <el-button
          type="danger"
          plain
          :loading="saving"
          :disabled="refreshing"
          data-testid="attendance-recalculation-retry"
          @click="retryRecalculation"
        >
          重试重算
        </el-button>
      </ActionGate>
    </div>

    <p class="attendance-closing__hint" data-testid="attendance-recalculation-subject">
      重算范围：{{ employmentId ? '筛选中已选员工' : '全公司（需要公司范围权限）' }}。关账与重开仍作用于整月。
    </p>
    <ActionGate capability="time.attendance.manage">
      <BusinessForm
        :model="closeForm"
        :columns="2"
        class="attendance-closing__form"
        data-testid="attendance-closing-form"
        @submit="closeMonthAction"
      >
        <BusinessField label="考勤月" prop="month" class="attendance-closing__field">
          <AttendanceDateTimePicker v-model="closeForm.month" type="month" data-testid="attendance-close-month" />
        </BusinessField>
        <div class="attendance-closing__actions">
          <el-button type="primary" native-type="submit" :loading="saving" data-testid="attendance-close">关账</el-button>
          <el-button :disabled="saving" data-testid="attendance-recalculate" @click="recalculate">重算</el-button>
        </div>
      </BusinessForm>
    </ActionGate>

    <EmptyState
      v-if="!loading && closures.length === 0"
      title="尚无月结记录"
      description="服务端未返回关账记录。未关账月份保持 OPEN，可直接按真实考勤数据重算。"
    />

    <DataTable
      v-else
      :columns="columns"
      :rows="closures as unknown as Array<Record<string, unknown>>"
      :total="closures.length"
      :page="1"
      :page-size="Math.max(1, closures.length)"
      row-key="id"
      :row-test-id="(row) => `attendance-closure-${String(row.id)}`"
      data-testid="attendance-closing-table"
      empty-title="尚无月结记录"
    >
      <template #cell-status="{ row }">{{ statusLabel(String(row.status)) }}</template>
      <template #cell-closedAt="{ row }">{{ row.closedAt ?? '——' }}</template>
      <template #cell-reopenReason="{ row }">{{ row.reopenReason ?? '——' }}</template>
      <template #cell-actions="{ row }">
        <ActionGate v-if="row.status === 'CLOSED'" capability="time.attendance.reopen">
          <div class="attendance-closing__reopen">
            <el-input
              v-model="reopenReason"
              class="attendance-closing__reason"
              :data-testid="`attendance-reopen-reason-${String(row.id)}`"
              placeholder="重开原因（≥5字，会审计）"
              maxlength="500"
            />
            <el-button
              type="danger"
              plain
              :data-testid="`attendance-reopen-${String(row.id)}`"
              :disabled="saving"
              @click="reopen(row as unknown as AttendanceClosure)"
            >
              重开
            </el-button>
          </div>
        </ActionGate>
        <span v-else class="muted">——</span>
      </template>
    </DataTable>

    <p v-if="latestClosure !== null" class="attendance-closing__hint">
      最近一条服务端记录：{{ latestClosure.month }} · {{ statusLabel(latestClosure.status) }}
      <template v-if="latestClosure.reopenReason"> · 重开原因：{{ latestClosure.reopenReason }}</template>
    </p>
  </section>
</template>

<style scoped>
.attendance-closing {
  background: #fff;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.attendance-closing__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--color-line);
}

.attendance-closing__header h2 {
  font-size: 15px;
}

.attendance-closing__header p {
  margin-top: 3px;
  font-size: 11.5px;
}

.attendance-closing__count {
  padding: 3px 8px;
  color: var(--color-ink-muted);
  font-size: 11px;
  background: #f5f8f7;
  border-radius: 999px;
}

.attendance-closing__form {
  padding: 14px 16px;
  border-bottom: 1px solid var(--color-line);
}

.attendance-closing__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--color-ink-muted);
  font-size: 11px;
}

.attendance-closing__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 8px;
}

.attendance-closing__reopen {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
}

.attendance-closing__reason {
  width: 160px;
}

.attendance-closing__hint {
  padding: 9px 16px;
  color: var(--color-ink-muted);
  font-size: 11px;
}

.attendance-closing__error {
  margin: 12px 16px;
  padding: 8px 10px;
  color: #9f1c12;
  font-size: 11.5px;
  background: #feecea;
  border: 1px solid #f5c2bd;
  border-radius: 6px;
}

.attendance-closing__success {
  margin: 12px 16px;
  padding: 8px 10px;
  color: #1f6b3a;
  font-size: 11.5px;
  background: #eef8f1;
  border: 1px solid #bfe3ca;
  border-radius: 6px;
}
</style>
