<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import { computed } from 'vue'
import { filterLabel, reportDomainLabel, type OrgUnitOption, type ReportDefinition } from '../api'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'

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
  run: []
}>()

const filterRows = computed(() => props.definition.filters)

const asOfModel = computed({
  get: () => props.asOf,
  set: (value: string) => { if (/^\d{4}-\d{2}-\d{2}$/.test(value)) emit('update:asOf', value) },
})

function setFilter(key: string, value: string | number | null): void {
  emit('update:filters', { ...props.filters, [key]: value === null ? '' : String(value) })
}

function optionsFor(options: string[]): Array<{ value: string; label: string }> {
  return options.map((option) => ({ value: option, label: option }))
}

function orgUnitOf(key: string): number | null {
  const raw = props.filters[key] ?? ''
  return /^\d+$/.test(raw) ? Number(raw) : null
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

    <BusinessForm :model="({ asOf: asOfModel, ...filters } as Record<string, unknown>)" :columns="1" class="panel__body report-parameters" @submit="emit('run')">
      <SearchField label="业务日期" prop="asOf">
        <BusinessDatePicker
          v-model="asOfModel"
          data-testid="report-as-of"
          aria-label="业务日期"
          placeholder="选择业务日期"
        />
      </SearchField>

      <BusinessField v-for="filter in filterRows" :key="filter.key" :label="filterLabel(filter.key, filter.label)" prop="field">
        <DepartmentPicker
          v-if="filter.type === 'ORG'"
          :model-value="orgUnitOf(filter.key)"
          :as-of="asOf"
          :data-testid="`report-filter-${filter.key}`"
          :label="filterLabel(filter.key, filter.label)"
          @update:model-value="setFilter(filter.key, $event)"
        />
        <el-select
          v-else-if="filter.type === 'SELECT'"
          :model-value="filters[filter.key] ?? ''"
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
          :model-value="filters[filter.key] ?? ''"
          :data-testid="`report-filter-${filter.key}`"
          :aria-label="filterLabel(filter.key, filter.label)"
          @update:model-value="setFilter(filter.key, $event)"
        />
      </BusinessField>

      <el-button
        type="primary"
        :loading="running"
        :disabled="running"
        data-testid="report-run"
        @click="emit('run')"
      >
        {{ running ? '正在查询' : '运行报表' }}
      </el-button>
    </BusinessForm>
  </section>
</template>

<style scoped>
.report-runner__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.report-parameters {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
}

.report-parameter {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--color-ink-secondary);
  font-size: 11px;
}

.report-parameter input,
.report-parameter select {
  min-width: 140px;
  padding: 7px 9px;
  font: inherit;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
}
</style>
