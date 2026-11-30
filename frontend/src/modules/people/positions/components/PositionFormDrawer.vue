<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ApiError } from '@/api/errors'
import {
  POSITION_DUPLICATE_REASON,
  POSITION_EDIT_READONLY_NOTE,
  type OrgUnitOption,
  type Position,
  type PositionCreateInput,
  type PositionGrade,
  type PositionUpdateInput,
} from '../api'
import { DISPLAY_CODES } from '@/shared/display/dictionary'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import { todayBusinessDate } from '@/utils/format'

const props = defineProps<{
  modelValue: boolean
  mode: 'create' | 'edit'
  position: Position | null
  orgUnits: readonly OrgUnitOption[]
  grades: readonly PositionGrade[]
  positions: readonly Position[]
  saving: boolean
  serverError: ApiError | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: [input: PositionCreateInput | PositionUpdateInput]
}>()

defineOptions({ name: 'PositionFormDrawer' })

type Draft = {
  code: string
  title: string
  orgUnitId: number | null
  grade: string
  headcountLimit: string
  validFrom: string
  validTo: string
}

const draft = reactive<Draft>({
  code: '',
  title: '',
  orgUnitId: null,
  grade: '',
  headcountLimit: '',
  validFrom: '',
  validTo: '',
})

const localError = ref('')
const localCodeError = ref('')

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const title = computed(() => (props.mode === 'create' ? '新增岗位' : '编辑岗位'))
const formModel = computed<Record<string, unknown>>(() => ({ ...draft }))

const fieldErrors = computed<Record<string, string[]>>(() => props.serverError?.fieldErrors ?? {})

const serverReason = computed(() => props.serverError?.serverReason ?? null)

const duplicateCodeMessage = computed(() => {
  if (props.serverError === null) return ''
  const code = draft.code.trim()
  const genericCreateConflict =
    props.mode === 'create' &&
    (props.serverError.status === 409 || props.serverError.code === 'CONFLICT')
  if (
    serverReason.value === POSITION_DUPLICATE_REASON ||
    fieldErrors.value.code !== undefined ||
    fieldErrors.value.code_duplicate !== undefined ||
    genericCreateConflict
  ) {
    return `岗位编码「${code}」已存在，请使用其他编码。`
  }
  return ''
})

const dateRangeError = computed(() => {
  if (draft.validFrom === '' || draft.validTo === '') return ''
  if (draft.validTo <= draft.validFrom) {
    return '失效日期必须晚于生效日期；岗位有效期是半开区间 [生效日, 失效日)。'
  }
  return ''
})

const headcountPreview = computed(() => {
  const limit = numeric(draft.headcountLimit)
  const occupancy = props.position?.occupancy ?? null
  if (limit === null || occupancy === null) return ''
  if (occupancy > limit) {
    return `在岗 ${occupancy} 人，超过核定编制 ${occupancy - limit} 人；保存不会被阻断，但请通过员工异动流程处理人员调整。`
  }
  return `在岗 ${occupancy} 人，核定编制 ${limit} 人，空缺 ${limit - occupancy} 人。`
})

function firstFieldError(field: string): string {
  const messages = fieldErrors.value[field]
  return Array.isArray(messages) && messages.length > 0 ? messages[0] ?? '' : ''
}

function numeric(value: string): number | null {
  if (value.trim() === '') return null
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
}

function hydrate(): void {
  localError.value = ''
  localCodeError.value = ''

  if (props.mode === 'edit' && props.position !== null) {
    draft.code = props.position.code
    draft.title = props.position.title
    draft.orgUnitId = props.position.org_unit_id
    draft.grade = props.position.grade ?? ''
    draft.headcountLimit =
      props.position.headcount_limit === null ? '' : String(props.position.headcount_limit)
    draft.validFrom = props.position.valid_from
    draft.validTo = props.position.valid_to === '9999-12-31' ? '' : props.position.valid_to
    return
  }

  draft.code = ''
  draft.title = ''
  draft.orgUnitId = null
  draft.grade = ''
  draft.headcountLimit = ''
  draft.validFrom = ''
  draft.validTo = ''
}

watch(
  () => [props.modelValue, props.mode, props.position?.id] as const,
  ([isOpen]) => {
    if (isOpen) hydrate()
  },
  { immediate: true },
)

function validateCreate(): boolean {
  const code = draft.code.trim()
  if (code === '' || draft.title.trim() === '') {
    localError.value = '请填写岗位编码与岗位名称。'
    return false
  }
  if (props.positions.some((position) => position.code === code)) {
    localCodeError.value = `岗位编码「${code}」已存在，请使用其他编码。`
    return false
  }
  if (/^\d+$/.test(draft.headcountLimit.trim()) === false && draft.headcountLimit.trim() !== '') {
    localError.value = '核定编制必须是非负整数。'
    return false
  }
  if (dateRangeError.value !== '') {
    localError.value = dateRangeError.value
    return false
  }
  return true
}

function submit(): void {
  localError.value = ''
  localCodeError.value = ''

  if (props.mode === 'create') {
    if (!validateCreate()) return
    emit('save', {
      org_unit_id: draft.orgUnitId,
      code: draft.code.trim(),
      title: draft.title.trim(),
      grade: draft.grade === '' ? null : draft.grade,
      headcount_limit: numeric(draft.headcountLimit),
      valid_from: draft.validFrom === '' ? null : draft.validFrom,
      valid_to: draft.validTo === '' ? null : draft.validTo,
    } satisfies PositionCreateInput)
    return
  }

  if (draft.title.trim() === '') {
    localError.value = '请填写岗位名称。'
    return
  }
  if (/^\d+$/.test(draft.headcountLimit.trim()) === false && draft.headcountLimit.trim() !== '') {
    localError.value = '核定编制必须是非负整数。'
    return
  }
  emit('save', {
    title: draft.title.trim(),
    grade: draft.grade === '' ? null : draft.grade,
    headcount_limit: numeric(draft.headcountLimit),
    status: props.position?.status === DISPLAY_CODES.positionStatus.disabled ? DISPLAY_CODES.positionStatus.disabled : DISPLAY_CODES.positionStatus.active,
  } satisfies PositionUpdateInput)
}
</script>

