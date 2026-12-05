<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import { ApiError, errorCopy } from '@/api/errors'
import { resourceGet, resourcePut } from '@/api/resourceClient'
import { nextIdempotencyKey } from '../platformRead'

export type PagePermissionAction = {
  action_key: string
  capability_code: string
  label_zh?: string
  label?: string
  api?: string
  sort_order: number
  state: 'ACTIVE' | 'RETIRED'
  shared_page_codes?: string[]
  shared_page_count?: number
  capability?: { name_zh?: string; state?: string; risk?: string }
}

type PagePermissionAvailableAction = {
  action_key: string
  capability_code: string
  label?: string
  label_zh?: string
  api?: string
  selected?: boolean
  allowed?: boolean
  sort_order?: number
  shared_page_count?: number
  shared_page_codes?: string[]
  capability?: { name_zh?: string; state?: string; risk?: string }
}

type PagePermissionActionPayload = {
  action_key: string
  capability_code: string
  sort_order: number
  state: 'ACTIVE' | 'RETIRED'
}

type PagePermissionPayload = {
  expected_version: number
  catalog_version: number
  read_capability: string
  actions: PagePermissionActionPayload[]
  reason: string
  confirm_remove_orphans: boolean
}

type OrphanConfirmation = {
  orphaned_capabilities: string[]
  affected_roles: string[]
  affected_users: string[]
  shared_pages: unknown
}

type PagePermissionDetail = {
  page: {
    page_code: string
    name_zh: string
    path?: string | null
    node_type?: string
    required_read_code?: string | null
    state: string
    version: number
    catalog_version: number
  }
  read_capability?: { code?: string; name_zh?: string; state?: string }
  actions: PagePermissionAction[]
  available_actions: PagePermissionAvailableAction[]
  impact?: {
    role_count?: number
    role_codes?: string[]
    user_count?: number
    user_ids?: number[]
    shared_page_count?: number
  }
  shared_page_count?: number
  shared_capabilities?: Array<{
    capability_code: string
    page_codes: string[]
    service_owned: boolean
    shared_page_count: number
  }>
  catalog_version: number
  version: number
}

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    pageCode: string
    pageName?: string
    canWrite?: boolean
  }>(),
  {
    pageName: '',
    canWrite: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [detail: PagePermissionDetail]
}>()

type PageUiPermission = {
  permission_key: string
  label: string
  kind: string
  responsibility: string
  operations: Array<{ operation_key: string; label: string; publication_state?: 'ACTIVE' | 'RETIRED'; role_usage_count?: number }>
}
type PageUiDetail = { page_code: string; catalog_version: number; permissions: PageUiPermission[] }

const loading = ref(false)
const saving = ref(false)
const loadError = ref<string | null>(null)
const actionError = ref<string | null>(null)
const conflict = ref('')
const uiLoading = ref(false)
const uiSaving = ref(false)
const uiError = ref('')
const uiDetail = ref<PageUiDetail | null>(null)
const uiSelected = ref<string[]>([])
const uiDirty = ref(false)
const uiCollapsed = ref(false)
const detail = ref<PagePermissionDetail | null>(null)
const selectedKeys = ref<string[]>([])
const search = ref('')
const orphanConfirmation = ref<OrphanConfirmation | null>(null)
const pendingOrphanPayload = ref<PagePermissionPayload | null>(null)

const title = computed(() => `配置页面权限 · ${props.pageName || props.pageCode}`)
const selectedSet = computed(() => new Set(selectedKeys.value))
const existingByKey = computed(() => new Map(
  (detail.value?.actions ?? []).map((action) => [action.action_key, action]),
))
const availableByKey = computed(() => new Map(
  (detail.value?.available_actions ?? []).map((action) => [action.action_key, action]),
))
const knownActions = computed(() => {
  const actions = new Map<string, PagePermissionAction | PagePermissionAvailableAction>()
  for (const action of detail.value?.available_actions ?? []) actions.set(action.action_key, action)
  for (const action of detail.value?.actions ?? []) actions.set(action.action_key, action)
  return actions
})
const selectedActions = computed(() => selectedKeys.value
  .map((key) => knownActions.value.get(key))
  .filter((entry): entry is PagePermissionAction | PagePermissionAvailableAction => entry !== undefined))
