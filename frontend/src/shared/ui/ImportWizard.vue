<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ElAlert, ElButton, ElCheckbox, ElOption, ElProgress, ElSelect, ElTable, ElTableColumn, ElTag, ElUpload } from 'element-plus'
import type { UploadFile } from 'element-plus'
import { ApiError, errorCopy } from '@/api/errors'
import { requestIdFromError } from '@/utils/renderErrors'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import {
  commitImportJob,
  downloadImportTemplate,
  importErrorsUrl,
  listImportTypes,
  refreshImportJob,
  retryFailedImportRows,
  uploadImportFile,
  validateImportJob,
  type ImportJob,
  type ImportMode,
  type ImportPreviewRow,
  type ImportType,
} from '@/modules/platform/imports/api'

/**
 * One reusable import experience: template selection, upload, zero-write
 * preview, explicit confirm, per-row result, error download and failed-row
 * retry. All state comes from the server import job; nothing is simulated.
 */
const props = withDefaults(
  defineProps<{
    modelValue: boolean
    /** Restrict to one domain type when launched from a page action. */
    defaultType?: string | null
    /** Existing server job to recover; opening it is read-only until an explicit action. */
    jobId?: number | null
    title?: string
  }>(),
  {
    defaultType: null,
    jobId: null,
    title: '批量导入',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  completed: [job: ImportJob]
}>()

defineOptions({ name: 'ImportWizard' })

type Step = 'template' | 'upload' | 'preview' | 'result'
type LoadState = 'idle' | 'loading' | 'ready' | 'error' | 'forbidden'

const step = ref<Step>('template')
const types = ref<ImportType[]>([])
const typeState = ref<LoadState>('idle')
const typeError = ref<string | null>(null)
const selectedType = ref<string>('')
const mode = ref<ImportMode>('create')
const format = ref<'xlsx' | 'csv'>('xlsx')
const selectedFile = ref<File | null>(null)
const fileError = ref<string | null>(null)
const submitting = ref(false)
const submitError = ref<string | null>(null)
const requestId = ref<string | null>(null)
const job = ref<ImportJob | null>(null)
const recoveryLoading = ref(false)
const recoveryError = ref<string | null>(null)
const recoverySequence = ref(0)
let typesRequest: Promise<ImportType[]> | null = null
const clearConfirmed = ref(false)
const templateLoading = ref(false)
const dirty = computed(
  () => !submitting.value && step.value !== 'result' && (selectedFile.value !== null || job.value !== null),
)

const selectedDefinition = computed(() => types.value.find((entry) => entry.type === selectedType.value) ?? null)

const previewRows = computed<ImportPreviewRow[]>(() => job.value?.preview?.rows ?? [])
const needsClearConfirmation = computed(() => job.value?.preview?.requiresClearConfirmation === true)
const clearRowNumbers = computed(() => (job.value?.preview?.clearRows ?? []).join('、'))

const previewCounts = computed(() => ({
  new: job.value?.preview?.new ?? 0,
  skipped: job.value?.preview?.skipped ?? 0,
  error: job.value?.preview?.error ?? 0,
}))

const resultRows = computed(() => job.value?.rows ?? [])

type PreviewSide = 'old' | 'new'

type PreviewRecord = Record<string, unknown>

function previewRecord(value: unknown): PreviewRecord | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as PreviewRecord
}

function previewFieldValue(value: unknown, key: string): unknown {
  return previewRecord(value)?.[key]
}

function previewValueText(value: unknown, side: PreviewSide): string {
  if (value === 'unchanged' || value === 'clear' || value === 'set') return value
  if (value === null || value === undefined) return side === 'new' ? '未提供' : '无值'
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return side === 'new' ? 'set' : '已有值'
  }
  return '未知值'
}

