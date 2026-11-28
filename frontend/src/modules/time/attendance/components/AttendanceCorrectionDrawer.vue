<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ApiError, errorCopy } from '@/api/errors'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import AttendanceDateTimePicker from './AttendanceDateTimePicker.vue'
import {
  newAttendanceIdempotencyKey,
  requestAttendanceCorrection,
  type AttendanceCorrectionType,
} from '../api'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    businessDate: string
    timezone: string
    employmentId?: number | null
  }>(),
  {
    employmentId: null,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  submitted: [requestNo: string]
}>()

const REASON_MIN_LENGTH = 5

const CORRECTION_TYPES: Array<{ value: AttendanceCorrectionType; label: string }> = [
  { value: 'MISSING_PUNCH', label: '补卡' },
  { value: 'WRONG_TIME', label: '漏卡' },
  { value: 'WRONG_STATUS', label: '异常修正' },
]

const form = reactive({
  date: props.businessDate,
  correctionType: 'MISSING_PUNCH' as AttendanceCorrectionType,
  reason: '',
  firstIn: '',
  lastOut: '',
})

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const submitting = ref(false)
const validationMessage = ref('')
const serverError = ref<{ message: string; requestId: string | null; fieldErrors: Record<string, string[]> } | null>(null)

watch(
  () => props.businessDate,
  (value) => {
    form.date = value
  },
)

watch(
  () => props.modelValue,
  (value) => {
    if (!value) return
    form.date = props.businessDate
    serverError.value = null
    validationMessage.value = ''
  },
)

const reasonError = computed(() => {
  if (serverError.value === null) return ''
  return (serverError.value.fieldErrors.reason ?? []).join('；')
})

function validate(): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) {
    validationMessage.value = '请选择有效的考勤日期。'
    return false
  }
  if (form.reason.trim().length < REASON_MIN_LENGTH) {
    validationMessage.value = `补卡原因至少需要 ${REASON_MIN_LENGTH} 个字符。`
    return false
  }
  validationMessage.value = ''
  return true
}

function captureServerError(reason: unknown): void {
  if (reason instanceof ApiError) {
    serverError.value = {
      message: errorCopy(reason),
      requestId: reason.requestId,
      fieldErrors: { ...reason.fieldErrors },
    }
    return
  }
  serverError.value = { message: errorCopy(reason), requestId: null, fieldErrors: {} }
}

async function submit(): Promise<void> {
  serverError.value = null
  if (!validate()) return

  submitting.value = true
  try {
    const result = await requestAttendanceCorrection(
      {
        date: form.date,
        correctionType: form.correctionType,
        reason: form.reason.trim(),
        firstIn: form.firstIn === '' ? undefined : form.firstIn,
        lastOut: form.lastOut === '' ? undefined : form.lastOut,
        employmentId: props.employmentId,
      },
      newAttendanceIdempotencyKey('attendance-correction'),
    )
    emit('submitted', result.requestNo)
    emit('update:modelValue', false)
    form.reason = ''
  } catch (reason) {
    captureServerError(reason)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <FormDrawer
    v-model="open"
    title="发起补卡申请"
    size="sm"
    :confirm-loading="submitting"
    data-testid="attendance-correction-drawer"
  >
    <BusinessForm
      :model="form"
      :columns="2"
      class="attendance-correction__form"
      data-testid="correction-form"
      @submit="submit"
    >
      <p class="attendance-correction__intro muted">
        打卡原始记录不可修改；提交后生成审批案例，审批通过后由服务端重算。
      </p>

      <label class="attendance-correction__field">
        <span>考勤日</span>
        <AttendanceDateTimePicker v-model="form.date" type="date" data-testid="correction-date" />
      </label>

      <label class="attendance-correction__field">
        <span>更正类型</span>
        <el-select v-model="form.correctionType" data-testid="correction-type">
          <el-option v-for="item in CORRECTION_TYPES" :key="item.value" :label="item.label" :value="item.value" />
        </el-select>
      </label>

      <label class="attendance-correction__field">
        <span>上班时间</span>
        <AttendanceDateTimePicker v-model="form.firstIn" type="time" data-testid="correction-first-in" />
      </label>

      <label class="attendance-correction__field">
        <span>下班时间</span>
        <AttendanceDateTimePicker v-model="form.lastOut" type="time" data-testid="correction-last-out" />
      </label>

      <label class="attendance-correction__field attendance-correction__field--wide">
        <span>原因</span>
        <el-input
          v-model="form.reason"
          data-testid="correction-reason"
          type="textarea"
          :rows="3"
          maxlength="500"
          aria-describedby="attendance-correction-reason-help"
        />
        <small id="attendance-correction-reason-help" class="muted">必填，至少 5 个字符。</small>
      </label>

      <p v-if="validationMessage" class="attendance-correction__error" role="alert" data-testid="correction-validation">
        {{ validationMessage }}
      </p>

      <p v-if="serverError" class="attendance-correction__error" role="alert" data-testid="correction-error">
        {{ serverError.message }}
        <template v-if="reasonError">（原因：{{ reasonError }}）</template>
        <template v-if="serverError.requestId"> 请求编号：<span class="mono">{{ serverError.requestId }}</span></template>
      </p>

      <p class="attendance-correction__note">
        时间按公司业务时区 {{ props.timezone || '——' }} 解释；页面不会以浏览器本地时区换算业务日期。
      </p>
    </BusinessForm>

    <template #footer="{ cancel }">
      <el-button :disabled="submitting" @click="cancel">取消</el-button>
      <el-button
        type="primary"
        :loading="submitting"
        :disabled="submitting"
        data-testid="correction-submit"
        @click="submit"
      >
        {{ submitting ? '提交中…' : '提交' }}
      </el-button>
    </template>
  </FormDrawer>
</template>

<style scoped>
.attendance-correction__form {
  padding-top: var(--v25-space-2);
}

.attendance-correction__intro,
.attendance-correction__error,
.attendance-correction__note {
  grid-column: 1 / -1;
}

.attendance-correction__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}

.attendance-correction__field--wide {
  grid-column: 1 / -1;
}

.attendance-correction__field small {
  font-size: 10.5px;
}

.attendance-correction__error {
  padding: 8px 10px;
  color: #9f1c12;
  font-size: 11.5px;
  background: #feecea;
  border: 1px solid #f5c2bd;
  border-radius: 6px;
}

.attendance-correction__note {
  color: var(--color-ink-muted);
  font-size: 11px;
}
</style>
