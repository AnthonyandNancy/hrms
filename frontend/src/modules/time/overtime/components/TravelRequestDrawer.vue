<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ApiError, errorCopy } from '@/api/errors'
import { requestIdFromError } from '@/utils/renderErrors'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import {
  formatMinorUnits,
  parseMinorUnitsInput,
  stableSubmissionKey,
  submitTravelRequest,
  type StableSubmissionKey,
  type TravelRequest,
} from '../api'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    currency?: string
  }>(),
  {
    currency: '',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  submitted: [request: TravelRequest]
}>()

const form = reactive({
  fromDate: '',
  toDate: '',
  destination: '',
  purpose: '',
  estimatedCost: '',
})

const submitting = ref(false)
const validationMessage = ref('')
const serverError = ref<{ message: string; requestId: string | null } | null>(null)
const submissionKey = ref<StableSubmissionKey | null>(null)

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    validationMessage.value = ''
    serverError.value = null
    submissionKey.value = null
  },
)

const estimatedCostCents = computed<number | null>(() => {
  if (form.estimatedCost.trim() === '') return null
  return parseMinorUnitsInput(form.estimatedCost)
})

const estimatedCostLabel = computed(() =>
  estimatedCostCents.value === null
    ? '—'
    : formatMinorUnits(estimatedCostCents.value, props.currency),
)

function validate(): boolean {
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
  if (form.estimatedCost.trim() !== '' && estimatedCostCents.value === null) {
    validationMessage.value = '预估费用必须是整数最小货币单位（分），不支持小数。'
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
  serverError.value = { message: errorCopy(reason), requestId: requestIdFromError(reason) }
}

async function submit(): Promise<void> {
  serverError.value = null
  if (!validate()) return

  // The server contract currently accepts only destination, dates and purpose.
  // The estimate is intentionally held in this UI and disclosed as unpersisted.
  const payload = {
    from_date: form.fromDate,
    to_date: form.toDate,
    destination: form.destination.trim(),
    purpose: form.purpose.trim(),
  }
  submissionKey.value = stableSubmissionKey(submissionKey.value, 'travel-request', payload)

  submitting.value = true
  try {
    const created = await submitTravelRequest(
      {
        fromDate: form.fromDate,
        toDate: form.toDate,
        destination: payload.destination,
        purpose: payload.purpose,
      },
      submissionKey.value.key,
    )
    emit('submitted', created)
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
    title="申请出差"
    size="md"
    :confirm-loading="submitting"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <BusinessForm
      :model="form"
      :columns="2"
      data-testid="travel-request-form"
      @submit="submit"
    >
      <p class="travel-drawer__muted">
        提交后生成审批案例；审批通过后方可登记费用。
      </p>

      <div class="travel-drawer__field-row">
        <label class="travel-drawer__field">
          <span>出发日期</span>
          <BusinessDatePicker v-model="form.fromDate" data-testid="travel-from-date" />
        </label>
        <label class="travel-drawer__field">
          <span>返回日期</span>
          <BusinessDatePicker v-model="form.toDate" data-testid="travel-to-date" />
        </label>
      </div>

      <label class="travel-drawer__field travel-drawer__field--wide">
        <span>目的地</span>
        <el-input v-model="form.destination" data-testid="travel-destination" maxlength="160" />
      </label>

      <label class="travel-drawer__field travel-drawer__field--wide">
        <span>出差事由</span>
        <el-input
          v-model="form.purpose"
          data-testid="travel-purpose"
          type="textarea"
          :rows="3"
          maxlength="500"
          placeholder="请说明出差事项"
        />
      </label>

      <label class="travel-drawer__field travel-drawer__field--wide">
        <span>预估费用（整数最小货币单位）</span>
        <el-input
          v-model="form.estimatedCost"
          data-testid="travel-estimated-cost-cents"
          inputmode="numeric"
          placeholder="例如 88000"
        />
        <small class="travel-drawer__muted">
          预估：{{ estimatedCostLabel }}
          <template v-if="props.currency === ''">（币种尚未由公司档案或费用接口返回，暂不展示货币符号）</template>
        </small>
      </label>

      <p class="travel-drawer__disclosure travel-drawer__field--wide" data-testid="travel-estimated-disclosure">
        申请接口当前仅持久化目的地、日期与事由；预估费用不会随申请提交，需在审批通过后按实际费用登记。
      </p>

      <p v-if="validationMessage" class="travel-drawer__error travel-drawer__field--wide" role="alert" data-testid="travel-request-validation">
        {{ validationMessage }}
      </p>

      <p v-if="serverError" class="travel-drawer__error travel-drawer__field--wide" role="alert" data-testid="travel-request-error">
        {{ serverError.message }}
        <template v-if="serverError.requestId"> 请求编号：<span class="mono">{{ serverError.requestId }}</span></template>
      </p>
    </BusinessForm>

    <template #footer="{ cancel }">
      <div class="travel-drawer__footer">
        <el-button :disabled="submitting" @click="cancel">取消</el-button>
        <el-button
          type="primary"
          :loading="submitting"
          :disabled="submitting"
          data-testid="travel-request-submit"
          @click="submit"
        >
          {{ submitting ? '提交中…' : '提交' }}
        </el-button>
      </div>
    </template>
  </FormDrawer>
</template>

<style scoped>
.travel-drawer__muted {
  grid-column: 1 / -1;
  margin: 0;
  color: #64748b;
  font-size: 11.5px;
  line-height: 1.6;
}

.travel-drawer__field,
.travel-drawer__field-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}

.travel-drawer__field--wide {
  grid-column: 1 / -1;
}

.travel-drawer__field-row {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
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

.mono {
  font-family: ui-monospace, monospace;
}
</style>
