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
  const leaveDay = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10)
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
  const leaveBody = leaveCreate.body as { data?: { case_id?: number }; case_id?: number }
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
