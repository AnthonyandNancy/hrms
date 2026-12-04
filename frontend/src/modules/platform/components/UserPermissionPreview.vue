<script setup lang="ts">
import { computed } from 'vue'
import { translate } from '@/shared/display/dictionary'
import type { components } from '@/generated/api'

export type PermissionPreviewContract = components['schemas']['PermissionPreviewEnvelope']['data']
export type PreviewPage = PermissionPreviewContract['pages'][number]
export type PreviewAction = PermissionPreviewContract['actions'][number]
export type PreviewGrant = PermissionPreviewContract['grants'][number]
export type PreviewDenied = PermissionPreviewContract['denied'][number]
export type PreviewScopeLabel = NonNullable<PermissionPreviewContract['scope_labels']>[number]

const props = withDefaults(
  defineProps<{
    preview?: PermissionPreviewContract | null
    loading?: boolean
  }>(),
  { preview: null, loading: false },
)

const MODULES: Array<{ key: string; label: string; description: string }> = [
  { key: 'iam', label: '账号与权限', description: '账号、角色、会话与审计' },
  { key: 'people', label: '人事', description: '员工档案、合同与文档' },
  { key: 'org', label: '组织与岗位', description: '组织树、岗位与编制' },
  { key: 'lifecycle', label: '入转调离', description: '入职、转正、调动与离职' },
  { key: 'workflow', label: '流程与审批', description: '审批案例与流程模板' },
  { key: 'time', label: '考勤与假勤', description: '考勤、请假、加班与出差' },
  { key: 'payroll', label: '薪酬与福利', description: '工资、福利与个税' },
  { key: 'talent', label: '招聘与绩效', description: '招聘、绩效与培训' },
  { key: 'engagement', label: '公告与通知', description: '公告、确认与消息通知' },
  { key: 'reporting', label: '报表与导出', description: '报表定义、订阅与导出' },
  { key: 'platform', label: '平台设置', description: '字典、参数与功能开关' },
]

const ANCHOR_LABELS: Record<string, string> = {
  SELF: '仅本人',
  MANAGED: '下属',
  ORG_UNIT: '本部门',
  ORG_SUBTREE: '本部门及子部门',
  CASE: '指定审批案例',
  PAYROLL_RUN: '指定工资批次',
  COMPANY: '本公司',
}

const DENIED_REASONS: Record<string, string> = {
  PAGE_NOT_GRANTED: '角色未授予该页面',
  CAPABILITY_NOT_GRANTED: '缺少动作能力',
  MENU_HIDDEN: '菜单被覆盖隐藏',
  OUT_OF_COMPANY_SCOPE: '超出公司数据范围',
}

function moduleOf(capability: string): string {
  const prefix = capability.split('.')[0] ?? ''
  return MODULES.some((module) => module.key === prefix) ? prefix : 'other'
}

function moduleLabel(key: string): string {
  return MODULES.find((module) => module.key === key)?.label ?? '其他'
}

function moduleDescription(key: string): string {
  return MODULES.find((module) => module.key === key)?.description ?? '其他系统能力'
}

function actionLabel(capability: string): string {
  const parts = capability.split('.')
  const resource: string = parts.length > 1 ? (parts[parts.length - 2] ?? capability) : capability
  const action: string = parts[parts.length - 1] ?? capability
  const resourceLabels: Record<string, string> = {
    user: '用户',
    role: '角色',
    binding: '授权绑定',
    session: '登录会话',
    audit: '审计记录',
    employee: '员工',
    contract: '合同',
    document: '员工文档',
    assignment: '任职',
    unit: '组织单元',
    tree: '组织树',
    position: '岗位',
    leave: '请假',
    overtime: '加班',
    travel: '出差',
    attendance: '考勤',
    payroll: '工资',
    payslip: '工资条',
    notice: '公告',
    report: '报表',
  }
  const actionLabels: Record<string, string> = {
    read: '查看',
    create: '新增',
    update: '编辑',
    delete: '删除',
    manage: '管理',
    export: '导出',
    approve: '审批',
    publish: '发布',
    prepare: '准备',
    review: '复核',
    execute: '执行',
    download: '下载',
    assign: '分配',
    revoke: '撤销',
    archive: '归档',
    restore: '恢复',
    submit: '提交',
    request: '申请',
    confirm: '确认',
    settle: '结算',
  }
  return `${resourceLabels[resource] ?? '数据'}：${actionLabels[action] ?? '操作'}`
}

