<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import { ApiError, errorCopy } from '@/api/errors'
import { resourceDelete, resourceGet, resourcePatch, resourcePost } from '@/api/resourceClient'
import { useSessionStore } from '@/stores/session'
import { nextIdempotencyKey, rowNumber, rowText, rowsFrom, type PlatformRow } from '../platformRead'
import PageEditDrawer, { type PageEditMode, type RegisteredPageResource } from '../components/PageEditDrawer.vue'

type PageRow = PlatformRow & {
  page_code: string
  type: string
  name_zh: string
  parent_code: string | null
  parent_name_zh: string | null
  state: string
  menu_visible: boolean
  sort_order: number
  action_count: number
  updated_at: string | null
  version: number
  catalog_version: number
}

type SyncDiff = Record<string, unknown>
type SyncPreview = {
  catalog_version: number
  diff: SyncDiff
  [key: string]: unknown
}

type TreePage = PageRow & { children: TreePage[]; locator: boolean }
type RelatedPage = { code: string; name: string; catalogVersion: number }

const props = defineProps<{
  showRelatedPermissions?: boolean
  expandedPageCode?: string
  refreshKey?: number
}>()
const emit = defineEmits<{
  'show-related-permissions': [page: RelatedPage | null]
  'open-ui-permissions': [pageCode: string]
  'catalog-changed': []
}>()

const session = useSessionStore()
const canRead = computed(() => session.can('iam.page.read'))
const canCreate = computed(() => session.canAction('system-pages', 'system.pages.create'))
const canUpdate = computed(() => session.canAction('system-pages', 'system.pages.update'))
const canPublish = computed(() => session.canAction('system-pages', 'system.pages.publish'))
const canDisable = computed(() => session.canAction('system-pages', 'system.pages.disable'))
const canDelete = computed(() => session.canAction('system-pages', 'system.pages.delete'))
const canSync = computed(() => session.canAction('system-pages', 'system.pages.sync'))
const canBindPermissions = computed(() => session.canAction('system-pages', 'system.pages.configure-permissions'))
const canReadPermissions = computed(() => session.can('iam.permission.read'))
const canReadUiPermissions = computed(() => session.uiCan('platform.page-ui-permissions', 'read'))

