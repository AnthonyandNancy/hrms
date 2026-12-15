<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import ActionGate from '@/components/ActionGate.vue'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import {
  EXPORT_PURPOSE_OPTIONS,
  createExport,
  downloadExportUrl,
  exportDenialCopy,
  exportStatusText,
  fieldLabel,
  listExportHistory,
  type ExportJob,
  type ExportPurpose,
  type ReportDefinition,
} from '../api'

const props = withDefaults(
  defineProps<{
    definition: ReportDefinition
    asOf: string
    filters?: Record<string, string>
  }>(),
  { filters: () => ({}) },
)

const emit = defineEmits<{
  created: [job: ExportJob]
}>()

const session = useSessionStore()
const canReadHistory = computed(() => session.status === 'authenticated' && session.can('reporting.export.read'))
let contextVersion = 0
let authorityVersion = 0
let historySequence = 0
let historyInFlight: number | null = null

const purpose = ref<ExportPurpose | ''>('BUSINESS_OPERATION')
const selectedFields = ref<string[]>([])
const submitting = ref(false)
const errorMessage = ref('')
const successMessage = ref('')
const job = ref<ExportJob | null>(null)
let pollTimer: ReturnType<typeof setInterval> | null = null

const exportableFields = computed(() => props.definition.fields.filter((field) => field.exportable))
const downloadHref = computed(() => {
  if (job.value === null || job.value.status !== 'COMPLETED') return ''
  if (job.value.downloadUrl !== null && job.value.downloadUrl !== '') return job.value.downloadUrl
  if (job.value.downloadToken === null || job.value.downloadToken === '') return ''
  return `/v1/reporting/exports/${job.value.id}/download?token=${encodeURIComponent(job.value.downloadToken)}`
})
const jobStatus = computed(() => (job.value === null ? '' : exportStatusText(job.value.status)))
const downloading = ref(false)

async function downloadJob(): Promise<void> {
  const currentJob = job.value
  const url = downloadHref.value
  if (currentJob === null || downloading.value || submitting.value || url === '') return
  const version = contextVersion
  const downloadAuthority = authorityVersion
  downloading.value = true
  errorMessage.value = ''
  // An older poll must not overwrite the post-download count read.
  historySequence += 1
  historyInFlight = null
  let refreshCount = false
  try {
    const blob = await downloadExportUrl(url)
    // A report switch must not discard already-claimed bytes for this owner.
    // Changed authority must still prevent delivery of the previous owner's file.
    if (downloadAuthority !== authorityVersion || session.status !== 'authenticated') return
    const href = URL.createObjectURL(blob)
    try {
      const link = document.createElement('a')
      link.href = href
      link.download = currentJob.fileName || `export-${currentJob.id}.csv`
      document.body.appendChild(link)
      try {
        link.click()
      } finally {
        link.remove()
      }
    } finally {
      URL.revokeObjectURL(href)
    }
    refreshCount = true
  } catch (reason) {
    if (version !== contextVersion) return
    errorMessage.value = exportDenialCopy(reason, 'download')
    refreshCount = reason instanceof ApiError && reason.serverReason === 'EXPORT_DOWNLOAD_LIMIT_REACHED'
  } finally {
    if (version === contextVersion) {
      if (refreshCount) await refreshHistory(version, currentJob.id)
      if (version === contextVersion) downloading.value = false
    }
  }
}

function resetFields(): void {
  selectedFields.value = exportableFields.value.map((field) => field.key)
}

watch(
  [() => session.principal?.userId, () => session.status, () => session.authVersion,
    canReadHistory, () => session.can('reporting.export')],
  () => { authorityVersion += 1 },
  { flush: 'sync' },
)

watch(
  [() => props.definition.code, () => session.principal?.userId, () => session.status,
    () => session.authVersion, canReadHistory, () => session.can('reporting.export')],
  () => {
    contextVersion += 1
    historySequence += 1
    historyInFlight = null
    stopPolling()
    job.value = null
    errorMessage.value = ''
    successMessage.value = ''
    submitting.value = false
    downloading.value = false
    resetFields()
    void refreshHistory(contextVersion)
  },
  { immediate: true, flush: 'sync' },
)

