<script setup lang="ts">
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { computed, onMounted, reactive, ref } from 'vue'
import { ArrowDown } from '@element-plus/icons-vue'
import { ApiError, errorCopy } from '@/api/errors'
import { resourceDelete, resourceGet, resourcePatch, resourcePost } from '@/api/resourceClient'
import ActionGate from '@/components/ActionGate.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import { useSessionStore } from '@/stores/session'
import { nextIdempotencyKey, rowText, rowsFrom, type PlatformRow } from '../platformRead'
import RoleAuthorizationDrawer from '../components/RoleAuthorizationDrawer.vue'
import RoleMembersDrawer from '../components/RoleMembersDrawer.vue'
import { formatDateTimeInTimezone, todayBusinessDate } from '@/utils/format'

const PAGE = 'system-roles'
const ROLE_READ = 'iam.role.read'
const session = useSessionStore()
const canRead = computed(() => session.can(ROLE_READ))
const allowed = (key: string) => canRead.value && session.canAction(PAGE, key)
const roles = ref<PlatformRow[]>([])
const loading = ref(false)
const error = ref('')
const forbidden = ref(false)
const message = ref('')
const authorizationConflict = ref('')
const permissionRefreshError = ref('')
const permissionRefreshLoading = ref(false)
const formOpen = ref(false)
const formMode = ref<'create' | 'edit' | 'copy'>('create')
const formSaving = ref(false)
const formError = ref('')
const confirmDelete = ref(false)
const deleting = ref(false)
const deleteError = ref('')
const deleteTarget = ref<PlatformRow | null>(null)
const selectedRole = ref<PlatformRow | null>(null)
const authOpen = ref(false)
const membersOpen = ref(false)
const query = reactive({ keyword: '', status: '', kind: '' })
const filters = reactive({ keyword: '', status: '', kind: '' })
const form = reactive({ code: '', name: '', purpose: '', kind: 'NORMAL', status: 'ACTIVE', temporary: false, expires_at: '' })
const formSnapshot = ref({ ...form })
const formDirty = computed(() => (Object.keys(formSnapshot.value) as Array<keyof typeof form>)
  .some((field) => form[field] !== formSnapshot.value[field]))
const page = ref(1)
const pageSize = ref(20)

