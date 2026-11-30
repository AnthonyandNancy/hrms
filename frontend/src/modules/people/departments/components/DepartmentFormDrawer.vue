<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ApiError } from '@/api/errors'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import { todayBusinessDate } from '@/utils/format'
import {
  DEPARTMENT_TYPES,
  type Department,
  type DepartmentCreateInput,
  type DepartmentType,
  type DepartmentUpdateInput,
} from '../api'

const props = defineProps<{
  modelValue: boolean
  mode: 'create' | 'edit'
  department: Department | null
  parentOptions: readonly Department[]
  preselectedParentId?: number | null
  saving: boolean
  serverError: ApiError | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: [input: DepartmentCreateInput]
}>()

defineOptions({ name: 'DepartmentFormDrawer' })

type Draft = {
  name: string
  code: string
  parentId: number | null
  type: DepartmentType
  validFrom: string
  validTo: string
  managerEmploymentId: number | null
}

const draft = reactive<Draft>({
  name: '',
  code: '',
  parentId: null,
  type: 'DEPARTMENT',
  validFrom: '',
  validTo: '',
  managerEmploymentId: null,
})

const localError = ref('')

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const title = computed(() => (props.mode === 'create' ? '新增部门' : '编辑部门'))

const pickerDate = computed(() => draft.validFrom === '' ? todayBusinessDate() : draft.validFrom)

const dateRangeError = computed(() => {
  if (draft.validFrom === '' || draft.validTo === '') return ''
  if (draft.validTo <= draft.validFrom) {
    return '失效日期必须晚于生效日期；部门有效期是半开区间 [生效日, 失效日)。'
  }
  return ''
})

const requiredError = computed(() => {
  if (draft.name.trim() === '' || draft.code.trim() === '') return '请填写部门名称与部门编码。'
  return ''
})

const fieldErrors = computed<Record<string, string[]>>(() => props.serverError?.fieldErrors ?? {})

function firstFieldError(field: string): string {
  return fieldErrors.value[field]?.[0] ?? ''
}

function hydrate(): void {
  localError.value = ''
  if (props.mode === 'edit' && props.department !== null) {
    draft.name = props.department.name
    draft.code = props.department.code
    draft.parentId = props.department.parent_id
    draft.type = props.department.type
    draft.validFrom = props.department.valid_from
    draft.validTo = props.department.valid_to === '9999-12-31' ? '' : props.department.valid_to
    draft.managerEmploymentId = props.department.manager_employment_id ?? null
    return
  }

  draft.name = ''
  draft.code = ''
  draft.parentId = props.preselectedParentId ?? null
  draft.type = 'DEPARTMENT'
  draft.validFrom = ''
  draft.validTo = ''
  draft.managerEmploymentId = null
}

watch(
  () => [props.modelValue, props.mode, props.department?.id] as const,
  ([open]) => {
    if (open) hydrate()
  },
  { immediate: true },
)

function submit(): void {
  localError.value = ''
  if (requiredError.value !== '') {
    localError.value = requiredError.value
    return
  }
  if (dateRangeError.value !== '') {
    localError.value = dateRangeError.value
    return
  }

  const input: DepartmentUpdateInput = {
    parent_id: draft.parentId,
    code: draft.code.trim(),
    name: draft.name.trim(),
    type: draft.type,
    valid_from: draft.validFrom,
    valid_to: draft.validTo === '' ? null : draft.validTo,
    manager_employment_id: draft.managerEmploymentId,
  }
  emit('save', input)
}
</script>

