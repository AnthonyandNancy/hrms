import { expect, test, type APIResponse, type Browser, type BrowserContext, type Page, type Request, type Response } from '@playwright/test'

/**
 * Authoring only: Q12 human approval MUST precede any invocation (including auth
 * dependencies/webServer). Module evaluation is an additional guard, not approval.
 * Supply HRMS_STEP32_FIXTURES as explicit nonsecret JSON matching Manifest below.
 * No fixture defaults, provisioning, collection bypass or authority inferred from
 * state filenames. Fixture provenance/isolation/SHAs remain operator obligations.
 * Run with --trace=off and a protected artifact policy for ALL projects: this
 * file cannot change the separate auth-setup project's failure artifacts.
 */
type State = 'admin' | 'hr' | 'manager' | 'employee' | 'payroll'
type Row = Record<string, unknown>
type Actor = {
  state: State
  userId: number
  capabilities: string[]
  ui: Array<{ permission_key: string; operations: string[] }>
}
type PayrollActor = Actor & {
  memberRunId: number
  fieldProfile: 'P3_RESTRICTED' | 'P2_SENSITIVE'
  noOtherEffectiveP3: boolean
  // Exact current server-projected payslip grants, not a second scope evaluator.
  payslipGrants: Array<{
    capability: 'payroll.payslip.read'
    anchor_type: string
    anchor_id: number | null
    field_profile: string
    valid_from: string
    valid_to: string | null
    source_binding_key: string
  }>
}
type Line = {
  item_code: string; category: string; quantity_scaled: number; unit: string
  taxable: boolean; source_type: string; source_id: string
  rate_scaled: number; amount_cents: number
}
type Manifest = {
  environment: {
    frontendUrl: string; backendUrl: string; frontendSha: string; backendSha: string
    database: string; storage: string; queue: string; isolation: string
  }
  users: { actor: Actor; id: number; query: string; status: string; statusLabel: string }
  employee: {
    actor: Actor; id: number; syntheticName: string; dateA: string; dateB: string
    assignmentField: 'org_unit_name' | 'position_title'; valueA: string; valueB: string
    contractId: number; contractNo: string
  }
  payroll: {
    p3: PayrollActor; p2: PayrollActor; noCap: Actor
    runId: number; slipId: number; employmentId: number; period: string
    employeeCount: number; status: 'CLOSED'; foreignRunId: number; foreignSlipId: number
    foreignPublished: true; foreignScopeCapability: true; foreignNonMember: true
    publishedAt: string; gross_cents: number; deductions_cents: number; net_cents: number
    lines: Line[]
  }
  report: {
    actor: Actor; code: string; date: string; description: string
    // This minimal chain requires a definition with no filters.
    filters: Record<string, never>; expectedRow: Row; renderedText: string
    forbiddenKeys: string[]; expectedChart: Array<{ label: string; value: number }>
    job: {
      id: number; ownerUserId: number; fileName: string; status: 'COMPLETED'
      downloadCount: 4; maxDownloads: 5; expiresAt: string
      newestMatchingFirst50: true; artifactReady: true; noConcurrency: true
      expectedCsvText: string
    }
  }
}

