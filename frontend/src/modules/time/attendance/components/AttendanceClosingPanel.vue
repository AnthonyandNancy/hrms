<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import ActionGate from '@/components/ActionGate.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import EmptyState from '@/components/EmptyState.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import AttendanceDateTimePicker from './AttendanceDateTimePicker.vue'
import { ApiError, errorCopy } from '@/api/errors'
import {
  closeAttendancePeriod,
  newAttendanceIdempotencyKey,
  recalculateAttendancePeriod,
  reopenAttendancePeriod,
  type AttendanceClosure,
} from '../api'

const props = defineProps<{
  closures: AttendanceClosure[]
  loading: boolean
  error: string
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

  saving.value = true
  try {
    await recalculateAttendancePeriod(closeForm.month, null, newAttendanceIdempotencyKey('attendance-recalculate'))
    actionMessage.value = `${closeForm.month} 重算已受理`
    emit('changed', actionMessage.value)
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
        <p class="muted">关账后普通重算返回 409 PERIOD_CLOSED；重开必须填写原因并留下审计记录。</p>
      </div>
      <span class="attendance-closing__count">{{ closures.length }} 条记录</span>
    </header>

    <p v-if="error" class="attendance-closing__error" role="alert">{{ error }}</p>
    <p v-if="actionMessage" class="attendance-closing__success" role="status">{{ actionMessage }}</p>
    <p v-if="actionError" class="attendance-closing__error" role="alert">{{ actionError }}</p>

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
