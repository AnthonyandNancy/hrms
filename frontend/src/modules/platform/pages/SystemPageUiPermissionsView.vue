<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import PageShell from '@/shared/ui/PageShell.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import { ApiError, errorCopy } from '@/api/errors'
import { resourceGet, resourcePut, resourcePost } from '@/api/resourceClient'
import { useSessionStore } from '@/stores/session'
import { nextIdempotencyKey, rowNumber, rowText, rowsFrom, type PlatformRow } from '../platformRead'
import PageUiPermissionItemDialog, { type UiPermissionItem, type UiPermissionItemInput } from '../components/PageUiPermissionItemDialog.vue'

const props = defineProps<{ pageCode: string }>()
const router = useRouter()
const session = useSessionStore()
const canRead = computed(() => session.uiCan('platform.page-ui-permissions', 'read'))
const canCreate = computed(() => session.uiCan('platform.page-ui-permissions', 'create'))
const canUpdate = computed(() => session.uiCan('platform.page-ui-permissions', 'update'))
const canDelete = computed(() => session.uiCan('platform.page-ui-permissions', 'delete'))

const loading = ref(true)
const loadError = ref<string | null>(null)
const forbidden = ref(false)
const pageName = ref('')
const nodeType = ref('PAGE')
const nodeState = ref('ACTIVE')
const catalogVersion = ref(0)
const permissions = ref<UiPermissionItem[]>([])
const filter = ref('')
const dialogMode = ref<'view' | 'create' | 'edit' | 'delete' | null>(null)
const dialogItem = ref<UiPermissionItem | null>(null)
const dialogSaving = ref(false)
const dialogError = ref<string | null>(null)
const impact = ref<{ affectedRoleCount: number; affectedRoles: string[]; impactHash: string } | null>(null)
const catalogSnapshot = ref<UiPermissionItem[]>([])

const title = computed(() => `页面业务权限 · ${pageName.value || props.pageCode}`)
const readOnly = computed(() => nodeState.value === 'RETIRED' || !canRead.value)
const candidates = computed(() => permissions.value)
const visibleRows = computed(() => {
  const term = filter.value.trim().toLowerCase()
  if (term === '') return permissions.value
  return permissions.value.filter((row) => `${row.label} ${row.permission_key} ${row.responsibility}`.toLowerCase().includes(term))
})
const columns: DataTableColumn[] = [
  { key: 'label', label: '权限项', minWidth: 180 },
  { key: 'originLabel', label: '来源', width: 180 },
  { key: 'responsibility', label: '业务说明', minWidth: 240 },
  { key: 'configuredOperations', label: '已配置操作', minWidth: 220 },
  { key: 'publicationState', label: '发布状态', width: 110 },
  { key: 'roleUsage', label: '角色使用', width: 110 },
  { key: 'actions', label: '操作', width: 180, fixed: 'right' },
]

function normaliseItem(row: PlatformRow): UiPermissionItem {
  const operations = Array.isArray(row.operations) ? row.operations.filter((operation): operation is PlatformRow => typeof operation === 'object' && operation !== null).map((operation) => ({
    operation_key: rowText(operation, 'operation_key', ''),
    label: rowText(operation, 'label', rowText(operation, 'operation_label', '未命名操作')),
    configured: operation.configured === true,
    publication_state: rowText(operation, 'publication_state', 'ACTIVE') as 'ACTIVE' | 'RETIRED',
    role_usage_count: rowNumber(operation, 'role_usage_count') ?? 0,
  })) : []
  return {
    permission_key: rowText(row, 'permission_key', ''),
    label: rowText(row, 'label', '未命名权限'),
    kind: rowText(row, 'kind', 'RESOURCE'),
    origin: rowText(row, 'origin', 'COMPILED') === 'CUSTOM' ? 'CUSTOM' : 'COMPILED',
    responsibility: rowText(row, 'responsibility', '—'),
    sort_order: rowNumber(row, 'sort_order') ?? 0,
    configured: row.configured === true,
    operations,
  }
}

function rowForTable(item: UiPermissionItem): PlatformRow {
  const configured = item.operations.filter((operation) => operation.configured)
  const states = item.operations.map((operation) => operation.publication_state)
  return {
    ...item,
    originLabel: item.origin === 'CUSTOM' ? '自定义 · 需前端代码消费' : '已登记',
    configuredOperations: configured.length > 0 ? configured.map((operation) => operation.label).join('、') : '未配置',
    publicationState: states.includes('RETIRED') ? '含已退役' : '可用',
    roleUsage: configured.reduce((sum, operation) => sum + operation.role_usage_count, 0),
  }
}

