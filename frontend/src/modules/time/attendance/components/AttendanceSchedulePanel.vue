<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import { reactive, ref } from 'vue'
import ActionGate from '@/components/ActionGate.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import AttendanceDateTimePicker from './AttendanceDateTimePicker.vue'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import { todayBusinessDate } from '@/utils/format'
import EmptyState from '@/components/EmptyState.vue'
import { ApiError, errorCopy } from '@/api/errors'
import {
  createAttendanceSchedule,
  newAttendanceIdempotencyKey,
  type AttendanceSchedule,
  type ShiftTemplate,
} from '../api'

defineProps<{
  schedules: AttendanceSchedule[]
  shifts: ShiftTemplate[]
  loading: boolean
  error: string
  page: number
  pageSize: number
  total: number
}>()

const emit = defineEmits<{
  changed: [message: string]
  'update:page': [page: number]
  'update:pageSize': [pageSize: number]
}>()

const actionMessage = ref('')
const actionError = ref('')
const saving = ref(false)
const formOpen = ref(false)

const form = reactive({
  employmentId: null as number | null,
  businessDate: '',
  shiftTemplateId: '',
})
const pickerDate = todayBusinessDate()

const columns: DataTableColumn[] = [
  { key: 'employmentId', label: '员工任职', width: '110px' },
  { key: 'businessDate', label: '业务日期', width: '120px' },
  { key: 'shift', label: '班次', minWidth: '180px' },
  { key: 'timeRange', label: '时段', minWidth: '160px' },
]

function positiveInteger(value: string): number | null {
  const trimmed = value.trim()
  if (!/^[1-9]\d*$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) ? parsed : null
}

