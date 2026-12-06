<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import CasePicker from '@/shared/ui/pickers/CasePicker.vue'
import PayrollRunPicker from '@/shared/ui/pickers/PayrollRunPicker.vue'

export type RoleScopeParameter = {
  key: string
  anchor_type: 'ORG_UNIT' | 'ORG_SUBTREE' | 'CASE' | 'PAYROLL_RUN'
  anchor_id: number | null
  assigned_case?: true
}

const props = withDefaults(defineProps<{
  modelValue: boolean
  roleName: string
  roleCode?: string
  parameters: RoleScopeParameter[]
  assignedCaseParameter?: string | null
  saving?: boolean
}>(), {
  roleCode: '',
  assignedCaseParameter: null,
  saving: false,
})
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: [parameters: RoleScopeParameter[]]
}>()

const draft = reactive<{ parameters: RoleScopeParameter[] }>({ parameters: [] })
const todayUtc = new Date().toISOString().slice(0, 10)
const labels: Record<string, string> = {
  ORG_UNIT: '部门',
  ORG_SUBTREE: '部门及子部门',
  CASE: '审批案例',
  PAYROLL_RUN: '工资批次',
}
const hasAssignedCase = computed(() => props.assignedCaseParameter !== null && props.parameters.some((parameter) => parameter.key === props.assignedCaseParameter))

function reset(): void {
  draft.parameters = props.parameters.map((parameter) => ({ ...parameter }))
}
function setAnchor(index: number, value: number | null): void {
  const parameter = draft.parameters[index]
  if (parameter === undefined) return
  parameter.anchor_id = value
  if (value !== null) delete parameter.assigned_case
}
function setAssignedCase(index: number, assigned: boolean): void {
  const parameter = draft.parameters[index]
  if (parameter === undefined) return
  if (assigned) {
    parameter.assigned_case = true
    parameter.anchor_id = null
  } else {
    delete parameter.assigned_case
    parameter.anchor_id = 0
  }
}
function label(parameter: RoleScopeParameter): string {
  return `${labels[parameter.anchor_type] ?? parameter.anchor_type}（${parameter.key}）`
}
function submit(): void {
  emit('save', draft.parameters.map((parameter) => ({ ...parameter })))
  emit('update:modelValue', false)
}
watch(() => [props.modelValue, props.parameters] as const, ([open]) => {
  if (open) reset()
}, { immediate: true, deep: true })
</script>

<template>
  <FormDialog
    :model-value="props.modelValue"
    :title="`配置业务范围 · ${props.roleName}`"
    size="md"
    :confirm-loading="props.saving"
    confirm-text="应用范围"
    cancel-text="取消"
    data-testid="role-binding-scope-dialog"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <BusinessForm :model="draft as unknown as Record<string, unknown>" :columns="1" :disabled="props.saving">
      <BusinessField
        v-for="(parameter, index) in draft.parameters"
        :key="parameter.key"
        :label="label(parameter)"
        :prop="`anchor_${parameter.key}`"
      >
        <DepartmentPicker
          v-if="parameter.anchor_type === 'ORG_UNIT' || parameter.anchor_type === 'ORG_SUBTREE'"
          :model-value="parameter.anchor_id"
          :as-of="todayUtc"
          :label="label(parameter)"
          :data-testid="`scope-anchor-${parameter.key}`"
          @update:model-value="setAnchor(index, $event)"
        />
        <template v-else-if="parameter.anchor_type === 'CASE'">
          <el-checkbox
            v-if="hasAssignedCase && parameter.key === props.assignedCaseParameter"
            :model-value="parameter.assigned_case === true"
            :data-testid="`scope-assigned-case-${parameter.key}`"
            @update:model-value="setAssignedCase(index, $event === true)"
          >
            按当前待办授权
          </el-checkbox>
          <CasePicker
            v-if="parameter.assigned_case !== true"
            :model-value="parameter.anchor_id"
            :label="label(parameter)"
            :data-testid="`scope-anchor-${parameter.key}`"
            @update:model-value="setAnchor(index, $event)"
          />
        </template>
        <PayrollRunPicker
          v-else-if="parameter.anchor_type === 'PAYROLL_RUN'"
          :model-value="parameter.anchor_id"
          :label="label(parameter)"
          :data-testid="`scope-anchor-${parameter.key}`"
          @update:model-value="setAnchor(index, $event)"
        />
      </BusinessField>
      <p class="muted small">业务范围属于用户-角色绑定实例，不影响其他用户或角色模板本身。未配置范围时该绑定尚未生效。</p>
    </BusinessForm>
    <template #footer="{ cancel, loading }">
      <el-button :disabled="loading" @click="cancel">取消</el-button>
      <el-button type="primary" data-testid="role-binding-scope-save" :loading="loading" @click="submit">应用范围</el-button>
    </template>
  </FormDialog>
</template>
