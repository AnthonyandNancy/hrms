<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import PositionPicker from '@/shared/ui/pickers/PositionPicker.vue'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import { ApiError, errorCopy } from '@/api/errors'
import { requestIdFromError } from '@/utils/renderErrors'
import { nextIdempotencyKey } from '@/modules/people/peopleRead'
import { DISPLAY_CODES, translate } from '@/shared/display/dictionary'
import {
  onboardEmployee,
  type OnboardPayload,
  type PendingOnboardingCase,
  type PositionOption,
} from '../api'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    positions?: PositionOption[]
  }>(),
  { positions: () => [] },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  created: [result: PendingOnboardingCase]
}>()

type FieldKey =
  | 'person.family_name'
  | 'person.given_name'
  | 'person.email'
  | 'person.mobile'
  | 'person.national_id'
  | 'employment.employee_no'
  | 'employment.hire_date'
  | 'employment.employment_type'
  | 'assignment.org_unit_id'
  | 'assignment.position_id'
  | 'assignment.manager_employment_id'
  | 'assignment.valid_from'
  | 'terms.salary_minor'
  | 'terms.currency'
  | 'terms.work_location'
  | 'terms.work_schedule'
  | 'terms.effective_from'

const EMPLOYMENT_TYPES = [
  { value: DISPLAY_CODES.employmentType.fullTime, label: translate('people', 'employmentType', DISPLAY_CODES.employmentType.fullTime).label },
  { value: DISPLAY_CODES.employmentType.partTime, label: translate('people', 'employmentType', DISPLAY_CODES.employmentType.partTime).label },
  { value: DISPLAY_CODES.employmentType.fixedTerm, label: translate('people', 'employmentType', DISPLAY_CODES.employmentType.fixedTerm).label },
  { value: DISPLAY_CODES.employmentType.intern, label: translate('people', 'employmentType', DISPLAY_CODES.employmentType.intern).label },
  { value: DISPLAY_CODES.employmentType.contractor, label: translate('people', 'employmentType', DISPLAY_CODES.employmentType.contractor).label },
] as const

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function blankDraft() {
  return {
    family_name: '',
    given_name: '',
    email: '',
    mobile: '',
    national_id: '',
    employee_no: '',
    hire_date: today(),
    employment_type: DISPLAY_CODES.employmentType.fullTime,
    org_unit_id: null as number | null,
    position_id: null as number | null,
    manager_employment_id: null as number | null,
    valid_from: '',
    salaryMinorYuan: '',
    compensationPending: false,
    currency: 'CNY',
    work_location: '',
    work_schedule: '',
    effective_from: '',
  }
}

const draft = reactive(blankDraft())
const submitting = ref(false)
const summaryError = ref('')
const requestId = ref<string | null>(null)
const fieldErrors = reactive<Partial<Record<FieldKey, string>>>({})

/**
 * One key belongs to one logical submission. It is only replaced after a
 * success or after the operator edits the payload after a failure, so an
 * ambiguous timeout can be retried without creating a duplicate employee.
 */
let idempotencyKey: string | null = null
let keyPayload: string | null = null

const title = computed(() => '新建员工')

/**
 * Convert a yuan decimal string to integer minor units without floating-point
 * arithmetic. Empty or malformed input returns null and is rejected by
 * validate(); the form never sends NaN, Infinity or a truncated amount.
 */
function minorUnitsOf(value: string): number | null {
  const trimmed = value.trim()
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return null
  const [whole, fraction = ''] = trimmed.split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? cents : null
}

function payload(): OnboardPayload {
  return {
    person: {
      given_name: draft.given_name.trim(),
      family_name: draft.family_name.trim(),
      email: draft.email.trim() === '' ? null : draft.email.trim(),
      mobile: draft.mobile.trim() === '' ? null : draft.mobile.trim(),
      national_id: draft.national_id.trim() === '' ? null : draft.national_id.trim(),
    },
    employment: {
      employee_no: draft.employee_no.trim(),
      hire_date: draft.hire_date,
      employment_type: draft.employment_type,
    },
    assignment: {
      org_unit_id: draft.org_unit_id as number,
      position_id: draft.position_id,
      manager_employment_id: draft.manager_employment_id,
      valid_from: draft.valid_from === '' ? null : draft.valid_from,
    },
    terms: {
      ...(draft.compensationPending
        ? {}
        : {
            salary_minor: minorUnitsOf(draft.salaryMinorYuan),
            currency: draft.currency.trim().toUpperCase() || 'CNY',
          }),
      work_location: draft.work_location.trim() === '' ? null : draft.work_location.trim(),
      work_schedule: draft.work_schedule.trim() === '' ? null : draft.work_schedule.trim(),
      effective_from: draft.effective_from === '' ? null : draft.effective_from,
    },
  }
}

