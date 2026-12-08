/**
 * Frozen Task 8A frontend contract.
 *
 * This file mirrors the conventions and domain vocabulary in
 * .superpowers/sdd/artifacts/interface-freeze.md. The backend OpenAPI file is
 * not present in this worktree yet, so this typed port is the adapter boundary.
 * The HTTP adapter and the mock adapter both implement the same ApiAdapter,
 * therefore pages never depend on mock data or transport details.
 */

export type ApiEnvelope<T> = {
  code: string
  message: string
  data: T
  request_id: string
}

export type PageMeta = {
  page: number
  page_size: number
  total: number
}

export type Paged<T> = {
  items: T[]
  page: number
  page_size: number
  total: number
}

/**
 * Stable error codes decoded from the single API envelope. Business-specific
 * codes still carry their envelope code, so callers can give actionable copy.
 */
export type ApiErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'CONFLICT'
  | 'NO_ACTIVE_EMPLOYMENT'
  | 'VALIDATION_FAILED'
  | 'CSRF_FAILED'
  | 'RATE_LIMITED'
  | 'INTERNAL'
  | 'SERVICE_UNAVAILABLE'
  | 'NETWORK_ERROR'

export type FieldProfile = 'P0_PUBLIC' | 'P1_INTERNAL' | 'P2_SENSITIVE' | 'P3_RESTRICTED'

/** Server-projected field. P2/P3 values are already masked by the API. */
export type MaskedFieldValue = {
  display: string | null
  masked: boolean
  profile: FieldProfile
  revealable: boolean
  exportable: boolean
}

export type Principal = {
  userId: number
  employmentId: number | null
  displayName: string
  companyName?: string
  email: string
  employmentNo: string
  jobTitle: string
  orgName: string
  initials: string
  isPrivileged: boolean
  hasMfa: boolean
  authVersion: number
  tenantTimezone: string
}

export type SessionBootstrap = {
  authenticated: boolean
  principal: Principal | null
  capabilities: string[]
  csrfToken: string | null
  sessionExpiresAt: string | null
  mfaEnrollmentRequired: boolean
}

export type LoginRequest = {
  /** Backend login name: a username or an email address. */
  username: string
  password: string
}

export type LoginResult =
  | { status: 'MFA_REQUIRED'; challengeId: string; maskedDestination: string }
  | { status: 'AUTHENTICATED'; session: SessionBootstrap }

export type TotpRequest = {
  challengeId: string
  code: string
}

export type MfaEnrollment = {
  secretPreview: string
  otpauthUri: string
  recoveryCodes: string[]
}

export type DemoAccount = {
  role: 'admin' | 'hr' | 'employee' | 'mfa'
  label: string
  username: string
  password: string
  note: string
}

export type EmployeeStatus = 'ACTIVE' | 'PROBATION' | 'ON_LEAVE' | 'TERMINATED'

export type DirectoryEmployee = {
  id: number
  employeeNo: string
  name: string
  initials: string
  orgId: number
  orgName: string
  positionName: string
  status: EmployeeStatus
  employmentType: string
  hireDate: string
  phone: MaskedFieldValue
  email: MaskedFieldValue
  idNumber: MaskedFieldValue
}

export type EmployeeContractSummary = {
  contractNo: string
  type: string
  startDate: string
  endDate: string | null
  daysToExpiry: number | null
  status: 'ACTIVE' | 'EXPIRING' | 'RENEWAL_PENDING'
}

export type EmployeeAssignment = {
  id: number
  orgName: string
  positionName: string
  managerName: string
  validFrom: string
  validTo: string | null
}

export type EmployeeDetail = DirectoryEmployee & {
  managerName: string
  workLocation: string
  personalEmail: MaskedFieldValue
  address: MaskedFieldValue
  bankAccount: MaskedFieldValue
  assignments: EmployeeAssignment[]
  contract: EmployeeContractSummary | null
  timeline: TimelineEvent[]
  fieldAccessNote: string
}

export type DirectoryQuery = {
  search?: string
  orgId?: number | null
  status?: EmployeeStatus | ''
  asOf: string
  page: number
  pageSize: number
}

export type OrgNode = {
  id: number
  parentId: number | null
  code: string
  name: string
  type: 'COMPANY' | 'DIVISION' | 'DEPARTMENT' | 'TEAM' | 'COST_CENTER' | 'SHARED_SERVICE'
  managerName: string | null
  headcount: number | null
  directHeadcount: number | null
  children: OrgNode[]
}

/**
 * The server reports only the impact it can actually compute. Display names
 * and the effective date are supplied by the caller from its own tree, so the
 * adapter never invents them.
 */
export type MoveImpactFacts = {
  affectedEmployees: number
  affectedManagers: number
  affectedPayrollCostCenters: number
  crossEntityWarning: boolean
}

export type MoveImpact = MoveImpactFacts & {
  sourceName: string
  targetName: string
  effectiveDate: string
}

export type MoveOrgResult = {
  moved: boolean
  oldOrgUnitId: number
}

export type TimelineLane = 'APPLICATION' | 'EFFECT' | 'SYSTEM'

