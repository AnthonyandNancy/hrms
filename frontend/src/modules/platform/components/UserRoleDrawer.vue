<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { ApiError, errorCopy } from '@/api/errors'
import { resourceGet, resourcePut } from '@/api/resourceClient'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import { requestIdFromError } from '@/utils/renderErrors'

/** Scope is a role property; the binding only carries the relationship. */
export type RoleScopeAnchor = { anchor_type: string; anchor_id?: number | null; label?: string }
export type RoleScopeSummary = { mode: 'FIXED' | 'DYNAMIC'; anchors?: RoleScopeAnchor[] }
export type UserRoleRow = {
  binding_id?: string
  auth_version?: number
  role_code: string
  role_name?: string | null
  state?: string
  scope?: RoleScopeSummary
  valid_from?: string | null
  valid_to?: string | null
  granted_by?: number | null
  reason?: string | null
  source?: string
  row_version?: number
}
export type RoleChoice = {
  code: string
  name: string
  status?: 'DRAFT' | 'ACTIVE' | 'DISABLED' | 'RETIRED'
  assignable?: boolean
  unassignable_reason?: string
  scope?: RoleScopeSummary
  is_template?: boolean
  page_count?: number
}
export type RoleValidityLimit = {
  role_code: string
  valid_from: string
  max_valid_to: string | null
  unbounded_allowed: boolean
  assignable: boolean
  reason: string | null
}
type DraftBinding = {
  renderKey: string
  binding_id?: string
  role_code: string
  role_name?: string | null
  valid_from: string
  valid_to: string | null
  original_valid_from?: string | null
  original_valid_to?: string | null
  original_valid_from_input?: string
  original_valid_to_input?: string | null
}
const props = withDefaults(defineProps<{
  modelValue: boolean
  userId: number | null
  username: string
  roleChoices?: RoleChoice[]
  roleChoicesLoading?: boolean
  roleChoicesPermissionDenied?: boolean
}>(), { roleChoices: () => [], roleChoicesLoading: false, roleChoicesPermissionDenied: false })
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; saved: [] }>()
const rows = ref<UserRoleRow[]>([])
const history = ref<UserRoleRow[]>([])
const draft = ref<DraftBinding[]>([])
const todayUtc = new Date().toISOString().slice(0, 10)
const selectedRoles = ref<string[]>([])
const validityLimits = ref<RoleValidityLimit[]>([])
const validityStart = ref(todayUtc)
const expectedVersion = ref<number | null>(null)
const catalogVersion = ref<number | null>(null)
const displayName = ref('')
const reason = ref('')
const loadError = ref('')
const actionError = ref('')
const submitting = ref(false)
const sodConfirmationOpen = ref(false)
const sodRisks = ref<Array<{ pair?: unknown; kind?: unknown }>>([])
let pendingRetry: { idempotencyKey: string; payload: Record<string, unknown> } | null = null
const loading = ref(false)
const loadFailed = ref(false)
let requestGeneration = 0
let nextDraftKey = 0
function formatStrictDate(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ''
}
function historyDate(value: string | null | undefined): string {
  return value ? formatStrictDate(value) || '日期不可用' : '未设'
}
class BindingDtoError extends Error {
  constructor() { super('授权数据无法验证，请刷新后重试。') }
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function isStrictDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(5, 7))
  const day = Number(value.slice(8, 10))
  const daysInMonth = month === 2 ? ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28) : ([4, 6, 9, 11].includes(month) ? 30 : 31)
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth
}
function isScope(value: unknown): value is RoleScopeSummary {
  if (!isRecord(value) || (value.mode !== 'FIXED' && value.mode !== 'DYNAMIC')) return false
  if (value.anchors === undefined) return true
  if (!Array.isArray(value.anchors)) return false

  return value.anchors.every((anchor) => isRecord(anchor)
    && typeof anchor.anchor_type === 'string'
    && (anchor.anchor_id === undefined || anchor.anchor_id === null || (typeof anchor.anchor_id === 'number' && Number.isSafeInteger(anchor.anchor_id) && anchor.anchor_id > 0))
    && (anchor.label === undefined || typeof anchor.label === 'string'))
}
function isBindingRow(value: unknown): value is UserRoleRow {
  const allowed = ['binding_id', 'auth_version', 'role_code', 'role_name', 'state', 'scope', 'valid_from', 'valid_to', 'granted_by', 'reason', 'source', 'row_version']
  if (!isRecord(value) || Object.keys(value).some((key) => !allowed.includes(key))
    || typeof value.binding_id !== 'string' || value.binding_id.trim() === ''
    || typeof value.auth_version !== 'number' || !Number.isSafeInteger(value.auth_version) || value.auth_version < 1
    || typeof value.role_code !== 'string' || value.role_code.trim() === ''
    || typeof value.role_name !== 'string' || value.role_name.trim() === ''
    || !(value.granted_by === null || (typeof value.granted_by === 'number' && Number.isSafeInteger(value.granted_by) && value.granted_by > 0))
    || typeof value.reason !== 'string' || typeof value.state !== 'string' || value.state.trim() === ''
    || !isScope(value.scope)
    || value.source !== 'USER_ROLE' || typeof value.row_version !== 'number' || !Number.isSafeInteger(value.row_version) || value.row_version < 0) return false
  if (!isStrictDate(value.valid_from) || !(value.valid_to === null || isStrictDate(value.valid_to))) return false

  return !(value.valid_to !== null && (value.valid_to as string) <= (value.valid_from as string))
}
function bindingSnapshotKey(row: UserRoleRow): string {
  return `${row.binding_id}:${row.auth_version}`
}
function parseValidityLimit(value: unknown): RoleValidityLimit | null {
  if (!isRecord(value)) return null
  const keys = ['role_code', 'valid_from', 'max_valid_to', 'unbounded_allowed', 'assignable', 'reason']
  if (Object.keys(value).some((key) => !keys.includes(key))) return null
  if (typeof value.role_code !== 'string' || value.role_code.trim() === '') return null
  if (!isStrictDate(value.valid_from)) return null
  if (!(value.max_valid_to === null || isStrictDate(value.max_valid_to))) return null
  if (typeof value.unbounded_allowed !== 'boolean' || typeof value.assignable !== 'boolean') return null
  if (!(value.reason === null || (typeof value.reason === 'string' && value.reason.trim() !== ''))) return null
  if (value.assignable && !value.unbounded_allowed && value.max_valid_to === null) return null
  return value as RoleValidityLimit
}
function parseBindingResponse(value: unknown, userId: number): { displayName: string; expectedVersion: number; catalogVersion: number; current: UserRoleRow[]; history: UserRoleRow[]; validityLimits: RoleValidityLimit[] } {
  if (!isRecord(value) || !isRecord(value.user) || Object.keys(value).some((key) => !['user', 'expected_version', 'catalog_version', 'current', 'history', 'validity_limits'].includes(key))) throw new BindingDtoError()
  const user = value.user
  if (Object.keys(user).some((key) => !['id', 'username', 'display_name'].includes(key))) throw new BindingDtoError()
  if (typeof user.id !== 'number' || !Number.isSafeInteger(user.id) || user.id !== userId || typeof user.username !== 'string' || user.username.trim() === '' || typeof user.display_name !== 'string' || user.display_name.trim() === '') throw new BindingDtoError()
  if (typeof value.expected_version !== 'number' || !Number.isSafeInteger(value.expected_version) || value.expected_version < 1 || typeof value.catalog_version !== 'number' || !Number.isSafeInteger(value.catalog_version) || value.catalog_version < 0) throw new BindingDtoError()
  if (!Array.isArray(value.current) || !Array.isArray(value.history) || !value.current.every(isBindingRow) || !value.history.every(isBindingRow)) throw new BindingDtoError()
  const limits = Array.isArray(value.validity_limits) ? value.validity_limits.map(parseValidityLimit) : []
  if (limits.some((limit) => limit === null)) throw new BindingDtoError()
  const current = value.current as UserRoleRow[]
  const history = value.history as UserRoleRow[]
  const allRows = [...current, ...history]
  if (new Set(current.map((row) => row.binding_id)).size !== current.length
    || new Set(allRows.map(bindingSnapshotKey)).size !== allRows.length) throw new BindingDtoError()

  return { displayName: user.display_name, expectedVersion: Number(value.expected_version), catalogVersion: Number(value.catalog_version), current, history, validityLimits: limits as RoleValidityLimit[] }
}
function utcMillis(value: string): number | null {
  if (!isStrictDate(value)) return null

  return Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10)))
}
function validUtcDateTime(value: string): boolean { return utcMillis(value) !== null }
function effectiveMillis(binding: DraftBinding, field: 'valid_from' | 'valid_to'): number | null {
  const input = binding[field]
  const originalInput = binding[field === 'valid_from' ? 'original_valid_from_input' : 'original_valid_to_input']
  const originalValue = binding[field === 'valid_from' ? 'original_valid_from' : 'original_valid_to']
  if (input === originalInput && originalValue) {
    const originalMillis = Date.parse(originalValue)

    return Number.isFinite(originalMillis) ? originalMillis : null
  }
  if (input === null || input === '') return null

  return utcMillis(input)
}
function toApiDate(value: string): string {
  if (utcMillis(value) === null) throw new Error('请输入有效的 YYYY-MM-DD 日期。')

  return value
}
const added = computed(() => draft.value.filter((item) => !item.binding_id))
const removed = computed(() => rows.value.filter((row) => !draft.value.some((item) => item.binding_id === row.binding_id)))
const hasChanges = computed(() => JSON.stringify(draft.value) !== JSON.stringify(rows.value.map(toDraft)))
function toDraft(row: UserRoleRow): DraftBinding {
  const validFromInput = row.valid_from ? formatStrictDate(row.valid_from) : todayUtc
  const validToInput = row.valid_to ? formatStrictDate(row.valid_to) : null

  return {
    renderKey: row.binding_id ?? bindingSnapshotKey(row),
    ...(row.binding_id ? { binding_id: row.binding_id } : {}), role_code: row.role_code,
    role_name: row.role_name,
    valid_from: validFromInput,
    valid_to: validToInput,
    original_valid_from: row.valid_from ?? null,
    original_valid_to: row.valid_to ?? null,
    original_valid_from_input: validFromInput,
    original_valid_to_input: validToInput,
  }
}
function setRows(value: UserRoleRow[]): void {
  rows.value = value.map((row) => ({ ...row }))
  draft.value = rows.value.map(toDraft)
}
async function loadBindings(): Promise<void> {
  const userId = props.userId
  if (userId === null || !props.modelValue) return
  const generation = ++requestGeneration
  loading.value = true
  loadFailed.value = false
  loadError.value = ''
  try {
    const response = await resourceGet<unknown>(`/v1/users/${userId}/role-bindings`, { valid_from: validityStart.value })
    const parsed = parseBindingResponse(response, userId)
    if (generation !== requestGeneration || !props.modelValue || props.userId !== userId) return
    displayName.value = parsed.displayName
    expectedVersion.value = parsed.expectedVersion
    catalogVersion.value = parsed.catalogVersion
    history.value = parsed.history
    validityLimits.value = parsed.validityLimits
    setRows(parsed.current)
  } catch (cause) {
    if (generation !== requestGeneration || !props.modelValue || props.userId !== userId) return
    rows.value = []
    history.value = []
    draft.value = []
    validityLimits.value = []
    expectedVersion.value = null
    catalogVersion.value = null
    loadFailed.value = true
    loadError.value = cause instanceof BindingDtoError ? '授权数据无法验证，请刷新后重试。' : errorCopy(cause)
    ElMessage.error(loadError.value)
  } finally {
    if (generation === requestGeneration) loading.value = false
  }
}
function reset(): void {
  validityStart.value = todayUtc
  requestGeneration += 1
  loading.value = false
  loadFailed.value = false
  expectedVersion.value = null
  catalogVersion.value = null
  rows.value = []
  history.value = []
  validityLimits.value = []
  draft.value = []
  selectedRoles.value = []
  reason.value = ''
  loadError.value = ''
  actionError.value = ''
  displayName.value = props.username
  void loadBindings()
}
watch(validityStart, () => {
  if (props.modelValue && props.userId !== null) void loadBindings()
})
watch(() => [props.modelValue, props.userId] as const, ([open]) => {
  if (open) {
    reset()
  } else {
    requestGeneration += 1
    loading.value = false
  }
}, { immediate: true })
function fail(message: string): void {
  actionError.value = message
  ElMessage.error(message)
}
function roleLabel(code: string, publishedName?: string | null): string {
  const name = publishedName?.trim() || props.roleChoices.find((item) => item.code === code)?.name

  return name && name !== code ? `${name}（${code}）` : code
}
function historyStatus(item: UserRoleRow): string {
  const role = props.roleChoices.find((candidate) => candidate.code === item.role_code)
  const roleMissing = role === undefined || role.status !== 'ACTIVE'
  const oldGeneration = typeof item.auth_version === 'number' && expectedVersion.value !== null
  const parts: string[] = []
  if (roleMissing) parts.push('角色缺失或已停用')
  if (oldGeneration) parts.push(`历史授权版本 ${item.auth_version}`)
  return parts.join(' · ')
}
function validityLimitFor(roleCode: string): RoleValidityLimit | undefined {
  return validityLimits.value.find((item) => item.role_code === roleCode)
}
function isAboveCurrentCeiling(row: DraftBinding): boolean {
  const limit = validityLimitFor(row.role_code)
  if (limit === undefined || limit.assignable === false || limit.unbounded_allowed) return false
  if (limit.max_valid_to === null) return true
  return row.valid_to === null || row.valid_to > limit.max_valid_to
}
function queueSelectedRoles(): void {
  if (submitting.value || loading.value || loadFailed.value) return
  const pending = [...selectedRoles.value]
  selectedRoles.value = []
  for (const code of pending) {
    const role = props.roleChoices.find((item) => item.code === code)
    if (role === undefined) continue
    if (role.assignable === false) {
      fail(role.unassignable_reason ?? `角色“${role.name}”当前不可分配。`)
      continue
    }
    // A second live window for the same role is rejected by the service, so
    // the drawer reuses the existing row instead of creating a duplicate.
    if (draft.value.some((item) => item.role_code === code)) {
      fail(`角色“${role.name}”已生效，请直接修改其有效期。`)
      continue
    }
    const limit = validityLimitFor(code)
    if (limit === undefined) {
      fail('无法确认该角色的可授予期限，请刷新后重试。')
      continue
    }
    if (limit.assignable === false) {
      fail(limit.reason ?? `角色“${role.name}”超出当前可授予期限。`)
      continue
    }
    if (!limit.unbounded_allowed && limit.max_valid_to === null) {
      fail('无法确认该角色的可授予期限，请刷新后重试。')
      continue
    }
    draft.value.push({ renderKey: 'draft-' + ++nextDraftKey, role_code: code, role_name: role.name, valid_from: validityStart.value, valid_to: limit.max_valid_to })
  }
}
function setBindingStart(row: DraftBinding, value: string | null): void {
  row.valid_from = value ?? ''
  validityStart.value = row.valid_from || todayUtc
}
function removeBinding(index: number): void {
  draft.value.splice(index, 1)
}
function roleOptionDisabled(role: RoleChoice): boolean {
  return role.assignable === false
}
function roleOptionReason(role: RoleChoice): string {
  return role.unassignable_reason ?? ''
}
function hasOverlap(bindings: DraftBinding[]): boolean {
  for (let index = 0; index < bindings.length; index += 1) {
    const item = bindings[index]!
    for (let otherIndex = index + 1; otherIndex < bindings.length; otherIndex += 1) {
      const other = bindings[otherIndex]!
      if (item.role_code !== other.role_code) continue
      const itemStart = effectiveMillis(item, 'valid_from')
      const otherStart = effectiveMillis(other, 'valid_from')
      const itemEnd = item.valid_to ? effectiveMillis(item, 'valid_to') : Infinity
      const otherEnd = other.valid_to ? effectiveMillis(other, 'valid_to') : Infinity
      if (itemStart === null || otherStart === null || itemEnd === null || otherEnd === null) continue
      if (itemStart < otherEnd && otherStart < itemEnd) return true
    }
  }

  return false
}
function close(): void { if (!submitting.value) emit('update:modelValue', false) }
function buildPayload(): Record<string, unknown> {
  return {
    expected_version: expectedVersion.value,
    catalog_version: catalogVersion.value,
    bindings: draft.value.map((item) => ({
      ...(item.binding_id ? { binding_id: item.binding_id } : {}),
      role_code: item.role_code,
      valid_from: item.binding_id && item.valid_from === item.original_valid_from_input && item.original_valid_from !== null && item.original_valid_from !== undefined
        ? item.original_valid_from
        : toApiDate(item.valid_from),
      valid_to: item.valid_to === item.original_valid_to_input
        ? item.original_valid_to ?? null
        : item.valid_to ? toApiDate(item.valid_to) : null,
    })),
    reason: reason.value.trim(),
    acknowledge_sod_risk: false,
  }
}
const fieldLabels: Record<string, string> = {
  bindings: '角色绑定',
  expected_version: '用户版本',
  catalog_version: '权限目录版本',
  reason: '变更原因',
}
function fieldSummary(cause: ApiError): string {
  const fields = cause.details.fields
  if (!isRecord(fields)) return ''
  const labels = Object.keys(fields).map((path) => {
    const [root = path, index] = path.split('.')
    if (root === 'bindings' && index !== undefined && /^\d+$/.test(index)) return `第 ${Number(index) + 1} 条绑定`

    return fieldLabels[root] ?? root
  })

  return labels.length === 0 ? '' : `需检查：${[...new Set(labels)].join('、')}。`
}
function rejectionCopy(cause: unknown): string {
  const requestId = requestIdFromError(cause)
  const suffix = requestId === null ? '' : `（请求编号：${requestId}）`
  if (!(cause instanceof ApiError)) return `操作未完成，请稍后重试。${suffix}`
  if (cause.serverReason === 'PRIVILEGE_ESCALATION_FORBIDDEN') return `本次角色分配超出当前账号可授予的上限：${cause.message}${suffix}`
  if (cause.serverReason === 'SUPER_ADMIN_GRANT_FORBIDDEN') return `只有现有超级管理员可以授予超级管理员角色。${suffix}`
  if (cause.serverReason === 'VALIDITY_NOT_COVERED') return `授权有效期不能超过当前账号自身的授权有效期。${suffix}`
  if (cause.serverReason === 'ANCHOR_NOT_COVERED') return `授权范围不能超过当前账号自身可授予的范围。${suffix}`
  if (cause.serverReason === 'FIELD_PROFILE_NOT_COVERED') return `授权字段档位不能超过当前账号自身的字段上限。${suffix}`
  if (cause.serverReason === 'ROLE_HAS_NO_GRANTS') return `该角色没有可授予的权限，暂时不能分配。${suffix}`
  if (cause.serverReason === 'BINDING_OVERLAP') return `该角色已存在有效期重叠的分配，请调整有效期或先撤销原分配。${suffix}`
  if (cause.serverReason === 'ROLE_INACTIVE') return `所选角色已停用或已过期，请刷新角色列表。${suffix}`
  if (cause.serverReason === 'ROLE_VERSION_CONFLICT' || cause.serverReason === 'STALE_CATALOG') return `角色或权限目录已变更，请刷新后重试。${suffix}`
  if (cause.serverReason === 'SOD_RISK_NOT_ACKNOWLEDGED') return `本次分配存在职责分离风险，需要确认后才能保存。${suffix}`
  if (cause.code === 'CONFLICT') return `用户授权已发生变化，请刷新后重试。${suffix}`
  if (cause.code === 'FORBIDDEN') return `你没有执行此操作的权限。如确需访问，请提交授权申请。${suffix}`
  if (cause.code === 'NETWORK_ERROR') return `网络连接失败，请检查网络后重试。${suffix}`
  if (cause.code === 'INTERNAL' || cause.code === 'SERVICE_UNAVAILABLE' || cause.status >= 500) return `系统暂时无法完成该操作，请稍后重试并联系管理员。${suffix}`
  if (cause.code === 'VALIDATION_FAILED') return `提交内容未通过校验，请检查标记的字段。${fieldSummary(cause)}${suffix}`

  return `${errorCopy(cause)}${suffix}`
}
function riskLabel(risk: { pair?: unknown; kind?: unknown }): string {
  const pair = Array.isArray(risk.pair) ? risk.pair.map((value) => String(value)).join(' 与 ') : ''
  const kind = risk.kind === 'CUMULATIVE' ? '累积职责冲突' : '职责分离风险'

  return pair === '' ? kind : `${kind}：${pair}`
}
function requiresSodConfirmation(cause: unknown): cause is ApiError {
  return cause instanceof ApiError
    && cause.status === 422
    && cause.code === 'VALIDATION_FAILED'
    && cause.serverReason === 'SOD_RISK_NOT_ACKNOWLEDGED'
}

