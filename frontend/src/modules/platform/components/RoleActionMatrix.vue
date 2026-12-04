<script setup lang="ts">
import { computed } from 'vue'

export type RoleActionGrant = { capability: string; grant_key?: string; anchor_type: string; anchor_id?: number | null; field_profile: string }
export type RoleActionCapability = { code: string; anchor_types?: string[]; field_profile_max?: string; risk?: string }
export type RoleActionDefinition = {
  key: string
  capability: string
  label?: string
  api?: string
  state?: string
  risk?: string
  sort_order?: number
}
export type RoleActionRisk = 'privileged' | 'unknown' | 'normal'
function roleActionRisk(risk?: string): RoleActionRisk {
  const normalized = risk?.trim().toLowerCase() ?? ''
  if (PRIVILEGED_RISKS.has(normalized)) return 'privileged'
  return NORMAL_RISKS.has(normalized) ? 'normal' : 'unknown'
}
const props = defineProps<{ pageCode: string; actions?: RoleActionDefinition[]; selectedCapabilities?: string[]; grants: RoleActionGrant[]; capabilities: RoleActionCapability[]; disabled?: boolean }>()
const emit = defineEmits<{ toggle: [action: RoleActionDefinition, checked: boolean, pageCode: string] }>()
const PRIVILEGED_RISKS = new Set(['high', 'critical', 'high_risk', 'p0', 'p1'])
const NORMAL_RISKS = new Set(['low', 'medium', 'normal', 'p2', 'p3'])
const rows = computed<RoleActionDefinition[]>(() => (props.actions ?? [])
  .filter((action) => typeof action.key === 'string' && action.key.trim() !== '' && typeof action.capability === 'string' && action.capability.trim() !== '')
  .map((action) => ({ ...action, key: action.key.trim(), capability: action.capability.trim(), label: typeof action.label === 'string' && action.label.trim() !== '' ? action.label : action.key.trim() })))
const capabilityByCode = computed(() => new Map(props.capabilities.map((row) => [row.code, row])))
function countOf(code: string): number { return props.grants.filter((grant) => grant.capability === code).length }
function riskStateOf(code: string): RoleActionRisk {
  return roleActionRisk(capabilityByCode.value.get(code)?.risk)
}
function riskLabelOf(code: string): string {
  const state = riskStateOf(code)
  if (state === 'privileged') return '高风险'
  if (state === 'unknown') return '未知风险（需单项确认）'
  return '普通'
}
function requiresSingleConfirmation(code: string): boolean { return riskStateOf(code) !== 'normal' }
function onToggle(action: RoleActionDefinition, checked: boolean) { if (!props.disabled) emit('toggle', action, checked, props.pageCode) }
function selectAll(): void { for (const action of rows.value) if (!requiresSingleConfirmation(action.capability) && countOf(action.capability) === 0) onToggle(action, true) }
</script>

<template>
  <section class="role-action-matrix" data-testid="role-action-matrix">
    <p class="muted small">动作及风险来自服务端已发布页面动作目录；页面权限不会自动授权动作，同一能力可对应多条独立范围锚点。</p>
    <p v-if="props.pageCode === ''" class="empty-inline">请选择页面后查看动作。</p>
    <p v-else-if="rows.length === 0" class="empty-inline">该页面没有声明可独立授权的动作。</p>
    <template v-else>
      <el-button size="small" :disabled="props.disabled" data-testid="select-safe-page-actions" @click="selectAll">全选低风险动作</el-button>
      <el-table :data="rows" row-key="key" table-layout="fixed" class="role-action-matrix__table">
        <el-table-column label="动作" min-width="260"><template #default="{ row }"><div class="role-action-matrix__action" :data-action-key="row.key" :data-testid="`action-row-${row.key}`"><el-checkbox :model-value="countOf(row.capability) > 0" :data-testid="`action-toggle-${row.key}`" :disabled="props.disabled" @change="(checked: boolean | string | number) => onToggle(row, Boolean(checked))">{{ row.label }}</el-checkbox><el-collapse class="small muted"><el-collapse-item title="管理员技术明细"><code>{{ row.key }}</code> · <code>{{ row.capability }}</code></el-collapse-item></el-collapse></div></template></el-table-column>
        <el-table-column label="风险" width="190"><template #default="{ row }"><el-tag :data-risk="riskStateOf(row.capability)" :type="riskStateOf(row.capability) === 'privileged' ? 'danger' : riskStateOf(row.capability) === 'unknown' ? 'warning' : 'info'" size="small">{{ riskLabelOf(row.capability) }}</el-tag></template></el-table-column>
        <el-table-column label="当前范围行" width="150" align="right"><template #default="{ row }"><span>{{ countOf(row.capability) }} 行</span></template></el-table-column>
      </el-table>
    </template>
  </section>
</template>

<style scoped>
.role-action-matrix { display: grid; gap: 12px; min-width: 0; }
.role-action-matrix__table { width: 100%; }
.role-action-matrix__action { min-width: 0; }
.role-action-matrix__action :deep(.el-collapse) { margin-top: 4px; }
</style>
