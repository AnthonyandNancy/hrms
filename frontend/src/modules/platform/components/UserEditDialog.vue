<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { ApiError, errorCopy } from '@/api/errors'
import { resourcePatch } from '@/api/resourceClient'
import FormDialog from '@/shared/ui/FormDialog.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'

type EditableUser = { id: number; username: string; display_name?: string; email?: string | null }

const props = defineProps<{ modelValue: boolean; user: EditableUser | null }>()
const emit = defineEmits<{ 'update:modelValue': [open: boolean]; updated: [] }>()
const saving = ref(false)
const error = ref('')
const form = reactive({ display_name: '', email: '', reason: '' })

function reset(): void {
  form.display_name = props.user?.display_name ?? ''
  form.email = props.user?.email ?? ''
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
  if (form.display_name.trim() === '') {
    error.value = '显示名称不能为空。'
    return
  }
  if (form.reason.trim().length < 3) {
    error.value = '请填写至少 3 个字符的修改原因。'
    return
  }
  saving.value = true
  try {
    await resourcePatch(`/v1/users/${user.id}`, {
      display_name: form.display_name.trim(),
      email: form.email.trim() === '' ? null : form.email.trim(),
      reason: form.reason.trim(),
    }, { idempotencyKey: `user-edit-${user.id}-${Date.now()}` })
    emit('updated')
    emit('update:modelValue', false)
  } catch (cause) {
    error.value = cause instanceof ApiError && cause.serverReason === 'DEDICATED_USER_STATUS_ENDPOINT'
      ? '用户状态必须通过停用或启用操作修改。'
      : errorCopy(cause)
  } finally {
    saving.value = false
  }
}

watch(() => props.modelValue, (open) => { if (open) reset() }, { immediate: true })
</script>

<template>
  <FormDialog :model-value="props.modelValue" title="编辑用户" :confirm-loading="saving" :submit-error="error" confirm-text="保存" data-testid="user-edit-dialog" @update:model-value="close" @confirm="submit">
    <BusinessForm :model="form" :columns="1" @submit="submit">
      <BusinessField label="用户名" prop="username"><el-input :model-value="props.user?.username ?? ''" disabled data-testid="user-edit-username" /></BusinessField>
      <BusinessField label="显示名称" prop="display_name"><el-input v-model="form.display_name" maxlength="120" data-testid="user-edit-display-name" /></BusinessField>
      <BusinessField label="邮箱" prop="email"><el-input v-model="form.email" type="email" maxlength="255" data-testid="user-edit-email" /></BusinessField>
      <BusinessField label="修改原因" prop="reason"><el-input v-model="form.reason" maxlength="255" placeholder="至少 3 个字符" data-testid="user-edit-reason" /></BusinessField>
    </BusinessForm>
  </FormDialog>
</template>
