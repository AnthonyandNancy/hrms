<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import { computed, reactive, ref, watch } from 'vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import { todayBusinessDate } from '@/utils/format'
import { ApiError, errorCopy } from '@/api/errors'
import {
  stableSubmissionKey,
  submitTravelChange,
  submitTravelRequest,
  type StableSubmissionKey,
  type TravelRequest,
} from '../api'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    mode?: 'request' | 'change'
    request?: TravelRequest | null
    subjectEmploymentId?: number | null
  }>(),
  { mode: 'request', request: null, subjectEmploymentId: null },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  submitted: [request: TravelRequest | { changeId: number; travelId: number; caseId: number; changeStatus: string; reason: string }]
}>()

const form = reactive({
  employmentId: null as number | null,
  fromDate: '',
  toDate: '',
  destination: '',
  purpose: '',
  reason: '',
})

const submitting = ref(false)
const validationMessage = ref('')
const serverError = ref<{ message: string; requestId: string | null } | null>(null)
const submissionKey = ref<StableSubmissionKey | null>(null)

const isChange = computed(() => props.mode === 'change')
const title = computed(() => (isChange.value ? '申请出差变更' : '登记出差'))
const pickerDate = todayBusinessDate()
const claimable = computed(
  () => props.request !== null && ['PENDING_APPROVAL', 'APPROVED'].includes(props.request.status),
)

watch(
  () => [props.modelValue, props.mode, props.request?.travelId, props.request?.fromDate, props.request?.toDate, props.request?.destination, props.request?.purpose] as const,
  ([open]) => {
    if (!open) return
    validationMessage.value = ''
    serverError.value = null
    submissionKey.value = null

    if (isChange.value && props.request !== null) {
      form.employmentId = props.request.employmentId
      form.fromDate = props.request.fromDate
      form.toDate = props.request.toDate
      form.destination = props.request.destination ?? ''
      form.purpose = props.request.purpose
    } else {
      form.employmentId = props.subjectEmploymentId
      form.fromDate = ''
      form.toDate = ''
      form.destination = ''
      form.purpose = ''
    }
    form.reason = ''
  },
  { immediate: true },
)

function close(): void {
  if (submitting.value) return
  emit('update:modelValue', false)
}

function validate(): boolean {
  if (form.employmentId === null) {
    validationMessage.value = '请选择出差员工。'
    return false
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.fromDate)) {
    validationMessage.value = '请选择有效的出发日期。'
    return false
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.toDate)) {
    validationMessage.value = '请选择有效的返回日期。'
    return false
  }
  if (form.toDate < form.fromDate) {
    validationMessage.value = '返回日期不能早于出发日期。'
    return false
  }
  if (form.destination.trim() === '') {
    validationMessage.value = '请填写出差目的地。'
    return false
  }
  if (form.purpose.trim().length < 3) {
    validationMessage.value = '出差事由至少需要 3 个字符。'
    return false
  }
  if (isChange.value && form.reason.trim().length < 3) {
    validationMessage.value = '变更原因至少需要 3 个字符。'
    return false
  }
  if (isChange.value && (props.request === null || !claimable.value)) {
    validationMessage.value = '当前出差申请状态不允许变更。'
    return false
  }
  validationMessage.value = ''
  return true
}

function captureServerError(reason: unknown): void {
  if (reason instanceof ApiError) {
    serverError.value = { message: errorCopy(reason), requestId: reason.requestId }
    return
  }
  serverError.value = { message: errorCopy(reason), requestId: null }
}

