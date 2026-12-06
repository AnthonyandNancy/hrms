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
  operations: [] as string[],
  operationLabels: {} as Record<string, string>,
})

const readOnly = computed(() => props.mode === 'view' || props.mode === 'delete')
const title = computed(() => ({ view: '查看业务权限', create: '新增业务权限', edit: '编辑业务权限', delete: '删除业务权限' }[props.mode]))
const selectedCandidate = computed(() => props.candidates.find((candidate) => candidate.permission_key === form.permission_key) ?? null)
const currentItem = computed(() => props.item ?? selectedCandidate.value)
const operationOptions = computed(() => currentItem.value?.operations ?? [])

function reset(): void {
  const item = props.item
  form.permission_key = item?.permission_key ?? ''
  form.label = item?.label ?? ''
  form.responsibility = item?.responsibility ?? ''
  form.sort_order = item?.sort_order ?? (props.candidates.length > 0 ? Math.max(...props.candidates.map((candidate) => candidate.sort_order), 0) + 10 : 10)
  form.operations = item?.operations.filter((operation) => operation.configured).map((operation) => operation.operation_key) ?? []
  form.operationLabels = Object.fromEntries((item?.operations ?? []).map((operation) => [operation.operation_key, operation.label]))
}

function input(): UiPermissionItemInput {
  const item = currentItem.value
  return {
    permission_key: form.permission_key,
    label: form.label.trim() === '' || form.label === item?.label ? null : form.label.trim(),
    responsibility: form.responsibility.trim() === '' || form.responsibility === item?.responsibility ? null : form.responsibility.trim(),
    sort_order: Number(form.sort_order) || 0,
    operations: form.operations.map((operationKey) => {
      const definition = item?.operations.find((operation) => operation.operation_key === operationKey)
      const label = form.operationLabels[operationKey]?.trim() ?? ''
      return { operation_key: operationKey, label: label === '' || label === definition?.label ? null : label }
    }),
  }
}

function confirm(): void {
  if (props.mode === 'delete') emit('delete')
  else emit('save', input())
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
      <BusinessField v-if="props.mode === 'create'" label="权限项" prop="permission_key" help="只可选择当前页面的编译候选项。">
        <el-select v-model="form.permission_key" :disabled="readOnly || props.saving" data-testid="page-ui-permission-key">
          <el-option v-for="candidate in props.candidates.filter((entry) => !entry.configured)" :key="candidate.permission_key" :label="`${candidate.label}（${candidate.permission_key}）`" :value="candidate.permission_key" />
        </el-select>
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
      <BusinessField label="操作" :span="2" help="操作选择保存为精确 permission_key + operation_key 对。">
        <el-checkbox-group v-model="form.operations" :disabled="readOnly || props.saving" data-testid="page-ui-permission-operations">
          <div v-for="operation in operationOptions" :key="operation.operation_key" class="page-ui-permission-operation">
            <el-checkbox :data-testid="`page-ui-permission-operation-${operation.operation_key}`" :label="operation.operation_key" :disabled="operation.publication_state === 'RETIRED'">
              {{ operation.label }}<span v-if="operation.publication_state === 'RETIRED'">（已退役）</span>
            </el-checkbox>
            <el-input v-if="form.operations.includes(operation.operation_key)" v-model="form.operationLabels[operation.operation_key]" :disabled="readOnly || props.saving" :data-testid="`page-ui-permission-operation-label-${operation.operation_key}`" placeholder="操作中文名称" />
          </div>
        </el-checkbox-group>
      </BusinessField>
      <div v-if="currentItem" class="muted small">
        <span>类型：{{ currentItem.kind }}</span><span class="item-gap">候选状态：{{ currentItem.configured ? '已配置' : '未配置' }}</span>
      </div>
    </BusinessForm>
  </FormDialog>
</template>

<style scoped>
.item-gap { margin-left: var(--v25-space-4); }
.page-ui-permission-operation { display: flex; align-items: center; gap: var(--v25-space-3); margin-bottom: var(--v25-space-2); }
.page-ui-permission-operation .el-input { max-width: 240px; }
</style>
