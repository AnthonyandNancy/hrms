<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ApiError, errorCopy } from '@/api/errors'
import { resourceGet, resourcePost } from '@/api/resourceClient'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import { ElMessage } from 'element-plus'
import { nextIdempotencyKey, rowNumber, rowText, rowsFrom, type PlatformRow } from '../platformRead'

type MemberBinding = {
  binding_id: string
  auth_version: number
  user_id: number
  username: string
  display_name: string
  scope: RoleScopeSummary | undefined
  valid_from: string
  valid_to: string | null
  granted_by: number | null
  state: string
  user_auth_version: number | null
}
type UserOption = { id: number; username: string; display_name: string; row_version: number }
type RoleScopeAnchor = { anchor_type: string; anchor_id?: number | null; label?: string }
type RoleScopeSummary = { mode: 'FIXED' | 'DYNAMIC'; anchors?: RoleScopeAnchor[] }
type RoleValidityLimit = {
  role_code: string
  valid_from: string
  max_valid_to: string | null
  unbounded_allowed: boolean
  assignable: boolean
  reason: string | null
}
type MemberChange = {
  user_id: number
  expected_user_version: number
  operation: 'UPSERT' | 'REVOKE'
  binding_id?: string
  valid_from?: string
  valid_to?: string | null
}

const props = withDefaults(defineProps<{
  roleCode: string
  roleName: string
  roleVersion: number
  open: boolean
  editable?: boolean
}>(), { editable: true })
const emit = defineEmits<{ 'update:open': [open: boolean]; saved: [] }>()

const todayUtc = new Date().toISOString().slice(0, 10)
const loading = ref(false)
const loadError = ref('')
const current = ref<MemberBinding[]>([])
const history = ref<MemberBinding[]>([])
const expectedRoleVersion = ref(props.roleVersion)
const catalogVersion = ref(0)
const roleScope = ref<RoleScopeSummary | undefined>(undefined)
const userOptions = ref<UserOption[]>([])
const userSearching = ref(false)
const selectedUserId = ref<number | null>(null)
const addValidFrom = ref(todayUtc)
const addValidTo = ref('')
const validityDrafts = reactive<Record<string, { valid_from: string; valid_to: string }>>({})
const validityLimits = ref<RoleValidityLimit[]>([])
const pending = ref<MemberChange[]>([])
const reason = ref('')
const saving = ref(false)
const error = ref('')
const message = ref('')
let searchSequence = 0
let loadSequence = 0

const currentUserIds = computed(() => new Set(current.value.map((binding) => binding.user_id)))
const currentValidityLimit = computed(() => validityLimits.value.find((item) => item.role_code === props.roleCode))
function isAboveCurrentCeiling(binding: MemberBinding): boolean {
  const limit = currentValidityLimit.value
  if (limit === undefined || limit.assignable === false || limit.unbounded_allowed) return false
  if (limit.max_valid_to === null) return true
  return binding.valid_to === null || binding.valid_to > limit.max_valid_to
}
const selectedUser = computed(() => userOptions.value.find((option) => option.id === selectedUserId.value) ?? null)
const pendingCount = computed(() => pending.value.length)
const canSave = computed(() => props.editable && pending.value.length > 0 && !saving.value)

function parseScope(value: unknown): RoleScopeSummary | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const row = value as PlatformRow
  const mode = rowText(row, 'mode', 'FIXED')
  if (mode !== 'FIXED' && mode !== 'DYNAMIC') return undefined
  const rawAnchors = Array.isArray(row.anchors) ? row.anchors : []
  const anchors = rawAnchors.flatMap<RoleScopeAnchor>((entry) => {
    if (entry === null || typeof entry !== 'object') return []
    const anchor = entry as PlatformRow
    const anchorType = rowText(anchor, 'anchor_type', '')
    if (anchorType === '') return []
    const anchorId = rowNumber(anchor, 'anchor_id')

    return [{ anchor_type: anchorType, anchor_id: anchorId ?? null, label: rowText(anchor, 'label', '') || undefined }]
  })

  return { mode, anchors }
}

