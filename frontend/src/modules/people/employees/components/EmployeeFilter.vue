<script setup lang="ts">
import { onBeforeUnmount, reactive, watch } from 'vue'
import type { OrgUnitOption } from '../api'

export type EmployeeFilterValue = {
  as_of: string
  q: string
  org_unit_id?: number
  include_archived: boolean
}

const props = withDefaults(
  defineProps<{
    asOf: string
    q: string
    orgUnitId?: number
    includeArchived: boolean
    orgUnits?: OrgUnitOption[]
    disabled?: boolean
  }>(),
  { orgUnitId: undefined, orgUnits: () => [], disabled: false },
)

const emit = defineEmits<{ change: [value: EmployeeFilterValue] }>()

const local = reactive({
  asOf: props.asOf,
  q: props.q,
  orgUnitId: props.orgUnitId === undefined ? '' : String(props.orgUnitId),
  includeArchived: props.includeArchived,
})

watch(
  () => props.asOf,
  (value) => {
    local.asOf = value
  },
)
watch(
  () => props.q,
  (value) => {
    local.q = value
  },
)
watch(
  () => props.orgUnitId,
  (value) => {
    local.orgUnitId = value === undefined ? '' : String(value)
  },
)
watch(
  () => props.includeArchived,
  (value) => {
    local.includeArchived = value
  },
)

let timer: ReturnType<typeof setTimeout> | null = null

function payload(): EmployeeFilterValue {
  return {
    as_of: local.asOf,
    q: local.q.trim(),
    org_unit_id: local.orgUnitId === '' ? undefined : Number(local.orgUnitId),
    include_archived: local.includeArchived,
  }
}

/**
 * Every filter shares one short debounce. A request is only issued after the
 * operator stops changing the form; the page then resets to page 1.
 */
function schedule(): void {
  if (props.disabled) return
  if (timer !== null) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    emit('change', payload())
  }, 250)
}

function reset(): void {
  local.q = ''
  local.orgUnitId = ''
  local.includeArchived = false
  schedule()
}

onBeforeUnmount(() => {
  if (timer !== null) clearTimeout(timer)
})
</script>

<template>
  <section class="employee-filter" aria-label="员工筛选">
    <label class="employee-filter__field employee-filter__field--wide">
      <span>搜索</span>
      <el-input
        v-model="local.q"
        type="search"
        aria-label="搜索员工"
        placeholder="员工编号或姓名"
        :disabled="disabled"
        clearable
        @input="schedule"
      />
    </label>

    <label class="employee-filter__field">
      <span>业务日期</span>
      <el-date-picker
        v-model="local.asOf"
        type="date"
        value-format="YYYY-MM-DD"
        aria-label="业务日期"
        :disabled="disabled"
        :clearable="false"
        @change="schedule"
      />
    </label>

    <label class="employee-filter__field">
      <span>部门</span>
      <el-select
        v-model="local.orgUnitId"
        aria-label="按部门筛选"
        :disabled="disabled"
        @change="schedule"
      >
        <el-option label="全部部门" value="" />
        <el-option
          v-for="unit in orgUnits"
          :key="unit.id"
          :value="String(unit.id)"
          :label="unit.code ? `${unit.name}（${unit.code}）` : unit.name"
        />
      </el-select>
    </label>

    <el-checkbox
      v-model="local.includeArchived"
      class="employee-filter__check"
      aria-label="包含已归档"
      :disabled="disabled"
      @change="schedule"
    >
      包含已归档
    </el-checkbox>

    <el-button class="employee-filter__reset" :disabled="disabled" @click="reset">
      重置筛选
    </el-button>
  </section>
</template>

<style scoped>
.employee-filter {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 14px;
  align-items: flex-end;
  padding: 12px 14px;
  background: #fff;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.employee-filter__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 170px;
  color: var(--color-ink-muted);
  font-size: 11px;
}

.employee-filter__field--wide {
  flex: 1 1 230px;
}

.employee-filter__field > span,
.employee-filter__check > span {
  font-weight: 600;
}

.employee-filter__field :deep(.el-input),
.employee-filter__field :deep(.el-select),
.employee-filter__field :deep(.el-date-editor) {
  width: 100%;
}

.employee-filter__check {
  min-height: 32px;
  color: var(--color-ink-secondary);
  font-size: 12px;
}
</style>
