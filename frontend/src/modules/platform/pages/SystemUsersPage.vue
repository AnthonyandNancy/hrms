<script setup lang="ts">
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import ActionGate from '@/components/ActionGate.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import PageShell from '@/shared/ui/PageShell.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import { resourceGet, resourcePost } from '@/api/resourceClient'
import { ApiError, errorCopy } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import { formatDateTimeInTimezone } from '@/utils/format'
import { rowText, rowsFrom, type PlatformRow } from '../platformRead'
import UserCreateDialog from '../components/UserCreateDialog.vue'
import UserRoleDrawer, { type RoleChoice, type UserRoleRow } from '../components/UserRoleDrawer.vue'
import UserEditDialog from '../components/UserEditDialog.vue'
import UserResetPasswordDialog from '../components/UserResetPasswordDialog.vue'
import UserPermissionPreview, { type PermissionPreviewContract } from '../components/UserPermissionPreview.vue'
import type { components } from '@/generated/api'
import { DISPLAY_CODES, translate } from '@/shared/display/dictionary'

type Status = typeof DISPLAY_CODES.userStatus.active | typeof DISPLAY_CODES.userStatus.locked | typeof DISPLAY_CODES.userStatus.disabled | ''

type PendingAction =
  | { kind: 'disable'; user: PlatformRow }
  | { kind: 'enable'; user: PlatformRow }
  | { kind: 'sessions'; user: PlatformRow }

type UserRow = PlatformRow & {
  id: number
  roles: UserRoleRow[]
}

const session = useSessionStore()

const USERS_PAGE_SIZE = 20

