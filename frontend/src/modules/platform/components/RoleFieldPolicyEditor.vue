<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { DISPLAY_CODES, translate } from '@/shared/display/dictionary'
export type FieldPolicyGrant = { capability: string; grant_key?: string; field_key?: string | null; field_profile: string }
export type FieldPolicyCapability = { code: string; field_profile_max?: string }
const PROFILES = [DISPLAY_CODES.fieldProfile.p0Public, DISPLAY_CODES.fieldProfile.p1Internal, DISPLAY_CODES.fieldProfile.p2Sensitive, DISPLAY_CODES.fieldProfile.p3Restricted] as const
type FieldProfile = typeof PROFILES[number]
const props = defineProps<{ grants: FieldPolicyGrant[]; capabilities: FieldPolicyCapability[]; originalProfiles?: Record<string, string>; disabled?: boolean; rowKey?: (grant: FieldPolicyGrant) => string }>()
const emit = defineEmits<{ 'update-field-profile': [payload: { grant_key?: string; capability: string; field_key: string; field_profile: FieldProfile }] }>()
const drafts = ref<Record<string, FieldProfile>>({})
const baseline = ref<Record<string, FieldProfile>>({})
const identity = (grant: FieldPolicyGrant) => props.rowKey?.(grant) ?? grant.grant_key ?? grant.capability
const composite = (grant: FieldPolicyGrant) => `${identity(grant)}|${grant.capability}`
const multiple = computed(() => new Set(props.grants.map((grant) => grant.capability)).size < props.grants.length)
watch(() => [props.grants, props.originalProfiles] as const, () => {
  const next: Record<string, FieldProfile> = {}
  for (const grant of props.grants) next[composite(grant)] = normalize(grant.grant_key ? grant.field_profile : props.originalProfiles?.[grant.capability] ?? grant.field_profile)
  baseline.value = next; drafts.value = {}
}, { immediate: true, deep: true })
const capabilityByCode = computed(() => new Map(props.capabilities.map((row) => [row.code, row])))
const keyFor = (grant: FieldPolicyGrant) => composite(grant)
function profileOf(grant: FieldPolicyGrant): FieldProfile { return drafts.value[keyFor(grant)] ?? normalize(grant.field_profile) }
function normalize(value: string): FieldProfile { return (PROFILES as readonly string[]).includes(value) ? value as FieldProfile : DISPLAY_CODES.fieldProfile.p0Public }
function ceilingOf(code: string): FieldProfile { return normalize(capabilityByCode.value.get(code)?.field_profile_max ?? DISPLAY_CODES.fieldProfile.p0Public) }
function exceedsCeiling(grant: FieldPolicyGrant): boolean { return PROFILES.indexOf(profileOf(grant)) > PROFILES.indexOf(ceilingOf(grant.capability)) }
function testId(prefix: string, grant: FieldPolicyGrant): string { return `${prefix}${multiple.value ? `-${encodeURIComponent(identity(grant))}` : `-${grant.capability}`}` }
function change(grant: FieldPolicyGrant, value: string): void {
  if (props.disabled || !(PROFILES as readonly string[]).includes(value)) return
  drafts.value[keyFor(grant)] = value as FieldProfile
  emit('update-field-profile', { ...(grant.grant_key ? { grant_key: grant.grant_key } : {}), capability: grant.capability, field_key: grant.field_key ?? grant.capability, field_profile: value as FieldProfile })
}
const changedRows = computed(() => props.grants.filter((grant) => profileOf(grant) !== (baseline.value[keyFor(grant)] ?? normalize(grant.field_profile))))
</script>

<template>
  <section class="role-field-policy-editor" data-testid="role-field-policy-editor">
    <p class="muted small">字段档位按公开、内部、敏感、高敏四档选择；每个授权锚点独立保存，超过能力上限会被服务端拒绝。</p>
    <p v-if="props.grants.length === 0" class="empty-inline">尚未选择动作，暂无字段权限可配置。</p>
    <div v-else class="platform-table-wrap">
      <p class="visually-hidden">角色字段档位</p>
      <el-table :data="props.grants" :row-key="identity" table-layout="fixed" class="role-field-policy-editor__table">
        <el-table-column label="字段键 / 能力" min-width="240"><template #default="{ row }"><div :data-field-capability="row.capability" :data-grant-key="identity(row)"><div class="mono">{{ row.field_key ?? row.capability }}</div><div v-if="row.field_key !== undefined && row.field_key !== null" class="small muted">{{ row.capability }}</div><div v-if="multiple" class="small muted">授权锚点：{{ identity(row) }}</div></div></template></el-table-column>
        <el-table-column label="能力上限" width="135"><template #default="{ row }">{{ translate('platform', 'fieldProfile', ceilingOf(row.capability), '未知字段档位').label }}</template></el-table-column>
        <el-table-column label="字段档位" width="180"><template #default="{ row }"><el-select :data-testid="testId('field-profile', row)" :model-value="profileOf(row)" :disabled="props.disabled" @update:model-value="(value: string) => change(row, value)"><el-option v-for="profile in PROFILES" :key="profile" :value="profile" :label="translate('platform', 'fieldProfile', profile, '未知字段档位').label" /></el-select></template></el-table-column>
        <el-table-column label="校验" min-width="235"><template #default="{ row }"><span v-if="exceedsCeiling(row)" class="inline-warning" :data-testid="testId('field-ceiling-warning', row)">超过能力上限，保存将被拒绝。</span><span v-else class="muted small">未超过能力上限</span></template></el-table-column>
      </el-table>
    </div>
    <p v-if="changedRows.length" class="small muted" data-testid="field-changed-count">待提交字段变更：{{ changedRows.length }} 行。</p>
  </section>
</template>

<style scoped>
.role-field-policy-editor { display: grid; gap: 12px; min-width: 0; }
.role-field-policy-editor__table { width: 100%; }
.role-field-policy-editor :deep(.el-select) { width: 100%; min-width: 0; }
</style>