export type TimelineEvent = {
  id: string
  lane: TimelineLane
  title: string
  detail: string | null
  actor: string | null
  occurredAt: string
  status: string | null
}

export type ApplicationStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'IN_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'WITHDRAWN'

export type EffectStatus = 'SCHEDULED' | 'APPLIED' | 'FAILED' | 'REVERSED'

export type CaseAction = 'APPROVE' | 'REJECT' | 'RETURN' | 'RETRY_EFFECT'

export type CaseSummary = {
  id: number
  caseNo: string
  title: string
  type: string
  applicantName: string
  applicantEmploymentNo: string
  applicantOrgName: string
  appliedAt: string
  applicationStatus: ApplicationStatus
  effectStatus: EffectStatus | null
  currentNode: string | null
  dueAt: string | null
  isMine: boolean
  isAwaitingMe: boolean
}

export type CaseFact = {
  label: string
  value: string
}

export type CaseDetail = CaseSummary & {
  description: string
  facts: CaseFact[]
  applicant: string
  approver: string | null
  effectSummary: string
  effectScheduledAt: string | null
  effectFailedReason: string | null
  timeline: TimelineEvent[]
  availableActions: CaseAction[]
}

export type CaseQuery = {
  scope: 'mine' | 'approvals' | 'all'
  status?: ApplicationStatus | 'ALL'
  page: number
  pageSize: number
}

export type DecisionRequest = {
  action: Exclude<CaseAction, 'RETRY_EFFECT'>
  comment: string
}

export type LeaveBalance = {
  leaveTypeCode: string
  leaveTypeName: string
  unit: 'DAY' | 'HOUR'
  granted: number
  used: number
  pending: number
  available: number
  expiresOn: string | null
}

export type LeaveLedgerEntry = {
  id: string
  occurredAt: string
  businessDate: string
  entryType: 'GRANT' | 'RESERVE' | 'CONSUME' | 'RELEASE' | 'EXPIRE' | 'ADJUST' | 'REVERSE'
  quantity: number
  balanceAfter: number
  reason: string
  sourceCaseNo: string | null
}

export type LeaveLedger = {
  leaveTypeName: string
  unit: 'DAY' | 'HOUR'
  opening: number
  closing: number
  entries: LeaveLedgerEntry[]
}

export type LeaveConflict = {
  date: string
  label: string
  severity: 'BLOCKING' | 'WARNING'
}

export type LeavePreview = {
  workingDays: number
  requestedDays: number
  availableBefore: number
  availableAfter: number
  unit: 'DAY' | 'HOUR'
  conflicts: LeaveConflict[]
  note: string
}

export type LeaveRequestPayload = {
  leaveTypeCode: string
  startDate: string
  endDate: string
  halfDay: boolean
  reason: string
}

export type LeaveRequestResult = {
  caseId: number
  caseNo: string
  applicationStatus: ApplicationStatus
  effectStatus: EffectStatus | null
}

export type AttendanceStatus =
  | 'PRESENT'
  | 'LATE'
  | 'ABSENT'
  | 'LEAVE'
  | 'REMOTE'
  | 'REST'
  | 'HOLIDAY'

export type AttendanceDay = {
  date: string
  weekday: string
  status: AttendanceStatus
  scheduledStart: string | null
  scheduledEnd: string | null
  firstIn: string | null
  lastOut: string | null
  workedMinutes: number
  exceptionLabel: string | null
  scheduledMinutes: number
}

export type AttendanceMonth = {
  month: string
  timezone: string
  employeeName: string
  days: AttendanceDay[]
  summary: {
    expectedDays: number
    presentDays: number
    lateCount: number
    absentCount: number
    leaveDays: number
    remoteDays: number
  }
  exceptions: AttendanceDay[]
}

export type AttendanceCorrectionPayload = {
  date: string
  correctionType: 'MISSING_PUNCH' | 'WRONG_TIME' | 'WRONG_STATUS'
  firstIn: string
  lastOut: string
  reason: string
}

export type PayrollRunState =
  | 'DRAFT'
  | 'INPUT_LOCKED'
  | 'CALCULATED'
  | 'REVIEWED'
  | 'APPROVED'
  | 'PUBLISHED'
  | 'PAID'
  | 'CLOSED'

export type PayrollRunSummary = {
  id: number
  runNo: string
  period: string
  state: PayrollRunState
  employeeCount: number
  grossCents: number
  netCents: number
  payDate: string
  updatedAt: string
  isCorrection: boolean
  freshAt: string
}

export type PayrollLine = {
  employmentId: number
  employeeName: string
  employeeNo: string
  orgName: string
  grossCents?: number
  deductionsCents?: number
  netCents?: number
  varianceCents?: number
  status: 'OK' | 'REVIEW' | 'FAILED'
}

export type PayrollStateEvent = {
  state: PayrollRunState
  occurredAt: string
  actor: string
  note: string | null
}

export type ReconciliationSummary = {
  sourceHeadcount: number
  calculatedHeadcount: number
  grossVarianceCents: number
  netVarianceCents: number
  blockedIssues: number
  note: string
}