const loading = ref(false)
const loadError = ref<unknown>(null)
const users = ref<UserRow[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(USERS_PAGE_SIZE)
const search = ref('')

const filters = reactive({
  status: '' as Status,
  roleCode: '',
})

const roleChoices = ref<RoleChoice[]>([])
const roleLoading = ref(false)
const rolePermissionDenied = ref(false)

const createOpen = ref(false)
const editOpen = ref(false)
const resetPasswordOpen = ref(false)

const roleDrawerOpen = ref(false)
const selectedUser = ref<UserRow | null>(null)
const selectedEditableUser = computed(() => {
  const user = selectedUser.value
  if (user === null) return null
  return {
    id: user.id,
    username: rowText(user, 'username', ''),
    display_name: rowText(user, 'display_name', ''),
    email: typeof user.email === 'string' ? user.email : null,
  }
})

const previewOpen = ref(false)
const previewLoading = ref(false)
const previewUser = ref<UserRow | null>(null)
const previewError = ref('')
let previewRequest = 0
type PermissionPreviewEnvelope = components['schemas']['PermissionPreviewEnvelope']
type PermissionPreviewData = PermissionPreviewEnvelope['data']

const preview = ref<PermissionPreviewContract | null>(null)

const pendingAction = ref<PendingAction | null>(null)
const actionLoading = ref(false)
const actionError = ref('')
const actionMessage = ref('')
const statusReason = ref('')

const canRead = computed(() => session.can('iam.user.read'))

const columns = computed<DataTableColumn[]>(() => [
  { key: 'username', label: '用户名', width: '150px' },
  { key: 'display_name', label: '显示名称', minWidth: '150px' },
  { key: 'status', label: '状态', width: '100px' },
  { key: 'roles', label: '角色', minWidth: '160px' },
  { key: 'employment', label: '员工任职', minWidth: '150px' },
  { key: 'last_login_at', label: '最近登录', width: '160px' },
  { key: 'actions', label: '操作', minWidth: '260px' },
])

const STATUS_TONES: Record<string, 'success' | 'warning' | 'danger' | 'info'> = {
  [DISPLAY_CODES.userStatus.active]: 'success',
  [DISPLAY_CODES.userStatus.locked]: 'warning',
  [DISPLAY_CODES.userStatus.disabled]: 'danger',
}

const displayNameOf = (user: PlatformRow): string => rowText(user, 'display_name', rowText(user, 'username', '—'))

function statusEntry(value: unknown) {
  const code = rowText({ status: value }, 'status', '')
  return {
    label: translate('platform', 'userStatus', code, '未知状态').label,
    tone: STATUS_TONES[code] ?? 'info' as const,
  }
}

function normalizedUser(row: PlatformRow): UserRow {
  const rawId = row.id ?? row.user_id ?? (typeof row.user === 'object' && row.user !== null ? (row.user as Record<string, unknown>).id : undefined)
  const directId = typeof rawId === 'number' ? rawId : Number(rawId)
  const username = rowText(row, 'username', '')
  const matched = users.value.find((item) => username !== '' && rowText(item, 'username', '') === username)
  const id = Number.isSafeInteger(directId) && directId > 0
    ? directId
    : (matched?.id ?? (users.value.length === 1 ? users.value[0]?.id : Number.NaN))
  return { ...row, id, roles: rolesFor(row) } as PlatformRow & { id: number; roles: UserRoleRow[] }
}

function rolesFor(user: PlatformRow): UserRoleRow[] {
  const value = user.roles
  if (!Array.isArray(value)) return []
  return value.filter((role): role is UserRoleRow => typeof role === 'object' && role !== null && typeof (role as Record<string, unknown>).role_code === 'string')
}

function roleLabels(user: PlatformRow): string {
  const roles = rolesFor(user)
  if (roles.length === 0) return '未分配'
  return roles.map((role) => role.role_name?.trim() || role.role_code).join('、')
}

function employmentText(user: PlatformRow): string {
  const binding = user.employment_binding
  if (typeof binding !== 'object' || binding === null) return '未绑定'
  const record = binding as Record<string, unknown>
  const employeeNo = typeof record.employee_no === 'string' ? record.employee_no : ''
  const personName = typeof record.person_name === 'string' ? record.person_name : ''
  if (employeeNo === '' && personName === '') return '未绑定'
  return [employeeNo, personName].filter((part) => part !== '').join(' · ')
}

function lastLoginText(user: PlatformRow): string {
  const value = rowText(user, 'last_login_at', '')
  return value === '' || value === '—' ? '从未登录' : formatDateTimeInTimezone(value)
}

function errorCode(reason: unknown): string {
  return reason instanceof ApiError ? reason.code : 'UNKNOWN'
}

function friendlyError(reason: unknown): string {
  if (reason instanceof ApiError) {
    if (reason.code === 'FORBIDDEN') return '无权访问用户管理。请联系系统管理员授予用户查看权限。'
    if (reason.code === 'NETWORK_ERROR') return '网络连接失败，请检查网络后刷新重试。'
    if (reason.code === 'CONFLICT') return '数据状态已发生变化，请刷新后重试。'
    return errorCopy(reason)
  }
  return errorCopy(reason)
}

async function loadUsers(): Promise<void> {
  loading.value = true
  loadError.value = null
  try {
    const params: Record<string, unknown> = {
      page: page.value,
      page_size: pageSize.value,
    }
    if (search.value.trim() !== '') params.q = search.value.trim()
    if (filters.status !== '') params.status = filters.status
    if (filters.roleCode !== '') params.role_code = filters.roleCode

    const payload = await resourceGet<unknown>('/v1/users', params)
    users.value = rowsFrom(payload).map(normalizedUser)
    total.value = typeof (payload as PlatformRow | null)?.total === 'number'
      ? Number((payload as PlatformRow).total)
      : users.value.length
  } catch (reason) {
    users.value = []
    total.value = 0
    loadError.value = reason
  } finally {
    loading.value = false
  }
}

async function loadRoles(): Promise<void> {
  roleLoading.value = true
  rolePermissionDenied.value = false
  try {
    const payload = await resourceGet<unknown>('/v1/roles')
    roleChoices.value = rowsFrom(payload, 'roles').map((role) => {
      const capabilityRows = role.capabilities
      const capabilities = Array.isArray(capabilityRows) ? capabilityRows : []
      const parameters = new Map<string, string>()
      let parameterError = !Array.isArray(capabilityRows)
        ? '角色权限目录格式无法识别，已阻止分配。'
        : ''
      for (const value of capabilities) {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) {
          parameterError = '角色权限目录格式无法识别，已阻止分配。'
          continue
        }
        const grant = value as Record<string, unknown>
        if (grant.anchor_mode === 'FIXED') continue
        if (grant.anchor_mode !== 'BINDING') {
          parameterError = '角色权限目录缺少有效范围模式，已阻止分配。'
          continue
        }
        const key = typeof grant.anchor_key === 'string' ? grant.anchor_key.trim() : ''
        const anchorType = typeof grant.anchor_type === 'string' ? grant.anchor_type : ''
        if (key === '' || !['ORG_UNIT', 'ORG_SUBTREE', 'CASE', 'PAYROLL_RUN'].includes(anchorType)) {
          parameterError = '无法识别的角色绑定范围，已阻止分配。'
          continue
        }
        const previousType = parameters.get(key)
        if (previousType !== undefined && previousType !== anchorType) {
          parameterError = '角色目录存在冲突的绑定参数，已阻止分配。'
          continue
        }
        parameters.set(key, anchorType)
      }
      const bindingParameters = [...parameters.entries()].map(([key, anchor_type]) => ({ key, anchor_type }))
      return {
        code: rowText(role, 'code', ''),
        name: rowText(role, 'name', rowText(role, 'code', '')),
        is_template: role.is_template === true,
        page_count: typeof role.page_count === 'number' ? role.page_count : undefined,
        parameters: bindingParameters,
        assigned_case_parameter: parameters.get('case') === 'CASE' && role.assigned_case_parameter === 'case' ? 'case' : undefined,
        anchor_types: [...new Set(bindingParameters.map((parameter) => parameter.anchor_type))],
        parameter_error: parameterError,
      }
    })
  } catch (reason) {
    roleChoices.value = []
    rolePermissionDenied.value = reason instanceof ApiError && reason.code === 'FORBIDDEN'
  } finally {
    roleLoading.value = false
  }
}

