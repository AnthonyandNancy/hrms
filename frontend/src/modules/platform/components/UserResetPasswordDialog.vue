<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { ApiError, errorCopy } from '@/api/errors'
import { resourcePost } from '@/api/resourceClient'
import FormDialog from '@/shared/ui/FormDialog.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'

type ResetUser = { id: number; username: string; display_name?: string }
const props = defineProps<{ modelValue: boolean; user: ResetUser | null }>()
const emit = defineEmits<{ 'update:modelValue': [open: boolean]; reset: [] }>()
const saving = ref(false)
const error = ref('')
const form = reactive({ new_password: '', confirm_password: '', reason: '' })

function reset(): void {
  form.new_password = ''
  form.confirm_password = ''
  form.reason = ''
  error.value = ''
  saving.value = false
}

function close(): void {
  if (!saving.value) emit('update:modelValue', false)
}

async function submit(): Promise<void> {
  const user = props.user
  if (user === null || saving.value) return
  error.value = ''
  if (form.new_password.length < 12) {
    error.value = '新密码至少需要 12 位。'
    return
  }
  if (form.new_password !== form.confirm_password) {
    error.value = '两次输入的新密码不一致。'
    return
  }
  if (form.reason.trim().length < 3) {
    error.value = '请填写至少 3 个字符的重置原因。'
    return
  }
  saving.value = true
  try {
    await resourcePost(`/v1/users/${user.id}/reset-password`, {
      new_password: form.new_password,
      reason: form.reason.trim(),
    }, { idempotencyKey: `user-reset-password-${user.id}-${Date.now()}` })
    form.new_password = ''
    form.confirm_password = ''
    emit('reset')
    emit('update:modelValue', false)
  } catch (cause) {
    error.value = cause instanceof ApiError && cause.code === 'CONFLICT'
      ? '用户状态已变化，请刷新后重试。'
      : errorCopy(cause)
  } finally {
    saving.value = false
  }
}

watch(() => props.modelValue, (open) => { if (open) reset() }, { immediate: true })
</script>

<template>
  <FormDialog :model-value="props.modelValue" title="重置用户密码" :confirm-loading="saving" :submit-error="error" confirm-text="确认重置" data-testid="user-reset-password-dialog" @update:model-value="close" @confirm="submit">
    <p class="muted">账号：{{ props.user?.display_name || props.user?.username }}。旧密码不会显示；保存后所有会话立即失效。</p>
    <BusinessForm :model="form" :columns="1" @submit="submit">
      <BusinessField label="新密码" prop="new_password"><el-input v-model="form.new_password" type="password" show-password autocomplete="new-password" maxlength="1024" data-testid="user-reset-password" /></BusinessField>
      <BusinessField label="确认新密码" prop="confirm_password"><el-input v-model="form.confirm_password" type="password" show-password autocomplete="new-password" maxlength="1024" data-testid="user-reset-password-confirm" /></BusinessField>
      <BusinessField label="重置原因" prop="reason"><el-input v-model="form.reason" maxlength="255" placeholder="至少 3 个字符" data-testid="user-reset-reason" /></BusinessField>
    </BusinessForm>
  </FormDialog>
</template>