const filteredAvailable = computed(() => {
  const term = search.value.trim().toLowerCase()
  return (detail.value?.available_actions ?? []).filter((action) => {
    if (term === '') return true
    return `${action.label ?? ''} ${action.action_key} ${action.capability_code} ${action.capability?.name_zh ?? ''}`
      .toLowerCase()
      .includes(term)
  })
})
const sharedPageCount = computed(() => detail.value?.shared_page_count ?? detail.value?.impact?.shared_page_count ?? 0)
const affectedRoles = computed(() => detail.value?.impact?.role_codes ?? [])
const affectedUserCount = computed(() => detail.value?.impact?.user_count ?? 0)
const dirty = computed(() => {
  const original = new Set((detail.value?.actions ?? []).map((entry) => entry.action_key))
  if (original.size !== selectedSet.value.size) return true
  for (const key of original) {
    if (!selectedSet.value.has(key)) return true
  }
  return false
})

function applyDetail(next: PagePermissionDetail): void {
  detail.value = next
  selectedKeys.value = next.actions.map((action) => action.action_key)
  orphanConfirmation.value = null
  pendingOrphanPayload.value = null
}

async function loadUi(): Promise<void> {
  uiLoading.value = true
  uiError.value = ''
  try {
    const detail = await resourceGet<PageUiDetail>(`/v1/system/pages/${encodeURIComponent(props.pageCode)}/ui-permissions`)
    uiDetail.value = detail
    uiSelected.value = selectedUiKeys(detail)
    uiDirty.value = false
  } catch (reason) {
    uiError.value = errorCopy(reason)
  } finally {
    uiLoading.value = false
  }
}

function selectedUiKeys(detail: PageUiDetail): string[] {
  return detail.permissions.flatMap((permission) => permission.operations
    .filter((operation) => operation.publication_state !== 'RETIRED')
    .map((operation) => permission.permission_key + '|' + operation.operation_key))
    .sort()
}