function openCreate(): void {
  actionError.value = ''
  actionMessage.value = ''
  createOpen.value = true
}

function openEdit(user: PlatformRow): void {
  actionError.value = ''
  actionMessage.value = ''
  selectedUser.value = normalizedUser(user)
  editOpen.value = true
}

function openResetPassword(user: PlatformRow): void {
  actionError.value = ''
  actionMessage.value = ''
  selectedUser.value = normalizedUser(user)
  resetPasswordOpen.value = true
}

function openRoleDrawer(user: PlatformRow): void {
  actionError.value = ''
  actionMessage.value = ''
  selectedUser.value = normalizedUser(user)
  roleDrawerOpen.value = true
  if (roleChoices.value.length === 0 && !rolePermissionDenied.value) void loadRoles()
}

function openPreview(user: PlatformRow): void {
  previewUser.value = normalizedUser(user)
  previewOpen.value = true
  void loadPreview()
}

function closePreview(): void {
  previewRequest++
  previewOpen.value = false
  previewUser.value = null
  preview.value = null
  previewError.value = ''
  previewLoading.value = false
}

async function loadPreview(): Promise<void> {
  const user = previewUser.value
  if (!previewOpen.value || user === null) return
  const request = ++previewRequest
  const isCurrent = () => request === previewRequest && previewOpen.value && previewUser.value?.id === user.id
  preview.value = null
  previewError.value = ''
  previewLoading.value = true
  try {
    const payload = await resourceGet<PermissionPreviewData>(`/v1/users/${user.id}/permissions-preview`)
    if (!isCurrent()) return
    if (typeof payload !== 'object' || payload === null || payload.user?.id !== user.id) {
      previewError.value = '无法确认权限预览对应的账号，请重试。'
      return
    }
    preview.value = payload
  } catch (reason) {
    if (isCurrent()) previewError.value = friendlyError(reason)
  } finally {
    if (isCurrent()) previewLoading.value = false
  }
}

async function refreshAfterCreate(): Promise<void> {
  actionMessage.value = '用户已创建。请继续分配角色，或通知本人完成首次登录。'
  page.value = 1
  await loadUsers()
}

async function refreshAfterProfileSave(): Promise<void> {
  actionMessage.value = '用户资料已更新。'
  await loadUsers()
}

async function refreshAfterPasswordReset(): Promise<void> {
  actionMessage.value = '密码已重置，该用户的全部会话已失效。'
  await loadUsers()
}

async function refreshAfterRoleSave(): Promise<void> {
  actionMessage.value = '角色变更已提交；该用户的旧会话已撤销，下一次请求将按新权限求值。'
  await loadUsers()
  if (selectedUser.value !== null) {
    const refreshed = users.value.find((user) => user.id === selectedUser.value?.id)
    if (refreshed !== undefined) selectedUser.value = refreshed
  }
}

function askDisable(user: PlatformRow): void {
  actionError.value = ''
  actionMessage.value = ''
  pendingAction.value = { kind: 'disable', user }
  statusReason.value = ''
}

function askEnable(user: PlatformRow): void {
  actionError.value = ''
  actionMessage.value = ''
  pendingAction.value = { kind: 'enable', user }
  statusReason.value = ''
}

function askRevokeSessions(user: PlatformRow): void {
  actionError.value = ''
  actionMessage.value = ''
  pendingAction.value = { kind: 'sessions', user }
  statusReason.value = ''
}

