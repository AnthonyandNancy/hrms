<script setup lang="ts">
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ApiError } from '@/api/errors'
import { DISPLAY_CODES } from '@/shared/display/dictionary'
import { todayBusinessDate } from '@/utils/format'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import {
  CONTRACT_TYPES,
  listContractTemplates,
  type Contract,
  type ContractFormInput,
  type ContractTemplate,
  type ContractType,
  type EmployeeOption,
} from '../api'

type Mode = 'create' | 'renew' | 'edit'

type Draft = {
  employmentId: string
  contractNo: string
  contractType: ContractType
  templateId: string
  startDate: string
  endDate: string
  probationEndDate: string
  workLocation: string
  signedOn: string
  termsSummary: string
  reason: string
  effectiveDate: string
  activateImmediately: boolean
}

type EditChanges = {
  contract_type?: ContractType
  end_date?: string | null
  signed_on?: string | null
  terms_summary?: string | null
  work_location?: string | null
  probation_end_date?: string | null
}

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    mode?: Mode
    contract?: Contract | null
    renewalSource?: Contract | null
    employees?: readonly EmployeeOption[]
    saving?: boolean
    serverError?: ApiError | null
  }>(),
  {
    mode: 'create',
    contract: null,
    renewalSource: null,
    employees: () => [],
    saving: false,
    serverError: null,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: [input: ContractFormInput]
  amend: [input: { effectiveDate: string; reason: string; changes: EditChanges }]
}>()

defineOptions({ name: 'ContractFormDrawer' })

const blankDraft = (): Draft => ({
  employmentId: '',
  contractNo: '',
  contractType: 'FIXED_TERM',
  templateId: '',
  startDate: '',
  endDate: '',
  probationEndDate: '',
  workLocation: '',
  signedOn: '',
  termsSummary: '',
  reason: '',
  effectiveDate: '',
  activateImmediately: false,
})

const draft = reactive<Draft>(blankDraft())
const localError = ref('')
const idempotencyHint = ref('')
const templateRows = ref<ContractTemplate[]>([])
const selectedTemplate = ref<ContractTemplate | null>(null)
const templatesLoaded = ref(false)
const templatesLoading = ref(false)
const templateLoadError = ref('')
const templateQuery = ref('')
let templateSequence = 0
let templateDebounce: ReturnType<typeof setTimeout> | null = null

const templateOptions = computed(() => {
  const options = new Map(templateRows.value.map((template) => [template.id, template]))
  if (selectedTemplate.value !== null) options.set(selectedTemplate.value.id, selectedTemplate.value)
  return Array.from(options.values())
})

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const title = computed(() => {
  if (props.mode === 'renew') return '续签劳动合同'
  if (props.mode === 'edit') return '变更劳动合同'
  return '新建劳动合同'
})

const description = computed(() => {
  if (props.mode === 'renew') return '续签会生成新版本并保留上一版本的完整历史，不会覆盖原合同。'
  if (props.mode === 'edit') return '台账接口未提供直接编辑；以下变更会作为新的版本追加，历史不可改写。'
  return '草稿可先保存，确认条款后再生效。工作地点与试用期会写入版本快照。'
})

const fieldErrors = computed<Record<string, string[]>>(() => props.serverError?.fieldErrors ?? {})

function firstFieldError(field: string): string {
  const messages = fieldErrors.value[field]
  return Array.isArray(messages) && messages.length > 0 ? messages[0] ?? '' : ''
}

const summaryError = computed(() => {
  if (localError.value !== '') return localError.value
  if (props.serverError === null) return ''
  const first = Object.values(fieldErrors.value)[0]
  if (first !== undefined && first.length > 0 && first[0] !== undefined) return first[0]
  return props.serverError.message || '保存未完成，请检查后重试。'
})

const pickerDate = computed(() => draft.startDate === '' ? todayBusinessDate() : draft.startDate)

const employeeLabel = computed(() => {
  if (props.mode === 'edit' && props.contract !== null) {
    return props.contract.employee_name ?? `员工 #${props.contract.employment_id}`
  }
  const option = props.employees.find((employee) => String(employee.employment_id) === draft.employmentId)
  return option === undefined ? '' : `${option.person_name}（${option.employee_no}）`
})

