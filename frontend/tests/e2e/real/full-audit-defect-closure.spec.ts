import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { browserFetch, idempotency } from './support/sessionApi'

/** Real native browser evidence. No storageState files, mocked HTTP or traces. */
type EvidenceStatus = 'PASS' | 'FAIL' | 'NOT RUN' | 'BLOCKED'
type Evidence = Record<string, unknown>
type Requirement = { trigger: string; expected: string; browser_fact: string; fixture_loop: string }
type RegistryRow = { bug_id: string; acceptance: string; recipes: Requirement[] }
type ApiResponse = { status: number; body: Record<string, unknown>; provenance?: Evidence }
type NativeSession = { page: Page; identity: number; api: (method: string, path: string, data?: unknown, key?: string) => Promise<ApiResponse>; verify: () => Promise<NativeSession> }
type RecipeRecord = {
  value: { bug_id: string; recipe_id: string; result: EvidenceStatus; assertions: Evidence[]; associated_regressions: Evidence[]; remaining_criteria: Evidence[] }
  requirement: Requirement
  required: Set<string>
  require: (...names: string[]) => RecipeRecord
  check: (name: string, layer: string, expected: unknown, observed: unknown, passes: boolean, provenance?: Evidence) => boolean
  http: (name: string, response: ApiResponse, statuses: number | number[], reason?: string) => boolean
  pending: (code: string, expected?: string) => RecipeRecord
  block: (code: string) => void
  finalize: () => Evidence
}
type ProbeContext = {
  origin: string
  tag: string
  fixtures: Record<string, Record<string, unknown>>
  records: RecipeRecord[]
  sessions: Record<string, NativeSession>
  session: (role?: string) => Promise<NativeSession>
  record: (id: string, branch?: number) => RecipeRecord
  today: () => Promise<string>
  close: () => Promise<void>
  db: { count: (table: string, where?: string, params?: (number | string)[]) => Promise<number> }
}
type Harness = {
  registry: RegistryRow[]
  ProbeContext: new (options: Record<string, unknown>) => ProbeContext
  NativeSession: new (context: BrowserContext, page: Page, origin: string) => NativeSession
  runRecipe: (context: ProbeContext, record: RecipeRecord) => Promise<void>
  evidenceOf: (context: ProbeContext) => Evidence
  mergeEvidence: (previous: Evidence | undefined, current: Evidence) => Evidence
}
const require = createRequire(import.meta.url)
const harness = require('../../../../docs/testing/evidence/audit-remediation-20261229/run-api-db-probes.cjs') as Harness
const ram = (globalThis as typeof globalThis & { __FACTORYHR_STEP18_RAM__?: Record<string, unknown> }).__FACTORYHR_STEP18_RAM__ ?? {}
const nativeHandlers = new Map<string, (context: ProbeContext, record: RecipeRecord) => Promise<void>>()
let context: ProbeContext
const borrowedContexts: BrowserContext[] = []

