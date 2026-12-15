<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ApiError, apiReasonCopy, errorCopy } from '@/api/errors'
import { requestIdFromError } from '@/utils/renderErrors'
import ActionGate from '@/components/ActionGate.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import { formatDateTimeInTimezone } from '@/utils/format'
import {
  createDraft,
  createNextRevision,
  previewNoticeAudience,
  publishApprovedNotice,
  submitNotice,
  updateDraft,
  type Notice,
  type NoticeAudience,
  type NoticeDraftInput,
  type OrgUnitOption,
  type RoleOption,
} from './noticeApi'

const props = withDefaults(
  defineProps<{
    open: boolean
    notice?: Notice | null
    orgUnits?: OrgUnitOption[]
    roles?: RoleOption[]
    rolesUnavailable?: boolean
    busy?: boolean
  }>(),
  {
    notice: null,
    orgUnits: () => [],
    roles: () => [],
    rolesUnavailable: false,
    busy: false,
  },
)

const emit = defineEmits<{
  saved: [notice: Notice]
  submitted: [notice: Notice]
  published: [notice: Notice]
  closed: []
}>()

type DraftForm = {
  title: string
  body: string
  audience: NoticeAudience
  orgUnitId: number | null
  roleCodes: string[]
  requiresAck: boolean
  publishAt: string
}

const form = reactive<DraftForm>({
  title: '',
  body: '',
  audience: 'ALL',
  orgUnitId: null,
  roleCodes: [],
  requiresAck: true,
  publishAt: '',
})
const current = ref<Notice | null>(null)
const baseline = ref('')
const saving = ref(false)
const submitting = ref(false)
const publishing = ref(false)
const revisioning = ref(false)
const formError = ref('')
const localFieldErrors = ref<Record<string, string>>({})
const audienceCount = ref<number | null>(null)
const audienceEmploymentCount = ref<number | null>(null)
const audienceLinkedCount = ref<number | null>(null)
const audiencePreviewError = ref('')
const previewingAudience = ref(false)

const selectedOrg = computed(() =>
  props.orgUnits.find((unit) => unit.id === Number(form.orgUnitId)) ?? null,
)
const selectedRoles = computed(() => props.roles.filter((role) => form.roleCodes.includes(role.code)))
const audienceLabel = computed(() => {
  if (form.audience === 'ORG') return selectedOrg.value?.name ?? '指定组织'
  if (form.audience === 'ROLE') {
    return selectedRoles.value.length > 0
      ? selectedRoles.value.map((role) => role.name).join('、')
      : '指定角色'
  }
  return '全体员工'
})
const isRetracted = computed(() => current.value?.status === 'RETRACTED' || current.value?.storedStatus === 'RETRACTED')
const isEditableDraft = computed(() => current.value?.status === 'DRAFT' && current.value.isCurrent !== false)
const isApproved = computed(() => current.value?.status === 'APPROVED')
const isPublished = computed(() => current.value?.status === 'PUBLISHED')
const title = computed(() => {
  if (isRetracted.value) return '已撤回公告'
  if (isPublished.value) return '已发布公告'
  return current.value === null ? '新建公告草稿' : '编辑公告草稿'
})
const saveActionKey = computed(() =>
  current.value === null ? 'engagement.notices.create' : 'engagement.notices.update',
)
const formModel = computed<Record<string, unknown>>(() => ({
  title: form.title,
  body: form.body,
  audience: form.audience,
  orgUnitId: form.orgUnitId,
  roleCodes: form.roleCodes,
  requiresAck: form.requiresAck,
  publishAt: form.publishAt,
}))
const serialisedForm = computed(() => JSON.stringify(formModel.value))
const dirty = computed(() => (isEditableDraft.value || current.value === null) && serialisedForm.value !== baseline.value)
const busy = computed(() => props.busy || saving.value || submitting.value || publishing.value || revisioning.value)
const submitError = computed(() => formError.value)
const canPreview = computed(() => {
  if (form.audience === 'ALL') return true
  if (form.audience === 'ORG') return form.orgUnitId !== null
  return form.roleCodes.length > 0
})