function clearErrors(): void {
  summaryError.value = ''
  requestId.value = null
  for (const key of Object.keys(fieldErrors) as FieldKey[]) delete fieldErrors[key]
}

const FIELD_ALIASES: Readonly<Record<string, FieldKey>> = {
  employee_no: 'employment.employee_no',
  hire_date: 'employment.hire_date',
  employment_type: 'employment.employment_type',
  org_unit_id: 'assignment.org_unit_id',
  position_id: 'assignment.position_id',
  manager_employment_id: 'assignment.manager_employment_id',
  manager_assignment_id: 'assignment.manager_employment_id',
  'assignment.manager_assignment_id': 'assignment.manager_employment_id',
  valid_from: 'assignment.valid_from',
  salary_minor: 'terms.salary_minor',
  currency: 'terms.currency',
  work_location: 'terms.work_location',
  work_schedule: 'terms.work_schedule',
  effective_from: 'terms.effective_from',
  national_id: 'person.national_id',
  mobile: 'person.mobile',
  email: 'person.email',
}

function setFieldError(field: string, message: string): boolean {
  const normalized = FIELD_ALIASES[field] ?? field
  const known: readonly FieldKey[] = [
    'person.family_name',
    'person.given_name',
    'person.email',
    'person.mobile',
    'person.national_id',
    'employment.employee_no',
    'employment.hire_date',
    'employment.employment_type',
    'assignment.org_unit_id',
    'assignment.position_id',
    'assignment.manager_employment_id',
    'assignment.valid_from',
    'terms.salary_minor',
    'terms.currency',
    'terms.work_location',
    'terms.work_schedule',
    'terms.effective_from',
  ]
  if (!known.includes(normalized as FieldKey)) return false
  fieldErrors[normalized as FieldKey] = message
  return true
}

function keyFor(request: OnboardPayload): string {
  const encoded = JSON.stringify(request)
  if (idempotencyKey === null || keyPayload !== encoded) {
    idempotencyKey = nextIdempotencyKey('employee-onboard')
    keyPayload = encoded
  }
  return idempotencyKey
}

function validate(): boolean {
  clearErrors()
  let valid = true
  if (draft.family_name.trim() === '') {
    fieldErrors['person.family_name'] = '请输入姓。'
    valid = false
  }
  if (draft.given_name.trim() === '') {
    fieldErrors['person.given_name'] = '请输入名。'
    valid = false
  }
  if (draft.employee_no.trim() === '') {
    fieldErrors['employment.employee_no'] = '请输入员工编号。'
    valid = false
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.hire_date)) {
    fieldErrors['employment.hire_date'] = '请选择入职日期。'
    valid = false
  }
  const orgUnitId = draft.org_unit_id
  if (orgUnitId === null || !Number.isInteger(orgUnitId) || orgUnitId <= 0) {
    fieldErrors['assignment.org_unit_id'] = '请选择部门。'
    valid = false
  }
  if (!draft.compensationPending) {
    const salary = minorUnitsOf(draft.salaryMinorYuan)
    if (salary === null || salary <= 0) {
      fieldErrors['terms.salary_minor'] = '请输入大于 0 的工资金额（元，最多两位小数）；如尚未确定请勾选“薪酬待补”。'
      valid = false
    }
    if (!/^[A-Za-z]{3}$/.test(draft.currency.trim())) {
      fieldErrors['terms.currency'] = '币种必须是三位字母代码。'
      valid = false
    }
  }
  if (!valid) summaryError.value = '请检查标记的字段后再提交。'
  return valid
}

function conflictReason(error: ApiError): string | null {
  const reason = error.serverReason
  return typeof reason === 'string' ? reason : null
}

function applyError(error: unknown): void {
  clearErrors()
  requestId.value = requestIdFromError(error)
  if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
    if (conflictReason(error) === 'EMPLOYEE_NO_DUPLICATE') {
      fieldErrors['employment.employee_no'] = `员工编号 ${draft.employee_no.trim()} 已存在，请更换后再提交。`
      summaryError.value = '员工编号重复，无法创建员工。'
      return
    }
    const mapped = Object.entries(error.fieldErrors).filter(([field, messages]) =>
      setFieldError(
        field,
        Array.isArray(messages) && typeof messages[0] === 'string' && messages[0] !== ''
          ? messages[0]
          : '该字段未通过校验。',
      ),
    )
    summaryError.value = '部分字段未通过校验，请检查标记的输入。'
    if (mapped.length === 0) summaryError.value = '提交内容未通过校验，请检查输入。'
    return
  }
  if (error instanceof ApiError && error.code === 'CONFLICT') {
    if (conflictReason(error) === 'EMPLOYEE_NO_DUPLICATE') {
      fieldErrors['employment.employee_no'] = `员工编号 ${draft.employee_no.trim()} 已存在，请更换后再提交。`
      summaryError.value = '员工编号重复，无法创建员工。'
      return
    }
  }
  summaryError.value = errorCopy(error)
}

