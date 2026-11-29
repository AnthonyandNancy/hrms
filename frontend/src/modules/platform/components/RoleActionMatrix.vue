<script setup lang="ts">
import { computed } from 'vue'
import { actionsForPage, type PageActionSpec } from '@/router/registry'
import { DISPLAY_CODES, translate } from '@/shared/display/dictionary'

export type RoleActionGrant = {
  capability: string
  anchor_type: string
  anchor_id?: number | null
  field_profile: string
}

export type RoleActionCapability = {
  code: string
  anchor_types?: string[]
  field_profile_max?: string
}

const ANCHOR_LABELS: Record<string, string> = {
  SELF: '仅本人',
  MANAGED: '下属',
  ORG_UNIT: '本部门',
  ORG_SUBTREE: '本部门及子部门',
  COMPANY: '本公司',
  CASE: '指定案例',
  PAYROLL_RUN: '指定工资批次',
}

const ANCHOR_ORDER = ['SELF', 'MANAGED', 'ORG_UNIT', 'ORG_SUBTREE', 'COMPANY', 'CASE', 'PAYROLL_RUN']
const PROFILE_ORDER: string[] = [
  DISPLAY_CODES.fieldProfile.p0Public,
  DISPLAY_CODES.fieldProfile.p1Internal,
  DISPLAY_CODES.fieldProfile.p2Sensitive,
  DISPLAY_CODES.fieldProfile.p3Restricted,
]

const props = defineProps<{
  pageCode: string
  selectedCapabilities: string[]
  grants: RoleActionGrant[]
  capabilities: RoleActionCapability[]
  disabled?: boolean
}>()

const emit = defineEmits<{
  toggle: [action: PageActionSpec, checked: boolean, pageCode: string]
  'update-anchor': [payload: { capability: string; anchor_type: string }]
  'update-field-profile': [payload: { capability: string; field_profile: string }]
}>()

const rows = computed<PageActionSpec[]>(() => (props.pageCode === '' ? [] : actionsForPage(props.pageCode)))
const capabilityByCode = computed(() => new Map(props.capabilities.map((row) => [row.code, row])))
const grantByCapability = computed(() => new Map(props.grants.map((row) => [row.capability, row])))

function anchorsFor(capability: string): string[] {
  const declared = capabilityByCode.value.get(capability)?.anchor_types ?? []
  return ANCHOR_ORDER.filter((anchor) => declared.includes(anchor))
}

function profilesFor(capability: string): string[] {
  const max = capabilityByCode.value.get(capability)?.field_profile_max ?? DISPLAY_CODES.fieldProfile.p0Public
  const maxRank = PROFILE_ORDER.indexOf(max)
  if (maxRank < 0) return PROFILE_ORDER
  return PROFILE_ORDER.filter((_profile, index) => index <= maxRank)
}

function anchorOf(capability: string): string {
  return grantByCapability.value.get(capability)?.anchor_type ?? anchorsFor(capability)[0] ?? 'COMPANY'
}

function fieldProfileOf(capability: string): string {
  return grantByCapability.value.get(capability)?.field_profile ?? DISPLAY_CODES.fieldProfile.p0Public
}

function onToggle(action: PageActionSpec, checked: boolean): void {
  if (props.disabled === true) return
  emit('toggle', action, checked, props.pageCode)
}

function onAnchor(action: PageActionSpec, anchorType: string): void {
  if (props.disabled === true) return
  emit('update-anchor', {
    capability: action.capability,
    anchor_type: anchorType,
  })
}

function onFieldProfile(action: PageActionSpec, fieldProfile: string): void {
  if (props.disabled === true) return
  emit('update-field-profile', {
    capability: action.capability,
    field_profile: fieldProfile,
  })
}
</script>

<template>
  <section class="role-action-matrix" data-testid="role-action-matrix">
    <p class="muted small">
      动作来自只读页面目录。勾选动作会同时补选其所属页面；取消页面时会询问是否同时清除动作。
      动作授权与页面授权相互独立，必须在此单独勾选。
    </p>

    <p v-if="props.pageCode === ''" class="empty-inline">请选择页面后查看可授权的动作。</p>
    <p v-else-if="rows.length === 0" class="empty-inline">该页面没有声明可独立授权的按钮动作。</p>

    <div v-else class="platform-table-wrap">
      <p class="visually-hidden">页面 {{ props.pageCode }} 的动作授权矩阵</p>
      <el-table :data="rows" row-key="key" table-layout="auto" class="role-action-matrix__table">
        <el-table-column label="动作" min-width="260">
          <template #default="{ row }">
            <div :data-action-key="row.key" :data-testid="`action-row-${row.key}`">
              <el-checkbox
                :model-value="props.selectedCapabilities.includes(row.capability)"
                :data-testid="`action-toggle-${row.key}`"
                :disabled="props.disabled"
                @change="(checked: boolean | string | number) => onToggle(row, Boolean(checked))"
              >
                {{ row.label }}
              </el-checkbox>
              <el-collapse class="small muted">
                <el-collapse-item title="管理员技术明细">
                  <span class="mono">{{ row.capability }}</span>
                </el-collapse-item>
              </el-collapse>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="适用数据范围" min-width="190">
          <template #default="{ row }">
            <el-select
              :model-value="anchorOf(row.capability)"
              :disabled="props.disabled"
              :aria-label="`${row.label} 的数据锚点`"
              @update:model-value="(value: string) => onAnchor(row, value)"
            >
              <el-option
                v-for="anchor in anchorsFor(row.capability)"
                :key="anchor"
                :value="anchor"
                :label="ANCHOR_LABELS[anchor] ?? anchor"
              />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column label="字段档位" min-width="190">
          <template #default="{ row }">
            <el-select
              :model-value="fieldProfileOf(row.capability)"
              :disabled="props.disabled"
              :aria-label="`${row.label} 的字段档位`"
              @update:model-value="(value: string) => onFieldProfile(row, value)"
            >
              <el-option
                v-for="profile in profilesFor(row.capability)"
                :key="profile"
                :value="profile"
                :label="translate('platform', 'fieldProfile', profile, '未知字段档位').label"
              />
            </el-select>
          </template>
        </el-table-column>
      </el-table>
    </div>
  </section>
</template>

<style scoped>
.role-action-matrix {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.role-action-matrix__table {
  width: 100%;
}
</style>
