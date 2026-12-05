<script setup lang="ts">
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import { ApiError, errorCopy } from '@/api/errors'
import { resourceDelete, resourceGet, resourcePatch, resourcePost } from '@/api/resourceClient'
import { useSessionStore } from '@/stores/session'
import { nextIdempotencyKey, rowNumber, rowText, rowsFrom, type PlatformRow } from '../platformRead'
import PagePermissionDrawer from '../components/PagePermissionDrawer.vue'
import PermissionCreateDialog, { type CompiledPermissionOption } from '../components/PermissionCreateDialog.vue'
import PermissionEditDialog from '../components/PermissionEditDialog.vue'
import { PAGE_REGISTRY } from '@/router/registry'

type PermissionRow = PlatformRow & {
  code: string
  name_zh: string
  module_code: string
  actions: string[]
  state: string
  risk: string
  role_count: number
  related_pages: PlatformRow[]
  related_page_codes: string[]
  related_page_count: number
  additional_page_count: number
  version: number
  catalog_version: number
}

type BindPageOption = {
  page_code: string
  label: string
  related: boolean
}

type PermissionDetail = PermissionRow & {
  anchors: string[]
  apis: string[]
  api_details: PlatformRow[]
}

const props = defineProps<{
  relatedPage?: { code: string; name: string; catalogVersion: number } | null
  canViewAll?: boolean
  refreshKey?: number
}>()
const emit = defineEmits<{
  'clear-related-page': []
  'catalog-changed': []
}>()

const session = useSessionStore()
const canRead = computed(() => session.can('iam.permission.read'))
const canCreate = computed(() => session.canAction('system-permissions', 'system.permissions.create'))
const canUpdate = computed(() => session.canAction('system-permissions', 'system.permissions.update'))
const canRetire = computed(() => session.canAction('system-permissions', 'system.permissions.retire'))
const canActivate = computed(() => session.canAction('system-permissions', 'system.permissions.activate'))
const canBindPage = computed(() => session.canAction('system-permissions', 'system.permissions.bind-page'))
const canDelete = computed(() => session.canAction('system-permissions', 'deleteAdminPermissionDraft'))
const compiledPermissionResources = computed<CompiledPermissionOption[]>(() => {
  const options = new Map<string, CompiledPermissionOption>()
  const add = (code: string, label: string): void => {
    if (code === '' || code === 'public' || options.has(code)) return
    options.set(code, {
      code,
      label,
      module_code: code.split('.')[0]?.toUpperCase() ?? '',
    })
  }

  for (const page of PAGE_REGISTRY) {
    if (props.relatedPage && page.name !== props.relatedPage.code) continue
    add(page.capability, `${page.menu?.label ?? page.name} · 读取`)
    for (const action of page.actions) add(action.capability, action.label)
  }

  return [...options.values()].sort((left, right) => left.code.localeCompare(right.code))
})