function hydrate(): void {
  localError.value = ''
  idempotencyHint.value = ''
  Object.assign(draft, blankDraft())
  resetTemplates()

  if (props.mode === 'edit' && props.contract !== null) {
    draft.employmentId = String(props.contract.employment_id)
    draft.contractNo = props.contract.contract_no
    draft.contractType = (props.contract.contract_type as ContractType) ?? 'FIXED_TERM'
    draft.startDate = props.contract.start_date
    draft.endDate = props.contract.end_date ?? ''
    draft.probationEndDate = props.contract.probation_end_date ?? ''
    draft.workLocation = props.contract.work_location ?? ''
    draft.signedOn = props.contract.signed_on ?? ''
    draft.termsSummary = props.contract.terms_summary ?? ''
    draft.effectiveDate = props.contract.start_date
    return
  }

  if (props.mode === 'renew' && props.renewalSource !== null) {
    const nextYear = Number(props.renewalSource.end_date?.slice(0, 4) ?? new Date().getUTCFullYear()) + 1
    draft.employmentId = String(props.renewalSource.employment_id)
    draft.contractType = (props.renewalSource.contract_type as ContractType) ?? 'FIXED_TERM'
    draft.startDate = props.renewalSource.end_date ?? ''
    draft.endDate = `${nextYear}-12-31`
    draft.signedOn = ''
    draft.termsSummary = props.renewalSource.terms_summary ?? ''
    return
  }

  // No implicit first employee: a new contract must be bound to an explicit
  // subject selected from the authorized directory. A pre-filled ID silently
  // turns a forgotten click into a contract for the wrong person.
  draft.employmentId = ''
}

function resetTemplates(): void {
  templateSequence += 1
  if (templateDebounce !== null) clearTimeout(templateDebounce)
  templateDebounce = null
  templateRows.value = []
  selectedTemplate.value = null
  templatesLoaded.value = false
  templatesLoading.value = false
  templateLoadError.value = ''
  templateQuery.value = ''
}

async function loadTemplates(): Promise<void> {
  const sequence = ++templateSequence
  templatesLoaded.value = true
  templatesLoading.value = true
  templateLoadError.value = ''
  try {
    const page = await listContractTemplates({
      asOf: todayBusinessDate(),
      status: 'PUBLISHED',
      q: templateQuery.value,
    })
    if (sequence !== templateSequence) return
    templateRows.value = page.items.filter((template) => template.status === 'PUBLISHED')
  } catch {
    if (sequence !== templateSequence) return
    templateRows.value = []
    templateLoadError.value = '合同模板暂时无法加载；可重试或不选模板继续保存。'
  } finally {
    if (sequence === templateSequence) templatesLoading.value = false
  }
}

function onTemplateVisibleChange(visible: boolean): void {
  if (visible && !templatesLoaded.value) void loadTemplates()
}

function searchTemplates(query: string): void {
  templateQuery.value = query
  if (templateDebounce !== null) clearTimeout(templateDebounce)
  templateDebounce = setTimeout(() => {
    templateDebounce = null
    void loadTemplates()
  }, 300)
}

function selectTemplate(value: string | null | undefined): void {
  draft.templateId = value ?? ''
  selectedTemplate.value = templateOptions.value.find((template) => String(template.id) === draft.templateId) ?? null
}

onBeforeUnmount(resetTemplates)

watch(
  () => [props.modelValue, props.mode, props.contract?.id, props.renewalSource?.id] as const,
  ([isOpen]) => {
    if (isOpen) hydrate()
    else resetTemplates()
  },
  { immediate: true },
)

