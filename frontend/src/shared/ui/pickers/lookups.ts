import { ApiError } from '@/api/errors'
import { resourceGet } from '@/api/resourceClient'

export type EmployeePickerRow = {
  employmentId: number
  employeeNo: string
  displayName: string
  departmentName: string | null
  positionName: string | null
  status: string
  hireDate: string | null
}

export type EmployeePickerPage = {
  items: EmployeePickerRow[]
  page: number
  pageSize: number
  total: number
}

export type DepartmentPickerRow = {
  id: number
  parentId: number | null
  code: string
  name: string
  fullPath: string
  status: string
}

export type PositionPickerRow = {
  id: number
  orgUnitId: number | null
  code: string
  title: string
  grade: string | null
  status: string
}

export type PositionPickerPage = {
  items: PositionPickerRow[]
  page: number
  pageSize: number
  total: number
}

export type ContractPickerRow = {
  id: number
  employmentId: number
  contractNo: string
  type: string
  version: number
  status: string
  effectiveFrom: string
  effectiveTo: string | null
}

export type SalarySchemePickerRow = {
  id: number
  code: string
  name: string
  version: number
  status: string
  effectiveFrom: string
  effectiveTo: string | null
}

export type CasePickerRow = {
  id: number
  caseNo: string
  title: string
  type: string
  applicationStatus: string
  effectStatus: string | null
  isAwaitingMe: boolean
}

export type CasePickerPage = {
  items: CasePickerRow[]
  page: number
  pageSize: number
  total: number
}

export type CaseLookupQuery = {
  page?: number
  pageSize?: number
  view?: 'my_approvals' | 'my_decided' | 'my_requests'
}

export type PayrollRunPickerRow = {
  id: number
  period: string
  runType: string
  status: string
  payDate: string
  employeeCount: number
}

export type PayrollRunPickerPage = {
  items: PayrollRunPickerRow[]
  page: number
  pageSize: number
  total: number
}

export type PayrollRunLookupQuery = {
  page?: number
  pageSize?: number
  period?: string
  status?: string
}

export type LookupPurpose = 'filter' | 'write' | 'historical'

export type EmployeeLookupQuery = {
  asOf: string
  purpose?: LookupPurpose
  q?: string
  orgUnitId?: number | null
  status?: string | null
  page: number
  pageSize: 20 | 50
}

type RecordValue = Record<string, unknown>

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

function integer(value: unknown): number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value)
  return null
}

function itemsOf(value: unknown): RecordValue[] {
  if (Array.isArray(value)) return value.filter(isRecord)
  if (isRecord(value) && Array.isArray(value.items)) return value.items.filter(isRecord)
  return []
}

function pageOf(value: unknown, fallback: number): number {
  return isRecord(value) && typeof value.page === 'number' && value.page > 0 ? value.page : fallback
}

function totalOf(value: unknown, fallback: number): number {
  return isRecord(value) && typeof value.total === 'number' && value.total >= 0 ? value.total : fallback
}

function employeePickerRow(row: RecordValue): EmployeePickerRow | null {
  const employmentId = integer(row.employment_id)
  if (employmentId === null) return null
  const assignment = isRecord(row.current_assignment) ? row.current_assignment : {}
  return {
    employmentId,
    employeeNo: text(row.employee_no) ?? `员工 #${employmentId}`,
    displayName: text(row.person_name) ?? '未命名员工',
    departmentName: text(row.org_unit_name) ?? text(assignment.org_unit_name),
    positionName: text(row.position_title) ?? text(assignment.position_title),
    status: text(row.status) ?? 'UNKNOWN',
    hireDate: text(row.hire_date),
  }
}

/** Resolve a selected employment through the existing capability-scoped detail read. */
export async function getEmployeePickerRow(employmentId: number, asOf: string): Promise<EmployeePickerRow | null> {
  const raw = await resourceGet<unknown>(`/v1/employees/${employmentId}`, { as_of: asOf })
  const row = isRecord(raw) ? employeePickerRow(raw) : null
  return row?.employmentId === employmentId ? row : null
}

/**
 * Purpose-scoped employee lookup for pickers. The server enforces
 * people.employee.read plus its row scope; this function only maps the
 * minimal directory projection and throws any authorization/network error.
 */