const loading = ref(true)
const loadError = ref<string | null>(null)
const forbidden = ref(false)
const actionError = ref<string | null>(null)
const message = ref('')
const rows = ref<PermissionRow[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const sort = ref('code')
const direction = ref<'asc' | 'desc'>('asc')
const catalogVersion = ref(0)
let listRequest = 0

const filters = reactive<Record<string, unknown>>({
  name: '',
  code: '',
  module: '',
  action: '',
  state: '',
  risk: '',
})
const filterDefaults: Record<string, unknown> = { ...filters }

const detail = ref<PermissionDetail | null>(null)
const detailLoading = ref(false)
const technicalOpen = ref(false)
const editOpen = ref(false)
const editTarget = ref<PlatformRow | null>(null)
const editSaving = ref(false)
const pendingRetire = ref<PermissionRow | null>(null)
const pendingDelete = ref<PermissionRow | null>(null)
const roleOpen = ref(false)
const roleTarget = ref<PermissionRow | null>(null)
const permissionDrawerOpen = ref(false)
const permissionDrawerPage = ref('')
const permissionDrawerName = ref('')
const createOpen = ref(false)
const createSaving = ref(false)
const bindPageOpen = ref(false)
const bindPageCode = ref('')
const bindPageOptions = ref<BindPageOption[]>([])
const bindPageTarget = ref<PermissionRow | null>(null)
const bindPageLoading = ref(false)
const bindPageError = ref(false)
let bindPageRequest = 0

watch(bindPageOpen, (open) => {
  if (open) return
  bindPageRequest++
  bindPageTarget.value = null
  bindPageLoading.value = false
}, { flush: 'sync' })

const columns: DataTableColumn[] = [
  { key: 'name_zh', label: '名称', minWidth: 180, sortable: true },
  { key: 'module_code', label: '模块', width: 130, sortable: true },
  { key: 'actions', label: '动作类型', width: 100 },
  { key: 'related_pages', label: '关联页面', minWidth: 220 },
  { key: 'state', label: '状态', width: 90, sortable: true },
  { key: 'risk', label: '风险', width: 90, sortable: true },
  { key: 'role_count', label: '角色数', width: 100, sortable: true },
  { key: 'operations', label: '操作', fixed: 'right', width: 180 },
]

const stateLabels: Record<string, string> = {
  ACTIVE: '启用',
  DRAFT: '草稿',
  DISABLED: '停用',
  RETIRED: '已退役',
}
const riskLabels: Record<string, string> = {
  low: '低风险',
  medium: '中风险',
  high: '高风险',
  critical: '极高风险',
}
const actionLabels: Record<string, string> = {
  accept: '接受',
  activate: '启用',
  adjust: '调整',
  admin: '管理',
  amend: '变更',
  approve: '审批',
  archive: '归档',
  'assign-roles': '分配角色',
  assign: '分配',
  authorize: '授权',
  bind: '绑定',
  cancel: '取消',
  close: '关闭',
  commit: '提交写入',
  complete: '完成',
  confirm: '确认',
  convert: '转换',
  copy: '复制',
  correct: '更正',
  read: '查看',
  create: '新增',
  decide: '审批决定',
  disable: '停用',
  download: '下载',
  end: '结束',
  update: '编辑',
  delete: '删除',
  grant: '授予',
  import: '导入',
  manage: '管理',
  prepare: '准备',
  retire: '退役',
  export: '导出',
  publish: '发布',
  reassign: '改派',
  rehire: '重新入职',
  renew: '续签',
  reopen: '重新打开',
  report: '统计',
  request: '申请',
  'reset-password': '重置密码',
  restore: '恢复',
  retract: '收回',
  retry: '重试',
  reverse: '冲销',
  review: '审核',
  'revoke-session': '撤销会话',
  revoke: '撤销',
  settle: '结算',
  sort: '排序',
  submit: '提交',
  sync: '同步',
  terminate: '终止',
  transfer: '调动',
  validate: '校验',
  version: '版本管理',
  withdraw: '撤回',
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
}

function normalisePermission(row: PlatformRow): PermissionRow {
  const code = rowText(row, 'code', '')
  const name = rowText(row, 'name_zh', rowText(row, 'name', '')).trim()
  const related = Array.isArray(row.related_pages) ? row.related_pages.filter((entry): entry is PlatformRow => typeof entry === 'object' && entry !== null) : []
  return {
    ...row,
    code,
    name_zh: name !== '' && name !== code ? name : '未命名权限',
    module_code: rowText(row, 'module_code', rowText(row, 'module', '—')),
    actions: stringArray(row.actions ?? row.action_types),
    state: rowText(row, 'state', rowText(row, 'status', 'DRAFT')),
    risk: rowText(row, 'risk', ''),
    role_count: rowNumber(row, 'role_count') ?? 0,
    related_pages: related,
    related_page_codes: stringArray(row.related_page_codes).length > 0
      ? stringArray(row.related_page_codes)
      : related.map((entry) => rowText(entry, 'page_code', '')).filter((code) => code !== ''),
    related_page_count: rowNumber(row, 'related_page_count') ?? related.length,
    additional_page_count: rowNumber(row, 'additional_page_count') ?? Math.max(0, related.length - 2),
    version: rowNumber(row, 'version') ?? 1,
    catalog_version: rowNumber(row, 'catalog_version') ?? 0,
  }
}

function isForbidden(reason: unknown): boolean {
  return reason instanceof ApiError && (reason.status === 403 || reason.code === 'FORBIDDEN')
}

function queryParams(): Record<string, unknown> {
  return {
    ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== '' && value !== null && value !== undefined)),
    ...(filters.module === '身份与权限' ? { module: 'IAM' } : {}),
    ...(props.relatedPage ? { related_page: props.relatedPage.code } : {}),
    page: page.value,
    page_size: pageSize.value,
    sort: sort.value,
    direction: direction.value,
  }
}

async function load(): Promise<void> {
  const request = ++listRequest
  if (!canRead.value) {
    forbidden.value = true
    loading.value = false
    return
  }
  loading.value = true
  loadError.value = null
  forbidden.value = false
  try {
    const record = await resourceGet<PlatformRow>('/v1/system/permissions', queryParams())
    if (request !== listRequest) return
    const version = rowNumber(record, 'catalog_version') ?? 0
    if (props.relatedPage && version !== props.relatedPage.catalogVersion) {
      rows.value = []
      total.value = 0
      loadError.value = '页面与权限目录版本已变化，请刷新页面目录后重试。'
      return
    }
    rows.value = rowsFrom(record).map(normalisePermission).filter((row) => row.code !== '')
    total.value = rowNumber(record, 'total') ?? rows.value.length
    page.value = rowNumber(record, 'page') ?? page.value
    pageSize.value = rowNumber(record, 'page_size') ?? pageSize.value
    catalogVersion.value = version
  } catch (reason) {
    if (request !== listRequest) return
    if (isForbidden(reason)) {
      forbidden.value = true
    } else {
      loadError.value = errorCopy(reason)
    }
  } finally {
    if (request === listRequest) loading.value = false
  }
}

