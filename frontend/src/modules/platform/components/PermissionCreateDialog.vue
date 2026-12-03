<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'

export type CompiledPermissionOption = {
  code: string
  label: string
  module_code: string
}

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    resources: CompiledPermissionOption[]
    catalogVersion: number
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
  code: '',
  name: '',
  module: '',
  reason: '',
})

const selectedResource = computed(
  () => props.resources.find((resource) => resource.code === form.code) ?? null,
)
const dirty = computed(
  () => form.code !== ''
    || form.name !== ''
    || form.module !== ''
    || form.reason !== '',
)

function reset(): void {
  form.code = ''
  form.name = ''
  form.module = ''
  form.reason = ''
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) reset()
  },
  { immediate: true },
)

watch(
  () => selectedResource.value,
  (resource) => {
    if (resource === null) return
    if (form.name.trim() === '') form.name = resource.label
    if (form.module.trim() === '') form.module = resource.module_code
  },
)

function close(): void {
  if (props.saving) return
  emit('update:modelValue', false)
}

function submit(): void {
  if (props.saving || form.code === '' || form.name.trim() === '' || form.module.trim() === '' || form.reason.trim() === '') {
    return
  }
  emit('save', {
    code: form.code,
    name_zh: form.name.trim(),
    module_code: form.module.trim(),
    state: 'DRAFT',
    catalog_version: props.catalogVersion,
    reason: form.reason.trim(),
  })
}
</script>

<template>
  <FormDialog
    :model-value="props.modelValue"
    title="新增权限资源"
    size="lg"
    :dirty="dirty"
    :confirm-loading="props.saving"
    :field-errors="props.fieldErrors"
    data-testid="permission-create-dialog"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <BusinessForm :model="form" :columns="1" :disabled="props.saving">
      <BusinessField label="已编译能力编码" prop="code">
        <el-select
          v-model="form.code"
          filterable
          clearable
          placeholder="从编译页面合同或注册资源中选择"
          data-testid="permission-create-code"
          style="width: 100%"
        >
          <el-option
            v-for="resource in props.resources"
            :key="resource.code"
            :label="`${resource.code} · ${resource.label}`"
            :value="resource.code"
          />
        </el-select>
        <p class="muted small">
          只能选择编译页面合同或注册资源中的现有能力编码；真实 API、数据范围和字段上限仍由代码维护。
        </p>
      </BusinessField>

      <BusinessField label="中文名称" prop="name">
        <el-input
          v-model="form.name"
          maxlength="160"
          show-word-limit
          placeholder="权限中文名称"
          data-testid="permission-create-name"
        />
      </BusinessField>

      <BusinessField label="模块" prop="module">
        <el-input
          v-model="form.module"
          maxlength="64"
          placeholder="模块编码"
          data-testid="permission-create-module"
        />
      </BusinessField>

      <BusinessField label="申请原因" prop="reason">
        <el-input
          v-model="form.reason"
          type="textarea"
          :rows="3"
          maxlength="255"
          show-word-limit
          placeholder="说明为何从编译合同登记此权限草稿"
          data-testid="permission-create-reason"
        />
      </BusinessField>
    </BusinessForm>

    <template #footer>
      <el-button :disabled="props.saving" @click="close">取消</el-button>
      <el-button
        type="primary"
        :loading="props.saving"
        :disabled="props.saving || form.code === '' || form.name.trim() === '' || form.module.trim() === '' || form.reason.trim() === ''"
        data-testid="permission-create-save"
        @click="submit"
      >
        创建权限草稿
      </el-button>
    </template>
  </FormDialog>
</template>
