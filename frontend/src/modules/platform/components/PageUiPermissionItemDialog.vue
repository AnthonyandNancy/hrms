<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'

export type UiPermissionOperation = {
  operation_key: string
  label: string
  configured: boolean
  publication_state: 'ACTIVE' | 'RETIRED'
  role_usage_count: number
}

export type UiPermissionItem = {
  permission_key: string
  label: string
  kind: string
  responsibility: string
  sort_order: number
  configured: boolean
  origin?: 'COMPILED' | 'CUSTOM'
  operations: UiPermissionOperation[]
}

export type UiPermissionItemInput = {
  permission_key: string
  label: string | null
  responsibility: string | null
  sort_order: number
  operations: Array<{ operation_key: string; label: string | null }>
}

type Mode = 'view' | 'create' | 'edit' | 'delete'
type OperationDraft = { operation_key: string; label: string }

const props = withDefaults(defineProps<{
  modelValue: boolean
  mode: Mode
  item?: UiPermissionItem | null
  candidates?: UiPermissionItem[]
  saving?: boolean
  submitError?: string | null
  impact?: { affectedRoleCount: number; affectedRoles: string[]; impactHash: string } | null
}>(), {
  item: null,
  candidates: () => [],
  saving: false,
  submitError: null,
  impact: null,
})

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: [value: UiPermissionItemInput]
  delete: []
  preview: []
}>()

const form = reactive({
  permission_key: '',
  label: '',
  responsibility: '',
  sort_order: 0,
  operations: [] as OperationDraft[],
})

const formErrors = reactive<Record<string, string>>({})

function clearFormErrors(): void {
  for (const key of Object.keys(formErrors)) delete formErrors[key]
}

const readOnly = computed(() => props.mode === 'view' || props.mode === 'delete')
const title = computed(() => ({ view: '查看业务权限', create: '新增业务权限', edit: '编辑业务权限', delete: '删除业务权限' }[props.mode]))
const selectedCandidate = computed(() => props.candidates.find((candidate) => candidate.permission_key === form.permission_key) ?? null)
const currentItem = computed(() => props.item ?? selectedCandidate.value)

function reset(): void {
  clearFormErrors()
  const item = props.item
  form.permission_key = item?.permission_key ?? ''
  form.label = item?.label ?? ''
  form.responsibility = item?.responsibility ?? ''
  form.sort_order = item?.sort_order ?? (props.candidates.length > 0 ? Math.max(...props.candidates.map((candidate) => candidate.sort_order), 0) + 10 : 10)
  const configured = item?.operations.filter((operation) => operation.configured).map((operation) => ({ operation_key: operation.operation_key, label: operation.label })) ?? []
  form.operations = configured.length > 0 ? configured : [{ operation_key: '', label: '' }]
}

function addOperation(): void {
  delete formErrors.operations
  form.operations.push({ operation_key: '', label: '' })
}

function removeOperation(index: number): void {
  delete formErrors.operations
  form.operations.splice(index, 1)
}

function input(): UiPermissionItemInput {
  const item = currentItem.value
  return {
    permission_key: form.permission_key.trim(),
    label: form.label.trim() === '' || form.label === item?.label ? null : form.label.trim(),
    responsibility: form.responsibility.trim() === '' || form.responsibility === item?.responsibility ? null : form.responsibility.trim(),
    sort_order: Number(form.sort_order) || 0,
    operations: form.operations
      .map((operation) => ({
        operation_key: operation.operation_key.trim(),
        label: operation.label.trim() === '' ? null : operation.label.trim(),
      }))
      .filter((operation) => operation.operation_key !== ''),
  }
}

function validateCreate(): boolean {
  clearFormErrors()
  if (form.permission_key.trim() === '') {
    formErrors.permission_key = '请输入权限键。'
  }
  if (input().operations.length === 0) {
    formErrors.operations = '新增权限项至少需要一个操作键。'
  }
  return Object.keys(formErrors).length === 0
}

function confirm(): void {
  if (props.mode === 'delete') {
    emit('delete')
    return
  }
  if (props.mode === 'create' && !validateCreate()) {
    return
  }
  emit('save', input())
}

watch(() => [props.modelValue, props.mode, props.item?.permission_key] as const, ([open]) => {
  if (open) reset()
}, { immediate: true })
</script>

