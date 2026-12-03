<script setup lang="ts">
import { computed } from 'vue'
import { todayBusinessDate } from '@/utils/format'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import CasePicker from '@/shared/ui/pickers/CasePicker.vue'
import PayrollRunPicker from '@/shared/ui/pickers/PayrollRunPicker.vue'

export type ScopeAnchorMode = 'FIXED' | 'BINDING'
export type ScopeGrant = { capability: string; grant_key?: string; anchor_type: string; anchor_id?: number | null; anchor_mode?: string; anchor_key?: string; field_profile: string }
export type ScopeCapability = { code: string; anchor_types?: string[] }
export type OrgUnitOption = { id: number; parent_id?: number | null; code?: string | null; name?: string | null; type?: string | null }
export type ScopeUpdatePayload = {
  grant_key?: string
  capability: string
  anchor_type: string
  anchor_mode: ScopeAnchorMode
  anchor_key: string
  anchor_id: number | null
}
const ORDER = ['SELF', 'MANAGED', 'ORG_UNIT', 'ORG_SUBTREE', 'COMPANY', 'CASE', 'PAYROLL_RUN'] as const
const LABELS: Record<string, string> = { SELF: '仅本人', MANAGED: '下属', ORG_UNIT: '指定部门', ORG_SUBTREE: '指定部门及子部门', COMPANY: '本公司', CASE: '指定审批案例', PAYROLL_RUN: '指定工资批次' }
const ORG = new Set(['ORG_UNIT', 'ORG_SUBTREE'])
const ID_ANCHORS = new Set(['ORG_UNIT', 'ORG_SUBTREE', 'CASE', 'PAYROLL_RUN'])
const props = defineProps<{ grants: ScopeGrant[]; capabilities: ScopeCapability[]; orgUnits?: OrgUnitOption[]; orgUnitsUnavailable?: boolean; disabled?: boolean }>()
const emit = defineEmits<{ 'update-anchor': [payload: ScopeUpdatePayload]; 'add-anchor': [capability: string] }>()
const byCode = computed(() => new Map(props.capabilities.map((row) => [row.code, row])))
const today = todayBusinessDate()
function anchorsFor(code: string): string[] { const declared = byCode.value.get(code)?.anchor_types ?? []; return ORDER.filter((anchor) => declared.includes(anchor)) }
function suffix(grant: ScopeGrant): string { return encodeURIComponent(grant.grant_key ?? `${grant.capability}:${grant.anchor_type}:${grant.anchor_id ?? grant.anchor_key ?? '0'}`) }
function supportsBinding(anchorType: string): boolean { return ID_ANCHORS.has(anchorType) }
function modeOf(grant: ScopeGrant): ScopeAnchorMode { return supportsBinding(grant.anchor_type) && grant.anchor_mode === 'BINDING' ? 'BINDING' : 'FIXED' }
function updateAnchor(grant: ScopeGrant, patch: Partial<ScopeUpdatePayload>): void {
  if (props.disabled) return
  emit('update-anchor', {
    grant_key: grant.grant_key,
    capability: grant.capability,
    anchor_type: grant.anchor_type,
    anchor_mode: modeOf(grant),
    anchor_key: grant.anchor_key ?? '',
    anchor_id: grant.anchor_id ?? null,
    ...patch,
  })
}
function unitValue(grant: ScopeGrant, value: number | null): void {
  if (props.disabled || modeOf(grant) !== 'FIXED') return
  updateAnchor(grant, { anchor_mode: 'FIXED', anchor_key: value === null ? '' : String(value), anchor_id: value })
}
function objectValue(grant: ScopeGrant, value: number | null): void {
  if (props.disabled || modeOf(grant) !== 'FIXED') return
  updateAnchor(grant, { anchor_mode: 'FIXED', anchor_key: value === null ? '' : String(value), anchor_id: value })
}
function changeMode(grant: ScopeGrant, value: string): void {
  if (props.disabled || !supportsBinding(grant.anchor_type)) return
  if (value === 'BINDING') {
    updateAnchor(grant, { anchor_mode: 'BINDING', anchor_key: '', anchor_id: null })
    return
  }
  updateAnchor(grant, { anchor_mode: 'FIXED', anchor_key: grant.anchor_id === null || grant.anchor_id === undefined ? '' : String(grant.anchor_id), anchor_id: grant.anchor_id ?? null })
}
function updateBindingKey(grant: ScopeGrant, value: string): void {
  if (props.disabled || modeOf(grant) !== 'BINDING') return
  updateAnchor(grant, { anchor_mode: 'BINDING', anchor_key: value, anchor_id: null })
}
</script>

