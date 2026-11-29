<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ApiError } from '@/api/errors'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import PositionPicker from '@/shared/ui/pickers/PositionPicker.vue'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import { formatMoney, todayBusinessDate } from '@/utils/format'
import type { Requisition, RequisitionInput, RequisitionPatch } from '../api'

type Mode = 'create' | 'edit'

type Draft = {
  orgUnitId: number | null
  positionId: number | null
  ownerEmploymentId: number | null
  requisitionNo: string
  title: string
  headcount: string
  budgetMinor: string
  budgetCurrency: string
  targetStartDate: string
}

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    mode?: Mode
    requisition?: Requisition | null
    saving?: boolean
    serverError?: ApiError | null
    orgLookupError?: string
  }>(),
  {
    mode: 'create',
    requisition: null,
    saving: false,
    serverError: null,
    orgLookupError: '',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: [input: RequisitionInput | RequisitionPatch]
}>()

defineOptions({ name: 'RequisitionFormDrawer' })

const draft = reactive<Draft>({
  orgUnitId: null,
  positionId: null,
  ownerEmploymentId: null,
  requisitionNo: '',
  title: '',
  headcount: '1',
  budgetMinor: '',
  budgetCurrency: 'CNY',
  targetStartDate: '',
})
const localError = ref('')
const summaryError = ref('')

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const title = computed(() => (props.mode === 'edit' ? '编辑招聘需求' : '新建招聘需求'))
const description = computed(() =>
  props.mode === 'edit'
    ? '编辑只更新需求工单字段；已关闭需求不可再修改。'
    : '创建后自动进入审批流程；审批通过前不能发布岗位或安排面试。',
)
const pickerDate = computed(() => draft.targetStartDate === '' ? todayBusinessDate() : draft.targetStartDate)
const fieldErrors = computed<Record<string, string[]>>(() => props.serverError?.fieldErrors ?? {})

function firstFieldError(field: string): string {
  return fieldErrors.value[field]?.[0] ?? ''
}

function hydrate(): void {
  localError.value = ''
  summaryError.value = ''

  if (props.mode === 'edit' && props.requisition !== null) {
    draft.orgUnitId = props.requisition.orgUnitId
    draft.positionId = null
    draft.ownerEmploymentId = null
    draft.requisitionNo = props.requisition.requisitionNo
    draft.title = props.requisition.title
    draft.headcount = String(props.requisition.headcount)
    draft.budgetMinor = props.requisition.budgetMinor === null ? '' : String(props.requisition.budgetMinor)
    draft.budgetCurrency = props.requisition.budgetCurrency ?? 'CNY'
    draft.targetStartDate = props.requisition.targetStartDate ?? ''
    return
  }

  draft.orgUnitId = null
  draft.positionId = null
  draft.ownerEmploymentId = null
  draft.requisitionNo = ''
  draft.title = ''
  draft.headcount = '1'
  draft.budgetMinor = ''
  draft.budgetCurrency = 'CNY'
  draft.targetStartDate = ''
}

watch(
  () => [props.modelValue, props.mode, props.requisition?.id] as const,
  ([isOpen]) => {
    if (isOpen) hydrate()
  },
  { immediate: true },
)

watch(
  () => draft.orgUnitId,
  (next, previous) => {
    if (next !== previous) draft.positionId = null
  },
)

watch(
  () => props.serverError,
  (error) => {
    if (error === null) {
      summaryError.value = ''
      return
    }
    const first = Object.values(error.fieldErrors)[0]
    summaryError.value =
      first !== undefined && first.length > 0 && first[0] !== undefined
        ? first[0]
        : error.message || '保存未完成，请检查后重试。'
  },
)

const budgetPreview = computed(() => {
  const value = draft.budgetMinor.trim()
  if (!/^\d+$/.test(value)) return '以整数最小单位（分）保存，渲染时格式化。'
  return `约 ${formatMoney(Number(value))}，以整数最小单位（分）保存。`
})

function generatedRequisitionNo(): string {
  const now = new Date()
  const year = now.getUTCFullYear()
  const suffix = String(now.getTime()).slice(-6)
  return `REQ-${year}-${suffix}`
}