export type PayrollRunDetail = PayrollRunSummary & {
  inputLockedAt: string | null
  calculatedAt: string | null
  approvedAt: string | null
  publishedAt: string | null
  /**
   * Null means the run has no reconciliation projection yet, so the view hides
   * the panel instead of rendering an empty object.
   */
  reconciliation: ReconciliationSummary | null
  lines: PayrollLine[]
  history: PayrollStateEvent[]
  availableActions: Array<'LOCK_INPUT' | 'CALCULATE' | 'REVIEW' | 'APPROVE' | 'PUBLISH' | 'CREATE_CORRECTION'>
}

export type Payslip = {
  id: number
  runId: number
  period: string
  employeeName: string
  employeeNo: string
  orgName: string
  payDate: string
  grossCents: number
  earningLines: Array<{ label: string; cents: number }>
  deductionLines: Array<{ label: string; cents: number }>
  netCents: number
  employerCostCents: number
  state: 'PUBLISHED' | 'PAID' | 'CORRECTION'
  note: string | null
}

export type AdminUser = {
  id: number
  name: string
  email: string
  employmentNo: string
  orgName: string
  roles: string[]
  isPrivileged: boolean
  status: 'ACTIVE' | 'SUSPENDED' | 'LOCKED'
  mfaEnabled: boolean
  lastLoginAt: string | null
}

export type AdminRole = {
  /** Roles are keyed by code; the table has no numeric primary key. */
  id: string
  code: string
  name: string
  template: boolean
  memberCount: number
  capabilityCount: number
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH'
  owner: string | null
  purpose: string
  expiresOn: string | null
}

export type CapabilityDefinition = {
  code: string
  name: string
  description: string
  anchorTypes: string[]
  maxFieldProfile: FieldProfile
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH'
  separationRule: string | null
}

export type AuthorityBinding = {
  id: number
  principalName: string
  principalEmploymentNo: string
  capabilityCode: string
  capabilityName: string
  anchorType: string
  anchorName: string
  fieldProfiles: FieldProfile[]
  purpose: string
  validFrom: string
  expiresOn: string | null
  status: 'ACTIVE' | 'EXPIRING' | 'REVOKED' | 'EXPIRED'
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH'
}

export type AccessReviewItem = {
  id: number
  principalName: string
  employmentNo: string
  roleName: string
  scope: string
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH'
  reason: string
  lastUsedAt: string | null
  dueOn: string
  status: 'PENDING' | 'KEEP' | 'REVOKE' | 'REVOKED'
}

export type AuditEventItem = {
  id: string
  occurredAt: string
  actorName: string
  action: string
  target: string
  result: 'SUCCESS' | 'DENIED'
  purpose: string | null
  requestId: string
  ipAddress: string
}

export type AuditQuery = {
  search?: string
  result?: 'ALL' | 'SUCCESS' | 'DENIED'
  action?: string
  page: number
  pageSize: number
}

export type NoticeStatus = 'DRAFT' | 'PUBLISHED' | 'RETRACTED'

export type Notice = {
  id: number
  title: string
  summary: string
  body: string[]
  status: NoticeStatus
  audienceLabel: string
  publishedAt: string | null
  retractedAt: string | null
  authorName: string
  requiresAck: boolean
  acknowledged: boolean
  acknowledgementCount: number
  audienceCount: number
}

export type PublishNoticePayload = {
  title: string
  body: string
  audience: 'ALL' | 'ORG' | 'ROLE'
  audienceLabel: string
  /** Required when audience is ORG; the server rejects an empty list. */
  orgUnitIds?: number[]
  /** Required when audience is ROLE; the server rejects an empty list. */
  roleCodes?: string[]
  publishAt: string
  requiresAck: boolean
}

export type DashboardMetricCode =
  | 'headcount'
  | 'probation'
  | 'turnover'
  | 'pending_approvals'
  | 'contract_expiring'
  | 'recruitment_funnel'

export type DashboardMetric = {
  code: DashboardMetricCode
  label: string
  value: number
  unit: string
  status: 'AVAILABLE' | 'UNAVAILABLE'
  reason: string | null
  trend: string | null
  trendDirection: 'UP' | 'DOWN' | 'FLAT'
  drilldownLabel: string
  sourceHash: string
  computedAt: string
}

export type DashboardPendingApproval = {
  id: number
  caseNo: string
  title: string
  status: string
  ageDays: number
  dueAt: string | null
}

export type DashboardNotice = {
  id: number
  title: string
  publishedAt: string | null
  requiresAck: boolean
  acknowledged: boolean
  authorName: string | null
}

export type DashboardContractAlert = {
  employmentId: number
  employeeName: string
  employeeNo: string
  orgName: string
  endDate: string
  daysRemaining: number
}

export type DashboardData = {
  asOf: string
  freshness: string
  greeting: string
  metrics: DashboardMetric[]
  pendingApprovals: DashboardPendingApproval[]
  recentNotices: DashboardNotice[]
  contractAlerts: DashboardContractAlert[]
}

export type BackendDashboardData = DashboardData

