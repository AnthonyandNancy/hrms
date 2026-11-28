<script setup lang="ts">
import { computed, nextTick, onMounted, onUpdated, ref, watch } from 'vue'
import type { StatusTone } from '@/utils/status'
import { formatBusinessDate } from '@/utils/format'
import type { EmployeeRow } from '../api'
import { DISPLAY_CODES, translate } from '@/shared/display/dictionary'

const props = withDefaults(
  defineProps<{
    rows: EmployeeRow[]
    total: number
    page: number
    pageSize: number
    loading?: boolean
    archivedVisible?: boolean
    canArchive?: boolean
    canRestore?: boolean
  }>(),
  { loading: false, archivedVisible: true, canArchive: false, canRestore: false },
)

const emit = defineEmits<{
  'update:page': [page: number]
  'update:pageSize': [pageSize: number]
  view: [row: EmployeeRow]
  archive: [row: EmployeeRow]
  restore: [row: EmployeeRow]
}>()

const STATUS_TONES: Record<string, StatusTone> = {
  [DISPLAY_CODES.employeeStatus.active]: 'success',
  [DISPLAY_CODES.employeeStatus.probation]: 'info',
  [DISPLAY_CODES.employeeStatus.leave]: 'warning',
  [DISPLAY_CODES.employeeStatus.onLeave]: 'warning',
  [DISPLAY_CODES.employeeStatus.suspended]: 'warning',
  [DISPLAY_CODES.employeeStatus.terminated]: 'muted',
}

const pageCount = computed(() => Math.max(1, Math.ceil(props.total / props.pageSize)))
const tableRoot = ref<HTMLElement | null>(null)

function statusLabel(row: EmployeeRow): string {
  return translate('people', 'employeeStatus', row.status, '未知状态').label
}

function statusTone(row: EmployeeRow): StatusTone {
  if (row.archived_at !== null) return 'muted'
  return STATUS_TONES[row.status] ?? 'muted'
}

function typeLabel(row: EmployeeRow): string {
  return translate('people', 'employmentType', row.employment_type, '未设置').label
}

function hireDate(row: EmployeeRow): string {
  return formatBusinessDate(row.hire_date ?? row.valid_from)
}

function isArchived(row: EmployeeRow): boolean {
  return row.archived_at !== null
}

function rowClassName({ row }: { row: EmployeeRow }): string {
  return `employee-row employee-row-${String(row.employment_id)}${isArchived(row) ? ' employee-table__row--archived' : ''}`
}

/**
 * Element Plus does not expose per-row attributes. Tag the rendered body rows
 * deterministically so the existing employee-row-* test contract survives.
 */
function syncRowAttributes(): void {
  void nextTick(() => {
    const table = tableRoot.value?.querySelector<HTMLElement>('.el-table')
    if (!table) return
    table.querySelectorAll<HTMLElement>('tbody > tr.employee-row').forEach((row) => {
      const match = /employee-row-(\d+)/.exec(row.className)
      if (match !== null) row.setAttribute('data-testid', `employee-row-${match[1]}`)
    })
  })
}

watch(() => props.rows, syncRowAttributes, { deep: false })
onMounted(syncRowAttributes)
onUpdated(syncRowAttributes)
</script>