const loading = ref(true)
const loadError = ref<string | null>(null)
const forbidden = ref(false)
const actionError = ref<string | null>(null)
const message = ref('')
const pages = ref<PageRow[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const sort = ref('sort_order')
const direction = ref<'asc' | 'desc'>('asc')
const catalogVersion = ref(0)
const directories = ref<PlatformRow[]>([])
const treeRows = ref<TreePage[]>([])
const fullPageTree = ref<PlatformRow[]>([])
let fullTreeVersion: number | null = null
let listRequest = 0
const directoryNames = computed(() => new Map(directories.value.map((directory) => [
  rowText(directory, 'page_code', ''),
  rowText(directory, 'name_zh', rowText(directory, 'label')),
])))
const registeredResources = ref<RegisteredPageResource[]>([])
const availableResources = computed(() => {
  const present = new Set([
    ...pages.value.map((entry) => entry.page_code),
    ...flattenPageTree(fullPageTree.value).map((entry) => rowText(entry, 'page_code', '')),
  ])
  return registeredResources.value.filter((resource) =>
    resource.publication_state === 'UNPUBLISHED' && !present.has(resource.page_code),
  )
})
const technicalOpen = ref(false)

const filters = reactive<Record<string, unknown>>({
  name: '',
  module: '',
  read_code: '',
  type: '',
  state: '',
  menu_visible: '',
  parent: '',
})
const filterDefaults: Record<string, unknown> = { ...filters }

const editOpen = ref(false)
const editMode = ref<PageEditMode>('create-directory')
const editPage = ref<PlatformRow | null>(null)
const editSaving = ref(false)


const pendingDelete = ref<PageRow | null>(null)
const pendingDisable = ref<PageRow | null>(null)

const syncOpen = ref(false)
const syncLoading = ref(false)
const syncPreview = ref<SyncPreview | null>(null)
const syncDiff = computed<SyncDiff>(() => syncPreview.value?.diff ?? {})
const syncSections = computed(() => {
  const labels: Record<string, string> = {
    pages: '页面',
    directories: '目录',
    actions: '动作',
    capabilities: '能力',
    page_actions: '页面动作',
    node_counts: '目录节点数量',
    menu: '菜单变化',
    security_reduction: '安全降级影响',
  }
  return Object.entries(syncDiff.value).map(([key, value]) => ({
    key,
    label: labels[key] ?? key,
    lines: formatDiff(value),
  }))
})
const syncChanges = computed(() => {
  const changeKeys = ['pages', 'directories', 'actions', 'capabilities', 'page_actions']
  return changeKeys.some((key) => hasChange(syncDiff.value[key]))
    || securityReductionChanged(syncDiff.value.security_reduction)
})

function formatPrimitive(value: unknown): string {
  if (value === null) return '空'
  if (value === undefined) return '未定义'
  if (value === true) return '是'
  if (value === false) return '否'
  if (value === '') return '空'
  return String(value)
}

function formatDiff(value: unknown, prefix = ''): string[] {
  if (Array.isArray(value)) {
    if (value.length === 0) return []
    return value.flatMap((entry, index) => {
      if (entry !== null && typeof entry === 'object') {
        return formatDiff(entry, `${prefix}[${index}] `)
      }
      return [`${prefix}${formatPrimitive(entry)}`]
    })
  }

  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, entry]) => {
      const label = key === 'added' ? '新增' : key === 'changed' ? '变更' : key === 'retired' ? '退役' : key
      const childPrefix = `${prefix}${label}：`
      if (Array.isArray(entry) && entry.length === 0) return []
      if (entry !== null && typeof entry === 'object') return formatDiff(entry, childPrefix)
      return [`${childPrefix}${formatPrimitive(entry)}`]
    })
  }

  return [`${prefix}${formatPrimitive(value)}`]
}

function hasChange(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0
  if (value === null || typeof value !== 'object') return false
  return ['added', 'changed', 'retired', 'reparented_pages'].some((key) => {
    const entries = (value as Record<string, unknown>)[key]
    return Array.isArray(entries) && entries.length > 0
  })
}

function securityReductionChanged(value: unknown): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  return Object.entries(value as Record<string, unknown>).some(([, entry]) => {
    if (Array.isArray(entry)) return entry.length > 0
    if (typeof entry === 'number') return entry > 0
    if (entry !== null && typeof entry === 'object') return securityReductionChanged(entry)
    return false
  })
}

const columns: DataTableColumn[] = [
  { key: 'name_zh', label: '页面名称', minWidth: 180, sortable: true },
  { key: 'type', label: '类型', width: 100 },
  { key: 'parent_code', label: '所属目录', minWidth: 160 },
  { key: 'state', label: '状态', width: 90 },
  { key: 'menu_visible', label: '菜单显示', width: 100 },
  { key: 'sort_order', label: '排序', width: 80, sortable: true },
  { key: 'action_count', label: '权限数量', width: 100 },
  { key: 'updated_at', label: '更新时间', width: 160, sortable: true },
  { key: 'actions', label: '操作', fixed: 'right', width: 200 },
]

const typeLabels: Record<string, string> = {
  DIRECTORY: '目录',
  PAGE: '页面',
  DETAIL: '详情页',
  SYSTEM: '系统页',
}
const stateLabels: Record<string, string> = {
  ACTIVE: '已发布',
  DRAFT: '草稿',
  DISABLED: '已停用',
  RETIRED: '已退役',
}

function flattenPageTree(rows: PlatformRow[]): PlatformRow[] {
  return rows.flatMap((row) => {
    const children = Array.isArray(row.children)
      ? row.children.filter((entry): entry is PlatformRow => typeof entry === 'object' && entry !== null)
      : []
    return [row, ...flattenPageTree(children)]
  })
}