function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function sixMonthsAfter(start: string): string {
  const date = new Date(`${start}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 183)
  return date.toISOString().slice(0, 10)
}

function validateDates(): boolean {
  if (!isDate(draft.startDate)) {
    localError.value = '请填写开始日期。'
    return false
  }
  if (draft.endDate !== '') {
    if (!isDate(draft.endDate)) {
      localError.value = '结束日期格式无效。'
      return false
    }
    if (draft.endDate <= draft.startDate) {
      localError.value = '结束日期必须晚于开始日期。'
      return false
    }
  }
  if (draft.probationEndDate !== '') {
    if (!isDate(draft.probationEndDate)) {
      localError.value = '试用期结束日期格式无效。'
      return false
    }
    if (draft.probationEndDate < draft.startDate) {
      localError.value = '试用期结束日期不能早于合同开始日期。'
      return false
    }
    if (draft.endDate !== '' && draft.probationEndDate > draft.endDate) {
      localError.value = '试用期结束日期必须落在合同期限内。'
      return false
    }
    if (draft.probationEndDate > sixMonthsAfter(draft.startDate)) {
      localError.value = '试用期不得超过六个月。'
      return false
    }
  }
  return true
}

function submit(): void {
  localError.value = ''

  if (props.mode === 'edit') {
    if (props.contract === null) return
    if (!isDate(draft.effectiveDate)) {
      localError.value = '请填写变更生效日期。'
      return
    }
    if (draft.reason.trim().length < 3) {
      localError.value = '请填写变更原因（至少 3 个字符）。'
      return
    }
    const changes: EditChanges = {}
    if (draft.contractType !== (props.contract.contract_type as ContractType)) changes.contract_type = draft.contractType
    const nextEnd = draft.endDate === '' ? null : draft.endDate
    const nextProbation = draft.probationEndDate === '' ? null : draft.probationEndDate
    if (nextProbation !== null && nextEnd !== null && nextProbation > nextEnd) {
      localError.value = '试用期结束日期必须落在合同期限内。'
      return
    }
    if (nextProbation !== null && nextProbation < props.contract.start_date) {
      localError.value = '试用期结束日期不能早于合同开始日期。'
      return
    }
    if (nextEnd !== props.contract.end_date) changes.end_date = nextEnd
    const nextSigned = draft.signedOn === '' ? null : draft.signedOn
    if (nextSigned !== props.contract.signed_on) changes.signed_on = nextSigned
    const nextTerms = draft.termsSummary.trim() === '' ? null : draft.termsSummary.trim()
    if (nextTerms !== props.contract.terms_summary) changes.terms_summary = nextTerms
    const nextLocation = draft.workLocation.trim() === '' ? null : draft.workLocation.trim()
    if (nextLocation !== props.contract.work_location) changes.work_location = nextLocation
    if (nextProbation !== props.contract.probation_end_date) changes.probation_end_date = nextProbation
    if (Object.keys(changes).length === 0) {
      localError.value = '请至少修改一个可变更字段。'
      return
    }
    if (nextEnd !== null && nextEnd <= draft.effectiveDate) {
      localError.value = '新的结束日期必须晚于变更生效日期。'
      return
    }
    emit('amend', { effectiveDate: draft.effectiveDate, reason: draft.reason.trim(), changes })
    return
  }

  const employmentId = Number(draft.employmentId)
  if (!Number.isSafeInteger(employmentId) || employmentId <= 0) {
    localError.value = '请选择员工。'
    return
  }
  if (draft.contractNo.trim() === '') {
    localError.value = '请填写合同编号。'
    return
  }
  if (!validateDates()) return
  if (props.mode === 'renew' && draft.reason.trim().length < 3) {
    localError.value = '请填写续签原因（至少 3 个字符）。'
    return
  }

  idempotencyHint.value = props.mode === 'renew' ? '续签将生成新版本并保留当前版本。' : '草稿保存后可继续补充条款。'
  emit('save', {
    employment_id: employmentId,
    contract_no: draft.contractNo.trim(),
    contract_type: draft.contractType,
    start_date: draft.startDate,
    end_date: draft.endDate === '' ? null : draft.endDate,
    probation_end_date: draft.probationEndDate === '' ? null : draft.probationEndDate,
    work_location: draft.workLocation.trim() === '' ? null : draft.workLocation.trim(),
    signed_on: draft.signedOn === '' ? null : draft.signedOn,
    terms_summary: draft.termsSummary.trim() === '' ? null : draft.termsSummary.trim(),
    status: draft.activateImmediately && props.mode === 'create'
      ? DISPLAY_CODES.contractStatus.active
      : DISPLAY_CODES.contractStatus.draft,
    reason: props.mode === 'renew' ? draft.reason.trim() : null,
    renewal_of_contract_id: props.mode === 'renew' ? props.renewalSource?.id ?? null : null,
    template_id: draft.templateId === '' ? null : Number(draft.templateId),
  })
}
</script>

<template>
  <FormDrawer
    v-model="open"
    :title="title"
    size="md"
    data-testid="contract-form-drawer"
  >
    <BusinessForm
      :model="draft"
      :columns="1"
      class="contract-form"
      @submit="submit"
    >
      <p class="contract-form__description">{{ description }}</p>

      <div
        v-if="mode === 'renew' && renewalSource !== null"
        class="contract-form__comparison"
        data-testid="renewal-comparison"
      >
        <h3>当前版本（保留）</h3>
        <dl>
          <div><dt>合同编号</dt><dd>{{ renewalSource.contract_no }}</dd></div>
          <div><dt>类型</dt><dd>{{ CONTRACT_TYPES.find((type) => type.value === renewalSource?.contract_type)?.label }}</dd></div>
          <div><dt>起止日期</dt><dd>{{ renewalSource.start_date }} 至 {{ renewalSource.end_date ?? '无固定期限' }}</dd></div>
          <div><dt>状态</dt><dd>{{ renewalSource.display_status_label }}</dd></div>
          <div><dt>版本</dt><dd>第 {{ renewalSource.version }} 版</dd></div>
        </dl>
        <p>新版本提交后，当前版本会标记为已续签，日期与签署信息不会被改写。</p>
      </div>

      <BusinessField
        label="员工 *"
        prop="employment_id"
        :error="firstFieldError('employment_id')"
        help="员工来自服务端授权目录；目录不可读时不能手工输入编号。"
      >
        <el-input
          v-if="mode !== 'create'"
          :model-value="employeeLabel"
          data-testid="contract-employee"
          disabled
          aria-label="员工"
        />
        <EmployeePicker
          v-else
          :model-value="draft.employmentId === '' ? null : Number(draft.employmentId)"
          :as-of="pickerDate"
          label="选择合同员工"
          @update:model-value="(value) => (draft.employmentId = value === null ? '' : String(value))"
        />
      </BusinessField>

      <BusinessField label="合同编号 *" prop="contract_no" :error="firstFieldError('contract_no')" data-testid="contract-no-error">
        <el-input
          v-model="draft.contractNo"
          data-testid="contract-no"
          maxlength="80"
          :disabled="mode === 'edit'"
          autocomplete="off"
        />
      </BusinessField>

      <BusinessField label="合同类型 *" prop="contract_type" :error="firstFieldError('contract_type')">
        <el-select v-model="draft.contractType" data-testid="contract-type">
          <el-option v-for="type in CONTRACT_TYPES" :key="type.value" :value="type.value" :label="type.label" />
        </el-select>
      </BusinessField>

      <BusinessField
        v-if="mode !== 'edit'"
        label="合同模板"
        prop="template_id"
        :error="firstFieldError('template_id')"
        help="可留空或清除。仅引用所选的已发布版本，不复制正文；后续发布不会改变本合同引用。"
        data-testid="contract-template-error"
      >
        <el-select
          :model-value="draft.templateId"
          :loading="templatesLoading"
          filterable
          remote
          clearable
          :remote-method="searchTemplates"
          placeholder="可选：搜索并选择已发布模板"
          aria-label="合同模板"
          data-testid="contract-template"
          @visible-change="onTemplateVisibleChange"
          @update:model-value="selectTemplate"
        >
          <el-option
            v-for="template in templateOptions"
            :key="template.id"
            :value="String(template.id)"
            :label="`${template.name}（${template.code} · 第 ${template.version} 版）`"
            :data-testid="`contract-template-option-${template.id}`"
          />
        </el-select>
        <p v-if="templateLoadError !== ''" role="alert" class="contract-form__error">
          {{ templateLoadError }}
          <el-button link :disabled="templatesLoading" @click="loadTemplates">重试</el-button>
        </p>
      </BusinessField>

      <BusinessField label="开始日期 *" prop="start_date" :error="firstFieldError('start_date')">
        <BusinessDatePicker
          v-model="draft.startDate"
          data-testid="contract-start"
          :disabled="mode !== 'create'"
        />
      </BusinessField>

      <BusinessField label="结束日期" prop="end_date" :error="firstFieldError('end_date')" help="无固定期限时可留空。">
        <BusinessDatePicker
          v-model="draft.endDate"
          data-testid="contract-end"
        />
      </BusinessField>

      <BusinessField label="试用期结束" prop="probation_end_date" :error="firstFieldError('probation_end_date')" help="不得超过六个月且须在合同期限内。">
        <BusinessDatePicker
          v-model="draft.probationEndDate"
          data-testid="contract-probation"
        />
      </BusinessField>

      <BusinessField label="工作地点" prop="work_location" :error="firstFieldError('work_location')" help="工作地点随版本快照保存。">
        <el-input
          v-model="draft.workLocation"
          data-testid="contract-location"
          maxlength="160"
        />
      </BusinessField>

      <BusinessField label="签署日期" prop="signed_on" :error="firstFieldError('signed_on')">
        <BusinessDatePicker
          v-model="draft.signedOn"
          data-testid="contract-signed"
        />
      </BusinessField>

      <BusinessField v-if="mode === 'edit'" label="变更生效日期 *" prop="effective_date" :error="firstFieldError('effective_date')">
        <BusinessDatePicker
          v-model="draft.effectiveDate"
          data-testid="contract-effective"
        />
      </BusinessField>

      <BusinessField
        v-if="mode !== 'create'"
        :label="mode === 'renew' ? '续签原因 *' : '变更原因 *'"
        prop="reason"
        :error="firstFieldError('reason')"
      >
        <el-input v-model="draft.reason" data-testid="contract-reason" maxlength="500" />
      </BusinessField>

      <BusinessField label="条款摘要" prop="terms_summary" :error="firstFieldError('terms_summary')">
        <el-input v-model="draft.termsSummary" data-testid="contract-terms" type="textarea" :rows="3" maxlength="2000" />
      </BusinessField>

      <p v-if="mode === 'edit'" class="contract-form__gap" data-testid="contract-edit-gap">
        合同不可直接覆盖：本抽屉会把合同类型、起止日期、签署信息、工作地点、试用期与条款摘要追加为新的变更版本，历史版本保留。
      </p>

      <p v-if="summaryError !== ''" class="contract-form__error" role="alert" data-testid="contract-form-error">
        {{ summaryError }}
        <span v-if="serverError?.requestId">（请求编号 {{ serverError.requestId }}）</span>
      </p>
      <p v-else-if="idempotencyHint !== ''" class="contract-form__hint">{{ idempotencyHint }}</p>

      <BusinessField
        v-if="mode === 'create'"
        label="立即生效"
        prop="activateImmediately"
        help="生效合同会进入有效期与到期管理；草稿不会。"
      >
        <el-checkbox v-model="draft.activateImmediately" data-testid="contract-activate-immediately">
          保存后立即生效（不保留草稿）
        </el-checkbox>
      </BusinessField>
    </BusinessForm>

    <template #footer="{ cancel }">
      <div class="contract-form__actions">
        <el-button @click="cancel">取消</el-button>
        <el-button type="primary" :loading="saving" data-testid="contract-save" @click="submit">
          {{ mode === 'edit' ? '追加变更版本' : mode === 'renew' ? '确认续签' : draft.activateImmediately ? '保存并生效' : '保存草稿' }}
        </el-button>
      </div>
    </template>
  </FormDrawer>
</template>

<style scoped>
.contract-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.contract-form__description {
  margin: 0;
  color: var(--color-ink-muted);
  font-size: 12px;
}
.contract-form :deep(.el-form-item) {
  margin-bottom: 0;
}
.contract-form__comparison {
  padding: 10px 12px;
  background: var(--color-brand-soft);
  border-radius: var(--radius-md);
}
.contract-form__comparison h3 {
  margin: 0 0 8px;
  font-size: 13px;
}
.contract-form__comparison dl {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 14px;
  margin: 0;
}
.contract-form__comparison dt {
  color: var(--color-ink-muted);
  font-size: 10px;
}
.contract-form__comparison dd {
  margin: 1px 0 0;
  font-size: 12px;
}
.contract-form__comparison p {
  margin: 9px 0 0;
  color: var(--color-ink-secondary);
  font-size: 11px;
}
.contract-form__gap {
  margin: 0;
  padding: 9px 10px;
  color: #8a5a00;
  font-size: 11px;
  background: #fff7e6;
  border-radius: var(--radius-sm);
}
.contract-form__error {
  margin: 0;
  padding: 8px 10px;
  color: var(--color-danger);
  font-size: 12px;
  background: var(--color-danger-soft);
  border-radius: var(--radius-sm);
}
.contract-form__hint {
  margin: 0;
  color: var(--color-ink-muted);
  font-size: 11px;
}
.contract-form__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
@media (max-width: 640px) {
  .contract-form__comparison dl {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