<template>
  <section class="employee-table" data-testid="employee-table">
    <div ref="tableRoot" class="employee-table__scroller" role="region" aria-label="员工列表，可横向滚动" tabindex="0">
      <p class="visually-hidden employee-table__caption">
        员工列表，共 {{ total }} 条，第 {{ page }} 页，共 {{ pageCount }} 页
      </p>
      <el-table
        :data="loading ? [] : rows"
        row-key="employment_id"
        class="employee-table__el"
        border
        stripe
        :row-class-name="rowClassName"
        data-testid="employee-table-grid"
        @row-click="(row: EmployeeRow) => emit('view', row)"
      >
        <template #empty>
          <div v-if="!loading" class="employee-table__empty">
            <p>没有匹配的员工记录</p>
          </div>
        </template>

        <el-table-column prop="employee_no" label="员工编号" min-width="110">
          <template #default="{ row }">
            <span class="mono">{{ row.employee_no }}</span>
          </template>
        </el-table-column>
        <el-table-column label="姓名" min-width="130">
          <template #default="{ row }">
            <span>{{ row.person_name }}</span>
            <span v-if="isArchived(row)" class="employee-table__archived-mark">已归档</span>
          </template>
        </el-table-column>
        <el-table-column label="部门" min-width="120">
          <template #default="{ row }">{{ row.department_name ?? '—' }}</template>
        </el-table-column>
        <el-table-column label="岗位" min-width="120">
          <template #default="{ row }">{{ row.position_name ?? '—' }}</template>
        </el-table-column>
        <el-table-column label="状态" min-width="130">
          <template #default="{ row }">
            <span class="employee-table__status" :class="`employee-table__status--${statusTone(row)}`">
              {{ statusLabel(row) }}
            </span>
            <small class="employee-table__type">{{ typeLabel(row) }}</small>
          </template>
        </el-table-column>
        <el-table-column label="入职日期" min-width="120">
          <template #default="{ row }">{{ hireDate(row) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="170" fixed="right">
          <template #default="{ row }">
            <div class="employee-table__actions" @click.stop>
              <a :href="`/hr/employees/${row.employment_id}`" class="employee-table__link">查看</a>
              <el-button
                v-if="canArchive && !isArchived(row)"
                link
                type="primary"
                size="small"
                data-testid="employee-archive"
                @click="emit('archive', row)"
              >
                归档
              </el-button>
              <el-button
                v-if="canRestore && isArchived(row)"
                link
                type="primary"
                size="small"
                data-testid="employee-restore"
                @click="emit('restore', row)"
              >
                恢复
              </el-button>
            </div>
          </template>
        </el-table-column>
      </el-table>
      <div v-if="loading" class="employee-table__loading" data-testid="employee-table-loading" aria-live="polite">
        <el-skeleton :rows="3" animated />
      </div>
    </div>

    <footer class="employee-table__footer">
      <span>
        共 {{ total }} 条记录
        <template v-if="archivedVisible">（含归档记录）</template>
        <template v-else>（已归档记录默认不显示，可勾选“包含已归档”查看）</template>
      </span>
      <el-pagination
        :current-page="page"
        :page-size="pageSize"
        :total="total"
        :page-sizes="[10, 20, 50]"
        layout="sizes, prev, pager, next"
        background
        size="small"
        prev-text="上一页"
        next-text="下一页"
        @current-change="emit('update:page', $event)"
        @size-change="emit('update:pageSize', $event)"
      />
    </footer>
  </section>
</template>

<style scoped>
.employee-table {
  overflow: hidden;
  background: #fff;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.employee-table__scroller {
  overflow-x: auto;
}

.employee-table__el {
  width: 100%;
}

.employee-table__el :deep(.el-table__body tr) {
  cursor: pointer;
}

.employee-table__row--archived {
  color: var(--color-ink-muted);
  background: color-mix(in srgb, var(--color-canvas) 65%, #fff);
}

.employee-table__archived-mark {
  margin-left: 6px;
  padding: 1px 6px;
  color: var(--color-ink-muted);
  font-size: 10px;
  border: 1px solid var(--color-line-strong);
  border-radius: 999px;
}

.employee-table__status {
  display: inline-block;
  padding: 2px 7px;
  font-size: 11px;
  border-radius: 999px;
}

.employee-table__status--success {
  color: var(--color-success);
  background: var(--color-success-soft);
}

.employee-table__status--info {
  color: var(--color-brand);
  background: var(--color-brand-soft);
}

.employee-table__status--warning {
  color: var(--color-warning);
  background: var(--color-warning-soft);
}

.employee-table__status--danger {
  color: var(--color-danger);
  background: var(--color-danger-soft);
}

.employee-table__type {
  margin-left: 6px;
  color: var(--color-ink-muted);
  font-size: 10px;
}

.employee-table__status--muted {
  color: var(--color-ink-muted);
  background: var(--color-canvas);
}

.employee-table__actions {
  display: flex;
  gap: 10px;
  align-items: center;
}

.employee-table__link {
  color: var(--color-brand);
  font-size: 12px;
  text-decoration: none;
}

.employee-table__link:hover {
  text-decoration: underline;
}

.employee-table__footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  color: var(--color-ink-muted);
  font-size: 11px;
}

.employee-table__loading {
  padding: 12px;
}
</style>
