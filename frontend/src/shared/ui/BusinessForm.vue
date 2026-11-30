<script setup lang="ts">
import { computed, ref } from 'vue'
import type { FormInstance, FormItemRule } from 'element-plus'

export type BusinessFormFieldError = Record<string, string> | null | undefined

const props = withDefaults(
  defineProps<{
    model: Record<string, unknown>
    rules?: Record<string, FormItemRule[]>
    labelPosition?: 'top' | 'left'
    labelWidth?: string
    columns?: 1 | 2
    disabled?: boolean
    loading?: boolean
    submitError?: string | null
    fieldErrors?: BusinessFormFieldError
  }>(),
  {
    rules: () => ({}),
    labelPosition: 'left',
    labelWidth: '112px',
    columns: 1,
    disabled: false,
    loading: false,
    submitError: null,
    fieldErrors: null,
  },
)

const emit = defineEmits<{
  submit: []
  'field-error-focus': [field: string]
}>()

const formRef = ref<FormInstance | null>(null)
const errorEntries = computed(() => Object.entries(props.fieldErrors ?? {}).filter(([, message]) => message !== ''))

async function validate(): Promise<boolean> {
  if (formRef.value === null) return false
  try {
    await formRef.value.validate()
    return true
  } catch {
    return false
  }
}

function focusField(field: string): void {
  emit('field-error-focus', field)
}

defineExpose({ validate, formRef })
</script>

<template>
  <el-form
    ref="formRef"
    :model="props.model"
    :rules="props.rules"
    :label-position="props.labelPosition"
    :label-width="props.labelPosition === 'left' ? props.labelWidth : undefined"
    :disabled="props.disabled || props.loading"
    class="business-form"
    :class="`business-form--${props.columns}-column`"
    :style="{ '--business-form-columns': props.columns }"
    @submit.prevent="emit('submit')"
  >
    <div class="business-form__grid">
      <slot />
    </div>

    <div v-if="errorEntries.length > 0" class="business-form__errors" role="alert">
      <p class="business-form__error-title">请修正以下字段</p>
      <ul>
        <li v-for="[field, message] in errorEntries" :key="field">
          <button type="button" class="business-form__error-link" @click="focusField(field)">{{ message }}</button>
        </li>
      </ul>
    </div>

    <el-alert v-if="props.submitError" type="error" :closable="false" show-icon class="business-form__alert">
      <template #title>{{ props.submitError }}</template>
    </el-alert>

    <div v-if="$slots.actions" class="business-form__actions">
      <slot name="actions" />
    </div>
  </el-form>
</template>

<style scoped>
.business-form {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-4);
  /* Two-column forms must collapse on the form's own width. A 640px drawer in
     a 1920px viewport is still a single-column form. */
  container-type: inline-size;
}

.business-form__grid {
  display: grid;
  grid-template-columns: repeat(var(--business-form-columns, 1), minmax(0, 1fr));
  gap: var(--v25-space-4);
}

.business-form__errors {
  padding: var(--v25-space-3);
  color: var(--v25-danger);
  background: var(--v25-danger-soft);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.business-form__error-title {
  font-weight: 600;
}

.business-form__errors ul {
  margin: var(--v25-space-1) 0 0;
  padding-left: var(--v25-space-5);
}

.business-form__error-link {
  padding: 0;
  color: inherit;
  text-align: left;
  text-decoration: underline;
  background: transparent;
  border: 0;
  cursor: pointer;
}

.business-form__actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--v25-space-2);
}

@container (max-width: 759px) {
  .business-form__grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .business-form :deep(.business-field--span-2) {
    grid-column: span 1;
  }
}

@media (max-width: 879px) {
  .business-form__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
