<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ApiError } from '@/api/errors'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import {
  assignmentTypeLabel,
  listPositionStaff,
  type PositionStaff,
  type PositionStaffPage,
} from '../api'

const props = defineProps<{
  positionId: number | null
  asOf: string
  canRead: boolean
}>()

defineOptions({ name: 'PositionStaffPanel' })

const loading = ref(false)
const page = ref<PositionStaffPage | null>(null)
const errorMessage = ref('')
const errorRequestId = ref<string | null>(null)

const columns: DataTableColumn[] = [
  { key: 'employee_no', label: '工号', width: '100px' },
  { key: 'person_name', label: '姓名', minWidth: '120px' },
  { key: 'assignment_type', label: '任职类型', minWidth: '110px' },
  { key: 'is_primary', label: '是否主岗', width: '90px' },
  { key: 'valid_from', label: '生效日期', minWidth: '110px' },
  { key: 'valid_to', label: '失效日期', minWidth: '110px' },
]

const staffRows = computed(() => (page.value?.items ?? []).map((row) => ({
  ...row,
  assignment_type: typeLabel(row),
  is_primary: row.is_primary ? '是' : '否',
  valid_to: row.valid_to === '9999-12-31' ? '长期' : row.valid_to,
})))

let requestSequence = 0

async function load(): Promise<void> {
  if (props.positionId === null || !props.canRead) {
    page.value = null
    errorMessage.value = ''
    return
  }

  const sequence = ++requestSequence
  loading.value = true
  errorMessage.value = ''
  errorRequestId.value = null

  try {
    const next = await listPositionStaff(props.positionId, props.asOf)
    if (sequence !== requestSequence) return
    page.value = next
  } catch (error) {
    if (sequence !== requestSequence) return
    page.value = null
    errorMessage.value = error instanceof Error ? error.message : '在岗人员加载失败。'
    errorRequestId.value = error instanceof ApiError ? error.requestId : null
  } finally {
    if (sequence === requestSequence) loading.value = false
  }
}

function typeLabel(row: PositionStaff): string {
  return assignmentTypeLabel(row.assignment_type)
}

watch(
  () => [props.positionId, props.asOf, props.canRead] as const,
  () => {
    void load()
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  requestSequence += 1
})
</script>

<template>
  <section class="staff-panel" data-testid="position-staff-panel">
    <header class="staff-panel__header">
      <div>
        <h3 class="staff-panel__title">在岗人员</h3>
        <p class="staff-panel__subtitle">
          人数与人员来自有效任职（assignment）投影，按业务日期读取；本页不提供人工改写入口。
        </p>
      </div>
      <el-button
        data-testid="position-staff-refresh"
        :disabled="loading || positionId === null || !canRead"
        @click="load"
      >
        刷新
      </el-button>
    </header>

    <p v-if="!canRead" class="staff-panel__state" data-testid="position-staff-gap">
      当前账号缺少 org.position.staff.read 能力，无法查看在岗人员。
    </p>
    <p v-else-if="positionId === null" class="staff-panel__state">请先选择一个岗位。</p>
    <p v-else-if="loading" class="staff-panel__state" data-testid="position-staff-loading">
      正在加载在岗人员…
    </p>
    <p
      v-else-if="errorMessage !== ''"
      class="staff-panel__state staff-panel__state--error"
      data-testid="position-staff-error"
    >
      {{ errorMessage }}
      <span v-if="errorRequestId">（请求编号 {{ errorRequestId }}）</span>
      <el-button link type="primary" @click="load">重试</el-button>
    </p>

    <template v-else>
      <p v-if="(page?.items.length ?? 0) === 0" class="staff-panel__state" data-testid="position-staff-empty">
        该岗位在所选业务日期没有在岗任职。
      </p>
      <DataTable
        v-else
        :columns="columns"
        :rows="staffRows as unknown as Array<Record<string, unknown>>"
        :total="page?.total ?? 0"
        :page="1"
        :page-size="Math.max(1, page?.total ?? 1)"
        row-key="assignment_id"
        data-testid="position-staff-table"
        empty-title="该岗位在所选业务日期没有在岗任职"
      />
    </template>
  </section>
</template>

<style scoped>
.staff-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.staff-panel__header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
}

.staff-panel__title {
  margin: 0;
  font-size: 13px;
  font-weight: 650;
}

.staff-panel__subtitle {
  margin: 3px 0 0;
  color: var(--color-ink-muted);
  font-size: 11px;
}

.staff-panel__state {
  margin: 0;
  padding: 10px 12px;
  color: var(--color-ink-muted);
  font-size: 12px;
  background: var(--color-canvas);
  border-radius: var(--radius-sm);
}

.staff-panel__state--error {
  color: var(--color-danger);
  background: var(--color-danger-soft);
}

</style>
