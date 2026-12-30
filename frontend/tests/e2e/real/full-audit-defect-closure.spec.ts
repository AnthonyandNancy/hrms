import { expect, test, type Browser, type BrowserContext, type BrowserContextOptions, type Locator, type Page } from '@playwright/test'
import { createHash, randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { browserFetch, idempotency } from './support/sessionApi'

/** Real native browser evidence. No storageState files, mocked HTTP or traces. */
type EvidenceStatus = 'PASS' | 'FAIL' | 'NOT RUN' | 'BLOCKED'
type Evidence = Record<string, unknown>
type Requirement = { trigger: string; expected: string; browser_fact: string; fixture_loop: string }
type RegistryRow = { bug_id: string; acceptance: string; recipes: Requirement[] }
type ApiResponse = { status: number; body: Record<string, unknown>; provenance?: Evidence; text?: string; headers?: Record<string, unknown> }
type Credentials = { username: string; password: string }
type NativeSession = { context: BrowserContext; page: Page; identity: number; permissions: Evidence; authProvenance?: Evidence; api: (method: string, path: string, data?: unknown, key?: string, options?: Evidence) => Promise<ApiResponse>; verify: () => Promise<NativeSession> }
type RecipeRecord = {
  value: { bug_id: string; recipe_id: string; result: EvidenceStatus; execution_state?: string; execution_run_id?: string; assertions: Evidence[]; associated_regressions: Evidence[]; remaining_criteria: Evidence[]; [key: string]: unknown }
  requirement: Requirement
  required: Set<string>
  started: boolean
  require: (...names: string[]) => RecipeRecord
  check: (name: string, layer: string, expected: unknown, observed: unknown, passes: boolean, provenance?: Evidence) => boolean
  http: (name: string, response: ApiResponse, statuses: number | number[], reason?: string) => boolean
  pending: (code: string, expected?: string) => RecipeRecord
  block: (code: string) => void
  finalize: () => Evidence
}
type OwnerFixture = { id: number; data: Evidence; response: ApiResponse; payload: Evidence }
type SyntheticEmployee = { synthetic: boolean; personId: number; employmentId: number; employeeNo: string; date: string; creation?: Evidence[] }
type ProbeContext = {
  origin: string
  tag: string
  runId: string
  options: Evidence & { credentials?: Record<string, Credentials>; companyTimezone?: string; businessDate?: string; runtimeProject?: string }
  fixtures: Record<string, Record<string, unknown>>
  records: RecipeRecord[]
  sessions: Record<string, NativeSession>
  cache: Map<string, unknown>
  setupProvenance: Evidence[]
  browser?: Browser
  session: (role?: string) => Promise<NativeSession>
  record: (id: string, branch?: number) => RecipeRecord
  today: () => Promise<string>
  close: () => Promise<void>
  create: (route: string, payload: Evidence, names?: string[], role?: string) => Promise<OwnerFixture>
  employee: (label?: string) => Promise<SyntheticEmployee>
  organization: (label?: string, override?: Evidence) => Promise<OwnerFixture>
  position: (label?: string, override?: Evidence) => Promise<OwnerFixture>
  assign: (employee: SyntheticEmployee, label?: string) => Promise<OwnerFixture>
  memo: <T>(name: string, factory: () => Promise<T>) => Promise<T>
  auditCount: (action: string, id: number, actor?: number) => Promise<number>
  requestAudit: (response: ApiResponse, action: string) => Promise<Evidence[]>
  db: { rows: (sql: string, params?: (number | string | null)[]) => Promise<Evidence[]>; count: (table: string, where?: string, params?: (number | string | null)[]) => Promise<number> }
}
type Harness = {
  registry: RegistryRow[]
  handlers: Map<string, RecipeExecutor>
  Prerequisite: new (code: string) => Error & { code: string }
  ProbeContext: new (options: Record<string, unknown>) => ProbeContext
  NativeSession: {
    new (context: BrowserContext, page: Page, origin: string): NativeSession
    prototype: NativeSession
    login: (browser: Browser, origin: string, credentials: Credentials, options?: BrowserContextOptions) => Promise<NativeSession>
  }
  runRecipe: (context: ProbeContext, record: RecipeRecord) => Promise<void>
  evidenceOf: (context: ProbeContext) => Evidence
  hash: (value: unknown) => string
}
type RecipeExecutor = (context: ProbeContext, record: RecipeRecord) => Promise<void>
type Acceptance = { required_names: string[]; required_layers: string[]; required_native: boolean; required_mcp: boolean; applicability_basis: string }
type FixtureManifest = Evidence & {
  schema: string; run_id: string; execution_run_id?: string; source_fingerprint: string
  company_timezone: string; business_date: string; frontend_url: string; backend_url: string
  source_files: { file: string; sha256: string }[]; api_native_recipe_ids: string[]
  acceptance: Record<string, Acceptance>; fixtures?: Record<string, Record<string, unknown>>
  runtime: Evidence & { app_env: string; source_parity_verified: boolean; project: string }
}
const require = createRequire(import.meta.url)
const harness = require('../../../../scripts/audit/run-api-db-probes.cjs') as Harness
const ram = (globalThis as typeof globalThis & { __FACTORYHR_STEP18_RAM__?: Record<string, unknown> }).__FACTORYHR_STEP18_RAM__ ?? {}
const nativeHandlers = new Map<string, RecipeExecutor>()
const recipeExecutors: Record<string, RecipeExecutor> = {}
const acceptance: Record<string, Acceptance> = {}
let context: ProbeContext
let manifest: FixtureManifest | undefined
let restoreLoginSchedule: (() => void) | undefined
const borrowedContexts: BrowserContext[] = []
const selectedRecipes = process.env.HRMS_R34_RECIPE_IDS ? JSON.parse(process.env.HRMS_R34_RECIPE_IDS) as string[] : undefined

function register(ids: string[], handler: RecipeExecutor, branch = 1): void {
  for (const id of ids) nativeHandlers.set(id + '/' + branch, handler)
}
function registerApi(ids: string[], handler: RecipeExecutor, branch = 1): void {
  for (const id of ids) recipeExecutors[id + '/' + branch] = handler
}
function registerAcceptance(ids: string[], requirement: Acceptance): void {
  for (const id of ids) {
    if (acceptance[id]) throw new Error('DUPLICATE_ACCEPTANCE_RECIPE')
    acceptance[id] = requirement
  }
}
function dataOf(response: ApiResponse): Evidence {
  const data = response.body.data
  return data !== null && typeof data === 'object' && !Array.isArray(data) ? data as Evidence : {}
}
function listOf(response: ApiResponse): Evidence[] {
  if (Array.isArray(response.body.data)) return response.body.data as Evidence[]
  const data = dataOf(response)
  for (const name of ['items', 'rows', 'candidates', 'contracts', 'requests', 'plans', 'sessions', 'enrollments', 'roles', 'events']) {
    if (Array.isArray(data[name])) return data[name] as Evidence[]
  }
  return []
}
function reasonOf(response: ApiResponse): unknown {
  const data = dataOf(response)
  const error = response.body.error as Evidence | undefined
  const details = error?.details as Evidence | undefined
  return data.reason ?? details?.reason ?? error?.reason ?? (response.body.details as Evidence | undefined)?.reason ?? response.body.reason ?? null
}
function idOf(value: Evidence, names = ['id']): number {
  for (const name of names) { const id = Number(value[name]); if (Number.isSafeInteger(id) && id > 0) return id }
  throw new Error('OWNER_RESPONSE_ID_MISSING')
}
const shiftDate = (date: string, days: number): string => new Date(Date.parse(date + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10)
const hash = (value: unknown): string => harness.hash(value)
function same(record: RecipeRecord, name: string, layer: string, expected: unknown, observed: unknown, provenance?: Evidence): boolean {
  record.require(name)
  return record.check(name, layer, expected, observed, hash(expected) === hash(observed), provenance)
}
function positiveOrStop(record: RecipeRecord, name: string, response: ApiResponse, statuses: number | number[] = [200, 201]): void {
  record.require(name)
  if (!record.http(name, response, statuses)) throw new Error('OWNING_API_ASSERTION_FAILED')
}
async function zeroSuccessAudit(context: ProbeContext, record: RecipeRecord, name: string, response: ApiResponse, action: string): Promise<void> {
  same(record, name, 'downstream', 0, (await context.requestAudit(response, action)).length, response.provenance)
}
async function unchangedCount(context: ProbeContext, record: RecipeRecord, name: string, before: number, table: string, where?: string, params?: (number | string)[]): Promise<void> {
  same(record, name, 'owner_db', before, await context.db.count(table, where, params))
}
async function unusedId(context: ProbeContext, table: string): Promise<number> {
  if (!/^[a-z_]+$/.test(table)) throw new Error('INVALID_OWNER_TABLE')
  return Number((await context.db.rows('SELECT COALESCE(MAX(id), 0) AS n FROM ' + table))[0]?.n) + 100_000
}
function errorFields(response: ApiResponse): Evidence {
  const error = response.body.error as Evidence | undefined
  const details = error?.details as Evidence | undefined
  const fields = dataOf(response).fields ?? details?.fields ?? response.body.fields
  return fields !== null && typeof fields === 'object' && !Array.isArray(fields) ? fields as Evidence : {}
}
function localInstant(date: string, hour: number, timezone: string): string {
  const nominal = Date.parse(date + 'T' + String(hour).padStart(2, '0') + ':00:00Z')
  const formatter = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
  const parts = Object.fromEntries(formatter.formatToParts(new Date(nominal)).filter(part => part.type !== 'literal').map(part => [part.type, part.value]))
  const wall = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second))
  return new Date(nominal - (wall - nominal)).toISOString()
}
async function provisionActor(context: ProbeContext, label: string, roleCodes: string[], employmentId?: number): Promise<NativeSession> {
  return context.memo('actor:' + label, async () => {
    const username = (context.tag + '_' + label).toLowerCase()
    const password = process.env.HRMS_DEMO_PASSWORD ?? (randomBytes(24).toString('base64url') + '.R34')
    const user = await context.create('/v1/users', { username, display_name: '合成验证 ' + label, password, ...(employmentId === undefined ? {} : { employment_id: employmentId }), reason: 'R34独立管理账号验证' }, ['id'], 'admin')
    const assigned = await r34ReplaceActorRoles(context, user.id, roleCodes, label)
    context.options.credentials = { ...context.options.credentials, [label]: { username, password } }
    context.cache.delete('session:' + label)
    const actor = await context.session(label)
    if (actor.identity !== user.id) r34FixtureFailure('REAL_PROVISIONED_IDENTITY_REQUIRED')
    context.fixtures['actor_' + label] = { synthetic: true, userId: user.id, roleCodes, employmentId: employmentId ?? null, created: user.response.provenance, assigned: assigned.provenance }
    return actor
  })
}

async function r34ReplaceActorRoles(context: ProbeContext, userId: number, roleCodes: string[], label: string, validFrom = new Date().toISOString().slice(0, 10)): Promise<ApiResponse> {
  const grantor = await context.session('installer')
  const current = await grantor.api('GET', '/v1/users/' + userId + '/role-bindings?valid_from=' + validFrom)
  const versions = dataOf(current)
  context.setupProvenance.push({ fixture: 'r34-role-binding-read-' + label, actor_user_id: grantor.identity, target_user_id: userId, valid_from: validFrom, status: current.status, reason: reasonOf(current), provenance: current.provenance })
  if (current.status !== 200 || !Number.isSafeInteger(Number(versions.expected_version)) || !Number.isSafeInteger(Number(versions.catalog_version)) || !Array.isArray(versions.validity_limits)) r34FixtureFailure('CANONICAL_ROLE_BINDING_VERSIONS_REQUIRED')
  const limits = versions.validity_limits as Evidence[]
  const bindings: Evidence[] = []
  for (const roleCode of roleCodes) {
    const limit = limits.find(row => row.role_code === roleCode && row.valid_from === validFrom)
    if (!limit) r34FixtureFailure('CANONICAL_ROLE_VALIDITY_LIMIT_REQUIRED')
    let validTo: string
    if (limit.assignable === true) {
      const maximum = typeof limit.max_valid_to === 'string' ? limit.max_valid_to : null
      if (maximum !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(maximum) || maximum <= validFrom)) r34FixtureFailure('CANONICAL_ROLE_VALIDITY_WINDOW_REQUIRED')
      if (maximum === null && limit.unbounded_allowed !== true) r34FixtureFailure('CANONICAL_ROLE_VALIDITY_COVERAGE_REQUIRED')
      validTo = maximum ?? shiftDate(validFrom, 1)
    } else if (limit.reason === 'ROLE_HAS_NO_GRANTS') {
      const role = (await context.db.rows('SELECT code, status FROM roles WHERE code = ?', [roleCode]))[0]
      const grantCount = await context.db.count('role_capabilities', 'role_code = ?', [roleCode])
      if (role?.status !== 'ACTIVE' || grantCount !== 0) r34FixtureFailure('CANONICAL_ACTIVE_ZERO_CAPABILITY_ROLE_REQUIRED')
      validTo = shiftDate(validFrom, 1)
      context.setupProvenance.push({ fixture: 'r34-zero-capability-role-' + label, role_code: roleCode, status: role.status, capability_count: grantCount, valid_from: validFrom, valid_to: validTo })
    } else {
      context.setupProvenance.push({ fixture: 'r34-unassignable-role-' + label, role_code: roleCode, limit })
      r34FixtureFailure('CANONICAL_ROLE_VALIDITY_COVERAGE_REQUIRED')
    }
    bindings.push({ role_code: roleCode, valid_from: validFrom, valid_to: validTo })
  }
  const assigned = await grantor.api('PUT', '/v1/users/' + userId + '/role-bindings', { expected_version: Number(versions.expected_version), catalog_version: Number(versions.catalog_version), bindings, reason: 'R34独立角色按正式有效期上限绑定' }, idempotency('r34-bind-' + label))
  const proof = { synthetic: true, grantorUserId: grantor.identity, userId, bindings, limits: limits.filter(limit => roleCodes.includes(String(limit.role_code))), status: assigned.status, reason: reasonOf(assigned), read: current.provenance, assigned: assigned.provenance }
  context.fixtures['r34_role_binding_' + label] = proof
  context.setupProvenance.push({ fixture: 'r34-role-binding-' + label, ...proof })
  if (assigned.status !== 200) r34FixtureFailure('CANONICAL_ROLE_BINDING_REQUIRED')
  return assigned
}

function runOwnerCli(context: ProbeContext, phpSource: string, input: Evidence = {}): Evidence {
  const container = process.env.HRMS_PROBE_DB_CONTAINER
  const project = context.options.runtimeProject
  if (!container || !/^[a-zA-Z0-9_.-]+$/.test(container) || !project || !manifest?.runtime.source_parity_verified) throw new Error('VERIFIED_OWNED_RUNTIME_REQUIRED')
  const owner = execFileSync('docker', ['inspect', '--format', '{{index .Config.Labels "com.docker.compose.project"}}', container], { encoding: 'utf8', windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }).trim()
  if (owner !== project) throw new Error('OWNED_RUNTIME_PROJECT_REQUIRED')
  try {
    const output = execFileSync('docker', ['exec', '-w', '/var/www/html/backend', '-i', container, 'php', '-r', phpSource], { input: JSON.stringify(input), encoding: 'utf8', windowsHide: true, timeout: 30_000, stdio: ['pipe', 'pipe', 'pipe'] })
    const value = JSON.parse(output) as Evidence
    return { exit: 0, ...value, runtime_project: project, source_fingerprint: manifest.source_fingerprint }
  } catch (error) {
    const status = (error as { status?: number }).status
    return { exit: Number.isInteger(status) ? status : -1, failure: 'OWNING_CLI_FAILED_REDACTED', runtime_project: project, source_fingerprint: manifest.source_fingerprint }
  }
}

const R34_LOGIN_WINDOW_MS = 62_000
const R34_LOGIN_SPACING_MS = 13_000
const R34_LOGIN_RETRIES = 2
const R34_SELECTED_RECIPE_TIMEOUT_MS = 180_000 + R34_LOGIN_WINDOW_MS + 20 * R34_LOGIN_SPACING_MS + R34_LOGIN_RETRIES * R34_LOGIN_WINDOW_MS
type R34LoginObservation = { status: number; request_id: string | null; retry_after: string | null; observed_at_utc: string }
async function r34WaitUntil(readyAt: number, isOpen: () => boolean): Promise<void> {
  while (Date.now() < readyAt) {
    if (!isOpen()) r34FixtureFailure('R34_LOGIN_SCHEDULE_CLOSED')
    await new Promise<void>(resolve => setTimeout(resolve, Math.min(1_000, readyAt - Date.now())))
  }
  if (!isOpen()) r34FixtureFailure('R34_LOGIN_SCHEDULE_CLOSED')
}
function r34LoginRetryDelay(value: string | null): number {
  if (value === null) return R34_LOGIN_WINDOW_MS
  const seconds = /^[0-9]+$/.test(value) ? Number(value) : NaN
  const requested = Number.isFinite(seconds) ? seconds * 1_000 : Date.parse(value) - Date.now()
  return Number.isFinite(requested) ? Math.max(R34_LOGIN_WINDOW_MS, requested + 2_000) : R34_LOGIN_WINDOW_MS
}
function r34InstallLoginSchedule(probe: ProbeContext): () => void {
  const originalLogin = harness.NativeSession.login
  const originalApi = harness.NativeSession.prototype.api
  const originalSession = probe.session
  let open = true
  let queue = Promise.resolve()
  let readyAt = Date.now() + R34_LOGIN_WINDOW_MS
  let observation: R34LoginObservation | undefined
  const observedLogin = (): R34LoginObservation | undefined => observation
  const attemptTimes: number[] = []
  // The route limiter shares an IP window across usernames. Keep every real
  // attempt and Retry-After; the original transport still authenticates users.
  harness.NativeSession.prototype.api = async function (this: NativeSession, method, path, data, key, options) {
    if (method !== 'POST' || new URL(path, probe.origin).pathname !== '/v1/auth/login') return originalApi.call(this, method, path, data, key, options)
    let responseHeaders: Record<string, string> = {}
    const listener = (response: Awaited<ReturnType<Page['waitForResponse']>>) => {
      if (response.request().method() === 'POST' && new URL(response.url()).pathname === '/v1/auth/login') responseHeaders = response.headers()
    }
    this.page.on('response', listener)
    try {
      const response = await originalApi.call(this, method, path, data, key, options)
      observation = { status: response.status, request_id: responseHeaders['x-request-id'] ?? null, retry_after: responseHeaders['retry-after'] ?? null, observed_at_utc: new Date().toISOString() }
      return response
    } finally { this.page.off('response', listener) }
  }
  harness.NativeSession.login = (browser, origin, credentials, options) => {
    const pending = queue.then(async () => {
      for (let attempt = 0; attempt <= R34_LOGIN_RETRIES; attempt++) {
        while (attemptTimes.length && Date.now() - (attemptTimes[0] ?? Date.now()) >= R34_LOGIN_WINDOW_MS) attemptTimes.shift()
        const oldest = attemptTimes[0]
        const permittedAt = attemptTimes.length >= 5 && oldest !== undefined ? Math.max(readyAt, oldest + R34_LOGIN_WINDOW_MS) : readyAt
        await r34WaitUntil(permittedAt, () => open)
        observation = undefined
        attemptTimes.push(Date.now())
        const attemptedAt = new Date().toISOString()
        try {
          const session = await originalLogin.call(harness.NativeSession, browser, origin, credentials, options)
          session.context.setDefaultTimeout(15_000)
          session.context.setDefaultNavigationTimeout(30_000)
          return session
        } catch (error) {
          const response = observedLogin()
          if (response?.status !== 429 || attempt === R34_LOGIN_RETRIES) throw error
          readyAt = Math.max(readyAt, Date.now() + r34LoginRetryDelay(response.retry_after))
        } finally {
          readyAt = Math.max(readyAt, Date.now() + R34_LOGIN_SPACING_MS)
          probe.setupProvenance.push({ fixture: 'r34-shared-login-schedule', run_id: probe.runId, origin, method: 'POST', path: '/v1/auth/login', attempt: attempt + 1, attempted_at_utc: attemptedAt, ...(observedLogin() ?? { status: null, transport_response: 'NOT OBSERVED' }), source_fingerprint: manifest?.source_fingerprint })
        }
      }
      return r34FixtureFailure('R34_LOGIN_RETRY_BUDGET_EXHAUSTED')
    })
    queue = pending.then(() => undefined, () => undefined)
    return pending
  }
  probe.session = async role => {
    const label = 'session:' + (role ?? String(probe.options.actorRole ?? 'hr'))
    const pending = originalSession.call(probe, role)
    const cached = probe.cache.get(label)
    try { return await pending } catch (error) {
      if (probe.cache.get(label) === cached) probe.cache.delete(label)
      throw error
    }
  }
  return () => {
    open = false
    harness.NativeSession.login = originalLogin
    harness.NativeSession.prototype.api = originalApi
    probe.session = originalSession
  }
}

async function visible(locator: Locator): Promise<boolean> {
  return await locator.count() > 0 && await locator.first().isVisible()
}

function finishBrowser(record: RecipeRecord, passed: boolean, observed: unknown): void {
  record.require('original-browser-criterion')
  record.check('original-browser-criterion', 'browser', record.requirement.browser_fact, observed, passed)
  record.value.remaining_criteria = record.value.remaining_criteria.filter(item => item.code !== 'BROWSER_CRITERION_NOT_EXECUTED')
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: 15_000 })
  await page.evaluate(async () => { await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))) })
}

async function drawerGeometry(dialog: Locator) {
  return dialog.evaluate(root => {
    const element = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)
    const fields = Array.from(root.querySelectorAll<HTMLElement>('.business-field'))
    const checkbox = element<HTMLElement>('[data-testid="compensation-pending"]')
    const label = checkbox?.querySelector<HTMLElement>('.el-checkbox__label')
    const owner = checkbox?.closest<HTMLElement>('.business-field')
    const help = owner?.querySelector<HTMLElement>('.business-field__help')
    const form = element<HTMLElement>('[data-testid="employee-drawer-form"]')
    const body = element<HTMLElement>('.form-drawer__body')
    const salary = element<HTMLElement>('[data-testid="employee-salary-yuan"]')
    const salaryOwner = salary?.closest<HTMLElement>('.business-field')
    if (!checkbox || !label || !owner || !help || !form || !body) throw new Error('REAL_EMPLOYEE_CONTROLS_REQUIRED')
    const rect = (node: Element) => {
      const box = node.getBoundingClientRect()
      return { top: box.top, right: box.right, bottom: box.bottom, left: box.left, width: box.width, height: box.height }
    }
    const contains = (outer: Element, inner: Element) => {
      const a = outer.getBoundingClientRect(); const b = inner.getBoundingClientRect()
      return b.left >= a.left - .5 && b.right <= a.right + .5 && b.top >= a.top - .5 && b.bottom <= a.bottom + .5
    }
    const intersects = (left: Element, right: Element) => {
      const a = left.getBoundingClientRect(); const b = right.getBoundingClientRect()
      return Math.min(a.right, b.right) - Math.max(a.left, b.left) > .5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > .5
    }
    const groups = Array.from(root.querySelectorAll<HTMLElement>('.employee-drawer__group'))
    const columns = groups.map(group => {
      const boxes = Array.from(group.querySelectorAll<HTMLElement>(':scope > .business-field')).map(node => node.getBoundingClientRect())
      const first = Math.min(...boxes.map(box => box.top))
      return new Set(boxes.filter(box => Math.abs(box.top - first) < 1).map(box => Math.round(box.left))).size
    })
    const peers = fields.flatMap(field => {
      const name = field.querySelector<HTMLElement>('.el-form-item__label')
      const content = field.querySelector<HTMLElement>('.el-form-item__content')
      const controls = content ? Array.from(content.children).filter((node): node is HTMLElement => node instanceof HTMLElement && !node.classList.contains('el-form-item__error')) : []
      return [...(name ? [name] : []), ...controls]
    })
    const errors = Array.from(root.querySelectorAll<HTMLElement>('.business-field .el-form-item__error')).map(error => {
      const field = error.closest<HTMLElement>('.business-field')
      return { text: error.textContent?.trim() ?? '', insideOwner: Boolean(field && contains(field, error)), collisions: peers.filter(peer => intersects(error, peer)).length, position: getComputedStyle(error).position, rect: rect(error) }
    })
    return {
      form: rect(form), drawer: rect(root), viewportWidth: innerWidth, containerType: getComputedStyle(form).containerType,
      columns, label: label.textContent?.trim(), help: help.textContent?.trim(),
      labelRect: rect(label), ownerRect: rect(owner), checkboxRect: rect(checkbox), helpRect: rect(help), salaryRect: salaryOwner ? rect(salaryOwner) : null,
      containment: { label: contains(owner, label), checkbox: contains(owner, checkbox), labelInCheckbox: contains(checkbox, label), help: contains(owner, help), helpAfterCheckbox: help.getBoundingClientRect().top >= checkbox.getBoundingClientRect().bottom - .5, salary: salary && salaryOwner ? contains(salaryOwner, salary) : null },
      intersections: { labelSalary: salaryOwner ? intersects(label, salaryOwner) : null, checkboxSalary: salaryOwner ? intersects(checkbox, salaryOwner) : null, helpSalary: salaryOwner ? intersects(help, salaryOwner) : null },
      helpPosition: getComputedStyle(help).position, errors,
      overflow: { body: body.scrollWidth > body.clientWidth, form: form.scrollWidth > form.clientWidth, fields: groups.some(group => group.scrollWidth > group.clientWidth), owner: owner.scrollWidth > owner.clientWidth, checkbox: checkbox.scrollWidth > checkbox.clientWidth, label: label.scrollWidth > label.clientWidth, help: help.scrollWidth > help.clientWidth, document: document.documentElement.scrollWidth > document.documentElement.clientWidth },
      wholeDrawerVisible: root.getBoundingClientRect().left >= -.5 && root.getBoundingClientRect().right <= innerWidth + .5,
    }
  })
}


register(['BUG-0226'], async (context, record) => {
  const actor = await context.session('admin'); const page = actor.page
  await page.goto(context.origin + '/hr/employees'); await page.getByTestId('employee-create').click()
  const dialog = page.getByRole('dialog', { name: '新建员工' }); const picker = dialog.getByTestId('employee-department')
  await expect(dialog).toBeVisible(); const label = await picker.textContent()
  record.require('initial-no-raw-foreign-key', 'real-lazy-directory', 'selected-native-label')
  record.check('initial-no-raw-foreign-key', 'browser', 'Explicit unselected compact picker', { unselected: label?.includes('搜索并选择部门') === true, rawIdOnly: /^\s*\d+\s*$/.test(label ?? '') }, label?.includes('搜索并选择部门') === true && !/^\s*\d+\s*$/.test(label ?? ''))
  const fixture = context.fixtures.nativeDepartment
  if (!fixture?.synthetic || typeof fixture.name !== 'string' || typeof fixture.id !== 'number') { record.block('KNOWN_SYNTHETIC_NATIVE_DEPARTMENT_REQUIRED'); return }
  const responsePromise = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/departments' && response.request().method() === 'GET')
  await picker.getByRole('combobox').click(); const response = await responsePromise
  record.check('real-lazy-directory', 'browser', 200, response.status(), response.status() === 200)
  const item = page.getByTestId('department-option-' + fixture.id); await expect(item).toBeVisible(); await item.click()
  const selected = await picker.textContent(); record.check('selected-native-label', 'browser', 'Known synthetic department display name', { selectedLabel: selected?.includes(fixture.name) === true }, selected?.includes(fixture.name) === true)
  record.pending('NATIVE_PENDING_ONBOARDING_AND_APPROVED_EFFECT_NOT_EXECUTED', 'Select position and independent manager, submit valid synthetic command, decide through lawful approver, then read exact employee/assignment.')
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
})


register(['BUG-0007', 'BUG-0088'], async (context, record) => {
  const browser = ram.browser as Browser | undefined
  if (!browser) { record.block('INDEPENDENT_NATIVE_LOGIN_BROWSER_REQUIRED'); return }
  const nativeContext = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai' }); const page = await nativeContext.newPage()
  try {
    await page.goto(context.origin + '/login'); await settle(page)
    const password = page.locator('input[type="password"]'); await expect(password).toBeVisible()
    if (record.value.bug_id === 'BUG-0088') {
      const toggle = page.getByRole('button', { name: /显示密码|隐藏密码/ }); await expect(toggle).toBeVisible(); await password.fill('SYNTHETIC_INVALID_PASSWORD')
      let posts = 0; const listener = (request: { method: () => string; url: () => string }) => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/v1/auth/login') posts++ }; page.on('request', listener)
      await toggle.focus(); await expect(toggle).toBeFocused(); await toggle.press('Enter'); const revealed = page.locator('input[autocomplete="current-password"]'); const valueAfterEnter = await revealed.inputValue(); await toggle.press('Space'); const valueAfterSpace = await page.locator('input[type="password"]').inputValue()
      record.require('accessible-password-toggle', 'toggle-zero-post'); record.check('accessible-password-toggle', 'browser', 'Tab-focusable native button retains value on Enter/Space', { preservedOnEnter: valueAfterEnter === 'SYNTHETIC_INVALID_PASSWORD', preservedOnSpace: valueAfterSpace === 'SYNTHETIC_INVALID_PASSWORD' }, valueAfterEnter === 'SYNTHETIC_INVALID_PASSWORD' && valueAfterSpace === 'SYNTHETIC_INVALID_PASSWORD'); record.check('toggle-zero-post', 'browser', 0, posts, posts === 0); page.off('request', listener)
      await page.locator('#login-username').fill('synthetic.keyboard')
      await page.locator('#login-password').fill('short12')
      let validationPosts = 0
      const validationListener = (request: { method: () => string; url: () => string }) => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/v1/auth/login') validationPosts++ }
      page.on('request', validationListener)
      try {
        await page.getByRole('button', { name: '登录', exact: true }).click()
        const input = page.locator('#login-password'); const error = page.locator('#login-password-error')
        await expect(error).toBeVisible(); await expect(error).toContainText('密码至少 8 位')
        const association = await input.getAttribute('aria-describedby'); const invalid = await input.getAttribute('aria-invalid')
        record.require('short-password-error-associated', 'short-password-zero-post')
        record.check('short-password-error-associated', 'browser', 'Visible own short-password error with aria-invalid and aria-describedby', { invalid, association, errorCount: await error.count() }, invalid === 'true' && (association ?? '').split(/\s+/).includes('login-password-error') && await error.count() === 1)
        record.check('short-password-zero-post', 'browser', 0, validationPosts, validationPosts === 0)
        finishBrowser(record, true, { keyboard: 'Enter/Space', inputErrorAssociated: true, loginPosts: validationPosts })
      } finally { page.off('request', validationListener) }
    } else {
      const username = process.env.HRMS_DEMO_HR
      if (!username) { record.block('SYNTHETIC_LOGIN_USERNAME_REQUIRED'); return }
      const actor = await context.session('hr'); const before = await context.db.count('sessions', 'user_id = ? AND revoked_at IS NULL', [actor.identity])
      await page.locator('#login-username').fill(username); await page.locator('#login-password').fill('SYNTHETIC_INVALID_PASSWORD')
      const responsePromise = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/auth/login' && response.request().method() === 'POST')
      await page.getByRole('button', { name: '登录', exact: true }).click(); const response = await responsePromise
      const result: ApiResponse = { status: response.status(), body: await response.json() as Record<string, unknown>, provenance: { method: 'POST', path: '/v1/auth/login', status: response.status(), request_id: response.headers()['x-request-id'] ?? null, anonymous: true, at_utc: new Date().toISOString() } }; record.http('wrong-password-contract-401', result, 401)
      const body = result.body; const error = body.error as Record<string, unknown> | undefined
      record.check('wrong-password-safe-envelope', 'negative_api', 'Stable code/message/request_id', { codePresent: typeof (error?.code ?? body.code) === 'string', messagePresent: typeof (error?.message ?? body.message) === 'string', requestPresent: typeof (error?.request_id ?? body.request_id) === 'string' }, typeof (error?.code ?? body.code) === 'string' && typeof (error?.message ?? body.message) === 'string' && typeof (error?.request_id ?? body.request_id) === 'string')
      const alert = page.locator('.login-card__alert'); await expect(alert).toBeVisible(); await expect(alert).toContainText('账号或密码错误'); const copy = await alert.textContent()
      const unchanged = await context.db.count('sessions', 'user_id = ? AND revoked_at IS NULL', [actor.identity]); const kept = await page.locator('#login-username').inputValue() === username && await page.locator('#login-password').inputValue() === 'SYNTHETIC_INVALID_PASSWORD'
      record.require('native-chinese-error', 'bad-password-zero-session')
      record.check('native-chinese-error', 'browser', 'Readable Chinese error, fields retained, no Axios English', { localized: copy?.includes('账号或密码错误') === true, technicalText: /Axios|Request failed|status code/i.test(copy ?? ''), fieldsRetained: kept }, copy?.includes('账号或密码错误') === true && !/Axios|Request failed|status code/i.test(copy ?? '') && kept)
      record.check('bad-password-zero-session', 'owner_db', before, unchanged, before === unchanged)
      const credentials = ram.credentials as Record<string, { username: string; password: string }> | undefined; const password = credentials?.hr?.password
      if (typeof password !== 'string') { record.block('RAM_NATIVE_VALID_PASSWORD_REQUIRED'); return }
      await page.locator('#login-password').fill(password); const validPromise = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/auth/login' && response.request().method() === 'POST')
      await page.getByRole('button', { name: '登录', exact: true }).click(); const valid = await validPromise
      record.http('native-valid-login-200', { status: valid.status(), body: {} }, 200)
      try {
        await expect(page).not.toHaveURL(/\/login(?:\?|$)/); const me = await browserFetch(page, 'GET', '/v1/me'); const data = me.body.data as Record<string, unknown>
        const permissions = await browserFetch(page, 'GET', '/v1/me/permissions'); record.require('native-valid-permissions-200'); record.http('native-valid-permissions-200', permissions, 200)
        record.require('native-valid-real-identity'); record.check('native-valid-real-identity', 'positive_api', actor.identity, Number(data?.id), me.status === 200 && Number(data?.id) === actor.identity)
        finishBrowser(record, true, { localizedError: true, fieldsRetained: kept, badAttemptSessionsDelta: unchanged - before, validLogin: valid.status(), actualActor: Number(data?.id), grantedLanding: new URL(page.url()).pathname })
      } finally {
        const logout = await browserFetch(page, 'POST', '/v1/auth/logout', {}, idempotency('native-login-logout')); const me = await browserFetch(page, 'GET', '/v1/me')
        record.require('native-own-login-revoked'); record.check('native-own-login-revoked', 'negative_api', { logout: 200, me: 401 }, { logout: logout.status, me: me.status }, logout.status === 200 && me.status === 401)
      }
      record.pending('INDEPENDENT_LIMITER_AND_FORMAL_UI_REQUEST_ID_NOT_EXECUTED', 'Preserve original readable error and API request_id. Native global limiter boundary belongs to an independent lawful scenario; formal extra UI request_id requirement needs original-report disposition.')
    }
  } finally { await nativeContext.close() }
})

/* R34 IAM REPORTING ENGAGEMENT START */
type R34RoleDefinition = {
  pages: string[]
  capabilities: { capability: string; anchor_type: string; anchor_mode?: string; anchor_key?: string; anchor_id?: number; field_profile: string }[]
  ui_permissions: { permission_key: string; operations: string[] }[]
}
const R34_API_NATIVE_LAYERS = ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser']
const R34_IAM_ACCEPTANCE: Record<string, Acceptance> = {
  'BUG-0167/1': {
    required_names: ['real-manager-managed-authority', 'real-direct-and-unrelated-subjects', 'manager-dashboard-200', 'manager-dashboard-exact-scope', 'manager-report-200', 'manager-report-exact-scope', 'manager-report-as-of-source-hash', 'manager-report-owner-metadata', 'no-read-dashboard-403', 'no-read-report-403', 'no-read-zero-report-runs', 'no-read-zero-success-audit', 'manager-native-dashboard', 'manager-native-report', 'outside-subject-excluded', 'original-browser-criterion'],
    required_layers: R34_API_NATIVE_LAYERS, required_native: true, required_mcp: true,
    applicability_basis: 'Real LINE_MANAGER, explicitly linked management actor and actual direct A/unrelated B; native dashboard/report with the same dated scope. Page/UI alone does not authorize report reads.',
  },
  'BUG-0188/1': {
    required_names: ['real-daily-subscription-created', 'real-recipient-scoped-authority', 'same-source-owned-cli-provenance', 'due-minus-one-zero-occurrence', 'due-exactly-one-occurrence', 'real-redis-worker-completed', 'scheduled-run-owner-metadata', 'scheduled-run-exact-filters-as-of', 'scheduled-notification-identifier-only', 'actual-provider-delivery-state', 'repeated-due-zero-extra-occurrence-run', 'paused-before-due-zero-occurrence', 'deleted-before-due-zero-occurrence', 'grant-loss-failed-occurrence-zero-runs', 'grant-loss-zero-notification', 'recipient-execution-200', 'outsider-execution-denied', 'recipient-native-execution-banner', 'native-rerun-new-id-current-scope', 'original-browser-criterion'],
    required_layers: R34_API_NATIVE_LAYERS, required_native: true, required_mcp: true,
    applicability_basis: 'DETERMINISTIC_CLOCK_REAL_MYSQL_REDIS_HTTP: existing one-shot due command alone binds FrozenClock; production HTTP/worker remain SystemClock. Execution metadata and current native rebuilt rows are distinct.',
  },
  'BUG-0193/1': {
    required_names: ['real-approved-published-notice', 'real-frozen-audience', 'before-expiry-remind-200', 'before-expiry-exact-unread-recipients', 'before-expiry-replay-identical', 'before-expiry-replay-zero-extra-delivery', 'natural-expiry-utc-owner-proof', 'expired-remind-409-notice-expired', 'expired-zero-reminders', 'expired-zero-notifications', 'expired-zero-outbox', 'expired-zero-success-audit', 'expired-recipient-link-denied', 'expired-native-placeholder-safe', 'expired-native-no-body', 'original-browser-criterion'],
    required_layers: R34_API_NATIVE_LAYERS, required_native: true, required_mcp: true,
    applicability_basis: 'Owning API approval/publication and natural expiresAt; actual NoticesPage and invalid notification link. The absent native reminder control remains a separate historical NOT RUN criterion.',
  },
  'BUG-0209/1': {
    required_names: ['auditor-real-read', 'auditor-no-export-authority', 'auditor-no-key-export-403', 'auditor-key-export-403', 'auditor-zero-export-audit', 'auditor-zero-sensitive-audit', 'authorized-company-authority', 'authorized-missing-key-422', 'missing-key-zero-export-audit', 'missing-key-zero-sensitive-audit', 'authorized-export-200', 'authorized-fields-exact', 'authorized-row-keys-exact', 'authorized-request-ids-exact', 'authorized-one-export-audit', 'authorized-one-sensitive-audit', 'same-key-replay-200', 'same-key-replay-identical-data', 'replay-zero-extra-export-audit', 'replay-zero-extra-sensitive-audit', 'changed-payload-same-key-409', 'conflict-zero-export-audit', 'conflict-zero-sensitive-audit', 'field-tamper-422', 'field-tamper-zero-export-audit', 'field-tamper-zero-sensitive-audit', 'auditor-native-read-without-export', 'authorized-native-export-result', 'original-browser-criterion'],
    required_layers: R34_API_NATIVE_LAYERS, required_native: true, required_mcp: true,
    applicability_basis: 'Real AUDITOR read without export and separate COMPANY P2 exporter; actual canonical SystemAuditPage summary. Product fields/rows are checked; count/hash are evidence, not invented product receipt/download fields.',
  },
  'BUG-0210/1': {
    required_names: ['canonical-company-profile', 'canonical-day-bounds', 'canonical-list-page-one', 'canonical-list-page-two', 'canonical-list-exact-ids-total', 'canonical-export-exact-request-ids', 'canonical-only-from-exact-ids', 'canonical-only-to-exact-ids', 'canonical-next-day-exclusion', 'canonical-invalid-range-422', 'canonical-read-zero-auth-event-writes', 'executed-microsecond-dst-feature-proof', 'canonical-native-day-request', 'canonical-native-day-rows', 'original-browser-criterion'],
    required_layers: R34_API_NATIVE_LAYERS, required_native: true, required_mcp: true,
    applicability_basis: 'Canonical SystemAuditPage /v1/audit/events, actual company timezone and exact real event IDs. Current executed microsecond/DST Feature evidence is additionally required; old /auth/events unconsumed date parameters stay associated NOT RUN.',
  },
  'BUG-0211/1': {
    required_names: ['real-valid-unread-read-invalid-fixtures', 'caller-api-inbox-exact-identities', 'invalid-api-payload-redacted', 'valid-read-200', 'valid-read-replay-stable-read-at', 'invalid-mark-read-404', 'outsider-mark-read-404', 'invalid-read-at-preserved', 'other-user-read-at-preserved', 'native-unread-exact-valid-unread-ids', 'native-unread-count-exact', 'native-invalid-no-unread-style', 'native-read-all-exact-request-ids', 'native-read-all-only-valid-read-at-delta', 'native-all-invalid-placeholder-retained', 'native-invalid-no-body-or-mark-action', 'original-browser-criterion'],
    required_layers: R34_API_NATIVE_LAYERS, required_native: true, required_mcp: true,
    applicability_basis: 'Canonical inbox API returns the complete caller array; native unread filter/count/bulk commands use valid && !read. Invalid read_at and other-user history stay unchanged; no invented server pagination or per-read audit.',
  },
  'BUG-0225/1': {
    required_names: ['closed-history-preserved', 'native-field-help-error-geometry', 'server-multi-field-422', 'server-validation-error-code', 'server-field-associations', 'server-zero-lifecycle-intent', 'server-zero-person-employment-account', 'server-zero-success-audit-outbox', 'original-browser-criterion'],
    required_layers: ['negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true,
    applicability_basis: 'Preserve historical CLOSED; real malformed server command with known owning organization plus native own-field error/help geometry. No additional product remediation.',
  },
  'BUG-0230/1': {
    required_names: ['real-synthetic-contract-owner', 'real-specialist-current', 'real-specialist-fresh', 'positions-positive-root-and-api', 'movements-positive-root-and-api', 'contracts-positive-root-and-api', 'contract-detail-positive-root-and-api', 'four-page-ui-read-revoked-safe', 'four-page-capability-negative', 'covered-and-outside-object-scope', 'contract-p2-positive-terms', 'contract-p1-no-sensitive-values', 'unauthorized-command-zero-owners', 'unauthorized-command-zero-success-audit', 'unauthorized-command-zero-outbox-effect', 'original-browser-criterion'],
    required_layers: R34_API_NATIVE_LAYERS, required_native: true, required_mcp: true,
    applicability_basis: 'Original four pages include the real contract detail. Existing/new HR_SPECIALIST keep shipped explicit capabilities; independent controlled roles prove UI/capability/object/field dimensions. Old UI-only zero-read-request expectation stays associated NOT RUN.',
  },
  'BUG-0235/1': {
    required_names: ['real-three-unread-notifications', 'single-read-request-key', 'single-read-200', 'single-read-row-and-count', 'single-read-owner-db', 'replay-200', 'replay-replayed-header', 'replay-read-at-stable', 'replay-single-audit', 'mark-all-two-request-keys', 'mark-all-two-200', 'mark-all-owner-db', 'mark-all-single-audits', 'native-unread-zero', 'native-unread-filter-empty', 'original-browser-criterion'],
    required_layers: ['positive_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: false,
    applicability_basis: 'Real browser requests for one single read and two per-item mark-all commands carry immutable notification keys; owner read_at, audit uniqueness and idempotent replay are asserted against the real database.',
  },
  'BUG-0231/1': {
    required_names: ['original-1920-two-states-two-phases', 'original-1440-two-states-two-phases', 'original-640-two-states-two-phases', 'original-focus-scroll-save-cancel-reopen', 'empty-submit-zero-post', 'drawer-zero-person-employment', 'drawer-zero-lifecycle-case-account', 'drawer-zero-success-audit-outbox', 'original-browser-criterion'],
    required_layers: ['owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true,
    applicability_basis: 'Native invalid form intentionally sends no owning command; 1920/1440/640, both compensation states and pre/post validation. 375 whole-drawer clipping is associated LIMITATION, not original acceptance.',
  },
}
for (const [recipeId, requirements] of Object.entries(R34_IAM_ACCEPTANCE)) registerAcceptance([recipeId], requirements)

async function r34CreateRole(context: ProbeContext, label: string, definition: R34RoleDefinition): Promise<string> {
  return context.memo('r34-role:' + label + ':' + hash(definition), async () => {
    const admin = await context.session('installer')
    const code = (context.tag + '_' + label).toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 64)
    const created = await admin.api('POST', '/v1/roles', { code, name: '合成验收 ' + label, purpose: 'R34独立授权边界合成验收角色', status: 'ACTIVE', capabilities: [] }, idempotency('r34-role-' + label))
    context.setupProvenance.push({ fixture: 'r34-role-create-' + label, status: created.status, reason: reasonOf(created), provenance: created.provenance })
    if (created.status !== 201 || dataOf(created).code !== code) r34FixtureFailure('CANONICAL_FRESH_ROLE_CREATE_REQUIRED')
    const current = await admin.api('GET', '/v1/roles/' + code + '/authorization')
    const versions = dataOf(current)
    context.setupProvenance.push({ fixture: 'r34-role-authorization-read-' + label, status: current.status, reason: reasonOf(current), provenance: current.provenance })
    if (current.status !== 200 || !Number.isSafeInteger(Number(versions.version)) || !Number.isSafeInteger(Number(versions.catalog_version))) r34FixtureFailure('CANONICAL_ROLE_AUTHORIZATION_VERSIONS_REQUIRED')
    const published = await admin.api('PUT', '/v1/roles/' + code + '/authorization', { expected_version: Number(versions.version), catalog_version: Number(versions.catalog_version), pages: definition.pages, capabilities: definition.capabilities, ui_permissions: definition.ui_permissions, reason: 'R34合成角色四维独立授权验证' }, idempotency('r34-authorize-' + label))
    context.setupProvenance.push({ fixture: 'r34-role-publication-' + label, status: published.status, reason: reasonOf(published), provenance: published.provenance })
    if (published.status !== 200) r34FixtureFailure('CANONICAL_FRESH_ROLE_PUBLICATION_REQUIRED')
    context.setupProvenance.push({ fixture: 'r34-role-' + label, create: created.provenance, read: current.provenance, publication: published.provenance })
    context.fixtures['r34_role_' + label] = { synthetic: true, code, ...definition, create: created.provenance, publication: published.provenance }
    return code
  })
}
function r34Grant(capability: string, anchor_type = 'COMPANY', field_profile = 'P1_INTERNAL', anchor_id?: number): R34RoleDefinition['capabilities'][number] {
  return { capability, anchor_type, field_profile, ...(anchor_id === undefined ? {} : { anchor_mode: 'FIXED', anchor_id }) }
}
async function r34Actor(context: ProbeContext, label: string, roles: string[], employmentId?: number): Promise<NativeSession> {
  if (!process.env.HRMS_DEMO_PASSWORD || process.env.HRMS_DEMO_PASSWORD.length < 12) throw new Error('R34_MCP_SYNTHETIC_CREDENTIAL_ENV_REQUIRED')
  return provisionActor(context, label, roles, employmentId)
}
function r34Object(value: unknown): Evidence {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Evidence : {}
}
function r34IamRequired<T>(value: T | null | undefined, code: string): T {
  if (value === null || value === undefined) r34FixtureFailure(code)
  return value
}
function r34Associated(record: RecipeRecord, code: string, basis: string): void {
  record.value.associated_regressions.push({ code, result: 'NOT RUN', original_browser_criterion: record.requirement.browser_fact, basis })
}
function r34NativeDone(record: RecipeRecord, passed: boolean, observed: Evidence): void {
  const requirement = r34IamRequired(R34_IAM_ACCEPTANCE[record.value.recipe_id], 'R34_IAM_ACCEPTANCE_REQUIRED')
  record.check('original-browser-criterion', 'browser', requirement.applicability_basis, observed, passed)
  record.value.remaining_criteria = record.value.remaining_criteria.filter(item => item.code !== 'BROWSER_CRITERION_NOT_EXECUTED')
}
type R34NativeResponse = Awaited<ReturnType<Page['waitForResponse']>>
async function r34NativeResponse(context: ProbeContext, actor: NativeSession, response: R34NativeResponse): Promise<ApiResponse> {
  let body: Evidence = {}
  try { body = r34Object(await response.json()) } catch { body = {} }
  const headers = response.headers()
  return { status: response.status(), body, provenance: { run_id: context.runId, actor_user_id: actor.identity, request_id: headers['x-request-id'] ?? null, method: response.request().method(), path: new URL(response.url()).pathname, recorded_at_utc: new Date().toISOString(), source_fingerprint: manifest?.source_fingerprint } }
}
async function r34Counts(context: ProbeContext, tables: string[]): Promise<Record<string, number>> {
  return Object.fromEntries(await Promise.all(tables.map(async table => [table, await context.db.count(table)] as const)))
}
async function r34AuditCounts(context: ProbeContext, actor: number): Promise<{ exported: number; sensitive: number }> {
  return {
    exported: await context.db.count('audit_events', 'actor_user_id = ? AND action = ?', [actor, 'iam.audit.exported']),
    sensitive: await context.db.count('audit_events', 'actor_user_id = ? AND action = ?', [actor, 'sensitive_field_access']),
  }
}
async function r34AuditFixture(context: ProbeContext) {
  return context.memo('r34-audit-fixtures', async () => {
    const auditor = await r34Actor(context, 'r34auditor', ['AUDITOR'])
    const exporterRole = await r34CreateRole(context, 'AUDIT_EXPORTER', { pages: ['system-audit'], capabilities: [r34Grant('iam.audit.read', 'COMPANY', 'P2_SENSITIVE'), r34Grant('iam.audit.export', 'COMPANY', 'P2_SENSITIVE')], ui_permissions: [{ permission_key: 'platform.audit', operations: ['read', 'export'] }] })
    const exporter = await r34Actor(context, 'r34exporter', [exporterRole])
    let target = await r34Actor(context, 'r34auditevents', [])
    for (let index = 0; index < 2; index++) {
      const logout = await target.api('POST', '/v1/auth/logout', {}, idempotency('r34-event-logout-' + index))
      if (logout.status !== 200) throw new Error('REAL_SYNTHETIC_AUDIT_EVENTS_REQUIRED')
      context.cache.delete('session:r34auditevents')
      target = await context.session('r34auditevents')
    }
    const day = await context.today()
    context.fixtures.r34Audit = { synthetic: true, auditorId: auditor.identity, exporterId: exporter.identity, eventSubjectId: target.identity, day, timezone: context.options.companyTimezone, nativePath: '/system/audit' }
    return { auditor, exporter, target, day }
  })
}
function r34Has(actor: NativeSession, capability: string): boolean {
  const grants = actor.permissions.grants
  return Array.isArray(grants) && grants.some(grant => grant === capability || r34Object(grant).capability === capability)
}
function r34Ui(actor: NativeSession, permission: string): string[] {
  const permissions = actor.permissions.ui_business_permissions
  const operations = Array.isArray(permissions) ? r34Object(permissions.find(row => r34Object(row).permission_key === permission)).operations : undefined
  return Array.isArray(operations) ? operations.filter((operation): operation is string => typeof operation === 'string') : []
}
function r34RoleCodes(permissions: Evidence): string[] {
  return Array.isArray(permissions.roles) ? permissions.roles.map(role => String(r34Object(role).code)) : []
}
registerApi(['BUG-0209'], async (context, record) => {
  const { auditor, exporter, target, day } = await r34AuditFixture(context)
  const auditFixture = r34IamRequired(context.fixtures.r34Audit, 'R34_AUDIT_FIXTURE_REQUIRED')
  const fields = ['event_type', 'result', 'user_id', 'request_id', 'occurred_at']
  const payload = { fields, actor: String(target.identity), from: day, to: day }
  const read = await auditor.api('GET', '/v1/audit/events?actor=' + target.identity + '&from=' + day + '&to=' + day)
  positiveOrStop(record, 'auditor-real-read', read)
  const bindings = await context.db.rows('SELECT ur.role_code, ur.state, ur.revoked_at, ur.auth_version, u.auth_version AS current_auth_version FROM user_roles ur JOIN users u ON u.id = ur.user_id WHERE ur.user_id = ? AND ur.state = ? AND ur.revoked_at IS NULL', [auditor.identity, 'ACTIVE'])
  const active = bindings.filter(row => Number(row.auth_version) === Number(row.current_auth_version)).map(row => row.role_code)
  record.check('auditor-no-export-authority', 'owner_db', { roles: ['AUDITOR'], read: true, export: false }, { roles: active, read: r34Has(auditor, 'iam.audit.read'), export: r34Has(auditor, 'iam.audit.export') }, hash(active) === hash(['AUDITOR']) && r34Has(auditor, 'iam.audit.read') && !r34Has(auditor, 'iam.audit.export'), auditor.authProvenance)
  const auditorBefore = await r34AuditCounts(context, auditor.identity)
  record.http('auditor-no-key-export-403', await auditor.api('POST', '/v1/audit/events/export', payload), 403)
  record.http('auditor-key-export-403', await auditor.api('POST', '/v1/audit/events/export', payload, idempotency('r34-auditor-export')), 403)
  const auditorAfter = await r34AuditCounts(context, auditor.identity)
  same(record, 'auditor-zero-export-audit', 'downstream', auditorBefore.exported, auditorAfter.exported)
  same(record, 'auditor-zero-sensitive-audit', 'downstream', auditorBefore.sensitive, auditorAfter.sensitive)
  const exporterRoleFixture = r34IamRequired(context.fixtures.r34_role_AUDIT_EXPORTER, 'R34_AUDIT_EXPORTER_ROLE_FIXTURE_REQUIRED')
  const exporterRole = exporterRoleFixture.code
  if (typeof exporterRole !== 'string' || exporterRole === '') r34FixtureFailure('R34_AUDIT_EXPORTER_ROLE_CODE_REQUIRED')
  const grants = await context.db.rows('SELECT capability_code, anchor_type, field_profile FROM role_capabilities WHERE role_code = ? ORDER BY capability_code', [exporterRole])
  record.check('authorized-company-authority', 'owner_db', 'Explicit COMPANY P2 read/export plus actual session grants', { grants, read: r34Has(exporter, 'iam.audit.read'), export: r34Has(exporter, 'iam.audit.export') }, grants.length === 2 && grants.every(row => row.anchor_type === 'COMPANY' && row.field_profile === 'P2_SENSITIVE') && r34Has(exporter, 'iam.audit.read') && r34Has(exporter, 'iam.audit.export'), exporter.authProvenance)
  const before = await r34AuditCounts(context, exporter.identity)
  const missing = await exporter.api('POST', '/v1/audit/events/export', payload)
  record.http('authorized-missing-key-422', missing, 422)
  const afterMissing = await r34AuditCounts(context, exporter.identity)
  same(record, 'missing-key-zero-export-audit', 'downstream', before.exported, afterMissing.exported)
  same(record, 'missing-key-zero-sensitive-audit', 'downstream', before.sensitive, afterMissing.sensitive)
  const commandKey = idempotency('r34-audit-export')
  const legal = await exporter.api('POST', '/v1/audit/events/export', payload, commandKey)
  positiveOrStop(record, 'authorized-export-200', legal)
  same(record, 'authorized-fields-exact', 'positive_api', fields, dataOf(legal).fields, legal.provenance)
  const rows = listOf(legal)
  record.check('authorized-row-keys-exact', 'positive_api', fields.slice().sort(), { count: rows.length, keys: rows.map(row => Object.keys(row).sort()) }, rows.length > 0 && rows.every(row => hash(Object.keys(row).sort()) === hash(fields.slice().sort())), legal.provenance)
  const timezone = String(context.options.companyTimezone)
  const lower = localInstant(day, 0, timezone).slice(0, 23).replace('T', ' ')
  const upper = localInstant(shiftDate(day, 1), 0, timezone).slice(0, 23).replace('T', ' ')
  const owner = await context.db.rows('SELECT id, request_id FROM auth_events WHERE user_id = ? AND occurred_at >= ? AND occurred_at < ? ORDER BY id DESC', [target.identity, lower, upper])
  same(record, 'authorized-request-ids-exact', 'owner_db', owner.map(row => row.request_id), rows.map(row => row.request_id), legal.provenance)
  const afterLegal = await r34AuditCounts(context, exporter.identity)
  same(record, 'authorized-one-export-audit', 'downstream', before.exported + 1, afterLegal.exported)
  const sensitive = await context.requestAudit(legal, 'sensitive_field_access')
  const metadata = sensitive.map(row => r34Object(typeof row.metadata_json === 'string' ? JSON.parse(row.metadata_json) : row.metadata_json))
  const firstMetadata = r34IamRequired(metadata[0], 'R34_AUDIT_EXPORT_SENSITIVE_METADATA_REQUIRED')
  record.check('authorized-one-sensitive-audit', 'downstream', 'One field-name-only iam.audit.export / AUDIT_EXPORT audit', { delta: afterLegal.sensitive - before.sensitive, metadata }, afterLegal.sensitive === before.sensitive + 1 && sensitive.length === 1 && firstMetadata.capability === 'iam.audit.export' && firstMetadata.purpose === 'AUDIT_EXPORT' && hash(firstMetadata.fields) === hash(fields) && !Object.hasOwn(firstMetadata, 'rows'), legal.provenance)
  const replay = await exporter.api('POST', '/v1/audit/events/export', payload, commandKey)
  record.http('same-key-replay-200', replay, 200)
  same(record, 'same-key-replay-identical-data', 'positive_api', dataOf(legal), dataOf(replay), replay.provenance)
  const afterReplay = await r34AuditCounts(context, exporter.identity)
  same(record, 'replay-zero-extra-export-audit', 'downstream', afterLegal.exported, afterReplay.exported)
  same(record, 'replay-zero-extra-sensitive-audit', 'downstream', afterLegal.sensitive, afterReplay.sensitive)
  const conflict = await exporter.api('POST', '/v1/audit/events/export', { ...payload, result: 'DENIED' }, commandKey)
  record.http('changed-payload-same-key-409', conflict, 409)
  const afterConflict = await r34AuditCounts(context, exporter.identity)
  same(record, 'conflict-zero-export-audit', 'downstream', afterReplay.exported, afterConflict.exported)
  same(record, 'conflict-zero-sensitive-audit', 'downstream', afterReplay.sensitive, afterConflict.sensitive)
  const tampered = await exporter.api('POST', '/v1/audit/events/export', { ...payload, fields: ['undocumented_sensitive_value'] }, idempotency('r34-audit-field-tamper'))
  record.http('field-tamper-422', tampered, 422)
  const afterTamper = await r34AuditCounts(context, exporter.identity)
  same(record, 'field-tamper-zero-export-audit', 'downstream', afterConflict.exported, afterTamper.exported)
  same(record, 'field-tamper-zero-sensitive-audit', 'downstream', afterConflict.sensitive, afterTamper.sensitive)
  auditFixture.exportRequestIds = owner.map(row => row.request_id)
  auditFixture.exportEvidence = { row_count: rows.length, sha256: hash(dataOf(legal)), provenance: legal.provenance }
  r34Associated(record, 'MFA_ENABLED_GUARD_NOT_RUN', 'This run retains the existing MFA middleware; enabled-MFA enrollment/step-up has not been exercised by these actors.')
})
register(['BUG-0209'], async (context, record) => {
  const { auditor, exporter } = await r34AuditFixture(context)
  const auditFixture = r34IamRequired(context.fixtures.r34Audit, 'R34_AUDIT_FIXTURE_REQUIRED')
  await auditor.page.goto(context.origin + '/system/audit'); await settle(auditor.page)
  const readOnly = await visible(auditor.page.getByTestId('audit-table')) && !await visible(auditor.page.getByTestId('audit-export'))
  record.check('auditor-native-read-without-export', 'browser', 'Actual audit table and no export control', { table: await visible(auditor.page.getByTestId('audit-table')), export: await visible(auditor.page.getByTestId('audit-export')) }, readOnly, auditor.authProvenance)
  await exporter.page.goto(context.origin + '/system/audit'); await settle(exporter.page)
  await exporter.page.locator('input[data-testid="audit-filter-actor"]').first().fill(String(auditFixture.eventSubjectId))
  const responsePromise = exporter.page.waitForResponse(response => new URL(response.url()).pathname === '/v1/audit/events/export' && response.request().method() === 'POST'); void responsePromise.catch(() => undefined);
  await exporter.page.getByTestId('audit-export').click()
  const response = await r34NativeResponse(context, exporter, await responsePromise)
  const data = dataOf(response)
  const rows = listOf(response)
  await expect(exporter.page.getByTestId('audit-export-message')).toBeVisible()
  const message = await exporter.page.getByTestId('audit-export-message').textContent()
  const exported = response.status === 200 && hash(data.fields) === hash(['event_type', 'result', 'user_id', 'request_id', 'occurred_at']) && hash(rows.map(row => row.request_id)) === hash(auditFixture.exportRequestIds) && message?.includes(String(rows.length)) === true
  record.check('authorized-native-export-result', 'browser', 'Real UI export response fields/rows and displayed count', { status: response.status, fields: data.fields, row_count: rows.length, request_ids: rows.map(row => row.request_id), message, sha256: hash(data) }, exported, response.provenance)
  r34Associated(record, 'LEGACY_FILE_DOWNLOAD_CRITERION_NOT_RUN', 'SystemAuditPage currently displays the actual fields/rows export summary; no product file-download interface or receipt is present.')
  r34NativeDone(record, readOnly && exported, { readOnly, exported, canonicalPath: '/system/audit', actorId: exporter.identity })
})
registerApi(['BUG-0210'], async (context, record) => {
  const { exporter, target, day } = await r34AuditFixture(context)
  const auditFixture = r34IamRequired(context.fixtures.r34Audit, 'R34_AUDIT_FIXTURE_REQUIRED')
  const me = await exporter.api('GET', '/v1/me')
  const timezone = String(dataOf(me).tenant_timezone ?? '')
  same(record, 'canonical-company-profile', 'owner_db', { timezone: context.options.companyTimezone, day: manifest?.business_date }, { timezone, day }, me.provenance)
  const from = localInstant(day, 0, timezone)
  const to = localInstant(shiftDate(day, 1), 0, timezone)
  record.check('canonical-day-bounds', 'owner_db', 'Actual company local [D00:00,nextD00:00) mapped to UTC', { timezone, from, to, durationHours: (Date.parse(to) - Date.parse(from)) / 3_600_000 }, timezone !== '' && Date.parse(from) < Date.parse(to) && manifest?.company_timezone === timezone, me.provenance)
  const before = await context.db.count('auth_events', 'user_id = ?', [target.identity])
  const lower = from.slice(0, 23).replace('T', ' '); const upper = to.slice(0, 23).replace('T', ' ')
  const expected = await context.db.rows('SELECT id, request_id FROM auth_events WHERE user_id = ? AND occurred_at >= ? AND occurred_at < ? ORDER BY id DESC', [target.identity, lower, upper])
  const query = 'actor=' + target.identity + '&from=' + day + '&to=' + day
  const one = await exporter.api('GET', '/v1/audit/events?' + query + '&page=1&page_size=2')
  const two = await exporter.api('GET', '/v1/audit/events?' + query + '&page=2&page_size=2')
  positiveOrStop(record, 'canonical-list-page-one', one)
  positiveOrStop(record, 'canonical-list-page-two', two)
  const actual = [...listOf(one), ...listOf(two)]
  const total = Number(dataOf(one).total)
  for (let page = 3; page <= Math.ceil(total / 2); page++) {
    const next = await exporter.api('GET', '/v1/audit/events?' + query + '&page=' + page + '&page_size=2')
    positiveOrStop(record, 'canonical-list-page-' + page, next); actual.push(...listOf(next))
  }
  record.check('canonical-list-exact-ids-total', 'owner_db', { ids: expected.map(row => Number(row.id)), total: expected.length }, { ids: actual.map(row => Number(row.id)), total, secondTotal: dataOf(two).total }, expected.length >= 3 && total === expected.length && Number(dataOf(two).total) === total && hash(actual.map(row => Number(row.id))) === hash(expected.map(row => Number(row.id))), one.provenance)
  const fields = ['event_type', 'result', 'user_id', 'request_id', 'occurred_at']
  const exported = await exporter.api('POST', '/v1/audit/events/export', { actor: String(target.identity), from: day, to: day, fields }, idempotency('r34-date-export'))
  positiveOrStop(record, 'canonical-date-export-200', exported)
  same(record, 'canonical-export-exact-request-ids', 'downstream', expected.map(row => row.request_id), listOf(exported).map(row => row.request_id), exported.provenance)
  for (const [bound, where, parameter, name] of [['from', '>=', lower, 'canonical-only-from-exact-ids'], ['to', '<', upper, 'canonical-only-to-exact-ids']] as const) {
    const owner = await context.db.rows('SELECT id FROM auth_events WHERE user_id = ? AND occurred_at ' + where + ' ? ORDER BY id DESC', [target.identity, parameter])
    const response = await exporter.api('GET', '/v1/audit/events?actor=' + target.identity + '&' + bound + '=' + day + '&page_size=100')
    positiveOrStop(record, name + '-200', response)
    same(record, name, 'owner_db', owner.map(row => Number(row.id)), listOf(response).map(row => Number(row.id)), response.provenance)
  }
  const next = await exporter.api('GET', '/v1/audit/events?actor=' + target.identity + '&from=' + shiftDate(day, 1) + '&to=' + shiftDate(day, 1))
  same(record, 'canonical-next-day-exclusion', 'positive_api', { status: 200, ids: [], total: 0 }, { status: next.status, ids: listOf(next).map(row => row.id), total: Number(dataOf(next).total) }, next.provenance)
  const invalid = await exporter.api('GET', '/v1/audit/events?actor=' + target.identity + '&from=' + shiftDate(day, 1) + '&to=' + day)
  record.http('canonical-invalid-range-422', invalid, 422)
  await unchangedCount(context, record, 'canonical-read-zero-auth-event-writes', before, 'auth_events', 'user_id = ?', [target.identity])
  const proof = r34Object(r34Object(manifest?.feature_proofs).audit_company_day_boundaries)
  const sourceFile = 'backend/tests/Feature/Platform/AuditQueryTest.php'
  const sourceHash = createHash('sha256').update(readFileSync(resolve(process.cwd(), '..', sourceFile))).digest('hex')
  const proofText = JSON.stringify(proof)
  if (proof.exit !== 0 || proof.run_id !== manifest?.run_id || proof.source !== sourceFile || proof.source_sha256 !== sourceHash || !(Number(proof.tests) > 0) || !(Number(proof.assertions) > 0) || typeof proof.log_sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(proof.log_sha256) || !proofText.includes('test_audit_list_and_export_use_company_business_day_boundaries') || !proofText.includes('DST spring forward') || !proofText.includes('DST fall back')) {
    record.pending('CURRENT_EXECUTED_MICROSECOND_DST_FEATURE_PROOF_REQUIRED', 'manifest.feature_proofs.audit_company_day_boundaries must carry the current manifest run, exact source/log SHA256, exit0, actual tests/assertions and all boundary datasets.')
  } else {
    record.check('executed-microsecond-dst-feature-proof', 'downstream', 'Current actually executed half-open microsecond/DST provider', proof, true)
  }
  auditFixture.dateIds = expected.map(row => Number(row.id))
  auditFixture.dateRequestIds = expected.map(row => row.request_id)
  r34Associated(record, 'LEGACY_AUTH_EVENTS_DATE_FILTER_NOT_RUN', 'The original registry names /v1/auth/events, whose current controller does not consume from/to; this recipe exercises the approved canonical /v1/audit/events consumer and keeps the old API discrepancy separate.')
})
register(['BUG-0210'], async (context, record) => {
  const { exporter, target, day } = await r34AuditFixture(context)
  const auditFixture = r34IamRequired(context.fixtures.r34Audit, 'R34_AUDIT_FIXTURE_REQUIRED')
  const ownerIds = auditFixture.dateIds
  const ownerRequestIds = auditFixture.dateRequestIds
  if (!Array.isArray(ownerIds) || !Array.isArray(ownerRequestIds)) r34FixtureFailure('R34_AUDIT_DATE_OWNER_IDENTITIES_REQUIRED')
  const page = exporter.page
  await page.goto(context.origin + '/system/audit'); await settle(page)
  await page.locator('input[data-testid="audit-filter-actor"]').first().fill(String(target.identity))
  for (const testId of ['audit-filter-from', 'audit-filter-to']) { const input = page.locator(`input[data-testid="${testId}"]`).first(); await input.fill(day); await input.press('Tab') }
  const responsePromise = page.waitForResponse(response => { const url = new URL(response.url()); return url.pathname === '/v1/audit/events' && url.searchParams.get('from') === day && url.searchParams.get('to') === day && url.searchParams.get('actor') === String(target.identity) }); void responsePromise.catch(() => undefined);
  await page.getByRole('button', { name: '查询', exact: true }).click()
  const raw = await responsePromise
  const response = await r34NativeResponse(context, exporter, raw)
  const url = new URL(raw.url())
  const requestCorrect = response.status === 200 && url.searchParams.get('from') === day && url.searchParams.get('to') === day && url.searchParams.get('actor') === String(target.identity)
  record.check('canonical-native-day-request', 'browser', 'Real canonical request carries exact company day and synthetic actor', { status: response.status, path: url.pathname, from: url.searchParams.get('from'), to: url.searchParams.get('to'), actor: url.searchParams.get('actor') }, requestCorrect, response.provenance)
  await expect(page.getByTestId('audit-table')).toBeVisible()
  const tableText = await page.getByTestId('audit-table').textContent()
  const ids = listOf(response).map(row => Number(row.id))
  const rowsCorrect = hash(ids) === hash(ownerIds) && ownerRequestIds.every(id => typeof id === 'string' && tableText?.includes(id))
  record.check('canonical-native-day-rows', 'browser', { ids: ownerIds, request_ids: ownerRequestIds }, { ids, total: dataOf(response).total, actualTableRequestIdsPresent: rowsCorrect }, rowsCorrect, response.provenance)
  r34NativeDone(record, requestCorrect && rowsCorrect, { canonicalPath: '/system/audit', requestCorrect, rowsCorrect, actorId: exporter.identity })
})
registerApi(['BUG-0225'], async (context, record) => {
  const actor = await context.session('hr')
  const org = await context.organization('r34_form_validation')
  const asOf = await context.today()
  const employeeNo = context.tag + '_INVALID_0225'
  const before = await r34Counts(context, ['persons', 'employments', 'users', 'lifecycle_intents', 'cases', 'outbox_events'])
  record.check('closed-history-preserved', 'owner_db', 'Historical CLOSED remains; this is independent current regression evidence', { historicalDisposition: 'CLOSED', productChange: false, syntheticOrganizationId: org.id }, org.id > 0)
  const response = await actor.api('POST', '/v1/employees/onboard', { person: { given_name: '合成字段验证', family_name: '' }, employment: { employee_no: employeeNo, hire_date: asOf, employment_type: 'FULL_TIME' }, assignment: { org_unit_id: org.id }, terms: { salary_minor: 0, currency: 'CNY' } }, idempotency('r34-server-validation-0225'))
  record.http('server-multi-field-422', response, 422)
  same(record, 'server-validation-error-code', 'negative_api', 'VALIDATION_FAILED', response.body.code, response.provenance)
  const data = response.body.data
  const dataIsRecord = data !== null && typeof data === 'object' && !Array.isArray(data)
  const fieldValue = dataIsRecord ? (data as Evidence).fields : undefined
  const fieldsAreRecord = fieldValue !== null && typeof fieldValue === 'object' && !Array.isArray(fieldValue)
  const fields = fieldsAreRecord ? fieldValue as Evidence : {}
  record.check('server-field-associations', 'negative_api', ['person.family_name', 'terms.salary_minor'], { fields: Object.keys(fields).sort(), validEmployeeNoRejected: Object.hasOwn(fields, 'employment.employee_no'), validOrganizationRejected: Object.hasOwn(fields, 'assignment.org_unit_id') }, dataIsRecord && fieldsAreRecord && Object.hasOwn(fields, 'person.family_name') && Object.hasOwn(fields, 'terms.salary_minor') && !Object.hasOwn(fields, 'employment.employee_no') && !Object.hasOwn(fields, 'assignment.org_unit_id'), response.provenance)
  const after = await r34Counts(context, Object.keys(before))
  same(record, 'server-zero-lifecycle-intent', 'owner_db', { intents: before.lifecycle_intents, cases: before.cases }, { intents: after.lifecycle_intents, cases: after.cases })
  same(record, 'server-zero-person-employment-account', 'owner_db', { persons: before.persons, employments: before.employments, users: before.users }, { persons: after.persons, employments: after.employments, users: after.users })
  const success = await context.requestAudit(response, 'people.employee.onboarded')
  same(record, 'server-zero-success-audit-outbox', 'downstream', { audit: 0, outbox: before.outbox_events }, { audit: success.length, outbox: after.outbox_events }, response.provenance)
  context.fixtures.r34Form0225 = { synthetic: true, actorId: actor.identity, nativePath: '/hr/employees', organizationId: org.id, employeeNo, response: response.provenance }
})
registerApi(['BUG-0231'], async (context) => {
  const actor = await context.session('hr')
  const before = await r34Counts(context, ['persons', 'employments', 'users', 'lifecycle_intents', 'cases', 'outbox_events'])
  const successfulCommands = await context.db.count('audit_events', 'actor_user_id = ? AND action IN (?, ?, ?)', [actor.identity, 'people.employee.onboarded', 'people.employment.created', 'people.person.created'])
  context.fixtures.r34Form0231 = { synthetic: true, actorId: actor.identity, nativePath: '/hr/employees', before, successfulCommands }
})
function r34GeometryPass(geometry: Awaited<ReturnType<typeof drawerGeometry>>, pending: boolean, width: number): boolean {
  return geometry.label === '薪酬待补（先建立员工，补齐前不能计算工资）'
    && geometry.help?.includes(pending ? 'COMPENSATION_PENDING' : '已确认的工资金额') === true
    && geometry.containerType === 'inline-size' && geometry.form.width <= 759
    && hash(geometry.columns) === hash([1, 1, 1, 1])
    && Object.values(geometry.containment).every(value => value === null || value === true)
    && Object.values(geometry.intersections).every(value => value === null || value === false)
    && geometry.helpPosition === 'static'
    && geometry.errors.every(error => error.insideOwner && error.collisions === 0 && error.position === 'static')
    && Object.entries(geometry.overflow).filter(([name]) => name !== 'document').every(([, overflow]) => !overflow)
    && (width === 375 || !geometry.overflow.document)
}
register(['BUG-0225', 'BUG-0231'], async (context, record) => {
  const actor = await context.session('hr'); const page = actor.page
  const isWholeForm = record.value.bug_id === 'BUG-0231'
  const widths = isWholeForm ? [1920, 1440, 640, 375] : [1920, 640]
  const observed: Evidence[] = []
  let posts = 0; let complete = true; let focused = 0; let cancelled = 0; let reopened = 0
  const listener = (request: { method: () => string; url: () => string }) => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/v1/employees/onboard') posts++ }
  page.on('request', listener)
  try {
    for (const width of widths) {
      await page.setViewportSize({ width, height: width === 1920 ? 1080 : width === 375 ? 812 : 900 })
      await page.goto(context.origin + '/hr/employees'); await expect(page.getByTestId('employee-create')).toBeVisible()
      const states: { pending: boolean; initial: Awaited<ReturnType<typeof drawerGeometry>>; validated: Awaited<ReturnType<typeof drawerGeometry>>; focused: boolean; saveAndCancelVisible: boolean; passes: boolean }[] = []; let widthPasses = true
      for (const pending of [false, true]) {
        await page.getByTestId('employee-create').click()
        const dialog = page.getByRole('dialog', { name: '新建员工' }); await expect(dialog).toBeVisible()
        await expect(dialog.locator('.el-form-item__error')).toHaveCount(0); reopened++
        const checkboxLabel = dialog.getByTestId('compensation-pending')
        const checkbox = checkboxLabel.locator('input[type="checkbox"]')
        await checkboxLabel.scrollIntoViewIfNeeded()
        if (await checkbox.isChecked() !== pending) await checkboxLabel.click()
        await checkbox.focus()
        await expect(checkbox).toBeFocused(); await expect(checkbox).toBeChecked({ checked: pending }); focused++
        await expect(dialog.getByTestId('employee-salary-yuan')).toHaveCount(pending ? 0 : 1)
        await settle(page); const initial = await drawerGeometry(dialog)
        const save = dialog.getByRole('button', { name: '保存', exact: true }); const cancel = dialog.getByRole('button', { name: '取消', exact: true })
        if (width !== 375) { await expect(save).toBeInViewport({ ratio: 1 }); await expect(cancel).toBeInViewport({ ratio: 1 }) }
        await save.click(); await expect(dialog.getByTestId('employee-drawer-error')).toContainText('请检查标记的字段')
        await expect(dialog.locator('.el-form-item__error')).toHaveCount(pending ? 4 : 5)
        await checkbox.scrollIntoViewIfNeeded(); await settle(page); const validated = await drawerGeometry(dialog)
        const valid = r34GeometryPass(initial, pending, width) && r34GeometryPass(validated, pending, width) && validated.errors.length === (pending ? 4 : 5)
        states.push({ pending, initial, validated, focused: true, saveAndCancelVisible: width !== 375, passes: valid })
        widthPasses &&= valid
        await cancel.click(); await expect(dialog).toBeHidden(); cancelled++
      }
      observed.push({ width, states, passes: widthPasses })
      if (width === 375) {
        const state = r34IamRequired(states[1], 'R34_DRAWER_PENDING_GEOMETRY_REQUIRED')
        const validated = state.validated
        record.value.associated_regressions.push({ code: 'PREEXISTING_WHOLE_640_DRAWER_AT_375', result: validated.wholeDrawerVisible ? 'PASS' : 'LIMITATION', observed: { localGeometryPasses: widthPasses, wholeDrawerVisible: validated.wholeDrawerVisible, drawer: validated.drawer, viewportWidth: width }, basis: '375 is associated; original 1920/1440/640 acceptance remains independent.' })
      } else {
        complete &&= widthPasses
        if (isWholeForm) record.check('original-' + width + '-two-states-two-phases', 'browser', 'Both compensation states before and after validation, own-field normal-flow geometry', { width, states }, widthPasses)
      }
    }
    same(record, 'empty-submit-zero-post', 'browser', 0, posts)
    if (isWholeForm) {
      const formFixture = r34IamRequired(context.fixtures.r34Form0231, 'R34_DRAWER_OWNER_BASELINE_REQUIRED')
      record.check('original-focus-scroll-save-cancel-reopen', 'browser', 'Real focus/scroll/save/cancel/reopen at all original viewports', { focused, cancelled, reopened, originalViewports: [1920, 1440, 640] }, focused === 8 && cancelled === 8 && reopened === 8)
      const before = r34Object(formFixture.before)
      const after = await r34Counts(context, ['persons', 'employments', 'users', 'lifecycle_intents', 'cases', 'outbox_events'])
      same(record, 'drawer-zero-person-employment', 'owner_db', { persons: before.persons, employments: before.employments }, { persons: after.persons, employments: after.employments })
      same(record, 'drawer-zero-lifecycle-case-account', 'owner_db', { intents: before.lifecycle_intents, cases: before.cases, users: before.users }, { intents: after.lifecycle_intents, cases: after.cases, users: after.users })
      const successfulCommands = await context.db.count('audit_events', 'actor_user_id = ? AND action IN (?, ?, ?)', [actor.identity, 'people.employee.onboarded', 'people.employment.created', 'people.person.created'])
      same(record, 'drawer-zero-success-audit-outbox', 'downstream', { audit: formFixture.successfulCommands, outbox: before.outbox_events }, { audit: successfulCommands, outbox: after.outbox_events })
    } else {
      record.check('native-field-help-error-geometry', 'browser', '1920/640 own-field errors/help, no peer collisions and repeated reopen', { observed, focused, cancelled, reopened }, complete && focused === 4 && cancelled === 4 && reopened === 4)
    }
    r34NativeDone(record, complete && posts === 0, { actorId: actor.identity, nativePath: '/hr/employees', originalViewports: isWholeForm ? [1920, 1440, 640] : [1920, 640], observed, posts })
  } finally { page.off('request', listener); await page.setViewportSize({ width: 1440, height: 900 }) }
})
async function r34IamFixtures(context: ProbeContext) {
  return context.memo('r34-specialist-fixtures', async () => {
    const current = await context.session('specialist')
    const day = await context.today()
    const utcDay = new Date().toISOString().slice(0, 10)
    const subjectFrom = utcDay < day ? utcDay : day
    const subjectTo = shiftDate(utcDay > day ? utcDay : day, 180)
    const orgA = 1
    const me = await current.api('GET', '/v1/me')
    const currentMe = dataOf(me)
    if (me.status !== 200 || Number(currentMe.id) !== current.identity || !Array.isArray(currentMe.roles) || !currentMe.roles.includes('HR_SPECIALIST')) r34FixtureFailure('CURRENT_SYNTHETIC_SPECIALIST_IDENTITY_REQUIRED')
    const permissions = await current.api('GET', '/v1/me/permissions')
    const projected = dataOf(permissions)
    if (permissions.status !== 200 || !r34RoleCodes(projected).includes('HR_SPECIALIST')) r34FixtureFailure('CURRENT_SPECIALIST_ROLE_PROJECTION_REQUIRED')
    const fixedReads = ['org.position.read', 'org.tree.read', 'org.unit.read', 'people.employee.read', 'lifecycle.case.read', 'workflow.case.read', 'people.contract.read']
    const grants = Array.isArray(projected.grants) ? projected.grants.map(r34Object) : []
    const presetGrants = await context.db.rows('SELECT capability_code, anchor_type, anchor_mode, anchor_id, field_profile FROM role_capabilities WHERE role_code = ? AND capability_code IN (' + fixedReads.map(() => '?').join(',') + ')', ['HR_SPECIALIST', ...fixedReads])
    if (!fixedReads.every(capability => grants.some(grant => grant.capability === capability && grant.anchor_type === 'ORG_SUBTREE' && Number(grant.anchor_id) === orgA) && presetGrants.some(grant => grant.capability_code === capability && grant.anchor_type === 'ORG_SUBTREE' && grant.anchor_mode === 'FIXED' && Number(grant.anchor_id) === orgA))) r34FixtureFailure('CURRENT_SPECIALIST_FIXED_ROOT_SCOPE_REQUIRED')
    const createSubject = async (label: string): Promise<SyntheticEmployee> => {
      const employeeNo = context.tag + '_' + label
      const person = await context.create('/v1/persons', { legal_name: '合成探针 ' + employeeNo })
      const employment = await context.create('/v1/employments', { person_id: person.id, employee_no: employeeNo, employment_type: 'FULL_TIME', status: 'ACTIVE', valid_from: subjectFrom, hire_date: subjectFrom, seniority_start_date: subjectFrom }, ['employment_id'])
      const subject: SyntheticEmployee = { synthetic: true, personId: person.id, employmentId: employment.id, employeeNo, date: subjectFrom, creation: [r34IamRequired(person.response.provenance, 'IAM_PERSON_PROVENANCE_REQUIRED'), r34IamRequired(employment.response.provenance, 'IAM_EMPLOYMENT_PROVENANCE_REQUIRED')] }
      context.fixtures[label] = { ...subject, utcDay, businessDay: day, subjectFrom, subjectTo }
      return subject
    }
    const orgB = await context.organization('r34_iam_outside', { parent_id: null })
    const positionA = await context.position('r34_iam_inside', { org_unit_id: orgA, valid_from: subjectFrom, valid_to: subjectTo })
    const positionB = await context.position('r34_iam_outside', { org_unit_id: orgB.id, valid_from: subjectFrom, valid_to: subjectTo })
    const subjectA = await createSubject('r34_iam_subject_a')
    const subjectB = await createSubject('r34_iam_subject_b')
    const actorEmployment = await createSubject('r34_iam_new_specialist')
    for (const [employee, org, position] of [[subjectA, orgA, positionA.id], [subjectB, orgB.id, positionB.id], [actorEmployment, orgA, positionA.id]] as const) {
      await context.create('/v1/employments/' + employee.employmentId + '/assignments', { org_unit_id: org, position_id: position, assignment_type: 'PRIMARY', is_primary: true, valid_from: subjectFrom, valid_to: subjectTo })
    }
    const terms = 'R34合成敏感合同条款 ' + context.tag
    const contractA = await context.create('/v1/employments/' + subjectA.employmentId + '/contracts', { contract_no: context.tag + '_IAM_A', contract_type: 'FIXED_TERM', start_date: day, end_date: shiftDate(day, 300), status: 'ACTIVE', terms_summary: terms, agreed_salary_cents: 1234500, agreed_currency: 'CNY', reason: 'R34合成合同详情授权验证' })
    const contractB = await context.create('/v1/employments/' + subjectB.employmentId + '/contracts', { contract_no: context.tag + '_IAM_B', contract_type: 'FIXED_TERM', start_date: day, end_date: shiftDate(day, 300), status: 'ACTIVE', terms_summary: terms + '范围外', agreed_salary_cents: 2345600, agreed_currency: 'CNY', reason: 'R34合成范围外合同验证' })
    const fresh = await r34Actor(context, 'r34specialistnew', ['HR_SPECIALIST'], actorEmployment.employmentId)
    const pages = ['hr-positions', 'hr-movements', 'hr-contracts', 'hr-contracts-by-id']
    const ui: [string, string, string, string] = ['people.position', 'people.movement', 'people.contract', 'people.contract.detail']
    const capabilities = ['org.position.read', 'org.unit.read', 'people.employee.read', 'lifecycle.case.read', 'workflow.case.read', 'people.contract.read']
    const definition = (profile: string): R34RoleDefinition => ({ pages, capabilities: capabilities.map(capability => r34Grant(capability, 'ORG_SUBTREE', capability === 'people.contract.read' ? profile : 'P1_INTERNAL', orgA)), ui_permissions: ui.map(permission_key => ({ permission_key, operations: ['read'] })) })
    const scopedP2Role = await r34CreateRole(context, 'IAM_SCOPED_P2', definition('P2_SENSITIVE'))
    const scopedP1Role = await r34CreateRole(context, 'IAM_SCOPED_P1', definition('P1_INTERNAL'))
    const scopedP2 = await r34Actor(context, 'r34scopep2', [scopedP2Role])
    const scopedP1 = await r34Actor(context, 'r34scopep1', [scopedP1Role])
    const noRead: NativeSession[] = []
    for (const [index, permissionKey] of ui.entries()) {
      const base = definition('P2_SENSITIVE')
      const code = await r34CreateRole(context, 'IAM_NO_UI_' + index, { ...base, ui_permissions: base.ui_permissions.filter(permission => permission.permission_key !== permissionKey) })
      noRead.push(await r34Actor(context, 'r34noui' + index, [code]))
    }
    const noCapabilityRole = await r34CreateRole(context, 'IAM_NO_CAPABILITY', { pages, capabilities: [], ui_permissions: ui.map(permission_key => ({ permission_key, operations: ['read'] })) })
    const noCapability = await r34Actor(context, 'r34nocap', [noCapabilityRole])
    const surfaces = [
      { name: 'positions', page: '/hr/positions', root: 'position-filter', api: '/v1/positions?as_of=' + day, permission: ui[0] },
      { name: 'movements', page: '/hr/movements', root: 'movement-filters', api: '/v1/lifecycle/cases?as_of=' + day, permission: ui[1] },
      { name: 'contracts', page: '/hr/contracts', root: 'contract-table', api: '/v1/employments/contracts?as_of=' + day, permission: ui[2] },
      { name: 'contract-detail', page: '/hr/contracts/' + contractA.id + '?employment_id=' + subjectA.employmentId, root: 'contract-detail', api: '/v1/employments/' + subjectA.employmentId + '/contracts/' + contractA.id, permission: ui[3] },
    ]
    context.fixtures.r34Iam = { synthetic: true, currentActorId: current.identity, currentActorClassification: 'ISOLATED_PREEXISTING_SYNTHETIC_BASELINE', deployedHistoricalEvidence: false, scopeBasis: { role: 'HR_SPECIALIST', anchor_type: 'ORG_SUBTREE', anchor_mode: 'FIXED', anchor_id: orgA }, utcDay, businessDay: day, subjectFrom, subjectTo, freshActorId: fresh.identity, scopedP2ActorId: scopedP2.identity, scopedP1ActorId: scopedP1.identity, noUiActorIds: noRead.map(actor => actor.identity), noCapabilityActorId: noCapability.identity, employmentA: subjectA.employmentId, employmentB: subjectB.employmentId, contractA: contractA.id, contractB: contractB.id, orgA, orgB: orgB.id, positionA: positionA.id, positionB: positionB.id, terms, surfaces, creation: contractA.response.provenance }
    return { current, fresh, scopedP2, scopedP1, noRead, noCapability, subjectA, subjectB, contractA, contractB, orgA, orgB, positionA, positionB, surfaces, terms, day }
  })
}
registerApi(['BUG-0230'], async (context, record) => {
  const fixture = await r34IamFixtures(context)
  const contractSurface = r34IamRequired(fixture.surfaces[3], 'R34_IAM_CONTRACT_DETAIL_SURFACE_REQUIRED')
  const contractOwner = await context.db.rows('SELECT id, employment_id, contract_no FROM employment_contracts WHERE id = ? AND employment_id = ?', [fixture.contractA.id, fixture.subjectA.employmentId])
  same(record, 'real-synthetic-contract-owner', 'owner_db', { id: fixture.contractA.id, employment_id: fixture.subjectA.employmentId, contract_no: context.tag + '_IAM_A' }, contractOwner[0], fixture.contractA.response.provenance)
  for (const [label, actor] of [['current', fixture.current], ['fresh', fixture.fresh]] as const) {
    const permissions = await actor.api('GET', '/v1/me/permissions')
    const actual = dataOf(permissions)
    record.check('real-specialist-' + label, 'positive_api', 'Real HR_SPECIALIST plus exact four read UI pairs', { status: permissions.status, roles: actual.roles, readPairs: fixture.surfaces.map(surface => ({ key: surface.permission, read: r34Ui(actor, surface.permission).includes('read') })) }, permissions.status === 200 && r34RoleCodes(actual).includes('HR_SPECIALIST') && fixture.surfaces.every(surface => r34Ui(actor, surface.permission).includes('read')), permissions.provenance)
    for (const surface of fixture.surfaces) positiveOrStop(record, label + '-' + surface.name + '-read-200', await actor.api('GET', surface.api))
  }
  const negatives: Evidence[] = []
  for (const surface of fixture.surfaces) { const response = await fixture.noCapability.api('GET', surface.api); negatives.push({ name: surface.name, status: response.status }); record.http('no-capability-' + surface.name + '-403', response, 403) }
  record.check('four-page-capability-negative', 'negative_api', 'Four explicit capability denials independently of granted page/UI', negatives, negatives.length === 4 && negatives.every(response => response.status === 403), fixture.noCapability.authProvenance)
  const inside = await fixture.scopedP2.api('GET', contractSurface.api)
  const outside = await fixture.scopedP2.api('GET', '/v1/employments/' + fixture.subjectB.employmentId + '/contracts/' + fixture.contractB.id)
  positiveOrStop(record, 'scoped-inside-contract-200', inside)
  record.http('scoped-outside-contract-404', outside, 404)
  record.check('covered-and-outside-object-scope', 'negative_api', { inside: 200, outside: 404, insideContractId: fixture.contractA.id }, { inside: inside.status, outside: outside.status, insideContractId: dataOf(inside).id }, inside.status === 200 && outside.status === 404 && Number(dataOf(inside).id) === fixture.contractA.id, outside.provenance)
  const p1 = await fixture.scopedP1.api('GET', contractSurface.api)
  positiveOrStop(record, 'scoped-p1-contract-200', p1)
  record.check('contract-p2-positive-terms', 'positive_api', { terms: fixture.terms, agreed_salary_cents: 1234500 }, { terms: dataOf(inside).terms_summary, agreed_salary_cents: dataOf(inside).agreed_salary_cents }, dataOf(inside).terms_summary === fixture.terms && dataOf(inside).agreed_salary_cents === 1234500, inside.provenance)
  record.check('contract-p1-no-sensitive-values', 'positive_api', 'P1 keeps public contract number but masks terms and omits salary', { contract_no: dataOf(p1).contract_no, terms_summary: dataOf(p1).terms_summary, hasSalary: Object.hasOwn(dataOf(p1), 'agreed_salary_cents') }, dataOf(p1).contract_no === context.tag + '_IAM_A' && dataOf(p1).terms_summary === null && !Object.hasOwn(dataOf(p1), 'agreed_salary_cents'), p1.provenance)
  const sensitive = await context.requestAudit(inside, 'sensitive_field_access')
  const metadata = sensitive.map(row => r34Json(row.metadata_json))
  record.check('contract-p2-field-name-audit', 'downstream', 'Actual P2 field-name audit contains both permitted names and no sensitive values', { count: sensitive.length, metadata }, metadata.some(row => Array.isArray(row.fields) && hash([...row.fields].sort()) === hash(['agreed_salary_cents', 'terms_summary'])) && metadata.every(row => !JSON.stringify(row).includes(fixture.terms) && !JSON.stringify(row).includes('1234500')), inside.provenance)
  const before = await r34Counts(context, ['positions', 'employment_contracts', 'lifecycle_intents', 'cases', 'outbox_events', 'effects'])
  const commands = [
    { path: '/v1/positions', auditAction: 'org.position.created', payload: { org_unit_id: fixture.orgA, code: context.tag + '_DENIED_POSITION', title: '合成拒绝岗位', valid_from: fixture.day, valid_to: shiftDate(fixture.day, 180) } },
    { path: '/v1/employments/' + fixture.subjectA.employmentId + '/contracts', auditAction: 'people.contract.created', payload: { contract_no: context.tag + '_DENIED_CONTRACT', contract_type: 'FIXED_TERM', start_date: fixture.day, end_date: shiftDate(fixture.day, 180), reason: 'R34未经授权合同命令验证' } },
    { path: '/v1/lifecycle/transfers', auditAction: 'lifecycle.transfer.requested', payload: { employment_id: fixture.subjectA.employmentId, effective_date: fixture.day, new_org_unit_id: fixture.orgA, new_position_id: fixture.positionA.id, reason: 'R34未经授权异动命令验证' } },
  ]
  for (const [index, command] of commands.entries()) {
    const response = await fixture.scopedP2.api('POST', command.path, command.payload, idempotency('r34-iam-denial-' + index))
    record.http('unauthorized-command-' + index + '-403', response, 403)
    same(record, 'unauthorized-command-' + index + '-zero-audit', 'downstream', 0, (await context.requestAudit(response, command.auditAction)).length, response.provenance)
  }
  const after = await r34Counts(context, Object.keys(before))
  same(record, 'unauthorized-command-zero-owners', 'owner_db', { positions: before.positions, contracts: before.employment_contracts, intents: before.lifecycle_intents, cases: before.cases }, { positions: after.positions, contracts: after.employment_contracts, intents: after.lifecycle_intents, cases: after.cases })
  const actorAudit = await context.db.count('audit_events', 'actor_user_id = ? AND action IN (?, ?, ?)', [fixture.scopedP2.identity, 'org.position.created', 'people.contract.created', 'lifecycle.transfer.requested'])
  same(record, 'unauthorized-command-zero-success-audit', 'downstream', 0, actorAudit)
  same(record, 'unauthorized-command-zero-outbox-effect', 'downstream', { outbox: before.outbox_events, effects: before.effects }, { outbox: after.outbox_events, effects: after.effects })
  r34Associated(record, 'LEGACY_UI_ONLY_ZERO_BACKEND_READ_NOT_RUN', 'Revoking a root UI read permission requires a safe native fallback; ADR-0047/0048 do not establish the old absolute zero-backend-read UX claim.')
})
register(['BUG-0230'], async (context, record) => {
  const fixture = await r34IamFixtures(context)
  const observations: Evidence[] = []; let positive = true; let safe = true
  for (const surface of fixture.surfaces) {
    const results: Evidence[] = []
    for (const [label, actor] of [['current', fixture.current], ['fresh', fixture.fresh]] as const) {
      await actor.page.goto(context.origin + surface.page); await settle(actor.page)
      const rootVisible = await visible(actor.page.getByTestId(surface.root))
      const forbidden = await visible(actor.page.getByRole('heading', { name: '无权查看', exact: true }))
      const contentCorrect = surface.name !== 'contract-detail' || (await actor.page.getByTestId('contract-detail').textContent())?.includes(context.tag + '_IAM_A') === true
      const response = await actor.api('GET', surface.api)
      results.push({ actor: label, actorId: actor.identity, rootVisible, forbidden, contentCorrect, status: response.status, provenance: response.provenance })
      positive &&= rootVisible && !forbidden && contentCorrect && response.status === 200
    }
    record.check(surface.name + '-positive-root-and-api', 'browser', 'Both real existing/new HR_SPECIALIST see this exact native page and actual read API', results, results.every(result => result.rootVisible && !result.forbidden && result.contentCorrect && result.status === 200))
    observations.push({ surface: surface.name, results })
  }
  const noRead: Evidence[] = []
  for (const [index, surface] of fixture.surfaces.entries()) {
    const actor = r34IamRequired(fixture.noRead[index], 'R34_IAM_SURFACE_NO_UI_ACTOR_REQUIRED')
    await actor.page.goto(context.origin + surface.page); await settle(actor.page)
    const fallback = await visible(actor.page.getByRole('heading', { name: '无权查看', exact: true }))
    const root = await visible(actor.page.getByTestId(surface.root))
    const leaked = (await actor.page.locator('body').textContent())?.includes(fixture.terms) === true
    noRead.push({ actorId: actor.identity, permission: surface.permission, fallback, root, leaked, retainedCapability: r34Has(actor, surface.name === 'positions' ? 'org.position.read' : surface.name === 'movements' ? 'lifecycle.case.read' : 'people.contract.read') })
    safe &&= fallback && !root && !leaked && !r34Ui(actor, surface.permission).includes('read')
  }
  record.check('four-page-ui-read-revoked-safe', 'browser', 'Each exact UI read revoked independently; safe root fallback without sensitive DOM', noRead, safe && noRead.every(row => row.retainedCapability))
  r34NativeDone(record, positive && safe, { positive, safe, pages: fixture.surfaces.map(surface => surface.page), observations, noRead })
})
async function r34ManagerReportingFixture(context: ProbeContext) {
  return context.memo('r34-manager-reporting-fixture', async () => {
    const day = await context.today()
    const utcDay = new Date().toISOString().slice(0, 10)
    const subjectFrom = utcDay < day ? utcDay : day
    const org = await context.organization('r34_reporting_manager')
    const position = await context.position('r34_reporting_manager', { org_unit_id: org.id })
    // The official account-only demo subject has an existing UTC-valid identity
    // and no managed members. Bind current authority, then restore it after both
    // API and native evidence; a newly provisioned business-day link is too late.
    const candidates = await context.db.rows('SELECT u.id, u.username, u.status, e.id AS employment_id, e.person_id, e.employee_no, e.status AS employment_status, e.valid_from, e.valid_to, l.valid_from AS link_from, l.valid_to AS link_to FROM users u JOIN employment_user_links l ON l.user_id = u.id JOIN employments e ON e.id = l.employment_id WHERE e.employee_no = ? AND l.link_purpose = ? AND l.valid_from <= ? AND l.valid_to > ?', ['DEMO-0002', 'IDENTITY', subjectFrom, utcDay > day ? utcDay : day])
    const candidate = r34IamRequired(candidates[0], 'R34_EXISTING_SYNTHETIC_MANAGER_IDENTITY_REQUIRED')
    if (candidates.length !== 1 || candidate.status !== 'ACTIVE' || candidate.employment_status !== 'ACTIVE' || String(candidate.valid_from) > subjectFrom || String(candidate.valid_to) <= day) r34FixtureFailure('R34_EXISTING_SYNTHETIC_MANAGER_WINDOW_REQUIRED')
    const managerId = Number(candidate.id); const employmentId = Number(candidate.employment_id)
    const currentRoles = await context.db.rows('SELECT role_code FROM user_roles WHERE user_id = ? AND state = ? AND revoked_at IS NULL AND valid_from <= ? AND valid_to > ?', [managerId, 'ACTIVE', utcDay, utcDay])
    if (currentRoles.length !== 0) r34FixtureFailure('R34_SYNTHETIC_MANAGER_EMPTY_BASELINE_ROLES_REQUIRED')
    const assignments = await context.db.rows('SELECT id, assignment_type, is_primary, valid_from, valid_to FROM assignments WHERE employment_id = ? ORDER BY id', [employmentId])
    const primary = assignments.filter(row => Number(row.is_primary) === 1 && String(row.valid_from) <= subjectFrom && String(row.valid_to) > day)
    if (primary.length !== 1) r34FixtureFailure('R34_EXISTING_SYNTHETIC_MANAGER_PRIMARY_REQUIRED')
    const managerPrimary = r34IamRequired(primary[0], 'R34_EXISTING_SYNTHETIC_MANAGER_PRIMARY_REQUIRED')
    const managerAssignment = { ...managerPrimary, id: Number(managerPrimary.id) }
    const baselineMembers: Evidence[] = []
    for (const date of [...new Set([utcDay, day])]) {
      const active = assignments.filter(row => String(row.valid_from) <= date && String(row.valid_to) > date).map(row => Number(row.id))
      const rows = await context.db.rows('SELECT id, employment_id FROM assignments WHERE manager_assignment_id IN (' + active.map(() => '?').join(',') + ') AND valid_from <= ? AND valid_to > ?', [...active, date, date])
      baselineMembers.push({ date, assignmentIds: active, rows })
      if (rows.length !== 0) r34FixtureFailure('R34_SYNTHETIC_MANAGER_EMPTY_BASELINE_TEAM_REQUIRED')
    }
    context.fixtures.r34ManagerReportingAuthority = { synthetic: true, userId: managerId, originalRoles: [], restoreStatus: 'PENDING', baselineMembers, existingIdentity: candidate, existingPrimary: managerAssignment }
    const assigned = await r34ReplaceActorRoles(context, managerId, ['LINE_MANAGER'], 'r34-report-existing-manager')
    const fixturePassword = process.env.HRMS_DEMO_PASSWORD
    if (!fixturePassword) r34FixtureFailure('R34_SYNTHETIC_MANAGER_CREDENTIALS_REQUIRED')
    context.options.credentials = { ...context.options.credentials, r34reportmanager: { username: String(candidate.username), password: fixturePassword } }
    context.cache.delete('session:r34reportmanager')
    const manager = await context.session('r34reportmanager')
    const managerMe = await manager.api('GET', '/v1/me')
    if (manager.identity !== managerId || managerMe.status !== 200 || Number(dataOf(managerMe).employment_id) !== employmentId || !Array.isArray(dataOf(managerMe).roles) || !(dataOf(managerMe).roles as unknown[]).includes('LINE_MANAGER')) r34FixtureFailure('R34_EXISTING_MANAGER_FRESH_IDENTITY_REQUIRED')
    const managerEmployment: SyntheticEmployee = { synthetic: true, personId: Number(candidate.person_id), employmentId, employeeNo: String(candidate.employee_no), date: String(candidate.valid_from) }
    const createSubject = async (label: string): Promise<SyntheticEmployee> => {
      const employeeNo = context.tag + '_' + label
      const person = await context.create('/v1/persons', { legal_name: '合成探针 ' + employeeNo })
      const employment = await context.create('/v1/employments', { person_id: person.id, employee_no: employeeNo, employment_type: 'FULL_TIME', status: 'ACTIVE', valid_from: subjectFrom, hire_date: subjectFrom, seniority_start_date: subjectFrom }, ['employment_id'])
      return { synthetic: true, personId: person.id, employmentId: employment.id, employeeNo, date: subjectFrom, creation: [r34IamRequired(person.response.provenance, 'R34_REPORT_PERSON_PROVENANCE_REQUIRED'), r34IamRequired(employment.response.provenance, 'R34_REPORT_EMPLOYMENT_PROVENANCE_REQUIRED')] }
    }
    const subjectA = await createSubject('r34_reporting_direct_a')
    const subjectB = await createSubject('r34_reporting_unrelated_b')
    const directAssignment = await context.create('/v1/employments/' + subjectA.employmentId + '/assignments', { org_unit_id: org.id, position_id: position.id, manager_assignment_id: Number(managerAssignment.id), assignment_type: 'PRIMARY', is_primary: true, valid_from: subjectFrom, valid_to: shiftDate(day, 180) })
    const unrelatedAssignment = await context.create('/v1/employments/' + subjectB.employmentId + '/assignments', { org_unit_id: org.id, position_id: position.id, assignment_type: 'PRIMARY', is_primary: true, valid_from: subjectFrom, valid_to: shiftDate(day, 180) })
    const noReadRole = await r34CreateRole(context, 'REPORT_PAGE_WITHOUT_READ', { pages: ['reports'], capabilities: [], ui_permissions: [{ permission_key: 'reporting.report', operations: ['read'] }] })
    const noRead = await r34Actor(context, 'r34reportnoread', [noReadRole])
    context.fixtures.r34ManagerReporting = { synthetic: true, managerActorId: manager.identity, managerActorLabel: 'r34reportmanager', noReadActorId: noRead.identity, managerEmploymentId: managerEmployment.employmentId, managerAssignmentId: managerAssignment.id, directEmploymentId: subjectA.employmentId, directEmployeeNo: subjectA.employeeNo, directAssignmentId: directAssignment.id, unrelatedEmploymentId: subjectB.employmentId, unrelatedEmployeeNo: subjectB.employeeNo, unrelatedAssignmentId: unrelatedAssignment.id, day, utcDay, subjectFrom, nativePaths: ['/dashboard', '/reports?report=WORKFORCE_HEADCOUNT'], existingManagerAssignment: managerAssignment, baselineMembers, authority: assigned.provenance, identity: managerMe.provenance, negativeBasis: { report: 'reports page and UI read retained; reporting.report.read absent', dashboard: 'dashboard page and reporting.dashboard.read both absent' }, assignments: [directAssignment.response.provenance, unrelatedAssignment.response.provenance] }
    return { manager, noRead, managerEmployment, subjectA, subjectB, managerAssignment, directAssignment, unrelatedAssignment, day }
  })
}
registerApi(['BUG-0167'], async (context, record) => {
  const fixture = await r34ManagerReportingFixture(context)
  const permissions = await fixture.manager.api('GET', '/v1/me/permissions')
  const grants = Array.isArray(dataOf(permissions).grants) ? dataOf(permissions).grants as Evidence[] : []
  const managed = ['reporting.dashboard.read', 'reporting.report.read'].every(capability => grants.some(grant => grant.capability === capability && grant.anchor_type === 'MANAGED'))
  record.check('real-manager-managed-authority', 'positive_api', 'LINE_MANAGER and real MANAGED dashboard/report grants', { status: permissions.status, roles: dataOf(permissions).roles, dashboard: grants.filter(grant => grant.capability === 'reporting.dashboard.read'), report: grants.filter(grant => grant.capability === 'reporting.report.read'), actor: fixture.manager.identity, employmentId: fixture.managerEmployment.employmentId }, permissions.status === 200 && r34RoleCodes(dataOf(permissions)).includes('LINE_MANAGER') && managed, permissions.provenance)
  const direct = await context.db.rows('SELECT id, employment_id, manager_assignment_id FROM assignments WHERE id IN (?, ?) ORDER BY id', [fixture.directAssignment.id, fixture.unrelatedAssignment.id])
  record.check('real-direct-and-unrelated-subjects', 'owner_db', { directEmployment: fixture.subjectA.employmentId, managerAssignment: fixture.managerAssignment.id, unrelatedEmployment: fixture.subjectB.employmentId, unrelatedManager: null }, direct, direct.some(row => Number(row.employment_id) === fixture.subjectA.employmentId && Number(row.manager_assignment_id) === fixture.managerAssignment.id) && direct.some(row => Number(row.employment_id) === fixture.subjectB.employmentId && row.manager_assignment_id === null))
  const dashboard = await fixture.manager.api('GET', '/v1/reporting/dashboard?as_of=' + fixture.day)
  positiveOrStop(record, 'manager-dashboard-200', dashboard)
  const metrics = dataOf(dashboard).metrics
  const headcount = Array.isArray(metrics) ? r34Object(metrics.find(metric => r34Object(metric).code === 'headcount')) : {}
  const preview = Array.isArray(headcount.preview) ? headcount.preview as Evidence[] : []
  const exactDashboard = headcount.status === 'AVAILABLE' && Number(headcount.value) === 1 && preview.length === 1 && preview.some(row => Number(row.employment_id) === fixture.subjectA.employmentId || row.employee_no === fixture.subjectA.employeeNo)
  record.check('manager-dashboard-exact-scope', 'positive_api', { value: 1, status: 'AVAILABLE', scope: 'AUTHORIZED', asOf: fixture.day, directSubjectOnly: fixture.subjectA.employmentId }, headcount, exactDashboard && headcount.scope === 'AUTHORIZED' && headcount.asOf === fixture.day, dashboard.provenance)
  const report = await fixture.manager.api('POST', '/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: fixture.day, filters: {} })
  positiveOrStop(record, 'manager-report-200', report)
  const reportData = dataOf(report); const reportRows = listOf(report)
  const firstReportRow = r34IamRequired(reportRows[0], 'R34_MANAGER_REPORT_ROW_REQUIRED')
  same(record, 'manager-report-exact-scope', 'positive_api', [fixture.subjectA.employeeNo], reportRows.map(row => String(row.employee_no)).sort(), report.provenance)
  record.check('manager-report-as-of-source-hash', 'positive_api', { asOf: fixture.day, totalRows: 1, sha256: true }, { asOf: reportData.as_of, totalRows: reportData.totalRows, sourceHash: reportData.source_hash }, reportData.as_of === fixture.day && Number(reportData.totalRows) === 1 && /^[a-f0-9]{64}$/.test(String(reportData.source_hash)), report.provenance)
  const runId = idOf(reportData, ['runId'])
  const owner = await context.db.rows('SELECT id, definition_code, requested_by, as_of, row_count, status FROM report_runs WHERE id = ?', [runId])
  same(record, 'manager-report-owner-metadata', 'owner_db', { id: runId, definition_code: 'WORKFORCE_HEADCOUNT', requested_by: fixture.manager.identity, as_of: fixture.day, row_count: 1, status: 'COMPLETED' }, owner[0], report.provenance)
  const runsBefore = await context.db.count('report_runs', 'requested_by = ?', [fixture.noRead.identity])
  const deniedDashboard = await fixture.noRead.api('GET', '/v1/reporting/dashboard?as_of=' + fixture.day)
  const deniedReport = await fixture.noRead.api('POST', '/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: fixture.day, filters: {} })
  record.http('no-read-dashboard-403', deniedDashboard, 403); record.http('no-read-report-403', deniedReport, 403)
  same(record, 'no-read-zero-report-runs', 'owner_db', runsBefore, await context.db.count('report_runs', 'requested_by = ?', [fixture.noRead.identity]), deniedReport.provenance)
  same(record, 'no-read-zero-success-audit', 'downstream', 0, (await context.requestAudit(deniedDashboard, 'sensitive_field_access')).length + (await context.requestAudit(deniedReport, 'sensitive_field_access')).length, deniedReport.provenance)
  record.check('outside-subject-excluded', 'positive_api', 'Unrelated B and acting manager are absent from dashboard/report rows', { reportEmployeeNos: reportRows.map(row => row.employee_no), previewEmploymentIds: preview.map(row => row.employment_id) }, exactDashboard && reportRows.length === 1 && firstReportRow.employee_no === fixture.subjectA.employeeNo && !reportRows.some(row => row.employee_no === fixture.subjectB.employeeNo || row.employee_no === fixture.managerEmployment.employeeNo), report.provenance)
  const reportingFixture = r34IamRequired(context.fixtures.r34ManagerReporting, 'R34_MANAGER_REPORTING_FIXTURE_REQUIRED')
  reportingFixture.reportRunId = runId
})
register(['BUG-0167'], async (context, record) => {
  const fixture = await r34ManagerReportingFixture(context); const actor = fixture.manager; const page = actor.page
  await page.goto(context.origin + '/dashboard'); await settle(page)
  const dateInput = page.locator('input[data-testid="dashboard-as-of"]').first()
  await dateInput.fill(fixture.day); await dateInput.press('Tab')
  const dashboardPromise = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/reporting/dashboard'); void dashboardPromise.catch(() => undefined);
  await page.getByTestId('dashboard-refresh').click()
  const dashboard = await r34NativeResponse(context, actor, await dashboardPromise); await settle(page)
  const card = page.getByTestId('metric-card-headcount'); const value = await card.getByTestId('metric-value').textContent()
  const dashboardPass = dashboard.status === 200 && dataOf(dashboard).asOf === fixture.day && await visible(card) && Array.from(value ?? '').filter(character => character.trim() !== '').join('') === '1人'
  record.check('manager-native-dashboard', 'browser', 'Native dated headcount card =1 under real manager', { status: dashboard.status, asOf: dataOf(dashboard).asOf, value, actorId: actor.identity }, dashboardPass, dashboard.provenance)
  await page.goto(context.origin + '/reports?report=WORKFORCE_HEADCOUNT'); await settle(page)
  const reportDateInput = page.locator('input[data-testid="report-as-of"]').first()
  await reportDateInput.fill(fixture.day); await reportDateInput.press('Tab')
  const reportPromise = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/reporting/run' && response.request().method() === 'POST'); void reportPromise.catch(() => undefined);
  await page.getByTestId('report-run').click()
  const report = await r34NativeResponse(context, actor, await reportPromise); await settle(page)
  const rows = listOf(report); const table = page.getByTestId('report-run-table'); const content = await table.textContent()
  const firstReportRow = r34IamRequired(rows[0], 'R34_NATIVE_MANAGER_REPORT_ROW_REQUIRED')
  const reportPass = report.status === 200 && dataOf(report).as_of === fixture.day && rows.length === 1 && firstReportRow.employee_no === fixture.subjectA.employeeNo && await visible(table) && content?.includes(fixture.subjectA.employeeNo) === true && !content.includes(fixture.subjectB.employeeNo)
  record.check('manager-native-report', 'browser', 'Actual native report request and table show only direct A', { rows, asOf: dataOf(report).as_of, directPresent: content?.includes(fixture.subjectA.employeeNo), unrelatedPresent: content?.includes(fixture.subjectB.employeeNo) }, reportPass, report.provenance)
  r34NativeDone(record, dashboardPass && reportPass, { actorId: actor.identity, dashboardPass, reportPass, paths: ['/dashboard', '/reports?report=WORKFORCE_HEADCOUNT'] })
})
async function r34Poll<T>(read: () => Promise<T>, ready: (value: T) => boolean, limitMs = 45_000): Promise<T> {
  const deadline = Date.now() + limitMs
  let value = await read()
  while (!ready(value) && Date.now() < deadline) {
    await new Promise<void>(resolve => setTimeout(resolve, 250))
    value = await read()
  }
  return value
}
async function r34WaitNaturalExpiry(context: ProbeContext, noticeId: number): Promise<Evidence> {
  const rows = await r34Poll(() => context.db.rows('SELECT id, status, expires_at, UTC_TIMESTAMP(6) AS observed_utc FROM notices WHERE id = ?', [noticeId]), rows => {
    const row = rows[0]
    return Boolean(row?.expires_at && r34UtcMs(row.observed_utc) >= r34UtcMs(row.expires_at))
  }, 60_000)
  return rows[0] ?? {}
}
async function r34NoticeActors(context: ProbeContext) {
  return context.memo('r34-notice-lawful-actors', async () => {
    const day = await context.today(); const org = await context.organization('r34_notice_actors'); const position = await context.position('r34_notice_actors', { org_unit_id: org.id })
    const authorEmployment = await context.employee('r34_notice_author'); const approverEmployment = await context.employee('r34_notice_approver')
    for (const employee of [authorEmployment, approverEmployment]) await context.create('/v1/employments/' + employee.employmentId + '/assignments', { org_unit_id: org.id, position_id: position.id, assignment_type: 'PRIMARY', is_primary: true, valid_from: day, valid_to: shiftDate(day, 180) })
    const capabilityRole = await r34CreateRole(context, 'NOTICE_CANONICAL_COMMANDS', { pages: ['notices'], capabilities: ['engagement.notice.manage', 'engagement.notice.read', 'engagement.notice.publish'].map(capability => r34Grant(capability)), ui_permissions: [] })
    const author = await r34Actor(context, 'r34noticeauthor', ['HR_ADMIN', capabilityRole], authorEmployment.employmentId)
    const approver = await r34Actor(context, 'r34noticeapprover', ['HR_ADMIN', capabilityRole], approverEmployment.employmentId)
    context.fixtures.r34NoticeActors = { synthetic: true, authorActorId: author.identity, approverActorId: approver.identity, authorEmploymentId: authorEmployment.employmentId, approverEmploymentId: approverEmployment.employmentId, capabilityRole, nativePath: '/notices' }
    return { author, approver, day }
  })
}
async function r34NoticeRecipient(context: ProbeContext, label: string) {
  const role = await r34CreateRole(context, 'NOTICE_RECIPIENT_' + label, { pages: ['notifications', 'notices'], capabilities: [r34Grant('notification.read'), r34Grant('engagement.notice.read')], ui_permissions: [] })
  const recipient = await r34Actor(context, 'r34inbox' + label, [role])
  return { role, recipient }
}
async function r34PublishedNotice(context: ProbeContext, label: string, roleCodes: string[], expirySeconds?: number) {
  const { author, approver, day } = await r34NoticeActors(context)
  const title = context.tag + ' 合成公告 ' + label; const body = context.tag + ' 合成私有公告正文 ' + label
  const expiresAt = expirySeconds === undefined ? undefined : new Date(Date.now() + expirySeconds * 1000).toISOString()
  const created = await author.api('POST', '/v1/engagement/notices', { title, body, audience: 'ROLE', roleCodes, requiresAck: true, ...(expiresAt ? { expiresAt } : {}) }, idempotency('r34-notice-create-' + label))
  if (created.status !== 201) throw new Error('R34_NOTICE_OWNING_CREATE_FAILED')
  const id = idOf(dataOf(created))
  const submitted = await author.api('POST', '/v1/engagement/notices/' + id + '/submit', { business_date: day }, idempotency('r34-notice-submit-' + label))
  if (submitted.status !== 201) throw new Error('R34_NOTICE_REAL_WORKFLOW_SUBMIT_FAILED')
  const owner = await context.db.rows('SELECT approval_case_id FROM notices WHERE id = ?', [id]); const caseId = Number(owner[0]?.approval_case_id)
  if (!Number.isSafeInteger(caseId) || caseId < 1) throw new Error('R34_NOTICE_REAL_CASE_REQUIRED')
  const task = await context.db.rows('SELECT id, assignee_user_id, status FROM workflow_tasks WHERE case_id = ? AND assignee_user_id = ? AND status = ?', [caseId, approver.identity, 'PENDING'])
  if (task.length !== 1) throw new Error('R34_NOTICE_LAWFUL_APPROVER_PENDING_TASK_REQUIRED')
  const decided = await approver.api('POST', '/v1/engagement/notices/' + id + '/decision', { action: 'APPROVE', comment: 'R34真实独立审批任务决定', business_date: day }, idempotency('r34-notice-decision-' + label))
  if (decided.status !== 200 || dataOf(decided).notice_status !== 'APPROVED') throw new Error('R34_NOTICE_REAL_APPROVAL_FAILED')
  const published = await author.api('POST', '/v1/engagement/notices/' + id + '/publish', { business_date: day }, idempotency('r34-notice-publish-' + label))
  if (published.status !== 200 || dataOf(published).status !== 'PUBLISHED') throw new Error('R34_NOTICE_OWNING_PUBLICATION_FAILED')
  const provenance = { create: created.provenance, submit: submitted.provenance, decision: decided.provenance, publish: published.provenance }
  context.fixtures['r34_notice_' + label] = { synthetic: true, noticeId: id, caseId, authorActorId: author.identity, approverActorId: approver.identity, recipientRoles: roleCodes, title, body, expiresAt: expiresAt ?? null, nativePath: '/notices?notice=' + id, provenance }
  return { author, approver, id, caseId, title, body, expiresAt, published, provenance }
}
async function r34NoticeNotifications(context: ProbeContext, actorId: number, noticeId?: number): Promise<Evidence[]> {
  const rows = await context.db.rows('SELECT id, user_id, type, payload_json, read_at FROM notifications WHERE user_id = ? ORDER BY id', [actorId])
  return noticeId === undefined ? rows : rows.filter(row => Number(r34Json(row.payload_json).notice_id) === noticeId)
}
registerApi(['BUG-0193'], async (context, record) => {
  const { role, recipient } = await r34NoticeRecipient(context, '193')
  const acknowledgedRecipient = await r34Actor(context, 'r34inbox193ack', [role])
  const notice = await r34PublishedNotice(context, '193_expiry', [role], 45)
  const owner = await context.db.rows('SELECT id, status, approval_case_id, approved_by, expires_at FROM notices WHERE id = ?', [notice.id])
  const caseRow = await context.db.rows('SELECT id, status FROM cases WHERE id = ?', [notice.caseId])
  const decisions = await context.db.rows('SELECT id, actor_user_id, action FROM decisions WHERE case_id = ?', [notice.caseId])
  record.check('real-approved-published-notice', 'owner_db', 'PUBLISHED owner plus real APPROVED workflow case/independent decision', { owner, caseRow, decisions, approverId: notice.approver.identity }, owner[0]?.status === 'PUBLISHED' && Number(owner[0]?.approval_case_id) === notice.caseId && Number(owner[0]?.approved_by) === notice.approver.identity && caseRow[0]?.status === 'APPROVED' && decisions.some(row => Number(row.actor_user_id) === notice.approver.identity && row.action === 'APPROVE'), notice.published.provenance)
  const snapshot = await context.db.rows('SELECT user_id FROM notice_audience_snapshots WHERE notice_id = ? ORDER BY user_id', [notice.id])
  same(record, 'real-frozen-audience', 'owner_db', [recipient.identity, acknowledgedRecipient.identity].sort((a, b) => a - b), snapshot.map(row => Number(row.user_id)), notice.published.provenance)
  const acknowledged = await acknowledgedRecipient.api('POST', '/v1/engagement/notices/' + notice.id + '/acknowledge', {}, idempotency('r34-notice-193-ack'))
  positiveOrStop(record, '193-real-acknowledgement-200', acknowledged)
  const key = idempotency('r34-notice-193-remind')
  const reminder = await notice.author.api('POST', '/v1/engagement/notices/' + notice.id + '/remind', {}, key)
  positiveOrStop(record, 'before-expiry-remind-200', reminder)
  const reminders = await context.db.rows('SELECT user_id, requested_by, notification_id FROM notice_reminders WHERE notice_id = ? ORDER BY user_id', [notice.id])
  const reminderIds = dataOf(reminder).notification_ids
  if (!Array.isArray(reminderIds)) r34FixtureFailure('R34_NOTICE_REMINDER_NOTIFICATION_IDS_REQUIRED')
  const reminderNotificationId = Number(r34IamRequired(reminderIds[0], 'R34_NOTICE_REMINDER_NOTIFICATION_ID_REQUIRED'))
  if (!Number.isSafeInteger(reminderNotificationId) || reminderNotificationId < 1) r34FixtureFailure('R34_NOTICE_REMINDER_NOTIFICATION_ID_INVALID')
  same(record, 'before-expiry-exact-unread-recipients', 'owner_db', [{ user_id: recipient.identity, requested_by: notice.author.identity, notification_id: reminderNotificationId }], reminders, reminder.provenance)
  const beforeReplay = await r34Counts(context, ['notice_reminders', 'notifications', 'notification_deliveries', 'outbox_events'])
  const replay = await notice.author.api('POST', '/v1/engagement/notices/' + notice.id + '/remind', {}, key)
  positiveOrStop(record, '193-remind-replay-200', replay)
  same(record, 'before-expiry-replay-identical', 'positive_api', dataOf(reminder), dataOf(replay), replay.provenance)
  same(record, 'before-expiry-replay-zero-extra-delivery', 'downstream', beforeReplay, await r34Counts(context, Object.keys(beforeReplay)), replay.provenance)
  const expired = await r34WaitNaturalExpiry(context, notice.id)
  record.check('natural-expiry-utc-owner-proof', 'owner_db', 'Unmodified UTC expires_at <= actual database UTC_TIMESTAMP(6)', expired, Boolean(expired.expires_at) && r34UtcMs(expired.observed_utc) >= r34UtcMs(expired.expires_at), notice.published.provenance)
  const beforeExpired = await r34Counts(context, ['notice_reminders', 'notifications', 'outbox_events'])
  const auditBefore = await context.auditCount('engagement.notice.reminded', notice.id, notice.author.identity)
  const denied = await notice.author.api('POST', '/v1/engagement/notices/' + notice.id + '/remind', {}, idempotency('r34-notice-193-expired'))
  record.http('expired-remind-409-notice-expired', denied, 409, 'NOTICE_EXPIRED')
  const afterExpired = await r34Counts(context, Object.keys(beforeExpired))
  same(record, 'expired-zero-reminders', 'owner_db', beforeExpired.notice_reminders, afterExpired.notice_reminders, denied.provenance)
  same(record, 'expired-zero-notifications', 'owner_db', beforeExpired.notifications, afterExpired.notifications, denied.provenance)
  same(record, 'expired-zero-outbox', 'downstream', beforeExpired.outbox_events, afterExpired.outbox_events, denied.provenance)
  same(record, 'expired-zero-success-audit', 'downstream', { total: auditBefore, request: 0 }, { total: await context.auditCount('engagement.notice.reminded', notice.id, notice.author.identity), request: (await context.requestAudit(denied, 'engagement.notice.reminded')).length }, denied.provenance)
  const link = await recipient.api('GET', '/v1/engagement/notices/' + notice.id)
  record.http('expired-recipient-link-denied', link, 404)
  const notificationRows = await r34NoticeNotifications(context, recipient.identity, notice.id)
  context.cache.set('r34-notice-193', { recipient, notice, notificationIds: notificationRows.map(row => Number(row.id)) })
  context.fixtures.r34Notice193 = { synthetic: true, actorId: recipient.identity, authorActorId: notice.author.identity, acknowledgedActorId: acknowledgedRecipient.identity, noticeId: notice.id, noticePath: '/notices?notice=' + notice.id, nativePath: '/notifications', notificationIds: notificationRows.map(row => Number(row.id)), expiresAt: notice.expiresAt, naturalExpiry: expired, provenance: notice.provenance }
  r34Associated(record, 'LEGACY_NATIVE_REMIND_CONTROL_NOT_RUN', 'NoticesPage has no native reminder control. Owning remind API before/after natural expiry and real invalid notification/native deep link are required; the old extra control criterion is not manufactured.')
})
register(['BUG-0193'], async (context, record) => {
  const fixture = context.cache.get('r34-notice-193') as { recipient: NativeSession; notice: Awaited<ReturnType<typeof r34PublishedNotice>>; notificationIds: number[] } | undefined
  if (!fixture) { record.block('API_NOTICE_193_FIXTURE_REQUIRED'); return }
  const { recipient, notice, notificationIds } = fixture; const page = recipient.page
  await page.goto(context.origin + '/notifications'); await settle(page)
  const states: Evidence[] = []
  for (const id of notificationIds) {
    const row = page.getByTestId('notification-row-' + id)
    states.push({ id, row: await visible(row), invalid: await visible(page.getByTestId('notification-invalid-' + id)), hasUnread: await visible(page.getByTestId('notification-unread-' + id)), hasMark: await visible(page.getByTestId('notification-mark-read-' + id)), hasOpen: await visible(page.getByTestId('notification-open-notice-' + id)) })
  }
  const placeholderSafe = notificationIds.length > 0 && states.every(state => state.row && state.invalid && !state.hasUnread && !state.hasMark && !state.hasOpen)
  record.check('expired-native-placeholder-safe', 'browser', 'Real expired publication/reminder placeholders remain with no unread/read/open actions', states, placeholderSafe)
  const beforeBody = await page.locator('body').textContent()
  const detailPromise = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/engagement/notices/' + notice.id); void detailPromise.catch(() => undefined);
  await page.goto(context.origin + '/notices?notice=' + notice.id)
  const detail = await r34NativeResponse(context, recipient, await detailPromise); await settle(page)
  const afterBody = await page.locator('body').textContent()
  const noBody = !beforeBody?.includes(notice.body) && !afterBody?.includes(notice.body) && detail.status === 404 && !await visible(page.getByTestId('notice-detail-overlay'))
  record.check('expired-native-no-body', 'browser', 'Native original link reads canonical 404 and never displays expired body', { status: detail.status, notificationsBodyLeaked: beforeBody?.includes(notice.body), noticeBodyLeaked: afterBody?.includes(notice.body), overlayVisible: await visible(page.getByTestId('notice-detail-overlay')) }, noBody, detail.provenance)
  r34NativeDone(record, placeholderSafe && noBody, { notificationIds, noticeId: notice.id, placeholderSafe, noBody, actorId: recipient.identity })
})
registerApi(['BUG-0211'], async (context, record) => {
  const { role, recipient } = await r34NoticeRecipient(context, '211')
  const { role: outsiderRole, recipient: outsider } = await r34NoticeRecipient(context, '211outside')
  const unreadA = await r34PublishedNotice(context, '211_unread_a', [role])
  const unreadB = await r34PublishedNotice(context, '211_unread_b', [role])
  const alreadyRead = await r34PublishedNotice(context, '211_read', [role])
  const invalid = await r34PublishedNotice(context, '211_retracted', [role])
  const otherNotice = await r34PublishedNotice(context, '211_outside', [outsiderRole])
  const readRows = await r34NoticeNotifications(context, recipient.identity, alreadyRead.id)
  if (readRows.length !== 1) throw new Error('R34_INBOX_REAL_PUBLICATION_ROW_REQUIRED')
  const readRow = r34IamRequired(readRows[0], 'R34_INBOX_REAL_PUBLICATION_ROW_REQUIRED')
  const readId = Number(readRow.id)
  const readKey = idempotency('r34-inbox-211-read')
  const read = await recipient.api('POST', '/v1/engagement/notifications/' + readId + '/read', {}, readKey)
  positiveOrStop(record, 'valid-read-200', read)
  const readAfter = await context.db.rows('SELECT read_at FROM notifications WHERE id = ?', [readId])
  const replay = await recipient.api('POST', '/v1/engagement/notifications/' + readId + '/read', {}, readKey)
  positiveOrStop(record, '211-valid-read-replay-200', replay)
  const readReplay = await context.db.rows('SELECT read_at FROM notifications WHERE id = ?', [readId])
  const readReplayRow = r34IamRequired(readReplay[0], 'R34_INBOX_READ_REPLAY_OWNER_REQUIRED')
  same(record, 'valid-read-replay-stable-read-at', 'owner_db', readAfter, readReplay, replay.provenance)
  record.check('211-valid-read-one-success-audit', 'downstream', 'Exactly one owning engagement.notification.read audit; replay adds none', { total: await context.auditCount('engagement.notification.read', readId, recipient.identity), replay: (await context.requestAudit(replay, 'engagement.notification.read')).length }, await context.auditCount('engagement.notification.read', readId, recipient.identity) === 1 && (await context.requestAudit(replay, 'engagement.notification.read')).length === 0, replay.provenance)
  const retract = await invalid.author.api('POST', '/v1/engagement/notices/' + invalid.id + '/retract', {}, idempotency('r34-inbox-211-retract'))
  positiveOrStop(record, '211-retract-real-notice-200', retract)
  const inboxRows = await r34NoticeNotifications(context, recipient.identity)
  const outsiderRows = await r34NoticeNotifications(context, outsider.identity, otherNotice.id)
  const invalidRows = inboxRows.filter(row => Number(r34Json(row.payload_json).notice_id) === invalid.id)
  const unreadIds = inboxRows.filter(row => [unreadA.id, unreadB.id].includes(Number(r34Json(row.payload_json).notice_id))).map(row => Number(row.id)).sort((a, b) => a - b)
  if (invalidRows.length !== 1 || outsiderRows.length !== 1 || unreadIds.length !== 2) throw new Error('R34_INBOX_EXACT_SYNTHETIC_STATE_FIXTURES_REQUIRED')
  const invalidRow = r34IamRequired(invalidRows[0], 'R34_INBOX_INVALID_OWNER_REQUIRED')
  const outsiderRow = r34IamRequired(outsiderRows[0], 'R34_INBOX_OUTSIDER_OWNER_REQUIRED')
  const firstUnreadId = r34IamRequired(unreadIds[0], 'R34_INBOX_VALID_UNREAD_ID_REQUIRED')
  const invalidId = Number(invalidRow.id); const outsiderId = Number(outsiderRow.id)
  record.check('real-valid-unread-read-invalid-fixtures', 'owner_db', 'Two valid unread, one valid read, one invalid unread plus independent outsider', { inboxRows, outsiderRows, unreadIds, readId, invalidId }, inboxRows.length === 4 && inboxRows.filter(row => row.read_at !== null).length === 1 && readReplayRow.read_at !== null && invalidRow.read_at === null && outsiderRow.read_at === null, retract.provenance)
  const list = await recipient.api('GET', '/v1/engagement/notifications')
  positiveOrStop(record, '211-caller-inbox-200', list)
  const actual = listOf(list)
  same(record, 'caller-api-inbox-exact-identities', 'positive_api', inboxRows.map(row => Number(row.id)).sort((a, b) => a - b), actual.map(row => Number(row.id)).sort((a, b) => a - b), list.provenance)
  const invalidPayload = actual.find(row => Number(row.id) === invalidId)
  record.check('invalid-api-payload-redacted', 'positive_api', { valid: false, payload: {}, read: false, invalidReason: 'string' }, invalidPayload, invalidPayload?.valid === false && hash(invalidPayload.payload) === hash({}) && invalidPayload.read === false && typeof invalidPayload.invalidReason === 'string', list.provenance)
  const invalidRead = await recipient.api('POST', '/v1/engagement/notifications/' + invalidId + '/read', {}, idempotency('r34-inbox-211-invalid-read'))
  const outsiderRead = await outsider.api('POST', '/v1/engagement/notifications/' + firstUnreadId + '/read', {}, idempotency('r34-inbox-211-outsider-read'))
  const otherRead = await recipient.api('POST', '/v1/engagement/notifications/' + outsiderId + '/read', {}, idempotency('r34-inbox-211-other-read'))
  record.http('invalid-mark-read-404', invalidRead, 404); record.http('outsider-mark-read-404', outsiderRead, 404); record.http('211-other-owner-mark-read-404', otherRead, 404)
  const invalidAfter = r34IamRequired((await context.db.rows('SELECT read_at FROM notifications WHERE id = ?', [invalidId]))[0], 'R34_INBOX_INVALID_OWNER_AFTER_DENIAL_REQUIRED')
  const outsiderAfter = r34IamRequired((await context.db.rows('SELECT read_at FROM notifications WHERE id = ?', [outsiderId]))[0], 'R34_INBOX_OUTSIDER_OWNER_AFTER_DENIAL_REQUIRED')
  same(record, 'invalid-read-at-preserved', 'owner_db', invalidRow.read_at, invalidAfter.read_at, invalidRead.provenance)
  same(record, 'other-user-read-at-preserved', 'owner_db', outsiderRow.read_at, outsiderAfter.read_at, otherRead.provenance)
  same(record, '211-invalid-other-zero-success-audit', 'downstream', 0, (await context.requestAudit(invalidRead, 'engagement.notification.read')).length + (await context.requestAudit(outsiderRead, 'engagement.notification.read')).length + (await context.requestAudit(otherRead, 'engagement.notification.read')).length, invalidRead.provenance)
  context.cache.set('r34-inbox-211', { recipient, outsider, unreadIds, readId, invalidId, outsiderId, notices: [unreadA, unreadB, alreadyRead, invalid, otherNotice], inboxRows, outsiderRows })
  context.fixtures.r34Inbox211 = { synthetic: true, recipientActorId: recipient.identity, outsiderActorId: outsider.identity, nativePath: '/notifications', unreadIds, readId, invalidId, outsiderId, noticeIds: [unreadA.id, unreadB.id, alreadyRead.id, invalid.id, otherNotice.id], nativeNoticePaths: [unreadA, unreadB, alreadyRead, invalid, otherNotice].map(notice => '/notices?notice=' + notice.id), provenance: [unreadA, unreadB, alreadyRead, invalid, otherNotice].map(notice => notice.provenance) }
})
register(['BUG-0211'], async (context, record) => {
  const fixture = context.cache.get('r34-inbox-211') as { recipient: NativeSession; outsider: NativeSession; unreadIds: number[]; readId: number; invalidId: number; outsiderId: number; notices: Awaited<ReturnType<typeof r34PublishedNotice>>[]; inboxRows: Evidence[]; outsiderRows: Evidence[] } | undefined
  if (!fixture) { record.block('API_INBOX_211_FIXTURE_REQUIRED'); return }
  const { recipient, unreadIds, invalidId } = fixture; const page = recipient.page
  await page.goto(context.origin + '/notifications'); await settle(page)
  const invalidRow = page.getByTestId('notification-row-' + invalidId)
  const invalidClass = await invalidRow.getAttribute('class')
  const invalidNoUnread = await visible(invalidRow) && !invalidClass?.includes('notification-row--unread') && !await visible(page.getByTestId('notification-unread-' + invalidId))
  record.check('native-invalid-no-unread-style', 'browser', 'Invalid unread source row has no unread CSS/badge', { invalidId, class: invalidClass, badge: await visible(page.getByTestId('notification-unread-' + invalidId)) }, invalidNoUnread)
  const subtitle = await page.locator('.panel__subtitle').allTextContents()
  record.check('native-unread-count-exact', 'browser', '未读 2 条 and exact four caller notifications', subtitle, subtitle.some(value => value.includes('未读 2 条') && value.includes('共 4 条')))
  await page.getByTestId('notification-filter-status').click(); await page.getByTestId('notification-filter-unread').click(); await page.getByTestId('notification-filter-submit').click(); await settle(page)
  const visibleIds = await page.locator('[data-testid^="notification-row-"]').evaluateAll(rows => rows.map(row => Number(row.getAttribute('data-testid')?.slice('notification-row-'.length))).sort((a, b) => a - b))
  same(record, 'native-unread-exact-valid-unread-ids', 'browser', unreadIds, visibleIds)
  const before = await context.db.rows('SELECT id, read_at FROM notifications WHERE user_id IN (?, ?) ORDER BY id', [recipient.identity, fixture.outsider.identity])
  const requested: number[] = []; const responses: ApiResponse[] = []
  const readRequestId = (url: string): number | undefined => { const path = new URL(url).pathname; const id = Number(path.split('/')[4]); return path.startsWith('/v1/engagement/notifications/') && path.endsWith('/read') && Number.isSafeInteger(id) && id > 0 ? id : undefined }
  const listener = (request: { method: () => string; url: () => string }) => { const id = readRequestId(request.url()); if (request.method() === 'POST' && id !== undefined) requested.push(id) }
  const responseListener = async (response: R34NativeResponse) => { if (response.request().method() === 'POST' && readRequestId(response.url()) !== undefined) responses.push(await r34NativeResponse(context, recipient, response)) }
  page.on('request', listener); page.on('response', responseListener)
  try {
    await page.getByTestId('notification-mark-all-read').click()
    await expect(page.getByTestId('notification-action-message')).toContainText('已读')
    await settle(page)
  } finally { page.off('request', listener); page.off('response', responseListener) }
  same(record, 'native-read-all-exact-request-ids', 'browser', unreadIds, requested.sort((a, b) => a - b), { responses: responses.map(response => response.provenance) })
  const after = await context.db.rows('SELECT id, read_at FROM notifications WHERE user_id IN (?, ?) ORDER BY id', [recipient.identity, fixture.outsider.identity])
  const changedIds = after.filter(row => hash(row.read_at) !== hash(before.find(original => Number(original.id) === Number(row.id))?.read_at)).map(row => Number(row.id)).sort((a, b) => a - b)
  same(record, 'native-read-all-only-valid-read-at-delta', 'owner_db', unreadIds, changedIds, { responses: responses.map(response => response.provenance) })
  record.check('211-native-read-all-owning-audits', 'downstream', 'Each real valid unread command has one success read audit; invalid and outsider preserved', { counts: await Promise.all(unreadIds.map(id => context.auditCount('engagement.notification.read', id, recipient.identity))) }, (await Promise.all(unreadIds.map(id => context.auditCount('engagement.notification.read', id, recipient.identity)))).every(count => count === 1))
  await page.getByTestId('notification-filter-status').click(); await page.getByTestId('notification-filter-all').click(); await page.getByTestId('notification-filter-submit').click(); await settle(page)
  const invalidKept = await visible(page.getByTestId('notification-row-' + invalidId)) && await visible(page.getByTestId('notification-invalid-' + invalidId))
  record.check('native-all-invalid-placeholder-retained', 'browser', 'All view retains real invalid notice placeholder after valid bulk read', { invalidId, retained: invalidKept }, invalidKept)
  const body = await page.locator('body').textContent()
  const safe = fixture.notices.every(notice => !body?.includes(notice.body)) && !await visible(page.getByTestId('notification-mark-read-' + invalidId)) && !await visible(page.getByTestId('notification-open-notice-' + invalidId))
  record.check('native-invalid-no-body-or-mark-action', 'browser', 'Identifier-only inbox and invalid row have no body/read/open controls', { bodyLeak: fixture.notices.some(notice => body?.includes(notice.body)), mark: await visible(page.getByTestId('notification-mark-read-' + invalidId)), open: await visible(page.getByTestId('notification-open-notice-' + invalidId)) }, safe)
  r34NativeDone(record, invalidNoUnread && invalidKept && safe && hash(visibleIds) === hash(unreadIds) && hash(requested) === hash(unreadIds) && hash(changedIds) === hash(unreadIds), { actorId: recipient.identity, unreadIds, requested, changedIds, invalidKept, safe })
})
registerApi(['BUG-0235'], async (context, record) => {
  const { role, recipient } = await r34NoticeRecipient(context, '235')
  const notices = []
  for (const label of ['235_one', '235_two', '235_three']) notices.push(await r34PublishedNotice(context, label, [role]))
  const inboxRows = await r34NoticeNotifications(context, recipient.identity)
  const rows = notices.map(notice => inboxRows.find(row => Number(r34Json(row.payload_json).notice_id) === notice.id))
  const requiredRows = rows.filter((row): row is Evidence => row !== undefined)
  if (requiredRows.length !== notices.length) throw new Error('BUG_0235_EXACT_UNREAD_NOTIFICATION_ROWS_REQUIRED')
  const ids = requiredRows.map(row => Number(row.id)).sort((a, b) => a - b)
  const unread = requiredRows.every(row => row.read_at === null)
  record.check('real-three-unread-notifications', 'owner_db', 'Three real published-notice notifications for one fresh synthetic recipient remain unread', { ids, rows: requiredRows }, ids.length === 3 && unread)
  context.cache.set('bug235', { recipient, notices, ids })
  context.fixtures.bug235 = { synthetic: true, actorId: recipient.identity, noticeIds: notices.map(notice => notice.id), notificationIds: ids, nativePath: '/notifications' }
})
register(['BUG-0235'], async (context, record) => {
  const fixture = context.cache.get('bug235') as { recipient: NativeSession; notices: Evidence[]; ids: number[] } | undefined
  if (!fixture) {
    record.block('API_BUG_0235_FIXTURE_REQUIRED')
    return
  }
  const { recipient, ids } = fixture
  const page = recipient.page
  const readId = (url: string): number | undefined => {
    const path = new URL(url).pathname
    const match = /^\/v1\/engagement\/notifications\/(\d+)\/read$/.exec(path)
    return match ? Number(match[1]) : undefined
  }
  const subtitle = async (): Promise<string[]> => page.locator('.panel__subtitle').allTextContents()
  const singleId = ids[0]
  if (singleId === undefined) throw new Error('BUG_0235_SINGLE_NOTIFICATION_REQUIRED')
  const remaining = ids.filter(id => id !== singleId).sort((a, b) => a - b)
  const singleKey = 'notification-read-' + singleId

  await page.goto(context.origin + '/notifications')
  await settle(page)

  const singleResponsePromise = page.waitForResponse(response => response.request().method() === 'POST' && readId(response.url()) === singleId)
  await page.getByTestId('notification-mark-read-' + singleId).click()
  const singleNativeResponse = await singleResponsePromise
  await settle(page)
  const singleResponse = await r34NativeResponse(context, recipient, singleNativeResponse)
  record.http('single-read-200', singleResponse, 200)
  record.check('single-read-request-key', 'positive_api', singleKey, singleNativeResponse.request().headers()['idempotency-key'], singleNativeResponse.request().headers()['idempotency-key'] === singleKey, singleResponse.provenance)

  const singleSubtitle = await subtitle()
  const singleUi = await visible(page.getByTestId('notification-row-' + singleId))
    && (await page.getByTestId('notification-row-' + singleId).textContent())?.includes('已读') === true
    && singleSubtitle.some(value => value.includes('未读 2 条') && value.includes('共 3 条'))
  record.check('single-read-row-and-count', 'browser', 'The clicked row is read and the local unread count drops from three to two', singleSubtitle, singleUi, singleResponse.provenance)

  const beforeReplay = await context.db.rows('SELECT id, read_at FROM notifications WHERE id IN (?, ?, ?) ORDER BY id', ids)
  const singleReadIds = beforeReplay.filter(row => row.read_at !== null && row.read_at !== undefined && row.read_at !== '').map(row => Number(row.id))
  same(record, 'single-read-owner-db', 'owner_db', [singleId], singleReadIds, singleResponse.provenance)

  const replay = await recipient.api('POST', '/v1/engagement/notifications/' + singleId + '/read', {}, singleKey)
  record.http('replay-200', replay, 200)
  record.check('replay-replayed-header', 'positive_api', 'true', replay.headers?.replayed, replay.headers?.replayed === 'true', replay.provenance)
  const afterReplay = await context.db.rows('SELECT id, read_at FROM notifications WHERE id IN (?, ?, ?) ORDER BY id', ids)
  record.check('replay-read-at-stable', 'owner_db', beforeReplay, afterReplay, hash(beforeReplay) === hash(afterReplay), replay.provenance)
  const replayAudit = await context.auditCount('engagement.notification.read', singleId, recipient.identity)
  record.check('replay-single-audit', 'downstream', 1, replayAudit, replayAudit === 1, replay.provenance)

  const batchResponses: R34NativeResponse[] = []
  const responseListener = (response: R34NativeResponse): void => {
    if (response.request().method() === 'POST' && readId(response.url()) !== undefined) batchResponses.push(response)
  }
  page.on('response', responseListener)
  try {
    await page.getByTestId('notification-mark-all-read').click()
    await expect(page.getByTestId('notification-action-message')).toContainText('全部未读通知已标记为已读')
    await settle(page)
  } finally {
    page.off('response', responseListener)
  }

  const batch = batchResponses.map(response => ({
    id: readId(response.url()),
    key: response.request().headers()['idempotency-key'],
    status: response.status(),
  })).sort((left, right) => Number(left.id) - Number(right.id))
  const expectedBatch = remaining.map(id => ({ id, key: 'notification-read-' + id }))
  const batchKeys = batch.map(row => ({ id: row.id, key: row.key }))
  record.check('mark-all-two-request-keys', 'positive_api', expectedBatch, batchKeys, hash(expectedBatch) === hash(batchKeys))
  const batchOk = batch.length === 2 && batch.every(row => row.status === 200)
  record.check('mark-all-two-200', 'positive_api', 'Two per-item POST commands return HTTP 200', batch, batchOk)

  const afterBatch = await context.db.rows('SELECT id, read_at FROM notifications WHERE id IN (?, ?, ?) ORDER BY id', ids)
  const allRead = afterBatch.filter(row => row.read_at !== null && row.read_at !== undefined && row.read_at !== '').map(row => Number(row.id)).sort((a, b) => a - b)
  same(record, 'mark-all-owner-db', 'owner_db', ids, allRead, { responses: batch.map(row => row.id) })

  const auditCounts = await Promise.all(ids.map(id => context.auditCount('engagement.notification.read', id, recipient.identity)))
  const auditsExact = auditCounts.every(count => count === 1)
  record.check('mark-all-single-audits', 'downstream', 'Exactly one successful read audit per notification', auditCounts, auditsExact, replay.provenance)

  const finalSubtitle = await subtitle()
  const zero = finalSubtitle.some(value => value.includes('未读 0 条') && value.includes('共 3 条'))
  record.check('native-unread-zero', 'browser', 'Native unread count reaches zero after the two remaining per-item commands', finalSubtitle, zero)

  await page.getByTestId('notification-filter-status').click()
  await page.getByTestId('notification-filter-unread').click()
  await page.getByTestId('notification-filter-submit').click()
  await settle(page)
  const emptyUnread = await visible(page.getByTestId('notification-empty'))
  record.check('native-unread-filter-empty', 'browser', 'The native unread filter is empty after all three notifications are read', { empty: emptyUnread, subtitle: await subtitle() }, emptyUnread)

  r34NativeDone(record, singleUi && batchOk && allRead.length === 3 && auditsExact && zero && emptyUnread, { actorId: recipient.identity, ids, singleKey, batchKeys, allRead, auditCounts, finalSubtitle })
})
function r34UtcMs(value: unknown): number {
  const raw = String(value ?? '').replace(' ', 'T')
  return Date.parse(raw.endsWith('Z') || raw.includes('+') || raw.lastIndexOf('-') > 10 ? raw : raw + 'Z')
}
function r34CompanyDay(instant: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(instant))
  const value = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return value.year + '-' + value.month + '-' + value.day
}
const R34_DUE_CLI_SOURCE = String.raw`require getcwd().'/vendor/autoload.php'; $app = require getcwd().'/bootstrap/app.php'; $app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap(); $input=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR); $instant=Carbon\CarbonImmutable::parse($input['frozen_utc'])->utc(); $app->instance(App\Shared\Time\Clock::class,new App\Shared\Time\FrozenClock($instant)); $code=Illuminate\Support\Facades\Artisan::call('reporting:subscriptions:run-due',['--limit'=>100]); echo json_encode(['command'=>'reporting:subscriptions:run-due --limit=100','command_exit'=>$code,'frozen_utc'=>$instant->toIso8601ZuluString(),'observed_clock_utc'=>$app->make(App\Shared\Time\Clock::class)->now()->toIso8601ZuluString(),'actual_process_utc'=>gmdate('c'),'app_env'=>config('app.env'),'queue_connection'=>config('queue.default')],JSON_THROW_ON_ERROR); exit($code);`
async function r34SubscriptionFixtures(context: ProbeContext) {
  return context.memo('r34-report-subscriptions-fixtures', async () => {
    const day = await context.today(); const org = await context.organization('r34_subscription_scope'); const outsideOrg = await context.organization('r34_subscription_outside')
    const position = await context.position('r34_subscription_scope', { org_unit_id: org.id }); const outsidePosition = await context.position('r34_subscription_outside', { org_unit_id: outsideOrg.id })
    const subject = await context.employee('r34_subscription_inside'); const outsideSubject = await context.employee('r34_subscription_outside')
    for (const [employee, organization, ownerPosition] of [[subject, org, position], [outsideSubject, outsideOrg, outsidePosition]] as const) await context.create('/v1/employments/' + employee.employmentId + '/assignments', { org_unit_id: organization.id, position_id: ownerPosition.id, assignment_type: 'PRIMARY', is_primary: true, valid_from: day, valid_to: shiftDate(day, 180) })
    const recipientDefinition: R34RoleDefinition = { pages: ['reports', 'notifications'], capabilities: [r34Grant('reporting.report.read', 'ORG_SUBTREE', 'P2_SENSITIVE', org.id), r34Grant('notification.read')], ui_permissions: [{ permission_key: 'reporting.report', operations: ['read'] }] }
    const recipientRole = await r34CreateRole(context, 'SUBSCRIPTION_RECIPIENT', recipientDefinition); const lostRole = await r34CreateRole(context, 'SUBSCRIPTION_RECIPIENT_GRANT_LOSS', recipientDefinition)
    const ownerRole = await r34CreateRole(context, 'SUBSCRIPTION_OWNER', { pages: ['reports'], capabilities: [r34Grant('reporting.subscription.manage'), r34Grant('reporting.report.read')], ui_permissions: [{ permission_key: 'reporting.report', operations: ['read'] }] })
    const recipient = await r34Actor(context, 'r34subscriptionrecipient', [recipientRole]); const lostRecipient = await r34Actor(context, 'r34subscriptiongrantloss', [lostRole]); const owner = await r34Actor(context, 'r34subscriptionowner', [ownerRole])
    const filters = { org_unit_id: org.id }; const subscriptions: { label: string; id: number; response: ApiResponse; due: string }[] = []
    for (const [label, actor] of [['positive', recipient], ['paused', recipient], ['deleted', recipient], ['grant-loss', lostRecipient]] as const) {
      const response = await owner.api('POST', '/v1/reporting/subscriptions', { definition_code: 'WORKFORCE_HEADCOUNT', recipient_user_id: actor.identity, frequency: 'DAILY', filters }, idempotency('r34-subscription-' + label))
      if (response.status !== 201) throw new Error('R34_DAILY_SUBSCRIPTION_OWNING_CREATE_FAILED')
      const due = String(dataOf(response).nextRunAt)
      if (!Number.isFinite(r34UtcMs(due))) throw new Error('R34_DAILY_SUBSCRIPTION_NEXT_RUN_REQUIRED')
      subscriptions.push({ label, id: idOf(dataOf(response)), response, due })
    }
    const positive = r34IamRequired(subscriptions.find(subscription => subscription.label === 'positive'), 'R34_POSITIVE_SUBSCRIPTION_REQUIRED')
    const paused = r34IamRequired(subscriptions.find(subscription => subscription.label === 'paused'), 'R34_PAUSED_SUBSCRIPTION_REQUIRED')
    const deleted = r34IamRequired(subscriptions.find(subscription => subscription.label === 'deleted'), 'R34_DELETED_SUBSCRIPTION_REQUIRED')
    const lost = r34IamRequired(subscriptions.find(subscription => subscription.label === 'grant-loss'), 'R34_GRANT_LOSS_SUBSCRIPTION_REQUIRED')
    const pause = await owner.api('PATCH', '/v1/reporting/subscriptions/' + paused.id, { active: false }, idempotency('r34-subscription-pause'))
    const deletion = await owner.api('DELETE', '/v1/reporting/subscriptions/' + deleted.id, {}, idempotency('r34-subscription-delete'))
    if (pause.status !== 200 || deletion.status !== 200) throw new Error('R34_BEFORE_DUE_PAUSE_DELETE_REQUIRED')
    const installer = await context.session('installer'); const current = await installer.api('GET', '/v1/roles/' + lostRole + '/authorization')
    const authorization = dataOf(current); const expectedVersion = Number(authorization.version); const catalogVersion = Number(authorization.catalog_version)
    if (current.status !== 200 || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 || !Number.isSafeInteger(catalogVersion) || catalogVersion < 0) r34FixtureFailure('R34_GRANT_LOSS_AUTHORIZATION_VERSION_REQUIRED')
    const revoked = await installer.api('PUT', '/v1/roles/' + lostRole + '/authorization', { expected_version: expectedVersion, catalog_version: catalogVersion, pages: ['reports', 'notifications'], capabilities: [r34Grant('notification.read')], ui_permissions: [{ permission_key: 'reporting.report', operations: ['read'] }], reason: 'R34订阅到期前撤销收件人报表授权' }, idempotency('r34-subscription-recipient-revoke'))
    context.setupProvenance.push({ fixture: 'r34-subscription-recipient-revoke', actorId: installer.identity, roleCode: lostRole, read: current.provenance, publication: revoked.provenance, status: revoked.status, reason: reasonOf(revoked) })
    if (revoked.status !== 200) throw new Error('R34_BEFORE_DUE_RECIPIENT_GRANT_LOSS_REQUIRED')
    const me = await recipient.api('GET', '/v1/me'); const timezone = String(dataOf(me).tenant_timezone)
    new Intl.DateTimeFormat('en-GB', { timeZone: timezone }).format(new Date())
    context.fixtures.r34Subscriptions188 = { synthetic: true, ownerActorId: owner.identity, recipientActorId: recipient.identity, lostRecipientActorId: lostRecipient.identity, recipientRole, lostRole, ownerRole, employmentId: subject.employmentId, employeeNo: subject.employeeNo, outsideEmploymentId: outsideSubject.employmentId, outsideEmployeeNo: outsideSubject.employeeNo, organizationId: org.id, filters, timezone, subscriptions: subscriptions.map(subscription => ({ label: subscription.label, id: subscription.id, nextRunAt: subscription.due, provenance: subscription.response.provenance })), pause: pause.provenance, deletion: deletion.provenance, revoked: revoked.provenance, nativePath: '/reports' }
    return { recipient, lostRecipient, owner, subject, outsideSubject, org, filters, subscriptions, positive, paused, deleted, lost, timezone, revoked }
  })
}
registerApi(['BUG-0188'], async (context, record) => {
  const fixture = await r34SubscriptionFixtures(context)
  const positive = fixture.positive; const due = new Date(r34UtcMs(positive.due)).toISOString(); const asOf = r34CompanyDay(due, fixture.timezone)
  record.check('real-daily-subscription-created', 'positive_api', 'Owning daily API persisted real nextRunAt for scoped recipient', { status: positive.response.status, subscription: dataOf(positive.response), id: positive.id }, positive.response.status === 201 && dataOf(positive.response).frequency === 'DAILY' && dataOf(positive.response).active === true && Number(dataOf(positive.response).recipientUserId) === fixture.recipient.identity, positive.response.provenance)
  const grants = Array.isArray(fixture.recipient.permissions.grants) ? fixture.recipient.permissions.grants as Evidence[] : []
  record.check('real-recipient-scoped-authority', 'positive_api', 'Actual recipient ORG_SUBTREE report authority covers owning organization', { actorId: fixture.recipient.identity, grants: grants.filter(grant => grant.capability === 'reporting.report.read'), organizationId: fixture.org.id }, grants.some(grant => grant.capability === 'reporting.report.read' && grant.anchor_type === 'ORG_SUBTREE' && Number(grant.anchor_id) === fixture.org.id), fixture.recipient.authProvenance)
  const beforeRun = await context.db.count('report_runs', 'requested_by = ?', [fixture.recipient.identity])
  const minusInstant = new Date(r34UtcMs(due) - 1000).toISOString()
  const minus = runOwnerCli(context, R34_DUE_CLI_SOURCE, { frozen_utc: minusInstant })
  const validCli = (proof: Evidence, instant: string) => proof.exit === 0 && proof.command_exit === 0 && proof.command === 'reporting:subscriptions:run-due --limit=100' && proof.queue_connection === 'redis' && proof.app_env === 'production' && proof.runtime_project === context.options.runtimeProject && proof.source_fingerprint === manifest?.source_fingerprint && r34UtcMs(proof.frozen_utc) === r34UtcMs(instant) && r34UtcMs(proof.observed_clock_utc) === r34UtcMs(instant)
  same(record, 'due-minus-one-zero-occurrence', 'owner_db', { occurrences: 0, reportRuns: beforeRun }, { occurrences: await context.db.count('report_subscription_executions', 'subscription_id = ?', [positive.id]), reportRuns: await context.db.count('report_runs', 'requested_by = ?', [fixture.recipient.identity]) }, minus)
  const atDue = runOwnerCli(context, R34_DUE_CLI_SOURCE, { frozen_utc: due })
  record.check('same-source-owned-cli-provenance', 'downstream', 'Existing due CLI alone injects FrozenClock; verified source/project, real Redis, production HTTP worker', { minus, atDue, httpWorkerClock: 'SYSTEM_UNMODIFIED' }, validCli(minus, minusInstant) && validCli(atDue, due), atDue)
  const rows = await r34Poll(() => context.db.rows('SELECT id, subscription_id, recipient_user_id, definition_code, status, failure_reason, report_run_id, notification_id, scheduled_for, as_of, filters_json FROM report_subscription_executions WHERE subscription_id = ? ORDER BY id', [positive.id]), rows => rows.length === 1 && rows[0]?.status === 'COMPLETED' && Number(rows[0]?.notification_id) > 0)
  same(record, 'due-exactly-one-occurrence', 'owner_db', 1, rows.length, atDue)
  const execution = r34IamRequired(rows[0], 'R34_REAL_SUBSCRIPTION_EXECUTION_REQUIRED'); const executionId = Number(execution.id); const runId = Number(execution.report_run_id); const notificationId = Number(execution.notification_id)
  record.check('real-redis-worker-completed', 'owner_db', 'Actual worker completion with committed run and notification', execution, execution.status === 'COMPLETED' && Number.isSafeInteger(runId) && runId > 0 && Number.isSafeInteger(notificationId) && notificationId > 0 && execution.failure_reason === null, atDue)
  if (rows.length !== 1 || execution.status !== 'COMPLETED' || !Number.isSafeInteger(runId) || runId < 1 || !Number.isSafeInteger(notificationId) || notificationId < 1) throw new Error('R34_REAL_SUBSCRIPTION_WORKER_COMPLETION_REQUIRED')
  const owners = await context.db.rows('SELECT id, definition_code, requested_by, as_of, filters_json, row_count, status FROM report_runs WHERE id = ?', [runId]); const owner = r34IamRequired(owners[0], 'R34_SCHEDULED_REPORT_RUN_OWNER_REQUIRED')
  record.check('scheduled-run-owner-metadata', 'owner_db', { id: runId, requestedBy: fixture.recipient.identity, rowCount: 1, definition: 'WORKFORCE_HEADCOUNT', status: 'COMPLETED' }, owner, Number(owner.id) === runId && Number(owner.requested_by) === fixture.recipient.identity && Number(owner.row_count) === 1 && owner.definition_code === 'WORKFORCE_HEADCOUNT' && owner.status === 'COMPLETED', atDue)
  same(record, 'scheduled-run-exact-filters-as-of', 'owner_db', { executionAsOf: asOf, runAsOf: asOf, executionFilters: fixture.filters, runFilters: fixture.filters, scheduledFor: r34UtcMs(due) }, { executionAsOf: String(execution.as_of).slice(0, 10), runAsOf: String(owner.as_of).slice(0, 10), executionFilters: r34Json(execution.filters_json), runFilters: r34Json(owner.filters_json), scheduledFor: r34UtcMs(execution.scheduled_for) }, atDue)
  const notification = r34IamRequired((await context.db.rows('SELECT id, user_id, type, payload_json FROM notifications WHERE id = ?', [notificationId]))[0], 'R34_SCHEDULED_NOTIFICATION_OWNER_REQUIRED')
  same(record, 'scheduled-notification-identifier-only', 'downstream', { id: notificationId, userId: fixture.recipient.identity, type: 'REPORT_READY', payload: { execution_id: executionId } }, { id: Number(notification.id), userId: Number(notification.user_id), type: notification.type, payload: r34Json(notification.payload_json) }, atDue)
  const details = await fixture.recipient.api('GET', '/v1/reporting/subscription-executions/' + executionId)
  positiveOrStop(record, 'recipient-execution-200', details)
  const detailData = dataOf(details)
  const deliveries = await r34Poll(() => context.db.rows('SELECT notification_id, recipient_user_id, channel, status, attempts, last_error, provider_message_id FROM notification_deliveries WHERE notification_id = ? AND recipient_user_id = ?', [notificationId, fixture.recipient.identity]), rows => rows.length === 1 && ['SENT', 'FAILED'].includes(String(rows[0]?.status)), 15_000)
  const delivery = r34IamRequired(deliveries[0], 'R34_ACTUAL_NOTIFICATION_DELIVERY_REQUIRED')
  record.check('actual-provider-delivery-state', 'downstream', 'Actual delivery ledger/API agree; SENT requires provider receipt and failure stays explicit', { delivery, apiStatus: detailData.deliveryStatus, apiError: detailData.deliveryError }, deliveries.length === 1 && ['SENT', 'FAILED'].includes(String(delivery.status)) && detailData.deliveryStatus === delivery.status && Number(delivery.attempts) >= 1 && (delivery.status === 'SENT' ? typeof delivery.provider_message_id === 'string' && delivery.provider_message_id.length > 0 : typeof delivery.last_error === 'string' && delivery.last_error.length > 0), details.provenance)
  if (delivery.status !== 'SENT') r34Associated(record, 'EXTERNAL_PROVIDER_SENT_NOT_RUN', 'Actual delivery is ' + String(delivery.status) + '; no provider credential or fake sender is introduced. Native in-app metadata and actual failure remain required.')
  const repeated = runOwnerCli(context, R34_DUE_CLI_SOURCE, { frozen_utc: due })
  same(record, 'repeated-due-zero-extra-occurrence-run', 'owner_db', { executions: 1, reportRuns: beforeRun + 1 }, { executions: await context.db.count('report_subscription_executions', 'subscription_id = ?', [positive.id]), reportRuns: await context.db.count('report_runs', 'requested_by = ?', [fixture.recipient.identity]) }, repeated)
  const latestDue = new Date(Math.max(...fixture.subscriptions.map(subscription => r34UtcMs(subscription.due))) + 1000).toISOString()
  const allDue = runOwnerCli(context, R34_DUE_CLI_SOURCE, { frozen_utc: latestDue })
  record.check('188-later-owned-due-cli', 'downstream', 'Owned CLI reaches each original negative schedule', allDue, validCli(allDue, latestDue), allDue)
  same(record, 'paused-before-due-zero-occurrence', 'owner_db', 0, await context.db.count('report_subscription_executions', 'subscription_id = ?', [fixture.paused.id]), allDue)
  same(record, 'deleted-before-due-zero-occurrence', 'owner_db', 0, await context.db.count('report_subscription_executions', 'subscription_id = ?', [fixture.deleted.id]), allDue)
  const lostRows = await r34Poll(() => context.db.rows('SELECT id, status, failure_reason, report_run_id, notification_id FROM report_subscription_executions WHERE subscription_id = ?', [fixture.lost.id]), rows => rows.length === 1 && rows[0]?.status === 'FAILED')
  const lostExecution = r34IamRequired(lostRows[0], 'R34_GRANT_LOSS_FAILED_EXECUTION_REQUIRED')
  const lostRuns = await context.db.count('report_runs', 'requested_by = ?', [fixture.lostRecipient.identity])
  record.check('grant-loss-failed-occurrence-zero-runs', 'negative_api', 'Grant loss permits one FAILED/RECIPIENT_NOT_AUTHORIZED occurrence with no report', { rows: lostRows, reportRuns: lostRuns }, lostRows.length === 1 && lostExecution.status === 'FAILED' && lostExecution.failure_reason === 'RECIPIENT_NOT_AUTHORIZED' && lostExecution.report_run_id === null && lostRuns === 0, fixture.revoked.provenance)
  same(record, 'grant-loss-zero-notification', 'downstream', { notificationId: null, notifications: 0, deliveries: 0 }, { notificationId: lostExecution.notification_id, notifications: await context.db.count('notifications', 'user_id = ?', [fixture.lostRecipient.identity]), deliveries: await context.db.count('notification_deliveries', 'recipient_user_id = ?', [fixture.lostRecipient.identity]) }, fixture.revoked.provenance)
  const outsider = await fixture.owner.api('GET', '/v1/reporting/subscription-executions/' + executionId)
  record.http('outsider-execution-denied', outsider, 404)
  record.check('188-recipient-metadata-has-no-rows', 'positive_api', 'Occurrence contains stored identifiers and delivery metadata only', { keys: Object.keys(detailData), executionId: detailData.executionId, runId: detailData.reportRunId }, Number(detailData.executionId) === executionId && Number(detailData.reportRunId) === runId && !Object.hasOwn(detailData, 'rows') && !Object.hasOwn(detailData, 'items'), details.provenance)
  context.cache.set('r34-subscription-188-execution', { fixture, executionId, runId, notificationId, asOf, delivery })
  const subscriptionsFixture = r34IamRequired(context.fixtures.r34Subscriptions188, 'R34_SUBSCRIPTIONS_FIXTURE_REQUIRED')
  Object.assign(subscriptionsFixture, { executionId, reportRunId: runId, notificationId, nativePath: '/reports?subscription_execution=' + executionId, cliProofs: [minus, atDue, repeated, allDue], delivery })
})
register(['BUG-0188'], async (context, record) => {
  const state = context.cache.get('r34-subscription-188-execution') as { fixture: Awaited<ReturnType<typeof r34SubscriptionFixtures>>; executionId: number; runId: number; notificationId: number; asOf: string } | undefined
  if (!state) { record.block('API_SUBSCRIPTION_188_EXECUTION_REQUIRED'); return }
  const actor = state.fixture.recipient; const page = actor.page
  const detailsPromise = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/reporting/subscription-executions/' + state.executionId); void detailsPromise.catch(() => undefined);
  const runPromise = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/reporting/run' && response.request().method() === 'POST'); void runPromise.catch(() => undefined);
  await page.goto(context.origin + '/reports?subscription_execution=' + state.executionId)
  const details = await r34NativeResponse(context, actor, await detailsPromise); const rerun = await r34NativeResponse(context, actor, await runPromise); await settle(page)
  const banner = page.getByTestId('subscription-execution-banner'); const bannerText = await banner.textContent()
  const bannerPass = details.status === 200 && Number(dataOf(details).executionId) === state.executionId && await visible(banner) && bannerText?.includes('订阅') === true
  record.check('recipient-native-execution-banner', 'browser', 'Exact native occurrence banner through recipient-only API', { status: details.status, executionId: dataOf(details).executionId, banner: bannerText, actorId: actor.identity }, bannerPass, details.provenance)
  const rerunId = Number(dataOf(rerun).runId); const rows = listOf(rerun); const table = page.getByTestId('report-run-table'); const content = await table.textContent()
  const firstRerunRow = r34IamRequired(rows[0], 'R34_NATIVE_SUBSCRIPTION_RERUN_ROW_REQUIRED')
  const owner = await context.db.rows('SELECT id, requested_by, as_of, row_count FROM report_runs WHERE id = ?', [rerunId])
  const firstRerunOwner = r34IamRequired(owner[0], 'R34_NATIVE_SUBSCRIPTION_RERUN_OWNER_REQUIRED')
  const rerunPass = rerun.status === 200 && Number.isSafeInteger(rerunId) && rerunId > 0 && rerunId !== state.runId && dataOf(rerun).as_of === state.asOf && rows.length === 1 && firstRerunRow.employee_no === state.fixture.subject.employeeNo && Number(firstRerunOwner.requested_by) === actor.identity && Number(firstRerunOwner.row_count) === 1 && await visible(table) && content?.includes(state.fixture.subject.employeeNo) === true && !content.includes(state.fixture.outsideSubject.employeeNo)
  record.check('native-rerun-new-id-current-scope', 'browser', 'New owning run ID uses live recipient scope; exact A table excludes B', { scheduledRunId: state.runId, nativeRunId: rerunId, rows, owner, asOf: dataOf(rerun).as_of, unrelatedPresent: content?.includes(state.fixture.outsideSubject.employeeNo) }, rerunPass, rerun.provenance)
  r34NativeDone(record, bannerPass && rerunPass, { actorId: actor.identity, executionId: state.executionId, scheduledRunId: state.runId, nativeRunId: rerunId, bannerPass, rerunPass })
})
/* R34 IAM REPORTING ENGAGEMENT END */

/* R34 PAYROLL TALENT START */

type PayTalentPayrollFixture = {
  employee: SyntheticEmployee; period: string; schemeId: number; schemeCode: string; runId: number
  preparer: NativeSession; reviewer: NativeSession; approver: NativeSession; publisher: NativeSession
  reopenApprovers: NativeSession[]; compensationId: number; overtimeRecordIds: number[]; provenance: Evidence[]; runResponse?: ApiResponse
}
type PayTalentPayrollOptions = { employee?: SyntheticEmployee; period?: string; noOvertime?: boolean; runType?: 'REGULAR' | 'OFF_CYCLE' | 'BONUS'; deferRun?: boolean; salaryMinor?: number }
type PayTalentTrainingFixture = { employee: SyntheticEmployee; program: OwnerFixture; plan: OwnerFixture; course: OwnerFixture; session: OwnerFixture; enrollment?: OwnerFixture; date: string; timezone: string; startsAt: string; endsAt: string }

const payTalentRequirements: Record<string, string[]> = {
  'BUG-0166/1': ['confirmed-ot-owner-source', 'assigned-run-settle-200', 'unassigned-and-other-run-denied', 'settlement-replay-and-method-conflict', 'settlement-unique-owner-facts', 'settlement-payroll-input-once', 'native-ot-membership', 'original-browser-criterion'],
  'BUG-0169/1': ['fresh-specialist-create-201', 'server-preparer-membership', 'own-read-lock-calculate', 'no-prepare-and-other-run-denied', 'denied-run-zero-owner-writes', 'native-specialist-create', 'original-browser-criterion'],
  'BUG-0174/1': ['real-calculated-payroll-fixture', 'independent-review-approve-200', 'actual-approval-decision-effect', 'approved-review-409', 'approved-history-snapshots-unchanged', 'approved-review-zero-success-audit', 'native-approved-no-review', 'original-browser-criterion'],
  'BUG-0175/1': ['input-locked-no-reopen-action', 'input-locked-reopen-409', 'duplicate-and-unauthorized-approvers-denied', 'unchanged-input-reopen-409', 'changed-input-reopen-200', 'reopen-old-snapshot-new-version', 'native-reopen-state-consistency', 'original-browser-criterion'],
  'BUG-0176/1': ['real-closed-regular', 'regular-no-void-action', 'regular-forced-void-and-cancel-409', 'regular-history-unchanged', 'lawful-unpublished-correction-void', 'sealed-correction-no-void-action', 'native-regular-no-void', 'original-browser-criterion'],
  'BUG-0184/1': ['current-source-mysql-rr-proof', 'same-plan-version-month-201-409', 'logical-record-integer-contributions', 'different-plan-positive', 'real-payroll-benefit-input-once', 'freeze-before-reverse-immutable', 'reverse-before-freeze-empty-no-fallback', 'real-import-preview-update', 'import-grant-loss-403-ready-zero-writes', 'native-benefit-dom-net', 'native-benefit-conflict-payroll-source', 'original-browser-criterion'],
  'BUG-0185/1': ['direct-three-money-fields-422', 'direct-terms-zero-writes', 'legal-nonmoney-terms-201', 'contract-terms-history-unchanged', 'real-compensation-payroll-source', 'native-contract-history-owner', 'native-contract-reference', 'native-payroll-compensation-source', 'native-contract-salary-display', 'native-contract-compensation-source', 'original-browser-criterion'],
  'BUG-0187/1': ['outside-enrollment-plan-months-409', 'invalid-month-zero-ledger-audit', 'inside-month-201', 'inside-contributions-exact', 'native-benefit-period-validation', 'original-browser-criterion'],
  'BUG-0189/1': ['real-course-session-checkin', 'wrong-course-attempt-denied', 'sessionless-course-attempt-201', 'invalid-attempt-zero-owner-writes', 'correct-attempt-source-completion', 'training-record-report-derived', 'native-exam-course-source', 'native-wrong-course-mismatch-error', 'original-browser-criterion'],
  'BUG-0190/1': ['cancel-real-enrollment-200', 'cancelled-new-checkin-409', 'cancelled-zero-checkin-audit', 'active-checkin-201', 'cancelled-existing-checkin-replay-stable', 'native-cancelled-checkin-state', 'original-browser-criterion'],
  'BUG-0191/1': ['api-created-empty-terminal-sessions', 'terminal-new-enrollment-409', 'terminal-zero-owner-writes', 'historical-new-key-replay-stable', 'scheduled-enrollment-positive', 'native-terminal-enrollment-state', 'original-browser-criterion'],
  'BUG-0196/1': ['outside-malformed-rate-422', 'invalid-rate-zero-plan-audit', 'legal-zero-one-rate-201', 'exact-scaled-decimal-rates', 'native-percent-rate-validation', 'original-browser-criterion'],
  'BUG-0199/1': ['old-plan-disjoint-continuation-422', 'predecessor-history-zero-writes', 'same-plan-window-continuation-201', 'partial-overlap-remains-legal', 'new-plan-window-positive', 'invalid-month-still-409', 'native-plan-window-validation', 'original-browser-criterion'],
  'BUG-0215/4': ['plan-boundary-open-fixtures', 'plan-as-of-exact-ids-total-pages', 'plan-as-of-invalid-422', 'plan-read-zero-writes', 'native-plan-as-of', 'original-browser-criterion'],
  'BUG-0215/5': ['canonical-session-date-fixtures', 'session-as-of-exact-unpaged-ids-total', 'session-as-of-invalid-422', 'session-read-zero-writes', 'native-session-as-of', 'original-browser-criterion'],
  'BUG-0215/6': ['explicit-session-enrollment-fixtures', 'enrollment-as-of-exact-unpaged-ids-total', 'enrollment-as-of-invalid-422', 'enrollment-read-zero-writes', 'native-enrollment-as-of', 'original-browser-criterion'],
}
for (const [recipe, names] of Object.entries(payTalentRequirements)) {
  registerAcceptance([recipe], { required_names: names, required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'R34 Step10 原触发器、真实授权 owner API/只读 DB/下游与原生页面；MCP另独立执行。' })
}

function payTalentAt<T>(values: readonly T[], index: number): T {
  const value = values[index]
  if (value === undefined) throw Object.assign(new Error('ACTUAL_OWNER_ROW_OR_TUPLE_REQUIRED'), { code: 'ACTUAL_OWNER_ROW_OR_TUPLE_REQUIRED' })
  return value
}
function payTalentInteger(value: unknown): number {
  const number = Number(value)
  if (!Number.isSafeInteger(number)) throw new Error('INTEGER_MINOR_UNIT_REQUIRED')
  return number
}
function payTalentJson(value: unknown): Evidence {
  if (typeof value === 'string') { const parsed = JSON.parse(value) as unknown; return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Evidence : {} }
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Evidence : {}
}
function payTalentMonth(date: string, offset: number): string {
  return new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + offset, 1)).toISOString().slice(0, 7)
}
async function payTalentOwned(context: ProbeContext, actor: NativeSession, route: string, payload: Evidence, label: string, statuses = [200, 201, 202]): Promise<ApiResponse> {
  const response = await actor.api('POST', route, payload, idempotency('r34-paytalent-' + label))
  context.setupProvenance.push({ route, ...response.provenance })
  if (!statuses.includes(response.status)) throw new Error('R34_PAYTALENT_OWNING_FIXTURE_REJECTED:' + route + ':' + response.status)
  return response
}
async function payTalentPeriod(context: ProbeContext, label: string): Promise<string> {
  return context.memo('paytalent-period:' + label, async () => {
    const today = await context.today()
    for (let back = 1; back <= 24; back++) {
      const period = payTalentMonth(today, -back)
      const occupied = await context.db.count('payroll_runs', 'period = ? AND status <> ?', [period, 'CANCELLED'])
      const reserved = Object.values(context.fixtures).some(fixture => fixture.reservedPayrollPeriod === period)
      if (occupied === 0 && !reserved) { context.fixtures['paytalent_period_' + label] = { synthetic: true, reservedPayrollPeriod: period }; return period }
    }
    throw new Error('UNFROZEN_UNOCCUPIED_HISTORICAL_PERIOD_REQUIRED')
  })
}
async function payTalentEmployee(context: ProbeContext, label: string, from: string): Promise<SyntheticEmployee> {
  return context.memo('paytalent-employee:' + label, async () => {
    const person = await context.create('/v1/persons', { legal_name: '合成 R34 ' + context.tag + '_' + label })
    const employment = await context.create('/v1/employments', { person_id: person.id, employee_no: context.tag + '_PT_' + label, employment_type: 'FULL_TIME', status: 'ACTIVE', valid_from: from, hire_date: from, seniority_start_date: from }, ['employment_id'])
    const employee = { synthetic: true, personId: person.id, employmentId: employment.id, employeeNo: String(employment.payload.employee_no), date: from, creation: [person.response.provenance ?? {}, employment.response.provenance ?? {}] }
    context.fixtures['paytalent_employee_' + label] = employee
    return employee
  })
}
async function payTalentActor(context: ProbeContext, label: string, roles: string[]): Promise<NativeSession> {
  // Earning periods are historical facts. Payroll management and approval use
  // current authority; provisionActor applies the installer's finite ceiling.
  return provisionActor(context, label, roles)
}
async function payTalentTrainingActor(context: ProbeContext): Promise<NativeSession> {
  return provisionActor(context, 'paytalent_training', ['TRAINING_ADMIN'])
}
async function payTalentParameterActor(context: ProbeContext): Promise<NativeSession> {
  const role = await r34CreateRole(context, 'PAYTALENT_PARAMETERS', { pages: ['benefits'], capabilities: [r34Grant('payroll.parameters.manage', 'COMPANY', 'P2_SENSITIVE'), r34Grant('benefit.read', 'COMPANY', 'P1_INTERNAL')], ui_permissions: [] })
  return provisionActor(context, 'paytalent_parameters', [role])
}
async function payTalentReopenActor(context: ProbeContext): Promise<NativeSession> {
  const role = await r34CreateRole(context, 'PAYTALENT_REOPEN', {
    pages: ['payroll', 'payroll-run-detail'],
    capabilities: ['payroll.run.read', 'payroll.run.reopen'].map(capability => ({ capability, anchor_type: 'PAYROLL_RUN', anchor_mode: 'DYNAMIC', anchor_key: 'assigned_run', field_profile: 'P2_SENSITIVE' })),
    ui_permissions: [{ permission_key: 'payroll.run', operations: ['read'] }, { permission_key: 'payroll.run.detail', operations: ['read'] }],
  })
  return provisionActor(context, 'paytalent_reopen', [role])
}
async function payTalentCompensation(context: ProbeContext, actor: NativeSession, employee: SyntheticEmployee, period: string, schemeId: number, label: string, amount = 5_000_000): Promise<number> {
  const created = await payTalentOwned(context, actor, '/v1/payroll/employee-plans', { employment_id: employee.employmentId, effective_from: period + '-01', effective_to: payTalentMonth(period + '-01', 1) + '-01', base_salary_cents: amount, currency: 'CNY', payroll_scheme_id: schemeId, payroll_scheme_version: 1, status: 'ACTIVE' }, 'compensation-' + label)
  return idOf(dataOf(created), ['id', 'compensation_id'])
}
async function payTalentDemoBaseline(context: ProbeContext, preparer: NativeSession, reviewer: NativeSession): Promise<SyntheticEmployee[]> {
  return context.memo('paytalent-demo-baseline', async () => {
    const codes = ['DEMO-0001', 'DEMO-0002', 'DEMO-0003', 'DEMO-0004', 'DEMO-0005', 'DEMO-0006']
    const rows = await context.db.rows('SELECT id, person_id, employee_no, valid_from FROM employments WHERE source_type = ? AND employee_no IN (?, ?, ?, ?, ?, ?) ORDER BY employee_no', ['DEMO_SEED', ...codes])
    if (rows.length !== codes.length || rows.some((row, index) => row.employee_no !== codes[index])) throw new harness.Prerequisite('EXACT_SYNTHETIC_DEMO_SEED_BASELINE_REQUIRED')
    const employees: SyntheticEmployee[] = rows.map(row => ({ synthetic: true, employmentId: payTalentInteger(row.id), personId: payTalentInteger(row.person_id), employeeNo: String(row.employee_no), date: String(row.valid_from).slice(0, 10) }))
    const from = payTalentAt(employees.map(employee => employee.date).sort(), 0)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new harness.Prerequisite('DEMO_EMPLOYMENT_START_REQUIRED')
    for (const employee of employees) {
      const existing = await context.db.count('employee_compensations', 'employment_id = ?', [employee.employmentId])
      if (existing !== 0) throw new harness.Prerequisite('FRESH_ISOLATED_DEMO_BASELINE_REQUIRED')
    }
    const scheme = await payTalentOwned(context, preparer, '/v1/payroll/schemes', { code: context.tag + '_PAY_DEMO_BASELINE', name: '合成 R34 Demo 开放薪酬基线', currency: 'CNY', valid_from: from, valid_to: '9999-12-31', items: [{ item_code: 'R34_ZERO', label: '合成零额规则', category: 'EARNING', calculation: 'FORMULA_LIMITED', formula: { type: 'const', value: '0' }, sort_order: 10, taxable: false }] }, 'demo-baseline-scheme', [201])
    const schemeId = idOf(dataOf(scheme))
    const items = await context.db.rows('SELECT id FROM payroll_scheme_items WHERE scheme_id = ? AND item_code = ? ORDER BY id', [schemeId, 'R34_ZERO'])
    if (items.length !== 1) throw new harness.Prerequisite('ACTUAL_DEMO_BASELINE_SCHEME_ITEM_REQUIRED')
    const rule = await payTalentOwned(context, preparer, '/v1/payroll/scheme-items/' + payTalentInteger(payTalentAt(items, 0).id) + '/rules', { ast: { type: 'const', value: '0' }, stage: 'EARNING', dependencies: [], rounding_mode: 'HALF_UP' }, 'demo-baseline-rule', [201])
    await payTalentOwned(context, reviewer, '/v1/payroll/rules/' + idOf(dataOf(rule), ['id', 'rule_version_id']) + '/publish', {}, 'demo-baseline-publish', [200])
    const compensations: Evidence[] = []
    for (const employee of employees) {
      const response = await payTalentOwned(context, preparer, '/v1/payroll/employee-plans', { employment_id: employee.employmentId, effective_from: employee.date, effective_to: null, base_salary_cents: 5_000_000, currency: 'CNY', payroll_scheme_id: schemeId, payroll_scheme_version: 1, status: 'ACTIVE' }, 'demo-baseline-compensation-' + employee.employmentId, [201])
      compensations.push({ employmentId: employee.employmentId, compensationId: idOf(dataOf(response)), effectiveFrom: employee.date, effectiveTo: null, provenance: response.provenance })
    }
    context.fixtures.paytalent_demo_baseline = { synthetic: true, employees, schemeId, from, compensations, policy: 'Only these six code-owned Demo seed subjects; open-ended owner versions, no historical mutation and no compensation for unrelated pending employees.' }
    return employees
  })
}
async function payTalentHistoricalTimeFacts(context: ProbeContext, employee: SyntheticEmployee, period: string): Promise<void> {
  await context.memo('paytalent-time-facts:' + employee.employmentId + ':' + period, async () => {
    if (period >= (await context.today()).slice(0, 7)) throw new harness.Prerequisite('ESTABLISHED_HISTORICAL_TIME_PROCESSING_BOUNDARY_REQUIRED')
    const hr = await context.session('hr')
    const calendarResponse = await hr.api('GET', '/v1/time/calendars?year=' + period.slice(0, 4))
    const calendar = dataOf(calendarResponse)
    if (calendarResponse.status !== 200 || calendar.timezone !== context.options.companyTimezone || !Array.isArray(calendar.workweek) || !Array.isArray(calendar.holidays)) throw new harness.Prerequisite('REAL_COMPANY_CALENDAR_REQUIRED')
    const workweek = calendar.workweek.map(payTalentInteger)
    const holidays = calendar.holidays.map(payTalentJson)
    let date: string | undefined
    for (let offset = 0; offset < 31; offset++) {
      const candidate = shiftDate(period + '-01', offset)
      if (!candidate.startsWith(period)) break
      if (candidate < employee.date) continue
      const holiday = holidays.find(row => row.date === candidate)
      const weekday = new Date(candidate + 'T12:00:00Z').getUTCDay() || 7
      if (holiday ? holiday.type === 'MAKEUP' : workweek.includes(weekday)) { date = candidate; break }
    }
    if (!date) throw new harness.Prerequisite('ACTUAL_EMPLOYED_WORKING_DAY_REQUIRED')
    const fixtureKey = 'paytalent_time_' + employee.employmentId + '_' + period
    const shift = await payTalentOwned(context, hr, '/v1/time/shifts', { code: ('R34_' + context.tag.slice(-8) + '_' + employee.employmentId + '_' + period.replace('-', '')).slice(0, 32), name: '合成 R34 真实出勤班次', start_local_time: '09:00', end_local_time: '18:00', break_minutes: 60, standard_hours_decimal: '8.000000', valid_from: period + '-01', valid_to: payTalentMonth(period + '-01', 1) + '-01' }, fixtureKey + '-shift', [201])
    const shiftId = idOf(dataOf(shift))
    const schedule = await payTalentOwned(context, hr, '/v1/time/shift-schedules', { employment_id: employee.employmentId, business_date: date, shift_template_id: shiftId }, fixtureKey + '-schedule', [201])
    const timezone = context.options.companyTimezone
    if (!timezone) throw new harness.Prerequisite('REAL_COMPANY_TIMEZONE_REQUIRED')
    const punches = await payTalentOwned(context, hr, '/v1/time/punches/import', { employment_id: employee.employmentId, punches: [9, 18].map(hour => ({ punched_at_utc: localInstant(date, hour, timezone), source: 'IMPORT', device_id: fixtureKey.slice(0, 64) })) }, fixtureKey + '-punches', [200])
    const requested = await payTalentOwned(context, hr, '/v1/time/attendance/recalculate', { month: period, employment_id: employee.employmentId }, fixtureKey + '-recalculate', [202])
    const jobId = idOf(dataOf(requested))
    let job: Evidence = dataOf(requested)
    await expect.poll(async () => {
      const response = await hr.api('GET', '/v1/time/attendance/recalculations/' + jobId)
      job = dataOf(response)
      context.fixtures[fixtureKey] = { ...employee, period, businessDate: date, shiftId, jobId, job, schedule: schedule.provenance, punches: punches.provenance, requested: requested.provenance, response: response.provenance }
      if (response.status !== 200 || ['FAILED', 'BLOCKED'].includes(String(job.status))) throw new harness.Prerequisite('REAL_ATTENDANCE_RECALCULATION_NOT_COMPLETED:' + String(job.failureReason ?? response.status))
      return job.status
    }, { timeout: 60_000, intervals: [100, 250, 500, 1000] }).toBe('COMPLETED')
    const days = await context.db.rows('SELECT id, employment_id, business_date, shift_template_id, status, scheduled_minutes, worked_minutes, absence_minutes, source_hash FROM attendance_days WHERE employment_id = ? AND business_date = ?', [employee.employmentId, date])
    const day = payTalentAt(days, 0)
    if (days.length !== 1 || day.status !== 'NORMAL' || payTalentInteger(day.shift_template_id) !== shiftId || payTalentInteger(day.scheduled_minutes) !== 480 || payTalentInteger(day.worked_minutes) !== 480 || payTalentInteger(day.absence_minutes) !== 0 || typeof day.source_hash !== 'string' || day.source_hash.length !== 64 || payTalentInteger(job.failedUnits) !== 0) throw new harness.Prerequisite('REAL_SCHEDULED_POSITIVE_ATTENDANCE_DAY_REQUIRED')
    context.fixtures[fixtureKey] = { ...context.fixtures[fixtureKey], day, job }
    return job
  })
}
async function payTalentPayrollFixture(context: ProbeContext, label: string, options: PayTalentPayrollOptions = {}): Promise<PayTalentPayrollFixture> {
  return context.memo('paytalent-payroll:' + label, async () => {
    const period = options.period ?? await payTalentPeriod(context, label)
    const from = period + '-01'
    const employee = options.employee ?? await payTalentEmployee(context, label, from)
    const preparer = await payTalentActor(context, label + '_preparer', ['PAYROLL_SPECIALIST'])
    const reviewer = await payTalentActor(context, label + '_reviewer', ['PAYROLL_APPROVER'])
    const approver = await payTalentActor(context, label + '_approver', ['PAYROLL_APPROVER'])
    const publisher = await payTalentActor(context, label + '_publisher', ['PAYROLL_APPROVER'])
    const reopenApprovers = [await payTalentActor(context, label + '_reopen_a', ['PAYROLL_APPROVER']), await payTalentActor(context, label + '_reopen_b', ['PAYROLL_APPROVER'])]
    const hr = await context.session('hr')
    const schemeCode = context.tag + '_PAY_' + label.toUpperCase()
    const scheme = await payTalentOwned(context, preparer, '/v1/payroll/schemes', { code: schemeCode, name: '合成 R34 薪酬 ' + label, currency: 'CNY', valid_from: from, valid_to: payTalentMonth(from, 1) + '-01', items: [{ item_code: 'R34_ZERO', label: '合成零额规则', category: 'EARNING', calculation: 'FORMULA_LIMITED', formula: { type: 'const', value: '0' }, sort_order: 10, taxable: false }] }, 'scheme-' + label, [201])
    const schemeId = idOf(dataOf(scheme))
    const items = await context.db.rows('SELECT id FROM payroll_scheme_items WHERE scheme_id = ? AND item_code = ? ORDER BY id', [schemeId, 'R34_ZERO'])
    if (items.length !== 1) throw new Error('ACTUAL_SCHEME_ITEM_REQUIRED')
    const rule = await payTalentOwned(context, preparer, '/v1/payroll/scheme-items/' + payTalentInteger(payTalentAt(items, 0).id) + '/rules', { ast: { type: 'const', value: '0' }, stage: 'EARNING', dependencies: [], rounding_mode: 'HALF_UP' }, 'rule-' + label, [201])
    await payTalentOwned(context, reviewer, '/v1/payroll/rules/' + idOf(dataOf(rule), ['id', 'rule_version_id']) + '/publish', {}, 'publish-rule-' + label, [200])
    await context.memo('paytalent-current-cutoff-parameters', async () => {
      const cutoffDay = new Date().toISOString().slice(0, 10)
      const versions: Evidence[] = []
      for (const [set, values] of Object.entries({ TAX: { THRESHOLD_CENTS: 500_000, brackets: [{ lower_bound_cents: 0, upper_bound_cents: null, rate_bps: 0, quick_deduction_cents: 0 }] }, SOCIAL_INSURANCE: { MIN_BASE_CENTS: 0, MAX_BASE_CENTS: 100_000_000, EMPLOYEE_RATE: '0.000000', EMPLOYER_RATE: '0.000000' }, HOUSING_FUND: { MIN_BASE_CENTS: 0, MAX_BASE_CENTS: 100_000_000, EMPLOYEE_RATE: '0.000000', EMPLOYER_RATE: '0.000000' }, ROUNDING: { MODE: 'HALF_UP' } })) {
        const response = await payTalentOwned(context, await payTalentParameterActor(context), '/v1/payroll/statutory-parameters', { parameter_set: set, version: context.tag + '_R34_' + set, effective_from: cutoffDay, effective_to: shiftDate(cutoffDay, 2), evidence_ref: 'R34 isolated synthetic current UTC cutoff owner API', is_demo: false, ...values }, 'parameter-' + set, [201])
        versions.push({ set, ...dataOf(response), provenance: response.provenance })
      }
      context.fixtures.paytalent_parameters = { synthetic: true, cutoffDay, effectiveTo: shiftDate(cutoffDay, 2), versions }
      return versions
    })
    const demo = await payTalentDemoBaseline(context, preparer, reviewer)
    const compensationId = await payTalentCompensation(context, preparer, employee, period, schemeId, label, options.salaryMinor)
    const overtimeRecordIds: number[] = []
    if (options.noOvertime === false) {
      const overtimeLabel = 'paytalent_' + label
      context.fixtures[overtimeLabel + '_subject'] = employee
      const overtime = await confirmedTimeOvertime(context, overtimeLabel, from, 60)
      if (overtime.employmentId !== employee.employmentId) throw new Error('REAL_TIME_SUBJECT_MATCH_REQUIRED')
      overtimeRecordIds.push(overtime.recordId)
      const manager = context.fixtures[overtimeLabel + '_manager']
      if (manager?.synthetic && Number.isSafeInteger(Number(manager.employmentId)) && !demo.some(subject => subject.employmentId === Number(manager.employmentId))) await payTalentCompensation(context, preparer, manager as SyntheticEmployee, period, schemeId, label + '_manager')
    }
    // Every historical run has real owner-derived attendance, including no-OT
    // fixtures. Demo compensation is initialized once before later old periods.
    if (period < (await context.today()).slice(0, 7)) {
      const timeLabel = 'paytalent_time_' + label
      context.fixtures[timeLabel + '_subject'] = employee
      await timeHistoricalTeam(context, timeLabel, from)
      for (const subject of [employee, ...demo.filter(subject => subject.date <= from)]) await payTalentHistoricalTimeFacts(context, subject, period)
    }
    let runId = 0
    let runResponse: ApiResponse | undefined
    if (!options.deferRun) {
      const created = await payTalentOwned(context, preparer, '/v1/payroll/runs', { scheme_id: schemeId, period, run_type: options.runType ?? 'REGULAR', rule_version: context.tag + '_' + label, overtime_record_ids: overtimeRecordIds }, 'run-' + label, [201])
      runId = idOf(dataOf(created))
      runResponse = created
      for (const [actor, member_role] of [[reviewer, 'REVIEWER'], [approver, 'APPROVER'], [publisher, 'PUBLISHER'], [publisher, 'DISBURSER'], ...reopenApprovers.map(actor => [actor, 'APPROVER'])] as [NativeSession, string][]) {
        await payTalentOwned(context, preparer, '/v1/payroll/runs/' + runId + '/members', { user_id: actor.identity, member_role, reason: 'R34独立真实职责分离成员' }, 'member-' + label + '-' + actor.identity + '-' + member_role, [201])
      }
      for (const recordId of overtimeRecordIds) await payTalentOwned(context, preparer, '/v1/overtime/records/' + recordId + '/settlements', { method: 'PAY', reason: 'R34真实工资输入结算' }, 'settle-' + label + '-' + recordId, [201])
      await payTalentOwned(context, hr, '/v1/time/attendance/closings', { month: period }, 'time-close-' + label, [200, 201])
    }
    const fixture = { employee, period, schemeId, schemeCode, runId, preparer, reviewer, approver, publisher, reopenApprovers, compensationId, overtimeRecordIds, provenance: context.setupProvenance.slice(), runResponse }
    context.fixtures['paytalent_payroll_' + label] = { synthetic: true, employmentId: employee.employmentId, period, schemeId, schemeCode, runId, compensationId, overtimeRecordIds, actorIds: { preparer: preparer.identity, reviewer: reviewer.identity, approver: approver.identity, publisher: publisher.identity, reopenApprovers: reopenApprovers.map(actor => actor.identity) }, nativePath: '/payroll/runs/' + runId }
    return fixture
  })
}
async function payTalentCalculate(context: ProbeContext, fixture: PayTalentPayrollFixture, record: RecipeRecord, name: string): Promise<void> {
  const locked = await fixture.preparer.api('POST', '/v1/payroll/runs/' + fixture.runId + '/lock-inputs', {}, idempotency('r34-lock-' + fixture.runId))
  positiveOrStop(record, name + '-lock', locked, 200)
  const calculated = await fixture.preparer.api('POST', '/v1/payroll/runs/' + fixture.runId + '/calculate', {}, idempotency('r34-calculate-' + fixture.runId))
  positiveOrStop(record, name + '-calculate', calculated, 200)
  const row = payTalentAt((await context.db.rows('SELECT status FROM payroll_runs WHERE id = ?', [fixture.runId])), 0)
  same(record, name, 'positive_api', 'CALCULATED', row?.status, calculated.provenance)
  if (row?.status !== 'CALCULATED') throw new Error('REAL_CALCULATED_PAYROLL_WITHOUT_BLOCKERS_REQUIRED')
}
async function payTalentApprove(_context: ProbeContext, fixture: PayTalentPayrollFixture, record: RecipeRecord): Promise<void> {
  const reviewed = await fixture.reviewer.api('POST', '/v1/payroll/runs/' + fixture.runId + '/review', { comment: 'R34独立真实复核' }, idempotency('r34-review-' + fixture.runId))
  const approved = await fixture.approver.api('POST', '/v1/payroll/runs/' + fixture.runId + '/approve', { comment: 'R34独立真实批准' }, idempotency('r34-approve-' + fixture.runId))
  positiveOrStop(record, 'independent-review-200', reviewed, 200)
  positiveOrStop(record, 'independent-approve-200', approved, 200)
  same(record, 'independent-review-approve-200', 'positive_api', ['REVIEWED', 'APPROVED'], [dataOf(reviewed).status, dataOf(approved).status], approved.provenance)
}
async function payTalentClose(context: ProbeContext, fixture: PayTalentPayrollFixture, record: RecipeRecord): Promise<void> {
  await payTalentApprove(context, fixture, record)
  for (const [action, payload] of [['publish', { reason: 'R34真实发布合成工资' }], ['mark-paid', { manual_confirmation_reason: 'R34合成工资真实人工登记付款证据' }], ['close', {}]] as [string, Evidence][]) {
    const response = await fixture.publisher.api('POST', '/v1/payroll/runs/' + fixture.runId + '/' + action, payload, idempotency('r34-' + action + '-' + fixture.runId))
    positiveOrStop(record, 'actual-payroll-' + action, response, 200)
  }
}
async function payTalentPayrollHistory(context: ProbeContext, runId: number): Promise<Evidence> {
  return { run: await context.db.rows('SELECT * FROM payroll_runs WHERE id = ?', [runId]), snapshots: await context.db.rows('SELECT * FROM payroll_input_snapshots WHERE run_id = ? ORDER BY id', [runId]), employees: await context.db.rows('SELECT * FROM payroll_run_employees WHERE run_id = ? ORDER BY id', [runId]), payslips: await context.db.rows('SELECT * FROM payslips WHERE run_id = ? ORDER BY id', [runId]), workflow: await context.db.rows('SELECT * FROM cases WHERE id IN (SELECT approval_case_id FROM payroll_runs WHERE id = ?) ORDER BY id', [runId]) }
}
async function payTalentTrainingFixture(context: ProbeContext, label: string, options: { enroll?: boolean; from?: string; to?: string } = {}): Promise<PayTalentTrainingFixture> {
  return context.memo('paytalent-training:' + label, async () => {
    await payTalentTrainingActor(context)
    const date = options.from ?? await context.today()
    const to = options.to ?? date
    const timezone = context.options.companyTimezone
    if (!timezone) throw new Error('CANONICAL_COMPANY_TIMEZONE_REQUIRED')
    const employee = await context.employee('paytalent_training_' + label)
    const plan = await context.create('/v1/training/plans', { code: context.tag + '_TPL_' + label, title: '合成 R34 培训计划 ' + label, year: Number(date.slice(0, 4)), budget_cents: 500_000, currency: 'CNY' }, ['plan_id'], 'paytalent_training')
    const course = await context.create('/v1/training/courses', { code: context.tag + '_TCO_' + label, title: '合成 R34 课程 ' + label, plan_id: plan.id, delivery_mode: 'ONSITE', duration_minutes: 120, cost_cents: 20_000, currency: 'CNY' }, ['course_id'], 'paytalent_training')
    const program = await context.create('/v1/training/programs', { code: context.tag + '_TPR_' + label, title: '合成 R34 培训项目 ' + label, default_capacity: 5 }, ['program_id'], 'paytalent_training')
    const startsAt = localInstant(date, 9, timezone)
    const endsAt = localInstant(to, 11, timezone)
    const session = await context.create('/v1/training/sessions', { program_id: program.id, plan_id: plan.id, course_id: course.id, starts_on: date, ends_on: to, starts_at: startsAt, ends_at: endsAt, capacity: 5 }, ['session_id'], 'paytalent_training')
    const enrollment = options.enroll === false ? undefined : await context.create('/v1/training/enrollments', { session_id: session.id, employment_id: employee.employmentId }, ['enrollment_id'], 'paytalent_training')
    const fixture = { employee, program, plan, course, session, enrollment, date, timezone, startsAt, endsAt }
    context.fixtures['paytalent_training_' + label] = { ...employee, programId: program.id, planId: plan.id, courseId: course.id, sessionId: session.id, enrollmentId: enrollment?.id ?? null, date, timezone, startsAt, endsAt, actorLabel: 'paytalent_training', nativePath: '/training?program=' + program.id + '&session=' + session.id }
    return fixture
  })
}
async function payTalentBenefitPlan(context: ProbeContext, label: string, from: string, to: string | null, rates: { employee: string; employer: string } = { employee: '0.080000', employer: '0.160000' }): Promise<OwnerFixture> {
  return context.create('/v1/benefits/plans', { code: (context.tag + '_BEN_' + label).toUpperCase(), name: '合成 R34 福利 ' + label, employee_rate: rates.employee, employer_rate: rates.employer, effective_from: from, effective_to: to }, ['id'], 'hr')
}
async function payTalentEnrollment(context: ProbeContext, employee: SyntheticEmployee, planId: number, from: string, to: string | null, base: number): Promise<OwnerFixture> {
  return context.create('/v1/benefits/enrollments', { employment_id: employee.employmentId, plan_id: planId, effective_from: from, effective_to: to, base_amount_cents: base }, ['id'], 'hr')
}
async function payTalentBenefitLedger(context: ProbeContext, employeeId: number, planId: number, period: string): Promise<Evidence[]> {
  return context.db.rows('SELECT t.* FROM benefit_transactions t JOIN benefit_enrollments e ON e.id = t.enrollment_id WHERE e.employment_id = ? AND e.plan_id = ? AND t.period = ? ORDER BY t.id', [employeeId, planId, period])
}
function payTalentMySqlProof(record: RecipeRecord): void {
  const evidence = '../../fixtures/r34-mysql/'
  const log = readFileSync(require.resolve(evidence + 'mysql-benefit-concurrency-green.log'), 'utf8')
  const jsonLines = (text: string): Evidence[] => text.split(/\r?\n/).filter(line => line.startsWith('{')).flatMap(line => { try { return [JSON.parse(line) as Evidence] } catch { return [] } })
  const headers = jsonLines(log).filter(value => value.phase === 'green' && Array.isArray(value.source))
  const last = headers.at(-1)
  const sources = (last?.source ?? []) as { file: string; sha256: string }[]
  const sourceMatches = sources.length === 3 && sources.every(source => createHash('sha256').update(readFileSync(require.resolve('../../../../' + source.file))).digest('hex').toUpperCase() === source.sha256)
  const green = jsonLines(log).reverse().find(value => value.run_id === last?.run_id && value.phase === 'green' && value.ended_at_utc)
  const redLog = readFileSync(require.resolve(evidence + 'mysql-benefit-concurrency-red.log'), 'utf8')
  const red = jsonLines(redLog).reverse().find(value => value.run_id === 'c5820daebc8640a6b94fecc0' && value.phase === 'red' && value.ended_at_utc)
  const redHeader = jsonLines(redLog).reverse().find(value => value.run_id === red?.run_id && Array.isArray(value.source))
  const redBeginLine = redLog.split(/\r?\n/).reverse().find(line => {
    if (!line.startsWith('{')) return false
    try { const value = JSON.parse(line) as Evidence; return value.run_id === redHeader?.run_id && value.phase === 'red' && Array.isArray(value.source) } catch { return false }
  })
  const redSegment = redBeginLine ? redLog.slice(redLog.lastIndexOf(redBeginLine)) : ''
  const repro = redSegment.split(/\r?\n/).filter(line => line.startsWith('[benefit-rr-evidence] ')).flatMap(line => { try { const value = JSON.parse(line.slice('[benefit-rr-evidence] '.length)) as Evidence; const workers = value.workers as { a?: Evidence; b?: Evidence }; return [{ scenario: value.scenario, a: workers.a?.status, b: workers.b?.status, records: value.logical_record_count }] } catch { return [] } })
  const xml = readFileSync(require.resolve(evidence + 'mysql-benefit-concurrency-green.junit.xml'), 'utf8')
  const suite = xml.match(/<testsuite\b[^>]*>/)?.[0] ?? ''
  const counts = /tests="6"/.test(suite) && /assertions="210"/.test(suite) && /failures="0"/.test(suite) && /errors="0"/.test(suite) && /skipped="0"/.test(suite) && (xml.match(/<testcase\b/g) ?? []).length === 6
  const redXml = readFileSync(require.resolve(evidence + 'mysql-benefit-concurrency-red.junit.xml'), 'utf8')
  const redSuite = redXml.match(/<testsuite\b[^>]*>/)?.[0] ?? ''
  const redCounts = /tests="2"/.test(redSuite) && /assertions="25"/.test(redSuite) && /failures="2"/.test(redSuite) && /errors="0"/.test(redSuite) && /skipped="0"/.test(redSuite)
  const cleanup = JSON.parse(readFileSync(require.resolve(evidence + 'cleanup.json'), 'utf8')) as unknown
  const cleanupRuns: Evidence[] = []
  const collect = (value: unknown): void => { if (Array.isArray(value)) { value.forEach(collect); return }; if (!value || typeof value !== 'object') return; const object = value as Evidence; if (object.run_id === green?.run_id || object.run_id === red?.run_id) cleanupRuns.push(object); Object.values(object).forEach(collect) }
  collect(cleanup)
  const clean = (value: Evidence | undefined): boolean => value?.residual_count === 0 && Array.isArray(value.cleanup_errors) && value.cleanup_errors.length === 0
  const accepted = sourceMatches && counts && redCounts && suite.includes('BenefitPeriodConcurrencyTest') && green?.primary_exit === 0 && green.phase_accepted === true && clean(green) && red?.primary_exit === 1 && red.phase_accepted === true && clean(red) && repro.length === 2 && repro.every(row => row.a === 201 && row.b === 201 && row.records === 2)
  record.check('current-source-mysql-rr-proof', 'downstream', 'Raw phase exits/current three hashes/exact six210 GREEN and two25 correct RED; complete events, warnings/risky guard accepted and owned residual0', { runId: last?.run_id, redRunId: red?.run_id, sourceMatches, counts, redCounts, repro, green, red, cleanupRuns, junit_sha256: createHash('sha256').update(xml).digest('hex'), runnerFinished: log.includes('Test Runner Finished') }, accepted && log.includes('Test Runner Finished') && redSegment.includes('Test Runner Finished'))
}


function payTalentRegisterApi(ids: string[], handler: RecipeExecutor, branch = 1): void {
  registerApi(ids, async (context, record) => {
    const names = payTalentRequirements[record.value.recipe_id]
    if (!names) throw Object.assign(new Error('FIXED_PAYTALENT_REQUIREMENT_REQUIRED'), { code: 'FIXED_PAYTALENT_REQUIREMENT_REQUIRED' })
    record.require(...names)
    await handler(context, record)
  }, branch)
}
function payTalentActions(response: ApiResponse): string[] {
  const actions = dataOf(response).allowed_actions
  if (!Array.isArray(actions) || !actions.every(action => typeof action === 'string')) throw new Error('REAL_ALLOWED_ACTION_STRING_LIST_REQUIRED')
  return actions as string[]
}
async function payTalentInput(context: ProbeContext, runId: number, employmentId: number): Promise<{ row: Evidence; payload: Evidence }> {
  const rows = await context.db.rows('SELECT * FROM payroll_input_snapshots WHERE run_id = ? AND employment_id = ? AND snapshot_type = ? ORDER BY snapshot_version DESC, id DESC', [runId, employmentId, 'INPUT'])
  if (!rows.length) throw new Error('ACTUAL_PAYROLL_INPUT_SNAPSHOT_REQUIRED')
  return { row: payTalentAt(rows, 0), payload: payTalentJson(payTalentAt(rows, 0).payload_json) }
}

payTalentRegisterApi(['BUG-0169'], async (context, record) => {
  const fixture = await payTalentPayrollFixture(context, '0169')
  if (!fixture.runResponse) throw new Error('ACTUAL_CREATE_RESPONSE_REQUIRED')
  positiveOrStop(record, 'fresh-specialist-create-201', fixture.runResponse, 201)
  const run = payTalentAt((await context.db.rows('SELECT prepared_by, scheme_id, period FROM payroll_runs WHERE id = ?', [fixture.runId])), 0)
  const members = await context.db.rows('SELECT user_id, member_role FROM payroll_run_members WHERE run_id = ? ORDER BY id', [fixture.runId])
  record.check('server-preparer-membership', 'owner_db', { preparer: fixture.preparer.identity, role: 'PREPARER', scheme: fixture.schemeId, period: fixture.period }, { run, members }, payTalentInteger(run?.prepared_by) === fixture.preparer.identity && payTalentInteger(run.scheme_id) === fixture.schemeId && run.period === fixture.period && members.filter(row => payTalentInteger(row.user_id) === fixture.preparer.identity && row.member_role === 'PREPARER').length === 1, fixture.runResponse.provenance)
  const own = await fixture.preparer.api('GET', '/v1/payroll/runs/' + fixture.runId)
  positiveOrStop(record, 'own-run-read-200', own, 200)
  await payTalentCalculate(context, fixture, record, 'own-read-lock-calculate')
  const outsider = await provisionActor(context, '0169_outside', ['PAYROLL_SPECIALIST'])
  const noPrepare = await provisionActor(context, '0169_no_prepare', ['AUDITOR'])
  const before = await payTalentPayrollHistory(context, fixture.runId)
  const denied = [await noPrepare.api('POST', '/v1/payroll/runs', { scheme_id: fixture.schemeId, period: await payTalentPeriod(context, '0169_denied') }, idempotency('r34-no-prepare'), { allowErrorResponse: true }), await outsider.api('GET', '/v1/payroll/runs/' + fixture.runId, undefined, undefined, { allowErrorResponse: true }), await outsider.api('POST', '/v1/payroll/runs/' + fixture.runId + '/lock-inputs', {}, idempotency('r34-outside-lock'), { allowErrorResponse: true })]
  denied.forEach((response, index) => record.http('no-prepare-and-other-run-denied-' + index, response, [403, 404]))
  record.check('no-prepare-and-other-run-denied', 'negative_api', 'Missing capability and independent nonmember return403/404', denied.map(response => ({ status: response.status, reason: reasonOf(response) })), denied.every(response => [403, 404].includes(response.status)))
  same(record, 'denied-run-zero-owner-writes', 'downstream', before, await payTalentPayrollHistory(context, fixture.runId))
  context.fixtures.paytalent_0169 = { ...context.fixtures.paytalent_payroll_0169, ownAllowedActions: payTalentActions(own), actorLabel: '0169_preparer' }
})

payTalentRegisterApi(['BUG-0166'], async (context, record) => {
  const date = await context.today()
  const period = date.slice(0, 7)
  const employee = await payTalentEmployee(context, '0166', period + '-01')
  context.fixtures['0166_assigned' + '_subject'] = employee
  await timeHistoricalTeam(context, '0166_assigned', date)
  const confirmed = await confirmedTimeOvertime(context, '0166_assigned', date, 60)
  const unassignedPeriod = await payTalentPeriod(context, '0166_unassigned')
  const unassigned = await confirmedTimeOvertime(context, '0166_unassigned', unassignedPeriod + '-01', 60)
  if (confirmed.employmentId !== employee.employmentId) throw new harness.Prerequisite('REAL_0166_SUBJECT_MATCH_REQUIRED')
  const fixture = await payTalentPayrollFixture(context, '0166', { employee, period, noOvertime: true, deferRun: true })
  // Run assignment is made only by Payroll's createRun owner command.
  const assignedRun = await fixture.preparer.api('POST', '/v1/payroll/runs', { scheme_id: fixture.schemeId, period: fixture.period, run_type: 'REGULAR', overtime_record_ids: [confirmed.recordId] }, idempotency('r34-0166-assigned-run'))
  positiveOrStop(record, '0166-assigned-run-201', assignedRun, 201)
  const runId = idOf(dataOf(assignedRun))
  const source = await context.db.rows('SELECT * FROM overtime_records WHERE id IN (?, ?) ORDER BY id', [confirmed.recordId, unassigned.recordId])
  record.check('confirmed-ot-owner-source', 'owner_db', 'Confirmed actual policy/approval source and server assigned exact run, unassigned sibling null', { confirmed, unassigned, source, runId }, source.length === 2 && source.some(row => payTalentInteger(row.id) === confirmed.recordId && payTalentInteger(row.payroll_run_id) === runId) && source.some(row => payTalentInteger(row.id) === unassigned.recordId && row.payroll_run_id === null))
  const positive = await fixture.preparer.api('POST', '/v1/overtime/records/' + confirmed.recordId + '/settlements', { method: 'PAY', reason: 'R34合成真实工资结算' }, idempotency('r34-0166-pay'))
  positiveOrStop(record, '0166-first-settle-201', positive, 201)
  const outsider = await provisionActor(context, '0166_other_run', ['PAYROLL_SPECIALIST'])
  await payTalentOwned(context, outsider, '/v1/payroll/runs', { scheme_id: fixture.schemeId, period: fixture.period, run_type: 'BONUS' }, '0166-outsider-run', [201])
  const negatives = [await fixture.preparer.api('POST', '/v1/overtime/records/' + unassigned.recordId + '/settlements', { method: 'PAY', reason: 'R34未归属负例' }, idempotency('r34-0166-unassigned'), { allowErrorResponse: true }), await outsider.api('POST', '/v1/overtime/records/' + confirmed.recordId + '/settlements', { method: 'PAY', reason: 'R34其他批次负例' }, idempotency('r34-0166-other'), { allowErrorResponse: true })]
  negatives.forEach((response, index) => record.http('0166-scope-negative-' + index, response, 404))
  record.check('unassigned-and-other-run-denied', 'negative_api', 'Unassigned and real other-run specialist both404', negatives.map(response => ({ status: response.status, reason: reasonOf(response) })), negatives.every(response => response.status === 404))
  const replay = await fixture.preparer.api('POST', '/v1/overtime/records/' + confirmed.recordId + '/settlements', { method: 'PAY', reason: 'R34同方式重放' }, idempotency('r34-0166-replay'))
  positiveOrStop(record, 'assigned-run-settle-200', replay, 200)
  const conflict = await fixture.preparer.api('POST', '/v1/overtime/records/' + confirmed.recordId + '/settlements', { method: 'TIMEOFF', reason: 'R34不同方式冲突' }, idempotency('r34-0166-conflict'), { allowErrorResponse: true })
  record.check('settlement-replay-and-method-conflict', 'negative_api', 'Same method200 same settlement; different method409', { positive: dataOf(positive), replay: dataOf(replay), conflict: { status: conflict.status, reason: reasonOf(conflict) } }, replay.status === 200 && idOf(dataOf(positive), ['settlement_id']) === idOf(dataOf(replay), ['settlement_id']) && dataOf(positive).replayed === false && dataOf(replay).replayed === true && dataOf(replay).method === 'PAY' && conflict.status === 409)
  const settlements = await context.db.rows('SELECT * FROM overtime_settlements WHERE overtime_record_id IN (?, ?) ORDER BY id', [confirmed.recordId, unassigned.recordId])
  record.check('settlement-unique-owner-facts', 'owner_db', 'Exactly one PAY settlement for assigned source, zero for unassigned', settlements, settlements.length === 1 && payTalentInteger(payTalentAt(settlements, 0).overtime_record_id) === confirmed.recordId && payTalentAt(settlements, 0).method === 'PAY')
  context.fixtures.paytalent_0166 = { synthetic: true, runId, period: fixture.period, businessDate: date, recordId: confirmed.recordId, unassignedId: unassigned.recordId, unassignedPeriod, employmentId: confirmed.employmentId, actorLabel: '0166_preparer', timeClosed: false, nativePath: '/payroll/runs/' + runId }
  const closing = await (await context.session('hr')).api('POST', '/v1/time/attendance/closings', { month: fixture.period }, idempotency('r34-0166-final-close'), { allowErrorResponse: true })
  context.fixtures.paytalent_0166 = { ...context.fixtures.paytalent_0166, timeClosingStatus: closing.status, timeClosingReason: reasonOf(closing), timeClosingResponse: closing.provenance }
  if (![200, 201].includes(closing.status)) {
    record.value.associated_regressions.push({ scope: '0166_CURRENT_MONTH_TIME_PREREQUISITE', result: 'BLOCKED', month: period, status: closing.status, reason: reasonOf(closing), owner: dataOf(closing), basis: 'Current-month recalculation has no processing boundary. Seed Demo1/4 have no manager for correction; their existing PRIMARY/history is preserved. Completed settlement and null sibling facts cannot substitute for closed Time inputs.' })
    record.block('0166_REAL_CURRENT_MONTH_TIME_FACTS_REQUIRED')
    record.pending('0166_CLOSED_TIME_INPUT_NATIVE_NOT_RUN', 'Settlement/payroll input and original native criteria remain NOT RUN until the actual owner can close this month.')
    return
  }
  context.fixtures.paytalent_0166 = { ...context.fixtures.paytalent_0166, timeClosed: true, timeClosingId: idOf(dataOf(closing), ['closure_id', 'id']) }
  const locked = await fixture.preparer.api('POST', '/v1/payroll/runs/' + runId + '/lock-inputs', {}, idempotency('r34-0166-inputs'))
  positiveOrStop(record, '0166-actual-lock-200', locked, 200)
  const input = await payTalentInput(context, runId, confirmed.employmentId)
  const attendance = payTalentJson(input.payload.attendance)
  record.check('settlement-payroll-input-once', 'downstream', 'Actual closed Time facts contain60 PAY minutes once for subject', { attendance, inputHash: input.row.source_hash, recordId: confirmed.recordId }, payTalentInteger(attendance.overtime_minutes ?? attendance.overtime_pay_minutes) === 60 && typeof attendance.source_hash === 'string' && attendance.source_hash.length === 64)
})

payTalentRegisterApi(['BUG-0174'], async (context, record) => {
  const fixture = await payTalentPayrollFixture(context, '0174')
  await payTalentCalculate(context, fixture, record, 'real-calculated-payroll-fixture')
  await payTalentApprove(context, fixture, record)
  const run = payTalentAt((await context.db.rows('SELECT approval_case_id, approval_effect_status, reviewed_by, approved_by FROM payroll_runs WHERE id = ?', [fixture.runId])), 0)
  const caseId = payTalentInteger(run.approval_case_id)
  const decisions = await context.db.rows('SELECT * FROM decisions WHERE case_id = ? ORDER BY id', [caseId])
  const effects = await context.db.rows('SELECT * FROM effects WHERE case_id = ? ORDER BY id', [caseId])
  record.check('actual-approval-decision-effect', 'owner_db', 'One actual approval case with independent reviewer/approver and applied owner effect', { run, decisions, effects }, payTalentInteger(run.reviewed_by) === fixture.reviewer.identity && payTalentInteger(run.approved_by) === fixture.approver.identity && decisions.length === 1 && effects.length >= 1 && run.approval_effect_status === 'APPLIED')
  const before = { payroll: await payTalentPayrollHistory(context, fixture.runId), decisions, effects }
  const rejected = await fixture.reviewer.api('POST', '/v1/payroll/runs/' + fixture.runId + '/review', { comment: 'R34批准后普通复核反例' }, idempotency('r34-0174-negative'), { allowErrorResponse: true })
  record.http('approved-review-409', rejected, 409, 'PAYROLL_RUN_NOT_REVIEWABLE')
  same(record, 'approved-history-snapshots-unchanged', 'downstream', before, { payroll: await payTalentPayrollHistory(context, fixture.runId), decisions: await context.db.rows('SELECT * FROM decisions WHERE case_id = ? ORDER BY id', [caseId]), effects: await context.db.rows('SELECT * FROM effects WHERE case_id = ? ORDER BY id', [caseId]) })
  await zeroSuccessAudit(context, record, 'approved-review-zero-success-audit', rejected, 'payroll.run.reviewed')
  context.fixtures.paytalent_0174 = { ...context.fixtures.paytalent_payroll_0174, caseId, actorLabel: '0174_reviewer' }
})

payTalentRegisterApi(['BUG-0175'], async (context, record) => {
  const fixture = await payTalentPayrollFixture(context, '0175')
  const requester = await payTalentReopenActor(context)
  await payTalentOwned(context, fixture.preparer, '/v1/payroll/runs/' + fixture.runId + '/members', { user_id: requester.identity, member_role: 'REVIEWER', reason: 'R34具有重开能力的独立批次请求人' }, '0175-requester-member', [201])
  const payload = { approver_user_ids: fixture.reopenApprovers.map(actor => actor.identity), reason: 'R34独立双人重开合法理由' }
  const locked = await fixture.preparer.api('POST', '/v1/payroll/runs/' + fixture.runId + '/lock-inputs', {}, idempotency('r34-0175-lock'))
  positiveOrStop(record, '0175-input-lock-200', locked, 200)
  const inputLocked = await requester.api('GET', '/v1/payroll/runs/' + fixture.runId)
  const before = await payTalentPayrollHistory(context, fixture.runId)
  const invalidState = await requester.api('POST', '/v1/payroll/runs/' + fixture.runId + '/reopen', payload, idempotency('r34-0175-inputlocked'), { allowErrorResponse: true })
  same(record, 'input-locked-no-reopen-action', 'owner_db', false, payTalentActions(inputLocked).some(action => action.includes('reopen')), inputLocked.provenance)
  record.http('input-locked-reopen-409', invalidState, 409, 'RUN_NOT_REOPENABLE')
  same(record, '0175-inputlocked-zero-history', 'downstream', before, await payTalentPayrollHistory(context, fixture.runId))
  await payTalentCalculate(context, fixture, record, '0175-real-calculated')
  const unauthorized = await provisionActor(context, '0175_no_approve', ['AUDITOR'])
  const duplicate = await requester.api('POST', '/v1/payroll/runs/' + fixture.runId + '/reopen', { ...payload, approver_user_ids: [payTalentAt(fixture.reopenApprovers, 0).identity, payTalentAt(fixture.reopenApprovers, 0).identity] }, idempotency('r34-0175-duplicate'), { allowErrorResponse: true })
  const noAuthority = await requester.api('POST', '/v1/payroll/runs/' + fixture.runId + '/reopen', { ...payload, approver_user_ids: [payTalentAt(fixture.reopenApprovers, 0).identity, unauthorized.identity] }, idempotency('r34-0175-noauthority'), { allowErrorResponse: true })
  record.check('duplicate-and-unauthorized-approvers-denied', 'negative_api', 'Duplicate and unqualified real users422', [duplicate.status, noAuthority.status], duplicate.status === 422 && noAuthority.status === 422)
  const unchangedBefore = await payTalentPayrollHistory(context, fixture.runId)
  const unchanged = await requester.api('POST', '/v1/payroll/runs/' + fixture.runId + '/reopen', payload, idempotency('r34-0175-unchanged'), { allowErrorResponse: true })
  record.http('unchanged-input-reopen-409', unchanged, 409, 'INPUT_HASH_UNCHANGED')
  same(record, '0175-unchanged-zero-history', 'downstream', unchangedBefore, await payTalentPayrollHistory(context, fixture.runId))
  const plan = await payTalentBenefitPlan(context, '0175_changed', fixture.period + '-01', payTalentMonth(fixture.period + '-01', 1) + '-01')
  const enrollment = await payTalentEnrollment(context, fixture.employee, plan.id, fixture.period + '-01', null, 1_200_000)
  await payTalentOwned(context, await context.session('hr'), '/v1/benefits/transactions', { enrollment_id: enrollment.id, period: fixture.period }, '0175-new-input', [201])
  const reopened = await requester.api('POST', '/v1/payroll/runs/' + fixture.runId + '/reopen', payload, idempotency('r34-0175-changed'))
  positiveOrStop(record, 'changed-input-reopen-200', reopened, 200)
  const after = await payTalentPayrollHistory(context, fixture.runId)
  const oldSnapshots = unchangedBefore.snapshots as Evidence[]
  const newSnapshots = after.snapshots as Evidence[]
  const oldRun = payTalentAt((unchangedBefore.run as Evidence[]), 0)
  const newRun = payTalentAt((after.run as Evidence[]), 0)
  record.check('reopen-old-snapshot-new-version', 'downstream', 'Old snapshots unchanged; new immutable version/hash and exact independent approvers', { oldRun, newRun, oldSnapshotsHash: hash(oldSnapshots), preservedHash: hash(newSnapshots.filter(row => oldSnapshots.some(old => old.id === row.id))) }, newRun.status === 'INPUT_LOCKED' && payTalentInteger(newRun.snapshot_version) === payTalentInteger(oldRun.snapshot_version) + 1 && newRun.input_hash !== oldRun.input_hash && hash(oldSnapshots) === hash(newSnapshots.filter(row => oldSnapshots.some(old => old.id === row.id))))
  context.fixtures.paytalent_0175 = { ...context.fixtures.paytalent_payroll_0175, actorLabel: 'paytalent_reopen', requesterId: requester.identity, reopenApproverIds: payload.approver_user_ids, inputLockedObserved: { runId: fixture.runId, actions: payTalentActions(inputLocked), status: 'INPUT_LOCKED' }, currentStatus: 'INPUT_LOCKED' }
})

payTalentRegisterApi(['BUG-0176'], async (context, record) => {
  const fixture = await payTalentPayrollFixture(context, '0176')
  const states: Evidence[] = []
  for (const phase of ['DRAFT', 'CALCULATED', 'CLOSED']) {
    if (phase === 'CALCULATED') await payTalentCalculate(context, fixture, record, '0176-real-calculated')
    if (phase === 'CLOSED') await payTalentClose(context, fixture, record)
    const response = await fixture.preparer.api('GET', '/v1/payroll/runs/' + fixture.runId)
    positiveOrStop(record, '0176-read-' + phase, response, 200)
    states.push({ status: dataOf(response).status, actions: payTalentActions(response) })
  }
  same(record, 'real-closed-regular', 'positive_api', 'CLOSED', states.at(-1)?.status)
  record.check('regular-no-void-action', 'owner_db', 'REGULAR has no void-correction in DRAFT/CALCULATED/CLOSED', states, states.every(state => !(state.actions as string[]).some(action => action.includes('void'))))
  const before = await payTalentPayrollHistory(context, fixture.runId)
  const voided = await fixture.preparer.api('POST', '/v1/payroll/runs/' + fixture.runId + '/corrections/void', { reason: 'R34普通关账批次不得作废' }, idempotency('r34-0176-void-regular'), { allowErrorResponse: true })
  const cancelled = await fixture.preparer.api('POST', '/v1/payroll/runs/' + fixture.runId + '/cancel', { reason: 'R34已关账批次不得取消' }, idempotency('r34-0176-cancel-closed'), { allowErrorResponse: true })
  record.check('regular-forced-void-and-cancel-409', 'negative_api', 'Forced REGULAR void409 NOT_CORRECTION_RUN and CLOSED cancel409 RUN_SEALED', [{ status: voided.status, reason: reasonOf(voided) }, { status: cancelled.status, reason: reasonOf(cancelled) }], voided.status === 409 && reasonOf(voided) === 'NOT_CORRECTION_RUN' && cancelled.status === 409 && reasonOf(cancelled) === 'RUN_SEALED')
  same(record, 'regular-history-unchanged', 'downstream', before, await payTalentPayrollHistory(context, fixture.runId))
  const correction = await fixture.preparer.api('POST', '/v1/payroll/runs/' + fixture.runId + '/corrections', { period: fixture.period, reason: 'R34未发布独立合成更正批次' }, idempotency('r34-0176-correction'))
  positiveOrStop(record, '0176-correction-created', correction, 201)
  const correctionId = idOf(dataOf(correction))
  const validVoid = await fixture.preparer.api('POST', '/v1/payroll/runs/' + correctionId + '/corrections/void', { reason: 'R34合法未发布更正作废理由' }, idempotency('r34-0176-valid-void'))
  positiveOrStop(record, '0176-correction-void-200', validVoid, 200)
  const corrected = payTalentAt((await context.db.rows('SELECT run_type, correction_status, correction_of_run_id FROM payroll_runs WHERE id = ?', [correctionId])), 0)
  record.check('lawful-unpublished-correction-void', 'owner_db', 'Unpublished CORRECTION only becomes VOID with original baseline intact', corrected, corrected.run_type === 'CORRECTION' && corrected.correction_status === 'VOID' && payTalentInteger(corrected.correction_of_run_id) === fixture.runId)
  const sealed = await fixture.preparer.api('POST', '/v1/payroll/runs/' + fixture.runId + '/corrections', { period: fixture.period, reason: 'R34独立真实发布支付关账更正批次' }, idempotency('r34-0176-sealed-correction'))
  positiveOrStop(record, '0176-sealed-correction-created', sealed, 201)
  const sealedId = idOf(dataOf(sealed))
  if (sealedId === correctionId) throw new Error('INDEPENDENT_NONVOID_CORRECTION_REQUIRED')
  for (const [actor, member_role] of [[fixture.reviewer, 'REVIEWER'], [fixture.approver, 'APPROVER'], [fixture.publisher, 'PUBLISHER'], [fixture.publisher, 'DISBURSER']] as [NativeSession, string][]) await payTalentOwned(context, fixture.preparer, '/v1/payroll/runs/' + sealedId + '/members', { user_id: actor.identity, member_role, reason: 'R34独立更正职责成员' }, 'sealed-member-' + actor.identity + '-' + member_role, [201])
  const sealedFixture = { ...fixture, runId: sealedId }
  await payTalentCalculate(context, sealedFixture, record, '0176-correction-real-calculated')
  await payTalentClose(context, sealedFixture, record)
  const sealedBefore = await payTalentPayrollHistory(context, sealedId)
  const sealedRead = await fixture.preparer.api('GET', '/v1/payroll/runs/' + sealedId)
  positiveOrStop(record, '0176-sealed-read-200', sealedRead, 200)
  const sealedRejected = await fixture.preparer.api('POST', '/v1/payroll/runs/' + sealedId + '/corrections/void', { reason: 'R34已发布支付关账更正禁止作废' }, idempotency('r34-0176-sealed-void'), { allowErrorResponse: true })
  record.http('0176-sealed-void-409', sealedRejected, 409, 'CORRECTION_NOT_VOIDABLE')
  record.check('sealed-correction-no-void-action', 'downstream', 'Independent CLOSED correction: no void action, forced409, original and correction immutable', { status: dataOf(sealedRead).status, actions: payTalentActions(sealedRead), originalUnchanged: hash(before) === hash(await payTalentPayrollHistory(context, fixture.runId)), correctionUnchanged: hash(sealedBefore) === hash(await payTalentPayrollHistory(context, sealedId)) }, dataOf(sealedRead).run_type === 'CORRECTION' && dataOf(sealedRead).status === 'CLOSED' && !payTalentActions(sealedRead).some(action => action.includes('void')) && hash(before) === hash(await payTalentPayrollHistory(context, fixture.runId)) && hash(sealedBefore) === hash(await payTalentPayrollHistory(context, sealedId)))
  context.fixtures.paytalent_0176 = { ...context.fixtures.paytalent_payroll_0176, correctionId, sealedCorrectionId: sealedId, states, actorLabel: '0176_preparer' }
})


payTalentRegisterApi(['BUG-0196'], async (context, record) => {
  const actor = await context.session('hr')
  const date = await context.today()
  const failures: Evidence[] = []
  const zero: Evidence[] = []
  for (const [index, rate] of ['1.250000', '-0.000001', '0.02', 'not-a-rate'].entries()) {
    for (const field of ['employer_rate', 'employee_rate']) {
      const code = (context.tag + '_RATE_' + index + '_' + field).toUpperCase()
      const response = await actor.api('POST', '/v1/benefits/plans', { code, name: '合成 R34 无效费率', effective_from: date, employer_rate: '0.160000', employee_rate: '0.080000', [field]: rate }, idempotency('r34-rate-' + code), { allowErrorResponse: true })
      record.http('rate-' + field + '-' + index + '-422', response, 422, index === 0 ? 'BENEFIT_RATE_OUT_OF_RANGE' : index < 3 ? 'BENEFIT_RATE_SCALE' : undefined)
      failures.push({ field, rate, status: response.status, reason: reasonOf(response) })
      zero.push({ code, plans: await context.db.count('benefit_plans', 'code = ?', [code]), audit: (await context.requestAudit(response, 'benefit.plan.versioned')).length })
    }
  }
  record.check('outside-malformed-rate-422', 'negative_api', 'Both rates reject>1/negative/low precision/malformed with422', failures, failures.length === 8 && failures.every(row => row.status === 422))
  record.check('invalid-rate-zero-plan-audit', 'downstream', 'All invalid codes produce no plan or success audit', zero, zero.every(row => row.plans === 0 && row.audit === 0))
  const edges: Evidence[] = []
  const rateEdges: [string, string][] = [['ZERO', '0.000000'], ['ONE', '1.000000']]
  for (const [label, rate] of rateEdges) {
    const response = await actor.api('POST', '/v1/benefits/plans', { code: context.tag + '_RATE_' + label, name: '合成 R34 合法费率边界', effective_from: date, employer_rate: rate, employee_rate: rate }, idempotency('r34-rate-edge-' + label))
    positiveOrStop(record, 'edge-' + label + '-201', response, 201)
    const row = payTalentAt((await context.db.rows('SELECT id, employer_rate, employee_rate FROM benefit_plans WHERE id = ?', [idOf(dataOf(response))])), 0)
    const decimal = (value: unknown) => typeof value === 'string' && /^\d+\.\d{6,}$/.test(value) && value.replace(/0+$/, '').replace(/\.$/, '') === rate.replace(/0+$/, '').replace(/\.$/, '')
    edges.push({ status: response.status, rate, row, precise: decimal(row?.employee_rate) && decimal(row?.employer_rate) })
  }
  record.check('legal-zero-one-rate-201', 'positive_api', '0/1 are both201', edges.map(edge => edge.status), edges.every(edge => edge.status === 201))
  record.check('exact-scaled-decimal-rates', 'owner_db', 'Exact decimal strings with>=6 fractional digits', edges, edges.every(edge => edge.precise === true))
  context.fixtures.paytalent_0196 = { synthetic: true, date, failures, edges }
})

payTalentRegisterApi(['BUG-0187'], async (context, record) => {
  const date = await context.today()
  const period = payTalentMonth(date, 2)
  const from = period + '-01'
  const to = payTalentMonth(from, 2) + '-01'
  const employee = await context.employee('paytalent_0187')
  const plan = await payTalentBenefitPlan(context, '0187', from, to)
  const enrollment = await payTalentEnrollment(context, employee, plan.id, from, to, 1_200_000)
  const actor = await context.session('hr')
  const negatives: Evidence[] = []
  for (const outside of [payTalentMonth(from, -1), payTalentMonth(from, 2)]) {
    const response = await actor.api('POST', '/v1/benefits/transactions', { enrollment_id: enrollment.id, period: outside }, idempotency('r34-0187-' + outside), { allowErrorResponse: true })
    record.http('outside-month-' + outside, response, 409, 'BENEFIT_PERIOD_OUTSIDE_VALIDITY')
    negatives.push({ period: outside, status: response.status, reason: reasonOf(response), ledger: (await payTalentBenefitLedger(context, employee.employmentId, plan.id, outside)).length, audit: (await context.requestAudit(response, 'benefit.transaction.recorded')).length })
  }
  record.check('outside-enrollment-plan-months-409', 'negative_api', '[from,to) excludes before and at exclusive end month', negatives, negatives.every(row => row.status === 409 && row.reason === 'BENEFIT_PERIOD_OUTSIDE_VALIDITY'))
  record.check('invalid-month-zero-ledger-audit', 'downstream', 'Invalid periods produce zero ledger/audit', negatives, negatives.every(row => row.ledger === 0 && row.audit === 0))
  const positive = await actor.api('POST', '/v1/benefits/transactions', { enrollment_id: enrollment.id, period }, idempotency('r34-0187-inside'))
  positiveOrStop(record, 'inside-month-201', positive, 201)
  const ledger = await payTalentBenefitLedger(context, employee.employmentId, plan.id, period)
  record.check('inside-contributions-exact', 'owner_db', 'Exactly one RECORD personal96000/employer192000', ledger, ledger.length === 1 && payTalentAt(ledger, 0).entry_type === 'RECORD' && payTalentInteger(payTalentAt(ledger, 0).employee_amount_cents) === 96_000 && payTalentInteger(payTalentAt(ledger, 0).employer_amount_cents) === 192_000)
  context.fixtures.paytalent_0187 = { ...employee, planId: plan.id, enrollmentId: enrollment.id, period, outsidePeriod: payTalentMonth(from, 2), from, to }
})

payTalentRegisterApi(['BUG-0199'], async (context, record) => {
  const year = Number((await context.today()).slice(0, 4))
  const from = year + '-01-01'
  const end = year + '-07-01'
  const plan = await payTalentBenefitPlan(context, '0199_old', from, end)
  const actor = await context.session('hr')
  const negatives: Evidence[] = []
  for (const [index, previousTo] of [null, end].entries()) {
    for (const nextFrom of [end, year + '-08-01']) {
      const employee = await payTalentEmployee(context, '0199_' + index + '_' + nextFrom.slice(5, 7), from)
      const previous = await payTalentEnrollment(context, employee, plan.id, year + '-04-01', previousTo, 1_000_000)
      const before = await context.db.rows('SELECT * FROM benefit_enrollments WHERE employment_id = ? AND plan_id = ? ORDER BY id', [employee.employmentId, plan.id])
      const planBefore = await context.db.rows('SELECT * FROM benefit_plans WHERE id = ?', [plan.id])
      const response = await actor.api('POST', '/v1/benefits/enrollments', { employment_id: employee.employmentId, plan_id: plan.id, effective_from: nextFrom, effective_to: null, base_amount_cents: 1_200_000 }, idempotency('r34-0199-disjoint-' + employee.employmentId), { allowErrorResponse: true })
      record.http('disjoint-continuation-' + employee.employmentId, response, 422, 'BENEFIT_ENROLLMENT_OUTSIDE_PLAN')
      const after = await context.db.rows('SELECT * FROM benefit_enrollments WHERE employment_id = ? AND plan_id = ? ORDER BY id', [employee.employmentId, plan.id])
      negatives.push({ employmentId: employee.employmentId, previousId: previous.id, previousTo, nextFrom, status: response.status, reason: reasonOf(response), rowsUnchanged: hash(before) === hash(after), planUnchanged: hash(planBefore) === hash(await context.db.rows('SELECT * FROM benefit_plans WHERE id = ?', [plan.id])), ledger: await context.db.count('benefit_transactions', 'enrollment_id = ?', [previous.id]), audit: (await context.requestAudit(response, 'benefit.enrollment.versioned')).length })
    }
  }
  record.check('old-plan-disjoint-continuation-422', 'negative_api', 'Open/closed predecessor with July01/Aug01 disjoint continuation422', negatives, negatives.length === 4 && negatives.every(row => row.status === 422 && row.reason === 'BENEFIT_ENROLLMENT_OUTSIDE_PLAN'))
  record.check('predecessor-history-zero-writes', 'downstream', 'Predecessor all fields, plan/rates/versions, ledger and success audit unchanged', negatives, negatives.every(row => row.rowsUnchanged && row.planUnchanged && row.ledger === 0 && row.audit === 0))
  const employee = await payTalentEmployee(context, '0199_legal', from)
  const previous = await payTalentEnrollment(context, employee, plan.id, year + '-04-01', null, 1_000_000)
  const legal = await actor.api('POST', '/v1/benefits/enrollments', { employment_id: employee.employmentId, plan_id: plan.id, effective_from: year + '-05-01', effective_to: null, base_amount_cents: 1_200_000 }, idempotency('r34-0199-may'))
  positiveOrStop(record, 'same-plan-window-continuation-201', legal, 201)
  const previousRow = payTalentAt((await context.db.rows('SELECT effective_to, base_amount_cents, version FROM benefit_enrollments WHERE id = ?', [previous.id])), 0)
  same(record, '0199-valid-predecessor-truncation', 'owner_db', { effective_to: year + '-05-01', base_amount_cents: '1000000', version: '1' }, { effective_to: previousRow.effective_to, base_amount_cents: String(previousRow.base_amount_cents), version: String(previousRow.version) })
  const partialEmployee = await payTalentEmployee(context, '0199_partial', (year - 1) + '-12-01')
  const partial = await payTalentEnrollment(context, partialEmployee, plan.id, (year - 1) + '-12-01', year + '-01-15', 1_000_000)
  same(record, 'partial-overlap-remains-legal', 'positive_api', 201, partial.response.status, partial.response.provenance)
  const newPlan = await payTalentBenefitPlan(context, '0199_new', end, null)
  const newEnrollment = await payTalentEnrollment(context, employee, newPlan.id, end, null, 1_400_000)
  record.check('new-plan-window-positive', 'owner_db', 'After old plan end use new actual plan_id,201, preserve old history', { status: newEnrollment.response.status, oldPlanId: plan.id, newPlanId: newPlan.id, enrollmentId: newEnrollment.id }, newEnrollment.response.status === 201 && plan.id !== newPlan.id)
  const outside = await actor.api('POST', '/v1/benefits/transactions', { enrollment_id: idOf(dataOf(legal)), period: year + '-07' }, idempotency('r34-0199-invalid-month'), { allowErrorResponse: true })
  record.http('invalid-month-still-409', outside, 409, 'BENEFIT_PERIOD_OUTSIDE_VALIDITY')
  context.fixtures.paytalent_0199 = { synthetic: true, employmentId: employee.employmentId, planId: plan.id, newPlanId: newPlan.id, from, end, legalFrom: year + '-05-01', enrollmentId: idOf(dataOf(legal)), negatives }
})

payTalentRegisterApi(['BUG-0215'], async (context, record) => {
  const date = await context.today()
  const actor = await context.session('hr')
  const code = context.tag + '_ASOF_BEN'
  const boundary = shiftDate(date, 10)
  const windows = [[date, boundary], [boundary, null]] as [string, string | null][]
  const plans: OwnerFixture[] = []
  for (const [start, end] of windows) plans.push(await context.create('/v1/benefits/plans', { code, name: '合成 R34 福利 as_of', employer_rate: '0.160000', employee_rate: '0.080000', effective_from: start, effective_to: end }, ['id'], 'hr'))
  const ownerBefore = await context.db.rows('SELECT * FROM benefit_plans WHERE code = ? ORDER BY id', [code])
  record.check('plan-boundary-open-fixtures', 'owner_db', 'Actual same-code v1=[D,D+10),v2=[D+10,open) with exact immutable rates and windows', ownerBefore, ownerBefore.length === 2 && plans.every(plan => plan.response.status === 201) && payTalentInteger(payTalentAt(ownerBefore, 0).version) === 1 && payTalentInteger(payTalentAt(ownerBefore, 1).version) === 2 && payTalentAt(ownerBefore, 0).effective_from === date && payTalentAt(ownerBefore, 0).effective_to === boundary && payTalentAt(ownerBefore, 1).effective_from === boundary && payTalentAt(ownerBefore, 1).effective_to === null)
  const ledgerBefore = await context.db.count('benefit_transactions')
  const results: Evidence[] = []
  for (const day of [shiftDate(date, -1), date, shiftDate(date, 9), boundary, shiftDate(date, 11)]) {
    const expected = day < date ? [] : [day < boundary ? payTalentAt(plans, 0).id : payTalentAt(plans, 1).id]
    const ids: number[] = []
    let valid = true
    const pages: Evidence[] = []
    for (const page of [1, 2]) {
      const response = await actor.api('GET', '/v1/benefits/plans?code=' + encodeURIComponent(code) + '&as_of=' + day + '&page_size=1&page=' + page)
      positiveOrStop(record, 'plan-asof-' + day + '-page-' + page, response, 200)
      const data = dataOf(response)
      const rows = listOf(response)
      ids.push(...rows.map(row => idOf(row)))
      const expectedRows = page === 1 ? expected : []
      valid = valid && payTalentInteger(data.total) === expected.length && payTalentInteger(data.page) === page && payTalentInteger(data.page_size) === 1 && data.as_of === day && /^[a-f0-9]{64}$/i.test(String(data.source_hash)) && hash(rows.map(row => idOf(row))) === hash(expectedRows) && rows.every(row => row.code === code && payTalentInteger(row.version) === (day < boundary ? 1 : 2) && row.effective_from === (day < boundary ? date : boundary) && row.effective_to === (day < boundary ? boundary : null))
      pages.push({ page, total: data.total, pageSize: data.page_size, rows, sourceHash: data.source_hash })
    }
    results.push({ day, expected, ids, pages, valid })
  }
  record.check('plan-as-of-exact-ids-total-pages', 'positive_api', 'Exact ordered applicable plan IDs/total before pagination, start inclusive/end exclusive/open included', results, results.every(result => result.valid && hash(result.ids) === hash(result.expected)))
  const invalid = await actor.api('GET', '/v1/benefits/plans?code=' + encodeURIComponent(code) + '&as_of=2026-02-30', undefined, undefined, { allowErrorResponse: true })
  record.http('plan-as-of-invalid-422', invalid, 422)
  same(record, 'plan-read-zero-writes', 'downstream', { plans: ownerBefore, ledger: ledgerBefore }, { plans: await context.db.rows('SELECT * FROM benefit_plans WHERE code = ? ORDER BY id', [code]), ledger: await context.db.count('benefit_transactions') })
  context.fixtures.paytalent_0215_4 = { synthetic: true, code, date, boundary, planIds: plans.map(plan => plan.id), nativeAsOf: boundary, nativeExpectedIds: [payTalentAt(plans, 1).id], results }
}, 4)


payTalentRegisterApi(['BUG-0189'], async (context, record) => {
  const fixture = await payTalentTrainingFixture(context, '0189')
  if (!fixture.enrollment) throw new Error('EXPLICIT_ENROLLMENT_REQUIRED')
  const actor = await payTalentTrainingActor(context)
  const other = await context.create('/v1/training/courses', { code: context.tag + '_0189_OTHER', title: '合成其他课程', duration_minutes: 120 }, ['course_id'], 'paytalent_training')
  const wrong = await context.create('/v1/training/exams', { course_id: other.id, code: context.tag + '_0189_WRONG', title: '合成其他课程无场次考试', passing_score: 60, max_score: 100, publish: true }, ['exam_id'], 'paytalent_training')
  const correct = await context.create('/v1/training/exams', { course_id: fixture.course.id, code: context.tag + '_0189_COURSE', title: '合成正确课程无场次考试', passing_score: 60, max_score: 100, publish: true }, ['exam_id'], 'paytalent_training')
  const checkin = await actor.api('POST', '/v1/training/sessions/' + fixture.session.id + '/checkins', { employment_id: fixture.employee.employmentId, checked_in_at: fixture.startsAt, checked_out_at: fixture.endsAt }, idempotency('r34-0189-checkin'))
  positiveOrStop(record, '0189-checkin-201', checkin, 201)
  record.check('real-course-session-checkin', 'owner_db', 'Actual matching course/session/enrollment,120 minutes, course exams have null session', { fixture: context.fixtures.paytalent_training_0189, checkin: dataOf(checkin), correct: correct.data, wrong: wrong.data }, correct.data.session_id === null && wrong.data.session_id === null && payTalentInteger(dataOf(checkin).study_minutes) === 120)
  const before = await context.db.rows('SELECT * FROM training_enrollments WHERE id = ?', [fixture.enrollment.id])
  const rejected = await actor.api('POST', '/v1/training/exams/' + wrong.id + '/attempts', { enrollment_id: fixture.enrollment.id, score: 80, answers: { q1: 'A' } }, idempotency('r34-0189-wrong-course'), { allowErrorResponse: true })
  record.http('wrong-course-attempt-denied', rejected, 409, 'TRAINING_EXAM_SESSION_MISMATCH')
  const invalidFacts = { attempts: await context.db.count('training_exam_attempts', 'exam_id = ?', [wrong.id]), audit: (await context.requestAudit(rejected, 'talent.training_exam.attempted')).length, enrollmentUnchanged: hash(before) === hash(await context.db.rows('SELECT * FROM training_enrollments WHERE id = ?', [fixture.enrollment.id])) }
  record.check('invalid-attempt-zero-owner-writes', 'downstream', 'Wrong course produces zero attempt/audit/completion mutation', invalidFacts, invalidFacts.attempts === 0 && invalidFacts.audit === 0 && invalidFacts.enrollmentUnchanged)
  const attempt = await actor.api('POST', '/v1/training/exams/' + correct.id + '/attempts', { enrollment_id: fixture.enrollment.id, score: 80, answers: { q1: 'A' } }, idempotency('r34-0189-course-attempt'))
  positiveOrStop(record, 'sessionless-course-attempt-201', attempt, 201)
  const completed = await actor.api('POST', '/v1/training/enrollments/' + fixture.enrollment.id + '/complete', { completion_result: 'FAIL', score: 0, attended: true }, idempotency('r34-0189-complete'))
  positiveOrStop(record, '0189-complete-200', completed, 200)
  const actual = await context.db.rows('SELECT * FROM training_exam_attempts WHERE id = ?', [idOf(dataOf(attempt), ['attempt_id'])])
  record.check('correct-attempt-source-completion', 'owner_db', 'Matching course attempt80/PASS and64hex source; completion derives80/PASS despite client0/FAIL', { attempt: dataOf(attempt), stored: actual, completion: dataOf(completed) }, actual.length === 1 && payTalentInteger(payTalentAt(actual, 0).score) === 80 && /^[a-f0-9]{64}$/i.test(String(payTalentAt(actual, 0).source_hash)) && dataOf(completed).completion_result === 'PASS' && payTalentInteger(dataOf(completed).score) === 80 && payTalentInteger(dataOf(completed).latest_exam_attempt_id) === idOf(dataOf(attempt), ['attempt_id']))
  const records = await actor.api('GET', '/v1/training/records?employment_id=' + fixture.employee.employmentId + '&as_of=' + fixture.date)
  const reports = await actor.api('GET', '/v1/training/reports?plan_id=' + fixture.plan.id + '&as_of=' + fixture.date)
  positiveOrStop(record, '0189-records-200', records, 200)
  positiveOrStop(record, '0189-reports-200', reports, 200)
  const row = listOf(records).find(row => payTalentInteger(row.employment_id) === fixture.employee.employmentId)
  record.check('training-record-report-derived', 'downstream', 'Actual personal record120 minutes/COMPLETED and plan completed count1', { records: dataOf(records), reports: dataOf(reports) }, row?.status === 'COMPLETED' && payTalentInteger(row.study_minutes) === 120 && listOf(reports).some(report => payTalentInteger(report.completed_count) === 1))
  context.fixtures.paytalent_0189 = { ...context.fixtures.paytalent_training_0189, examId: correct.id, wrongExamId: wrong.id, attemptId: idOf(dataOf(attempt), ['attempt_id']), score: 80, completion: dataOf(completed) }
})

payTalentRegisterApi(['BUG-0190'], async (context, record) => {
  const cancelled = await payTalentTrainingFixture(context, '0190_cancelled')
  const active = await payTalentTrainingFixture(context, '0190_active')
  if (!cancelled.enrollment || !active.enrollment) throw new Error('ACTUAL_ENROLLMENTS_REQUIRED')
  const actor = await payTalentTrainingActor(context)
  const cancellation = await actor.api('POST', '/v1/training/enrollments/' + cancelled.enrollment.id + '/cancel', { reason: 'R34合成取消报名负例' }, idempotency('r34-0190-cancel'))
  positiveOrStop(record, 'cancel-real-enrollment-200', cancellation, 200)
  const before = { session: await context.db.rows('SELECT * FROM training_sessions WHERE id = ?', [cancelled.session.id]), enrollment: await context.db.rows('SELECT * FROM training_enrollments WHERE id = ?', [cancelled.enrollment.id]) }
  const invalid = await actor.api('POST', '/v1/training/sessions/' + cancelled.session.id + '/checkins', { employment_id: cancelled.employee.employmentId, checked_in_at: cancelled.startsAt }, idempotency('r34-0190-cancelled-checkin'), { allowErrorResponse: true })
  record.http('cancelled-new-checkin-409', invalid, 409, 'TRAINING_ENROLLMENT_NOT_ACTIVE')
  const invalidFacts = { count: await context.db.count('training_checkins', 'session_id = ?', [cancelled.session.id]), audit: (await context.requestAudit(invalid, 'talent.training_checkin.recorded')).length, unchanged: hash(before) === hash({ session: await context.db.rows('SELECT * FROM training_sessions WHERE id = ?', [cancelled.session.id]), enrollment: await context.db.rows('SELECT * FROM training_enrollments WHERE id = ?', [cancelled.enrollment.id]) }) }
  record.check('cancelled-zero-checkin-audit', 'owner_db', 'No cancelled checkin/audit or session/enrollment aggregate mutation', invalidFacts, invalidFacts.count === 0 && invalidFacts.audit === 0 && invalidFacts.unchanged)
  const positive = await actor.api('POST', '/v1/training/sessions/' + active.session.id + '/checkins', { employment_id: active.employee.employmentId, checked_in_at: active.startsAt, checked_out_at: active.endsAt }, idempotency('r34-0190-active-checkin'))
  positiveOrStop(record, 'active-checkin-201', positive, 201)
  const checkinBefore = await context.db.rows('SELECT * FROM training_checkins WHERE session_id = ? AND employment_id = ?', [active.session.id, active.employee.employmentId])
  await payTalentOwned(context, actor, '/v1/training/enrollments/' + active.enrollment.id + '/cancel', { reason: 'R34有旧签到的合法取消' }, '0190-cancel-after-checkin', [200])
  const replay = await actor.api('POST', '/v1/training/sessions/' + active.session.id + '/checkins', { employment_id: active.employee.employmentId }, idempotency('r34-0190-existing-replay'))
  const checkinAfter = await context.db.rows('SELECT * FROM training_checkins WHERE session_id = ? AND employment_id = ?', [active.session.id, active.employee.employmentId])
  record.check('cancelled-existing-checkin-replay-stable', 'downstream', 'Existing cancelled attendance replays200 same ID/evidence, no second recorded audit', { response: dataOf(replay), status: replay.status, before: checkinBefore, after: checkinAfter }, replay.status === 200 && idOf(dataOf(replay), ['checkin_id']) === idOf(dataOf(positive), ['checkin_id']) && hash(checkinBefore) === hash(checkinAfter) && (await context.requestAudit(replay, 'talent.training_checkin.recorded')).length === 0)
  context.fixtures.paytalent_0190 = { synthetic: true, cancelled: context.fixtures.paytalent_training_0190_cancelled, active: context.fixtures.paytalent_training_0190_active }
})

payTalentRegisterApi(['BUG-0191'], async (context, record) => {
  const actor = await payTalentTrainingActor(context)
  const facts: Evidence[] = []
  const replayFacts: Evidence[] = []
  for (const status of ['COMPLETED', 'CANCELLED']) {
    const empty = await payTalentTrainingFixture(context, '0191_empty_' + status, { enroll: false })
    const beforeCount = await context.db.count('training_enrollments', 'session_id = ?', [empty.session.id])
    const changed = await actor.api('PATCH', '/v1/training/sessions/' + empty.session.id, { status }, idempotency('r34-0191-patch-' + status))
    positiveOrStop(record, '0191-empty-terminal-patch-' + status, changed, 200)
    const sessionBefore = await context.db.rows('SELECT * FROM training_sessions WHERE id = ?', [empty.session.id])
    const invalid = await actor.api('POST', '/v1/training/enrollments', { session_id: empty.session.id, employment_id: empty.employee.employmentId }, idempotency('r34-0191-empty-' + status), { allowErrorResponse: true })
    record.http('0191-empty-' + status + '-409', invalid, 409, 'TRAINING_SESSION_NOT_ENROLLABLE')
    facts.push({ status, beforeCount, sessionId: empty.session.id, invalidStatus: invalid.status, invalidReason: reasonOf(invalid), enrollments: await context.db.count('training_enrollments', 'session_id = ?', [empty.session.id]), checkins: await context.db.count('training_checkins', 'session_id = ?', [empty.session.id]), audit: (await context.requestAudit(invalid, 'talent.training.enrolled')).length, sessionUnchanged: hash(sessionBefore) === hash(await context.db.rows('SELECT * FROM training_sessions WHERE id = ?', [empty.session.id])) })
    context.fixtures['paytalent_0191_empty_' + status] = { ...context.fixtures['paytalent_training_0191_empty_' + status], terminalStatus: status }
    // Independent sessions preserve the terminal state machine and old completion facts.
    const history = await payTalentTrainingFixture(context, '0191_history_' + status)
    if (!history.enrollment) throw new Error('ACTUAL_HISTORICAL_ENROLLMENT_REQUIRED')
    await payTalentOwned(context, actor, '/v1/training/sessions/' + history.session.id + '/checkins', { employment_id: history.employee.employmentId, checked_in_at: history.startsAt, checked_out_at: history.endsAt }, '0191-history-checkin-' + status, [201])
    await payTalentOwned(context, actor, '/v1/training/enrollments/' + history.enrollment.id + '/complete', { completion_result: 'PASS', score: 88, attended: true }, '0191-history-complete-' + status, [200])
    const historicalBefore = await context.db.rows('SELECT * FROM training_enrollments WHERE id = ?', [history.enrollment.id])
    const terminal = await actor.api('PATCH', '/v1/training/sessions/' + history.session.id, { status }, idempotency('r34-0191-history-status-' + status))
    positiveOrStop(record, '0191-history-patch-' + status, terminal, 200)
    const replay = await actor.api('POST', '/v1/training/enrollments', { session_id: history.session.id, employment_id: history.employee.employmentId }, idempotency('r34-0191-history-newkey-' + status))
    replayFacts.push({ terminal: status, status: replay.status, expectedId: history.enrollment.id, id: dataOf(replay).enrollment_id, unchanged: hash(historicalBefore) === hash(await context.db.rows('SELECT * FROM training_enrollments WHERE id = ?', [history.enrollment.id])), audit: (await context.requestAudit(replay, 'talent.training.enrolled')).length, completion: dataOf(replay).completion_result })
  }
  record.check('api-created-empty-terminal-sessions', 'positive_api', 'API-created COMPLETED/CANCELLED sessions truly have zero initial enrollment', facts, facts.length === 2 && facts.every(fact => fact.beforeCount === 0))
  record.check('terminal-new-enrollment-409', 'negative_api', 'Both terminal statuses409 TRAINING_SESSION_NOT_ENROLLABLE', facts, facts.every(fact => fact.invalidStatus === 409 && fact.invalidReason === 'TRAINING_SESSION_NOT_ENROLLABLE'))
  record.check('terminal-zero-owner-writes', 'downstream', 'Zero enrollment/checkin/enrolled audit and raw session unchanged', facts, facts.every(fact => fact.enrollments === 0 && fact.checkins === 0 && fact.audit === 0 && fact.sessionUnchanged))
  record.check('historical-new-key-replay-stable', 'owner_db', 'Each terminal new-key replay200 same completed ID/fields, no enrolled audit', replayFacts, replayFacts.length === 2 && replayFacts.every(fact => fact.status === 200 && fact.id === fact.expectedId && fact.unchanged && fact.audit === 0 && fact.completion === 'PASS'))
  const scheduled = await payTalentTrainingFixture(context, '0191_scheduled')
  same(record, 'scheduled-enrollment-positive', 'positive_api', 201, scheduled.enrollment?.response.status, scheduled.enrollment?.response.provenance)
  context.fixtures.paytalent_0191 = { synthetic: true, emptyCompleted: context.fixtures.paytalent_0191_empty_COMPLETED, emptyCancelled: context.fixtures.paytalent_0191_empty_CANCELLED, historyCompleted: context.fixtures.paytalent_training_0191_history_COMPLETED, historyCancelled: context.fixtures.paytalent_training_0191_history_CANCELLED, scheduled: context.fixtures.paytalent_training_0191_scheduled }
})

async function payTalentAsOfTraining(context: ProbeContext): Promise<{ first: PayTalentTrainingFixture; second: OwnerFixture; secondEnrollment: OwnerFixture; date: string }> {
  return context.memo('paytalent-asof-training', async () => {
    const date = await context.today()
    const first = await payTalentTrainingFixture(context, '0215_asof')
    const second = await context.create('/v1/training/sessions', { program_id: first.program.id, plan_id: first.plan.id, course_id: first.course.id, starts_on: shiftDate(date, 2), ends_on: shiftDate(date, 4), starts_at: localInstant(shiftDate(date, 2), 9, first.timezone), ends_at: localInstant(shiftDate(date, 4), 11, first.timezone), capacity: 5 }, ['session_id'], 'paytalent_training')
    const secondEnrollment = await context.create('/v1/training/enrollments', { session_id: second.id, employment_id: first.employee.employmentId }, ['enrollment_id'], 'paytalent_training')
    context.fixtures.paytalent_0215_training = { synthetic: true, programId: first.program.id, sessionIds: [first.session.id, second.id], enrollmentIds: [first.enrollment?.id, secondEnrollment.id], employmentId: first.employee.employmentId, date, timezone: first.timezone, nativePath: '/training?program=' + first.program.id + '&session=' + second.id, nativeAsOf: shiftDate(date, 4) }
    return { first, second, secondEnrollment, date }
  })
}
for (const branch of [5, 6]) payTalentRegisterApi(['BUG-0215'], async (context, record) => {
  const fixture = await payTalentAsOfTraining(context)
  const actor = await payTalentTrainingActor(context)
  const before = { sessions: await context.db.rows('SELECT * FROM training_sessions WHERE program_id = ? ORDER BY id', [fixture.first.program.id]), enrollments: await context.db.rows('SELECT e.* FROM training_enrollments e JOIN training_sessions s ON s.id = e.session_id WHERE s.program_id = ? ORDER BY e.id', [fixture.first.program.id]) }
  const facts: Evidence[] = []
  record.check(branch === 5 ? 'canonical-session-date-fixtures' : 'explicit-session-enrollment-fixtures', 'owner_db', 'Canonical timezone, one-day and multi-day actual sessions with explicit employee', { date: fixture.date, timezone: fixture.first.timezone, before, employmentId: fixture.first.employee.employmentId }, before.sessions.length === 2 && before.enrollments.length === 2 && fixture.first.timezone === context.options.companyTimezone)
  for (const day of [shiftDate(fixture.date, -1), fixture.date, shiftDate(fixture.date, 1), shiftDate(fixture.date, 2), shiftDate(fixture.date, 4), shiftDate(fixture.date, 5)]) {
    const expected = branch === 5 ? await context.db.rows('SELECT id FROM training_sessions WHERE program_id = ? AND starts_on <= ? AND ends_on >= ? ORDER BY id DESC', [fixture.first.program.id, day, day]) : await context.db.rows('SELECT e.id FROM training_enrollments e JOIN training_sessions s ON s.id = e.session_id WHERE e.session_id = ? AND s.starts_on <= ? AND s.ends_on >= ? ORDER BY e.id DESC', [fixture.second.id, day, day])
    const route = branch === 5 ? '/v1/training/sessions?program_id=' + fixture.first.program.id : '/v1/training/enrollments?session_id=' + fixture.second.id
    const response = await actor.api('GET', route + '&as_of=' + day)
    positiveOrStop(record, 'training-asof-' + branch + '-' + day, response, 200)
    const data = dataOf(response)
    const ids = listOf(response).map(row => idOf(row, branch === 5 ? ['session_id', 'id'] : ['enrollment_id', 'id']))
    facts.push({ day, expected: expected.map(row => payTalentInteger(row.id)), ids, total: data.total, page: data.page, as_of: data.as_of, source_hash: data.source_hash, valid: hash(ids) === hash(expected.map(row => payTalentInteger(row.id))) && payTalentInteger(data.total) === expected.length && payTalentInteger(data.page) === 1 && data.as_of === day && /^[a-f0-9]{64}$/i.test(String(data.source_hash)) })
  }
  record.check(branch === 5 ? 'session-as-of-exact-unpaged-ids-total' : 'enrollment-as-of-exact-unpaged-ids-total', 'positive_api', 'Complete unpaged IDs/total/page1/hash; inclusive start/end, no invented page2', facts, facts.every(fact => fact.valid))
  const invalidRoute = branch === 5 ? '/v1/training/sessions?program_id=' + fixture.first.program.id : '/v1/training/enrollments?session_id=' + fixture.second.id
  const invalid = await actor.api('GET', invalidRoute + '&as_of=2026-02-30', undefined, undefined, { allowErrorResponse: true })
  record.http(branch === 5 ? 'session-as-of-invalid-422' : 'enrollment-as-of-invalid-422', invalid, 422)
  same(record, branch === 5 ? 'session-read-zero-writes' : 'enrollment-read-zero-writes', 'downstream', before, { sessions: await context.db.rows('SELECT * FROM training_sessions WHERE program_id = ? ORDER BY id', [fixture.first.program.id]), enrollments: await context.db.rows('SELECT e.* FROM training_enrollments e JOIN training_sessions s ON s.id = e.session_id WHERE s.program_id = ? ORDER BY e.id', [fixture.first.program.id]) })
  context.fixtures['paytalent_0215_' + branch] = { ...context.fixtures.paytalent_0215_training, facts }
}, branch)


async function payTalentMultipartImport(_context: ProbeContext, actor: NativeSession, csv: string, label: string): Promise<ApiResponse> {
  await actor.verify()
  const key = idempotency('r34-benefit-upload-' + label)
  const response = await actor.page.evaluate(async input => {
    const csrfResponse = await fetch('/v1/auth/csrf', { credentials: 'include', headers: { Accept: 'application/json' } })
    const csrf = await csrfResponse.json() as { data?: { csrf_token?: string } }
    if (csrfResponse.status !== 200 || !csrf.data?.csrf_token) throw new Error('REAL_IMPORT_CSRF_REQUIRED')
    const body = new FormData()
    body.append('type', 'benefit_enrollments'); body.append('mode', 'update')
    body.append('file', new File(['\uFEFF' + input.csv], input.label + '.csv', { type: 'text/csv' }))
    const result = await fetch('/v1/imports/jobs', { method: 'POST', credentials: 'include', headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-Token': csrf.data.csrf_token, 'Idempotency-Key': input.key }, body })
    const text = await result.text()
    const payload = JSON.parse(text) as Record<string, unknown>
    return { status: result.status, body: payload, headers: { requestId: result.headers.get('x-request-id'), replayed: result.headers.get('idempotency-replayed') } }
  }, { csv, label, key })
  return { ...response, provenance: { method: 'POST', path: '/v1/imports/jobs', status: response.status, request_id: response.headers.requestId, at_utc: new Date().toISOString(), actor_user_id: actor.identity, transport: 'real-session-csrf-multipart', synthetic_csv_sha256: hash(csv) } }
}
async function payTalentImportLoop(context: ProbeContext, record: RecipeRecord): Promise<void> {
  const definition: R34RoleDefinition = {
    pages: ['benefits', 'hr-employees'],
    capabilities: [r34Grant('platform.import.job.manage', 'COMPANY', 'P2_SENSITIVE'), r34Grant('benefit.manage', 'COMPANY', 'P2_SENSITIVE'), r34Grant('benefit.read', 'COMPANY', 'P1_INTERNAL'), r34Grant('people.employee.read', 'COMPANY', 'P1_INTERNAL')],
    ui_permissions: [],
  }
  const role = await r34CreateRole(context, 'benefit_importer_no_domain', definition)
  const label = 'paytalent_benefit_importer'
  const importer = await provisionActor(context, label, ['BENEFITS_ADMIN'])
  const requiredCapabilities = ['platform.import.job.manage', 'benefit.manage', 'benefit.read']
  const initialPermissions = await importer.api('GET', '/v1/me/permissions')
  positiveOrStop(record, '0184-import-preset-permissions200', initialPermissions, 200)
  if (!r34RoleCodes(importer.permissions).includes('BENEFITS_ADMIN') || !r34Has(importer, 'benefit.import') || !requiredCapabilities.every(capability => r34Has(importer, capability))) throw new Error('ACTUAL_BENEFITS_ADMIN_IMPORT_AUTHORITY_REQUIRED')
  const date = await context.today()
  const employee = await context.employee('paytalent_import')
  const plan = await payTalentBenefitPlan(context, 'IMPORT', date, null)
  const previous = await payTalentEnrollment(context, employee, plan.id, date, null, 1_000_000)
  const types = await importer.api('GET', '/v1/imports/types')
  positiveOrStop(record, '0184-actual-import-types', types, 200)
  if (!listOf(types).some(row => row.type === 'benefit_enrollments')) throw new Error('ACTUAL_BENEFIT_IMPORT_TYPE_REQUIRED')
  const template = await importer.api('GET', '/v1/imports/types/benefit_enrollments/template?mode=update&format=csv', undefined, undefined, { binary: true })
  positiveOrStop(record, '0184-actual-import-template', template, 200)
  if (!template.text?.includes('员工编号') || !template.text.includes('福利方案编码')) throw new Error('ACTUAL_VERSIONED_UPDATE_TEMPLATE_REQUIRED')
  const csv = (amount: string): string => '员工编号,福利方案编码,缴费基数,生效日期,失效日期\r\n' + [employee.employeeNo, String(plan.data.code), amount, date, ''].join(',') + '\r\n'
  const before = { enrollment: await context.db.rows('SELECT * FROM benefit_enrollments WHERE employment_id = ? ORDER BY id', [employee.employmentId]), plan: await context.db.rows('SELECT * FROM benefit_plans WHERE id = ?', [plan.id]), ledger: await context.db.rows('SELECT * FROM benefit_transactions WHERE employment_id = ? ORDER BY id', [employee.employmentId]) }
  const upload = await payTalentMultipartImport(context, importer, csv('12000.00'), '0184-update')
  positiveOrStop(record, '0184-import-upload201', upload, 201)
  const jobId = idOf(dataOf(upload))
  const preview = await importer.api('POST', '/v1/imports/jobs/' + jobId + '/validate', {}, idempotency('r34-benefit-preview'))
  positiveOrStop(record, '0184-import-preview200', preview, 200)
  const previewData = dataOf(preview)
  const zeroPreview = hash(before) === hash({ enrollment: await context.db.rows('SELECT * FROM benefit_enrollments WHERE employment_id = ? ORDER BY id', [employee.employmentId]), plan: await context.db.rows('SELECT * FROM benefit_plans WHERE id = ?', [plan.id]), ledger: await context.db.rows('SELECT * FROM benefit_transactions WHERE employment_id = ? ORDER BY id', [employee.employmentId]) })
  if (previewData.status !== 'READY' || !zeroPreview || !/^[a-f0-9]{64}$/i.test(String(previewData.preview_hash))) throw new Error('REAL_READY_PREVIEW_ZERO_BUSINESS_WRITES_REQUIRED')
  const commit = await importer.api('POST', '/v1/imports/jobs/' + jobId + '/commit', { preview_hash: previewData.preview_hash }, idempotency('r34-benefit-commit'))
  positiveOrStop(record, '0184-import-commit200', commit, 200)
  const after = await context.db.rows('SELECT * FROM benefit_enrollments WHERE employment_id = ? ORDER BY id', [employee.employmentId])
  const rows = await context.db.rows('SELECT result_status, entity_id, entity_type FROM import_rows WHERE job_id = ? ORDER BY source_row', [jobId])
  record.check('real-import-preview-update', 'owner_db', 'Real template/multipart/READY zero writes; owner update creates v2 with integer1200000, predecessor/rates/ledger preserved', { previousId: previous.id, jobId, upload: upload.provenance, preview: previewData, zeroPreview, commit: dataOf(commit), before, after, rows }, dataOf(commit).status === 'SUCCEEDED' && payTalentInteger(dataOf(commit).committed_rows) === 1 && after.length === 2 && payTalentInteger(payTalentAt(after, 1).base_amount_cents) === 1_200_000 && payTalentAt(after, 1).effective_from === date && payTalentAt(after, 0).effective_to === date && payTalentInteger(payTalentAt(after, 0).base_amount_cents) === 1_000_000 && rows.length === 1 && payTalentAt(rows, 0).result_status === 'SUCCEEDED' && payTalentInteger(payTalentAt(rows, 0).entity_id) === payTalentInteger(payTalentAt(after, 1).id) && hash(before.plan) === hash(await context.db.rows('SELECT * FROM benefit_plans WHERE id = ?', [plan.id])) && hash(before.ledger) === hash(await context.db.rows('SELECT * FROM benefit_transactions WHERE employment_id = ? ORDER BY id', [employee.employmentId])), commit.provenance)
  const secondUpload = await payTalentMultipartImport(context, importer, csv('14000.00'), '0184-grant-loss')
  positiveOrStop(record, '0184-second-upload201', secondUpload, 201)
  const secondId = idOf(dataOf(secondUpload))
  const secondPreview = await importer.api('POST', '/v1/imports/jobs/' + secondId + '/validate', {}, idempotency('r34-benefit-preview-loss'))
  positiveOrStop(record, '0184-second-preview200', secondPreview, 200)
  if (dataOf(secondPreview).status !== 'READY') throw new Error('SECOND_REAL_READY_PREVIEW_REQUIRED')
  const unchanged = { enrollment: await context.db.rows('SELECT * FROM benefit_enrollments WHERE employment_id = ? ORDER BY id', [employee.employmentId]), ledger: await context.db.rows('SELECT * FROM benefit_transactions WHERE employment_id = ? ORDER BY id', [employee.employmentId]), rows: await context.db.rows('SELECT * FROM import_rows WHERE job_id = ? ORDER BY source_row', [secondId]), job: await context.db.rows('SELECT * FROM import_jobs WHERE id = ?', [secondId]) }
  const revoked = await r34ReplaceActorRoles(context, importer.identity, [role], 'benefit-import-domain-loss')
  context.cache.delete('session:' + label); delete context.sessions[label]
  const fresh = await context.session(label)
  if (fresh.identity !== importer.identity) throw new Error('SAME_REAL_IMPORTER_FRESH_SESSION_REQUIRED')
  await importer.context.close()
  const missingDomainPermissions = await fresh.api('GET', '/v1/me/permissions')
  positiveOrStop(record, '0184-import-missing-domain-permissions200', missingDomainPermissions, 200)
  if (!r34RoleCodes(fresh.permissions).includes(role) || r34Has(fresh, 'benefit.import') || !requiredCapabilities.every(capability => r34Has(fresh, capability))) throw new Error('GENERIC_IMPORT_RETAINED_DOMAIN_IMPORT_ABSENT_REQUIRED')
  const denied = await fresh.api('POST', '/v1/imports/jobs/' + secondId + '/commit', { preview_hash: dataOf(secondPreview).preview_hash }, idempotency('r34-benefit-loss-commit'), { allowErrorResponse: true })
  record.http('0184-import-domain-loss403', denied, 403)
  const afterDenied = { enrollment: await context.db.rows('SELECT * FROM benefit_enrollments WHERE employment_id = ? ORDER BY id', [employee.employmentId]), ledger: await context.db.rows('SELECT * FROM benefit_transactions WHERE employment_id = ? ORDER BY id', [employee.employmentId]), rows: await context.db.rows('SELECT * FROM import_rows WHERE job_id = ? ORDER BY source_row', [secondId]), job: await context.db.rows('SELECT * FROM import_jobs WHERE id = ?', [secondId]) }
  record.check('import-grant-loss-403-ready-zero-writes', 'downstream', 'Fresh same actor lacks benefit.import while retaining generic import and benefit read/manage: commit403, READY remains, no enrollment/ledger/row/audit success', { status: denied.status, before: unchanged, after: afterDenied, audit: (await context.requestAudit(denied, 'platform.import.committed')).length, role, actorId: fresh.identity, initialPermissions: dataOf(initialPermissions), missingDomainPermissions: dataOf(missingDomainPermissions), roleBinding: revoked.provenance }, denied.status === 403 && hash(unchanged) === hash(afterDenied) && payTalentAt(afterDenied.job, 0).status === 'READY' && (await context.requestAudit(denied, 'platform.import.committed')).length === 0, denied.provenance)
  const restoredBinding = await r34ReplaceActorRoles(context, importer.identity, ['BENEFITS_ADMIN'], 'benefit-import-domain-restore')
  context.cache.delete('session:' + label); delete context.sessions[label]
  const restored = await context.session(label)
  if (restored.identity !== importer.identity) throw new Error('SAME_REAL_IMPORTER_RESTORED_SESSION_REQUIRED')
  await fresh.context.close()
  const restoredPermissions = await restored.api('GET', '/v1/me/permissions')
  positiveOrStop(record, '0184-import-restored-permissions200', restoredPermissions, 200)
  if (!r34RoleCodes(restored.permissions).includes('BENEFITS_ADMIN') || !r34Has(restored, 'benefit.import') || !requiredCapabilities.every(capability => r34Has(restored, capability))) throw new Error('RESTORED_BENEFITS_ADMIN_IMPORT_AUTHORITY_REQUIRED')
  const restoredCommit = await restored.api('POST', '/v1/imports/jobs/' + secondId + '/commit', { preview_hash: dataOf(secondPreview).preview_hash }, idempotency('r34-benefit-restored-commit'))
  positiveOrStop(record, '0184-import-restored-commit200', restoredCommit, 200)
  const restoredRows = await context.db.rows('SELECT result_status, entity_id, entity_type FROM import_rows WHERE job_id = ? ORDER BY source_row', [secondId])
  record.check('0184-restored-domain-update', 'downstream', 'Same actor restored through finite canonical preset binding commits the previously READY job successfully, without changing the recorded negative checkpoint or benefit ledger', { jobId: secondId, actorId: restored.identity, binding: restoredBinding.provenance, permissions: dataOf(restoredPermissions), commit: dataOf(restoredCommit), rows: restoredRows }, dataOf(restoredCommit).status === 'SUCCEEDED' && payTalentInteger(dataOf(restoredCommit).committed_rows) === 1 && restoredRows.length === 1 && payTalentAt(restoredRows, 0).result_status === 'SUCCEEDED' && payTalentInteger(payTalentAt(restoredRows, 0).entity_id) > 0 && hash(before.ledger) === hash(await context.db.rows('SELECT * FROM benefit_transactions WHERE employment_id = ? ORDER BY id', [employee.employmentId])), restoredCommit.provenance)
  context.fixtures.paytalent_0184_import = { synthetic: true, employmentId: employee.employmentId, planId: plan.id, roleCode: role, positiveRoleCode: 'BENEFITS_ADMIN', importerId: restored.identity, jobId, deniedJobId: secondId, restoredJobId: secondId, templateSha256: hash(template.text), csvSha256: hash(csv('12000.00')), domainLossBinding: revoked.provenance, restoredBinding: restoredBinding.provenance }
}
async function payTalentBenefitPayroll(context: ProbeContext, fixture: PayTalentPayrollFixture, planId: number): Promise<{ input: { row: Evidence; payload: Evidence }; benefits: Evidence[]; lines: Evidence[]; employees: Evidence[] }> {
  const input = await payTalentInput(context, fixture.runId, fixture.employee.employmentId)
  const benefits = Array.isArray(input.payload.benefits) ? input.payload.benefits as Evidence[] : []
  const lines = await context.db.rows('SELECT l.* FROM payslip_lines l JOIN payslips p ON p.id = l.payslip_id WHERE p.run_id = ? AND p.employment_id = ? AND l.source_type = ? AND l.source_id = ? ORDER BY l.id', [fixture.runId, fixture.employee.employmentId, 'benefit_transaction', 'employment:' + fixture.employee.employmentId + '|plan:' + planId])
  const employees = await context.db.rows('SELECT * FROM payroll_run_employees WHERE run_id = ? AND employment_id = ?', [fixture.runId, fixture.employee.employmentId])
  return { input, benefits, lines, employees }
}
payTalentRegisterApi(['BUG-0184'], async (context, record) => {
  payTalentMySqlProof(record)
  const fixture = await payTalentPayrollFixture(context, '0184_freeze')
  const actor = await context.session('hr')
  const from = fixture.period + '-01'
  const to = payTalentMonth(from, 1) + '-01'
  const plan = await payTalentBenefitPlan(context, '0184_FREEZE', from, to)
  const v1 = await payTalentEnrollment(context, fixture.employee, plan.id, from, null, 1_000_000)
  const v2 = await payTalentEnrollment(context, fixture.employee, plan.id, fixture.period + '-10', null, 1_200_000)
  const transaction = await actor.api('POST', '/v1/benefits/transactions', { enrollment_id: v2.id, period: fixture.period }, idempotency('r34-0184-record'))
  positiveOrStop(record, '0184-owner-record201', transaction, 201)
  const v3 = await payTalentEnrollment(context, fixture.employee, plan.id, fixture.period + '-20', null, 1_400_000)
  const duplicate = await actor.api('POST', '/v1/benefits/transactions', { enrollment_id: v3.id, period: fixture.period }, idempotency('r34-0184-version3'), { allowErrorResponse: true })
  record.http('0184-new-version-duplicate409', duplicate, 409, 'BENEFIT_PERIOD_DUPLICATE')
  record.check('same-plan-version-month-201-409', 'negative_api', 'v2 record201, new v3 same logical month409 and no duplicate successful audit', { v1: v1.id, v2: v2.id, v3: v3.id, accepted: transaction.status, duplicate: duplicate.status, audit: (await context.requestAudit(duplicate, 'benefit.transaction.recorded')).length }, transaction.status === 201 && duplicate.status === 409 && (await context.requestAudit(duplicate, 'benefit.transaction.recorded')).length === 0)
  const ledger = await payTalentBenefitLedger(context, fixture.employee.employmentId, plan.id, fixture.period)
  record.check('logical-record-integer-contributions', 'owner_db', 'Exactly one RECORD foremployment/plan/month personal96000+unit192000, source immutable', ledger, ledger.length === 1 && payTalentAt(ledger, 0).entry_type === 'RECORD' && payTalentInteger(payTalentAt(ledger, 0).enrollment_id) === v2.id && payTalentInteger(payTalentAt(ledger, 0).employee_amount_cents) === 96_000 && payTalentInteger(payTalentAt(ledger, 0).employer_amount_cents) === 192_000 && /^[a-f0-9]{64}$/i.test(String(payTalentAt(ledger, 0).source_hash)))
  const otherPlan = await payTalentBenefitPlan(context, '0184_OTHER', from, to, { employee: '0.000000', employer: '0.000000' })
  const otherEnrollment = await payTalentEnrollment(context, fixture.employee, otherPlan.id, from, null, 1_200_000)
  const otherRecord = await actor.api('POST', '/v1/benefits/transactions', { enrollment_id: otherEnrollment.id, period: fixture.period }, idempotency('r34-0184-other-plan'))
  positiveOrStop(record, 'different-plan-positive', otherRecord, 201)
  await payTalentCalculate(context, fixture, record, '0184-actual-payroll-calculated')
  const actual = await payTalentBenefitPayroll(context, fixture, plan.id)
  const personal = actual.lines.filter(line => line.category === 'DEDUCTION')
  const unit = actual.lines.filter(line => line.category === 'EMPLOYER_COST')
  const liveInputs = await fixture.preparer.api('GET', '/v1/payroll/runs/' + fixture.runId + '/inputs')
  positiveOrStop(record, '0184-actual-inputs200', liveInputs, 200)
  const apiInput = listOf(liveInputs).find(row => payTalentInteger(row.employment_id) === fixture.employee.employmentId && row.snapshot_type === 'INPUT')
  const sourceId = 'employment:' + fixture.employee.employmentId + '|plan:' + plan.id
  record.check('real-payroll-benefit-input-once', 'downstream', 'Actual Payroll owner frozen input and calculate lines: exact logicalsource, one personal96000 andunit192000', { input: actual.input, benefits: actual.benefits, lines: actual.lines, apiInput, parameters: context.fixtures.paytalent_parameters }, actual.benefits.length === 1 && payTalentAt(actual.benefits, 0).source_type === 'benefit_transaction' && payTalentAt(actual.benefits, 0).source_id === sourceId && payTalentInteger(payTalentAt(actual.benefits, 0).employee_amount_cents) === 96_000 && payTalentInteger(payTalentAt(actual.benefits, 0).employer_amount_cents) === 192_000 && personal.length === 1 && payTalentInteger(payTalentAt(personal, 0).amount_cents) === 96_000 && unit.length === 1 && payTalentInteger(payTalentAt(unit, 0).amount_cents) === 192_000 && hash(payTalentJson(apiInput?.payload).benefits) === hash(actual.benefits), liveInputs.provenance)
  const frozen = await payTalentPayrollHistory(context, fixture.runId)
  const reversal = await actor.api('POST', '/v1/benefits/transactions/' + idOf(dataOf(transaction)) + '/reverse', { reason: 'R34冻结后独立无run绑定台账追加冲正' }, idempotency('r34-0184-freeze-before-reverse'))
  positiveOrStop(record, '0184-after-freeze-reverse201', reversal, 201)
  const netLedger = await payTalentBenefitLedger(context, fixture.employee.employmentId, plan.id, fixture.period)
  const net = (field: string): number => netLedger.reduce((sum, row) => sum + (row.entry_type === 'REVERSAL' ? -1 : 1) * payTalentInteger(row[field]), 0)
  record.check('freeze-before-reverse-immutable', 'downstream', 'Freeze/calculate then independent unlinked ledgerreverse: live net0, original RECORD bytes and frozen input/lines/run hashes unchanged', { ledger: netLedger, employeeNet: net('employee_amount_cents'), employerNet: net('employer_amount_cents'), frozenSha256: hash(frozen), afterSha256: hash(await payTalentPayrollHistory(context, fixture.runId)) }, netLedger.length === 2 && net('employee_amount_cents') === 0 && net('employer_amount_cents') === 0 && hash(payTalentAt(ledger, 0)) === hash(netLedger.find(row => row.entry_type === 'RECORD')) && hash(frozen) === hash(await payTalentPayrollHistory(context, fixture.runId)), reversal.provenance)
  const second = await payTalentPayrollFixture(context, '0184_reverse')
  const secondFrom = second.period + '-01'
  const secondPlan = await payTalentBenefitPlan(context, '0184_REVERSE', secondFrom, payTalentMonth(secondFrom, 1) + '-01')
  const old = await payTalentEnrollment(context, second.employee, secondPlan.id, secondFrom, null, 1_000_000)
  const current = await payTalentEnrollment(context, second.employee, secondPlan.id, second.period + '-10', null, 1_400_000)
  const currentRecord = await payTalentOwned(context, actor, '/v1/benefits/transactions', { enrollment_id: current.id, period: second.period }, '0184-second-record', [201])
  await payTalentOwned(context, actor, '/v1/benefits/transactions/' + idOf(dataOf(currentRecord)) + '/reverse', { reason: 'R34独立期间先冲正再冻结真实台账' }, '0184-reverse-before-freeze', [201])
  await payTalentCalculate(context, second, record, '0184-reverse-first-calculated')
  const empty = await payTalentBenefitPayroll(context, second, secondPlan.id)
  const secondLedger = await payTalentBenefitLedger(context, second.employee.employmentId, secondPlan.id, second.period)
  record.check('reverse-before-freeze-empty-no-fallback', 'downstream', 'Independent run: latest recordedv2 personal112000/unit224000 reversed before freeze; no oldv1 fallback, benefits[] and benefit payslip lines0', { oldEnrollmentId: old.id, currentEnrollmentId: current.id, ledger: secondLedger, input: empty.input, lines: empty.lines }, secondLedger.length === 2 && secondLedger.every(row => payTalentInteger(row.enrollment_id) === current.id && payTalentInteger(row.employee_amount_cents) === 112_000 && payTalentInteger(row.employer_amount_cents) === 224_000) && empty.benefits.length === 0 && empty.lines.length === 0)
  await payTalentImportLoop(context, record)
  context.fixtures.paytalent_0184 = { ...context.fixtures.paytalent_payroll_0184_freeze, planId: plan.id, enrollmentId: v3.id, v1: v1.id, v2: v2.id, v3: v3.id, transactionId: idOf(dataOf(transaction)), reversalId: idOf(dataOf(reversal)), sourceId, reverseFirstRunId: second.runId, reverseFirstPlanId: secondPlan.id, actorLabel: '0184_freeze_preparer', frozenSha256: hash(frozen) }
})

payTalentRegisterApi(['BUG-0185'], async (context, record) => {
  const fixture = await payTalentPayrollFixture(context, '0185', { salaryMinor: 123_456 })
  const contract = await r34ContractFixture(context, '0185_agreed', { salaryMinor: 123_456 })
  const actor = await context.session('hr')
  const base = { effective_from: fixture.period + '-01', effective_to: payTalentMonth(fixture.period + '-01', 1) + '-01', work_location: 'R34合成工作地点', work_schedule: 'R34合成标准班次' }
  const before = { terms: await context.db.rows('SELECT * FROM employment_terms WHERE employment_id = ? ORDER BY id', [fixture.employee.employmentId]), audits: await context.db.count('audit_events', 'aggregate_type = ? AND aggregate_id = ? AND action = ?', ['employment', String(fixture.employee.employmentId), 'people.terms.versioned']), outbox: await context.db.count('outbox_events', 'aggregate_type = ? AND aggregate_id = ? AND event_type = ?', ['employment', String(fixture.employee.employmentId), 'employment.terms.changed.v1']) }
  const failures: Evidence[] = []
  for (const [field, value] of Object.entries({ base_salary_cents: 123_456, base_salary_minor: 123_456, salary_currency: 'CNY' })) {
    const denied = await actor.api('POST', '/v1/employments/' + fixture.employee.employmentId + '/terms', { ...base, [field]: value }, idempotency('r34-0185-' + field), { allowErrorResponse: true })
    record.http('0185-prohibited-' + field, denied, 422)
    failures.push({ field, status: denied.status, fields: errorFields(denied), onlyMoneyField: Object.keys(errorFields(denied)).length === 1 && Object.hasOwn(errorFields(denied), field) })
  }
  record.check('direct-three-money-fields-422', 'negative_api', 'Each valid payload with one ofthree prohibited money fields422 explicitly names that field', failures, failures.length === 3 && failures.every(row => row.status === 422 && row.onlyMoneyField))
  const after = { terms: await context.db.rows('SELECT * FROM employment_terms WHERE employment_id = ? ORDER BY id', [fixture.employee.employmentId]), audits: await context.db.count('audit_events', 'aggregate_type = ? AND aggregate_id = ? AND action = ?', ['employment', String(fixture.employee.employmentId), 'people.terms.versioned']), outbox: await context.db.count('outbox_events', 'aggregate_type = ? AND aggregate_id = ? AND event_type = ?', ['employment', String(fixture.employee.employmentId), 'employment.terms.changed.v1']) }
  same(record, 'direct-terms-zero-writes', 'owner_db', before, after)
  const nonmoney = await actor.api('POST', '/v1/employments/' + fixture.employee.employmentId + '/terms', { ...base, salary_scheme_code: fixture.schemeCode, notice_period_days: 30 }, idempotency('r34-0185-nonmoney'))
  positiveOrStop(record, 'legal-nonmoney-terms-201', nonmoney, 201)
  const oldContract = await context.db.rows('SELECT * FROM employment_contracts WHERE id = ?', [contract.contract.id])
  const oldTerms = await context.db.rows('SELECT * FROM employment_terms WHERE employment_id = ? ORDER BY id', [fixture.employee.employmentId])
  await payTalentCalculate(context, fixture, record, '0185-owner-calculated')
  const input = await payTalentInput(context, fixture.runId, fixture.employee.employmentId)
  const compensation = payTalentJson(input.payload.compensation)
  const lines = await context.db.rows('SELECT l.* FROM payslip_lines l JOIN payslips p ON p.id = l.payslip_id WHERE p.run_id = ? AND p.employment_id = ? AND l.item_code = ?', [fixture.runId, fixture.employee.employmentId, 'BASE_SALARY'])
  record.check('real-compensation-payroll-source', 'downstream', 'Official compensation123456 integer source drives actual frozen input and BASE_SALARY line; terms are nonmoney', { compensationId: fixture.compensationId, compensation, terms: input.payload.terms, lines, inputHash: input.row.source_hash }, payTalentInteger(compensation.base_salary_cents) === 123_456 && lines.length === 1 && payTalentInteger(payTalentAt(lines, 0).amount_cents) === 123_456 && payTalentJson(input.payload.terms).base_salary_cents === null)
  record.check('contract-terms-history-unchanged', 'downstream', 'Independent agreed contract and actual nonmoney terms bytes unchanged by official payroll input/calculate', { contractId: contract.contract.id, contractBeforeHash: hash(oldContract), contractAfterHash: hash(await context.db.rows('SELECT * FROM employment_contracts WHERE id = ?', [contract.contract.id])), termsBeforeHash: hash(oldTerms), termsAfterHash: hash(await context.db.rows('SELECT * FROM employment_terms WHERE employment_id = ? ORDER BY id', [fixture.employee.employmentId])) }, oldContract.length === 1 && hash(oldContract) === hash(await context.db.rows('SELECT * FROM employment_contracts WHERE id = ?', [contract.contract.id])) && hash(oldTerms) === hash(await context.db.rows('SELECT * FROM employment_terms WHERE employment_id = ? ORDER BY id', [fixture.employee.employmentId])))
  const legacy = await context.db.rows('SELECT t.*, e.employee_no FROM employment_terms t JOIN employments e ON e.id = t.employment_id WHERE e.employee_no LIKE ? AND t.base_salary_minor IS NOT NULL AND t.effective_to > ? AND NOT EXISTS (SELECT 1 FROM employment_terms n WHERE n.employment_id = t.employment_id AND n.version > t.version) ORDER BY t.id LIMIT 1', ['DEMO_%', await context.today()])
  if (legacy.length) {
    const from = shiftDate(await context.today(), 1)
    const continued = await actor.api('POST', '/v1/employments/' + payTalentInteger(payTalentAt(legacy, 0).employment_id) + '/terms', { effective_from: from, work_location: 'R34合成种子非薪酬续版', work_schedule: 'R34合成标准班次' }, idempotency('r34-0185-legacy-nonmoney'))
    positiveOrStop(record, '0185-synthetic-legacy-nonmoney201', continued, 201)
    const continuedRow = await context.db.rows('SELECT * FROM employment_terms WHERE id = ?', [idOf(dataOf(continued))])
    record.check('0185-legacy-money-inherited', 'owner_db', 'Existing explicit synthetic DEMO compatibility salary/currency inherited through lawful nonmoney version', { before: legacy, after: continuedRow }, continuedRow.length === 1 && payTalentInteger(payTalentAt(continuedRow, 0).base_salary_minor) === payTalentInteger(payTalentAt(legacy, 0).base_salary_minor) && payTalentAt(continuedRow, 0).salary_currency === payTalentAt(legacy, 0).salary_currency)
  } else record.value.associated_regressions.push({ code: 'LEGACY_NONZERO_TERMS_FIXTURE_NOT_RUN', result: 'NOT RUN', reason: 'Current owner API cannot create compatibility salary; isolated seed has no explicit synthetic prior nonzero money row. No direct historical write was made.' })
  context.fixtures.paytalent_0185 = { ...context.fixtures.paytalent_payroll_0185, contractId: contract.contract.id, contractEmploymentId: contract.employee.employmentId, salaryMinor: 123_456, termsId: idOf(dataOf(nonmoney), ['terms_id', 'id']), actorLabel: '0185_preparer', contractPath: '/hr/employees/' + contract.employee.employmentId, inputHash: input.row.source_hash }
})

function payTalentNativeField(page: Page, testId: string): Locator {
  return page.locator('input[data-testid="' + testId + '"],textarea[data-testid="' + testId + '"],[data-testid="' + testId + '"] input,[data-testid="' + testId + '"] textarea').first()
}
async function payTalentNativeFill(page: Page, testId: string, value: string, date = false): Promise<void> {
  const field = payTalentNativeField(page, testId)
  await expect(field).toBeVisible()
  await field.fill(value)
  if (date) await field.press('Enter')
  await field.press('Tab')
}
async function payTalentNativeSelect(page: Page, testId: string, text: string): Promise<void> {
  await page.getByTestId(testId).click()
  const option = page.locator('.el-select-dropdown:visible').getByRole('option').filter({ hasText: text }).first()
  await expect(option).toBeVisible()
  await option.click()
}
async function payTalentNativeEmployee(page: Page, testId: string, employee: SyntheticEmployee): Promise<void> {
  const field = payTalentNativeField(page, testId)
  await expect(field).toBeVisible()
  await field.click()
  await field.fill(employee.employeeNo)
  const option = page.locator('.el-select-dropdown:visible').getByTestId('employee-option-' + employee.employmentId)
  await expect(option).toBeVisible()
  await expect(option).toContainText(employee.employeeNo)
  await option.click()
}
async function payTalentNativeSubmit(context: ProbeContext, actor: NativeSession, method: string, path: string, submit: () => Promise<unknown>): Promise<ApiResponse> {
  const [response] = await Promise.all([
    actor.page.waitForResponse(value => value.request().method() === method && new URL(value.url()).pathname === path),
    Promise.resolve().then(submit),
  ])
  return r34NativeResponse(context, actor, response)
}
function payTalentNativeDone(record: RecipeRecord, name: string, pass: boolean, observed: Evidence): void {
  record.check(name, 'browser', record.requirement.browser_fact, observed, pass)
  finishBrowser(record, pass, observed)
}
function payTalentNativeFixture(context: ProbeContext, label: string): Evidence {
  const fixture = context.fixtures['paytalent_' + label]
  if (!fixture?.synthetic) throw new Error('ACTUAL_API_FIXTURE_MANIFEST_REQUIRED')
  return fixture
}
async function payTalentNativeRun(context: ProbeContext, actor: NativeSession, runId: number): Promise<ApiResponse> {
  const response = await payTalentNativeSubmit(context, actor, 'GET', '/v1/payroll/runs/' + runId, () => actor.page.goto(context.origin + '/payroll/runs/' + runId))
  await settle(actor.page)
  if (response.status !== 200) throw new Error('REAL_NATIVE_PAYROLL_READ_REQUIRED')
  return response
}
async function payTalentNativeInputs(context: ProbeContext, actor: NativeSession, runId: number, employmentId: number): Promise<Evidence> {
  await payTalentNativeRun(context, actor, runId)
  await actor.page.getByTestId('payroll-detail-tab-inputs').click()
  await settle(actor.page)
  const input = await payTalentInput(context, runId, employmentId)
  const text = await actor.page.getByTestId('payroll-input-table').textContent()
  return { runId, employmentId, inputHash: input.row.source_hash, snapshotVersion: input.row.snapshot_version, text,
    pass: await visible(actor.page.getByTestId('payroll-input-table')) && text?.includes('员工 #' + employmentId) === true && text.includes(String(input.row.source_hash).slice(0, 16)) }
}
function payTalentNativeMinor(text: string): number | null {
  const match = /^(-?)[¥]?(\d+|\d{1,3}(?:,\d{3})+)\.(\d{2})$/.exec(text.normalize('NFKC').replace(/\s/g, ''))
  if (match === null) return null
  const amount = BigInt(payTalentAt(match, 2).replaceAll(',', '')) * 100n + BigInt(payTalentAt(match, 3))
  const signed = payTalentAt(match, 1) === '-' ? -amount : amount
  const minor = Number(signed)
  return Number.isSafeInteger(minor) ? minor : null
}
type PayTalentNativeBenefitRow = { cells: string[]; employeeMinor: number | null; employerMinor: number | null; totalMinor: number | null; reversal: boolean; status: string }
async function payTalentNativeBenefitLedger(page: Page, employmentId: number, period: string) {
  const table = page.getByTestId('benefit-transaction-table')
  await expect(table).toBeVisible()
  const headers = (await table.locator('.el-table__header-wrapper th').allTextContents()).map(text => text.replace(/\s/g, ''))
  const column = (label: string): number => {
    const index = headers.indexOf(label)
    if (index < 0) throw new Error('ACTUAL_BENEFIT_DOM_COLUMN_REQUIRED:' + label)
    return index
  }
  const columns = { period: column('期间'), employment: column('任职编号'), employee: column('个人缴费'), employer: column('公司缴费'), total: column('合计'), status: column('状态'), actions: column('操作') }
  const rows: PayTalentNativeBenefitRow[] = []
  for (const row of await table.locator('.el-table__body-wrapper tbody > tr').all()) {
    const cells = (await row.locator('td').allTextContents()).map(text => text.trim())
    if (payTalentAt(cells, columns.period) !== period || payTalentAt(cells, columns.employment) !== String(employmentId)) continue
    rows.push({ cells, employeeMinor: payTalentNativeMinor(payTalentAt(cells, columns.employee)), employerMinor: payTalentNativeMinor(payTalentAt(cells, columns.employer)), totalMinor: payTalentNativeMinor(payTalentAt(cells, columns.total)), reversal: payTalentAt(cells, columns.actions).includes('冲销记录'), status: payTalentAt(cells, columns.status) })
  }
  const net = (field: 'employeeMinor' | 'employerMinor' | 'totalMinor'): number | null => {
    let total = 0
    for (const row of rows) {
      const amount = row[field]
      if (amount === null) return null
      total += (row.reversal ? -1 : 1) * amount
    }
    return Number.isSafeInteger(total) ? total : null
  }
  return { headers, rows, personalNetMinor: net('employeeMinor'), employerNetMinor: net('employerMinor'), totalNetMinor: net('totalMinor') }
}
async function payTalentNativeTransaction(context: ProbeContext, actor: NativeSession, employee: SyntheticEmployee, enrollment: Evidence, period: string): Promise<ApiResponse> {
  await actor.page.goto(context.origin + '/benefits?tab=transactions')
  await settle(actor.page)
  await actor.page.getByTestId('benefit-transaction-create').click()
  await payTalentNativeEmployee(actor.page, 'benefit-transaction-employment', employee)
  await payTalentNativeSelect(actor.page, 'benefit-transaction-enrollment', '方案 #' + enrollment.plan_id + ' · 员工 #' + employee.employmentId + ' · ' + enrollment.effective_from)
  await payTalentNativeFill(actor.page, 'benefit-transaction-period', period)
  const response = await payTalentNativeSubmit(context, actor, 'POST', '/v1/benefits/transactions', () => actor.page.getByTestId('benefit-transaction-submit').click())
  await settle(actor.page)
  return response
}
async function payTalentNativeTraining(context: ProbeContext, actor: NativeSession, fixture: Evidence, asOf?: string, tab = '报名'): Promise<void> {
  const programId = payTalentInteger(fixture.programId)
  const sessionId = payTalentInteger(fixture.sessionId)
  await actor.page.goto(context.origin + '/training?tab=sessions&program=' + programId)
  await settle(actor.page)
  if (asOf && asOf !== await context.today()) {
    await payTalentNativeFill(actor.page, 'training-view-as-of', asOf, true)
    await settle(actor.page)
  }
  await actor.page.getByTestId('training-session-open-' + sessionId).click()
  await expect(actor.page.getByTestId('training-session-drawer')).toBeVisible()
  const selectedTab = actor.page.getByTestId('training-session-tabs').getByRole('tab', { name: tab, exact: true })
  await selectedTab.click()
  await expect(selectedTab).toHaveAttribute('aria-selected', 'true')
  const panels: Record<string, string> = { 报名: 'training-enrollments-panel', 签到: 'training-checkins-panel', 考核: 'training-exams-panel', 反馈: 'training-feedback-panel' }
  const panel = panels[tab]
  if (!panel) throw new harness.Prerequisite('EXACT_TRAINING_NATIVE_TAB_REQUIRED')
  await expect(actor.page.getByTestId(panel)).toBeVisible()
  await settle(actor.page)
}

register(['BUG-0169'], async (context, record) => {
  // Native creates a separate unused period; it never replays the API-created run.
  const fixture = await payTalentPayrollFixture(context, '0169_native', { deferRun: true, noOvertime: true })
  const actor = fixture.preparer
  await actor.page.goto(context.origin + '/payroll')
  await settle(actor.page)
  await actor.page.getByTestId('payroll-run-create').click()
  await payTalentNativeFill(actor.page, 'payroll-run-period', fixture.period)
  await payTalentNativeSelect(actor.page, 'payroll-run-scheme', fixture.schemeCode)
  const created = await payTalentNativeSubmit(context, actor, 'POST', '/v1/payroll/runs', () => actor.page.getByTestId('payroll-run-create-confirm').click())
  record.http('0169-native-create-201', created, 201)
  const runId = idOf(dataOf(created))
  await payTalentOwned(context, await context.session('hr'), '/v1/time/attendance/closings', { month: fixture.period }, '0169-native-time-close', [200, 201])
  const details = await payTalentNativeRun(context, actor, runId)
  const actions = payTalentActions(details)
  const controls: Evidence[] = []
  for (const name of ['lock-inputs', 'calculate', 'review', 'approve', 'publish', 'mark-paid', 'close']) {
    controls.push({ name, visible: await visible(actor.page.getByTestId('payroll-action-' + name)), allowed: actions.includes('payroll.run.detail.' + name) })
  }
  const owner = await context.db.rows('SELECT prepared_by, period, scheme_id FROM payroll_runs WHERE id = ?', [runId])
  const membership = await context.db.rows('SELECT user_id, member_role FROM payroll_run_members WHERE run_id = ? AND user_id = ?', [runId, actor.identity])
  const pass = created.status === 201 && owner.length === 1 && payTalentInteger(payTalentAt(owner, 0).prepared_by) === actor.identity && payTalentAt(owner, 0).period === fixture.period && payTalentInteger(payTalentAt(owner, 0).scheme_id) === fixture.schemeId && membership.some(row => row.member_role === 'PREPARER') && controls.every(row => row.visible === row.allowed)
  context.fixtures.paytalent_0169_native = { synthetic: true, runId, period: fixture.period, schemeId: fixture.schemeId, actorId: actor.identity, nativePath: '/payroll/runs/' + runId, ...created.provenance }
  payTalentNativeDone(record, 'native-specialist-create', pass, { status: created.status, runId, actorId: actor.identity, owner, membership, actions, controls })
})

register(['BUG-0166'], async (context, record) => {
  const fixture = payTalentNativeFixture(context, '0166')
  if (fixture.timeClosed !== true) {
    record.block('0166_REAL_CURRENT_MONTH_TIME_FACTS_REQUIRED')
    record.pending('0166_ORIGINAL_NATIVE_NOT_RUN', 'The actual Time owner did not close the period; no input or native membership PASS is inferred from a settlement fixture.')
    return
  }
  const actor = await context.session(String(fixture.actorLabel))
  const input = await payTalentNativeInputs(context, actor, payTalentInteger(fixture.runId), payTalentInteger(fixture.employmentId))
  const owner = await context.db.rows('SELECT r.id, r.payroll_run_id, s.method FROM overtime_records r LEFT JOIN overtime_settlements s ON s.overtime_record_id = r.id WHERE r.id IN (?, ?) ORDER BY r.id', [payTalentInteger(fixture.recordId), payTalentInteger(fixture.unassignedId)])
  const history = await payTalentPayrollHistory(context, payTalentInteger(fixture.runId))
  const reopened = await (await context.session('hr')).api('POST', '/v1/time/attendance/closings/' + payTalentInteger(fixture.timeClosingId) + '/reopen', { reason: 'R34独立原生加班前合法重开尚未发布的Time期间' }, idempotency('r34-0166-native-time-reopen'))
  positiveOrStop(record, '0166-native-time-reopen-200', reopened, 200)
  same(record, '0166-native-reopen-preserves-payroll-input', 'downstream', history, await payTalentPayrollHistory(context, payTalentInteger(fixture.runId)))
  const date = await context.today()
  const employee = await payTalentEmployee(context, '0166_native', String(fixture.period) + '-01')
  const native = await payTalentPayrollFixture(context, '0166_native', { employee, period: String(fixture.period), noOvertime: true, deferRun: true, runType: 'OFF_CYCLE' })
  context.fixtures['0166_native_subject'] = native.employee
  await timeHistoricalTeam(context, '0166_native', date)
  const confirmed = await confirmedTimeOvertime(context, '0166_native', date, 60)
  const created = await native.preparer.api('POST', '/v1/payroll/runs', { scheme_id: native.schemeId, period: native.period, run_type: 'OFF_CYCLE', overtime_record_ids: [confirmed.recordId] }, idempotency('r34-native-0166-run'))
  positiveOrStop(record, '0166-native-owning-run-created', created, 201)
  const nativeRunId = idOf(dataOf(created))
  await payTalentNativeRun(context, native.preparer, nativeRunId)
  await native.preparer.page.goto(context.origin + '/overtime?tab=requests')
  await settle(native.preparer.page)
  await payTalentNativeEmployee(native.preparer.page, 'overtime-subject', native.employee)
  await native.preparer.page.getByTestId('overtime-subject-search').getByRole('button', { name: '查询', exact: true }).click()
  await settle(native.preparer.page)
  await native.preparer.page.getByTestId('overtime-tab-settlement').click()
  await settle(native.preparer.page)
  await native.preparer.page.getByTestId('overtime-settle-' + confirmed.recordId).click()
  await payTalentNativeSelect(native.preparer.page, 'overtime-settlement-method-' + confirmed.recordId, '折算加班费')
  await payTalentNativeFill(native.preparer.page, 'overtime-settlement-reason-' + confirmed.recordId, 'R34原生归属本人批次的真实加班结算')
  const settled = await payTalentNativeSubmit(context, native.preparer, 'POST', '/v1/overtime/records/' + confirmed.recordId + '/settlements', () => native.preparer.page.getByTestId('overtime-settlement-confirm-' + confirmed.recordId).click())
  positiveOrStop(record, '0166-native-first-settle-201', settled, 201)
  const replay = await native.preparer.api('POST', '/v1/overtime/records/' + confirmed.recordId + '/settlements', { method: 'PAY', reason: 'R34原生结算后的独立同方式重放' }, idempotency('r34-native-0166-replay'))
  positiveOrStop(record, '0166-native-settle-replay-200', replay, 200)
  await settle(native.preparer.page)
  const nativeOwner = await context.db.rows('SELECT r.payroll_run_id, s.method FROM overtime_records r JOIN overtime_settlements s ON s.overtime_record_id = r.id WHERE r.id = ?', [confirmed.recordId])
  const nativeText = await native.preparer.page.getByTestId('overtime-settlement-table').first().textContent()
  const outsider = await context.session('0166_other_run')
  await outsider.page.goto(context.origin + '/payroll/runs/' + fixture.runId)
  await settle(outsider.page)
  const forbidden = await visible(outsider.page.getByTestId('payroll-detail-forbidden'))
  const noActions = await outsider.page.getByTestId('payroll-action-bar').count() === 0
  const pass = input.pass === true && owner.length === 2 && owner.some(row => payTalentInteger(row.id) === payTalentInteger(fixture.recordId) && payTalentInteger(row.payroll_run_id) === payTalentInteger(fixture.runId) && row.method === 'PAY') && owner.some(row => payTalentInteger(row.id) === payTalentInteger(fixture.unassignedId) && row.payroll_run_id === null && row.method === null) && forbidden && noActions && settled.status === 201 && replay.status === 200 && idOf(dataOf(replay), ['settlement_id']) === idOf(dataOf(settled), ['settlement_id']) && nativeOwner.length === 1 && payTalentInteger(payTalentAt(nativeOwner, 0).payroll_run_id) === nativeRunId && payTalentAt(nativeOwner, 0).method === 'PAY' && Boolean(nativeText?.trim())
  context.fixtures.paytalent_0166_native = { synthetic: true, employmentId: native.employee.employmentId, runId: nativeRunId, recordId: confirmed.recordId, actorId: native.preparer.identity, period: native.period, nativePath: '/overtime?tab=settlement' }
  payTalentNativeDone(record, 'native-ot-membership', pass, { input, owner, outsiderId: outsider.identity, forbidden, noActions, nativeRunId, nativeRecordId: confirmed.recordId, nativeStatus: settled.status, nativeOwner, nativeText, nativeSettlementControlExecuted: true })
})

register(['BUG-0174'], async (context, record) => {
  const fixture = payTalentNativeFixture(context, '0174')
  const actor = await context.session(String(fixture.actorLabel))
  const legal = await payTalentPayrollFixture(context, '0174_native', { noOvertime: true })
  await payTalentOwned(context, legal.preparer, '/v1/payroll/runs/' + legal.runId + '/members', { user_id: actor.identity, member_role: 'REVIEWER', reason: 'R34同一复核账号合法状态原生入口对照' }, '0174-native-reviewer-member', [201])
  await payTalentCalculate(context, legal, record, '0174-native-legal-calculated')
  const legalDetails = await payTalentNativeRun(context, actor, legal.runId)
  const legalButton = actor.page.getByTestId('payroll-action-review')
  const legalOffered = await visible(legalButton) && await legalButton.isEnabled() && payTalentActions(legalDetails).includes('payroll.run.detail.review')
  record.check('native-review-authority-positive-control', 'browser', 'The same current reviewer/run member has an enabled review control for an independent CALCULATED run', { actorId: actor.identity, legalRunId: legal.runId, status: dataOf(legalDetails).status, legalOffered, allowed: payTalentActions(legalDetails) }, dataOf(legalDetails).status === 'CALCULATED' && legalOffered)
  const runId = payTalentInteger(fixture.runId)
  const details = await payTalentNativeRun(context, actor, runId)
  const absent = await actor.page.getByTestId('payroll-action-review').count() === 0
  await actor.page.getByTestId('payroll-detail-tab-review').click()
  await expect(actor.page.getByTestId('payroll-review-panel')).toBeVisible()
  const before = await payTalentPayrollHistory(context, runId)
  const rejected = await actor.api('POST', '/v1/payroll/runs/' + runId + '/review', { comment: 'R34原生同一session直接复核反例' }, idempotency('r34-native-approved-review'), { allowErrorResponse: true })
  const unchanged = hash(before) === hash(await payTalentPayrollHistory(context, runId))
  payTalentNativeDone(record, 'native-approved-no-review', dataOf(legalDetails).status === 'CALCULATED' && legalOffered && dataOf(details).status === 'APPROVED' && absent && rejected.status === 409 && reasonOf(rejected) === 'PAYROLL_RUN_NOT_REVIEWABLE' && unchanged,
    { actorId: actor.identity, legalRunId: legal.runId, legalOffered, runId, status: dataOf(details).status, actionAbsent: absent, directConflict: { status: rejected.status, reason: reasonOf(rejected), provenance: rejected.provenance }, historyUnchanged: unchanged, inlineConflictFromAbsentControl: false })
})

register(['BUG-0175'], async (context, record) => {
  const fixed = payTalentNativeFixture(context, '0175')
  const actor = await payTalentReopenActor(context)
  if (actor.identity !== payTalentInteger(fixed.requesterId)) throw new Error('SAME_AUTHORIZED_REOPEN_REQUESTER_REQUIRED')
  const locked = await payTalentNativeRun(context, actor, payTalentInteger(fixed.runId))
  const absent = await actor.page.getByTestId('payroll-more-reopen').count() === 0 && await actor.page.getByTestId('payroll-action-reopen').count() === 0
  const legal = await payTalentPayrollFixture(context, '0175_native')
  await payTalentOwned(context, legal.preparer, '/v1/payroll/runs/' + legal.runId + '/members', { user_id: actor.identity, member_role: 'REVIEWER', reason: 'R34同一重开请求人合法状态对照会员' }, '0175-native-requester-member', [201])
  await payTalentCalculate(context, legal, record, '0175-native-calculated')
  const details = await payTalentNativeRun(context, actor, legal.runId)
  const offered = await visible(actor.page.getByTestId('payroll-more-reopen')) && await actor.page.getByTestId('payroll-more-reopen').isEnabled() && payTalentActions(details).includes('payroll.run.detail.reopen')
  const before = await payTalentPayrollHistory(context, legal.runId)
  await actor.page.getByTestId('payroll-more-reopen').click()
  await payTalentNativeFill(actor.page, 'payroll-more-approvers', legal.reopenApprovers.map(approver => approver.identity).join(','))
  await payTalentNativeFill(actor.page, 'payroll-more-reason', 'R34原生双人重开未改变输入拒绝')
  const rejected = await payTalentNativeSubmit(context, actor, 'POST', '/v1/payroll/runs/' + legal.runId + '/reopen', () => actor.page.getByTestId('payroll-more-submit').click())
  await settle(actor.page)
  const inline = await actor.page.getByTestId('payroll-more-error').textContent()
  const unchanged = hash(before) === hash(await payTalentPayrollHistory(context, legal.runId))
  payTalentNativeDone(record, 'native-reopen-state-consistency', dataOf(locked).status === 'INPUT_LOCKED' && absent && offered && rejected.status === 409 && reasonOf(rejected) === 'INPUT_HASH_UNCHANGED' && Boolean(inline?.trim()) && unchanged,
    { actorId: actor.identity, inputLockedRunId: fixed.runId, absent, legalRunId: legal.runId, offered, approvers: legal.reopenApprovers.map(approver => approver.identity), status: rejected.status, reason: reasonOf(rejected), inline, unchanged })
})

register(['BUG-0176'], async (context, record) => {
  const fixture = payTalentNativeFixture(context, '0176')
  const actor = await context.session(String(fixture.actorLabel))
  const states: Evidence[] = []
  for (const runId of [payTalentInteger(fixture.runId), payTalentInteger(fixture.sealedCorrectionId)]) {
    const details = await payTalentNativeRun(context, actor, runId)
    states.push({ runId, runType: dataOf(details).run_type, status: dataOf(details).status, voidButtons: await actor.page.getByTestId('payroll-correction-void-submit').count(), allowed: payTalentActions(details) })
  }
  const created = await actor.api('POST', '/v1/payroll/runs/' + fixture.sealedCorrectionId + '/corrections', { period: fixture.period, reason: 'R34独立原生未发布更正作废' }, idempotency('r34-native-unpublished-correction'))
  positiveOrStop(record, '0176-native-correction-created', created, 201)
  const correctionId = idOf(dataOf(created))
  const legalDetails = await payTalentNativeRun(context, actor, correctionId)
  const offered = await visible(actor.page.getByTestId('payroll-correction-void-submit')) && await actor.page.getByTestId('payroll-correction-void-submit').isEnabled() && payTalentActions(legalDetails).includes('payroll.run.detail.void-correction')
  await payTalentNativeFill(actor.page, 'payroll-correction-void-reason', 'R34原生只作废独立未发布更正')
  const voided = await payTalentNativeSubmit(context, actor, 'POST', '/v1/payroll/runs/' + correctionId + '/corrections/void', () => actor.page.getByTestId('payroll-correction-void-submit').click())
  await settle(actor.page)
  const owner = await context.db.rows('SELECT run_type, correction_status FROM payroll_runs WHERE id = ?', [correctionId])
  payTalentNativeDone(record, 'native-regular-no-void', states.every(state => state.status === 'CLOSED' && state.voidButtons === 0 && !(state.allowed as string[]).some(action => action.includes('void'))) && offered && voided.status === 200 && payTalentAt(owner, 0)?.run_type === 'CORRECTION' && payTalentAt(owner, 0).correction_status === 'VOID',
    { actorId: actor.identity, states, correctionId, offered, legalActions: payTalentActions(legalDetails), nativeStatus: voided.status, owner, voidEvidenceVisible: await visible(actor.page.getByTestId('payroll-correction-void-evidence')) })
})

register(['BUG-0184'], async (context, record) => {
  const fixture = payTalentNativeFixture(context, '0184')
  const actor = await context.session('hr')
  const employee = (await payTalentPayrollFixture(context, '0184_freeze')).employee
  if (employee.employmentId !== payTalentInteger(fixture.employmentId)) throw new Error('ORIGINAL_BENEFIT_PAYROLL_SUBJECT_REQUIRED')
  const enrollment = payTalentAt((await context.db.rows('SELECT * FROM benefit_enrollments WHERE id = ?', [payTalentInteger(fixture.enrollmentId)])), 0)
  const before = await payTalentBenefitLedger(context, employee.employmentId, payTalentInteger(fixture.planId), String(fixture.period))
  const duplicate = await payTalentNativeTransaction(context, actor, employee, enrollment, String(fixture.period))
  const inline = await actor.page.getByTestId('benefit-transaction-error').first().textContent()
  const after = await payTalentBenefitLedger(context, employee.employmentId, payTalentInteger(fixture.planId), String(fixture.period))
  await actor.page.getByRole('dialog', { name: '登记缴费台账' }).getByRole('button', { name: '取消', exact: true }).click()
  const domLedger = await payTalentNativeBenefitLedger(actor.page, employee.employmentId, String(fixture.period))
  const contributions = domLedger.rows.filter(row => row.employeeMinor !== 0 || row.employerMinor !== 0 || row.totalMinor !== 0)
  const recordRows = contributions.filter(row => !row.reversal)
  const reversalRows = contributions.filter(row => row.reversal)
  const exactAmounts = (row: PayTalentNativeBenefitRow): boolean => row.employeeMinor === 96_000 && row.employerMinor === 192_000 && row.totalMinor === 288_000 && row.status === '已冲销'
  const domNetPass = contributions.length === 2 && recordRows.length === 1 && reversalRows.length === 1 && contributions.every(exactAmounts) && domLedger.personalNetMinor === 0 && domLedger.employerNetMinor === 0 && domLedger.totalNetMinor === 0
  record.check('native-benefit-dom-net', 'browser', 'Actual subject/month DOM has personal960/company1920 RECORD and REVERSAL; both monetary nets0', { employmentId: employee.employmentId, period: fixture.period, domLedger }, domNetPass)
  const payrollActor = await context.session(String(fixture.actorLabel))
  const input = await payTalentNativeInputs(context, payrollActor, payTalentInteger(fixture.runId), employee.employmentId)
  payTalentNativeDone(record, 'native-benefit-conflict-payroll-source', duplicate.status === 409 && reasonOf(duplicate) === 'BENEFIT_PERIOD_DUPLICATE' && Boolean(inline?.trim()) && hash(before) === hash(after) && domNetPass && input.pass === true,
    { status: duplicate.status, reason: reasonOf(duplicate), inline, ledgerUnchanged: hash(before) === hash(after), domLedger, input, sourceId: fixture.sourceId })
})

register(['BUG-0185'], async (context, record) => {
  const fixture = payTalentNativeFixture(context, '0185')
  const actor = await context.session('hr')
  await actor.page.goto(context.origin + '/hr/contracts/' + fixture.contractId + '?employment_id=' + fixture.contractEmploymentId)
  await settle(actor.page)
  const contract = actor.page.getByTestId('contract-detail')
  const contractText = await contract.textContent()
  const rawMoneyInputs = await contract.locator('input[name="base_salary_cents"],input[name="base_salary_minor"],input[name="salary_currency"]').count()
  const actualContract = await context.db.rows('SELECT agreed_salary_minor, agreed_currency, terms_hash, snapshot_json FROM employment_contract_versions WHERE contract_id = ? AND change_type = ? ORDER BY id DESC LIMIT 1', [payTalentInteger(fixture.contractId), 'ACTIVATION'])
  const historyOwnerPass = actualContract.length === 1 && payTalentInteger(payTalentAt(actualContract, 0).agreed_salary_minor) === payTalentInteger(fixture.salaryMinor) && payTalentAt(actualContract, 0).agreed_currency === 'CNY'
  record.check('native-contract-history-owner', 'owner_db', 'Activation version preserves agreed123456 minor/CNY independently of the payroll subject', { contractId: fixture.contractId, contractEmploymentId: fixture.contractEmploymentId, salaryMinor: fixture.salaryMinor, actualContract }, historyOwnerPass)
  const referencePass = await visible(contract) && contractText?.includes(context.tag + '_C_0185_agreed') === true && rawMoneyInputs === 0
  record.check('native-contract-reference', 'browser', 'Actual contract reference is visible without a raw money terms editor', { contractId: fixture.contractId, contractText, rawMoneyInputs }, referencePass)
  const salaryFacts = await contract.locator('dl > div').evaluateAll(rows => rows.map(row => ({ label: row.querySelector('dt')?.textContent?.trim() ?? '', value: row.querySelector('dd')?.textContent?.trim() ?? '' })).filter(row => /约定工资|约定薪资|合同工资/.test(row.label)))
  const salaryDisplayPass = salaryFacts.some(row => payTalentNativeMinor(row.value) === payTalentInteger(fixture.salaryMinor))
  record.check('native-contract-salary-display', 'browser', 'Actual labelled contract salary fact displays the historical agreed123456 minor amount', { contractId: fixture.contractId, salaryFacts, expectedMinor: fixture.salaryMinor }, salaryDisplayPass)
  const payrollActor = await context.session(String(fixture.actorLabel))
  const input = await payTalentNativeInputs(context, payrollActor, payTalentInteger(fixture.runId), payTalentInteger(fixture.employmentId))
  const segments = await payrollActor.page.getByTestId('payroll-compensation-segments').textContent()
  const compensationSource = segments?.includes('来源 #' + fixture.compensationId) === true
  const compensationPass = compensationSource && input.pass === true
  record.check('native-payroll-compensation-source', 'browser', 'Actual Payroll compensation segment references the owning compensation version and input hash', { input, compensationSegments: segments, compensationId: fixture.compensationId }, compensationPass)
  // A correct owner snapshot/reference cannot substitute for a missing salary fact.
  payTalentNativeDone(record, 'native-contract-compensation-source', historyOwnerPass && referencePass && salaryDisplayPass && compensationPass,
    { contractId: fixture.contractId, contractEmploymentId: fixture.contractEmploymentId, contractText, rawMoneyInputs, contractOwner: actualContract, salaryFacts, input, compensationSegments: segments, actualCompensationId: fixture.compensationId, contractSalaryDisplayed: salaryDisplayPass })
})

register(['BUG-0187'], async (context, record) => {
  const fixture = payTalentNativeFixture(context, '0187')
  const employee = await context.employee('paytalent_0187')
  const actor = await context.session('hr')
  const enrollment = payTalentAt((await context.db.rows('SELECT * FROM benefit_enrollments WHERE id = ?', [payTalentInteger(fixture.enrollmentId)])), 0)
  const outside = String(fixture.outsidePeriod)
  const before = await payTalentBenefitLedger(context, employee.employmentId, payTalentInteger(fixture.planId), outside)
  const invalid = await payTalentNativeTransaction(context, actor, employee, enrollment, outside)
  const inline = await actor.page.getByTestId('benefit-transaction-error').first().textContent()
  const negativeUnchanged = hash(before) === hash(await payTalentBenefitLedger(context, employee.employmentId, payTalentInteger(fixture.planId), outside))
  await actor.page.getByRole('dialog', { name: '登记缴费台账' }).getByRole('button', { name: '取消', exact: true }).click()
  const inside = payTalentMonth(String(fixture.from), 1)
  const positive = await payTalentNativeTransaction(context, actor, employee, enrollment, inside)
  const ledger = await payTalentBenefitLedger(context, employee.employmentId, payTalentInteger(fixture.planId), inside)
  const message = await actor.page.getByTestId('benefit-transaction-message').first().textContent()
  const pass = invalid.status === 409 && reasonOf(invalid) === 'BENEFIT_PERIOD_OUTSIDE_VALIDITY' && Boolean(inline?.trim()) && negativeUnchanged && positive.status === 201 && ledger.length === 1 && payTalentAt(ledger, 0).entry_type === 'RECORD' && payTalentInteger(payTalentAt(ledger, 0).employee_amount_cents) === 96_000 && payTalentInteger(payTalentAt(ledger, 0).employer_amount_cents) === 192_000 && Boolean(message?.trim())
  payTalentNativeDone(record, 'native-benefit-period-validation', pass, { outside, from: fixture.from, exclusiveTo: fixture.to, invalidStatus: invalid.status, invalidReason: reasonOf(invalid), inline, negativeUnchanged, inside, positiveStatus: positive.status, ledger, message })
})

register(['BUG-0196'], async (context, record) => {
  const actor = await context.session('hr')
  const date = await context.today()
  await actor.page.goto(context.origin + '/benefits?tab=plans')
  await settle(actor.page)
  await actor.page.getByTestId('benefit-plan-create').click()
  const invalidCode = (context.tag + '_NATIVE_RATE_INVALID').toUpperCase()
  const invalidFields: [string, string][] = [['code', invalidCode], ['name', '合成原生福利费率'], ['employer-rate', '125'], ['employee-rate', '8']]
  for (const [field, value] of invalidFields) await payTalentNativeFill(actor.page, 'benefit-plan-' + field, value)
  await payTalentNativeFill(actor.page, 'benefit-plan-effective-from', date, true)
  await actor.page.getByTestId('benefit-plan-submit').click()
  await settle(actor.page)
  const inline = await actor.page.getByTestId('benefit-action-error').textContent()
  const invalidRows = await context.db.count('benefit_plans', 'code = ?', [invalidCode])
  const negativesPass = inline?.includes('100%') === true && invalidRows === 0
  const edges: Evidence[] = []
  const nativeEdges: [string, string, RegExp][] = [['ZERO', '0', /^0\.0{6,}$/], ['ONE', '100', /^1\.0{6,}$/]]
  for (const [label, percent, ratePattern] of nativeEdges) {
    const code = (context.tag + '_NATIVE_RATE_' + label).toUpperCase()
    if (label === 'ONE') await actor.page.getByTestId('benefit-plan-create').click()
    const fields: [string, string][] = [['code', code], ['name', '合成原生福利边界 ' + label], ['employer-rate', percent], ['employee-rate', percent]]
    for (const [field, value] of fields) await payTalentNativeFill(actor.page, 'benefit-plan-' + field, value)
    await payTalentNativeFill(actor.page, 'benefit-plan-effective-from', date, true)
    const response = await payTalentNativeSubmit(context, actor, 'POST', '/v1/benefits/plans', () => actor.page.getByTestId('benefit-plan-submit').click())
    await settle(actor.page)
    const id = idOf(dataOf(response))
    const owner = await context.db.rows('SELECT code, employee_rate, employer_rate FROM benefit_plans WHERE id = ?', [id])
    const rowVisible = await visible(actor.page.getByTestId('benefit-plan-row-' + id))
    edges.push({ code, status: response.status, owner, rowVisible, pass: response.status === 201 && owner.length === 1 && payTalentAt(owner, 0).code === code && ratePattern.test(String(payTalentAt(owner, 0).employee_rate)) && ratePattern.test(String(payTalentAt(owner, 0).employer_rate)) && rowVisible })
  }
  payTalentNativeDone(record, 'native-percent-rate-validation', negativesPass && edges.every(edge => edge.pass === true), { invalidCode, inline, invalidRows, edges })
})

register(['BUG-0199'], async (context, record) => {
  const fixture = payTalentNativeFixture(context, '0199')
  const actor = await context.session('hr')
  const from = String(fixture.from)
  const legalFrom = String(fixture.legalFrom)
  const end = String(fixture.end)
  const employee = await payTalentEmployee(context, '0199_native', from)
  const predecessor = await payTalentEnrollment(context, employee, payTalentInteger(fixture.planId), from.slice(0, 4) + '-04-01', null, 1_000_000)
  const plan = payTalentAt((await context.db.rows('SELECT * FROM benefit_plans WHERE id = ?', [payTalentInteger(fixture.planId)])), 0)
  const before = await context.db.rows('SELECT * FROM benefit_enrollments WHERE employment_id = ? AND plan_id = ? ORDER BY id', [employee.employmentId, payTalentInteger(fixture.planId)])
  await actor.page.goto(context.origin + '/benefits?tab=enrollments')
  await settle(actor.page)
  await actor.page.getByTestId('benefit-enrollment-create').click()
  await payTalentNativeFill(actor.page, 'benefit-enrollment-effective-from', legalFrom, true)
  const lawfulReferencePromise = actor.page.waitForResponse(response => new URL(response.url()).pathname === '/v1/benefits/references/plans' && new URL(response.url()).searchParams.get('as_of') === legalFrom && new URL(response.url()).searchParams.get('employment_id') === String(employee.employmentId))
  // Handle a late rejection if the preceding UI action fails; awaiting the
  // original response promise below still reports its actual failure.
  void lawfulReferencePromise.catch(() => undefined)
  await payTalentNativeEmployee(actor.page, 'benefit-enrollment-employment', employee)
  const lawfulReference = await r34NativeResponse(context, actor, await lawfulReferencePromise)
  await payTalentNativeSelect(actor.page, 'benefit-enrollment-plan', String(plan.code))
  await payTalentNativeFill(actor.page, 'benefit-enrollment-base', '12000.00')
  const outsideReferencePromise = actor.page.waitForResponse(response => new URL(response.url()).pathname === '/v1/benefits/references/plans' && new URL(response.url()).searchParams.get('as_of') === end && new URL(response.url()).searchParams.get('employment_id') === String(employee.employmentId))
  void outsideReferencePromise.catch(() => undefined)
  await payTalentNativeFill(actor.page, 'benefit-enrollment-effective-from', end, true)
  const outsideReference = await r34NativeResponse(context, actor, await outsideReferencePromise)
  await actor.page.getByTestId('benefit-enrollment-submit').click()
  await settle(actor.page)
  const inline = await actor.page.getByTestId('benefit-enrollment-error').first().textContent()
  const negativeUnchanged = hash(before) === hash(await context.db.rows('SELECT * FROM benefit_enrollments WHERE employment_id = ? AND plan_id = ? ORDER BY id', [employee.employmentId, payTalentInteger(fixture.planId)]))
  const validAgain = actor.page.waitForResponse(response => new URL(response.url()).pathname === '/v1/benefits/references/plans' && new URL(response.url()).searchParams.get('as_of') === legalFrom)
  void validAgain.catch(() => undefined)
  await payTalentNativeFill(actor.page, 'benefit-enrollment-effective-from', legalFrom, true)
  await validAgain
  await payTalentNativeSelect(actor.page, 'benefit-enrollment-plan', String(plan.code))
  const positive = await payTalentNativeSubmit(context, actor, 'POST', '/v1/benefits/enrollments', () => actor.page.getByTestId('benefit-enrollment-submit').click())
  await settle(actor.page)
  const after = await context.db.rows('SELECT * FROM benefit_enrollments WHERE employment_id = ? AND plan_id = ? ORDER BY id', [employee.employmentId, payTalentInteger(fixture.planId)])
  const pass = lawfulReference.status === 200 && listOf(lawfulReference).some(row => idOf(row) === payTalentInteger(fixture.planId)) && outsideReference.status === 200 && listOf(outsideReference).every(row => idOf(row) !== payTalentInteger(fixture.planId)) && Boolean(inline?.trim()) && negativeUnchanged && positive.status === 201 && after.length === 2 && after.some(row => payTalentInteger(row.id) === predecessor.id && row.effective_to === legalFrom)
  context.fixtures.paytalent_0199_native = { synthetic: true, employmentId: employee.employmentId, predecessorId: predecessor.id, planId: fixture.planId, enrollmentId: idOf(dataOf(positive)), legalFrom, exclusiveEnd: end }
  payTalentNativeDone(record, 'native-plan-window-validation', pass, { legalFrom, end, lawfulReference: dataOf(lawfulReference), outsideReference: dataOf(outsideReference), inline, negativeUnchanged, positiveStatus: positive.status, after })
})

register(['BUG-0190'], async (context, record) => {
  const fixture = payTalentNativeFixture(context, '0190')
  const actor = await payTalentTrainingActor(context)
  const cancelled = fixture.cancelled as Evidence
  const employee = await context.employee('paytalent_training_0190_cancelled')
  await payTalentNativeTraining(context, actor, cancelled)
  const cancelledRow = await actor.page.getByTestId('training-enrollment-row-' + cancelled.enrollmentId).textContent()
  await actor.page.getByTestId('training-session-tabs').getByRole('tab', { name: '签到', exact: true }).click()
  await settle(actor.page)
  const before = await context.db.rows('SELECT * FROM training_checkins WHERE session_id = ? ORDER BY id', [payTalentInteger(cancelled.sessionId)])
  await actor.page.getByTestId('training-checkin-create').click()
  await payTalentNativeEmployee(actor.page, 'training-checkin-employment', employee)
  await actor.page.getByTestId('training-checkin-submit').click()
  await settle(actor.page)
  const inline = await actor.page.getByTestId('training-checkin-error').textContent()
  const negativeUnchanged = hash(before) === hash(await context.db.rows('SELECT * FROM training_checkins WHERE session_id = ? ORDER BY id', [payTalentInteger(cancelled.sessionId)]))
  const active = await payTalentTrainingFixture(context, '0190_native')
  await payTalentNativeTraining(context, actor, payTalentNativeFixture(context, 'training_0190_native'), undefined, '签到')
  await actor.page.getByTestId('training-checkin-create').click()
  await payTalentNativeEmployee(actor.page, 'training-checkin-employment', active.employee)
  await payTalentNativeFill(actor.page, 'training-checkin-in', active.date + ' 09:00:00', true)
  await payTalentNativeFill(actor.page, 'training-checkin-out', active.date + ' 11:00:00', true)
  const positive = await payTalentNativeSubmit(context, actor, 'POST', '/v1/training/sessions/' + active.session.id + '/checkins', () => actor.page.getByTestId('training-checkin-submit').click())
  await settle(actor.page)
  const checkinId = idOf(dataOf(positive), ['checkin_id'])
  const owner = await context.db.rows('SELECT * FROM training_checkins WHERE id = ?', [checkinId])
  const row = await actor.page.getByTestId('training-checkin-row-' + checkinId).textContent()
  payTalentNativeDone(record, 'native-cancelled-checkin-state', cancelledRow?.includes('已取消') === true && inline?.includes('不能登记签到') === true && negativeUnchanged && positive.status === 201 && payTalentInteger(payTalentAt(owner, 0)?.study_minutes) === 120 && row?.includes('120') === true,
    { cancelledRow, inline, negativeUnchanged, activeSessionId: active.session.id, checkinId, positiveStatus: positive.status, owner, row, validationLayer: 'native-before-owner-submit' })
})

register(['BUG-0191'], async (context, record) => {
  const fixture = payTalentNativeFixture(context, '0191')
  const actor = await payTalentTrainingActor(context)
  const terminals: Evidence[] = []
  for (const [label, empty] of [['COMPLETED', fixture.emptyCompleted], ['CANCELLED', fixture.emptyCancelled]] as [string, Evidence][]) {
    await payTalentNativeTraining(context, actor, empty)
    const button = actor.page.getByTestId('training-enroll-open')
    const offered = await visible(button) && await button.isEnabled()
    const before = await context.db.rows('SELECT * FROM training_sessions WHERE id = ?', [payTalentInteger(empty.sessionId)])
    let status: number | null = null
    let reason: unknown = null
    let inline: string | null = null
    if (offered) {
      const employee = await context.employee('paytalent_training_0191_empty_' + label)
      await button.click()
      await payTalentNativeEmployee(actor.page, 'training-enroll-employee', employee)
      const response = await payTalentNativeSubmit(context, actor, 'POST', '/v1/training/enrollments', () => actor.page.getByTestId('training-enroll-submit').click())
      await settle(actor.page)
      status = response.status
      reason = reasonOf(response)
      inline = await actor.page.getByTestId('training-enroll-error').textContent()
    }
    const count = await context.db.count('training_enrollments', 'session_id = ?', [payTalentInteger(empty.sessionId)])
    const unchanged = hash(before) === hash(await context.db.rows('SELECT * FROM training_sessions WHERE id = ?', [payTalentInteger(empty.sessionId)]))
    terminals.push({ label, sessionId: empty.sessionId, offered, status, reason, inline, count, unchanged, businessRejected: !offered || status === 409 && reason === 'TRAINING_SESSION_NOT_ENROLLABLE' && Boolean(inline?.trim()) })
  }
  const active = await payTalentTrainingFixture(context, '0191_native_active', { enroll: false })
  await payTalentNativeTraining(context, actor, payTalentNativeFixture(context, 'training_0191_native_active'))
  await actor.page.getByTestId('training-enroll-open').click()
  await payTalentNativeEmployee(actor.page, 'training-enroll-employee', active.employee)
  const positive = await payTalentNativeSubmit(context, actor, 'POST', '/v1/training/enrollments', () => actor.page.getByTestId('training-enroll-submit').click())
  await settle(actor.page)
  const enrollmentId = idOf(dataOf(positive), ['enrollment_id'])
  const positiveVisible = await visible(actor.page.getByTestId('training-enrollment-row-' + enrollmentId))
  record.check('0191-native-owner-refusal-zero-writes', 'browser', 'Actual native terminal submit cannot succeed; exact409 and zero new enrollment/session mutation', terminals, terminals.every(row => row.businessRejected && row.count === 0 && row.unchanged))
  // Keep the approved original UI criterion: an enabled terminal entry is a FAIL,
  // even when the owner API correctly rejects the user's actual submit.
  const pass = terminals.every(row => row.offered === false && row.count === 0 && row.unchanged) && positive.status === 201 && positiveVisible
  payTalentNativeDone(record, 'native-terminal-enrollment-state', pass, { terminals, activeSessionId: active.session.id, positiveStatus: positive.status, enrollmentId, positiveVisible, originalCriterion: record.requirement.browser_fact })
})

register(['BUG-0189'], async (context, record) => {
  const fixed = payTalentNativeFixture(context, '0189')
  const actor = await payTalentTrainingActor(context)
  await payTalentNativeTraining(context, actor, fixed)
  const originalCompletion = await actor.page.getByTestId('training-enrollment-row-' + fixed.enrollmentId).textContent()
  await actor.page.getByTestId('training-session-tabs').getByRole('tab', { name: '考核', exact: true }).click()
  await settle(actor.page)
  const courseOnlyListed = await actor.page.getByTestId('training-exam-row-' + fixed.examId).count() > 0
  const fixture = await payTalentTrainingFixture(context, '0189_native')
  if (!fixture.enrollment) throw new Error('ACTUAL_NATIVE_ENROLLMENT_REQUIRED')
  await payTalentOwned(context, actor, '/v1/training/sessions/' + fixture.session.id + '/checkins', { employment_id: fixture.employee.employmentId, checked_in_at: fixture.startsAt, checked_out_at: fixture.endsAt }, '0189-native-checkin', [201])
  const exam = await context.create('/v1/training/exams', { course_id: fixture.course.id, session_id: fixture.session.id, code: context.tag + '_0189_NATIVE', title: '合成原生课程场次考试', passing_score: 60, max_score: 100, publish: true }, ['exam_id'], 'paytalent_training')
  await payTalentNativeTraining(context, actor, payTalentNativeFixture(context, 'training_0189_native'), undefined, '考核')
  await actor.page.getByTestId('training-exam-attempt-' + exam.id).click()
  await payTalentNativeSelect(actor.page, 'training-attempt-enrollment', '报名 #' + fixture.enrollment.id + ' · 任职 #' + fixture.employee.employmentId)
  await payTalentNativeFill(actor.page, 'training-attempt-score', '80')
  const attempt = await payTalentNativeSubmit(context, actor, 'POST', '/v1/training/exams/' + exam.id + '/attempts', () => actor.page.getByTestId('training-attempt-submit').click())
  await settle(actor.page)
  const attemptResult = await actor.page.getByTestId('training-attempt-result').textContent()
  const owner = await context.db.rows('SELECT * FROM training_exam_attempts WHERE id = ?', [idOf(dataOf(attempt), ['attempt_id'])])
  await actor.page.getByTestId('training-attempt-dialog').getByRole('button', { name: '关闭', exact: true }).click()
  await actor.page.getByTestId('training-session-tabs').getByRole('tab', { name: '报名', exact: true }).click()
  await settle(actor.page)
  await actor.page.getByTestId('training-enrollment-complete-' + fixture.enrollment.id).click()
  await payTalentNativeSelect(actor.page, 'training-complete-result', '未通过')
  await payTalentNativeFill(actor.page, 'training-complete-score', '0')
  await payTalentNativeFill(actor.page, 'training-complete-date', fixture.date, true)
  await actor.page.getByTestId('training-complete-attended').getByRole('checkbox').check()
  const completion = await payTalentNativeSubmit(context, actor, 'POST', '/v1/training/enrollments/' + fixture.enrollment.id + '/complete', () => actor.page.getByTestId('training-complete-submit').click())
  await settle(actor.page)
  const completionText = await actor.page.getByTestId('training-enrollment-row-' + fixture.enrollment.id).textContent()
  const positivePass = originalCompletion?.includes('80') === true && attempt.status === 201 && owner.length === 1 && attemptResult?.includes(String(payTalentAt(owner, 0).source_hash).slice(0, 12)) === true && attemptResult.includes('80') && completion.status === 200 && dataOf(completion).completion_result === 'PASS' && payTalentInteger(dataOf(completion).score) === 80 && completionText?.includes('80') === true && completionText.includes('通过')
  record.check('0189-native-session-exam-source-completion', 'browser', 'Actual native session exam attempt80/source and completion derive80/PASS despite0/FAIL', { attemptStatus: attempt.status, attemptResult, owner, completion: dataOf(completion), completionText }, positivePass)
  record.value.associated_regressions.push({ scope: '0189_NATIVE_COURSE_ONLY_EXAM_LIST', result: courseOnlyListed ? 'PASS' : 'NOT RUN', basis: 'The session exam list applies exact session_id. The original null-session course-only assessment was accepted and frozen through the actual owning API; its native attempt/mismatch presentation cannot be inferred from a different session-associated exam.' })
  record.check('native-exam-course-source', 'browser', 'Original course-only exam is listed; native matching-session score/completion displays its actual source', { originalCompletion, originalCourseExamId: fixed.examId, courseOnlyListed, nativeExamId: exam.id, attemptResult, completionText }, positivePass && courseOnlyListed)
  // The native picker only exposes this session's enrollment IDs. Do not inject
  // a foreign ID or infer a native mismatch error from the earlier API rejection.
  record.require('native-wrong-course-mismatch-error', 'original-browser-criterion')
  record.value.associated_regressions.push({ scope: '0189_NATIVE_WRONG_COURSE_MISMATCH', result: 'NOT RUN', required_assertion: 'native-wrong-course-mismatch-error', mismatchInlineExecuted: false, basis: 'The lawful native selector exposes only this session enrollment; API rejection is separate evidence.' })
  record.pending('0189_NATIVE_WRONG_COURSE_ERROR_NOT_RUN', 'Required native-wrong-course-mismatch-error is NOT RUN: the lawful native selector exposes only this session enrollment; the API rejection and matching-session success cannot prove the native mismatch error.')
  record.pending('0189_ORIGINAL_BROWSER_CRITERION_NOT_RUN', record.requirement.browser_fact + ' Required native mismatch error is NOT RUN; mismatchInlineExecuted=false.')
})

register(['BUG-0215'], async (context, record) => {
  const fixture = payTalentNativeFixture(context, '0215_4')
  const actor = await context.session('hr')
  const date = String(fixture.nativeAsOf)
  await actor.page.goto(context.origin + '/benefits?tab=plans')
  await settle(actor.page)
  const responsePromise = actor.page.waitForResponse(response => new URL(response.url()).pathname === '/v1/benefits/plans' && new URL(response.url()).searchParams.get('as_of') === date)
  void responsePromise.catch(() => undefined)
  await payTalentNativeFill(actor.page, 'benefit-plan-as-of', date, true)
  const response = await r34NativeResponse(context, actor, await responsePromise)
  await settle(actor.page)
  const planIds = fixture.planIds as number[]
  const expected = fixture.nativeExpectedIds as number[]
  const actualIds = listOf(response).filter(row => planIds.includes(idOf(row))).map(row => idOf(row))
  const visibility = await Promise.all(planIds.map(async id => ({ id, visible: await visible(actor.page.getByTestId('benefit-plan-row-' + id)) })))
  const fieldValue = await payTalentNativeField(actor.page, 'benefit-plan-as-of').inputValue()
  payTalentNativeDone(record, 'native-plan-as-of', response.status === 200 && dataOf(response).as_of === date && fieldValue === date && hash(actualIds) === hash(expected) && visibility.every(row => row.visible === expected.includes(row.id)),
    { date, fieldValue, code: fixture.code, expected, actualIds, visibility, sourceHash: dataOf(response).source_hash })
}, 4)

for (const branch of [5, 6]) register(['BUG-0215'], async (context, record) => {
  const fixture = await payTalentAsOfTraining(context)
  const actor = await payTalentTrainingActor(context)
  const date = shiftDate(fixture.date, 4)
  const native = { synthetic: true, programId: fixture.first.program.id, sessionId: fixture.second.id }
  await payTalentNativeTraining(context, actor, native, date)
  const path = branch === 5 ? '/v1/training/sessions?program_id=' + fixture.first.program.id : '/v1/training/enrollments?session_id=' + fixture.second.id
  const response = await actor.api('GET', path + '&as_of=' + date)
  const rows = listOf(response)
  const expected = [branch === 5 ? fixture.second.id : fixture.secondEnrollment.id]
  const ids = rows.map(row => idOf(row, branch === 5 ? ['session_id'] : ['enrollment_id']))
  const rowTestId = branch === 5 ? 'training-session-row-' : 'training-enrollment-row-'
  const exactVisible = await visible(actor.page.getByTestId(rowTestId + payTalentAt(expected, 0)))
  const excluded = await actor.page.getByTestId(rowTestId + (branch === 5 ? fixture.first.session.id : fixture.first.enrollment?.id)).count() === 0
  const picker = await payTalentNativeField(actor.page, 'training-view-as-of').inputValue()
  const sourceHash = dataOf(response).source_hash
  const pass = response.status === 200 && dataOf(response).as_of === date && payTalentInteger(dataOf(response).page) === 1 && payTalentInteger(dataOf(response).total) === 1 && /^[a-f0-9]{64}$/i.test(String(sourceHash)) && hash(ids) === hash(expected) && exactVisible && excluded && picker === date && await visible(actor.page.getByTestId('training-session-drawer'))
  payTalentNativeDone(record, branch === 5 ? 'native-session-as-of' : 'native-enrollment-as-of', pass,
    { branch, date, picker, programId: native.programId, selectedSessionId: native.sessionId, expected, ids, exactVisible, excluded, page: dataOf(response).page, total: dataOf(response).total, sourceHash, nativePath: actor.page.url() })
}, branch)

/* R34 PAYROLL TALENT END */

/* R34 TIME START */
type R34TimeTeam = {
  subject: SyntheticEmployee; managerEmployee: SyntheticEmployee; manager: NativeSession
  operator: NativeSession; assignmentId: number; managerAssignmentId: number
  orgId: number; positionId: number; date: string; managerActorLabel: string; boss?: NativeSession
}
type R34LeavePolicy = { id: number; code: string; name: string; policyId: number; unit: 'DAY' | 'HOUR' }
type R34Leave = { caseId: number; projectionId: number; minutes: number; response: ApiResponse; payload: Evidence }
type R34Travel = { travelId: number; caseId: number; response: ApiResponse; payload: Evidence }
type R34TimeProof = { team: R34TimeTeam; date: string; policy?: R34LeavePolicy; leave?: R34Leave; travel?: R34Travel; [key: string]: unknown }

// These requirements are independent of what an executor happens to emit.
registerAcceptance(['BUG-0171/1'], { required_names: ['leave-positive', 'leave-forbidden', 'revoke-net-by-date', 'independent-case-preserved', 'ledger-exact', 'attendance-effective-zero', 'payroll-leave-input-zero', 'time-native-evidence', 'original-browser-criterion'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'Management leave balances, ledger and mounted calendar; real Payroll inputs are separately asserted.' })
registerAcceptance(['BUG-0172/1'], { required_names: ['active-subject-positive', 'inactive-preview-submit', 'inactive-zero-owner', 'inactive-zero-audit', 'time-native-evidence', 'original-browser-criterion'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'Management leave preview and registration for archived/officially terminated subjects.' })
registerAcceptance(['BUG-0186/1'], { required_names: ['eligibility-task-positive', 'missing-assignee-reassigned', 'disabled-principal-refused', 'revoked-authority-refused', 'grantless-task-refused', 'leave-assignee-refused', 'eligibility-zero-decisions', 'eligibility-valid-decision', 'time-native-evidence', 'original-browser-criterion'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'Actual Workflow task, independent identity and company business-date eligibility; 401 is never eligibility evidence.' })
registerAcceptance(['BUG-0198/1'], { required_names: ['policy-missing-refused', 'policy-zero-owner', 'policy-positive', 'policy-confirm-recheck', 'policy-snapshot-exact', 'policy-snapshot-immutable', 'time-native-evidence', 'original-browser-criterion'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'Real Overtime policy dates and confirmation source; no default rate or frozen Time clock.' })
registerAcceptance(['BUG-0200/1'], { required_names: ['conflict-create-change', 'conflict-zero-owner', 'conflict-zero-audit', 'late-apply-original-preserved', 'late-apply-retry-once', 'closed-period-zero', 'time-native-evidence', 'original-browser-criterion'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'Original leave/approved overtime/attendance conflict branches. The separate external-RR /2 recipe remains NOT RUN.' })
registerAcceptance(['BUG-0201/1'], { required_names: ['future-task-scope', 'future-travel-queue', 'future-overtime-task', 'future-delegation-positive', 'future-outsider-refused', 'future-negative-zero', 'future-team-scope-preserved', 'time-native-evidence', 'original-browser-criterion'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'Future subject and real current task/delegation are distinct from today managed team scope; Travel my_approvals and Overtime team keep their contracts. /2 external-RR is NOT RUN.' })
registerAcceptance(['BUG-0202/1'], { required_names: ['override-real-task', 'override-short-missing-refused', 'override-negative-zero', 'override-self-refused', 'override-long-two-facades', 'override-reason-exact', 'override-reason-idempotency', 'ordinary-task-positive', 'time-native-evidence', 'original-browser-criterion'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'Actual task plus lawful HR_ADMIN override reason and ordinary assignee; wildcard authority is not inferred. /2 reverse-month contention is NOT RUN.' })
registerAcceptance(['BUG-0203/1'], { required_names: ['withdraw-root-child', 'withdraw-tasks-queue', 'withdraw-owner-links', 'withdraw-replay-zero', 'withdraw-child-only-positive', 'withdraw-outsider-refused', 'time-native-evidence', 'original-browser-criterion'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'Official root/child withdrawal and native current approval queue; preserve original history.' })
registerAcceptance(['BUG-0204/1'], { required_names: ['cancel-root-positive', 'cancel-child-terminal', 'cancel-late-not-applied', 'cancel-history-preserved', 'cancel-negative-zero', 'cancel-closed-child-refused', 'time-native-evidence', 'original-browser-criterion'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'Approved root cancellation closes pending child once; late decision/retry and closed proposed month are separately checked.' })
registerAcceptance(['BUG-0205/1'], { required_names: ['ot-travel-both-orders', 'ot-confirm-conflict-zero', 'ot-apply-conflict-zero', 'ot-next-day-terminal-positive', 'ot-unapproved-positive', 'ot-travel-links-stable', 'time-native-evidence', 'original-browser-criterion'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'Overtime requests, approved outcomes, confirmation records and settlements are separate facts; real two insertion orders.' })
registerAcceptance(['BUG-0206/1'], { required_names: ['leave-travel-both-orders', 'leave-stale-preview-refused', 'leave-submit-zero-reserve', 'leave-effect-reservation-preserved', 'leave-pending-cancel-once', 'leave-closed-period-zero', 'time-native-evidence', 'original-browser-criterion'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'Real inclusive trip/leave conflicts, stale preview, pending release and late effect; no fake reserve/reverse.' })
registerAcceptance(['BUG-0207/1'], { required_names: ['revoke-false-refused', 'revoke-false-owner-unchanged', 'revoke-default-positive', 'revoke-pending-false-positive', 'revoke-replay-zero', 'revoke-frozen-zero', 'time-native-evidence', 'original-browser-criterion'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'Explicit false differs from default omitted revoke and pending release; true minute response and frozen guard are independent.' })
registerAcceptance(['BUG-0208/1'], { required_names: ['revoke-business-audit-once', 'revoke-effect-separate', 'revoke-ledger-once', 'revoke-same-new-key-replay-zero', 'revoke-unauthorized-zero', 'time-native-evidence', 'original-browser-criterion'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'One business revoked audit per leave_request/case; Workflow reversal events retain their own history.' })
registerAcceptance(['BUG-0215/1'], { required_names: ['secondment-positive', 'secondment-asof-boundaries', 'secondment-subject-scope', 'secondment-read-zero-owner', 'secondment-read-zero-audit'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream'], required_native: false, required_mcp: false, applicability_basis: 'GET lifecycle/secondments has no corresponding native list/date UI; original API-only [valid_from,valid_to) acceptance. Browser NOT RUN with explicit non-applicability, never a fabricated page filter.' })
registerAcceptance(['BUG-0215/2'], { required_names: ['leave-ledger-asof-boundaries', 'leave-ledger-filter-pagination', 'leave-ledger-scope-negative', 'leave-ledger-read-zero-owner', 'leave-ledger-read-zero-audit', 'time-native-evidence', 'original-browser-criterion'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'Existing management scope=all ledger, inclusive business date, scope/filter intersection and real pagination.' })
registerAcceptance(['BUG-0215/3'], { required_names: ['leave-subject-asof-boundaries', 'leave-subject-required', 'leave-subject-malformed-scope', 'leave-subject-unpaged', 'leave-subject-read-zero-owner', 'leave-subject-read-zero-audit', 'time-native-evidence', 'original-browser-criterion'], required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'No-scope explicit management subject A differs from actor employment B; unpaged view and scope=all UI compare the same A/date facts without a SELF portal.' })

function timeJson(value: unknown): Evidence {
  if (typeof value === 'string') { const parsed: unknown = JSON.parse(value); return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Evidence : {} }
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Evidence : {}
}
function timeProof(context: ProbeContext, record: RecipeRecord): R34TimeProof {
  const proof = context.cache.get('time-proof:' + record.value.recipe_id)
  if (!proof) throw new harness.Prerequisite('REAL_TIME_RECIPE_FIXTURE_REQUIRED')
  return proof as R34TimeProof
}
function timeRemember(context: ProbeContext, record: RecipeRecord, proof: R34TimeProof): void {
  context.cache.set('time-proof:' + record.value.recipe_id, proof)
  context.fixtures[record.value.recipe_id.replace('/', '_')] = { synthetic: true, employmentId: proof.team.subject.employmentId, actorUserId: proof.team.operator.identity, managerUserId: proof.team.manager.identity, managerActorLabel: proof.team.managerActorLabel, managerEmploymentId: proof.team.managerEmployee.employmentId, assignmentId: proof.team.assignmentId, managerAssignmentId: proof.team.managerAssignmentId, businessDate: proof.date, companyTimezone: context.options.companyTimezone, caseId: proof.leave?.caseId ?? proof.travel?.caseId ?? null, projectionId: proof.leave?.projectionId ?? null, travelId: proof.travel?.travelId ?? null, policyId: proof.policy?.policyId ?? null, fixtureKeys: Object.keys(proof), paths: ['/leave', '/travel', '/overtime', '/workflow'] }
}
async function timeEmployee(context: ProbeContext, label: string, date: string): Promise<SyntheticEmployee> {
  const today = await context.today()
  if (context.fixtures[label] || date >= today) return context.employee(label)
  return context.memo('employee:' + label, async () => {
    const person = await context.create('/v1/persons', { legal_name: '合成时间验证 ' + context.tag + '_' + label })
    const employment = await context.create('/v1/employments', { person_id: person.id, employee_no: context.tag + '_' + label, employment_type: 'FULL_TIME', status: 'ACTIVE', valid_from: date, hire_date: date, seniority_start_date: date }, ['employment_id'])
    const employee: SyntheticEmployee = { synthetic: true, personId: person.id, employmentId: employment.id, employeeNo: String(employment.payload.employee_no), date, creation: [person.response.provenance ?? {}, employment.response.provenance ?? {}] }
    context.fixtures[label] = employee
    return employee
  })
}
async function timeSeedManager(context: ProbeContext, label: string, date: string, orgId: number, positionId: number, actorLabel: 'manager' | 'employee'): Promise<{ manager: NativeSession; employee: SyntheticEmployee; primary: Evidence; actorLabel: string }> {
  const utcDay = new Date().toISOString().slice(0, 10); const businessDate = await context.today()
  const dates = [utcDay, businessDate, date].sort(); const earliest = dates[0]!; const latest = dates[dates.length - 1]!
  let manager = await context.session(actorLabel); await manager.verify()
  const expectedUserId = actorLabel === 'manager' ? 4 : 5
  if (manager.identity !== expectedUserId) return timePrerequisite('VERIFIED_EXISTING_SYNTHETIC_MANAGER_IDENTITY_REQUIRED')
  const links = await context.db.rows('SELECT DISTINCT e.id, e.person_id, e.employee_no, e.status, e.valid_from, e.valid_to, l.valid_from AS link_from, l.valid_to AS link_to FROM employment_user_links l JOIN employments e ON e.id = l.employment_id WHERE l.user_id = ? AND l.link_purpose = ? AND l.valid_from <= ? AND (l.valid_to IS NULL OR l.valid_to > ?) AND e.employee_no LIKE ? AND e.valid_from <= ? AND (e.valid_to IS NULL OR e.valid_to > ?)', [manager.identity, 'IDENTITY', earliest, latest, 'DEMO_%', earliest, latest])
  const linked = links[0]
  if (links.length !== 1 || !linked || linked.status !== 'ACTIVE' || !Number.isSafeInteger(Number(linked.id))) return timePrerequisite('VERIFIED_EXISTING_MANAGER_IDENTITY_WINDOW_REQUIRED')
  const employee: SyntheticEmployee = { synthetic: true, employmentId: Number(linked.id), personId: Number(linked.person_id), employeeNo: String(linked.employee_no), date: String(linked.valid_from) }
  const primaries = await context.db.rows('SELECT id, org_unit_id, position_id, manager_assignment_id, valid_from, valid_to FROM assignments WHERE employment_id = ? AND assignment_type = ? AND is_primary = ? AND valid_from <= ? AND (valid_to IS NULL OR valid_to > ?) ORDER BY id', [employee.employmentId, 'PRIMARY', 1, earliest, latest])
  const primary = primaries[0]
  if (primaries.length !== 1 || !primary || !Number.isSafeInteger(Number(primary.id)) || Number(primary.id) !== (actorLabel === 'manager' ? 1 : 2)) return timePrerequisite('VERIFIED_EXISTING_MANAGER_PRIMARY_WINDOW_REQUIRED')
  const authorityKey = 'r34TimeSeedAuthority_' + manager.identity
  if (actorLabel !== 'manager') {
    const activeRecords = context.records.filter(record => record.value.execution_run_id === context.runId && record.value.execution_state === 'NOT RUN')
    const currentRecipe = activeRecords[0]?.value.recipe_id
    if (activeRecords.length !== 1 || !currentRecipe) return timePrerequisite('CURRENT_TIME_RECIPE_REQUIRED')
    let authority = context.fixtures[authorityKey]
    const currentRoles = await context.db.rows('SELECT role_code, valid_from, valid_to FROM user_roles WHERE user_id = ? AND state = ? AND revoked_at IS NULL AND valid_from <= ? AND (valid_to IS NULL OR valid_to > ?) ORDER BY role_code', [manager.identity, 'ACTIVE', utcDay, utcDay])
    const originalRoles = [...new Set(currentRoles.map(row => String(row.role_code)))].sort()
    if (!authority || authority.restoreStatus === 'RESTORED') {
      const expectedOriginal: string[] = []
      if (hash(originalRoles) !== hash(expectedOriginal)) return timePrerequisite('EXISTING_SYNTHETIC_MANAGER_ORIGINAL_ROLES_REQUIRED')
      authority = { synthetic: true, userId: manager.identity, actorLabel, originalRoles, originalBindings: currentRoles, recipeId: currentRecipe, restoreStatus: 'PENDING', existingIdentity: linked, existingPrimary: primary }
      context.fixtures[authorityKey] = authority
    } else if (authority.recipeId !== currentRecipe) return timePrerequisite('PREVIOUS_TIME_MANAGER_AUTHORITY_RESTORE_REQUIRED')
    const controlFrom = utcDay < businessDate ? utcDay : businessDate
    const control = await context.memo('time-current-manager-control:' + label + ':' + manager.identity, async () => {
      const subject = await timeEmployee(context, label + '_current_control', controlFrom)
      const assignment = await context.create('/v1/employments/' + subject.employmentId + '/assignments', { org_unit_id: orgId, position_id: positionId, manager_assignment_id: Number(primary.id), assignment_type: 'PRIMARY', is_primary: true, valid_from: controlFrom, valid_to: shiftDate(latest, 365) }, ['assignment_id', 'id'])
      return { subject, assignmentId: assignment.id, from: controlFrom }
    })
    const timeFacts = await timeOwned(context, control.subject.employmentId)
    if (Object.values(timeFacts).some(value => Array.isArray(value) && value.length !== 0)) return timePrerequisite('REAL_CURRENT_MANAGED_CONTROL_WITHOUT_TIME_FACTS_REQUIRED')
    authority.control = control; authority.authorizationDate = utcDay
    if (!originalRoles.includes('LINE_MANAGER')) {
      const restoredRoles = Array.isArray(authority.originalRoles) ? authority.originalRoles.filter((role): role is string => typeof role === 'string') : []
      const assigned = await r34ReplaceActorRoles(context, manager.identity, [...restoredRoles, 'LINE_MANAGER'], 'time-seed-manager-' + label)
      authority.assigned = assigned.provenance; authority.binding = context.fixtures['r34_role_binding_time-seed-manager-' + label]
    }
    context.cache.delete('session:' + actorLabel); delete context.sessions[actorLabel]
    manager = await context.session(actorLabel); await manager.verify()
  }
  const me = await manager.api('GET', '/v1/me')
  const grants = Array.isArray(manager.permissions.grants) ? manager.permissions.grants.map(timeJson) : []
  if (me.status !== 200 || manager.identity !== expectedUserId || Number(dataOf(me).employment_id) !== employee.employmentId || !grants.some(grant => grant.capability === 'workflow.case.decide' && grant.anchor_type === 'MANAGED')) return timePrerequisite('VERIFIED_CURRENT_MANAGER_IDENTITY_AND_AUTHORITY_REQUIRED')
  context.fixtures[label + '_manager'] = employee
  context.setupProvenance.push({ fixture: 'time-existing-seed-manager', actorLabel, actorUserId: manager.identity, employmentId: employee.employmentId, managerAssignmentId: Number(primary.id), utcDay, businessDate, caseBusinessDate: date, links, primary, currentIdentity: me.provenance, currentPermissions: manager.authProvenance })
  return { manager, employee, primary, actorLabel }
}
async function timeRestoreSeedAuthorities(context: ProbeContext, recipeId?: string, record?: RecipeRecord): Promise<void> {
  for (const [key, authority] of Object.entries(context.fixtures)) {
    if (!/^r34TimeSeedAuthority_\d+$/.test(key)) continue
    const userId = Number(authority.userId)
    if (!authority?.synthetic || authority.restoreStatus === 'RESTORED' || (recipeId && authority.recipeId !== recipeId)) continue
    const roles = Array.isArray(authority.originalRoles) ? authority.originalRoles.filter((role): role is string => typeof role === 'string') : undefined
    if (!roles || !Number.isSafeInteger(userId) || userId <= 0 || !Array.isArray(authority.originalBindings) || typeof authority.actorLabel !== 'string') { authority.restoreStatus = 'FAILED'; record?.block('ORIGINAL_TIME_MANAGER_AUTHORITY_REQUIRED'); continue }
    try {
      const restored = await r34ReplaceActorRoles(context, userId, roles, 'time-seed-manager-restore-' + userId)
      const utcDay = new Date().toISOString().slice(0, 10)
      const restoredBindings = await context.db.rows('SELECT role_code, valid_from, valid_to FROM user_roles WHERE user_id = ? AND state = ? AND revoked_at IS NULL AND valid_from <= ? AND (valid_to IS NULL OR valid_to > ?) ORDER BY role_code', [userId, 'ACTIVE', utcDay, utcDay])
      const exact = restored.status === 200 && hash(restoredBindings) === hash(authority.originalBindings)
      authority.restoreStatus = exact ? 'RESTORED' : 'FAILED'; authority.restored = restored.provenance; authority.restoredBindings = restoredBindings
      context.cache.delete('session:' + authority.actorLabel); delete context.sessions[authority.actorLabel]
      record?.value.associated_regressions.push({ scope: 'SYNTHETIC_TIME_MANAGER_AUTHORITY_RESTORE', result: exact ? 'PASS' : 'FAIL', userId, actorLabel: authority.actorLabel, originalRoles: roles, originalBindings: authority.originalBindings, restoredBindings, exact, status: restored.status, provenance: restored.provenance })
      if (!exact) record?.block('TIME_MANAGER_AUTHORITY_RESTORE_REQUIRED')
    } catch { authority.restoreStatus = 'FAILED'; record?.block('TIME_MANAGER_AUTHORITY_RESTORE_REQUIRED') }
  }
}
async function timeTeam(context: ProbeContext, label: string, date?: string, chain = false, linkOperator = true): Promise<R34TimeTeam> {
  return context.memo('time-team:' + label, async () => {
    const today = await context.today(); const from = date ?? today; const employmentFrom = from < today ? from : today
    const utcDay = new Date().toISOString().slice(0, 10); const hostFrom = [employmentFrom, utcDay].sort()[0]!
    const until = shiftDate(from > today ? from : today, 365)
    const subject = await timeEmployee(context, label + '_subject', employmentFrom)
    const reusable = context.cache.get('time-team-employee:' + subject.employmentId) as R34TimeTeam | undefined
    if (reusable && !chain) {
      const assignments = await context.db.rows('SELECT id, manager_assignment_id FROM assignments WHERE id = ? AND employment_id = ? AND valid_from <= ? AND (valid_to IS NULL OR valid_to > ?)', [reusable.assignmentId, subject.employmentId, from, from])
      if (assignments.length !== 1 || Number(assignments[0]?.manager_assignment_id) !== reusable.managerAssignmentId) throw new harness.Prerequisite('REUSABLE_REAL_MANAGER_ASSIGNMENT_REQUIRED')
      return { ...reusable, date: from }
    }
    const org = await context.organization(label, { valid_from: shiftDate(hostFrom, -1), valid_to: until })
    const position = await context.create('/v1/positions', { org_unit_id: org.id, code: (context.tag + '_' + label).slice(0, 64), title: '合成时间岗位 ' + label, valid_from: shiftDate(hostFrom, -1), valid_to: until })
    let seed: Awaited<ReturnType<typeof timeSeedManager>>
    if (label === 'B0201') {
      const employee = await timeEmployee(context, label + '_manager', employmentFrom)
      const assignment = await context.create('/v1/employments/' + employee.employmentId + '/assignments', { org_unit_id: org.id, position_id: position.id, assignment_type: 'PRIMARY', is_primary: true, valid_from: employmentFrom, valid_to: until }, ['assignment_id', 'id'])
      const actorLabel = label + '_manager_actor'; const original = await provisionActor(context, actorLabel, [], employee.employmentId)
      const scopeFrom = utcDay < today ? utcDay : today
      const links = await context.db.rows('SELECT id, user_id, employment_id, valid_from, valid_to FROM employment_user_links WHERE user_id = ? AND employment_id = ? AND link_purpose = ? AND valid_from <= ? AND (valid_to IS NULL OR valid_to > ?)', [original.identity, employee.employmentId, 'IDENTITY', scopeFrom, today > from ? today : from])
      const primaries = await context.db.rows('SELECT id, employment_id, valid_from, valid_to FROM assignments WHERE id = ? AND employment_id = ? AND valid_from <= ? AND (valid_to IS NULL OR valid_to > ?)', [assignment.id, employee.employmentId, scopeFrom, today > from ? today : from])
      context.fixtures.B0201_current_manager_window = { synthetic: true, actorLabel, actorUserId: original.identity, employmentId: employee.employmentId, assignmentId: assignment.id, utcDay, businessDate: today, caseBusinessDate: from, links, primaries, untouchedExistingUserIds: [2, 4, 5] }
      if (links.length !== 1 || primaries.length !== 1) return timePrerequisite('REAL_CURRENT_SYNTHETIC_MANAGER_IDENTITY_WINDOW_REQUIRED')
      const control = await timeEmployee(context, label + '_current_control', scopeFrom)
      const controlAssignment = await context.create('/v1/employments/' + control.employmentId + '/assignments', { org_unit_id: org.id, position_id: position.id, manager_assignment_id: assignment.id, assignment_type: 'PRIMARY', is_primary: true, valid_from: scopeFrom, valid_to: until }, ['assignment_id', 'id'])
      const originalBindings = await context.db.rows('SELECT role_code, valid_from, valid_to FROM user_roles WHERE user_id = ? AND state = ? AND revoked_at IS NULL AND valid_from <= ? AND (valid_to IS NULL OR valid_to > ?) ORDER BY role_code', [original.identity, 'ACTIVE', utcDay, utcDay])
      if (originalBindings.length !== 0) return timePrerequisite('REAL_NEW_MANAGER_EMPTY_AUTHORITY_BASELINE_REQUIRED')
      context.fixtures['r34TimeSeedAuthority_' + original.identity] = { synthetic: true, userId: original.identity, actorLabel, originalRoles: [], originalBindings, recipeId: 'BUG-0201/1', restoreStatus: 'PENDING', controlEmploymentId: control.employmentId, controlAssignmentId: controlAssignment.id }
      await r34ReplaceActorRoles(context, original.identity, ['LINE_MANAGER'], 'time-independent-future-manager')
      context.cache.delete('session:' + actorLabel); delete context.sessions[actorLabel]
      const manager = await context.session(actorLabel); await manager.verify()
      seed = { manager, employee, primary: { id: assignment.id, manager_assignment_id: null }, actorLabel }
      context.fixtures[label + '_manager'] = employee
    } else seed = await timeSeedManager(context, label, from, org.id, position.id, chain ? 'employee' : 'manager')
    const managerEmployee = seed.employee; const manager = seed.manager; const managerAssignmentId = Number(seed.primary.id)
    let boss: NativeSession | undefined
    if (chain) {
      const parent = await timeSeedManager(context, label + '_boss', from, org.id, position.id, 'manager')
      if (Number(seed.primary.manager_assignment_id) !== Number(parent.primary.id)) return timePrerequisite('REAL_EXISTING_MANAGER_CHAIN_REQUIRED')
      boss = parent.manager
    }
    const operator = await provisionActor(context, label + '_operator', ['HR_ADMIN'], linkOperator ? managerEmployee.employmentId : undefined)
    const existing = await context.db.rows('SELECT id, manager_assignment_id FROM assignments WHERE employment_id = ? AND assignment_type = ? AND valid_from <= ? AND (valid_to IS NULL OR valid_to > ?) ORDER BY id', [subject.employmentId, 'PRIMARY', from, from])
    let assignmentId: number
    if (existing.length) {
      // An external Payroll fixture may provide its subject, but a guessed
      // manager link cannot become proof of a real MANAGER_OF_SUBJECT task.
      if (existing.length !== 1 || Number(existing[0]?.manager_assignment_id) !== managerAssignmentId) throw new harness.Prerequisite('REAL_SUBJECT_MANAGER_ASSIGNMENT_REQUIRED')
      assignmentId = Number(existing[0]?.id)
    } else {
      assignmentId = (await context.create('/v1/employments/' + subject.employmentId + '/assignments', { org_unit_id: org.id, position_id: position.id, manager_assignment_id: managerAssignmentId, assignment_type: 'PRIMARY', is_primary: true, valid_from: from, valid_to: until }, ['assignment_id', 'id'])).id
    }
    const team = { subject, managerEmployee, manager, operator, assignmentId, managerAssignmentId, managerActorLabel: seed.actorLabel, orgId: org.id, positionId: position.id, date: from, boss }
    context.cache.set('time-team-employee:' + subject.employmentId, team)
    return team
  })
}
async function timeLeavePolicy(context: ProbeContext, label: string, unit: 'DAY' | 'HOUR' = 'DAY'): Promise<R34LeavePolicy> {
  return context.memo('time-leave-policy:' + label + ':' + unit, async () => {
    const today = await context.today(); const code = ('R34_' + context.tag.slice(-8) + '_' + label + '_' + unit).toUpperCase().slice(0, 32)
    const name = '合成假期 ' + label + ' ' + unit
    const type = await context.create('/v1/time/leave/types', { code, name, unit, is_statutory: false, is_annual: false, requires_attachment: false, allow_negative: true })
    const policy = await context.create('/v1/time/leave/policies', { leave_type_id: type.id, effective_from: shiftDate(today, -365), effective_to: shiftDate(today, 365), applies_to: { scope: 'COMPANY' }, accrual: { mode: 'NONE' }, payroll_treatment: 'UNPAID', min_notice_days: 0, legal_basis: 'R34合成休假规则' })
    return { id: type.id, code, name, policyId: policy.id, unit }
  })
}
async function timeOwned(context: ProbeContext, employmentId: number): Promise<Evidence> {
  const cases = await context.db.rows('SELECT id, type, status, subject_type, subject_id, requester_user_id FROM cases WHERE subject_type = ? AND subject_id = ? ORDER BY id', ['employment', employmentId])
  const ids = cases.map(row => Number(row.id)); const marks = ids.map(() => '?').join(',')
  const queries: Record<string, [string, (number | string | null)[]]> = {
    leaves: ['SELECT * FROM leave_request_projections WHERE employment_id = ? ORDER BY id', [employmentId]],
    ledger: ['SELECT * FROM leave_ledger_entries WHERE employment_id = ? ORDER BY id', [employmentId]],
    trips: ['SELECT * FROM business_trip_records WHERE employment_id = ? ORDER BY id', [employmentId]],
    changes: ['SELECT * FROM travel_request_changes WHERE employment_id = ? ORDER BY id', [employmentId]],
    links: ['SELECT * FROM travel_attendance_links WHERE employment_id = ? ORDER BY id', [employmentId]],
    overtime: ['SELECT * FROM overtime_requests WHERE employment_id = ? ORDER BY id', [employmentId]],
    confirmed: ['SELECT * FROM overtime_records WHERE employment_id = ? ORDER BY id', [employmentId]],
    attendance: ['SELECT * FROM attendance_days WHERE employment_id = ? ORDER BY id', [employmentId]],
  }
  const values: Evidence = { cases }
  for (const [key, [sql, params]] of Object.entries(queries)) values[key] = await context.db.rows(sql, params)
  if (ids.length) {
    values.tasks = await context.db.rows('SELECT * FROM workflow_tasks WHERE case_id IN (' + marks + ') ORDER BY id', ids)
    values.decisions = await context.db.rows('SELECT * FROM decisions WHERE case_id IN (' + marks + ') ORDER BY id', ids)
    values.effects = await context.db.rows('SELECT * FROM effects WHERE case_id IN (' + marks + ') ORDER BY id', ids)
  } else { values.tasks = []; values.decisions = []; values.effects = [] }
  return values
}
async function timeTask(context: ProbeContext, caseId: number, actor: NativeSession): Promise<Evidence> {
  const queue = await actor.api('GET', '/v1/tasks/my?page_size=100')
  const cases = await actor.api('GET', '/v1/cases/' + caseId)
  const tasks = await context.db.rows('SELECT id, case_id, assignee_user_id, status FROM workflow_tasks WHERE case_id = ? AND status = ? ORDER BY id', [caseId, 'PENDING'])
  const item = listOf(queue).find(row => Number(row.case_id) === caseId)
  const decisionContext = timeJson(dataOf(cases).decision_context)
  const direct = tasks.some(row => Number(row.assignee_user_id) === actor.identity && Number(row.id) === Number(item?.task_id))
  if (queue.status !== 200 || cases.status !== 200 || !item || decisionContext.can_decide !== true) throw new harness.Prerequisite('REAL_PENDING_TASK_AND_DECISION_CONTEXT_REQUIRED')
  return { caseId, actorUserId: actor.identity, taskId: Number(item.task_id), direct, tasks, queue: queue.provenance, context: cases.provenance, decisionContext }
}
async function timeDecide(context: ProbeContext, caseId: number, actor: NativeSession, action = 'APPROVE'): Promise<ApiResponse> {
  await timeTask(context, caseId, actor)
  const response = await actor.api('POST', '/v1/cases/' + caseId + '/decisions', { action, comment: '合成真实任务审批' }, idempotency('time-real-task-' + action))
  if (response.status !== 200) throw new harness.Prerequisite('REAL_TASK_DECISION_REQUIRED')
  return response
}
async function timeLeave(context: ProbeContext, team: R34TimeTeam, policy: R34LeavePolicy, from: string, to = from, approve = true, subject = team.subject, approver = team.manager): Promise<R34Leave> {
  const payload = { employment_id: subject.employmentId, leaveTypeCode: policy.code, startDate: from, endDate: to, halfDay: false, reason: '合成真实请假申请' }
  const response = await team.operator.api('POST', '/v1/time/leave/requests/on-behalf', payload, idempotency('time-leave'))
  if (response.status !== 201) throw new harness.Prerequisite('REAL_LEAVE_REQUEST_REQUIRED')
  const data = dataOf(response); const caseId = idOf(data, ['caseId', 'case_id'])
  if (approve) await timeDecide(context, caseId, approver)
  const minutes = Number(data.requestedMinutes ?? data.requested_minutes)
  if (!Number.isSafeInteger(minutes) || minutes <= 0) throw new harness.Prerequisite('REAL_WORKING_LEAVE_DAY_REQUIRED')
  return { caseId, projectionId: idOf(data, ['projectionId', 'projection_id']), minutes, response, payload }
}
async function timeTravel(context: ProbeContext, team: R34TimeTeam, date: string, to = date, approve = false, operator = team.operator): Promise<R34Travel> {
  const payload = { employment_id: team.subject.employmentId, from_date: date, to_date: to, destination: '合成目的地', purpose: 'R34合成业务差旅' }
  const response = await operator.api('POST', '/v1/travel/requests', payload, idempotency('time-travel'))
  if (response.status !== 201) throw new harness.Prerequisite('REAL_TRAVEL_REQUEST_REQUIRED')
  const data = dataOf(response); const travelId = idOf(data, ['travel_id', 'travelId', 'id']); const caseId = idOf(data, ['case_id', 'caseId'])
  if (approve) await timeDecide(context, caseId, team.manager)
  return { travelId, caseId, response, payload }
}
async function timeChange(context: ProbeContext, team: R34TimeTeam, travel: R34Travel, date: string, operator = team.operator): Promise<{ changeId: number; caseId: number; response: ApiResponse; payload: Evidence }> {
  const payload = { from_date: date, to_date: date, destination: '合成改期目的地', purpose: 'R34合成改期业务', reason: 'R34合成真实改期' }
  const response = await operator.api('POST', '/v1/travel/requests/' + travel.travelId + '/change', payload, idempotency('time-change'))
  if (response.status !== 201) throw new harness.Prerequisite('REAL_TRAVEL_CHANGE_REQUIRED')
  const data = dataOf(response); const change = timeJson(data.change)
  context.setupProvenance.push({ owner: 'time.travel.change', travelId: travel.travelId, changeId: change.change_id, caseId: change.case_id, response: response.provenance })
  return { changeId: idOf(change, ['change_id', 'changeId']), caseId: idOf(change, ['case_id', 'caseId']), response, payload }
}
async function timeOvertimePolicy(context: ProbeContext, date: string): Promise<OwnerFixture> {
  return context.memo('time-ot-policy:' + date, async () => {
    const actor = await context.session('hr')
    const policies = await actor.api('GET', '/v1/time/overtime/policies?as_of=' + date + '&page_size=100')
    if (policies.status !== 200) throw new harness.Prerequisite('REAL_OVERTIME_POLICY_READ_REQUIRED')
    const found = listOf(policies).filter(row => row.status === 'PUBLISHED' && String(row.effective_from) <= date && String(row.effective_to) >= date)
    if (found.length === 1) return { id: idOf(found[0]!), data: found[0]!, response: policies, payload: found[0]! }
    if (found.length > 1) throw new harness.Prerequisite('UNIQUE_EFFECTIVE_OVERTIME_POLICY_REQUIRED')
    return context.create('/v1/time/overtime/policies', { effective_from: date, effective_to: date, time_unit_minutes: 1, multiplier: '1.500000', statutory_holiday_multiplier: '3.000000', allow_pay: true, allow_timeoff: true, allocation: 'EMPLOYEE_CHOICE', rounding: 'HALF_UP', legal_basis: 'R34合成加班政策' })
  })
}
async function timeOvertime(context: ProbeContext, team: R34TimeTeam, date: string, approve = true, minutes = 60): Promise<{ requestId: number; caseId: number; response: ApiResponse }> {
  await timeOvertimePolicy(context, date)
  const response = await team.operator.api('POST', '/v1/time/overtime/requests', { employment_id: team.subject.employmentId, business_date: date, declared_minutes: minutes, reason: 'R34合成真实加班' }, idempotency('time-overtime'))
  if (response.status !== 201) throw new harness.Prerequisite('REAL_OVERTIME_REQUEST_REQUIRED')
  const data = dataOf(response); const requestId = idOf(data); const caseId = idOf(data, ['case_id', 'caseId'])
  if (approve) await timeDecide(context, caseId, team.manager)
  return { requestId, caseId, response }
}
async function confirmedTimeOvertime(context: ProbeContext, label: string, businessDate?: string, minutes = 60): Promise<{ employmentId: number; requestId: number; caseId: number; recordId: number; policyVersionId: number; policyHash: string; minutes: number }> {
  return context.memo('time:confirmed-overtime:' + label, async () => {
    const date = businessDate ?? await context.today(); const team = date < await context.today() ? await timeHistoricalTeam(context, label, date) : await timeTeam(context, label, date)
    const request = await timeOvertime(context, team, date, true, minutes)
    const confirmed = await team.operator.api('POST', '/v1/time/overtime/requests/' + request.requestId + '/confirm', { confirmed_minutes: minutes }, idempotency('time-confirm'))
    if (confirmed.status !== 200) throw new harness.Prerequisite('REAL_OVERTIME_CONFIRMATION_REQUIRED')
    const data = dataOf(confirmed); const recordId = idOf(data, ['overtime_record_id']); const policyVersionId = idOf(data, ['policy_version_id'])
    const rows = await context.db.rows('SELECT id, employment_id, business_date, minutes, case_id, payroll_run_id FROM overtime_records WHERE id = ?', [recordId])
    if (rows.length !== 1 || Number(rows[0]?.employment_id) !== team.subject.employmentId || Number(rows[0]?.minutes) !== minutes || Number(rows[0]?.case_id) !== request.caseId) throw new harness.Prerequisite('REAL_CONFIRMED_OVERTIME_OWNER_REQUIRED')
    context.fixtures['confirmed_ot_' + label] = { synthetic: true, employmentId: team.subject.employmentId, requestId: request.requestId, caseId: request.caseId, recordId, policyVersionId, businessDate: date, managerUserId: team.manager.identity, confirmed: confirmed.provenance }
    return { employmentId: team.subject.employmentId, requestId: request.requestId, caseId: request.caseId, recordId, policyVersionId, policyHash: hash(data.policy_snapshot), minutes }
  })
}
async function timeNegative(context: ProbeContext, record: RecipeRecord, name: string, team: R34TimeTeam, action: () => Promise<ApiResponse>, statuses: number | number[], reason?: string, auditAction?: string): Promise<ApiResponse> {
  const before = await timeOwned(context, team.subject.employmentId)
  const response = await action()
  record.http(name, response, statuses, reason)
  same(record, name + '-owner-zero', 'owner_db', hash(before), hash(await timeOwned(context, team.subject.employmentId)))
  if (auditAction) await zeroSuccessAudit(context, record, name + '-audit-zero', response, auditAction)
  return response
}
async function timeRevoke(team: R34TimeTeam, leave: R34Leave, key = idempotency('time-revoke')): Promise<ApiResponse> {
  return team.operator.api('POST', '/v1/time/leave/requests/' + leave.caseId + '/revoke', { reason: 'R34合成真实销假' }, key)
}
async function timeAttendance(context: ProbeContext, team: R34TimeTeam, date: string): Promise<ApiResponse> {
  const timezone = context.options.companyTimezone
  if (!timezone) throw new harness.Prerequisite('VERIFIED_COMPANY_TIMEZONE_REQUIRED')
  const response = await team.operator.api('POST', '/v1/time/attendance/corrections', { employment_id: team.subject.employmentId, date, business_date: date, corrected_punches: [localInstant(date, 9, timezone), localInstant(date, 18, timezone)], reason: 'R34合成真实考勤更正' }, idempotency('time-attendance'))
  if (![200, 201].includes(response.status)) throw new harness.Prerequisite('REAL_ATTENDANCE_CORRECTION_REQUIRED')
  await timeDecide(context, idOf(dataOf(response), ['caseId', 'case_id']), team.manager)
  const rows = await context.db.rows('SELECT worked_minutes FROM attendance_days WHERE employment_id = ? AND business_date = ?', [team.subject.employmentId, date])
  if (!rows.length || Number(rows[0]?.worked_minutes) <= 0) throw new harness.Prerequisite('REAL_POSITIVE_ATTENDANCE_REQUIRED')
  return response
}
async function timeClose(context: ProbeContext, month: string): Promise<OwnerFixture> {
  return context.memo('time-closure:' + month, async () => context.create('/v1/time/attendance/closings', { month }, ['closure_id', 'id']))
}
function timeMonthDate(date: string, months: number): string {
  const value = new Date(date + 'T12:00:00Z'); value.setUTCDate(1); value.setUTCMonth(value.getUTCMonth() + months)
  while ([0, 6].includes(value.getUTCDay())) value.setUTCDate(value.getUTCDate() + 1)
  return value.toISOString().slice(0, 10)
}
async function timeBusinessAudits(context: ProbeContext, employmentId: number): Promise<number> {
  const cases = await context.db.rows('SELECT id FROM cases WHERE subject_type = ? AND subject_id = ? ORDER BY id', ['employment', employmentId])
  const ids = cases.map(row => String(row.id))
  if (ids.length === 0) return 0
  return context.db.count('audit_events', 'aggregate_id IN (' + ids.map(() => '?').join(',') + ') AND action LIKE ?', [...ids, 'time.%'])
}
async function timeAsOfLeaves(context: ProbeContext): Promise<R34TimeProof> {
  const proof = await context.memo('time-asof-leaves', async () => {
    const date = await context.today(); const team = await timeTeam(context, 'B0215', shiftDate(date, -1), true)
    const policy = await timeLeavePolicy(context, 'B0215')
    const revoked = await timeLeave(context, team, policy, date, shiftDate(date, 2))
    const reversal = await timeRevoke(team, revoked)
    if (reversal.status !== 200) throw new harness.Prerequisite('REAL_ASOF_REVOKED_HISTORY_REQUIRED')
    const active = await timeLeave(context, team, policy, date, shiftDate(date, 2), false)
    const future = await timeLeave(context, team, policy, shiftDate(date, 5), shiftDate(date, 8), false)
    if (!team.boss) throw new harness.Prerequisite('REAL_ACTOR_EMPLOYMENT_MANAGER_REQUIRED')
    const actorHistory = await timeLeave(context, team, policy, date, shiftDate(date, 2), true, team.managerEmployee, team.boss)
    return { team, policy, date, leaves: [revoked, active, future], actorHistory, leave: active }
  })
  // Each numbered recipe restores seed5 after native evidence. Reuse the
  // owning leave history, but reauthorize and refresh its actual manager.
  const seed = await timeSeedManager(context, 'B0215', proof.team.date, proof.team.orgId, proof.team.positionId, 'employee')
  proof.team.manager = seed.manager; proof.team.boss = await context.session('manager')
  await proof.team.boss.verify(); await proof.team.operator.verify()
  return proof
}
registerApi(['BUG-0215'], async (context, record) => {
  const date = await context.today(); const team = await timeTeam(context, 'B0215SECOND', date)
  const host = await context.organization('B0215HOST')
  const position = await context.create('/v1/positions', { org_unit_id: host.id, code: context.tag + '_SECOND_HOST', title: '合成借调岗位', valid_from: date, valid_to: shiftDate(date, 90) })
  const windows = [{ from: shiftDate(date, 2), to: shiftDate(date, 5) }, { from: shiftDate(date, 9), to: shiftDate(date, 12) }]
  const ids: number[] = []
  for (const window of windows) ids.push((await context.create('/v1/lifecycle/secondments', { employment_id: team.subject.employmentId, host_org_unit_id: host.id, position_id: position.id, effective_from: window.from, effective_to: window.to, reason: 'R34合成独立借调有效窗' }, ['assignment_id'])).id)
  same(record, 'secondment-positive', 'positive_api', 2, ids.length)
  const before = await context.db.rows('SELECT * FROM assignments WHERE employment_id = ? ORDER BY id', [team.subject.employmentId])
  const secondmentAudits = () => context.db.count('audit_events', 'aggregate_type = ? AND aggregate_id IN (' + ids.map(() => '?').join(',') + ') AND action = ?', ['assignment', ...ids.map(String), 'lifecycle.secondment.started'])
  const auditBefore = await secondmentAudits()
  same(record, 'secondment-owning-audit-baseline', 'owner_db', 2, auditBefore)
  const checks: Evidence[] = []
  for (const asOf of [date, windows[0]!.from, shiftDate(windows[0]!.to, -1), windows[0]!.to, windows[1]!.from, shiftDate(windows[1]!.to, -1), windows[1]!.to]) {
    const expected = windows.flatMap((window, index) => window.from <= asOf && window.to > asOf ? [ids[index]!] : [])
    const response = await team.operator.api('GET', '/v1/lifecycle/secondments?employment_id=' + team.subject.employmentId + '&as_of=' + asOf + '&page_size=1')
    const body = dataOf(response); const actual = listOf(response).map(row => idOf(row, ['assignment_id', 'id']))
    const source = response.body.meta as Evidence | undefined
    checks.push({ asOf, expected, actual, total: Number(body.total ?? source?.total), sourceHash: body.source_hash ?? source?.source_hash ?? null, status: response.status, matches: response.status === 200 && hash(expected) === hash(actual) && Number(body.total ?? source?.total) === expected.length })
  }
  record.check('secondment-asof-boundaries', 'positive_api', 'Complete exact half-open IDs and filtered total', checks, checks.every(row => row.matches === true))
  const denied = await (await provisionActor(context, 'B0215SECONDOUT', [])).api('GET', '/v1/lifecycle/secondments?employment_id=' + team.subject.employmentId + '&as_of=' + date)
  record.http('secondment-subject-scope', denied, 403)
  same(record, 'secondment-read-zero-owner', 'owner_db', hash(before), hash(await context.db.rows('SELECT * FROM assignments WHERE employment_id = ? ORDER BY id', [team.subject.employmentId])))
  same(record, 'secondment-read-zero-audit', 'downstream', auditBefore, await secondmentAudits())
  timeRemember(context, record, { team, date, windows, assignmentIds: ids })
})
registerApi(['BUG-0215'], async (context, record) => {
  const proof = await timeAsOfLeaves(context); const { team, date } = proof
  const before = await timeOwned(context, team.subject.employmentId); const auditBefore = await timeBusinessAudits(context, team.subject.employmentId)
  const boundaries: Evidence[] = []; const pages: Evidence[] = []
  for (const asOf of [shiftDate(date, -1), date, shiftDate(date, 2), shiftDate(date, 3), shiftDate(date, 5), shiftDate(date, 8), shiftDate(date, 9)]) {
    const expected = await context.db.rows('SELECT id FROM leave_request_projections WHERE employment_id = ? AND from_date <= ? AND to_date >= ? ORDER BY recorded_at DESC, id DESC', [team.subject.employmentId, asOf, asOf])
    const response = await team.operator.api('GET', '/v1/time/leave/requests?scope=all&employment_id=' + team.subject.employmentId + '&as_of=' + asOf + '&page_size=100')
    const body = dataOf(response); const actual = listOf(response).map(row => Number(row.id))
    boundaries.push({ asOf, expected: expected.map(row => Number(row.id)), actual, total: body.total, matches: response.status === 200 && hash(expected.map(row => Number(row.id))) === hash(actual) && Number(body.total) === expected.length })
  }
  const matching = await context.db.rows('SELECT id FROM leave_request_projections WHERE employment_id = ? AND from_date <= ? AND to_date >= ? ORDER BY recorded_at DESC, id DESC', [team.subject.employmentId, date, date])
  for (const [page, size] of [[1, 1], [2, 1], [1, 2], [2, 2]]) {
    const response = await team.operator.api('GET', '/v1/time/leave/requests?scope=all&employment_id=' + team.subject.employmentId + '&as_of=' + date + '&from=' + date + '&to=' + shiftDate(date, 2) + '&page=' + page + '&page_size=' + size)
    const body = dataOf(response); const expected = matching.slice((page! - 1) * size!, page! * size!).map(row => Number(row.id)); const actual = listOf(response).map(row => Number(row.id))
    pages.push({ page, size, expected, actual, total: body.total, matches: response.status === 200 && hash(expected) === hash(actual) && Number(body.total) === matching.length && Number(body.page) === page && Number(body.page_size) === size })
  }
  const empty = await team.operator.api('GET', '/v1/time/leave/requests?scope=all&employment_id=' + team.subject.employmentId + '&as_of=' + date + '&from=' + shiftDate(date, 3) + '&to=' + shiftDate(date, 10))
  pages.push({ filterIntersection: true, matches: empty.status === 200 && listOf(empty).length === 0 && Number(dataOf(empty).total) === 0 })
  record.check('leave-ledger-asof-boundaries', 'positive_api', 'Inclusive exact selected IDs/total', boundaries, boundaries.every(row => row.matches === true))
  record.check('leave-ledger-filter-pagination', 'positive_api', 'Independent total after scope/window filters before page', pages, pages.every(row => row.matches === true))
  const denied = await team.manager.api('GET', '/v1/time/leave/requests?employment_id=' + team.managerEmployee.employmentId + '&as_of=' + date)
  record.http('leave-ledger-scope-negative', denied, 404)
  same(record, 'leave-ledger-read-zero-owner', 'owner_db', hash(before), hash(await timeOwned(context, team.subject.employmentId)))
  same(record, 'leave-ledger-read-zero-audit', 'downstream', auditBefore, await timeBusinessAudits(context, team.subject.employmentId))
  timeRemember(context, record, proof)
}, 2)
registerApi(['BUG-0215'], async (context, record) => {
  const proof = await timeAsOfLeaves(context); const { team, date } = proof
  const before = await timeOwned(context, team.subject.employmentId); const auditBefore = await timeBusinessAudits(context, team.subject.employmentId)
  const observed: Evidence[] = []
  for (const asOf of [shiftDate(date, -1), date, shiftDate(date, 2), shiftDate(date, 3), shiftDate(date, 5), shiftDate(date, 8), shiftDate(date, 9)]) {
    const expected = (await context.db.rows('SELECT id FROM leave_request_projections WHERE employment_id = ? AND from_date <= ? AND to_date >= ? ORDER BY id', [team.subject.employmentId, asOf, asOf])).map(row => Number(row.id))
    const response = await team.operator.api('GET', '/v1/time/leave/requests?employment_id=' + team.subject.employmentId + '&as_of=' + asOf)
    const body = dataOf(response); const actual = listOf(response).map(row => Number(row.id)).sort((a, b) => a - b)
    observed.push({ asOf, expected, actual, total: body.total, page: body.page, pageSize: body.page_size, subjectIds: listOf(response).map(row => Number(row.employmentId ?? row.employment_id)), matches: response.status === 200 && hash(expected) === hash(actual) && Number(body.total) === expected.length && Number(body.page) === 1 && Number(body.page_size) === Math.max(1, expected.length) })
  }
  record.check('leave-subject-asof-boundaries', 'positive_api', 'Explicit A inclusive history; actor B absent', observed, observed.every(row => row.matches === true) && team.subject.employmentId !== team.managerEmployee.employmentId)
  record.check('leave-subject-unpaged', 'positive_api', 'Complete page1, total=count, page_size=max(1,count)', observed, observed.every(row => row.matches === true))
  const noSubject: Evidence[] = []
  for (const query of ['', '&scope=self', '&employment_id=']) {
    const response = await team.operator.api('GET', '/v1/time/leave/requests?as_of=' + date + query)
    noSubject.push({ status: response.status, reason: reasonOf(response), passes: response.status === 422 && reasonOf(response) === 'SUBJECT_REQUIRED' })
  }
  const unlinked = await provisionActor(context, 'B0215UNLINKED', ['HR_ADMIN'])
  const omitted = await unlinked.api('GET', '/v1/time/leave/requests?as_of=' + date)
  noSubject.push({ unlinked: true, status: omitted.status, reason: reasonOf(omitted), passes: omitted.status === 422 && reasonOf(omitted) === 'SUBJECT_REQUIRED' })
  record.check('leave-subject-required', 'negative_api', 'Linked/unlinked management missing subject422 SUBJECT_REQUIRED', noSubject, noSubject.every(row => row.passes === true))
  const malformed: Evidence[] = []
  for (const value of ['invalid', '0', '-1', '2&employment_id[]=2']) {
    const response = await team.operator.api('GET', '/v1/time/leave/requests?as_of=' + date + '&employment_id=' + value)
    malformed.push({ status: response.status, passes: response.status === 422 })
  }
  const outside = await team.manager.api('GET', '/v1/time/leave/requests?employment_id=' + team.managerEmployee.employmentId + '&as_of=' + date)
  malformed.push({ outside: true, status: outside.status, passes: outside.status === 404 })
  record.check('leave-subject-malformed-scope', 'negative_api', 'Malformed422 and actual managed outside404', malformed, malformed.every(row => row.passes === true))
  same(record, 'leave-subject-read-zero-owner', 'owner_db', hash(before), hash(await timeOwned(context, team.subject.employmentId)))
  same(record, 'leave-subject-read-zero-audit', 'downstream', auditBefore, await timeBusinessAudits(context, team.subject.employmentId))
  timeRemember(context, record, proof)
}, 3)
registerApi(['BUG-0171'], async (context, record) => {
  const date = await context.today(); const period = await payTalentPeriod(context, '0171'); const team = await timeHistoricalTeam(context, 'B0171', period + '-01')
  const policies = [await timeLeavePolicy(context, 'B0171DAY', 'DAY'), await timeLeavePolicy(context, 'B0171HOUR', 'HOUR')]
  const controlPolicy = await timeLeavePolicy(context, 'B0171CONTROL'); const control = await timeLeave(context, team, controlPolicy, shiftDate(date, 14), shiftDate(date, 16), false)
  const controlBefore = await context.db.rows('SELECT * FROM leave_ledger_entries WHERE case_id = ? ORDER BY id', [control.caseId])
  const net: Evidence[] = []; const leaves: R34Leave[] = []
  for (const policy of policies) {
    for (const from of [date, shiftDate(date, 7)]) {
      const leave = await timeLeave(context, team, policy, from); leaves.push(leave)
      positiveOrStop(record, 'positive-' + policy.unit + '-' + from, leave.response, 201)
      const reversal = await timeRevoke(team, leave); positiveOrStop(record, 'revoke-' + policy.unit + '-' + from, reversal, 200)
      for (const asOf of [date, from]) {
        const balance = await team.operator.api('GET', '/v1/time/leave/balances?employment_id=' + team.subject.employmentId + '&as_of=' + asOf)
        const row = listOf(balance).find(item => Number(item.leaveTypeId ?? item.leave_type_id) === policy.id)
        const used = Number(row?.usedMinutes ?? row?.consumedMinutes); const pending = Number(row?.pendingMinutes ?? row?.reservedMinutes)
        const ledger = await context.db.rows('SELECT account, quantity_minutes, source_type, source_id, case_id FROM leave_ledger_entries WHERE case_id = ? ORDER BY id', [leave.caseId])
        net.push({ unit: policy.unit, from, asOf, used, pending, ledger, status: balance.status, passes: balance.status === 200 && row !== undefined && used === 0 && pending === 0 })
      }
    }
  }
  same(record, 'leave-positive', 'positive_api', 4, leaves.length)
  record.check('revoke-net-by-date', 'positive_api', 'Both DAY/HOUR and today/future net used/pending0', net, net.every(row => row.passes === true))
  same(record, 'independent-case-preserved', 'owner_db', hash(controlBefore), hash(await context.db.rows('SELECT * FROM leave_ledger_entries WHERE case_id = ? ORDER BY id', [control.caseId])))
  const ledgerChecks: Evidence[] = []
  for (const policy of policies) {
    const response = await team.operator.api('GET', '/v1/time/leave/ledger?employment_id=' + team.subject.employmentId + '&leave_type_id=' + policy.id + '&as_of=' + shiftDate(date, 7))
    const data = dataOf(response); const entries = await context.db.rows('SELECT quantity_minutes FROM leave_ledger_entries WHERE employment_id = ? AND leave_type_id = ? AND effective_on <= ? ORDER BY id', [team.subject.employmentId, policy.id, shiftDate(date, 7)])
    const sum = entries.reduce((total, row) => total + Number(row.quantity_minutes), 0)
    ledgerChecks.push({ status: response.status, sum, balance: data.closing_minutes, passes: response.status === 200 && sum === Number(data.closing_minutes) })
  }
  record.check('ledger-exact', 'owner_db', 'API canonical balance equals signed ledger SUM', ledgerChecks, ledgerChecks.every(row => row.passes === true))
  const outsider = await provisionActor(context, 'B0171OUTSIDER', [])
  await timeNegative(context, record, 'leave-forbidden', team, () => outsider.api('POST', '/v1/time/leave/requests/' + leaves[0]!.caseId + '/revoke', { reason: '合成无权销假' }, idempotency('leave-forbidden')), 403, undefined, 'time.leave.request.revoked')
  const historicalDate = await timeWorkDate(context, team, policies[0]!, period + '-01')
  const historicalLeave = await timeLeave(context, team, policies[0]!, historicalDate)
  positiveOrStop(record, 'historical-leave-payroll-positive', historicalLeave.response, 201)
  positiveOrStop(record, 'historical-leave-payroll-revoke', await timeRevoke(team, historicalLeave), 200)
  timeRemember(context, record, { team, date, policy: policies[0], leaves, policies, control, period, historicalDate, historicalLeave })
})
registerApi(['BUG-0172'], async (context, record) => {
  const date = await context.today(); const policy = await timeLeavePolicy(context, 'B0172')
  const active = await timeTeam(context, 'B0172ACTIVE', shiftDate(date, -30)); const leave = await timeLeave(context, active, policy, date)
  positiveOrStop(record, 'active-subject-positive', leave.response, 201)
  const archived = await timeTeam(context, 'B0172ARCHIVE', shiftDate(date, -30))
  const admin = archived.operator; const archive = await admin.api('DELETE', '/v1/employees/' + archived.subject.employmentId, { reason: 'R34合成员工归档' }, idempotency('time-archive'))
  positiveOrStop(record, 'official-archive', archive, 200)
  const terminated = await timeTeam(context, 'B0172ENDED', shiftDate(date, -30))
  const end = await r34ResolvedOffboarding(context, terminated.subject, 'B0172TERMINATED', date)
  positiveOrStop(record, 'official-termination', end.decision, 200)
  const observed: Evidence[] = []; const owners: Evidence[] = []; const audits: Evidence[] = []
  for (const [kind, team] of [['archived', archived], ['terminated', terminated]] as const) {
    const before = await timeOwned(context, team.subject.employmentId)
    const payload = { employment_id: team.subject.employmentId, leaveTypeCode: policy.code, startDate: shiftDate(date, -1), endDate: shiftDate(date, -1), reason: '合成非活动主体同载荷' }
    for (const endpoint of ['/v1/time/leave/preview', '/v1/time/leave/requests/on-behalf']) {
      const response = await team.operator.api('POST', endpoint, payload, idempotency('time-inactive'))
      const expected = kind === 'archived' ? 404 : 422
      observed.push({ kind, endpoint, status: response.status, reason: reasonOf(response), passes: response.status === expected && (kind === 'archived' || reasonOf(response) === 'EMPLOYMENT_NOT_ACTIVE') })
      audits.push({ kind, endpoint, count: (await context.requestAudit(response, 'time.leave.request.on_behalf_submitted')).length })
    }
    owners.push({ kind, unchanged: hash(before) === hash(await timeOwned(context, team.subject.employmentId)) })
  }
  record.check('inactive-preview-submit', 'negative_api', 'Archived404; terminated within historical validity422 EMPLOYMENT_NOT_ACTIVE at both entrypoints', observed, observed.every(row => row.passes === true))
  record.check('inactive-zero-owner', 'owner_db', 'No negative case/reserve/projection/effect', owners, owners.every(row => row.unchanged === true))
  record.check('inactive-zero-audit', 'downstream', 0, audits, audits.every(row => row.count === 0))
  timeRemember(context, record, { team: active, date, policy, leave, archived: archived.subject, terminated: terminated.subject, terminatedCaseId: end.caseId, negative: observed })
})
registerApi(['BUG-0198'], async (context, record) => {
  const today = await context.today()
  const last = await context.db.rows('SELECT MAX(effective_to) AS latest FROM overtime_policy_versions WHERE status = ?', ['PUBLISHED'])
  const latest = last[0]?.latest ? String(last[0].latest).slice(0, 10) : today
  const date = shiftDate(latest > today ? latest : today, 2); const team = await timeTeam(context, 'B0198', date)
  const payload = { employment_id: team.subject.employmentId, business_date: date, declared_minutes: 60, reason: 'R34合成缺政策加班' }
  const before = await timeOwned(context, team.subject.employmentId)
  const missing = await team.operator.api('POST', '/v1/time/overtime/requests', payload, idempotency('time-missing-policy'))
  record.http('policy-missing-refused', missing, 409, 'OVERTIME_POLICY_UNCONFIGURED')
  same(record, 'policy-zero-owner', 'owner_db', hash(before), hash(await timeOwned(context, team.subject.employmentId)))
  await zeroSuccessAudit(context, record, 'policy-missing-zero-audit', missing, 'time.overtime.requested')
  const policy = await timeOvertimePolicy(context, date)
  const request = await timeOvertime(context, team, date)
  positiveOrStop(record, 'policy-positive', request.response, 201)
  const retire = await team.operator.api('POST', '/v1/time/overtime/policies/' + policy.id + '/retire', { reason: 'R34合成确认前停用未来版本' }, idempotency('time-retire-policy'))
  positiveOrStop(record, 'policy-retire-future', retire, 200)
  await timeNegative(context, record, 'policy-confirm-recheck', team, () => team.operator.api('POST', '/v1/time/overtime/requests/' + request.requestId + '/confirm', { confirmed_minutes: 60 }, idempotency('time-confirm-unconfigured')), 409, 'OVERTIME_POLICY_UNCONFIGURED', 'time.overtime.confirmed')
  const applicable = await context.create('/v1/time/overtime/policies', { effective_from: date, effective_to: date, time_unit_minutes: 1, multiplier: '2.000000', statutory_holiday_multiplier: '3.000000', allow_pay: true, allow_timeoff: false, allocation: 'PAY', rounding: 'HALF_UP', legal_basis: 'R34合成确认时精确版本' })
  const confirmation = await team.operator.api('POST', '/v1/time/overtime/requests/' + request.requestId + '/confirm', { confirmed_minutes: 60 }, idempotency('time-confirm-applicable'))
  positiveOrStop(record, 'policy-confirm-positive', confirmation, 200)
  const data = dataOf(confirmation); const snapshot = timeJson(data.policy_snapshot)
  record.check('policy-snapshot-exact', 'owner_db', 'Actual confirmed policy ID, multiplier string, flags and 60 minutes', { policyId: data.policy_version_id, snapshot, confirmedMinutes: data.confirmed_minutes }, Number(data.policy_version_id) === applicable.id && snapshot.multiplier === '2.000000' && snapshot.allow_pay === true && snapshot.allow_timeoff === false && Number(data.confirmed_minutes) === 60)
  const rows = await context.db.rows('SELECT policy_version_id, policy_snapshot_json, overtime_record_id FROM overtime_requests WHERE id = ?', [request.requestId])
  const retry = await team.operator.api('POST', '/v1/time/overtime/requests/' + request.requestId + '/confirm', { confirmed_minutes: 61 }, idempotency('time-confirm-repeat'))
  record.http('policy-repeat-confirm-refused', retry, 409, 'ALREADY_CONFIRMED')
  same(record, 'policy-snapshot-immutable', 'downstream', hash(rows), hash(await context.db.rows('SELECT policy_version_id, policy_snapshot_json, overtime_record_id FROM overtime_requests WHERE id = ?', [request.requestId])))
  timeRemember(context, record, { team, date, overtime: request, policyId: applicable.id, confirmedRecordId: data.overtime_record_id, missing, confirmation })
})
registerApi(['BUG-0207'], async (context, record) => {
  const date = await context.today(); const original = await timeTeam(context, 'B0207', shiftDate(date, -1), false, false); const admin = await context.session('installer')
  const team = { ...original, operator: admin }; const policy = await timeLeavePolicy(context, 'B0207')
  // Use an existing authenticated management account as requester. A missing
  // legacy cancel capability is a fixture blocker, never a new SELF grant.
  const leave = await timeLeave(context, team, policy, date)
  const before = await timeOwned(context, team.subject.employmentId)
  const rejected = await admin.api('POST', '/v1/time/leave/requests/' + leave.caseId + '/cancel', { revoke: false, reason: 'R34显式不销假' }, idempotency('time-revoke-false'))
  if (rejected.status === 403) { record.block('EXISTING_MANAGEMENT_CANCEL_AUTHORITY_REQUIRED'); timeRemember(context, record, { team, date, policy, leave }); return }
  record.http('revoke-false-refused', rejected, 409, 'LEAVE_REVOCATION_REQUIRED')
  same(record, 'revoke-false-owner-unchanged', 'owner_db', hash(before), hash(await timeOwned(context, team.subject.employmentId)))
  const key = idempotency('time-default-revoke'); const payload = { reason: 'R34默认真实销假' }
  const cancelled = await admin.api('POST', '/v1/time/leave/requests/' + leave.caseId + '/cancel', payload, key)
  positiveOrStop(record, 'revoke-default-positive', cancelled, 200)
  const after = await timeOwned(context, team.subject.employmentId)
  const replay = await admin.api('POST', '/v1/time/leave/requests/' + leave.caseId + '/cancel', payload, key)
  positiveOrStop(record, 'revoke-default-replay', replay, 200)
  same(record, 'revoke-replay-zero', 'downstream', hash(after), hash(await timeOwned(context, team.subject.employmentId)))
  const pending = await timeLeave(context, team, policy, shiftDate(date, 7), shiftDate(date, 7), false)
  const release = await admin.api('POST', '/v1/time/leave/requests/' + pending.caseId + '/cancel', { revoke: false, reason: 'R34真实预占释放' }, idempotency('time-pending-false'))
  positiveOrStop(record, 'revoke-pending-false-positive', release, 200)
  const closedDate = timeMonthDate(date, 7); const closedTeam = { ...(await timeTeam(context, 'B0207CLOSED', closedDate, false, false)), operator: admin }
  const closedLeave = await timeLeave(context, closedTeam, policy, closedDate)
  await timeClose(context, closedDate.slice(0, 7))
  await timeNegative(context, record, 'revoke-frozen-zero', closedTeam, () => admin.api('POST', '/v1/time/leave/requests/' + closedLeave.caseId + '/cancel', { reason: 'R34关账销假拒绝' }, idempotency('time-frozen-cancel')), 409, 'PERIOD_CLOSED', 'time.leave.request.cancelled')
  timeRemember(context, record, { team, date, policy, leave, cancelled, release })
})
registerApi(['BUG-0208'], async (context, record) => {
  const date = await context.today(); const team = await timeTeam(context, 'B0208', date); const policy = await timeLeavePolicy(context, 'B0208'); const leave = await timeLeave(context, team, policy, date)
  const key = idempotency('time-business-revoke'); const first = await timeRevoke(team, leave, key)
  positiveOrStop(record, 'business-revoke-positive', first, 200)
  const audits = await context.db.rows('SELECT id, actor_user_id, aggregate_type, aggregate_id, action, request_id FROM audit_events WHERE action = ? AND aggregate_type = ? AND aggregate_id = ? ORDER BY id', ['time.leave.request.revoked', 'leave_request', String(leave.caseId)])
  record.check('revoke-business-audit-once', 'downstream', 'Exactly one real leave_request/case revoked audit from manager', audits, audits.length === 1 && Number(audits[0]?.actor_user_id) === team.operator.identity && audits[0]?.request_id === first.provenance?.request_id)
  const effects = await context.db.rows('SELECT id, effect_type, status, reversal_of_id FROM effects WHERE case_id = ? ORDER BY id', [leave.caseId])
  record.check('revoke-effect-separate', 'owner_db', 'Original apply and separately linked reversal APPLIED', effects, effects.some(row => row.effect_type === 'time.leave.apply' && row.status === 'REVERSED') && effects.filter(row => row.effect_type === 'time.leave.reverse' && row.status === 'APPLIED' && Number(row.reversal_of_id) > 0).length === 1)
  const ledger = await context.db.rows('SELECT account, quantity_minutes, source_type, source_id FROM leave_ledger_entries WHERE case_id = ? ORDER BY id', [leave.caseId])
  record.check('revoke-ledger-once', 'owner_db', 'One consumption reversal and signed consumed net0', ledger, ledger.filter(row => row.account === 'REVERSE').length === 1 && ledger.filter(row => ['CONSUME', 'REVERSE'].includes(String(row.account))).reduce((sum, row) => sum + Number(row.quantity_minutes), 0) === 0)
  const before = await timeOwned(context, team.subject.employmentId)
  const replay = await timeRevoke(team, leave, key); positiveOrStop(record, 'business-revoke-same-key', replay, 200)
  const newKey = await timeRevoke(team, leave); positiveOrStop(record, 'business-revoke-new-key', newKey, 200)
  same(record, 'revoke-same-new-key-replay-zero', 'downstream', hash(before), hash(await timeOwned(context, team.subject.employmentId)))
  const outsider = await provisionActor(context, 'B0208OUTSIDER', [])
  await timeNegative(context, record, 'revoke-unauthorized-zero', team, () => outsider.api('POST', '/v1/time/leave/requests/' + leave.caseId + '/revoke', { reason: 'R34无权销假' }, idempotency('time-unauthorized-revoke')), 403, undefined, 'time.leave.request.revoked')
  timeRemember(context, record, { team, date, policy, leave, first, ledger, audits })
})
function timePrerequisite(code: string): never {
  throw new harness.Prerequisite(code)
}
function timeDetails(response: ApiResponse): Evidence {
  const error = timeJson(response.body.error)
  return { ...timeJson(response.body.details), ...timeJson(error.details), ...dataOf(response) }
}
async function timeWorkDate(context: ProbeContext, selectedTeam?: R34TimeTeam, selectedPolicy?: R34LeavePolicy, selectedStart?: string): Promise<string> {
  const team = selectedTeam ?? await timeTeam(context, 'WORK_DATE')
  const policy = selectedPolicy ?? await timeLeavePolicy(context, 'WORK_DATE')
  const start = selectedStart ?? await context.today()
  for (let offset = 0; offset < 14; offset++) {
    const date = shiftDate(start, offset)
    const response = await team.operator.api('POST', '/v1/time/leave/preview', { employment_id: team.subject.employmentId, leaveTypeCode: policy.code, startDate: date, endDate: date })
    const conflicts = Array.isArray(dataOf(response).conflicts) ? dataOf(response).conflicts as Evidence[] : []
    if (response.status === 200 && Number(dataOf(response).requestedMinutes) > 0 && conflicts.every(row => row.severity !== 'BLOCKING')) return date
  }
  return timePrerequisite('REAL_COMPANY_WORKING_DAY_REQUIRED')
}
async function timeTripOwner(context: ProbeContext, travelId: number): Promise<Evidence> {
  return {
    trip: await context.db.rows('SELECT id, employment_id, case_id, from_date, to_date, destination, purpose, status FROM business_trip_records WHERE id = ?', [travelId]),
    links: await context.db.rows('SELECT id, travel_id, employment_id, from_date, to_date, source_case_id, status, retired_at, retire_reason FROM travel_attendance_links WHERE travel_id = ? ORDER BY id', [travelId]),
    changes: await context.db.rows('SELECT id, case_id, original_json, proposed_json, status, applied_at FROM travel_request_changes WHERE travel_id = ? ORDER BY id', [travelId]),
  }
}
async function timeEffects(context: ProbeContext, caseId: number): Promise<Evidence[]> {
  return context.db.rows('SELECT id, case_id, decision_id, effect_type, status, attempts, failure_reason, payload_json, reversal_of_id FROM effects WHERE case_id = ? ORDER BY id', [caseId])
}
async function timeRetry(context: ProbeContext, effectId: number): Promise<ApiResponse> {
  const actor = await context.session('installer')
  return actor.api('POST', '/v1/effects/' + effectId + '/retry', { reason: 'R34合成修复前置冲突后正式重试效果' }, idempotency('time-effect-retry'))
}
async function timeWithdraw(team: R34TimeTeam, caseId: number, key = idempotency('time-withdraw')): Promise<ApiResponse> {
  return team.operator.api('POST', '/v1/cases/' + caseId + '/withdraw', { comment: 'R34合成撤回原申请及其待批投影' }, key)
}
async function timeCancel(team: R34TimeTeam, travelId: number, key = idempotency('time-travel-cancel')): Promise<ApiResponse> {
  return team.operator.api('POST', '/v1/travel/requests/' + travelId + '/cancel', { reason: 'R34合成正式取消差旅' }, key)
}
async function timeDelegation(context: ProbeContext, manager: NativeSession, proxy: NativeSession, date: string, caseIds: number[]): Promise<OwnerFixture> {
  const utcDate = new Date().toISOString().slice(0, 10); const validFrom = date < utcDate ? date : utcDate
  const response = await manager.api('POST', '/v1/delegations', { proxy_user_id: proxy.identity, valid_from: validFrom, valid_to: shiftDate(date, 30), scope: { actions: ['APPROVE'], case_ids: caseIds } }, idempotency('time-delegation'))
  if (response.status !== 201) return timePrerequisite('REAL_WORKFLOW_DELEGATION_REQUIRED')
  context.setupProvenance.push({ owner: 'workflow.delegation', principalUserId: manager.identity, proxyUserId: proxy.identity, caseIds, validFrom, response: response.provenance })
  return { id: idOf(dataOf(response)), response, data: dataOf(response), payload: { proxyUserId: proxy.identity, principalUserId: manager.identity, date } }
}
async function timeUserCase(context: ProbeContext, team: R34TimeTeam, label: string, userId: number): Promise<{ caseId: number; response: ApiResponse; templateId: number }> {
  const definition = { nodes: [
    { key: 'start', name: '合成开始', type: 'START', sequence: 1 },
    { key: 'review', name: '独立实际用户审批', type: 'APPROVAL', sequence: 2, assignee_rule: { type: 'USER', user_id: userId }, required_count: 1, sla_hours: 24 },
    { key: 'end', name: '合成结束', type: 'END', sequence: 3 },
  ], effects: [] }
  const template = await context.create('/v1/workflow/templates', { code: ('r34.' + context.tag + '.' + label).toLowerCase().replace(/[^a-z0-9_.-]/g, '_').slice(0, 64), name: 'R34合成真实指定用户', version: 1, status: 'PUBLISHED', definition }, ['id'], 'hr')
  const response = await team.operator.api('POST', '/v1/cases', { type: 'R34_ELIGIBILITY', subject_type: 'employment', subject_id: team.subject.employmentId, title: 'R34合成资格审批', payload: {}, template_id: template.id, business_date: await context.today(), submit: true }, idempotency('time-user-case'))
  if (response.status !== 201) return timePrerequisite('REAL_USER_TEMPLATE_CASE_REQUIRED')
  return { caseId: idOf(dataOf(response), ['case_id', 'id']), response, templateId: template.id }
}
async function timeManagerBindings(context: ProbeContext, team: R34TimeTeam, label: string, roleCodes: string[]): Promise<NativeSession> {
  const assigned = await r34ReplaceActorRoles(context, team.manager.identity, roleCodes, 'time-manager-authority-' + label)
  if (assigned.status !== 200) return timePrerequisite('REAL_MANAGER_AUTHORITY_CHANGE_REQUIRED')
  context.cache.delete('session:' + team.managerActorLabel); delete context.sessions[team.managerActorLabel]
  const manager = await context.session(team.managerActorLabel)
  if (manager.identity !== team.manager.identity) return timePrerequisite('REAL_SAME_MANAGER_NEW_SESSION_REQUIRED')
  team.manager = manager
  return manager
}

registerApi(['BUG-0200'], async (context, record) => {
  const date = await context.today(); const observed: Evidence[] = []; const unchanged: Evidence[] = []; const audit: Evidence[] = []
  let firstTeam: R34TimeTeam | undefined; let firstTravel: R34Travel | undefined
  for (const kind of ['LEAVE', 'OVERTIME', 'ATTENDANCE', 'TRAVEL']) {
    const team = await timeTeam(context, 'B0200' + kind, shiftDate(date, -30)); const policy = await timeLeavePolicy(context, 'B0200' + kind)
    const factDate = await timeWorkDate(context, team, policy, date)
    const root = await timeTravel(context, team, shiftDate(factDate, 14), shiftDate(factDate, 14), true)
    if (kind === 'LEAVE') await timeLeave(context, team, policy, factDate)
    if (kind === 'OVERTIME') await timeOvertime(context, team, factDate)
    if (kind === 'ATTENDANCE') await timeAttendance(context, team, factDate)
    if (kind === 'TRAVEL') await timeTravel(context, team, factDate, factDate, true)
    const before = await timeOwned(context, team.subject.employmentId)
    for (const branch of ['create', 'change']) {
      const payload = { employment_id: team.subject.employmentId, from_date: factDate, to_date: factDate, destination: '合成冲突目的地', purpose: 'R34合成冲突', reason: 'R34合成冲突改期' }
      const response = await team.operator.api('POST', branch === 'create' ? '/v1/travel/requests' : '/v1/travel/requests/' + root.travelId + '/change', payload, idempotency('time-conflict-' + kind + '-' + branch))
      const details = timeDetails(response)
      observed.push({ kind, branch, status: response.status, reason: reasonOf(response), conflictType: details.conflict_type, passes: response.status === 409 && (kind === 'TRAVEL' ? reasonOf(response) === 'TRAVEL_OVERLAP' : reasonOf(response) === 'TRAVEL_TIME_CONFLICT' && details.conflict_type === kind) })
      audit.push({ kind, branch, count: (await context.requestAudit(response, branch === 'create' ? 'time.travel.requested' : 'time.travel.change_requested')).length })
    }
    unchanged.push({ kind, same: hash(before) === hash(await timeOwned(context, team.subject.employmentId)) })
    if (!firstTeam) { firstTeam = team; firstTravel = root }
  }
  record.check('conflict-create-change', 'negative_api', 'LEAVE/OVERTIME/ATTENDANCE409 exact conflict_type; other trip409 TRAVEL_OVERLAP for both entrypoints', observed, observed.length === 8 && observed.every(row => row.passes === true))
  record.check('conflict-zero-owner', 'owner_db', 'No conflicting proposal/case/fact/link', unchanged, unchanged.every(row => row.same === true))
  record.check('conflict-zero-audit', 'downstream', 0, audit, audit.every(row => row.count === 0))
  const lateTeam = await timeTeam(context, 'B0200LATE', shiftDate(date, -30)); const policy = await timeLeavePolicy(context, 'B0200LATE'); const target = await timeWorkDate(context, lateTeam, policy, shiftDate(date, 5))
  const root = await timeTravel(context, lateTeam, shiftDate(target, 14), shiftDate(target, 14), true)
  const original = await timeTripOwner(context, root.travelId); const change = await timeChange(context, lateTeam, root, target)
  const leave = await timeLeave(context, lateTeam, policy, target)
  const decision = await timeDecide(context, change.caseId, lateTeam.manager); positiveOrStop(record, 'late-change-decision-recorded', decision, 200)
  const failed = await timeEffects(context, change.caseId); const owner = await timeTripOwner(context, root.travelId)
  record.check('late-apply-original-preserved', 'owner_db', 'Decision recorded/effectFAILED, original approved trip and link byte-identical', { failed, original, owner }, failed.length === 1 && failed[0]?.status === 'FAILED' && hash(original.trip) === hash(owner.trip) && hash(original.links) === hash(owner.links))
  positiveOrStop(record, 'late-conflict-resolved-owning-revoke', await timeRevoke(lateTeam, leave), 200)
  const retry = await timeRetry(context, idOf(failed[0]!)); positiveOrStop(record, 'late-effect-retry', retry, 200)
  const applied = await timeEffects(context, change.caseId); const after = await timeTripOwner(context, root.travelId)
  const repeat = await timeRetry(context, idOf(failed[0]!)); positiveOrStop(record, 'late-effect-retry-repeat', repeat, 200)
  const exact = await timeTripOwner(context, root.travelId)
  record.check('late-apply-retry-once', 'downstream', 'Single APPLIED effect and exact target/link; replay no owner increment', { applied, after, exact }, applied.length === 1 && applied[0]?.status === 'APPLIED' && Number((after.trip as Evidence[])[0]?.from_date === target) === 1 && (after.links as Evidence[]).filter(row => row.status === 'ACTIVE' && row.from_date === target && Number(row.source_case_id) === change.caseId).length === 1 && hash(after) === hash(exact))
  const closedDate = timeMonthDate(date, 8); const closedTeam = await timeTeam(context, 'B0200CLOSED', date)
  const closedRoot = await timeTravel(context, closedTeam, date, date, true); await timeClose(context, closedDate.slice(0, 7))
  await timeNegative(context, record, 'closed-period-zero', closedTeam, () => closedTeam.operator.api('POST', '/v1/travel/requests/' + closedRoot.travelId + '/change', { from_date: closedDate, to_date: closedDate, destination: '合成关账改期', purpose: 'R34合成关账', reason: 'R34关账拒绝' }, idempotency('time-closed-change')), 409, 'PERIOD_CLOSED', 'time.travel.change_requested')
  if (!firstTeam || !firstTravel) return timePrerequisite('REAL_TRAVEL_CONFLICT_FIXTURE_REQUIRED')
  timeRemember(context, record, { team: firstTeam, date, travel: firstTravel, conflicts: observed, lateTravel: root, lateChange: change, lateOwner: after })
})

registerApi(['BUG-0205'], async (context, record) => {
  const date = await context.today(); const team = await timeTeam(context, 'B0205', date); const trip = await timeTravel(context, team, date)
  const before = await timeOwned(context, team.subject.employmentId)
  await timeOvertimePolicy(context, date)
  const blocked = await team.operator.api('POST', '/v1/time/overtime/requests', { employment_id: team.subject.employmentId, business_date: date, declared_minutes: 60, reason: 'R34差旅在先加班拒绝' }, idempotency('time-trip-before-ot'))
  record.http('travel-first-overtime-refused', blocked, 409, 'ACTIVE_TRAVEL_CONFLICT')
  same(record, 'travel-first-overtime-owner-zero', 'owner_db', hash(before), hash(await timeOwned(context, team.subject.employmentId)))
  const opposite = await timeTeam(context, 'B0205OPPOSITE', date); const approved = await timeOvertime(context, opposite, date)
  const oppositeBefore = await timeOwned(context, opposite.subject.employmentId)
  const travel = await opposite.operator.api('POST', '/v1/travel/requests', { employment_id: opposite.subject.employmentId, from_date: date, to_date: date, destination: '合成反向冲突', purpose: 'R34加班在先差旅拒绝' }, idempotency('time-ot-before-trip'))
  record.http('overtime-first-travel-refused', travel, 409, 'TRAVEL_TIME_CONFLICT')
  record.check('ot-travel-both-orders', 'negative_api', 'Both real insertion orders refuse exact overlap', { first: { status: blocked.status, reason: reasonOf(blocked) }, second: { status: travel.status, reason: reasonOf(travel), type: timeDetails(travel).conflict_type } }, blocked.status === 409 && reasonOf(blocked) === 'ACTIVE_TRAVEL_CONFLICT' && travel.status === 409 && reasonOf(travel) === 'TRAVEL_TIME_CONFLICT' && timeDetails(travel).conflict_type === 'OVERTIME')
  same(record, 'overtime-first-travel-owner-zero', 'owner_db', hash(oppositeBefore), hash(await timeOwned(context, opposite.subject.employmentId)))
  const late = await timeTeam(context, 'B0205LATE', date); const pending = await timeOvertime(context, late, date, false); const lateTrip = await timeTravel(context, late, date, date, true)
  const linkBefore = await timeTripOwner(context, lateTrip.travelId)
  const decision = await timeDecide(context, pending.caseId, late.manager); positiveOrStop(record, 'late-overtime-legal-decision', decision, 200)
  const effects = await timeEffects(context, pending.caseId)
  const rows = await context.db.rows('SELECT id, status, overtime_record_id FROM overtime_requests WHERE id = ?', [pending.requestId])
  record.check('ot-apply-conflict-zero', 'owner_db', 'Late active trip leaves decision/effectFAILED, requestSUBMITTED, no confirmed fact', { effects, rows, confirmed: await context.db.count('overtime_records', 'case_id = ?', [pending.caseId]) }, effects.length === 1 && effects[0]?.status === 'FAILED' && rows[0]?.status === 'SUBMITTED' && rows[0]?.overtime_record_id === null && await context.db.count('overtime_records', 'case_id = ?', [pending.caseId]) === 0)
  const confirmation = await timeNegative(context, record, 'late-confirm-refused', late, () => late.operator.api('POST', '/v1/time/overtime/requests/' + pending.requestId + '/confirm', { confirmed_minutes: 60 }, idempotency('time-late-confirm')), 409, 'OVERTIME_REQUEST_NOT_APPROVED', 'time.overtime.confirmed')
  record.check('ot-confirm-conflict-zero', 'downstream', 'The legally reached late-conflict path refuses confirmation409 and creates no record or settlement', { status: confirmation.status, reason: reasonOf(confirmation), records: await context.db.count('overtime_records', 'case_id = ?', [pending.caseId]) }, confirmation.status === 409 && reasonOf(confirmation) === 'OVERTIME_REQUEST_NOT_APPROVED' && await context.db.count('overtime_records', 'case_id = ?', [pending.caseId]) === 0)
  const next = await timeOvertime(context, team, shiftDate(date, 1)); positiveOrStop(record, 'next-day-overtime-positive', next.response, 201)
  positiveOrStop(record, 'trip-terminal-positive', await timeCancel(team, trip.travelId), 200)
  const terminal = await timeOvertime(context, team, date); positiveOrStop(record, 'terminal-trip-overtime-positive', terminal.response, 201)
  record.check('ot-next-day-terminal-positive', 'positive_api', 'Next-day and CANCELLED trip allow legal overtime', { next: next.response.status, terminal: terminal.response.status }, next.response.status === 201 && terminal.response.status === 201)
  const unapproved = await timeTeam(context, 'B0205UNAPPROVED', date); const unapprovedOt = await timeOvertime(context, unapproved, date, false); const unapprovedTrip = await timeTravel(context, unapproved, date)
  record.check('ot-unapproved-positive', 'positive_api', 'SUBMITTED overtime is not an approved blocking fact', { overtime: unapprovedOt.response.status, travel: unapprovedTrip.response.status }, unapprovedOt.response.status === 201 && unapprovedTrip.response.status === 201)
  same(record, 'ot-travel-links-stable', 'downstream', hash(linkBefore), hash(await timeTripOwner(context, lateTrip.travelId)))
  timeRemember(context, record, { team: late, date, travel: lateTrip, overtime: pending, approvedOther: approved, effects, next, terminal })
})

registerApi(['BUG-0206'], async (context, record) => {
  const today = await context.today(); const team = await timeTeam(context, 'B0206', today); const policy = await timeLeavePolicy(context, 'B0206'); const date = await timeWorkDate(context, team, policy, today)
  const payload = { employment_id: team.subject.employmentId, leaveTypeCode: policy.code, startDate: date, endDate: date, reason: 'R34合成差旅冲突请假' }
  const firstPreview = await team.operator.api('POST', '/v1/time/leave/preview', payload)
  positiveOrStop(record, 'leave-preview-before-travel', firstPreview, 200)
  const initialConflicts = Array.isArray(dataOf(firstPreview).conflicts) ? dataOf(firstPreview).conflicts as Evidence[] : []
  same(record, 'leave-preview-before-travel-can-submit', 'positive_api', 0, initialConflicts.filter(row => row.severity === 'BLOCKING').length)
  const trip = await timeTravel(context, team, date, date, true); const before = await timeOwned(context, team.subject.employmentId)
  const stale = await team.operator.api('POST', '/v1/time/leave/preview', payload)
  const conflicts = Array.isArray(dataOf(stale).conflicts) ? dataOf(stale).conflicts as Evidence[] : []
  record.check('leave-stale-preview-refused', 'negative_api', 'Same preview after trip returns the blocking ACTIVE_TRAVEL_CONFLICT used by the native preview', { status: stale.status, conflicts }, stale.status === 200 && conflicts.some(row => row.code === 'ACTIVE_TRAVEL_CONFLICT' && row.severity === 'BLOCKING'))
  const rejected = await team.operator.api('POST', '/v1/time/leave/requests/on-behalf', payload, idempotency('time-stale-leave'))
  record.http('travel-first-leave-submit-refused', rejected, 409, 'ACTIVE_TRAVEL_CONFLICT')
  same(record, 'leave-submit-zero-reserve', 'owner_db', hash(before), hash(await timeOwned(context, team.subject.employmentId)))
  await zeroSuccessAudit(context, record, 'leave-submit-zero-audit', rejected, 'time.leave.request.on_behalf_submitted')
  const orders: Evidence[] = [{ state: 'TRAVEL_FIRST', status: rejected.status, reason: reasonOf(rejected), passes: rejected.status === 409 && reasonOf(rejected) === 'ACTIVE_TRAVEL_CONFLICT' }]
  for (const state of ['SUBMITTED', 'APPROVED', 'CONSUMED']) {
    const other = state === 'CONSUMED' ? await timeHistoricalTeam(context, 'B0206' + state, shiftDate(today, -30)) : await timeTeam(context, 'B0206' + state, today)
    const day = await timeWorkDate(context, other, policy, state === 'CONSUMED' ? shiftDate(today, -7) : today)
    const leave = await timeLeave(context, other, policy, day, day, state !== 'SUBMITTED')
    const prior = await timeOwned(context, other.subject.employmentId)
    const response = await other.operator.api('POST', '/v1/travel/requests', { employment_id: other.subject.employmentId, from_date: day, to_date: day, destination: '合成反向请假冲突', purpose: 'R34请假在先拒绝差旅' }, idempotency('time-leave-before-trip-' + state))
    record.http('leave-' + state + '-travel-refused', response, 409, 'TRAVEL_TIME_CONFLICT')
    same(record, 'leave-' + state + '-conflict-owner-zero', 'owner_db', hash(prior), hash(await timeOwned(context, other.subject.employmentId)))
    const actual = await context.db.rows('SELECT state FROM leave_request_projections WHERE case_id = ?', [leave.caseId])
    const consume = state === 'CONSUMED' ? await context.db.rows('SELECT account, quantity_minutes FROM leave_ledger_entries WHERE case_id = ? AND account = ?', [leave.caseId, 'CONSUME']) : []
    orders.push({ fixture: state === 'CONSUMED' ? 'historical APPROVED plus actual CONSUME ledger' : state, actual: actual[0]?.state, consume, status: response.status, reason: reasonOf(response), type: timeDetails(response).conflict_type, passes: response.status === 409 && reasonOf(response) === 'TRAVEL_TIME_CONFLICT' && timeDetails(response).conflict_type === 'LEAVE' && (state !== 'CONSUMED' || (actual[0]?.state === 'APPROVED' && consume.length === 1 && Number(consume[0]?.quantity_minutes) < 0)) })
  }
  record.check('leave-travel-both-orders', 'negative_api', 'Trip first and pending/effective/historical consumed leave first all block inclusive overlap', orders, orders.length === 4 && orders.every(row => row.passes === true))
  record.value.associated_regressions.push({ code: 'LEGACY_LITERAL_CONSUMED_PROJECTION_STATE', result: 'NOT RUN', basis: 'The current Leave owner writes APPROVED plus a CONSUME ledger; a literal legacy CONSUMED projection cannot be constructed by current commands and is not inferred from this fixture.' })
  // A canonical pending leave itself blocks the later trip. A late conflict
  // can be introduced legally via a pending travel change on a different day.
  // Both owners recheck it: the change fails before it can become an active
  // trip, preserving the exact reserve. No legacy owner rows are injected.
  const late = await timeTeam(context, 'B0206LATE', today); const lateDate = await timeWorkDate(context, late, policy, shiftDate(today, 14))
  const root = await timeTravel(context, late, shiftDate(lateDate, 7), shiftDate(lateDate, 7), true); const change = await timeChange(context, late, root, lateDate)
  const pending = await timeLeave(context, late, policy, lateDate, lateDate, false)
  const reserve = await context.db.rows('SELECT * FROM leave_ledger_entries WHERE case_id = ? ORDER BY id', [pending.caseId]); const owner = await timeTripOwner(context, root.travelId)
  positiveOrStop(record, 'leave-conflicting-change-decision', await timeDecide(context, change.caseId, late.manager), 200)
  const failed = await timeEffects(context, change.caseId)
  record.check('leave-effect-reservation-preserved', 'owner_db', 'Legal late proposal effectFAILED leaves the independent pending leave reserve and original trip/link intact', { reserve, failed, afterReserve: await context.db.rows('SELECT * FROM leave_ledger_entries WHERE case_id = ? ORDER BY id', [pending.caseId]) }, failed.length === 1 && failed[0]?.status === 'FAILED' && hash(reserve) === hash(await context.db.rows('SELECT * FROM leave_ledger_entries WHERE case_id = ? ORDER BY id', [pending.caseId])) && hash(owner.trip) === hash((await timeTripOwner(context, root.travelId)).trip) && hash(owner.links) === hash((await timeTripOwner(context, root.travelId)).links))
  const key = idempotency('time-pending-leave-release'); const release = await timeRevoke(late, pending, key); positiveOrStop(record, 'leave-pending-release-positive', release, 200)
  const released = await context.db.rows('SELECT account, quantity_minutes FROM leave_ledger_entries WHERE case_id = ? ORDER BY id', [pending.caseId])
  positiveOrStop(record, 'leave-pending-release-replay', await timeRevoke(late, pending, key), 200)
  record.check('leave-pending-cancel-once', 'downstream', 'Pending reserve released exactly once, no consumption; same-key replay unchanged', released, released.filter(row => row.account === 'RELEASE').length === 1 && released.filter(row => row.account === 'CONSUME').length === 0 && released.reduce((sum, row) => sum + Number(row.quantity_minutes), 0) === 0 && hash(released) === hash(await context.db.rows('SELECT account, quantity_minutes FROM leave_ledger_entries WHERE case_id = ? ORDER BY id', [pending.caseId])))
  const closedDate = timeMonthDate(today, 10); const closed = await timeTeam(context, 'B0206CLOSED', today); const closedLeave = await timeLeave(context, closed, policy, closedDate)
  await timeClose(context, closedDate.slice(0, 7))
  await timeNegative(context, record, 'leave-closed-period-zero', closed, () => timeRevoke(closed, closedLeave), 409, 'PERIOD_CLOSED', 'time.leave.request.revoked')
  // A preexisting pending leave + active same-day trip cannot be constructed
  // through the current writers. The direct leave.apply legacy-conflict case
  // remains explicit rather than being credited from a Travel effect.
  record.pending('LEAVE_APPLY_LEGACY_ACTIVE_TRAVEL_NOT_RUN', 'A separately approved, owner-authored legacy fixture is required for direct leave.apply failure; do not insert cross-owner rows or infer it from Travel FAILED.')
  timeRemember(context, record, { team, date, policy, travel: trip, stale, orders, lateTeam: late, lateTravel: root, lateChange: change, pending, failed })
})
registerApi(['BUG-0203'], async (context, record) => {
  const date = await context.today(); const team = await timeTeam(context, 'B0203', date); const trip = await timeTravel(context, team, date)
  const child = await timeChange(context, team, trip, shiftDate(date, 7))
  const rootTask = await timeTask(context, trip.caseId, team.manager); const childTask = await timeTask(context, child.caseId, team.manager)
  const outsider = await provisionActor(context, 'B0203OUTSIDER', [])
  await timeNegative(context, record, 'withdraw-outsider-refused', team, () => outsider.api('POST', '/v1/cases/' + trip.caseId + '/withdraw', { comment: 'R34合成无权撤回' }, idempotency('time-outsider-withdraw')), 403, undefined, 'workflow.case.withdrawn')
  const key = idempotency('time-root-withdraw'); const response = await timeWithdraw(team, trip.caseId, key)
  positiveOrStop(record, 'withdraw-root-command', response, 200)
  const cases = await context.db.rows('SELECT id, status FROM cases WHERE id IN (?, ?) ORDER BY id', [trip.caseId, child.caseId]); const effects = await timeEffects(context, trip.caseId)
  const owner = await timeTripOwner(context, trip.travelId)
  record.check('withdraw-root-child', 'positive_api', 'Root/child WITHDRAWN, cleanup APPLIED, trip/change CANCELLED', { cases, effects, owner }, cases.length === 2 && cases.every(row => row.status === 'WITHDRAWN') && effects.some(row => row.status === 'APPLIED') && (owner.trip as Evidence[])[0]?.status === 'CANCELLED' && (owner.changes as Evidence[]).every(row => row.status === 'CANCELLED'))
  const tasks = await context.db.rows('SELECT id, case_id, status FROM workflow_tasks WHERE case_id IN (?, ?) ORDER BY id', [trip.caseId, child.caseId])
  const inbox = await team.manager.api('GET', '/v1/tasks/my'); const queue = await team.manager.api('GET', '/v1/travel/requests?view=my_approvals&page_size=100')
  record.check('withdraw-tasks-queue', 'downstream', 'Exact root/child tasks ended and both real inbox/Travel queue exclude them', { rootTask, childTask, tasks, inbox: listOf(inbox).map(row => row.case_id), queue: listOf(queue).map(row => row.travel_id) }, inbox.status === 200 && queue.status === 200 && tasks.length === 2 && tasks.every(row => row.status === 'CANCELLED') && !listOf(inbox).some(row => [trip.caseId, child.caseId].includes(Number(row.case_id))) && !listOf(queue).some(row => Number(row.travel_id) === trip.travelId))
  record.check('withdraw-owner-links', 'owner_db', 'No active attendance link survives root withdrawal; original dates preserved', owner, (owner.links as Evidence[]).every(row => row.status === 'RETIRED') && (owner.trip as Evidence[])[0]?.from_date === date && (owner.trip as Evidence[])[0]?.to_date === date)
  const after = await timeOwned(context, team.subject.employmentId); positiveOrStop(record, 'withdraw-same-key-replay', await timeWithdraw(team, trip.caseId, key), 200)
  same(record, 'withdraw-replay-zero', 'downstream', hash(after), hash(await timeOwned(context, team.subject.employmentId)))
  const other = await timeTeam(context, 'B0203CHILDONLY', date); const original = await timeTravel(context, other, date, date, true); const change = await timeChange(context, other, original, shiftDate(date, 7))
  const originalOwner = await timeTripOwner(context, original.travelId)
  const childWithdrawal = await timeWithdraw(other, change.caseId); positiveOrStop(record, 'withdraw-child-only-command', childWithdrawal, 200)
  const retained = await timeTripOwner(context, original.travelId); const childCase = await context.db.rows('SELECT status FROM cases WHERE id = ?', [change.caseId])
  record.check('withdraw-child-only-positive', 'owner_db', 'Child WITHDRAWN/CANCELLED keeps approved original trip/ACTIVE link unchanged', { originalOwner, retained, childCase }, childCase[0]?.status === 'WITHDRAWN' && (retained.changes as Evidence[])[0]?.status === 'CANCELLED' && hash(originalOwner.trip) === hash(retained.trip) && hash(originalOwner.links) === hash(retained.links) && (retained.links as Evidence[]).some(row => row.status === 'ACTIVE'))
  // Current approved roots cannot be withdrawn. The root with no applied link
  // and the approved child-only case are separate original user flows.
  record.value.associated_regressions.push({ code: 'WITHDRAWN_LEGACY_ROOT_ACTIVE_LINK', result: 'NOT RUN', basis: 'Canonical approved root withdraw is CASE_NOT_WITHDRAWABLE; historical already-applied root cleanup needs a lawful owner legacy fixture.' })
  timeRemember(context, record, { team, date, travel: trip, child, owner, rootTask, childTask, childOnlyTeam: other, childOnlyTravel: original, childOnlyChange: change })
})

registerApi(['BUG-0204'], async (context, record) => {
  const date = await context.today(); const team = await timeTeam(context, 'B0204', date); const trip = await timeTravel(context, team, date, date, true)
  const child = await timeChange(context, team, trip, shiftDate(date, 7)); await timeTask(context, child.caseId, team.manager)
  const originalDecisions = await context.db.rows('SELECT * FROM decisions WHERE case_id = ? ORDER BY id', [trip.caseId])
  const key = idempotency('time-root-cancel'); const cancelled = await timeCancel(team, trip.travelId, key)
  positiveOrStop(record, 'cancel-root-positive', cancelled, 200)
  const owner = await timeTripOwner(context, trip.travelId); const childCase = await context.db.rows('SELECT status FROM cases WHERE id = ?', [child.caseId]); const tasks = await context.db.rows('SELECT status FROM workflow_tasks WHERE case_id = ? ORDER BY id', [child.caseId])
  record.check('cancel-child-terminal', 'owner_db', 'Child WITHDRAWN and CANCELLED proposal; tasks CANCELLED; original trip CANCELLED/link RETIRED', { owner, childCase, tasks }, childCase[0]?.status === 'WITHDRAWN' && tasks.length === 1 && tasks[0]?.status === 'CANCELLED' && (owner.changes as Evidence[])[0]?.status === 'CANCELLED' && (owner.trip as Evidence[])[0]?.status === 'CANCELLED' && (owner.links as Evidence[]).length === 1 && (owner.links as Evidence[])[0]?.status === 'RETIRED')
  const stable = await timeOwned(context, team.subject.employmentId)
  const late = await team.manager.api('POST', '/v1/cases/' + child.caseId + '/decisions', { action: 'APPROVE', comment: 'R34取消后到达的审批' }, idempotency('time-cancel-late-decide'))
  record.http('cancel-late-decision-refused', late, 409, 'INVALID_CASE_TRANSITION')
  const effects = await timeEffects(context, child.caseId)
  for (const effect of effects) positiveOrStop(record, 'cancel-child-retry-' + effect.id, await timeRetry(context, idOf(effect)), 200)
  const after = await timeTripOwner(context, trip.travelId)
  record.check('cancel-late-not-applied', 'downstream', 'Late decision refused; only persisted WITHDRAW cleanup may be APPLIED, never the cancelled change', { late: late.status, effects, after }, late.status === 409 && effects.every(row => timeJson(row.payload_json).outcome === 'WITHDRAWN' || row.decision_id === null) && (after.changes as Evidence[]).every(row => row.status === 'CANCELLED' && row.applied_at === null) && (after.links as Evidence[]).every(row => row.status === 'RETIRED'))
  same(record, 'cancel-negative-zero', 'owner_db', hash(stable), hash(await timeOwned(context, team.subject.employmentId)))
  same(record, 'cancel-history-preserved', 'owner_db', hash(originalDecisions), hash(await context.db.rows('SELECT * FROM decisions WHERE case_id = ? ORDER BY id', [trip.caseId])))
  positiveOrStop(record, 'cancel-root-same-key-replay', await timeCancel(team, trip.travelId, key), 200)
  same(record, 'cancel-replay-history-zero', 'downstream', hash(stable), hash(await timeOwned(context, team.subject.employmentId)))
  const closedDate = timeMonthDate(date, 9); const closedTeam = await timeTeam(context, 'B0204CLOSED', date); const closedRoot = await timeTravel(context, closedTeam, date, date, true)
  const closedChild = await timeChange(context, closedTeam, closedRoot, closedDate); await timeClose(context, closedDate.slice(0, 7))
  await timeNegative(context, record, 'cancel-closed-child-refused', closedTeam, () => timeCancel(closedTeam, closedRoot.travelId), 409, 'PERIOD_CLOSED', 'time.travel.cancelled')
  record.value.associated_regressions.push({ code: 'LEGACY_PRE_CANCEL_APPROVED_CHILD_EFFECT', result: 'NOT RUN', basis: 'Canonical cancel withdraws the pending child before a late APPROVE. A preexisting legacy APPROVED child effect requires separate lawful legacy owner evidence; no rows were injected.' })
  timeRemember(context, record, { team, date, travel: trip, child, cancelled, owner: after, closedChild, effects })
})
registerApi(['BUG-0186'], async (context, record) => {
  const date = await context.today(); const team = await timeTeam(context, 'B0186', shiftDate(date, -1), true)
  const trip = await timeTravel(context, team, date); const task = await timeTask(context, trip.caseId, team.manager)
  record.check('eligibility-task-positive', 'positive_api', 'Independent enabled actor, exact direct pending task and authorized decision context before negatives', task, task.direct === true && Number(task.actorUserId) !== team.operator.identity)
  const proxy = await provisionActor(context, 'B0186_PROXY', ['HR_ADMIN'])
  const delegation = await timeDelegation(context, team.manager, proxy, date, [trip.caseId])
  const delegatedContext = await proxy.api('GET', '/v1/cases/' + trip.caseId)
  const delegated = timeJson(dataOf(delegatedContext).decision_context)
  if (delegatedContext.status !== 200 || delegated.can_decide !== true) return timePrerequisite('LAWFUL_DELEGATED_TASK_BEFORE_DISABLE_REQUIRED')
  const admin = await context.session('admin'); let disabled = false; let restoreFailed = false
  try {
    const disable = await admin.api('POST', '/v1/users/' + team.manager.identity + '/disable', { reason: 'R34合成关闭被委托审批主体' }, idempotency('time-disable-principal'))
    if (disable.status !== 200) return timePrerequisite('CANONICAL_PRINCIPAL_DISABLE_REQUIRED')
    disabled = true
    const alive = await proxy.api('GET', '/v1/me'); positiveOrStop(record, 'disabled-principal-proxy-still-authenticated', alive, 200)
    await timeNegative(context, record, 'disabled-principal-refused', team, () => proxy.api('POST', '/v1/cases/' + trip.caseId + '/decisions', { action: 'APPROVE', comment: 'R34有效proxy重验失效principal' }, idempotency('time-disabled-principal-decision')), 409, 'ASSIGNEE_INELIGIBLE', 'workflow.decision.recorded')
  } finally {
    if (disabled) {
      const enable = await admin.api('POST', '/v1/users/' + team.manager.identity + '/enable', { reason: 'R34合成恢复审批主体' }, idempotency('time-enable-principal'))
      if (enable.status !== 200) { restoreFailed = true; record.block('CANONICAL_PRINCIPAL_RESTORE_REQUIRED') }
      else { context.cache.delete('session:' + team.managerActorLabel); delete context.sessions[team.managerActorLabel]; team.manager = await context.session(team.managerActorLabel) }
    }
  }
  if (restoreFailed) return timePrerequisite('CANONICAL_PRINCIPAL_RESTORE_REQUIRED')
  const bindings = ['LINE_MANAGER']
  let authorityRemoved = false
  try {
    const manager = await timeManagerBindings(context, team, 'B0186', []); authorityRemoved = true
    const alive = await manager.api('GET', '/v1/me'); positiveOrStop(record, 'revoked-manager-remains-authenticated', alive, 200)
    const pending = await context.db.rows('SELECT id, status, assignee_user_id FROM workflow_tasks WHERE case_id = ? ORDER BY id', [trip.caseId])
    if (!pending.some(row => row.status === 'PENDING' && Number(row.assignee_user_id) === manager.identity)) return timePrerequisite('REVOKED_AUTHORITY_EXISTING_TASK_REQUIRED')
    await timeNegative(context, record, 'revoked-authority-refused', team, () => manager.api('POST', '/v1/cases/' + trip.caseId + '/decisions', { action: 'APPROVE', comment: 'R34已撤权但任务仍在' }, idempotency('time-revoked-task-decision')), 403, undefined, 'workflow.decision.recorded')
  } finally { if (authorityRemoved) await timeManagerBindings(context, team, 'B0186', bindings) }
  const grantless = await provisionActor(context, 'B0186_GRANTLESS', [])
  const grantlessCase = await timeUserCase(context, team, 'grantless', grantless.identity)
  const grantlessTasks = await context.db.rows('SELECT id, assignee_user_id, status FROM workflow_tasks WHERE case_id = ? ORDER BY id', [grantlessCase.caseId])
  if (!grantlessTasks.some(row => row.status === 'PENDING' && Number(row.assignee_user_id) === grantless.identity)) return timePrerequisite('GRANTLESS_REAL_USER_TASK_REQUIRED')
  await timeNegative(context, record, 'grantless-task-refused', team, () => grantless.api('POST', '/v1/cases/' + grantlessCase.caseId + '/decisions', { action: 'APPROVE', comment: 'R34有任务但无业务授权' }, idempotency('time-grantless-decision')), 403, undefined, 'workflow.decision.recorded')
  if (!team.boss) return timePrerequisite('REAL_MANAGER_LEAVE_APPROVER_REQUIRED')
  const policy = await timeLeavePolicy(context, 'B0186_MANAGER')
  const managerLeave = await timeLeave(context, team, policy, date, date, true, team.managerEmployee, team.boss)
  await timeNegative(context, record, 'leave-assignee-refused', team, () => team.manager.api('POST', '/v1/cases/' + trip.caseId + '/decisions', { action: 'APPROVE', comment: 'R34冻结case业务日主管休假' }, idempotency('time-manager-on-leave')), 409, 'ASSIGNEE_INELIGIBLE', 'workflow.decision.recorded')
  const zero = await context.db.count('decisions', 'case_id IN (?, ?)', [trip.caseId, grantlessCase.caseId])
  same(record, 'eligibility-zero-decisions', 'downstream', 0, zero)
  positiveOrStop(record, 'manager-leave-official-recovery', await timeRevoke(team, managerLeave), 200)
  const valid = await timeDecide(context, trip.caseId, team.manager); positiveOrStop(record, 'eligibility-valid-decision', valid, 200)
  const decisions = await context.db.rows('SELECT actor_user_id, action, actor_snapshot_json FROM decisions WHERE case_id = ? ORDER BY id', [trip.caseId])
  same(record, 'eligibility-valid-decision-exact', 'owner_db', [{ actor: team.manager.identity, action: 'APPROVE' }], decisions.map(row => ({ actor: Number(row.actor_user_id), action: row.action })))
  const missingId = await unusedId(context, 'users'); const missingCase = await timeUserCase(context, team, 'missing', missingId)
  const old = await context.db.rows('SELECT id, assignee_user_id, status FROM workflow_tasks WHERE case_id = ? ORDER BY id', [missingCase.caseId])
  if (old.length !== 1 || Number(old[0]?.assignee_user_id) !== missingId || old[0]?.status !== 'PENDING') return timePrerequisite('REAL_MISSING_USER_TASK_REQUIRED')
  const reassignment = runOwnerCli(context, String.raw`$input=json_decode(file_get_contents('php://stdin'),true,512,JSON_THROW_ON_ERROR);require getcwd().'/vendor/autoload.php';$app=require getcwd().'/bootstrap/app.php';$kernel=$app->make(\Illuminate\Contracts\Console\Kernel::class);$kernel->bootstrap();$exit=$kernel->call('workflow:reassign',['--case'=>(int)$input['caseId']]);echo json_encode(['artisan_exit'=>$exit],JSON_THROW_ON_ERROR);`, { caseId: missingCase.caseId })
  const replaced = await context.db.rows('SELECT id, assignee_user_id, status FROM workflow_tasks WHERE case_id = ? ORDER BY id', [missingCase.caseId]); const events = await context.db.rows('SELECT event_type, payload_json FROM case_events WHERE case_id = ? AND event_type IN (?, ?) ORDER BY id', [missingCase.caseId, 'task.reassigned', 'task.reassignment_exhausted'])
  record.check('missing-assignee-reassigned', 'owner_db', 'Existing owner command cancels missing principal task, appends reassignment event, never assigns nonexistent user', { reassignment, old, replaced, events }, reassignment.exit === 0 && reassignment.artisan_exit === 0 && replaced.some(row => Number(row.id) === Number(old[0]?.id) && row.status === 'CANCELLED') && !replaced.some(row => row.status === 'PENDING' && Number(row.assignee_user_id) === missingId) && events.length === 1)
  await team.manager.api('DELETE', '/v1/delegations/' + delegation.id, undefined, idempotency('time-delegation-cleanup'))
  timeRemember(context, record, { team, date, travel: trip, policy, managerLeave, delegationId: delegation.id, grantlessCase, missingCase, replaced, decisions, task, proxyUserId: proxy.identity })
})

registerApi(['BUG-0201'], async (context, record) => {
  const today = await context.today(); const date = shiftDate(today, 14); const team = await timeTeam(context, 'B0201', date)
  // A distinct real UTC-current direct-report control has no Time facts.
  // Its future subject is distinct from this unchanged current team scope.
  const baselineTravel = await team.manager.api('GET', '/v1/travel/requests?view=team&as_of=' + today + '&page_size=100')
  const baselineOvertime = await team.manager.api('GET', '/v1/time/overtime/requests?view=team&as_of=' + today + '&page_size=100')
  if (baselineTravel.status !== 200 || baselineOvertime.status !== 200 || Number(dataOf(baselineTravel).total) !== 0 || Number(dataOf(baselineOvertime).total) !== 0) return timePrerequisite('REAL_ISOLATED_CURRENT_MANAGER_TEAM_ZERO_REQUIRED')
  const trip = await timeTravel(context, team, date); const overtime = await timeOvertime(context, team, shiftDate(date, 1), false)
  const travelTask = await timeTask(context, trip.caseId, team.manager); const overtimeTask = await timeTask(context, overtime.caseId, team.manager)
  const teamTravel = await team.manager.api('GET', '/v1/travel/requests?view=team&as_of=' + today + '&page_size=100')
  const teamOvertime = await team.manager.api('GET', '/v1/time/overtime/requests?view=team&as_of=' + today + '&page_size=100')
  const futureScopes = await context.db.rows('SELECT id, valid_from FROM assignments WHERE id = ?', [team.assignmentId])
  record.check('future-task-scope', 'owner_db', 'PRIMARY starts F>D; exact real tasks exist despite current managed team containing no future records', { today, date, futureScopes, travelTask, overtimeTask, teamTravel: { status: teamTravel.status, total: dataOf(teamTravel).total }, teamOvertime: { status: teamOvertime.status, total: dataOf(teamOvertime).total } }, futureScopes[0]?.valid_from === date && travelTask.direct === true && overtimeTask.direct === true && teamTravel.status === 200 && Number(dataOf(teamTravel).total) === 0 && teamOvertime.status === 200 && Number(dataOf(teamOvertime).total) === 0)
  const queue = await team.manager.api('GET', '/v1/travel/requests?view=my_approvals&page_size=100')
  record.check('future-travel-queue', 'positive_api', 'Future real task appears exactly once in Travel my_approvals', { status: queue.status, total: dataOf(queue).total, ids: listOf(queue).map(row => row.travel_id) }, queue.status === 200 && Number(dataOf(queue).total) === 1 && listOf(queue).length === 1 && Number(listOf(queue)[0]?.travel_id) === trip.travelId)
  record.check('future-overtime-task', 'positive_api', 'Future Overtime direct pending task matches authorized core context', overtimeTask, overtimeTask.direct === true && timeJson(overtimeTask.decisionContext).can_decide === true)
  const outsider = await provisionActor(context, 'B0201_OUTSIDER', ['HR_ADMIN'])
  const before = await timeOwned(context, team.subject.employmentId)
  const denied = await outsider.api('POST', '/v1/cases/' + trip.caseId + '/decisions', { action: 'APPROVE', comment: 'R34独立管理者没有该任务' }, idempotency('time-future-outsider'))
  record.http('future-outsider-refused', denied, 404)
  same(record, 'future-negative-zero', 'downstream', hash(before), hash(await timeOwned(context, team.subject.employmentId)))
  const approvedTrip = await team.manager.api('POST', '/v1/travel/requests/' + trip.travelId + '/approve', { decision: 'APPROVE', comment: 'R34未来直接主管任务审批' }, idempotency('time-future-travel-approve'))
  positiveOrStop(record, 'future-travel-facade-positive', approvedTrip, 200)
  const approvedOvertime = await team.manager.api('POST', '/v1/time/overtime/requests/' + overtime.requestId + '/approve', { decision: 'APPROVE', comment: 'R34未来加班直接主管任务审批' }, idempotency('time-future-ot-approve'))
  positiveOrStop(record, 'future-overtime-facade-positive', approvedOvertime, 200)
  const delegatedTrip = await timeTravel(context, team, shiftDate(date, 3)); const proxy = await provisionActor(context, 'B0201_PROXY', ['HR_ADMIN'])
  const delegation = await timeDelegation(context, team.manager, proxy, today, [delegatedTrip.caseId])
  const detail = await proxy.api('GET', '/v1/cases/' + delegatedTrip.caseId); const pending = await proxy.api('GET', '/v1/cases?view=my_approvals&page_size=100'); const delegatedQueue = await proxy.api('GET', '/v1/travel/requests?view=my_approvals&page_size=100')
  const contextOfDecision = timeJson(dataOf(detail).decision_context)
  if (detail.status !== 200 || contextOfDecision.can_decide !== true) return timePrerequisite('REAL_FUTURE_DELEGATION_TASK_REQUIRED')
  const decision = await proxy.api('POST', '/v1/travel/requests/' + delegatedTrip.travelId + '/approve', { decision: 'APPROVE', comment: 'R34真实生效委托审批' }, idempotency('time-future-delegation-decide'))
  positiveOrStop(record, 'future-delegation-facade-positive', decision, 200)
  const delegatedDecision = await context.db.rows('SELECT actor_user_id, actor_snapshot_json FROM decisions WHERE case_id = ? ORDER BY id', [delegatedTrip.caseId]); const snapshot = timeJson(delegatedDecision[0]?.actor_snapshot_json)
  record.check('future-delegation-positive', 'downstream', 'Actual delegation/unified my_approvals/Travel queue match, snapshot represents principal and exact proxy', { detail: detail.status, pending: listOf(pending).map(row => row.id), queue: listOf(delegatedQueue).map(row => row.travel_id), decision: decision.status, snapshot }, pending.status === 200 && listOf(pending).some(row => Number(row.id) === delegatedTrip.caseId) && delegatedQueue.status === 200 && listOf(delegatedQueue).some(row => Number(row.travel_id) === delegatedTrip.travelId) && decision.status === 200 && Number(delegatedDecision[0]?.actor_user_id) === proxy.identity && Number(snapshot.on_behalf_of_user_id) === team.manager.identity && Number(snapshot.delegation_id) === delegation.id)
  const nowTeam = await team.manager.api('GET', '/v1/time/overtime/requests?view=team&as_of=' + today + '&page_size=100')
  const forbiddenSelfView = await team.manager.api('GET', '/v1/time/overtime/requests?view=self&page_size=100')
  record.check('future-team-scope-preserved', 'negative_api', 'Today team stays0 after future approval; forbidden invented view=self remains422', { status: nowTeam.status, total: dataOf(nowTeam).total, invalidView: forbiddenSelfView.status }, nowTeam.status === 200 && Number(dataOf(nowTeam).total) === 0 && forbiddenSelfView.status === 422)
  const nativeTrip = await timeTravel(context, team, shiftDate(date, 5))
  await team.manager.api('DELETE', '/v1/delegations/' + delegation.id, undefined, idempotency('time-future-delegation-cleanup'))
  timeRemember(context, record, { team, date, today, travel: nativeTrip, approvedTrip: trip, overtime, travelTask, overtimeTask, delegationId: delegation.id, delegatedTrip, proxyUserId: proxy.identity })
})
registerApi(['BUG-0202'], async (context, record) => {
  const date = await context.today(); const team = await timeTeam(context, 'B0202', date, false, false)
  const admin = await context.session('installer'); await admin.verify()
  const grants = Array.isArray(admin.permissions.grants) ? admin.permissions.grants.map(timeJson) : []
  const utcDay = new Date().toISOString().slice(0, 10); const me = await admin.api('GET', '/v1/me'); const authVersion = Number(dataOf(me).auth_version)
  const roleWildcard = await context.db.rows('SELECT r.code, r.status, r.kind, rc.capability_code, rc.anchor_type, rc.anchor_id, rc.field_profile, ur.valid_from, ur.valid_to, ur.auth_version FROM user_roles ur JOIN roles r ON r.code = ur.role_code JOIN role_capabilities rc ON rc.role_code = r.code WHERE ur.user_id = ? AND ur.state = ? AND ur.revoked_at IS NULL AND ur.valid_from <= ? AND ur.valid_to > ? AND r.code = ? AND r.status = ? AND rc.capability_code = ? AND rc.anchor_type = ?', [admin.identity, 'ACTIVE', utcDay, utcDay, 'SUPER_ADMIN', 'ACTIVE', '*', 'COMPANY'])
  const authorityWildcard = await context.db.rows('SELECT principal_id, capability_code, anchor_type, anchor_id, field_profile, valid_from, valid_to, auth_version, source_type, source_id FROM authority_bindings WHERE principal_id = ? AND capability_code = ? AND anchor_type = ? AND auth_version = ? AND valid_from <= ? AND valid_to > ?', [admin.identity, '*', 'COMPANY', authVersion, utcDay, utcDay])
  const wildcardProof = { actorUserId: admin.identity, utcDay, authVersion, roleWildcard, authorityWildcard, projectedWildcard: admin.permissions.wildcard, projectedCapabilities: grants.filter(grant => ['workflow.case.admin', 'workflow.case.decide', 'time.travel.approve'].includes(String(grant.capability))), identity: me.provenance }
  if (me.status !== 200 || admin.identity !== 1 || !Number.isSafeInteger(authVersion) || roleWildcard.length !== 1 || authorityWildcard.length !== 1 || roleWildcard[0]?.anchor_id !== null || authorityWildcard[0]?.anchor_id !== null || admin.permissions.wildcard !== true || !['workflow.case.admin', 'workflow.case.decide', 'time.travel.approve'].every(capability => grants.some(grant => grant.capability === capability && grant.anchor_type === 'COMPANY'))) return timePrerequisite('VERIFIED_EXISTING_COMPANY_WILDCARD_REQUIRED')
  context.fixtures.B0202_wildcard = { synthetic: true, ...wildcardProof }
  const reason = 'R34合成行政覆核真实理由达到十字符要求'
  const trips = [await timeTravel(context, team, date), await timeTravel(context, team, shiftDate(date, 1))]
  const tasks: Evidence[] = []
  for (const trip of trips) tasks.push(await timeTask(context, trip.caseId, team.manager))
  const noAdminTasks = await context.db.count('workflow_tasks', 'case_id IN (?, ?) AND status = ? AND assignee_user_id = ?', [trips[0]!.caseId, trips[1]!.caseId, 'PENDING', admin.identity])
  record.check('override-real-task', 'owner_db', 'Both pending cases have real independent manager tasks; existing wildcard admin has zero direct tasks', { tasks, noAdminTasks, wildcard: wildcardProof }, tasks.length === 2 && tasks.every(task => task.direct === true) && noAdminTasks === 0)
  const before = await timeOwned(context, team.subject.employmentId); const negatives: Evidence[] = []
  for (const [index, facade] of ['case', 'travel'].entries()) {
    const trip = trips[index]!
    for (const short of [undefined, '', '短']) {
      const body = facade === 'case' ? { action: 'APPROVE', comment: '', ...(short === undefined ? {} : { reason: short }) } : { decision: 'APPROVE', comment: '', ...(short === undefined ? {} : { reason: short }) }
      const response = await admin.api('POST', facade === 'case' ? '/v1/cases/' + trip.caseId + '/decisions' : '/v1/travel/requests/' + trip.travelId + '/approve', body, idempotency('time-short-override-' + facade))
      negatives.push({ facade, short: short ?? 'OMITTED', status: response.status, reason: reasonOf(response), audit: (await context.requestAudit(response, 'workflow.decision.admin_override')).length, passes: response.status === 422 && (facade === 'case' || reasonOf(response) === 'TRAVEL_APPROVAL_REASON_REQUIRED') })
    }
  }
  record.check('override-short-missing-refused', 'negative_api', 'Both facades omitted/empty/short reasons422; Travel exact error code', negatives, negatives.length === 6 && negatives.every(row => row.passes === true))
  record.check('override-negative-zero', 'downstream', 'All short reasons leave owner/task/decision/effect/audit unchanged', { same: hash(before) === hash(await timeOwned(context, team.subject.employmentId)), negatives }, hash(before) === hash(await timeOwned(context, team.subject.employmentId)) && negatives.every(row => row.audit === 0))
  const successes: Evidence[] = []; const replays: Evidence[] = []
  for (const [index, facade] of ['case', 'travel'].entries()) {
    const trip = trips[index]!
    const key = idempotency('time-long-override-' + facade); const body = facade === 'case' ? { action: 'APPROVE', reason, comment: 'R34独立管理覆核' } : { decision: 'APPROVE', reason, comment: 'R34独立管理覆核' }
    const path = facade === 'case' ? '/v1/cases/' + trip.caseId + '/decisions' : '/v1/travel/requests/' + trip.travelId + '/approve'
    const response = await admin.api('POST', path, body, key); positiveOrStop(record, 'override-long-' + facade, response, 200)
    const decisions = await context.db.rows('SELECT actor_user_id, action, actor_snapshot_json FROM decisions WHERE case_id = ? ORDER BY id', [trip.caseId]); const snapshot = timeJson(decisions[0]?.actor_snapshot_json)
    const audits = await context.db.rows('SELECT actor_user_id, metadata_json FROM audit_events WHERE aggregate_type = ? AND aggregate_id = ? AND action = ? ORDER BY id', ['case', String(trip.caseId), 'workflow.decision.admin_override'])
    successes.push({ facade, status: response.status, caseId: trip.caseId, snapshot, audits, decisions, exact: decisions.length === 1 && Number(decisions[0]?.actor_user_id) === admin.identity && snapshot.admin_override === true && snapshot.admin_override_reason === reason && audits.length === 1 && timeJson(audits[0]?.metadata_json).reason === reason })
    const after = await timeOwned(context, team.subject.employmentId)
    const replay = await admin.api('POST', path, body, key); positiveOrStop(record, 'override-replay-' + facade, replay, 200)
    const mismatch = await admin.api('POST', path, { ...body, reason: reason + '改变' }, key); record.http('override-key-reason-mismatch-' + facade, mismatch, 409, 'IDEMPOTENCY_PAYLOAD_MISMATCH')
    replays.push({ facade, status: replay.status, mismatch: mismatch.status, reason: reasonOf(mismatch), unchanged: hash(after) === hash(await timeOwned(context, team.subject.employmentId)) })
  }
  record.check('override-long-two-facades', 'positive_api', 'Existing lawful wildcard long reason approves both original facades', successes, successes.length === 2 && successes.every(row => row.status === 200))
  record.check('override-reason-exact', 'owner_db', 'Same exact reason in immutable actor snapshot and one admin_override audit', successes, successes.every(row => row.exact === true))
  record.check('override-reason-idempotency', 'downstream', 'Same-key replay200/no increments; changed reason409 mismatch/no increments', replays, replays.every(row => row.status === 200 && row.mismatch === 409 && row.reason === 'IDEMPOTENCY_PAYLOAD_MISMATCH' && row.unchanged === true))
  const own = await timeTravel(context, team, shiftDate(date, 3), shiftDate(date, 3), false, admin)
  await timeNegative(context, record, 'override-self-refused', team, () => admin.api('POST', '/v1/cases/' + own.caseId + '/decisions', { action: 'APPROVE', reason, comment: 'R34不能用覆核绕过自批' }, idempotency('time-self-override')), 409, 'SELF_APPROVAL_FORBIDDEN', 'workflow.decision.admin_override')
  const ordinary = await timeTravel(context, team, shiftDate(date, 5)); await timeTask(context, ordinary.caseId, team.manager)
  const ordinaryDecision = await team.manager.api('POST', '/v1/travel/requests/' + ordinary.travelId + '/approve', { decision: 'APPROVE', comment: '' }, idempotency('time-ordinary-task'))
  positiveOrStop(record, 'ordinary-task-positive', ordinaryDecision, 200)
  const ordinarySnapshot = timeJson((await context.db.rows('SELECT actor_snapshot_json FROM decisions WHERE case_id = ?', [ordinary.caseId]))[0]?.actor_snapshot_json)
  same(record, 'ordinary-task-no-admin-override', 'owner_db', false, ordinarySnapshot.admin_override === true)
  const nativeTravel = await timeTravel(context, team, shiftDate(date, 7))
  timeRemember(context, record, { team, date, travel: nativeTravel, apiTrips: trips, ordinary, own, reason, overrideActor: admin, wildcardProof, successes, replays })
})
async function timeHistoricalTeam(context: ProbeContext, label: string, date: string): Promise<R34TimeTeam> {
  return context.memo('time-historical-team:' + label, async () => {
    const team = await timeTeam(context, label, date, false, false)
    const valid = await context.db.count('employment_user_links', 'user_id = ? AND employment_id = ? AND link_purpose = ? AND valid_from <= ? AND (valid_to IS NULL OR valid_to > ?)', [team.manager.identity, team.managerEmployee.employmentId, 'IDENTITY', date, date])
    if (valid === 0) return timePrerequisite('EXISTING_MANAGER_HISTORICAL_LINK_REQUIRED')
    context.fixtures[label + '_manager'] = team.managerEmployee
    context.setupProvenance.push({ fixture: 'time-historical-manager', employmentId: team.managerEmployee.employmentId, actorUserId: team.manager.identity, actorLabel: team.managerActorLabel, managerAssignmentId: team.managerAssignmentId, businessDate: date, identity: team.manager.authProvenance })
    return team
  })
}
async function timeNativeSubject(page: Page, employee: SyntheticEmployee, pickerId: string, submitId?: string): Promise<void> {
  if (!employee.synthetic || !employee.employeeNo) return timePrerequisite('KNOWN_SYNTHETIC_NATIVE_SUBJECT_REQUIRED')
  const picker = page.getByTestId(pickerId); await expect(picker).toBeVisible()
  const input = picker.getByRole('combobox'); await input.click(); await input.fill(employee.employeeNo)
  const option = page.getByTestId('employee-option-' + employee.employmentId); await expect(option).toBeVisible(); await option.click()
  if (submitId) await page.getByTestId(submitId).click()
  await settle(page)
}
async function timeNativeDate(page: Page, date: string): Promise<void> {
  const input = page.getByTestId('leave-request-as-of'); await expect(input).toBeVisible()
  await input.fill(date); await input.press('Enter'); await input.press('Tab'); await settle(page)
}
function timeNativeDone(record: RecipeRecord, observed: Evidence, passed: boolean): void {
  record.check('time-native-evidence', 'browser', 'Real management controls display the exact selected synthetic subject and owning Workflow/Time state', observed, passed)
  finishBrowser(record, passed, observed)
}
async function timeNativeLeaveHistory(context: ProbeContext, proof: R34TimeProof, date?: string, reusePage = false): Promise<{ page: Page; ids: number[]; expected: number[]; text: string }> {
  const page = proof.team.operator.page
  if (!reusePage) { await page.goto(context.origin + '/leave?tab=requests'); await settle(page) }
  await timeNativeSubject(page, proof.team.subject, 'leave-on-behalf-subject', 'leave-subject-submit')
  const asOf = date ?? proof.date; await timeNativeDate(page, asOf)
  const expected = (await context.db.rows('SELECT case_id FROM leave_request_projections WHERE employment_id = ? AND from_date <= ? AND to_date >= ? ORDER BY case_id', [proof.team.subject.employmentId, asOf, asOf])).map(row => Number(row.case_id))
  const rowIds = await page.locator('tr[data-testid^="leave-request-"]').evaluateAll(rows => rows.map(row => Number((row.getAttribute('data-testid') ?? '').replace('leave-request-', ''))).filter(Number.isSafeInteger))
  return { page, ids: rowIds.sort((a, b) => a - b), expected: expected.sort((a, b) => a - b), text: await page.getByRole('tabpanel', { name: '请假台账', exact: true }).innerText() }
}
async function timeNativeTravelHistory(context: ProbeContext, proof: R34TimeProof): Promise<Evidence> {
  if (!proof.travel) return timePrerequisite('KNOWN_SYNTHETIC_NATIVE_TRAVEL_REQUIRED')
  const page = proof.team.operator.page; await page.goto(context.origin + '/travel?tab=requests'); await settle(page)
  await timeNativeSubject(page, proof.team.subject, 'travel-employment-filter')
  const filter = page.getByTestId('travel-requests-filters'); await filter.getByRole('button', { name: '查询', exact: true }).click(); await settle(page)
  const row = page.getByTestId('travel-row-' + proof.travel.travelId); await expect(row).toBeVisible()
  const owner = await timeTripOwner(context, proof.travel.travelId); const trip = (owner.trip as Evidence[])[0]
  const rowText = await row.innerText(); await page.getByTestId('travel-detail-' + proof.travel.travelId).click()
  const drawer = page.getByTestId('travel-detail-drawer'); await expect(drawer).toBeVisible()
  const detail = await drawer.innerText(); const link = await drawer.getByTestId('travel-attendance-link').innerText()
  const labels: Record<string, string> = { PENDING_APPROVAL: '待审批', APPROVED: '已批准', CANCELLED: '已取消', REJECTED: '已驳回', COMPLETED: '已完成' }
  const links = owner.links as Evidence[]
  const passed = Boolean(trip) && rowText.includes(labels[String(trip?.status)] ?? String(trip?.status)) && detail.includes(String(proof.travel.travelId)) && links.every(entry => entry.status === 'ACTIVE' ? /有效|生效|ACTIVE/.test(link) : /退役|失效|退休|RETIRED/.test(link))
  await page.getByTestId('travel-detail-close').click()
  return { travelId: proof.travel.travelId, subjectEmploymentId: proof.team.subject.employmentId, owner, rowText, detail, link, passed }
}
async function timeNativeWorkflow(context: ProbeContext, actor: NativeSession, caseId: number): Promise<Evidence> {
  const caseRead = await actor.api('GET', '/v1/cases/' + caseId)
  if (caseRead.status !== 200) return timePrerequisite('LAWFUL_NATIVE_CASE_READ_REQUIRED')
  const page = actor.page; await page.goto(context.origin + '/workflow/cases/' + caseId); await settle(page)
  await expect(page.getByTestId('workflow-case-summary')).toBeVisible()
  const summary = await page.getByTestId('workflow-case-summary').innerText(); const caseNo = String(dataOf(caseRead).case_no ?? '')
  const effectStatus = await page.getByTestId('workflow-effect-status').innerText()
  return { caseId, caseNo, summary, effectStatus, passed: caseNo !== '' && summary.includes(caseNo), read: caseRead.provenance }
}

register(['BUG-0215'], async (context, record) => {
  const proof = timeProof(context, record); const date = shiftDate(proof.date, 2)
  const first = await timeNativeLeaveHistory(context, proof, date)
  const changed = { ...proof, team: { ...proof.team, subject: proof.team.managerEmployee } }
  const second = await timeNativeLeaveHistory(context, changed, date, true)
  const passed = hash(first.ids) === hash(first.expected) && first.ids.length === 2 && hash(second.ids) === hash(second.expected) && second.ids.length === 1 && !second.ids.some(id => first.ids.includes(id))
  timeNativeDone(record, { asOf: date, selectedA: proof.team.subject.employmentId, actorEmploymentB: proof.team.managerEmployee.employmentId, first: { ids: first.ids, expected: first.expected, text: first.text }, second: { ids: second.ids, expected: second.expected, text: second.text }, source: 'actual EmployeePicker and BusinessDatePicker' }, passed)
}, 2)
register(['BUG-0215'], async (context, record) => {
  const proof = timeProof(context, record); const date = shiftDate(proof.date, 2); const observed = await timeNativeLeaveHistory(context, proof, date)
  const input = observed.page.getByTestId('leave-request-as-of')
  const subjectLabel = await observed.page.getByTestId('leave-on-behalf-subject').innerText()
  timeNativeDone(record, { asOf: await input.inputValue(), explicitSubjectEmploymentId: proof.team.subject.employmentId, actorEmploymentB: proof.team.managerEmployee.employmentId, ids: observed.ids, expected: observed.expected, subjectLabel, text: observed.text, APIContract: 'Native management list uses existing scope=all; standalone explicit-subject read is separately proved by API.' }, hash(observed.ids) === hash(observed.expected) && observed.ids.length === 2 && subjectLabel.includes(proof.team.subject.employeeNo) && !observed.ids.includes(Number((proof.actorHistory as R34Leave).caseId)))
}, 3)

register(['BUG-0203', 'BUG-0204'], async (context, record) => {
  const proof = timeProof(context, record); const history = await timeNativeTravelHistory(context, proof)
  const child = proof.child as { caseId: number }; if (!proof.travel || !child) return timePrerequisite('REAL_TERMINAL_ROOT_CHILD_REQUIRED')
  const workflow = await timeNativeWorkflow(context, proof.team.manager, child.caseId)
  const page = proof.team.manager.page; const readonly = await page.getByTestId('workflow-readonly').innerText(); const controls = await page.getByTestId('workflow-decision-approve').count()
  await page.goto(context.origin + '/travel?tab=approval'); await settle(page)
  const rootRows = await page.getByTestId('travel-approval-row-' + proof.travel.travelId).count()
  const queue = await proof.team.manager.api('GET', '/v1/travel/requests?view=my_approvals&page_size=100')
  const tasks = await context.db.rows('SELECT case_id, status FROM workflow_tasks WHERE case_id IN (?, ?) ORDER BY id', [proof.travel.caseId, child.caseId])
  timeNativeDone(record, { history, child: { caseId: child.caseId, workflow, readonly, approvalControls: controls }, queue: { status: queue.status, ids: listOf(queue).map(row => row.case_id), nativeRootRows: rootRows }, tasks, originalCriterion: record.requirement.browser_fact }, history.passed === true && workflow.passed === true && controls === 0 && rootRows === 0 && queue.status === 200 && !listOf(queue).some(row => [proof.travel!.caseId, child.caseId].includes(Number(row.case_id))) && tasks.length > 0 && tasks.every(row => row.status !== 'PENDING'))
})
register(['BUG-0200'], async (context, record) => {
  const proof = timeProof(context, record); const history = await timeNativeTravelHistory(context, proof); const trip = proof.travel
  if (!trip) return timePrerequisite('REAL_NATIVE_CHANGE_ROOT_REQUIRED')
  const facts = await context.db.rows('SELECT case_id, from_date, to_date FROM leave_request_projections WHERE employment_id = ? AND state = ? ORDER BY id', [proof.team.subject.employmentId, 'APPROVED'])
  if (facts.length !== 1) return timePrerequisite('EXACT_NATIVE_CHANGE_LEAVE_CONFLICT_REQUIRED')
  const target = String(facts[0]?.from_date); const page = proof.team.operator.page; const before = await timeOwned(context, proof.team.subject.employmentId)
  await page.getByTestId('travel-change-' + trip.travelId).click()
  await timeNativeInput(page.getByTestId('travel-from-date'), target); await timeNativeInput(page.getByTestId('travel-to-date'), target)
  await timeNativeInput(page.getByTestId('travel-change-reason'), 'R34合成真实原生冲突改期')
  const posted = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/travel/requests/' + trip.travelId + '/change' && response.request().method() === 'POST'); void posted.catch(() => undefined);
  await page.getByTestId('travel-request-submit').click(); const response = await posted; const body = await response.json() as Record<string, unknown>
  await expect(page.getByTestId('travel-request-error')).toBeVisible(); const message = await page.getByTestId('travel-request-error').innerText()
  const unchanged = hash(before) === hash(await timeOwned(context, proof.team.subject.employmentId))
  const observed = { history, conflictDate: target, caseId: facts[0]?.case_id, status: response.status(), reason: reasonOf({ status: response.status(), body }), details: timeDetails({ status: response.status(), body }), message, unchanged, originalTravelId: trip.travelId, original: trip.payload, retryOwner: proof.lateOwner }
  timeNativeDone(record, observed, history.passed === true && response.status() === 409 && observed.reason === 'TRAVEL_TIME_CONFLICT' && observed.details.conflict_type === 'LEAVE' && message.trim().length > 0 && unchanged)
})
register(['BUG-0205'], async (context, record) => {
  const proof = timeProof(context, record); const history = await timeNativeTravelHistory(context, proof)
  const team = await timeTeam(context, 'B0205_NATIVE', proof.date); const trip = await timeTravel(context, team, proof.date, proof.date, true)
  await timeOvertimePolicy(context, proof.date); const before = await timeOwned(context, team.subject.employmentId); const page = team.operator.page
  await page.goto(context.origin + '/overtime'); await settle(page); await page.getByTestId('open-overtime-request').click()
  await timeNativeSubject(page, team.subject, 'overtime-request-employee')
  await timeNativeInput(page.getByTestId('overtime-date'), proof.date); await timeNativeInput(page.getByTestId('overtime-start'), '18:00'); await timeNativeInput(page.getByTestId('overtime-end'), '19:00')
  await timeNativeInput(page.getByTestId('overtime-reason'), 'R34合成原生差旅加班冲突')
  const posted = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/time/overtime/requests' && response.request().method() === 'POST'); void posted.catch(() => undefined);
  await page.getByTestId('overtime-request-submit').click(); const response = await posted; const body = await response.json() as Record<string, unknown>
  await expect(page.getByTestId('overtime-request-error')).toBeVisible(); const message = await page.getByTestId('overtime-request-error').innerText()
  const unchanged = hash(before) === hash(await timeOwned(context, team.subject.employmentId))
  timeNativeDone(record, { history, nativeSubject: team.subject.employmentId, travelId: trip.travelId, inclusiveDate: proof.date, status: response.status(), reason: reasonOf({ status: response.status(), body }), message, unchanged }, history.passed === true && response.status() === 409 && reasonOf({ status: response.status(), body }) === 'ACTIVE_TRAVEL_CONFLICT' && message.trim().length > 0 && unchanged)
})
register(['BUG-0206'], async (context, record) => {
  const proof = timeProof(context, record); const history = await timeNativeTravelHistory(context, proof); const policy = proof.policy
  if (!policy) return timePrerequisite('REAL_NATIVE_TRAVEL_LEAVE_POLICY_REQUIRED')
  const page = proof.team.operator.page; await page.goto(context.origin + '/leave?tab=requests'); await settle(page)
  await timeNativeSubject(page, proof.team.subject, 'leave-on-behalf-subject', 'leave-subject-submit')
  const before = await timeOwned(context, proof.team.subject.employmentId); await page.getByTestId('open-leave-on-behalf').click()
  await timeNativeLeaveForm(page, policy, proof.date, proof.date, 'R34合成真实原生差旅请假预览')
  await expect(page.getByTestId('leave-preview-fresh')).toBeVisible(); await expect(page.getByTestId('leave-submit')).toBeDisabled()
  const preview = await page.getByTestId('leave-request-drawer').innerText(); const unchanged = hash(before) === hash(await timeOwned(context, proof.team.subject.employmentId))
  timeNativeDone(record, { history, explicitSubjectEmploymentId: proof.team.subject.employmentId, inclusiveDate: proof.date, preview, submitDisabled: await page.getByTestId('leave-submit').isDisabled(), unchanged, APIStaleSubmit: proof.stale }, history.passed === true && /出差|差旅/.test(preview) && /冲突|阻断|不能提交/.test(preview) && await page.getByTestId('leave-submit').isDisabled() && unchanged)
})
async function timeNativeInput(locator: Locator, value: string): Promise<void> {
  const direct = await locator.evaluate(element => ['INPUT', 'TEXTAREA'].includes(element.tagName))
  const input = direct ? locator : locator.locator('input,textarea').first()
  await expect(input).toBeVisible(); await input.fill(value); await input.press('Tab')
}
register(['BUG-0207', 'BUG-0208'], async (context, record) => {
  const proof = timeProof(context, record); const history = await timeNativeLeaveHistory(context, proof)
  if (!proof.leave) return timePrerequisite('KNOWN_REVOKED_NATIVE_LEAVE_REQUIRED')
  const row = history.page.getByTestId('leave-request-' + proof.leave.caseId); await expect(row).toBeVisible()
  const text = await row.innerText(); const revokeCount = await row.getByTestId('leave-revoke-' + proof.leave.caseId).count()
  timeNativeDone(record, { subjectEmploymentId: proof.team.subject.employmentId, caseId: proof.leave.caseId, historyIds: history.ids, expected: history.expected, row: text, revokeCount }, hash(history.ids) === hash(history.expected) && /销假|撤销/.test(text) && revokeCount === 0)
})
register(['BUG-0172'], async (context, record) => {
  const proof = timeProof(context, record); const active = await timeNativeLeaveHistory(context, proof)
  if (!proof.leave || !proof.policy) return timePrerequisite('KNOWN_ACTIVE_NATIVE_LEAVE_REQUIRED')
  const row = active.page.getByTestId('leave-request-' + proof.leave.caseId); await expect(row).toBeVisible()
  await active.page.getByTestId('open-leave-on-behalf').click()
  const drawer = active.page.getByTestId('leave-request-drawer'); await expect(drawer).toBeVisible()
  const subject = await drawer.innerText(); const activeSelected = (await active.page.getByTestId('leave-on-behalf-subject').innerText()).includes(proof.team.subject.employeeNo) && subject.includes('申请主体为已选择员工')
  await drawer.getByRole('button', { name: '取消', exact: true }).click()
  const negative: Evidence[] = []
  for (const kind of ['archived', 'terminated']) {
    const employee = proof[kind] as SyntheticEmployee; const before = await timeOwned(context, employee.employmentId)
    const picker = active.page.getByTestId('leave-on-behalf-subject'); await picker.hover()
    const clear = picker.locator('.el-select__clear'); await expect(clear).toBeVisible(); await clear.click()
    await active.page.getByTestId('leave-subject-submit').click(); await settle(active.page)
    const input = picker.getByRole('combobox'); await input.click(); await input.fill(employee.employeeNo); await settle(active.page)
    const option = active.page.getByTestId('employee-option-' + employee.employmentId)
    if (await option.count() === 0 || await option.getAttribute('aria-disabled') === 'true') {
      await input.press('Escape')
      negative.push({ kind, employmentId: employee.employmentId, directorySelectable: false, entryDisabled: await active.page.getByTestId('open-leave-on-behalf').isDisabled(), unchanged: hash(before) === hash(await timeOwned(context, employee.employmentId)) })
      continue
    }
    await option.click(); await active.page.getByTestId('leave-subject-submit').click(); await settle(active.page)
    await active.page.getByTestId('open-leave-on-behalf').click(); await expect(drawer).toBeVisible()
    const target = shiftDate(proof.date, -1)
    const preview = active.page.waitForResponse(response => new URL(response.url()).pathname === '/v1/time/leave/preview' && response.request().method() === 'POST' && response.request().postDataJSON()?.employment_id === employee.employmentId && response.request().postDataJSON()?.startDate === target && response.request().postDataJSON()?.endDate === target); void preview.catch(() => undefined);
    await timeNativeLeaveForm(active.page, proof.policy, target, target, 'R34合成非活动主体管理登记')
    const response = await preview; const raw = await response.json() as Record<string, unknown>
    await expect(active.page.getByTestId('leave-submit-error')).toBeVisible(); await expect(active.page.getByTestId('leave-submit')).toBeDisabled()
    negative.push({ kind, employmentId: employee.employmentId, directorySelectable: true, status: response.status(), reason: reasonOf({ status: response.status(), body: raw }), entryDisabled: await active.page.getByTestId('leave-submit').isDisabled(), message: await active.page.getByTestId('leave-submit-error').innerText(), unchanged: hash(before) === hash(await timeOwned(context, employee.employmentId)) })
    await drawer.getByRole('button', { name: '取消', exact: true }).click()
  }
  timeNativeDone(record, { selectedActiveEmploymentId: proof.team.subject.employmentId, activeCaseId: proof.leave.caseId, activeRow: proof.leave.caseId, explicitDrawerSubject: subject, inactive: negative, inactiveAPINegatives: proof.negative }, activeSelected && active.ids.includes(proof.leave.caseId) && negative.length === 2 && negative.every(item => item.entryDisabled === true && item.unchanged === true && (item.directorySelectable === false || item.status === (item.kind === 'archived' ? 404 : 422))))
})
register(['BUG-0198'], async (context, record) => {
  const proof = timeProof(context, record); const page = proof.team.operator.page
  await page.goto(context.origin + '/overtime'); await settle(page)
  await timeNativeSubject(page, proof.team.subject, 'overtime-subject', 'overtime-subject-submit')
  const table = page.getByTestId('overtime-ledger-table'); await expect(table).toBeVisible()
  const text = await table.innerText(); const request = proof.overtime as { requestId: number }
  const rows = await context.db.rows('SELECT id, status, confirmed_minutes, policy_version_id, policy_snapshot_json FROM overtime_requests WHERE id = ?', [request.requestId])
  timeNativeDone(record, { subjectEmploymentId: proof.team.subject.employmentId, requestId: request.requestId, row: text, owner: rows, exactPolicyId: proof.policyId }, rows.length === 1 && rows[0]?.status === 'CONFIRMED' && Number(rows[0]?.confirmed_minutes) === 60 && Number(rows[0]?.policy_version_id) === Number(proof.policyId) && text.includes('已确认') && text.includes('60'))
})
async function timeNativeLeaveForm(page: Page, policy: R34LeavePolicy, from: string, to: string, reason: string): Promise<void> {
  await page.getByTestId('leave-start').fill(from); await page.getByTestId('leave-start').press('Enter')
  await page.getByTestId('leave-end').fill(to); await page.getByTestId('leave-end').press('Enter')
  await page.getByTestId('leave-type').getByRole('combobox').click()
  await page.getByRole('option').filter({ hasText: policy.name }).click()
  await page.getByTestId('leave-reason').locator('textarea').fill(reason)
  await settle(page)
}

register(['BUG-0171'], async (context, record) => {
  const proof = timeProof(context, record); const team = proof.team; const policy = proof.policy
  if (!policy) return timePrerequisite('KNOWN_DAY_NATIVE_LEAVE_POLICY_REQUIRED')
  const page = team.operator.page; await page.goto(context.origin + '/leave?tab=calendar'); await settle(page)
  await timeNativeSubject(page, team.subject, 'leave-on-behalf-subject', 'leave-subject-submit')
  const calendar = page.getByRole('region', { name: '假期日历', exact: true }); await expect(calendar).toBeVisible()
  const tags = calendar.locator('.leave-calendar__tag').filter({ hasText: policy.name }); await expect(tags).toHaveCount(0)
  await page.getByTestId('open-leave-on-behalf').click(); await expect(page.getByTestId('leave-request-drawer')).toBeVisible()
  await timeNativeLeaveForm(page, policy, proof.date, proof.date, 'R34合成日历真实登记审批销假')
  await expect(page.getByTestId('leave-preview-fresh')).toBeVisible()
  const posted = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/time/leave/requests/on-behalf' && response.request().method() === 'POST'); void posted.catch(() => undefined);
  await page.getByTestId('leave-submit').click(); const nativeResponse = await posted
  const body = await nativeResponse.json() as Record<string, unknown>; const data = dataOf({ status: nativeResponse.status(), body })
  same(record, 'native-calendar-owning-submit', 'positive_api', 201, nativeResponse.status())
  const caseId = idOf(data, ['case_id', 'caseId']); const leave: R34Leave = { caseId, projectionId: idOf(data, ['projection_id', 'projectionId']), minutes: Number(data.requested_minutes ?? data.requestedMinutes), response: { status: nativeResponse.status(), body }, payload: { employment_id: team.subject.employmentId, leaveTypeCode: policy.code, startDate: proof.date, endDate: proof.date } }
  await settle(page); await expect(tags).toHaveCount(0)
  positiveOrStop(record, 'native-calendar-independent-real-approval', await timeDecide(context, caseId, team.manager), 200)
  await page.getByRole('button', { name: '刷新', exact: true }).first().click(); await settle(page); await expect(tags).toHaveCount(1)
  const approvedTag = await tags.first().getAttribute('title')
  await page.getByTestId('leave-tab-requests').click(); await expect(page.getByTestId('leave-request-' + caseId)).toBeVisible()
  await page.getByTestId('leave-revoke-' + caseId).click(); const dialog = page.getByTestId('leave-cancel-dialog'); await expect(dialog).toBeVisible()
  await dialog.getByTestId('leave-cancel-reason').locator('textarea').fill('R34合成日历真实销假理由')
  const revoked = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/time/leave/requests/' + caseId + '/revoke' && response.request().method() === 'POST'); void revoked.catch(() => undefined);
  await dialog.getByTestId('leave-cancel-confirm').click(); const reversal = await revoked
  same(record, 'native-calendar-owning-revoke', 'positive_api', 200, reversal.status())
  await settle(page)
  const card = page.getByTestId('leave-balance-' + policy.code); await expect(card).toBeVisible()
  const available = await card.locator('.leave-balance-card__available strong').innerText(); const balance = await card.innerText()
  await page.getByTestId('leave-ledger-type').getByRole('combobox').click(); await page.getByRole('option').filter({ hasText: policy.name }).click(); await settle(page)
  const closing = await page.getByTestId('leave-ledger-closing').innerText(); const ledgerDate = await page.getByTestId('leave-ledger-as-of').innerText()
  const zeroBalance = /^0(?:[.,]0+)?(?:\s|天|分钟|小时|$)/.test(available.trim()) && /^0(?:[.,]0+)?(?:\s|天|分钟|小时|$)/.test(closing.trim()) && balance.includes(proof.date) && ledgerDate.includes(proof.date)
  record.check('native-balance-ledger-exact', 'browser', 'Actual selected DAY card and signed ledger both show0 at the same company business date after native revoke', { policyCode: policy.code, available, closing, balance, ledgerDate }, zeroBalance)
  await page.getByTestId('leave-tab-calendar').click(); await expect(tags).toHaveCount(0)
  await timeNativeSubject(page, team.managerEmployee, 'leave-on-behalf-subject', 'leave-subject-submit'); await expect(tags).toHaveCount(0)
  const nativeLedger = await context.db.rows('SELECT account, quantity_minutes FROM leave_ledger_entries WHERE case_id = ? ORDER BY id', [caseId])
  const historicalDate = String(proof.historicalDate); const period = String(proof.period)
  positiveOrStop(record, 'revoked-leave-real-attendance-correction', await timeAttendance(context, team, historicalDate), [200, 201])
  const attendance = await team.operator.api('GET', '/v1/time/attendance/' + team.subject.employmentId + '?from=' + historicalDate + '&to=' + historicalDate)
  const day = listOf(attendance).find(item => item.business_date === historicalDate)
  record.check('attendance-effective-zero', 'downstream', 'Actual attendance after historical leave revocation has positive worked time and zero leave-caused absence', { status: attendance.status, day, historicalCaseId: (proof.historicalLeave as R34Leave).caseId }, attendance.status === 200 && day !== undefined && Number(day.worked_minutes) > 0 && Number(day.absence_minutes) === 0)
  const payroll = await payTalentPayrollFixture(context, '0171', { employee: team.subject, period, noOvertime: false })
  const locked = await payroll.preparer.api('POST', '/v1/payroll/runs/' + payroll.runId + '/lock-inputs', {}, idempotency('time-leave-payroll-lock'))
  positiveOrStop(record, 'leave-revocation-real-payroll-lock', locked, 200)
  const inputs = await payroll.preparer.api('GET', '/v1/payroll/runs/' + payroll.runId + '/inputs')
  const snapshots = listOf(inputs).filter(row => Number(row.employment_id) === team.subject.employmentId && timeJson(row.payload).attendance !== undefined)
  const facts = await context.db.rows('SELECT business_date, source_type, paid_leave_minutes, partial_leave_minutes, unpaid_leave_minutes, overtime_pay_minutes FROM time_payroll_fact_rows WHERE employment_id = ? AND fact_version_id IN (SELECT id FROM time_payroll_fact_versions WHERE period = ? AND status = ?) ORDER BY id', [team.subject.employmentId, period, 'CLOSED'])
  const exact = snapshots.map(row => ({ type: row.snapshot_type, attendance: timeJson(timeJson(row.payload).attendance), sourceHash: row.source_hash }))
  record.check('payroll-leave-input-zero', 'downstream', 'Locked real Payroll input with closed positive Time fact source has exact net leave0 for all treatments', { status: inputs.status, runId: payroll.runId, period, snapshots: exact, facts }, inputs.status === 200 && snapshots.length > 0 && facts.length > 0 && facts.some(row => Number(row.overtime_pay_minutes) === 60) && facts.every(row => Number(row.paid_leave_minutes) === 0 && Number(row.partial_leave_minutes) === 0 && Number(row.unpaid_leave_minutes) === 0) && exact.every(row => Number(row.attendance.paid_leave_minutes) === 0 && Number(row.attendance.partial_leave_minutes) === 0 && Number(row.attendance.unpaid_leave_minutes) === 0 && row.attendance.source_type === 'time_closed_fact' && Number(row.attendance.fact_version_id) > 0 && typeof row.attendance.source_hash === 'string' && row.attendance.source_hash.length === 64))
  context.fixtures['time_native_' + record.value.recipe_id] = { synthetic: true, subjectEmploymentId: team.subject.employmentId, nativeCaseId: caseId, projectionId: leave.projectionId, businessDate: proof.date, managerUserId: team.manager.identity, historicalCaseId: (proof.historicalLeave as R34Leave).caseId, payrollRunId: payroll.runId, period, paths: ['/leave?tab=calendar', '/workflow/cases/' + caseId, '/payroll/runs/' + payroll.runId] }
  timeNativeDone(record, { nativeCaseId: caseId, subjectEmploymentId: team.subject.employmentId, nativeSubmit: nativeResponse.status(), approvedTag, nativeRevoke: reversal.status(), balance: { available, closing, ledgerDate }, switchedSubject: team.managerEmployee.employmentId, tagsAfterSwitch: await tags.count(), ledger: nativeLedger, payrollRunId: payroll.runId }, nativeResponse.status() === 201 && reversal.status() === 200 && zeroBalance && approvedTag?.includes(proof.date) === true && await tags.count() === 0 && nativeLedger.filter(row => ['CONSUME', 'REVERSE'].includes(String(row.account))).reduce((sum, row) => sum + Number(row.quantity_minutes), 0) === 0)
})
register(['BUG-0201'], async (context, record) => {
  const proof = timeProof(context, record); const team = proof.team; const trip = proof.travel
  if (!trip) return timePrerequisite('REAL_FUTURE_NATIVE_TRAVEL_TASK_REQUIRED')
  const task = await timeTask(context, trip.caseId, team.manager)
  const page = team.manager.page; await page.goto(context.origin + '/travel?tab=approval'); await settle(page)
  const row = page.getByTestId('travel-approval-row-' + trip.travelId); await expect(row).toBeVisible()
  const before = await row.innerText(); await page.getByTestId('travel-approve-start-' + trip.travelId).click()
  await page.getByTestId('travel-decision-comment-' + trip.travelId).locator('textarea').fill('R34合成未来真实主管任务原生审批')
  const posted = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/travel/requests/' + trip.travelId + '/approve' && response.request().method() === 'POST'); void posted.catch(() => undefined);
  await page.getByTestId('travel-approve-' + trip.travelId).click(); const decision = await posted
  same(record, 'future-native-facade-approved', 'positive_api', 200, decision.status())
  await settle(page); await expect(row).toHaveCount(0)
  const owner = await timeTripOwner(context, trip.travelId); const decisions = await context.db.rows('SELECT actor_user_id, actor_snapshot_json FROM decisions WHERE case_id = ? ORDER BY id', [trip.caseId])
  const queue = await team.manager.api('GET', '/v1/travel/requests?view=my_approvals&page_size=100')
  const pending = await context.db.count('workflow_tasks', 'case_id = ? AND status = ?', [trip.caseId, 'PENDING'])
  await page.goto(context.origin + '/overtime'); await settle(page)
  const overtime = await page.getByTestId('overtime-ledger-table').innerText()
  const current = await team.manager.api('GET', '/v1/time/overtime/requests?view=team&as_of=' + proof.today + '&page_size=100')
  const snapshot = timeJson(decisions[0]?.actor_snapshot_json)
  context.fixtures['time_native_' + record.value.recipe_id] = { synthetic: true, subjectEmploymentId: team.subject.employmentId, actorUserId: team.manager.identity, caseId: trip.caseId, travelId: trip.travelId, taskId: task.taskId, businessDate: trip.payload.from_date, paths: ['/travel?tab=approval', '/workflow/cases/' + trip.caseId, '/overtime'] }
  timeNativeDone(record, { travelId: trip.travelId, caseId: trip.caseId, subjectEmploymentId: team.subject.employmentId, actorUserId: team.manager.identity, directTask: task, before, status: decision.status(), owner, decisions, pendingTasks: pending, queueAfter: listOf(queue).map(item => item.travel_id), todayTeam: { status: current.status, total: dataOf(current).total, text: overtime } }, decision.status() === 200 && decisions.length === 1 && Number(decisions[0]?.actor_user_id) === team.manager.identity && snapshot.admin_override !== true && pending === 0 && queue.status === 200 && !listOf(queue).some(item => Number(item.travel_id) === trip.travelId) && (owner.trip as Evidence[])[0]?.status === 'APPROVED' && (owner.links as Evidence[]).filter(item => item.status === 'ACTIVE').length === 1 && current.status === 200 && Number(dataOf(current).total) === 0)
})

register(['BUG-0202'], async (context, record) => {
  const proof = timeProof(context, record); const trip = proof.travel; const actor = proof.overrideActor as NativeSession
  if (!trip || !actor) return timePrerequisite('LAWFUL_NATIVE_OVERRIDE_CASE_REQUIRED')
  const read = await actor.api('GET', '/v1/cases/' + trip.caseId); const decisionContext = timeJson(dataOf(read).decision_context)
  if (read.status !== 200 || decisionContext.can_decide !== true || decisionContext.requires_reason !== true) return timePrerequisite('LAWFUL_NATIVE_OVERRIDE_CONTEXT_REQUIRED')
  const before = await timeOwned(context, proof.team.subject.employmentId); const page = actor.page
  await page.goto(context.origin + '/workflow/cases/' + trip.caseId); await settle(page)
  await expect(page.getByTestId('workflow-decision-context')).toBeVisible(); await expect(page.getByTestId('workflow-admin-override-reason')).toBeVisible()
  await page.getByTestId('workflow-decision-approve').click()
  await page.getByTestId('workflow-decision-comment').locator('textarea').fill('R34合成真实原生管理覆核')
  const reason = page.getByTestId('workflow-admin-override-reason').locator('textarea')
  await reason.fill('短'); await expect(page.getByTestId('workflow-decision-submit')).toBeDisabled()
  const short = { submitDisabled: await page.getByTestId('workflow-decision-submit').isDisabled(), unchanged: hash(before) === hash(await timeOwned(context, proof.team.subject.employmentId)) }
  const exactReason = String(proof.reason) + '原生页面'; await reason.fill(exactReason)
  await expect(page.getByTestId('workflow-decision-submit')).toBeEnabled()
  const posted = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/cases/' + trip.caseId + '/decisions' && response.request().method() === 'POST'); void posted.catch(() => undefined);
  await page.getByTestId('workflow-decision-submit').click(); const response = await posted
  same(record, 'native-admin-override-positive', 'positive_api', 200, response.status())
  await settle(page)
  const decisions = await context.db.rows('SELECT actor_user_id, action, actor_snapshot_json FROM decisions WHERE case_id = ? ORDER BY id', [trip.caseId]); const snapshot = timeJson(decisions[0]?.actor_snapshot_json)
  const audit = await context.db.rows('SELECT actor_user_id, metadata_json FROM audit_events WHERE aggregate_type = ? AND aggregate_id = ? AND action = ? ORDER BY id', ['case', String(trip.caseId), 'workflow.decision.admin_override'])
  const timeline = await page.getByTestId('workflow-timeline').innerText(); const override = await page.getByTestId('workflow-timeline-override').innerText()
  context.fixtures['time_native_' + record.value.recipe_id] = { synthetic: true, subjectEmploymentId: proof.team.subject.employmentId, actorUserId: actor.identity, caseId: trip.caseId, travelId: trip.travelId, exactReason, paths: ['/workflow/cases/' + trip.caseId] }
  timeNativeDone(record, { caseId: trip.caseId, actorUserId: actor.identity, context: decisionContext, short, exactReason, status: response.status(), decisions, audit, timeline, override }, short.submitDisabled && short.unchanged && response.status() === 200 && decisions.length === 1 && Number(decisions[0]?.actor_user_id) === actor.identity && snapshot.admin_override === true && snapshot.admin_override_reason === exactReason && audit.length === 1 && timeJson(audit[0]?.metadata_json).reason === exactReason && override.includes(exactReason) && /管理|覆盖/.test(timeline))
})

register(['BUG-0186'], async (context, record) => {
  const proof = timeProof(context, record); const team = proof.team; const policy = proof.policy
  if (!team.boss || !policy) return timePrerequisite('REAL_NATIVE_MANAGER_ABSENCE_CHAIN_REQUIRED')
  const trip = await timeTravel(context, team, proof.date); const task = await timeTask(context, trip.caseId, team.manager)
  const leave = await timeLeave(context, team, policy, proof.date, proof.date, true, team.managerEmployee, team.boss)
  let restored = false
  try {
    const read = await team.manager.api('GET', '/v1/cases/' + trip.caseId); const decisionContext = timeJson(dataOf(read).decision_context)
    if (read.status !== 200 || decisionContext.can_decide !== false) return timePrerequisite('INELIGIBLE_NATIVE_CONTEXT_MUST_BE_READABLE')
    const page = team.manager.page; const before = await timeOwned(context, team.subject.employmentId)
    await page.goto(context.origin + '/workflow/cases/' + trip.caseId); await settle(page)
    await expect(page.getByTestId('workflow-readonly')).toBeVisible(); await expect(page.getByTestId('workflow-decision-approve')).toHaveCount(0)
    const absent = { read: read.status, context: decisionContext, readonly: await page.getByTestId('workflow-readonly').innerText(), approveControls: await page.getByTestId('workflow-decision-approve').count(), unchanged: hash(before) === hash(await timeOwned(context, team.subject.employmentId)) }
    const revoke = await timeRevoke(team, leave); positiveOrStop(record, 'native-assignee-absence-official-recovery', revoke, 200); restored = true
    await page.reload(); await settle(page); await expect(page.getByTestId('workflow-decision-context')).toBeVisible()
    await page.getByTestId('workflow-decision-approve').click(); await page.getByTestId('workflow-decision-comment').locator('textarea').fill('R34合成主管恢复资格后的真实原生决定')
    const posted = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/cases/' + trip.caseId + '/decisions' && response.request().method() === 'POST'); void posted.catch(() => undefined);
    await page.getByTestId('workflow-decision-submit').click(); const response = await posted
    same(record, 'native-assignee-valid-positive', 'positive_api', 200, response.status())
    await settle(page)
    const decisions = await context.db.rows('SELECT actor_user_id, actor_snapshot_json FROM decisions WHERE case_id = ? ORDER BY id', [trip.caseId]); const snapshot = timeJson(decisions[0]?.actor_snapshot_json)
    const pending = await context.db.count('workflow_tasks', 'case_id = ? AND status = ?', [trip.caseId, 'PENDING'])
    const owner = await timeTripOwner(context, trip.travelId)
    context.fixtures['time_native_' + record.value.recipe_id] = { synthetic: true, subjectEmploymentId: team.subject.employmentId, actorUserId: team.manager.identity, principalEmploymentId: team.managerEmployee.employmentId, caseId: trip.caseId, travelId: trip.travelId, leaveCaseId: leave.caseId, taskId: task.taskId, businessDate: proof.date, paths: ['/workflow/cases/' + trip.caseId, '/leave'] }
    timeNativeDone(record, { caseId: trip.caseId, task, managerAbsenceCaseId: leave.caseId, absent, recovery: revoke.status, status: response.status(), decisions, pending, owner, effect: await page.getByTestId('workflow-effect-status').innerText() }, absent.approveControls === 0 && absent.unchanged && response.status() === 200 && decisions.length === 1 && Number(decisions[0]?.actor_user_id) === team.manager.identity && snapshot.admin_override !== true && pending === 0 && (owner.trip as Evidence[])[0]?.status === 'APPROVED')
  } finally {
    if (!restored) {
      const recovered = await timeRevoke(team, leave)
      if (recovered.status !== 200) record.block('NATIVE_MANAGER_ABSENCE_CLEANUP_REQUIRED')
    }
  }
})
/* R34 TIME END */

/* R34 PEOPLE LIFECYCLE START */
function r34FixtureFailure(code: string): never { throw new harness.Prerequisite(code) }
async function r34PeopleOperator(context: ProbeContext): Promise<NativeSession> {
  return context.memo('r34-people-operator', async () => {
    const retryRole = await r34CreateRole(context, 'people_retry', { pages: ['workflow'], capabilities: [{ ...r34Grant('workflow.case.admin', 'COMPANY', 'P1_INTERNAL'), anchor_mode: 'FIXED' }, { ...r34Grant('workflow.case.read', 'COMPANY', 'P1_INTERNAL'), anchor_mode: 'FIXED' }], ui_permissions: [] })
    const actor = await provisionActor(context, 'r34_people_operator', ['HR_ADMIN', retryRole])
    context.fixtures['actor_r34_people_operator'] = { ...context.fixtures['actor_r34_people_operator'], actorLabel: 'r34_people_operator', actorUserId: actor.identity, auth: actor.authProvenance }
    return actor
  })
}
function r34RequireOwner(response: ApiResponse, statuses = [200, 201, 202]): ApiResponse {
  if (!statuses.includes(response.status)) r34FixtureFailure('R34_OWNING_FIXTURE_REQUIRED')
  return response
}
async function r34NamedEmployee(context: ProbeContext, label: string): Promise<SyntheticEmployee> {
  const employee = await context.employee(label)
  context.fixtures[label] = { ...employee }
  return employee
}
async function r34ApproveCase(context: ProbeContext, caseId: number): Promise<ApiResponse> {
  const actor = await context.session('hr')
  const tasks = await context.db.rows('SELECT id, case_id, assignee_user_id, status FROM workflow_tasks WHERE case_id = ? AND status = ? ORDER BY id', [caseId, 'PENDING'])
  const task = tasks.find(row => Number(row.assignee_user_id) === actor.identity)
  if (!task) r34FixtureFailure('R34_INDEPENDENT_ACTUAL_APPROVER_TASK_REQUIRED')
  const queue = r34RequireOwner(await actor.api('GET', '/v1/tasks/my'), [200])
  if (!listOf(queue).some(row => Number(row.id ?? row.task_id) === Number(task.id))) r34FixtureFailure('R34_REAL_APPROVER_INBOX_REQUIRED')
  r34RequireOwner(await actor.api('GET', '/v1/cases/' + caseId), [200])
  return r34RequireOwner(await actor.api('POST', '/v1/cases/' + caseId + '/decisions', { action: 'APPROVE', comment: 'R34独立真实人事审批' }, idempotency('r34-case-decision')), [200])
}
type R34ChecklistCommand = { taskId: number; key: string; payload: Evidence; responseStatus: number; responseData: Evidence; provenance?: Evidence }
async function r34ResolveChecklist(context: ProbeContext, caseId: number): Promise<Evidence[]> {
  const actor = await r34PeopleOperator(context)
  const commands = await context.memo('r34-checklist-commands:' + caseId, async (): Promise<R34ChecklistCommand[]> => [])
  context.fixtures['r34_checklist_' + caseId] = { synthetic: true, caseId, actorLabel: 'r34_people_operator', actorUserId: actor.identity, commands, path: '/hr/movements/' + caseId }
  const tasks = await context.db.rows('SELECT id, task_code, required, status FROM lifecycle_tasks WHERE case_id = ? ORDER BY id', [caseId])
  for (const task of tasks.filter(row => row.status === 'PENDING')) {
    const payload: Evidence = { status: Number(task.required) ? 'DONE' : 'WAIVED', ...(Number(task.required) ? {} : { waiver_reason: 'R34合成可选任务有理由豁免' }) }
    const key = idempotency('r34-checklist'); const response = r34RequireOwner(await actor.api('PATCH', '/v1/onboarding-tasks/' + task.id, payload, key), [200])
    commands.push({ taskId: Number(task.id), key, payload, responseStatus: response.status, responseData: dataOf(response), provenance: response.provenance })
  }
  return context.db.rows('SELECT id, task_code, required, status, completed_at, completed_by_user_id, waiver_reason FROM lifecycle_tasks WHERE case_id = ? ORDER BY id', [caseId])
}
async function r34ResolvedOffboarding(context: ProbeContext, employee: SyntheticEmployee, label: string, lastWorkingDate?: string): Promise<{ caseId: number; effectId: number; created: ApiResponse; decision: ApiResponse; tasks: Evidence[] }> {
  const actor = await r34PeopleOperator(context)
  const created = r34RequireOwner(await actor.api('POST', '/v1/lifecycle/offboardings', { employment_id: employee.employmentId, last_working_date: lastWorkingDate ?? await context.today(), termination_type: 'RESIGNATION', reason_code: 'R34_SYNTHETIC', final_payroll_required: false, final_payroll_waiver_reason: 'R34仅合成验收无应付工资', submit: true }, idempotency('r34-offboard-' + label)))
  const caseId = idOf(dataOf(created), ['case_id'])
  const tasks = await r34ResolveChecklist(context, caseId)
  const decision = await r34ApproveCase(context, caseId)
  const effects = await context.db.rows('SELECT id, status, failure_reason FROM effects WHERE case_id = ? ORDER BY id', [caseId])
  const owner = await context.db.rows('SELECT id, status, valid_to, termination_date FROM employments WHERE id = ?', [employee.employmentId])
  if (effects.length !== 1 || effects[0]?.status !== 'APPLIED' || owner[0]?.status !== 'TERMINATED') r34FixtureFailure('R34_OFFBOARD_OWNER_APPLIED_REQUIRED')
  context.fixtures[label + '_offboard'] = { synthetic: true, employmentId: employee.employmentId, caseId, effectId: Number(effects[0].id), actorLabel: 'r34_people_operator', actorUserId: actor.identity, path: '/hr/movements/' + caseId, created: created.provenance, decision: decision.provenance }
  return { caseId, effectId: Number(effects[0].id), created, decision, tasks }
}
type R34ContractFixture = { employee: SyntheticEmployee; contract: OwnerFixture; from: string; to: string; activation?: ApiResponse }
async function r34ContractFixture(context: ProbeContext, label: string, options: { from?: string; to?: string; salaryMinor?: number; activate?: boolean } = {}): Promise<R34ContractFixture> {
  return context.memo('r34-contract:' + label, async () => {
    await r34PeopleOperator(context)
    const today = await context.today()
    const from = options.from ?? today; const to = options.to ?? shiftDate(today, 90)
    let employee: SyntheticEmployee
    if (from < today) {
      const person = await context.create('/v1/persons', { legal_name: '合成合同人员 ' + context.tag + '_' + label }, ['id'], 'r34_people_operator')
      const employment = await context.create('/v1/employments', { person_id: person.id, employee_no: context.tag + '_c_' + label, employment_type: 'FULL_TIME', valid_from: from, hire_date: from, seniority_start_date: from }, ['employment_id'], 'r34_people_operator')
      employee = { synthetic: true, personId: person.id, employmentId: employment.id, employeeNo: String(employment.payload.employee_no), date: from }
    } else employee = await r34NamedEmployee(context, 'r34_contract_' + label)
    const contract = await context.create('/v1/employments/' + employee.employmentId + '/contracts', { contract_no: context.tag + '_C_' + label, contract_type: 'FIXED_TERM', start_date: from, end_date: to, status: 'DRAFT', work_location: '合成合同地点', signed_on: today, terms_summary: 'R34合成约定条款', reason: 'R34合成合同登记' }, ['id'], 'r34_people_operator')
    let activation: ApiResponse | undefined
    if (options.activate !== false) {
      const actor = await r34PeopleOperator(context)
      activation = r34RequireOwner(await actor.api('POST', '/v1/employment-contracts/' + contract.id + '/activate', { effective_from: from, reason: 'R34合成合同激活', agreed_salary_cents: options.salaryMinor ?? 123456, agreed_currency: 'CNY' }, idempotency('r34-contract-activate')), [200])
    }
    context.fixtures['contract_' + label] = { synthetic: true, employmentId: employee.employmentId, contractId: contract.id, from, to, actorLabel: 'r34_people_operator', path: '/hr/contracts/' + contract.id + '?employment_id=' + employee.employmentId, creation: contract.response.provenance, activation: activation?.provenance }
    return { employee, contract, from, to, activation }
  })
}
async function r34FeatureProof(_context: ProbeContext, record: RecipeRecord, name: string, proofKey: string, expectedMethod: string): Promise<void> {
  const proofs = manifest?.feature_proofs as Record<string, Evidence> | undefined
  const proof = proofs?.[proofKey]
  record.require(name)
  const source = typeof proof?.source === 'string' ? proof.source : ''
  const currentHash = source ? createHash('sha256').update(readFileSync(resolve(process.cwd(), '..', source))).digest('hex') : null
  record.check(name, 'owner_db', { currentRun: manifest?.run_id, exit: 0, method: expectedMethod, currentSource: true, actualAssertions: true }, proof ?? { result: 'NOT RUN' }, Boolean(proof) && proof?.run_id === manifest?.run_id && proof?.exit === 0 && proof?.method === expectedMethod && proof?.source_sha256 === currentHash && Number(proof?.tests) > 0 && Number(proof?.assertions) > 0 && typeof proof?.log_sha256 === 'string')
  if (!proof) record.pending('R34_CURRENT_EXECUTED_FEATURE_PROOF_NOT_RUN', expectedMethod)
}
const r34PeopleRequirements: Record<string, string[]> = {
  'BUG-0013/1': ['onboarding-manager-positive', 'onboarding-manager-exact', 'onboarding-null-valid', 'onboarding-invalid-zero', 'leave-real-manager-decision', 'leave-missing-manager-zero', 'employee-account-independent', 'native-onboarding-manager-reopen', 'native-onboarding-leave-balance', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0029/1': ['legacy-transfer-gone', 'legacy-transfer-zero', 'transfer-pending-zero', 'transfer-approved-owner', 'transfer-old-history-stable', 'transfer-forbidden-zero', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0165/1': ['offboard-catalog-persisted', 'offboard-forged-unresolved', 'offboard-unresolved-failed', 'offboard-completed-applied', 'offboard-retry-once', 'offboard-account-revoked', 'offboard-missing-task-feature', 'native-offboard-unresolved-failed', 'native-offboard-checklist-resolved', 'native-offboard-retry-applied', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0168/1': ['key-readiness', 'encrypted-person-created', 'encrypted-owner-no-plaintext', 'pii-ceiling', 'encrypted-account-independent', 'person-forbidden-zero', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0170/1': ['candidate-page-one', 'candidate-page-two', 'candidate-filter-exact', 'candidate-invalid-zero', 'candidate-forbidden', 'candidate-read-zero-write', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0177/1': ['expired-contract-read', 'expired-actions-hidden', 'expired-commands-refused', 'expired-history-stable', 'active-contract-amend-positive', 'contract-audit-exact', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0178/1': ['pending-state-exact', 'pending-activation-accessible', 'pending-actions-refused', 'pending-subject-scope', 'pending-history-exact', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0179/1': ['activation-positive', 'activation-same-key-stable', 'activation-new-key-stable', 'activation-conflict-zero', 'activation-current-positive', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0180/1': ['template-high-published', 'template-low-refused', 'template-low-zero-owner', 'template-high-next-positive', 'template-audit-exact', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0181/1': ['template-two-versions', 'template-old-archive-audit', 'template-new-publish-audit', 'template-replay-stable', 'template-forbidden-zero', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0182/1': ['contract-export-all-rows', 'contract-export-audit-rows', 'contract-export-scope', 'contract-export-field-ceiling', 'contract-export-failure-feature', 'contract-export-read-stable', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0183/1': ['education-missing-date-zero', 'education-future-retirement-positive', 'education-before-date-visible', 'education-boundary-feature', 'education-retirement-audit', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0192/1': ['assignment-invalid-position-zero', 'assignment-valid-position', 'assignment-owner-exact', 'assignment-zero-invalid-audit', 'native-position-compact-selected', 'native-assignment-picker-zero', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0194/1': ['assignment-invalid-org-zero', 'assignment-valid-org', 'assignment-owner-exact', 'assignment-zero-invalid-audit', 'native-org-compact-selected', 'native-assignment-picker-zero', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0195/1': ['secondment-invalid-host-zero', 'secondment-valid-host', 'secondment-owner-exact', 'secondment-original-primary-stable', 'secondment-zero-invalid-audit', 'secondment-window-return', 'native-host-compact-selected', 'native-secondment-history-exact', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0197/1': ['checklist-terminal-positive', 'checklist-original-key-replay', 'checklist-new-key-refused', 'checklist-terminal-owner-stable', 'checklist-terminal-audit-stable', 'native-checklist-terminal-exact', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0212/1': ['document-scope-positive', 'document-outside-three-paths', 'document-tampered-refused', 'document-negative-zero-bytes-audit', 'document-revoked-same-user-fresh', 'document-revoked-signed-refused', 'document-revoked-zero-bytes-audit', 'document-owner-stable', 'native-document-scope-revoked', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0213/1': ['assignment-null-projection', 'assignment-policy-hidden-projection', 'assignment-visible-projection', 'assignment-outside-refused', 'assignment-read-zero-owner', 'native-assignment-three-states', 'people-native-evidence', 'original-browser-criterion'],
  'BUG-0214/1': ['change-retired-draft-refused', 'change-retired-submit-refused', 'change-approved-failed', 'change-projection-sync-terminal', 'change-retry-escalation', 'change-owner-history-stable', 'change-healthy-approved-applied', 'change-healthy-version-once', 'change-healthy-audit-once', 'native-change-terminal-states-exact', 'people-native-evidence', 'original-browser-criterion'],
}
for (const [recipeId, names] of Object.entries(r34PeopleRequirements)) registerAcceptance([recipeId], { required_names: names, required_layers: ['positive_api', 'negative_api', 'owner_db', 'downstream', 'browser'], required_native: true, required_mcp: true, applicability_basis: 'Approved R34 original People/Lifecycle/Recruitment trigger, independent owner facts and mounted management page; MCP is separately executed.' })

function r34PeopleApi(ids: string[], executor: RecipeExecutor): void {
  registerApi(ids, async (context, record) => { const requirements = r34PeopleRequirements[record.value.recipe_id]; if (!requirements) r34FixtureFailure('R34_PEOPLE_ACCEPTANCE_REQUIRED'); record.require(...requirements); await r34PeopleOperator(context); await executor(context, record) })
}
async function r34PeopleDenied(context: ProbeContext, label = 'people_denied'): Promise<NativeSession> { return provisionActor(context, label, ['AUDITOR']) }
async function r34PeopleSnapshot(context: ProbeContext, employmentId: number): Promise<Evidence> {
  return { assignments: await context.db.rows('SELECT * FROM assignments WHERE employment_id = ? ORDER BY id', [employmentId]), terms: await context.db.rows('SELECT * FROM employment_terms WHERE employment_id = ? ORDER BY id', [employmentId]), payroll: await context.db.rows('SELECT * FROM payslips WHERE employment_id = ? ORDER BY id', [employmentId]) }
}
async function r34ContractHistory(context: ProbeContext, id: number): Promise<Evidence[]> { return context.db.rows('SELECT * FROM employment_contract_versions WHERE contract_id = ? ORDER BY id', [id]) }
function r34Actions(data: Evidence): string[] { return Array.isArray(data.allowed_actions) ? data.allowed_actions.map(item => typeof item === 'string' ? item : String((item as Evidence).code ?? (item as Evidence).action ?? '')) : [] }
function r34Json(value: unknown): Evidence {
  if (typeof value === 'string') { try { const parsed: unknown = JSON.parse(value); return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Evidence : {} } catch { return {} } }
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Evidence : {}
}
async function r34Onboard(context: ProbeContext, label: string, orgId: number, positionId: number, managerEmploymentId: number | null): Promise<{ employee: SyntheticEmployee; created: ApiResponse; decision: ApiResponse; caseId: number }> {
  const admin = await r34PeopleOperator(context); const date = await context.today(); const employeeNo = (context.tag + '_on_' + label).slice(0, 64)
  const payload = { person: { given_name: '合成入职', family_name: label }, employment: { employee_no: employeeNo, hire_date: date, employment_type: 'FULL_TIME' }, assignment: { org_unit_id: orgId, position_id: positionId, manager_employment_id: managerEmploymentId, valid_from: date }, terms: { salary_minor: 123456, currency: 'CNY', work_location: '合成入职地点', work_schedule: '5x8', effective_from: date } }
  const created = r34RequireOwner(await admin.api('POST', '/v1/employees/onboard', payload, idempotency('r34-onboard-' + label)), [202])
  const caseId = idOf(dataOf(created), ['case_id']); const decision = await r34ApproveCase(context, caseId); await r34ResolveChecklist(context, caseId)
  const rows = await context.db.rows('SELECT id, person_id, employee_no FROM employments WHERE employee_no = ?', [employeeNo])
  if (rows.length !== 1) r34FixtureFailure('R34_ONBOARD_APPLIED_EMPLOYMENT_REQUIRED')
  const employeeRow = rows[0]; if (!employeeRow) r34FixtureFailure('R34_ONBOARDING_EMPLOYEE_ROW_REQUIRED')
  const employee = { synthetic: true, personId: Number(employeeRow.person_id), employmentId: Number(employeeRow.id), employeeNo, date }
  context.fixtures[label] = { ...employee, caseId, actorLabel: 'r34_people_operator', actorUserId: admin.identity, path: '/hr/employees/' + employee.employmentId, created: created.provenance, decision: decision.provenance }
  return { employee, created, decision, caseId }
}
async function r34OnboardingHost(context: ProbeContext, label: string): Promise<{ orgId: number; positionId: number }> {
  return context.memo('r34-onboarding-open-host:' + label, async () => {
    await r34PeopleOperator(context)
    const date = await context.today(); const openEnd = '9999-12-31'
    const org = await context.organization(label + '_onboarding_host', { valid_from: date, valid_to: openEnd })
    const position = await context.create('/v1/positions', { org_unit_id: org.id, code: (context.tag + '_onboarding_' + label).slice(0, 64), title: '合成入职有效宿主 ' + label, status: 'ACTIVE', valid_from: date, valid_to: openEnd }, ['id'], 'r34_people_operator')
    context.fixtures[label + '_onboarding_host'] = { synthetic: true, orgId: org.id, positionId: position.id, from: date, to: openEnd, actorLabel: 'r34_people_operator', created: [org.response.provenance, position.response.provenance] }
    return { orgId: org.id, positionId: position.id }
  })
}

r34PeopleApi(['BUG-0013'], async (context, record) => {
  const team = await timeTeam(context, '0013_manager'); const host = await r34OnboardingHost(context, '0013'); const beforeUsers = await context.db.count('users')
  const selected = await r34Onboard(context, '0013_selected', host.orgId, host.positionId, team.managerEmployee.employmentId)
  positiveOrStop(record, 'onboarding-manager-positive', selected.created, 202)
  const assignments = await context.db.rows('SELECT a.id, a.manager_assignment_id, m.employment_id AS manager_employment_id FROM assignments a LEFT JOIN assignments m ON m.id = a.manager_assignment_id WHERE a.employment_id = ? AND a.is_primary = 1', [selected.employee.employmentId])
  same(record, 'onboarding-manager-exact', 'owner_db', [team.managerEmployee.employmentId], assignments.map(row => Number(row.manager_employment_id)))
  const optional = await r34Onboard(context, '0013_null', host.orgId, host.positionId, null)
  positiveOrStop(record, 'onboarding-null-valid', optional.created, 202)
  const admin = await r34PeopleOperator(context); const badBefore = await context.db.count('cases'); const invalid = await admin.api('POST', '/v1/employees/onboard', { person: { given_name: '合成无效', family_name: '主管' }, employment: { employee_no: context.tag + '_badmanager', hire_date: await context.today(), employment_type: 'FULL_TIME' }, assignment: { org_unit_id: host.orgId, position_id: host.positionId, manager_employment_id: await unusedId(context, 'employments') }, terms: { salary_minor: 123456, currency: 'CNY' } }, idempotency('r34-invalid-manager'))
  record.http('onboarding-invalid-manager-refused', invalid, [404, 422]); same(record, 'onboarding-invalid-zero', 'negative_api', { status: true, cases: badBefore }, { status: [404, 422].includes(invalid.status), cases: await context.db.count('cases') }, invalid.provenance)
  const policy = await timeLeavePolicy(context, '0013'); const date = await timeWorkDate(context, { ...team, subject: selected.employee }, policy)
  const leave = await timeLeave(context, team, policy, date, date, true, selected.employee, team.manager)
  const owner = await context.db.rows('SELECT status FROM cases WHERE id = ?', [leave.caseId]); const effects = await context.db.rows('SELECT status FROM effects WHERE case_id = ?', [leave.caseId])
  same(record, 'leave-real-manager-decision', 'downstream', { case: 'APPROVED', effect: ['APPLIED'] }, { case: owner[0]?.status, effect: effects.map(row => row.status) })
  const before = await timeOwned(context, optional.employee.employmentId); const missing = await admin.api('POST', '/v1/time/leave/requests/on-behalf', { employment_id: optional.employee.employmentId, leaveTypeCode: policy.code, startDate: date, endDate: date, halfDay: false, reason: '合成无主管申请' }, idempotency('r34-no-manager'))
  record.http('leave-missing-manager-refused', missing, 422, 'LEAVE_MANAGER_REQUIRED'); same(record, 'leave-missing-manager-zero', 'negative_api', { refused: true, reason: 'LEAVE_MANAGER_REQUIRED', owner: before }, { refused: missing.status === 422, reason: reasonOf(missing), owner: await timeOwned(context, optional.employee.employmentId) }, missing.provenance)
  same(record, 'employee-account-independent', 'owner_db', { users: beforeUsers, linked: 0 }, { users: await context.db.count('users'), linked: await context.db.count('employment_user_links', 'employment_id IN (?, ?)', [selected.employee.employmentId, optional.employee.employmentId]) })
  context.fixtures['0013_leave'] = { synthetic: true, caseId: leave.caseId, employmentId: selected.employee.employmentId, path: '/hr/employees/' + selected.employee.employmentId }
})

r34PeopleApi(['BUG-0029'], async (context, record) => {
  const admin = await r34PeopleOperator(context); const employee = await r34NamedEmployee(context, '0029_subject'); await context.assign(employee, '0029_initial'); const date = await context.today(); const target = await context.organization('0029_target', { valid_from: date, valid_to: '9999-12-31' })
  const before = await r34PeopleSnapshot(context, employee.employmentId); const cases = await context.db.count('cases')
  const retired = await admin.api('POST', '/v1/employments/' + employee.employmentId + '/transfer', { effective_date: date, org_unit_id: target.id, reason: '合成退休入口验证' }, idempotency('r34-legacy-transfer'))
  record.http('legacy-transfer-gone', retired, 410, 'LEGACY_WRITE_RETIRED')
  const replacement = dataOf(retired).replacement ?? dataOf(retired).replacement_path ?? (retired.body.error as Evidence | undefined)?.details
  record.check('legacy-transfer-replacement', 'negative_api', '/v1/lifecycle/transfers', { replacement }, JSON.stringify(replacement).includes('/v1/lifecycle/transfers'), retired.provenance)
  same(record, 'legacy-transfer-zero', 'owner_db', { owner: before, cases }, { owner: await r34PeopleSnapshot(context, employee.employmentId), cases: await context.db.count('cases') })
  const payload = { employment_id: employee.employmentId, org_unit_id: target.id, effective_date: shiftDate(date, 1), reason: '合成正式调动', submit: true }
  const created = r34RequireOwner(await admin.api('POST', '/v1/lifecycle/transfers', payload, idempotency('r34-transfer')))
  positiveOrStop(record, 'transfer-created', created); const caseId = idOf(dataOf(created), ['case_id'])
  same(record, 'transfer-pending-zero', 'owner_db', before, await r34PeopleSnapshot(context, employee.employmentId))
  const decision = await r34ApproveCase(context, caseId); positiveOrStop(record, 'transfer-approved', decision, 200)
  const owner = await context.db.rows('SELECT org_unit_id, source_type, source_id, valid_from FROM assignments WHERE employment_id = ? AND source_id = ?', [employee.employmentId, caseId])
  same(record, 'transfer-approved-owner', 'positive_api', [{ org: target.id, type: 'TRANSFER', source: caseId, date: payload.effective_date }], owner.map(row => ({ org: Number(row.org_unit_id), type: row.source_type, source: Number(row.source_id), date: row.valid_from })), decision.provenance)
  const after = await r34PeopleSnapshot(context, employee.employmentId); same(record, 'transfer-old-history-stable', 'downstream', { terms: before.terms, payroll: before.payroll }, { terms: after.terms, payroll: after.payroll })
  const denied = await r34PeopleDenied(context); const baseline = await r34PeopleSnapshot(context, employee.employmentId); const refused = await denied.api('POST', '/v1/lifecycle/transfers', payload, idempotency('r34-transfer-forbidden'))
  same(record, 'transfer-forbidden-zero', 'negative_api', { status: 403, owner: baseline, audit: 0 }, { status: refused.status, owner: await r34PeopleSnapshot(context, employee.employmentId), audit: (await context.requestAudit(refused, 'lifecycle.transfers.created')).length }, refused.provenance)
  context.fixtures['0029_movement'] = { synthetic: true, employmentId: employee.employmentId, caseId, path: '/hr/movements/' + caseId }
})

r34PeopleApi(['BUG-0165'], async (context, record) => {
  const admin = await r34PeopleOperator(context); const employee = await r34NamedEmployee(context, '0165_subject'); await context.assign(employee, '0165_primary'); const linked = await provisionActor(context, '0165_linked', ['LINE_MANAGER'], employee.employmentId)
  const created = r34RequireOwner(await admin.api('POST', '/v1/lifecycle/offboardings', { employment_id: employee.employmentId, last_working_date: await context.today(), termination_type: 'RESIGNATION', reason_code: 'R34_SYNTHETIC', checklist: [{ task_code: 'ASSET_RETURN', status: 'DONE' }], final_payroll_required: false, final_payroll_waiver_reason: '合成无待付工资', submit: true }, idempotency('r34-offboard-forged')))
  positiveOrStop(record, 'offboard-created', created); const caseId = idOf(dataOf(created), ['case_id'])
  const initial = await context.db.rows('SELECT task_code, required, status FROM lifecycle_tasks WHERE case_id = ? ORDER BY task_code', [caseId])
  same(record, 'offboard-catalog-persisted', 'owner_db', ['ACCOUNT_REVOCATION', 'ASSET_RETURN', 'CONTRACT_ARCHIVE', 'FINAL_PAYROLL', 'KNOWLEDGE_HANDOVER'], initial.map(row => row.task_code))
  same(record, 'offboard-forged-unresolved', 'negative_api', ['PENDING'], [...new Set(initial.map(row => row.status))], created.provenance)
  const decision = await r34ApproveCase(context, caseId); const failed = await context.db.rows('SELECT id, status, failure_reason FROM effects WHERE case_id = ?', [caseId]); const active = await context.db.rows('SELECT status FROM employments WHERE id = ?', [employee.employmentId])
  same(record, 'offboard-unresolved-failed', 'downstream', { status: 'FAILED', employment: 'ACTIVE' }, { status: failed[0]?.status, employment: active[0]?.status }, decision.provenance)
  const tasks = await r34ResolveChecklist(context, caseId); const effectId = Number(failed[0]?.id); if (!effectId) r34FixtureFailure('R34_OFFBOARD_FAILED_EFFECT_REQUIRED')
  const retry = await admin.api('POST', '/v1/effects/' + effectId + '/retry', { reason: 'R34合成完成真实离职清单后正式重试效果' }, idempotency('r34-offboard-retry')); positiveOrStop(record, 'offboard-retry-positive', retry, 200)
  const applied = await context.db.rows('SELECT status FROM effects WHERE id = ?', [effectId]); const terminated = await context.db.rows('SELECT status FROM employments WHERE id = ?', [employee.employmentId])
  same(record, 'offboard-completed-applied', 'positive_api', { effect: 'APPLIED', employment: 'TERMINATED', unresolved: 0 }, { effect: applied[0]?.status, employment: terminated[0]?.status, unresolved: tasks.filter(row => !['DONE', 'WAIVED'].includes(String(row.status))).length }, retry.provenance)
  const after = await r34PeopleSnapshot(context, employee.employmentId); const again = await admin.api('POST', '/v1/effects/' + effectId + '/retry', { reason: 'R34合成已生效离职效果新键重复重试' }, idempotency('r34-offboard-retry-new'))
  record.http('offboard-retry-terminal-response', again, [200, 409]); same(record, 'offboard-retry-once', 'owner_db', after, await r34PeopleSnapshot(context, employee.employmentId))
  const revoked = await linked.api('GET', '/v1/me'); same(record, 'offboard-account-revoked', 'negative_api', 401, revoked.status, revoked.provenance)
  await r34FeatureProof(context, record, 'offboard-missing-task-feature', 'offboarding_missing_task', 'test_offboarding_rejects_when_a_required_catalog_task_is_missing')
  context.fixtures['0165_offboard'] = { synthetic: true, employmentId: employee.employmentId, caseId, effectId, path: '/hr/movements/' + caseId }
})

r34PeopleApi(['BUG-0168'], async (context, record) => {
  const admin = await r34PeopleOperator(context); const readiness = await admin.api('GET', '/v1/health/ready'); const checks = r34Json(dataOf(readiness).checks ?? readiness.body.checks)
  same(record, 'key-readiness', 'positive_api', { status: 200, appKey: true }, { status: readiness.status, appKey: checks.app_key }, readiness.provenance)
  const limited = await r34PeopleDenied(context); const beforeUsers = await context.db.count('users'); const beforePersons = await context.db.count('persons'); const fakeId = 'R34_FAKE_' + context.tag.slice(-12); const fakeMobile = '000000001234'
  const response = await admin.api('POST', '/v1/persons', { legal_name: '合成加密人员 ' + context.tag, id_type: 'OTHER', id_number: fakeId, mobile: fakeMobile }, idempotency('r34-encrypted-person'))
  positiveOrStop(record, 'encrypted-person-created', response, 201); const personId = idOf(dataOf(response))
  const rows = await context.db.rows('SELECT id, (id_number_ciphertext IS NOT NULL AND id_number_ciphertext <> ?) AS identity_encrypted, (mobile_ciphertext IS NOT NULL AND mobile_ciphertext <> ?) AS mobile_encrypted, (id_number_hash IS NOT NULL AND LENGTH(id_number_hash) > 0) AS identity_hashed FROM persons WHERE id = ?', [fakeId, fakeMobile, personId])
  same(record, 'encrypted-owner-no-plaintext', 'owner_db', [{ identity: true, mobile: true, hash: true }], rows.map(row => ({ identity: Number(row.identity_encrypted) === 1, mobile: Number(row.mobile_encrypted) === 1, hash: Number(row.identity_hashed) === 1 })))
  const read = await limited.api('GET', '/v1/persons/' + personId); const projected = dataOf(read)
  record.check('pii-ceiling', 'negative_api', 'Authorized masked projection or concealed row, no identity/ciphertext/key/clear mobile', { status: read.status, fields: Object.keys(projected), masked: !JSON.stringify(projected).includes(fakeMobile) }, [200, 403, 404].includes(read.status) && !Object.keys(projected).some(key => /ciphertext|id_number|app_key/.test(key)) && !JSON.stringify(projected).includes(fakeMobile), read.provenance)
  same(record, 'encrypted-account-independent', 'downstream', { users: beforeUsers, persons: beforePersons + 1, linked: 0 }, { users: await context.db.count('users'), persons: await context.db.count('persons'), linked: await context.db.count('users', 'person_id = ?', [personId]) })
  const negativeBefore = await context.db.count('persons'); const denied = await limited.api('POST', '/v1/persons', { legal_name: '合成拒绝人员', mobile: '000000005678' }, idempotency('r34-denied-person'))
  same(record, 'person-forbidden-zero', 'negative_api', { status: 403, persons: negativeBefore, audit: 0 }, { status: denied.status, persons: await context.db.count('persons'), audit: (await context.requestAudit(denied, 'people.person.created')).length }, denied.provenance)
  const employment = await context.create('/v1/employments', { person_id: personId, employee_no: context.tag + '_0168', employment_type: 'FULL_TIME', valid_from: await context.today(), hire_date: await context.today(), seniority_start_date: await context.today() }, ['employment_id'], 'r34_people_operator')
  context.fixtures['0168_person'] = { synthetic: true, personId, employmentId: employment.id, path: '/hr/employees/' + employment.id }
})

r34PeopleApi(['BUG-0170'], async (context, record) => {
  const admin = await r34PeopleOperator(context); const keyword = context.tag + '_candidate'; const fixtures: OwnerFixture[] = []
  for (let index = 0; index < 3; index++) fixtures.push(await context.create('/v1/recruitment/candidates', { display_name: keyword + '_' + index, email: 'r34.' + context.tag.slice(-10) + '.' + index + '@example.test', source: 'OTHER' }, ['candidate_id', 'id'], 'r34_people_operator'))
  const firstCandidate = fixtures[0]; const secondCandidate = fixtures[1]; if (!firstCandidate || !secondCandidate) r34FixtureFailure('R34_CANDIDATE_PAGINATION_FIXTURE_REQUIRED')
  const counts = await context.db.count('recruitment_candidates'); const expected = fixtures.map(item => item.id).sort((a, b) => a - b)
  const first = await admin.api('GET', '/v1/recruitment/candidates?search=' + encodeURIComponent(keyword) + '&page=1&page_size=2'); const second = await admin.api('GET', '/v1/recruitment/candidates?search=' + encodeURIComponent(keyword) + '&page=2&page_size=2')
  same(record, 'candidate-page-one', 'positive_api', { status: 200, ids: expected.slice(0, 2), total: 3 }, { status: first.status, ids: listOf(first).map(row => Number(row.candidate_id ?? row.id)), total: Number(dataOf(first).total) }, first.provenance)
  same(record, 'candidate-page-two', 'positive_api', { status: 200, ids: expected.slice(2), total: 3 }, { status: second.status, ids: listOf(second).map(row => Number(row.candidate_id ?? row.id)), total: Number(dataOf(second).total) }, second.provenance)
  const one = await admin.api('GET', '/v1/recruitment/candidates?candidate_id=' + secondCandidate.id + '&search=' + encodeURIComponent(keyword) + '&page=1&page_size=1')
  same(record, 'candidate-filter-exact', 'positive_api', { ids: [secondCandidate.id], total: 1 }, { ids: listOf(one).map(row => Number(row.candidate_id ?? row.id)), total: Number(dataOf(one).total) }, one.provenance)
  const invalid: ApiResponse[] = []; for (const query of ['page=0', 'page_size=0', 'page_size=101', 'candidate_id=-1']) invalid.push(await admin.api('GET', '/v1/recruitment/candidates?' + query))
  same(record, 'candidate-invalid-zero', 'negative_api', [422, 422, 422, 422], invalid.map(row => row.status))
  const denied = await provisionActor(context, '0170_denied', ['PAYROLL_SPECIALIST']); const forbidden = await denied.api('GET', '/v1/recruitment/candidates?candidate_id=' + firstCandidate.id); record.http('candidate-forbidden', forbidden, [403, 404])
  same(record, 'candidate-read-zero-write', 'downstream', { candidates: counts, audit: 0 }, { candidates: await context.db.count('recruitment_candidates'), audit: (await context.requestAudit(forbidden, 'recruitment.candidate.created')).length })
  record.check('candidate-owner-ids', 'owner_db', expected.sort((a, b) => a - b), (await context.db.rows('SELECT id FROM recruitment_candidates WHERE display_name LIKE ? ORDER BY id', [keyword + '%'])).map(row => Number(row.id)), hash(expected.sort((a, b) => a - b)) === hash((await context.db.rows('SELECT id FROM recruitment_candidates WHERE display_name LIKE ? ORDER BY id', [keyword + '%'])).map(row => Number(row.id))))
  context.fixtures['0170_candidates'] = { synthetic: true, candidateIds: fixtures.map(item => item.id), keyword, path: '/recruitment/candidates/' + firstCandidate.id, deniedUserId: denied.identity }
})
async function r34ContractRead(context: ProbeContext, fixture: R34ContractFixture): Promise<ApiResponse> { return (await r34PeopleOperator(context)).api('GET', '/v1/employments/' + fixture.employee.employmentId + '/contracts/' + fixture.contract.id) }
r34PeopleApi(['BUG-0177'], async (context, record) => {
  const date = await context.today(); const fixture = await r34ContractFixture(context, '0177_expired', { from: shiftDate(date, -90), to: shiftDate(date, -2) }); const admin = await r34PeopleOperator(context)
  record.value.associated_regressions.push({ scope: 'CONTRACT_UTC_COMPANY_MIDNIGHT_BOUNDARY', result: 'NOT RUN', basis: 'Existing contract mutation guard uses UTC today while display uses company date; D-2 is unambiguously expired for this original closure, D-1 boundary is not claimed.', utcDay: new Date().toISOString().slice(0, 10), businessDate: date, expiredEnd: fixture.to })
  const detail = await r34ContractRead(context, fixture); positiveOrStop(record, 'expired-contract-read', detail, 200)
  same(record, 'expired-actions-hidden', 'positive_api', { status: 'EXPIRED', amend: false, terminate: false }, { status: dataOf(detail).display_status, amend: r34Actions(dataOf(detail)).some(action => /amend/i.test(action)), terminate: r34Actions(dataOf(detail)).some(action => /terminate/i.test(action)) }, detail.provenance)
  const before = await r34ContractHistory(context, fixture.contract.id); const outcomes: Evidence[] = []
  for (const operation of ['amendments', 'terminate']) { const response = await admin.api('POST', '/v1/employment-contracts/' + fixture.contract.id + '/' + operation, { effective_date: date, reason: '合成历史合同强制调用', changes: { work_location: '合成无效变更' } }, idempotency('r34-expired-' + operation)); outcomes.push({ status: response.status, reason: reasonOf(response), audit: (await context.requestAudit(response, operation === 'terminate' ? 'people.contract.terminated' : 'people.contract.amended')).length }) }
  same(record, 'expired-commands-refused', 'negative_api', [{ status: 409, reason: 'CONTRACT_NOT_OPERATIONAL', audit: 0 }, { status: 409, reason: 'CONTRACT_NOT_OPERATIONAL', audit: 0 }], outcomes)
  same(record, 'expired-history-stable', 'owner_db', before, await r34ContractHistory(context, fixture.contract.id))
  const active = await r34ContractFixture(context, '0177_active'); const amendment = await admin.api('POST', '/v1/employment-contracts/' + active.contract.id + '/amendments', { effective_date: date, reason: '合成合法当前合同变更', changes: { work_location: '合成新工作地点' } }, idempotency('r34-active-amend'))
  positiveOrStop(record, 'active-contract-amend-positive', amendment, 201)
  same(record, 'contract-audit-exact', 'downstream', { active: 1, expiredVersions: before.length }, { active: (await context.requestAudit(amendment, 'people.contract.amended')).length, expiredVersions: (await r34ContractHistory(context, fixture.contract.id)).length }, amendment.provenance)
})
r34PeopleApi(['BUG-0178'], async (context, record) => {
  const date = await context.today(); const fixture = await r34ContractFixture(context, '0178_pending', { from: shiftDate(date, 7), activate: false }); const admin = await r34PeopleOperator(context)
  const outsider = await provisionActor(context, '0178_outside', ['HR_SPECIALIST'])
  const grants = Array.isArray(outsider.permissions.grants) ? outsider.permissions.grants.map(r34Json) : []
  const contractGrants = grants.filter(grant => grant.capability === 'people.contract.read'); const contractGrant = contractGrants[0]; const rootOrgId = Number(contractGrant?.anchor_id)
  if (hash(r34RoleCodes(outsider.permissions)) !== hash(['HR_SPECIALIST']) || contractGrants.length !== 1 || !contractGrant || contractGrant.anchor_type !== 'ORG_SUBTREE' || contractGrant.field_profile !== 'P2_SENSITIVE' || !Number.isSafeInteger(rootOrgId) || rootOrgId <= 0 || !grants.some(grant => grant.capability === 'people.employee.read' && grant.anchor_type === 'ORG_SUBTREE' && Number(grant.anchor_id) === rootOrgId)) r34FixtureFailure('R34_PENDING_CONTRACT_OFFICIAL_NARROW_SCOPE_REQUIRED')
  const openEnd = '9999-12-31'; const roots = await context.db.rows('SELECT id, status, valid_from, valid_to FROM org_units WHERE id = ?', [rootOrgId])
  if (roots.length !== 1 || roots[0]?.status !== 'ACTIVE' || String(roots[0]?.valid_from) > date || String(roots[0]?.valid_to) <= date) r34FixtureFailure('R34_PENDING_CONTRACT_VALID_SCOPE_ROOT_REQUIRED')
  const outsideOrg = await context.create('/v1/departments', { parent_id: null, code: context.tag + '_0178_out', name: '合成待生效合同范围外组织', type: 'DEPARTMENT', status: 'ACTIVE', valid_from: date, valid_to: openEnd }, ['id'], 'r34_people_operator')
  const insideOrg = await context.create('/v1/departments', { parent_id: rootOrgId, code: context.tag + '_0178_in', name: '合成待生效合同范围内组织', type: 'DEPARTMENT', status: 'ACTIVE', valid_from: date, valid_to: openEnd }, ['id'], 'r34_people_operator')
  const assignCurrent = async (employee: SyntheticEmployee, org: OwnerFixture, label: string): Promise<OwnerFixture> => {
    const position = await context.create('/v1/positions', { org_unit_id: org.id, code: context.tag + '_0178_' + label, title: '合成合同范围岗位 ' + label, status: 'ACTIVE', valid_from: date, valid_to: openEnd }, ['id'], 'r34_people_operator')
    return context.create('/v1/employments/' + employee.employmentId + '/assignments', { org_unit_id: org.id, position_id: position.id, assignment_type: 'PRIMARY', is_primary: true, valid_from: date, valid_to: openEnd }, ['assignment_id', 'id'], 'r34_people_operator')
  }
  const outsideAssignment = await assignCurrent(fixture.employee, outsideOrg, 'outside')
  const inside = await r34ContractFixture(context, '0178_inside', { from: fixture.from, activate: false }); const insideAssignment = await assignCurrent(inside.employee, insideOrg, 'inside')
  const control = await outsider.api('GET', '/v1/employments/' + inside.employee.employmentId + '/contracts/' + inside.contract.id)
  same(record, 'pending-scope-inside-control', 'positive_api', { status: 200, id: inside.contract.id }, { status: control.status, id: Number(dataOf(control).id ?? dataOf(control).contract_id) }, control.provenance)
  if (control.status !== 200) r34FixtureFailure('R34_PENDING_CONTRACT_NARROW_SCOPE_POSITIVE_CONTROL_REQUIRED')
  context.fixtures['0178_scope'] = { synthetic: true, actorLabel: '0178_outside', actorUserId: outsider.identity, rootOrgId, roles: r34RoleCodes(outsider.permissions), contractGrant, outsideOrgId: outsideOrg.id, outsideAssignmentId: outsideAssignment.id, outsideEmploymentId: fixture.employee.employmentId, outsideContractId: fixture.contract.id, insideOrgId: insideOrg.id, insideAssignmentId: insideAssignment.id, insideEmploymentId: inside.employee.employmentId, insideContractId: inside.contract.id, positive: control.provenance, path: '/hr/contracts/' + fixture.contract.id + '?employment_id=' + fixture.employee.employmentId }
  const activate = await admin.api('POST', '/v1/employment-contracts/' + fixture.contract.id + '/activate', { effective_from: fixture.from, reason: '合成未来合同正式激活', agreed_salary_cents: 123456, agreed_currency: 'CNY' }, idempotency('r34-pending-activate'))
  positiveOrStop(record, 'pending-activation-accessible', activate, 200)
  const detail = await r34ContractRead(context, fixture); const list = await admin.api('GET', '/v1/employments/contracts?employment_id=' + fixture.employee.employmentId + '&as_of=' + date)
  same(record, 'pending-state-exact', 'positive_api', { detail: 'PENDING_EFFECTIVE', list: ['PENDING_EFFECTIVE'] }, { detail: dataOf(detail).display_status, list: listOf(list).map(row => row.display_status) }, detail.provenance)
  const before = await r34ContractHistory(context, fixture.contract.id); const statuses: number[] = []
  for (const operation of ['amendments', 'terminate']) { const response = await admin.api('POST', '/v1/employment-contracts/' + fixture.contract.id + '/' + operation, { effective_date: fixture.from, reason: '合成待生效合同拒绝', changes: { work_location: '合成无效' } }, idempotency('r34-pending-' + operation)); statuses.push(response.status); await zeroSuccessAudit(context, record, 'pending-' + operation + '-zero-audit', response, operation === 'terminate' ? 'people.contract.terminated' : 'people.contract.amended') }
  same(record, 'pending-actions-refused', 'negative_api', [409, 409], statuses)
  const outside = await outsider.api('GET', '/v1/employments/' + fixture.employee.employmentId + '/contracts/' + fixture.contract.id)
  record.http('pending-subject-scope', outside, [403, 404])
  same(record, 'pending-history-exact', 'owner_db', { versions: before, activations: 1, effective: fixture.from }, { versions: await r34ContractHistory(context, fixture.contract.id), activations: before.filter(row => row.change_type === 'ACTIVATION').length, effective: before.find(row => row.change_type === 'ACTIVATION')?.effective_from })
})
r34PeopleApi(['BUG-0179'], async (context, record) => {
  const fixture = await r34ContractFixture(context, '0179_pending', { from: shiftDate(await context.today(), 10), activate: false }); const admin = await r34PeopleOperator(context); const key = idempotency('r34-repeat-activate'); const payload = { effective_from: fixture.from, reason: '合成幂等激活', agreed_salary_cents: 123456, agreed_currency: 'CNY' }
  const first = await admin.api('POST', '/v1/employment-contracts/' + fixture.contract.id + '/activate', payload, key); positiveOrStop(record, 'activation-positive', first, 200)
  const rows = await r34ContractHistory(context, fixture.contract.id); const audits = await context.auditCount('people.contract.activated', fixture.contract.id)
  const replay = await admin.api('POST', '/v1/employment-contracts/' + fixture.contract.id + '/activate', payload, key)
  same(record, 'activation-same-key-stable', 'positive_api', { status: 200, data: dataOf(first), rows }, { status: replay.status, data: dataOf(replay), rows: await r34ContractHistory(context, fixture.contract.id) }, replay.provenance)
  const again = await admin.api('POST', '/v1/employment-contracts/' + fixture.contract.id + '/activate', payload, idempotency('r34-new-activate'))
  same(record, 'activation-new-key-stable', 'owner_db', { status: 200, rows, audits }, { status: again.status, rows: await r34ContractHistory(context, fixture.contract.id), audits: await context.auditCount('people.contract.activated', fixture.contract.id) }, again.provenance)
  const conflict = await admin.api('POST', '/v1/employment-contracts/' + fixture.contract.id + '/activate', { ...payload, agreed_salary_cents: 123457 }, idempotency('r34-conflict-activate'))
  same(record, 'activation-conflict-zero', 'negative_api', { status: 409, reason: 'CONTRACT_ACTIVATION_INTENT_MISMATCH', rows, audit: 0 }, { status: conflict.status, reason: reasonOf(conflict), rows: await r34ContractHistory(context, fixture.contract.id), audit: (await context.requestAudit(conflict, 'people.contract.activated')).length }, conflict.provenance)
  const current = await r34ContractFixture(context, '0179_current'); const currentRows = await r34ContractHistory(context, current.contract.id)
  same(record, 'activation-current-positive', 'downstream', { status: 'ACTIVE', activations: 1, salary: 123456 }, { status: dataOf(await r34ContractRead(context, current)).status, activations: currentRows.filter(row => row.change_type === 'ACTIVATION').length, salary: Number(currentRows.find(row => row.change_type === 'ACTIVATION')?.agreed_salary_minor) })
})
async function r34Template(context: ProbeContext, code: string, label: string): Promise<OwnerFixture> { await r34PeopleOperator(context); return context.create('/v1/contract-templates', { code, name: '合成模板 ' + label, body: '合成不可变条款 ' + label }, ['id'], 'r34_people_operator') }
async function r34TemplateRows(context: ProbeContext, code: string): Promise<Evidence[]> { return context.db.rows('SELECT id, code, version, status, body, published_at FROM contract_templates WHERE code = ? ORDER BY version, id', [code]) }
r34PeopleApi(['BUG-0180'], async (context, record) => {
  const admin = await r34PeopleOperator(context); const code = (context.tag + '_0180').toUpperCase(); const low = await r34Template(context, code, '低版本'); const high = await r34Template(context, code, '高版本')
  const publish = await admin.api('POST', '/v1/contract-templates/' + high.id + '/publish', {}, idempotency('r34-high-publish')); positiveOrStop(record, 'template-high-published', publish, 200)
  const before = await r34TemplateRows(context, code); const auditBefore = await context.auditCount('people.contract.template.archived', high.id)
  const refused = await admin.api('POST', '/v1/contract-templates/' + low.id + '/publish', {}, idempotency('r34-low-publish'))
  record.http('template-low-refused', refused, 409, 'TEMPLATE_VERSION_REGRESSION')
  same(record, 'template-low-zero-owner', 'owner_db', before, await r34TemplateRows(context, code))
  same(record, 'template-low-zero-audit', 'downstream', { publish: 0, archive: auditBefore }, { publish: (await context.requestAudit(refused, 'people.contract.template.published')).length, archive: await context.auditCount('people.contract.template.archived', high.id) }, refused.provenance)
  const next = await r34Template(context, code, '第三版本'); const third = await admin.api('POST', '/v1/contract-templates/' + next.id + '/publish', {}, idempotency('r34-next-publish')); positiveOrStop(record, 'template-high-next-positive', third, 200)
  same(record, 'template-audit-exact', 'downstream', { published: 1, archived: 1, current: [next.id] }, { published: (await context.requestAudit(third, 'people.contract.template.published')).length, archived: (await context.requestAudit(third, 'people.contract.template.archived')).length, current: (await r34TemplateRows(context, code)).filter(row => row.status === 'PUBLISHED').map(row => Number(row.id)) }, third.provenance)
  context.fixtures['0180_templates'] = { synthetic: true, code, lowId: low.id, highId: high.id, nextId: next.id, path: '/hr/contracts?tab=templates' }
})
r34PeopleApi(['BUG-0181'], async (context, record) => {
  const admin = await r34PeopleOperator(context); const code = (context.tag + '_0181').toUpperCase(); const first = await r34Template(context, code, '第一版'); r34RequireOwner(await admin.api('POST', '/v1/contract-templates/' + first.id + '/publish', {}, idempotency('r34-first-publish')), [200]); const next = await r34Template(context, code, '第二版'); const bodies = (await r34TemplateRows(context, code)).map(row => hash(row.body))
  const published = await admin.api('POST', '/v1/contract-templates/' + next.id + '/publish', {}, idempotency('r34-second-publish')); positiveOrStop(record, 'template-two-versions', published, 200)
  const archived = await context.requestAudit(published, 'people.contract.template.archived'); const before = r34Json(archived[0]?.before_json); const after = r34Json(archived[0]?.after_json)
  same(record, 'template-old-archive-audit', 'downstream', { count: 1, old: first.id, actor: admin.identity, before: 'PUBLISHED', after: 'ARCHIVED' }, { count: archived.length, old: Number(archived[0]?.aggregate_id), actor: Number(archived[0]?.actor_user_id), before: before.status, after: after.status }, published.provenance)
  const newAudit = await context.requestAudit(published, 'people.contract.template.published'); same(record, 'template-new-publish-audit', 'downstream', { count: 1, id: next.id, actor: admin.identity }, { count: newAudit.length, id: Number(newAudit[0]?.aggregate_id), actor: Number(newAudit[0]?.actor_user_id) }, published.provenance)
  const rows = await r34TemplateRows(context, code); const replay = await admin.api('POST', '/v1/contract-templates/' + next.id + '/publish', {}, idempotency('r34-terminal-publish'))
  same(record, 'template-replay-stable', 'negative_api', { status: 409, reason: 'TEMPLATE_NOT_DRAFT', rows }, { status: replay.status, reason: reasonOf(replay), rows: await r34TemplateRows(context, code) }, replay.provenance)
  const outsider = await r34PeopleDenied(context); const refused = await outsider.api('POST', '/v1/contract-templates/' + first.id + '/publish', {}, idempotency('r34-denied-publish')); same(record, 'template-forbidden-zero', 'negative_api', { status: 403, rows, audit: 0 }, { status: refused.status, rows: await r34TemplateRows(context, code), audit: (await context.requestAudit(refused, 'people.contract.template.published')).length }, refused.provenance)
  same(record, 'template-body-owner-stable', 'owner_db', bodies, rows.map(row => hash(row.body)))
  context.fixtures['0181_templates'] = { synthetic: true, code, firstId: first.id, nextId: next.id, path: '/hr/contracts?tab=templates' }
})
function r34CsvRows(text: string): string[][] {
  const result: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false
  for (let index = 0; index < text.length; index++) { const char = text[index]; if (char === '"') { if (quoted && text[index + 1] === '"') { cell += '"'; index++ } else quoted = !quoted } else if (char === ',' && !quoted) { row.push(cell); cell = '' } else if ((char === '\n' || char === '\r') && !quoted) { if (char === '\r' && text[index + 1] === '\n') index++; row.push(cell); if (row.some(value => value !== '')) result.push(row); row = []; cell = '' } else cell += char }
  if (cell !== '' || row.length) { row.push(cell); result.push(row) } return result
}
r34PeopleApi(['BUG-0182'], async (context, record) => {
  const admin = await r34PeopleOperator(context); const employee = await r34NamedEmployee(context, '0182_export'); await context.assign(employee, '0182_export_assignment'); const date = await context.today(); const prefix = context.tag + '_export'; const contracts: number[] = []
  for (let index = 0; index < 121; index++) { const created = await context.create('/v1/employments/' + employee.employmentId + '/contracts', { contract_no: prefix + '_' + String(index).padStart(3, '0'), contract_type: 'FIXED_TERM', status: 'DRAFT', start_date: date, end_date: shiftDate(date, 90), signed_on: date, work_location: '合成导出地点', reason: 'R34全量合同导出' }, ['id'], 'r34_people_operator'); contracts.push(created.id) }
  const before = await context.db.rows('SELECT * FROM employment_contracts WHERE employment_id = ? ORDER BY id', [employee.employmentId]); const exports: Evidence[] = []; const auditRows: Evidence[] = []
  for (const size of [20, 100]) { const response = await admin.api('GET', '/v1/employments/contracts/export?employment_id=' + employee.employmentId + '&q=' + encodeURIComponent(prefix) + '&as_of=' + date + '&page=2&page_size=' + size, undefined, undefined, { binary: true }); const csv = r34CsvRows(response.text ?? ''); const header = csv[0] ?? []; const column = header.findIndex(value => /contract_no|合同编号/i.test(value)); const expectedNumbers = [...contracts].reverse().map(id => String(before.find(row => Number(row.id) === id)?.contract_no)); exports.push({ status: response.status, count: csv.length - 1, numbers: column < 0 ? [] : csv.slice(1).map(row => row[column]), expected: expectedNumbers }); const audits = await context.requestAudit(response, 'people.contract.exported'); auditRows.push(...audits.map(row => ({ rows: r34Json(row.after_json).rows, as_of: r34Json(row.after_json).as_of, actor: Number(row.actor_user_id) }))) }
  record.check('contract-export-all-rows', 'positive_api', 'Both valid pagination queries export exactly all 121 contracts in ledger order', exports.map(row => ({ status: row.status, count: row.count, exact: hash(row.numbers) === hash(row.expected) })), exports.every(row => row.status === 200 && row.count === 121 && hash(row.numbers) === hash(row.expected)))
  same(record, 'contract-export-audit-rows', 'downstream', [{ rows: 121, as_of: date, actor: admin.identity }, { rows: 121, as_of: date, actor: admin.identity }], auditRows)
  const denied = await provisionActor(context, '0182_noexport', ['PAYROLL_SPECIALIST']); const forbidden = await denied.api('GET', '/v1/employments/contracts/export?employment_id=' + employee.employmentId, undefined, undefined, { binary: true }); record.http('contract-export-scope', forbidden, [403, 404]); await zeroSuccessAudit(context, record, 'contract-export-forbidden-zero-audit', forbidden, 'people.contract.exported')
  const csv = await admin.api('GET', '/v1/employments/contracts/export?employment_id=' + employee.employmentId + '&as_of=' + date, undefined, undefined, { binary: true }); const header = r34CsvRows(csv.text ?? '')[0] ?? []
  record.check('contract-export-field-ceiling', 'negative_api', 'Fixed non-sensitive CSV excludes money, identity, ciphertext and arbitrary fields', { header }, header.length > 0 && !header.some(field => /salary|薪资|工资|id_number|ciphertext|证件|mobile/i.test(field)), csv.provenance)
  await r34FeatureProof(context, record, 'contract-export-failure-feature', 'contract_export_rollback', 'test_export_audit_failure_rolls_back_the_generation_event_and_returns_no_file')
  same(record, 'contract-export-read-stable', 'owner_db', before, await context.db.rows('SELECT * FROM employment_contracts WHERE employment_id = ? ORDER BY id', [employee.employmentId]))
  context.fixtures['0182_export'] = { synthetic: true, employmentId: employee.employmentId, contractIds: contracts, prefix, path: '/hr/contracts?employment_id=' + employee.employmentId }
})
async function r34Education(context: ProbeContext, employee: SyntheticEmployee, label: string): Promise<OwnerFixture> { await r34PeopleOperator(context); return context.create('/v1/employees/' + employee.employmentId + '/education', { school: '合成学校 ' + label, degree: 'BACHELOR', start_date: shiftDate(await context.today(), -365), end_date: shiftDate(await context.today(), -1), notes: 'R34合成教育记录' }, ['id'], 'r34_people_operator') }
r34PeopleApi(['BUG-0183'], async (context, record) => {
  const admin = await r34PeopleOperator(context); const employee = await r34NamedEmployee(context, '0183_subject'); const education = await r34Education(context, employee, '0183'); const path = '/v1/employees/' + employee.employmentId + '/education'; const before = await context.db.rows('SELECT * FROM employee_educations WHERE id = ?', [education.id])
  const missing = await admin.api('DELETE', path + '/' + education.id, { reason: '合成缺少日期的退役' }, idempotency('r34-retire-no-date'))
  same(record, 'education-missing-date-zero', 'negative_api', { status: 422, rows: before, audit: 0 }, { status: missing.status, rows: await context.db.rows('SELECT * FROM employee_educations WHERE id = ?', [education.id]), audit: (await context.requestAudit(missing, 'people.profile.retired')).length }, missing.provenance)
  const future = shiftDate(await context.today(), 7); const response = await admin.api('DELETE', path + '/' + education.id, { reason: '合成未来教育经历退役', effective_from: future }, idempotency('r34-retire-future'))
  positiveOrStop(record, 'education-future-retirement-positive', response, 200)
  const current = await admin.api('GET', path); same(record, 'education-before-date-visible', 'positive_api', { id: education.id, retired: false, scheduled: true }, { id: Number(listOf(current).find(row => Number(row.id) === education.id)?.id), retired: dataOf(response).retired, scheduled: dataOf(response).retirement_scheduled }, current.provenance)
  await r34FeatureProof(context, record, 'education-boundary-feature', 'education_future_boundary', 'test_future_retirement_keeps_the_row_until_the_business_date_arrives')
  const rows = await context.db.rows('SELECT id, employment_id, retirement_effective_on, superseded_at FROM employee_educations WHERE id = ?', [education.id]); const audits = await context.requestAudit(response, 'people.profile.retired')
  same(record, 'education-retirement-audit', 'downstream', { rows: [{ id: education.id, employment: employee.employmentId, date: future, superseded: null }], audit: 1, actor: admin.identity }, { rows: rows.map(row => ({ id: Number(row.id), employment: Number(row.employment_id), date: row.retirement_effective_on, superseded: row.superseded_at })), audit: audits.length, actor: Number(audits[0]?.actor_user_id) }, response.provenance)
  context.fixtures['0183_education'] = { synthetic: true, employmentId: employee.employmentId, educationId: education.id, future, path: '/hr/employees/' + employee.employmentId }
})

type R34HostFixture = { employee: SyntheticEmployee; org: OwnerFixture; position: OwnerFixture; date: string; until: string }
async function r34Hosts(context: ProbeContext, label: string): Promise<R34HostFixture> {
  const employee = await r34NamedEmployee(context, label + '_subject'); const date = await context.today(); const until = shiftDate(date, 20); const org = await context.organization(label + '_org'); const position = await context.create('/v1/positions', { code: (context.tag + '_' + label + '_pos').slice(0, 64), title: '合成宿主岗位 ' + label, org_unit_id: org.id, valid_from: date, valid_to: shiftDate(date, 180) }, ['id'], 'r34_people_operator')
  return { employee, org, position, date, until }
}
async function r34BadHosts(context: ProbeContext, fixture: R34HostFixture, label: string): Promise<OwnerFixture[]> { return [await context.organization(label + '_inactive', { status: 'INACTIVE' }), await context.organization(label + '_future', { valid_from: shiftDate(fixture.date, 1) }), await context.organization(label + '_short', { valid_to: shiftDate(fixture.date, 10) })] }
r34PeopleApi(['BUG-0192', 'BUG-0194'], async (context, record) => {
  const id = record.value.bug_id.slice(4); const fixture = await r34Hosts(context, id); const admin = await r34PeopleOperator(context); const route = '/v1/employments/' + fixture.employee.employmentId + '/assignments'; const payload = { org_unit_id: fixture.org.id, position_id: fixture.position.id, assignment_type: 'PRIMARY', is_primary: true, valid_from: fixture.date, valid_to: fixture.until }; const before = await context.db.rows('SELECT * FROM assignments WHERE employment_id = ? ORDER BY id', [fixture.employee.employmentId]); const bad: Evidence[] = []; const outcomes: Evidence[] = []; let auditCount = 0
  if (id === '0194') { bad.push({ org_unit_id: await unusedId(context, 'org_units'), position_id: null }); for (const host of await r34BadHosts(context, fixture, id)) bad.push({ org_unit_id: host.id, position_id: null }) }
  else { const otherOrg = await context.organization(id + '_other'); const other = await context.create('/v1/positions', { org_unit_id: otherOrg.id, code: context.tag + '_0192_other', title: '合成跨组织岗位', valid_from: fixture.date, valid_to: fixture.until }, ['id'], 'r34_people_operator'); const disabled = await context.create('/v1/positions', { org_unit_id: fixture.org.id, code: context.tag + '_0192_disabled', title: '合成停用岗位', valid_from: fixture.date, valid_to: fixture.until }, ['id'], 'r34_people_operator'); r34RequireOwner(await admin.api('PATCH', '/v1/positions/' + disabled.id, { status: 'DISABLED' }, idempotency('r34-host-disable')), [200]); const expired = await context.create('/v1/positions', { org_unit_id: fixture.org.id, code: context.tag + '_0192_expired', title: '合成过期岗位', valid_from: shiftDate(fixture.date, -20), valid_to: fixture.date }, ['id'], 'r34_people_operator'); bad.push(...[await unusedId(context, 'positions'), other.id, disabled.id, expired.id].map(position_id => ({ position_id }))) }
  for (const override of bad) { const response = await admin.api('POST', route, { ...payload, ...override }, idempotency('r34-invalid-host')); const owner = await context.db.rows('SELECT * FROM assignments WHERE employment_id = ? ORDER BY id', [fixture.employee.employmentId]); outcomes.push({ status: response.status, unchanged: hash(owner) === hash(before), fields: Object.keys(errorFields(response)) }); auditCount += (await context.requestAudit(response, 'people.assignment.created')).length }
  record.check(id === '0194' ? 'assignment-invalid-org-zero' : 'assignment-invalid-position-zero', 'negative_api', 'Four invalid host variants return422, their own field and zero assignment', outcomes, outcomes.length === 4 && outcomes.every(row => row.status === 422 && row.unchanged === true && (row.fields as string[]).includes(id === '0194' ? 'org_unit_id' : 'position_id')))
  same(record, 'assignment-zero-invalid-audit', 'downstream', 0, auditCount)
  const valid = await admin.api('POST', route, payload, idempotency('r34-valid-host')); positiveOrStop(record, id === '0194' ? 'assignment-valid-org' : 'assignment-valid-position', valid, 201)
  const rows = await context.db.rows('SELECT employment_id, org_unit_id, position_id, valid_from, valid_to FROM assignments WHERE employment_id = ?', [fixture.employee.employmentId]); same(record, 'assignment-owner-exact', 'owner_db', [{ employment: fixture.employee.employmentId, org: fixture.org.id, position: fixture.position.id, from: fixture.date, to: fixture.until }], rows.map(row => ({ employment: Number(row.employment_id), org: Number(row.org_unit_id), position: Number(row.position_id), from: row.valid_from, to: row.valid_to })))
  context.fixtures[id + '_assignment'] = { synthetic: true, employmentId: fixture.employee.employmentId, orgId: fixture.org.id, orgName: fixture.org.payload.name, positionId: fixture.position.id, positionTitle: fixture.position.payload.title, date: fixture.date, until: fixture.until, path: '/hr/employees/' + fixture.employee.employmentId }
})
r34PeopleApi(['BUG-0195'], async (context, record) => {
  const fixture = await r34Hosts(context, '0195'); await context.assign(fixture.employee, '0195_primary'); const admin = await r34PeopleOperator(context); const primary = await context.db.rows('SELECT * FROM assignments WHERE employment_id = ? AND is_primary = 1 ORDER BY id', [fixture.employee.employmentId]); const payload = { employment_id: fixture.employee.employmentId, host_org_unit_id: fixture.org.id, position_id: fixture.position.id, effective_from: fixture.date, effective_to: fixture.until, reason: '合成合法借调宿主' }; const badIds = [await unusedId(context, 'org_units'), ...(await r34BadHosts(context, fixture, '0195')).map(row => row.id)]; const outcomes: Evidence[] = []; let audits = 0
  for (const hostId of badIds) { const before = await context.db.rows('SELECT * FROM assignments WHERE employment_id = ? ORDER BY id', [fixture.employee.employmentId]); const response = await admin.api('POST', '/v1/lifecycle/secondments', { ...payload, host_org_unit_id: hostId, position_id: null }, idempotency('r34-secondment-invalid')); outcomes.push({ status: response.status, unchanged: hash(before) === hash(await context.db.rows('SELECT * FROM assignments WHERE employment_id = ? ORDER BY id', [fixture.employee.employmentId])), field: Object.hasOwn(errorFields(response), 'host_org_unit_id') }); audits += (await context.requestAudit(response, 'lifecycle.secondment.started')).length }
  record.check('secondment-invalid-host-zero', 'negative_api', 'Four invalid hosts422 with host_org_unit_id and zero writes', outcomes, outcomes.length === 4 && outcomes.every(row => row.status === 422 && row.unchanged === true && row.field === true))
  same(record, 'secondment-zero-invalid-audit', 'downstream', 0, audits)
  const valid = await admin.api('POST', '/v1/lifecycle/secondments', payload, idempotency('r34-secondment-valid')); positiveOrStop(record, 'secondment-valid-host', valid, 201)
  const rows = await context.db.rows('SELECT employment_id, org_unit_id, position_id, assignment_type, is_primary, valid_from, valid_to FROM assignments WHERE employment_id = ? AND assignment_type = ?', [fixture.employee.employmentId, 'SECONDMENT']); same(record, 'secondment-owner-exact', 'owner_db', [{ employment: fixture.employee.employmentId, org: fixture.org.id, position: fixture.position.id, primary: 0, from: fixture.date, to: fixture.until }], rows.map(row => ({ employment: Number(row.employment_id), org: Number(row.org_unit_id), position: Number(row.position_id), primary: Number(row.is_primary), from: row.valid_from, to: row.valid_to })))
  same(record, 'secondment-original-primary-stable', 'owner_db', primary, await context.db.rows('SELECT * FROM assignments WHERE employment_id = ? AND is_primary = 1 ORDER BY id', [fixture.employee.employmentId]))
  const assignmentId = idOf(dataOf(valid), ['assignment_id']); const lastDay = await admin.api('GET', '/v1/lifecycle/secondments?employment_id=' + fixture.employee.employmentId + '&as_of=' + shiftDate(fixture.until, -1)); const returnDay = await admin.api('GET', '/v1/lifecycle/secondments?employment_id=' + fixture.employee.employmentId + '&as_of=' + fixture.until); const returned = await admin.api('GET', '/v1/employees/' + fixture.employee.employmentId + '?as_of=' + fixture.until)
  same(record, 'secondment-window-return', 'downstream', { lastStatus: 200, lastIds: [assignmentId], endStatus: 200, endIds: [], employeeStatus: 200, primaryId: Number(primary[0]?.id), primaryStable: true }, { lastStatus: lastDay.status, lastIds: listOf(lastDay).map(row => Number(row.assignment_id)), endStatus: returnDay.status, endIds: listOf(returnDay).map(row => Number(row.assignment_id)), employeeStatus: returned.status, primaryId: Number(r34Json(dataOf(returned).current_assignment).id), primaryStable: hash(primary) === hash(await context.db.rows('SELECT * FROM assignments WHERE employment_id = ? AND is_primary = 1 ORDER BY id', [fixture.employee.employmentId])) }, returnDay.provenance)
  context.fixtures['0195_secondment'] = { synthetic: true, employmentId: fixture.employee.employmentId, assignmentId, hostOrgId: fixture.org.id, orgId: fixture.org.id, orgName: fixture.org.payload.name, positionId: fixture.position.id, positionTitle: fixture.position.payload.title, date: fixture.date, until: fixture.until, primary, lastDay: lastDay.provenance, returnDay: returnDay.provenance, path: '/hr/employees/' + fixture.employee.employmentId, detailPath: '/hr/movements/' + assignmentId + '?type=secondment' }
})
r34PeopleApi(['BUG-0197'], async (context, record) => {
  const host = await r34OnboardingHost(context, '0197'); const fixture = await r34Onboard(context, '0197_terminal', host.orgId, host.positionId, null); const admin = await r34PeopleOperator(context); const tasks = await context.db.rows('SELECT * FROM lifecycle_tasks WHERE case_id = ? ORDER BY id', [fixture.caseId]); const terminal = tasks.filter(row => ['DONE', 'WAIVED'].includes(String(row.status)))
  record.check('checklist-terminal-positive', 'positive_api', 'Actual completed/waived checklist and approved onboarding, both terminal statuses', { taskIds: terminal.map(row => Number(row.id)), statuses: terminal.map(row => row.status), created: fixture.created.status }, terminal.length > 0 && terminal.length === tasks.length && terminal.some(row => row.status === 'DONE') && terminal.some(row => row.status === 'WAIVED'), fixture.decision.provenance)
  const beforeAudit = await context.db.rows('SELECT id, action, aggregate_id, actor_user_id FROM audit_events WHERE aggregate_type = ? ORDER BY id', ['lifecycle_task']); const outcomes: number[] = []
  const commands = await context.memo('r34-checklist-commands:' + fixture.caseId, async (): Promise<R34ChecklistCommand[]> => [])
  if (commands.length !== terminal.length || !terminal.every(task => commands.some(command => command.taskId === Number(task.id)))) r34FixtureFailure('R34_CHECKLIST_ORIGINAL_SUCCESSFUL_KEYS_REQUIRED')
  const replays: Evidence[] = []
  for (const command of commands) {
    const replay = await admin.api('PATCH', '/v1/onboarding-tasks/' + command.taskId, command.payload, command.key)
    const audit = await context.requestAudit(replay, 'lifecycle.checklist.updated')
    replays.push({ taskId: command.taskId, key: command.key, status: replay.status, exact: hash(dataOf(replay)) === hash(command.responseData), audit: audit.length, original: command.provenance, replay: replay.provenance })
  }
  record.check('checklist-original-key-replay', 'positive_api', 'Every original successful task command replays200 with identical data and no new business audit', replays, replays.length === terminal.length && replays.every(row => row.status === 200 && row.exact === true && row.audit === 0))
  for (const task of terminal) for (const status of ['DONE', 'WAIVED']) { const response = await admin.api('PATCH', '/v1/onboarding-tasks/' + task.id, { status, ...(status === 'WAIVED' ? { waiver_reason: '合成重复改判有理由豁免' } : {}) }, idempotency('r34-terminal-task')); outcomes.push(response.status); record.http('terminal-task-' + task.id + '-' + status, response, 409, 'CHECKLIST_ALREADY_RESOLVED') }
  same(record, 'checklist-new-key-refused', 'negative_api', terminal.flatMap(() => [409, 409]), outcomes)
  same(record, 'checklist-terminal-owner-stable', 'owner_db', tasks, await context.db.rows('SELECT * FROM lifecycle_tasks WHERE case_id = ? ORDER BY id', [fixture.caseId]))
  same(record, 'checklist-terminal-audit-stable', 'downstream', beforeAudit, await context.db.rows('SELECT id, action, aggregate_id, actor_user_id FROM audit_events WHERE aggregate_type = ? ORDER BY id', ['lifecycle_task']))
  context.fixtures['0197_checklist'] = { synthetic: true, employmentId: fixture.employee.employmentId, caseId: fixture.caseId, taskIds: terminal.map(row => Number(row.id)), terminalTasks: terminal, originalCommands: commands, replays, path: '/hr/movements/' + fixture.caseId }
})

async function r34DocumentUpload(context: ProbeContext, employee: SyntheticEmployee, label: string): Promise<{ documentId: number; bytes: string; filename: string; response: ApiResponse }> {
  const admin = await r34PeopleOperator(context); const bytes = '%PDF-1.4\nR34 SYNTHETIC DOCUMENT ' + label + '\n%%EOF'; const filename = 'r34-synthetic-' + label + '.pdf'; const key = idempotency('r34-document-upload')
  const response = await admin.page.evaluate(async ({ employmentId, bytes, key, filename }) => { const csrf = await fetch('/v1/auth/csrf', { credentials: 'include', headers: { Accept: 'application/json' } }); const token = await csrf.json() as { data: { csrf_token: string } }; const form = new FormData(); form.set('category', 'CONTRACT'); form.set('retention_class', 'CONTRACT_7Y'); form.set('file', new File([bytes], filename, { type: 'application/pdf' })); const result = await fetch('/v1/employments/' + employmentId + '/document-files', { method: 'POST', credentials: 'include', headers: { Accept: 'application/json', 'X-CSRF-Token': token.data.csrf_token, 'Idempotency-Key': key }, body: form }); const body = await result.json() as Record<string, unknown>; return { status: result.status, body, provenance: { method: 'POST', path: '/v1/employments/' + employmentId + '/document-files', request_id: result.headers.get('x-request-id'), at_utc: new Date().toISOString() } } }, { employmentId: employee.employmentId, bytes, key, filename })
  r34RequireOwner(response, [201]); return { documentId: idOf(dataOf(response)), bytes, filename, response }
}
r34PeopleApi(['BUG-0212'], async (context, record) => {
  const admin = await r34PeopleOperator(context); const actor = await provisionActor(context, '0212_scoped', ['HR_SPECIALIST'])
  const roleCodes = r34RoleCodes(actor.permissions); const permissionGrants = Array.isArray(actor.permissions.grants) ? actor.permissions.grants.map(r34Json) : []
  const documentGrants = permissionGrants.filter(grant => grant.capability === 'people.document.download'); const documentGrant = documentGrants[0]; const rootOrgId = Number(documentGrant?.anchor_id)
  if (roleCodes.length !== 1 || roleCodes[0] !== 'HR_SPECIALIST' || documentGrants.length !== 1 || !documentGrant || documentGrant.anchor_type !== 'ORG_SUBTREE' || documentGrant.field_profile !== 'P2_SENSITIVE' || !Number.isSafeInteger(rootOrgId) || rootOrgId <= 0) r34FixtureFailure('R34_DOCUMENT_OFFICIAL_FIXED_SPECIALIST_REQUIRED')
  for (const capability of ['people.employee.read', 'people.contract.read', 'people.document.read']) if (!permissionGrants.some(grant => grant.capability === capability && grant.anchor_type === 'ORG_SUBTREE' && Number(grant.anchor_id) === rootOrgId && grant.field_profile === 'P2_SENSITIVE')) r34FixtureFailure('R34_DOCUMENT_EXACT_COMPATIBLE_FIXED_SCOPE_REQUIRED')
  const effectiveDate = new Date().toISOString().slice(0, 10); const from = shiftDate(effectiveDate, -1); const businessDate = await context.today(); const openEnd = '9999-12-31'
  if (businessDate < effectiveDate) r34FixtureFailure('R34_DOCUMENT_CURRENT_UTC_AND_COMPANY_EFFECT_WINDOW_REQUIRED')
  const rootRows = await context.db.rows('SELECT id, parent_id, status, valid_from, valid_to FROM org_units WHERE id = ?', [rootOrgId]); const root = rootRows[0]
  if (rootRows.length !== 1 || !root || root.parent_id !== null || root.status !== 'ACTIVE' || String(root.valid_from) > from || root.valid_to !== openEnd) r34FixtureFailure('R34_DOCUMENT_FIXED_ROOT_OPEN_HOST_WINDOW_REQUIRED')
  const scopedOrg = await context.create('/v1/departments', { parent_id: rootOrgId, code: context.tag + '_0212_in', name: '合成证照范围内组织 ' + context.tag, type: 'DEPARTMENT', status: 'ACTIVE', valid_from: from, valid_to: openEnd }, ['id'], 'r34_people_operator')
  const outsideOrg = await context.create('/v1/departments', { parent_id: null, code: context.tag + '_0212_out', name: '合成证照范围外组织 ' + context.tag, type: 'DEPARTMENT', status: 'ACTIVE', valid_from: from, valid_to: openEnd }, ['id'], 'r34_people_operator')
  const makeSubject = async (label: string, org: OwnerFixture): Promise<{ employee: SyntheticEmployee; org: OwnerFixture; position: OwnerFixture; assignment: OwnerFixture }> => {
    const person = await context.create('/v1/persons', { legal_name: '合成证照员工 ' + context.tag + '_' + label }, ['id'], 'r34_people_operator')
    const employment = await context.create('/v1/employments', { person_id: person.id, employee_no: context.tag + '_0212_' + label, employment_type: 'FULL_TIME', status: 'ACTIVE', valid_from: from, valid_to: openEnd, hire_date: from, seniority_start_date: from }, ['employment_id', 'id'], 'r34_people_operator')
    const employee: SyntheticEmployee = { synthetic: true, personId: person.id, employmentId: employment.id, employeeNo: String(employment.payload.employee_no), date: from, creation: [person.response.provenance ?? {}, employment.response.provenance ?? {}] }
    const position = await context.create('/v1/positions', { org_unit_id: org.id, code: context.tag + '_0212_p_' + label, title: '合成证照岗位 ' + context.tag + '_' + label, status: 'ACTIVE', valid_from: from, valid_to: openEnd }, ['id'], 'r34_people_operator')
    const assignment = await context.create('/v1/employments/' + employee.employmentId + '/assignments', { org_unit_id: org.id, position_id: position.id, assignment_type: 'PRIMARY', is_primary: true, valid_from: from, valid_to: openEnd }, ['assignment_id', 'id'], 'r34_people_operator')
    context.fixtures['0212_' + label + '_subject'] = { ...employee, orgId: org.id, positionId: position.id, assignmentId: assignment.id, actorLabel: 'r34_people_operator', path: '/hr/employees/' + employee.employmentId }
    return { employee, org, position, assignment }
  }
  const visible = await makeSubject('visible', scopedOrg); const outside = await makeSubject('outside', outsideOrg)
  const movingA = r34RequireOwner(await admin.api('POST', '/v1/lifecycle/transfers', { employment_id: visible.employee.employmentId, org_unit_id: outside.org.id, position_id: outside.position.id, effective_date: effectiveDate, reason: 'R34真实调动撤销A证照行范围', submit: true }, idempotency('r34-document-move-a')))
  const movingB = r34RequireOwner(await admin.api('POST', '/v1/lifecycle/transfers', { employment_id: outside.employee.employmentId, org_unit_id: visible.org.id, position_id: visible.position.id, effective_date: effectiveDate, reason: 'R34真实调动授予B证照行范围', submit: true }, idempotency('r34-document-move-b')))
  const caseA = idOf(dataOf(movingA), ['case_id']); const caseB = idOf(dataOf(movingB), ['case_id'])
  const mine = await r34DocumentUpload(context, visible.employee, 'scope-visible'); const other = await r34DocumentUpload(context, outside.employee, 'scope-outside'); const before = await context.db.rows('SELECT id, owner_type, owner_id, file_object_id, sha256, version FROM documents WHERE id IN (?, ?) ORDER BY id', [mine.documentId, other.documentId])
  const assignmentsBefore = await context.db.rows('SELECT id, employment_id, org_unit_id, position_id, valid_from, valid_to, source_type, source_id FROM assignments WHERE employment_id IN (?, ?) ORDER BY id', [visible.employee.employmentId, outside.employee.employmentId])
  const signed = await actor.api('GET', '/v1/documents/' + mine.documentId + '/signed-download'); r34RequireOwner(signed, [200]); const url = String(dataOf(signed).url); const downloaded = await actor.api('GET', url, undefined, undefined, { binary: true }); const legacy = await actor.api('GET', '/v1/documents/' + mine.documentId + '/download')
  same(record, 'document-scope-positive', 'positive_api', { signed: 200, current: 200, bytes: mine.bytes, legacy: 200, descriptor: { document_id: mine.documentId, download_requires_signed_url: true, storage_key: null } }, { signed: signed.status, current: downloaded.status, bytes: downloaded.text, legacy: legacy.status, descriptor: dataOf(legacy) }, downloaded.provenance)
  const otherSigned = r34RequireOwner(await admin.api('GET', '/v1/documents/' + other.documentId + '/signed-download'), [200]); const negative: ApiResponse[] = []
  for (const path of ['/v1/employments/' + outside.employee.employmentId + '/document-files', '/v1/documents/' + other.documentId + '/signed-download', '/v1/documents/' + other.documentId + '/download', String(dataOf(otherSigned).url)]) negative.push(await actor.api('GET', path, undefined, undefined, { binary: true }))
  same(record, 'document-outside-three-paths', 'negative_api', [404, 404, 404, 404], negative.map(row => row.status))
  const tamperedUrl = new URL(url, context.origin); tamperedUrl.pathname = tamperedUrl.pathname.replace('/' + mine.documentId + '/content', '/' + other.documentId + '/content'); const tampered = await actor.api('GET', tamperedUrl.href, undefined, undefined, { binary: true }); record.http('document-tampered-refused', tampered, [403, 404])
  let deniedAudit = 0; for (const response of [...negative, tampered]) deniedAudit += (await context.requestAudit(response, 'people.document.download_signed')).length
  same(record, 'document-negative-zero-bytes-audit', 'downstream', { leaked: 0, audit: 0 }, { leaked: [...negative, tampered].filter(response => String(response.text ?? '').includes(other.bytes)).length, audit: deniedAudit })
  const decisionA = await r34ApproveCase(context, caseA); const decisionB = await r34ApproveCase(context, caseB)
  const effects = await context.db.rows('SELECT id, case_id, status FROM effects WHERE case_id IN (?, ?) ORDER BY case_id, id', [caseA, caseB]); const cases = await context.db.rows('SELECT id, requester_user_id, status FROM cases WHERE id IN (?, ?) ORDER BY id', [caseA, caseB])
  const assignmentsAfter = await context.db.rows('SELECT id, employment_id, org_unit_id, position_id, valid_from, valid_to, source_type, source_id FROM assignments WHERE employment_id IN (?, ?) ORDER BY id', [visible.employee.employmentId, outside.employee.employmentId])
  const movedA = assignmentsAfter.find(row => Number(row.employment_id) === visible.employee.employmentId && row.source_type === 'TRANSFER' && Number(row.source_id) === caseA); const movedB = assignmentsAfter.find(row => Number(row.employment_id) === outside.employee.employmentId && row.source_type === 'TRANSFER' && Number(row.source_id) === caseB)
  const oldA = assignmentsAfter.find(row => Number(row.id) === visible.assignment.id); const oldB = assignmentsAfter.find(row => Number(row.id) === outside.assignment.id)
  const applied = effects.length === 2 && effects.every(row => row.status === 'APPLIED') && cases.length === 2 && cases.every(row => row.status === 'APPROVED' && Number(row.requester_user_id) === admin.identity)
  const scopeFactsChanged = Boolean(movedA && movedB && oldA && oldB && Number(movedA.org_unit_id) === outside.org.id && Number(movedB.org_unit_id) === visible.org.id && movedA.valid_from === effectiveDate && movedB.valid_from === effectiveDate && movedA.valid_to === openEnd && movedB.valid_to === openEnd && oldA.valid_to === effectiveDate && oldB.valid_to === effectiveDate)
  if (!applied || !scopeFactsChanged) r34FixtureFailure('R34_DOCUMENT_TWO_REAL_APPROVED_TRANSFERS_APPLIED_REQUIRED')
  if (context.sessions['0212_scoped']) r34FixtureFailure('R34_DOCUMENT_UNBORROWED_ACTOR_REQUIRED'); context.cache.delete('session:0212_scoped'); const fresh = await context.session('0212_scoped')
  const newSigned = r34RequireOwner(await fresh.api('GET', '/v1/documents/' + other.documentId + '/signed-download'), [200]); const newBytes = await fresh.api('GET', String(dataOf(newSigned).url), undefined, undefined, { binary: true })
  const freshRoles = r34RoleCodes(fresh.permissions); const freshGrants = Array.isArray(fresh.permissions.grants) ? fresh.permissions.grants.map(r34Json) : []; const authorityStable = hash(permissionGrants) === hash(freshGrants)
  same(record, 'document-revoked-same-user-fresh', 'positive_api', { sameIdentity: true, freshContext: true, roles: ['HR_SPECIALIST'], authorityStable: true, scopeFactsChanged: true, effects: ['APPLIED', 'APPLIED'], permitted: 200, bytes: other.bytes }, { sameIdentity: fresh.identity === actor.identity, freshContext: fresh.context !== actor.context, roles: freshRoles, authorityStable, scopeFactsChanged, effects: effects.map(row => row.status), permitted: newBytes.status, bytes: newBytes.text }, fresh.authProvenance)
  if (freshRoles.length !== 1 || freshRoles[0] !== 'HR_SPECIALIST' || !authorityStable) r34FixtureFailure('R34_DOCUMENT_UNCHANGED_OFFICIAL_ROLE_ANCHOR_REQUIRED')
  const expiresAt = Number(new URL(url, context.origin).searchParams.get('expires')) * 1000; if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) r34FixtureFailure('R34_ORIGINAL_SIGNED_URL_MUST_REMAIN_UNEXPIRED')
  const reusedRequest = fresh.page.waitForRequest(request => request.method() === 'GET' && new URL(request.url()).pathname === new URL(url, context.origin).pathname); void reusedRequest.catch(() => undefined); const reused = await fresh.api('GET', url, undefined, undefined, { binary: true }); const exactReusedRequest = await reusedRequest; const revoked: ApiResponse[] = [reused]
  for (const path of ['/v1/employments/' + visible.employee.employmentId + '/document-files', '/v1/documents/' + mine.documentId + '/signed-download', '/v1/documents/' + mine.documentId + '/download']) revoked.push(await fresh.api('GET', path, undefined, undefined, { binary: true }))
  same(record, 'document-revoked-signed-refused', 'negative_api', { statuses: [404, 404, 404, 404], unchangedUrl: true, unexpired: true }, { statuses: revoked.map(response => response.status), unchangedUrl: exactReusedRequest.url() === new URL(url, context.origin).href, unexpired: expiresAt > Date.now() }, reused.provenance)
  let revokedAudit = 0; for (const response of revoked) revokedAudit += (await context.requestAudit(response, 'people.document.download_signed')).length
  same(record, 'document-revoked-zero-bytes-audit', 'downstream', { leakedBytes: 0, leakedDescriptor: 0, audit: 0 }, { leakedBytes: revoked.filter(response => String(response.text ?? '').includes(mine.bytes)).length, leakedDescriptor: revoked.filter(response => Object.keys(dataOf(response)).some(key => ['document_id', 'storage_key', 'url', 'file_object_id', 'original_name'].includes(key))).length, audit: revokedAudit })
  same(record, 'document-owner-stable', 'owner_db', before, await context.db.rows('SELECT id, owner_type, owner_id, file_object_id, sha256, version FROM documents WHERE id IN (?, ?) ORDER BY id', [mine.documentId, other.documentId]))
  const scopeTransition = { rootOrgId, effectiveDate, initialFrom: from, businessDate, actorLabel: 'r34_people_operator', makerUserId: admin.identity, checkerUserId: (await context.session('hr')).identity, caseA, caseB, decisionA: decisionA.provenance, decisionB: decisionB.provenance, effects, assignmentsBefore, assignmentsAfter }
  context.cache.set('actor:0212_scoped', Promise.resolve(fresh)); context.fixtures['actor_0212_scoped'] = { ...context.fixtures['actor_0212_scoped'], originalRoleCodes: ['HR_SPECIALIST'], roleCodes: ['HR_SPECIALIST'], fixedGrants: permissionGrants, freshAuth: fresh.authProvenance, scopeTransition }
  context.fixtures['0212_documents'] = { synthetic: true, employmentId: visible.employee.employmentId, outsideEmploymentId: outside.employee.employmentId, documentId: mine.documentId, outsideDocumentId: other.documentId, actorLabel: '0212_scoped', actorUserId: fresh.identity, originalRole: 'HR_SPECIALIST', replacementRole: 'HR_SPECIALIST', originalOrgId: visible.org.id, revokedOrgId: outside.org.id, permittedOrgId: visible.org.id, outsideOrgId: outside.org.id, originalSignedUrl: url, expiresAt, bytes: mine.bytes, filename: mine.filename, permittedBytes: other.bytes, permittedFilename: other.filename, freshAuth: fresh.authProvenance, scopeTransition, path: '/hr/employees/' + visible.employee.employmentId, permittedPath: '/hr/employees/' + outside.employee.employmentId }
})
async function r34WithHiddenAssignmentPolicy<T>(context: ProbeContext, phase: 'api' | 'native', operation: () => Promise<T>): Promise<T> {
  const owner = await context.session('admin'); const fieldKey = 'employee.current_assignment'; const path = '/v1/system/field-policies/' + fieldKey
  const listed = await owner.api('GET', '/v1/system/field-policies?page=1&page_size=100'); r34RequireOwner(listed, [200])
  const policies = listOf(listed).filter(row => row.field_key === fieldKey); const policy = policies[0]
  if (policies.length !== 1 || !policy || typeof policy.profile !== 'string' || !['P0_PUBLIC', 'P1_INTERNAL', 'P2_SENSITIVE', 'P3_RESTRICTED'].includes(policy.profile)) r34FixtureFailure('R34_ASSIGNMENT_ORIGINAL_FIELD_POLICY_REQUIRED')
  const originalProfile = policy.profile; const tightenedProfile = originalProfile === 'P0_PUBLIC' ? 'P1_INTERNAL' : originalProfile
  const fixture: Evidence = { synthetic: true, phase, fieldKey, originalProfile, tightenedProfile, ownerUserId: owner.identity, originalRead: listed.provenance, restoreState: 'NOT RUN' }
  context.fixtures['0213_assignment_policy_' + phase] = fixture
  try {
    const tightened = await owner.api('PUT', path, { field_profile: tightenedProfile }, idempotency('r34-assignment-policy-tighten-' + phase))
    fixture.tightening = { status: tightened.status, profile: dataOf(tightened).profile, provenance: tightened.provenance }
    r34RequireOwner(tightened, [200])
    if (dataOf(tightened).field_key !== fieldKey || dataOf(tightened).profile !== tightenedProfile) r34FixtureFailure('R34_ASSIGNMENT_CANONICAL_FIELD_POLICY_REQUIRED')
    return await operation()
  } finally {
    const restored = await owner.api('PUT', path, { field_profile: originalProfile }, idempotency('r34-assignment-policy-restore-' + phase))
    fixture.restoration = { status: restored.status, profile: dataOf(restored).profile, provenance: restored.provenance }
    if (restored.status !== 200 || dataOf(restored).field_key !== fieldKey || dataOf(restored).profile !== originalProfile) { fixture.restoreState = 'FAIL'; r34FixtureFailure('R34_ASSIGNMENT_FIELD_POLICY_RESTORE_REQUIRED') }
    fixture.restoreState = 'RESTORED'
  }
}
r34PeopleApi(['BUG-0213'], async (context, record) => {
  const employee = await r34NamedEmployee(context, '0213_unassigned'); const admin = await r34PeopleOperator(context); const unassigned = await admin.api('GET', '/v1/employees/' + employee.employmentId)
  same(record, 'assignment-null-projection', 'positive_api', { status: 200, own: true, assignment: null }, { status: unassigned.status, own: Object.hasOwn(dataOf(unassigned), 'current_assignment'), assignment: dataOf(unassigned).current_assignment }, unassigned.provenance)
  const visible = await r34Hosts(context, '0213_hidden'); const assignment = await context.create('/v1/employments/' + visible.employee.employmentId + '/assignments', { org_unit_id: visible.org.id, position_id: visible.position.id, assignment_type: 'PRIMARY', is_primary: true, valid_from: visible.date, valid_to: visible.until }, ['assignment_id', 'id'], 'r34_people_operator')
  const role = await r34CreateRole(context, '0213_field', { pages: ['employee-detail'], capabilities: [r34Grant('people.employee.read', 'ORG_UNIT', 'P0_PUBLIC', visible.org.id)], ui_permissions: [{ permission_key: 'people.employee.detail', operations: ['read'] }] }); const actor = await provisionActor(context, '0213_field_actor', [role]); const before = await r34PeopleSnapshot(context, visible.employee.employmentId)
  await r34WithHiddenAssignmentPolicy(context, 'api', async () => {
    const hidden = await actor.api('GET', '/v1/employees/' + visible.employee.employmentId)
    record.check('assignment-policy-hidden-projection', 'negative_api', 'Readable employee with policy-hidden assignment leaves distinguishing omitted/masked value', { status: hidden.status, own: Object.hasOwn(dataOf(hidden), 'current_assignment'), assignment: dataOf(hidden).current_assignment }, hidden.status === 200 && (!Object.hasOwn(dataOf(hidden), 'current_assignment') || dataOf(hidden).current_assignment === '__HIDDEN__'), hidden.provenance)
  })
  const assigned = await admin.api('GET', '/v1/employees/' + visible.employee.employmentId); const assignedProjection = r34Json(dataOf(assigned).current_assignment)
  same(record, 'assignment-visible-projection', 'positive_api', { status: 200, own: true, id: assignment.id, org: visible.org.id, position: visible.position.id, title: visible.position.payload.title }, { status: assigned.status, own: Object.hasOwn(dataOf(assigned), 'current_assignment'), id: Number(assignedProjection.id), org: Number(assignedProjection.org_unit_id), position: Number(assignedProjection.position_id), title: assignedProjection.position_title }, assigned.provenance)
  const outside = await actor.api('GET', '/v1/employees/' + employee.employmentId); record.http('assignment-outside-refused', outside, 404)
  same(record, 'assignment-read-zero-owner', 'owner_db', before, await r34PeopleSnapshot(context, visible.employee.employmentId)); same(record, 'assignment-read-zero-success-audit', 'downstream', 0, (await context.requestAudit(outside, 'people.assignment.created')).length)
  context.fixtures['0213_projection'] = { synthetic: true, unassignedEmploymentId: employee.employmentId, hiddenEmploymentId: visible.employee.employmentId, assignedEmploymentId: visible.employee.employmentId, assignedId: assignment.id, assignedPositionId: visible.position.id, assignedPositionTitle: visible.position.payload.title, assignedProjection, assignedRead: assigned.provenance, actorLabel: '0213_field_actor', path: '/hr/employees/' + employee.employmentId }
})
r34PeopleApi(['BUG-0214'], async (context, record) => {
  const admin = await r34PeopleOperator(context); const employee = await r34NamedEmployee(context, '0214_subject'); const retired = await r34Education(context, employee, '0214_retired'); const base = '/v1/employees/' + employee.employmentId; const date = await context.today()
  r34RequireOwner(await admin.api('DELETE', base + '/education/' + retired.id, { reason: '合成已退役目标', effective_from: date }, idempotency('r34-retire-before-draft')), [200])
  const beforeCases = await context.db.count('cases'); const invalidDraft = await admin.api('POST', base + '/change_requests', { reason: '合成不可用目标变更', diff: { resource: 'education', record_id: retired.id, changes: { school: '合成不得恢复' } } }, idempotency('r34-retired-draft'))
  same(record, 'change-retired-draft-refused', 'negative_api', { status: 404, cases: beforeCases, audit: 0 }, { status: invalidDraft.status, cases: await context.db.count('cases'), audit: (await context.requestAudit(invalidDraft, 'people.profile.opened')).length }, invalidDraft.provenance)
  const draftTarget = await r34Education(context, employee, '0214_draft'); const draft = await context.create(base + '/change_requests', { reason: '合成提交前退役', diff: { resource: 'education', record_id: draftTarget.id, changes: { school: '合成提交前变更' } } }, ['id'], 'r34_people_operator'); r34RequireOwner(await admin.api('DELETE', base + '/education/' + draftTarget.id, { reason: '合成提交前目标退役', effective_from: date }, idempotency('r34-retire-before-submit')), [200]); const submitBefore = await context.db.count('cases'); const invalidSubmit = await admin.api('POST', base + '/change_requests/' + draft.id + '/submit', {}, idempotency('r34-retired-submit'))
  same(record, 'change-retired-submit-refused', 'negative_api', { status: 404, cases: submitBefore }, { status: invalidSubmit.status, cases: await context.db.count('cases') }, invalidSubmit.provenance)
  const target = await r34Education(context, employee, '0214_race'); const change = await context.create(base + '/change_requests', { reason: '合成审批期间目标退役', diff: { resource: 'education', record_id: target.id, changes: { school: '合成不可恢复学校' } } }, ['id'], 'r34_people_operator'); const submitted = await admin.api('POST', base + '/change_requests/' + change.id + '/submit', {}, idempotency('r34-change-submit')); positiveOrStop(record, 'change-submitted-positive', submitted, 200); const caseId = idOf(dataOf(submitted), ['case_id'])
  r34RequireOwner(await admin.api('DELETE', base + '/education/' + target.id, { reason: '合成审批中目标退役', effective_from: date }, idempotency('r34-retire-during-approval')), [200]); const targetBefore = await context.db.rows('SELECT * FROM employee_educations WHERE id = ?', [target.id]); const decision = await r34ApproveCase(context, caseId); const effects = await context.db.rows('SELECT id, status, attempts, requires_escalation FROM effects WHERE case_id = ?', [caseId]); const ownerCase = await context.db.rows('SELECT status FROM cases WHERE id = ?', [caseId])
  same(record, 'change-approved-failed', 'positive_api', { approval: 'APPROVED', effects: ['FAILED'] }, { approval: ownerCase[0]?.status, effects: effects.map(row => row.status) }, decision.provenance)
  const projection = await admin.api('GET', base + '/change_requests'); const projected = listOf(projection).find(row => Number(row.id) === change.id); const sync = runOwnerCli(context, String.raw`require getcwd().'/vendor/autoload.php';$app=require getcwd().'/bootstrap/app.php';$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();$exit=Illuminate\Support\Facades\Artisan::call('people:sync-employee-change-requests',['--all'=>true]);echo json_encode(['command_exit'=>$exit],JSON_THROW_ON_ERROR);`); const persisted = await context.db.rows('SELECT status, effect_status, decided_by, decided_at FROM employee_change_requests WHERE id = ?', [change.id])
  same(record, 'change-projection-sync-terminal', 'downstream', { projectionStatus: 'APPROVED', projectionEffect: 'FAILED', sync: 0, command: 0, status: 'APPROVED', effect: 'FAILED' }, { projectionStatus: projected?.status, projectionEffect: projected?.effect_status, sync: sync.exit, command: sync.command_exit, status: persisted[0]?.status, effect: persisted[0]?.effect_status }, projection.provenance)
  const effectId = Number(effects[0]?.id); if (!effectId) r34FixtureFailure('R34_CHANGE_FAILED_EFFECT_REQUIRED'); const retries: number[] = []; for (let attempt = Number(effects[0]?.attempts); attempt < 5; attempt++) { const response = await admin.api('POST', '/v1/effects/' + effectId + '/retry', { reason: 'R34合成复核已退役子档案效果失败与升级' }, idempotency('r34-change-retry')); retries.push(response.status) }
  const final = await context.db.rows('SELECT status, attempts, requires_escalation FROM effects WHERE id = ?', [effectId]); record.check('change-retry-escalation', 'owner_db', 'Five real failed invocations require escalation, target remains retired', { retries, effect: final[0] }, retries.every(status => status === 202) && final[0]?.status === 'FAILED' && Number(final[0]?.attempts) === 5 && Number(final[0]?.requires_escalation) === 1)
  same(record, 'change-owner-history-stable', 'owner_db', targetBefore, await context.db.rows('SELECT * FROM employee_educations WHERE id = ?', [target.id]))
  const healthy = await r34Education(context, employee, '0214_healthy'); const healthyBefore = await context.db.rows('SELECT * FROM employee_educations WHERE employment_id = ? ORDER BY id', [employee.employmentId]); const school = '合成学校0214有效审批 ' + context.tag; const healthyChange = await context.create(base + '/change_requests', { reason: 'R34健康目标独立批准并生效', diff: { resource: 'education', record_id: healthy.id, changes: { school } } }, ['id'], 'r34_people_operator'); const healthyKey = idempotency('r34-healthy-change-submit'); const healthySubmit = r34RequireOwner(await admin.api('POST', base + '/change_requests/' + healthyChange.id + '/submit', {}, healthyKey), [200]); const healthyCaseId = idOf(dataOf(healthySubmit), ['case_id']); const healthyDecision = await r34ApproveCase(context, healthyCaseId); const approver = await context.session('hr')
  const healthyEffects = await context.db.rows('SELECT id, status, attempts, requires_escalation FROM effects WHERE case_id = ? ORDER BY id', [healthyCaseId]); const healthyCase = await context.db.rows('SELECT status FROM cases WHERE id = ?', [healthyCaseId]); const healthyPersisted = await context.db.rows('SELECT case_id, status, effect_status, decided_by, decided_at FROM employee_change_requests WHERE id = ?', [healthyChange.id]); const healthyProjection = await admin.api('GET', base + '/change_requests'); const healthyProjected = listOf(healthyProjection).find(row => Number(row.id) === healthyChange.id)
  same(record, 'change-healthy-approved-applied', 'positive_api', { case: 'APPROVED', effects: ['APPLIED'], requestCase: healthyCaseId, status: 'APPROVED', effect: 'APPLIED', approver: approver.identity, decided: true, projection: 200, projectedStatus: 'APPROVED', projectedEffect: 'APPLIED' }, { case: healthyCase[0]?.status, effects: healthyEffects.map(row => row.status), requestCase: Number(healthyPersisted[0]?.case_id), status: healthyPersisted[0]?.status, effect: healthyPersisted[0]?.effect_status, approver: Number(healthyPersisted[0]?.decided_by), decided: typeof healthyPersisted[0]?.decided_at === 'string' && healthyPersisted[0].decided_at.length > 0, projection: healthyProjection.status, projectedStatus: healthyProjected?.status, projectedEffect: healthyProjected?.effect_status }, healthyDecision.provenance)
  const healthyAfter = await context.db.rows('SELECT * FROM employee_educations WHERE employment_id = ? ORDER BY id', [employee.employmentId]); const appended = healthyAfter.filter(row => !healthyBefore.some(previous => Number(previous.id) === Number(row.id))); const oldVersion = healthyAfter.find(row => Number(row.id) === healthy.id); const replay = await admin.api('POST', base + '/change_requests/' + healthyChange.id + '/submit', {}, healthyKey)
  same(record, 'change-healthy-version-once', 'owner_db', { appended: 1, school, current: true, oldSchool: healthy.payload.school, superseded: true, otherRowsStable: true, effects: 1, replay: 200, replayExact: true, ownerStable: true }, { appended: appended.length, school: appended[0]?.school, current: appended[0]?.superseded_at === null, oldSchool: oldVersion?.school, superseded: typeof oldVersion?.superseded_at === 'string' && oldVersion.superseded_at.length > 0, otherRowsStable: hash(healthyBefore.filter(row => Number(row.id) !== healthy.id)) === hash(healthyAfter.filter(row => Number(row.id) !== healthy.id && healthyBefore.some(previous => Number(previous.id) === Number(row.id)))), effects: healthyEffects.length, replay: replay.status, replayExact: hash(dataOf(replay)) === hash(dataOf(healthySubmit)), ownerStable: hash(healthyAfter) === hash(await context.db.rows('SELECT * FROM employee_educations WHERE employment_id = ? ORDER BY id', [employee.employmentId])) }, replay.provenance)
  const newRecordId = Number(appended[0]?.id); if (!Number.isSafeInteger(newRecordId) || newRecordId <= 0 || healthyEffects.length !== 1) r34FixtureFailure('R34_HEALTHY_CHANGE_SINGLE_VERSION_REQUIRED')
  same(record, 'change-healthy-audit-once', 'downstream', { applied: 1, revised: 1, effectStable: true, decisionStable: true }, { applied: await context.auditCount('people.employee.change.applied', healthyChange.id, approver.identity), revised: await context.auditCount('people.profile.revised', newRecordId, approver.identity), effectStable: hash(healthyEffects) === hash(await context.db.rows('SELECT id, status, attempts, requires_escalation FROM effects WHERE case_id = ? ORDER BY id', [healthyCaseId])), decisionStable: hash(healthyPersisted) === hash(await context.db.rows('SELECT case_id, status, effect_status, decided_by, decided_at FROM employee_change_requests WHERE id = ?', [healthyChange.id])) })
  context.fixtures['0214_change'] = { synthetic: true, employmentId: employee.employmentId, requestId: change.id, caseId, effectId, targetId: target.id, healthyRequestId: healthyChange.id, healthyCaseId, healthyEffectId: Number(healthyEffects[0]?.id), healthyTargetId: healthy.id, healthyNewRecordId: newRecordId, healthySchool: school, healthyKey, healthyDecision: healthyDecision.provenance, healthyAfter, healthyEffects, healthyPersisted, path: '/hr/employees/' + employee.employmentId }
})
function r34PeopleNativeDone(record: RecipeRecord, passed: boolean, observed: Evidence): void { record.check('people-native-evidence', 'browser', record.requirement.browser_fact, observed, passed); finishBrowser(record, passed, observed) }
async function r34NativeOpen(actor: NativeSession, origin: string, path: string): Promise<{ path: string; text: string; errors: string[]; statuses: number[] }> {
  const statuses: number[] = []; const errors: string[] = []; const response = (reply: { url(): string; status(): number }) => { if (new URL(reply.url()).pathname.startsWith('/v1/')) statuses.push(reply.status()) }; const pageError = (error: Error) => errors.push(error.name)
  actor.page.on('response', response); actor.page.on('pageerror', pageError)
  try { await actor.page.goto(origin + path); await settle(actor.page); return { path, text: await actor.page.locator('main').textContent() ?? await actor.page.locator('body').textContent() ?? '', errors, statuses } } finally { actor.page.off('response', response); actor.page.off('pageerror', pageError) }
}
register(['BUG-0013'], async (context, record) => {
  const fixture = context.fixtures['0013_selected']; const leave = context.fixtures['0013_leave']; if (!fixture || !leave) r34FixtureFailure('R34_ONBOARDING_NATIVE_FIXTURE_REQUIRED')
  if (!context.cache.has('time-team:0013_manager') || !context.cache.has('time-leave-policy:0013:DAY')) r34FixtureFailure('R34_ONBOARDING_ORIGINAL_MANAGER_POLICY_REQUIRED')
  const team = await timeTeam(context, '0013_manager'); const policy = await timeLeavePolicy(context, '0013')
  const employee: SyntheticEmployee = { synthetic: fixture.synthetic === true, employmentId: Number(fixture.employmentId), personId: Number(fixture.personId), employeeNo: String(fixture.employeeNo), date: String(fixture.date) }
  if (!employee.synthetic || !Number.isSafeInteger(employee.employmentId) || employee.employeeNo === '') r34FixtureFailure('R34_ONBOARDING_KNOWN_SUBJECT_REQUIRED')
  const admin = await r34PeopleOperator(context); const detail = await r34NativeOpen(admin, context.origin, String(fixture.path)); const summary = await visible(admin.page.getByTestId('employee-summary'))
  await admin.page.getByTestId('tab-employment').click(); await settle(admin.page); const pane = admin.page.getByTestId('tab-employment-panel'); await expect(pane).toBeVisible(); const paneText = await pane.innerText(); const paneRows = await pane.locator('.el-table__body-wrapper tr').count()
  const assignments = await context.db.rows('SELECT a.id, a.manager_assignment_id, a.source_type, a.source_id, m.employment_id AS manager_employment_id, e.employee_no AS manager_employee_no FROM assignments a JOIN assignments m ON m.id = a.manager_assignment_id JOIN employments e ON e.id = m.employment_id WHERE a.employment_id = ? AND a.is_primary = 1', [employee.employmentId])
  const timeline = await admin.api('GET', '/v1/employments/' + employee.employmentId + '/timeline')
  const managerExact = assignments.length === 1 && Number(assignments[0]?.manager_employment_id) === team.managerEmployee.employmentId && assignments[0]?.manager_employee_no === team.managerEmployee.employeeNo
  const reopened = { employmentId: employee.employmentId, managerEmploymentId: team.managerEmployee.employmentId, managerEmployeeNo: team.managerEmployee.employeeNo, canonicalAssignments: assignments, paneText, paneRows, timeline: { status: timeline.status, data: timeline.body.data }, managerLabelInPane: paneText.includes(team.managerEmployee.employeeNo), originalPath: detail.path }
  record.check('native-onboarding-manager-reopen', 'browser', 'Reopened actual employment pane has real rows for the selected employee; canonical PRIMARY still resolves the exact chosen independent manager', reopened, summary && managerExact && timeline.status === 200 && paneRows > 0 && /任职/.test(paneText) && !/无法加载|无权查看|暂无数据/.test(paneText))
  const actor = await context.session(team.managerActorLabel); const workflow = await r34NativeOpen(actor, context.origin, '/workflow/cases/' + leave.caseId)
  const leaveApi = await actor.api('GET', '/v1/cases/' + leave.caseId); const approved = dataOf(leaveApi).status === 'APPROVED' || dataOf(leaveApi).application_status === 'APPROVED'
  const leaveOwner = await context.db.rows('SELECT case_id, employment_id, leave_type_id, minutes, state, from_date, to_date FROM leave_request_projections WHERE case_id = ? AND employment_id = ?', [Number(leave.caseId), employee.employmentId])
  const decisions = await context.db.rows('SELECT actor_user_id, action FROM decisions WHERE case_id = ? ORDER BY id', [Number(leave.caseId)])
  await admin.page.goto(context.origin + '/leave?tab=requests'); await settle(admin.page); await timeNativeSubject(admin.page, employee, 'leave-on-behalf-subject', 'leave-subject-submit')
  const balances = await admin.api('GET', '/v1/time/leave/balances?employment_id=' + employee.employmentId)
  const balance = listOf(balances).find(row => row.leaveTypeCode === policy.code || row.leave_type_code === policy.code)
  if (balances.status !== 200 || !balance) r34FixtureFailure('R34_ONBOARDING_EXACT_LEAVE_BALANCE_REQUIRED')
  const card = admin.page.getByTestId('leave-balance-' + policy.code); await expect(card).toBeVisible()
  const cardText = await card.innerText(); const availableText = await card.locator('.leave-balance-card__available strong').innerText(); const usedText = await card.locator('dd').nth(1).innerText(); const pendingText = await card.locator('dd').nth(2).innerText()
  const display = (value: unknown): string => new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(Number(value)) + ' 天'
  const date = String(leaveOwner[0]?.from_date); await timeNativeDate(admin.page, date)
  const row = admin.page.getByTestId('leave-request-' + leave.caseId); await expect(row).toBeVisible(); const rowText = await row.innerText()
  const balanceExact = availableText === display(balance.available) && usedText === display(balance.used) && pendingText === display(balance.pending ?? balance.reserved) && cardText.includes(String(balance.asOf ?? balance.as_of)) && leaveOwner.length === 1 && Number(leaveOwner[0]?.leave_type_id) === policy.id && Number(leaveOwner[0]?.minutes) > 0 && leaveOwner[0]?.state === 'APPROVED'
  record.check('native-onboarding-leave-balance', 'browser', 'Actual management subject picker shows that employee approved leave and the exact server available/used/pending balance at its company as_of', { employmentId: employee.employmentId, date, caseId: leave.caseId, rowText, balance, cardText, availableText, usedText, pendingText, owner: leaveOwner, decisions }, balanceExact && decisions.length === 1 && Number(decisions[0]?.actor_user_id) === actor.identity && decisions[0]?.action === 'APPROVE' && /批准|通过/.test(rowText))
  context.fixtures['0013_native'] = { synthetic: true, employmentId: employee.employmentId, caseId: leave.caseId, managerEmploymentId: team.managerEmployee.employmentId, managerUserId: actor.identity, reopened, balance: { policyCode: policy.code, asOf: balance.asOf ?? balance.as_of, availableText, usedText, pendingText }, paths: [detail.path, '/workflow/cases/' + leave.caseId, '/leave?tab=requests'] }
  r34PeopleNativeDone(record, summary && managerExact && balanceExact && detail.errors.length === 0 && workflow.errors.length === 0 && ![...detail.statuses, ...workflow.statuses].some(status => status >= 500) && approved && /批准|通过/.test(workflow.text) && decisions.length === 1 && Number(decisions[0]?.actor_user_id) === actor.identity, { employeePath: detail.path, reopened, managerUserId: actor.identity, caseId: leave.caseId, approved, balance: { availableText, usedText, pendingText, cardText }, detailRequests: detail.statuses, workflowRequests: workflow.statuses, errors: [...detail.errors, ...workflow.errors] })
})
register(['BUG-0029'], async (context, record) => {
  const fixture = context.fixtures['0029_movement']; if (!fixture) r34FixtureFailure('R34_MOVEMENT_NATIVE_FIXTURE_REQUIRED'); const admin = await r34PeopleOperator(context); const result = await r34NativeOpen(admin, context.origin, String(fixture.path)); const banner = await visible(admin.page.getByTestId('movement-effective-banner')); const readonly = await visible(admin.page.getByTestId('movement-readonly')); const noNewDecision = !await visible(admin.page.getByTestId('movement-approve'))
  r34PeopleNativeDone(record, banner && readonly && noNewDecision && result.errors.length === 0 && !result.statuses.some(status => status >= 500), { path: result.path, caseId: fixture.caseId, banner, readonly, noNewDecision, requests: result.statuses, errors: result.errors })
})
register(['BUG-0165'], async (context, record) => {
  if (!context.fixtures['0165_offboard']) r34FixtureFailure('R34_ORIGINAL_OFFBOARD_API_EVIDENCE_REQUIRED')
  const employee = await r34NamedEmployee(context, '0165_native_subject'); await context.assign(employee, '0165_native_primary')
  const admin = await r34PeopleOperator(context); const linked = await provisionActor(context, '0165_native_linked', ['LINE_MANAGER'], employee.employmentId)
  const created = r34RequireOwner(await admin.api('POST', '/v1/lifecycle/offboardings', { employment_id: employee.employmentId, last_working_date: await context.today(), termination_type: 'RESIGNATION', reason_code: 'R34_SYNTHETIC', final_payroll_required: false, final_payroll_waiver_reason: 'R34合成原生清单验收没有应付工资', submit: true }, idempotency('r34-offboard-native')))
  const caseId = idOf(dataOf(created), ['case_id']); const initialTasks = await context.db.rows('SELECT id, task_code, required, status FROM lifecycle_tasks WHERE case_id = ? ORDER BY id', [caseId])
  if (initialTasks.length !== 5 || initialTasks.some(task => task.status !== 'PENDING')) r34FixtureFailure('R34_NATIVE_OFFBOARD_PENDING_CATALOG_REQUIRED')
  const decision = await r34ApproveCase(context, caseId)
  const failed = await context.db.rows('SELECT id, status, attempts, failure_reason FROM effects WHERE case_id = ? ORDER BY id', [caseId]); const active = await context.db.rows('SELECT status FROM employments WHERE id = ?', [employee.employmentId])
  if (failed.length !== 1 || failed[0]?.status !== 'FAILED' || active[0]?.status !== 'ACTIVE') r34FixtureFailure('R34_NATIVE_OFFBOARD_UNRESOLVED_FAILED_REQUIRED')
  const effectId = Number(failed[0]?.id); const path = '/hr/movements/' + caseId
  const nativeFixture: Evidence = { synthetic: true, employmentId: employee.employmentId, linkedUserId: linked.identity, caseId, effectId, initialTasks, failed, created: created.provenance, decision: decision.provenance, paths: [path, '/workflow/cases/' + caseId] }; context.fixtures['0165_native'] = nativeFixture
  const before = await r34NativeOpen(admin, context.origin, path); const page = admin.page
  await expect(page.getByTestId('movement-checklist')).toBeVisible(); await expect(page.getByTestId('movement-readonly')).toBeVisible()
  const failedChips = await page.locator('.movement-detail__chips').innerText(); const pendingNative: Evidence[] = []
  for (const task of initialTasks) {
    const status = await page.getByTestId('movement-checklist-status-' + task.id).innerText(); const action = page.getByTestId('movement-checklist-done-' + task.id)
    await expect(action).toBeVisible(); pendingNative.push({ taskId: Number(task.id), status, completionAction: await action.isEnabled() })
  }
  record.check('native-offboard-unresolved-failed', 'browser', 'Independent new case is already approved but effect FAILED, employment ACTIVE and exact five real tasks remain pending/editable', { caseId, effectId, failed, active, failedChips, pendingNative, originalPath: path, requests: before.statuses }, /失败/.test(failedChips) && /批准|通过/.test(failedChips) && pendingNative.length === 5 && pendingNative.every(task => task.status === '待处理' && task.completionAction === true) && before.errors.length === 0 && !before.statuses.some(status => status >= 500))
  const completions: Evidence[] = []
  for (const task of initialTasks) {
    const required = Number(task.required) === 1; const status = required ? 'DONE' : 'WAIVED'; const reason = required ? null : 'R34合成原生知识交接已有独立记录故有理由豁免'
    if (reason !== null) await page.getByTestId('movement-checklist-reason-' + task.id).locator('textarea').fill(reason)
    const posted = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/onboarding-tasks/' + task.id && response.request().method() === 'PATCH'); void posted.catch(() => undefined);
    await page.getByTestId((required ? 'movement-checklist-done-' : 'movement-checklist-waive-') + task.id).click(); const response = await posted
    same(record, 'native-offboard-task-' + task.id, 'positive_api', 200, response.status()); await settle(page)
    const item = page.getByTestId('movement-checklist-item-' + task.id); const label = await page.getByTestId('movement-checklist-status-' + task.id).innerText()
    await expect(page.getByTestId('movement-checklist-done-' + task.id)).toHaveCount(0); await expect(page.getByTestId('movement-checklist-waive-' + task.id)).toHaveCount(0)
    const owner = await context.db.rows('SELECT status, waiver_reason, completed_at, completed_by_user_id FROM lifecycle_tasks WHERE id = ?', [Number(task.id)])
    const text = await item.innerText(); const key = response.request().headers()['idempotency-key']
    completions.push({ taskId: Number(task.id), status, reason, responseStatus: response.status(), key, nativeLabel: label, text, owner, passes: response.status() === 200 && label === (required ? '已完成' : '已豁免') && owner[0]?.status === status && owner[0]?.completed_at !== null && Number(owner[0]?.completed_by_user_id) === admin.identity && (reason === null || (owner[0]?.waiver_reason === reason && text.includes(reason))) && typeof key === 'string' && key.length > 0 })
    nativeFixture.completions = completions
  }
  record.check('native-offboard-checklist-resolved', 'browser', 'Real required tasks DONE and optional task WAIVED with exact reason; terminal actions disappear and owning actor/time are recorded', completions, completions.length === 5 && completions.every(task => task.passes === true) && completions.some(task => task.status === 'WAIVED'))
  const originalDecisions = await context.db.rows('SELECT id, actor_user_id, action FROM decisions WHERE case_id = ? ORDER BY id', [caseId])
  await page.goto(context.origin + '/workflow/cases/' + caseId); await settle(page)
  const effectLabelBefore = await page.getByTestId('workflow-effect-status').innerText(); await expect(page.getByTestId('workflow-effect-retry')).toBeVisible(); await page.getByTestId('workflow-effect-retry').click()
  const drawer = page.getByTestId('workflow-effect-retry-drawer'); await expect(drawer).toBeVisible(); await drawer.getByTestId('workflow-effect-retry-reason').locator('textarea').fill('R34合成原生必填清单已完成并保留可选豁免原因后重试')
  const retried = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/effects/' + effectId + '/retry' && response.request().method() === 'POST'); void retried.catch(() => undefined);
  await drawer.getByTestId('workflow-effect-retry-submit').click(); const retry = await retried; same(record, 'native-offboard-retry-owner-response', 'positive_api', 200, retry.status()); await settle(page)
  const effectLabelAfter = await page.getByTestId('workflow-effect-status').innerText(); const effects = await context.db.rows('SELECT id, status, attempts FROM effects WHERE id = ?', [effectId]); const owner = await context.db.rows('SELECT status FROM employments WHERE id = ?', [employee.employmentId]); const finalDecisions = await context.db.rows('SELECT id, actor_user_id, action FROM decisions WHERE case_id = ? ORDER BY id', [caseId]); const access = await linked.api('GET', '/v1/me')
  const after = await r34NativeOpen(admin, context.origin, path); const finalChips = await page.locator('.movement-detail__chips').innerText()
  const applied = retry.status() === 200 && effects.length === 1 && effects[0]?.status === 'APPLIED' && Number(effects[0]?.attempts) === Number(failed[0]?.attempts) + 1 && owner[0]?.status === 'TERMINATED' && hash(originalDecisions) === hash(finalDecisions) && access.status === 401 && /失败/.test(effectLabelBefore) && !/失败/.test(effectLabelAfter) && /生效|应用/.test(effectLabelAfter) && /批准|通过/.test(finalChips) && /生效|应用/.test(finalChips) && !/失败/.test(finalChips) && after.errors.length === 0 && !after.statuses.some(status => status >= 500)
  record.check('native-offboard-retry-applied', 'browser', 'Actual retry control applies that failed effect exactly once, preserves independent decision and revokes the linked account session', { caseId, effectId, status: retry.status(), effectLabelBefore, effectLabelAfter, finalChips, effects, owner, originalDecisions, finalDecisions, access: access.status, requests: after.statuses }, applied)
  nativeFixture.applied = { effects, owner, originalDecisions, finalDecisions, access: access.status, effectLabelBefore, effectLabelAfter, finalChips }
  r34PeopleNativeDone(record, applied && completions.every(task => task.passes === true) && pendingNative.every(task => task.status === '待处理') && /失败/.test(failedChips), { originalApiCaseId: context.fixtures['0165_offboard']?.caseId, nativeCaseId: caseId, nativeEffectId: effectId, employeeId: employee.employmentId, failedChips, initialTasks, completions, retry: retry.status(), effects, owner, effectLabelAfter, finalChips, access: access.status })
})
register(['BUG-0197'], async (context, record) => {
  const fixture = context.fixtures['0197_checklist']; if (!fixture) r34FixtureFailure('R34_CHECKLIST_NATIVE_FIXTURE_REQUIRED')
  const admin = await r34PeopleOperator(context); const caseId = Number(fixture.caseId); const before = await context.db.rows('SELECT id, status, waiver_reason, completed_at, completed_by_user_id FROM lifecycle_tasks WHERE case_id = ? ORDER BY id', [caseId]); const originalAudit = await context.db.rows('SELECT id, action, aggregate_id FROM audit_events WHERE aggregate_type = ? AND aggregate_id IN (SELECT CAST(id AS CHAR) FROM lifecycle_tasks WHERE case_id = ?) ORDER BY id', ['lifecycle_task', caseId])
  if (before.length === 0 || before.some(task => !['DONE', 'WAIVED'].includes(String(task.status))) || !before.some(task => task.status === 'WAIVED') || !before.some(task => task.status === 'DONE')) r34FixtureFailure('R34_CHECKLIST_REAL_DONE_WAIVED_REQUIRED')
  const opened = await r34NativeOpen(admin, context.origin, String(fixture.path)); const page = admin.page
  await expect(page.getByTestId('movement-checklist')).toBeVisible(); await expect(page.getByTestId('movement-readonly')).toBeVisible(); const statuses: Evidence[] = []
  for (const task of before) {
    const item = page.getByTestId('movement-checklist-item-' + task.id); await expect(item).toBeVisible(); const text = await item.innerText(); const label = await page.getByTestId('movement-checklist-status-' + task.id).innerText()
    const done = await page.getByTestId('movement-checklist-done-' + task.id).count(); const waive = await page.getByTestId('movement-checklist-waive-' + task.id).count(); const reasonControl = await page.getByTestId('movement-checklist-reason-' + task.id).count()
    statuses.push({ taskId: Number(task.id), status: task.status, label, waiverReason: task.waiver_reason, completedAt: task.completed_at, completedBy: task.completed_by_user_id, text, done, waive, reasonControl, passes: label === (task.status === 'DONE' ? '已完成' : '已豁免') && done === 0 && waive === 0 && reasonControl === 0 && (task.status !== 'WAIVED' || (typeof task.waiver_reason === 'string' && task.waiver_reason.length > 0 && text.includes(task.waiver_reason))) })
  }
  await page.reload(); await settle(page)
  const after = await context.db.rows('SELECT id, status, waiver_reason, completed_at, completed_by_user_id FROM lifecycle_tasks WHERE case_id = ? ORDER BY id', [caseId]); const audit = await context.db.rows('SELECT id, action, aggregate_id FROM audit_events WHERE aggregate_type = ? AND aggregate_id IN (SELECT CAST(id AS CHAR) FROM lifecycle_tasks WHERE case_id = ?) ORDER BY id', ['lifecycle_task', caseId]); const afterStatuses: Evidence[] = []
  for (const task of after) afterStatuses.push({ taskId: Number(task.id), label: await page.getByTestId('movement-checklist-status-' + task.id).innerText(), done: await page.getByTestId('movement-checklist-done-' + task.id).count(), waive: await page.getByTestId('movement-checklist-waive-' + task.id).count() })
  const exact = statuses.length === before.length && statuses.every(task => task.passes === true) && hash(before) === hash(after) && hash(originalAudit) === hash(audit) && afterStatuses.every(task => task.done === 0 && task.waive === 0 && statuses.some(original => original.taskId === task.taskId && original.label === task.label)) && opened.errors.length === 0 && !opened.statuses.some(status => status >= 500)
  record.check('native-checklist-terminal-exact', 'browser', 'Exact DONE/WAIVED labels and waiver reasons survive reload; terminal tasks expose no completion/waiver/change controls and owner/audit stay unchanged', { caseId, statuses, afterStatuses, ownerUnchanged: hash(before) === hash(after), auditUnchanged: hash(originalAudit) === hash(audit), requests: opened.statuses }, exact)
  context.fixtures['0197_native'] = { synthetic: true, caseId, employmentId: fixture.employmentId, originalCommands: fixture.originalCommands, statuses, afterStatuses, path: fixture.path, completedAtUnchanged: hash(before) === hash(after), auditUnchanged: hash(originalAudit) === hash(audit) }
  r34PeopleNativeDone(record, exact, { caseId, statuses, afterStatuses, replays: fixture.replays, ownerUnchanged: hash(before) === hash(after), auditUnchanged: hash(originalAudit) === hash(audit), path: fixture.path })
})
register(['BUG-0168'], async (context, record) => {
  const fixture = context.fixtures['0168_person']; if (!fixture) r34FixtureFailure('R34_EMPLOYEE_NATIVE_FIXTURE_REQUIRED'); const admin = await r34PeopleOperator(context); const result = await r34NativeOpen(admin, context.origin, String(fixture.path)); const summary = await visible(admin.page.getByTestId('employee-summary')); const noError = !await visible(admin.page.getByTestId('employee-not-found')) && !await visible(admin.page.getByTestId('employee-forbidden'))
  r34PeopleNativeDone(record, summary && noError && result.errors.length === 0 && !result.statuses.some(status => status >= 500), { path: result.path, employmentId: fixture.employmentId, summary, noError, requests: result.statuses, errors: result.errors })
})
async function r34NativeHostSelection(context: ProbeContext, fixture: Evidence, secondment: boolean): Promise<Evidence> {
  const admin = await r34PeopleOperator(context); const page = admin.page
  if (typeof fixture.orgName !== 'string' || typeof fixture.positionTitle !== 'string' || typeof fixture.date !== 'string') r34FixtureFailure('R34_NAMED_NATIVE_HOST_FIXTURE_REQUIRED')
  await page.getByTestId('employee-move-open').click(); const drawer = page.getByTestId('movement-form-drawer'); await expect(drawer).toBeVisible()
  await drawer.getByTestId('movement-kind').click(); await page.getByRole('option', { name: secondment ? '借调' : '调岗/调部门', exact: true }).click()
  const date = page.locator('input[data-testid="movement-effective-date"]'); await date.fill(fixture.date); await date.press('Enter'); await date.press('Tab'); await settle(page)
  const orgPicker = drawer.getByTestId(secondment ? 'movement-host-org' : 'movement-target-org'); const positionPicker = drawer.locator('.position-picker[aria-label="选择目标岗位"]'); const initiallyCollapsed = !await visible(page.getByTestId('department-option-' + fixture.orgId)) && !await visible(page.getByTestId('position-option-' + fixture.positionId)); const compact = await orgPicker.locator('.el-select').count() === 1 && await positionPicker.locator('.el-select').count() === 1 && await orgPicker.locator('input[type="number"]').count() === 0 && await positionPicker.locator('input[type="number"]').count() === 0
  const orgRequest = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === '/v1/departments'); void orgRequest.catch(() => undefined); await orgPicker.getByRole('combobox').click(); const orgResponse = await orgRequest; const orgOption = page.getByTestId('department-option-' + fixture.orgId); await expect(orgOption).toBeVisible(); const orgOptionLabel = await orgOption.textContent() ?? ''; await orgOption.click(); await settle(page)
  const positionRequest = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === '/v1/positions'); void positionRequest.catch(() => undefined); await positionPicker.getByRole('combobox').click(); const positionResponse = await positionRequest; const positionOption = page.getByTestId('position-option-' + fixture.positionId); await expect(positionOption).toBeVisible(); const positionOptionLabel = await positionOption.textContent() ?? ''; await positionOption.click(); await settle(page)
  const orgSelected = await orgPicker.textContent() ?? ''; const positionSelected = await positionPicker.textContent() ?? ''; const orgUrl = new URL(orgResponse.url()); const positionUrl = new URL(positionResponse.url()); const selected = orgSelected.includes(fixture.orgName) && positionSelected.includes(fixture.positionTitle) && orgOptionLabel.includes(fixture.orgName) && positionOptionLabel.includes(fixture.positionTitle)
  const proof = { employmentId: fixture.employmentId, orgId: fixture.orgId, positionId: fixture.positionId, kind: secondment ? 'secondment' : 'transfer', compact, initiallyCollapsed, selected, orgOptionLabel, positionOptionLabel, orgSelected, positionSelected, date: fixture.date, orgStatus: orgResponse.status(), positionStatus: positionResponse.status(), orgDate: orgUrl.searchParams.get('as_of'), positionDate: positionUrl.searchParams.get('as_of'), positionOrg: Number(positionUrl.searchParams.get('org_unit_id')) }
  await drawer.getByRole('button', { name: '取消', exact: true }).click(); await expect(drawer).not.toBeVisible(); return proof
}
register(['BUG-0192', 'BUG-0194', 'BUG-0195'], async (context, record) => {
  const id = record.value.bug_id.slice(4); const fixture = context.fixtures[id === '0195' ? '0195_secondment' : id + '_assignment']; if (!fixture) r34FixtureFailure('R34_ASSIGNMENT_NATIVE_FIXTURE_REQUIRED'); const admin = await r34PeopleOperator(context); const before = await r34PeopleSnapshot(context, Number(fixture.employmentId)); const beforeCases = await context.db.count('cases'); const beforeAudit = await context.db.rows('SELECT id, action, aggregate_id FROM audit_events WHERE action IN (?, ?) ORDER BY id', ['people.assignment.created', 'lifecycle.secondment.started']); const result = await r34NativeOpen(admin, context.origin, String(fixture.path)); const picker = await r34NativeHostSelection(context, fixture, id === '0195')
  const picked = picker.compact === true && picker.initiallyCollapsed === true && picker.selected === true && picker.orgStatus === 200 && picker.positionStatus === 200 && picker.orgDate === fixture.date && picker.positionDate === fixture.date && picker.positionOrg === Number(fixture.orgId)
  record.check(id === '0195' ? 'native-host-compact-selected' : id === '0194' ? 'native-org-compact-selected' : 'native-position-compact-selected', 'browser', 'Actual collapsed lazy management pickers select the named lawful owning organization and position for the explicit subject/business date', picker, picked)
  let history: Evidence = {}; let historyPassed = true; const errors = [...result.errors]; const statuses = [...result.statuses]
  if (id === '0195') {
    const timelineRequest = admin.page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === '/v1/employments/' + fixture.employmentId + '/timeline'); void timelineRequest.catch(() => undefined); await admin.page.getByTestId('tab-employment').click(); const timelineResponse = await timelineRequest; const timelineBody: unknown = await timelineResponse.json(); const events = listOf({ status: timelineResponse.status(), body: r34Json(timelineBody) }); await settle(admin.page); const panel = admin.page.getByTestId('tab-employment-panel'); const displayed = panel.locator('tbody tr').filter({ has: admin.page.getByText('任职开始', { exact: true }) }); const assignments = await context.db.rows('SELECT id, assignment_type, org_unit_id, valid_from, valid_to, is_primary FROM assignments WHERE employment_id = ? ORDER BY id', [Number(fixture.employmentId)]); const event = events.find(row => row.type === 'ASSIGNMENT' && Number(row.id) === Number(fixture.assignmentId)); const timelineIds = events.filter(row => row.type === 'ASSIGNMENT').map(row => Number(row.id)).sort((a, b) => a - b); const historyCount = await displayed.count(); const detail = await r34NativeOpen(admin, context.origin, String(fixture.detailPath)); const facts = admin.page.locator('.movement-detail__facts'); const factText = await facts.textContent() ?? ''; const dateLabel = (value: string): string => value.slice(0, 4) + '年' + Number(value.slice(5, 7)) + '月' + Number(value.slice(8, 10)) + '日'
    historyPassed = timelineResponse.status() === 200 && event?.effective_date === fixture.date && r34Json(event?.metadata).assignment_type === 'SECONDMENT' && Number(r34Json(event?.metadata).org_unit_id) === Number(fixture.orgId) && hash(timelineIds) === hash(assignments.map(row => Number(row.id))) && historyCount === assignments.length && await visible(facts) && factText.includes(String(fixture.orgName)) && factText.includes(dateLabel(String(fixture.date))) && factText.includes(dateLabel(String(fixture.until))) && factText.includes('并行借调任职（SECONDMENT）') && factText.includes('借调中') && factText.includes('已应用')
    history = { employeePath: result.path, detailPath: detail.path, assignmentId: fixture.assignmentId, timelineStatus: timelineResponse.status(), timelineIds, displayedAssignmentRows: historyCount, actualAssignment: event, ownerAssignments: assignments, facts: factText, companyDate: await context.today(), lastDay: fixture.lastDay, returnDay: fixture.returnDay }; errors.push(...detail.errors); statuses.push(...detail.statuses)
    record.check('native-secondment-history-exact', 'browser', 'Native employee history contains the exact SECONDMENT/PRIMARY owners and actual secondment detail shows lawful host, half-open dates and active/applied state; end-day owner read preserves PRIMARY', history, historyPassed)
  }
  const ownerStable = hash(before) === hash(await r34PeopleSnapshot(context, Number(fixture.employmentId))); const auditStable = hash(beforeAudit) === hash(await context.db.rows('SELECT id, action, aggregate_id FROM audit_events WHERE action IN (?, ?) ORDER BY id', ['people.assignment.created', 'lifecycle.secondment.started'])); const casesStable = beforeCases === await context.db.count('cases')
  if (id !== '0195') same(record, 'native-assignment-picker-zero', 'downstream', { owner: true, audit: true, cases: true }, { owner: ownerStable, audit: auditStable, cases: casesStable })
  context.fixtures[id + '_native'] = { synthetic: true, employmentId: fixture.employmentId, picker, history, ownerStable, auditStable, casesStable, paths: [result.path, fixture.detailPath].filter(path => typeof path === 'string') }
  r34PeopleNativeDone(record, picked && historyPassed && ownerStable && auditStable && casesStable && errors.length === 0 && !statuses.some(status => status >= 500), { path: result.path, picker, history, ownerStable, auditStable, casesStable, errors, statuses })
})
register(['BUG-0170'], async (context, record) => {
  const fixture = context.fixtures['0170_candidates']; if (!fixture) r34FixtureFailure('R34_CANDIDATE_NATIVE_FIXTURE_REQUIRED'); const admin = await r34PeopleOperator(context); await r34NativeOpen(admin, context.origin, '/recruitment/candidates'); await admin.page.getByTestId('candidate-view-list').click(); await admin.page.getByTestId('candidate-search').fill(String(fixture.keyword)); await admin.page.getByTestId('candidate-search').press('Enter'); await settle(admin.page); const table = admin.page.getByTestId('candidate-list-table'); const listText = await table.textContent() ?? ''; const matches = listText.includes(String(fixture.keyword)); const detail = await r34NativeOpen(admin, context.origin, String(fixture.path)); const profile = await visible(admin.page.getByTestId('candidate-profile')); const denied = await context.session('0170_denied'); const negative = await r34NativeOpen(denied, context.origin, String(fixture.path)); const concealed = await visible(denied.page.getByTestId('candidate-detail-forbidden')) || !await visible(denied.page.getByTestId('candidate-profile'))
  r34PeopleNativeDone(record, matches && profile && concealed && ![...detail.statuses, ...negative.statuses].some(status => status >= 500) && detail.errors.length === 0 && negative.errors.length === 0, { listPath: '/recruitment/candidates', keyword: fixture.keyword, matches, profile, concealed, candidateIds: fixture.candidateIds, requests: [...detail.statuses, ...negative.statuses] })
})
register(['BUG-0177', 'BUG-0178', 'BUG-0179'], async (context, record) => {
  const id = record.value.bug_id.slice(4); const fixture = context.fixtures['contract_' + id + (id === '0177' ? '_expired' : '_pending')]; if (!fixture) r34FixtureFailure('R34_CONTRACT_NATIVE_FIXTURE_REQUIRED'); const admin = await r34PeopleOperator(context); const result = await r34NativeOpen(admin, context.origin, String(fixture.path)); const detail = await visible(admin.page.getByTestId('contract-detail')); const state = await admin.page.getByTestId('contract-detail-status').textContent() ?? ''; const amend = await visible(admin.page.getByTestId('contract-amend')); const terminate = await visible(admin.page.getByTestId('contract-terminate')); let activation = id === '0177' ? true : await visible(admin.page.getByTestId('contract-activate'))
  if (id === '0178' && activation) { await admin.page.getByTestId('contract-activate').click(); await settle(admin.page); activation = await visible(admin.page.getByTestId('contract-activate-dialog')); await admin.page.getByTestId('contract-activate-dialog').getByRole('button', { name: '取消', exact: true }).click() }
  r34PeopleNativeDone(record, detail && (id === '0177' ? /到期/.test(state) : /待生效/.test(state)) && !amend && !terminate && activation && result.errors.length === 0 && !result.statuses.some(status => status >= 500), { path: result.path, contractId: fixture.contractId, state, detail, amend, terminate, activation, requests: result.statuses, errors: result.errors })
})
register(['BUG-0180', 'BUG-0181'], async (context, record) => {
  const fixture = context.fixtures[record.value.bug_id.slice(4) + '_templates']; if (!fixture) r34FixtureFailure('R34_TEMPLATE_NATIVE_FIXTURE_REQUIRED'); const admin = await r34PeopleOperator(context); const result = await r34NativeOpen(admin, context.origin, '/hr/contracts?tab=templates'); if (!await visible(admin.page.getByTestId('contract-template-table'))) { await admin.page.getByTestId('contract-tab-templates').click(); await settle(admin.page) } await admin.page.getByTestId('contract-template-search').fill(String(fixture.code)); await admin.page.getByTestId('contract-template-search-submit').click(); await settle(admin.page); const table = admin.page.getByTestId('contract-template-table'); const text = await table.textContent() ?? ''; const current = /已发布/.test(text); const archived = /归档/.test(text); const lowDraft = record.value.bug_id === 'BUG-0180' ? /草稿/.test(text) : true
  r34PeopleNativeDone(record, await visible(table) && current && archived && lowDraft && result.errors.length === 0 && !result.statuses.some(status => status >= 500), { path: '/hr/contracts?tab=templates', code: fixture.code, current, archived, lowDraft, requests: result.statuses, errors: result.errors })
})
register(['BUG-0182'], async (context, record) => {
  const fixture = context.fixtures['0182_export']; if (!fixture) r34FixtureFailure('R34_EXPORT_NATIVE_FIXTURE_REQUIRED'); const admin = await r34PeopleOperator(context); const result = await r34NativeOpen(admin, context.origin, String(fixture.path)); await admin.page.getByTestId('contract-search').fill(String(fixture.prefix)); await admin.page.getByTestId('contract-search').press('Enter'); await settle(admin.page); const table = admin.page.getByTestId('contract-table'); const text = await table.textContent() ?? ''; const pagination = admin.page.locator('.el-pagination'); const count = await pagination.textContent() ?? ''
  r34PeopleNativeDone(record, await visible(table) && text.includes(String(fixture.prefix)) && /121/.test(count) && result.errors.length === 0 && !result.statuses.some(status => status >= 500), { path: result.path, matches: text.includes(String(fixture.prefix)), displayedTotal: count, contractCount: (fixture.contractIds as number[]).length, requests: result.statuses, errors: result.errors })
})
register(['BUG-0183'], async (context, record) => {
  const fixture = context.fixtures['0183_education']; if (!fixture) r34FixtureFailure('R34_EDUCATION_NATIVE_FIXTURE_REQUIRED'); const admin = await r34PeopleOperator(context)
  const educationPath = '/v1/employees/' + fixture.employmentId + '/education'
  const loaded = admin.page.waitForResponse(response => new URL(response.url()).pathname === educationPath && response.request().method() === 'GET'); void loaded.catch(() => undefined)
  const result = await r34NativeOpen(admin, context.origin, String(fixture.path)); await admin.page.getByTestId('tab-education').click()
  const response = await loaded; const body = r34Json(await response.json()); const returned = listOf({ status: response.status(), body }); const section = admin.page.getByTestId('profile-education')
  await expect(section).toBeVisible(); const row = section.locator('.el-table__body-wrapper tr').filter({ hasText: '合成学校 0183' }); await expect(row).toHaveCount(1); await expect(row).toBeVisible()
  const currentRowVisible = await visible(row); const observed = { path: result.path, educationId: fixture.educationId, future: fixture.future, currentRowVisible, readStatus: response.status(), returnedIds: returned.map(item => Number(item.id)), rowText: await row.innerText(), requests: result.statuses, errors: result.errors }
  record.check('people-native-evidence', 'browser', 'Actual education GET200 and exact current row remain visible before the scheduled retirement date', observed, response.status() === 200 && returned.some(item => Number(item.id) === Number(fixture.educationId)) && currentRowVisible && result.errors.length === 0 && !result.statuses.some(status => status >= 500))
  record.pending('ORIGINAL_FOUR_PROFILE_NATIVE_CRITERION_NOT_EXECUTED', 'The original criterion requires education/experience/contact/certificate tabs. Only the actual education fixture and row are covered here; the remaining tabs and effective-date boundary remain NOT RUN.')
})
register(['BUG-0212'], async (context, record) => {
  const fixture = context.fixtures['0212_documents']; if (!fixture || typeof fixture.originalSignedUrl !== 'string' || typeof fixture.permittedBytes !== 'string' || typeof fixture.filename !== 'string') r34FixtureFailure('R34_DOCUMENT_NATIVE_FIXTURE_REQUIRED'); const actor = await context.session(String(fixture.actorLabel)); const ownerBefore = await context.db.rows('SELECT id, owner_type, owner_id, file_object_id, sha256, version FROM documents WHERE id IN (?, ?) ORDER BY id', [Number(fixture.documentId), Number(fixture.outsideDocumentId)]); const positive = await r34NativeOpen(actor, context.origin, String(fixture.permittedPath)); await actor.page.getByRole('tab', { name: /证照/ }).click(); await settle(actor.page); const files = actor.page.getByTestId('employee-file-list'); const documentVisible = await visible(files) && await visible(actor.page.getByTestId('file-download-' + fixture.outsideDocumentId)) && (await files.textContent() ?? '').includes(String(fixture.permittedFilename)) && !(await files.textContent() ?? '').includes(fixture.filename)
  const ticketRequest = actor.page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === '/v1/documents/' + fixture.outsideDocumentId + '/signed-download'); void ticketRequest.catch(() => undefined); const downloadEvent = actor.page.waitForEvent('download'); void downloadEvent.catch(() => undefined); await actor.page.getByTestId('file-download-' + fixture.outsideDocumentId).click(); const [ticket, download] = await Promise.all([ticketRequest, downloadEvent]); const ticketBody: unknown = await ticket.json(); const ticketUrl = r34Json(r34Json(ticketBody).data).url; const stream = await download.createReadStream(); if (!stream) r34FixtureFailure('R34_NATIVE_SYNTHETIC_DOWNLOAD_STREAM_REQUIRED'); const chunks: Buffer[] = []
  for await (const chunk of stream) { const value: unknown = chunk; if (!Buffer.isBuffer(value)) r34FixtureFailure('R34_NATIVE_SYNTHETIC_DOWNLOAD_BYTES_REQUIRED'); chunks.push(value) }
  const downloadedBytes = Buffer.concat(chunks).toString('utf8'); const actualDownload = ticket.status() === 200 && await download.failure() === null && download.suggestedFilename() === fixture.permittedFilename && download.url() === ticketUrl && downloadedBytes === fixture.permittedBytes
  const outside = await r34NativeOpen(actor, context.origin, String(fixture.path)); const concealed = (await visible(actor.page.getByTestId('employee-not-found')) || await visible(actor.page.getByTestId('employee-forbidden'))) && !await visible(actor.page.getByTestId('employee-file-list')) && !await visible(actor.page.getByTestId('file-download-' + fixture.documentId)) && !outside.text.includes(fixture.filename)
  if (Number(fixture.expiresAt) <= Date.now()) r34FixtureFailure('R34_NATIVE_ORIGINAL_SIGNED_URL_MUST_REMAIN_UNEXPIRED'); const originalSignedUrl = fixture.originalSignedUrl; const originalRequest = actor.page.waitForRequest(request => request.method() === 'GET' && new URL(request.url()).pathname === new URL(originalSignedUrl, context.origin).pathname); void originalRequest.catch(() => undefined); const reused = await actor.api('GET', originalSignedUrl, undefined, undefined, { binary: true }); const actualRequest = await originalRequest; const zeroAudit = (await context.requestAudit(reused, 'people.document.download_signed')).length === 0; const ownerStable = hash(ownerBefore) === hash(await context.db.rows('SELECT id, owner_type, owner_id, file_object_id, sha256, version FROM documents WHERE id IN (?, ?) ORDER BY id', [Number(fixture.documentId), Number(fixture.outsideDocumentId)])); const refused = reused.status === 404 && !String(reused.text ?? '').includes(String(fixture.bytes)) && actualRequest.url() === new URL(originalSignedUrl, context.origin).href && Number(fixture.expiresAt) > Date.now()
  const observed = { path: positive.path, revokedPath: outside.path, actorUserId: actor.identity, sameUser: actor.identity === Number(fixture.actorUserId), documentVisible, actualDownload, filename: download.suggestedFilename(), downloadedSha256: hash(downloadedBytes), concealed, reusedStatus: reused.status, unchangedSignedUrl: actualRequest.url() === new URL(fixture.originalSignedUrl, context.origin).href, unexpired: Number(fixture.expiresAt) > Date.now(), zeroAudit, ownerStable, requests: [...positive.statuses, ...outside.statuses], binding: fixture.binding, freshAuth: fixture.freshAuth }
  const passed = observed.sameUser && documentVisible && actualDownload && concealed && refused && zeroAudit && ownerStable && positive.errors.length === 0 && outside.errors.length === 0 && !observed.requests.some(status => status >= 500); record.check('native-document-scope-revoked', 'browser', 'Same fresh actor downloads B through the actual UI after losing A scope, cannot see A filename or page, and the original still-valid A signature remains404 with zero bytes/audit', observed, passed); context.fixtures['0212_native'] = { synthetic: true, ...observed }; r34PeopleNativeDone(record, passed, observed)
})
register(['BUG-0213'], async (context, record) => {
  const fixture = context.fixtures['0213_projection']; if (!fixture || typeof fixture.assignedPositionTitle !== 'string') r34FixtureFailure('R34_PROJECTION_NATIVE_FIXTURE_REQUIRED')
  const assignedPositionTitle = fixture.assignedPositionTitle
  const admin = await r34PeopleOperator(context); const positionFact = (page: Page): Locator => page.getByTestId('employee-summary').locator('dt').filter({ hasText: /^岗位$/ }).locator('..').locator('dd')
  const nullPage = await r34NativeOpen(admin, context.origin, '/hr/employees/' + fixture.unassignedEmploymentId); const nullPosition = (await positionFact(admin.page).textContent() ?? '').trim()
  const assignedPage = await r34NativeOpen(admin, context.origin, '/hr/employees/' + fixture.assignedEmploymentId); const assignedPosition = (await positionFact(admin.page).textContent() ?? '').trim()
  const actor = await context.session(String(fixture.actorLabel)); const hidden = await r34WithHiddenAssignmentPolicy(context, 'native', async () => {
    const hiddenPage = await r34NativeOpen(actor, context.origin, '/hr/employees/' + fixture.hiddenEmploymentId); const hiddenPosition = (await positionFact(actor.page).textContent() ?? '').trim(); const hiddenSummary = await actor.page.getByTestId('employee-summary').textContent() ?? ''
    return { hiddenPage, hiddenPosition, hiddenPositionConcealed: !hiddenSummary.includes(assignedPositionTitle) }
  })
  const observed = { nullPath: nullPage.path, assignedPath: assignedPage.path, hiddenPath: hidden.hiddenPage.path, nullPosition, hiddenPosition: hidden.hiddenPosition, assignedPosition, expectedAssigned: fixture.assignedPositionTitle, hiddenPositionConcealed: hidden.hiddenPositionConcealed, assignmentId: fixture.assignedId, positionId: fixture.assignedPositionId, requests: [...nullPage.statuses, ...assignedPage.statuses, ...hidden.hiddenPage.statuses] }; const passed = nullPosition === '未分配岗位' && hidden.hiddenPosition === '无权查看' && assignedPosition === fixture.assignedPositionTitle && observed.hiddenPositionConcealed && nullPage.errors.length === 0 && assignedPage.errors.length === 0 && hidden.hiddenPage.errors.length === 0 && !observed.requests.some(status => status >= 500)
  record.check('native-assignment-three-states', 'browser', { presentNull: '未分配岗位', hidden: '无权查看', assigned: fixture.assignedPositionTitle }, observed, passed); context.fixtures['0213_native'] = { synthetic: true, ...observed }; r34PeopleNativeDone(record, passed, observed)
})
register(['BUG-0214'], async (context, record) => {
  const fixture = context.fixtures['0214_change']; if (!fixture || typeof fixture.healthySchool !== 'string' || !Array.isArray(fixture.healthyAfter)) r34FixtureFailure('R34_CHANGE_NATIVE_FIXTURE_REQUIRED'); const admin = await r34PeopleOperator(context); const result = await r34NativeOpen(admin, context.origin, String(fixture.path)); await admin.page.getByRole('tab', { name: /变更申请/ }).click(); await settle(admin.page); const change = admin.page.getByTestId('employee-change-list')
  await change.getByRole('button', { name: '查看变更申请 #' + fixture.requestId, exact: true }).click(); await settle(admin.page); const failedDecision = await admin.page.getByTestId('change-decision').textContent() ?? ''; const failedEffect = await admin.page.getByTestId('change-effect').textContent() ?? ''; const failedCasePath = await admin.page.getByTestId('change-case-link').getAttribute('href'); const failedExact = failedDecision.includes('已通过') && failedEffect.includes('应用失败') && failedEffect.includes('执行 5 次') && failedEffect.includes('需要升级处理') && !failedEffect.includes('已应用') && failedCasePath === '/workflow/cases/' + fixture.caseId
  await change.getByRole('button', { name: '查看变更申请 #' + fixture.healthyRequestId, exact: true }).click(); await settle(admin.page); const healthyDecision = await admin.page.getByTestId('change-decision').textContent() ?? ''; const healthyEffect = await admin.page.getByTestId('change-effect').textContent() ?? ''; const healthyCasePath = await admin.page.getByTestId('change-case-link').getAttribute('href'); const healthyExact = healthyDecision.includes('已通过') && healthyEffect.includes('已应用') && healthyEffect.includes('执行 1 次') && !healthyEffect.includes('应用失败') && !healthyEffect.includes('需要升级处理') && healthyCasePath === '/workflow/cases/' + fixture.healthyCaseId
  await admin.page.getByRole('tab', { name: '教育经历', exact: true }).click(); await settle(admin.page); const education = admin.page.getByTestId('profile-education'); const currentVersionVisible = await visible(education) && (await education.textContent() ?? '').includes(fixture.healthySchool); const ownerStable = hash(fixture.healthyAfter) === hash(await context.db.rows('SELECT * FROM employee_educations WHERE employment_id = ? ORDER BY id', [Number(fixture.employmentId)])) && hash(fixture.healthyEffects) === hash(await context.db.rows('SELECT id, status, attempts, requires_escalation FROM effects WHERE case_id = ? ORDER BY id', [Number(fixture.healthyCaseId)])) && hash(fixture.healthyPersisted) === hash(await context.db.rows('SELECT case_id, status, effect_status, decided_by, decided_at FROM employee_change_requests WHERE id = ?', [Number(fixture.healthyRequestId)]))
  const observed = { path: result.path, requestId: fixture.requestId, caseId: fixture.caseId, effectId: fixture.effectId, failedDecision, failedEffect, failedCasePath, failedExact, healthyRequestId: fixture.healthyRequestId, healthyCaseId: fixture.healthyCaseId, healthyEffectId: fixture.healthyEffectId, healthyNewRecordId: fixture.healthyNewRecordId, healthyDecision, healthyEffect, healthyCasePath, healthyExact, currentVersionVisible, ownerStable, requests: result.statuses, errors: result.errors }; const passed = failedExact && healthyExact && currentVersionVisible && ownerStable && result.errors.length === 0 && !result.statuses.some(status => status >= 500)
  record.check('native-change-terminal-states-exact', 'browser', 'Exact independent request/case links distinguish APPROVED/FAILED at escalation from healthy APPROVED/APPLIED once, and the real education pane shows the new owning version', observed, passed); context.fixtures['0214_native'] = { synthetic: true, ...observed }; r34PeopleNativeDone(record, passed, observed)
})
/* R34 PEOPLE LIFECYCLE END */

async function r34AssociatedPerformanceDetail(context: ProbeContext, record: RecipeRecord): Promise<void> {
  try {
    const admin = await context.session('hr'); const date = await context.today(); const name = '合成绩效详情 ' + context.tag
    const cycle = await context.create('/v1/performance/cycles', { name, period_from: date, period_to: shiftDate(date, 30) }, ['cycle_id', 'id'])
    const path = '/performance/cycles/' + cycle.id; const before = await context.db.rows('SELECT id, name, period_from, period_to, status FROM performance_cycles WHERE id = ?', [cycle.id])
    const positive = await admin.api('GET', '/v1/performance/cycles?q=' + encodeURIComponent(name)); const projected = listOf(positive)
    const role = await r34CreateRole(context, 'performance_detail_no_read', { pages: ['performance', 'performance-cycle-detail'], capabilities: [], ui_permissions: [{ permission_key: 'talent.performance', operations: ['read'] }] })
    const denied = await provisionActor(context, 'performance_detail_no_read', [role]); const negative = await denied.api('GET', '/v1/performance/cycles?q=' + encodeURIComponent(name))
    const native = await r34NativeOpen(admin, context.origin, path); const nativePositive = await visible(admin.page.locator('[data-page="performance-cycle-detail"]')) && (await admin.page.locator('main').textContent() ?? '').includes(name)
    const hidden = await r34NativeOpen(denied, context.origin, path); const nativeNegative = await visible(denied.page.getByTestId('performance-detail-forbidden')) || await visible(denied.page.getByTestId('page-forbidden'))
    const after = await context.db.rows('SELECT id, name, period_from, period_to, status FROM performance_cycles WHERE id = ?', [cycle.id])
    const assertions = [{ name: 'cycle-owner-created', layer: 'owner_db', passes: before.length === 1 }, { name: 'cycle-positive-projection', layer: 'positive_api', passes: positive.status === 200 && projected.some(row => Number(row.cycle_id ?? row.id) === cycle.id) }, { name: 'cycle-no-read-refused', layer: 'negative_api', passes: negative.status === 403 }, { name: 'cycle-native-detail', layer: 'browser', passes: nativePositive && native.errors.length === 0 }, { name: 'cycle-native-no-read', layer: 'browser', passes: nativeNegative && hidden.errors.length === 0 }, { name: 'cycle-read-zero-owner', layer: 'downstream', passes: hash(before) === hash(after) }]
    const result = assertions.every(assertion => assertion.passes) ? 'PASS' : 'FAIL'
    context.fixtures.r34_performance_detail = { synthetic: true, cycleId: cycle.id, path, actorLabel: 'hr', deniedActorLabel: 'performance_detail_no_read', result, assertions, api: positive.provenance, negativeApi: negative.provenance }
    record.value.associated_regressions.push({ scope: 'R34_SIX_DETAIL_PAGES', page_code: 'performance-cycle-detail', result, cycleId: cycle.id, path, assertions, basis: 'The approved Step10 performance detail fixture uses the canonical Talent command and actual page/capability guards.' })
  } catch (error) {
    const code = (error as { code?: unknown }).code
    record.value.associated_regressions.push({ scope: 'R34_SIX_DETAIL_PAGES', page_code: 'performance-cycle-detail', result: 'BLOCKED', code: typeof code === 'string' ? code : 'R34_PERFORMANCE_DETAIL_FIXTURE_NOT_EXECUTED' })
  }
}

test.use({ storageState: { cookies: [], origins: [] }, trace: 'off', screenshot: 'off', video: 'off' })

test.describe('R34 independently numbered real defect evidence', () => {
  test.beforeAll(async ({ browser }) => {
    if (process.env.HRMS_RUNTIME_READY !== '1' && ram.runtimeReady !== true) throw new Error('NOT RUN: RUNTIME_READY is required before business/browser execution')
    const manifestPath = process.env.HRMS_R34_FIXTURE_MANIFEST
    if (selectedRecipes) {
      if (!Array.isArray(selectedRecipes) || selectedRecipes.length !== 60 || new Set(selectedRecipes).size !== 60 || !manifestPath) throw new Error('EXACT_CURRENT_RECIPE_MANIFEST_REQUIRED')
      const absolute = resolve(manifestPath)
      if (!absolute.endsWith('r34-implementation-20261229' + '/' + 'fixture-manifest.json') && !absolute.endsWith('r34-implementation-20261229' + '\\' + 'fixture-manifest.json')) throw new Error('CURRENT_SAFE_FIXTURE_MANIFEST_REQUIRED')
      manifest = JSON.parse(readFileSync(absolute, 'utf8')) as FixtureManifest
      if (manifest.schema !== 'factoryhr.r34.fixture-manifest.v1' || manifest.runtime.app_env !== 'production' || !manifest.runtime.source_parity_verified || manifest.frontend_url !== manifest.backend_url) throw new Error('SAME_SOURCE_PRODUCTION_RUNTIME_REQUIRED')
      const sourceLines = [...manifest.source_files].sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0).map(source => {
        const actual = createHash('sha256').update(readFileSync(resolve(process.cwd(), '..', source.file))).digest('hex')
        if (actual !== source.sha256.toLowerCase()) throw new Error('CURRENT_SOURCE_HASH_MISMATCH')
        return source.file + ':' + actual
      })
      if (createHash('sha256').update(sourceLines.join('\n')).digest('hex') !== manifest.source_fingerprint) throw new Error('CURRENT_SOURCE_FINGERPRINT_MISMATCH')
      for (const recipe of selectedRecipes) {
        const fixed = acceptance[recipe]
        if (!fixed || !fixed.required_names.length || !fixed.required_layers.length || !fixed.applicability_basis) throw new Error('FIXED_ORIGINAL_ACCEPTANCE_REQUIRED')
        if (recipe === 'BUG-0215/1' && (fixed.required_native || fixed.required_mcp)) throw new Error('API_ONLY_RECIPE_APPLICABILITY_REQUIRED')
        if (fixed.required_native && !nativeHandlers.has(recipe)) throw new Error('NATIVE_RECIPE_EXECUTOR_REQUIRED')
      }
    }
    ram.browser = browser
    const installerUsername = process.env.HRMS_R34_INSTALLER_USER
    const fixturePassword = process.env.HRMS_DEMO_PASSWORD
    if (selectedRecipes && (!installerUsername || !fixturePassword)) throw new Error('CURRENT_SYNTHETIC_INSTALLER_CREDENTIALS_REQUIRED')
    const credentials = { ...(ram.credentials as Record<string, Credentials> | undefined), ...(installerUsername && fixturePassword ? { installer: { username: installerUsername, password: fixturePassword } } : {}) }
    context = new harness.ProbeContext({ ...ram, credentials, browser, runtimeReady: true, actorRole: 'hr', recipeExecutors,
      origin: manifest?.frontend_url ?? process.env.HRMS_FRONTEND_URL ?? process.env.HRMS_BACKEND_URL ?? 'http://localhost:5180',
      ...(manifest ? { businessDate: manifest.business_date, companyTimezone: manifest.company_timezone,
        runtimeProject: manifest.runtime.project, fixtures: manifest.fixtures ?? {},
        sourceProvenance: { run_id: manifest.run_id, source_fingerprint: manifest.source_fingerprint, source_files: manifest.source_files, runtime: manifest.runtime } } : {}),
    })
    if (selectedRecipes) restoreLoginSchedule = r34InstallLoginSchedule(context)
    if (manifest && manifestPath) {
      manifest.execution_run_id = context.runId
      manifest.acceptance = Object.fromEntries((selectedRecipes ?? []).map(recipe => [recipe, acceptance[recipe]!]))
      writeFileSync(resolve(manifestPath), JSON.stringify(manifest, null, 2), 'utf8')
    }
    const states = !selectedRecipes ? ram.nativeStorageStates as Record<string, Awaited<ReturnType<BrowserContext['storageState']>>> | undefined : undefined
    for (const [role, state] of Object.entries(states ?? {})) {
      const nativeContext = await browser.newContext({ storageState: state, locale: 'zh-CN', timezoneId: manifest?.company_timezone ?? 'Asia/Shanghai' })
      borrowedContexts.push(nativeContext)
      const page = await nativeContext.newPage()
      await page.goto(context.origin, { waitUntil: 'domcontentloaded' })
      context.sessions[role] = await new harness.NativeSession(nativeContext, page, context.origin).verify()
    }
  })

  test.afterAll(async () => {
    try {
      if (!context) return
      try {
        const reportingAuthority = context.fixtures.r34ManagerReportingAuthority
        if (reportingAuthority?.synthetic && reportingAuthority.restoreStatus !== 'RESTORED') {
          try {
            const restored = await r34ReplaceActorRoles(context, Number(reportingAuthority.userId), [], 'r34-report-existing-manager-final-restore')
            reportingAuthority.restoreStatus = restored.status === 200 ? 'RESTORED' : 'FAILED'
            reportingAuthority.restored = restored.provenance
          } catch { reportingAuthority.restoreStatus = 'FAILED' }
        }
        await timeRestoreSeedAuthorities(context)
        await context.close()
        for (const nativeContext of borrowedContexts) await nativeContext.close()
      } finally {
        const current = harness.evidenceOf(context)
        const provenance = current.provenance as Evidence | undefined
        if (provenance) provenance.native_spec_sha256 = createHash('sha256').update(readFileSync(resolve(process.cwd(), 'tests/e2e/real/full-audit-defect-closure.spec.ts'))).digest('hex')
        for (const [view, output] of [['api_db', process.env.HRMS_R34_API_EVIDENCE], ['browser', process.env.HRMS_STEP18_BROWSER_EVIDENCE]] as const) {
          if (!output) continue
          const absolute = resolve(output)
          const expectedName = view === 'api_db' ? 'api-db-evidence.json' : 'browser-evidence.json'
          if (!absolute.endsWith(expectedName) || /[\\/]evidence[\\/]v26-form-search[\\/]|R32/i.test(absolute)) r34FixtureFailure('CURRENT_SAFE_EVIDENCE_PATH_REQUIRED')
          mkdirSync(resolve(absolute, '..'), { recursive: true })
          writeFileSync(absolute, JSON.stringify({ ...current, evidence_view: view, same_context_full_ledger: true }, null, 2), 'utf8')
        }
        if (manifest && process.env.HRMS_R34_FIXTURE_MANIFEST) {
          manifest.fixtures = context.fixtures
          writeFileSync(resolve(process.env.HRMS_R34_FIXTURE_MANIFEST), JSON.stringify(manifest, null, 2), 'utf8')
        }
      }
      if (selectedRecipes) {
        const executed = context.records.filter(record => selectedRecipes.includes(record.value.recipe_id))
        expect(executed.map(record => record.value.recipe_id).sort(), 'All selected recipes must retain one current context ledger').toEqual([...selectedRecipes].sort())
        expect(executed.filter(record => record.value.result !== 'PASS').map(record => ({ recipe_id: record.value.recipe_id, result: record.value.result })), 'Independent required evidence remains fail-closed after every selected recipe executes').toEqual([])
      }
    } finally {
      restoreLoginSchedule?.()
      restoreLoginSchedule = undefined
    }
  })

  for (const row of harness.registry) {
    row.recipes.forEach((requirement, branch) => {
      const recipeId = row.bug_id + '/' + (branch + 1)
      if (selectedRecipes && !selectedRecipes.includes(recipeId)) return
      test('@real ' + row.bug_id + ' branch' + (branch + 1) + ' ' + requirement.fixture_loop, async () => {
        test.setTimeout(selectedRecipes ? R34_SELECTED_RECIPE_TIMEOUT_MS : 180_000)
        const record = context.record(row.bug_id, branch)
        record.value.execution_run_id = context.runId
        const fixed = acceptance[recipeId]
        if (selectedRecipes && fixed) record.require(...fixed.required_names)
        try {
          // The existing harness stops once an assertion has started. API must
          // precede browser assertions so no original owning path is skipped.
          await harness.runRecipe(context, record)
          const native = nativeHandlers.get(recipeId)
          if (native && record.value.execution_state !== 'BLOCKED') await native(context, record)
          else if (fixed && !fixed.required_native) {
            record.required.delete('original-browser-criterion')
            record.value.remaining_criteria = record.value.remaining_criteria.filter(item => item.code !== 'BROWSER_CRITERION_NOT_EXECUTED')
            record.value.associated_regressions.push({ scope: 'NATIVE_UI_NOT_APPLICABLE', result: 'NOT RUN', basis: fixed.applicability_basis, required_native: false, required_mcp: false })
          }
          if (recipeId === 'BUG-0230/1' && record.value.execution_state !== 'BLOCKED') await r34AssociatedPerformanceDetail(context, record)
        } catch (error) {
          const candidate = error as { code?: string }
          if (candidate.code && /^[A-Z][A-Z0-9_:.-]{0,100}$/.test(candidate.code)) record.block(candidate.code)
          else {
            const safeName = error instanceof Error && /^[A-Za-z][A-Za-z0-9]{0,30}$/.test(error.name) ? error.name : 'UNKNOWN_ERROR'
            const firstLine = error instanceof Error ? (error.message.split('\n')[0] ?? '') : ''
            const safeFailure = /^[A-Z][A-Z0-9_:.-]{0,100}$/.test(firstLine) || /^(?:expect\(received\)\.(?:toBe|toContainText)|Timed out \d+ms waiting for expect\()/.test(firstLine) ? firstLine.slice(0, 220) : safeName
            const operation = firstLine.match(/^(?:page|locator)\.[A-Za-z]{1,40}/)?.[0]
            const testId = error instanceof Error ? error.message.match(/getByTestId\(['"]([A-Za-z0-9_-]{1,100})['"]\)/)?.[1] : undefined
            record.check('native-execution-completed', 'browser', 'All original native assertions executed', { error: safeName, failure: safeFailure, ...(operation ? { operation } : {}), ...(testId ? { testId } : {}) }, false)
          }
        } finally {
          const reportingAuthority = context.fixtures.r34ManagerReportingAuthority
          if (recipeId === 'BUG-0167/1' && reportingAuthority?.synthetic && reportingAuthority.restoreStatus !== 'RESTORED') {
            try {
              const restored = await r34ReplaceActorRoles(context, Number(reportingAuthority.userId), [], 'r34-report-existing-manager-restore')
              reportingAuthority.restoreStatus = restored.status === 200 ? 'RESTORED' : 'FAILED'
              reportingAuthority.restored = restored.provenance
              record.value.associated_regressions.push({ scope: 'SYNTHETIC_MANAGER_AUTHORITY_RESTORE', result: restored.status === 200 ? 'PASS' : 'FAIL', userId: reportingAuthority.userId, originalRoles: [], status: restored.status, provenance: restored.provenance })
              if (restored.status !== 200) record.block('R34_EXISTING_MANAGER_AUTHORITY_RESTORE_REQUIRED')
            } catch {
              reportingAuthority.restoreStatus = 'FAILED'
              record.block('R34_EXISTING_MANAGER_AUTHORITY_RESTORE_REQUIRED')
            }
          }
          await timeRestoreSeedAuthorities(context, recipeId, record)
          record.finalize()
        }
        process.stderr.write('[safe-r34-result] ' + JSON.stringify({ recipe_id: recipeId, execution_run_id: context.runId, result: record.value.result, assertions: record.value.assertions.length,
          failed: record.value.assertions.filter(assertion => assertion.result === 'FAIL').map(assertion => ({ name: assertion.name, expected: assertion.expected, observed: assertion.observed })) }) + '\n')
        if (!selectedRecipes) expect(record.value.result, recipeId + ' independent evidence status; details remain in safe current numbered evidence').toBe('PASS')
      })
    })
  }
})