async function submitReplacement(
  payload: Record<string, unknown>,
  idempotencyKey: string,
  offerSodConfirmation = false,
): Promise<void> {
  await resourcePut(`/v1/users/${props.userId}/role-bindings`, payload, offerSodConfirmation
    ? { idempotencyKey, suppressErrorToast: requiresSodConfirmation }
    : { idempotencyKey })
  emit('saved')
  emit('update:modelValue', false)
}
async function save(): Promise<void> {
  if (submitting.value) return
  actionError.value = ''
  if (!hasChanges.value) { fail('没有需要保存的授权变更。'); return }
  if (reason.value.trim().length < 3) { fail('请填写至少 3 个字符的变更原因。'); return }
  if (props.userId === null || expectedVersion.value === null || catalogVersion.value === null || loadFailed.value || loading.value) { fail('授权数据尚未验证，请刷新后重试。'); return }
  if (draft.value.some((item) => !validUtcDateTime(item.valid_from) || (item.valid_to !== null && item.valid_to !== '' && !validUtcDateTime(item.valid_to)))) { fail('请输入有效的 YYYY-MM-DD 日期。'); return }
  if (draft.value.some((item) => {
    if (!item.valid_to || item.valid_to === '') return false
    const startsAt = effectiveMillis(item, 'valid_from')
    const endsAt = effectiveMillis(item, 'valid_to')

    return startsAt === null || endsAt === null || endsAt <= startsAt
  })) { fail('有效期截止日期必须晚于起始日期。'); return }
  if (hasOverlap(draft.value)) { fail('同一角色的有效期不能重叠。'); return }
  const payload = buildPayload()
  const idempotencyKey = `user-role-bindings-${props.userId}-${Date.now()}`
  submitting.value = true
  try {
    await submitReplacement(payload, idempotencyKey, true)
  } catch (cause) {
    if (requiresSodConfirmation(cause)) {
      sodRisks.value = Array.isArray(cause.details.risks) ? cause.details.risks as Array<{ pair?: unknown; kind?: unknown }> : []
      pendingRetry = { idempotencyKey, payload: { ...payload } }
      sodConfirmationOpen.value = true
      actionError.value = ''
    } else {
      fail(rejectionCopy(cause))
    }
  } finally { submitting.value = false }
}
async function confirmSodRisk(): Promise<void> {
  const retry = pendingRetry
  if (retry === null || submitting.value) return
  submitting.value = true
  try {
    await submitReplacement({ ...retry.payload, acknowledge_sod_risk: true }, retry.idempotencyKey)
    sodConfirmationOpen.value = false
    sodRisks.value = []
    pendingRetry = null
  } catch (cause) {
    fail(rejectionCopy(cause))
    sodConfirmationOpen.value = false
  } finally { submitting.value = false }
}
</script>