async function submit(): Promise<void> {
  serverError.value = null
  if (!validate()) return

  const payload: Record<string, unknown> = {
    mode: props.mode,
    travel_id: props.request?.travelId ?? null,
    from_date: form.fromDate,
    to_date: form.toDate,
    destination: form.destination.trim(),
    purpose: form.purpose.trim(),
  }
  if (isChange.value) payload.reason = form.reason.trim()

  submissionKey.value = stableSubmissionKey(
    submissionKey.value,
    isChange.value ? 'travel-change' : 'travel-request',
    payload,
  )
  submitting.value = true

  try {
    if (isChange.value && props.request !== null) {
      const change = await submitTravelChange(
        {
          travelId: props.request.travelId,
          fromDate: form.fromDate,
          toDate: form.toDate,
          destination: form.destination.trim(),
          purpose: form.purpose.trim(),
          reason: form.reason.trim(),
        },
        submissionKey.value.key,
      )
      emit('submitted', change)
    } else {
      const created = await submitTravelRequest(
        {
          fromDate: form.fromDate,
          toDate: form.toDate,
          destination: form.destination.trim(),
          purpose: form.purpose.trim(),
          employmentId: form.employmentId,
        },
        submissionKey.value.key,
      )
      emit('submitted', created)
    }
    emit('update:modelValue', false)
  } catch (reason) {
    captureServerError(reason)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <FormDrawer
    :model-value="props.modelValue"
    :title="title"
    :confirm-loading="submitting"
    @update:model-value="emit('update:modelValue', $event)"
    @confirm="submit"
  >
    <p class="travel-drawer__eyebrow">出差管理</p>
    <p class="travel-drawer__muted">
      {{ isChange ? '变更提交后生成独立审批案例；批准前原行程保持不变。' : '提交后生成审批案例；审批通过后方可登记费用。' }}
    </p>

    <BusinessForm :model="form" :columns="1" data-testid="travel-request-form" @submit="submit">
      <label class="travel-drawer__field">
        <span>{{ isChange ? '出差员工' : '员工' }}</span>
        <EmployeePicker
          v-model="form.employmentId"
          :as-of="pickerDate"
          :disabled="isChange"
          data-testid="travel-request-employee"
          label="选择出差员工"
        />
      </label>

      <p v-if="isChange && props.request" class="travel-drawer__reference" data-testid="travel-change-reference">
        变更对象：#{{ props.request.travelId }} · {{ props.request.destination ?? '未填写目的地' }}
      </p>

      <div class="travel-drawer__field-row">
        <BusinessField label="出发日期" prop="fromDate">
          <el-date-picker
            v-model="form.fromDate"
            data-testid="travel-from-date"
            type="date"
            value-format="YYYY-MM-DD"
            placeholder="选择出发日期"
          />
        </BusinessField>
        <BusinessField label="返回日期" prop="toDate">
          <el-date-picker
            v-model="form.toDate"
            data-testid="travel-to-date"
            type="date"
            value-format="YYYY-MM-DD"
            placeholder="选择返回日期"
          />
        </BusinessField>
      </div>

      <BusinessField label="目的地" prop="destination">
        <el-input v-model="form.destination" data-testid="travel-destination" maxlength="160" placeholder="填写出差目的地" />
      </BusinessField>

      <BusinessField label="出差事由" prop="purpose">
        <el-input
          v-model="form.purpose"
          data-testid="travel-purpose"
          type="textarea"
          :rows="3"
          maxlength="500"
          placeholder="请说明出差事项"
        />
      </BusinessField>

      <BusinessField v-if="isChange" label="变更原因" prop="reason">
        <el-input
          v-model="form.reason"
          data-testid="travel-change-reason"
          type="textarea"
          :rows="2"
          maxlength="500"
          placeholder="请说明变更原因，将与审批案例一起留痕"
        />
      </BusinessField>

      <p v-if="!isChange" class="travel-drawer__disclosure" data-testid="travel-expense-disclosure">
        申请接口仅持久化目的地、日期与事由；费用需在审批通过后按实际金额登记，金额以整数分保存。
      </p>

      <p v-if="validationMessage" class="travel-drawer__error" role="alert" data-testid="travel-request-validation">
        {{ validationMessage }}
      </p>
      <p v-if="serverError" class="travel-drawer__error" role="alert" data-testid="travel-request-error">
        {{ serverError.message }}
        <template v-if="serverError.requestId"> 请求编号：<span class="mono">{{ serverError.requestId }}</span></template>
      </p>
    </BusinessForm>

    <template #footer>
      <el-button :disabled="submitting" @click="close">取消</el-button>
      <el-button
        type="primary"
        :loading="submitting"
        :disabled="submitting"
        data-testid="travel-request-submit"
        @click="submit"
      >
        {{ submitting ? '提交中…' : isChange ? '提交变更' : '提交申请' }}
      </el-button>
    </template>
  </FormDrawer>
</template>

<style scoped>
.travel-drawer {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: flex;
  justify-content: flex-end;
  background: rgb(15 23 42 / 38%);
}

.travel-drawer__panel {
  display: flex;
  flex-direction: column;
  width: min(540px, 100vw);
  height: 100%;
  overflow-y: auto;
  background: #fff;
  box-shadow: -8px 0 24px rgb(15 23 42 / 18%);
}

.travel-drawer__header {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 20px 22px 16px;
  border-bottom: 1px solid #e2e8f0;
}

.travel-drawer__eyebrow {
  margin: 0;
  color: #64748b;
  font-size: 11px;
  letter-spacing: 0.12em;
}

.travel-drawer__header h2 {
  margin: 4px 0 6px;
  font-size: 18px;
}

.travel-drawer__muted {
  margin: 0;
  color: #64748b;
  font-size: 11.5px;
  line-height: 1.6;
}

.travel-drawer__close,
.travel-drawer__secondary {
  align-self: flex-start;
  padding: 6px 10px;
  color: #475569;
  font-size: 12px;
  background: transparent;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  cursor: pointer;
}

.travel-drawer__form {
  display: grid;
  gap: 14px;
  padding: 18px 22px 24px;
}

.travel-drawer__reference {
  margin: 0;
  padding: 8px 10px;
  color: #1e3a8a;
  font-size: 11.5px;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  border-radius: 7px;
}

.travel-drawer__field,
.travel-drawer__field-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}

.travel-drawer__field-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.travel-drawer__field input,
.travel-drawer__field textarea {
  padding: 8px 10px;
  font: inherit;
  color: #0f172a;
  border: 1px solid #cbd5e1;
  border-radius: 7px;
}

.travel-drawer__disclosure {
  margin: 0;
  padding: 10px 12px;
  color: #92400e;
  font-size: 11px;
  line-height: 1.6;
  background: #fffbeb;
  border: 1px solid #fcd34d;
  border-radius: 8px;
}

.travel-drawer__error {
  margin: 0;
  padding: 10px 12px;
  color: #991b1b;
  font-size: 12px;
  line-height: 1.5;
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 8px;
}

.travel-drawer__footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.travel-drawer__primary {
  padding: 8px 18px;
  color: #fff;
  font-size: 12px;
  background: #1d4ed8;
  border: 0;
  border-radius: 7px;
  cursor: pointer;
}

.travel-drawer__primary:disabled,
.travel-drawer__secondary:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.mono {
  font-family: ui-monospace, monospace;
}
</style>