function uiSelectedSet(): Set<string> { return new Set(uiSelected.value) }
function toggleUiOperation(permissionKey: string, operationKey: string): void {
  if (!props.canWrite) return
  const key = permissionKey + '|' + operationKey
  const next = new Set(uiSelected.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  uiSelected.value = [...next].sort()
  uiDirty.value = true
}

async function saveUi(): Promise<void> {
  if (!props.canWrite || uiSaving.value || uiDetail.value === null || !uiDirty.value) return
  uiSaving.value = true
  uiError.value = ''
  try {
    const detail = await resourcePut<PageUiDetail>(
      `/v1/system/pages/${encodeURIComponent(props.pageCode)}/ui-permissions`,
      {
        expected_version: uiDetail.value.catalog_version,
        catalog_version: uiDetail.value.catalog_version,
        operations: uiSelected.value.map((entry) => {
          const [permission_key, operation_key] = entry.split('|')
          return { permission_key, operation_key }
        }),
        reason: '页面业务权限维护',
      },
      { idempotencyKey: nextIdempotencyKey('page-ui-permissions-' + props.pageCode) },
    )
    uiDetail.value = detail
    uiDirty.value = false
    emit('saved', detail as unknown as PagePermissionDetail)
  } catch (reason) {
    uiError.value = errorCopy(reason)
  } finally {
    uiSaving.value = false
  }
}

async function load(): Promise<void> {
  if (props.pageCode === '') return
  loading.value = true
  loadError.value = null
  try {
    applyDetail(await resourceGet<PagePermissionDetail>(
      `/v1/system/pages/${encodeURIComponent(props.pageCode)}/permissions`,
    ))
  } catch (reason) {
    if (reason instanceof ApiError && (reason.status === 403 || reason.code === 'FORBIDDEN')) {
      loadError.value = '当前账号缺少页面权限关系的读取权限。'
    } else {
      loadError.value = errorCopy(reason)
    }
  } finally {
    loading.value = false
  }
}

function isReadOnlyHistory(key: string): boolean {
  return existingByKey.value.get(key)?.state === 'RETIRED' && !availableByKey.value.has(key)
}

function toggle(key: string): void {
  if (!props.canWrite || isReadOnlyHistory(key)) return
  selectedKeys.value = selectedSet.value.has(key)
    ? selectedKeys.value.filter((entry) => entry !== key)
    : [...selectedKeys.value, key]
  orphanConfirmation.value = null
  pendingOrphanPayload.value = null
}

function actionState(action: PagePermissionAction | PagePermissionAvailableAction): 'ACTIVE' | 'RETIRED' {
  return 'state' in action ? action.state : 'ACTIVE'
}

function operationLabel(action: PagePermissionAction | PagePermissionAvailableAction): string {
  return action.label ?? action.label_zh ?? action.capability?.name_zh ?? action.action_key
}

function buildPayload(confirmRemoveOrphans: boolean): PagePermissionPayload | null {
  if (detail.value === null) return null
  const existing = existingByKey.value
  const available = availableByKey.value
  let nextSortOrder = Math.max(
    0,
    ...(detail.value.actions ?? []).map((action) => action.sort_order),
  )

  // Uncompiled retired relations remain visible, but only the server preserves them on replace.
  const actions = selectedKeys.value
    .filter((key) => !isReadOnlyHistory(key))
    .map((key) => {
      const current = existing.get(key)
      if (current !== undefined) {
        return {
          action_key: current.action_key,
          capability_code: current.capability_code,
          sort_order: current.sort_order,
          state: current.state,
        }
      }

      const candidate = available.get(key)
      if (candidate === undefined) return null
      nextSortOrder += 10
      return {
        action_key: candidate.action_key,
        capability_code: candidate.capability_code,
        sort_order: candidate.sort_order ?? nextSortOrder,
        state: 'ACTIVE' as const,
      }
    })
    .filter((entry): entry is PagePermissionActionPayload => entry !== null)
    .sort((left, right) => left.sort_order - right.sort_order || left.action_key.localeCompare(right.action_key))

  return {
    expected_version: detail.value.version,
    catalog_version: detail.value.catalog_version,
    read_capability: String(detail.value.page.required_read_code ?? detail.value.read_capability?.code ?? ''),
    actions,
    reason: '页面权限关系保存',
    confirm_remove_orphans: confirmRemoveOrphans,
  }
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string' && entry !== '')
    : []
}

function identifyList(value: unknown): string[] {
  return Array.isArray(value)
    ? value
      .filter((entry) => typeof entry === 'string' || typeof entry === 'number')
      .map((entry) => String(entry))
    : []
}

function captureOrphanConfirmation(reason: ApiError): void {
  orphanConfirmation.value = {
    orphaned_capabilities: stringList(reason.details.orphaned_capabilities),
    affected_roles: stringList(reason.details.affected_roles),
    affected_users: identifyList(reason.details.affected_users),
    shared_pages: reason.details.shared_pages ?? [],
  }
}

function sharedPageLines(): string[] {
  const value = orphanConfirmation.value?.shared_pages
  if (Array.isArray(value)) {
    return value.flatMap((entry) => {
      if (typeof entry === 'string') return [entry]
      if (entry === null || typeof entry !== 'object') return [String(entry)]
      const record = entry as Record<string, unknown>
      const pages = Array.isArray(record.page_codes)
        ? record.page_codes.filter((page): page is string => typeof page === 'string')
        : []
      const capability = typeof record.capability_code === 'string' ? record.capability_code : '共享能力'
      return [`${capability}：${pages.length > 0 ? pages.join('、') : '服务动作'}`]
    })
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).map(([key, entry]) => `${key}：${String(entry)}`)
  }
  return value === undefined || value === null || value === '' ? [] : [String(value)]
}

function applyConflictMessage(): void {
  conflict.value = '页面权限关系已被其他管理员修改，已重新加载最新关系，请复核后再次保存。'
}

async function save(): Promise<void> {
  if (!props.canWrite || saving.value || detail.value === null) return
  const payload = buildPayload(false)
  if (payload === null) return
  saving.value = true
  actionError.value = null
  conflict.value = ''
  orphanConfirmation.value = null
  pendingOrphanPayload.value = null
  try {
    const saved = await resourcePut<PagePermissionDetail>(
      `/v1/system/pages/${encodeURIComponent(props.pageCode)}/permissions`,
      payload,
      { idempotencyKey: nextIdempotencyKey(`page-permissions-${props.pageCode}`) },
    )
    applyDetail(saved)
    emit('saved', saved)
  } catch (reason) {
    if (reason instanceof ApiError && (reason.code === 'CONFLICT' || reason.status === 409)) {
      applyConflictMessage()
      await load()
    } else if (reason instanceof ApiError && reason.serverReason === 'ORPHANED_CAPABILITY_CONFIRMATION_REQUIRED') {
      pendingOrphanPayload.value = payload
      captureOrphanConfirmation(reason)
      actionError.value = '移除该关系会遗留角色动作授权；请复核影响范围并显式确认安全降级。'
    } else {
      actionError.value = errorCopy(reason)
    }
  } finally {
    saving.value = false
  }
}