<template>
  <FormDrawer
    :model-value="props.modelValue"
    :title="`分配角色 · ${displayName || props.username}`"
    size="lg"
    :confirm-loading="submitting"
    :confirm-disabled="loading || loadFailed || expectedVersion === null || catalogVersion === null"
    @update:model-value="close"
    @confirm="save"
  >
    <div class="user-role-drawer" data-testid="user-role-drawer">
      <p v-if="loading" class="muted">正在读取授权…</p>
      <p v-if="loadError" class="inline-error" role="alert" data-testid="role-error">{{ loadError }}</p>
      <p v-if="actionError" class="inline-error" role="alert" data-testid="role-action-error">{{ actionError }}</p>

      <section class="drawer-section" data-testid="role-picker">
        <div class="section-heading">
          <h3 class="section-title">选择角色</h3>
        </div>
        <p v-if="props.roleChoicesPermissionDenied" class="inline-warning">当前账号没有读取角色目录的权限，暂时无法分配角色。</p>
        <p v-else-if="props.roleChoicesLoading" class="muted">正在加载角色…</p>
        <div v-else class="picker-row">
          <el-select
            v-model="selectedRoles"
            multiple
            filterable
            collapse-tags
            collapse-tags-tooltip
            class="role-select"
            data-testid="role-select"
            placeholder="搜索并选择要分配的角色"
            :disabled="loading || loadFailed || submitting"
            @change="queueSelectedRoles"
          >
            <el-option
              v-for="role in props.roleChoices"
              :key="role.code"
              :value="role.code"
              :label="role.name"
              :disabled="roleOptionDisabled(role)"
            >
              <span class="role-option">
                <span class="role-option__name">{{ role.name }}</span>
                <span class="role-option__code">{{ role.code }}</span>
                <span v-if="roleOptionReason(role)" class="role-option__reason">{{ roleOptionReason(role) }}</span>
              </span>
            </el-option>
          </el-select>
        </div>
      </section>

      <section class="drawer-section">
        <div class="section-heading">
          <h3 class="section-title">当前角色</h3>
          <span class="muted small">有效期使用 UTC 日历日期，截止日期不含当日。</span>
        </div>
        <el-button v-if="loadFailed" text size="small" data-testid="role-retry" @click="loadBindings">刷新授权</el-button>
        <el-table v-if="!loading && !loadFailed" :data="draft" row-key="renderKey" data-testid="role-binding-table" empty-text="该用户尚未分配角色。">
          <el-table-column label="角色" min-width="180">
            <template #default="{ row }">
              <div class="role-cell">
                <strong>{{ roleLabel(row.role_code, row.role_name) }}</strong>
                <span v-if="row.binding_id" class="muted small">{{ row.binding_id }}</span>
                <span v-if="isAboveCurrentCeiling(row)" class="inline-warning" :data-testid="`binding-over-ceiling-${row.renderKey}`">
                  该日期高于当前账号可授予的上限；原样保存不会扩大权限，修改前请先获得更高上限。
                </span>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="有效期起（UTC）" width="170">
            <template #default="{ row }">
              <BusinessDatePicker
                :model-value="row.valid_from"
                :data-testid="`binding-from-${row.renderKey}`"
                :disabled="submitting"
                @update:model-value="setBindingStart(row, $event)"
              />
            </template>
          </el-table-column>
          <el-table-column label="有效期止（UTC，不含）" width="170">
            <template #default="{ row }">
              <BusinessDatePicker
                :model-value="row.valid_to ?? ''"
                :data-testid="`binding-to-${row.renderKey}`"
                :disabled="submitting"
                @update:model-value="row.valid_to = $event || null"
              />
            </template>
          </el-table-column>
          <el-table-column label="操作" width="110" align="right">
            <template #default="{ $index, row }">
              <el-button text type="danger" :disabled="submitting" :data-testid="`binding-remove-${row.renderKey}`" @click="removeBinding($index)">
                {{ row.binding_id ? '撤销' : '移除' }}
              </el-button>
            </template>
          </el-table-column>
        </el-table>
      </section>

      <section v-if="history.length" class="drawer-section" data-testid="role-history">
        <el-collapse>
          <el-collapse-item :title="`授权历史（${history.length}）`" name="history">
            <ul class="history-list">
              <li v-for="item in history" :key="bindingSnapshotKey(item)" data-testid="role-binding-history-row">
                <span>{{ roleLabel(item.role_code, item.role_name) }}</span>
                <span v-if="historyStatus(item)" class="inline-warning" data-testid="role-history-state">{{ historyStatus(item) }}</span>
                <span class="muted small">{{ item.valid_from ? historyDate(item.valid_from) : '未设起始时间' }} 至 {{ item.valid_to ? historyDate(item.valid_to) : '长期有效' }} · {{ item.reason ?? '' }}</span>
              </li>
            </ul>
          </el-collapse-item>
        </el-collapse>
      </section>

      <section class="drawer-section">
        <BusinessForm :model="({ reason } as unknown as Record<string, unknown>)" :columns="1">
          <BusinessField label="变更原因 *" prop="reason">
            <el-input v-model="reason" data-testid="role-reason" maxlength="255" placeholder="至少 3 个字符" />
          </BusinessField>
        </BusinessForm>
        <p v-if="added.length || removed.length" class="diff-line" data-testid="role-diff">
          <span v-if="added.length">新增 {{ added.length }} 项</span>
          <span v-if="removed.length">撤销 {{ removed.length }} 项</span>
        </p>
      </section>
    </div>
    <FormDialog v-model="sodConfirmationOpen" title="确认职责分离风险" size="md" data-testid="user-role-sod-confirmation">
      <p>本次角色分配会形成职责分离风险。确认后将按你刚提交的同一份草稿继续保存，不会扩大其他权限。</p>
      <ul><li v-for="(risk, index) in sodRisks" :key="index">{{ riskLabel(risk) }}</li></ul>
      <template #footer>
        <el-button :disabled="submitting" @click="sodConfirmationOpen = false">取消</el-button>
        <el-button type="danger" :loading="submitting" data-testid="confirm-user-role-sod" @click="confirmSodRisk">确认风险并保存</el-button>
      </template>
    </FormDialog>
  </FormDrawer>
</template>

<style scoped>
.user-role-drawer {
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
}
.drawer-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.section-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
}
.section-title {
  margin: 0;
  font-size: var(--el-font-size-base);
  font-weight: 600;
}
.picker-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.role-select {
  width: 100%;
  max-width: 560px;
}
.role-option {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}
.role-option__code {
  color: var(--el-text-color-secondary);
  font-size: var(--el-font-size-extra-small);
}
.role-option__reason {
  color: var(--el-color-warning);
  font-size: var(--el-font-size-extra-small);
}
.role-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.history-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.diff-line {
  display: flex;
  gap: 12px;
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: var(--el-font-size-small);
}
.muted.small { font-size: var(--el-font-size-small); }
</style>