const apiFieldErrors = ref<Record<string, string[]>>({})
const fieldErrors = computed<Record<string, string>>(() => {
  const serverErrors: Record<string, string> = {}
  for (const [field, messages] of Object.entries(apiFieldErrors.value)) {
    if (messages[0] !== undefined) serverErrors[field] = messages[0]
  }
  return { ...serverErrors, ...localFieldErrors.value }
})

function hydrate(source: Notice | null): void {
  current.value = source
  formError.value = ''
  localFieldErrors.value = {}
  apiFieldErrors.value = {}
  audienceCount.value = null
  audienceEmploymentCount.value = null
  audienceLinkedCount.value = null
  audiencePreviewError.value = ''
  if (source === null) {
    form.title = ''
    form.body = ''
    form.audience = 'ALL'
    form.orgUnitId = null
    form.roleCodes = []
    form.requiresAck = true
    form.publishAt = ''
  } else {
    form.title = source.title
    form.body = source.body.join('\n')
    form.audience = source.audience === 'ORG' || source.audience === 'ROLE' ? source.audience : 'ALL'
    form.orgUnitId = source.orgUnitIds[0] ?? null
    form.roleCodes = [...(source.roleCodes ?? [])]
    form.requiresAck = source.requiresAck
    form.publishAt = source.scheduledAt ?? ''
  }
  baseline.value = JSON.stringify({
    title: form.title,
    body: form.body,
    audience: form.audience,
    orgUnitId: form.orgUnitId,
    roleCodes: form.roleCodes,
    requiresAck: form.requiresAck,
    publishAt: form.publishAt,
  })
  if (source !== null) void refreshAudiencePreview()
}

watch(
  () => [props.open, props.notice?.id, props.notice?.revisionNo] as const,
  ([open]) => {
    if (open) hydrate(props.notice ?? null)
  },
  { immediate: true },
)

watch(
  () => [form.audience, form.orgUnitId, form.roleCodes.join(',')] as const,
  () => {
    audienceCount.value = null
    audienceEmploymentCount.value = null
    audienceLinkedCount.value = null
    audiencePreviewError.value = ''
  },
)

function validate(): boolean {
  localFieldErrors.value = {}
  formError.value = ''
  if (form.title.trim().length < 4) {
    localFieldErrors.value.title = '公告标题至少需要 4 个字。'
  }
  if (form.body.trim().length < 10) {
    localFieldErrors.value.body = '公告正文至少需要 10 个字。'
  }
  if (form.audience === 'ORG' && form.orgUnitId === null) {
    localFieldErrors.value.orgUnitId = '按组织发布时请选择组织单位。'
  }
  if (form.audience === 'ROLE' && form.roleCodes.length === 0) {
    localFieldErrors.value.roleCodes = '按角色发布时请选择至少一个角色。'
  }
  const publishAt = form.publishAt.trim()
  if (publishAt !== '' && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(publishAt) || !Number.isFinite(Date.parse(publishAt)))) {
    localFieldErrors.value.publishAt = '计划发布时间需为带时区的 ISO 8601 时间，例如 2026-12-20T09:30:00+08:00。'
  }
  return Object.keys(localFieldErrors.value).length === 0
}

function draftInput(): NoticeDraftInput {
  return {
    title: form.title.trim(),
    body: form.body.trim(),
    audience: form.audience,
    audienceLabel: audienceLabel.value,
    orgUnitIds: form.audience === 'ORG' && form.orgUnitId !== null ? [Number(form.orgUnitId)] : undefined,
    roleCodes: form.audience === 'ROLE' ? [...form.roleCodes] : undefined,
    requiresAck: form.requiresAck,
    publishAt: form.publishAt.trim() || null,
  }
}

