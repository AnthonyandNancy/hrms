<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import { newPayrollIdempotencyKey, payrollActionLabel, type PayrollAction, type PayrollRunStatus } from '../api'

type ActionRule = {
  action: PayrollAction
  allowed: (status: PayrollRunStatus) => boolean
  reason: (status: PayrollRunStatus) => string
  tone: 'primary' | 'default' | 'danger'
  confirmTitle: string
  confirmBody: (period: string) => string
}

const RULES: ActionRule[] = [
  {
    action: 'lock-inputs',
    allowed: (status) => status === 'DRAFT',
    reason: (status) => (status === 'DRAFT' ? '' : '仅草稿批次可以锁定输入。'),
    tone: 'primary',
    confirmTitle: '锁定计薪输入',
    confirmBody: (period) => `锁定 ${period} 之后输入快照不可再修改，试算将使用锁定的数据。确认继续？`,
  },
  {
    action: 'calculate',
    allowed: (status) => status === 'INPUT_LOCKED' || status === 'CALCULATED',
    reason: () => '仅输入已锁定的批次可以试算；有阻断的批次需先重开修正输入。',
    tone: 'primary',
    confirmTitle: '试算工资',
    confirmBody: (period) => `将为 ${period} 的全部在册员工试算工资，金额写入整数分。确认试算？`,
  },
  {
    action: 'review',
    allowed: (status) => status === 'CALCULATED',
    reason: () => '仅已试算的批次可以提交复核。',
    tone: 'default',
    confirmTitle: '提交复核',
    confirmBody: (period) => `提交 ${period} 批次复核后，复核结果将作为批准依据。确认提交？`,
  },
  {
    action: 'approve',
    allowed: (status) => status === 'REVIEWED',
    reason: () => '仅已复核的批次可以批准。',
    tone: 'primary',
    confirmTitle: '批准工资批次',
    confirmBody: (period) => `批准 ${period} 后不可回退到草稿；后续修正必须新建更正批次。确认批准？`,
  },
  {
    action: 'publish',
    allowed: (status) => status === 'APPROVED',
    reason: () => '仅已批准的批次可以发布。',
    tone: 'primary',
    confirmTitle: '发布工资批次',
    confirmBody: (period) => `发布 ${period} 后工资条对员工可见，批次转为只读。确认发布？`,
  },
  {
    action: 'mark-paid',
    allowed: (status) => status === 'PUBLISHED',
    reason: () => '仅已发布的批次可以标记发放。',
    tone: 'default',
    confirmTitle: '标记已发放',
    confirmBody: (period) => `确认 ${period} 的银行付款已完成？此操作仅登记发放结果，不会发起真实付款。`,
  },
  {
    action: 'close',
    allowed: (status) => status === 'PAID',
    reason: () => '仅已发放的批次可以关闭。',
    tone: 'default',
    confirmTitle: '关闭工资批次',
    confirmBody: (period) => `关闭 ${period} 后该批次归档为只读。确认关闭？`,
  },
]

const props = defineProps<{
  status: PayrollRunStatus
  period: string
  allowedActions?: string[]
  submitting?: PayrollAction | null
  readOnly?: boolean
  submitError?: string
  requestId?: string | null
  fieldErrors?: Record<string, string>
  actionCompletion?: { action: PayrollAction; success: boolean; sequence: number } | null
}>()

const OBJECT_ACTION_KEYS: Record<PayrollAction, string> = {
  'lock-inputs': 'payroll.run.detail.lock-inputs',
  calculate: 'payroll.run.detail.calculate',
  review: 'payroll.run.detail.review',
  approve: 'payroll.run.detail.approve',
  publish: 'payroll.run.detail.publish',
  'mark-paid': 'payroll.run.detail.mark-paid',
  close: 'payroll.run.detail.close',
  cancel: 'payroll.run.detail.cancel',
  reopen: 'payroll.run.detail.reopen',
}

const emit = defineEmits<{
  action: [action: PayrollAction, payload: Record<string, unknown>, idempotencyKey: string | null]
  'update:fieldErrors': [errors: Record<string, string>]
}>()

type ActionView = {
  action: PayrollAction
  label: string
  disabled: boolean
  reason: string
  tone: ActionRule['tone']
  confirmTitle: string
  confirmBody: string
}