<template>
  <FormDrawer
    v-model="open"
    :title="title"
    :confirm-loading="saving"
    data-testid="department-form-drawer"
    @confirm="submit"
  >
    <BusinessForm
      class="department-form"
      :model="draft as unknown as Record<string, unknown>"
      :columns="2"
      @submit="submit"
    >
      <BusinessField label="部门名称 *" prop="name" :error="firstFieldError('name')" data-testid="field-error-name">
        <el-input
          v-model="draft.name"
          data-testid="department-name"
          maxlength="160"
          autocomplete="off"
        />
      </BusinessField>

      <BusinessField label="部门编码 *" prop="code" :error="firstFieldError('code')" data-testid="field-error-code">
        <el-input
          v-model="draft.code"
          data-testid="department-code"
          maxlength="64"
          autocomplete="off"
        />
      </BusinessField>

      <BusinessField label="上级部门" prop="parent_id" :error="firstFieldError('parent_id')" data-testid="field-error-parent">
        <DepartmentPicker
          v-model="draft.parentId"
          :as-of="pickerDate"
          :exclude-subtree-of="props.department?.id ?? null"
          data-testid="department-parent"
          label="选择上级部门"
        />
      </BusinessField>

      <BusinessField label="组织类型" prop="type" :error="firstFieldError('type')" data-testid="field-error-type">
        <el-select v-model="draft.type" data-testid="department-type">
          <el-option
            v-for="type in DEPARTMENT_TYPES"
            :key="type.value"
            :value="type.value"
            :label="type.label"
          />
        </el-select>
      </BusinessField>

      <BusinessField label="部门生效日期" prop="valid_from" :error="firstFieldError('valid_from')" data-testid="field-error-valid-from">
        <span data-testid="department-valid-from">
          <el-date-picker v-model="draft.validFrom" type="date" value-format="YYYY-MM-DD" aria-label="部门生效日期" />
        </span>
      </BusinessField>

      <BusinessField
        label="部门失效日期"
        prop="valid_to"
        :error="firstFieldError('valid_to')"
        help="失效日当天不再生效；留空表示长期有效。"
        data-testid="field-error-valid-to"
      >
        <span data-testid="department-valid-to">
          <el-date-picker v-model="draft.validTo" type="date" value-format="YYYY-MM-DD" aria-label="部门失效日期" />
        </span>
      </BusinessField>

      <BusinessField
        label="负责人"
        prop="manager_employment_id"
        :error="firstFieldError('manager_employment_id')"
        :span="2"
        help="负责人来自授权员工目录；服务端会再次校验该员工在生效日有效。"
        data-testid="field-error-manager"
      >
        <EmployeePicker
          v-model="draft.managerEmploymentId"
          :as-of="pickerDate"
          data-testid="department-manager"
          label="选择部门负责人"
        />
      </BusinessField>

      <p
        v-if="dateRangeError !== ''"
        class="department-form__error"
        role="alert"
        data-testid="department-date-range-error"
      >
        {{ dateRangeError }}
      </p>

      <p
        v-if="serverError"
        class="department-form__error"
        role="alert"
        data-testid="department-form-error"
      >
        提交内容未通过校验：{{ serverError.message }}
        <span v-if="serverError.requestId">（请求编号 {{ serverError.requestId }}）</span>
      </p>

      <p v-else-if="localError !== ''" class="department-form__error" role="alert" data-testid="department-form-error">
        {{ localError }}
      </p>
    </BusinessForm>

    <template #footer>
      <el-button :disabled="saving" @click="open = false">取消</el-button>
      <el-button
        type="primary"
        :loading="saving"
        :disabled="saving"
        data-testid="department-save"
        @click="submit"
      >
        {{ saving ? '保存中…' : '保存' }}
      </el-button>
    </template>
  </FormDrawer>
</template>

<style scoped>
.department-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.department-form :deep(.el-form-item) {
  margin-bottom: 0;
}
.department-field__control {
  display: flex;
  width: 100%;
}
.department-field__control :deep(.el-date-editor) {
  width: 100%;
}
.department-form__error {
  padding: 8px 10px;
  color: var(--color-danger);
  font-size: 12px;
  background: var(--color-danger-soft);
  border-radius: var(--radius-sm);
}
</style>