function applySaved(saved: Notice): void {
  current.value = saved
  form.title = saved.title
  form.body = saved.body.join('\n')
  form.audience = saved.audience === 'ORG' || saved.audience === 'ROLE' ? saved.audience : 'ALL'
  form.orgUnitId = saved.orgUnitIds[0] ?? null
  form.roleCodes = [...(saved.roleCodes ?? [])]
  form.requiresAck = saved.requiresAck
  form.publishAt = saved.scheduledAt ?? ''
  baseline.value = JSON.stringify({
    title: form.title,
    body: form.body,
    audience: form.audience,
    orgUnitId: form.orgUnitId,
    roleCodes: form.roleCodes,
    requiresAck: form.requiresAck,
    publishAt: form.publishAt,
  })
  localFieldErrors.value = {}
  apiFieldErrors.value = {}
  emit('saved', saved)
}

function applyError(reason: unknown, fallback: string): void {
  const requestId = requestIdFromError(reason)
  let message = apiReasonCopy(reason) ?? `${fallback}：${errorCopy(reason)}`
  if (reason instanceof ApiError) {
    apiFieldErrors.value = reason.fieldErrors
    if (reason.code === 'CONFLICT' && reason.serverReason === 'NOTICE_NOT_EDITABLE') {
      message = '该公告版本不可直接编辑。已发布内容需先撤回，再创建下一版草稿。'
    }
  }
  formError.value = requestId ? `${message} 请求编号：${requestId}` : message
}

async function saveDraft(): Promise<void> {
  if (busy.value || !validate()) return
  saving.value = true
  formError.value = ''
  try {
    const saved = current.value === null
      ? await createDraft(draftInput())
      : await updateDraft(current.value.id, draftInput())
    applySaved(saved)
  } catch (reason) {
    applyError(reason, '公告草稿未保存')
  } finally {
    saving.value = false
  }
}

async function createRevision(): Promise<void> {
  if (current.value === null || busy.value) return
  revisioning.value = true
  formError.value = ''
  try {
    const next = await createNextRevision(current.value.id)
    applySaved(next)
  } catch (reason) {
    applyError(reason, '下一版草稿未创建')
  } finally {
    revisioning.value = false
  }
}

async function submitForApproval(): Promise<void> {
  if (busy.value || !validate()) return
  submitting.value = true
  formError.value = ''
  try {
    const saved = current.value === null
      ? await createDraft(draftInput())
      : await updateDraft(current.value.id, draftInput())
    current.value = saved
    const result = await submitNotice(saved.id)
    current.value = result.notice
    emit('submitted', result.notice)
  } catch (reason) {
    applyError(reason, '公告未提交审批')
  } finally {
    submitting.value = false
  }
}

async function publishApproved(): Promise<void> {
  if (current.value === null || busy.value) return
  publishing.value = true
  formError.value = ''
  try {
    const published = await publishApprovedNotice(current.value.id)
    current.value = published
    emit('published', published)
  } catch (reason) {
    applyError(reason, '公告未发布')
  } finally {
    publishing.value = false
  }
}

async function refreshAudiencePreview(): Promise<void> {
  if (!canPreview.value || previewingAudience.value) return
  previewingAudience.value = true
  audiencePreviewError.value = ''
  try {
    const preview = await previewNoticeAudience({
      audience: form.audience,
      audienceLabel: audienceLabel.value,
      orgUnitIds: form.audience === 'ORG' && form.orgUnitId !== null ? [Number(form.orgUnitId)] : undefined,
      roleCodes: form.audience === 'ROLE' ? [...form.roleCodes] : undefined,
    })
    audienceCount.value = preview.recipientCount
    audienceEmploymentCount.value = preview.employmentCount
    audienceLinkedCount.value = preview.linkedEmployeeCount
  } catch {
    audienceCount.value = null
    audienceEmploymentCount.value = null
    audienceLinkedCount.value = null
    audiencePreviewError.value = '无法读取实时受众数量，发布前仍由服务端校验。'
  } finally {
    previewingAudience.value = false
  }
}

function close(): void {
  emit('closed')
}
</script>