async function submit(): Promise<void> {
  actionMessage.value = ''
  actionError.value = ''

  const shiftTemplateId = positiveInteger(form.shiftTemplateId)

  if (form.employmentId === null) {
    actionError.value = '请选择员工。'
    return
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.businessDate)) {
    actionError.value = '请选择有效的排班日期。'
    return
  }
  if (shiftTemplateId === null) {
    actionError.value = '请选择班次。'
    return
  }

  saving.value = true
  try {
    const result = await createAttendanceSchedule(
      { employmentId: form.employmentId, businessDate: form.businessDate, shiftTemplateId },
      newAttendanceIdempotencyKey('attendance-schedule'),
    )
    actionMessage.value = result.replayed ? '相同排班已存在（幂等重放）。' : `排班已保存 #${result.scheduleId}`
    form.businessDate = ''
    emit('changed', actionMessage.value)
  } catch (reason) {
    if (reason instanceof ApiError) {
      const reasonCode = reason.serverReason
      actionError.value = reasonCode === 'SCHEDULE_CONFLICT'
        ? '该员工当天已排了不同班次，服务端拒绝覆盖。'
        : reasonCode === 'PERIOD_CLOSED'
          ? '该考勤月已关账，重开并填写原因后才能排班。'
          : `${errorCopy(reason)}${reason.requestId ? ` 请求编号：${reason.requestId}` : ''}`
    } else {
      actionError.value = errorCopy(reason)
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="attendance-schedules" data-testid="attendance-schedules-tab" aria-labelledby="attendance-schedules-title">
    <header class="attendance-schedules__header">
      <div>
        <h2 id="attendance-schedules-title">排班</h2>
        <p class="muted">同一员工同一天只允许一个班次；冲突和已关账月份由服务端拒绝并返回稳定原因。</p>
      </div>
      <span class="attendance-schedules__count">共 {{ total }} 条</span>
    </header>

    <p v-if="error" class="attendance-schedules__error" role="alert">{{ error }}</p>
    <p v-if="actionMessage" class="attendance-schedules__success" role="status">{{ actionMessage }}</p>
    <p v-if="actionError" class="attendance-schedules__error" role="alert">{{ actionError }}</p>

    <ActionGate capability="time.shift.schedule.manage">
      <div class="attendance-schedules__entry">
        <el-button type="primary" data-testid="attendance-schedule-create" @click="formOpen = true">新增排班</el-button>
      </div>
    </ActionGate>

    <p v-if="loading" class="attendance-schedules__loading" role="status">正在加载排班…</p>

    <EmptyState
      v-else-if="schedules.length === 0"
      title="当前条件下没有排班"
      description="服务端没有返回排班记录。排班只写入真实员工和有效班次，不使用占位数据。"
    />

    <DataTable
      v-else
      :columns="columns"
      :rows="schedules as unknown as Array<Record<string, unknown>>"
      :total="total"
      :page="page"
      :page-size="pageSize"
      row-key="id"
      :row-test-id="(row) => `attendance-schedule-${String(row.id)}`"
      data-testid="attendance-schedule-table"
      empty-title="当前条件下没有排班"
      @update:page="emit('update:page', $event)"
      @update:page-size="emit('update:pageSize', $event)"
    >
      <template #cell-employmentId="{ row }"><span class="mono">#{{ row.employmentId }}</span></template>
      <template #cell-shift="{ row }">
        {{ row.shiftCode ?? `#${String(row.shiftTemplateId)}` }} · {{ row.shiftName ?? '班次信息不可用' }}
      </template>
      <template #cell-timeRange="{ row }">
        {{ row.startLocalTime ?? '——' }} – {{ row.endLocalTime ?? '——' }}<span v-if="row.crossesMidnight">（跨夜）</span>
      </template>
    </DataTable>
    <FormDialog v-model="formOpen" title="新增排班" size="sm" :confirm-loading="saving">
      <BusinessForm :model="form" :columns="1" data-testid="attendance-schedule-form" @submit="submit">
        <BusinessField label="员工" prop="employmentId">
          <EmployeePicker
            v-model="form.employmentId"
            :as-of="pickerDate"
            data-testid="attendance-schedule-employee-picker"
            label="选择排班员工"
          />
        </BusinessField>
        <BusinessField label="业务日期" prop="businessDate">
          <AttendanceDateTimePicker v-model="form.businessDate" type="date" data-testid="attendance-schedule-date" />
        </BusinessField>
        <BusinessField label="班次" prop="shiftTemplateId">
          <el-select v-model="form.shiftTemplateId" data-testid="attendance-schedule-template" placeholder="选择班次">
            <el-option
              v-for="shift in shifts"
              :key="shift.id"
              :label="`${shift.code} · ${shift.name}（v${shift.version}）`"
              :value="String(shift.id)"
            />
          </el-select>
        </BusinessField>
      </BusinessForm>
      <template #footer="{ cancel, loading: confirmLoading }">
        <el-button :disabled="confirmLoading" @click="cancel">取消</el-button>
        <el-button type="primary" :loading="confirmLoading" :disabled="confirmLoading" data-testid="attendance-schedule-submit" @click="submit">
          {{ saving ? '保存中…' : '保存排班' }}
        </el-button>
      </template>
    </FormDialog>
  </section>
</template>

<style scoped>
.attendance-schedules {
  background: #fff;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.attendance-schedules__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--color-line);
}

.attendance-schedules__header h2 {
  font-size: 15px;
}

.attendance-schedules__header p {
  margin-top: 3px;
  font-size: 11.5px;
}

.attendance-schedules__count {
  padding: 3px 8px;
  color: var(--color-ink-muted);
  font-size: 11px;
  background: #f5f8f7;
  border-radius: 999px;
}

.attendance-schedules__form {
  padding: 14px 16px;
  border-bottom: 1px solid var(--color-line);
}

.attendance-schedules__form label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 150px;
  color: var(--color-ink-muted);
  font-size: 11px;
}

.attendance-schedules__picker {
  grid-column: 1 / -1;
}

.attendance-schedules__actions {
  display: flex;
  align-items: flex-end;
}

.attendance-schedules__loading {
  padding: 14px 16px;
  color: var(--color-ink-muted);
  font-size: 11.5px;
}

.attendance-schedules__error {
  margin: 12px 16px;
  padding: 8px 10px;
  color: #9f1c12;
  font-size: 11.5px;
  background: #feecea;
  border: 1px solid #f5c2bd;
  border-radius: 6px;
}

.attendance-schedules__success {
  margin: 12px 16px;
  padding: 8px 10px;
  color: #1f6b3a;
  font-size: 11.5px;
  background: #eef8f1;
  border: 1px solid #bfe3ca;
  border-radius: 6px;
}
</style>
