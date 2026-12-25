<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import { reactive, ref } from 'vue'
import ActionGate from '@/components/ActionGate.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import EmptyState from '@/components/EmptyState.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import AttendanceDateTimePicker from './AttendanceDateTimePicker.vue'
import { ApiError, errorCopy } from '@/api/errors'
import {
  createShiftTemplate,
  disableShiftTemplate,
  newAttendanceIdempotencyKey,
  updateShiftTemplate,
  type ShiftTemplate,
  type ShiftTemplateInput,
} from '../api'

defineProps<{
  shifts: ShiftTemplate[]
  loading: boolean
  error: string
}>()

const emit = defineEmits<{
  changed: [message: string]
}>()

type Mode = 'create' | 'edit'

const mode = ref<Mode>('create')
const editingId = ref<number | null>(null)
const saving = ref(false)
const actionMessage = ref('')
const actionError = ref('')
const disableReason = ref('')
const disablingId = ref<number | null>(null)
/** The shift editor is a drawer; the disable reason is a small dialog. */
const formOpen = ref(false)
const disableOpen = ref(false)
const disableTarget = ref<ShiftTemplate | null>(null)

const columns: DataTableColumn[] = [
  { key: 'code', label: '编码', width: '110px' },
  { key: 'name', label: '名称', minWidth: '120px' },
  { key: 'timeRange', label: '时段', minWidth: '160px' },
  { key: 'version', label: '版本', width: '80px' },
  { key: 'validity', label: '生效区间', minWidth: '190px' },
  { key: 'status', label: '状态', width: '80px' },
  { key: 'actions', label: '操作', minWidth: '280px' },
]

const form = reactive<ShiftTemplateInput>({
  code: '',
  name: '',
  startLocalTime: '09:00',
  endLocalTime: '18:00',
  crossesMidnight: false,
  breakMinutes: 60,
  lateGraceMinutes: 0,
  earlyGraceMinutes: 0,
  standardHoursDecimal: '8.000000',
  validFrom: '2026-11-01',
  validTo: '9999-12-31',
})

function resetForm(): void {
  mode.value = 'create'
  editingId.value = null
  form.code = ''
  form.name = ''
  form.startLocalTime = '09:00'
  form.endLocalTime = '18:00'
  form.crossesMidnight = false
  form.breakMinutes = 60
  form.lateGraceMinutes = 0
  form.earlyGraceMinutes = 0
  form.standardHoursDecimal = '8.000000'
  form.validFrom = '2026-11-01'
  form.validTo = '9999-12-31'
}

function beginEdit(shift: ShiftTemplate): void {
  mode.value = 'edit'
  editingId.value = shift.id
  form.code = shift.code
  form.name = shift.name
  form.startLocalTime = shift.startLocalTime.slice(0, 5)
  form.endLocalTime = shift.endLocalTime.slice(0, 5)
  form.crossesMidnight = shift.crossesMidnight
  form.breakMinutes = shift.breakMinutes
  form.lateGraceMinutes = shift.lateGraceMinutes
  form.earlyGraceMinutes = shift.earlyGraceMinutes
  form.standardHoursDecimal = shift.standardHoursDecimal
  form.validFrom = shift.validFrom
  form.validTo = shift.validTo
  actionError.value = ''
  actionMessage.value = ''
}

function validate(): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/.test(form.code.trim())) {
    return '班次编码需要 1 到 32 个字母、数字、点、下划线或短横线。'
  }
  if (form.name.trim() === '') return '班次名称不能为空。'
  if (!/^\d{2}:\d{2}$/.test(form.startLocalTime) || !/^\d{2}:\d{2}$/.test(form.endLocalTime)) {
    return '上下班时间必须使用 HH:mm 格式。'
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.validFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(form.validTo)) {
    return '生效区间必须使用 YYYY-MM-DD。'
  }
  if (form.validFrom >= form.validTo) return '失效日期必须晚于生效日期。'
  if (form.breakMinutes < 0 || form.breakMinutes > 1440) return '休息分钟必须在 0 到 1440 之间。'
  return ''
}

async function submit(): Promise<void> {
  actionMessage.value = ''
  actionError.value = ''
  const validation = validate()
  if (validation !== '') {
    actionError.value = validation
    return
  }

  saving.value = true
  try {
    if (mode.value === 'create') {
      const created = await createShiftTemplate({ ...form }, newAttendanceIdempotencyKey('attendance-shift-create'))
      actionMessage.value = `班次已创建：${created.code} v${created.version}`
    } else if (editingId.value !== null) {
      const updated = await updateShiftTemplate(editingId.value, { ...form }, newAttendanceIdempotencyKey('attendance-shift-update'))
      actionMessage.value = `班次新版本已发布：${updated.code} v${updated.version}`
    }
    resetForm()
    emit('changed', actionMessage.value)
  } catch (reason) {
    actionError.value = reason instanceof ApiError
      ? `${errorCopy(reason)}${reason.requestId ? ` 请求编号：${reason.requestId}` : ''}`
      : errorCopy(reason)
  } finally {
    saving.value = false
  }
}

