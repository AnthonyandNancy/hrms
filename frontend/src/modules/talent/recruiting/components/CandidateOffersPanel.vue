<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import { onMounted, reactive, ref } from 'vue'
import { ApiError, errorCopy } from '@/api/errors'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import { formatBusinessDate, formatDateTimeInTimezone, formatMoney, todayBusinessDate } from '@/utils/format'
import {
  acceptOffer,
  createOffer,
  listApplications,
  listOffers,
  type CandidateApplication,
  type Offer,
} from '../api'

const props = defineProps<{
  candidateId: number
  canManage: boolean
  canAccept: boolean
}>()

const emit = defineEmits<{
  changed: []
}>()

const offers = ref<Offer[]>([])
const applications = ref<CandidateApplication[]>([])
const loading = ref(false)
const error = ref('')
const formError = ref('')
const saving = ref(false)
/** The offer create form is a dialog. */
const offerFormOpen = ref(false)
const acceptError = ref('')
const accepting = ref<Offer | null>(null)
const acceptForm = reactive<{ orgUnitId: number | null; employeeNo: string; hireDate: string }>({
  orgUnitId: null,
  employeeNo: '',
  hireDate: '',
})
const form = reactive({
  requisitionId: '',
  baseSalaryMinor: '',
  salaryCurrency: 'CNY',
  startDate: '',
})

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const [rows, appRows] = await Promise.all([
      listOffers(props.candidateId),
      listApplications(props.candidateId),
    ])
    offers.value = rows
    applications.value = appRows
  } catch (failure) {
    offers.value = []
    error.value = failure instanceof ApiError && failure.message !== '' ? failure.message : 'Offer 信息加载失败。'
  } finally {
    loading.value = false
  }
}

async function submit(): Promise<void> {
  formError.value = ''
  const requisitionId = Number(form.requisitionId)
  const salaryMinor = Number(form.baseSalaryMinor)
  if (!Number.isSafeInteger(requisitionId) || requisitionId <= 0) {
    formError.value = '请选择已批准的应聘需求。'
    return
  }
  if (!Number.isSafeInteger(salaryMinor) || salaryMinor < 0) {
    formError.value = '薪资金额必须是整数最小单位（分）。'
    return
  }
  if (form.startDate === '') {
    formError.value = '请填写预计入职日期。'
    return
  }

  saving.value = true
  try {
    await createOffer({
      candidateId: props.candidateId,
      requisitionId,
      baseSalaryMinor: salaryMinor,
      salaryCurrency: form.salaryCurrency.trim().toUpperCase(),
      startDate: form.startDate,
    })
    form.baseSalaryMinor = ''
    form.startDate = ''
    await load()
    emit('changed')
  } catch (failure) {
    formError.value = failure instanceof ApiError && failure.message !== '' ? failure.message : errorCopy(failure)
  } finally {
    saving.value = false
  }
}

function openAccept(offer: Offer): void {
  accepting.value = offer
  acceptError.value = ''
  acceptForm.orgUnitId = null
  acceptForm.employeeNo = ''
  acceptForm.hireDate = offer.startDate
}

function closeAccept(): void {
  if (saving.value) return
  accepting.value = null
  acceptError.value = ''
}