async function load(): Promise<void> {
  if (props.pageCode.trim() === '') {
    loadError.value = '缺少页面编码，无法加载业务权限。'
    loading.value = false
    return
  }
  if (!canRead.value) {
    forbidden.value = true
    loading.value = false
    return
  }
  loading.value = true
  loadError.value = null
  forbidden.value = false
  try {
    const record = await resourceGet<PlatformRow>(`/v1/system/pages/${encodeURIComponent(props.pageCode)}/ui-permissions`)
    pageName.value = rowText(record, 'name_zh', props.pageCode)
    nodeType.value = rowText(record, 'node_type', 'PAGE')
    nodeState.value = rowText(record, 'node_state', 'ACTIVE')
    catalogVersion.value = rowNumber(record, 'catalog_version') ?? 0
    permissions.value = rowsFrom(record, 'permissions').map(normaliseItem).filter((item) => item.permission_key !== '')
    catalogSnapshot.value = permissions.value.map((item) => ({ ...item, operations: item.operations.map((operation) => ({ ...operation })) }))
  } catch (reason) {
    if (reason instanceof ApiError && (reason.status === 403 || reason.code === 'FORBIDDEN')) {
      forbidden.value = true
      loadError.value = null
    } else {
      loadError.value = errorCopy(reason)
    }
  } finally {
    loading.value = false
  }
}

function open(mode: 'view' | 'create' | 'edit' | 'delete', item: UiPermissionItem | null = null): void {
  dialogMode.value = mode
  dialogItem.value = item
  dialogError.value = null
  impact.value = null
}
function closeDialog(): void {
  if (!dialogSaving.value) dialogMode.value = null
}
function snapshotWith(input: UiPermissionItemInput): UiPermissionItem[] {
  const next = catalogSnapshot.value.map((item) => ({ ...item, operations: item.operations.map((operation) => ({ ...operation })) }))
  const index = next.findIndex((item) => item.permission_key === input.permission_key)
  const source = permissions.value.find((item) => item.permission_key === input.permission_key) ?? dialogItem.value
  if (source === undefined || source === null) {
    next.push({
      permission_key: input.permission_key,
      label: input.label ?? input.permission_key,
      kind: 'RESOURCE',
      origin: 'CUSTOM',
      responsibility: input.responsibility ?? '自定义页面业务权限',
      sort_order: input.sort_order,
      configured: true,
      operations: input.operations.map((operation) => ({
        operation_key: operation.operation_key,
        label: operation.label ?? operation.operation_key,
        configured: true,
        publication_state: 'ACTIVE',
        role_usage_count: 0,
      })),
    })
    return next
  }
  const selectedKeys = new Set(input.operations.map((operation) => operation.operation_key))
  const replacement: UiPermissionItem = {
    ...source,
    label: input.label ?? source.label,
    responsibility: input.responsibility ?? source.responsibility,
    sort_order: input.sort_order,
    configured: true,
    operations: [
      ...source.operations.map((operation) => {
        const selected = input.operations.find((entry) => entry.operation_key === operation.operation_key)
        return {
          ...operation,
          label: selected?.label ?? operation.label,
          configured: selected !== undefined,
        }
      }),
      ...input.operations
        .filter((operation) => !source.operations.some((existing) => existing.operation_key === operation.operation_key))
        .map((operation) => ({
          operation_key: operation.operation_key,
          label: operation.label ?? operation.operation_key,
          configured: true,
          publication_state: 'ACTIVE' as const,
          role_usage_count: 0,
        })),
    ].filter((operation) => selectedKeys.has(operation.operation_key)),
  }
  if (index >= 0) next[index] = replacement
  else next.push(replacement)
  return next
}
function permissionPairs(snapshot: UiPermissionItem[]): Set<string> {
  return new Set(snapshot.flatMap((item) => item.operations
    .filter((operation) => operation.configured)
    .map((operation) => `${item.permission_key}\0${operation.operation_key}`)))
}