const groups = computed(() => {
  if (props.preview === null) return []
  const grouped = new Map<string, Array<{ capability: string; label: string; anchor: string; profile: string }>>()
  for (const action of props.preview.grants ?? []) {
    if (typeof action.capability !== 'string' || action.capability === '') continue
    const module = moduleOf(action.capability)
    const rows = grouped.get(module) ?? []
    rows.push({
      capability: action.capability,
      label: actionLabel(action.capability),
      anchor: ANCHOR_LABELS[action.anchor_type ?? ''] ?? '未声明范围',
      profile: action.field_profile === undefined || action.field_profile === ''
        ? '未声明字段档位'
        : translate('platform', 'fieldProfile', action.field_profile, '未声明字段档位').label,
    })
    grouped.set(module, rows)
  }

  const orderedModules: string[] = [
    ...MODULES.map((module) => module.key).filter((key) => grouped.has(key)),
    ...[...grouped.keys()].filter((key) => !MODULES.some((module) => module.key === key)),
  ]

  return orderedModules.map((key) => ({
    key,
    label: moduleLabel(key),
    description: moduleDescription(key),
    rows: (grouped.get(key) ?? []).sort((a, b) => a.capability.localeCompare(b.capability)),
  }))
})

const fieldProfiles = computed(() => {
  const values = props.preview?.field_capabilities ?? []
  return values
    .filter((value): value is string => typeof value === 'string')
    .map((value) => translate('platform', 'fieldProfile', value, '未声明字段档位').label)
})

const scopes = computed(() => {
  const values = props.preview?.scope_labels
  if (Array.isArray(values) && values.length > 0) {
    return values
      .filter((row): row is PreviewScopeLabel => typeof row === 'object' && row !== null && typeof row.label === 'string')
      .map((row) => row.label)
  }

  const anchors = new Set<string>()
  for (const action of props.preview?.grants ?? []) {
    if (typeof action.anchor_type === 'string' && action.anchor_type !== '') {
      anchors.add(ANCHOR_LABELS[action.anchor_type] ?? action.anchor_type)
    }
  }
  return [...anchors]
})

const pages = computed(() => (props.preview?.pages ?? []).map((page) => ({
  page_code: typeof page.page_code === 'string' ? page.page_code : undefined,
  path: typeof page.path === 'string' ? page.path : undefined,
  menu_label: typeof page.menu_label === 'string' ? page.menu_label : undefined,
  field_profile_max: typeof page.field_profile_max === 'string' ? page.field_profile_max : undefined,
})))
const denied = computed(() => props.preview?.denied ?? [])
const roles = computed(() => (props.preview?.roles ?? [])
  .filter((role) => typeof role === 'object' && role !== null && typeof role.code === 'string' && role.code !== ''))
const grantGroups = computed(() => {
  const groups = new Map<string, Map<string, PreviewGrant>>()
  for (const grant of props.preview?.grants ?? []) {
    if (!grant || typeof grant.capability !== 'string' || !grant.capability) continue
    const sources = groups.get(grant.capability) ?? new Map<string, PreviewGrant>()
    const sourceKey = JSON.stringify([
      grant.anchor_type, grant.anchor_id, grant.field_profile, grant.valid_from, grant.valid_to,
      grant.purpose_code, grant.source_role, grant.source_binding_key,
    ])
    sources.set(sourceKey, grant)
    groups.set(grant.capability, sources)
  }
  return groups
})

function scopeLabel(grant: PreviewGrant): string {
  const anchorType = typeof grant.anchor_type === 'string' && grant.anchor_type !== '' ? grant.anchor_type : ''
  const declared = props.preview?.scope_labels?.find((row) => row.anchor_type === anchorType)?.label
  const label = typeof declared === 'string' ? declared : ANCHOR_LABELS[anchorType] ?? (anchorType || '未声明范围')
  return grant.anchor_id === null || grant.anchor_id === undefined ? label : `${label} #${grant.anchor_id}`
}

function grantProfileLabel(grant: PreviewGrant): string {
  return grant.field_profile === undefined || grant.field_profile === ''
    ? '未声明字段档位'
    : translate('platform', 'fieldProfile', grant.field_profile, '未声明字段档位').label
}

function validityLabel(grant: { valid_from?: string; valid_to?: string | null }): string {
  const from = typeof grant.valid_from === 'string' && grant.valid_from !== '' ? grant.valid_from : '未声明'
  const to = typeof grant.valid_to === 'string' && grant.valid_to !== '' ? grant.valid_to : '长期有效'
  return `${from} 至 ${to}`
}

function grantSourceLabel(grant: PreviewGrant): string {
  const code = grant.source_role || ''
  const name = roles.value.find((role) => role.code === code)?.name
  const role = name && name !== code ? `${name}（${code}）` : code || '未声明'
  const binding = typeof grant.source_binding_key === 'string' && grant.source_binding_key !== '' ? grant.source_binding_key : '未声明'
  return `来源角色：${role} · 绑定：${binding}`
}
</script>