function register(ids: string[], handler: (context: ProbeContext, record: RecipeRecord) => Promise<void>): void {
  for (const id of ids) nativeHandlers.set(id, handler)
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
  await page.waitForLoadState('networkidle')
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

register(['BUG-0225', 'BUG-0231'], async (context, record) => {
  const actor = await context.session('admin'); const page = actor.page
  const widths = record.value.bug_id === 'BUG-0231' ? [1920, 1440, 640, 375] : [1920, 640]
  const observed: Evidence[] = []; let requests = 0; let complete = true
  const listener = (request: { url: () => string; method: () => string }) => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/v1/employees/onboard') requests++ }
  page.on('request', listener)
  try {
    for (const width of widths) {
      await page.setViewportSize({ width, height: width === 1920 ? 1080 : width === 375 ? 812 : 900 })
      await page.goto(context.origin + '/hr/employees'); await expect(page.getByTestId('employee-create')).toBeVisible()
      for (const pending of [false, true]) {
        await page.getByTestId('employee-create').click(); const dialog = page.getByRole('dialog', { name: '新建员工' })
        await expect(dialog).toBeVisible(); const checkbox = dialog.getByTestId('compensation-pending')
        await checkbox.scrollIntoViewIfNeeded(); await checkbox.setChecked(pending)
        await expect(checkbox.getByRole('checkbox')).toBeChecked({ checked: pending }); await checkbox.getByRole('checkbox').focus()
        await expect(checkbox.getByRole('checkbox')).toBeFocused()
        await expect(dialog.getByTestId('employee-salary-yuan')).toHaveCount(pending ? 0 : 1)
        await settle(page); const initial = await drawerGeometry(dialog)
        const save = dialog.getByRole('button', { name: '保存', exact: true }); const cancel = dialog.getByRole('button', { name: '取消', exact: true })
        if (width !== 375) { await expect(save).toBeInViewport({ ratio: 1 }); await expect(cancel).toBeInViewport({ ratio: 1 }) }
        await save.click(); await expect(dialog.getByTestId('employee-drawer-error')).toContainText('请检查标记的字段')
        await expect(dialog.locator('.el-form-item__error')).toHaveCount(pending ? 4 : 5); await settle(page)
        await checkbox.scrollIntoViewIfNeeded(); const validated = await drawerGeometry(dialog)
        for (const [stage, geometry] of [['initial', initial], ['validated', validated]] as const) {
          const name = 'geometry-' + width + '-' + pending + '-' + stage
          record.require(name)
          const localOverflow = Object.entries(geometry.overflow).filter(([name]) => name !== 'document').every(([, overflow]) => !overflow)
          const passed = geometry.label === '薪酬待补（先建立员工，补齐前不能计算工资）' && geometry.help?.includes(pending ? 'COMPENSATION_PENDING' : '已确认的工资金额') === true && geometry.containerType === 'inline-size' && geometry.form.width <= 759 && JSON.stringify(geometry.columns) === '[1,1,1,1]' && Object.values(geometry.containment).every(value => value === null || value === true) && Object.values(geometry.intersections).every(value => value === null || value === false) && geometry.helpPosition === 'static' && geometry.errors.every(error => error.insideOwner && error.collisions === 0 && error.position === 'static') && localOverflow && (width === 375 || !geometry.overflow.document)
          record.check(name, 'browser', { width, pending, stage, originalViewport: width !== 375, containment: true, collisions: 0, columns: [1, 1, 1, 1], normalFlow: true, localOverflow: false }, geometry, passed)
          complete &&= passed
        }
        if (width === 375) record.value.associated_regressions.push({ scope: 'PREEXISTING_WHOLE_640_DRAWER_AT_375', result: validated.wholeDrawerVisible ? 'PASS' : 'LIMITATION', observed: { wholeDrawerVisible: validated.wholeDrawerVisible, drawer: validated.drawer, viewportWidth: width }, note: '375 local field geometry is separate from original1920/1440/640 acceptance and existing whole drawer clipping.' })
        observed.push({ width, pending, errorCount: validated.errors.length, measured: true })
        await cancel.click(); await expect(dialog).toBeHidden()
      }
    }
    record.require('empty-submit-zero-post'); record.check('empty-submit-zero-post', 'browser', 0, requests, requests === 0)
    finishBrowser(record, complete && requests === 0, observed)
    if (record.value.bug_id === 'BUG-0225') {
      const asOf = await context.today()
      const invalidEmployeeNo = context.tag + '_invalid_0225'
      const intentCount = await context.db.count('lifecycle_intents')
      const response = await actor.api('POST', '/v1/employees/onboard', { person: { given_name: '合成验证', family_name: '' }, employment: { employee_no: invalidEmployeeNo, hire_date: asOf, employment_type: 'FULL_TIME' }, assignment: { org_unit_id: 20 }, terms: { salary_minor: 0, currency: 'CNY' } }, idempotency('server-validation-0225'))
      record.require('server-multi-field-422', 'server-field-associations', 'server-zero-lifecycle-intent', 'server-zero-employee', 'server-zero-success-audit')
      record.http('server-multi-field-422', response, 422)
      record.check('server-validation-error-code', 'negative_api', 'VALIDATION_FAILED', response.body.code, response.body.code === 'VALIDATION_FAILED')
      const fields = response.body.data?.fields as Record<string, unknown> | undefined
      const expected = ['person.family_name', 'terms.salary_minor']
      record.check('server-field-associations', 'negative_api', expected, Object.keys(fields ?? {}).sort(), expected.every(name => Object.hasOwn(fields ?? {}, name)) && !Object.hasOwn(fields ?? {}, 'employment.employee_no'))
      const intents = await context.db.count('lifecycle_intents')
      record.check('server-zero-lifecycle-intent', 'owner_db', intentCount, intents, intents === intentCount)
      const employees = await context.db.count('employments', 'employee_no = ?', [invalidEmployeeNo])
      record.check('server-zero-employee', 'owner_db', 0, employees, employees === 0)
      const successAudit = await context.db.count('audit_events', 'request_id = ? AND action = ?', [String(response.provenance?.request_id ?? ''), 'people.employee.onboarded'])
      record.check('server-zero-success-audit', 'downstream', 0, successAudit, successAudit === 0, response.provenance)
      record.value.remaining_criteria = record.value.remaining_criteria.filter(item => item.code !== 'INDEPENDENT_REAL_SERVER_MULTI_FIELD_422_NOT_EXECUTED')
    }
  } finally { page.off('request', listener) }
})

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

register(['BUG-0230'], async (context, record) => {
  const fixture = context.fixtures.specialistSubject
  if (!fixture?.synthetic || typeof fixture.employmentId !== 'number') { record.block('KNOWN_SPECIALIST_SUBJECT_REQUIRED'); return }
  const paths = [
    { name: 'positions', page: '/hr/positions', root: 'position-filter', api: '/v1/positions', deny: '/v1/positions', payload: { code: context.tag + '_denied', title: '合成拒绝岗位' } },
    { name: 'movements', page: '/hr/movements', root: 'movement-filters', api: '/v1/cases', deny: '/v1/lifecycle/transfers', payload: { employment_id: fixture.employmentId } },
    { name: 'contracts', page: '/hr/contracts', root: 'contract-table', api: '/v1/employments/contracts', deny: '/v1/employments/' + fixture.employmentId + '/contracts', payload: { contract_no: context.tag + '_denied', contract_type: 'FIXED_TERM', start_date: await context.today() } },
  ]
  for (const role of ['specialist', 'specialistNew']) {
    const actor = await context.session(role)
    for (const surface of paths) {
      await actor.page.goto(context.origin + surface.page); await settle(actor.page)
      const actual = await visible(actor.page.getByTestId(surface.root)); record.require(role + '-' + surface.name + '-root', role + '-' + surface.name + '-http', role + '-' + surface.name + '-write-denied')
      record.check(role + '-' + surface.name + '-root', 'browser', 'Real root content for exact page', { contentVisible: actual, loginVisible: await visible(actor.page.locator('input[type="password"]')) }, actual && !await visible(actor.page.locator('input[type="password"]')))
      const read = await actor.api('GET', surface.api); record.http(role + '-' + surface.name + '-http', read, 200)
      const deny = await actor.api('POST', surface.deny, surface.payload, idempotency('specialist-denial')); record.http(role + '-' + surface.name + '-write-denied', deny, 403)
    }
    await actor.page.goto(context.origin + '/hr/employees/' + fixture.employmentId); await settle(actor.page)
    const detail = await actor.api('GET', '/v1/employees/' + fixture.employmentId)
    record.require(role + '-detail-http'); record.http(role + '-detail-http', detail, 200)
    record.check(role + '-detail-root', 'browser', 'Real employee detail content', { forbidden: await visible(actor.page.getByTestId('employee-forbidden')), notFound: await visible(actor.page.getByTestId('employee-not-found')), contentVisible: await visible(actor.page.getByTestId('employee-summary')) }, !await visible(actor.page.getByTestId('employee-forbidden')) && !await visible(actor.page.getByTestId('employee-not-found')) && await visible(actor.page.getByTestId('employee-summary')))
  }
  record.pending('INDEPENDENT_NO_READ_PAGE_ACTORS_NOT_EXECUTED', 'Each exact page with read removed must show its native fallback and issue no hidden read request; action/object/field grants stay independently proved.')
  record.pending('NEGATIVE_ZERO_BUSINESS_INCREMENT_NOT_EXECUTED', 'Each unauthorized command must have independent owner/audit/outbox/effect zero increments.')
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

test.use({ storageState: { cookies: [], origins: [] }, trace: 'off', screenshot: 'off', video: 'off' })

test.describe('Step18 independently numbered real defect evidence', () => {
  test.beforeAll(async ({ browser }) => {
    if (process.env.HRMS_RUNTIME_READY !== '1' && ram.runtimeReady !== true) throw new Error('NOT RUN: RUNTIME_READY is required before business/browser execution')
    ram.browser = browser
    context = new harness.ProbeContext({ ...ram, browser, runtimeReady: true, origin: process.env.HRMS_FRONTEND_URL ?? process.env.HRMS_BACKEND_URL ?? 'http://localhost:5180' })
    const states = ram.nativeStorageStates as Record<string, Awaited<ReturnType<BrowserContext['storageState']>>> | undefined
    for (const [role, state] of Object.entries(states ?? {})) {
      const nativeContext = await browser.newContext({ storageState: state, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' })
      borrowedContexts.push(nativeContext)
      const page = await nativeContext.newPage()
      await page.goto(context.origin, { waitUntil: 'domcontentloaded' })
      context.sessions[role] = await new harness.NativeSession(nativeContext, page, context.origin).verify()
    }
  })

  test.afterAll(async () => {
    if (!context) return
    await context.close()
    for (const nativeContext of borrowedContexts) await nativeContext.close()
    const output = process.env.HRMS_STEP18_BROWSER_EVIDENCE
    if (output) {
      const absolute = resolve(output)
      if (!absolute.endsWith('browser-evidence.json') || /[\\/]evidence[\\/]v26-form-search[\\/]|R32/i.test(absolute)) throw new Error('CURRENT_SAFE_BROWSER_EVIDENCE_PATH_REQUIRED')
      mkdirSync(resolve(absolute, '..'), { recursive: true })
      const previous = existsSync(absolute) ? JSON.parse(readFileSync(absolute, 'utf8')) as Evidence : undefined
      const current = harness.evidenceOf(context)
      const provenance = current.provenance as Evidence | undefined
      if (provenance) provenance.native_spec_sha256 = createHash('sha256').update(readFileSync(resolve(process.cwd(), 'tests/e2e/real/full-audit-defect-closure.spec.ts'))).digest('hex')
      const evidence = harness.mergeEvidence(previous, current)
      writeFileSync(absolute, JSON.stringify(evidence, null, 2), 'utf8')
    }
  })

  for (const row of harness.registry) {
    row.recipes.forEach((requirement, branch) => {
      test('@real ' + row.bug_id + ' branch' + (branch + 1) + ' ' + requirement.fixture_loop, async () => {
        const record = context.record(row.bug_id, branch)
        try {
          const native = nativeHandlers.get(row.bug_id)
          if (native && branch === 0) await native(context, record)
          else await harness.runRecipe(context, record)
        } catch (error) {
          const candidate = error as { code?: string }
          if (candidate.code && /^[A-Z][A-Z0-9_:.-]{0,100}$/.test(candidate.code)) record.block(candidate.code)
          else {
            const safeName = error instanceof Error && /^[A-Za-z][A-Za-z0-9]{0,30}$/.test(error.name) ? error.name : 'UNKNOWN_ERROR'
            const firstLine = error instanceof Error ? (error.message.split('\n')[0] ?? '') : ''
            const safeFailure = /^[A-Z][A-Z0-9_:.-]{0,100}$/.test(firstLine) || /^(?:expect\(received\)\.(?:toBe|toContainText)|Timed out \d+ms waiting for expect\()/.test(firstLine) ? firstLine.slice(0, 220) : safeName
            record.check('native-execution-completed', 'browser', 'All original native assertions executed', { error: safeName, failure: safeFailure }, false)
          }
        } finally { record.finalize() }
        const status = record.value.result
        process.stderr.write('[safe-step18-result] ' + JSON.stringify({ id: row.bug_id, result: record.value.result, assertions: record.value.assertions.length, failed: record.value.assertions.filter(assertion => assertion.result === 'FAIL').map(assertion => ({ name: assertion.name, expected: assertion.expected, observed: assertion.observed })) }) + '\n')
        expect(status, row.bug_id + '/' + (branch + 1) + ' independent evidence status; details remain in safe numbered evidence').toBe('PASS')
      })
    })
  }
})

