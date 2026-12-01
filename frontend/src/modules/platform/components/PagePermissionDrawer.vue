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
  available_actions: Array<{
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
  }>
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

const loading = ref(false)
const saving = ref(false)
const loadError = ref<string | null>(null)
const actionError = ref<string | null>(null)
const conflict = ref('')
const detail = ref<PagePermissionDetail | null>(null)
const selectedKeys = ref<string[]>([])
const search = ref('')

const title = computed(() => `配置页面权限 · ${props.pageName || props.pageCode}`)
const selectedSet = computed(() => new Set(selectedKeys.value))
const selectedActions = computed(() => {
  const available = detail.value?.available_actions ?? []
  return selectedKeys.value
    .map((key) => available.find((entry) => entry.action_key === key))
    .filter((entry): entry is NonNullable<typeof entry> => entry !== undefined)
})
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
  const original = new Set((detail.value?.actions ?? []).filter((entry) => entry.state === 'ACTIVE').map((entry) => entry.action_key))
  if (original.size !== selectedSet.value.size) return true
  for (const key of original) {
    if (!selectedSet.value.has(key)) return true
  }
  return false
})

function applyDetail(next: PagePermissionDetail): void {
  detail.value = next
  selectedKeys.value = next.actions
    .filter((action) => action.state === 'ACTIVE')
    .map((action) => action.action_key)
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

function toggle(key: string): void {
  if (!props.canWrite) return
  selectedKeys.value = selectedSet.value.has(key)
    ? selectedKeys.value.filter((entry) => entry !== key)
    : [...selectedKeys.value, key]
}

async function save(): Promise<void> {
  if (!props.canWrite || saving.value || detail.value === null) return
  saving.value = true
  actionError.value = null
  conflict.value = ''
  try {
    const payload = {
      expected_version: detail.value.version,
      catalog_version: detail.value.catalog_version,
      read_capability: String(detail.value.page.required_read_code ?? detail.value.read_capability?.code ?? ''),
      actions: (detail.value.available_actions ?? [])
        .filter((action) => selectedSet.value.has(action.action_key))
        .map((action, index) => ({
          action_key: action.action_key,
          capability_code: action.capability_code,
          sort_order: (index + 1) * 10,
          state: 'ACTIVE' as const,
        })),
      reason: '页面权限关系保存',
      confirm_remove_orphans: false,
    }
    const saved = await resourcePut<PagePermissionDetail>(
      `/v1/system/pages/${encodeURIComponent(props.pageCode)}/permissions`,
      payload,
      { idempotencyKey: nextIdempotencyKey(`page-permissions-${props.pageCode}`) },
    )
    applyDetail(saved)
    emit('saved', saved)
  } catch (reason) {
    if (reason instanceof ApiError && reason.code === 'CONFLICT') {
      conflict.value = '页面权限关系已被其他管理员修改，已重新加载最新关系，请复核后再次保存。'
      await load()
    } else if (reason instanceof ApiError && reason.status === 409) {
      conflict.value = '页面权限关系已被其他管理员修改，已重新加载最新关系，请复核后再次保存。'
      await load()
    } else if (reason instanceof ApiError && reason.serverReason === 'ORPHANED_CAPABILITY_CONFIRMATION_REQUIRED') {
      actionError.value = '移除该关系会遗留角色动作授权；请先在角色授权中复核受影响角色，再确认安全降级。'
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
    } else {
      detail.value = null
      selectedKeys.value = []
      search.value = ''
      loadError.value = null
      actionError.value = null
      conflict.value = ''
    }
  },
  { immediate: true },
)

onMounted(() => {
  if (props.modelValue && detail.value === null) void load()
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

      <p v-if="loading" class="muted" data-testid="page-permission-loading">正在加载页面权限关系…</p>
      <p v-else-if="loadError" class="inline-error" role="alert" data-testid="page-permission-error">{{ loadError }}</p>
      <p v-if="conflict" class="inline-warning" role="alert" data-testid="page-permission-conflict">{{ conflict }}</p>
      <p v-if="actionError" class="inline-error" role="alert" data-testid="page-permission-action-error">{{ actionError }}</p>

      <div v-if="detail !== null && !loading && loadError === null" class="page-permission__columns">
        <section class="page-permission__column" aria-labelledby="page-permission-selected-title">
          <h3 id="page-permission-selected-title">该页面已关联权限</h3>
          <p v-if="selectedActions.length === 0" class="muted">尚未关联动作权限。</p>
          <ul v-else class="page-permission__list">
            <li v-for="action in selectedActions" :key="action.action_key" class="page-permission__item">
              <div>
                <strong>{{ action.label ?? action.label_zh ?? action.capability?.name_zh ?? action.action_key }}</strong>
                <p class="mono muted small">{{ action.capability_code }}</p>
                <p v-if="(action.shared_page_count ?? 0) > 0" class="small muted">
                  共享能力 · 另有 {{ action.shared_page_count }} 个页面使用
                </p>
              </div>
              <el-button
                v-if="props.canWrite"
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

      <section v-if="detail !== null && (detail.shared_capabilities ?? []).length > 0" class="page-permission__dependencies">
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
        :disabled="saving || detail === null"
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