<template>
  <section class="role-scope-editor" data-testid="role-scope-editor">
    <p class="muted small">每行范围对应一个独立授权锚点；同一能力可有多个不同范围。固定范围通过紧凑选择器选取；参数绑定使用精确参数键，不录入外键。</p>
    <p v-if="props.grants.length === 0" class="empty-inline">尚未选择动作，暂无数据范围可配置。</p>
    <el-table v-else :data="props.grants" :row-key="(row: ScopeGrant) => row.grant_key ?? `${row.capability}:${row.anchor_type}:${row.anchor_id ?? row.anchor_key ?? '0'}`" table-layout="fixed" class="role-scope-editor__table">
      <el-table-column label="能力 / 锚点" min-width="190">
        <template #default="{ row }"><div :data-scope-capability="row.capability"><span class="mono">{{ row.capability }}</span><p class="muted small">{{ LABELS[row.anchor_type] ?? row.anchor_type }} · {{ modeOf(row) }}</p></div></template>
      </el-table-column>
      <el-table-column label="范围类型" width="190">
        <template #default="{ row }"><el-select :data-testid="`scope-anchor-${row.capability}-${suffix(row)}`" :model-value="row.anchor_type" :disabled="props.disabled" @update:model-value="(value: string) => emit('update-anchor', { grant_key: row.grant_key, capability: row.capability, anchor_type: value, anchor_mode: 'FIXED', anchor_key: '', anchor_id: null })"><el-option v-for="anchor in anchorsFor(row.capability)" :key="anchor" :value="anchor" :label="LABELS[anchor] ?? anchor" /></el-select></template>
      </el-table-column>
      <el-table-column label="模式" width="140">
        <template #default="{ row }">
          <el-select v-if="supportsBinding(row.anchor_type)" :data-testid="`scope-mode-${row.capability}-${suffix(row)}`" :model-value="modeOf(row)" :disabled="props.disabled" @update:model-value="(value: string) => changeMode(row, value)">
            <el-option value="FIXED" label="固定锚点" />
            <el-option value="BINDING" label="参数绑定" />
          </el-select>
          <span v-else class="muted">固定锚点</span>
        </template>
      </el-table-column>
      <el-table-column label="范围对象 / 参数键" min-width="250">
        <template #default="{ row }">
          <template v-if="modeOf(row) === 'BINDING'">
            <el-input :data-testid="`scope-binding-key-${suffix(row)}`" :model-value="row.anchor_key ?? ''" :disabled="props.disabled" placeholder="精确参数键，如 department_id" @update:model-value="(value: string) => updateBindingKey(row, value)" />
            <span class="muted small">由用户角色绑定参数解析，不保存具体外键。</span>
          </template>
          <DepartmentPicker v-else-if="ORG.has(row.anchor_type)" :model-value="row.anchor_id ?? null" :as-of="today" :disabled="props.disabled || props.orgUnitsUnavailable === true" :label="`${row.capability} 的组织范围`" @update:model-value="(value: number | null) => unitValue(row, value)" />
          <CasePicker v-else-if="row.anchor_type === 'CASE'" :model-value="row.anchor_id ?? null" :disabled="props.disabled" :label="`${row.capability} 的审批案例`" @update:model-value="(value: number | null) => objectValue(row, value)" />
          <PayrollRunPicker v-else-if="row.anchor_type === 'PAYROLL_RUN'" :model-value="row.anchor_id ?? null" :disabled="props.disabled" :label="`${row.capability} 的工资批次`" @update:model-value="(value: number | null) => objectValue(row, value)" />
          <span v-else class="muted">不需要指定对象</span>
        </template>
      </el-table-column>
      <el-table-column label="参数" width="150"><template #default="{ row }"><code>{{ modeOf(row) === 'BINDING' ? row.anchor_key || '—' : row.anchor_id ?? '—' }}</code></template></el-table-column>
      <el-table-column label="操作" width="130" fixed="right"><template #default="{ row }"><el-button v-if="anchorsFor(row.capability).some((anchor) => !props.grants.some((item) => item.capability === row.capability && item.anchor_type === anchor))" text :disabled="props.disabled" :data-testid="`scope-add-anchor-${row.capability}`" @click="emit('add-anchor', row.capability)">增加范围</el-button></template></el-table-column>
    </el-table>
    <p v-if="props.orgUnitsUnavailable" role="alert" class="inline-warning">组织目录暂时不可用，不能提交涉及组织锚点的授权。</p>
  </section>
</template>

<style scoped>
.role-scope-editor { display: grid; gap: 12px; min-width: 0; }
.role-scope-editor__table { width: 100%; }
.role-scope-editor :deep(.el-table__cell) { vertical-align: top; }
.role-scope-editor :deep(.el-select), .role-scope-editor :deep(.object-picker), .role-scope-editor :deep(.el-input) { width: 100%; min-width: 0; }
.role-scope-editor p { margin-block: 4px; }
</style>
