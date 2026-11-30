<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import { computed, ref } from 'vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import {
  audienceText,
  previewNoticeAudience,
  publishNotice,
  type Notice,
  type NoticeAudience,
  type OrgUnitOption,
  type RoleOption,
} from './noticeApi'

const props = withDefaults(
  defineProps<{
    orgUnits?: OrgUnitOption[]
    roles?: RoleOption[]
    busy?: boolean
    /** Roles may be unavailable without iam.role.manage; show that honestly. */
    rolesUnavailable?: boolean
  }>(),
  { orgUnits: () => [], roles: () => [], busy: false, rolesUnavailable: false },
)

const emit = defineEmits<{
  created: [notice: Notice]
}>()

const title = ref('')
const body = ref('')
const audience = ref<NoticeAudience>('ALL')
const orgUnitValue = ref<number | null>(null)
const roleCodes = ref<string[]>([])
const requiresAck = ref(true)
const approvalRequired = ref(false)
const audienceCount = ref<number | null>(null)
const audienceEmploymentCount = ref<number | null>(null)
const audienceLinkedCount = ref<number | null>(null)
const audiencePreviewError = ref('')
const previewingAudience = ref(false)

const confirming = ref(false)
const submitting = ref(false)
const formError = ref('')
const successMessage = ref('')

const selectedOrg = computed(
  () => props.orgUnits.find((unit) => unit.id === orgUnitValue.value) ?? null,
)
const selectedRoles = computed(() =>
  props.roles.filter((role) => roleCodes.value.includes(role.code)),
)
const audienceLabel = computed(() => {
  if (audience.value === 'ORG') return selectedOrg.value?.name ?? '指定组织'
  if (audience.value === 'ROLE') {
    return selectedRoles.value.length > 0
      ? selectedRoles.value.map((role) => role.name).join('、')
      : '指定角色'
  }
  return '全体员工'
})
const confirmationText = computed(() => {
  const count = audienceCount.value === null ? '' : `当前解析 ${audienceCount.value} 个可登录接收人。`
  const employeeCount = audienceEmploymentCount.value === null
    ? ''
    : `受众包含 ${audienceEmploymentCount.value} 名员工记录，其中 ${audienceLinkedCount.value ?? 0} 名已关联账号；未关联账号的员工不会收到站内通知或阅读确认。`
  return `确认向${audienceLabel.value}发布「${title.value.trim()}」？${count}${employeeCount}发布后仅已关联账号的目标会立即看到公告。`
})
const canPreview = computed(() => {
  if (audience.value === 'ALL') return true
  if (audience.value === 'ORG') return orgUnitValue.value !== null
  return roleCodes.value.length > 0
})
const formModel = computed<Record<string, unknown>>(() => ({
  title: title.value,
  body: body.value,
  audience: audience.value,
  orgUnitValue: orgUnitValue.value,
  roleCodes: roleCodes.value,
  requiresAck: requiresAck.value,
  approvalRequired: approvalRequired.value,
}))

async function refreshAudiencePreview(): Promise<void> {
  audiencePreviewError.value = ''
  audienceCount.value = null
  audienceEmploymentCount.value = null
  audienceLinkedCount.value = null
  if (!canPreview.value) return
  previewingAudience.value = true
  try {
    const preview = await previewNoticeAudience({
      audience: audience.value,
      audienceLabel: audienceLabel.value,
      orgUnitIds: audience.value === 'ORG' && orgUnitValue.value !== null ? [orgUnitValue.value] : undefined,
      roleCodes: audience.value === 'ROLE' ? [...roleCodes.value] : undefined,
    })
    audienceCount.value = preview.recipientCount
    audienceEmploymentCount.value = preview.employmentCount
    audienceLinkedCount.value = preview.linkedEmployeeCount
  } catch {
    audiencePreviewError.value = '无法读取实时受众数量，发布前将再次由服务端校验。'
  } finally {
    previewingAudience.value = false
  }
}