function treeFrom(payload: PlatformRow): PlatformRow[] {
  return Array.isArray(payload.tree)
    ? payload.tree.filter((entry): entry is PlatformRow => typeof entry === 'object' && entry !== null)
    : []
}

function buildTableTree(matches: PageRow[], catalog: PlatformRow[]): TreePage[] {
  const fullByCode = new Map(flattenPageTree(catalog).map((entry) => [
    rowText(entry, 'page_code', ''),
    normalisePage(entry),
  ]))
  const matchesByCode = new Map(matches.map((entry) => [entry.page_code, entry]))
  const nodes = new Map<string, TreePage>()
  const roots: TreePage[] = []

  function attach(code: string, ancestors: Set<string>): TreePage | undefined {
    if (ancestors.has(code)) return undefined
    const existing = nodes.get(code)
    if (existing) return existing
    const match = matchesByCode.get(code)
    const source = match ?? fullByCode.get(code)
    if (!source) return undefined

    const node: TreePage = { ...source, locator: match === undefined, children: [] }
    const parentCode = rowText(source, 'detail_of', '') || source.parent_code
    const parent = parentCode ? attach(parentCode, new Set([...ancestors, code])) : undefined
    nodes.set(code, node)
    if (parent) parent.children.push(node)
    else roots.push(node)
    return node
  }

  for (const match of matches) attach(match.page_code, new Set())
  return roots
}

function normalisePage(row: PlatformRow): PageRow {
  return {
    ...row,
    page_code: rowText(row, 'page_code', ''),
    type: rowText(row, 'type', 'PAGE'),
    name_zh: rowText(row, 'name_zh', rowText(row, 'label', '未命名页面')),
    parent_code: typeof row.parent_code === 'string' ? row.parent_code : null,
    parent_name_zh: typeof row.parent_name_zh === 'string' ? row.parent_name_zh : null,
    state: rowText(row, 'state', 'DRAFT'),
    menu_visible: row.menu_visible === true,
    sort_order: rowNumber(row, 'sort_order') ?? 0,
    action_count: rowNumber(row, 'action_count') ?? 0,
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : null,
    version: rowNumber(row, 'version') ?? 1,
    catalog_version: rowNumber(row, 'catalog_version') ?? 0,
  }
}

function queryParams(): Record<string, unknown> {
  return {
    ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== '' && value !== null && value !== undefined)),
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
    const query = queryParams()
    const record = await resourceGet<PlatformRow>('/v1/system/pages', query)
    if (request !== listRequest) return
    const version = rowNumber(record, 'catalog_version') ?? 0
    const filtered = Object.keys(filters).some((key) => key in query)
    if (!filtered) {
      fullPageTree.value = treeFrom(record)
      fullTreeVersion = version
    } else if (fullTreeVersion !== version) {
      const full = await resourceGet<PlatformRow>('/v1/system/pages', { page: 1, page_size: 1 })
      if (request !== listRequest) return
      if (rowNumber(full, 'catalog_version') !== version) {
        loadError.value = '页面目录在查询期间已更新，请重试。'
        return
      }
      fullPageTree.value = treeFrom(full)
      fullTreeVersion = version
    }
    pages.value = rowsFrom(record).map(normalisePage).filter((entry) => entry.page_code !== '')
    treeRows.value = buildTableTree(pages.value, fullPageTree.value)
    directories.value = flattenPageTree(fullPageTree.value)
      .filter((entry) => rowText(entry, 'type', '') === 'DIRECTORY')
    total.value = rowNumber(record, 'total') ?? pages.value.length
    page.value = rowNumber(record, 'page') ?? page.value
    pageSize.value = rowNumber(record, 'page_size') ?? pageSize.value
    catalogVersion.value = version
    if (props.expandedPageCode) {
      const expanded = pages.value.find((entry) => entry.page_code === props.expandedPageCode)
      emit('show-related-permissions', expanded
        ? { code: expanded.page_code, name: expanded.name_zh, catalogVersion: version }
        : null)
    }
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