async function submit(): Promise<void> {
  if (submitting.value) return
  if (!validate()) return

  const request = payload()
  const requestKey = keyFor(request)
  submitting.value = true
  try {
    const result = await onboardEmployee(request, requestKey)
    idempotencyKey = null
    keyPayload = null
    clearErrors()
    emit('created', result)
    emit('update:modelValue', false)
  } catch (error) {
    applyError(error)
  } finally {
    submitting.value = false
  }
}

function close(): void {
  if (submitting.value) return
  emit('update:modelValue', false)
}

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    clearErrors()
    Object.assign(draft, blankDraft())
    idempotencyKey = null
    keyPayload = null
  },
)
</script>

<template>
  <FormDrawer
    :model-value="modelValue"
    :title="title"
    :confirm-loading="submitting"
    @update:model-value="close"
    @confirm="submit"
  >
    <BusinessForm
      :model="draft"
      :columns="1"
      :disabled="submitting"
      data-testid="employee-drawer-form"
      @submit="submit"
    >
      <p v-if="summaryError" class="employee-drawer__error" role="alert" data-testid="employee-drawer-error">
        {{ summaryError }}
        <span v-if="requestId"> 请求编号：{{ requestId }}</span>
      </p>

      <fieldset class="employee-drawer__group">
        <legend>主档案</legend>
        <BusinessField label="姓 *" prop="person.family_name" :error="fieldErrors['person.family_name']">
          <el-input v-model="draft.family_name" aria-label="姓" :aria-invalid="fieldErrors['person.family_name'] ? 'true' : undefined" />
        </BusinessField>
        <BusinessField label="名 *" prop="person.given_name" :error="fieldErrors['person.given_name']">
          <el-input v-model="draft.given_name" aria-label="名" :aria-invalid="fieldErrors['person.given_name'] ? 'true' : undefined" />
        </BusinessField>
        <BusinessField label="邮箱" prop="person.email" :error="fieldErrors['person.email']">
          <el-input v-model="draft.email" type="email" aria-label="邮箱" :aria-invalid="fieldErrors['person.email'] ? 'true' : undefined" />
        </BusinessField>
        <BusinessField label="手机号" prop="person.mobile" :error="fieldErrors['person.mobile']">
          <el-input v-model="draft.mobile" aria-label="手机号" :aria-invalid="fieldErrors['person.mobile'] ? 'true' : undefined" />
        </BusinessField>
        <BusinessField label="证件号" prop="person.national_id" :error="fieldErrors['person.national_id']">
          <el-input v-model="draft.national_id" aria-label="证件号" :aria-invalid="fieldErrors['person.national_id'] ? 'true' : undefined" />
        </BusinessField>
      </fieldset>

      <fieldset class="employee-drawer__group">
        <legend>入职信息</legend>
        <BusinessField label="员工编号 *" prop="employment.employee_no" :error="fieldErrors['employment.employee_no']">
          <el-input v-model="draft.employee_no" aria-label="员工编号" autocomplete="off" :aria-invalid="fieldErrors['employment.employee_no'] ? 'true' : undefined" />
        </BusinessField>
        <BusinessField label="入职日期 *" prop="employment.hire_date" :error="fieldErrors['employment.hire_date']">
          <el-date-picker v-model="draft.hire_date" type="date" value-format="YYYY-MM-DD" aria-label="入职日期" :aria-invalid="fieldErrors['employment.hire_date'] ? 'true' : undefined" />
        </BusinessField>
        <BusinessField label="用工类型" prop="employment.employment_type" :error="fieldErrors['employment.employment_type']">
          <el-select v-model="draft.employment_type" aria-label="用工类型" :aria-invalid="fieldErrors['employment.employment_type'] ? 'true' : undefined">
            <el-option v-for="type in EMPLOYMENT_TYPES" :key="type.value" :label="type.label" :value="type.value" />
          </el-select>
        </BusinessField>
      </fieldset>

      <fieldset class="employee-drawer__group">
        <legend>岗位任职</legend>
        <BusinessField label="部门 *" prop="assignment.org_unit_id" :error="fieldErrors['assignment.org_unit_id']">
          <DepartmentPicker
            v-model="draft.org_unit_id"
            data-testid="employee-department"
            :as-of="draft.hire_date === '' ? new Date().toISOString().slice(0, 10) : draft.hire_date"
            aria-label="部门编号"
            label="选择任职部门"
          />
        </BusinessField>
        <BusinessField label="岗位" prop="assignment.position_id" :error="fieldErrors['assignment.position_id']">
          <PositionPicker
            v-model="draft.position_id"
            :department-id="draft.org_unit_id"
            :as-of="draft.hire_date === '' ? new Date().toISOString().slice(0, 10) : draft.hire_date"
            label="选择任职岗位"
          />
        </BusinessField>
        <BusinessField label="直属主管（可选）" prop="assignment.manager_employment_id" :error="fieldErrors['assignment.manager_employment_id']">
          <EmployeePicker
            v-model="draft.manager_employment_id"
            :as-of="draft.valid_from || draft.hire_date"
            purpose="write"
            :disabled="submitting"
            label="选择直属主管"
            :aria-invalid="fieldErrors['assignment.manager_employment_id'] ? 'true' : undefined"
          />
        </BusinessField>
        <BusinessField label="任职生效日" prop="assignment.valid_from" :error="fieldErrors['assignment.valid_from']">
          <el-date-picker v-model="draft.valid_from" data-testid="employee-valid-from" type="date" value-format="YYYY-MM-DD" :aria-invalid="fieldErrors['assignment.valid_from'] ? 'true' : undefined" />
        </BusinessField>
      </fieldset>

      <fieldset class="employee-drawer__group">
        <legend>雇佣条款</legend>
        <BusinessField
          label="薪酬状态"
          prop="compensationPending"
          :span="2"
          :help="draft.compensationPending
            ? '将创建真实员工与合同草稿，但不会生成 0 元薪酬；薪资计算会明确报告 COMPENSATION_PENDING。'
            : '请输入已确认的工资金额。金额仅用于创建合同/薪酬草稿，不进入已发布工资历史。'"
        >
          <el-checkbox v-model="draft.compensationPending" data-testid="compensation-pending">
            薪酬待补（先建立员工，补齐前不能计算工资）
          </el-checkbox>
        </BusinessField>
        <BusinessField v-if="!draft.compensationPending" label="基本工资（元）*" prop="terms.salary_minor" :error="fieldErrors['terms.salary_minor']">
          <el-input v-model="draft.salaryMinorYuan" data-testid="employee-salary-yuan" inputmode="decimal" placeholder="例如 15000.00" :aria-invalid="fieldErrors['terms.salary_minor'] ? 'true' : undefined" />
        </BusinessField>
        <BusinessField v-if="!draft.compensationPending" label="币种 *" prop="terms.currency" :error="fieldErrors['terms.currency']">
          <el-input v-model="draft.currency" maxlength="3" aria-label="币种" :aria-invalid="fieldErrors['terms.currency'] ? 'true' : undefined" />
        </BusinessField>
        <BusinessField label="工作地点" prop="terms.work_location" :error="fieldErrors['terms.work_location']">
          <el-input v-model="draft.work_location" aria-label="工作地点" :aria-invalid="fieldErrors['terms.work_location'] ? 'true' : undefined" />
        </BusinessField>
        <BusinessField label="工作安排" prop="terms.work_schedule" :error="fieldErrors['terms.work_schedule']">
          <el-input v-model="draft.work_schedule" aria-label="工作安排" placeholder="例如 5x8" :aria-invalid="fieldErrors['terms.work_schedule'] ? 'true' : undefined" />
        </BusinessField>
        <BusinessField v-if="!draft.compensationPending" label="条款生效日" prop="terms.effective_from" :error="fieldErrors['terms.effective_from']">
          <el-date-picker v-model="draft.effective_from" data-testid="employee-terms-effective" type="date" value-format="YYYY-MM-DD" :aria-invalid="fieldErrors['terms.effective_from'] ? 'true' : undefined" />
        </BusinessField>
      </fieldset>
    </BusinessForm>
  </FormDrawer>
</template>

<style scoped>
.employee-drawer__error {
  margin: 0;
  padding: 8px 10px;
  color: var(--color-danger);
  font-size: 12px;
  background: var(--color-danger-soft);
  border-radius: var(--radius-sm);
}

.employee-drawer__group {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 12px;
  margin: 0;
  padding: 10px 12px 12px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.employee-drawer__group legend {
  padding: 0 6px;
  color: var(--color-ink-muted);
  font-size: 11px;
  font-weight: 600;
}

.employee-drawer__group :deep(.el-form-item) {
  margin-bottom: 0;
}

.employee-drawer__group :deep(.el-form-item__label) {
  font-size: 11px;
}

.employee-drawer__group :deep([data-testid="compensation-pending"]) {
  min-width: 0;
  max-width: 100%;
  height: auto;
}

.employee-drawer__group :deep([data-testid="compensation-pending"] .el-checkbox__label) {
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: normal;
}

@container (max-width: 759px) {
  .employee-drawer__group {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 879px) {
  .employee-drawer__group {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
