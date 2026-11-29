import axios from 'axios'
import { ApiError } from '@/api/errors'
import { resourceGet, resourcePost } from '@/api/resourceClient'

/**
 * Versioned import platform client. Upload uses multipart; every other call is
 * the shared JSON resource client. Preview hashes and idempotency keys are
 * always supplied by the wizard, never inferred from a row or browser clock.
 */
export type ImportColumn = {
  key: string
  header: string
  required: boolean
  type: string
  description: string
  dictionary?: string[]
}

export type ImportType = {
  type: string
  label: string
  schemaVersion: string
  capability: string
  columns: ImportColumn[]
}

export type ImportPreviewRow = {
  sourceRow: number
  externalKey: string | null
  status: string
  action: string | null
  errorCode: string | null
  field: string | null
  message: string | null
  old: unknown
  new: unknown
  conflicts: string[]
}

export type ImportPreview = {
  mode: ImportMode
  total: number
  new: number
  update: number
  skipped: number
  error: number
  requiresClearConfirmation: boolean
  clearRows: number[]
  rows: ImportPreviewRow[]
}

export type ImportJobRow = {
  sourceRow: number
  externalKey: string | null
  validationStatus: string
  action: string | null
  errorCode: string | null
  errorField: string | null
  errorMessage: string | null
  entityType: string | null
  entityId: number | null
  resultStatus: string | null
  retryable: boolean
}

export type ImportMode = 'create' | 'update'

export type ImportJob = {
  id: number
  type: string
  mode: ImportMode
  schemaVersion: string
  format: string
  status: string
  originalName: string
  totalRows: number
  validRows: number
  invalidRows: number
  committedRows: number
  failedRows: number
  previewHash: string | null
  preview: ImportPreview | null
  expiresAt: string | null
  validatedAt: string | null
  committedAt: string | null
  createdAt: string | null
  updatedAt: string | null
  rows: ImportJobRow[]
}

type RecordValue = Record<string, unknown>

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

function numberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function rowPreview(value: unknown): ImportPreviewRow | null {
  if (!isRecord(value)) return null
  const sourceRow = numberOrZero(value.source_row)

  return {
    sourceRow,
    externalKey: stringOrNull(value.external_key),
    status: stringOrNull(value.status) ?? 'INVALID',
    action: stringOrNull(value.action),
    errorCode: stringOrNull(value.error_code),
    field: stringOrNull(value.field),
    message: stringOrNull(value.message),
    old: value.old ?? null,
    new: value.new ?? null,
    conflicts: Array.isArray(value.conflicts) ? value.conflicts.filter((item): item is string => typeof item === 'string') : [],
  }
}

function normaliseJob(value: unknown): ImportJob | null {
  if (!isRecord(value)) return null
  const id = numberOrZero(value.id)
  if (id <= 0) return null
  const preview = isRecord(value.preview)
    ? {
        mode: (value.preview.mode === 'update' ? 'update' : 'create') as ImportMode,
        total: numberOrZero(value.preview.total),
        new: numberOrZero(value.preview.new),
        update: numberOrZero(value.preview.update),
        skipped: numberOrZero(value.preview.skipped),
        error: numberOrZero(value.preview.error),
        requiresClearConfirmation: value.preview.requires_clear_confirmation === true,
        clearRows: Array.isArray(value.preview.clear_rows)
          ? value.preview.clear_rows
              .filter((item): item is number => typeof item === 'number' && Number.isInteger(item) && item > 0)
              .sort((left, right) => left - right)
          : [],
        rows: Array.isArray(value.preview.rows)
          ? value.preview.rows.map(rowPreview).filter((row): row is ImportPreviewRow => row !== null)
          : [],
      }
    : null

  return {
    id,
    type: stringOrNull(value.type) ?? '',
    mode: (value.mode === 'update' ? 'update' : 'create') as ImportMode,
    schemaVersion: stringOrNull(value.schema_version) ?? '',
    format: stringOrNull(value.format) ?? '',
    status: stringOrNull(value.status) ?? 'UNKNOWN',
    originalName: stringOrNull(value.original_name) ?? `#${id}`,
    totalRows: numberOrZero(value.total_rows),
    validRows: numberOrZero(value.valid_rows),
    invalidRows: numberOrZero(value.invalid_rows),
    committedRows: numberOrZero(value.committed_rows),
    failedRows: numberOrZero(value.failed_rows),
    previewHash: stringOrNull(value.preview_hash),
    preview,
    expiresAt: stringOrNull(value.expires_at),
    validatedAt: stringOrNull(value.validated_at),
    committedAt: stringOrNull(value.committed_at),
    createdAt: stringOrNull(value.created_at),
    updatedAt: stringOrNull(value.updated_at),
    rows: Array.isArray(value.rows)
      ? value.rows.filter(isRecord).map((row) => ({
          sourceRow: numberOrZero(row.source_row),
          externalKey: stringOrNull(row.external_key),
          validationStatus: stringOrNull(row.validation_status) ?? 'PENDING',
          action: stringOrNull(row.action),
          errorCode: stringOrNull(row.error_code),
          errorField: stringOrNull(row.error_field),
          errorMessage: stringOrNull(row.error_message),
          entityType: stringOrNull(row.entity_type),
          entityId: typeof row.entity_id === 'number' ? row.entity_id : null,
          resultStatus: stringOrNull(row.result_status),
          retryable: row.retryable === true,
        }))
      : [],
  }
}

