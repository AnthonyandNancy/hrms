<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import PageShell from '@/shared/ui/PageShell.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import { ApiError, errorCopy } from '@/api/errors'
import { resourceDelete, resourceGet, resourcePatch, resourcePost } from '@/api/resourceClient'
import { useSessionStore } from '@/stores/session'
import { nextIdempotencyKey, rowNumber, rowText, rowsFrom, type PlatformRow } from '../platformRead'
import PageEditDrawer, { type PageEditMode, type RegisteredPageResource } from '../components/PageEditDrawer.vue'
import PagePermissionDrawer from '../components/PagePermissionDrawer.vue'

type PageRow = PlatformRow & {
  page_code: string
  type: string
  name_zh: string
  parent_code: string | null
  state: string
  menu_visible: boolean
  sort_order: number
  action_count: number
  updated_at: string | null
  version: number
  catalog_version: number
}

type SyncDiff = {
  pages?: { added?: string[]; changed?: string[]; retired?: string[] }
  directories?: { added?: string[]; changed?: string[]; retired?: string[] }
  actions?: { added?: string[]; changed?: string[]; retired?: string[] }
}

const session = useSessionStore()
const canRead = computed(() => session.can('iam.page.read'))
const canCreate = computed(() => session.can('iam.page.create'))
const canUpdate = computed(() => session.can('iam.page.update'))
const canPublish = computed(() => session.can('iam.page.publish'))
const canDisable = computed(() => session.can('iam.page.disable'))
const canDelete = computed(() => session.can('iam.page.delete'))
const canSync = computed(() => session.can('iam.page.sync'))
const canBindPermissions = computed(() => session.can('iam.page.bind-permission'))
const canReadPermissions = computed(() => session.can('iam.permission.read'))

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
const registeredResources = ref<RegisteredPageResource[]>([])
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

const permissionOpen = ref(false)
const permissionPageCode = ref('')
const permissionPageName = ref('')

const pendingDelete = ref<PageRow | null>(null)
const pendingDisable = ref<PageRow | null>(null)

const syncOpen = ref(false)
const syncLoading = ref(false)
const syncPreview = ref<{ catalog_version: number; diff: SyncDiff } | null>(null)
const syncDiff = computed(() => syncPreview.value?.diff ?? {})
const syncChanges = computed(() => {
  const diff = syncDiff.value
  return (diff.pages?.added?.length ?? 0)
    + (diff.pages?.changed?.length ?? 0)
    + (diff.pages?.retired?.length ?? 0)
    + (diff.directories?.added?.length ?? 0)
    + (diff.directories?.changed?.length ?? 0)
    + (diff.directories?.retired?.length ?? 0)
    + (diff.actions?.added?.length ?? 0)
    + (diff.actions?.changed?.length ?? 0)
    + (diff.actions?.retired?.length ?? 0)
})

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