export type DrilldownRow = {
  id: string
  primary: string
  secondary: string
  status: string
  detail: string
  link: string | null
}

export type MetricDrilldown = {
  metric: DashboardMetricCode
  label: string
  predicate: string
  asOf: string
  total: number
  columns: Array<{ key: string; label: string }>
  rows: DrilldownRow[]
}

export type ReportDefinition = {
  id: number
  code: string
  name: string
  description: string
  asOfSupported: boolean
  drilldownRoute: string | null
  fields: Array<{ key: string; label: string; profile: FieldProfile; exportable: boolean }>
  filters: Array<{
    key: string
    label: string
    type: 'ORG' | 'DATE_RANGE' | 'SELECT'
    options?: string[]
  }>
}

export type ReportResult = {
  definitionCode: string
  title: string
  subtitle: string
  columns: Array<{ key: string; label: string; profile: FieldProfile }>
  rows: Array<Record<string, string | number | null>>
  chart: Array<{ label: string; value: number }>
  totalRows: number
  generatedAt: string
  watermark: string
}

export type ExportPurpose =
  | 'BUSINESS_OPERATION'
  | 'AUDIT'
  | 'COMPLIANCE'
  | 'PAYROLL_RECONCILIATION'

export type ExportRequest = {
  reportCode: string
  purpose: ExportPurpose
  fields: string[]
  filters: Record<string, string>
}

export type ExportJob = {
  id: string
  reportCode: string
  reportName: string
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED'
  purpose: ExportPurpose
  rowCount: number
  createdAt: string
  expiresAt: string | null
  downloadCount: number
  maxDownloads: number
  watermark: string
  fileName: string
}

/**
 * V2.7 runtime permission projection.
 *
 * Every field is a typed projection of the server's single authorization
 * decision. The UI may hide controls from this snapshot, but it is never the
 * authorization authority: API requests still handle 401/403/404 themselves.
 */
export type PermissionAnchorType =
  | 'SELF'
  | 'MANAGED'
  | 'ORG_UNIT'
  | 'ORG_SUBTREE'
  | 'CASE'
  | 'PAYROLL_RUN'
  | 'COMPANY'

export type PermissionPageState = 'DRAFT' | 'ACTIVE' | 'DISABLED' | 'RETIRED'

export type PermissionDenialReason =
  | 'USER_INACTIVE'
  | 'PAGE_DRAFT'
  | 'PAGE_DISABLED'
  | 'PAGE_RETIRED'
  | 'PAGE_PARENT_INACTIVE'
  | 'PAGE_NOT_PUBLISHED'
  | 'PAGE_NOT_GRANTED'
  | 'CAPABILITY_NOT_ACTIVE'
  | 'CAPABILITY_NOT_GRANTED'

export type PermissionPage = {
  id: number
  page_code: string
  node_type: string
  parent_id: number | null
  parent_code: string | null
  route_key: string | null
  path: string
  component_key: string | null
  name_zh: string
  menu_group: string | null
  menu_label: string
  label: string
  icon_key: string | null
  icon: string
  sort_order: number
  order: number
  menu_visible: boolean
  state: PermissionPageState
  required_read_code: string | null
  required_capability: string
  detail_of: string | null
  protected: boolean
  version: number
  actions: string[]
  required_apis: string[]
  parent_chain_active: boolean
  page_actions: string[]
  granted_by_role: string[]
  field_profiles: FieldProfile[]
  /** Null means independent grants have different ceilings; never merge them. */
  field_profile_max: FieldProfile | null
}

export type PermissionMenuPage = {
  kind: 'page'
  key: string
  page_code: string
  label: string
  path: string
  icon: string
  order: number
  capability: string
}

export type PermissionMenuDirectory = {
  kind: 'directory'
  key: string
  label: string
  path: string
  icon: string
  order: number
  expandable: boolean
  children: PermissionMenuNode[]
  pages: PermissionMenuPage[]
}

/**
 * The Step 5 server menu tree mixes directories and page identities in one
 * `children` array. The discriminator is added by the normalizer so callers
 * never coerce a page into a directory (or vice versa).
 */
export type PermissionMenuNode = PermissionMenuDirectory | PermissionMenuPage

/** Backward-compatible name used by the session snapshot. */
export type MenuNode = PermissionMenuNode

export type PermissionRole = {
  code: string
  name: string
  valid_from: string
  valid_to: string | null
}

export type PermissionGrant = {
  capability: string
  anchor_type: PermissionAnchorType
  anchor_id: number | null
  field_profile: FieldProfile
  purpose_code: string
  valid_from: string
  valid_to: string | null
  source_role: string | null
  source_binding_key: string
  wildcard?: boolean
}

export type PermissionActionDefinition = {
  key: string
  capability: string
  label?: string
  api?: string
  state?: string
  sort_order?: number
}

export type PermissionDenial = {
  page_code: string
  path: string
  reason: PermissionDenialReason
}

export type PermissionScopeLabel = {
  anchor_type: string
  label: string
}

export type UiBusinessPermissionGrant = {
  permission_key: string
  page_code: string
  operations: string[]
}