const columns: DataTableColumn[] = [
  { key: 'name', label: '角色名称', width: 160 },
  { key: 'code', label: '编号 / 用途', minWidth: 240 },
  { key: 'status', label: '状态', width: 96 },
  { key: 'kind', label: '类型', width: 105 },
  { key: 'member_count', label: '用户数', width: 88, align: 'right' },
  { key: 'page_count', label: '页面数', width: 88, align: 'right' },
  { key: 'capability_count', label: '权限数', width: 88, align: 'right' },
  { key: 'updated_at', label: '更新时间', width: 160 },
  { key: 'actions', label: '操作', width: 220, fixed: 'right', align: 'center' },
]
const filteredRoles = computed(() => roles.value.filter((role) => {
  const keyword = filters.keyword.trim().toLocaleLowerCase()
  const matchesText = !keyword || `${rowText(role, 'name', '')} ${rowText(role, 'code', '')} ${rowText(role, 'purpose', '')}`.toLocaleLowerCase().includes(keyword)
  return matchesText && (!filters.status || rowText(role, 'status', '') === filters.status) && (!filters.kind || rowText(role, 'kind', 'NORMAL') === filters.kind)
}))
const pagedRoles = computed(() => filteredRoles.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
const isProtected = (role: PlatformRow) => role.protected === true || rowText(role, 'code', '').toUpperCase() === 'SUPER_ADMIN'
const currentRoleVersion = computed(() => Number(selectedRole.value?.version ?? 1))
const formTitle = computed(() => ({ create: '新增角色', edit: '编辑角色', copy: '复制角色' })[formMode.value])
const formTitleHelp = computed(() => formMode.value === 'create' ? '空角色创建后，再通过授权与成员维护完成闭环。' : formMode.value === 'copy' ? '复制授权不会复制角色成员。' : '角色编号保持不变，状态通过生命周期操作调整。')
const lifecycleOpen = ref(false)
const lifecycleLoading = ref(false)
const lifecycleError = ref('')
const lifecyclePreviewCount = ref(0)
const lifecycleReason = ref('')
const lifecycleTarget = ref<{ kind: 'disable' | 'activate'; role: PlatformRow } | null>(null)
const lifecycleTitle = computed(() => lifecycleTarget.value?.kind === 'disable' ? '停用角色' : '启用角色')
const expectedReferenceText = computed(() => {
  const target = deleteTarget.value
  if (!target) return ''
  const count = Number(target.member_count ?? target.active_member_count ?? 0)
  return count > 0 ? `当前有 ${count} 个成员绑定；服务端会校验引用，冲突不会自动移除成员。` : '删除前服务端仍会检查工作流、生命周期及其他角色引用。'
})

async function load(): Promise<void> {
  if (!canRead.value) { forbidden.value = true; roles.value = []; return }
  loading.value = true; error.value = ''; forbidden.value = false
  try { roles.value = rowsFrom(await resourceGet<unknown>('/v1/roles'), 'roles'); page.value = Math.min(page.value, Math.max(1, Math.ceil(filteredRoles.value.length / pageSize.value))) }
  catch (reason) { forbidden.value = reason instanceof ApiError && (reason.status === 403 || reason.code === 'FORBIDDEN'); error.value = forbidden.value ? '' : errorCopy(reason); roles.value = [] }
  finally { loading.value = false }
}
function search(value: Record<string, unknown>) { filters.keyword = String(value.keyword ?? ''); filters.status = String(value.status ?? ''); filters.kind = String(value.kind ?? ''); page.value = 1 }
function resetSearch() { query.keyword = ''; query.status = ''; query.kind = ''; search({}) }
function openForm(mode: typeof formMode.value, initial: typeof form): void {
  formMode.value = mode
  formError.value = ''
  Object.assign(form, initial)
  formSnapshot.value = { ...form }
  formOpen.value = true
}
function openCreate() {
  openForm('create', { code: '', name: '', purpose: '', kind: 'NORMAL', status: 'ACTIVE', temporary: false, expires_at: '' })
}
function openEdit(role: PlatformRow) {
  if (!allowed('system.roles.rename') || isProtected(role) || role.actions && (role.actions as PlatformRow).edit === false) return
  selectedRole.value = role
  openForm('edit', {
    code: rowText(role, 'code', ''),
    name: rowText(role, 'name', ''),
    purpose: rowText(role, 'purpose', ''),
    kind: rowText(role, 'kind', 'NORMAL'),
    status: rowText(role, 'status', 'ACTIVE'),
    temporary: rowText(role, 'kind') === 'TEMPORARY',
    expires_at: rowText(role, 'expires_at', '').slice(0, 10),
  })
}
function openCopy(role: PlatformRow) {
  if (!allowed('system.roles.copy')) return
  selectedRole.value = role
  openForm('copy', {
    code: '',
    name: `${rowText(role, 'name', rowText(role, 'code'))}（副本）`,
    purpose: rowText(role, 'purpose', ''),
    kind: 'NORMAL',
    status: 'ACTIVE',
    temporary: false,
    expires_at: '',
  })
}
function openAuthorization(role: PlatformRow) { selectedRole.value = role; authorizationConflict.value = ''; authOpen.value = true }
function onAuthorizationConflict(reason: string) { authorizationConflict.value = reason }
async function refreshSessionPermissions(): Promise<void> {
  permissionRefreshLoading.value = true
  permissionRefreshError.value = ''
  try {
    await session.loadPermissions()
  } catch {
    permissionRefreshError.value = '权限已保存，但当前会话刷新失败。请重试刷新权限。'
  } finally {
    permissionRefreshLoading.value = false
  }
}
function openMembers(role: PlatformRow) {
  if (!allowed('system.roles.members') || isProtected(role) || (role.actions as PlatformRow | undefined)?.assign_users === false) return
  selectedRole.value = role
  membersOpen.value = true
}
function openDelete(role: PlatformRow) { if (!allowed('system.roles.delete') || isProtected(role) || (role.actions && (role.actions as PlatformRow).delete === false)) return; deleteTarget.value = role; deleteError.value = ''; confirmDelete.value = true }
async function askDisable(role: PlatformRow): Promise<void> {
  if (!allowed('system.roles.disable') || isProtected(role) || rowText(role, 'status', '') !== 'ACTIVE') return
  lifecycleTarget.value = { kind: 'disable', role }
  lifecyclePreviewCount.value = 0
  lifecycleReason.value = ''
  lifecycleError.value = ''
  lifecycleOpen.value = true
  lifecycleLoading.value = true
  try {
    const preview = await resourceGet<unknown>(`/v1/roles/${encodeURIComponent(rowText(role, 'code', ''))}/disable-preview`)
    const record = (preview && typeof preview === 'object' ? preview : {}) as PlatformRow
    lifecyclePreviewCount.value = Number(record.affected_user_count ?? 0)
  } catch (reason) {
    lifecycleError.value = errorCopy(reason)
  } finally {
    lifecycleLoading.value = false
  }
}
function askActivate(role: PlatformRow): void {
  if (!allowed('system.roles.activate') || isProtected(role) || !['DRAFT', 'DISABLED'].includes(rowText(role, 'status', ''))) return
  lifecycleTarget.value = { kind: 'activate', role }
  lifecyclePreviewCount.value = 0
  lifecycleReason.value = ''
  lifecycleError.value = ''
  lifecycleOpen.value = true
}
async function submitLifecycle(): Promise<void> {
  const target = lifecycleTarget.value
  if (!target || lifecycleLoading.value) return
  if (target.kind === 'disable' && lifecycleReason.value.trim().length < 3) {
    lifecycleError.value = '停用原因至少需要 3 个字符。'
    return
  }
  lifecycleLoading.value = true
  lifecycleError.value = ''
  try {
    const code = encodeURIComponent(rowText(target.role, 'code', ''))
    await resourcePost(
      `/v1/roles/${code}/${target.kind}`,
      target.kind === 'disable' ? { reason: lifecycleReason.value.trim() } : {},
      { idempotencyKey: nextIdempotencyKey(`role-${target.kind}-${code}`) },
    )
    lifecycleOpen.value = false
    message.value = target.kind === 'disable' ? '角色已停用，当前成员关系已失效。' : '角色已启用；历史成员不会自动恢复。'
    await load()
  } catch (reason) {
    lifecycleError.value = errorCopy(reason)
  } finally {
    lifecycleLoading.value = false
  }
}
function validForm(): boolean {
  if (form.name.trim().length < 3) { formError.value = '角色名称至少需要 3 个字符。'; return false }
  if (form.purpose.trim().length < 8) { formError.value = '请填写至少 8 个字符的角色用途。'; return false }
  if (formMode.value !== 'edit' && !/^[A-Za-z][A-Za-z0-9_]{1,63}$/.test(form.code.trim())) { formError.value = '编号需以英文字母开头，且只包含字母、数字和下划线。'; return false }
  if (form.temporary && !form.expires_at) { formError.value = '临时角色必须填写有效期。'; return false }
  return true
}
async function submitForm(): Promise<void> {
  if (!validForm() || formSaving.value) return
  formSaving.value = true; formError.value = ''
  try {
    const kind = form.temporary ? 'TEMPORARY' : 'NORMAL'
    const expiresAt = form.temporary ? form.expires_at : null
    const body = { name: form.name.trim(), purpose: form.purpose.trim(), kind, expires_at: expiresAt }
    if (formMode.value === 'edit') {
      await resourcePatch(`/v1/roles/${encodeURIComponent(form.code)}`, body, { idempotencyKey: nextIdempotencyKey(`role-rename-${form.code}`) })
    } else if (formMode.value === 'copy') {
      await resourcePost(`/v1/roles/${encodeURIComponent(rowText(selectedRole.value ?? {}, 'code', ''))}/copy`, { code: form.code.trim().toUpperCase(), ...body }, { idempotencyKey: nextIdempotencyKey(`role-copy-${form.code}`) })
    } else {
      await resourcePost('/v1/roles', {
        code: form.code.trim().toUpperCase(),
        ...body,
        status: form.status,
        reason: '角色工作台创建角色',
      }, { idempotencyKey: nextIdempotencyKey(`role-create-${form.code}`) })
    }
    formOpen.value = false
    message.value = formMode.value === 'edit' ? '角色信息已更新。' : formMode.value === 'copy' ? '角色已复制，成员不会一并复制。' : '空角色已创建，请继续配置授权与成员。'
    await load()
  } catch (reason) { formError.value = errorCopy(reason) }
  finally { formSaving.value = false }
}
async function removeRole(): Promise<void> {
  const role = deleteTarget.value
  if (!role || !allowed('system.roles.delete') || isProtected(role) || deleting.value) return
  deleting.value = true; deleteError.value = ''
  try { await resourceDelete(`/v1/roles/${encodeURIComponent(rowText(role, 'code', ''))}`, { idempotencyKey: nextIdempotencyKey(`role-delete-${rowText(role, 'code', '')}`) }); confirmDelete.value = false; message.value = '角色已删除。'; await load() }
  catch (reason) { deleteError.value = errorCopy(reason) }
  finally { deleting.value = false }
}
const roleKinds: Record<string, string> = { NORMAL: '常设', TEMPORARY: '临时', PROTECTED: '保护角色' }
const roleStatuses: Record<string, string> = { ACTIVE: '启用', DISABLED: '停用', DRAFT: '草稿', RETIRED: '已退役' }
async function markAuthorizationSaved() {
  message.value = '角色授权已保存。'
  permissionRefreshError.value = ''
  await load()
  await refreshSessionPermissions()
}
onMounted(load)
</script>

<template>
  <UiPermissionGate permission-key="platform.system-roles" operation="read">
    <main class="page-stack system-role-page" data-testid="system-roles-page">
      <header class="page-header">
        <div><h1 class="visually-hidden">角色工作台</h1><p class="muted">角色基础信息与授权分别维护；页面访问、动作、数据范围和字段档位保持独立。</p></div>
        <div class="platform-inline-actions">
          <span class="plain-chip">{{ filteredRoles.length }} 个角色</span>
          <el-button text :disabled="loading" @click="load">刷新</el-button>
          <ActionGate v-if="canRead && !forbidden" page-code="system-roles" action-key="system.roles.create"><el-button data-testid="role-create" @click="openCreate">新增角色</el-button></ActionGate>
        </div>
      </header>
      <p v-if="forbidden || !canRead" class="inline-error" role="alert" data-testid="roles-forbidden">无权读取角色目录；需要 iam.role.read 能力。</p>
      <p v-if="error" role="alert" class="inline-error">{{ error }}</p>
      <p v-if="message" role="status" class="inline-success">{{ message }}</p>
      <p v-if="authorizationConflict" class="inline-warning" role="alert" data-testid="role-conflict-message">{{ authorizationConflict }}</p>
      <p v-if="permissionRefreshError" class="inline-warning" role="alert" data-testid="role-permission-refresh-error">
        {{ permissionRefreshError }}
        <el-button text :loading="permissionRefreshLoading" data-testid="role-permission-refresh-retry" @click="refreshSessionPermissions">重试</el-button>
      </p>
      <section v-if="canRead && !forbidden" class="panel role-list-panel">
        <div class="panel__header"><h2 class="panel__title">角色列表</h2><span class="panel__subtitle">超级管理员受系统保护。普通预设角色可按页面提供的操作管理。</span></div>
        <div class="panel__body">
          <SearchPanel :model-value="query" :defaults="{ keyword: '', status: '', kind: '' }" :whitelist="['keyword', 'status', 'kind']" :loading="loading" submit-test-id="role-search-submit" reset-test-id="role-search-reset" @update:model-value="Object.assign(query, $event)" @query="search" @reset="resetSearch">
            <SearchField label="角色名称 / 编号 / 用途" prop="keyword"><el-input v-model="query.keyword" clearable placeholder="搜索名称、稳定编号或用途" data-testid="role-search-keyword" /></SearchField>
            <SearchField label="状态" prop="status"><el-select v-model="query.status" clearable placeholder="全部状态" data-testid="role-search-status"><el-option label="启用" value="ACTIVE" /><el-option label="停用" value="DISABLED" /><el-option label="草稿" value="DRAFT" /></el-select></SearchField>
            <SearchField label="类型" prop="kind"><el-select v-model="query.kind" clearable placeholder="全部类型" data-testid="role-search-kind"><el-option label="常设" value="NORMAL" /><el-option label="临时" value="TEMPORARY" /><el-option label="保护角色" value="PROTECTED" /></el-select></SearchField>
          </SearchPanel>
        </div>
        <div class="panel__body system-role-page__table">
          <DataTable :columns="columns" :rows="pagedRoles" :total="filteredRoles.length" :page="page" :page-size="pageSize" :loading="loading" :error="error || null" row-key="code" layout="fixed" :row-test-id="(row) => `role-row-${rowText(row, 'code', '')}`" @update:page="page = $event" @update:page-size="pageSize = $event" @retry="load">
            <template #cell-name="{ row }"><el-button link class="role-name-link" :data-testid="`role-view-${rowText(row, 'code', '')}`" @click="openAuthorization(row as PlatformRow)">{{ rowText(row, 'name') }}</el-button><p v-if="isProtected(row as PlatformRow)" class="muted small">系统保护</p></template>
            <template #cell-code="{ row }"><code>{{ rowText(row as PlatformRow, 'code') }}</code><p class="role-purpose">{{ rowText(row as PlatformRow, 'purpose') }}</p></template>
            <template #cell-status="{ row }"><el-tag :type="rowText(row as PlatformRow, 'status') === 'ACTIVE' ? 'success' : 'info'">{{ roleStatuses[rowText(row, 'status', '')] ?? '未知状态' }}</el-tag></template>
            <template #cell-kind="{ row }">{{ roleKinds[rowText(row, 'kind', '')] ?? '未知类型' }}</template>
            <template #cell-member_count="{ row }">{{ rowText(row as PlatformRow, 'member_count', '0') }}</template>
            <template #cell-page_count="{ row }">{{ rowText(row as PlatformRow, 'page_count', '0') }}</template>
            <template #cell-capability_count="{ row }">{{ rowText(row as PlatformRow, 'capability_count', rowText(row as PlatformRow, 'counts.capabilities', '0')) }}</template>
            <template #cell-updated_at="{ row }">{{ formatDateTimeInTimezone(rowText(row, 'updated_at', '')) }}</template>
            <template #cell-actions="{ row }">
              <div class="role-row-actions">
                <ActionGate page-code="system-roles" action-key="system.roles.save-authorization"><el-button link data-testid="role-view-action" @click="openAuthorization(row as PlatformRow)">查看</el-button></ActionGate>
                <ActionGate page-code="system-roles" action-key="system.roles.rename"><el-button v-if="!isProtected(row as PlatformRow) && (row.actions as PlatformRow | undefined)?.edit !== false" link :data-testid="`role-edit-${rowText(row as PlatformRow, 'code', '')}`" @click="openEdit(row as PlatformRow)">编辑</el-button></ActionGate>
                <ActionGate page-code="system-roles" action-key="system.roles.save-authorization"><el-button link :data-testid="`role-authorize-${rowText(row as PlatformRow, 'code', '')}`" @click="openAuthorization(row as PlatformRow)">授权</el-button></ActionGate>
                <el-dropdown trigger="click">
                  <el-button link>更多<el-icon class="el-icon--right"><ArrowDown /></el-icon></el-button><template #dropdown>
                    <el-dropdown-menu>
                      <ActionGate page-code="system-roles" action-key="system.roles.members"><el-dropdown-item :disabled="isProtected(row as PlatformRow) || (row.actions as PlatformRow | undefined)?.assign_users === false" :data-testid="`role-members-${rowText(row as PlatformRow, 'code', '')}`" @click="openMembers(row as PlatformRow)">分配用户</el-dropdown-item></ActionGate>
                      <ActionGate page-code="system-roles" action-key="system.roles.copy"><el-dropdown-item :data-testid="`role-copy-${rowText(row as PlatformRow, 'code', '')}`" @click="openCopy(row as PlatformRow)">复制</el-dropdown-item></ActionGate>
                      <ActionGate page-code="system-roles" action-key="system.roles.disable"><el-dropdown-item v-if="rowText(row as PlatformRow, 'status') === 'ACTIVE' && !isProtected(row as PlatformRow)" :data-testid="`role-disable-${rowText(row as PlatformRow, 'code', '')}`" @click="askDisable(row as PlatformRow)">停用</el-dropdown-item></ActionGate>
                      <ActionGate page-code="system-roles" action-key="system.roles.activate"><el-dropdown-item v-if="['DRAFT', 'DISABLED'].includes(rowText(row as PlatformRow, 'status')) && !isProtected(row as PlatformRow)" :data-testid="`role-activate-${rowText(row as PlatformRow, 'code', '')}`" @click="askActivate(row as PlatformRow)">恢复</el-dropdown-item></ActionGate>
                      <ActionGate page-code="system-roles" action-key="system.roles.delete"><el-dropdown-item v-if="!isProtected(row as PlatformRow) && (row.actions as PlatformRow | undefined)?.delete !== false" class="danger-item" :data-testid="`role-delete-${rowText(row as PlatformRow, 'code', '')}`" @click="openDelete(row as PlatformRow)">删除</el-dropdown-item></ActionGate>
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </div>
            </template>
            <template #empty-action><p v-if="filteredRoles.length === 0 && !loading" class="muted">可调整筛选条件或刷新角色目录。</p></template>
          </DataTable>
        </div>
      </section>

      <FormDialog v-model="formOpen" :title="formTitle" :dirty="formDirty" :confirm-loading="formSaving" :submit-error="formError" :confirm-text="formMode === 'copy' ? '复制角色' : formMode === 'edit' ? '保存' : '创建角色'" data-testid="role-form-dialog" @confirm="submitForm">
        <p class="muted">{{ formTitleHelp }}</p>
        <BusinessForm :model="form" :columns="2" @submit="submitForm">
          <BusinessField v-if="formMode !== 'edit'" label="稳定编号" prop="code"><el-input v-model="form.code" maxlength="64" data-testid="role-code" placeholder="例如 HR_SPECIALIST" /></BusinessField>
          <BusinessField label="角色名称" prop="name"><el-input v-model="form.name" maxlength="120" data-testid="role-name" /></BusinessField>
          <BusinessField label="用途说明" prop="purpose" :span="2"><el-input v-model="form.purpose" type="textarea" maxlength="255" data-testid="role-purpose" /></BusinessField>
          <template v-if="formMode !== 'edit'"><BusinessField label="是否临时" prop="temporary"><el-switch v-model="form.temporary" data-testid="role-temporary" /></BusinessField><BusinessField v-if="form.temporary" label="有效期至" prop="expires_at"><el-date-picker v-model="form.expires_at" type="date" value-format="YYYY-MM-DD" :disabled-date="(date: Date) => date.toISOString().slice(0, 10) < todayBusinessDate()" data-testid="role-expires-at" /></BusinessField><BusinessField label="状态" prop="status"><el-select v-model="form.status" data-testid="role-status"><el-option label="启用" value="ACTIVE" /><el-option label="草稿" value="DRAFT" /></el-select></BusinessField></template>
        </BusinessForm>
        <template #footer="{ confirm, cancel, loading: isLoading }"><div class="form-dialog__footer"><el-button :disabled="isLoading" @click="cancel">取消</el-button><el-button type="primary" :loading="isLoading" :disabled="formMode === 'copy' ? !allowed('system.roles.copy') : formMode === 'edit' ? !allowed('system.roles.rename') : !allowed('system.roles.create')" :data-testid="formMode === 'edit' ? 'role-form-confirm' : 'role-create-submit'" @click="confirm">{{ formMode === 'copy' ? '复制角色' : formMode === 'edit' ? '保存' : '创建角色' }}</el-button></div></template>
      </FormDialog>

      <FormDialog v-model="lifecycleOpen" :title="lifecycleTitle" :confirm-loading="lifecycleLoading" :submit-error="lifecycleError" :confirm-text="lifecycleTarget?.kind === 'disable' ? '确认停用' : '确认启用'" data-testid="role-lifecycle-dialog" @confirm="submitLifecycle">
        <div v-if="lifecycleTarget">
          <p v-if="lifecycleTarget.kind === 'disable'">停用后，当前 {{ lifecyclePreviewCount }} 个成员的关系将失效且不会自动恢复；历史记录保留。</p>
          <p v-else>启用只恢复角色定义，不会恢复已撤销的历史成员。</p>
          <BusinessForm v-if="lifecycleTarget.kind === 'disable'" :model="{ reason: lifecycleReason }" :columns="1">
            <BusinessField label="停用原因" prop="reason"><el-input v-model="lifecycleReason" maxlength="255" data-testid="role-lifecycle-reason" /></BusinessField>
          </BusinessForm>
        </div>
      </FormDialog>

      <FormDialog v-model="confirmDelete" title="删除角色" :confirm-loading="deleting" size="md" :close-on-click-modal="false" data-testid="role-delete-dialog"><p v-if="deleteTarget">确定删除 <strong>{{ rowText(deleteTarget, 'name') }}</strong>（<code>{{ rowText(deleteTarget, 'code') }}</code>）？</p><p class="inline-warning">{{ expectedReferenceText }}</p><p v-if="deleteError" role="alert" class="inline-error">{{ deleteError }}</p><template #footer><el-button :disabled="deleting" @click="confirmDelete = false">取消</el-button><el-button type="danger" :loading="deleting" @click="removeRole">确认删除</el-button></template></FormDialog>
      <RoleAuthorizationDrawer v-if="selectedRole" :role-code="rowText(selectedRole, 'code', '')" :role-version="currentRoleVersion" :open="authOpen" :editable="allowed('system.roles.save-authorization') && (selectedRole.actions as PlatformRow | undefined)?.edit !== false && !isProtected(selectedRole)" @update:open="authOpen = $event" @saved="markAuthorizationSaved" @conflict="onAuthorizationConflict" />
      <RoleMembersDrawer v-if="selectedRole" :role-code="rowText(selectedRole, 'code', '')" :role-name="rowText(selectedRole, 'name', '')" :role-version="currentRoleVersion" :open="membersOpen" :editable="allowed('system.roles.members') && !isProtected(selectedRole)" @update:open="membersOpen = $event" @saved="markAuthorizationSaved" />
    </main>
  </UiPermissionGate>
</template>

<style scoped>
.system-role-page__table { min-width: 0; }
.system-role-page__table :deep(.el-table) { table-layout: fixed; }
.system-role-page__table :deep(.el-table .cell) { overflow-wrap: anywhere; word-break: normal; }
.role-name-link { padding: 0; color: var(--v25-text-primary); font: inherit; font-weight: 600; text-align: left; text-decoration: underline; text-underline-offset: 2px; background: transparent; border: 0; cursor: pointer; }
.role-purpose { max-width: 420px; margin: 4px 0 0; color: var(--v25-text-muted); overflow-wrap: anywhere; }
.role-row-actions { display: flex; flex-wrap: nowrap; align-items: center; gap: 6px; white-space: nowrap; }
.role-row-actions :deep(.el-button) { padding-inline: 4px; }
.danger-item { color: var(--v25-danger); }
@media (max-width: 840px) { .role-row-actions { gap: 2px; } .role-row-actions :deep(.el-button) { padding-inline: 2px; } }
</style>