const actionViews = computed<ActionView[]>(() => {
  const serverActions = props.allowedActions
  const visibleRules = serverActions === undefined
    ? RULES
    : RULES.filter((rule) => serverActions.includes(OBJECT_ACTION_KEYS[rule.action]))
  return visibleRules.map((rule) => {
    const permitted = serverActions?.includes(OBJECT_ACTION_KEYS[rule.action]) ?? false
    const disabled = !permitted || props.submitting != null
    const reason = permitted ? '' : '当前状态或授权不允许此操作。'
    return {
      action: rule.action,
      label: payrollActionLabel(rule.action),
      disabled,
      reason,
      tone: rule.tone,
      confirmTitle: rule.confirmTitle,
      confirmBody: rule.confirmBody(props.period),
    }
  })
})

const confirmOpen = ref(false)
const pending = ref<ActionView | null>(null)
const evidence = ref({ reference: '', manual_confirmation_reason: '' })
let submissionKey: string | null = null
let submissionPayload: string | null = null
const localFieldErrors = ref<Record<string, string>>({})
const displayedFieldErrors = computed(() => ({ ...props.fieldErrors, ...localFieldErrors.value }))

function paymentPayload(): Record<string, string> {
  const reference = evidence.value.reference.trim()
  const manual = evidence.value.manual_confirmation_reason.trim()
  if (reference !== '') return { reference }
  if (manual !== '') return { manual_confirmation_reason: manual }
  return {}
}

function validateEvidence(): boolean {
  localFieldErrors.value = {}
  if (pending.value?.action !== 'mark-paid') return true
  const reference = evidence.value.reference.trim()
  const manual = evidence.value.manual_confirmation_reason.trim()
  if (reference !== '' && reference.length <= 160) return true
  if (manual.length >= 10 && manual.length <= 1000) return true
  localFieldErrors.value = reference !== ''
    ? { reference: '凭证编号最多 160 个字符。' }
    : { manual_confirmation_reason: '请输入至少 10 个、最多 1000 个字符的手工确认原因。' }
  return false
}

function resetDraft(action: PayrollAction): void {
  evidence.value = { reference: '', manual_confirmation_reason: '' }
  localFieldErrors.value = {}
  emit('update:fieldErrors', {})
  submissionKey = newPayrollIdempotencyKey(action)
  submissionPayload = null
}

function requestIdempotencyKey(payload: Record<string, unknown>): string {
  const fingerprint = JSON.stringify({ action: pending.value?.action, payload })
  if (submissionKey === null || (submissionPayload !== null && submissionPayload !== fingerprint)) {
    submissionKey = newPayrollIdempotencyKey(pending.value?.action ?? 'action')
  }
  submissionPayload = fingerprint
  return submissionKey
}

function onActionResult(result: { action: PayrollAction; success: boolean; sequence: number } | null): void {
  if (result?.success === true && pending.value?.action === result.action) {
    confirmOpen.value = false
    pending.value = null
    submissionKey = null
    submissionPayload = null
  }
}

watch(() => props.actionCompletion, (result) => {
  onActionResult(result ?? null)
})

watch(() => [evidence.value.reference, evidence.value.manual_confirmation_reason], () => {
  localFieldErrors.value = {}
  emit('update:fieldErrors', {})
})

function requestAction(view: ActionView): void {
  if (view.disabled) return
  pending.value = view
  resetDraft(view.action)
  confirmOpen.value = true
}

function confirm(): void {
  const target = pending.value
  if (target === null || props.submitting != null || !validateEvidence()) return
  const payload = target.action === 'mark-paid' ? paymentPayload() : {}
  emit('action', target.action, payload, requestIdempotencyKey(payload))
}


function cancelConfirm(): void {
  if (props.submitting != null) return
  confirmOpen.value = false
  pending.value = null
  submissionKey = null
  submissionPayload = null
}

function onConfirmOpenChange(open: boolean): void {
  confirmOpen.value = open
  if (!open) pending.value = null
}
</script>

