<script setup lang="ts">
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import { computed, reactive, ref } from 'vue'
import { errorCopy } from '@/api/errors'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import {
  createOvertimePolicy,
  newIdempotencyKey,
  overtimeAllocationLabel,
  overtimePolicyStatusLabel,
  overtimeRoundingLabel,
  retireOvertimePolicy,
  stableSubmissionKey,
  type OvertimePoliciesResult,
  type OvertimePolicy,
  type StableSubmissionKey,
} from '../api'

/**
 * Policy browser for the single overtime workspace.
 *
 * The editor sends only the server-owned fields. Version allocation, overlap
 * validation, effective-date checks and retirement rules stay on the backend.
 */
const props = defineProps<{
  policies: OvertimePoliciesResult | null
  canManage: boolean
}>()

const emit = defineEmits<{
  changed: [message: string]
  error: [message: string]
}>()

const TIME_UNITS = [1, 5, 10, 15, 30, 60]
const ALLOCATIONS = ['EMPLOYEE_CHOICE', 'PAY', 'TIMEOFF', 'EMPLOYER_DECIDES']
const ROUNDINGS = ['HALF_UP', 'HALF_EVEN', 'DOWN', 'UP']
const MULTIPLIER = /^\d{1,6}\.\d{6,18}$/

const POLICY_COLUMNS: DataTableColumn[] = [
  { key: 'version', label: '版本', width: '80px' },
  { key: 'effective', label: '生效期间', minWidth: '190px' },
  { key: 'timeUnitMinutes', label: '时间单位', width: '105px' },
  { key: 'multiplier', label: '工作日倍率', width: '125px' },
  { key: 'statutoryHolidayMultiplier', label: '法定节假日倍率', width: '140px' },
  { key: 'compensation', label: '补偿', minWidth: '140px' },
  { key: 'allocation', label: '分配 / 舍入', minWidth: '150px' },
  { key: 'status', label: '状态', width: '100px' },
  { key: 'actions', label: '操作', minWidth: '180px' },
]

const editorOpen = ref(false)
const submitting = ref(false)
const validation = ref('')
const submissionKey = ref<StableSubmissionKey | null>(null)
const retiringId = ref<number | null>(null)
const retireReason = ref('')
const retireSubmitting = ref(false)

const form = reactive({
  effectiveFrom: '',
  effectiveTo: '',
  timeUnitMinutes: 30,
  multiplier: '1.500000',
  statutoryHolidayMultiplier: '3.000000',
  allowPay: true,
  allowTimeoff: true,
  allocation: 'EMPLOYEE_CHOICE',
  rounding: 'HALF_UP',
  legalBasis: '',
})

const items = computed(() => props.policies?.items ?? [])
const current = computed(() => props.policies?.current ?? null)

function openEditor(): void {
  if (!props.canManage) return
  editorOpen.value = true
  validation.value = ''
  submissionKey.value = null
}

function closeEditor(): void {
  if (submitting.value) return
  editorOpen.value = false
}

function startRetire(policy: OvertimePolicy): void {
  if (!props.canManage || policy.id === null || policy.status === 'RETIRED') return
  retiringId.value = policy.id
  retireReason.value = ''
}

function cancelRetire(): void {
  if (retireSubmitting.value) return
  retiringId.value = null
  retireReason.value = ''
}

function validate(): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.effectiveFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(form.effectiveTo)) {
    validation.value = '请选择有效的开始和结束日期。'
    return false
  }
  if (form.effectiveTo < form.effectiveFrom) {
    validation.value = '结束日期不得早于开始日期。'
    return false
  }
  if (!MULTIPLIER.test(form.multiplier) || !MULTIPLIER.test(form.statutoryHolidayMultiplier)) {
    validation.value = '倍率必须是至少 6 位小数的定点字符串。'
    return false
  }
  if (!form.allowPay && !form.allowTimeoff) {
    validation.value = '加班费与调休至少允许一种补偿方式。'
    return false
  }
  validation.value = ''
  return true
}

async function submit(): Promise<void> {
  if (!props.canManage || !validate()) return
  const payload = {
    effective_from: form.effectiveFrom,
    effective_to: form.effectiveTo,
    time_unit_minutes: form.timeUnitMinutes,
    multiplier: form.multiplier,
    statutory_holiday_multiplier: form.statutoryHolidayMultiplier,
    allow_pay: form.allowPay,
    allow_timeoff: form.allowTimeoff,
    allocation: form.allocation,
    rounding: form.rounding,
    legal_basis: form.legalBasis.trim(),
  }
  submissionKey.value = stableSubmissionKey(submissionKey.value, 'overtime-policy', payload)
  submitting.value = true
  try {
    const created = await createOvertimePolicy({
      effectiveFrom: form.effectiveFrom,
      effectiveTo: form.effectiveTo,
      timeUnitMinutes: form.timeUnitMinutes,
      multiplier: form.multiplier,
      statutoryHolidayMultiplier: form.statutoryHolidayMultiplier,
      allowPay: form.allowPay,
      allowTimeoff: form.allowTimeoff,
      allocation: form.allocation,
      rounding: form.rounding,
      legalBasis: form.legalBasis,
    }, submissionKey.value.key)
    emit('changed', `公司加班规则 v${created.version ?? '新'} 已发布。`)
    editorOpen.value = false
    submissionKey.value = null
  } catch (reason) {
    emit('error', errorCopy(reason))
  } finally {
    submitting.value = false
  }
}