async function refreshAfterMutation(): Promise<void> {
  emit('catalog-changed')
  await load()
  if (detail.value) await openDetail(detail.value)
  if (roleTarget.value) {
    const current = rows.value.find((row) => row.code === roleTarget.value?.code)
    if (current) roleTarget.value = current
    else roleOpen.value = false
  }
  await session.loadPermissions()
}

async function openDetail(row: PermissionRow): Promise<void> {
  detailLoading.value = true
  actionError.value = null
  try {
    const payload = await resourceGet<PlatformRow>(`/v1/system/permissions/${encodeURIComponent(row.code)}`)
    detail.value = {
      ...normalisePermission(payload),
      anchors: stringArray(payload.anchor_types),
      apis: stringArray(payload.apis),
      api_details: Array.isArray(payload.api_details)
        ? payload.api_details.filter((entry): entry is PlatformRow => typeof entry === 'object' && entry !== null)
        : [],
    }
  } catch (reason) {
    actionError.value = errorCopy(reason)
  } finally {
    detailLoading.value = false
  }
}

function openEdit(row: PlatformRow): void {
  editTarget.value = row
  editOpen.value = true
}

async function saveEdit(payload: Record<string, unknown>): Promise<void> {
  if (!canUpdate.value || editSaving.value || editTarget.value === null) return
  editSaving.value = true
  actionError.value = null
  message.value = ''
  const code = String(editTarget.value.code ?? '')
  try {
    const updated = await resourcePatch<PlatformRow>(
      `/v1/system/permissions/${encodeURIComponent(code)}`,
      payload,
      { idempotencyKey: nextIdempotencyKey(`permission-update-${code}`) },
    )
    if (detail.value?.code === code) {
      detail.value = {
        ...detail.value,
        ...normalisePermission(updated),
        anchors: stringArray(updated.anchor_types),
        apis: stringArray(updated.apis),
        api_details: Array.isArray(updated.api_details)
          ? updated.api_details.filter((entry): entry is PlatformRow => typeof entry === 'object' && entry !== null)
          : detail.value.api_details,
      }
    }
    await session.loadPermissions()
    emit('catalog-changed')
    await load()
    editOpen.value = false
    message.value = '权限中文元数据已保存；能力编码、API、数据范围和字段上限未改变。'
  } catch (reason) {
    if (reason instanceof ApiError && reason.code === 'CONFLICT') {
      actionError.value = '权限已被其他管理员修改，已重新加载最新数据，请复核后重试。'
      await load()
      await openDetail(normalisePermission({ code }))
    } else {
      actionError.value = errorCopy(reason)
    }
  } finally {
    editSaving.value = false
  }
}

function openCreatePermission(): void {
  createOpen.value = true
}

async function saveCreate(payload: Record<string, unknown>): Promise<void> {
  if (createSaving.value || !canCreate.value) return
  if (!compiledPermissionResources.value.some((option) => option.code === payload.code)) {
    actionError.value = '所选能力不在当前页面的编译合同中，请重新选择。'
    return
  }
  createSaving.value = true
  actionError.value = null
  message.value = ''
  try {
    await resourcePost<PlatformRow>('/v1/system/permissions', payload, {
      idempotencyKey: nextIdempotencyKey('permission-create'),
    })
    createOpen.value = false
    message.value = props.relatedPage
      ? '权限草稿已创建。可在权限目录启用草稿，再通过页面配置发布关联。'
      : '权限草稿已创建，能力身份来自编译注册合同。'
    await refreshAfterMutation()
  } catch (reason) {
    actionError.value = errorCopy(reason)
  } finally {
    createSaving.value = false
  }
}

function askRetire(row: PermissionRow): void {
  pendingRetire.value = row
}

async function confirmRetire(): Promise<void> {
  const row = pendingRetire.value
  if (row === null) return
  pendingRetire.value = null
  actionError.value = null
  message.value = ''
  try {
    await resourcePost<unknown>(
      `/v1/system/permissions/${encodeURIComponent(row.code)}/retire`,
      {
        expected_version: row.version,
        catalog_version: row.catalog_version || catalogVersion.value,
        reason: '权限管理停用',
      },
      { idempotencyKey: nextIdempotencyKey(`permission-retire-${row.code}`) },
    )
    message.value = '权限已停用；已有角色授权关系保留但不再生效。'
    await refreshAfterMutation()
    if (detail.value?.code === row.code) await openDetail({ ...row, state: 'RETIRED' } as PermissionRow)
  } catch (reason) {
    actionError.value = errorCopy(reason)
  }
}