export type PermissionProjection = {
  catalog_version: number
  auth_version: number
  roles: PermissionRole[]
  accessible_pages: PermissionPage[]
  ui_business_permissions: UiBusinessPermissionGrant[]
  menus: MenuNode[]
  page_actions: Record<string, string[]>
  grants: PermissionGrant[]
  action_codes: string[]
  denied: PermissionDenial[]
  field_capabilities: string[]
  scope_labels: PermissionScopeLabel[]
  action_definitions: Record<string, PermissionActionDefinition[]>
  wildcard: boolean
  /** Normalizer metadata: true when the server supplied a canonical `menus` field. */
  canonical_menus_present: boolean
  /** Compatibility aliases retained for V2.6 consumers. */
  actions: string[]
  pages: PermissionPage[]
}

/** Backward-compatible plural name used by AuthApi consumers. */
export type PermissionsProjection = PermissionProjection

/** In-memory snapshot consumed by navigation, guards and action gates. */
export type PermissionSnapshot = {
  catalogVersion: number | null
  authVersion: number | null
  accessiblePages: PermissionPage[]
  menus: MenuNode[]
  pageActions: Record<string, string[]>
  uiBusinessPermissions: UiBusinessPermissionGrant[]
}

type PermissionRecord = Record<string, unknown>

function permissionRecord(value: unknown): PermissionRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as PermissionRecord
    : null
}

function permissionText(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

function permissionInteger(value: unknown): number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value)
  return null
}

function permissionNonNegativeInteger(value: unknown): number {
  const parsed = permissionInteger(value)
  return parsed !== null && parsed >= 0 ? parsed : 0
}

function permissionStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string' && entry !== '')
    : []
}

function permissionProfile(value: unknown): FieldProfile | null {
  return value === 'P0_PUBLIC'
    || value === 'P1_INTERNAL'
    || value === 'P2_SENSITIVE'
    || value === 'P3_RESTRICTED'
    ? value
    : null
}

function permissionAnchor(value: unknown): PermissionAnchorType | null {
  return value === 'SELF'
    || value === 'MANAGED'
    || value === 'ORG_UNIT'
    || value === 'ORG_SUBTREE'
    || value === 'CASE'
    || value === 'PAYROLL_RUN'
    || value === 'COMPANY'
    ? value
    : null
}

function permissionPageState(value: unknown, legacy: boolean): PermissionPageState {
  if (value === 'DRAFT' || value === 'ACTIVE' || value === 'DISABLED' || value === 'RETIRED') return value
  return legacy ? 'ACTIVE' : 'DISABLED'
}

function permissionDenialReason(value: unknown): PermissionDenialReason {
  return value === 'USER_INACTIVE'
    || value === 'PAGE_DRAFT'
    || value === 'PAGE_DISABLED'
    || value === 'PAGE_RETIRED'
    || value === 'PAGE_PARENT_INACTIVE'
    || value === 'PAGE_NOT_PUBLISHED'
    || value === 'PAGE_NOT_GRANTED'
    || value === 'CAPABILITY_NOT_ACTIVE'
    || value === 'CAPABILITY_NOT_GRANTED'
    ? value
    : 'PAGE_NOT_GRANTED'
}

function normalisePermissionPage(value: unknown, legacy = false): PermissionPage | null {
  const row = permissionRecord(value)
  const pageCode = permissionText(row?.page_code)
  if (row === null || pageCode === null) return null

  const menuLabel = permissionText(row.menu_label)
    ?? permissionText(row.label)
    ?? permissionText(row.name_zh)
    ?? pageCode
  const nameZh = permissionText(row.name_zh) ?? menuLabel
  const requiredRead = permissionText(row.required_read_code)
  const fieldProfiles = permissionStrings(row.field_profiles)
    .map(permissionProfile)
    .filter((profile): profile is FieldProfile => profile !== null)

  return {
    id: permissionNonNegativeInteger(row.id),
    page_code: pageCode,
    node_type: permissionText(row.node_type) ?? 'PAGE',
    parent_id: permissionInteger(row.parent_id),
    parent_code: permissionText(row.parent_code),
    route_key: permissionText(row.route_key),
    path: permissionText(row.path) ?? '',
    component_key: permissionText(row.component_key),
    name_zh: nameZh,
    menu_group: permissionText(row.menu_group),
    menu_label: menuLabel,
    label: permissionText(row.label) ?? menuLabel,
    icon_key: permissionText(row.icon_key),
    icon: permissionText(row.icon) ?? 'Menu',
    sort_order: permissionNonNegativeInteger(row.sort_order ?? row.order),
    order: permissionNonNegativeInteger(row.order ?? row.sort_order),
    menu_visible: row.menu_visible === undefined ? legacy : row.menu_visible === true,
    state: permissionPageState(row.state, legacy),
    required_read_code: requiredRead,
    required_capability: permissionText(row.required_capability) ?? requiredRead ?? 'public',
    detail_of: permissionText(row.detail_of),
    protected: row.protected === true,
    version: permissionNonNegativeInteger(row.version),
    actions: permissionStrings(row.actions),
    required_apis: permissionStrings(row.required_apis),
    parent_chain_active: row.parent_chain_active === undefined ? true : row.parent_chain_active === true,
    page_actions: permissionStrings(row.page_actions),
    granted_by_role: permissionStrings(row.granted_by_role),
    field_profiles: fieldProfiles,
    field_profile_max: permissionProfile(row.field_profile_max),
  }
}