function requireFact(condition: unknown, label: string): asserts condition {
  if (!condition) throw new Error(`Step32 prerequisite/assertion blocked or failed: ${label}`)
}
function record(value: unknown): Row {
  requireFact(typeof value === 'object' && value !== null && !Array.isArray(value), 'object shape')
  return value as Row
}
function rows(value: unknown): Row[] {
  requireFact(Array.isArray(value), 'array shape')
  return value.map(record)
}
function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}
function positive(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}
function integer(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value)
}
function calendar(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}
function origin(value: unknown): string {
  requireFact(nonempty(value), 'explicit URL required')
  let url: URL
  try { url = new URL(value) } catch { throw new Error('Step32 requires a valid explicit URL') }
  requireFact(['http:', 'https:'].includes(url.protocol) && url.username === '' && url.password === ''
    && url.search === '' && url.hash === '' && url.pathname === '/', 'URL must be a credential-free origin')
  return url.origin
}
function actor(value: Actor): void {
  record(value)
  requireFact(['admin', 'hr', 'manager', 'employee', 'payroll'].includes(value.state), 'existing auth state enum')
  requireFact(positive(value.userId), 'actor user ID')
  requireFact(Array.isArray(value.capabilities) && value.capabilities.every(nonempty), 'explicit capabilities')
  requireFact(Array.isArray(value.ui) && value.ui.length > 0, 'explicit UI authority')
  for (const grant of value.ui) {
    requireFact(nonempty(grant.permission_key) && Array.isArray(grant.operations)
      && grant.operations.length > 0 && grant.operations.every(nonempty), 'UI authority shape')
  }
}
function capability(value: Actor, names: string[]): void {
  for (const name of names) requireFact(value.capabilities.includes(name), 'required fixture capability')
}
function ui(value: Actor, key: string, operation: string): void {
  requireFact(value.ui.some((grant) => grant.permission_key === key && grant.operations.includes(operation)), 'required fixture UI operation')
}
function preflight(): Manifest {
  requireFact(Boolean(process.env.HRMS_DEMO_PASSWORD || process.env.DEMO_SEED_PASSWORD), 'secure password must be present')
  const frontend = origin(process.env.HRMS_FRONTEND_URL)
  const backend = origin(process.env.HRMS_BACKEND_URL)
  requireFact(nonempty(process.env.HRMS_STEP32_FIXTURES), 'HRMS_STEP32_FIXTURES JSON is required')
  let parsed: unknown
  try { parsed = JSON.parse(process.env.HRMS_STEP32_FIXTURES) } catch { throw new Error('Step32 fixture JSON is malformed') }
  record(parsed)
  const f = parsed as Manifest
  const env = record(f.environment)
  requireFact(origin(env.frontendUrl) === frontend && origin(env.backendUrl) === backend, 'exact approved origins')
  requireFact([env.frontendSha, env.backendSha].every((sha) => typeof sha === 'string' && /^[a-f0-9]{40}$/.test(sha)), 'explicit SHA pair')
  requireFact([env.database, env.storage, env.queue, env.isolation].every(nonempty), 'nonproduction isolation identities')
  record(f.users); record(f.employee); record(f.payroll); record(f.report)
  const u = f.users; const e = f.employee; const p = f.payroll; const r = f.report
  for (const a of [u.actor, e.actor, p.p3, p.p2, p.noCap, r.actor]) actor(a)
  capability(u.actor, ['iam.user.read']); ui(u.actor, 'platform.system-users', 'read')
  requireFact(positive(u.id) && [u.query, u.status, u.statusLabel].every(nonempty), 'synthetic user fixture')
  requireFact(e.actor.state === 'hr', 'employee uses existing HR state')
  capability(e.actor, ['people.employee.read', 'people.contract.read'])
  requireFact(positive(e.id) && positive(e.contractId) && [e.syntheticName, e.contractNo, e.valueA, e.valueB].every(nonempty), 'employee and contract facts')
  requireFact(calendar(e.dateA) && calendar(e.dateB) && e.dateA !== e.dateB && e.valueA !== e.valueB, 'distinct real historical dates and values')
  requireFact(['org_unit_name', 'position_title'].includes(e.assignmentField), 'supported historical summary field')
  requireFact([p.runId, p.slipId, p.employmentId, p.foreignRunId, p.foreignSlipId, p.employeeCount].every(positive), 'payroll IDs/count')
  requireFact(p.slipId !== p.runId && p.foreignRunId !== p.runId && p.foreignSlipId !== p.slipId, 'distinct owned and foreign objects')
  requireFact(p.status === 'CLOSED' && /^\d{4}-(0[1-9]|1[0-2])$/.test(p.period)
    && nonempty(p.publishedAt) && Number.isFinite(Date.parse(p.publishedAt)), 'immutable CLOSED published fixture')
  requireFact(p.foreignPublished === true && p.foreignScopeCapability === true && p.foreignNonMember === true, 'foreign published scope404 fixture')
  requireFact([p.gross_cents, p.deductions_cents, p.net_cents].every(integer), 'persisted summary integers')
  requireFact(Array.isArray(p.lines) && p.lines.length > 0, 'nonempty persisted lines')
  for (const line of p.lines) {
    record(line)
    requireFact([line.item_code, line.category, line.unit, line.source_type, line.source_id].every(nonempty)
      && integer(line.quantity_scaled) && typeof line.taxable === 'boolean', 'stable line metadata')
    requireFact(integer(line.rate_scaled) && line.rate_scaled !== 0 && integer(line.amount_cents) && line.amount_cents !== 0, 'persisted nonzero line integers')
  }
  requireFact(p.p3.state !== p.p2.state && p.p3.userId !== p.p2.userId
    && p.noCap.userId !== p.p3.userId && p.noCap.userId !== p.p2.userId, 'distinct payroll actors')
  for (const a of [p.p3, p.p2]) {
    capability(a, ['payroll.payslip.read', 'payroll.run.read'])
    requireFact(a.memberRunId === p.runId && Array.isArray(a.payslipGrants) && a.payslipGrants.length > 0, 'run membership and exact grants fixture')
    for (const grant of a.payslipGrants) {
      requireFact(grant.capability === 'payroll.payslip.read' && nonempty(grant.anchor_type)
        && (grant.anchor_id === null || positive(grant.anchor_id)) && nonempty(grant.field_profile)
        && calendar(grant.valid_from) && (grant.valid_to === null || calendar(grant.valid_to))
        && nonempty(grant.source_binding_key), 'projected grant fixture shape')
    }
  }
  requireFact(p.p3.fieldProfile === 'P3_RESTRICTED' && p.p3.payslipGrants.some((g) => g.field_profile === 'P3_RESTRICTED'), 'qualified P3 fixture')
  requireFact(p.p2.fieldProfile === 'P2_SENSITIVE' && p.p2.noOtherEffectiveP3 === true
    && p.p2.payslipGrants.every((g) => g.field_profile !== 'P3_RESTRICTED')
    && p.p2.payslipGrants.some((g) => g.field_profile === 'P2_SENSITIVE'), 'P2 only with no effective dynamic P3')
  requireFact(!p.noCap.capabilities.includes('payroll.payslip.read'), 'no-cap actor fixture')
  capability(r.actor, ['reporting.report.read', 'reporting.export', 'reporting.export.read'])
  ui(r.actor, 'reporting.report', 'read'); ui(r.actor, 'reporting.report', 'export')
  requireFact([r.code, r.description, r.renderedText].every(nonempty) && calendar(r.date), 'report identity and date')
  requireFact(Object.keys(record(r.filters)).length === 0 && Object.keys(record(r.expectedRow)).length > 0, 'filter-free report and nonempty projected row')
  requireFact(Object.values(r.expectedRow).every((v) => v === null || typeof v === 'string' || typeof v === 'number'), 'synthetic projected row scalars')
  requireFact(Array.isArray(r.forbiddenKeys) && r.forbiddenKeys.length > 0 && r.forbiddenKeys.every(nonempty)
    && r.forbiddenKeys.every((key) => !Object.hasOwn(r.expectedRow, key)), 'forbidden projection keys')
  requireFact(Array.isArray(r.expectedChart) && r.expectedChart.length > 0
    && r.expectedChart.every((c) => nonempty(c.label) && integer(c.value)), 'known projected chart')
  const job = record(r.job)
  requireFact(positive(job.id) && job.ownerUserId === r.actor.userId && nonempty(job.fileName)
    && nonempty(job.expectedCsvText) && job.status === 'COMPLETED', 'precreated owner job')
  requireFact(job.downloadCount === 4 && job.maxDownloads === 5 && job.newestMatchingFirst50 === true
    && job.artifactReady === true && job.noConcurrency === true, 'one remaining download, ready artifact, no concurrency')
  requireFact(typeof job.expiresAt === 'string' && Date.parse(job.expiresAt) > Date.now() + 300_000, 'artifact valid for entire bounded test')
  return f
}