function payloadFor(snapshot: UiPermissionItem[]): Record<string, unknown> {
  return {
    expected_version: catalogVersion.value,
    catalog_version: catalogVersion.value,
    permissions: snapshot.filter((item) => item.configured && item.operations.some((operation) => operation.configured)).map((item) => ({
      permission_key: item.permission_key,
      label: item.label,
      responsibility: item.responsibility,
      sort_order: item.sort_order,
      operations: item.operations.filter((operation) => operation.configured).map((operation) => ({ operation_key: operation.operation_key, label: operation.label })),
    })),
    reason: '页面业务权限维护',
    ...(impact.value?.impactHash ? { impact_hash: impact.value.impactHash } : {}),
  }
}

async function previewReduction(next: UiPermissionItem[]): Promise<boolean> {
  try {
    const preview = await resourcePost<PlatformRow>('/v1/system/authorization/preview-change', {
      change_type: 'UI_PERMISSION',
      catalog_version: catalogVersion.value,
      target: { page_code: props.pageCode },
      proposed: { permissions: payloadFor(next).permissions },
    }, { idempotencyKey: nextIdempotencyKey(`page-ui-permission-preview-${props.pageCode}`) })
    const allowed = preview.allowed !== false
    const blockers = Array.isArray(preview.blockers) ? preview.blockers : []
    if (!allowed) {
      dialogError.value = blockers.length > 0 ? '当前变更包含受保护的恢复权限，不能删除。' : '当前变更未通过影响校验，不能保存。'
      return false
    }
    impact.value = {
      affectedRoleCount: rowNumber(preview, 'affected_role_count') ?? 0,
      affectedRoles: Array.isArray(preview.affected_roles) ? preview.affected_roles.filter((role): role is string => typeof role === 'string') : [],
      impactHash: rowText(preview, 'impact_hash', ''),
    }
    return impact.value.impactHash !== ''
  } catch (reason) {
    dialogError.value = errorCopy(reason)
    return false
  }
}

async function save(input: UiPermissionItemInput): Promise<void> {
  const mode = dialogMode.value
  const intendedOperationKeys = input.operations
    .map((operation) => operation.operation_key)
    .filter((operationKey) => operationKey !== '')

  if (mode === 'create' && intendedOperationKeys.length === 0) {
    dialogError.value = '新增权限项至少需要一个有效操作。'
    return
  }

  dialogSaving.value = true
  dialogError.value = null
  impact.value = null
  try {
    const next = snapshotWith(input)
    const reduced = [...permissionPairs(catalogSnapshot.value)].some((pair) => !permissionPairs(next).has(pair))
    if (reduced && !await previewReduction(next)) return
    await resourcePut<PlatformRow>(
      `/v1/system/pages/${encodeURIComponent(props.pageCode)}/ui-permissions`,
      payloadFor(next),
      { idempotencyKey: nextIdempotencyKey(`page-ui-permission-${props.pageCode}`) },
    )

    await load()

    const shouldVerifyTarget = mode === 'create' || intendedOperationKeys.length > 0
    if (shouldVerifyTarget) {
      const saved = permissions.value.find((item) => item.permission_key === input.permission_key)
      const savedOperationKeys = new Set(
        saved?.operations
          .filter((operation) => operation.configured)
          .map((operation) => operation.operation_key) ?? [],
      )
      const targetMissing = saved === undefined
        || intendedOperationKeys.some((operationKey) => !savedOperationKeys.has(operationKey))

      if (targetMissing) {
        dialogError.value = '保存请求已完成，但刷新后的权限列表未包含目标权限项，请复核后重试。'
        return
      }
    }

    ElMessage.success('页面业务权限已保存。')
    dialogMode.value = null
  } catch (reason) {
    dialogError.value = errorCopy(reason)
  } finally {
    dialogSaving.value = false
  }
}

async function deleteItem(): Promise<void> {
  if (dialogItem.value === null) return
  dialogSaving.value = true
  dialogError.value = null
  const next = catalogSnapshot.value.filter((item) => item.permission_key !== dialogItem.value?.permission_key)
  if (!await previewReduction(next)) {
    dialogSaving.value = false
    return
  }
  try {
    await resourcePut<PlatformRow>(`/v1/system/pages/${encodeURIComponent(props.pageCode)}/ui-permissions`, payloadFor(next), { idempotencyKey: nextIdempotencyKey(`page-ui-permission-delete-${props.pageCode}`) })
    ElMessage.success('页面业务权限已删除。')
    dialogMode.value = null
    await load()
  } catch (reason) {
    dialogError.value = errorCopy(reason)
  } finally {
    dialogSaving.value = false
  }
}

