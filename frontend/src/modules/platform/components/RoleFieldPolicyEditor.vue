<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { DISPLAY_CODES, translate } from '@/shared/display/dictionary'

export type FieldPolicyGrant = {
  capability: string
  field_key?: string | null
  field_profile: string
}

export type FieldPolicyCapability = {
  code: string
  field_profile_max?: string
}

const PROFILES = [
  DISPLAY_CODES.fieldProfile.p0Public,
  DISPLAY_CODES.fieldProfile.p1Internal,
  DISPLAY_CODES.fieldProfile.p2Sensitive,
  DISPLAY_CODES.fieldProfile.p3Restricted,
] as const
type FieldProfile = (typeof PROFILES)[number]

const props = defineProps<{
  grants: FieldPolicyGrant[]
  capabilities: FieldPolicyCapability[]
  originalProfiles?: Record<string, string>
  disabled?: boolean
}>()

const emit = defineEmits<{
  'update-field-profile': [payload: { capability: string; field_key: string; field_profile: FieldProfile }]
}>()

const drafts = ref<Record<string, FieldProfile>>({})
const baseline = ref<Record<string, FieldProfile>>({})

watch(
  () => [props.grants, props.originalProfiles] as const,
  () => {
    const next: Record<string, FieldProfile> = {}
    for (const grant of props.grants) {
      next[grant.capability] = normalize(props.originalProfiles?.[grant.capability] ?? grant.field_profile)
    }
    baseline.value = next
    drafts.value = {}
  },
  { immediate: true, deep: true },
)

const capabilityByCode = computed(() => new Map(props.capabilities.map((row) => [row.code, row])))
const changedRows = computed(() =>
  props.grants
    .filter((grant) => profileOf(grant) !== (baseline.value[grant.capability] ?? normalize(grant.field_profile)))
    .map((grant) => ({
      capability: grant.capability,
      field_key: grant.field_key ?? grant.capability,
      field_profile: profileOf(grant),
    })),
)

function profileOf(grant: FieldPolicyGrant): FieldProfile {
  return drafts.value[grant.capability] ?? normalize(grant.field_profile)
}

function normalize(value: string): FieldProfile {
  if ((PROFILES as readonly string[]).includes(value)) return value as FieldProfile
  // The restricted profile predates the Volume 2 decision; render it as the
  // single high-sensitivity profile without exposing the legacy spelling.
  return value === DISPLAY_CODES.fieldProfile.p3Restricted ? DISPLAY_CODES.fieldProfile.p3Restricted : DISPLAY_CODES.fieldProfile.p0Public
}

function ceilingOf(capability: string): FieldProfile {
  return normalize(capabilityByCode.value.get(capability)?.field_profile_max ?? DISPLAY_CODES.fieldProfile.p0Public)
}

function exceedsCeiling(grant: FieldPolicyGrant): boolean {
  return PROFILES.indexOf(profileOf(grant)) > PROFILES.indexOf(ceilingOf(grant.capability))
}

function change(grant: FieldPolicyGrant, value: string): void {
  if (props.disabled === true) return
  if (!(PROFILES as readonly string[]).includes(value)) return
  drafts.value[grant.capability] = value as FieldProfile
  // Emit on every valid change, including reverting to the original profile;
  // the parent owns the diff and must see the current selection.
  emit('update-field-profile', {
    capability: grant.capability,
    field_key: grant.field_key ?? grant.capability,
    field_profile: value as FieldProfile,
  })
}
</script>

<template>
  <section class="role-field-policy-editor" data-testid="role-field-policy-editor">
    <p class="muted small">
      字段档位按公开、内部、敏感、高敏四档选择。超过能力上限时页面会提示，服务端仍会最终校验。
      保存时随授权一次性提交。
    </p>

    <p v-if="props.grants.length === 0" class="empty-inline">尚未选择动作，暂无字段权限可配置。</p>

    <div v-else class="platform-table-wrap">
      <p class="visually-hidden">角色字段档位</p>
      <el-table :data="props.grants" row-key="capability" table-layout="auto" class="role-field-policy-editor__table">
        <el-table-column label="字段键 / 能力" min-width="230">
          <template #default="{ row }">
            <div :data-field-capability="row.capability">
              <div class="mono">{{ row.field_key ?? row.capability }}</div>
              <div v-if="row.field_key !== undefined && row.field_key !== null" class="small muted">{{ row.capability }}</div>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="能力上限" min-width="130">
          <template #default="{ row }">
            {{ translate('platform', 'fieldProfile', ceilingOf(row.capability), '未知字段档位').label }}
          </template>
        </el-table-column>
        <el-table-column label="字段档位" min-width="160">
          <template #default="{ row }">
            <el-select
              :data-testid="`field-profile-${row.capability}`"
              :model-value="profileOf(row)"
              :disabled="props.disabled"
              @update:model-value="(value: string) => change(row, value)"
            >
              <el-option
                v-for="profile in PROFILES"
                :key="profile"
                :value="profile"
                :label="translate('platform', 'fieldProfile', profile, '未知字段档位').label"
              />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column label="校验" min-width="280">
          <template #default="{ row }">
            <span v-if="exceedsCeiling(row)" class="inline-warning" :data-testid="`field-ceiling-warning-${row.capability}`">
              所选 {{ translate('platform', 'fieldProfile', profileOf(row), '未知字段档位').label }} 超过能力上限 {{ translate('platform', 'fieldProfile', ceilingOf(row.capability), '未知字段档位').label }}，保存会被服务端拒绝。
            </span>
            <span v-else class="muted small">未超过能力上限</span>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <p v-if="changedRows.length > 0" class="small muted" data-testid="field-changed-count">
      待提交字段变更：{{ changedRows.length }} 行（仅提交变更行）。
    </p>
  </section>
</template>

<style scoped>
.role-field-policy-editor {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.role-field-policy-editor__table {
  width: 100%;
}
</style>