async function loadResources(): Promise<void> {
  if (!canRead.value) return
  try {
    const payload = await resourceGet<unknown>('/v1/system/registered-resources')
    const items = rowsFrom(payload, 'items')
    registeredResources.value = items.map((row) => ({
      page_code: rowText(row, 'page_code', ''),
      route_key: rowText(row, 'route_key', ''),
      path: rowText(row, 'path', ''),
      component_key: rowText(row, 'component_key', ''),
      type: rowText(row, 'type', 'PAGE'),
      required_read_code: rowText(row, 'required_read_code', ''),
      publication_state: rowText(row, 'publication_state', ''),
    })).filter((entry) => entry.page_code !== '')
  } catch {
    registeredResources.value = []
  }
}

function isForbidden(reason: unknown): boolean {
  return reason instanceof ApiError && (reason.status === 403 || reason.code === 'FORBIDDEN')
}

async function refreshAfterMutation(): Promise<void> {
  emit('catalog-changed')
  await load()
  await loadResources()
  await session.loadPermissions()
}

function openCreateDirectory(): void {
  editMode.value = 'create-directory'
  editPage.value = null
  editOpen.value = true
}

function openCreatePage(): void {
  editMode.value = 'create-page'
  editPage.value = null
  editOpen.value = true
}

function openEdit(row: PlatformRow): void {
  editMode.value = 'edit'
  editPage.value = row
  editOpen.value = true
}

async function saveEdit(payload: Record<string, unknown>): Promise<void> {
  if (editSaving.value) return
  editSaving.value = true
  actionError.value = null
  message.value = ''
  try {
    if (editMode.value === 'edit') {
      await resourcePatch<unknown>(
        `/v1/system/pages/${encodeURIComponent(String(editPage.value?.page_code ?? ''))}`,
        payload,
        { idempotencyKey: nextIdempotencyKey('page-update') },
      )
      message.value = '页面元数据已保存；页面身份、读取能力和权限关系未改变。'
    } else {
      await resourcePost<unknown>('/v1/system/pages', payload, {
        idempotencyKey: nextIdempotencyKey('page-create'),
      })
      message.value = '页面草稿已创建。发布前还需要完成权限关系复核。'
    }
    editOpen.value = false
    await refreshAfterMutation()
  } catch (reason) {
    if (reason instanceof ApiError && reason.code === 'CONFLICT') {
      actionError.value = '页面已被其他管理员修改，已刷新最新页面，请复核后重试。'
      await refreshAfterMutation()
    } else {
      actionError.value = errorCopy(reason)
    }
  } finally {
    editSaving.value = false
  }
}

function openPermissions(row: PageRow): void {
  emit('open-ui-permissions', row.page_code)
}

async function publish(row: PageRow): Promise<void> {
  actionError.value = null
  message.value = ''
  try {
    await resourcePost<unknown>(
      `/v1/system/pages/${encodeURIComponent(row.page_code)}/publish`,
      { expected_version: row.version, catalog_version: row.catalog_version },
      { idempotencyKey: nextIdempotencyKey(`page-publish-${row.page_code}`) },
    )
    message.value = '页面已发布。运行时导航需重新读取当前会话权限投影。'
    await refreshAfterMutation()
  } catch (reason) {
    if (reason instanceof ApiError && reason.code === 'CONFLICT') {
      actionError.value = '页面状态已发生变化，已刷新最新列表，请复核后重试。'
      await refreshAfterMutation()
    } else {
      actionError.value = errorCopy(reason)
    }
  }
}

function askDisable(row: PageRow): void {
  pendingDisable.value = row
}

