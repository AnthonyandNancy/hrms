<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import { filterLabel, reportDomainLabel, type OrgUnitOption, type ReportDefinition } from '../api'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'

export type ReportRunPayload = {
  asOf: string
  filters: Record<string, string>
}

const props = withDefaults(
  defineProps<{
    definition: ReportDefinition
    asOf: string
    filters: Record<string, string>
    orgUnits?: OrgUnitOption[]
    running?: boolean
  }>(),
  { orgUnits: () => [], running: false },
)

const emit = defineEmits<{
  'update:asOf': [value: string]
  'update:filters': [value: Record<string, string>]
  run: [payload: ReportRunPayload]
}>()

const filterRows = computed(() => props.definition.filters)

/**
 * The runner keeps its own draft so a parameter edit never runs the report.
 * Only 查询 and 重置 emit `run`, and both send the complete payload because the
 * parent's props update asynchronously and would still hold the old values.
 */
const draft = reactive<{ asOf: string; filters: Record<string, string> }>({
  asOf: props.asOf,
  filters: { ...props.filters },
})

const defaults = computed<Record<string, string>>(() => {
  const value: Record<string, string> = { asOf: props.asOf }
  for (const filter of props.definition.filters) value[filter.key] = filter.options[0] ?? ''
  return value
})

watch(
  () => [props.asOf, props.filters, props.definition.code] as const,
  () => {
    draft.asOf = props.asOf
    draft.filters = { ...props.filters }
  },
  { deep: true },
)

function optionsFor(options: string[]): Array<{ value: string; label: string }> {
  return options.map((option) => ({ value: option, label: option }))
}

function orgUnitOf(key: string): number | null {
  const raw = draft.filters[key] ?? ''
  return /^\d+$/.test(raw) ? Number(raw) : null
}

function setFilter(key: string, value: string | number | null): void {
  draft.filters[key] = value === null ? '' : String(value)
}

function runDraft(): void {
  draft.asOf = /^\d{4}-\d{2}-\d{2}$/.test(draft.asOf) ? draft.asOf : props.asOf
  // Match the SearchPanel normalisation: blank filters are absent, not ''.
  const applied = Object.fromEntries(
    Object.entries(draft.filters).filter(([, value]) => value !== '' && value !== null && value !== undefined),
  )
  emit('update:asOf', draft.asOf)
  emit('update:filters', applied)
  emit('run', { asOf: draft.asOf, filters: applied })
}

function resetDraft(): void {
  const defaultsForRun = defaults.value
  draft.asOf = defaultsForRun.asOf ?? props.asOf
  draft.filters = {}
  for (const filter of props.definition.filters) draft.filters[filter.key] = defaultsForRun[filter.key] ?? ''
  runDraft()
}
</script>

<template>
  <section class="panel report-runner" data-testid="report-runner">
    <div class="panel__header">
      <div>
        <h2 class="panel__title">{{ definition.name }}</h2>
        <p class="panel__subtitle">{{ definition.description }}</p>
      </div>
      <div class="report-runner__chips">
        <span class="plain-chip">{{ reportDomainLabel(definition.domain ?? '') }}</span>
        <span class="plain-chip">{{ definition.fields.length }} 个字段</span>
      </div>
    </div>

    <SearchPanel
      :model-value="draft.filters"
      :defaults="defaults"
      :loading="running"
      submit-test-id="report-run"
      reset-test-id="report-reset"
      class="report-parameters"
      @query="runDraft"
      @reset="resetDraft"
    >
      <SearchField label="业务日期" prop="asOf">
        <BusinessDatePicker
          v-model="draft.asOf"
          data-testid="report-as-of"
          aria-label="业务日期"
          placeholder="选择业务日期"
        />
      </SearchField>

      <SearchField v-for="filter in filterRows" :key="filter.key" :label="filterLabel(filter.key, filter.label)" :prop="filter.key">
        <DepartmentPicker
          v-if="filter.type === 'ORG'"
          :model-value="orgUnitOf(filter.key)"
          :as-of="draft.asOf"
          :data-testid="`report-filter-${filter.key}`"
          :label="filterLabel(filter.key, filter.label)"
          @update:model-value="setFilter(filter.key, $event)"
        />
        <el-select
          v-else-if="filter.type === 'SELECT'"
          :model-value="draft.filters[filter.key] ?? ''"
          :data-testid="`report-filter-${filter.key}`"
          :aria-label="filterLabel(filter.key, filter.label)"
          clearable
          placeholder="全部"
          @update:model-value="setFilter(filter.key, $event)"
        >
          <el-option label="全部" value="" />
          <el-option v-for="option in optionsFor(filter.options)" :key="option.value" :value="option.value" :label="option.label" />
        </el-select>
        <el-input
          v-else
          :model-value="draft.filters[filter.key] ?? ''"
          :data-testid="`report-filter-${filter.key}`"
          :aria-label="filterLabel(filter.key, filter.label)"
          @update:model-value="setFilter(filter.key, $event)"
        />
      </SearchField>
    </SearchPanel>
  </section>
</template>

<style scoped>
.report-runner__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

</style>
