<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import { computed, reactive, ref, watch } from 'vue'
import { ApiError, errorCopy } from '@/api/errors'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import PositionPicker from '@/shared/ui/pickers/PositionPicker.vue'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import { useSessionStore } from '@/stores/session'
import { formatMoney, parseYuanToCents, todayBusinessDate } from '@/utils/format'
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

const session = useSessionStore()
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
const ownerPickerDate = ref('')
const fieldErrors = computed<Record<string, string[]>>(() => props.serverError?.fieldErrors ?? {})

function firstFieldError(field: string): string {
  return fieldErrors.value[field]?.[0] ?? ''
}

function hydrate(): void {
  localError.value = ''
  summaryError.value = ''
  ownerPickerDate.value = todayBusinessDate(session.principal?.tenantTimezone)

  if (props.mode === 'edit' && props.requisition !== null) {
    draft.orgUnitId = props.requisition.orgUnitId
    draft.positionId = null
    draft.ownerEmploymentId = props.requisition.ownerEmploymentId
    draft.requisitionNo = props.requisition.requisitionNo
    draft.title = props.requisition.title
    draft.headcount = String(props.requisition.headcount)
    const amount = props.requisition.budgetMinor
    if (amount === null) {
      draft.budgetMinor = ''
    } else {
      const cents = BigInt(amount)
      draft.budgetMinor = `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
    }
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
    const message = error.code === 'VALIDATION_FAILED' && Object.keys(error.fieldErrors).length > 0
      ? '提交内容未通过校验，请检查标记的字段。'
      : errorCopy(error)
    summaryError.value = error.requestId ? `${message} 请求编号：${error.requestId}` : message
  },
)

const parsedBudget = computed(() => {
  const value = draft.budgetMinor.trim()
  if (value === '') return null
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return undefined
  try {
    return parseYuanToCents(value)
  } catch {
    return undefined
  }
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
  if (parsedBudget.value === undefined) {
    localError.value = '请输入非负预算金额，最多两位小数，且不能超出可保存范围。'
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

  const budgetMinor = parsedBudget.value ?? null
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
      owner_employment_id: draft.ownerEmploymentId,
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
    owner_employment_id: draft.ownerEmploymentId,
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
      <BusinessField label="组织单元" prop="orgUnitId" :error="firstFieldError('org_unit_id')">
        <DepartmentPicker
          v-model="draft.orgUnitId"
          :as-of="pickerDate"
          data-testid="requisition-org-unit"
          label="选择招聘需求所属组织单元"
        />
      </BusinessField>

      <BusinessField label="岗位目录" prop="positionId">
        <PositionPicker
          v-model="draft.positionId"
          :department-id="draft.orgUnitId"
          :as-of="pickerDate"
          data-testid="requisition-position"
          label="选择招聘岗位"
        />
        <small class="requisition-drawer__hint">岗位来自 M06 岗位目录，切换部门会清除失效岗位；招聘岗位名称仍以本需求工单为准。</small>
        <small v-if="firstFieldError('position_id')" class="requisition-drawer__error">{{ firstFieldError('position_id') }}</small>
      </BusinessField>

      <BusinessField label="招聘岗位名称 *" prop="title">
        <el-input
          v-model="draft.title"
          data-testid="requisition-title"
          maxlength="160"
          placeholder="例如：合成工程师"
        />
        <small v-if="firstFieldError('title')" class="requisition-drawer__error">{{ firstFieldError('title') }}</small>
      </BusinessField>

      <BusinessField label="需求负责人" prop="ownerEmploymentId" :error="firstFieldError('owner_employment_id')">
        <EmployeePicker
          v-model="draft.ownerEmploymentId"
          :as-of="ownerPickerDate"
          data-testid="requisition-owner"
          label="选择招聘需求负责人"
        />
        <small class="requisition-drawer__hint">负责人来自授权员工目录；审批案件由服务端按权限创建。</small>
      </BusinessField>

      <BusinessField label="需求编号" prop="requisitionNo">
        <el-input
          v-model="draft.requisitionNo"
          data-testid="requisition-no"
          maxlength="64"
          :disabled="mode === 'edit'"
          :placeholder="mode === 'edit' ? '' : '留空自动生成'"
        />
        <small v-if="firstFieldError('requisition_no')" class="requisition-drawer__error">{{ firstFieldError('requisition_no') }}</small>
      </BusinessField>

      <BusinessField label="编制人数 *" prop="headcount">
        <el-input v-model="draft.headcount" data-testid="requisition-headcount" type="number" min="1" max="1000" />
        <small v-if="firstFieldError('headcount')" class="requisition-drawer__error">{{ firstFieldError('headcount') }}</small>
      </BusinessField>

      <BusinessField label="预算金额" prop="budgetMinor">
        <el-input
          v-model="draft.budgetMinor"
          data-testid="requisition-budget-minor"
          inputmode="decimal"
          placeholder="可选，例如 25000.50"
        />
        <small v-if="parsedBudget !== null && parsedBudget !== undefined" class="requisition-drawer__hint">{{ formatMoney(parsedBudget, draft.budgetCurrency || 'CNY') }}</small>
        <small v-if="firstFieldError('budget_minor')" class="requisition-drawer__error">{{ firstFieldError('budget_minor') }}</small>
      </BusinessField>

      <BusinessField label="币种" prop="budgetCurrency">
        <el-input v-model="draft.budgetCurrency" data-testid="requisition-budget-currency" maxlength="3" placeholder="CNY" />
      </BusinessField>

      <BusinessField label="目标到岗日期" prop="targetStartDate" :error="firstFieldError('target_start_date')">
        <BusinessDatePicker v-model="draft.targetStartDate" data-testid="requisition-target-start-date" />
      </BusinessField>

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
