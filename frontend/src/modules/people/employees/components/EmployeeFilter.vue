<script setup lang="ts">
import { reactive, watch } from 'vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import SearchField from '@/shared/ui/SearchField.vue'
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

const defaults = reactive({
  asOf: props.asOf,
  q: '',
  orgUnitId: '',
  includeArchived: false,
})

watch(() => props.asOf, (value) => { local.asOf = value; defaults.asOf = value })
watch(() => props.q, (value) => { local.q = value })
watch(() => props.orgUnitId, (value) => { local.orgUnitId = value === undefined ? '' : String(value) })
watch(() => props.includeArchived, (value) => { local.includeArchived = value })

function payload(): EmployeeFilterValue {
  return {
    as_of: local.asOf,
    q: local.q.trim(),
    org_unit_id: local.orgUnitId === '' ? undefined : Number(local.orgUnitId),
    include_archived: local.includeArchived,
  }
}

function query(): void {
  if (props.disabled) return
  emit('change', payload())
}

function reset(): void {
  local.q = defaults.q
  local.orgUnitId = defaults.orgUnitId
  local.includeArchived = defaults.includeArchived
  query()
}
</script>

<template>
  <SearchPanel
    :model-value="local"
    :defaults="defaults"
    :whitelist="['asOf', 'q', 'orgUnitId', 'includeArchived']"
    :loading="props.disabled"
    aria-label="员工筛选"
    data-testid="employee-filter"
    @query="query"
    @reset="reset"
  >
    <SearchField label="搜索" prop="q">
      <el-input
        v-model="local.q"
        type="search"
        aria-label="搜索员工"
        placeholder="员工编号或姓名"
        :disabled="disabled"
        clearable
      />
    </SearchField>
    <SearchField label="业务日期" prop="asOf">
      <el-date-picker
        v-model="local.asOf"
        type="date"
        value-format="YYYY-MM-DD"
        aria-label="业务日期"
        :disabled="disabled"
        :clearable="false"
      />
    </SearchField>
    <SearchField label="部门" prop="orgUnitId">
      <el-select v-model="local.orgUnitId" aria-label="按部门筛选" :disabled="disabled">
        <el-option label="全部部门" value="" />
        <el-option
          v-for="unit in orgUnits"
          :key="unit.id"
          :value="String(unit.id)"
          :label="unit.code ? `${unit.name}（${unit.code}）` : unit.name"
        />
      </el-select>
    </SearchField>
    <SearchField label="归档" prop="includeArchived">
      <el-checkbox v-model="local.includeArchived" aria-label="包含已归档" :disabled="disabled">
        包含已归档
      </el-checkbox>
    </SearchField>
  </SearchPanel>
</template>