function validate(): boolean {
  localError.value = ''
  if (draft.orgUnitId === null || draft.orgUnitId <= 0) {
    localError.value = '请选择招聘需求所属组织单元。'
    return false
  }
  if (draft.title.trim() === '') {
    localError.value = '请填写岗位名称。'
    return false
  }
  if (!/^\d+$/.test(draft.headcount.trim()) || Number(draft.headcount) < 1 || Number(draft.headcount) > 1000) {
    localError.value = '编制人数必须是 1 至 1000 的整数。'
    return false
  }
  if (draft.budgetMinor.trim() !== '' && !/^\d+$/.test(draft.budgetMinor.trim())) {
    localError.value = '预算必须是非负整数（最小货币单位，分）。'
    return false
  }
  if (draft.budgetCurrency.trim() !== '' && draft.budgetCurrency.trim().length !== 3) {
    localError.value = '币种必须是 3 位代码，例如 CNY。'
    return false
  }
  if (draft.targetStartDate.trim() !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(draft.targetStartDate.trim())) {
    localError.value = '目标到岗日期格式应为 YYYY-MM-DD。'
    return false
  }
  return true
}

function submit(): void {
  if (!validate()) return

  const budgetMinor = draft.budgetMinor.trim() === '' ? null : Number(draft.budgetMinor.trim())
  const targetStartDate = draft.targetStartDate.trim() === '' ? null : draft.targetStartDate.trim()

  if (draft.orgUnitId === null) {
    localError.value = '请选择招聘需求所属组织单元。'
    return
  }

  if (props.mode === 'edit' && props.requisition !== null) {
    emit('save', {
      org_unit_id: draft.orgUnitId,
      title: draft.title.trim(),
      headcount: Number(draft.headcount.trim()),
      budget_minor: budgetMinor,
      budget_currency: draft.budgetCurrency.trim() === '' ? null : draft.budgetCurrency.trim().toUpperCase(),
      target_start_date: targetStartDate,
    })
    return
  }

  emit('save', {
    org_unit_id: draft.orgUnitId,
    requisition_no: draft.requisitionNo.trim() === '' ? generatedRequisitionNo() : draft.requisitionNo.trim(),
    title: draft.title.trim(),
    headcount: Number(draft.headcount),
    budget_minor: budgetMinor,
    budget_currency: draft.budgetCurrency.trim() === '' ? null : draft.budgetCurrency.trim().toUpperCase(),
    target_start_date: targetStartDate,
  })
}
</script>