// Mandatory collection/module check; dependencies may be ordered late, so the
// external human pre-invocation gate remains mandatory even with this guard.
const fixtures = preflight()
test.use({ trace: 'off', video: 'off', screenshot: 'off' })

function statePath(state: State): string { return `test-results/auth/${state}.json` }
async function contextFor(browser: Browser, a: Actor): Promise<BrowserContext> {
  return browser.newContext({ storageState: statePath(a.state), baseURL: fixtures.environment.frontendUrl,
    acceptDownloads: true, extraHTTPHeaders: { Accept: 'application/json' } })
}
function matches(request: Request, path: string, method = 'GET'): boolean {
  return request.method() === method && new URL(request.url()).pathname === path
}
function responseFor(page: Page, path: string, method = 'GET'): Promise<Response> {
  return page.waitForResponse((response) => matches(response.request(), path, method))
}
async function data(response: Response | APIResponse, status = 200): Promise<Row> {
  expect(response.status()).toBe(status)
  return record(record(await response.json()).data)
}
async function get(context: BrowserContext, path: string): Promise<APIResponse> {
  return context.request.get(`${origin(fixtures.environment.backendUrl)}${path}`)
}
function query(request: Request): Row {
  return Object.fromEntries(new URL(request.url()).searchParams.entries())
}
function observe(page: Page, path: string): { requests: Request[]; stop: () => void } {
  const requests: Request[] = []
  const listener = (request: Request): void => { if (matches(request, path)) requests.push(request) }
  page.on('request', listener)
  return { requests, stop: () => page.off('request', listener) }
}
// Bounded settled observation, not networkidle and not interception.
async function settle(page: Page): Promise<void> { await page.waitForTimeout(600) }
function same(actual: unknown, expected: unknown, label: string): void {
  // Boolean diagnostics prevent fixture/PII/CSV/history values leaking on failure.
  requireFact(JSON.stringify(actual) === JSON.stringify(expected), label)
}
async function authority(context: BrowserContext, a: Actor): Promise<void> {
  const me = await data(await get(context, '/v1/me'))
  requireFact(me.id === a.userId, 'authenticated actor matches fixture')
  const permissions = await data(await get(context, '/v1/me/permissions'))
  const codes = permissions.action_codes
  requireFact(Array.isArray(codes) && a.capabilities.every((code) => codes.includes(code)), 'server capability projection')
  const grants = rows(permissions.ui_business_permissions)
  for (const expected of a.ui) {
    requireFact(grants.some((g) => {
      const operations = g.operations
      return g.permission_key === expected.permission_key && Array.isArray(operations)
        && expected.operations.every((operation) => operations.includes(operation))
    }), 'server UI projection')
  }
}
async function payrollAuthority(context: BrowserContext, a: PayrollActor): Promise<void> {
  await authority(context, a)
  const permissions = await data(await get(context, '/v1/me/permissions'))
  const actual = rows(permissions.grants).filter((g) => g.capability === 'payroll.payslip.read')
  const keys = ['capability', 'anchor_type', 'anchor_id', 'field_profile', 'valid_from', 'valid_to', 'source_binding_key']
  const canonical = (list: Row[]): string[] => list.map((g) => JSON.stringify(keys.map((key) => g[key]))).sort()
  same(canonical(actual), canonical(a.payslipGrants), 'server exact payslip grant projection')
  if (a.fieldProfile === 'P2_SENSITIVE') {
    requireFact(permissions.wildcard === false && actual.every((g) => g.field_profile !== 'P3_RESTRICTED'), 'server P2 projection has no dynamic P3/wildcard')
  }
}

 test('@real remediation users explicit query/reset and employee dated tab reload', async ({ browser }) => {
  const f = preflight() // Repeat all dependent prerequisites before first request.
  const admin = await contextFor(browser, f.users.actor)
  const hr = await contextFor(browser, f.employee.actor)
  try {
    await authority(admin, f.users.actor)
    await authority(hr, f.employee.actor)
    const page = await admin.newPage()
    const initial = responseFor(page, '/v1/users')
    await page.goto('/system/users')
    const initialResponse = await initial
    await data(initialResponse)
    same(query(initialResponse.request()), { page: '1', page_size: '20' }, 'initial users query')
    const search = page.getByTestId('user-search').locator('input')
    const submit = page.getByTestId('user-filter-submit')
    await expect(submit).toBeEnabled()
    const counter = observe(page, '/v1/users')
    await search.fill(f.users.query)
    await page.getByTestId('filter-status').getByRole('combobox').click()
    await page.getByRole('option', { name: f.users.statusLabel, exact: true }).click()
    await settle(page)
    expect(counter.requests.length).toBe(0)
    const applied = responseFor(page, '/v1/users')
    await submit.click()
    const appliedResponse = await applied
    const appliedData = await data(appliedResponse)
    same(query(appliedResponse.request()), { page: '1', page_size: '20', q: f.users.query, status: f.users.status }, 'explicit whole users draft')
    requireFact(rows(appliedData.items).some((row) => row.id === f.users.id && row.status === f.users.status), 'known synthetic user returned')
    await expect(page.getByTestId('system-users-page').getByRole('row').filter({ hasText: f.users.query })).toHaveCount(1)
    await settle(page)
    expect(counter.requests.length).toBe(1)
    const reset = responseFor(page, '/v1/users')
    await page.getByTestId('user-filter-reset').click()
    const resetResponse = await reset
    const resetData = await data(resetResponse)
    same(query(resetResponse.request()), { page: '1', page_size: '20' }, 'reset omits all filter keys')
    await expect(search).toHaveValue('')
    await expect(page.getByTestId('filter-status')).toContainText('全部状态')
    await expect(page.getByTestId('filter-role')).toContainText('全部角色')
    const returnedUsers = rows(resetData.items)
    requireFact(integer(resetData.total) && returnedUsers.length > 0, 'reset returns real rows/total')
    await expect(page.getByTestId('system-users-page').getByRole('row')).toHaveCount(returnedUsers.length + 1)
    await settle(page)
    expect(counter.requests.length).toBe(2)
    counter.stop()

    const e = f.employee
    const detailPage = await hr.newPage()
    const detailPath = `/v1/employees/${e.id}`
    const contractPath = `/v1/employments/${e.id}/contracts`
    const navigateDated = async (date: string, value: string, reload = false): Promise<void> => {
      const detailResponse = responseFor(detailPage, detailPath)
      const contractResponse = responseFor(detailPage, contractPath)
      if (reload) await detailPage.reload()
      else await detailPage.goto(`/hr/employees/${e.id}?as_of=${date}&tab=contracts`)
      const response = await detailResponse
      requireFact(new URL(response.url()).searchParams.get('as_of') === date, 'dated detail request')
      const employee = await data(response)
      requireFact(employee.employment_id === e.id && employee.person_name === e.syntheticName, 'known employee identity')
      requireFact(record(employee.current_assignment)[e.assignmentField] === value, 'actual dated historical projection')
      const contracts = await data(await contractResponse)
      requireFact(rows(contracts.items).some((contract) => contract.id === e.contractId && contract.contract_no === e.contractNo), 'known contract fixture')
      await expect(detailPage.getByTestId('employee-summary')).toContainText(value)
      await expect(detailPage.getByTestId('employee-summary')).toContainText(e.syntheticName)
      await expect(detailPage.getByTestId('tab-contracts')).toHaveAttribute('aria-selected', 'true')
      await expect(detailPage.getByTestId('tab-contracts-panel')).toContainText(e.contractNo)
      for (const id of ['employee-not-found', 'employee-forbidden', 'tab-forbidden', 'tab-error']) await expect(detailPage.getByTestId(id)).toHaveCount(0)
    }
    await navigateDated(e.dateA, e.valueA)
    await detailPage.getByTestId('tab-overview').click()
    await expect(detailPage.getByTestId('tab-overview')).toHaveAttribute('aria-selected', 'true')
    await detailPage.getByTestId('tab-contracts').click()
    await expect.poll(() => new URL(detailPage.url()).searchParams.get('tab')).toBe('contracts')
    requireFact(new URL(detailPage.url()).searchParams.get('as_of') === e.dateA, 'tab navigation retains date')
    await navigateDated(e.dateA, e.valueA, true)
    await navigateDated(e.dateB, e.valueB)
    const invalidReads = observe(detailPage, detailPath)
    await detailPage.goto(`/hr/employees/${e.id}?as_of=2026-02-30&tab=contracts`)
    await expect(detailPage.getByText('查询日期无效，请使用真实的 YYYY-MM-DD 日期', { exact: true })).toBeVisible()
    await settle(detailPage)
    expect(invalidReads.requests.length).toBe(0)
    invalidReads.stop()
  } finally {
    await admin.close()
    await hr.close()
  }
})

 test('@real remediation CLOSED management payslip server parent and P3/P2 projection', async ({ browser }) => {
  const f = preflight()
  const p = f.payroll
  const positiveContext = await contextFor(browser, p.p3)
  const p2Context = await contextFor(browser, p.p2)
  const noCapContext = await contextFor(browser, p.noCap)
  try {
    await payrollAuthority(positiveContext, p.p3)
    await payrollAuthority(p2Context, p.p2)
    await authority(noCapContext, p.noCap)
    const noCapPermissions = await data(await get(noCapContext, '/v1/me/permissions'))
    requireFact(Array.isArray(noCapPermissions.action_codes) && !noCapPermissions.action_codes.includes('payroll.payslip.read')
      && noCapPermissions.wildcard === false, 'server missing-capability actor')
    const page = await positiveContext.newPage()
    const listPath = '/v1/payroll/management/payslips'
    const detailPath = `${listPath}/${p.slipId}`
    const reads = observe(page, listPath)
    const forbiddenWrites: string[] = []
    for (const context of [positiveContext, p2Context, noCapContext]) {
      context.on('request', (request) => {
        const path = new URL(request.url()).pathname
        if (path.startsWith('/v1/payroll/') && (request.method() !== 'GET' || path.endsWith('/export'))) forbiddenWrites.push(path)
      })
    }
    const candidates = ['PUBLISHED', 'PAID', 'CLOSED'].map((status) => page.waitForResponse((response) =>
      matches(response.request(), '/v1/payroll/runs') && new URL(response.url()).searchParams.get('status') === status))
    await page.goto('/payroll?tab=payslips')
    const candidateResponses = await Promise.all(candidates)
    for (const response of candidateResponses) {
      const payload = await data(response)
      const params = query(response.request())
      requireFact(params.page === '1' && params.page_size === '100', 'run candidates pagination')
      if (params.status === 'CLOSED') {
        requireFact(rows(payload.items).some((run) => run.id === p.runId && run.status === 'CLOSED'
          && run.period === p.period && run.employee_count === p.employeeCount), 'required CLOSED run candidate')
      }
    }
    await expect(page.getByTestId('payroll-tab-payslips')).toHaveAttribute('aria-selected', 'true')
    const filters = page.getByTestId('payroll-payslip-filters')
    const submit = filters.getByRole('button', { name: '查询', exact: true })
    await expect(submit).toBeEnabled()
    await settle(page)
    expect(reads.requests.length).toBe(0)
    await page.getByTestId('payroll-payslip-period').locator('input').fill(p.period)
    await submit.click()
    await expect(page.getByText('请选择工资批次', { exact: true })).toBeVisible()
    await expect(page.getByTestId('payroll-payslip-open-run')).toBeDisabled()
    // Export is optional by authority; if rendered it must not be enabled.
    expect(await page.getByTestId('payroll-payslip-export').and(page.locator(':enabled')).count()).toBe(0)
    await settle(page)
    expect(reads.requests.length).toBe(0)
    await page.getByTestId('payroll-payslip-run').getByRole('combobox').click()
    await page.getByRole('option', { name: `${p.period} · 批次 #${p.runId} · ${p.employeeCount} 人`, exact: true }).click()
    const list = responseFor(page, listPath)
    await submit.click()
    const listResponse = await list
    same(query(listResponse.request()), { run_id: String(p.runId), period: p.period }, 'management list is anchored to required run')
    const summary = rows((await data(listResponse)).items).find((row) => row.id === p.slipId)
    requireFact(summary !== undefined, 'known published payslip in anchored list')
    const assertSummary = (row: Row): void => {
      requireFact(row.id === p.slipId && row.run_id === p.runId && row.employment_id === p.employmentId
        && row.period === p.period && row.published_at === p.publishedAt, 'owned payslip persisted parent/subject/publication')
    }
    assertSummary(summary)
    for (const key of ['gross_cents', 'deductions_cents', 'net_cents'] as const) {
      requireFact(integer(summary[key]) && summary[key] === p[key], 'P3 persisted summary money')
    }
    await settle(page)
    expect(reads.requests.length).toBe(1)
    const target = page.getByTestId('payroll-payslip-table').getByRole('row')
      .filter({ hasText: `批次 #${p.runId}` }).filter({ hasText: `员工 #${p.employmentId}` })
    await expect(target).toHaveCount(1)
    const detailResponse = responseFor(page, detailPath)
    await target.getByRole('button', { name: '明细', exact: true }).click()
    const detail = await data(await detailResponse)
    assertSummary(detail)
    const positiveLines = rows(detail.lines)
    requireFact(positiveLines.length === p.lines.length && positiveLines.length > 0, 'nonempty immutable line count')
    for (let i = 0; i < p.lines.length; i += 1) {
      const expected = p.lines[i]!
      const actual = positiveLines[i]!
      for (const [key, value] of Object.entries(expected)) requireFact(actual[key] === value, 'P3 exact persisted line metadata and money')
      requireFact(integer(actual.rate_scaled) && integer(actual.amount_cents), 'P3 line integer wire types')
    }
    await expect(page.getByTestId('payroll-payslip-lines')).toContainText(p.lines[0]!.item_code)
    // Owned request with BOTH forged anchors must still use the persisted parent.
    const forgedOwned = await data(await get(positiveContext, `${detailPath}?run_id=${p.foreignRunId}&resolved_payslip_run=${p.foreignRunId}`))
    assertSummary(forgedOwned)
    const p2List = await data(await get(p2Context, `${listPath}?run_id=${p.runId}&period=${p.period}`))
    const p2Summary = rows(p2List.items).find((row) => row.id === p.slipId)
    requireFact(p2Summary !== undefined, 'same-run P2 member has nonempty owned summary')
    const p2Detail = await data(await get(p2Context, detailPath))
    assertSummary(p2Summary); assertSummary(p2Detail)
    for (const row of [p2Summary, p2Detail]) {
      for (const key of ['gross_cents', 'deductions_cents', 'net_cents']) requireFact(!Object.hasOwn(row, key), 'P2 summary money omitted, not placeholder')
    }
    const p2Lines = rows(p2Detail.lines)
    requireFact(p2Lines.length === positiveLines.length && p2Lines.length > 0, 'P2 retains nonempty underlying lines')
    for (let i = 0; i < p2Lines.length; i += 1) {
      const line = p2Lines[i]!
      requireFact(!Object.hasOwn(line, 'rate_scaled') && !Object.hasOwn(line, 'amount_cents'), 'P2 line monetary keys omitted')
      for (const key of ['item_code', 'category', 'quantity_scaled', 'unit', 'taxable', 'source_type', 'source_id']) {
        requireFact(line[key] === positiveLines[i]![key], 'P2 stable nonmonetary line metadata')
      }
    }
    const foreign = await get(positiveContext, `${listPath}/${p.foreignSlipId}?run_id=${p.runId}&resolved_payslip_run=${p.runId}`)
    expect(foreign.status()).toBe(404)
    requireFact(record(await foreign.json()).code === 'NOT_FOUND', 'foreign scope fixed404 contract')
    const denied = await data(await get(noCapContext, detailPath), 403)
    requireFact(denied.reason === 'CAPABILITY_DENIED', 'fixed missing-capability denial')
    // Close only the detail drawer, then exercise the actual reset control.
    await page.getByTestId('payroll-payslip-detail').getByRole('button', { name: '关闭此对话框', exact: true }).click()
    await filters.getByRole('button', { name: '重置', exact: true }).click()
    await expect(page.getByTestId('payroll-payslip-period').locator('input')).toHaveValue('')
    await expect(page.getByTestId('payroll-payslip-run').getByRole('combobox')).toHaveValue('')
    await submit.click()
    await expect(page.getByText('请选择工资批次', { exact: true })).toBeVisible()
    await expect(page.getByTestId('payroll-payslip-open-run')).toBeDisabled()
    await settle(page)
    expect(reads.requests.length).toBe(1)
    expect(forbiddenWrites.length).toBe(0)
    reads.stop()
  } finally {
    await positiveContext.close(); await p2Context.close(); await noCapContext.close()
  }
})

 test('@real remediation report projection owner history CSV and server quota Blob denial', async ({ browser }) => {
  const f = preflight()
  const r = f.report
  const context = await contextFor(browser, r.actor)
  try {
    await authority(context, r.actor)
    const page = await context.newPage()
    const historyPath = '/v1/reporting/exports'
    const downloadPath = `${historyPath}/${r.job.id}/download`
    const history = (): Promise<Response> => responseFor(page, historyPath)
    const assertHistory = async (response: Response, count: number): Promise<void> => {
      same(query(response.request()), { page: '1', page_size: '50' }, 'owner history pagination')
      const payload = await data(response)
      const jobs = rows(payload.items)
      const matching = jobs.filter((job) => job.reportCode === r.code)
      requireFact(matching.length > 0 && String(matching[0]!.id) === String(r.job.id), 'newest matching owner job in first50')
      requireFact(jobs.filter((job) => job.fileName === r.job.fileName).length === 1, 'unique known filename')
      const job = matching[0]!
      // Never assert/attach the history object or signed downloadUrl.
      requireFact(job.fileName === r.job.fileName && job.status === 'COMPLETED'
        && job.downloadCount === count && job.maxDownloads === 5 && job.expiresAt === r.job.expiresAt, 'server-owned job scalars')
      requireFact(typeof job.expiresAt === 'string' && Date.parse(job.expiresAt) > Date.now(), 'unexpired server artifact')
      requireFact(nonempty(job.downloadUrl), 'server supplied signed download URL')
      requireFact(new URL(job.downloadUrl, f.environment.backendUrl).pathname === downloadPath, 'signed request pathname only')
    }
    const definitionsResponse = responseFor(page, '/v1/reporting/definitions')
    const restored = history()
    await page.goto(`/reports?report=${encodeURIComponent(r.code)}`)
    const definitions = await data(await definitionsResponse)
    requireFact(definitions.partial === false, 'complete report catalog')
    const definition = rows(definitions.items).find((item) => item.code === r.code)
    requireFact(definition !== undefined && definition.description === r.description, 'known catalog description')
    requireFact(rows(definition.fields).some((field) => field.exportable === true), 'actual fields exportable projection')
    requireFact(rows(definition.filters).length === 0, 'approved filter-free definition')
    await assertHistory(await restored, 4)
    const jobUi = page.getByTestId('export-job')
    await expect(jobUi).toContainText(r.job.fileName)
    await expect(jobUi).toContainText('下载 4 / 5')
    const dateInput = page.locator('input[data-testid="report-as-of"]')
    await dateInput.fill(r.date)
    await dateInput.press('Tab')
    const run = responseFor(page, '/v1/reporting/run', 'POST')
    await page.getByTestId('report-run').click()
    const runResponse = await run
    same(runResponse.request().postDataJSON(), { definition_code: r.code, filters: {}, as_of: r.date }, 'exact explicit report request')
    const result = await data(runResponse)
    requireFact(result.definitionCode === r.code && result.as_of === r.date && result.subtitle === definition.description
      && result.partial === false && result.partial_reason === null, 'complete dated report projection')
    const items = rows(result.items)
    const projected = rows(result.rows)
    requireFact(projected.length > 0, 'expected positive nonempty report')
    same(projected, items, 'report rows equal final projected items')
    requireFact(result.totalRows === projected.length, 'report totalRows is row count, not aggregate total')
    requireFact(projected.some((row) => Object.entries(r.expectedRow).every(([key, value]) => row[key] === value)), 'known synthetic projected row')
    const columns = rows(result.columns)
    const chart = rows(result.chart)
    same(chart, r.expectedChart, 'known projected chart facts')
    for (const key of r.forbiddenKeys) {
      requireFact(!columns.some((column) => column.key === key)
        && [...projected, ...items, ...chart].every((row) => !Object.hasOwn(row, key)), 'forbidden projection keys absent')
    }
    await expect(page.getByTestId('report-run-table')).toContainText(r.renderedText)
    for (const id of ['reports-forbidden', 'reports-error', 'report-error', 'report-empty', 'report-partial']) await expect(page.getByTestId(id)).toHaveCount(0)
    const successfulDownload = page.waitForEvent('download')
    const csvResponse = responseFor(page, downloadPath)
    const refreshed = history()
    await page.getByTestId('export-download').click()
    const download = await successfulDownload
    const csv = await csvResponse
    expect(csv.status()).toBe(200)
    requireFact((csv.headers()['content-type'] ?? '').toLowerCase().includes('csv'), 'CSV response media type')
    const csvBytes = await csv.body()
    requireFact(csvBytes.length > 0 && csvBytes.toString('utf8').includes(r.job.expectedCsvText), 'nonempty expected synthetic CSV in memory')
    requireFact(await download.failure() === null, 'one real browser download succeeds')
    await assertHistory(await refreshed, 5)
    await expect(jobUi).toContainText('下载 5 / 5')
    await expect(page.getByTestId('export-download')).toBeEnabled()
    let unexpectedDownloads = 0
    const countDownload = (): void => { unexpectedDownloads += 1 }
    page.on('download', countDownload)
    const quotaResponse = responseFor(page, downloadPath)
    const quotaHistory = history()
    await page.getByTestId('export-download').click()
    const quota = await data(await quotaResponse, 409)
    requireFact(quota.reason === 'EXPORT_DOWNLOAD_LIMIT_REACHED', 'server exact409 quota reason')
    await expect(page.getByTestId('export-denial')).toHaveText('该导出文件已达到下载次数上限。')
    await assertHistory(await quotaHistory, 5)
    await expect(jobUi).toContainText('下载 5 / 5')
    await settle(page)
    expect(unexpectedDownloads).toBe(0)
    page.off('download', countDownload)
    const reloaded = history()
    await page.reload()
    await assertHistory(await reloaded, 5)
    requireFact(new URL(page.url()).searchParams.get('report') === r.code, 'same report route restored')
    await expect(page.getByTestId('export-job')).toContainText(r.job.fileName)
    await expect(page.getByTestId('export-job')).toContainText('下载 5 / 5')
  } finally { await context.close() }
})
