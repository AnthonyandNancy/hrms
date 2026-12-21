import { expect, test } from '@playwright/test'

/**
 * M09-M12 real-stack acceptance.
 *
 * The suite logs in once and reuses that browser session. The deliberate login
 * throttle is never bypassed, and every assertion below is backed by the real
 * Laravel application, SQLite tenant and OpenAPI operations.
 */
const PASSWORD = process.env.HRMS_DEMO_PASSWORD ?? ''

test.skip(PASSWORD === '', 'HRMS_DEMO_PASSWORD is required for the real Time journey.')

test('@real M09-M12 management subjects, explicit pickers and real Time reads', async ({ page }) => {
  await page.goto('/workspace', { waitUntil: 'load' })
  const csrfResponse = await page.request.get('/v1/auth/csrf', { headers: { Accept: 'application/json' } })
  expect(csrfResponse.status()).toBe(200)
  const csrfBody = await csrfResponse.json() as { data?: { csrf_token?: string } }
  const csrf = String(csrfBody.data?.csrf_token ?? '')
  expect(csrf).not.toBe('')

  // page.request has its own cookie jar and is intentionally unauthenticated;
  // use the real page's fetch so this journey crosses the same session,
  // cookie and CSRF boundary as the application.
  const api = async (
    method: 'GET' | 'POST',
    path: string,
    body?: Record<string, unknown>,
    idempotencyKey?: string,
  ): Promise<{ status: number; body: unknown }> =>
    page.evaluate(async ({ method, path, body, idempotencyKey, csrf }) => {
      const headers: Record<string, string> = { Accept: 'application/json' }
      if (body !== undefined) headers['Content-Type'] = 'application/json'
      if (method === 'POST' && csrf !== '') headers['X-CSRF-Token'] = csrf
      if (idempotencyKey !== undefined) headers['Idempotency-Key'] = idempotencyKey
      const response = await fetch(path, {
        method,
        credentials: 'include',
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      return { status: response.status, body: await response.json().catch(() => null) }
    }, { method, path, body, idempotencyKey, csrf })

  // The management API requires an explicit subject for all four modules.
  for (const path of [
    '/v1/time/attendance?month=2026-11',
    '/v1/time/leave/balances',
    '/v1/time/overtime/requests',
    '/v1/travel/requests',
  ]) {
    const missing = await api('GET', path)
    expect(missing.status, `${path} must reject a missing management subject`).toBe(422)
  }

  const attendance = await api('GET', '/v1/time/attendance?month=2026-11&employment_id=1002')
  expect(attendance.status).toBe(200)
  expect((attendance.body as { data: { employment_id: number } }).data.employment_id).toBe(1002)

  const leave = await api('GET', '/v1/time/leave/balances?employment_id=1002')
  expect(leave.status).toBe(200)

  const overtime = await api('GET', '/v1/time/overtime/requests?employment_id=1002')
  expect(overtime.status).toBe(200)

  const travel = await api('GET', '/v1/travel/requests?view=team&employment_id=1002')
  expect(travel.status).toBe(200)

  const crossScope = await api('GET', '/v1/time/attendance?month=2026-11&employment_id=999999999')
  expect([403, 404]).toContain(crossScope.status)

  // Real management registration for another employee. The actor is demo.hr
  // (employment 1); subject 2 is a different business object.
  // A day-derived key and date make the evidence run both unique across days
  // and replay-safe within the same day. The subject has an active manager
  // assignment, so the real workflow can resolve an approval assignee.
  const leaveDay = new Date(Date.now() + (400 + Math.floor(Math.random() * 400)) * 86_400_000).toISOString().slice(0, 10)
  const upgradeSubject = process.env.HRMS_UPGRADE_EMPLOYEE_NO !== undefined
  const subjectId = upgradeSubject ? 1002 : 2
  const idempotencyKey = `v25-step9-leave-${leaveDay}-${subjectId}-${Date.now()}`
  const leavePayload = {
    employment_id: subjectId,
    leaveTypeCode: upgradeSubject ? 'UP_UNPAID' : 'PERSONAL',
    startDate: leaveDay,
    endDate: leaveDay,
    halfDay: false,
    reason: 'Synthetic V2.5 management registration for another employee.',
  }
  const leaveCreate = await api('POST', '/v1/time/leave/requests/on-behalf', leavePayload, idempotencyKey)
  expect([200, 201], JSON.stringify(leaveCreate.body)).toContain(leaveCreate.status)
  const leaveCaseId = Number((leaveCreate.body as { data?: { case_id?: number }; case_id?: number }).data?.case_id ?? (leaveCreate.body as { case_id?: number }).case_id)
  expect(leaveCaseId).toBeGreaterThan(0)

  // The same command replays the persisted result instead of creating a
  // duplicate case or ledger reservation.
  const replay = await api('POST', '/v1/time/leave/requests/on-behalf', leavePayload, idempotencyKey)
  expect(replay.status).toBe(200)
  const replayBody = replay.body as { data?: { case_id?: number }; case_id?: number }
  expect(Number(replayBody.data?.case_id ?? replayBody.case_id)).toBe(leaveCaseId)

  // Open the live management workspaces and prove the visible default is an
  // employee selector, not a self tab or a manual employment-ID field.
  for (const [path, heading, picker] of [
    ['/attendance', /考勤工作台/, 'attendance-employee-picker'],
    ['/leave', /请假与假期余额/, 'leave-on-behalf-subject'],
    ['/overtime', /加班工作台/, 'overtime-subject'],
    ['/travel', /出差工作台/, 'travel-subject'],
  ] as const) {
    await page.goto(path, { waitUntil: 'load' })
    await expect(page.locator('h1').first()).toContainText(heading)
    await expect(page.getByTestId(picker)).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('我的打卡')).toHaveCount(0)
    await expect(page.getByText('我的加班')).toHaveCount(0)
    await expect(page.getByPlaceholder(/员工任职 ID|员工 ID|employment/i)).toHaveCount(0)
    await expect(page.getByText('页面暂时无法渲染')).toHaveCount(0)
  }
})

/**
 * Step6 fixtures are provisioned by the real-stack owner, never by this suite:
 * MANAGED manager (employment 1), a COMPANY reader with no employment, and
 * ANNUAL grants of 1440/2880 minutes for subjects A/B. Every business call here
 * is read-only; selecting an employee is a draft until the query is submitted.
 */
test.describe('Step6 isolated read-only leave subjects', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  const subjectA = Number(process.env.HRMS_LEAVE_SUBJECT_A ?? '2')
  const subjectB = Number(process.env.HRMS_LEAVE_SUBJECT_B ?? '3')
  const actors = [
    { label: 'MANAGED manager', username: process.env.HRMS_DEMO_MANAGER ?? 'demo.manager', anchor: 'MANAGED', employmentId: 1 },
    { label: 'COMPANY reader without employment', username: process.env.HRMS_DEMO_LEAVE_READER ?? 'audit.leave-reader', anchor: 'COMPANY', employmentId: null },
  ] as const

  for (const actor of actors) {
    test(`@real Step6 ${actor.label}: explicit A/B reads, retained names and reset`, async ({ page }) => {
      expect(Number.isInteger(subjectA) && subjectA > 0).toBe(true)
      expect(Number.isInteger(subjectB) && subjectB > 0).toBe(true)
      expect(subjectA).not.toBe(subjectB)

      // Register before login: a reader may automatically land on /leave.
      // Keep full URLs so every query parameter, including employment_id, is
      // available to assertions across login, navigation, selection and reset.
      const employeeReads: URL[] = []
      const leaveReads: URL[] = []
      const leaveWrites: string[] = []
      page.on('request', (request) => {
        const url = new URL(request.url())
        if (request.method() === 'GET' && url.pathname === '/v1/employees') employeeReads.push(url)
        if (url.pathname.startsWith('/v1/time/leave/')) {
          if (request.method() === 'GET') leaveReads.push(url)
          else leaveWrites.push(`${request.method()} ${url.pathname}`)
        }
      })
      const personalReads = (): URL[] => leaveReads.filter((url) =>
        url.pathname === '/v1/time/leave/balances' || url.pathname === '/v1/time/leave/ledger',
      )
      const responseFor = (path: string, employmentId?: number | null) => page.waitForResponse((response) => {
        const url = new URL(response.url())
        return response.request().method() === 'GET' && url.pathname === path
          && (employmentId === undefined || url.searchParams.get('employment_id') === (employmentId === null ? null : String(employmentId)))
      })

      await page.goto('/login', { waitUntil: 'load' })
      await page.getByLabel('账号').fill(actor.username)
      await page.getByRole('textbox', { name: '密码', exact: true }).fill(PASSWORD)
      const loginResponse = page.waitForResponse((response) =>
        new URL(response.url()).pathname === '/v1/auth/login' && response.request().method() === 'POST',
      )
      const permissionsResponse = responseFor('/v1/me/permissions')
      await page.getByRole('button', { name: '登录', exact: true }).click()
      expect((await loginResponse).status()).toBe(200)
      const permissions = await permissionsResponse
      expect(permissions.status()).toBe(200)
      const projection = (await permissions.json()) as {
        data: {
          ui_business_permissions: Array<{ permission_key: string; page_code: string; operations: string[] }>
          grants: Array<{ capability: string; anchor_type: string }>
        }
      }
      const uiBusinessPermissions = projection.data.ui_business_permissions.filter((entry) => entry.permission_key === 'time.leave')
      expect(uiBusinessPermissions.length).toBeGreaterThan(0)
      expect(uiBusinessPermissions.some((entry) => entry.page_code === 'leave' && entry.operations.includes('read'))).toBe(true)
      expect(uiBusinessPermissions.every((entry) => entry.operations.every((operation) => operation === 'read'))).toBe(true)
      const relevantCapabilities = ['time.leave.read', 'time.leave.ledger.read', 'people.employee.read']
      const relevantGrants = projection.data.grants.filter((grant) =>
        grant.capability.startsWith('time.leave.') || grant.capability.startsWith('people.employee.'),
      )
      expect([...new Set(relevantGrants.map((grant) => grant.capability))].sort()).toEqual([...relevantCapabilities].sort())
      for (const capability of relevantCapabilities) {
        const grants = relevantGrants.filter((grant) => grant.capability === capability)
        expect(grants.length).toBeGreaterThan(0)
        expect(grants.every((grant) => grant.anchor_type === actor.anchor)).toBe(true)
      }
      await expect(page).not.toHaveURL(/\/login/)
      const me = await page.evaluate(async () => {
        const response = await fetch('/v1/me', { credentials: 'include', headers: { Accept: 'application/json' } })
        return { status: response.status, body: await response.json() as { data: { employment_id: number | null } } }
      })
      expect(me.status).toBe(200)
      expect(me.body.data).toHaveProperty('employment_id')
      expect(me.body.data.employment_id).toBe(actor.employmentId)

      const scopeResponse = responseFor('/v1/time/leave/requests', null)
      await page.goto('/leave?tab=requests', { waitUntil: 'load' })
      expect((await scopeResponse).status()).toBe(200)
      await expect(page.getByTestId('leave-tab-requests')).toBeVisible()
      await expect(page.getByTestId('leave-tab-requests')).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByTestId('leave-tab-balances')).toBeVisible()
      const picker = page.getByTestId('leave-on-behalf-subject')
      await expect(picker).toBeVisible()
      await expect(page.getByTestId('leave-subject-submit')).toBeEnabled()
      for (const entry of ['leave-on-behalf-open', 'open-leave-on-behalf', 'open-leave-request']) {
        await expect(page.getByTestId(entry)).toHaveCount(0)
      }
      expect(employeeReads, 'Employee directory must remain lazy through login and navigation').toHaveLength(0)
      expect(personalReads(), 'No personal balance/ledger request before an applied subject').toHaveLength(0)
      const requestsPanel = page.getByRole('tabpanel', { name: '请假台账', exact: true })
      await expect(requestsPanel).toBeVisible()

      const selectSubject = async (employmentId: number): Promise<string> => {
        await picker.getByRole('combobox').click()
        const option = page.getByTestId(`employee-option-${employmentId}`)
        await expect(option).toBeVisible()
        const name = (await option.locator('.object-picker__title').innerText()).trim()
        expect(name).not.toBe('')
        expect(name).not.toContain('未知选项')
        await option.click()
        await expect(picker.locator('.object-picker__selection')).toHaveText(name)
        return name
      }
      const querySubject = async (employmentId: number, minutes: number): Promise<void> => {
        const balanceResponse = responseFor('/v1/time/leave/balances', employmentId)
        const ledgerResponse = page.waitForResponse((response) => {
          const url = new URL(response.url())
          return response.request().method() === 'GET' && url.pathname === '/v1/time/leave/ledger'
            && url.searchParams.get('employment_id') === String(employmentId) && url.searchParams.get('leave_type') === 'ANNUAL'
        })
        await page.getByTestId('leave-subject-submit').click()
        const balance = await balanceResponse
        expect(balance.status()).toBe(200)
        expect(new URL(balance.url()).searchParams.get('employment_id')).toBe(String(employmentId))
        const balancePayload = await balance.json() as { data: Array<{ leaveTypeCode: string; availableMinutes: number; available: number }> }
        expect(balancePayload.data.find((row) => row.leaveTypeCode === 'ANNUAL')).toMatchObject({ availableMinutes: minutes, available: minutes / 480 })
        const ledger = await ledgerResponse
        expect(ledger.status()).toBe(200)
        expect(new URL(ledger.url()).searchParams.get('employment_id')).toBe(String(employmentId))
        const ledgerPayload = await ledger.json() as { data: { leave_type_code: string; closing_minutes: number; entries: unknown[] } }
        expect(ledgerPayload.data.leave_type_code).toBe('ANNUAL')
        expect(ledgerPayload.data.closing_minutes).toBe(minutes)
        expect(ledgerPayload.data.entries.length, 'Seeded real ledger entries are required').toBeGreaterThan(0)
        await expect(page.getByTestId('leave-subject-submit')).toBeEnabled()
        await expect(page.getByTestId('leave-partial')).toHaveCount(0)
        await expect(requestsPanel.getByTestId('leave-ledger-empty')).toHaveCount(0)
      }

      const nameA = await selectSubject(subjectA)
      expect(employeeReads.length).toBeGreaterThan(0)
      expect(personalReads(), 'Selecting A must not apply the draft').toHaveLength(0)
      await querySubject(subjectA, 1440)
      const annualCard = requestsPanel.getByTestId('leave-balance-ANNUAL')
      const closing = requestsPanel.getByTestId('leave-ledger-closing')
      await expect(annualCard).toContainText(/3\s*天/)
      await expect(closing).toHaveText(/3\s*天/)
      await expect(picker.locator('.object-picker__selection')).toHaveText(nameA)
      await expect(picker).not.toContainText('未知选项')

      const readsBeforeB = personalReads().length
      const nameB = await selectSubject(subjectB)
      expect(nameB).not.toBe(nameA)
      expect(personalReads(), 'Selecting B must leave A applied until query').toHaveLength(readsBeforeB)
      expect(personalReads().some((url) => url.searchParams.get('employment_id') === String(subjectB))).toBe(false)
      await expect(annualCard).toContainText(/3\s*天/)
      await expect(closing).toHaveText(/3\s*天/)
      await querySubject(subjectB, 2880)
      await expect(annualCard).toContainText(/6\s*天/)
      await expect(annualCard).not.toContainText(/3\s*天/)
      await expect(closing).toHaveText(/6\s*天/)
      await expect(closing).not.toHaveText(/3\s*天/)
      await expect(picker.locator('.object-picker__selection')).toHaveText(nameB)
      await expect(picker).not.toContainText('未知选项')

      const readsBeforeReset = personalReads().length
      const resetResponse = responseFor('/v1/time/leave/requests', null)
      await page.getByTestId('leave-subject-reset').click()
      expect((await resetResponse).status()).toBe(200)
      await expect(page.getByTestId('leave-subject-submit')).toBeEnabled()
      await expect(picker.locator('.object-picker__selection')).toHaveCount(0)
      await expect(requestsPanel.getByTestId('leave-balance-ANNUAL')).toHaveCount(0)
      await expect(requestsPanel.getByTestId('leave-ledger-closing')).toHaveCount(0)
      expect(personalReads(), 'Reset restores scope requests without a personal read').toHaveLength(readsBeforeReset)
      expect(personalReads().every((url) => url.searchParams.has('employment_id')), 'Never request bare balances or ledger').toBe(true)
      expect(personalReads().every((url) => [String(subjectA), String(subjectB)].includes(url.searchParams.get('employment_id') ?? ''))).toBe(true)
      expect(leaveWrites).toEqual([])

      if (actor.anchor === 'MANAGED') {
        // The COMPANY reader legitimately reads company-wide; the MANAGED
        // manager relates only to A/B and must be rejected for employment 4.
        const outside = await page.evaluate(async () => {
          const response = await fetch('/v1/time/leave/ledger?leave_type=ANNUAL&employment_id=4', {
            credentials: 'include', headers: { Accept: 'application/json' },
          })
          return response.status
        })
        expect([403, 404]).toContain(outside)
      }
    })
  }
})