async function activate(row: PermissionRow): Promise<void> {
  actionError.value = null
  message.value = ''
  try {
    await resourcePost<unknown>(
      `/v1/system/permissions/${encodeURIComponent(row.code)}/activate`,
      {
        expected_version: row.version,
        catalog_version: row.catalog_version || catalogVersion.value,
        reason: '权限管理恢复',
      },
      { idempotencyKey: nextIdempotencyKey(`permission-activate-${row.code}`) },
    )
    message.value = '权限已恢复；不会自动恢复任何角色授权。'
    await refreshAfterMutation()
  } catch (reason) {
    actionError.value = errorCopy(reason)
  }
}

function askDeleteDraft(row: PermissionRow): void {
  pendingDelete.value = row
}

async function confirmDeleteDraft(): Promise<void> {
  const row = pendingDelete.value
  if (row === null) return
  pendingDelete.value = null
  actionError.value = null
  message.value = ''
  try {
    if (row.state !== 'DRAFT') return
    await resourceDelete<unknown>(`/v1/system/permissions/${encodeURIComponent(row.code)}`, {
      body: { expected_version: row.version, catalog_version: row.catalog_version || catalogVersion.value },
      idempotencyKey: nextIdempotencyKey(`permission-delete-${row.code}`),
    })
    message.value = '权限草稿已删除。'
    await refreshAfterMutation()
  } catch (reason) {
    actionError.value = errorCopy(reason)
  }
}

function bindPageOptionsFor(row: PermissionRow, payload: unknown): BindPageOption[] {
  const relatedPages = new Map(row.related_pages.map((page) => [
    rowText(page, 'page_code', ''),
    rowText(page, 'name_zh', rowText(page, 'page_code', '')),
  ]))
  const relatedCodes = new Set([...relatedPages.keys(), ...row.related_page_codes])
  const registered = new Map(PAGE_REGISTRY.filter((page) => page.capability !== 'public').map((page) => [page.name, page]))
  const options = new Map<string, BindPageOption>()

  for (const page of rowsFrom(payload, 'page_options')) {
    const code = rowText(page, 'page_code', '')
    if (!registered.has(code)) continue
    options.set(code, {
      page_code: code,
      label: rowText(page, 'name_zh', relatedPages.get(code) ?? code),
      related: relatedCodes.has(code),
    })
  }

  const sorted: BindPageOption[] = []
  for (const code of relatedCodes) {
    const option = options.get(code)
    if (option !== undefined) {
      sorted.push(option)
    } else if (code !== '' && !registered.has(code)) {
      sorted.push({ page_code: code, label: relatedPages.get(code) ?? code, related: true })
    }
  }
  for (const code of registered.keys()) {
    const option = options.get(code)
    if (!relatedCodes.has(code) && option !== undefined) sorted.push(option)
  }

  return sorted
}

async function loadBindPageOptions(): Promise<void> {
  const row = bindPageTarget.value
  if (row === null) return
  const request = ++bindPageRequest
  bindPageOptions.value = []
  bindPageCode.value = ''
  bindPageLoading.value = true
  bindPageError.value = false
  try {
    const payload = await resourceGet<PlatformRow>(`/v1/system/permissions/${encodeURIComponent(row.code)}`, { include: 'page_options' })
    if (request !== bindPageRequest) return
    if (!Array.isArray(payload.page_options)) {
      bindPageError.value = true
      return
    }
    bindPageOptions.value = bindPageOptionsFor(row, payload)
    bindPageCode.value = bindPageOptions.value[0]?.page_code ?? ''
  } catch {
    if (request === bindPageRequest) bindPageError.value = true
  } finally {
    if (request === bindPageRequest) bindPageLoading.value = false
  }
}

function openBindPage(row: PermissionRow): void {
  bindPageTarget.value = row
  bindPageOpen.value = true
  void loadBindPageOptions()
}

function confirmBindPage(): void {
  const selected = bindPageOptions.value.find((option) => option.page_code === bindPageCode.value)
  if (selected === undefined) return
  permissionDrawerPage.value = selected.page_code
  permissionDrawerName.value = selected.label
  bindPageOpen.value = false
  permissionDrawerOpen.value = true
}

function openRoles(row: PermissionRow): void {
  roleTarget.value = row
  roleOpen.value = true
}