async function confirmDisable(): Promise<void> {
  const row = pendingDisable.value
  if (row === null) return
  pendingDisable.value = null
  actionError.value = null
  message.value = ''
  try {
    await resourcePost<unknown>(
      `/v1/system/pages/${encodeURIComponent(row.page_code)}/disable`,
      { expected_version: row.version, catalog_version: row.catalog_version, reason: '页面管理停用' },
      { idempotencyKey: nextIdempotencyKey(`page-disable-${row.page_code}`) },
    )
    message.value = '页面已停用；角色页面关系保留，菜单和深链访问将按服务端投影立即失效。'
    await refreshAfterMutation()
  } catch (reason) {
    actionError.value = errorCopy(reason)
  }
}

function askDelete(row: PageRow): void {
  pendingDelete.value = row
}

async function confirmDelete(): Promise<void> {
  const row = pendingDelete.value
  if (row === null) return
  pendingDelete.value = null
  actionError.value = null
  message.value = ''
  try {
    if (row.state !== 'DRAFT') return
    await resourceDelete<unknown>(`/v1/system/pages/${encodeURIComponent(row.page_code)}`, {
      body: { expected_version: row.version, catalog_version: row.catalog_version },
      idempotencyKey: nextIdempotencyKey(`page-delete-${row.page_code}`),
    })
    message.value = '页面草稿已删除。'
    await refreshAfterMutation()
  } catch (reason) {
    actionError.value = errorCopy(reason)
  }
}

async function previewSync(): Promise<void> {
  if (!canSync.value) return
  syncLoading.value = true
  actionError.value = null
  message.value = ''
  syncPreview.value = null
  try {
    syncPreview.value = await resourcePost<SyncPreview>(
      '/v1/system/pages/sync',
      { reason: '页面资源同步预览', dry_run: true, catalog_version: catalogVersion.value },
      { idempotencyKey: nextIdempotencyKey('page-sync-preview') },
    )
    syncOpen.value = true
  } catch (reason) {
    actionError.value = errorCopy(reason)
  } finally {
    syncLoading.value = false
  }
}

async function applySync(): Promise<void> {
  if (!canSync.value || syncLoading.value) return
  syncLoading.value = true
  actionError.value = null
  try {
    await resourcePost<unknown>(
      '/v1/system/pages/sync',
      { reason: '页面资源同步', dry_run: false, catalog_version: catalogVersion.value },
      { idempotencyKey: nextIdempotencyKey('page-sync-apply') },
    )
    message.value = '已按编译注册合同同步页面和动作关系。'
    syncOpen.value = false
    await refreshAfterMutation()
  } catch (reason) {
    actionError.value = errorCopy(reason)
  } finally {
    syncLoading.value = false
  }
}

function onSearch(value: Record<string, unknown>): void {
  emit('show-related-permissions', null)
  for (const key of Object.keys(filters)) filters[key] = value[key] ?? ''
  page.value = 1
  void load()
}

function onReset(value: Record<string, unknown>): void {
  onSearch(value)
}

function changePage(value: number): void {
  emit('show-related-permissions', null)
  page.value = value
  void load()
}

function changePageSize(value: number): void {
  emit('show-related-permissions', null)
  pageSize.value = value
  page.value = 1
  void load()
}

function onSort(payload: { prop: string; order: 'ascending' | 'descending' | null }): void {
  emit('show-related-permissions', null)
  const allowed = new Set([
    'page_code', 'name_zh', 'type', 'state', 'menu_visible', 'sort_order', 'updated_at', 'version',
  ])
  if (payload.order === null || !allowed.has(payload.prop)) {
    sort.value = 'sort_order'
    direction.value = 'asc'
  } else {
    sort.value = payload.prop
    direction.value = payload.order === 'descending' ? 'desc' : 'asc'
  }
  void load()
}

watch(() => props.refreshKey, () => {
  void load()
  void loadResources()
})
onUnmounted(() => { listRequest++ })

onMounted(async () => {
  await load()
  await loadResources()
})
</script>