function normalizeMember(row: PlatformRow): MemberBinding | null {
  const bindingId = rowText(row, 'binding_id', '')
  const userId = rowNumber(row, 'user_id')
  const authVersion = row.auth_version
  if (bindingId === '' || userId === null || typeof authVersion !== 'number' || !Number.isSafeInteger(authVersion) || authVersion < 1) return null
  return {
    binding_id: bindingId,
    auth_version: authVersion,
    user_id: userId,
    username: rowText(row, 'username', ''),
    display_name: rowText(row, 'display_name', rowText(row, 'username', '')),
    scope: parseScope(row.scope),
    valid_from: rowText(row, 'valid_from', ''),
    valid_to: typeof row.valid_to === 'string' && row.valid_to !== '' ? row.valid_to : null,
    granted_by: rowNumber(row, 'granted_by') ?? null,
    state: rowText(row, 'state', ''),
    user_auth_version: rowNumber(row, 'user_auth_version') ?? null,
  }
}

function normalizeValidityLimit(value: unknown): RoleValidityLimit | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const row = value as PlatformRow
  const roleCode = rowText(row, 'role_code', '')
  const validFrom = rowText(row, 'valid_from', '')
  const maxValidTo = row.max_valid_to
  const unbounded = row.unbounded_allowed
  const assignable = row.assignable
  const reason = row.reason
  if (roleCode === '' || !validDate(validFrom) || !(maxValidTo === null || (typeof maxValidTo === 'string' && validDate(maxValidTo)))) return null
  if (typeof unbounded !== 'boolean' || typeof assignable !== 'boolean' || !(reason === null || typeof reason === 'string')) return null
  if (assignable && !unbounded && maxValidTo === null) return null

  return { role_code: roleCode, valid_from: validFrom, max_valid_to: maxValidTo as string | null, unbounded_allowed: unbounded, assignable, reason: reason as string | null }
}
function memberSnapshotKey(row: MemberBinding): string {
  return `${row.binding_id}:${row.auth_version}`
}

function refreshValidityDrafts(): void {
  for (const key of Object.keys(validityDrafts)) delete validityDrafts[key]
  for (const binding of current.value) {
    validityDrafts[binding.binding_id] = { valid_from: binding.valid_from, valid_to: binding.valid_to ?? '' }
  }
}

async function load(): Promise<void> {
  const request = ++loadSequence
  loading.value = true
  loadError.value = ''
  error.value = ''
  message.value = ''
  pending.value = []
  reason.value = ''
  try {
    const [membersPayload, detailPayload] = await Promise.all([
      resourceGet<unknown>(`/v1/roles/${encodeURIComponent(props.roleCode)}/members`, { valid_from: addValidFrom.value }),
      resourceGet<unknown>(`/v1/roles/${encodeURIComponent(props.roleCode)}`),
    ])
    if (request !== loadSequence || !props.open) return
    const members = (membersPayload && typeof membersPayload === 'object' ? membersPayload : {}) as PlatformRow
    const detail = (detailPayload && typeof detailPayload === 'object' ? detailPayload : {}) as PlatformRow
    expectedRoleVersion.value = rowNumber(members, 'expected_role_version') ?? props.roleVersion
    catalogVersion.value = rowNumber(members, 'catalog_version') ?? 0
    current.value = rowsFrom(membersPayload, 'current').map(normalizeMember).filter((row): row is MemberBinding => row !== null)
    history.value = rowsFrom(membersPayload, 'history').map(normalizeMember).filter((row): row is MemberBinding => row !== null)
    if (current.value.length !== rowsFrom(membersPayload, 'current').length
      || history.value.length !== rowsFrom(membersPayload, 'history').length
      || new Set(current.value.map((row) => row.binding_id)).size !== current.value.length
      || new Set([...current.value, ...history.value].map(memberSnapshotKey)).size !== current.value.length + history.value.length) {
      current.value = []
      history.value = []
      throw new Error('授权数据无法验证，请刷新后重试。')
    }
    roleScope.value = parseScope(detail.scope)
    validityLimits.value = Array.isArray(members.validity_limits)
      ? members.validity_limits.map(normalizeValidityLimit).filter((limit): limit is RoleValidityLimit => limit !== null)
      : []
    const limit = validityLimits.value.find((item) => item.role_code === props.roleCode)
    addValidTo.value = limit?.assignable === false ? '' : (limit?.max_valid_to ?? '')
    refreshValidityDrafts()
  } catch (cause) {
    if (request === loadSequence) loadError.value = errorCopy(cause)
  } finally {
    if (request === loadSequence) loading.value = false
  }
}