function requestPublish(): void {
  formError.value = ''
  successMessage.value = ''
  if (title.value.trim().length < 4) {
    formError.value = '公告标题至少需要 4 个字。'
    return
  }
  if (body.value.trim().length < 10) {
    formError.value = '公告正文至少需要 10 个字。'
    return
  }
  if (audience.value === 'ORG' && orgUnitValue.value === null) {
    formError.value = '按组织发布时请选择至少一个组织单位。'
    return
  }
  if (audience.value === 'ROLE' && roleCodes.value.length === 0) {
    formError.value = '按角色发布时请选择至少一个角色。'
    return
  }
  if (audienceCount.value === null) void refreshAudiencePreview()
  confirming.value = true
}

function cancelConfirm(): void {
  confirming.value = false
}

async function confirmPublish(): Promise<void> {
  confirming.value = false
  submitting.value = true
  formError.value = ''
  try {
    const created = await publishNotice({
      title: title.value.trim(),
      body: body.value.trim(),
      audience: audience.value,
      audienceLabel: audienceLabel.value,
      orgUnitIds: audience.value === 'ORG' && orgUnitValue.value !== null ? [orgUnitValue.value] : undefined,
      roleCodes: audience.value === 'ROLE' ? [...roleCodes.value] : undefined,
      requiresAck: requiresAck.value,
      approvalRequired: approvalRequired.value,
    })
    successMessage.value = approvalRequired.value
      ? `公告已提交审批：${audienceText(created)}。`
      : `公告已发布：${audienceText(created)}可见。`
    title.value = ''
    body.value = ''
    audience.value = 'ALL'
    orgUnitValue.value = null
    roleCodes.value = []
    requiresAck.value = true
    approvalRequired.value = false
    audienceCount.value = null
    audienceEmploymentCount.value = null
    audienceLinkedCount.value = null
    emit('created', created)
  } catch {
    formError.value = '公告未发布，请稍后重试；如反复失败请联系管理员。'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section class="panel notice-composer" data-testid="notice-composer">
    <div class="panel__header">
      <div>
        <h2 class="panel__title">发布公告</h2>
        <p class="panel__subtitle">
          发布前确认受众。范围由服务端按组织或角色目录实时解析；人数只是预览，发布时以服务端快照为准。
        </p>
      </div>
    </div>

    <BusinessForm
      :model="formModel"
      :columns="1"
      class="panel__body notice-composer__form"
      @submit="requestPublish"
    >
      <BusinessField label="标题" prop="title">
        <el-input v-model="title" data-testid="notice-title" maxlength="200" placeholder="例：十一月薪酬发放安排" />
      </BusinessField>

      <BusinessField label="正文" prop="body">
        <el-input
          v-model="body"
          type="textarea"
          :rows="6"
          data-testid="notice-body"
          maxlength="20000"
          placeholder="填写员工实际看到的公告正文"
        />
      </BusinessField>

      <div class="composer-row">
        <BusinessField label="发布范围" prop="audience">
          <el-select v-model="audience" data-testid="notice-audience" @change="refreshAudiencePreview">
            <el-option label="全体员工" value="ALL" />
            <el-option label="指定组织" value="ORG" />
            <el-option label="指定角色" value="ROLE" />
          </el-select>
        </BusinessField>

        <BusinessField v-if="audience === 'ORG'" label="组织单位" prop="orgUnitValue">
          <el-select
            v-model="orgUnitValue"
            data-testid="notice-org-unit"
            placeholder="请选择组织"
            @change="refreshAudiencePreview"
          >
            <el-option v-for="unit in orgUnits" :key="unit.id" :label="unit.name" :value="unit.id" />
          </el-select>
        </BusinessField>

        <BusinessField v-if="audience === 'ROLE'" label="角色目录" prop="roleCodes">
          <el-select
            v-model="roleCodes"
            multiple
            data-testid="notice-role-select"
            placeholder="请选择角色"
            @change="refreshAudiencePreview"
          >
            <el-option
              v-for="role in roles"
              :key="role.code"
              :value="role.code"
              :label="`${role.name}（${role.code}）`"
            />
          </el-select>
          <em v-if="rolesUnavailable" class="composer-hint" data-testid="notice-roles-unavailable">
            当前账号没有角色目录读取能力，无法按角色发布；请改用组织或全员范围。
          </em>
          <em v-else-if="roles.length === 0" class="composer-hint">角色目录为空，无法按角色发布。</em>
        </BusinessField>

        <div class="composer-field">
          <span>受众人数</span>
          <el-button
            class="composer-preview"
            :disabled="!canPreview || previewingAudience"
            data-testid="notice-audience-preview"
            @click="refreshAudiencePreview"
          >
            {{ previewingAudience ? '正在解析…' : audienceCount === null ? '读取实时人数' : `${audienceCount} 个可登录接收人` }}
          </el-button>
        </div>

        <el-checkbox v-model="requiresAck" class="composer-field--check" data-testid="notice-requires-ack">
          需要阅读确认
        </el-checkbox>

        <el-checkbox
          v-model="approvalRequired"
          class="composer-field--check"
          data-testid="notice-approval-required"
        >
          提交审批后发布
        </el-checkbox>
      </div>

      <p
        v-if="audienceEmploymentCount !== null"
        class="composer-hint"
        data-testid="notice-audience-account-distinction"
      >
        员工记录 {{ audienceEmploymentCount }} 名 · 已关联账号 {{ audienceLinkedCount ?? 0 }} 名。
        未关联账号的员工不会收到站内通知或产生阅读确认。
      </p>

      <p v-if="audiencePreviewError" class="composer-hint" role="status" data-testid="notice-audience-preview-error">
        {{ audiencePreviewError }}
      </p>

      <p v-if="formError" class="composer-error" role="alert" data-testid="notice-form-error">{{ formError }}</p>
      <p v-if="successMessage" class="composer-success" role="status" data-testid="notice-success">{{ successMessage }}</p>

      <div class="composer-actions">
        <el-button type="primary" :loading="submitting || busy" data-testid="notice-publish" @click="requestPublish">
          发布公告
        </el-button>
      </div>
    </BusinessForm>

    <div v-if="confirming" class="composer-confirm" role="alertdialog" aria-modal="true" data-testid="notice-confirm">
      <h3 class="composer-confirm__title">确认发布公告</h3>
      <p class="composer-confirm__copy">{{ confirmationText }}</p>
      <p class="small muted">
        受众：{{ audienceLabel }} · 阅读确认：{{ requiresAck ? '需要' : '不需要' }}
        · 审批：{{ approvalRequired ? '提交审批' : '直接发布' }}
        <span v-if="audienceCount !== null"> · 实时解析 {{ audienceCount }} 个可登录接收人</span>
      </p>
      <div class="composer-confirm__actions">
        <el-button data-testid="notice-confirm-cancel" @click="cancelConfirm">返回修改</el-button>
        <el-button type="primary" data-testid="notice-confirm-publish" :loading="submitting" @click="confirmPublish">
          确认发布
        </el-button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.notice-composer__form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.composer-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 11.5px;
  color: var(--color-ink-secondary);
}

.composer-field :deep(.el-input),
.composer-field :deep(.el-select) {
  width: 100%;
}

.composer-field--check {
  min-height: 32px;
}

.composer-preview {
  width: 100%;
  color: var(--color-brand);
  text-align: left;
  border-style: dashed;
}

.composer-hint {
  margin: 0;
  font-size: 11.5px;
  font-style: normal;
  color: #8a5a00;
}

.composer-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.composer-error,
.composer-success {
  margin: 0;
  padding: 9px 11px;
  font-size: 12px;
  border-radius: var(--radius-sm);
}

.composer-error {
  color: #8a2c2c;
  background: #fff4f2;
  border: 1px solid #f0c7c0;
}

.composer-success {
  color: #1d5b43;
  background: #f1faf5;
  border: 1px solid #bfe3d0;
}

.composer-confirm {
  margin: 0 18px 18px;
  padding: 14px 16px;
  border: 1px solid #e7c98a;
  border-radius: var(--radius-md);
  background: #fffbf0;
}

.composer-confirm__title {
  margin: 0 0 6px;
  font-size: 14px;
}

.composer-confirm__copy {
  margin: 0 0 4px;
  font-size: 13px;
  line-height: 1.55;
}

.composer-confirm__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 10px;
}

@media (max-width: 760px) {
  .composer-row {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
