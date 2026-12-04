<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { errorCopy } from '@/api/errors'
import { resourceGet, resourcePost, resourcePut } from '@/api/resourceClient'
import { useSessionStore } from '@/stores/session'
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import { nextIdempotencyKey, type PlatformRow } from '../platformRead'
import type { PagePermissionAction } from './PagePermissionDrawer.vue'

type RelationAction = { action_key: string; api: string; capability_code: string; state?: string | null }
type RelationPage = { page_code: string; name_zh: string; version?: number | null; published: boolean; actions?: RelationAction[] }
type Relation = RelationAction & { page: RelationPage; key: string }
type MoveRequest = {
  expected_version: number
  catalog_version: number
  read_capability: string
  actions: Array<Pick<PagePermissionAction, 'action_key' | 'capability_code' | 'sort_order' | 'state'>>
  move_from: { page_code: string; action_key: string; expected_version: number; target_action_key: string }
  reason: string
}
type PageRelations = {
  page: { required_read_code?: string }
  read_capability?: { code?: string }
  actions: PagePermissionAction[]
  available_actions: RelationAction[]
  version: number
  catalog_version: number
}

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    permission: PlatformRow | null
    saving?: boolean
    fieldErrors?: Record<string, string> | null
    canBindPage?: boolean
    canEditMetadata?: boolean
  }>(),
  {
    saving: false,
    fieldErrors: null,
    canBindPage: false,
    canEditMetadata: true,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: [payload: Record<string, unknown>]
  'relations-saved': []
}>()
const session = useSessionStore()
const relationPages = ref<RelationPage[]>([])
const currentPages = ref<PlatformRow[]>([])
const relationsLoading = ref(false)
const relationError = ref('')
const relationStatus = ref('')
const sourceKey = ref('')
const targetKey = ref('')
const movePreview = ref<{ payload: MoveRequest; affectedRoles: string[]; blockers: string[] } | null>(null)
const moveWorking = ref(false)
const moveConflict = ref(false)
let relationRequest = 0

const form = reactive({
  name: '',
  module: '',
  description: '',
})

const identity = computed(() => ({
  code: String(props.permission?.code ?? ''),
  resource: String(props.permission?.resource ?? ''),
  actions: Array.isArray(props.permission?.actions) ? props.permission.actions.join('、') : '',
  anchors: Array.isArray(props.permission?.anchor_types) ? props.permission.anchor_types.join('、') : '',
  fieldProfile: String(props.permission?.field_profile_max ?? ''),
  risk: String(props.permission?.risk ?? ''),
  apis: Array.isArray(props.permission?.apis) ? props.permission.apis.join('、') : '',
}))
const dirty = computed(() => {
  const source = props.permission
  return form.name !== String(source?.name_zh ?? '')
    || form.module !== String(source?.module_code ?? '')
    || form.description !== String(source?.description_zh ?? '')
})
const relations = computed<Relation[]>(() => relationPages.value.flatMap((page) =>
  (page.actions ?? [])
    .filter((action) => action.capability_code === identity.value.code && action.api !== '')
    .map((action) => ({ ...action, page, key: JSON.stringify([page.page_code, action.action_key]) }))))
const sources = computed(() => relations.value.filter((relation) => relation.page.published && relation.state === 'ACTIVE'))
const source = computed(() => sources.value.find((relation) => relation.key === sourceKey.value))
const targets = computed(() => relations.value.filter((relation) =>
  source.value !== undefined && relation.page.published && relation.page.page_code !== source.value.page.page_code
    && relation.api === source.value.api))
const target = computed(() => targets.value.find((relation) => relation.key === targetKey.value))

async function loadRelations(): Promise<void> {
  const code = identity.value.code
  if (!props.modelValue || code === '') return
  const request = ++relationRequest
  relationsLoading.value = true
  relationError.value = ''
  moveConflict.value = false
  try {
    const result = await resourceGet<{ page_options?: RelationPage[]; related_pages?: PlatformRow[] }>(
      '/v1/system/permissions/' + encodeURIComponent(code), { include: 'page_options' })
    if (request !== relationRequest) return
    relationPages.value = result.page_options ?? []
    currentPages.value = result.related_pages ?? []
    if (!sources.value.some((option) => option.key === sourceKey.value)) sourceKey.value = ''
    if (!targets.value.some((option) => option.key === targetKey.value)) targetKey.value = ''
  } catch (reason) {
    if (request === relationRequest) relationError.value = errorCopy(reason)
  } finally {
    if (request === relationRequest) relationsLoading.value = false
  }
}

function relationLabel(relation: Relation): string {
  return relation.page.name_zh + ' · ' + relation.action_key
}

function selectSource(): void {
  targetKey.value = ''
  movePreview.value = null
}

