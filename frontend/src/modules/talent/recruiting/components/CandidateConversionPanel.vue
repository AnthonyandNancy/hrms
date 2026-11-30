<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import { computed, onMounted, reactive, ref } from 'vue'
import { ApiError, errorCopy } from '@/api/errors'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import { formatBusinessDate, formatMoney, todayBusinessDate } from '@/utils/format'
import {
  convertCandidate,
  listOffers,
  serverReason,
  type Candidate,
  type CandidateConversion,
  type Offer,
} from '../api'

const props = defineProps<{
  candidate: Candidate
  canConvert: boolean
}>()

const offers = ref<Offer[]>([])
const loading = ref(false)
const error = ref('')
const formError = ref('')
const formRequestId = ref<string | null>(null)
const submitting = ref(false)
/** The conversion form is a dialog, not a permanent panel block. */
const formOpen = ref(false)
const result = ref<CandidateConversion | null>(null)
const form = reactive<{ orgUnitId: number | null; employeeNo: string; hireDate: string }>({
  orgUnitId: null,
  employeeNo: '',
  hireDate: '',
})

const latestAcceptedOffer = computed(() => offers.value.find((offer) => offer.status === 'ACCEPTED') ?? null)
const onboardingHref = computed(() => {
  const caseId = result.value?.onboardingCaseId ?? latestAcceptedOffer.value?.onboardingCaseId ?? props.candidate.onboardingCaseId
  return caseId === null || caseId === undefined ? null : `/workflow/cases/${caseId}`
})
const employeeHref = computed(() => {
  const employmentId = result.value?.employmentId ?? props.candidate.convertedEmploymentId
  return employmentId === null || employmentId === undefined ? null : `/hr/employees/${employmentId}`
})
const blockedReason = computed(() => {
  if (!props.canConvert) return '当前账号缺少 recruitment.candidate.convert，不能执行录用转入职。'
  if (props.candidate.convertedEmploymentId !== null) return '该候选人已完成转入职。'
  if (latestAcceptedOffer.value === null) return '只有已接受 Offer 的候选人可以转入职。'
  return ''
})

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const offerRows = await listOffers(props.candidate.id)
    offers.value = offerRows
    if (form.hireDate === '' && offerRows[0] !== undefined) form.hireDate = offerRows[0].startDate
  } catch (failure) {
    error.value = failure instanceof ApiError && failure.message !== '' ? failure.message : '转入职信息加载失败。'
  } finally {
    loading.value = false
  }
}

function chineseConvertError(failure: unknown): string {
  switch (serverReason(failure)) {
    case 'EMPLOYEE_NO_DUPLICATE':
      return '员工编号已存在，请更换员工编号后重试；表单输入会保留。'
    case 'CANDIDATE_NOT_ACCEPTED':
      return '该候选人还没有已接受的 Offer，不能转入职。'
    case 'REQUISITION_CLOSED':
      return '招聘需求已关闭，不能继续录用。'
    case 'IDEMPOTENCY_PAYLOAD_MISMATCH':
      return '本次操作与之前的幂等请求不一致，请刷新后重新发起。'
    default:
      return failure instanceof ApiError && failure.message !== '' ? failure.message : errorCopy(failure)
  }
}

async function submit(): Promise<void> {
  formError.value = ''
  formRequestId.value = null
  if (!props.canConvert) {
    formError.value = '当前账号没有录用转入职能力。'
    return
  }
  if (form.employeeNo.trim() === '') {
    formError.value = '请填写员工编号。'
    return
  }
  if (form.orgUnitId === null || form.orgUnitId <= 0) {
    formError.value = '请选择目标组织单元。'
    return
  }

  submitting.value = true
  try {
    result.value = await convertCandidate(props.candidate.id, {
      orgUnitId: form.orgUnitId,
      employeeNo: form.employeeNo,
      hireDate: form.hireDate === '' ? null : form.hireDate,
    })
  } catch (failure) {
    formError.value = chineseConvertError(failure)
    formRequestId.value = failure instanceof ApiError ? failure.requestId : null
  } finally {
    submitting.value = false
  }
}

onMounted(load)
</script>