<template>
  <FormDrawer
    v-model="open"
    :title="title"
    :confirm-loading="saving"
    data-testid="position-form-drawer"
    @confirm="submit"
  >
    <BusinessForm
      class="position-form"
      :model="formModel"
      :columns="2"
      @submit="submit"
    >
      <BusinessField
        label="岗位编码 *"
        prop="code"
        :error="localCodeError !== '' ? localCodeError : duplicateCodeMessage !== '' ? duplicateCodeMessage : firstFieldError('code')"
        data-testid="field-error-code"
      >
        <el-input
          v-model="draft.code"
          data-testid="position-code"
          maxlength="64"
          :disabled="mode === 'edit'"
          autocomplete="off"
        />
      </BusinessField>

      <BusinessField label="岗位名称 *" prop="title" :error="firstFieldError('title')" data-testid="field-error-title">
        <el-input v-model="draft.title" data-testid="position-title" maxlength="160" autocomplete="off" />
      </BusinessField>

      <BusinessField label="部门" prop="org_unit_id" :error="firstFieldError('org_unit_id')" data-testid="field-error-org-unit">
        <DepartmentPicker
          v-model="draft.orgUnitId"
          :as-of="draft.validFrom === '' ? todayBusinessDate() : draft.validFrom"
          :disabled="mode === 'edit'"
          data-testid="position-org-unit"
          label="选择所属部门"
        />
      </BusinessField>

      <BusinessField label="职级" prop="grade" :error="firstFieldError('grade')" data-testid="field-error-grade">
        <el-select v-model="draft.grade" data-testid="position-grade">
          <el-option value="" label="未设置" />
          <el-option v-for="grade in grades" :key="grade.id" :value="grade.code" :label="`${grade.name}（${grade.code}）`" />
          <el-option v-if="draft.grade !== '' && !grades.some((grade) => grade.code === draft.grade)" :value="draft.grade" :label="draft.grade" />
        </el-select>
      </BusinessField>

      <BusinessField label="核定编制" prop="headcount_limit" :error="firstFieldError('headcount_limit')" data-testid="field-error-headcount-limit">
        <el-input
          v-model="draft.headcountLimit"
          data-testid="position-headcount-limit"
          inputmode="numeric"
          autocomplete="off"
        />
      </BusinessField>

      <BusinessField label="岗位生效日期" prop="valid_from" :error="firstFieldError('valid_from')" data-testid="field-error-valid-from">
        <span data-testid="position-valid-from">
          <el-date-picker v-model="draft.validFrom" type="date" value-format="YYYY-MM-DD" aria-label="岗位生效日期" :disabled="mode === 'edit'" />
        </span>
      </BusinessField>

      <BusinessField
        label="岗位失效日期"
        prop="valid_to"
        :error="firstFieldError('valid_to')"
        help="失效日当天不再生效；留空表示长期有效。"
        data-testid="field-error-valid-to"
      >
        <span data-testid="position-valid-to">
          <el-date-picker v-model="draft.validTo" type="date" value-format="YYYY-MM-DD" aria-label="岗位失效日期" :disabled="mode === 'edit'" />
        </span>
      </BusinessField>

      <p
        v-if="mode === 'edit'"
        class="position-form__note"
        data-testid="position-edit-readonly-note"
      >
        {{ POSITION_EDIT_READONLY_NOTE }}
      </p>

      <p
        v-if="dateRangeError !== ''"
        class="position-form__error"
        role="alert"
        data-testid="position-date-range-error"
      >
        {{ dateRangeError }}
      </p>

      <p v-if="headcountPreview !== ''" class="position-form__note" data-testid="position-form-variance">
        {{ headcountPreview }}
      </p>

      <p
        v-if="serverError !== null"
        class="position-form__error"
        role="alert"
        data-testid="position-form-error"
      >
        <template v-if="duplicateCodeMessage !== ''">{{ duplicateCodeMessage }}</template>
        <template v-else>
          提交内容未通过校验：{{ serverError.message }}
          <span v-if="serverError.requestId">（请求编号 {{ serverError.requestId }}）</span>
        </template>
      </p>
      <p
        v-else-if="localError !== ''"
        class="position-form__error"
        role="alert"
        data-testid="position-form-error"
      >
        {{ localError }}
      </p>
    </BusinessForm>

    <template #footer>
      <el-button :disabled="saving" @click="open = false">取消</el-button>
      <el-button
        type="primary"
        data-testid="position-save"
        :loading="saving"
        :disabled="saving"
        @click="submit"
      >
        {{ saving ? '保存中…' : '保存' }}
      </el-button>
    </template>
  </FormDrawer>
</template>

<style scoped>
.position-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.position-form :deep(.el-form-item) {
  margin-bottom: 0;
}
.position-field__control {
  display: flex;
  width: 100%;
}
.position-field__control :deep(.el-date-editor) {
  width: 100%;
}

.position-form__note {
  padding: 8px 10px;
  color: var(--color-ink-secondary);
  font-size: 11px;
  background: var(--color-canvas);
  border-radius: var(--radius-sm);
}

.position-form__error {
  padding: 8px 10px;
  color: var(--color-danger);
  font-size: 12px;
  background: var(--color-danger-soft);
  border-radius: var(--radius-sm);
}

</style>