async function searchUsers(query: string): Promise<void> {
  if (!props.editable) return
  const request = ++searchSequence
  userSearching.value = true
  try {
    const payload = await resourceGet<unknown>('/v1/users', { q: query.trim(), page: 1, page_size: 20 })
    if (request !== searchSequence) return
    userOptions.value = rowsFrom(payload).map((row) => ({
      id: rowNumber(row, 'id') ?? 0,
      username: rowText(row, 'username', ''),
      display_name: rowText(row, 'display_name', rowText(row, 'username', '')),
      row_version: rowNumber(row, 'row_version') ?? 1,
    })).filter((row) => row.id > 0 && !currentUserIds.value.has(row.id))
  } catch (cause) {
    if (request === searchSequence) error.value = errorCopy(cause)
  } finally {
    if (request === searchSequence) userSearching.value = false
  }
}

function validDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function validWindow(validFrom: string, validTo: string): boolean {
  return validDate(validFrom) && (validTo === '' || (validDate(validTo) && validTo > validFrom))
}

const anchorLabels: Record<string, string> = {
  ORG_UNIT: '部门', ORG_SUBTREE: '部门及子部门', CASE: '审批事项', PAYROLL_RUN: '薪资批次', COMPANY: '全公司', SELF: '本人', MANAGED: '直属团队',
}
function scopeSummary(scope: RoleScopeSummary | undefined): string {
  if (scope === undefined) return '范围由角色定义'
  const anchors = scope.anchors ?? []
  if (anchors.length === 0) return '全公司'

  return anchors.map((anchor) => {
    const type = anchorLabels[anchor.anchor_type] ?? anchor.anchor_type
    if (anchor.anchor_type === 'CASE' && (anchor.anchor_id === null || anchor.anchor_id === undefined)) return `${type} · 按当前待办`
    if (anchor.anchor_type === 'PAYROLL_RUN' && (anchor.anchor_id === null || anchor.anchor_id === undefined)) return `${type} · 按当前批次成员`

    return anchor.anchor_id === null || anchor.anchor_id === undefined ? type : `${type} · ${anchor.label ?? `#${anchor.anchor_id}`}`
  }).join('；')
}

function addMember(): void {
  error.value = ''
  message.value = ''
  const user = selectedUser.value
  if (user === null) {
    error.value = '请选择要添加的用户账号。'
    return
  }
  const limit = currentValidityLimit.value
  if (limit === undefined) {
    error.value = '无法确认该角色的可授予期限，请刷新后重试。'
    return
  }
  if (limit.assignable === false) {
    error.value = limit.reason ?? '当前账号不能授予该角色。'
    return
  }
  if (!limit.unbounded_allowed && limit.max_valid_to === null) {
    error.value = '无法确认该角色的可授予期限，请刷新后重试。'
    return
  }
  if (!limit.unbounded_allowed && addValidTo.value === '') {
    error.value = '该角色必须填写明确的截止日期。'
    return
  }
  if (limit.max_valid_to !== null && (addValidTo.value === '' || addValidTo.value > limit.max_valid_to)) {
    error.value = `授权有效期不能超过当前账号可授予的上限（${limit.max_valid_to}）。`
    return
  }
  if (!validWindow(addValidFrom.value, addValidTo.value)) {
    error.value = '有效期必须使用 YYYY-MM-DD，且截止日期必须晚于起始日期。'
    return
  }
  pending.value.push({
    user_id: user.id,
    expected_user_version: user.row_version,
    operation: 'UPSERT',
    valid_from: addValidFrom.value,
    valid_to: addValidTo.value === '' ? null : addValidTo.value,
  })
  selectedUserId.value = null
  addValidFrom.value = todayUtc
  addValidTo.value = validityLimits.value.find((item) => item.role_code === props.roleCode)?.max_valid_to ?? ''
}