export async function listEmployeePickerRows(query: EmployeeLookupQuery): Promise<EmployeePickerPage> {
  const raw = await resourceGet<unknown>('/v1/employees', {
    as_of: query.asOf,
    q: query.q?.trim() === '' ? undefined : query.q?.trim(),
    org_unit_id: query.orgUnitId ?? undefined,
    status: query.status ?? undefined,
    page: query.page,
    page_size: query.pageSize,
    include_archived: query.purpose === 'historical' || query.purpose === 'filter' ? 1 : 0,
  })

  const items = itemsOf(raw)
    .map(employeePickerRow)
    .filter((row): row is EmployeePickerRow => row !== null)

  return {
    items,
    page: pageOf(raw, query.page),
    pageSize: query.pageSize,
    total: totalOf(raw, items.length),
  }
}

export async function listDepartmentPickerRows(
  asOf: string,
  q?: string,
): Promise<DepartmentPickerRow[]> {
  const raw = await resourceGet<unknown>('/v1/departments', {
    as_of: asOf,
    q: q?.trim() === '' ? undefined : q?.trim(),
  })
  const rows = itemsOf(raw).map((row): DepartmentPickerRow | null => {
    const id = integer(row.id)
    if (id === null) return null
    return {
      id,
      parentId: integer(row.parent_id),
      code: text(row.code) ?? '',
      name: text(row.name) ?? `部门 #${id}`,
      fullPath: '',
      status: text(row.status) ?? 'UNKNOWN',
    }
  }).filter((row): row is DepartmentPickerRow => row !== null)

  const byId = new Map(rows.map((row) => [row.id, row]))
  const pathOf = (row: DepartmentPickerRow, seen = new Set<number>()): string => {
    if (seen.has(row.id)) return row.name
    seen.add(row.id)
    const parent = row.parentId === null ? null : byId.get(row.parentId)
    return parent === undefined || parent === null ? row.name : `${pathOf(parent, seen)} / ${row.name}`
  }
  return rows.map((row) => ({ ...row, fullPath: pathOf(row) }))
}

export async function listPositionPickerRows(query: {
  asOf: string
  departmentId?: number | null
  q?: string
  page: number
  pageSize: 20 | 50
}): Promise<PositionPickerPage> {
  const raw = await resourceGet<unknown>('/v1/positions', {
    as_of: query.asOf,
    org_unit_id: query.departmentId ?? undefined,
    q: query.q?.trim() === '' ? undefined : query.q?.trim(),
    page: query.page,
    page_size: query.pageSize,
  })
  const items = itemsOf(raw)
    .map((row): PositionPickerRow | null => {
      const id = integer(row.id)
      if (id === null) return null
      return {
        id,
        orgUnitId: integer(row.org_unit_id),
        code: text(row.code) ?? '',
        title: text(row.title) ?? `岗位 #${id}`,
        grade: text(row.grade),
        status: text(row.status) ?? 'UNKNOWN',
      }
    })
    .filter((row): row is PositionPickerRow => row !== null)
  return { items, page: pageOf(raw, query.page), pageSize: query.pageSize, total: totalOf(raw, items.length) }
}

export async function listContractPickerRows(query: {
  employmentId: number
  asOf: string
}): Promise<ContractPickerRow[]> {
  const raw = await resourceGet<unknown>(`/v1/employments/${query.employmentId}/contract-versions`, {
    as_of: query.asOf,
  })
  return itemsOf(raw)
    .map((row): ContractPickerRow | null => {
      const id = integer(row.id)
      const employmentId = integer(row.employment_id)
      if (id === null || employmentId === null) return null
      const snapshot = isRecord(row.snapshot) ? row.snapshot : {}
      return {
        id,
        employmentId,
        contractNo: text(snapshot.contract_no) ?? text(row.contract_no) ?? `合同版本 #${id}`,
        type: text(snapshot.contract_type) ?? text(row.contract_type) ?? text(row.change_type) ?? '',
        version: integer(row.document_version) ?? integer(row.terms_version) ?? 1,
        status: text(row.status) ?? 'UNKNOWN',
        effectiveFrom: text(row.effective_from) ?? '',
        effectiveTo: text(row.effective_to),
      }
    })
    .filter((row): row is ContractPickerRow => row !== null)
    .filter((row) => row.employmentId === query.employmentId)
}