function closeConfirm(): void {
  if (actionLoading.value) return
  pendingAction.value = null
  statusReason.value = ''
}

const confirmTitle = computed(() => {
  if (pendingAction.value === null) return ''
  if (pendingAction.value.kind === 'disable') return '停用用户'
  if (pendingAction.value.kind === 'enable') return '启用用户'
  return '撤销全部登录会话'
})

const confirmName = computed(() => (pendingAction.value === null ? '' : displayNameOf(pendingAction.value.user)))

const confirmMessage = computed(() => {
  if (pendingAction.value === null) return ''
  const name = confirmName.value
  if (pendingAction.value.kind === 'disable') {
    return `确定停用「${name}」吗？停用后该账号立即无法登录，所有旧会话会被撤销。`
  }
  if (pendingAction.value.kind === 'enable') {
    return `确定重新启用「${name}」吗？启用后该账号可以重新登录。`
  }
  return `确定撤销「${name}」的全部登录会话吗？该用户在所有设备上的下一次请求都需要重新登录。`
})

function translateConflict(reason: unknown): string {
  if (!(reason instanceof ApiError)) return friendlyError(reason)
  const serverReason = reason.serverReason
  if (serverReason === 'LAST_ACTIVE_ADMIN' || serverReason === 'LAST_ENABLED_ADMIN_PROTECTED' || serverReason === 'LAST_SYSTEM_ADMIN') {
    return '不能停用最后一名可用系统管理员。请先授予其他账号系统管理员角色，再停用该账号。'
  }
  if (reason.code === 'CONFLICT') {
    return '用户状态已发生变化，无法完成该操作。请刷新后重试。'
  }
  return friendlyError(reason)
}

async function confirmPending(): Promise<void> {
  if (pendingAction.value === null || actionLoading.value) return
  const action = pendingAction.value
  const user = action.user
  const trimmedReason = statusReason.value.trim()

  if (trimmedReason.length < 3) {
    actionError.value = '请填写至少 3 个字符的操作原因。'
    return
  }

  actionLoading.value = true
  actionError.value = ''
  actionMessage.value = ''
  try {
    const endpoint = action.kind === 'sessions' ? 'revoke-sessions' : action.kind
    await resourcePost<unknown>(`/v1/users/${user.id}/${endpoint}`, {
      reason: trimmedReason,
    }, {
      idempotencyKey: `user-${endpoint}-${user.id}-${Date.now()}`,
    })
    actionMessage.value = action.kind === 'sessions'
      ? `已撤销「${displayNameOf(user)}」的全部登录会话。`
      : (action.kind === 'disable'
          ? `用户「${displayNameOf(user)}」已停用，旧会话已撤销。`
          : `用户「${displayNameOf(user)}」已启用。`)
    pendingAction.value = null
    statusReason.value = ''
    await loadUsers()
  } catch (reason) {
    actionError.value = translateConflict(reason)
    const lastAdmin = reason instanceof ApiError
      && (reason.serverReason === 'LAST_ACTIVE_ADMIN' || reason.serverReason === 'LAST_ENABLED_ADMIN_PROTECTED')
    if (reason instanceof ApiError && (reason.code === 'CONFLICT' || reason.code === 'NOT_FOUND' || lastAdmin)) {
      pendingAction.value = null
      statusReason.value = ''
      await loadUsers()
    }
  } finally {
    actionLoading.value = false
  }
}

// The keyword, status and role are drafts owned by the search panel. Typing
// never requests; 查询/重置 apply the whole draft once. Pagination still loads
// on its own because it reads the applied values.
function applyUserFilters(value: Record<string, unknown>): void {
  // The panel emits the normalised draft; a missing key means "unchanged", so
  // the bound draft remains the source of truth for that field.
  if (typeof value.q === 'string') search.value = value.q
  if (typeof value.status === 'string') filters.status = value.status as Status
  if (typeof value.roleCode === 'string') filters.roleCode = value.roleCode
  page.value = 1
  void loadUsers()
}

function resetUserFilters(value: Record<string, unknown>): void {
  applyUserFilters(value)
}

watch([page, pageSize], () => void loadUsers())

onMounted(async () => {
  await Promise.all([loadUsers(), loadRoles()])
})
</script>