function previewFieldText(row: ImportPreviewRow, key: string, side: PreviewSide): string {
  if (side === 'old' && (key === 'email' || key === 'mobile')) {
    const presence = previewFieldValue(row.old, key === 'email' ? 'has_email' : 'has_mobile')
    if (typeof presence === 'boolean') return presence ? '已有值' : '无值'
  }
  return previewValueText(previewFieldValue(side === 'old' ? row.old : row.new, key), side)
}

const canCommit = computed(
  () => job.value !== null
    && job.value.status === 'READY'
    && job.value.previewHash !== null
    && job.value.invalidRows === 0
    && (!needsClearConfirmation.value || clearConfirmed.value),
)

const canRetry = computed(
  () => job.value !== null
    && ['PARTIAL', 'FAILED'].includes(job.value.status)
    && job.value.rows.some((row) => row.resultStatus === 'FAILED' && row.retryable),
)

const confirmDisabled = computed(() => {
  if (step.value === 'preview') return !canCommit.value || submitting.value
  if (step.value === 'result' && canRetry.value) return submitting.value
  return false
})

const statusLabels: Readonly<Record<string, string>> = {
  UPLOADED: '已上传',
  VALIDATING: '校验中',
  INVALID: '校验未通过',
  READY: '可提交',
  RUNNING: '执行中',
  SUCCEEDED: '全部成功',
  PARTIAL: '部分成功',
  FAILED: '失败',
  CANCELLED: '已取消',
}

function statusLabel(status: string): string {
  return statusLabels[status] ?? '未知状态'
}

function statusTag(status: string): 'success' | 'warning' | 'danger' | 'info' | 'primary' {
  if (status === 'SUCCEEDED' || status === 'READY') return 'success'
  if (status === 'PARTIAL' || status === 'RUNNING' || status === 'UPLOADED') return 'warning'
  if (status === 'FAILED' || status === 'INVALID') return 'danger'
  return 'info'
}