<template>
  <section data-testid="candidate-tab-conversion">
    <h3>录用转入职</h3>
    <p v-if="loading" class="panel-muted">正在加载转入职信息。</p>
    <p v-else-if="error !== ''" class="panel-error" role="alert">{{ error }}</p>

    <section v-if="result !== null" class="panel-result" role="status">
      <template v-if="result.status === 'PENDING_ONBOARDING'">
        <p>入职草稿已建立，员工尚未创建。完成员工异动中的入职审批后再回来登记员工。</p>
        <a v-if="onboardingHref !== null" :href="onboardingHref" data-testid="conversion-onboarding-link">查看入职案件</a>
      </template>
      <template v-else>
        <p>员工编号 {{ result.employeeNo }}，任职编号 {{ result.employmentId }}。重复提交会返回同一员工，不会生成第二个员工。</p>
        <a v-if="employeeHref !== null" :href="employeeHref" data-testid="conversion-employee-link">查看员工档案</a>
      </template>
    </section>

    <p v-if="latestAcceptedOffer !== null" class="panel-muted">
      最近已接受 Offer：{{ formatMoney(latestAcceptedOffer.baseSalaryMinor) }} · {{ latestAcceptedOffer.salaryCurrency }} ·
      预计 {{ formatBusinessDate(latestAcceptedOffer.startDate) }}
    </p>
    <p v-if="blockedReason !== ''" class="panel-muted">{{ blockedReason }}</p>

    <div v-if="props.canConvert" class="candidate-panel__entry">
      <el-button type="primary" data-testid="conversion-form-open" @click="formOpen = true">录用转入职</el-button>
    </div>

    <FormDialog v-model="formOpen" title="录用转入职" size="md" data-testid="conversion-form-open-dialog">
      <BusinessForm
        :model="form as unknown as Record<string, unknown>"
        :columns="1"
        :loading="submitting"
        class="panel-form"
        data-testid="conversion-form"
        @submit="submit"
      >
        <BusinessField label="目标组织单元" prop="orgUnitId">
          <DepartmentPicker
            v-model="form.orgUnitId"
            :as-of="todayBusinessDate()"
            :disabled="submitting"
            data-testid="conversion-org-unit"
            label="选择目标组织单元"
          />
        </BusinessField>
        <BusinessField label="员工编号" prop="employeeNo">
          <el-input v-model="form.employeeNo" data-testid="conversion-employee-no" maxlength="64" />
        </BusinessField>
        <BusinessField label="入职日期" prop="hireDate">
          <span data-testid="conversion-hire-date">
            <el-date-picker
              v-model="form.hireDate"
              type="date"
              value-format="YYYY-MM-DD"
              placeholder="选择入职日期"
            />
          </span>
        </BusinessField>
        <p v-if="formError !== ''" class="panel-error" role="alert" data-testid="conversion-error">
          {{ formError }}
          <span v-if="formRequestId !== null" data-testid="conversion-request-id">请求编号：{{ formRequestId }}</span>
        </p>
      </BusinessForm>

      <template #footer>
        <el-button :disabled="submitting" @click="formOpen = false">取消</el-button>
        <el-button type="primary" :loading="submitting" data-testid="conversion-submit" @click="submit">提交</el-button>
      </template>
    </FormDialog>
  </section>
</template>

<style scoped>
.candidate-panel__entry {
  display: flex;
  justify-content: flex-end;
  margin-top: var(--v25-space-3);
}

.panel-muted { color: #64748b; font-size: 12px; }
.panel-error { color: #b91c1c; font-size: 12px; }
.panel-form { display: flex; flex-direction: column; gap: 10px; max-width: 560px; margin-top: 16px; }
.panel-form label { display: flex; flex-direction: column; gap: 4px; color: #475569; font-size: 12px; }
.panel-form :deep(.el-date-editor) { width: 100%; }
.panel-form label > span:has(> .el-date-editor) { display: block; width: 100%; }
.panel-result { padding: 12px; border: 1px solid #a7f3d0; border-radius: 8px; background: #ecfdf5; color: #065f46; font-size: 12.5px; }
.panel-result h4 { margin: 0 0 6px; font-size: 14px; }
.panel-result a { color: #047857; font-weight: 600; }
</style>