<template>
  <section class="permission-preview" data-testid="permission-preview-panel">
    <p v-if="props.loading" class="muted">正在计算有效权限…</p>
    <p v-else-if="props.preview === null" class="muted">尚未加载权限预览。</p>
    <template v-else>
      <p class="muted small">只读预览。有效权限由服务端依据角色、数据范围与字段档位实时计算；此处修改不会影响授权。</p>

      <div class="preview-summary">
        <div>
          <strong>角色</strong>
          <p v-if="roles.length === 0" class="muted">未分配角色</p>
          <p v-for="role in roles" :key="role.code" data-testid="permission-preview-role">
            {{ typeof role.name === 'string' && role.name !== '' ? `${role.name}（${role.code}）` : role.code }}
            <span class="muted small"> · {{ validityLabel(role) }}</span>
          </p>
        </div>
        <div>
          <strong>有效页面</strong>
          <p>{{ pages.length }} 个</p>
        </div>
        <div>
          <strong>有效动作</strong>
          <p>{{ groups.reduce((total, group) => total + group.rows.length, 0) }} 项</p>
        </div>
        <div>
          <strong>数据范围</strong>
          <p v-if="scopes.length === 0" class="muted">未声明</p>
          <p v-else>{{ scopes.join('、') }}</p>
        </div>
        <div>
          <strong>字段档位</strong>
          <p v-if="fieldProfiles.length === 0" class="muted">仅公开字段</p>
          <p v-else>{{ fieldProfiles.join('、') }}</p>
        </div>
      </div>

      <p v-if="props.preview.wildcard === true" class="inline-warning">该账号持有系统管理员通配授权，权限覆盖全部模块；仍需按最小权限原则定期复核。</p>

      <section data-testid="permission-grant-details">
        <h3 class="section-title">有效授权明细</h3>
        <p class="muted small">以下为服务端有效授权投影。同一能力的不同范围、字段档位或来源会分别显示，不会合并。</p>
        <p v-if="grantGroups.size === 0" class="muted">没有有效授权明细。</p>
        <el-collapse v-else>
          <el-collapse-item v-for="[capability, sources] in grantGroups" :key="capability" :name="capability" data-testid="permission-grant-group">
            <template #title>
              <span class="preview-grant-title"><strong>{{ actionLabel(capability) }}</strong> · <code>{{ capability }}</code> · {{ sources.size }} 条授权</span>
            </template>
            <ul class="preview-grant-list">
              <li v-for="[source, grant] in sources" :key="source" class="preview-grant-row" data-testid="permission-grant-row">
                <div class="preview-grant-row__meta">
                  <span>{{ grantSourceLabel(grant) }}</span>
                  <span>范围：{{ scopeLabel(grant) }}</span>
                  <span>字段档位：{{ grantProfileLabel(grant) }}</span>
                  <span>有效期：{{ validityLabel(grant) }}</span>
                </div>
              </li>
            </ul>
          </el-collapse-item>
        </el-collapse>
      </section>

      <section>
        <h3 class="section-title">按模块的有效能力</h3>
        <p v-if="groups.length === 0" class="muted">该用户没有任何有效动作能力。</p>
        <div v-for="group in groups" :key="group.key" class="preview-group" :data-testid="`preview-group-${group.key}`">
          <header class="preview-group__header">
            <strong>{{ group.label }}</strong>
            <span class="muted small">{{ group.description }} · {{ group.rows.length }} 项</span>
          </header>
          <ul class="preview-group__list">
            <li v-for="row in group.rows" :key="`${row.capability}-${row.anchor}`" class="preview-group__row">
              <span>{{ row.label }}</span>
              <span class="preview-group__meta">{{ row.anchor }} · {{ row.profile }}</span>
            </li>
          </ul>
        </div>
      </section>

      <section>
        <h3 class="section-title">可访问页面</h3>
        <p v-if="pages.length === 0" class="muted">没有可访问页面。</p>
        <ul v-else class="preview-page-list">
          <li v-for="page in pages" :key="page.page_code ?? page.path">
            <span>{{ page.menu_label ?? page.page_code ?? '未命名页面' }}</span>
            <span v-if="page.field_profile_max" class="plain-chip">
              {{ translate('platform', 'fieldProfile', page.field_profile_max, '未声明字段档位').label }}
            </span>
          </li>
        </ul>
      </section>

      <section data-testid="denied-list">
        <h3 class="section-title">未授予项</h3>
        <p v-if="denied.length === 0" class="muted">没有拒绝项。</p>
        <ul v-else class="preview-denied-list">
          <li v-for="item in denied" :key="item.page_code">
            <span>{{ item.page_code }}</span>
            <span class="muted small">{{ DENIED_REASONS[item.reason] ?? '当前无权访问' }}</span>
          </li>
        </ul>
      </section>
    </template>
  </section>
</template>

<style scoped>
.permission-preview {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.preview-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 12px;
}
.preview-summary strong {
  display: block;
  margin-bottom: 4px;
}
.preview-group {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  padding: 12px;
  margin-bottom: 10px;
}
.preview-group__header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}
.preview-grant-list,
.preview-group__list,
.preview-page-list,
.preview-denied-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.preview-grant-row {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  padding: 10px 12px;
}
.preview-grant-title {
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.preview-grant-row__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
}
.preview-grant-row__meta {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.preview-group__row,
.preview-page-list li,
.preview-denied-list li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
.preview-group__meta {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