function normalisePermissionMenuPage(value: unknown): PermissionMenuPage | null {
  const row = permissionRecord(value)
  const pageCode = permissionText(row?.page_code)
  if (row === null || pageCode === null) return null

  return {
    kind: 'page',
    key: permissionText(row.key) ?? pageCode,
    page_code: pageCode,
    label: permissionText(row.label) ?? permissionText(row.name_zh) ?? pageCode,
    path: permissionText(row.path) ?? '',
    icon: permissionText(row.icon) ?? 'Menu',
    order: permissionNonNegativeInteger(row.order ?? row.sort_order),
    capability: permissionText(row.capability) ?? permissionText(row.required_capability) ?? '',
  }
}

function normalisePermissionMenu(value: unknown): PermissionMenuNode | null {
  const row = permissionRecord(value)
  const key = permissionText(row?.key)
  if (row === null || key === null) return null

  const pageCode = permissionText(row.page_code)
  const explicitKind = permissionText(row.kind)
  const isDirectory = explicitKind === 'directory'
    || Array.isArray(row.children)
    || Array.isArray(row.pages)
    || row.expandable === true
  if (!isDirectory && pageCode !== null) {
    return normalisePermissionMenuPage(row)
  }
  if (!isDirectory) return null

  const children = Array.isArray(row.children)
    ? row.children
      .map(normalisePermissionMenu)
      .filter((entry): entry is PermissionMenuNode => entry !== null)
    : []
  const pages = Array.isArray(row.pages)
    ? row.pages
      .map(normalisePermissionMenuPage)
      .filter((entry): entry is PermissionMenuPage => entry !== null)
    : []

  return {
    kind: 'directory',
    key,
    label: permissionText(row.label) ?? key,
    path: permissionText(row.path) ?? '',
    icon: permissionText(row.icon) ?? 'Menu',
    order: permissionNonNegativeInteger(row.order ?? row.sort_order),
    expandable: row.expandable === true,
    children,
    pages,
  }
}

function normalisePermissionGrant(value: unknown): PermissionGrant | null {
  const row = permissionRecord(value)
  const capability = permissionText(row?.capability)
  const anchor = permissionAnchor(row?.anchor_type)
  const profile = permissionProfile(row?.field_profile)
  if (row === null || capability === null || anchor === null || profile === null) return null

  return {
    capability,
    anchor_type: anchor,
    anchor_id: permissionInteger(row.anchor_id),
    field_profile: profile,
    purpose_code: permissionText(row.purpose_code) ?? '',
    valid_from: permissionText(row.valid_from) ?? '',
    valid_to: permissionText(row.valid_to),
    source_role: permissionText(row.source_role),
    source_binding_key: permissionText(row.source_binding_key) ?? '',
    ...(row.wildcard === true ? { wildcard: true } : {}),
  }
}

function normalisePermissionActionDefinition(value: unknown): PermissionActionDefinition | null {
  const row = permissionRecord(value)
  const key = permissionText(row?.key)
  if (row === null || key === null) return null

  const label = permissionText(row.label)
  const api = permissionText(row.api)
  const state = permissionText(row.state)
  const sortOrder = permissionInteger(row.sort_order)
  return {
    key,
    capability: permissionText(row.capability) ?? '',
    ...(label !== null ? { label } : {}),
    ...(api !== null ? { api } : {}),
    ...(state !== null ? { state } : {}),
    ...(sortOrder !== null ? { sort_order: sortOrder } : {}),
  }
}

function normaliseActionDefinitions(value: unknown): Record<string, PermissionActionDefinition[]> {
  const row = permissionRecord(value)
  if (row === null) return {}

  const result: Record<string, PermissionActionDefinition[]> = {}
  for (const [pageCode, entries] of Object.entries(row)) {
    if (!Array.isArray(entries)) continue
    result[pageCode] = entries
      .map(normalisePermissionActionDefinition)
      .filter((entry): entry is PermissionActionDefinition => entry !== null)
  }
  return result
}

function permissionHas(object: PermissionRecord, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key)
}

/**
 * Strictly normalise the unified V2.7 projection. Canonical snake_case fields
 * win; legacy `pages`/`actions` aliases are migrated only when a canonical
 * field is absent. Malformed rows fail closed to an honest empty value.
 */
