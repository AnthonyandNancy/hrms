import { resourceGet } from '@/api/resourceClient'
import { ApiError } from '@/api/errors'
import type { PageResult } from './index'

/**
 * Platform import history. This is intentionally a read-only projection of
 * real import_jobs rows; it never fabricates a batch or reuses the legacy
 * employee_import_batches table.
 */
export const IMPORT_STATUS_LABELS: Readonly<Record<string, string>> = {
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

export function importStatusLabel(status: string): string {
  return IMPORT_STATUS_LABELS[status] ?? '未知状态'
}

export type ImportHistoryRow = {
  id: number
  type: string
  schemaVersion: string
  format: string
  status: string
  originalName: string
  totalRows: number
  validRows: number
  invalidRows: number
  committedRows: number
  failedRows: number
  validatedAt: string | null
  committedAt: string | null
  createdAt: string | null
}

type Raw = Record<string, unknown>

function isRecord(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function integer(value: unknown, field: string): number {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return Number(value)
  throw new ApiError('INTERNAL', `导入历史字段无效：${field}。`, { status: 502 })
}

function nullableText(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

function text(value: unknown, field: string): string {
  const parsed = nullableText(value)
  if (parsed === null) throw new ApiError('INTERNAL', `导入历史字段无效：${field}。`, { status: 502 })
  return parsed
}

function rowOf(value: unknown): ImportHistoryRow {
  if (!isRecord(value)) throw new ApiError('INTERNAL', '导入历史行格式无效。', { status: 502 })

  return {
    id: integer(value.id, 'id'),
    type: text(value.type, 'type'),
    schemaVersion: text(value.schema_version, 'schema_version'),
    format: text(value.format, 'format'),
    status: text(value.status, 'status'),
    originalName: text(value.original_name, 'original_name'),
    totalRows: integer(value.total_rows, 'total_rows'),
    validRows: integer(value.valid_rows, 'valid_rows'),
    invalidRows: integer(value.invalid_rows, 'invalid_rows'),
    committedRows: integer(value.committed_rows, 'committed_rows'),
    failedRows: integer(value.failed_rows, 'failed_rows'),
    validatedAt: nullableText(value.validated_at),
    committedAt: nullableText(value.committed_at),
    createdAt: nullableText(value.created_at),
  }
}

export async function listImportHistory(page = 1, pageSize = 20, type?: string): Promise<PageResult<ImportHistoryRow>> {
  const params: Record<string, unknown> = { page, page_size: pageSize }
  if (type !== undefined && type !== '') params.type = type
  const payload = await resourceGet<unknown>('/v1/imports/jobs', params)
  if (!isRecord(payload)) throw new ApiError('INTERNAL', '导入历史响应无效。', { status: 502 })

  const items = Array.isArray(payload.items) ? payload.items.map(rowOf) : []
  return {
    items,
    page: typeof payload.page === 'number' ? payload.page : page,
    pageSize: typeof payload.page_size === 'number' ? payload.page_size : pageSize,
    total: typeof payload.total === 'number' ? payload.total : items.length,
  }
}