async function retire(): Promise<void> {
  if (!props.canManage || retiringId.value === null) return
  if (retireReason.value.trim().length < 3) {
    validation.value = '停用原因至少需要 3 个字符。'
    return
  }
  retireSubmitting.value = true
  validation.value = ''
  try {
    const retired = await retireOvertimePolicy(retiringId.value, retireReason.value, newIdempotencyKey('overtime-policy-retire'))
    emit('changed', `公司加班规则 v${retired.version ?? retiringId.value} 已停用，历史版本保留。`)
    retiringId.value = null
    retireReason.value = ''
  } catch (reason) {
    emit('error', errorCopy(reason))
  } finally {
    retireSubmitting.value = false
  }
}
</script>

<template>
  <section
    class="overtime-policy-panel"
    data-testid="overtime-panel-policies"
    aria-labelledby="overtime-policy-title"
  >
    <header class="overtime-policy-panel__header">
      <div>
        <h2 id="overtime-policy-title">加班规则</h2>
        <p>公司规则按生效日期追加版本；停用只标记未来版本，不删除历史。倍率全程保持定点字符串。</p>
      </div>
      <el-button
        v-if="canManage"
        type="primary"
        data-testid="overtime-policy-create"
        @click="openEditor"
      >
        新建规则版本
      </el-button>
    </header>

    <p v-if="items.length === 0" class="overtime-policy-panel__empty" data-testid="overtime-policy-unconfigured" role="status">
      服务端尚未返回公司加班规则版本；页面不会套用代码内置默认值。
    </p>

    <DataTable
      v-else
      :columns="POLICY_COLUMNS"
      :rows="items as unknown as Array<Record<string, unknown>>"
      :total="items.length"
      :page="1"
      :page-size="Math.max(1, items.length)"
      row-key="id"
      :row-test-id="(row) => `overtime-policy-row-${String(row.id)}`"
      data-testid="overtime-policy-table"
      empty-title="服务端尚未返回公司加班规则版本"
    >
      <template #cell-version="{ row }"><span class="mono">v{{ row.version }}</span></template>
      <template #cell-effective="{ row }">{{ row.effectiveFrom ?? '—' }} 至 {{ row.effectiveTo ?? '—' }}</template>
      <template #cell-timeUnitMinutes="{ row }">{{ row.timeUnitMinutes ?? '—' }} 分钟</template>
      <template #cell-multiplier="{ row }"><span class="mono">{{ row.multiplier }}</span></template>
      <template #cell-statutoryHolidayMultiplier="{ row }"><span class="mono">{{ row.statutoryHolidayMultiplier }}</span></template>
      <template #cell-compensation="{ row }">
        {{ row.allowPay ? '加班费' : '' }}
        {{ row.allowPay && row.allowTimeoff ? ' / ' : '' }}
        {{ row.allowTimeoff ? '调休' : '' }}
      </template>
      <template #cell-allocation="{ row }">
        {{ overtimeAllocationLabel(String(row.allocation)) }} / {{ overtimeRoundingLabel(String(row.rounding)) }}
      </template>
      <template #cell-status="{ row }">{{ overtimePolicyStatusLabel(String(row.status)) }}</template>
      <template #cell-actions="{ row }">
        <div v-if="retiringId === Number(row.id)" class="overtime-policy-panel__retire">
          <el-input
            v-model="retireReason"
            :data-testid="`overtime-policy-retire-reason-${String(row.id)}`"
            maxlength="500"
            placeholder="停用原因"
          />
          <p v-if="validation" class="overtime-policy-panel__error" role="alert">{{ validation }}</p>
          <div class="overtime-policy-panel__retire-actions">
            <el-button size="small" :disabled="retireSubmitting" @click="cancelRetire">取消</el-button>
            <el-button
              type="danger"
              size="small"
              :disabled="retireSubmitting"
              :data-testid="`overtime-policy-retire-submit-${String(row.id)}`"
              @click="retire"
            >
              确认停用
            </el-button>
          </div>
        </div>
        <el-button
          v-else-if="canManage && row.status !== 'RETIRED' && row.retiredAt === null"
          size="small"
          :data-testid="`overtime-policy-retire-${String(row.id)}`"
          @click="startRetire(row as unknown as OvertimePolicy)"
        >
          停用
        </el-button>
        <span v-else>—</span>
      </template>
    </DataTable>

    <p v-if="current !== null" class="overtime-policy-panel__current" data-testid="overtime-policy-current">
      当前适用：v{{ current.version }}，{{ current.effectiveFrom }} 起；法定节假日倍率 {{ current.statutoryHolidayMultiplier }}。
    </p>

    <FormDialog
      v-model="editorOpen"
      title="新建加班规则版本"
      size="md"
      :confirm-loading="submitting"
    >
      <BusinessForm
        :model="form"
        :columns="2"
        data-testid="overtime-policy-editor"
        @submit="submit"
      >
        <label class="overtime-policy-panel__field">
          <span>生效开始</span>
          <el-date-picker
            v-model="form.effectiveFrom"
            type="date"
            value-format="YYYY-MM-DD"
            data-testid="overtime-policy-effective-from"
          />
        </label>
        <label class="overtime-policy-panel__field">
          <span>生效结束</span>
          <el-date-picker
            v-model="form.effectiveTo"
            type="date"
            value-format="YYYY-MM-DD"
            data-testid="overtime-policy-effective-to"
          />
        </label>
        <label class="overtime-policy-panel__field">
          <span>时间单位（分钟）</span>
          <el-select v-model="form.timeUnitMinutes">
            <el-option v-for="unit in TIME_UNITS" :key="unit" :value="unit" :label="String(unit)" />
          </el-select>
        </label>
        <label class="overtime-policy-panel__field">
          <span>工作日倍率</span>
          <el-input v-model="form.multiplier" class="mono" />
        </label>
        <label class="overtime-policy-panel__field">
          <span>法定节假日倍率</span>
          <el-input v-model="form.statutoryHolidayMultiplier" class="mono" />
        </label>
        <label class="overtime-policy-panel__field">
          <span>补偿分配</span>
          <el-select v-model="form.allocation">
            <el-option
              v-for="allocation in ALLOCATIONS"
              :key="allocation"
              :value="allocation"
              :label="overtimeAllocationLabel(allocation)"
            />
          </el-select>
        </label>
        <label class="overtime-policy-panel__field">
          <span>舍入方式</span>
          <el-select v-model="form.rounding">
            <el-option
              v-for="rounding in ROUNDINGS"
              :key="rounding"
              :value="rounding"
              :label="overtimeRoundingLabel(rounding)"
            />
          </el-select>
        </label>
        <label class="overtime-policy-panel__field">
          <span>法律依据</span>
          <el-input v-model="form.legalBasis" maxlength="255" placeholder="可选" />
        </label>
        <div class="overtime-policy-panel__checks">
          <el-checkbox v-model="form.allowPay">允许折算加班费</el-checkbox>
          <el-checkbox v-model="form.allowTimeoff">允许调休</el-checkbox>
        </div>
        <p v-if="validation" class="overtime-policy-panel__error" role="alert">{{ validation }}</p>
      </BusinessForm>
      <template #footer>
        <el-button :disabled="submitting" @click="closeEditor">取消</el-button>
        <el-button
          type="primary"
          :loading="submitting"
          :disabled="submitting"
          data-testid="overtime-policy-submit"
          @click="submit"
        >
          {{ submitting ? '发布中…' : '发布版本' }}
        </el-button>
      </template>
    </FormDialog>
  </section>
</template>

<style scoped>
.overtime-policy-panel {
  display: grid;
  gap: 12px;
  padding: 16px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
}

.overtime-policy-panel__header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
}

.overtime-policy-panel__header h2 {
  margin: 0;
  font-size: 16px;
}

.overtime-policy-panel__header p {
  margin: 4px 0 0;
  color: #64748b;
  font-size: 11.5px;
}

.overtime-policy-panel__empty,
.overtime-policy-panel__current {
  margin: 0;
  padding: 10px 12px;
  color: #64748b;
  font-size: 12px;
  background: #f8fafc;
  border-radius: 7px;
}

.overtime-policy-panel__retire {
  display: grid;
  gap: 5px;
  min-width: 190px;
}

.overtime-policy-panel__retire-actions {
  display: flex;
  gap: 6px;
}

.overtime-policy-panel__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}

.overtime-policy-panel__checks {
  display: flex;
  gap: 14px;
  align-items: center;
  font-size: 11.5px;
}

.overtime-policy-panel__error {
  grid-column: 1 / -1;
  margin: 0;
  color: #b91c1c;
  font-size: 11px;
}

.mono {
  font-family: ui-monospace, monospace;
}
</style>
