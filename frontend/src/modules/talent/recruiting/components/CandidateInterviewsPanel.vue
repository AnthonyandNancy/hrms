<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import ActionGate from '@/components/ActionGate.vue'
import { computed, onMounted, reactive, ref } from 'vue'
import { ApiError, errorCopy } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import { localDateTimeToUtc } from '@/utils/timezone'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import { formatDateTimeInTimezone } from '@/utils/format'
import {
  createInterview,
  listApplications,
  listInterviews,
  type CandidateApplication,
  type Interview,
} from '../api'

const props = defineProps<{
  candidateId: number
  canManage: boolean
}>()

const emit = defineEmits<{
  changed: []
}>()

const session = useSessionStore()
const tenantTimezone = computed(() => session.principal?.tenantTimezone ?? 'UTC')
const interviews = ref<Interview[]>([])
const applications = ref<CandidateApplication[]>([])
const loading = ref(false)
const error = ref('')
const formError = ref('')
const saving = ref(false)
/** The create form is a dialog, not a permanent panel block. */
const formOpen = ref(false)
const form = reactive({
  requisitionId: '',
  scheduledAt: '',
  durationMinutes: '60',
  interviewer: '',
  mode: 'VIDEO',
})

const approvedApplications = computed(() =>
  applications.value.filter((application) => application.requisitionStatus === 'APPROVED'),
)

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const [rows, appRows] = await Promise.all([
      listInterviews(props.candidateId),
      listApplications(props.candidateId),
    ])
    interviews.value = rows
    applications.value = appRows
  } catch (failure) {
    interviews.value = []
    error.value = failure instanceof ApiError && failure.message !== '' ? failure.message : '面试记录加载失败。'
  } finally {
    loading.value = false
  }
}

async function submit(): Promise<void> {
  formError.value = ''
  const requisitionId = Number(form.requisitionId)
  if (!Number.isSafeInteger(requisitionId) || requisitionId <= 0) {
    formError.value = '请选择已批准的应聘需求。'
    return
  }
  if (form.scheduledAt.trim() === '' || form.interviewer.trim() === '') {
    formError.value = '请填写面试时间和面试官。'
    return
  }

  let scheduledAt: string
  try {
    const [date, time = ''] = form.scheduledAt.trim().split(/\s+/)
    scheduledAt = localDateTimeToUtc(date ?? '', time, tenantTimezone.value)
  } catch (reason) {
    formError.value = reason instanceof Error ? reason.message : '请填写有效的公司本地时间。'
    return
  }

  saving.value = true
  try {
    await createInterview(props.candidateId, {
      requisitionId,
      scheduledAt,
      durationMinutes: Number(form.durationMinutes) || 60,
      interviewer: form.interviewer.trim(),
      mode: form.mode,
    })
    form.scheduledAt = ''
    form.interviewer = ''
    await load()
    emit('changed')
  } catch (failure) {
    formError.value = failure instanceof ApiError && failure.message !== '' ? failure.message : errorCopy(failure)
  } finally {
    saving.value = false
  }
}

function recommendationLabel(value: string | null): string {
  return value === null ? '未填写' : value
}

onMounted(load)
</script>

<template>
  <section data-testid="candidate-tab-interviews">
    <h3>面试安排</h3>
    <p v-if="loading" class="panel-muted">正在加载面试记录。</p>
    <p v-else-if="error !== ''" class="panel-error" role="alert">{{ error }}</p>
    <p v-else-if="interviews.length === 0" class="panel-muted">还没有面试记录；面试必须关联已批准的应聘需求。</p>
    <ul v-else class="panel-list">
      <li v-for="interview in interviews" :key="interview.id" :data-testid="`interview-row-${interview.id}`">
        <strong>{{ formatDateTimeInTimezone(interview.scheduledAt, tenantTimezone) }}</strong>
        <span>{{ interview.interviewer }} · {{ interview.mode }} · {{ interview.durationMinutes }} 分钟</span>
        <span v-if="interview.feedbackRestricted" class="panel-muted">评价反馈需 recruitment.evaluation.manage</span>
        <span v-else>建议：{{ recommendationLabel(interview.recommendation) }}<template v-if="interview.feedback !== null"> · {{ interview.feedback }}</template></span>
      </li>
    </ul>

    <div v-if="canManage" class="candidate-panel__entry">
      <ActionGate page-code="recruitment-candidates-by-id" action-key="recruitmentInterviewsStore">
        <el-button type="primary" data-testid="interview-form-open" @click="formOpen = true">安排面试</el-button>
      </ActionGate>
    </div>

    <FormDialog v-model="formOpen" title="安排面试" size="md" data-testid="interview-form-open-dialog">
      <BusinessForm
        v-if="canManage"
        :model="form as unknown as Record<string, unknown>"
        :columns="1"
        :loading="saving"
        :submit-error="formError"
        class="panel-form"
        data-testid="interview-form"
        @submit="submit"
      >
        <p v-if="approvedApplications.length === 0" class="panel-muted">没有已批准的应聘需求，先在该候选人的“应聘申请”Tab 添加申请。</p>
        <BusinessField label="应聘需求" prop="requisitionId">
          <el-select v-model="form.requisitionId" data-testid="interview-requisition">
            <el-option value="" label="请选择" />
            <el-option
              v-for="application in approvedApplications"
              :key="application.id"
              :value="String(application.requisitionId)"
              :label="`${application.requisitionNo ?? application.requisitionId} · ${application.requisitionTitle ?? ''}`"
            />
          </el-select>
        </BusinessField>
        <BusinessField label="面试时间" prop="scheduledAt">
          <el-date-picker
            v-model="form.scheduledAt"
            data-testid="interview-scheduled-at"
            type="datetime"
            value-format="YYYY-MM-DD HH:mm:ss"
            placeholder="选择面试时间"
          />
        </BusinessField>
        <BusinessField label="面试官" prop="interviewer">
          <el-input v-model="form.interviewer" data-testid="interview-interviewer" maxlength="120" />
        </BusinessField>
        <BusinessField label="时长（分钟）" prop="durationMinutes">
          <el-input v-model="form.durationMinutes" data-testid="interview-duration" inputmode="numeric" />
        </BusinessField>
        <BusinessField label="方式" prop="mode">
          <el-select v-model="form.mode" data-testid="interview-mode">
            <el-option value="VIDEO" label="视频" />
            <el-option value="ONSITE" label="现场" />
            <el-option value="PHONE" label="电话" />
          </el-select>
        </BusinessField>
      </BusinessForm>

      <template #footer>
        <el-button :disabled="saving" @click="formOpen = false">取消</el-button>
        <ActionGate page-code="recruitment-candidates-by-id" action-key="recruitmentInterviewsStore">
          <el-button type="primary" :loading="saving" data-testid="interview-submit" @click="submit">提交</el-button>
        </ActionGate>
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
.panel-list li { display: flex; flex-direction: column; gap: 3px; padding: 9px 10px; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 12.5px; }
.panel-form { display: flex; flex-direction: column; gap: 10px; max-width: 560px; margin-top: 16px; }
.panel-form h4 { margin: 0; font-size: 13px; }
.panel-form label { display: flex; flex-direction: column; gap: 4px; color: #475569; font-size: 12px; }
.panel-form :deep(.el-date-editor) { width: 100%; }
</style>
