<script setup lang="ts">
import { computed } from 'vue'
import { formatBusinessDate, formatDateTimeInTimezone } from '@/utils/format'
import {
  formatMetric,
  freshnessLabel,
  metricAvailabilityLabel,
  metricLabel,
  metricReasonText,
  type MetricCardMetric,
} from '../api'

const props = withDefaults(
  defineProps<{
    metric: MetricCardMetric
    asOf: string
    freshness: string
    freshnessAt?: string | null
    partialReason?: string | null
  }>(),
  { freshnessAt: null, partialReason: null },
)

const emit = defineEmits<{
  drill: [metric: MetricCardMetric]
}>()

const label = computed(() => metricLabel(props.metric.code, props.metric.label))
const formatted = computed(() => formatMetric(props.metric))
const availability = computed(() => metricAvailabilityLabel(props.metric.status))
const unavailable = computed(() => props.metric.status !== 'AVAILABLE')
const displayReason = computed(() => unavailable.value ? metricReasonText(props.metric) : (props.partialReason ?? ''))
const computedAtText = computed(() => formatDateTimeInTimezone(props.freshnessAt ?? props.metric.computedAt))
const scopeLabel = computed(() => props.metric.scopeLabel?.trim() || '按当前授权范围')
const drillLabel = computed(() => {
  if (unavailable.value) return '查看不可用原因'
  if (props.metric.code === 'headcount' || props.metric.code === 'probation') return '查看员工明细'
  if (props.metric.code === 'contract_expiring') return '查看合同明细'
  if (props.metric.code === 'pending_approvals') return '进入流程中心'
  if (props.metric.code === 'leave_liability') return '查看假期余额'
  if (props.metric.code === 'payroll_cost_by_entity') return '进入薪资核算'
  if (props.metric.code === 'recruitment_funnel') return '进入候选人'
  return '查看明细'
})
</script>

<template>
  <article
    class="metric-card metric-card--reporting"
    :data-testid="`metric-card-${metric.code}`"
    :aria-label="`${label}，${formatted.value}${formatted.unit}，${formatBusinessDate(asOf)}`"
  >
    <div class="metric-card__top">
      <span class="metric-card__label">{{ label }}</span>
      <span class="plain-chip" :class="{ 'plain-chip--warning': unavailable }">{{ availability }}</span>
    </div>

    <p class="metric-card__value" data-testid="metric-value">
      {{ formatted.value }}<span v-if="formatted.unit && !unavailable" class="metric-card__unit">{{ formatted.unit }}</span>
    </p>

    <p class="metric-card__meta">
      <span>截至 {{ formatBusinessDate(asOf) }}</span>
      <span>{{ scopeLabel }}</span>
      <span v-if="freshnessAt || metric.computedAt" class="small muted">计算于 {{ computedAtText }}</span>
      <span class="small muted">{{ freshnessLabel(freshness) }}</span>
    </p>

    <p v-if="displayReason" class="metric-card__reason" data-testid="metric-partial">
      {{ unavailable ? `${availability}：${displayReason}` : displayReason }}
    </p>

    <footer class="metric-card__footer">
      <el-button
        link
        type="primary"
        :data-testid="`metric-drill-${metric.code}`"
        @click="emit('drill', metric)"
      >
        {{ drillLabel }}
      </el-button>
    </footer>
  </article>
</template>

<style scoped>
.metric-card--reporting {
  display: flex;
  flex-direction: column;
  width: 100%;
  min-height: 136px;
  padding: var(--v25-space-4);
  color: var(--v25-text);
  text-align: left;
  background: var(--v25-surface);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
  box-shadow: var(--v25-shadow-card);
}

.metric-card__top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--v25-space-2);
}

.metric-card__label {
  font-weight: 600;
}

.metric-card__value {
  margin: var(--v25-space-3) 0 0;
  font-size: 26px;
  font-weight: 700;
  line-height: 1.2;
}

.metric-card__unit {
  margin-left: 4px;
  color: var(--v25-text-muted);
  font-size: 13px;
  font-weight: 500;
}

.metric-card__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin: var(--v25-space-2) 0 0;
  color: var(--v25-text-muted);
  font-size: 11px;
}

.metric-card__reason {
  margin: var(--v25-space-2) 0 0;
  padding: var(--v25-space-2);
  color: var(--v25-warning);
  font-size: 11px;
  line-height: 1.45;
  background: var(--v25-warning-soft);
  border-radius: var(--v25-radius-control);
}

.metric-card__footer {
  margin-top: auto;
  padding-top: var(--v25-space-3);
}

.plain-chip--warning {
  color: var(--v25-warning);
  background: var(--v25-warning-soft);
}
</style>