/** The row button only opens the confirmation dialog; it never submits. */
function openDisable(shift: ShiftTemplate): void {
  actionMessage.value = ''
  actionError.value = ''
  disableReason.value = ''
  disableTarget.value = shift
  disableOpen.value = true
}

async function disable(): Promise<void> {
  const shift = disableTarget.value
  if (shift === null) return
  actionMessage.value = ''
  actionError.value = ''
  const reason = disableReason.value.trim()
  if (reason.length < 5) {
    actionError.value = '停用原因至少需要 5 个字符。'
    return
  }

  disablingId.value = shift.id
  try {
    const updated = await disableShiftTemplate(shift.id, reason, newAttendanceIdempotencyKey('attendance-shift-disable'))
    actionMessage.value = `班次 ${updated.code} 已按 ${updated.validTo} 停用`
    disableReason.value = ''
    disableOpen.value = false
    disableTarget.value = null
    emit('changed', actionMessage.value)
  } catch (reasonValue) {
    actionError.value = reasonValue instanceof ApiError
      ? `${errorCopy(reasonValue)}${reasonValue.requestId ? ` 请求编号：${reasonValue.requestId}` : ''}`
      : errorCopy(reasonValue)
  } finally {
    disablingId.value = null
  }
}
</script>

<template>
  <section class="attendance-shifts" data-testid="attendance-shifts-tab" aria-labelledby="attendance-shifts-title">
    <header class="attendance-shifts__header">
      <div>
        <h2 id="attendance-shifts-title">班次维护</h2>
        <p class="muted">编辑会生成新版本并保留历史；停用是生效日关窗，不删除已排班的班次。</p>
      </div>
      <span class="attendance-shifts__count">{{ shifts.length }} 个版本</span>
    </header>

    <p v-if="error" class="attendance-shifts__error" role="alert">{{ error }}</p>
    <p v-if="actionMessage" class="attendance-shifts__success" role="status">{{ actionMessage }}</p>
    <p v-if="actionError" class="attendance-shifts__error" role="alert">{{ actionError }}</p>

    <ActionGate capability="time.shift.manage">
      <div class="attendance-shifts__entry">
        <el-button type="primary" data-testid="attendance-shift-create" @click="mode = 'create'; resetForm(); formOpen = true">
          新建班次
        </el-button>
      </div>
    </ActionGate>

    <EmptyState
      v-if="!loading && shifts.length === 0"
      title="还没有配置班次"
      description="服务端未返回班次模板。创建班次后，排班和考勤计算才会使用它。"
    />

    <DataTable
      v-else
      :columns="columns"
      :rows="shifts as unknown as Array<Record<string, unknown>>"
      :total="shifts.length"
      :page="1"
      :page-size="Math.max(1, shifts.length)"
      row-key="id"
      :row-test-id="(row) => `attendance-shift-${String(row.id)}`"
      data-testid="attendance-shift-table"
      empty-title="还没有配置班次"
    >
      <template #cell-code="{ row }"><span class="mono">{{ row.code }}</span></template>
      <template #cell-timeRange="{ row }">
        {{ row.startLocalTime }} – {{ row.endLocalTime }}<span v-if="row.crossesMidnight">（跨夜）</span>
      </template>
      <template #cell-version="{ row }">v{{ row.version }}</template>
      <template #cell-validity="{ row }">{{ row.validFrom }} – {{ row.validTo }}</template>
      <template #cell-status="{ row }">{{ row.supersededAt === null ? '当前' : '历史' }}</template>
      <template #cell-actions="{ row }">
        <ActionGate capability="time.shift.manage">
          <div class="attendance-shifts__row-actions">
            <el-button
              link
              type="primary"
              :data-testid="`attendance-shift-edit-${String(row.id)}`"
              @click="beginEdit(row as unknown as ShiftTemplate); formOpen = true"
            >
              编辑
            </el-button>
            <el-button
              type="danger"
              plain
              :data-testid="`attendance-shift-disable-${String(row.id)}`"
              :disabled="disablingId !== null"
              @click="openDisable(row as unknown as ShiftTemplate)"
            >
              停用
            </el-button>
          </div>
        </ActionGate>
      </template>
    </DataTable>

    <FormDrawer
      v-model="formOpen"
      :title="mode === 'create' ? '新建班次' : `编辑班次 #${editingId}`"
      :confirm-loading="saving"
      size="md"
      @confirm="submit"
    >
      <BusinessForm :model="form" :columns="2" data-testid="attendance-shift-form" @submit="submit">
        <BusinessField label="编码" prop="code">
          <el-input v-model="form.code" data-testid="attendance-shift-code" maxlength="32" />
        </BusinessField>
        <BusinessField label="名称" prop="name">
          <el-input v-model="form.name" data-testid="attendance-shift-name" maxlength="128" />
        </BusinessField>
        <BusinessField label="上班时间" prop="startLocalTime">
          <AttendanceDateTimePicker v-model="form.startLocalTime" type="time" data-testid="attendance-shift-start" />
        </BusinessField>
        <BusinessField label="下班时间" prop="endLocalTime">
          <AttendanceDateTimePicker v-model="form.endLocalTime" type="time" data-testid="attendance-shift-end" />
        </BusinessField>
        <BusinessField label="跨夜" prop="crossesMidnight">
          <el-checkbox v-model="form.crossesMidnight" class="attendance-shifts__check" data-testid="attendance-shift-crosses">
            下班时刻在次日
          </el-checkbox>
        </BusinessField>
        <BusinessField label="休息分钟" prop="breakMinutes">
          <el-input-number v-model="form.breakMinutes" data-testid="attendance-shift-break" :min="0" :max="1440" />
        </BusinessField>
        <BusinessField label="生效日" prop="validFrom">
          <AttendanceDateTimePicker v-model="form.validFrom" type="date" data-testid="attendance-shift-valid-from" />
        </BusinessField>
        <BusinessField label="失效日（不含）" prop="validTo">
          <AttendanceDateTimePicker v-model="form.validTo" type="date" data-testid="attendance-shift-valid-to" />
        </BusinessField>
      </BusinessForm>
      <template #footer="{ confirm, cancel }">
        <el-button :disabled="saving" @click="cancel()">取消</el-button>
        <el-button
          type="primary"
          :loading="saving"
          data-testid="attendance-shift-submit"
          @click="confirm()"
        >
          {{ saving ? '提交中…' : mode === 'create' ? '创建班次' : '发布新版本' }}
        </el-button>
      </template>
    </FormDrawer>

    <FormDialog v-model="disableOpen" title="停用班次" size="sm">
      <p v-if="disableTarget" class="muted small">停用后该班次不再用于新排班，历史考勤不受影响。</p>
      <p v-if="actionError" class="attendance-shifts__error" role="alert">{{ actionError }}</p>
      <BusinessForm :model="{ reason: disableReason }" :columns="1">
        <BusinessField label="停用原因" prop="reason">
          <el-input
            v-model="disableReason"
            placeholder="至少 5 个字符"
            maxlength="500"
            :data-testid="disableTarget ? `attendance-shift-disable-reason-${String(disableTarget.id)}` : undefined"
          />
        </BusinessField>
      </BusinessForm>
      <template #footer>
        <el-button :disabled="disablingId !== null" @click="disableOpen = false">取消</el-button>
        <el-button
          type="danger"
          :loading="disablingId !== null"
          :data-testid="disableTarget ? `attendance-shift-disable-submit-${String(disableTarget.id)}` : undefined"
          @click="disable()"
        >
          确认停用
        </el-button>
      </template>
    </FormDialog>
  </section>