/**
 * Step 19 real HTTP -> database queue worker -> closed Time fact journey.
 *
 * The test deliberately does not start a worker. The runner must start a
 * finite worker against the same application environment after this browser
 * test has enqueued work. Without the explicit opt-in this test is reported
 * as skipped, never as a false acceptance pass.
 */
test.describe('Step19 real Time recalculation and independent close', () => {
  const enabled = process.env.HRMS_STEP19_ENABLED === '1'
  const month = process.env.HRMS_TIME_MONTH ?? '2026-10'
  const password = process.env.HRMS_DEMO_PASSWORD ?? ''
  const subjectId = Number(process.env.HRMS_TIME_EMPLOYMENT_ID ?? '1')

  test.skip(!enabled, 'Set HRMS_STEP19_ENABLED=1 to run the real Step19 journey.')
  test.skip(password === '', 'HRMS_DEMO_PASSWORD is required for the real Step19 journey.')

  test('@real Step19 historical HTTP queue, attendance and close', async ({ page }) => {
    test.setTimeout(180_000)
    expect(/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)).toBe(true)
    expect(Number.isInteger(subjectId) && subjectId > 0).toBe(true)

    await page.goto('/login', { waitUntil: 'load' })
    await page.getByLabel('账号').fill(process.env.HRMS_DEMO_USERNAME ?? 'audit.admin')
      await page.getByRole('textbox', { name: '密码', exact: true }).fill(password)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await expect(page).not.toHaveURL(/\/login$/)

    const csrfResponse = await page.request.get('/v1/auth/csrf', { headers: { Accept: 'application/json' } })
    expect(csrfResponse.status()).toBe(200)
    const csrfBody = await csrfResponse.json() as { data?: { csrf_token?: string } }
    const csrf = String(csrfBody.data?.csrf_token ?? '')
    expect(csrf).not.toBe('')

    type ApiBody = {
      code?: string
      data?: {
        id?: number
        status?: string
        items?: Array<{ month?: string; code?: string; id?: number; status?: string }>
        fact_version?: number
        source_hash?: string
        failedUnits?: number
        totalUnits?: number
      }
    }
    const api = async (
      method: 'GET' | 'POST',
      path: string,
      body?: Record<string, unknown>,
      idempotencyKey?: string,
    ): Promise<{ status: number; body: ApiBody }> => page.evaluate(async ({ method, path, body, idempotencyKey, csrf }) => {
      const headers: Record<string, string> = { Accept: 'application/json' }
      if (body !== undefined) headers['Content-Type'] = 'application/json'
      if (method === 'POST') headers['X-CSRF-Token'] = csrf
      if (idempotencyKey !== undefined) headers['Idempotency-Key'] = idempotencyKey
      const response = await fetch(path, {
        method,
        credentials: 'include',
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      return { status: response.status, body: await response.json().catch(() => null) }
    }, { method, path, body, idempotencyKey, csrf })

    const calendar = await api('GET', `/v1/time/calendars?year=${month.slice(0, 4)}`)
    expect(calendar.status).toBe(200)

    const closingList = await api('GET', `/v1/time/attendance/closings?month=${month}`)
    expect(closingList.status).toBe(200)
    const existingClosure = (closingList.body?.data?.items ?? []).find((item) => item.month === month)
    expect(existingClosure, 'Choose an open historical month; existing closed facts cannot stand in for a fresh queue execution').toBeUndefined()

    let shiftId = 0
    const shifts = await api('GET', `/v1/time/shifts?as_of=${month}-01`)
    expect(shifts.status).toBe(200)
    const existingShift = (shifts.body?.data?.items ?? []).find((item) => item.code === 'SYNTH-AUDIT-STD')
    if (existingShift !== undefined) {
      shiftId = Number(existingShift.id)
    } else {
      const shift = await api('POST', '/v1/time/shifts', {
        code: 'SYNTH-AUDIT-STD',
        name: 'Synthetic Audit Standard',
        start_local_time: '09:00',
        end_local_time: '18:00',
        crosses_midnight: false,
        break_minutes: 60,
        late_grace_minutes: 0,
        early_grace_minutes: 0,
        standard_hours_decimal: '8',
        valid_from: `${month.slice(0, 4)}-01-01`,
        valid_to: '9999-12-31',
      }, `step19-shift-${month}`)
      expect([200, 201]).toContain(shift.status)
      shiftId = Number(shift.body?.data?.id)
    }
    expect(shiftId).toBeGreaterThan(0)

    const rules = await api('GET', `/v1/time/attendance/rules?as_of=${month}-01`)
    expect(rules.status).toBe(200)
    if ((rules.body?.data?.items ?? []).length === 0) {
      const rule = await api('POST', '/v1/time/attendance/rules', {
        version: `SYNTH-TIME-${month}`,
        effective_from: `${month.slice(0, 4)}-01-01`,
        config: { count_break: true, overtime_after_scheduled: true },
      }, `step19-rule-${month}`)
      expect([200, 201]).toContain(rule.status)
    }

    const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()
    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = `${month}-${String(day).padStart(2, '0')}`
      const schedule = await api('POST', '/v1/time/shift-schedules', {
        employment_id: subjectId,
        business_date: date,
        shift_template_id: shiftId,
      }, `step19-schedule-${subjectId}-${date}`)
      expect([200, 201]).toContain(schedule.status)
    }

    const recalculate = await api('POST', '/v1/time/attendance/recalculate', { month, employment_id: subjectId }, `step19-recalculate-${subjectId}-${month}`)
    expect([200, 202]).toContain(recalculate.status)
    expect(['QUEUED', 'RUNNING', 'COMPLETED']).toContain(recalculate.body?.data?.status)
    const jobId = Number(recalculate.body?.data?.id)
    expect(jobId).toBeGreaterThan(0)

    let terminal: ApiBody['data'] | undefined
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const observed = await api('GET', `/v1/time/attendance/recalculations/${jobId}`)
      expect(observed.status).toBe(200)
      terminal = observed.body?.data
      if (terminal?.status !== undefined && ['COMPLETED', 'FAILED', 'BLOCKED'].includes(terminal.status)) break
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    expect(terminal).toBeDefined()
    expect(terminal?.status, 'The externally managed finite worker must reach a terminal state').toBe('COMPLETED')
    expect(terminal?.failedUnits).toBe(0)
    expect(terminal?.totalUnits).toBeGreaterThan(0)

    const attendance = await api('GET', `/v1/time/attendance/${subjectId}?month=${month}&from=${month}-01&to=${month}-${String(daysInMonth).padStart(2, '0')}`)
    expect(attendance.status).toBe(200)
    expect(attendance.body?.data?.items?.length).toBe(daysInMonth)

    const closing = await api('POST', '/v1/time/attendance/closings', { month }, `step19-close-${month}`)
    expect([200, 201]).toContain(closing.status)
    expect(closing.body?.data?.status).toBe('CLOSED')
    expect(closing.body?.data?.fact_version).toBeGreaterThan(0)
    expect(closing.body?.data?.source_hash).toMatch(/^[a-f0-9]{64}$/)

    await page.goto(`/attendance?employee=${subjectId}&month=${month}&tab=closing`, { waitUntil: 'load' })
    await expect(page.getByTestId('attendance-closing-tab')).toBeVisible()
    await expect(page.getByTestId('attendance-recalculation-subject')).toContainText('已选员工')
    await expect(page).toHaveURL(new RegExp(`/attendance[?]employee=${subjectId}.*month=${month}`))
  })
})