function onSearch(value: Record<string, unknown>): void {
  for (const key of Object.keys(filters)) filters[key] = value[key] ?? ''
  page.value = 1
  void load()
}

function onReset(value: Record<string, unknown>): void {
  for (const key of Object.keys(filters)) filters[key] = value[key] ?? ''
  page.value = 1
  void load()
}

function changePage(value: number): void {
  page.value = value
  void load()
}

function changePageSize(value: number): void {
  pageSize.value = value
  page.value = 1
  void load()
}

function onSort(payload: { prop: string; order: 'ascending' | 'descending' | null }): void {
  const allowed = new Set([
    'code', 'name_zh', 'module_code', 'state', 'risk', 'role_count', 'user_count', 'version',
  ])
  if (payload.order === null || !allowed.has(payload.prop)) {
    sort.value = 'code'
    direction.value = 'asc'
  } else {
    sort.value = payload.prop
    direction.value = payload.order === 'descending' ? 'desc' : 'asc'
  }
  void load()
}

function actionLabel(action: string): string {
  return actionLabels[action.toLowerCase()] ?? '未知动作'
}

function moduleLabel(value: unknown): string {
  if (typeof value !== 'string' || value === '' || value === '—') return '未分类'
  return value.toUpperCase() === 'IAM' ? '身份与权限' : value
}

function relatedPageLabel(page: PlatformRow): string {
  return rowText(page, 'name_zh', rowText(page, 'page_code', '页面'))
}

watch(() => props.relatedPage?.code, () => {
  page.value = 1
  rows.value = []
  detail.value = null
  roleOpen.value = false
})
watch([() => props.relatedPage?.code, () => props.relatedPage?.catalogVersion, () => props.refreshKey], () => {
  void load()
})
onUnmounted(() => { listRequest++ })
onMounted(load)
</script>