<template>
  <section data-testid="system-pages-page" class="panel workbench-section" :aria-busy="loading">
    <header class="workbench-section__header">
      <h2 class="panel__title">页面目录</h2>
      <div class="page-actions">
        <el-button plain :disabled="loading" data-testid="system-pages-refresh" @click="refreshAfterMutation">刷新</el-button>
        <el-button
          v-if="canCreate"
          plain
          data-testid="system-pages-create-directory"
          @click="openCreateDirectory"
        >
          新增目录
        </el-button>
        <el-button
          v-if="canCreate"
          type="primary"
          data-testid="system-pages-create-page"
          @click="openCreatePage"
        >
          新增页面
        </el-button>
        <el-button
          v-if="canSync"
          plain
          :loading="syncLoading"
          data-testid="system-pages-sync"
          @click="previewSync"
        >
          同步资源
        </el-button>
      </div>
    </header>

    <section v-if="forbidden" class="panel" data-testid="system-pages-forbidden">
      <div class="panel__body">
        <h2 class="panel__title">无权访问页面管理</h2>
        <p class="muted">当前账号缺少“读取页面目录”能力，请联系系统管理员。</p>
      </div>
    </section>

    <template v-else>
      <SearchPanel
        :model-value="filters"
        :defaults="filterDefaults"
        :whitelist="['name', 'module', 'read_code', 'type', 'state', 'menu_visible', 'parent']"
        :loading="loading"
        submit-test-id="system-pages-search-submit"
        reset-test-id="system-pages-search-reset"
        @update:model-value="(value: Record<string, unknown>) => Object.assign(filters, value)"
        @query="onSearch"
        @reset="onReset"
      >
        <SearchField label="页面名称" prop="name">
          <el-input v-model="filters.name as string" clearable data-testid="system-pages-filter-name" />
        </SearchField>
        <SearchField label="类型" prop="type">
          <el-select v-model="filters.type as string" clearable data-testid="system-pages-filter-type">
            <el-option label="目录" value="DIRECTORY" />
            <el-option label="页面" value="PAGE" />
            <el-option label="详情页" value="DETAIL" />
            <el-option label="系统页" value="SYSTEM" />
          </el-select>
        </SearchField>
        <SearchField label="状态" prop="state">
          <el-select v-model="filters.state as string" clearable data-testid="system-pages-filter-state">
            <el-option label="已发布" value="ACTIVE" />
            <el-option label="草稿" value="DRAFT" />
            <el-option label="已停用" value="DISABLED" />
            <el-option label="已退役" value="RETIRED" />
          </el-select>
        </SearchField>
        <SearchField label="菜单显示" prop="menu_visible">
          <el-select v-model="filters.menu_visible as string" clearable data-testid="system-pages-filter-menu-visible">
            <el-option label="显示" value="true" />
            <el-option label="隐藏" value="false" />
          </el-select>
        </SearchField>
        <SearchField label="所属目录" prop="parent">
          <el-select v-model="filters.parent as string" clearable filterable placeholder="全部目录" data-testid="system-pages-filter-parent">
            <el-option
              v-for="directory in directories"
              :key="String(directory.page_code)"
              :label="String(directory.name_zh ?? directory.label ?? directory.page_code)"
              :value="String(directory.page_code)"
            />
          </el-select>
        </SearchField>
        <SearchField v-if="technicalOpen" label="模块/权限编码" prop="module">
          <el-input v-model="filters.module as string" clearable data-testid="system-pages-filter-module" />
        </SearchField>
      </SearchPanel>

      <p v-if="loadError" class="inline-error" role="alert" data-testid="system-pages-error">{{ loadError }}</p>
      <el-button v-if="loadError" plain data-testid="system-pages-retry" @click="load">重试</el-button>
      <p v-if="actionError" class="inline-error" role="alert" data-testid="system-pages-action-error">{{ actionError }}</p>
      <p v-if="message" class="inline-success" data-testid="system-pages-message">{{ message }}</p>

      <section v-if="!loading && loadError === null && pages.length === 0" class="panel" data-testid="system-pages-empty">
        <div class="panel__body">
          <h2 class="panel__title">暂无页面</h2>
          <p class="muted">当前筛选条件下没有页面。可以调整筛选，或新增目录/页面。</p>
        </div>
      </section>

      <DataTable
        v-else
        :columns="columns"
        :rows="treeRows"
        :total="total"
        :page="page"
        :page-size="pageSize"
        :loading="loading"
        :error="loadError"
        layout="fixed"
        row-key="page_code"
        data-testid="system-pages-table"
        empty-title="暂无页面"
        @update:page="(value: number) => changePage(value)"
        @update:page-size="(value: number) => changePageSize(value)"
        @sort-change="(payload: { prop: string; order: 'ascending' | 'descending' | null }) => onSort(payload)"
        @retry="load"
      >
        <template #cell-name_zh="{ row }">
          <div class="page-name-cell" :title="String(row.name_zh ?? '')">
            <strong class="page-name-cell__text">{{ row.name_zh }}</strong>
            <span v-if="row.locator" class="muted small page-name-cell__locator"> · 定位</span>
            <el-collapse v-if="technicalOpen" class="page-name-cell__technical small muted">
              <el-collapse-item title="管理员技术详情">
                <p class="mono">{{ row.page_code }}</p>
                <p v-if="row.description" class="muted">{{ row.description }}</p>
              </el-collapse-item>
            </el-collapse>
          </div>
        </template>
        <template #cell-type="{ row }">
          <span>{{ typeLabels[String(row.type)] ?? row.type }}</span>
        </template>
        <template #cell-parent_code="{ row }">
          <span :class="{ muted: !row.parent_code }" :title="typeof row.parent_code === 'string' ? row.parent_code : undefined">{{ row.parent_code ? row.parent_name_zh ?? directoryNames.get(String(row.parent_code)) ?? '未命名目录' : '根目录' }}</span>
        </template>
        <template #cell-state="{ row }">
          <span class="plain-chip">{{ stateLabels[String(row.state)] ?? row.state }}</span>
        </template>
        <template #cell-menu_visible="{ row }">
          <span>{{ row.menu_visible ? '显示' : '隐藏' }}</span>
        </template>
        <template #cell-updated_at="{ row }">
          <span>{{ row.updated_at ? String(row.updated_at).replace('T', ' ').slice(0, 19) : '—' }}</span>
        </template>
        <template #cell-action_count="{ row }">
          <span>{{ row.action_count }}</span>
        </template>
        <template #cell-actions="{ row }">
          <div v-if="!row.locator && !loadError" class="page-actions">
            <el-button
              v-if="canUpdate"
              link
              size="small"
              :data-testid="`page-edit-${String(row.page_code ?? '')}`"
              @click="openEdit(row)"
            >
              编辑
            </el-button>
            <el-button
              v-if="canBindPermissions && canReadPermissions && canReadUiPermissions"
              link
              size="small"
              :data-testid="`page-ui-permissions-${String(row.page_code ?? '')}`"
              @click="openPermissions(row)"
            >
              更改权限
            </el-button>
            <el-button
              v-if="canPublish && (row.state === 'DRAFT' || row.state === 'DISABLED')"
              link
              size="small"
              :data-testid="`page-publish-${String(row.page_code ?? '')}`"
              @click="publish(row)"
            >
              发布
            </el-button>
            <el-button
              v-if="canDisable && row.state === 'ACTIVE'"
              link
              size="small"
              danger
              :data-testid="`page-disable-${String(row.page_code ?? '')}`"
              @click="askDisable(row)"
            >
              停用
            </el-button>
            <el-button
              v-if="canDelete && row.state === 'DRAFT'"
              link
              size="small"
              danger
              :data-testid="`page-delete-${String(row.page_code ?? '')}`"
              @click="askDelete(row)"
            >
              删除草稿
            </el-button>
          </div>
        </template>
      </DataTable>

      <div class="page-catalog__technical">
        <el-checkbox v-model="technicalOpen" data-testid="system-pages-technical-toggle">
          显示管理员技术详情
        </el-checkbox>
      </div>
    </template>

    <PageEditDrawer
      v-model="editOpen"
      :mode="editMode"
      :page="editPage"
      :resources="availableResources"
      :directories="directories"
      :catalog-version="catalogVersion"
      :saving="editSaving"
      @save="saveEdit"
    />

    <FormDialog
      :model-value="pendingDisable !== null"
      title="停用页面"
      size="sm"
      data-testid="page-disable-dialog"
      @update:model-value="(open: boolean) => { if (!open) pendingDisable = null }"
    >
      <p>停用后页面菜单与深链访问立即失效，角色页面关系保留。确认停用“{{ pendingDisable?.name_zh }}”？</p>
      <template #footer>
        <el-button @click="pendingDisable = null">取消</el-button>
        <el-button type="danger" data-testid="page-disable-confirm" @click="confirmDisable">确认停用</el-button>
      </template>
    </FormDialog>

    <FormDialog
      :model-value="pendingDelete !== null"
      title="删除页面草稿"
      size="sm"
      data-testid="page-delete-dialog"
      @update:model-value="(open: boolean) => { if (!open) pendingDelete = null }"
    >
      <p>仅草稿页面可以物理删除；其他状态不会提交删除请求。确认删除“{{ pendingDelete?.name_zh }}”？</p>
      <template #footer>
        <el-button @click="pendingDelete = null">取消</el-button>
        <el-button type="danger" data-testid="page-delete-confirm" @click="confirmDelete">确认</el-button>
      </template>
    </FormDialog>

    <FormDialog v-model="syncOpen" title="同步注册页面资源" size="lg" data-testid="sync-preview-dialog">
      <div v-if="syncPreview" class="sync-preview">
        <p>当前目录版本：<span class="mono">{{ syncPreview.catalog_version }}</span>；预览不会写入任何页面或动作。</p>
        <p v-if="!syncChanges" class="muted">编译资源与已发布页面一致，无差异。</p>
        <div v-else class="sync-preview__groups">
          <section v-for="section in syncSections" :key="section.key" :data-testid="`sync-section-${section.key}`">
            <h3>{{ section.label }}</h3>
            <p v-if="section.lines.length === 0" class="muted small">无变化</p>
            <p v-for="(line, index) in section.lines" :key="`${section.key}-${index}`" class="small mono">
              {{ line }}
            </p>
          </section>
        </div>
      </div>
      <template #footer>
        <el-button :disabled="syncLoading" @click="syncOpen = false">取消</el-button>
        <el-button
          type="primary"
          :loading="syncLoading"
          :disabled="syncLoading || syncPreview === null"
          data-testid="sync-preview-apply"
          @click="applySync"
        >
          应用同步
        </el-button>
      </template>
    </FormDialog>
  </section>
</template>

<style scoped>
.page-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--v25-space-2);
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

.page-catalog__technical {
  margin-top: var(--v25-space-2);
}

.page-name-cell {
  /* Element Plus renders the expand icon as a sibling inside `.cell`. A
     block-level container pushes it onto its own line, so the name container
     must stay inline-level for both to share a row. */
  display: inline-flex;
  vertical-align: top;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}

.page-name-cell__text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.page-name-cell__locator {
  flex: none;
}

.page-name-cell__technical {
  flex: 0 0 100%;
  white-space: normal;
}

.sync-preview {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-3);
}

.sync-preview__groups {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--v25-space-3);
}

.sync-preview__groups section {
  padding: var(--v25-space-3);
  background: var(--v25-layout);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.sync-preview__groups h3 {
  margin-bottom: var(--v25-space-2);
  font-size: var(--v25-font-size-base);
}

.sync-preview__groups p {
  margin: var(--v25-space-1) 0;
  overflow-wrap: anywhere;
}

@media (max-width: 900px) {
  .sync-preview__groups {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