async function previewMove(): Promise<void> {
  const from = source.value
  const to = target.value
  if (!props.canBindPage || moveWorking.value || moveConflict.value || !from || !to || !from.page.version) return
  const request = relationRequest
  moveWorking.value = true
  movePreview.value = null
  relationError.value = ''
  relationStatus.value = ''
  try {
    const detail = await resourceGet<PageRelations>(
      '/v1/system/pages/' + encodeURIComponent(to.page.page_code) + '/permissions')
    const compiled = new Set(detail.available_actions.map((action) => action.action_key))
    const actions = detail.actions
      .filter((action) => compiled.has(action.action_key) && action.action_key !== to.action_key)
      .map(({ action_key, capability_code, sort_order, state }) => ({ action_key, capability_code, sort_order, state }))
    const sortOrder = detail.actions.find((action) => action.action_key === to.action_key)?.sort_order
      ?? Math.min(100000, Math.max(0, ...actions.map((action) => action.sort_order)) + 10)
    actions.push({ action_key: to.action_key, capability_code: to.capability_code, sort_order: sortOrder, state: 'ACTIVE' })
    const payload: MoveRequest = {
      expected_version: detail.version,
      catalog_version: detail.catalog_version,
      read_capability: detail.page.required_read_code ?? detail.read_capability?.code ?? '',
      actions,
      move_from: { page_code: from.page.page_code, action_key: from.action_key,
        expected_version: from.page.version, target_action_key: to.action_key },
      reason: '调整权限归属页面',
    }
    const result = await resourcePost<{ affected_roles?: string[]; blockers?: Array<{ reason?: string; message?: string }> }>(
      '/v1/system/authorization/preview-change',
      { change_type: 'PAGE', page_code: to.page.page_code, ...payload },
    )
    if (request !== relationRequest) return
    movePreview.value = {
      payload,
      affectedRoles: result.affected_roles ?? [],
      blockers: (result.blockers ?? []).map((item) => item.message ?? item.reason ?? '当前无法改归属'),
    }
  } catch (reason) {
    if (request === relationRequest) relationError.value = errorCopy(reason)
  } finally {
    if (request === relationRequest) moveWorking.value = false
  }
}

async function commitMove(): Promise<void> {
  const pending = movePreview.value
  const to = target.value
  if (!props.canBindPage || moveWorking.value || !to || !pending || pending.blockers.length > 0) return
  moveWorking.value = true
  relationError.value = ''
  try {
    await resourcePut('/v1/system/pages/' + encodeURIComponent(to.page.page_code) + '/permissions',
      { ...pending.payload, confirm_move: true }, { idempotencyKey: nextIdempotencyKey('permission-relation-move') })
  } catch (reason) {
    relationError.value = errorCopy(reason)
    moveConflict.value = true
    movePreview.value = null
    moveWorking.value = false
    return
  }
  movePreview.value = null
  selectSource()
  sourceKey.value = ''
  emit('relations-saved')
  relationStatus.value = '已更新归属页面。'
  try {
    await Promise.all([loadRelations(), session.loadPermissions()])
  } catch {
    relationStatus.value = '归属已更新，当前权限刷新失败。'
  } finally {
    moveWorking.value = false
  }
}

function reset(): void {
  form.name = String(props.permission?.name_zh ?? '')
  form.module = String(props.permission?.module_code ?? '')
  form.description = String(props.permission?.description_zh ?? '')
}

watch(
  () => [props.modelValue, props.permission?.code, props.permission?.version] as const,
  ([open]) => {
    relationRequest++
    if (open) {
      reset()
      relationPages.value = []
      currentPages.value = props.permission?.related_pages as PlatformRow[] ?? []
      relationStatus.value = ''
      sourceKey.value = ''
      selectSource()
      if (props.canBindPage) void loadRelations()
    }
  },
  { immediate: true },
)

function submit(): void {
  if (props.saving || moveWorking.value || !props.canEditMetadata) return
  emit('save', {
    expected_version: Number(props.permission?.version ?? 0),
    catalog_version: Number(props.permission?.catalog_version ?? 0),
    name_zh: form.name.trim(),
    module_code: form.module.trim() === '' ? null : form.module.trim(),
    description_zh: form.description.trim() === '' ? null : form.description.trim(),
    reason: '权限中文元数据更新',
  })
}
</script>