<template>
  <UiPermissionGate permission-key="platform.system-permissions" operation="read">
    <section data-testid="system-permissions-page" class="panel workbench-section" :aria-busy="loading">
      <header class="workbench-section__header">
        <h2 class="panel__title">{{ props.relatedPage ? `${props.relatedPage.name} · 关联权限` : '权限目录' }}</h2>
        <div class="permission-actions">
          <el-button v-if="props.relatedPage" plain @click="emit('clear-related-page')">{{ props.canViewAll === false ? '关闭关联权限' : '查看全部权限' }}</el-button>
          <el-button plain :disabled="loading" data-testid="system-permissions-refresh" @click="load">刷新</el-button>
          <el-button
            v-if="session.uiCan('platform.system-permissions', 'create') && canCreate && compiledPermissionResources.length > 0"
            type="primary"
            data-testid="system-permissions-create"
            @click="openCreatePermission"
          >
            新增权限
          </el-button>
        </div>
      </header>

      <section v-if="forbidden" class="panel" data-testid="system-permissions-forbidden">
        <div class="panel__body">
          <h2 class="panel__title">无权访问权限管理</h2>
          <p class="muted">当前账号缺少“读取权限目录”能力，请联系系统管理员。</p>
        </div>
      </section>

      <template v-else>
        <SearchPanel
          :model-value="filters"
          :defaults="filterDefaults"
          :whitelist="['name', 'code', 'module', 'action', 'state', 'risk']"
          :loading="loading"
          submit-test-id="system-permissions-search-submit"
          reset-test-id="system-permissions-search-reset"
          @update:model-value="(value: Record<string, unknown>) => Object.assign(filters, value)"
          @query="onSearch"
          @reset="onReset"
        >
          <SearchField label="中文名称" prop="name">
            <el-input v-model="filters.name as string" clearable data-testid="system-permissions-filter-name" />
          </SearchField>
          <SearchField label="权限编码" prop="code">
            <el-input v-model="filters.code as string" clearable data-testid="system-permissions-filter-code" />
          </SearchField>
          <SearchField label="模块" prop="module">
            <el-input v-model="filters.module as string" clearable data-testid="system-permissions-filter-module" />
          </SearchField>
          <SearchField label="动作类型" prop="action">
            <el-input v-model="filters.action as string" clearable data-testid="system-permissions-filter-action" />
          </SearchField>
          <SearchField label="状态" prop="state">
            <el-select v-model="filters.state as string" clearable data-testid="system-permissions-filter-state">
              <el-option label="启用" value="ACTIVE" />
              <el-option label="草稿" value="DRAFT" />
              <el-option label="停用" value="DISABLED" />
              <el-option label="已退役" value="RETIRED" />
            </el-select>
          </SearchField>
          <SearchField label="风险" prop="risk">
            <el-select v-model="filters.risk as string" clearable data-testid="system-permissions-filter-risk">
              <el-option label="低风险" value="low" />
              <el-option label="中风险" value="medium" />
              <el-option label="高风险" value="high" />
              <el-option label="极高风险" value="critical" />
            </el-select>
          </SearchField>
        </SearchPanel>

        <p v-if="loadError" class="inline-error" role="alert" data-testid="system-permissions-error">{{ loadError }}</p>
        <el-button v-if="loadError" plain data-testid="system-permissions-retry" @click="load">重试</el-button>
        <p v-if="actionError" class="inline-error" role="alert" data-testid="system-permissions-action-error">{{ actionError }}</p>
        <p v-if="message" class="inline-success" data-testid="system-permissions-message">{{ message }}</p>

        <section v-if="!loading && loadError === null && rows.length === 0" class="panel" data-testid="system-permissions-empty">
          <div class="panel__body">
            <h2 class="panel__title">暂无权限资源</h2>
            <p class="muted">当前筛选条件下没有权限资源。</p>
          </div>
        </section>

        <DataTable
          v-else
          class="permission-catalog__table"
          :columns="columns"
          :rows="rows as unknown as Array<Record<string, unknown>>"
          :total="total"
          :page="page"
          :page-size="pageSize"
          :loading="loading"
          :error="loadError"
          layout="fixed"
          row-key="code"
          data-testid="system-permissions-table"
          empty-title="暂无权限资源"
          @update:page="(value: number) => changePage(value)"
          @update:page-size="(value: number) => changePageSize(value)"
          @sort-change="(payload: { prop: string; order: 'ascending' | 'descending' | null }) => onSort(payload)"
          @retry="load"
        >
          <template #cell-name_zh="{ row }">
            <div>
              <strong>{{ row.name_zh }}</strong>
              <el-collapse v-if="technicalOpen" class="small muted">
                <el-collapse-item title="管理员技术详情">
                  <p class="mono">{{ row.code }}</p>
                </el-collapse-item>
              </el-collapse>
            </div>
          </template>
          <template #cell-module_code="{ row }">
            <span>{{ moduleLabel(row.module_code) }}</span>
          </template>
          <template #cell-actions="{ row }">
            <span>{{ (row.actions as string[]).map(actionLabel).join('、') || '—' }}</span>
          </template>
          <template #cell-related_pages="{ row }">
            <span v-if="(row.related_pages as PlatformRow[]).length === 0" class="muted">未关联页面</span>
            <span v-else class="relation-tags">
              <el-tag
                v-for="entry in (row.related_pages as PlatformRow[]).slice(0, 2)"
                :key="String(entry.page_code)"
                size="small"
                effect="plain"
              >
                {{ relatedPageLabel(entry) }}
              </el-tag>
              <span v-if="row.additional_page_count > 0" class="muted">+{{ row.additional_page_count }}</span>
            </span>
          </template>
          <template #cell-state="{ row }">
            <span class="plain-chip">{{ stateLabels[String(row.state)] ?? row.state }}</span>
          </template>
          <template #cell-risk="{ row }">
            <span>{{ riskLabels[String(row.risk)] ?? (row.risk || '未标注') }}</span>
          </template>
          <template #cell-role_count="{ row }">
            <span>{{ row.role_count }}</span>
          </template>
          <template #cell-operations="{ row }">
            <div class="permission-actions">
              <el-button link size="small" :data-testid="`permission-detail-${row.code}`" @click="openDetail(row)">
                详情
              </el-button>
              <UiPermissionGate permission-key="platform.system-permissions" operation="update">
                <el-button
                  v-if="canUpdate || canBindPage"
                  link
                  size="small"
                  :data-testid="`${canUpdate ? 'permission-edit' : 'permission-move'}-${row.code}`"
                  @click="openEdit(row)"
                >
                  {{ canUpdate ? '编辑' : '调整归属' }}
                </el-button>
              </UiPermissionGate>
              <el-button
                v-if="session.uiCan('platform.system-permissions', 'update') && canBindPage"
                link
                size="small"
                :data-testid="`permission-bind-page-${row.code}`"
                @click="openBindPage(row)"
              >
                关联页面
              </el-button>
              <el-button link size="small" :data-testid="`permission-roles-${row.code}`" @click="openRoles(row)">
                角色
              </el-button>
              <el-button
                v-if="session.uiCan('platform.system-permissions', 'deactivate') && canRetire && row.state !== 'RETIRED'"
                link
                size="small"
                :data-testid="`permission-retire-${row.code}`"
                @click="askRetire(row)"
              >
                停用
              </el-button>
              <el-button
                v-if="session.uiCan('platform.system-permissions', 'activate') && canActivate && (row.state === 'DRAFT' || row.state === 'DISABLED' || row.state === 'RETIRED')"
                link
                size="small"
                :data-testid="`permission-activate-${row.code}`"
                @click="activate(row)"
              >
                恢复
              </el-button>
              <UiPermissionGate permission-key="platform.system-permissions" operation="delete">
                <el-button
                  v-if="canDelete && row.state === 'DRAFT'"
                  link
                  size="small"
                  danger
                  :data-testid="`permission-delete-${row.code}`"
                  @click="askDeleteDraft(row)"
                >
                  删除草稿
                </el-button>
              </UiPermissionGate>
            </div>
          </template>
        </DataTable>

        <div class="permission-catalog__technical">
          <el-checkbox v-model="technicalOpen" data-testid="system-permissions-technical-toggle">
            显示管理员技术详情
          </el-checkbox>
        </div>

        <section v-if="detail !== null" class="panel" data-testid="permission-detail-panel">
          <div class="panel__header">
            <div>
              <h2 class="panel__title">{{ detail.name_zh }}</h2>
              <p class="panel__subtitle mono">{{ detail.code }}</p>
            </div>
            <el-button plain size="small" :disabled="detailLoading" @click="detail = null">收起详情</el-button>
          </div>
          <div class="panel__body permission-detail">
            <p v-if="detailLoading" class="muted">正在加载权限详情…</p>
            <template v-else>
              <dl class="permission-detail__grid">
                <div><dt>模块</dt><dd>{{ moduleLabel(detail.module_code) }}</dd></div>
                <div><dt>说明</dt><dd>{{ rowText(detail, 'description_zh', '暂无说明') }}</dd></div>
                <div><dt>动作</dt><dd>{{ detail.actions.map(actionLabel).join('、') }}</dd></div>
                <div><dt>状态</dt><dd>{{ stateLabels[detail.state] ?? detail.state }}</dd></div>
                <div><dt>风险</dt><dd>{{ riskLabels[detail.risk] ?? detail.risk }}</dd></div>
                <div><dt>数据范围</dt><dd class="mono">{{ detail.anchors.join('、') || '—' }}</dd></div>
                <div><dt>字段上限</dt><dd class="mono">{{ rowText(detail, 'field_profile_max', '—') }}</dd></div>
                <div><dt>角色/用户</dt><dd>{{ detail.role_count }} 个角色 · {{ rowText(detail, 'user_count', '0') }} 个用户</dd></div>
                <div><dt>关联页面</dt><dd>{{ detail.related_page_count }} 个</dd></div>
              </dl>
              <section v-if="detail.related_pages.length > 0" class="permission-detail__section">
                <h3>关联页面</h3>
                <ul class="permission-detail__list">
                  <li v-for="entry in detail.related_pages" :key="String(entry.page_code)">
                    <strong>{{ relatedPageLabel(entry) }}</strong>
                    <span class="mono muted small">{{ entry.page_code }}</span>
                    <span class="small">{{ stringArray(entry.relations).join('、') }}</span>
                  </li>
                </ul>
              </section>
              <section class="permission-detail__section">
                <h3>真实 API 与能力身份（只读）</h3>
                <p v-if="!detail.description_zh && detail.description" class="muted small">技术说明（英文） {{ detail.description }}</p>
                <ul class="permission-detail__list">
                  <li v-for="api in detail.apis" :key="api" class="mono small">{{ api }}</li>
                  <li v-if="detail.apis.length === 0" class="muted">未登记 API。</li>
                </ul>
              </section>
            </template>
          </div>
        </section>
      </template>

      <PermissionCreateDialog
        v-model="createOpen"
        :resources="compiledPermissionResources"
        :catalog-version="catalogVersion"
        :saving="createSaving"
        @save="saveCreate"
      />

      <PermissionEditDialog
        v-model="editOpen"
        :permission="editTarget"
        :saving="editSaving"
        :can-bind-page="canBindPage"
        :can-edit-metadata="canUpdate"
        @save="saveEdit"
        @relations-saved="refreshAfterMutation"
      />

      <FormDialog
        v-model="bindPageOpen"
        title="选择需要打开的页面"
        size="md"
        data-testid="permission-bind-page-dialog"
      >
        <p v-if="bindPageError" role="alert" class="inline-error">加载页面目录失败。</p>
        <el-button v-if="bindPageError" plain @click="loadBindPageOptions">重试</el-button>
        <el-select
          v-model="bindPageCode"
          filterable
          placeholder="按名称或编号搜索页面"
          :loading="bindPageLoading"
          :disabled="bindPageLoading || bindPageError"
          data-testid="permission-bind-page-select"
          style="width: 100%"
        >
          <el-option
            v-for="option in bindPageOptions"
            :key="option.page_code"
            :label="`${option.label} · ${option.page_code}${option.related ? ' · 当前关联' : ''}`"
            :value="option.page_code"
          />
        </el-select>
        <template #footer>
          <el-button @click="bindPageOpen = false">取消</el-button>
          <el-button
            v-if="session.uiCan('platform.system-permissions', 'create')"
            type="primary"
            :disabled="bindPageCode === ''"
            data-testid="permission-bind-page-open"
            @click="confirmBindPage"
          >
            打开页面权限
          </el-button>
        </template>
      </FormDialog>

      <PagePermissionDrawer
        v-model="permissionDrawerOpen"
        :page-code="permissionDrawerPage"
        :page-name="permissionDrawerName"
        :can-write="canBindPage"
        @saved="refreshAfterMutation"
      />

      <FormDialog
        :model-value="pendingRetire !== null"
        title="停用权限资源"
        size="sm"
        data-testid="permission-retire-dialog"
        @update:model-value="(open: boolean) => { if (!open) pendingRetire = null }"
      >
        <p>停用后已有角色授权关系保留但不再生效。确认停用“{{ pendingRetire?.name_zh }}”？</p>
        <template #footer>
          <el-button @click="pendingRetire = null">取消</el-button>
          <el-button v-if="session.uiCan('platform.system-permissions', 'deactivate')" type="danger" data-testid="permission-confirm-retire" @click="confirmRetire">确认停用</el-button>
        </template>
      </FormDialog>

      <FormDialog
        :model-value="pendingDelete !== null"
        title="删除权限草稿"
        size="sm"
        data-testid="permission-delete-dialog"
        @update:model-value="(open: boolean) => { if (!open) pendingDelete = null }"
      >
        <p>仅未引用的草稿可以物理删除。确认删除“{{ pendingDelete?.name_zh }}”？</p>
        <template #footer>
          <el-button @click="pendingDelete = null">取消</el-button>
          <UiPermissionGate permission-key="platform.system-permissions" operation="delete">
            <el-button v-if="session.uiCan('platform.system-permissions', 'delete')" type="danger" data-testid="permission-confirm-delete" @click="confirmDeleteDraft">确认删除</el-button>
          </UiPermissionGate>
        </template>
      </FormDialog>

      <FormDialog v-model="roleOpen" title="关联角色与用户" size="md" data-testid="permission-role-dialog">
        <div v-if="roleTarget" class="permission-roles">
          <p>该权限影响 {{ roleTarget.role_count }} 个角色、{{ rowText(roleTarget, 'user_count', '0') }} 个用户。</p>
          <ul v-if="stringArray(roleTarget.role_codes).length > 0" data-testid="permission-role-list" class="permission-roles__list">
            <li v-for="role in stringArray(roleTarget.role_codes)" :key="role" class="mono">{{ role }}</li>
          </ul>
          <p v-else class="muted">当前没有角色持有该权限。</p>
        </div>
        <template #footer>
          <el-button @click="roleOpen = false">关闭</el-button>
        </template>
      </FormDialog>
    </section>
  </UiPermissionGate>