async function confirmOrphanRemoval(): Promise<void> {
  if (!props.canWrite || saving.value || pendingOrphanPayload.value === null) return
  const payload: PagePermissionPayload = {
    ...pendingOrphanPayload.value,
    confirm_remove_orphans: true,
  }
  saving.value = true
  actionError.value = null
  conflict.value = ''
  try {
    const saved = await resourcePut<PagePermissionDetail>(
      `/v1/system/pages/${encodeURIComponent(props.pageCode)}/permissions`,
      payload,
      { idempotencyKey: nextIdempotencyKey(`page-permissions-${props.pageCode}`) },
    )
    applyDetail(saved)
    emit('saved', saved)
  } catch (reason) {
    if (reason instanceof ApiError && (reason.code === 'CONFLICT' || reason.status === 409)) {
      applyConflictMessage()
      await load()
    } else {
      actionError.value = errorCopy(reason)
    }
  } finally {
    saving.value = false
  }
}

function close(): void {
  if (saving.value) return
  emit('update:modelValue', false)
}

watch(
  () => [props.modelValue, props.pageCode] as const,
  ([open]) => {
    if (open) {
      void load()
      void loadUi()
    } else {
      detail.value = null
      selectedKeys.value = []
      search.value = ''
      loadError.value = null
      actionError.value = null
      conflict.value = ''
      orphanConfirmation.value = null
      pendingOrphanPayload.value = null
      uiDetail.value = null
      uiSelected.value = []
      uiDirty.value = false
    }
  },
  { immediate: true },
)

onMounted(() => {
  if (props.modelValue && detail.value === null) void load()
  if (props.modelValue && uiDetail.value === null) void loadUi()
})
</script>