export function normalisePermissionsProjection(value: unknown): PermissionProjection {
  const row = permissionRecord(value) ?? {}
  const hasCanonicalPages = permissionHas(row, 'accessible_pages')
  const canonicalPages = hasCanonicalPages
    ? (Array.isArray(row.accessible_pages) ? row.accessible_pages : [])
    : Array.isArray(row.pages)
      ? row.pages
      : []
  const legacyPages = !hasCanonicalPages
  const accessiblePages = canonicalPages
    .map((page) => normalisePermissionPage(page, legacyPages))
    .filter((page): page is PermissionPage => page !== null)

  const pageActionMap: Record<string, string[]> = {}
  const pageActionRecord = permissionRecord(row.page_actions)
  if (pageActionRecord !== null) {
    for (const [pageCode, actions] of Object.entries(pageActionRecord)) {
      pageActionMap[pageCode] = permissionStrings(actions)
    }
  }
  if (Object.keys(pageActionMap).length === 0) {
    for (const page of accessiblePages) {
      if (page.page_actions.length > 0) pageActionMap[page.page_code] = [...page.page_actions]
    }
  }

  const canonicalActionCodes = permissionHas(row, 'action_codes')
    ? permissionStrings(row.action_codes)
    : permissionStrings(row.actions)
  const roles = Array.isArray(row.roles)
    ? row.roles.map((role): PermissionRole | null => {
      if (typeof role === 'string') {
        return role === '' ? null : { code: role, name: role, valid_from: '', valid_to: null }
      }
      const entry = permissionRecord(role)
      const code = permissionText(entry?.code)
      if (entry === null || code === null) return null
      return {
        code,
        name: permissionText(entry.name) ?? code,
        valid_from: permissionText(entry.valid_from) ?? '',
        valid_to: permissionText(entry.valid_to),
      }
    }).filter((role): role is PermissionRole => role !== null)
    : []

  // Adapter output is typed and may be normalised again by the session store.
  // Preserve its explicit absent/present metadata instead of treating the
  // always-emitted `menus: []` compatibility array as a canonical presence.
  const canonicalMenusPresent = typeof row.canonical_menus_present === 'boolean'
    ? row.canonical_menus_present
    : permissionHas(row, 'menus')
  const menus = canonicalMenusPresent && Array.isArray(row.menus)
    ? row.menus.map(normalisePermissionMenu).filter((menu): menu is MenuNode => menu !== null)
    : []
  const grants = Array.isArray(row.grants)
    ? row.grants.map(normalisePermissionGrant).filter((grant): grant is PermissionGrant => grant !== null)
    : []
  const denied = Array.isArray(row.denied)
    ? row.denied.map((entry): PermissionDenial | null => {
      const denial = permissionRecord(entry)
      const pageCode = permissionText(denial?.page_code)
      if (denial === null || pageCode === null) return null
      return {
        page_code: pageCode,
        path: permissionText(denial.path) ?? '',
        reason: permissionDenialReason(denial.reason),
      }
    }).filter((entry): entry is PermissionDenial => entry !== null)
    : []
  const uiBusinessPermissions = Array.isArray(row.ui_business_permissions)
    ? row.ui_business_permissions.map((entry): UiBusinessPermissionGrant | null => {
      const permission = permissionRecord(entry)
      const permissionKey = permissionText(permission?.permission_key)
      const pageCode = permissionText(permission?.page_code)
      if (permission === null || permissionKey === null || pageCode === null) return null
      return {
        permission_key: permissionKey,
        page_code: pageCode,
        operations: permissionStrings(permission.operations),
      }
    }).filter((entry): entry is UiBusinessPermissionGrant => entry !== null)
    : []
  const scopeLabels = Array.isArray(row.scope_labels)
    ? row.scope_labels.map((entry): PermissionScopeLabel | null => {
      const label = permissionRecord(entry)
      const anchorType = permissionText(label?.anchor_type)
      if (label === null || anchorType === null) return null
      return { anchor_type: anchorType, label: permissionText(label.label) ?? anchorType }
    }).filter((entry): entry is PermissionScopeLabel => entry !== null)
    : []

  return {
    catalog_version: permissionNonNegativeInteger(row.catalog_version),
    auth_version: permissionNonNegativeInteger(row.auth_version),
    roles,
    accessible_pages: accessiblePages,
    ui_business_permissions: uiBusinessPermissions,
    menus,
    page_actions: pageActionMap,
    grants,
    action_codes: canonicalActionCodes,
    denied,
    field_capabilities: permissionStrings(row.field_capabilities),
    scope_labels: scopeLabels,
    action_definitions: normaliseActionDefinitions(row.action_definitions),
    wildcard: row.wildcard === true,
    canonical_menus_present: canonicalMenusPresent,
    actions: [...canonicalActionCodes],
    pages: accessiblePages,
  }
}

export type AuthApi = {
  bootstrap(): Promise<SessionBootstrap>
  permissions(): Promise<PermissionsProjection>
  login(payload: LoginRequest): Promise<LoginResult>
  verifyTotp(payload: TotpRequest): Promise<SessionBootstrap>
  logout(): Promise<void>
  enrollMfa(): Promise<MfaEnrollment>
  confirmMfa(code: string): Promise<{ enabled: boolean }>
  demoAccounts(): DemoAccount[]
}

export type WorkspaceContractSummary = {
  contractNo: string
  type: string
  startDate: string
  endDate: string | null
  daysToExpiry: number | null
  status: 'ACTIVE' | 'EXPIRING' | 'RENEWAL_PENDING'
}