<template>
  <FormDrawer
    v-model="open"
    :title="title"
    size="md"
    :confirm-loading="saving"
    :submit-error="summaryError !== '' ? summaryError : null"
    :field-errors="Object.fromEntries(Object.entries(fieldErrors).map(([field, messages]) => [field, messages[0] ?? '']))"
    data-testid="requisition-drawer"
    @confirm="submit"
  >
    <template #footer="{ confirm, cancel, loading }">
      <el-button :disabled="loading" @click="cancel">取消</el-button>
      <el-button type="primary" :loading="loading" :disabled="loading" data-testid="requisition-save" @click="confirm">
        {{ loading ? '保存中…' : '保存' }}
      </el-button>
    </template>
    <p class="requisition-drawer__description">{{ description }}</p>
    <p v-if="orgLookupError !== ''" class="requisition-drawer__warning" role="status">
      {{ orgLookupError }}
    </p>

    <BusinessForm
      :model="draft as unknown as Record<string, unknown>"
      :columns="2"
      :loading="saving"
      @submit="submit"
    >
      <label class="requisition-drawer__field">
        <span>组织单元 *</span>
        <DepartmentPicker
          v-model="draft.orgUnitId"
          :as-of="pickerDate"
          data-testid="requisition-org-unit"
          label="选择招聘需求所属组织单元"
        />
        <small v-if="firstFieldError('org_unit_id')" class="requisition-drawer__error">{{ firstFieldError('org_unit_id') }}</small>
      </label>

      <label class="requisition-drawer__field">
        <span>岗位目录</span>
        <PositionPicker
          v-model="draft.positionId"
          :department-id="draft.orgUnitId"
          :as-of="pickerDate"
          data-testid="requisition-position"
          label="选择招聘岗位"
        />
        <small class="requisition-drawer__hint">岗位来自 M06 岗位目录，切换部门会清除失效岗位；招聘岗位名称仍以本需求工单为准。</small>
        <small v-if="firstFieldError('position_id')" class="requisition-drawer__error">{{ firstFieldError('position_id') }}</small>
      </label>

      <label class="requisition-drawer__field">
        <span>招聘岗位名称 *</span>
        <el-input
          v-model="draft.title"
          data-testid="requisition-title"
          maxlength="160"
          placeholder="例如：合成工程师"
        />
        <small v-if="firstFieldError('title')" class="requisition-drawer__error">{{ firstFieldError('title') }}</small>
      </label>

      <label class="requisition-drawer__field">
        <span>需求负责人</span>
        <EmployeePicker
          v-model="draft.ownerEmploymentId"
          :as-of="pickerDate"
          data-testid="requisition-owner"
          label="选择招聘需求负责人"
        />
        <small class="requisition-drawer__hint">负责人来自授权员工目录；审批案件由服务端按权限创建。</small>
        <small v-if="firstFieldError('owner_employment_id')" class="requisition-drawer__error">{{ firstFieldError('owner_employment_id') }}</small>
      </label>

      <label class="requisition-drawer__field">
        <span>需求编号</span>
        <el-input
          v-model="draft.requisitionNo"
          data-testid="requisition-no"
          maxlength="64"
          :disabled="mode === 'edit'"
          :placeholder="mode === 'edit' ? '' : '留空自动生成'"
        />
        <small v-if="firstFieldError('requisition_no')" class="requisition-drawer__error">{{ firstFieldError('requisition_no') }}</small>
      </label>

      <label class="requisition-drawer__field">
        <span>编制人数 *</span>
        <el-input v-model="draft.headcount" data-testid="requisition-headcount" type="number" min="1" max="1000" />
        <small v-if="firstFieldError('headcount')" class="requisition-drawer__error">{{ firstFieldError('headcount') }}</small>
      </label>

      <label class="requisition-drawer__field">
        <span>预算（分）</span>
        <el-input
          v-model="draft.budgetMinor"
          data-testid="requisition-budget-minor"
          inputmode="numeric"
          placeholder="可选，例如 12000000"
        />
        <small class="requisition-drawer__hint">{{ budgetPreview }}</small>
        <small v-if="firstFieldError('budget_minor')" class="requisition-drawer__error">{{ firstFieldError('budget_minor') }}</small>
      </label>

      <label class="requisition-drawer__field">
        <span>币种</span>
        <el-input v-model="draft.budgetCurrency" data-testid="requisition-budget-currency" maxlength="3" placeholder="CNY" />
      </label>

      <label class="requisition-drawer__field requisition-drawer__field--wide">
        <span>目标到岗日期</span>
        <BusinessDatePicker v-model="draft.targetStartDate" data-testid="requisition-target-start-date" />
        <small v-if="firstFieldError('target_start_date')" class="requisition-drawer__error">
          {{ firstFieldError('target_start_date') }}
        </small>
      </label>

      <p v-if="localError !== ''" class="requisition-drawer__error requisition-drawer__field--wide" role="alert">
        {{ localError }}
      </p>
    </BusinessForm>
  </FormDrawer>
</template>

<style scoped>
.requisition-drawer__description { margin: 0; color: #64748b; font-size: 12.5px; line-height: 1.6; }
.requisition-drawer__field { display: flex; flex-direction: column; gap: 6px; color: #334155; font-size: 13px; }
.requisition-drawer__field--wide { grid-column: 1 / -1; }
.requisition-drawer__hint { color: #64748b; font-size: 11.5px; line-height: 1.5; }
.requisition-drawer__error { margin: 0; color: #b91c1c; font-size: 12.5px; }
.requisition-drawer__warning { margin: 0; padding: 10px 12px; border-radius: 8px; background: #fff7ed; color: #9a3412; font-size: 12.5px; }
</style>