function normaliseColumn(value: unknown): ImportColumn | null {
  if (!isRecord(value)) return null
  const key = stringOrNull(value.key)
  const header = stringOrNull(value.header)
  if (key === null || header === null) return null

  return {
    key,
    header,
    required: value.required === true,
    type: stringOrNull(value.type) ?? 'string',
    description: stringOrNull(value.description) ?? '',
    dictionary: Array.isArray(value.dictionary)
      ? value.dictionary.filter((item): item is string => typeof item === 'string')
      : undefined,
  }
}

export async function listImportTypes(): Promise<ImportType[]> {
  const raw = await resourceGet<unknown>('/v1/imports/types')
  if (!isRecord(raw) || !Array.isArray(raw.items)) return []

  return raw.items.filter(isRecord).flatMap((row): ImportType[] => {
    const type = stringOrNull(row.type)
    const label = stringOrNull(row.label)
    const schemaVersion = stringOrNull(row.schema_version)
    const capability = stringOrNull(row.capability)
    if (type === null || label === null || schemaVersion === null || capability === null) return []

    return [{
      type,
      label,
      schemaVersion,
      capability,
      columns: Array.isArray(row.columns)
        ? row.columns.map(normaliseColumn).filter((column): column is ImportColumn => column !== null)
        : [],
    }]
  })
}

function apiBase(): string {
  return import.meta.env.VITE_API_BASE_URL ?? '/v1'
}

function translateUploadError(error: unknown): never {
  if (error instanceof ApiError) throw error
  const axiosError = error as { response?: { status?: number; data?: unknown } }
  const status = axiosError.response?.status ?? 0
  const body = isRecord(axiosError.response?.data) ? axiosError.response.data : {}
  const data = isRecord(body.data) ? body.data : {}

  throw new ApiError(
    (stringOrNull(body.code) as ApiError['code'] | null) ?? (status === 403 ? 'FORBIDDEN' : status === 422 ? 'VALIDATION_FAILED' : 'INTERNAL'),
    stringOrNull(body.message) ?? '导入文件上传失败',
    {
      status,
      requestId: stringOrNull(body.request_id),
      fieldErrors: isRecord(data.fields) ? (data.fields as Record<string, string[]>) : {},
      details: data,
    },
  )
}

async function csrfToken(): Promise<string> {
  const response = await axios.get<{ data: { csrf_token: string } }>(
    `${apiBase().replace(/\/$/, '')}/auth/csrf`,
    { withCredentials: true, headers: { Accept: 'application/json' } },
  )
  return response.data.data.csrf_token
}

export async function uploadImportFile(
  type: string,
  file: File,
  mode: ImportMode,
  idempotencyKey: string,
): Promise<ImportJob> {
  const body = new FormData()
  body.append('type', type)
  body.append('mode', mode)
  body.append('file', file, file.name)

  try {
    const token = await csrfToken()
    const response = await axios.post<{ data: unknown }>(`${apiBase().replace(/\/$/, '')}/imports/jobs`, body, {
      withCredentials: true,
      timeout: 60_000,
      headers: {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-CSRF-Token': token,
        'Idempotency-Key': idempotencyKey,
      },
    })
    const job = normaliseJob(response.data.data)
    if (job === null) throw new ApiError('INTERNAL', '导入任务响应无效', { status: 500 })
    return job
  } catch (error) {
    translateUploadError(error)
  }
}

export async function validateImportJob(id: number, idempotencyKey: string): Promise<ImportJob> {
  const raw = await resourcePost<unknown>(`/v1/imports/jobs/${id}/validate`, {}, { idempotencyKey })
  const job = normaliseJob(raw)
  if (job === null) throw new ApiError('INTERNAL', '导入预览响应无效', { status: 500 })
  return job
}

export async function commitImportJob(id: number, previewHash: string, idempotencyKey: string): Promise<ImportJob> {
  const raw = await resourcePost<unknown>(`/v1/imports/jobs/${id}/commit`, { preview_hash: previewHash }, { idempotencyKey })
  const job = normaliseJob(raw)
  if (job === null) throw new ApiError('INTERNAL', '导入提交响应无效', { status: 500 })
  return job
}

export async function retryFailedImportRows(id: number, previewHash: string, idempotencyKey: string): Promise<ImportJob> {
  const raw = await resourcePost<unknown>(`/v1/imports/jobs/${id}/retry-failed`, { preview_hash: previewHash }, { idempotencyKey })
  const job = normaliseJob(raw)
  if (job === null) throw new ApiError('INTERNAL', '导入重试响应无效', { status: 500 })
  return job
}

export async function refreshImportJob(id: number): Promise<ImportJob> {
  const raw = await resourceGet<unknown>(`/v1/imports/jobs/${id}`)
  const job = normaliseJob(raw)
  if (job === null) throw new ApiError('INTERNAL', '导入任务响应无效', { status: 500 })
  return job
}

export function importTemplateUrl(type: string, format: 'xlsx' | 'csv', mode: ImportMode): string {
  return `${apiBase().replace(/\/$/, '')}/imports/types/${encodeURIComponent(type)}/template?mode=${mode}&format=${format}`
}

export function importErrorsUrl(id: number): string {
  return `${apiBase().replace(/\/$/, '')}/imports/jobs/${id}/errors.csv`
}

export async function downloadImportTemplate(type: string, format: 'xlsx' | 'csv', mode: ImportMode): Promise<void> {
  const response = await axios.get<Blob>(importTemplateUrl(type, format, mode), {
    responseType: 'blob',
    withCredentials: true,
    timeout: 30_000,
    headers: { Accept: format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv' },
  })
  const url = URL.createObjectURL(response.data)
  const link = document.createElement('a')
  link.href = url
  link.download = `${type}-template.${format}`
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
