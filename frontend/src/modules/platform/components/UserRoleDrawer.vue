<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import DepartmentPicker from '@/shared/ui/pickers/DepartmentPicker.vue'
import CasePicker from '@/shared/ui/pickers/CasePicker.vue'
import PayrollRunPicker from '@/shared/ui/pickers/PayrollRunPicker.vue'
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { ApiError, errorCopy } from '@/api/errors'
import { resourceGet, resourcePut } from '@/api/resourceClient'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import { requestIdFromError } from '@/utils/renderErrors'

type BindingParameter = { key: string; anchor_type: 'ORG_UNIT' | 'ORG_SUBTREE' | 'CASE' | 'PAYROLL_RUN'; anchor_id: number | null; assigned_case?: true }
export type UserRoleRow = {
  binding_id?: string
  auth_version?: number
  role_code: string
  role_name?: string | null
  state?: string
  parameters?: BindingParameter[]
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
  is_template?: boolean
  page_count?: number
  parameters: Array<{ key: string; anchor_type: string }>
  assigned_case_parameter?: 'case'
  parameter_error?: string
}
type DraftBinding = {
  renderKey: string
  binding_id?: string
  role_code: string
  role_name?: string | null
  parameters: BindingParameter[]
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
const selectedAnchors = ref<Array<Array<number | null>>>([])
const expectedVersion = ref<number | null>(null)
const catalogVersion = ref<number | null>(null)
const displayName = ref('')
const reason = ref('')
const error = ref('')
const submitting = ref(false)
const sodConfirmationOpen = ref(false)
const sodRisks = ref<Array<{ pair?: unknown; kind?: unknown }>>([])
let pendingRetry: { idempotencyKey: string; payload: Record<string, unknown> } | null = null
const loading = ref(false)
const loadFailed = ref(false)
let requestGeneration = 0
let nextDraftKey = 0
const todayUtc = new Date().toISOString().slice(0, 10)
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
function isBindingRow(value: unknown): value is UserRoleRow {
  const allowed = ['binding_id', 'auth_version', 'role_code', 'role_name', 'state', 'parameters', 'valid_from', 'valid_to', 'granted_by', 'reason', 'source', 'row_version']
  if (!isRecord(value) || Object.keys(value).some((key) => !allowed.includes(key))
    || typeof value.binding_id !== 'string' || value.binding_id.trim() === ''
    || typeof value.auth_version !== 'number' || !Number.isSafeInteger(value.auth_version) || value.auth_version < 1
    || typeof value.role_code !== 'string' || value.role_code.trim() === ''
    || typeof value.role_name !== 'string' || value.role_name.trim() === ''
    || !(value.granted_by === null || (typeof value.granted_by === 'number' && Number.isSafeInteger(value.granted_by) && value.granted_by > 0))
    || typeof value.reason !== 'string' || typeof value.state !== 'string' || value.state.trim() === ''
    || value.source !== 'USER_ROLE' || typeof value.row_version !== 'number' || !Number.isSafeInteger(value.row_version) || value.row_version < 0) return false
  if (!isStrictDate(value.valid_from) || !(value.valid_to === null || isStrictDate(value.valid_to))) return false
  if (value.valid_to !== null && (value.valid_to as string) <= (value.valid_from as string)) return false
  if (!Array.isArray(value.parameters)) return false
  const keys = new Set<string>()
  return value.parameters.every((parameter) => {
    if (!isRecord(parameter) || Object.keys(parameter).some((key) => !['key', 'anchor_type', 'anchor_id', 'assigned_case'].includes(key))
      || typeof parameter.key !== 'string' || parameter.key.trim() === '' || parameter.key.length > 64
      || typeof parameter.anchor_type !== 'string' || !['ORG_UNIT', 'ORG_SUBTREE', 'CASE', 'PAYROLL_RUN'].includes(parameter.anchor_type)
      || !((parameter.anchor_id === null && parameter.key === 'case' && parameter.anchor_type === 'CASE')
        || (typeof parameter.anchor_id === 'number' && Number.isSafeInteger(parameter.anchor_id) && parameter.anchor_id > 0))
      || ('assigned_case' in parameter && (parameter.assigned_case !== true || value.role_code !== 'HR_ADMIN'
        || parameter.key !== 'case' || parameter.anchor_type !== 'CASE' || parameter.anchor_id !== null))
      || keys.has(parameter.key)) return false
    keys.add(parameter.key)
    return true
  })
}
function bindingSnapshotKey(row: UserRoleRow): string {
  return `${row.binding_id}:${row.auth_version}`
}
function parseBindingResponse(value: unknown, userId: number): { displayName: string; expectedVersion: number; catalogVersion: number; current: UserRoleRow[]; history: UserRoleRow[] } {
  if (!isRecord(value) || !isRecord(value.user) || Object.keys(value).some((key) => !['user', 'expected_version', 'catalog_version', 'current', 'history'].includes(key))) throw new BindingDtoError()
  const user = value.user
  if (Object.keys(user).some((key) => !['id', 'username', 'display_name'].includes(key))) throw new BindingDtoError()
  if (typeof user.id !== 'number' || !Number.isSafeInteger(user.id) || user.id !== userId || typeof user.username !== 'string' || user.username.trim() === '' || typeof user.display_name !== 'string' || user.display_name.trim() === '') throw new BindingDtoError()
  if (typeof value.expected_version !== 'number' || !Number.isSafeInteger(value.expected_version) || value.expected_version < 1 || typeof value.catalog_version !== 'number' || !Number.isSafeInteger(value.catalog_version) || value.catalog_version < 0) throw new BindingDtoError()
  if (!Array.isArray(value.current) || !Array.isArray(value.history) || !value.current.every(isBindingRow) || !value.history.every(isBindingRow)) throw new BindingDtoError()
  const current = value.current as UserRoleRow[]
  const history = value.history as UserRoleRow[]
  const allRows = [...current, ...history]
  if (new Set(current.map((row) => row.binding_id)).size !== current.length
    || new Set(allRows.map(bindingSnapshotKey)).size !== allRows.length) throw new BindingDtoError()
  return { displayName: user.display_name, expectedVersion: Number(value.expected_version), catalogVersion: Number(value.catalog_version), current, history }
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
const anchorLabels: Record<string, string> = {
  ORG_UNIT: '部门', ORG_SUBTREE: '部门及子部门', CASE: '审批案例', PAYROLL_RUN: '工资批次',
}
function toDraft(row: UserRoleRow): DraftBinding {
  const validFromInput = row.valid_from ? formatStrictDate(row.valid_from) : todayUtc
  const validToInput = row.valid_to ? formatStrictDate(row.valid_to) : null
  return {
    renderKey: row.binding_id ?? bindingSnapshotKey(row),
    ...(row.binding_id ? { binding_id: row.binding_id } : {}), role_code: row.role_code,
    role_name: row.role_name,
    parameters: (row.parameters ?? []).map((parameter) => ({ ...parameter })),
    valid_from: validFromInput,
    valid_to: validToInput,
    original_valid_from: row.valid_from ?? null,
    original_valid_to: row.valid_to ?? null,
    original_valid_from_input: validFromInput,
    original_valid_to_input: validToInput,
  }
}
function setRows(value: UserRoleRow[]): void {
  rows.value = value.map((row) => ({ ...row, parameters: (row.parameters ?? []).map((parameter) => ({ ...parameter })) }))
  draft.value = rows.value.map(toDraft)
  selectedAnchors.value = draft.value.map((item) => item.parameters.map((parameter) => parameter.anchor_id ?? null))
}
async function loadBindings(): Promise<void> {
  const userId = props.userId
  if (userId === null || !props.modelValue) return
  const generation = ++requestGeneration
  loading.value = true
  loadFailed.value = false
  error.value = ''
  try {
    const response = await resourceGet<unknown>(`/v1/users/${userId}/role-bindings`)
    const parsed = parseBindingResponse(response, userId)
    if (generation !== requestGeneration || !props.modelValue || props.userId !== userId) return
    displayName.value = parsed.displayName
    expectedVersion.value = parsed.expectedVersion
    catalogVersion.value = parsed.catalogVersion
    history.value = parsed.history
    setRows(parsed.current)
  } catch (cause) {
    if (generation !== requestGeneration || !props.modelValue || props.userId !== userId) return
    rows.value = []
    history.value = []
    draft.value = []
    selectedAnchors.value = []
    expectedVersion.value = null
    catalogVersion.value = null
    loadFailed.value = true
    error.value = cause instanceof BindingDtoError ? '授权数据无法验证，请刷新后重试。' : errorCopy(cause)
  } finally {
    if (generation === requestGeneration) loading.value = false
  }
}
function reset(): void {
  requestGeneration += 1
  loading.value = false
  loadFailed.value = false
  expectedVersion.value = null
  catalogVersion.value = null
  rows.value = []
  history.value = []
  draft.value = []
  selectedAnchors.value = []
  reason.value = ''
  error.value = ''
  displayName.value = props.username
  void loadBindings()
}
watch(() => [props.modelValue, props.userId] as const, ([open]) => {
  if (open) reset()
  else {
    requestGeneration += 1
    loading.value = false
  }
}, { immediate: true })
function addBinding(code: string): void {
  const role = props.roleChoices.find((item) => item.code === code)
  if (submitting.value || loading.value || loadFailed.value || !role || role.parameter_error) return
  const parameters = role.parameters.map((parameter) => ({ ...parameter, anchor_id: 0 })) as BindingParameter[]
  draft.value.push({ renderKey: 'draft-' + ++nextDraftKey, role_code: code, parameters, valid_from: todayUtc, valid_to: null })
  selectedAnchors.value.push(parameters.map(() => null))
}
function removeBinding(index: number): void {
  draft.value.splice(index, 1)
  selectedAnchors.value.splice(index, 1)
}
function updateAnchor(index: number, parameterIndex: number, value: number | null): void {
  if (selectedAnchors.value[index]) selectedAnchors.value[index]![parameterIndex] = value
  const parameter = draft.value[index]?.parameters[parameterIndex]
  if (parameter && value !== null) parameter.anchor_id = value
  else if (parameter) parameter.anchor_id = 0
}
function allowsAssignedCase(binding: DraftBinding, parameter: BindingParameter): boolean {
  return parameter.assigned_case === true
    || (parameter.key === 'case' && props.roleChoices.some((role) => role.code === binding.role_code && role.assigned_case_parameter === parameter.key))
}
function updateAssignedCase(index: number, parameterIndex: number, assigned: boolean): void {
  const parameter = draft.value[index]?.parameters[parameterIndex]
  if (!parameter) return
  if (assigned) parameter.assigned_case = true
  else delete parameter.assigned_case
  updateAnchor(index, parameterIndex, null)
  if (assigned) parameter.anchor_id = null
}
function roleLabel(code: string, publishedName?: string | null): string {
  const name = publishedName?.trim() || props.roleChoices.find((item) => item.code === code)?.name
  return name && name !== code ? `${name}（${code}）` : code
}
function anchorLabel(parameter: Pick<BindingParameter, 'key' | 'anchor_type'>): string {
  const typeLabel = anchorLabels[parameter.anchor_type] ?? parameter.anchor_type
  return `${typeLabel}（${parameter.key}）`
}
function hasOverlap(bindings: DraftBinding[]): boolean {
  // Match the service's scope comparison: sorted anchor type/ID pairs, not parameter names.
  const scopes = bindings.map((item) => JSON.stringify(item.parameters.map(({ anchor_type, anchor_id }) => `${anchor_type}:${anchor_id}`).sort()))
  for (let index = 0; index < bindings.length; index += 1) {
    const item = bindings[index]!
    for (let otherIndex = index + 1; otherIndex < bindings.length; otherIndex += 1) {
      const other = bindings[otherIndex]!
      if (item.role_code !== other.role_code || scopes[index] !== scopes[otherIndex]) continue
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
      parameters: item.parameters.map((parameter) => ({ key: parameter.key, anchor_type: parameter.anchor_type, anchor_id: parameter.anchor_id })),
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
function rejectionCopy(cause: unknown): string {
  const requestId = requestIdFromError(cause)
  const suffix = requestId === null ? '' : `（请求编号：${requestId}）`
  if (!(cause instanceof ApiError)) return `操作未完成，请稍后重试。${suffix}`
  if (cause.serverReason === 'BINDING_OVERLAP') return `相同角色、范围和有效期不能重复或重叠。${suffix}`
  if (cause.serverReason === 'ROLE_INACTIVE') return `所选角色已停用或过期，请刷新角色列表。${suffix}`
  if (cause.code === 'CONFLICT') return `用户授权已发生变化，请刷新后重试。${suffix}`
  if (cause.code === 'FORBIDDEN') return `你没有执行此操作的权限。如确需访问，请提交授权申请。${suffix}`
  if (cause.code === 'NETWORK_ERROR') return `网络连接失败，请检查网络后重试。${suffix}`
  if (cause.code === 'INTERNAL' || cause.code === 'SERVICE_UNAVAILABLE' || cause.status >= 500) return `系统暂时无法完成该操作，请稍后重试并联系管理员。${suffix}`
  if (cause.code === 'VALIDATION_FAILED') return `提交内容未通过校验，请检查标记的字段。${suffix}`
  return `${errorCopy(cause)}${suffix}`
}
function riskLabel(risk: { pair?: unknown; kind?: unknown }): string {
  const pair = Array.isArray(risk.pair) ? risk.pair.map((value) => String(value)).join(' 与 ') : ''
  const kind = risk.kind === 'CUMULATIVE' ? '累积职责冲突' : '职责分离风险'
  return pair === '' ? kind : `${kind}：${pair}`
}
async function submitReplacement(payload: Record<string, unknown>, idempotencyKey: string): Promise<void> {
  await resourcePut(`/v1/users/${props.userId}/role-bindings`, payload, { idempotencyKey })
  emit('saved')
  emit('update:modelValue', false)
}
async function save(): Promise<void> {
  if (submitting.value) return
  error.value = ''
  if (!hasChanges.value) { error.value = '没有需要保存的授权变更。'; return }
  if (reason.value.trim().length < 3) { error.value = '请填写至少 3 个字符的变更原因。'; return }
  if (props.userId === null || expectedVersion.value === null || catalogVersion.value === null || loadFailed.value || loading.value) { error.value = '授权数据尚未验证，请刷新后重试。'; return }
  if (draft.value.some((item) => item.parameters.some((parameter) => parameter.assigned_case !== true
    && (!Number.isSafeInteger(parameter.anchor_id) || (parameter.anchor_id ?? 0) <= 0)))) { error.value = '请选择每项授权的业务范围。'; return }
  if (draft.value.some((item) => !validUtcDateTime(item.valid_from) || (item.valid_to !== null && item.valid_to !== '' && !validUtcDateTime(item.valid_to)))) { error.value = '请输入有效的 YYYY-MM-DD 日期。'; return }
  if (draft.value.some((item) => {
    if (!item.valid_to || item.valid_to === '') return false
    const startsAt = effectiveMillis(item, 'valid_from')
    const endsAt = effectiveMillis(item, 'valid_to')
    return startsAt === null || endsAt === null || endsAt <= startsAt
  })) { error.value = '有效期截止日期必须晚于起始日期。'; return }
  if (hasOverlap(draft.value)) { error.value = '相同角色和业务范围的有效期不能重叠。'; return }
  const payload = buildPayload()
  const idempotencyKey = `user-role-bindings-${props.userId}-${Date.now()}`
  submitting.value = true
  try {
    await submitReplacement(payload, idempotencyKey)
  } catch (cause) {
    if (cause instanceof ApiError && cause.serverReason === 'SOD_RISK_NOT_ACKNOWLEDGED') {
      sodRisks.value = Array.isArray(cause.details.risks) ? cause.details.risks as Array<{ pair?: unknown; kind?: unknown }> : []
      pendingRetry = { idempotencyKey, payload: { ...payload } }
      sodConfirmationOpen.value = true
      error.value = ''
    } else {
      error.value = rejectionCopy(cause)
      ElMessage.error(error.value)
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
    error.value = rejectionCopy(cause)
    ElMessage.error(error.value)
    sodConfirmationOpen.value = false
  } finally { submitting.value = false }
}
</script>

<template>
  <FormDrawer :model-value="props.modelValue" :title="`分配角色 · ${displayName || props.username}`" size="lg" :confirm-loading="submitting" :confirm-disabled="loading || loadFailed || expectedVersion === null || catalogVersion === null" @update:model-value="close" @confirm="save">
    <div class="user-role-drawer" data-testid="user-role-drawer">
      <p v-if="loading" class="muted">正在读取授权…</p>
      <p v-if="error" class="inline-error" role="alert" data-testid="role-error">{{ error }}</p>
      <section>
        <h3 class="section-title">当前角色绑定</h3>
        <p class="muted small">有效期使用服务器 UTC 日历日期；截止日期为不包含的次日边界。</p>
        <el-button v-if="loadFailed" text size="small" data-testid="role-retry" @click="loadBindings">刷新授权</el-button>
        <p v-if="!loading && !loadFailed && draft.length === 0" class="muted">该用户尚未分配角色。</p>
        <ul v-else-if="!loading && !loadFailed" class="role-list">
          <li v-for="(binding, index) in draft" :key="binding.renderKey" class="role-list__item binding-card" data-testid="role-binding-row">
            <div class="binding-heading">
              <strong>{{ roleLabel(binding.role_code, binding.role_name) }}</strong>
              <span v-if="binding.binding_id" class="muted small">绑定 {{ binding.binding_id }}</span>
            </div>
            <BusinessForm :model="binding" :columns="2" label-position="top" :disabled="submitting">
              <template v-for="(parameter, parameterIndex) in binding.parameters" :key="`${parameter.key}-${parameterIndex}`">
                <div v-if="parameter.anchor_type === 'ORG_UNIT' || parameter.anchor_type === 'ORG_SUBTREE'" class="binding-anchor-field"><label class="binding-anchor-field__label">{{ anchorLabel(parameter) }}</label><DepartmentPicker :model-value="selectedAnchors[index]?.[parameterIndex] ?? null" :as-of="todayUtc" :label="anchorLabel(parameter)" @update:model-value="updateAnchor(index, parameterIndex, $event)" /></div>
                <div v-else-if="parameter.anchor_type === 'CASE'" class="binding-anchor-field">
                  <label class="binding-anchor-field__label">{{ anchorLabel(parameter) }}</label>
                  <el-checkbox
                    v-if="allowsAssignedCase(binding, parameter)"
                    :model-value="parameter.assigned_case === true"
                    :data-testid="`binding-assigned-case-${index}`"
                    @update:model-value="updateAssignedCase(index, parameterIndex, $event === true)"
                  >
                    按当前待办授权
                  </el-checkbox>
                  <CasePicker v-if="!parameter.assigned_case" :model-value="selectedAnchors[index]?.[parameterIndex] ?? null" :label="anchorLabel(parameter)" @update:model-value="updateAnchor(index, parameterIndex, $event)" />
                </div>
                <div v-else-if="parameter.anchor_type === 'PAYROLL_RUN'" class="binding-anchor-field"><label class="binding-anchor-field__label">{{ anchorLabel(parameter) }}</label><PayrollRunPicker :model-value="selectedAnchors[index]?.[parameterIndex] ?? null" :label="anchorLabel(parameter)" @update:model-value="updateAnchor(index, parameterIndex, $event)" /></div>
              </template>
              <BusinessField label="有效期起（UTC 日期）" prop="valid_from"><BusinessDatePicker v-model="binding.valid_from" :data-testid="`binding-from-${index}`" /></BusinessField>
              <BusinessField label="有效期止（UTC 日期，不含）" prop="valid_to">
                <BusinessDatePicker
                  :model-value="binding.valid_to ?? ''"
                  :data-testid="`binding-to-${index}`"
                  @update:model-value="binding.valid_to = $event || null"
                />
              </BusinessField>
            </BusinessForm>
            <el-button text type="danger" :disabled="submitting" :data-testid="`binding-remove-${index}`" @click="removeBinding(index)">
              {{ binding.binding_id ? '撤销此绑定' : '移除此项' }}
            </el-button>
          </li>
        </ul>
      </section>
      <section data-testid="role-diff">
        <h3 class="section-title">变更差异</h3>
        <p>新增（{{ added.length }}）<span v-for="item in added" :key="item.renderKey" class="diff-add">+ {{ roleLabel(item.role_code, item.role_name) }}</span></p>
        <p>移除（{{ removed.length }}）<span v-for="item in removed" :key="item.binding_id" class="diff-remove">- {{ roleLabel(item.role_code, item.role_name) }}</span></p>
      </section>
      <section>
        <h3 class="section-title">添加绑定实例</h3>
        <p v-if="props.roleChoicesPermissionDenied" class="inline-warning">当前账号没有读取角色目录的权限，暂时无法分配角色。</p>
        <p v-else-if="props.roleChoicesLoading" class="muted">正在加载角色…</p>
        <ul v-else class="role-list"><li v-for="role in props.roleChoices" :key="role.code" class="role-list__item"><span>{{ roleLabel(role.code) }}</span><span v-if="role.parameter_error" class="inline-warning" :data-testid="`role-parameter-error-${role.code}`">{{ role.parameter_error }}</span><el-button link :disabled="loading || loadFailed || expectedVersion === null || catalogVersion === null || Boolean(role.parameter_error)" :data-testid="`role-add-${role.code}`" @click="addBinding(role.code)">添加实例</el-button></li></ul>
      </section>
      <section v-if="history.length" data-testid="role-history"><h3 class="section-title">授权历史</h3><ul class="role-list"><li v-for="item in history" :key="bindingSnapshotKey(item)" data-testid="role-binding-history-row">{{ roleLabel(item.role_code, item.role_name) }} · {{ item.valid_from ? historyDate(item.valid_from) : '未设起始时间' }} 至 {{ item.valid_to ? historyDate(item.valid_to) : '长期有效' }} · {{ item.reason ?? '' }}</li></ul></section>
      <BusinessForm :model="({ reason } as unknown as Record<string, unknown>)" :columns="1"><BusinessField label="变更原因 *" prop="reason"><el-input v-model="reason" data-testid="role-reason" maxlength="255" placeholder="至少 3 个字符" /></BusinessField></BusinessForm>
    </div>
    <el-dialog v-model="sodConfirmationOpen" title="确认职责分离风险" width="min(640px, calc(100vw - 32px))" append-to-body data-testid="user-role-sod-confirmation">
      <p>本次角色分配会形成职责分离风险。确认后将按你刚提交的同一份草稿继续保存，不会扩大其他权限。</p>
      <ul><li v-for="(risk, index) in sodRisks" :key="index">{{ riskLabel(risk) }}</li></ul>
      <template #footer>
        <el-button :disabled="submitting" @click="sodConfirmationOpen = false">取消</el-button>
        <el-button type="danger" :loading="submitting" data-testid="confirm-user-role-sod" @click="confirmSodRisk">确认风险并保存</el-button>
      </template>
    </el-dialog>
  </FormDrawer>
</template>

<style scoped>
.user-role-drawer,
.role-list,
.binding-anchor-field,
.binding-heading {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.user-role-drawer { gap: 20px; }
.role-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.role-list__item {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.binding-card {
  display: grid;
  gap: 12px;
  justify-content: stretch;
  padding: 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-border-radius-base);
  background: var(--el-fill-color-light);
}
.binding-card > .el-button { justify-self: start; }
.binding-heading { gap: 4px; overflow-wrap: anywhere; }
.binding-anchor-field__label {
  font-size: var(--el-font-size-base);
  font-weight: 600;
  color: var(--el-text-color-regular);
}
.diff-add,
.diff-remove { margin-inline-start: 8px; }
.muted.small { font-size: var(--el-font-size-small); }
</style>