<template>
  <section class="payroll-actions panel" data-testid="payroll-action-bar">
    <div class="panel__header">
      <div>
        <h2 class="panel__title">批次操作</h2>
        <p class="panel__subtitle">
          每个动作独立授权；按钮禁用时会说明原因，服务端仍会再次校验状态与职责分离。
        </p>
      </div>
    </div>

    <div class="payroll-actions__grid">
      <div v-for="view in actionViews" :key="view.action" class="payroll-actions__item">
        <el-button
          class="payroll-actions__button"
          :class="`payroll-actions__button--${view.tone}`"
          :type="view.tone === 'primary' ? 'primary' : view.tone === 'danger' ? 'danger' : 'default'"
          :disabled="view.disabled"
          :aria-describedby="view.reason !== '' ? `payroll-action-reason-${view.action}` : undefined"
          :data-testid="`payroll-action-${view.action}`"
          @click="requestAction(view)"
        >
          {{ view.label }}
        </el-button>
        <p
          v-if="view.reason !== ''"
          :id="`payroll-action-reason-${view.action}`"
          class="payroll-actions__reason"
          :data-testid="`payroll-action-reason-${view.action}`"
        >
          {{ view.reason }}
        </p>
      </div>
    </div>

    <FormDialog
      :model-value="confirmOpen"
      :title="pending?.confirmTitle ?? '确认操作'"
      size="sm"
      :confirm-loading="submitting != null"
      :field-errors="displayedFieldErrors"
      :submit-error="props.submitError ? `${props.submitError}${props.requestId ? `（请求编号：${props.requestId}）` : ''}` : ''"
      data-testid="payroll-action-confirm"
      @update:model-value="onConfirmOpenChange"
    >
      <p class="payroll-actions__confirm-body">{{ pending?.confirmBody }}</p>
      <p class="payroll-actions__confirm-period">批次期间：<strong>{{ period }}</strong></p>
      <BusinessForm
        v-if="pending?.action === 'mark-paid'"
        :model="evidence"
        :disabled="submitting != null"
        :field-errors="displayedFieldErrors"
        :submit-error="props.submitError ? `${props.submitError}${props.requestId ? `（请求编号：${props.requestId}）` : ''}` : ''"
        data-testid="payroll-payment-evidence"
      >
        <BusinessField label="付款凭证编号" prop="reference" :error="displayedFieldErrors.reference">
          <el-input v-model="evidence.reference" maxlength="160" aria-label="付款凭证编号" :disabled="submitting != null" />
        </BusinessField>
        <p class="payroll-actions__evidence-or">或者提供手工确认原因</p>
        <BusinessField label="手工确认原因" prop="manual_confirmation_reason" :error="displayedFieldErrors.manual_confirmation_reason">
          <el-input
            v-model="evidence.manual_confirmation_reason"
            type="textarea"
            maxlength="1000"
            aria-label="手工确认原因"
            :disabled="submitting != null"
          />
        </BusinessField>
      </BusinessForm>
      <template #footer>
        <el-button :disabled="submitting != null" data-testid="payroll-action-cancel" @click="cancelConfirm">
          取消
        </el-button>
        <el-button
          :type="pending?.tone === 'danger' ? 'danger' : 'primary'"
          :loading="submitting != null"
          data-testid="payroll-action-confirm-submit"
          :disabled="submitting != null"
          @click="confirm"
        >
          确认执行
        </el-button>
      </template>
    </FormDialog>
  </section>
</template>

<style scoped>
.payroll-actions__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(168px, 1fr));
  gap: 10px;
  padding: 0 16px 16px;
}

.payroll-actions__item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.payroll-actions__button {
  padding: 9px 12px;
  font-size: 12.5px;
  font-weight: 600;
  border-radius: 8px;
  border: 1px solid var(--color-line);
  background: #fff;
  cursor: pointer;
}

.payroll-actions__button--primary {
  color: #fff;
  background: #1d4ed8;
  border-color: #1d4ed8;
}

.payroll-actions__button--danger {
  color: #b91c1c;
  background: #fff;
  border-color: #fecaca;
}

.payroll-actions__button:disabled {
  color: #94a3b8;
  background: #f1f5f9;
  border-color: #e2e8f0;
  cursor: not-allowed;
}

.payroll-actions__reason {
  margin: 0;
  color: #64748b;
  font-size: 11px;
  line-height: 1.45;
}

.payroll-actions__evidence-or { margin: 0; color: var(--v25-text-muted); font-size: var(--v25-font-size-small); }

.payroll-actions__confirm-body {
  margin: 0 0 8px;
  font-size: 13px;
  line-height: 1.6;
}

.payroll-actions__confirm-period {
  margin: 0;
  color: #475569;
  font-size: 12px;
}
</style>