export async function listSalarySchemePickerRows(asOf: string): Promise<SalarySchemePickerRow[]> {
  const raw = await resourceGet<unknown>('/v1/payroll/schemes')
  return itemsOf(raw)
    .map((row): SalarySchemePickerRow | null => {
      const id = integer(row.id)
      if (id === null) return null
      const status = text(row.status) ?? 'UNKNOWN'
      const effectiveFrom = text(row.valid_from) ?? text(row.effective_from) ?? ''
      const effectiveTo = text(row.valid_to) ?? text(row.effective_to)
      return {
        id,
        code: text(row.code) ?? `方案 #${id}`,
        name: text(row.name) ?? '未命名方案',
        version: integer(row.version) ?? 1,
        status,
        effectiveFrom,
        effectiveTo,
      }
    })
    .filter((row): row is SalarySchemePickerRow => row !== null)
    .filter((row) => row.status === 'ACTIVE'
      && (row.effectiveFrom === '' || row.effectiveFrom <= asOf)
      && (row.effectiveTo === null || row.effectiveTo >= asOf))
}

function requiredText(value: unknown, field: string): string {
  const parsed = text(value)
  if (parsed === null) throw new Error(`候选列表缺少字段：${field}`)
  return parsed
}

function nonNegativeInteger(value: unknown): number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value)
  return null
}

function requiredNonNegativeInteger(value: unknown, field: string): number {
  const parsed = nonNegativeInteger(value)
  if (parsed === null) throw new Error(`候选列表字段无效：${field}`)
  return parsed
}

/**
 * Object pickers use the existing caller-scoped list endpoints. No picker
 * falls back to a manual FK or invents a row when the server rejects or omits
 * visibility.
 */
export async function listCasePickerRows(query: CaseLookupQuery = {}): Promise<CasePickerPage> {
  const page = Math.max(1, Math.trunc(query.page ?? 1))
  const pageSize = Math.max(1, Math.trunc(query.pageSize ?? 50))
  const params: Record<string, unknown> = { page, page_size: pageSize }
  if (query.view !== undefined) params.view = query.view

  const raw = await resourceGet<unknown>('/v1/cases', params)
  const items = itemsOf(raw).map((row): CasePickerRow => {
    const id = integer(row.id)
    if (id === null) throw new Error('候选列表字段无效：id')

    return {
      id,
      caseNo: requiredText(row.case_no, 'case_no'),
      title: requiredText(row.title, 'title'),
      type: text(row.type) ?? '',
      applicationStatus: requiredText(row.application_status, 'application_status'),
      effectStatus: text(row.effect_status),
      isAwaitingMe: row.is_awaiting_me === true,
    }
  })

  return {
    items,
    page: pageOf(raw, page),
    pageSize,
    total: totalOf(raw, items.length),
  }
}

export async function listPayrollRunPickerRows(
  query: PayrollRunLookupQuery = {},
): Promise<PayrollRunPickerPage> {
  const page = Math.max(1, Math.trunc(query.page ?? 1))
  const pageSize = Math.max(1, Math.trunc(query.pageSize ?? 50))
  const params: Record<string, unknown> = { page, page_size: pageSize }
  if (query.period !== undefined && query.period !== '') params.period = query.period
  if (query.status !== undefined && query.status !== '') params.status = query.status

  const raw = await resourceGet<unknown>('/v1/payroll/runs', params)
  const items = itemsOf(raw).map((row): PayrollRunPickerRow => {
    const id = integer(row.id)
    if (id === null) throw new Error('候选列表字段无效：id')

    return {
      id,
      period: requiredText(row.period, 'period'),
      runType: requiredText(row.run_type, 'run_type'),
      status: requiredText(row.status, 'status'),
      payDate: requiredText(row.pay_date, 'pay_date'),
      employeeCount: requiredNonNegativeInteger(row.employee_count, 'employee_count'),
    }
  })

  return {
    items,
    page: pageOf(raw, page),
    pageSize,
    total: totalOf(raw, items.length),
  }
}

/** Resolve a preselected run through the existing read-only detail route. */
export async function getPayrollRunPickerRow(id: number): Promise<PayrollRunPickerRow | null> {
  const raw = await resourceGet<unknown>(`/v1/payroll/runs/${id}`)
  const row = isRecord(raw) ? raw : null
  if (row === null) return null
  const runId = integer(row.id)
  if (runId === null || runId !== id) return null

  return {
    id: runId,
    period: requiredText(row.period, 'period'),
    runType: requiredText(row.run_type, 'run_type'),
    status: requiredText(row.status ?? row.state, 'status'),
    payDate: requiredText(row.pay_date, 'pay_date'),
    employeeCount: requiredNonNegativeInteger(row.employee_count, 'employee_count'),
  }
}

export function pickerError(error: unknown): { kind: 'forbidden' | 'error'; message: string } {
  if (error instanceof ApiError && error.code === 'FORBIDDEN') {
    return { kind: 'forbidden', message: '没有读取该业务对象的权限' }
  }
  return { kind: 'error', message: '暂时无法加载候选列表' }
}