function goBack(): void {
  void router.push({ name: 'system-pages' })
}
function refresh(): void { void load() }
watch(() => props.pageCode, refresh)
onMounted(load)
</script>

<template>
  <PageShell
    :title="title"
    :description="`页面编码：${props.pageCode} · ${nodeType} · ${nodeState}`"
    :state="forbidden ? 'forbidden' : loading ? 'loading' : loadError ? 'error' : 'ready'"
    :state-description="loadError ?? undefined"
    data-testid="system-page-ui-permissions-view"
    @go-back="goBack"
    @retry="refresh"
  >
    <template #actions>
      <el-button plain data-testid="page-ui-permissions-back" @click="goBack">返回页面管理</el-button>
      <el-button plain :disabled="loading" data-testid="page-ui-permissions-refresh" @click="refresh">刷新</el-button>
      <el-button v-if="canCreate && !readOnly" type="primary" data-testid="page-ui-permission-create" @click="open('create')">新增权限项</el-button>
    </template>
    <template v-if="!forbidden">
      <SearchPanel :model-value="{ q: filter }" :defaults="{ q: '' }" :whitelist="['q']" :loading="loading" data-testid="page-ui-permission-search" @update:model-value="(value) => { filter = String(value.q ?? '') }" @query="(value) => { filter = String(value.q ?? '') }" @reset="() => { filter = '' }">
        <SearchField label="名称或说明" prop="q"><el-input v-model="filter" clearable data-testid="page-ui-permission-filter" /></SearchField>
      </SearchPanel>
      <section v-if="!loading && !loadError && visibleRows.length === 0" class="panel" data-testid="page-ui-permission-empty"><div class="panel__body"><h2 class="panel__title">暂无候选权限项</h2><p class="muted">当前页面没有已注册的业务权限候选项，或筛选条件没有匹配结果。</p></div></section>
      <section v-else data-testid="system-page-ui-permissions-table">
        <DataTable :columns="columns" :rows="visibleRows.map(rowForTable)" :total="visibleRows.length" :page="1" :page-size="Math.max(1, visibleRows.length)" :loading="loading" :error="loadError" row-key="permission_key" layout="fixed" empty-title="暂无候选权限项" :row-test-id="(row) => `page-ui-permission-row-${String(row.permission_key)}`" @retry="refresh">
          <template #cell-label="{ row }"><el-button link class="link-button" :data-testid="`page-ui-permission-detail-${String(row.permission_key)}`" @click="open('view', permissions.find((entry) => entry.permission_key === row.permission_key) ?? null)">{{ row.label }}</el-button><span class="muted small"> · {{ row.kind }}</span></template>
          <template #cell-originLabel="{ row }"><span class="plain-chip">{{ row.originLabel }}</span></template>
          <template #cell-responsibility="{ row }"><span>{{ row.responsibility }}</span></template>
          <template #cell-publicationState="{ row }"><span class="plain-chip">{{ row.publicationState }}</span></template>
          <template #cell-roleUsage="{ row }"><span>{{ row.roleUsage }} 个角色</span></template>
          <template #cell-actions="{ row }"><div class="page-actions"><el-button v-if="canUpdate && !readOnly" link size="small" :data-testid="`page-ui-permission-edit-${String(row.permission_key)}`" @click="open('edit', permissions.find((entry) => entry.permission_key === row.permission_key) ?? null)">编辑</el-button><el-button v-if="canDelete && !readOnly" link size="small" type="danger" :data-testid="`page-ui-permission-delete-${String(row.permission_key)}`" @click="open('delete', permissions.find((entry) => entry.permission_key === row.permission_key) ?? null)">删除</el-button></div></template>
        </DataTable>
      </section>
    </template>
    <PageUiPermissionItemDialog v-if="dialogMode" :model-value="true" :mode="dialogMode" :item="dialogItem" :candidates="candidates" :saving="dialogSaving" :submit-error="dialogError" :impact="impact" @update:model-value="(openState) => { if (!openState) closeDialog() }" @save="save" @delete="deleteItem" />
  </PageShell>
</template>

<style scoped>
.link-button { padding: 0; color: var(--v25-link); text-align: left; text-decoration: underline; background: transparent; border: 0; cursor: pointer; }
</style>
