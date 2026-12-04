<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ElDrawer } from 'element-plus'

type OverlaySize = 'sm' | 'md' | 'lg' | 'xl'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    title: string
    confirmLoading?: boolean
    confirmDisabled?: boolean
    size?: OverlaySize
    dirty?: boolean
    submitError?: string | null
    fieldErrors?: Record<string, string> | null
    confirmText?: string
    cancelText?: string
  }>(),
  {
    confirmLoading: false,
    confirmDisabled: false,
    size: 'md',
    dirty: false,
    submitError: null,
    fieldErrors: null,
    confirmText: '保存',
    cancelText: '取消',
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

const drawerSize = computed(() => {
  if (props.size === 'sm') return '480px'
  if (props.size === 'lg') return '800px'
  if (props.size === 'xl') return 'min(1100px, calc(100vw - 32px))'
  return '640px'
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
  void nextTick(() => {
    const focusable = bodyRef.value?.querySelector<HTMLElement>(
      'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )
    focusable?.focus({ preventScroll: true })
  })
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

function focusField(field: string): void {
  emit('field-error-focus', field)
}
</script>

<template>
  <ElDrawer
    v-bind="$attrs"
    :model-value="props.modelValue"
    :title="props.title"
    :size="drawerSize"
    :close-on-click-modal="!props.confirmLoading"
    :close-on-press-escape="!props.confirmLoading"
    :show-close="!props.confirmLoading"
    :before-close="requestClose"
    class="form-drawer"
    @open="focusBody"
    @closed="restoreFocus"
  >
    <div ref="bodyRef" class="form-drawer__body">
      <slot />

      <div v-if="errorEntries.length > 0" class="form-drawer__errors" role="alert" aria-live="assertive">
        <p class="form-drawer__error-title">请修正以下字段</p>
        <ul>
          <li v-for="[field, message] in errorEntries" :key="field">
            <button type="button" class="form-drawer__error-link" @click="focusField(field)">
              {{ message }}
            </button>
          </li>
        </ul>
      </div>

      <el-alert v-if="props.submitError" type="error" :closable="false" show-icon class="form-drawer__alert">
        <template #title>{{ props.submitError }}</template>
      </el-alert>
    </div>

    <template #footer>
      <div class="form-drawer__footer">
        <slot name="footer" :confirm="() => emit('confirm')" :cancel="() => requestClose()" :loading="props.confirmLoading">
          <el-button :disabled="props.confirmLoading" @click="requestClose()">{{ props.cancelText }}</el-button>
          <el-button type="primary" :loading="props.confirmLoading" :disabled="props.confirmLoading || props.confirmDisabled" @click="emit('confirm')">
            {{ props.confirmText }}
          </el-button>
        </slot>
      </div>
    </template>
  </ElDrawer>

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
.form-drawer__body {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-4);
  min-height: 0;
  padding: var(--v25-space-6);
  overflow-y: auto;
}

.form-drawer__errors {
  padding: var(--v25-space-3);
  color: var(--v25-danger);
  background: var(--v25-danger-soft);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.form-drawer__error-title {
  font-weight: 600;
}

.form-drawer__errors ul {
  margin: var(--v25-space-1) 0 0;
  padding-left: var(--v25-space-5);
}

.form-drawer__error-link {
  padding: 0;
  color: inherit;
  text-align: left;
  text-decoration: underline;
  background: transparent;
  border: 0;
  cursor: pointer;
}

.form-drawer__alert {
  margin: 0;
}

.form-drawer__footer {
  display: flex;
  justify-content: flex-end;
  gap: var(--v25-space-2);
  min-width: 0;
  padding: var(--v25-space-4) var(--v25-space-6);
  border-top: 1px solid var(--v25-border);
}

.form-drawer__footer :deep(> .el-button + .el-button) {
  margin-left: 0;
}

@media (max-width: 640px) {
  .form-drawer__body {
    padding: var(--v25-space-4);
  }

  .form-drawer__footer {
    padding-inline: var(--v25-space-4);
  }
}
</style>

<style>
.form-drawer .el-drawer__header {
  margin: 0;
  padding: var(--v25-space-5) var(--v25-space-6);
  border-bottom: 1px solid var(--v25-border);
}

.form-drawer .el-drawer__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  padding: 0;
  overflow: hidden;
}

.form-drawer .el-drawer__footer {
  padding: 0;
  border-top: 0;
}

@media (max-width: 640px) {
  .form-drawer .el-drawer__header {
    padding-inline: var(--v25-space-4);
  }
}
</style>