function queueRevoke(binding: MemberBinding): void {
  error.value = ''
  if (binding.user_auth_version === null) {
    error.value = '该成员账号版本不可用，请刷新后重试。'
    return
  }
  pending.value = pending.value.filter((change) => change.binding_id !== binding.binding_id)
  pending.value.push({
    user_id: binding.user_id,
    expected_user_version: binding.user_auth_version,
    operation: 'REVOKE',
    binding_id: binding.binding_id,
  })
}

function queueValidityUpdate(binding: MemberBinding): void {
  error.value = ''
  const draft = validityDrafts[binding.binding_id]
  if (draft === undefined || binding.user_auth_version === null) return
  if (!validWindow(draft.valid_from, draft.valid_to)) {
    error.value = '有效期必须使用 YYYY-MM-DD，且截止日期必须晚于起始日期。'
    return
  }
  pending.value = pending.value.filter((change) => change.binding_id !== binding.binding_id)
  pending.value.push({
    user_id: binding.user_id,
    expected_user_version: binding.user_auth_version,
    operation: 'UPSERT',
    binding_id: binding.binding_id,
    valid_from: draft.valid_from,
    valid_to: draft.valid_to === '' ? null : draft.valid_to,
  })
}

function removePending(index: number): void {
  pending.value.splice(index, 1)
}

function userLabel(user: UserOption): string {
  return `${user.display_name}（${user.username}）`
}

function changeLabel(change: MemberChange): string {
  const user = current.value.find((binding) => binding.user_id === change.user_id)
  return `${user?.display_name || user?.username || `#${change.user_id}`} · ${change.operation === 'REVOKE' ? '撤销' : change.binding_id ? '修改有效期' : '新增'}`
}

function memberRejectionCopy(cause: unknown): string {
  const requestId = cause instanceof ApiError ? cause.requestId : null
  const suffix = requestId === null ? '' : `（请求编号：${requestId}）`
  if (!(cause instanceof ApiError)) return `操作未完成，请稍后重试。${suffix}`
  const reason = cause.serverReason
  if (reason === 'PRIVILEGE_ESCALATION_FORBIDDEN') return `本次角色成员变更超出当前账号可授予的上限：${cause.message}${suffix}`
  if (reason === 'VALIDITY_NOT_COVERED') return `授权有效期不能超过当前账号自身的授权有效期。${suffix}`
  if (reason === 'ANCHOR_NOT_COVERED') return `授权范围不能超过当前账号自身可授予的范围。${suffix}`
  if (reason === 'FIELD_PROFILE_NOT_COVERED') return `授权字段档位不能超过当前账号自身的字段上限。${suffix}`
  if (reason === 'USER_VERSION_CONFLICT') return `成员账号已变化，请刷新后重试。${suffix}`
  if (reason === 'ROLE_VERSION_CONFLICT') return `角色定义已变化，请刷新后重试。${suffix}`

  return `${errorCopy(cause)}${suffix}`
}

async function save(): Promise<void> {
  error.value = ''
  message.value = ''
  if (!props.editable || pending.value.length === 0) {
    error.value = '没有需要保存的成员变更。'
    ElMessage.error(error.value)
    return
  }
  if (reason.value.trim().length < 3) {
    error.value = '请填写至少 3 个字符的变更原因。'
    ElMessage.error(error.value)
    return
  }
  saving.value = true
  try {
    await resourcePost(`/v1/roles/${encodeURIComponent(props.roleCode)}/member-changes`, {
      expected_role_version: expectedRoleVersion.value,
      catalog_version: catalogVersion.value,
      reason: reason.value.trim(),
      changes: pending.value,
    }, { idempotencyKey: nextIdempotencyKey(`role-members-${props.roleCode}`) })
    message.value = '角色成员变更已原子保存。'
    emit('saved')
    await load()
  } catch (cause) {
    error.value = memberRejectionCopy(cause)
    ElMessage.error(error.value)
  } finally {
    saving.value = false
  }
}

function close(): void {
  if (!saving.value) emit('update:open', false)
}