</template>

<style scoped>
.attendance-shifts {
  background: #fff;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.attendance-shifts__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--color-line);
}

.attendance-shifts__header h2 {
  font-size: 15px;
}

.attendance-shifts__header p {
  margin-top: 3px;
  font-size: 11.5px;
}

.attendance-shifts__count {
  padding: 3px 8px;
  color: var(--color-ink-muted);
  font-size: 11px;
  background: #f5f8f7;
  border-radius: 999px;
}

.attendance-shifts__form {
  padding: 14px 16px;
  border-bottom: 1px solid var(--color-line);
}

.attendance-shifts__form h3 {
  margin-bottom: 9px;
  font-size: 13px;
}

.attendance-shifts__form-title {
  grid-column: 1 / -1;
  font-size: 13px;
}

.attendance-shifts__check {
  align-self: end;
  min-height: 32px;
  color: var(--color-ink);
}

.attendance-shifts__actions {
  grid-column: 1 / -1;
  display: flex;
  gap: 8px;
}

.attendance-shifts__row-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
}

.attendance-shifts__reason {
  width: 130px;
}

.attendance-shifts__error {
  margin: 12px 16px;
  padding: 8px 10px;
  color: #9f1c12;
  font-size: 11.5px;
  background: #feecea;
  border: 1px solid #f5c2bd;
  border-radius: 6px;
}

.attendance-shifts__success {
  margin: 12px 16px;
  padding: 8px 10px;
  color: #1f6b3a;
  font-size: 11.5px;
  background: #eef8f1;
  border: 1px solid #bfe3ca;
  border-radius: 6px;
}
</style>
