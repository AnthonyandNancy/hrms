<script setup lang="ts">
import { computed } from 'vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import EmptyState from '@/components/EmptyState.vue'
import LoadingState from '@/components/LoadingState.vue'
import type { AttendancePunch, AttendanceRecord } from '../api'

const props = withDefaults(
  defineProps<{
    records: AttendanceRecord[]
    punches: AttendancePunch[]
    loading: boolean
    error: string
    page: number
    pageSize: number
    total: number
    showPunches?: boolean
    exporting?: boolean
      canCorrect?: boolean
      canExport?: boolean
  }>(),
  {
    showPunches: false,
    exporting: false,
    canCorrect: false,
      canExport: false,
  },
)

const emit = defineEmits<{
  'update:page': [page: number]
  'update:pageSize': [pageSize: number]
  export: []
  correct: [record: AttendanceRecord]
}>()

const recordColumns = computed<DataTableColumn[]>(() => [
  { key: 'employeeNo', label: '员工编号', width: '110px' },
  { key: 'employeeName', label: '员工', minWidth: '120px' },
  { key: 'businessDate', label: '业务日期', width: '120px' },
  { key: 'status', label: '状态', width: '90px' },
  { key: 'firstIn', label: '首次打卡', minWidth: '150px' },
  { key: 'lastOut', label: '末次打卡', minWidth: '150px' },
  { key: 'source', label: '来源', width: '90px' },
  { key: 'minutes', label: '迟到 / 早退 / 缺勤', minWidth: '180px' },
  { key: 'exceptionLabel', label: '异常', minWidth: '130px' },
  ...(props.canCorrect ? [{ key: 'actions', label: '操作', width: '120px' }] : []),
])

const punchColumns: DataTableColumn[] = [
  { key: 'id', label: '打卡记录', width: '100px' },
  { key: 'employmentId', label: '员工', width: '100px' },
  { key: 'punchedAtUtc', label: '打卡时刻（UTC）', minWidth: '180px' },
  { key: 'source', label: '来源', width: '90px' },
  { key: 'deviceId', label: '设备', minWidth: '140px' },
]

const STATUS_LABELS: Record<string, string> = {
  PRESENT: '出勤',
  LATE: '迟到',
  EARLY: '早退',
  ABSENT: '缺勤',
  LEAVE: '休假',
  REMOTE: '远程',
  REST: '休息',
  HOLIDAY: '节假日',
  INCOMPLETE: '记录不完整',
  UNKNOWN: '未知',
}

function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status
}

function clockLabel(value: string | null): string {
  if (value === null || value === '') return '——'
  const timeOnly = /^(\d{2}):(\d{2})/.exec(value.trim())
  if (timeOnly !== null) return `${timeOnly[1]}:${timeOnly[2]}`
  // This table is fed by the company-date API. The business timezone is not
  // returned by the records contract, so the raw ISO value is preserved rather
  // than silently formatting it in the browser's local timezone.
  return value
}

function punchClockLabel(value: string): string {
  // The punch contract is explicitly UC; show the canonical instant without a
  // client-side timezone conversion.
  return value
}

function sourceLabel(source: string | null): string {
  if (source === null || source === '') return '——'
  const labels: Record<string, string> = {
    DEVICE: '设备',
    MANUAL: '人工',
    IMPORT: '导入',
    MIXED: '混合来源',
  }
  return labels[source] ?? source
}
</script>

