<script setup lang="ts">
import { computed, nextTick, onMounted, onUpdated, ref, watch } from 'vue'
import {
  orgUnitName,
  positionGradeLabel,
  positionStatusLabel,
  type OrgUnitOption,
  type Position,
  type PositionGrade,
} from '../api'
import { DISPLAY_CODES } from '@/shared/display/dictionary'

const props = withDefaults(
  defineProps<{
    rows: readonly Position[]
    total: number
    page: number
    pageSize?: number
    orgUnits?: readonly OrgUnitOption[]
    grades?: readonly PositionGrade[]
  }>(),
  { orgUnits: () => [], grades: () => [], pageSize: 10 },
)

const emit = defineEmits<{
  'update:page': [page: number]
  view: [row: Position]
}>()

const tableRoot = ref<HTMLElement | null>(null)
const pageSize = computed(() => props.pageSize ?? 10)
const pageCount = computed(() => Math.max(1, Math.ceil(props.total / pageSize.value)))

function headcountLimit(row: Position): string {
  return row.headcount_limit === null ? '未设置' : `${row.headcount_limit} 人`
}

function occupancyText(row: Position): string {
  return row.occupancy === null ? '—' : `${row.occupancy} 人`
}

function vacanciesText(row: Position): string {
  return row.vacancies === null ? '—' : `${row.vacancies} 人`
}

function overLimit(row: Position): boolean {
  return (
    row.headcount_limit !== null &&
    row.occupancy !== null &&
    row.occupancy > row.headcount_limit
  )
}

function varianceText(row: Position): string {
  if (row.headcount_limit === null || row.occupancy === null) return ''
  const excess = row.occupancy - row.headcount_limit
  return `在岗 ${row.occupancy} 人，超过核定编制 ${excess} 人；如需调整在岗人员，请走员工异动流程。`
}

function statusTone(row: Position): string {
  if (row.status === DISPLAY_CODES.positionStatus.active) return 'active'
  if (row.status === DISPLAY_CODES.positionStatus.disabled) return 'disabled'
  return 'unknown'
}

function previousPage(): void {
  if (props.page > 1) emit('update:page', props.page - 1)
}

function nextPage(): void {
  if (props.page < pageCount.value) emit('update:page', props.page + 1)
}

function rowClassName({ rowIndex }: { rowIndex: number }): string {
  return `position-table__row v25-position-row-${rowIndex}`
}

/**
 * Element Plus does not expose per-row DOM attributes, so preserve the
 * existing position-row test contract by tagging rows from the same ordered
 * `rows` prop after each render.
 */
function syncRowAttributes(): void {
  void nextTick(() => {
    const table = tableRoot.value?.querySelector<HTMLElement>('.el-table')
    if (!table) return
    table.querySelectorAll<HTMLElement>('tbody > tr[class*="v25-position-row-"]').forEach((element) => {
      const match = /v25-position-row-(\d+)/.exec(element.className)
      const index = match === null ? -1 : Number(match[1])
      const row = props.rows[index]
      if (row !== undefined) element.setAttribute('data-testid', `position-row-${row.id}`)
    })
  })
}

watch(() => props.rows, syncRowAttributes, { deep: false })
onMounted(syncRowAttributes)
onUpdated(syncRowAttributes)
</script>

<template>
  <section class="position-table" data-testid="position-table">
    <div ref="tableRoot" class="position-table__scroller">
      <el-table
        :data="rows"
        row-key="id"
        :row-class-name="rowClassName"
        border
        size="small"
        class="position-table__el"
        table-layout="auto"
      >
        <el-table-column label="岗位编码" min-width="110">
          <template #default="{ row }">
            <span class="mono" :data-testid="`position-code-${row.id}`">{{ row.code }}</span>
          </template>
        </el-table-column>
        <el-table-column label="岗位名称" min-width="140">
          <template #default="{ row }">
            <span :data-testid="`position-title-${row.id}`">{{ row.title }}</span>
          </template>
        </el-table-column>
        <el-table-column label="部门" min-width="130">
          <template #default="{ row }">
            <span :data-testid="`position-org-${row.id}`">
              {{ orgUnitName(row.org_unit_id, orgUnits) }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="职级" min-width="120">
          <template #default="{ row }">
            <span :data-testid="`position-grade-${row.id}`">
              {{ positionGradeLabel(row.grade, grades) }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="编制（核定 / 在岗 / 空缺）" min-width="220">
          <template #default="{ row }">
            <span :data-testid="`position-headcount-${row.id}`">
              <span>核定 {{ headcountLimit(row) }}</span>
              <span class="position-table__separator">·</span>
              <span>在岗 {{ occupancyText(row) }}</span>
              <span class="position-table__separator">·</span>
              <span>空缺 {{ vacanciesText(row) }}</span>
            </span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <span
              :data-testid="`position-status-${row.id}`"
              class="position-table__status"
              :class="`position-table__status--${statusTone(row)}`"
            >
              {{ positionStatusLabel(row.status) }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="编制差异" min-width="200">
          <template #default="{ row }">
            <span
              v-if="overLimit(row)"
              :data-testid="`position-variance-${row.id}`"
              class="position-table__variance"
            >
              {{ varianceText(row) }}
            </span>
            <span v-else class="position-table__muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="90" fixed="right">
          <template #default="{ row }">
            <el-button
              link
              type="primary"
              :data-testid="`position-row-view-${row.id}`"
              @click="emit('view', row)"
            >
              查看
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <span class="position-table__empty">当前筛选条件下没有岗位。</span>
        </template>
      </el-table>
    </div>

    <footer class="position-table__footer">
      <span>共 {{ total }} 条记录</span>
      <nav class="position-table__pager" aria-label="岗位分页">
        <el-button
          data-testid="position-page-prev"
          :disabled="page <= 1"
          @click="previousPage"
        >
          上一页
        </el-button>
        <span class="position-table__page-indicator" data-testid="position-page-indicator">
          第 {{ page }} / {{ pageCount }} 页
        </span>
        <el-button
          data-testid="position-page-next"
          :disabled="page >= pageCount"
          @click="nextPage"
        >
          下一页
        </el-button>
      </nav>
    </footer>
  </section>
</template>

<style scoped>
.position-table {
  overflow: hidden;
  background: #fff;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.position-table__scroller {
  overflow-x: auto;
}

.position-table__el {
  width: 100%;
  font-size: 12px;
}

.position-table__separator {
  margin: 0 3px;
  color: var(--color-ink-muted);
}

.position-table__status {
  display: inline-block;
  padding: 2px 7px;
  font-size: 11px;
  border-radius: 999px;
}

.position-table__status--active {
  color: var(--color-success);
  background: var(--color-success-soft);
}

.position-table__status--disabled {
  color: var(--color-ink-muted);
  background: var(--color-canvas);
}

.position-table__status--unknown {
  color: var(--color-warning);
  background: var(--color-warning-soft);
}

.position-table__variance {
  display: inline-block;
  max-width: 260px;
  color: var(--color-warning);
  font-size: 11px;
  white-space: normal;
}

.position-table__muted,
.position-table__empty {
  color: var(--color-ink-muted);
}

.position-table__empty {
  padding: 22px;
  text-align: center;
}

.position-table__footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  color: var(--color-ink-muted);
  font-size: 11px;
}

.position-table__pager {
  display: flex;
  gap: 8px;
  align-items: center;
}

</style>