export type WorkspacePayslip = {
  id: number
  period: string
  payDate: string | null
  netCents: number
  state: 'PUBLISHED' | 'PAID' | 'CORRECTION'
}

export type WorkspaceRequest = {
  case_id: number
  leave_type_id: number
  from_date: string
  to_date: string
  minutes: number
  state: ApplicationStatus
}

export type WorkspaceNotice = {
  id: number
  title: string
  publishedAt: string | null
  requiresAck: boolean
  acknowledged: boolean
  authorName: string | null
}

export type WorkspaceAttendanceSummary = {
  expectedDays: number
  presentDays: number
  lateCount: number
  absentCount: number
  leaveDays: number
  remoteDays: number
}

export type WorkspaceShortcut = {
  key: string
  label: string
  path: string
  capability: string
}

export type WorkspaceProjection = {
  employment_linked: boolean
  actor: {
    userId: number
    username: string | null
    roles: string[]
  }
  businessDate: string
  shortcuts: WorkspaceShortcut[]
  notices: WorkspaceNotice[]
  freshness: string
}

export type AdminSnapshot = {
  users: Paged<AdminUser>
  roles: AdminRole[]
  capabilities: CapabilityDefinition[]
  bindings: AuthorityBinding[]
  accessReview: AccessReviewItem[]
  audit: Paged<AuditEventItem>
}

export type EmployeeApi = {
  listEmployees(query: DirectoryQuery): Promise<Paged<DirectoryEmployee>>
  getEmployee(id: number, asOf: string): Promise<EmployeeDetail>
  /** Guarded, purpose-bound reveal; the server records an audit event. */
  revealField(id: number, field: string, purpose: string): Promise<MaskedFieldValue>
}

export type OrganizationApi = {
  getOrgTree(asOf: string): Promise<OrgNode[]>
  previewOrgMove(nodeId: number, targetId: number, effectiveDate: string): Promise<MoveImpactFacts>
  moveOrg(nodeId: number, targetId: number, effectiveDate: string): Promise<MoveOrgResult>
}

export type CaseApi = {
  listCases(query: CaseQuery): Promise<Paged<CaseSummary>>
  getCase(id: number): Promise<CaseDetail>
  decideCase(id: number, request: DecisionRequest): Promise<CaseDetail>
  retryCaseEffect(id: number): Promise<CaseDetail>
}

export type LeaveApi = {
  getLeaveBalances(): Promise<LeaveBalance[]>
  getLeaveRequests(): Promise<CaseSummary[]>
  previewLeave(payload: LeaveRequestPayload): Promise<LeavePreview>
  requestLeave(payload: LeaveRequestPayload): Promise<LeaveRequestResult>
  cancelLeave(caseId: number): Promise<CaseSummary>
  getLeaveLedger(leaveTypeCode: string): Promise<LeaveLedger>
}

export type AttendanceApi = {
  getAttendance(month: string): Promise<AttendanceMonth>
  submitCorrection(payload: AttendanceCorrectionPayload): Promise<{ accepted: boolean; requestNo: string }>
}

export type PayrollApi = {
  listRuns(): Promise<PayrollRunSummary[]>
  getRun(id: number): Promise<PayrollRunDetail>
  runAction(id: number, action: PayrollRunDetail['availableActions'][number]): Promise<PayrollRunDetail>
  listPayslips(): Promise<Payslip[]>
  getPayslip(id: number): Promise<Payslip>
}

export type AdminApi = {
  getAdminSnapshot(tab?: string): Promise<AdminSnapshot>
  loadUserBindings(userId: number): Promise<unknown>
  createBinding(payload: Omit<AuthorityBinding, 'id' | 'status' | 'riskLevel'>): Promise<AuthorityBinding>
}

export type NoticeApi = {
  listNotices(filter?: 'all' | 'unread' | 'managed'): Promise<Notice[]>
  getNotice(id: number): Promise<Notice>
  acknowledgeNotice(id: number): Promise<Notice>
  publishNotice(payload: PublishNoticePayload): Promise<Notice>
  retractNotice(id: number): Promise<Notice>
}

export type DashboardApi = {
  getDashboard(): Promise<DashboardData>
  getMetricDrilldown(metric: DashboardMetricCode): Promise<MetricDrilldown>
}

export type ReportingApi = {
  getReportDefinitions(): Promise<ReportDefinition[]>
  runReport(code: string, filters: Record<string, string>): Promise<ReportResult>
  createExport(payload: ExportRequest): Promise<ExportJob>
  downloadExport(jobId: string): Promise<Blob>
}

export type ApiAdapter = {
  auth: AuthApi
  employees: EmployeeApi
  organization: OrganizationApi
  cases: CaseApi
  leave: LeaveApi
  attendance: AttendanceApi
  payroll: PayrollApi
  admin: AdminApi
  notices: NoticeApi
  dashboard: DashboardApi
  reporting: ReportingApi
  workspace: {
    get(): Promise<WorkspaceProjection>
  }
}
