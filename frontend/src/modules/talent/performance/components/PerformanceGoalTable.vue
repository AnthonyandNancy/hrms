<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import {
  goalWeightTotal,
  validateGoalWeights,
  validateScoreInput,
  type PerformanceGoalDraft,
} from '../api'

const props = withDefaults(
  defineProps<{
    goals: PerformanceGoalDraft[]
    readOnly?: boolean
    /** 'self' hides manager inputs; 'manager' hides self inputs. */
    mode?: 'edit' | 'self' | 'manager'
  }>(),
  { readOnly: false, mode: 'edit' },
)

const emit = defineEmits<{
  'update:goals': [goals: PerformanceGoalDraft[]]
}>()

const localGoals = ref<PerformanceGoalDraft[]>(props.goals.map((goal) => ({ ...goal })))

watch(
  () => props.goals,
  (goals) => {
    localGoals.value = goals.map((goal) => ({ ...goal }))
  },
  { deep: true },
)

const total = computed(() => goalWeightTotal(localGoals.value))
const validation = computed(() => validateGoalWeights(localGoals.value))

const columns = computed<DataTableColumn[]>(() => {
  const result: DataTableColumn[] = [
    { key: 'title', label: '目标', minWidth: '150px' },
    { key: 'weight', label: '权重（%）', width: '120px' },
    { key: 'targetValue', label: '目标值', minWidth: '150px' },
    { key: 'selfScore', label: '自评分数', minWidth: '130px' },
    { key: 'managerScore', label: '主管分数', minWidth: '130px' },
  ]
  if (!props.readOnly) result.push({ key: 'actions', label: '操作', width: '90px' })
  return result
})

const rows = computed<Array<Record<string, unknown>>>(() =>
  localGoals.value.map((goal, index) => ({ ...goal, id: index, index })),
)

const emptyTitle = computed(() =>
  props.readOnly ? '该评估还没有目标。' : '该评估还没有目标。请添加目标后再保存。',
)

function emitGoals(next: PerformanceGoalDraft[]): void {
  localGoals.value = next
  emit('update:goals', next.map((goal) => ({ ...goal })))
}

function update(index: number, patch: Partial<PerformanceGoalDraft>): void {
  emitGoals(localGoals.value.map((goal, position) =>
    position === index ? { ...goal, ...patch } : goal,
  ))
}

function updateWeight(index: number, raw: string): void {
  const parsed = /^-?\d+$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN
  update(index, { weight: Number.isSafeInteger(parsed) ? parsed : 0 })
}

function addGoal(): void {
  emitGoals([
    ...localGoals.value,
    { title: '', targetValue: '', weight: 0, selfScore: '', managerScore: '' },
  ])
}

function removeGoal(index: number): void {
  emitGoals(localGoals.value.filter((_, position) => position !== index))
}

function scoreError(value: string): string | null {
  return validateScoreInput(value)
}
</script>