<template>
  <FormDrawer
    :model-value="props.modelValue"
    :title="title"
    size="xl"
    :dirty="dirty && props.canWrite"
    :confirm-loading="saving"
    data-testid="page-permission-drawer"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="page-permission">
      <section v-if="detail !== null" class="page-permission__summary" data-testid="page-permission-summary">
        <div>
          <strong>{{ detail.page.name_zh }}</strong>
          <p class="mono muted">{{ detail.page.path ?? detail.page.page_code }}</p>
        </div>
        <div class="page-permission__facts">
          <span class="plain-chip">{{ detail.page.state === 'ACTIVE' ? '已发布' : detail.page.state === 'DRAFT' ? '草稿' : detail.page.state === 'DISABLED' ? '已停用' : detail.page.state }}</span>
          <span class="plain-chip">共享页面 {{ sharedPageCount }} 个</span>
          <span class="plain-chip">受影响角色 {{ detail.impact?.role_count ?? 0 }} 个</span>
          <span class="plain-chip">受影响用户 {{ affectedUserCount }} 个</span>
        </div>
        <p v-if="affectedRoles.length > 0" class="muted small">角色：{{ affectedRoles.join('、') }}</p>
      </section>

      <section class="page-permission__business" data-testid="page-ui-business-permissions">
        <header class="page-permission__business-head">
          <div>
            <h3>页面业务权限</h3>
            <p class="muted small">这里只控制页面内业务按钮、页签和区块的显示；接口能力、范围与字段权限仍由服务端独立校验。</p>
          </div>
          <el-button v-if="props.canWrite" plain size="small" :loading="uiSaving" :disabled="!uiDirty || uiLoading" data-testid="page-ui-permissions-save" @click="saveUi">保存业务权限</el-button>
        </header>
        <p v-if="uiLoading" class="muted">正在加载业务权限…</p>
        <p v-else-if="uiError !== ''" class="inline-error" role="alert">{{ uiError }}</p>
        <div v-else-if="uiDetail !== null" class="page-permission__business-list">
          <article v-for="permission in uiDetail.permissions" :key="permission.permission_key" class="page-permission__business-item">
            <div class="page-permission__business-title">
              <strong>{{ permission.label }}</strong>
              <span class="plain-chip">{{ permission.kind === 'TAB' ? '页签' : permission.kind === 'SECTION' ? '区块' : '资源' }}</span>
            </div>
            <p class="muted small">{{ permission.responsibility }}</p>
            <div class="page-permission__operations">
              <el-checkbox
                v-for="operation in permission.operations"
                :key="permission.permission_key + '|' + operation.operation_key"
                :model-value="uiSelectedSet().has(permission.permission_key + '|' + operation.operation_key)"
                :disabled="!props.canWrite"
                :data-testid="'page-ui-operation-' + permission.permission_key + '.' + operation.operation_key"
                @update:model-value="toggleUiOperation(permission.permission_key, operation.operation_key)"
              >
                {{ operation.label }}
                <span v-if="operation.publication_state === 'RETIRED'" class="plain-chip">已退役</span>
                <span v-if="(operation.role_usage_count ?? 0) > 0" class="muted small">{{ operation.role_usage_count }} 个角色正在使用</span>
              </el-checkbox>
            </div>
          </article>
        </div>
      </section>

      <div class="page-permission__compat">
        <el-button text size="small" data-testid="page-permission-compat-toggle" @click="uiCollapsed = !uiCollapsed">{{ uiCollapsed ? '显示兼容能力关系（管理员）' : '收起兼容能力关系' }}</el-button>
      </div>

      <p v-if="loading" class="muted" data-testid="page-permission-loading">正在加载页面权限关系…</p>
      <p v-else-if="loadError" class="inline-error" role="alert" data-testid="page-permission-error">{{ loadError }}</p>
      <p v-if="conflict" class="inline-warning" role="alert" data-testid="page-permission-conflict">{{ conflict }}</p>
      <p v-if="actionError" class="inline-error" role="alert" data-testid="page-permission-action-error">{{ actionError }}</p>

      <section
        v-if="orphanConfirmation !== null"
        class="page-permission__orphans"
        role="alert"
        data-testid="page-permission-orphan-confirmation"
      >
        <h3>需要确认安全降级</h3>
        <p>移除下列页面权限会同时清理失去用途的角色授权并重建受影响用户权限。未确认前不会执行任何清理。</p>
        <dl>
          <div>
            <dt>遗留能力</dt>
            <dd class="mono">{{ orphanConfirmation.orphaned_capabilities.join('、') || '无' }}</dd>
          </div>
          <div>
            <dt>受影响角色</dt>
            <dd class="mono">{{ orphanConfirmation.affected_roles.join('、') || '无' }}</dd>
          </div>
          <div>
            <dt>受影响用户</dt>
            <dd class="mono">{{ orphanConfirmation.affected_users.join('、') || '无' }}</dd>
          </div>
          <div>
            <dt>共享页面</dt>
            <dd class="mono">{{ sharedPageLines().join('；') || '无' }}</dd>
          </div>
        </dl>
        <el-button
          type="danger"
          :loading="saving"
          data-testid="page-permission-confirm-orphans"
          @click="confirmOrphanRemoval"
        >
          确认移除并重试
        </el-button>
      </section>

      <div v-if="!uiCollapsed && detail !== null && !loading && loadError === null" class="page-permission__columns">
        <section class="page-permission__column" aria-labelledby="page-permission-selected-title">
          <h3 id="page-permission-selected-title">该页面已关联权限</h3>
          <p v-if="selectedActions.length === 0" class="muted">尚未关联动作权限。</p>
          <ul v-else class="page-permission__list" data-testid="page-permission-selected-list">
            <li v-for="action in selectedActions" :key="action.action_key" class="page-permission__item">
              <div>
                <strong>{{ operationLabel(action) }}</strong>
                <span
                  v-if="actionState(action) === 'RETIRED'"
                  class="plain-chip"
                  :data-testid="`page-permission-retired-${action.action_key}`"
                >
                  {{ isReadOnlyHistory(action.action_key) ? '已退役 · 历史保留（只读）' : '已退役' }}
                </span>
                <p class="mono muted small">{{ action.capability_code }}</p>
                <p v-if="(action.shared_page_count ?? 0) > 0" class="small muted">
                  共享能力 · 另有 {{ action.shared_page_count }} 个页面使用
                </p>
              </div>
              <el-button
                v-if="props.canWrite && !isReadOnlyHistory(action.action_key)"
                plain
                size="small"
                data-testid="page-permission-remove-selected"
                @click="toggle(action.action_key)"
              >
                移除
              </el-button>
            </li>
          </ul>
        </section>

        <section class="page-permission__column" aria-labelledby="page-permission-available-title">
          <div class="page-permission__available-head">
            <h3 id="page-permission-available-title">可添加权限</h3>
            <el-input
              v-model="search"
              clearable
              placeholder="搜索动作或能力"
              data-testid="page-permission-search"
            />
          </div>
          <p v-if="filteredAvailable.length === 0" class="muted">没有匹配的可添加权限。</p>
          <ul v-else class="page-permission__list">
            <li v-for="action in filteredAvailable" :key="action.action_key" class="page-permission__item">
              <div>
                <strong>{{ action.label ?? action.capability?.name_zh ?? action.action_key }}</strong>
                <p class="mono muted small">{{ action.capability_code }}</p>
                <p v-if="action.allowed === false" class="inline-warning small">能力当前不可激活，暂不能关联。</p>
              </div>
              <el-button
                v-if="props.canWrite"
                :disabled="selectedSet.has(action.action_key) || action.allowed === false"
                size="small"
                :data-testid="`page-permission-add-${action.action_key}`"
                @click="toggle(action.action_key)"
              >
                {{ selectedSet.has(action.action_key) ? '已关联' : '添加' }}
              </el-button>
            </li>
          </ul>
        </section>
      </div>

      <section v-if="!uiCollapsed && detail !== null && (detail.shared_capabilities ?? []).length > 0" class="page-permission__dependencies">
        <h3>依赖提示</h3>
        <p
          v-for="entry in detail.shared_capabilities"
          :key="entry.capability_code"
          class="small"
        >
          <span class="mono">{{ entry.capability_code }}</span>
          还被 {{ entry.page_codes.join('、') || '服务动作' }} 使用；保存不会自动授予任何角色，也不会撤回已有角色授权。
        </p>
      </section>
    </div>

    <template #footer>
      <el-button :disabled="saving" @click="close">关闭</el-button>
      <el-button
        v-if="props.canWrite"
        type="primary"
        :loading="saving"
        :disabled="saving || detail === null || orphanConfirmation !== null"
        data-testid="page-permission-save"
        @click="save"
      >
        保存权限关系
      </el-button>
    </template>
  </FormDrawer>