function setValidity(bindingId: string, field: 'valid_from' | 'valid_to', value: string | null): void {
  const currentDraft = validityDrafts[bindingId] ?? { valid_from: '', valid_to: '' }
  validityDrafts[bindingId] = { ...currentDraft, [field]: value ?? '' }
}

watch(addValidFrom, () => {
  if (props.open) void load()
})
watch(() => [props.open, props.roleCode] as const, ([open]) => {
  if (open) void load()
  else loadSequence += 1
}, { immediate: true })
</script>

<template>
  <FormDrawer :model-value="props.open" title="角色成员" size="lg" :confirm-loading="saving" @update:model-value="close">
    <section class="role-members-drawer" data-testid="role-members-drawer">
      <header class="role-members-drawer__summary">
        <div>
          <h2>{{ props.roleName }} <code>{{ props.roleCode }}</code></h2>
          <p class="muted">角色版本 {{ expectedRoleVersion }} · 目录版本 {{ catalogVersion }} · 当前成员 {{ current.length }} 人</p>
        </div>
        <span class="plain-chip">{{ current.length }} 当前 / {{ history.length }} 历史</span>
      </header>

      <p v-if="loadError" class="inline-error" role="alert">{{ loadError }}</p>
      <p v-if="currentValidityLimit?.assignable === false" class="inline-warning" role="alert" data-testid="member-validity-limit">
        当前账号不能授予该角色：{{ currentValidityLimit.reason ?? '超出可授予范围' }}。
      </p>
      <p v-if="error" class="inline-error" role="alert" data-testid="role-members-error">{{ error }}</p>
      <p v-if="message" class="inline-success" role="status">{{ message }}</p>
      <section v-if="!loadError && props.editable" class="role-members-drawer__add panel">
        <div class="panel__header"><h3 class="panel__title">添加成员</h3></div>
        <div class="panel__body role-members-drawer__add-grid">
          <BusinessField label="用户账号" prop="user">
            <el-select
              v-model="selectedUserId"
              filterable
              remote
              clearable
              :remote-method="searchUsers"
              :loading="userSearching"
              placeholder="输入账号、显示名称或邮箱搜索"
              data-testid="member-user-search"
            >
              <el-option v-for="user in userOptions" :key="user.id" :value="user.id" :label="userLabel(user)" />
            </el-select>
          </BusinessField>
          <BusinessField label="生效日期" prop="valid_from">
            <el-date-picker v-model="addValidFrom" type="date" value-format="YYYY-MM-DD" data-testid="member-add-from" />
          </BusinessField>
          <BusinessField label="截止日期（不含）" prop="valid_to">
            <el-date-picker v-model="addValidTo" type="date" value-format="YYYY-MM-DD" clearable data-testid="member-add-to" />
          </BusinessField>
          <BusinessField label="业务范围" prop="scope">
            <div class="role-members-drawer__scope-summary" data-testid="member-scope-summary">
              <span>{{ scopeSummary(roleScope) }}</span>
              <span class="muted small">范围由角色定义维护。</span>
            </div>
          </BusinessField>
          <div class="role-members-drawer__add-action">
            <el-button type="primary" data-testid="member-add" :disabled="currentValidityLimit?.assignable === false" @click="addMember">加入待保存变更</el-button>
          </div>
        </div>
      </section>

      <section class="panel">
        <div class="panel__header"><h3 class="panel__title">当前成员</h3><span class="plain-chip">待保存 {{ pendingCount }} 项</span></div>
        <div class="panel__body">
          <p v-if="loading" role="status">正在读取角色成员…</p>
          <p v-else-if="current.length === 0" class="muted">该角色当前没有成员。</p>
          <el-table v-else :data="current" row-key="binding_id" table-layout="fixed" aria-label="当前角色成员">
            <el-table-column label="用户账号" min-width="180">
              <template #default="{ row }"><strong>{{ row.display_name }}</strong><p class="muted small">{{ row.username }} · #{{ row.user_id }}</p></template>
            </el-table-column>
            <el-table-column label="范围" min-width="180">
              <template #default="{ row }">
                <span class="scope-summary-text">{{ scopeSummary(row.scope) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="有效期" min-width="210">
              <template #default="{ row }">
                <div class="role-member-validity">
                  <el-date-picker :model-value="validityDrafts[row.binding_id]?.valid_from ?? row.valid_from" type="date" value-format="YYYY-MM-DD" :disabled="!props.editable" :data-testid="`member-from-${row.binding_id}`" @update:model-value="setValidity(row.binding_id, 'valid_from', $event)" />
                  <el-date-picker :model-value="validityDrafts[row.binding_id]?.valid_to ?? row.valid_to ?? ''" type="date" value-format="YYYY-MM-DD" clearable :disabled="!props.editable" :data-testid="`member-to-${row.binding_id}`" @update:model-value="setValidity(row.binding_id, 'valid_to', $event)" />
                  <span v-if="isAboveCurrentCeiling(row as MemberBinding)" class="inline-warning" :data-testid="`member-over-ceiling-${String(row.binding_id)}`">
                    该日期高于当前账号可授予的上限；原样保存不会扩大权限，修改前请先获得更高上限。
                  </span>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="授予人" width="110"><template #default="{ row }">{{ row.granted_by ?? '—' }}</template></el-table-column>
            <el-table-column v-if="props.editable" label="操作" width="170">
              <template #default="{ row }">
                <el-button link data-testid="member-update-validity" @click="queueValidityUpdate(row as MemberBinding)">更新有效期</el-button>
                <el-button link type="danger" :data-testid="`member-revoke-${String(row.binding_id)}`" @click="queueRevoke(row as MemberBinding)">撤销</el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </section>

      <section v-if="pending.length > 0" class="panel" data-testid="member-pending">
        <div class="panel__header"><h3 class="panel__title">待保存变更</h3><span class="plain-chip">{{ pendingCount }} 项</span></div>
        <div class="panel__body role-members-drawer__pending">
          <div v-for="(change, index) in pending" :key="`${change.user_id}-${change.binding_id ?? index}`" class="role-members-drawer__pending-row">
            <div>
              <span>{{ changeLabel(change) }}</span>
              <p v-if="change.operation === 'UPSERT'" class="muted small" data-testid="member-pending-validity">
                {{ change.valid_from }} 至 {{ change.valid_to || '长期有效' }}（UTC，截止不含）
              </p>
            </div>
            <el-button link type="danger" @click="removePending(index)">移除</el-button>
          </div>
          <BusinessField label="变更原因" prop="reason">
            <el-input v-model="reason" maxlength="255" data-testid="member-reason" />
          </BusinessField>
        </div>
      </section>

      <el-collapse v-if="history.length > 0">
        <el-collapse-item :title="`历史成员（${history.length}）`">
          <el-table :data="history" :row-key="memberSnapshotKey" table-layout="fixed" aria-label="历史角色成员">
            <el-table-column prop="username" label="用户账号" min-width="160" />
            <el-table-column prop="valid_from" label="起始日" width="120" />
            <el-table-column prop="valid_to" label="截止日" width="120" />
            <el-table-column prop="state" label="状态" width="100" />
          </el-table>
        </el-collapse-item>
      </el-collapse>
    </section>
    <template #footer>
      <div class="form-drawer__footer">
        <el-button :disabled="saving" @click="close">关闭</el-button>
        <el-button v-if="props.editable" type="primary" :loading="saving" :disabled="!canSave" data-testid="member-save" @click="save">保存成员变更</el-button>
      </div>
    </template>
  </FormDrawer>
</template>

<style scoped>
.role-members-drawer { display: grid; gap: 16px; min-width: 0; }
.role-members-drawer__summary { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
.role-members-drawer__summary h2 { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; margin: 0; font-size: 16px; }
.role-members-drawer__summary p { margin: 4px 0 0; }
.role-members-drawer__add-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.role-members-drawer__scope-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.role-members-drawer__add-action { display: flex; align-items: flex-end; }
.role-members-drawer__pending { display: grid; gap: 10px; }
.role-members-drawer__pending-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.role-member-validity { display: grid; gap: 6px; }
@media (max-width: 839px) { .role-members-drawer__add-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