</template>

<style scoped>
.permission-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--v25-space-1);
}

.workbench-section {
  padding: var(--v25-space-4);
  min-width: 0;
}

.workbench-section__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--v25-space-2);
  margin-bottom: var(--v25-space-3);
}

.relation-tags {
  display: inline-flex;
  flex-wrap: wrap;
  gap: var(--v25-space-1);
}

.permission-catalog__technical {
  margin-top: var(--v25-space-2);
}

.permission-detail {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-4);
}

.permission-detail__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--v25-space-2) var(--v25-space-4);
  margin: 0;
}

.permission-detail__grid div {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: var(--v25-space-2);
}

.permission-detail__grid dt {
  color: var(--v25-text-muted);
}

.permission-detail__grid dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.permission-detail__section h3 {
  margin-bottom: var(--v25-space-2);
  font-size: var(--v25-font-size-base);
}

.permission-detail__list {
  display: grid;
  gap: var(--v25-space-1);
  margin: 0;
  padding-left: var(--v25-space-5);
  overflow-wrap: anywhere;
}

.permission-detail__list li {
  display: flex;
  flex-wrap: wrap;
  gap: var(--v25-space-2);
}

.permission-roles {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-3);
}

.permission-roles__list {
  display: grid;
  gap: var(--v25-space-1);
  margin: 0;
  padding-left: var(--v25-space-5);
}

@media (max-width: 900px) {
  .permission-detail__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 640px) {
  .permission-catalog__table :deep(.el-pagination) {
    min-width: 0;
    flex-wrap: wrap;
    row-gap: var(--v25-space-2);
  }

  .permission-catalog__table :deep(.el-pagination__sizes) {
    flex-basis: 100%;
  }
}
</style>
