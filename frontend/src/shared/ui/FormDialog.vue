<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ElDialog } from 'element-plus'

type OverlaySize = 'sm' | 'md' | 'lg'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    title: string
    confirmLoading?: boolean
    size?: OverlaySize
    dirty?: boolean
    submitError?: string | null
    fieldErrors?: Record<string, string> | null
    confirmText?: string
    cancelText?: string
    closeOnClickModal?: boolean
  }>(),
  {
    confirmLoading: false,
    size: 'md',
    dirty: false,
    submitError: null,
    fieldErrors: null,
    confirmText: '保存',
    cancelText: '取消',
    closeOnClickModal: true,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  confirm: []
  'close-request': []
  'field-error-focus': [field: string]
}>()

const dirtyConfirmOpen = ref(false)
const bodyRef = ref<HTMLElement | null>(null)
const returnFocus = ref<HTMLElement | null>(null)
const dialogWidth = computed(() => {
  if (props.size === 'sm') return 'min(480px, calc(100vw - 32px))'
  if (props.size === 'lg') return 'min(800px, calc(100vw - 32px))'
  return 'min(640px, calc(100vw - 32px))'
})
const errorEntries = computed(() => Object.entries(props.fieldErrors ?? {}).filter(([, message]) => message !== ''))

// The parent owns visibility. Accept through the model so every user action takes the same path.
function requestClose(done?: () => void): void {
  if (!props.modelValue || props.confirmLoading || dirtyConfirmOpen.value) return
  if (props.dirty) {
    dirtyConfirmOpen.value = true
    emit('close-request')
    return
  }
  emit('update:modelValue', false)
  done?.()
}

function discardAndClose(): void {
  if (!props.modelValue || props.confirmLoading || !dirtyConfirmOpen.value) return
  keepEditing()
  emit('update:modelValue', false)
}

function keepEditing(done?: () => void): void {
  dirtyConfirmOpen.value = false
  if (typeof done === 'function') done()
}

function focusBody(): void {
  void nextTick(() => bodyRef.value?.querySelector<HTMLElement>('input, textarea, select, button, [tabindex]')?.focus())
}

watch(
  () => props.modelValue,
  (open) => {
    if (!open) {
      keepEditing()
      return
    }
    const active = document.activeElement
    returnFocus.value = active instanceof HTMLElement && active !== document.body ? active : null
  },
  { immediate: true },
)

function restoreFocus(): void {
  if (props.modelValue) return
  const target = returnFocus.value
  returnFocus.value = null
  if (target?.isConnected) target.focus({ preventScroll: true })
}

onBeforeUnmount(() => {
  returnFocus.value = null
})
</script>

<template>
  <ElDialog
    v-bind="$attrs"
    :model-value="props.modelValue"
    :title="props.title"
    :width="dialogWidth"
    :close-on-click-modal="props.closeOnClickModal && !props.confirmLoading"
    :close-on-press-escape="!props.confirmLoading"
    :show-close="!props.confirmLoading"
    :before-close="requestClose"
    class="form-dialog"
    @open="focusBody"
    @closed="restoreFocus"
  >
    <div ref="bodyRef" class="form-dialog__body">
      <slot />

      <div v-if="errorEntries.length > 0" class="form-dialog__errors" role="alert" aria-live="assertive">
        <p class="form-dialog__error-title">请修正以下字段</p>
        <ul>
          <li v-for="[field, message] in errorEntries" :key="field">
            <button type="button" class="form-dialog__error-link" @click="emit('field-error-focus', field)">
              {{ message }}
            </button>
          </li>
        </ul>
      </div>

      <el-alert v-if="props.submitError" type="error" :closable="false" show-icon class="form-dialog__alert">
        <template #title>{{ props.submitError }}</template>
      </el-alert>
    </div>

    <template #footer>
      <div class="form-dialog__footer">
        <slot name="footer" :confirm="() => emit('confirm')" :cancel="() => requestClose()" :loading="props.confirmLoading">
          <el-button :disabled="props.confirmLoading" @click="requestClose()">{{ props.cancelText }}</el-button>
          <el-button type="primary" :loading="props.confirmLoading" :disabled="props.confirmLoading" @click="emit('confirm')">
            {{ props.confirmText }}
          </el-button>
        </slot>
      </div>
    </template>
  </ElDialog>

  <el-dialog
    :model-value="dirtyConfirmOpen"
    :before-close="keepEditing"
    title="放弃未保存的修改？"
    width="min(420px, calc(100vw - 32px))"
    :close-on-click-modal="false"
    append-to-body
  >
    <p>当前表单有未保存内容。关闭后这些内容会丢失。</p>
    <template #footer>
      <el-button @click="keepEditing">继续编辑</el-button>
      <el-button type="danger" :disabled="props.confirmLoading" @click="discardAndClose">放弃并关闭</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.form-dialog__body {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-4);
  max-height: min(60vh, 560px);
  padding: var(--v25-space-6);
  overflow-y: auto;
}

.form-dialog__errors {
  padding: var(--v25-space-3);
  color: var(--v25-danger);
  background: var(--v25-danger-soft);
  border-radius: var(--v25-radius-card);
}

.form-dialog__error-title {
  font-weight: 600;
}

.form-dialog__errors ul {
  margin: var(--v25-space-1) 0 0;
  padding-left: var(--v25-space-5);
}

.form-dialog__error-link {
  padding: 0;
  color: inherit;
  text-align: left;
  text-decoration: underline;
  background: transparent;
  border: 0;
  cursor: pointer;
}

.form-dialog__alert {
  margin: 0;
}

.form-dialog__footer {
  display: flex;
  justify-content: flex-end;
  gap: var(--v25-space-2);
  min-width: 0;
  padding: var(--v25-space-4) var(--v25-space-6);
  border-top: 1px solid var(--v25-border);
}

.form-dialog__footer :deep(> .el-button + .el-button) {
  margin-left: 0;
}
</style>

<style>
.form-dialog.el-dialog {
  border-radius: var(--v25-radius-overlay);
  box-shadow: var(--v25-shadow-overlay);
}

.form-dialog .el-dialog__header {
  margin: 0;
  padding: var(--v25-space-5) var(--v25-space-6);
  border-bottom: 1px solid var(--v25-border);
}

.form-dialog .el-dialog__body {
  padding: 0;
}

.form-dialog .el-dialog__footer {
  padding: 0;
}

@media (max-width: 640px) {
  .form-dialog__body {
    padding: var(--v25-space-4);
  }

  .form-dialog__footer {
    padding-inline: var(--v25-space-4);
  }
}
</style>
