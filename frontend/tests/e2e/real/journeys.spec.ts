import { expect, test } from '@playwright/test'
import { browserFetch, idempotency } from './support/sessionApi'

/**
 * Real-backend journeys. These run against the seeded synthetic demo tenant
 * with the actual Laravel authorization engine, session cookie and CSRF
 * middleware. They are the evidence that the UI is wired to the real contract,
 * not only to the mock adapter.
 */
// The seeded demo password is never committed. The operator exports
// HRMS_DEMO_PASSWORD (the same value passed to DEMO_SEED_PASSWORD) before
// running this suite; without it the suite skips with an explicit reason.
const PASSWORD = process.env.HRMS_DEMO_PASSWORD ?? ''
const MISSING_PASSWORD = PASSWORD === ''

test.beforeEach(() => {
  test.skip(
    MISSING_PASSWORD,
    'HRMS_DEMO_PASSWORD is not set; export the password used to seed the demo tenant (DEMO_SEED_PASSWORD).',
  )
})


test.describe('@real real-backend journeys', () => {
  test('HR lands on the management workspace and sees its real account projection', async ({ page }) => {
    await page.goto('/workspace', { waitUntil: 'load' })
    await expect(page).toHaveURL(/\/workspace/)
    await expect(page.getByTestId('workspace-username')).toHaveText('demo.hr')
    await expect(page.getByTestId('workspace-shortcuts')).toBeVisible()
    // A business shortcut proves the management projection is populated from
    // the real capability-granted workspace read, not a local placeholder.
    await expect(page.locator('[data-testid^="workspace-shortcut-"]').first()).toBeVisible()
    await expect(page.getByText('页面暂时无法渲染')).toHaveCount(0)
  })

  test('unauthenticated visitor is redirected to login', async ({ browser }) => {
    const anonymous = await browser.newContext({ storageState: { cookies: [], origins: [] } })
    const anonymousPage = await anonymous.newPage()
    await anonymousPage.goto('/workspace')
    await expect(anonymousPage).toHaveURL(/\/login/)
    await anonymous.close()
  })

  test('HR can list employees from the real directory', async ({ page }) => {
    await page.goto('/workspace', { waitUntil: 'load' })
    await expect(page).toHaveURL(/\/workspace/)
    await page.goto('/hr/employees')
    await expect(page).toHaveURL(/\/hr\/employees/)
    await expect(page.locator('.employee-table tbody tr, table tbody tr').first()).toBeVisible()
    await expect(page.getByText(process.env.HRMS_UPGRADE_EMPLOYEE_NO ?? 'E002')).toBeVisible()
  })

  test('employee role cannot read the HR directory', async ({ browser }) => {
    const context = await browser.newContext({ storageState: 'test-results/auth/employee.json' })
    const page = await context.newPage()
    const resp = await page.request.get('/v1/employees?as_of=2026-11-23', {
      headers: { 'X-Legal-Entity-Id': '1' },
    })
    expect(resp.status()).toBe(403)
    await context.close()
  })

  test('session cookie is HttpOnly and the CSRF token is not in localStorage', async ({ page, context }) => {
    await page.goto('/workspace', { waitUntil: 'load' })
    await expect(page).toHaveURL(/\/workspace/)

    const cookies = await context.cookies()
    const session = cookies.find((c) => c.name === 'hrms_session')
    expect(session, 'session cookie must exist').toBeTruthy()
    expect(session?.httpOnly, 'session cookie must be HttpOnly').toBe(true)

    const storage = await page.evaluate(() => ({
      local: Object.keys(localStorage),
      session: Object.keys(sessionStorage),
    }))
    expect(storage.local.join(',')).not.toMatch(/token|csrf/i)
    expect(storage.session.join(',')).not.toMatch(/token|csrf/i)
  })


  test('HR can open dashboard, org tree, leave, attendance, notices and reports', async ({ page }) => {
    await page.goto('/workspace', { waitUntil: 'load' })
    await expect(page).toHaveURL(/\/workspace/)

    for (const [path, heading] of [
      ['/dashboard', /人力仪表盘/],
      ['/hr/departments', /部门工作台/],
      ['/leave', /请假与假期余额/],
      ['/attendance', /考勤工作台/],
      ['/notices', /公告工作台/],
      ['/reports', /报表与导出/],
    ] as const) {
      await page.goto(path)
      await expect(page.locator('h1').first()).toContainText(heading)
      // The error boundary is never an acceptable page state.
      await expect(page.getByText('页面暂时无法渲染')).toHaveCount(0)
    }

    await page.goto('/dashboard')
    await expect(page.getByText('页面暂时无法渲染')).toHaveCount(0)
    await page.goto('/hr/departments')
    await expect(page.getByText('页面暂时无法渲染')).toHaveCount(0)
    await page.goto('/reports')
    await expect(page.getByText('页面暂时无法渲染')).toHaveCount(0)
  })

  test('dashboard notice panel is populated from a real published notice', async ({ page }) => {
    await page.goto('/workspace', { waitUntil: 'load' })
    const title = `Synthetic dashboard notice ${Date.now()}`

    const created = await browserFetch(page, 'POST', '/v1/engagement/notices', {
      title,
      body: 'Synthetic notice created by the real-backend dashboard journey.',
      audience: 'ALL',
      audienceLabel: 'All employees',
      requiresAck: false,
    }, idempotency('synthetic-dashboard-notice'))
    expect(created.status, JSON.stringify(created.body)).toBe(201)
    const createdData = (created.body.data ?? {}) as Record<string, unknown>
    expect(createdData.status).toBe('DRAFT')
    const noticeId = Number(createdData.id)
    expect(Number.isInteger(noticeId)).toBe(true)

    const submitted = await browserFetch(page, 'POST', `/v1/engagement/notices/${noticeId}/submit`, {}, idempotency('synthetic-dashboard-submit'))
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(201)

    const decided = await browserFetch(page, 'POST', `/v1/engagement/notices/${noticeId}/decision`, {
      action: 'APPROVE',
      comment: 'Synthetic real-stack dashboard approval.',
    }, idempotency('synthetic-dashboard-decision'))
    expect(decided.status, JSON.stringify(decided.body)).toBe(200)

    const published = await browserFetch(page, 'POST', `/v1/engagement/notices/${noticeId}/publish`, {}, idempotency('synthetic-dashboard-publish'))
    expect(published.status, JSON.stringify(published.body)).toBe(200)
    expect(((published.body.data ?? {}) as Record<string, unknown>).status).toBe('PUBLISHED')

    await page.goto('/dashboard')
    await expect(page.locator('h1').first()).toContainText(/人力仪表盘|Welcome back/)
    await expect(page.getByTestId('dashboard-section-changes')).toContainText(title)
    // An empty panel would be honest, but it would not prove the panel is fed
    // from the real notice read seam. The published row above proves it is.
    await expect(page.getByText('当前没有可见公告。')).toHaveCount(0)
    await expect(page.getByText('页面暂时无法渲染')).toHaveCount(0)
  })

  test('login page is accessible with no critical axe violations', async ({ page }) => {
    await page.goto('/login')
    const { default: AxeBuilder } = await import('@axe-core/playwright')
    const results = await new AxeBuilder({ page }).analyze()
    const critical = results.violations.filter((v) => v.impact === 'critical')
    expect(critical, JSON.stringify(critical.map((v) => v.id))).toHaveLength(0)
  })
})
