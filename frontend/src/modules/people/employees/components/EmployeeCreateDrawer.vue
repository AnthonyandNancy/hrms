<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import PositionPicker from '@/shared/ui/pickers/PositionPicker.vue'
import { ApiError, errorCopy } from '@/api/errors'
import { nextIdempotencyKey } from '@/modules/people/peopleRead'
import { DISPLAY_CODES, translate } from '@/shared/display/dictionary'
import {
  onboardEmployee,
  type OnboardPayload,
  type OrgUnitOption,
  type PendingOnboardingCase,
  type PositionOption,
} from '../api'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    orgUnits?: OrgUnitOption[]
    positions?: PositionOption[]
  }>(),
  { orgUnits: () => [], positions: () => [] },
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
    org_unit_id: props.orgUnits[0] === undefined ? null : props.orgUnits[0].id,
    position_id: null as number | null,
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
  for (const key of Object.keys(fieldErrors) as FieldKey[]) delete fieldErrors[key]
}

const FIELD_ALIASES: Readonly<Record<string, FieldKey>> = {
  employee_no: 'employment.employee_no',
  hire_date: 'employment.hire_date',
  employment_type: 'employment.employment_type',
  org_unit_id: 'assignment.org_unit_id',
  position_id: 'assignment.position_id',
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
    summaryError.value = '数据状态已发生变化，请刷新列表后重试。'
    return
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
      </p>

      <fieldset class="employee-drawer__group">
        <legend>主档案</legend>
        <label class="employee-drawer__field">
          <span>姓 *</span>
          <el-input v-model="draft.family_name" aria-label="姓" :aria-invalid="fieldErrors['person.family_name'] ? 'true' : undefined" />
          <small v-if="fieldErrors['person.family_name']" class="employee-drawer__field-error">{{ fieldErrors['person.family_name'] }}</small>
        </label>
        <label class="employee-drawer__field">
          <span>名 *</span>
          <el-input v-model="draft.given_name" aria-label="名" :aria-invalid="fieldErrors['person.given_name'] ? 'true' : undefined" />
          <small v-if="fieldErrors['person.given_name']" class="employee-drawer__field-error">{{ fieldErrors['person.given_name'] }}</small>
        </label>
        <label class="employee-drawer__field">
          <span>邮箱</span>
          <el-input v-model="draft.email" type="email" aria-label="邮箱" :aria-invalid="fieldErrors['person.email'] ? 'true' : undefined" />
          <small v-if="fieldErrors['person.email']" class="employee-drawer__field-error">{{ fieldErrors['person.email'] }}</small>
        </label>
        <label class="employee-drawer__field">
          <span>手机号</span>
          <el-input v-model="draft.mobile" aria-label="手机号" :aria-invalid="fieldErrors['person.mobile'] ? 'true' : undefined" />
          <small v-if="fieldErrors['person.mobile']" class="employee-drawer__field-error">{{ fieldErrors['person.mobile'] }}</small>
        </label>
        <label class="employee-drawer__field">
          <span>证件号</span>
          <el-input v-model="draft.national_id" aria-label="证件号" :aria-invalid="fieldErrors['person.national_id'] ? 'true' : undefined" />
          <small v-if="fieldErrors['person.national_id']" class="employee-drawer__field-error">{{ fieldErrors['person.national_id'] }}</small>
        </label>
      </fieldset>

      <fieldset class="employee-drawer__group">
        <legend>入职信息</legend>
        <label class="employee-drawer__field">
          <span>员工编号 *</span>
          <el-input v-model="draft.employee_no" aria-label="员工编号" autocomplete="off" :aria-invalid="fieldErrors['employment.employee_no'] ? 'true' : undefined" />
          <small v-if="fieldErrors['employment.employee_no']" class="employee-drawer__field-error">{{ fieldErrors['employment.employee_no'] }}</small>
        </label>
        <label class="employee-drawer__field">
          <span>入职日期 *</span>
          <el-date-picker v-model="draft.hire_date" type="date" value-format="YYYY-MM-DD" aria-label="入职日期" :aria-invalid="fieldErrors['employment.hire_date'] ? 'true' : undefined" />
          <small v-if="fieldErrors['employment.hire_date']" class="employee-drawer__field-error">{{ fieldErrors['employment.hire_date'] }}</small>
        </label>
        <label class="employee-drawer__field">
          <span>用工类型</span>
          <el-select v-model="draft.employment_type" aria-label="用工类型" :aria-invalid="fieldErrors['employment.employment_type'] ? 'true' : undefined">
            <el-option v-for="type in EMPLOYMENT_TYPES" :key="type.value" :label="type.label" :value="type.value" />
          </el-select>
          <small v-if="fieldErrors['employment.employment_type']" class="employee-drawer__field-error">{{ fieldErrors['employment.employment_type'] }}</small>
        </label>
      </fieldset>

      <fieldset class="employee-drawer__group">
        <legend>岗位任职</legend>
        <label class="employee-drawer__field">
          <span>部门 *</span>
          <DepartmentPicker
            v-model="draft.org_unit_id"
            data-testid="employee-department"
            :as-of="draft.hire_date === '' ? new Date().toISOString().slice(0, 10) : draft.hire_date"
            aria-label="部门编号"
            label="选择任职部门"
          />
          <small v-if="fieldErrors['assignment.org_unit_id']" class="employee-drawer__field-error">{{ fieldErrors['assignment.org_unit_id'] }}</small>
        </label>
        <label class="employee-drawer__field">
          <span>岗位</span>
          <PositionPicker
            v-model="draft.position_id"
            :department-id="draft.org_unit_id"
            :as-of="draft.hire_date === '' ? new Date().toISOString().slice(0, 10) : draft.hire_date"
            label="选择任职岗位"
          />
          <small v-if="fieldErrors['assignment.position_id']" class="employee-drawer__field-error">{{ fieldErrors['assignment.position_id'] }}</small>
        </label>
        <label class="employee-drawer__field">
          <span>任职生效日</span>
          <el-date-picker v-model="draft.valid_from" data-testid="employee-valid-from" type="date" value-format="YYYY-MM-DD" :aria-invalid="fieldErrors['assignment.valid_from'] ? 'true' : undefined" />
          <small v-if="fieldErrors['assignment.valid_from']" class="employee-drawer__field-error">{{ fieldErrors['assignment.valid_from'] }}</small>
        </label>
      </fieldset>

      <fieldset class="employee-drawer__group">
        <legend>雇佣条款</legend>
        <label class="employee-drawer__field employee-drawer__field--wide">
          <span>薪酬状态</span>
          <el-checkbox v-model="draft.compensationPending" data-testid="compensation-pending">
            薪酬待补（先建立员工，补齐前不能计算工资）
          </el-checkbox>
          <small class="employee-drawer__field-hint">
            {{ draft.compensationPending
              ? '将创建真实员工与合同草稿，但不会生成 0 元薪酬；薪资计算会明确报告 COMPENSATION_PENDING。'
              : '请输入已确认的工资金额。金额仅用于创建合同/薪酬草稿，不进入已发布工资历史。' }}
          </small>
        </label>
        <label v-if="!draft.compensationPending" class="employee-drawer__field">
          <span>基本工资（元）*</span>
          <el-input v-model="draft.salaryMinorYuan" data-testid="employee-salary-yuan" inputmode="decimal" placeholder="例如 15000.00" :aria-invalid="fieldErrors['terms.salary_minor'] ? 'true' : undefined" />
          <small v-if="fieldErrors['terms.salary_minor']" class="employee-drawer__field-error">{{ fieldErrors['terms.salary_minor'] }}</small>
        </label>
        <label v-if="!draft.compensationPending" class="employee-drawer__field">
          <span>币种 *</span>
          <el-input v-model="draft.currency" maxlength="3" aria-label="币种" :aria-invalid="fieldErrors['terms.currency'] ? 'true' : undefined" />
          <small v-if="fieldErrors['terms.currency']" class="employee-drawer__field-error">{{ fieldErrors['terms.currency'] }}</small>
        </label>
        <label class="employee-drawer__field">
          <span>工作地点</span>
          <el-input v-model="draft.work_location" aria-label="工作地点" :aria-invalid="fieldErrors['terms.work_location'] ? 'true' : undefined" />
          <small v-if="fieldErrors['terms.work_location']" class="employee-drawer__field-error">{{ fieldErrors['terms.work_location'] }}</small>
        </label>
        <label class="employee-drawer__field">
          <span>工作安排</span>
          <el-input v-model="draft.work_schedule" aria-label="工作安排" placeholder="例如 5x8" :aria-invalid="fieldErrors['terms.work_schedule'] ? 'true' : undefined" />
          <small v-if="fieldErrors['terms.work_schedule']" class="employee-drawer__field-error">{{ fieldErrors['terms.work_schedule'] }}</small>
        </label>
        <label v-if="!draft.compensationPending" class="employee-drawer__field">
          <span>条款生效日</span>
          <el-date-picker v-model="draft.effective_from" data-testid="employee-terms-effective" type="date" value-format="YYYY-MM-DD" :aria-invalid="fieldErrors['terms.effective_from'] ? 'true' : undefined" />
          <small v-if="fieldErrors['terms.effective_from']" class="employee-drawer__field-error">{{ fieldErrors['terms.effective_from'] }}</small>
        </label>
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

.employee-drawer__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  color: var(--color-ink-muted);
  font-size: 11px;
}

.employee-drawer__field > span {
  font-weight: 600;
}

.employee-drawer__field input,
.employee-drawer__field select {
  width: 100%;
  padding: 7px 9px;
  color: var(--color-ink);
  font-size: 12px;
  background: #fff;
  border: 1px solid var(--color-line-strong);
  border-radius: var(--radius-sm);
}

.employee-drawer__field input[aria-invalid='true'],
.employee-drawer__field select[aria-invalid='true'] {
  border-color: var(--color-danger);
}

.employee-drawer__field-error {
  color: var(--color-danger);
  font-size: 11px;
}
</style>
