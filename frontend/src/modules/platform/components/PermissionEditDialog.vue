<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import type { PlatformRow } from '../platformRead'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    permission: PlatformRow | null
    saving?: boolean
    fieldErrors?: Record<string, string> | null
  }>(),
  {
    saving: false,
    fieldErrors: null,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: [payload: Record<string, unknown>]
}>()

const form = reactive({
  name: '',
  module: '',
  description: '',
})

const identity = computed(() => ({
  code: String(props.permission?.code ?? ''),
  resource: String(props.permission?.resource ?? ''),
  actions: Array.isArray(props.permission?.actions) ? props.permission.actions.join('、') : '',
  anchors: Array.isArray(props.permission?.anchor_types) ? props.permission.anchor_types.join('、') : '',
  fieldProfile: String(props.permission?.field_profile_max ?? ''),
  risk: String(props.permission?.risk ?? ''),
  apis: Array.isArray(props.permission?.apis) ? props.permission.apis.join('、') : '',
}))
const dirty = computed(() => {
  const source = props.permission
  return form.name !== String(source?.name_zh ?? '')
    || form.module !== String(source?.module_code ?? '')
    || form.description !== String(source?.description_zh ?? '')
})

function reset(): void {
  form.name = String(props.permission?.name_zh ?? '')
  form.module = String(props.permission?.module_code ?? '')
  form.description = String(props.permission?.description_zh ?? '')
}

watch(
  () => [props.modelValue, props.permission?.code, props.permission?.version] as const,
  ([open]) => {
    if (open) reset()
  },
  { immediate: true },
)

function close(): void {
  if (props.saving) return
  emit('update:modelValue', false)
}

function submit(): void {
  if (props.saving) return
  emit('save', {
    expected_version: Number(props.permission?.version ?? 0),
    catalog_version: Number(props.permission?.catalog_version ?? 0),
    name_zh: form.name.trim(),
    module_code: form.module.trim() === '' ? null : form.module.trim(),
    description_zh: form.description.trim() === '' ? null : form.description.trim(),
    reason: '权限中文元数据更新',
  })
}
</script>

<template>
  <FormDialog
    :model-value="props.modelValue"
    title="编辑权限中文元数据"
    size="lg"
    :dirty="dirty"
    :confirm-loading="props.saving"
    :field-errors="props.fieldErrors"
    data-testid="permission-edit-dialog"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <BusinessForm :model="form" :columns="1" :disabled="props.saving">
      <BusinessField label="能力编码" prop="code">
        <p class="permission-edit__identity mono" data-testid="permission-edit-code-readonly">
          {{ identity.code }}
        </p>
      </BusinessField>

      <BusinessField label="中文名称" prop="name">
        <el-input
          v-model="form.name"
          maxlength="160"
          show-word-limit
          placeholder="中文名称"
          data-testid="permission-edit-name"
        />
      </BusinessField>

      <BusinessField label="模块" prop="module">
        <el-input
          v-model="form.module"
          maxlength="64"
          placeholder="模块编码（仅中文元数据）"
          data-testid="permission-edit-module"
        />
      </BusinessField>

      <BusinessField label="中文说明" prop="description">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="3"
          maxlength="2000"
          show-word-limit
          data-testid="permission-edit-description"
        />
      </BusinessField>

      <BusinessField label="只读身份" prop="identity">
        <dl class="permission-edit__identity">
          <div><dt>资源</dt><dd class="mono">{{ identity.resource }}</dd></div>
          <div><dt>动作</dt><dd class="mono">{{ identity.actions }}</dd></div>
          <div><dt>数据范围</dt><dd class="mono">{{ identity.anchors }}</dd></div>
          <div><dt>字段上限</dt><dd class="mono">{{ identity.fieldProfile }}</dd></div>
          <div><dt>风险</dt><dd class="mono">{{ identity.risk }}</dd></div>
          <div><dt>API</dt><dd class="mono">{{ identity.apis || '—' }}</dd></div>
        </dl>
        <p class="muted small">能力编码、API、数据范围和字段上限由代码注册表维护，不能在此修改。</p>
      </BusinessField>
    </BusinessForm>

    <template #footer>
      <el-button :disabled="props.saving" @click="close">取消</el-button>
      <el-button
        type="primary"
        :loading="props.saving"
        :disabled="props.saving || form.name.trim() === ''"
        data-testid="permission-edit-save"
        @click="submit"
      >
        保存
      </el-button>
    </template>
  </FormDialog>
</template>

<style scoped>
.permission-edit__identity {
  display: grid;
  gap: var(--v25-space-1);
  margin: 0;
  padding: var(--v25-space-3);
  overflow-wrap: anywhere;
  background: var(--v25-layout);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.permission-edit__identity div {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: var(--v25-space-2);
}

.permission-edit__identity dt {
  color: var(--v25-text-muted);
}

.permission-edit__identity dd {
  margin: 0;
}
</style>