<template>
  <FormDialog
    :model-value="props.modelValue"
    title="编辑权限"
    size="lg"
    :dirty="dirty"
    :confirm-loading="props.saving || moveWorking"
    :field-errors="props.fieldErrors"
    data-testid="permission-edit-dialog"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <BusinessForm :model="form" :columns="1" :disabled="props.saving || moveWorking || !props.canEditMetadata">
      <BusinessField label="能力编码" prop="code">
        <p class="permission-edit__identity mono" data-testid="permission-edit-code-readonly">
          {{ identity.code }}
        </p>
      </BusinessField>

      <BusinessField label="中文名称" prop="name">
        <el-input
          v-model="form.name"
          maxlength="160"
          show-word-limit
          placeholder="中文名称"
          data-testid="permission-edit-name"
        />
      </BusinessField>

      <BusinessField label="模块" prop="module">
        <el-input
          v-model="form.module"
          maxlength="64"
          placeholder="模块编码（仅中文元数据）"
          data-testid="permission-edit-module"
        />
      </BusinessField>

      <BusinessField label="中文说明" prop="description">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="3"
          maxlength="2000"
          show-word-limit
          data-testid="permission-edit-description"
        />
      </BusinessField>

      <BusinessField label="只读身份" prop="identity">
        <dl class="permission-edit__identity">
          <div><dt>资源</dt><dd class="mono">{{ identity.resource }}</dd></div>
          <div><dt>动作</dt><dd class="mono">{{ identity.actions }}</dd></div>
          <div><dt>数据范围</dt><dd class="mono">{{ identity.anchors }}</dd></div>
          <div><dt>字段上限</dt><dd class="mono">{{ identity.fieldProfile }}</dd></div>
          <div><dt>风险</dt><dd class="mono">{{ identity.risk }}</dd></div>
          <div><dt>API</dt><dd class="mono">{{ identity.apis || '—' }}</dd></div>
        </dl>
        <p class="muted small">能力编码、API、数据范围和字段上限由代码注册表维护，不能在此修改。</p>
      </BusinessField>
    </BusinessForm>

    <section class="permission-relations" data-testid="permission-owner-section">
      <h3>归属页面</h3>
      <ul v-if="currentPages.length">
        <li v-for="(page, index) in currentPages" :key="String(page.page_code) + index">
          {{ page.name_zh || page.page_code }}<span v-if="page.relation_type === 'READ'">（查看能力）</span>
        </li>
      </ul>
      <p v-else class="muted">暂无关联页面。</p>
      <template v-if="props.canBindPage">
        <el-alert v-if="relationError" :title="relationError" type="error" :closable="false" />
        <el-alert v-if="relationStatus" :title="relationStatus" type="info" :closable="false" />
        <el-button v-if="relationError" :disabled="moveWorking" @click="loadRelations">重新读取关系</el-button>
        <p v-if="relationsLoading" class="muted">正在读取归属选项…</p>
        <p v-else-if="sources.length === 0" class="muted">当前权限没有可调整的页面动作。</p>
        <BusinessForm v-else class="permission-relations__form" :model="{ sourceKey, targetKey }" :columns="1" :disabled="moveWorking">
          <BusinessField label="来源页面动作" prop="sourceKey">
            <el-select v-model="sourceKey" filterable placeholder="选择当前归属" data-testid="permission-owner-source" @change="selectSource">
              <el-option v-for="option in sources" :key="option.key" :value="option.key" :label="relationLabel(option)" />
            </el-select>
          </BusinessField>
          <BusinessField v-if="source" label="目标页面动作" prop="targetKey">
            <el-select v-model="targetKey" filterable placeholder="选择可承接该动作的页面" data-testid="permission-owner-target" @change="movePreview = null">
              <el-option v-for="option in targets" :key="option.key" :value="option.key" :label="relationLabel(option) + (option.state === 'ACTIVE' ? '（已关联）' : '')" />
            </el-select>
            <p v-if="targets.length === 0" class="muted">没有匹配的已注册页面动作。</p>
          </BusinessField>
        </BusinessForm>
        <el-button v-if="target" :loading="moveWorking" :disabled="moveConflict" data-testid="permission-owner-preview" @click="previewMove">
          预览归属变更
        </el-button>
        <div v-if="movePreview && source && target" data-testid="permission-owner-impact">
          <p>{{ relationLabel(source) }} → {{ relationLabel(target) }}</p>
          <p>受影响角色（{{ movePreview.affectedRoles.join('、') || '无' }}）</p>
          <p v-for="blocker in movePreview.blockers" :key="blocker" role="alert">{{ blocker }}</p>
          <el-button type="primary" :disabled="movePreview.blockers.length > 0" :loading="moveWorking" data-testid="permission-owner-commit" @click="commitMove">
            确认调整归属
          </el-button>
        </div>
      </template>
    </section>

    <template #footer="{ cancel }">
      <el-button :disabled="props.saving || moveWorking" @click="cancel">取消</el-button>
      <el-button
        v-if="props.canEditMetadata"
        type="primary"
        :loading="props.saving"
        :disabled="props.saving || moveWorking || form.name.trim() === ''"
        data-testid="permission-edit-save"
        @click="submit"
      >
        保存
      </el-button>
    </template>
  </FormDialog>
</template>

<style scoped>
.permission-relations {
  display: grid;
  justify-items: start;
  gap: var(--v25-space-3);
  padding-top: var(--v25-space-3);
  border-top: 1px solid var(--el-border-color-lighter);
}
.permission-relations h3,
.permission-relations p {
  margin: 0;
}
.permission-relations__form {
  justify-self: stretch;
  min-width: 0;
}
.permission-edit__identity {
  display: grid;
  gap: var(--v25-space-1);
  margin: 0;
  padding: var(--v25-space-3);
  overflow-wrap: anywhere;
  background: var(--v25-layout);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.permission-edit__identity div {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: var(--v25-space-2);
}

.permission-edit__identity dt {
  color: var(--v25-text-muted);
}

.permission-edit__identity dd {
  margin: 0;
}
</style>