<template>
  <FormDrawer
    :model-value="props.open"
    :title="title"
    size="lg"
    :dirty="dirty"
    :confirm-loading="busy"
    :field-errors="fieldErrors"
    :submit-error="submitError"
    data-testid="notice-composer"
    @update:model-value="(open: boolean) => { if (!open) close() }"
    @close-request="() => undefined"
    @field-error-focus="() => undefined"
  >
    <el-alert
      v-if="isRetracted"
      type="warning"
      :closable="false"
      show-icon
      data-testid="notice-retracted-copy"
    >
      <template #title>
        已撤回版本不可直接编辑。创建下一版草稿会复制当前内容与受众，历史版本、通知和确认记录保持不变。
      </template>
    </el-alert>

    <el-alert
      v-if="isPublished"
      type="success"
      :closable="false"
      show-icon
      data-testid="notice-published-copy"
    >
      <template #title>已发布版本内容不可修改。如需再次编辑，请先撤回并创建下一版草稿。</template>
    </el-alert>

    <BusinessForm
      v-if="isEditableDraft || (!isRetracted && !isPublished)"
      :model="formModel"
      :columns="2"
      :disabled="busy"
      data-testid="notice-draft-form"
      @submit="saveDraft"
    >
      <BusinessField label="标题" prop="title" :error="fieldErrors.title" :span="2">
        <el-input v-model="form.title" data-testid="notice-title" maxlength="200" placeholder="例：十一月薪酬发放安排" />
      </BusinessField>

      <BusinessField label="正文" prop="body" :error="fieldErrors.body" :span="2">
        <el-input
          v-model="form.body"
          type="textarea"
          :rows="7"
          data-testid="notice-body"
          maxlength="20000"
          placeholder="填写员工实际看到的公告正文"
        />
      </BusinessField>

      <BusinessField label="公告范围" prop="audience" :error="fieldErrors.audience">
        <el-select v-model="form.audience" data-testid="notice-audience">
          <el-option label="全体员工" value="ALL" />
          <el-option label="指定组织" value="ORG" />
          <el-option label="指定角色" value="ROLE" />
        </el-select>
      </BusinessField>

      <BusinessField
        v-if="form.audience === 'ORG'"
        label="组织单位"
        prop="orgUnitId"
        :error="fieldErrors.orgUnitId"
      >
        <el-select v-model="form.orgUnitId" data-testid="notice-org-unit" placeholder="请选择组织">
          <el-option v-for="unit in props.orgUnits" :key="unit.id" :label="unit.name" :value="unit.id" />
        </el-select>
      </BusinessField>

      <BusinessField
        v-if="form.audience === 'ROLE'"
        label="角色目录"
        prop="roleCodes"
        :error="fieldErrors.roleCodes"
      >
        <el-select v-model="form.roleCodes" multiple data-testid="notice-role-select" placeholder="请选择角色">
          <el-option
            v-for="role in props.roles"
            :key="role.code"
            :value="role.code"
            :label="`${role.name}（${role.code}）`"
          />
        </el-select>
        <em v-if="props.rolesUnavailable" class="notice-composer__hint" data-testid="notice-roles-unavailable">
          当前账号没有角色目录读取能力，无法按角色发布；请改用组织或全员范围。
        </em>
        <em v-else-if="props.roles.length === 0" class="notice-composer__hint">角色目录为空，无法按角色发布。</em>
      </BusinessField>

      <BusinessField label="阅读确认" prop="requiresAck">
        <el-checkbox v-model="form.requiresAck" data-testid="notice-requires-ack">需要阅读确认</el-checkbox>
      </BusinessField>

      <BusinessField
        label="计划发布时间"
        prop="publishAt"
        :error="fieldErrors.publishAt"
        help="仅记录显式计划，不代表已发布；留空可取消草稿计划。请填写带时区的 ISO 8601 时间。"
        :span="2"
      >
        <el-input v-model="form.publishAt" data-testid="notice-publish-at" placeholder="2026-12-20T09:30:00+08:00" />
      </BusinessField>

      <BusinessField label="受众人数" prop="audiencePreview">
        <div class="notice-composer__preview">
          <el-button
            :disabled="!canPreview || previewingAudience"
            data-testid="notice-audience-preview"
            @click="refreshAudiencePreview"
          >
            {{ previewingAudience ? '正在解析…' : audienceCount === null ? '读取实时人数' : `${audienceCount} 个可登录接收人` }}
          </el-button>
          <span v-if="audienceEmploymentCount !== null" class="notice-composer__hint" data-testid="notice-audience-account-distinction">
            员工记录 {{ audienceEmploymentCount }} 名 · 已关联账号 {{ audienceLinkedCount ?? 0 }} 名。未关联账号的员工不会收到站内通知或产生阅读确认。
          </span>
          <span v-if="audiencePreviewError" class="notice-composer__hint" role="status" data-testid="notice-audience-preview-error">
            {{ audiencePreviewError }}
          </span>
        </div>
      </BusinessField>
    </BusinessForm>

    <div v-else class="notice-composer__readonly">
      <h3>{{ current?.title }}</h3>
      <p v-for="(line, index) in current?.body ?? []" :key="index">{{ line }}</p>
      <dl class="notice-composer__facts">
        <div><dt>逻辑公告</dt><dd>#{{ current?.logicalId ?? current?.id }}</dd></div>
        <div><dt>版本</dt><dd>{{ current?.revisionNo }}</dd></div>
        <div><dt>状态</dt><dd>{{ current?.status }}</dd></div>
        <div><dt>受众</dt><dd>{{ current?.audienceLabel || audienceLabel }}</dd></div>
        <div><dt>计划发布时间</dt><dd>{{ formatDateTimeInTimezone(current?.scheduledAt) }}</dd></div>
        <div><dt>实际发布时间</dt><dd>{{ formatDateTimeInTimezone(current?.publishedAt) }}</dd></div>
      </dl>
    </div>

    <template #footer>
      <el-button :disabled="busy" data-testid="notice-cancel" @click="close">取消</el-button>

      <ActionGate
        v-if="isEditableDraft || current === null"
        page-code="notices"
        :action-key="saveActionKey"
      >
        <el-button
          type="primary"
          :loading="saving"
          :disabled="busy"
          data-testid="notice-save-draft"
          @click="saveDraft"
        >
          保存草稿
        </el-button>
      </ActionGate>

      <ActionGate
        v-if="isEditableDraft"
        page-code="notices"
        action-key="engagement.notices.submit"
      >
        <el-button :loading="submitting" :disabled="busy" data-testid="notice-submit" @click="submitForApproval">
          提交审批
        </el-button>
      </ActionGate>

      <ActionGate
        v-if="isApproved"
        page-code="notices"
        action-key="engagement.notices.publish-approved"
      >
        <el-button type="primary" :loading="publishing" :disabled="busy" data-testid="notice-publish" @click="publishApproved">
          发布公告
        </el-button>
      </ActionGate>

      <ActionGate
        v-if="isRetracted"
        page-code="notices"
        action-key="engagement.notices.create-revision"
      >
        <el-button
          type="primary"
          :loading="revisioning"
          :disabled="busy"
          data-testid="notice-create-revision"
          @click="createRevision"
        >
          创建下一版草稿
        </el-button>
      </ActionGate>
    </template>
  </FormDrawer>
</template>

<style scoped>
.notice-composer__hint {
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
  font-style: normal;
  line-height: var(--v25-line-height-base);
}

.notice-composer__preview {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-2);
  align-items: flex-start;
}

.notice-composer__readonly {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-3);
}

.notice-composer__readonly h3 {
  margin: 0;
  color: var(--v25-text);
  font-size: var(--v25-font-size-base);
  font-weight: var(--v25-font-weight-heading);
}

.notice-composer__readonly p {
  margin: 0;
  color: var(--v25-text-secondary);
  line-height: var(--v25-line-height-base);
}

.notice-composer__facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
  gap: var(--v25-space-3);
  margin: 0;
}

.notice-composer__facts dt {
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}

.notice-composer__facts dd {
  margin: var(--v25-space-1) 0 0;
  color: var(--v25-text);
}
</style>