<template>
  <section class="attendance-records" data-testid="attendance-records-tab" aria-labelledby="attendance-records-title">
    <header class="attendance-records__header">
      <div>
        <h2 id="attendance-records-title">考勤明细</h2>
        <p class="muted">
          服务端先按当前账号授权范围过滤，再分页。原始打卡只读，补卡必须经审批案例后由服务端重算。
        </p>
      </div>
      <div class="attendance-records__actions">
        <template v-if="canExport">
          <el-button
            class="attendance-records__secondary"
            data-testid="attendance-export"
            :disabled="exporting || loading"
            @click="emit('export')"
          >
            {{ exporting ? '导出中…' : '导出 CSV' }}
          </el-button>
        </template>
        <span class="attendance-records__count">共 {{ total }} 条</span>
      </div>
    </header>

    <p v-if="error" class="attendance-records__error" role="alert">{{ error }}</p>
    <LoadingState v-if="loading" :rows="5" label="正在加载考勤明细" />

    <template v-else>
      <EmptyState
        v-if="records.length === 0"
        title="当前条件下没有考勤明细"
        description="服务端没有返回考勤日记录。请调整月份、员工编号或组织单元后重试；页面不会补造打卡数据。"
      />

      <DataTable
        v-else
        :columns="recordColumns"
        :rows="records as unknown as Array<Record<string, unknown>>"
        :total="total"
        :page="page"
        :page-size="pageSize"
        row-key="businessDate"
        :row-test-id="(row) => `attendance-record-${String(row.employmentId)}-${String(row.businessDate)}`"
        data-testid="attendance-record-table"
        empty-title="当前条件下没有考勤明细"
        @update:page="emit('update:page', $event)"
        @update:page-size="emit('update:pageSize', $event)"
      >
        <template #cell-employeeNo="{ row }"><span class="mono">{{ row.employeeNo || `#${String(row.employmentId)}` }}</span></template>
        <template #cell-employeeName="{ row }">{{ row.employeeName || '未提供姓名' }}</template>
        <template #cell-status="{ row }">{{ statusLabel(String(row.status)) }}</template>
        <template #cell-firstIn="{ row }">{{ clockLabel(row.firstIn as string | null) }}</template>
        <template #cell-lastOut="{ row }">{{ clockLabel(row.lastOut as string | null) }}</template>
        <template #cell-source="{ row }">{{ sourceLabel(row.source as string | null) }}</template>
        <template #cell-minutes="{ row }">
          <span class="tabular">{{ row.lateMinutes }} / {{ row.earlyLeaveMinutes }} / {{ row.absenceMinutes }} 分钟</span>
        </template>
        <template #cell-exceptionLabel="{ row }">{{ row.exceptionLabel ?? '——' }}</template>
        <template #cell-actions="{ row }">
          <el-button
            link
            type="primary"
            :data-testid="`attendance-record-correct-${String(row.employmentId)}-${String(row.businessDate)}`"
            @click="emit('correct', row as unknown as AttendanceRecord)"
          >
            发起补卡
          </el-button>
        </template>
      </DataTable>

      <section v-if="showPunches" class="attendance-punches" aria-labelledby="attendance-punches-title">
        <header class="attendance-punches__header">
          <div>
            <h3 id="attendance-punches-title">原始打卡</h3>
            <p class="muted">原始设备/导入打卡不可编辑或删除；此处仅展示服务端返回的真实证据行。</p>
          </div>
          <span class="attendance-records__count">{{ punches.length }} 条</span>
        </header>

        <EmptyState
          v-if="punches.length === 0"
          title="当前条件下没有原始打卡"
          description="未返回打卡证据行。页面不会用考勤日投影推算原始打卡时刻。"
        />

        <DataTable
          v-else
          :columns="punchColumns"
          :rows="punches as unknown as Array<Record<string, unknown>>"
          :total="punches.length"
          :page="1"
          :page-size="Math.max(1, punches.length)"
          row-key="id"
          :row-test-id="(row) => `attendance-punch-${String(row.id)}`"
          data-testid="attendance-punch-table"
          empty-title="当前条件下没有原始打卡"
        >
          <template #cell-id="{ row }"><span class="mono">#{{ row.id }}</span></template>
          <template #cell-employmentId="{ row }">#{{ row.employmentId }}</template>
          <template #cell-punchedAtUtc="{ row }">{{ punchClockLabel(String(row.punchedAtUtc)) }}</template>
          <template #cell-source="{ row }">{{ sourceLabel(String(row.source)) }}</template>
          <template #cell-deviceId="{ row }">{{ row.deviceId ?? '——' }}</template>
        </DataTable>
      </section>
    </template>
  </section>
</template>

<style scoped>
.attendance-records,
.attendance-punches {
  background: #fff;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.attendance-records__header,
.attendance-punches__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--color-line);
}

.attendance-records__header h2,
.attendance-punches__header h3 {
  font-size: 15px;
}

.attendance-records__header p,
.attendance-punches__header p {
  margin-top: 3px;
  font-size: 11.5px;
}

.attendance-records__actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.attendance-records__count {
  padding: 3px 8px;
  color: var(--color-ink-muted);
  font-size: 11px;
  background: #f5f8f7;
  border-radius: 999px;
}

.attendance-records__error {
  margin: 12px 16px;
  padding: 8px 10px;
  color: #9f1c12;
  font-size: 11.5px;
  background: #feecea;
  border: 1px solid #f5c2bd;
  border-radius: 6px;
}

.attendance-punches {
  border-top: 0;
  border-radius: 0 0 var(--radius-md) var(--radius-md);
}
</style>