<template>
  <UiPermissionGate permission-key="platform.system-users" operation="read">
    <PageShell
      data-testid="system-users-page"
      title="用户与角色"
      description="维护登录账号、角色与员工任职；所有变更均按能力校验并记录审计。"
    >
      <template #actions>
        <UiPermissionGate permission-key="platform.system-users" operation="create">
          <el-button
            type="primary"
            data-testid="user-create"
            @click="openCreate"
          >
            新增用户
          </el-button>
        </UiPermissionGate>
      </template>

      <p v-if="actionMessage" class="inline-success" data-testid="users-action-message">{{ actionMessage }}</p>
      <p v-if="actionError" class="inline-error" role="alert" data-testid="users-action-error">{{ actionError }}</p>

      <section v-if="loadError !== null && errorCode(loadError) === 'FORBIDDEN'" class="panel" data-testid="users-forbidden">
        <div class="panel__body">
          <h2 class="panel__title">无权访问用户管理</h2>
          <p class="muted">当前账号没有查看用户列表的权限。请联系系统管理员授予“用户查看”能力。</p>
        </div>
      </section>

      <section v-else class="panel">
        <div class="panel__header">
          <h2 class="panel__title">账号列表</h2>
          <span class="muted small">共 {{ total }} 个账号</span>
        </div>

        <SearchPanel
          :model-value="{ q: search, status: filters.status, roleCode: filters.roleCode }"
          :defaults="{ q: '', status: '', roleCode: '' }"
          :whitelist="['q', 'status', 'roleCode']"
          :loading="loading"
          submit-test-id="user-filter-submit"
          reset-test-id="user-filter-reset"
          data-testid="user-filters"
          @query="applyUserFilters"
          @reset="resetUserFilters"
        >
          <SearchField label="搜索" prop="q">
            <el-input v-model="search" clearable placeholder="用户名、显示名称或邮箱" data-testid="user-search" />
          </SearchField>
          <SearchField label="状态" prop="status">
            <el-select v-model="filters.status" data-testid="filter-status">
              <el-option value="" label="全部状态" />
              <el-option :value="DISPLAY_CODES.userStatus.active" :label="translate('platform', 'userStatus', DISPLAY_CODES.userStatus.active).label" />
              <el-option :value="DISPLAY_CODES.userStatus.locked" :label="translate('platform', 'userStatus', DISPLAY_CODES.userStatus.locked).label" />
              <el-option :value="DISPLAY_CODES.userStatus.disabled" :label="translate('platform', 'userStatus', DISPLAY_CODES.userStatus.disabled).label" />
            </el-select>
          </SearchField>
          <SearchField label="角色" prop="roleCode">
            <el-select v-model="filters.roleCode" data-testid="filter-role">
              <el-option value="" label="全部角色" />
              <el-option v-for="role in roleChoices" :key="role.code" :value="role.code" :label="role.name" />
            </el-select>
          </SearchField>
        </SearchPanel>

        <DataTable
          v-model:page="page"
          v-model:page-size="pageSize"
          :columns="columns"
          :rows="users as unknown as Array<Record<string, unknown>>"
          :total="total"
          :loading="loading"
          :error="loadError !== null ? friendlyError(loadError) : null"
          empty-title="当前筛选下没有用户"
          @retry="loadUsers"
        >
          <template #cell-display_name="{ row }">
            <span data-testid="user-display-name">{{ displayNameOf(row as PlatformRow) }}</span>
          </template>

          <template #cell-status="{ row }">
            <span class="plain-chip" :class="`plain-chip--${statusEntry((row as PlatformRow).status).tone}`">
              {{ statusEntry((row as PlatformRow).status).label }}
            </span>
          </template>

          <template #cell-roles="{ row }">
            <span data-testid="user-roles" :title="rolesFor(row as PlatformRow).map((role) => role.role_code).join('、')">{{ roleLabels(row as PlatformRow) }}</span>
          </template>

          <template #cell-employment="{ row }">
            <span data-testid="user-employment">{{ employmentText(row as PlatformRow) }}</span>
          </template>

          <template #cell-last_login_at="{ row }">
            <span data-testid="user-last-login">{{ lastLoginText(row as PlatformRow) }}</span>
          </template>

          <template #cell-actions="{ row }">
            <div class="user-actions">
              <UiPermissionGate permission-key="platform.system-users" operation="assign">
                <el-button
                  text
                  size="small"
                  data-testid="assign-roles"
                  @click="openRoleDrawer(row as PlatformRow)"
                >
                  分配角色
                </el-button>
              </UiPermissionGate>
              <el-button
                v-if="canRead"
                text
                size="small"
                data-testid="permission-preview"
                @click="openPreview(row as PlatformRow)"
              >
                权限预览
              </el-button>
              <ActionGate page-code="system-users" action-key="system.users.edit">
                <el-button
                  text
                  size="small"
                  data-testid="user-edit"
                  @click="openEdit(row as PlatformRow)"
                >
                  编辑
                </el-button>
              </ActionGate>
              <ActionGate page-code="system-users" action-key="system.users.disable">
                <el-button
                  v-if="rowText(row as PlatformRow, 'status', '') === DISPLAY_CODES.userStatus.active"
                  text
                  size="small"
                  type="danger"
                  data-testid="user-disable"
                  @click="askDisable(row as PlatformRow)"
                >
                  停用
                </el-button>
              </ActionGate>
              <ActionGate page-code="system-users" action-key="system.users.enable">
                <el-button
                  v-if="([DISPLAY_CODES.userStatus.locked, DISPLAY_CODES.userStatus.disabled] as string[]).includes(rowText(row as PlatformRow, 'status', ''))"
                  text
                  size="small"
                  data-testid="user-enable"
                  @click="askEnable(row as PlatformRow)"
                >
                  启用
                </el-button>
              </ActionGate>
              <ActionGate page-code="system-users" action-key="system.users.reset-password">
                <el-button
                  text
                  size="small"
                  type="danger"
                  data-testid="user-reset-password-action"
                  @click="openResetPassword(row as PlatformRow)"
                >
                  重置密码
                </el-button>
              </ActionGate>
              <ActionGate page-code="system-users" action-key="system.users.revoke-sessions">
                <el-button
                  text
                  size="small"
                  data-testid="user-revoke-sessions"
                  @click="askRevokeSessions(row as PlatformRow)"
                >
                  撤销全部会话
                </el-button>
              </ActionGate>
            </div>
          </template>
        </DataTable>
      </section>

      <UserCreateDialog v-model="createOpen" @created="refreshAfterCreate" />
      <UserEditDialog v-model="editOpen" :user="selectedEditableUser" @updated="refreshAfterProfileSave" />
      <UserResetPasswordDialog v-model="resetPasswordOpen" :user="selectedEditableUser" @reset="refreshAfterPasswordReset" />

      <UserRoleDrawer
        v-model="roleDrawerOpen"
        :user-id="selectedUser?.id ?? null"
        :username="selectedUser === null ? '' : displayNameOf(selectedUser)"
        :role-choices="roleChoices"
        :role-choices-loading="roleLoading"
        :role-choices-permission-denied="rolePermissionDenied"
        @saved="refreshAfterRoleSave"
      />

      <FormDrawer
        :model-value="previewOpen"
        :title="previewUser === null ? '权限预览' : '权限预览 · ' + displayNameOf(previewUser)"
        size="lg"
        @update:model-value="closePreview"
      >
        <UserPermissionPreview :preview="preview" :loading="previewLoading" :error="previewError" @retry="loadPreview" />
        <template #footer="{ cancel }">
          <el-button @click="cancel">关闭</el-button>
        </template>
      </FormDrawer>

      <FormDialog
        :model-value="pendingAction !== null"
        :title="confirmTitle"
        size="sm"
        confirm-text="确认"
        :confirm-loading="actionLoading"
        :dirty="statusReason !== ''"
        @update:model-value="(open: boolean) => { if (!open) closeConfirm() }"
        @confirm="confirmPending"
      >
        <div data-testid="confirm-message">
          <p>{{ confirmMessage }}</p>
          <BusinessForm :model="({ statusReason } as unknown as Record<string, unknown>)" :columns="1">
            <BusinessField label="操作原因" prop="statusReason">
              <el-input v-model="statusReason" data-testid="confirm-reason" maxlength="255" placeholder="至少 3 个字符" />
            </BusinessField>
          </BusinessForm>
          <p v-if="actionError" class="inline-error" role="alert" data-testid="role-error">{{ actionError }}</p>
        </div>
        <template #footer="{ confirm, cancel, loading: confirmBusy }">
          <el-button :disabled="confirmBusy" @click="cancel">取消</el-button>
          <el-button type="danger" :loading="confirmBusy" data-testid="confirm-ok" @click="confirm">确认</el-button>
        </template>
      </FormDialog>
    </PageShell>
  </UiPermissionGate>
</template>

<style scoped>
.user-filters {
  display: block;
}
.user-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
}
.user-filter {
  min-width: 150px;
}
</style>