function normalisePage(row: PlatformRow): PageRow {
  return {
    ...row,
    page_code: rowText(row, 'page_code', ''),
    type: rowText(row, 'type', 'PAGE'),
    name_zh: rowText(row, 'name_zh', rowText(row, 'label', '未命名页面')),
    parent_code: typeof row.parent_code === 'string' ? row.parent_code : null,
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
  if (!canRead.value) {
    forbidden.value = true
    loading.value = false
    return
  }
  loading.value = true
  loadError.value = null
  forbidden.value = false
  try {
    const payload = await resourceGet<unknown>('/v1/system/pages', queryParams())
    const record = payload !== null && typeof payload === 'object' ? payload as PlatformRow : {}
    pages.value = rowsFrom(payload).map(normalisePage).filter((entry) => entry.page_code !== '')
    total.value = rowNumber(record, 'total') ?? pages.value.length
    page.value = rowNumber(record, 'page') ?? page.value
    pageSize.value = rowNumber(record, 'page_size') ?? pageSize.value
    catalogVersion.value = rowNumber(record, 'catalog_version') ?? 0
    directories.value = pages.value.filter((entry) => entry.type === 'DIRECTORY')
  } catch (reason) {
    if (isForbidden(reason)) {
      forbidden.value = true
    } else {
      loadError.value = errorCopy(reason)
    }
  } finally {
    loading.value = false
  }
}

async function loadResources(): Promise<void> {
  if (!canRead.value) return
  try {
    const payload = await resourceGet<unknown>('/v1/system/registered-resources')
    const record = payload !== null && typeof payload === 'object' ? payload as PlatformRow : {}
    const items = rowsFrom(payload, 'items')
    registeredResources.value = items.map((row) => ({
      page_code: rowText(row, 'page_code', ''),
      route_key: rowText(row, 'route_key', ''),
      path: rowText(row, 'path', ''),
      component_key: rowText(row, 'component_key', ''),
      type: rowText(row, 'type', 'PAGE'),
      required_read_code: rowText(row, 'required_read_code', ''),
      publication_state: rowText(row, 'publication_state', 'UNPUBLISHED'),
    })).filter((entry) => entry.page_code !== '')
    catalogVersion.value = rowNumber(record, 'catalog_version') ?? catalogVersion.value
  } catch {
    registeredResources.value = []
  }
}

function isForbidden(reason: unknown): boolean {
  return reason instanceof ApiError && (reason.status === 403 || reason.code === 'FORBIDDEN')
}

async function refreshAfterMutation(): Promise<void> {
  await load()
  await loadResources()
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
  permissionPageCode.value = row.page_code
  permissionPageName.value = row.name_zh
  permissionOpen.value = true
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
    await resourceDelete<unknown>(`/v1/system/pages/${encodeURIComponent(row.page_code)}`, {
      idempotencyKey: nextIdempotencyKey(`page-delete-${row.page_code}`),
    })
    message.value = row.state === 'DRAFT' ? '页面草稿已删除。' : '页面已退役；历史授权关系保留。'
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
    syncPreview.value = await resourcePost<{ catalog_version: number; diff: SyncDiff }>(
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

onMounted(async () => {
  await load()
  await loadResources()
})
</script>

<template>
  <PageShell
    data-testid="system-pages-page"
    title="页面管理"
    description="管理数据库发布的页面与目录。页面身份来自已编译注册表；菜单隐藏不等于停用，发布/停用由服务端页面投影即时生效。"
    :state="loading ? 'loading' : 'ready'"
    :partial-reason="loadError ?? undefined"
    @retry="load"
  >
    <template #actions>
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
    </template>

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
        <SearchField label="模块/权限编码" prop="module">
          <el-input v-model="filters.module as string" clearable data-testid="system-pages-filter-module" />
        </SearchField>
        <SearchField label="读取能力" prop="read_code">
          <el-input v-model="filters.read_code as string" clearable data-testid="system-pages-filter-read-code" />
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
          <el-input v-model="filters.parent as string" clearable data-testid="system-pages-filter-parent" />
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
        :rows="pages as unknown as Array<Record<string, unknown>>"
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
          <div>
            <strong>{{ row.name_zh }}</strong>
            <el-collapse v-if="technicalOpen" class="small muted">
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
          <span :class="{ muted: !row.parent_code }">{{ row.parent_code ?? '根目录' }}</span>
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
          <div class="page-actions">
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
              v-if="canBindPermissions && canReadPermissions && row.type !== 'DIRECTORY'"
              link
              size="small"
              :data-testid="`page-permissions-${String(row.page_code ?? '')}`"
              @click="openPermissions(row)"
            >
              配置权限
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
              v-if="canDelete"
              link
              size="small"
              danger
              :data-testid="`page-delete-${String(row.page_code ?? '')}`"
              @click="askDelete(row)"
            >
              删除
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
      :resources="registeredResources"
      :directories="directories"
      :catalog-version="catalogVersion"
      :saving="editSaving"
      @save="saveEdit"
    />

    <PagePermissionDrawer
      v-model="permissionOpen"
      :page-code="permissionPageCode"
      :page-name="permissionPageName"
      :can-write="canBindPermissions"
      @saved="refreshAfterMutation"
    />

    <el-dialog
      :model-value="pendingDisable !== null"
      title="停用页面"
      width="min(480px, calc(100vw - 32px))"
      data-testid="page-disable-dialog"
      @update:model-value="(open: boolean) => { if (!open) pendingDisable = null }"
    >
      <p>停用后页面菜单与深链访问立即失效，角色页面关系保留。确认停用“{{ pendingDisable?.name_zh }}”？</p>
      <template #footer>
        <el-button @click="pendingDisable = null">取消</el-button>
        <el-button type="danger" data-testid="page-disable-confirm" @click="confirmDisable">确认停用</el-button>
      </template>
    </el-dialog>

    <el-dialog
      :model-value="pendingDelete !== null"
      title="删除或退役页面"
      width="min(480px, calc(100vw - 32px))"
      data-testid="page-delete-dialog"
      @update:model-value="(open: boolean) => { if (!open) pendingDelete = null }"
    >
      <p>草稿会物理删除；已发布或停用页面会退役并保留历史角色关系。确认处理“{{ pendingDelete?.name_zh }}”？</p>
      <template #footer>
        <el-button @click="pendingDelete = null">取消</el-button>
        <el-button type="danger" data-testid="page-delete-confirm" @click="confirmDelete">确认</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="syncOpen" title="同步注册页面资源" width="min(720px, calc(100vw - 32px))" data-testid="sync-preview-dialog">
      <div v-if="syncPreview" class="sync-preview">
        <p>当前目录版本：<span class="mono">{{ syncPreview.catalog_version }}</span>；预览不会写入任何页面或动作。</p>
        <p v-if="syncChanges === 0" class="muted">编译资源与已发布页面一致，无差异。</p>
        <div v-else class="sync-preview__groups">
          <section v-for="(section, key) in syncDiff" :key="key">
            <h3>{{ key === 'pages' ? '页面' : key === 'directories' ? '目录' : '动作' }}</h3>
            <p v-for="(values, change) in section" :key="`${String(key)}-${String(change)}`" class="small">
              <span class="muted">{{ change === 'added' ? '新增' : change === 'changed' ? '变更' : '退役' }}</span>
              <span class="mono">{{ (values as string[]).join('、') || '无' }}</span>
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
    </el-dialog>
  </PageShell>
</template>

<style scoped>
.page-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--v25-space-2);
}

.page-catalog__technical {
  margin-top: var(--v25-space-2);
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