function stopPolling(): void {
  if (pollTimer !== null) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

async function submit(): Promise<void> {
  if (submitting.value || downloading.value || session.status !== 'authenticated' || !session.can('reporting.export')) return
  errorMessage.value = ''
  successMessage.value = ''
  if (selectedFields.value.length === 0) {
    errorMessage.value = '请至少选择一个可导出字段。'
    return
  }
  if (purpose.value === '') {
    errorMessage.value = '请选择导出目的。'
    return
  }

  const version = ++contextVersion
  downloading.value = false
  submitting.value = true
  historySequence += 1
  historyInFlight = null
  stopPolling()
  try {
    const created = await createExport({
      reportCode: props.definition.code,
      purpose: purpose.value,
      fields: [...selectedFields.value],
      asOf: props.asOf,
      filters: { ...props.filters },
    })
    if (version !== contextVersion) return
    job.value = created
    successMessage.value = '导出任务已创建；文件带水印并记录审计日志。'
    emit('created', created)
    // The API dispatches exports asynchronously in production. The status field
    // is authoritative, so poll only while the job is not terminal.
    if (created.status === 'QUEUED' || created.status === 'RUNNING') {
      startPolling()
    }
  } catch (reason) {
    if (version === contextVersion) errorMessage.value = exportDenialCopy(reason)
  } finally {
    if (version === contextVersion) submitting.value = false
  }
}

async function refreshHistory(version: number, jobId?: string): Promise<void> {
  if (!canReadHistory.value || version !== contextVersion) return
  const sequence = ++historySequence
  historyInFlight = sequence
  const reportCode = props.definition.code
  try {
    const history = await listExportHistory()
    if (version !== contextVersion || sequence !== historySequence) return
    const updated = history.items.find((item) => item.reportCode === reportCode
      && (jobId === undefined || item.id === jobId))
    if (updated !== undefined) {
      job.value = updated
      if (updated.status === 'QUEUED' || updated.status === 'RUNNING') startPolling()
      else stopPolling()
    }
  } catch {
    // An optional history read must not turn a completed create/download into
    // a false command failure. Keep the last server-supplied job untouched.
    if (version === contextVersion && sequence === historySequence) stopPolling()
  } finally {
    if (historyInFlight === sequence) historyInFlight = null
  }
}

function startPolling(): void {
  stopPolling()
  if (!canReadHistory.value) return
  pollTimer = setInterval(() => {
    if (historyInFlight !== null || job.value === null || downloading.value) return
    void refreshHistory(contextVersion, job.value.id)
  }, 2500)
}

onBeforeUnmount(() => {
  authorityVersion += 1
  contextVersion += 1
  historySequence += 1
  stopPolling()
})

</script>

<template>
  <section class="panel export-panel" data-testid="export-panel">
    <div class="panel__header">
      <div>
        <h2 class="panel__title">导出报表</h2>
        <p class="panel__subtitle">
          导出独立于报表读取能力；字段必须来自服务端白名单，文件带水印、短效且记录审计轨迹。
        </p>
      </div>
      <span class="plain-chip">截至 {{ asOf }}</span>
    </div>

    <div class="panel__body export-panel__body">
      <BusinessForm :model="({ purpose } as unknown as Record<string, unknown>)" :columns="1">
        <BusinessField label="导出目的" prop="purpose">
          <el-select v-model="purpose" data-testid="export-purpose" aria-label="导出目的" style="width: 240px">
            <el-option v-for="option in EXPORT_PURPOSE_OPTIONS" :key="option.value" :value="option.value" :label="option.label" />
          </el-select>
        </BusinessField>
      </BusinessForm>

      <fieldset class="export-fields">
        <legend>可导出字段</legend>
        <el-checkbox-group v-model="selectedFields" class="export-field__group">
          <el-checkbox
            v-for="field in exportableFields"
            :key="field.key"
            :value="field.key"
            :label="fieldLabel(field.key, field.label)"
            :data-testid="`export-field-${field.key}`"
            class="export-field__check"
          />
        </el-checkbox-group>
        <p v-if="exportableFields.length === 0" class="small muted">该报表当前没有可导出字段。</p>
      </fieldset>

      <p v-if="errorMessage" class="export-denial" role="alert" data-testid="export-denial">{{ errorMessage }}</p>
      <p v-if="successMessage" class="export-success" role="status" data-testid="export-success">{{ successMessage }}</p>

      <div class="export-actions">
        <ActionGate page-code="reports" action-key="reportingExportsStore" ui-operation="export">
          <el-button
            type="primary"
            :loading="submitting"
            :disabled="submitting || downloading || exportableFields.length === 0"
            data-testid="export-submit"
            @click="submit"
          >
            创建导出任务
          </el-button>
        </ActionGate>
      </div>

      <div v-if="job" class="export-job" data-testid="export-job">
        <p class="export-job__line">
          <strong>{{ job.fileName || '导出文件' }}</strong>
          <span class="plain-chip">{{ jobStatus }}</span>
        </p>
        <p class="small muted">
          行数 {{ job.rowCount }} · 下载 {{ job.downloadCount }} / {{ job.maxDownloads }} · 字段
          {{ job.fields.length > 0 ? job.fields.map((key) => fieldLabel(key)).join('、') : '未返回' }}
        </p>
        <p v-if="job.watermark" class="small muted">水印：{{ job.watermark }}</p>
        <p v-if="job.status === 'FAILED'" class="export-denial">导出生成失败，请稍后重新创建任务。</p>
        <el-button
          v-if="downloadHref"
          type="primary"
          class="export-download"
          data-testid="export-download"
          :loading="downloading"
          @click="downloadJob"
        >
          下载 CSV（短效签名）
        </el-button>
        <span v-else-if="job.status === 'QUEUED' || job.status === 'RUNNING'" class="small muted">
          文件生成中，完成后显示下载链接。
        </span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.export-panel__body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.export-field,
.export-fields {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.export-field span,
.export-fields legend {
  color: var(--color-ink-secondary);
  font-size: 11.5px;
  font-weight: 600;
}

.export-fields {
  margin: 0;
  padding: 12px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
}

.export-field__check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}

.export-field select,
.export-field input {
  padding: 7px 9px;
  font: inherit;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
}

.export-denial {
  margin: 0;
  padding: 9px 11px;
  color: #8a2c2c;
  font-size: 12px;
  background: #fff4f2;
  border: 1px solid #f0c7c0;
  border-radius: var(--radius-sm);
}

.export-success {
  margin: 0;
  padding: 9px 11px;
  color: #1d5b43;
  font-size: 12px;
  background: #f1faf5;
  border: 1px solid #bfe3d0;
  border-radius: var(--radius-sm);
}

.export-job {
  padding: 11px 12px;
  background: var(--color-canvas);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
}

.export-job__line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 0 0 4px;
  font-size: 12.5px;
}

.export-download {
  font-size: 12px;
  font-weight: 600;
}
</style>
