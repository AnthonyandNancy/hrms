import axios from 'axios'
import { ApiError } from '@/api/errors'

/**
 * Employee-directory list actions that moved out of standalone pages: the
 * as-of CSV export. Import history now reads the versioned Platform job table
 * through `@/modules/platform/api/importHistory`; the legacy
 * `employee_import_batches` reader is intentionally gone.
 */
export type EmployeeExportFilter = {
  as_of: string
  org_unit_id?: number
  q?: string
  status?: string
  include_archived: boolean
}

export type EmployeeCsvExport = {
  filename: string
  content: string
}

/**
 * The server returns CSV bytes; the browser never reconstructs a row from the
 * paginated JSON projection. Authentication/CSRF stay on the axios client.
 */
export async function exportEmployees(filter: EmployeeExportFilter): Promise<EmployeeCsvExport> {
  const base = import.meta.env.VITE_API_BASE_URL ?? '/v1'
  const params: Record<string, string | number> = { as_of: filter.as_of }
  if (filter.org_unit_id !== undefined) params.org_unit_id = filter.org_unit_id
  if (filter.q !== undefined && filter.q.trim() !== '') params.q = filter.q.trim()
  if (filter.status !== undefined && filter.status !== '') params.status = filter.status
  if (filter.include_archived) params.include_archived = 1

  try {
    // The browser receives the server-produced CSV unchanged; no row is rebuilt
    // from the paginated JSON projection and no P3 field is requested.
    const response = await axios.get<string>(`${base}/employees/export`, {
      params,
      responseType: 'text',
      transformResponse: [(data: unknown) => data],
      withCredentials: true,
      timeout: 30_000,
      headers: { Accept: 'text/csv', 'X-Requested-With': 'XMLHttpRequest' },
    })

    return {
      filename: `employees-${filter.as_of}.csv`,
      content: typeof response.data === 'string' ? response.data : '',
    }
  } catch (error) {
    const axiosError = error as {
      response?: { status?: number; data?: { code?: string; message?: string; request_id?: string; data?: Record<string, unknown> } }
    }
    if (!axiosError.response) {
      throw new ApiError('NETWORK_ERROR', '网络连接失败', { status: 0 })
    }
    const body = axiosError.response.data ?? {}
    throw new ApiError((body.code ?? 'INTERNAL') as ApiError['code'], body.message ?? '员工导出未完成', {
      status: axiosError.response.status ?? 0,
      requestId: body.request_id ?? null,
      details: body.data ?? {},
    })
  }
}

/** Trigger a browser download from CSV bytes returned by the API. */
export function saveEmployeeExport(file: EmployeeCsvExport): void {
  const blob = new Blob([file.content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = file.filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function nextEmployeeExportKey(): string {
  return `people-employee-export-${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`
}