<template>
  <section class="performance-goals" data-testid="performance-goal-table">
    <header class="performance-goals__header">
      <div>
        <h3 class="performance-goals__title">绩效目标</h3>
        <p class="performance-goals__hint">
          权重为整数百分比，逐项必须在 1 到 100 之间，合计必须等于 100。分数按服务端原文
          保留，不进行浮点换算。
        </p>
      </div>
      <p
        class="performance-goals__total"
        :data-valid="validation.valid"
        data-testid="goal-weight-total"
        aria-live="polite"
      >
        权重合计：<strong>{{ total }} / 100</strong>
        <span v-if="validation.valid">（100% 权重已分配）</span>
      </p>
    </header>

    <p v-if="!validation.valid" class="performance-goals__error" role="alert" data-testid="goal-weight-error">
      {{ validation.errors.join(' ') }}
    </p>

    <DataTable
      :columns="columns"
      :rows="rows"
      :total="rows.length"
      :page="1"
      :page-size="Math.max(1, rows.length)"
      row-key="id"
      :row-test-id="(row) => `goal-row-${String(row.index)}`"
      :empty-title="emptyTitle"
    >
      <template #cell-title="{ row }">
        <span v-if="readOnly" :data-testid="`goal-title-${String(row.index)}`">{{ row.title }}</span>
        <el-input
          v-else
          :model-value="String(row.title)"
          type="text"
          maxlength="200"
          placeholder="目标标题"
          :data-testid="`goal-title-${String(row.index)}`"
          @update:model-value="(value: string) => update(Number(row.index), { title: value })"
        />
      </template>

      <template #cell-weight="{ row }">
        <span v-if="readOnly" :data-testid="`goal-weight-${String(row.index)}`">{{ row.weight }}%</span>
        <el-input
          v-else
          :model-value="String(row.weight)"
          type="number"
          min="1"
          max="100"
          step="1"
          inputmode="numeric"
          class="performance-goals__weight-input"
          :aria-invalid="Number(row.weight) < 1 || Number(row.weight) > 100 ? 'true' : undefined"
          :data-testid="`goal-weight-${String(row.index)}`"
          @update:model-value="(value: string) => updateWeight(Number(row.index), value)"
        />
      </template>

      <template #cell-targetValue="{ row }">
        <span v-if="readOnly" :data-testid="`goal-target-${String(row.index)}`">{{ row.targetValue }}</span>
        <el-input
          v-else
          :model-value="String(row.targetValue)"
          type="text"
          maxlength="120"
          placeholder="目标值"
          :data-testid="`goal-target-${String(row.index)}`"
          @update:model-value="(value: string) => update(Number(row.index), { targetValue: value })"
        />
      </template>

      <template #cell-selfScore="{ row }">
        <span v-if="readOnly" :data-testid="`goal-self-score-${String(row.index)}`">
          {{ row.selfScore === '' ? '—' : row.selfScore }}
        </span>
        <template v-else>
          <el-input
            :model-value="String(row.selfScore)"
            type="text"
            inputmode="decimal"
            placeholder="0-100"
            :disabled="mode === 'manager'"
            :aria-invalid="scoreError(String(row.selfScore)) !== null ? 'true' : undefined"
            :data-testid="`goal-self-score-${String(row.index)}`"
            @update:model-value="(value: string) => update(Number(row.index), { selfScore: value })"
          />
          <small v-if="scoreError(String(row.selfScore))" class="performance-goals__field-error">
            {{ scoreError(String(row.selfScore)) }}
          </small>
        </template>
      </template>

      <template #cell-managerScore="{ row }">
        <span v-if="readOnly" :data-testid="`goal-manager-score-${String(row.index)}`">
          {{ row.managerScore === '' ? '—' : row.managerScore }}
        </span>
        <template v-else>
          <el-input
            :model-value="String(row.managerScore)"
            type="text"
            inputmode="decimal"
            placeholder="0-100"
            :disabled="mode === 'self'"
            :aria-invalid="scoreError(String(row.managerScore)) !== null ? 'true' : undefined"
            :data-testid="`goal-manager-score-${String(row.index)}`"
            @update:model-value="(value: string) => update(Number(row.index), { managerScore: value })"
          />
          <small v-if="scoreError(String(row.managerScore))" class="performance-goals__field-error">
            {{ scoreError(String(row.managerScore)) }}
          </small>
        </template>
      </template>

      <template #cell-actions="{ row }">
        <el-button
          link
          type="danger"
          :data-testid="`goal-remove-${String(row.index)}`"
          @click="removeGoal(Number(row.index))"
        >
          移除
        </el-button>
      </template>
    </DataTable>

    <el-button
      v-if="!readOnly"
      class="performance-goals__add"
      data-testid="goal-add"
      @click="addGoal"
    >
      添加目标
    </el-button>
  </section>
</template>

<style scoped>
.performance-goals {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-3);
}

.performance-goals__header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--v25-space-3);
}

.performance-goals__title {
  margin: 0;
  font-size: var(--v25-font-size-body);
}

.performance-goals__hint {
  margin: var(--v25-space-1) 0 0;
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
  line-height: 1.5;
}

.performance-goals__total {
  margin: 0;
  padding: var(--v25-space-1) var(--v25-space-3);
  border-radius: 999px;
  background: var(--v25-danger-soft);
  color: var(--v25-danger);
  font-size: var(--v25-font-size-small);
  white-space: nowrap;
}

.performance-goals__total[data-valid='true'] {
  background: var(--v25-success-soft);
  color: var(--v25-success);
}

.performance-goals__error {
  margin: 0;
  padding: var(--v25-space-2) var(--v25-space-3);
  border: 1px solid var(--v25-danger-soft);
  border-radius: var(--v25-radius-card);
  background: var(--v25-danger-soft);
  color: var(--v25-danger);
  font-size: var(--v25-font-size-small);
}

.performance-goals__field-error {
  display: block;
  margin-top: var(--v25-space-1);
  color: var(--v25-danger);
  font-size: var(--v25-font-size-small);
}

.performance-goals__weight-input {
  text-align: right;
}

.performance-goals__add {
  align-self: flex-start;
}
</style>