async function submitAccept(): Promise<void> {
  if (accepting.value === null) return
  acceptError.value = ''

  if (acceptForm.orgUnitId === null) {
    acceptError.value = '请选择目标组织单元。'
    return
  }
  if (acceptForm.employeeNo.trim() === '') {
    acceptError.value = '请填写员工编号。'
    return
  }

  saving.value = true
  try {
    await acceptOffer(accepting.value.id, {
      orgUnitId: acceptForm.orgUnitId,
      employeeNo: acceptForm.employeeNo,
      hireDate: acceptForm.hireDate === '' ? null : acceptForm.hireDate,
    })
    accepting.value = null
    await load()
    emit('changed')
  } catch (failure) {
    acceptError.value = failure instanceof ApiError && failure.message !== '' ? failure.message : errorCopy(failure)
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <section data-testid="candidate-tab-offers">
    <h3>Offer</h3>
    <p v-if="loading" class="panel-muted">正在加载 Offer。</p>
    <p v-else-if="error !== ''" class="panel-error" role="alert">{{ error }}</p>
    <p v-else-if="offers.length === 0" class="panel-muted">还没有 Offer；金额以整数最小单位展示，不会生成虚构金额。</p>
    <ul v-else class="panel-list">
      <li v-for="offer in offers" :key="offer.id" :data-testid="`offer-row-${offer.id}`">
        <strong>第 {{ offer.version }} 版 · {{ offer.statusLabel }}</strong>
        <span>{{ formatMoney(offer.baseSalaryMinor) }} · {{ offer.salaryCurrency }}</span>
        <span>预计入职 {{ formatBusinessDate(offer.startDate) }}</span>
        <a v-if="offer.caseId !== null" :href="`/workflow/cases/${offer.caseId}`">审批案件 #{{ offer.caseId }}</a>
        <a v-if="offer.onboardingCaseId !== null" :href="`/workflow/cases/${offer.onboardingCaseId}`" data-testid="offer-onboarding-case">
          入职案件 #{{ offer.onboardingCaseId }}
        </a>
        <span v-if="offer.acceptedAt !== null" class="panel-muted">接受时间 {{ formatDateTimeInTimezone(offer.acceptedAt) }}</span>
        <el-button
          v-if="canAccept && offer.status === 'APPROVED'"
          type="primary"
          data-testid="offer-accept"
          @click="openAccept(offer)"
        >
          接受 Offer
        </el-button>
      </li>
    </ul>

    <div v-if="canManage" class="candidate-panel__entry">
      <el-button type="primary" data-testid="offer-form-open" @click="offerFormOpen = true">创建 Offer</el-button>
    </div>

    <FormDialog v-model="offerFormOpen" title="创建 Offer" size="md" data-testid="offer-form-dialog">
      <BusinessForm
        :model="form as unknown as Record<string, unknown>"
        :columns="1"
        :loading="saving"
        :submit-error="formError"
        class="panel-form"
        data-testid="offer-form"
        @submit="submit"
      >
        <BusinessField label="应聘需求" prop="requisitionId">
          <el-select v-model="form.requisitionId" data-testid="offer-requisition">
            <el-option value="" label="请选择已批准需求" />
            <el-option
              v-for="application in applications"
              :key="application.id"
              :value="String(application.requisitionId)"
              :label="`${application.requisitionNo ?? application.requisitionId} · ${application.requisitionTitle ?? ''}`"
              :disabled="application.requisitionStatus !== 'APPROVED'"
            />
          </el-select>
        </BusinessField>
        <BusinessField label="基本薪资（最小单位）" prop="baseSalaryMinor">
          <el-input v-model="form.baseSalaryMinor" data-testid="offer-salary-minor" inputmode="numeric" />
        </BusinessField>
        <BusinessField label="币种" prop="salaryCurrency">
          <el-input v-model="form.salaryCurrency" data-testid="offer-currency" maxlength="3" />
        </BusinessField>
        <BusinessField label="预计入职日期" prop="startDate">
          <BusinessDatePicker v-model="form.startDate" data-testid="offer-start-date" aria-label="预计入职日期" placeholder="选择预计入职日期" />
        </BusinessField>
      </BusinessForm>
      <template #footer>
        <el-button :disabled="saving" @click="offerFormOpen = false">取消</el-button>
        <el-button type="primary" :loading="saving" data-testid="offer-submit" @click="submit">提交 Offer 审批</el-button>
      </template>
    </FormDialog>

    <FormDialog
      :model-value="accepting !== null"
      title="接受 Offer"
      size="sm"
      :confirm-loading="saving"
      :submit-error="acceptError"
      confirm-text="确认接受"
      data-testid="offer-accept-dialog"
      @update:model-value="closeAccept"
      @confirm="submitAccept"
    >
      <template v-if="accepting !== null">
        <h4>接受第 {{ accepting.version }} 版 Offer</h4>
        <p>接受后会创建唯一的入职草稿；员工由入职流程创建，招聘不会直接建档。</p>
        <BusinessForm :model="acceptForm as unknown as Record<string, unknown>" :columns="1" :loading="saving">
          <BusinessField label="目标组织单元" prop="orgUnitId">
            <DepartmentPicker
              v-model="acceptForm.orgUnitId"
              :as-of="todayBusinessDate()"
              data-testid="offer-accept-org-unit"
              label="选择目标组织单元"
            />
          </BusinessField>
          <BusinessField label="员工编号" prop="employeeNo">
            <el-input v-model="acceptForm.employeeNo" data-testid="offer-accept-employee-no" maxlength="64" />
          </BusinessField>
          <BusinessField label="入职日期" prop="hireDate">
            <BusinessDatePicker v-model="acceptForm.hireDate" data-testid="offer-accept-hire-date" aria-label="入职日期" />
          </BusinessField>
        </BusinessForm>
      </template>
      <template #footer="{ cancel }">
        <el-button :disabled="saving" @click="cancel">取消</el-button>
        <el-button type="primary" :loading="saving" data-testid="offer-accept-submit" @click="submitAccept">
          {{ saving ? '接受中…' : '确认接受' }}
        </el-button>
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
.panel-list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
.panel-list li { display: flex; flex-direction: column; gap: 4px; padding: 9px 10px; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 12.5px; }
.panel-list a { color: #1d4ed8; }
.panel-form { display: flex; flex-direction: column; gap: 10px; max-width: 560px; margin-top: 16px; }
.panel-form h4 { margin: 0; font-size: 13px; }
.panel-form label { display: flex; flex-direction: column; gap: 4px; color: #475569; font-size: 12px; }
.panel-form :deep(.el-date-editor) { width: 100%; }
.panel-form label > span:has(> .el-date-editor) { display: block; width: 100%; }
.form-dialog label { display: flex; flex-direction: column; gap: 4px; color: #475569; font-size: 12px; }
.form-dialog :deep(.el-date-editor) { width: 100%; }
</style>