</template>

<style scoped>
.page-permission {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-4);
  min-height: 0;
}

.page-permission__summary {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-2);
  padding: var(--v25-space-4);
  background: var(--v25-layout);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.page-permission__summary p {
  margin: var(--v25-space-1) 0 0;
}

.page-permission__facts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--v25-space-2);
}

.page-permission__columns {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--v25-space-4);
  min-height: 320px;
}

.page-permission__column {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-2);
  min-width: 0;
  padding: var(--v25-space-3);
  background: var(--v25-surface);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.page-permission__column h3,
.page-permission__dependencies h3 {
  font-size: var(--v25-font-size-base);
}

.page-permission__available-head {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-2);
}

.page-permission__list {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.page-permission__item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--v25-space-3);
  padding: var(--v25-space-3);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.page-permission__item p {
  margin: var(--v25-space-1) 0 0;
  overflow-wrap: anywhere;
}

.page-permission__orphans {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-2);
  padding: var(--v25-space-3);
  background: var(--v25-danger-soft, #fef0f0);
  border: 1px solid var(--v25-danger, #f56c6c);
  border-radius: var(--v25-radius-card);
}

.page-permission__orphans h3 {
  font-size: var(--v25-font-size-base);
}

.page-permission__orphans dl {
  display: grid;
  gap: var(--v25-space-1);
  margin: 0;
}

.page-permission__orphans dl div {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: var(--v25-space-2);
}

.page-permission__orphans dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.page-permission__dependencies {
  padding: var(--v25-space-3);
  background: var(--v25-warning-soft);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.page-permission__dependencies p {
  margin: var(--v25-space-1) 0 0;
  overflow-wrap: anywhere;
}

@media (max-width: 900px) {
  .page-permission__columns {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