<template>
  <FormDialog
    :model-value="props.modelValue"
    :title="title"
    :size="props.mode === 'view' ? 'lg' : 'md'"
    :confirm-loading="props.saving"
    :submit-error="props.submitError"
    :confirm-text="props.mode === 'delete' ? '确认删除' : props.mode === 'view' ? '关闭' : '保存'"
    :cancel-text="props.mode === 'view' ? '关闭' : '取消'"
    :close-on-click-modal="!props.saving"
    :data-testid="`page-ui-permission-${props.mode}-dialog`"
    @update:model-value="emit('update:modelValue', $event)"
    @confirm="props.mode === 'view' ? emit('update:modelValue', false) : confirm()"
  >
    <template #footer="{ confirm: submit, cancel, loading }">
      <el-button :disabled="loading" @click="cancel">{{ props.mode === 'view' ? '关闭' : '取消' }}</el-button>
      <el-button type="primary" data-testid="page-ui-permission-save" :loading="loading" :disabled="loading" @click="submit">{{ props.mode === 'delete' ? '确认删除' : props.mode === 'view' ? '关闭' : '保存' }}</el-button>
    </template>
    <template v-if="props.mode === 'delete'">
      <p>确认删除“{{ props.item?.label }}”（{{ props.item?.permission_key }}）？删除后该项不会再出现在此页面的业务权限配置中。</p>
      <el-alert v-if="props.impact" type="warning" :closable="false" show-icon>
        <template #title>预计影响 {{ props.impact.affectedRoleCount }} 个角色</template>
        <p v-if="props.impact.affectedRoles.length > 0">角色：{{ props.impact.affectedRoles.join('、') }}</p>
        <p v-if="props.impact.impactHash" class="mono">impact_hash：{{ props.impact.impactHash }}</p>
      </el-alert>
    </template>
    <BusinessForm v-else :model="form" :disabled="readOnly || props.saving" data-testid="page-ui-permission-form">
      <BusinessField label="权限项" prop="permission_key" :error="formErrors.permission_key" help="权限键需在当前页面全局唯一；自定义项只控制前端显示，不产生后端能力。">
        <el-input v-model="form.permission_key" maxlength="120" :disabled="readOnly || props.saving || props.mode !== 'create'" placeholder="例如 people.employee.export" data-testid="page-ui-permission-key" />
      </BusinessField>
      <BusinessField label="中文名称" prop="label">
        <el-input v-model="form.label" :disabled="readOnly || props.saving" data-testid="page-ui-permission-label" />
      </BusinessField>
      <BusinessField label="业务说明" prop="responsibility" :span="2">
        <el-input v-model="form.responsibility" type="textarea" :rows="3" :disabled="readOnly || props.saving" data-testid="page-ui-permission-responsibility" />
      </BusinessField>
      <BusinessField label="排序" prop="sort_order">
        <el-input-number v-model="form.sort_order" :min="0" :disabled="readOnly || props.saving" data-testid="page-ui-permission-sort-order" />
      </BusinessField>
      <BusinessField label="操作" :span="2" :error="formErrors.operations" help="操作键与中文名称保存为精确 permission_key + operation_key 对；新增时至少填写一个操作键，编辑时键只读。">
        <div class="page-ui-permission-operations-editor" data-testid="page-ui-permission-operations">
          <div v-for="(operation, index) in form.operations" :key="index" class="page-ui-permission-operation">
            <el-input v-model="operation.operation_key" :disabled="readOnly || props.saving || props.mode === 'edit'" :data-testid="`page-ui-permission-operation-key-${index}`" placeholder="操作键，如 export" />
            <el-input v-model="operation.label" :disabled="readOnly || props.saving" :data-testid="`page-ui-permission-operation-label-${index}`" placeholder="操作中文名称" />
            <el-button v-if="!readOnly" text type="danger" :data-testid="`page-ui-permission-operation-remove-${index}`" @click="removeOperation(index)">删除</el-button>
          </div>
          <el-button v-if="!readOnly" plain size="small" data-testid="page-ui-permission-operation-add" @click="addOperation">添加操作</el-button>
        </div>
      </BusinessField>
      <div v-if="currentItem" class="muted small">
        <span>类型：{{ currentItem.kind }}</span>
        <span class="item-gap">来源：{{ currentItem.origin === 'CUSTOM' ? '自定义' : '已登记' }}</span>
        <p v-if="currentItem.origin === 'CUSTOM'" class="inline-warning">自定义权限项需前端代码消费后才会控制具体控件。</p>
      </div>
    </BusinessForm>
  </FormDialog>
</template>

<style scoped>
.item-gap { margin-left: var(--v25-space-4); }
.page-ui-permission-operations-editor { display: grid; gap: var(--v25-space-2); }
.page-ui-permission-operation { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; align-items: center; gap: var(--v25-space-3); }
</style>