function newIdempotencyKey(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`
}

/**
 * One user intent keeps one key across an uncertain network retry. A new
 * upload file / mode / type is a new intent and therefore gets a new key.
 * Job-scoped phases are reset when the job or preview identity changes.
 */
const pendingKeys = new Map<string, string>()

function keyFor(intent: string, prefix: string): string {
  const existing = pendingKeys.get(intent)
  if (existing !== undefined) return existing
  const key = newIdempotencyKey(prefix)
  pendingKeys.set(intent, key)
  return key
}

function finishKey(intent: string): void {
  pendingKeys.delete(intent)
}

function resetIntentKeys(): void {
  pendingKeys.clear()
}

function forbidden(reason: unknown): boolean {
  return reason instanceof ApiError && (reason.status === 403 || reason.code === 'FORBIDDEN')
}

function surfaceError(reason: unknown): void {
  submitError.value = errorCopy(reason)
  requestId.value = requestIdFromError(reason)
}

function validJobId(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

async function recoverJob(id: number): Promise<void> {
  const sequence = recoverySequence.value + 1
  recoverySequence.value = sequence
  recoveryLoading.value = true
  recoveryError.value = null
  submitError.value = null
  requestId.value = null
  job.value = null
  submitting.value = false
  templateLoading.value = false
  clearConfirmed.value = false
  step.value = 'template'
  if (types.value.length === 0) void loadTypes(sequence)
  try {
    const recovered = await refreshImportJob(id)
    if (sequence !== recoverySequence.value) return
    job.value = recovered
    selectedType.value = recovered.type
    mode.value = recovered.mode
    step.value = ['SUCCEEDED', 'PARTIAL', 'FAILED'].includes(recovered.status) ? 'result' : 'preview'
  } catch (reason) {
    if (sequence !== recoverySequence.value) return
    recoveryError.value = errorCopy(reason)
    requestId.value = requestIdFromError(reason)
  } finally {
    if (sequence === recoverySequence.value) recoveryLoading.value = false
  }
}

async function loadTypes(sequence: number = recoverySequence.value): Promise<void> {
  typeState.value = 'loading'
  typeError.value = null
  typesRequest ??= listImportTypes()
  const request = typesRequest
  try {
    const rows = await request
    if (sequence !== recoverySequence.value) return
    types.value = props.defaultType === null
      ? rows
      : rows.filter((entry) => entry.type === props.defaultType)
    if (!validJobId(props.jobId) && selectedType.value === '' && types.value.length > 0) {
      selectedType.value = types.value[0]?.type ?? ''
    }
    typeState.value = types.value.length === 0 ? 'idle' : 'ready'
  } catch (reason) {
    if (sequence !== recoverySequence.value) return
    types.value = []
    typeError.value = forbidden(reason) ? '无权使用导入功能。' : errorCopy(reason)
    typeState.value = forbidden(reason) ? 'forbidden' : 'error'
    if (recoveryError.value === null) requestId.value = requestIdFromError(reason)
  } finally {
    if (typesRequest === request) typesRequest = null
  }
}

async function downloadTemplate(): Promise<void> {
  if (selectedType.value === '' || templateLoading.value) return
  const sequence = recoverySequence.value
  templateLoading.value = true
  submitError.value = null
  try {
    await downloadImportTemplate(selectedType.value, format.value, mode.value)
  } catch (reason) {
    if (sequence === recoverySequence.value) surfaceError(reason)
  } finally {
    if (sequence === recoverySequence.value) templateLoading.value = false
  }
}

function onFileChange(file: UploadFile): void {
  selectedFile.value = file.raw ?? null
  fileError.value = null
  submitError.value = null
  resetIntentKeys()
}

function onFileRemove(): void {
  selectedFile.value = null
}

async function uploadAndValidate(): Promise<void> {
  if (selectedType.value === '' || selectedFile.value === null || submitting.value) return
  const sequence = recoverySequence.value
  const file = selectedFile.value
  const selectedTypeAtStart = selectedType.value
  const modeAtStart = mode.value
  submitting.value = true
  submitError.value = null
  requestId.value = null
  fileError.value = null

  try {
    const uploadIdentity = `${selectedTypeAtStart}|${modeAtStart}|${file.name}|${file.size}|${file.lastModified}`
    const uploaded = await uploadImportFile(selectedTypeAtStart, file, modeAtStart, keyFor('upload:' + uploadIdentity, 'import-upload'))
    finishKey('upload:' + uploadIdentity)
    if (sequence !== recoverySequence.value) return
    clearConfirmed.value = false
    job.value = uploaded
    step.value = 'preview'
    const validateIdentity = `${uploaded.id}`
    const validated = await validateImportJob(uploaded.id, keyFor('validate:' + validateIdentity, 'import-validate'))
    finishKey('validate:' + validateIdentity)
    if (sequence !== recoverySequence.value) return
    job.value = validated
    step.value = ['SUCCEEDED', 'PARTIAL', 'FAILED'].includes(validated.status) ? 'result' : 'preview'
  } catch (reason) {
    if (sequence !== recoverySequence.value) return
    if (reason instanceof ApiError && reason.code === 'VALIDATION_FAILED') {
      fileError.value = errorCopy(reason)
    } else {
      surfaceError(reason)
    }
    if (job.value === null) step.value = 'upload'
  } finally {
    if (sequence === recoverySequence.value) submitting.value = false
  }
}

async function commit(): Promise<void> {
  if (!canCommit.value || job.value === null || job.value.previewHash === null || submitting.value) return
  const sequence = recoverySequence.value
  const actionJobId = job.value.id
  const previewHash = job.value.previewHash
  submitting.value = true
  submitError.value = null
  try {
    const commitIdentity = `${actionJobId}|${previewHash}`
    const committed = await commitImportJob(actionJobId, previewHash, keyFor('commit:' + commitIdentity, 'import-commit'))
    finishKey('commit:' + commitIdentity)
    if (sequence !== recoverySequence.value || job.value?.id !== actionJobId) return
    job.value = committed
    step.value = 'result'
    emit('completed', committed)
  } catch (reason) {
    if (sequence !== recoverySequence.value || job.value?.id !== actionJobId) return
    surfaceError(reason)
    await recover(actionJobId, sequence)
  } finally {
    if (sequence === recoverySequence.value && job.value?.id === actionJobId) submitting.value = false
  }
}

async function retryFailed(): Promise<void> {
  if (job.value === null || job.value.previewHash === null || submitting.value) return
  const sequence = recoverySequence.value
  const actionJobId = job.value.id
  const previewHash = job.value.previewHash
  submitting.value = true
  submitError.value = null
  try {
    const retryIdentity = `${actionJobId}|${previewHash}`
    const retried = await retryFailedImportRows(actionJobId, previewHash, keyFor('retry:' + retryIdentity, 'import-retry'))
    finishKey('retry:' + retryIdentity)
    if (sequence !== recoverySequence.value || job.value?.id !== actionJobId) return
    job.value = retried
    step.value = 'result'
    emit('completed', retried)
  } catch (reason) {
    if (sequence !== recoverySequence.value || job.value?.id !== actionJobId) return
    surfaceError(reason)
  } finally {
    if (sequence === recoverySequence.value && job.value?.id === actionJobId) submitting.value = false
  }
}

async function recover(actionJobId: number, sequence: number): Promise<void> {
  if (job.value?.id !== actionJobId || sequence !== recoverySequence.value) return
  try {
    const refreshed = await refreshImportJob(actionJobId)
    if (sequence !== recoverySequence.value || job.value?.id !== actionJobId) return
    job.value = refreshed
    if (refreshed.status === 'SUCCEEDED' || refreshed.status === 'PARTIAL' || refreshed.status === 'FAILED') {
      step.value = 'result'
    } else {
      step.value = 'preview'
    }
  } catch {
    // Preserve the original, actionable submit error instead of replacing it
    // with a secondary refresh failure.
  }
}

function downloadErrors(): void {
  if (job.value === null) return
  window.open(importErrorsUrl(job.value.id), '_blank', 'noopener')
}

function startOver(): void {
  const sequence = recoverySequence.value + 1
  recoverySequence.value = sequence
  recoveryLoading.value = false
  submitting.value = false
  templateLoading.value = false
  resetIntentKeys()
  job.value = null
  clearConfirmed.value = false
  selectedFile.value = null
  mode.value = 'create'
  fileError.value = null
  submitError.value = null
  requestId.value = null
  step.value = 'template'
  if (types.value.length === 0) void loadTypes(sequence)
}

function close(): void {
  recoverySequence.value += 1
  recoveryLoading.value = false
  submitting.value = false
  templateLoading.value = false
  emit('update:modelValue', false)
}

watch(
  () => [props.modelValue, props.jobId] as const,
  ([open, id]) => {
    if (!open) {
      recoverySequence.value += 1
      recoveryLoading.value = false
      submitting.value = false
      templateLoading.value = false
      return
    }
    if (validJobId(id)) {
      void recoverJob(id)
      return
    }
    recoverySequence.value += 1
    recoveryLoading.value = false
    submitting.value = false
    templateLoading.value = false
    job.value = null
    clearConfirmed.value = false
    step.value = 'template'
    if (id !== null && id !== undefined) {
      recoveryError.value = '导入任务编号无效。'
      return
    }
    if (types.value.length === 0) void loadTypes()
    if (props.defaultType !== null) selectedType.value = props.defaultType
    step.value = 'template'
    recoveryError.value = null
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  recoverySequence.value += 1
  job.value = null
})
</script>

<template>
  <FormDrawer
    :model-value="modelValue"
    :title="title"
    size="lg"
    :dirty="dirty"
    :confirm-loading="submitting"
    :confirm-disabled="confirmDisabled"
    :submit-error="submitError"
    :confirm-text="step === 'preview' ? '确认提交导入' : step === 'result' && canRetry ? '重试失败行' : '关闭'"
    @update:model-value="close"
    @confirm="step === 'preview' ? commit() : step === 'result' && canRetry ? retryFailed() : close()"
  >
    <ol class="import-wizard__steps" aria-label="导入步骤">
      <li :class="{ active: step === 'template' }">1. 选择类型与模板</li>
      <li :class="{ active: step === 'upload' }">2. 上传文件</li>
      <li :class="{ active: step === 'preview' }">3. 预览校验</li>
      <li :class="{ active: step === 'result' }">4. 执行结果</li>
    </ol>

    <ElAlert v-if="step !== 'template' && typeError" type="error" :closable="false" show-icon :title="typeError" />

    <section v-if="step === 'template'" class="import-wizard__section">
      <div v-if="recoveryLoading" role="status">正在读取导入任务…</div>
      <ElAlert v-else-if="recoveryError" type="error" :closable="false" show-icon :title="recoveryError" />
      <div v-else-if="typeState === 'loading'" role="status">正在加载可用导入类型…</div>
      <el-alert v-else-if="typeState === 'forbidden'" type="error" :closable="false" show-icon title="无权使用导入功能。" />
      <el-alert v-else-if="typeState === 'error'" type="error" :closable="false" show-icon :title="typeError ?? '加载失败'" />
      <el-alert v-else-if="types.length === 0" type="info" :closable="false" show-icon title="当前没有可用的导入类型。" />

      <template v-else>
        <BusinessField label="导入类型" prop="importType">
          <ElSelect id="import-type" v-model="selectedType" class="import-wizard__control" placeholder="选择导入类型">
            <ElOption v-for="entry in types" :key="entry.type" :label="`${entry.label}（${entry.schemaVersion}）`" :value="entry.type" />
          </ElSelect>
        </BusinessField>

        <BusinessField label="导入模式" prop="importMode">
          <ElSelect id="import-mode" v-model="mode" class="import-wizard__control" data-testid="import-mode">
            <ElOption label="新增" value="create" />
            <ElOption label="更新" value="update" />
          </ElSelect>
        </BusinessField>
        <p v-if="mode === 'update'" class="import-wizard__hint">
          更新模式：空白单元格表示不修改；填写 __CLEAR__ 表示清空可空字段。
        </p>

        <BusinessField label="模板格式" prop="importFormat">
          <ElSelect id="import-format" v-model="format" class="import-wizard__control">
            <ElOption label="Excel (.xlsx)" value="xlsx" />
            <ElOption label="UTF-8 CSV" value="csv" />
          </ElSelect>
        </BusinessField>

        <ElButton :loading="templateLoading" data-testid="import-download-template" @click="downloadTemplate">
          下载导入模板
        </ElButton>

        <div v-if="selectedDefinition" class="import-wizard__columns">
          <h3>模板字段</h3>
          <ul>
            <li v-for="column in selectedDefinition.columns" :key="column.key">
              <strong>{{ column.header }}</strong>
              <span v-if="column.required" class="import-wizard__required">必填</span>
              <span>{{ column.description }}</span>
              <span v-if="column.dictionary?.length">{{ column.dictionary.join(' / ') }}</span>
            </li>
          </ul>
        </div>

        <ElButton type="primary" data-testid="import-next-upload" @click="step = 'upload'">下一步：上传文件</ElButton>
      </template>
    </section>

    <section v-else-if="step === 'upload'" class="import-wizard__section">
      <p>支持 .xlsx 或 UTF-8 CSV；最大 10 MB、10,000 行、100 列。文件中的宏、外部链接和公式会被拒绝。</p>
      <ElUpload
        drag
        :auto-upload="false"
        :limit="1"
        accept=".xlsx,.csv"
        :on-change="onFileChange"
        :on-remove="onFileRemove"
        data-testid="import-file-upload"
      >
        <div class="import-wizard__drop">将文件拖到此处，或点击选择文件</div>
      </ElUpload>
      <p v-if="selectedFile" class="import-wizard__file">已选择：{{ selectedFile.name }}</p>
      <p v-if="fileError" class="import-wizard__error" role="alert">{{ fileError }}</p>
      <p v-if="requestId" class="import-wizard__request">请求编号：{{ requestId }}</p>
      <ElProgress v-if="submitting" :percentage="60" :show-text="false" status="warning" />
      <div class="import-wizard__actions">
        <ElButton :disabled="submitting" @click="step = 'template'">上一步</ElButton>
        <ElButton
          type="primary"
          :loading="submitting"
          :disabled="selectedFile === null || submitting"
          data-testid="import-upload-validate"
          @click="uploadAndValidate"
        >
          上传并校验
        </ElButton>
      </div>
    </section>

    <section v-else-if="step === 'preview'" class="import-wizard__section">
      <template v-if="job">
        <div class="import-wizard__summary">
          <ElTag type="info">批次 #{{ job.id }}</ElTag>
          <ElTag type="info" data-testid="import-preview-mode">{{ job.mode === 'update' ? '更新' : '新增' }}</ElTag>
          <ElTag :type="statusTag(job.status)">{{ statusLabel(job.status) }}</ElTag>
          <span>总计 {{ job.totalRows }} 行</span>
          <span>可导入 {{ job.validRows }} 行</span>
          <span>错误 {{ job.invalidRows }} 行</span>
          <span>新增 {{ previewCounts.new }}</span>
          <span>跳过 {{ previewCounts.skipped }}</span>
        </div>

        <p class="import-wizard__note">
          预览没有写入任何业务数据。确认提交后系统会重新校验权限和引用，并逐行执行。
        </p>

        <ElAlert
          v-if="needsClearConfirmation"
          data-testid="import-clear-warning"
          type="warning"
          :closable="false"
          show-icon
          title="本次更新会清空部分字段"
          :description="`第 ${clearRowNumbers} 行包含显式清空，请确认后提交。`"
        />
        <ElCheckbox v-if="needsClearConfirmation" v-model="clearConfirmed" data-testid="import-clear-confirm">
          我确认这些字段将被清空
        </ElCheckbox>

        <div class="import-wizard__table">
          <ElTable :data="previewRows" max-height="360" stripe>
            <ElTableColumn prop="sourceRow" label="源行" width="80" />
            <ElTableColumn prop="status" label="状态" width="100" />
            <ElTableColumn prop="action" label="动作" width="100" />
            <ElTableColumn prop="message" label="错误/冲突" min-width="240" />
          </ElTable>
        </div>

        <div v-if="selectedDefinition && previewRows.length > 0" data-testid="import-preview-diffs" class="import-wizard__diffs">
          <div v-for="row in previewRows" :key="row.sourceRow" class="import-wizard__diff-row">
            <strong>第 {{ row.sourceRow }} 行字段意图</strong>
            <ul>
              <li v-for="column in selectedDefinition.columns" :key="column.key">
                <span class="import-wizard__diff-label">{{ column.header }}</span>
                <span>旧：{{ previewFieldText(row, column.key, 'old') }}</span>
                <span>新：{{ previewFieldText(row, column.key, 'new') }}</span>
              </li>
            </ul>
          </div>
        </div>

        <ElAlert v-if="job.invalidRows > 0" type="warning" :closable="false" show-icon>
          存在校验失败行，修正文件后重新上传；当前批次不能提交。
        </ElAlert>
        <p v-if="requestId" class="import-wizard__request">请求编号：{{ requestId }}</p>

        <div class="import-wizard__actions">
          <ElButton :disabled="submitting" @click="startOver">重新上传</ElButton>
          <ElButton
            type="primary"
            :loading="submitting"
            :disabled="!canCommit || submitting"
            data-testid="import-commit"
            @click="commit"
          >
            确认提交导入
          </ElButton>
        </div>
      </template>
      <div v-else role="status">正在校验导入文件…</div>
    </section>

    <section v-else class="import-wizard__section">
      <template v-if="job">
        <ElAlert
          :type="job.status === 'SUCCEEDED' ? 'success' : job.status === 'PARTIAL' ? 'warning' : 'error'"
          :closable="false"
          show-icon
          :title="`导入${statusLabel(job.status)}：成功 ${job.committedRows} 行，失败 ${job.failedRows} 行。`"
        />
        <div class="import-wizard__table">
          <ElTable :data="resultRows" max-height="360" stripe>
            <ElTableColumn prop="sourceRow" label="源行" width="80" />
            <ElTableColumn prop="resultStatus" label="结果" width="110" />
            <ElTableColumn prop="entityType" label="对象" width="170" />
            <ElTableColumn prop="entityId" label="对象 ID" width="110" />
            <ElTableColumn prop="errorMessage" label="错误信息" min-width="240" />
          </ElTable>
        </div>
        <div class="import-wizard__actions">
          <ElButton v-if="job.failedRows > 0" data-testid="import-download-errors" @click="downloadErrors">下载错误行</ElButton>
          <ElButton v-if="canRetry" type="warning" :loading="submitting" data-testid="import-retry" @click="retryFailed">仅重试失败行</ElButton>
          <ElButton @click="startOver">继续导入</ElButton>
        </div>
      </template>
      <div v-else role="status">正在读取导入结果…</div>
    </section>
  </FormDrawer>
</template>

<style scoped>
.import-wizard__steps {
  display: flex;
  flex-wrap: wrap;
  gap: var(--v25-space-2);
  margin: 0 0 var(--v25-space-4);
  padding: 0;
  list-style: none;
  color: var(--v25-text-muted);
}

.import-wizard__steps li {
  padding: var(--v25-space-1) var(--v25-space-2);
  border: 1px solid var(--v25-border);
  border-radius: 999px;
}

.import-wizard__steps li.active {
  color: var(--v25-text);
  background: var(--v25-primary-soft);
  border-color: var(--v25-primary);
}

.import-wizard__section {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-3);
}

.import-wizard__control {
  width: 100%;
}

.import-wizard__columns ul {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-2);
  margin: var(--v25-space-2) 0 0;
  padding: 0;
  list-style: none;
}

.import-wizard__columns li {
  display: flex;
  flex-wrap: wrap;
  gap: var(--v25-space-2);
  font-size: var(--v25-font-size-label);
}

.import-wizard__required {
  color: var(--v25-danger);
}

.import-wizard__drop {
  padding: var(--v25-space-6);
  color: var(--v25-text-muted);
}

.import-wizard__file {
  font-weight: 600;
}

.import-wizard__error {
  color: var(--v25-danger);
}

.import-wizard__request {
  font-size: var(--v25-font-size-small);
  color: var(--v25-text-muted);
}

.import-wizard__summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--v25-space-2);
  font-size: var(--v25-font-size-label);
}

.import-wizard__note {
  color: var(--v25-text-muted);
}

.import-wizard__table {
  overflow: hidden;
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.import-wizard__diffs {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-2);
}

.import-wizard__diff-row {
  padding: var(--v25-space-3);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.import-wizard__diff-row ul {
  display: grid;
  gap: var(--v25-space-1);
  margin: var(--v25-space-2) 0 0;
  padding: 0;
  list-style: none;
}

.import-wizard__diff-row li {
  display: flex;
  flex-wrap: wrap;
  gap: var(--v25-space-2);
  color: var(--v25-text-muted);
}

.import-wizard__diff-label {
  min-width: 5rem;
  color: var(--v25-text);
  font-weight: 600;
}

.import-wizard__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--v25-space-2);
}
</style>
