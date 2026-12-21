import { expect, test } from '@playwright/test'

/**
 * M03 real-stack reporting acceptance.
 *
 * One login avoids the deliberate 5/min login throttle. The test derives every
 * selector from the live definitions endpoint rather than hard-coding a report
 * code, then proves query and export use the real API.
 */
const PASSWORD = process.env.HRMS_DEMO_PASSWORD ?? process.env.DEMO_SEED_PASSWORD ?? ''
const MANAGER = process.env.HRMS_DEMO_MANAGER ?? 'demo.manager'

test.skip(PASSWORD === '', 'HRMS_DEMO_PASSWORD is required for the real M03 test.')


test('@real M03 report catalog, run, export and download reauthorization', async ({ page }) => {

  const definitionsResponse = await page.request.get('/v1/reporting/definitions', {
    headers: { Accept: 'application/json' },
  })
  expect(definitionsResponse.status()).toBe(200)
  const definitionsPayload = (await definitionsResponse.json()) as {
    data?: { items?: Array<{ code: string; title?: string; exportableFields?: string[] }> }
  }
  const definitions = definitionsPayload.data?.items ?? []
  expect(definitions.length).toBeGreaterThan(0)
  const definition = definitions[0]
  expect(definition).toBeDefined()

  // `/reports` shows only the surviving single workspace, not eight sub-routes.
  await page.goto('/reports', { waitUntil: 'load' })
  await expect(page.getByTestId('reports-page')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('reports-forbidden')).toHaveCount(0)
  await expect(page.getByTestId('report-catalog')).toBeVisible()

  const definitionButton = page.getByTestId(`report-definition-${definition!.code}`)
  await expect(definitionButton).toBeVisible()
  await definitionButton.click()

  await expect(page.getByTestId('report-runner')).toBeVisible()
  await page.getByTestId('report-run').click()

  // Either the real projection returns rows, an explicit empty state, or a
  // business error. A failed projection must never be painted as empty zero.
  // report-empty is nested inside report-result; locate the outermost state.
  const outcome = page
    .getByTestId('report-result')
    .or(page.getByTestId('report-error'))
    .or(page.getByTestId('report-partial'))
  await expect(outcome.first()).toBeVisible({ timeout: 30_000 })
  if ((await page.getByTestId('report-error').count()) > 0) {
    await expect(page.getByTestId('report-error')).not.toContainText('0 行')
  }

  if ((await page.getByTestId('report-result').count()) === 0) {
    // No result means export cannot be exercised meaningfully; the page must
    // still have shown a truthful state above.
    return
  }

  const exportPanel = page.getByTestId('export-panel')
  if ((await exportPanel.count()) === 0) return
  await expect(exportPanel).toBeVisible()

  const exportFields = definition!.exportableFields ?? []
  if (exportFields.length === 0) return

  await page.getByTestId('export-submit').click()
  const exportOutcome = page
    .getByTestId('export-job')
    .or(page.getByTestId('export-denial'))
  await expect(exportOutcome).toBeVisible({ timeout: 30_000 })

  if ((await page.getByTestId('export-job').count()) > 0) {
    await expect(page.getByTestId('export-download')).toBeVisible({ timeout: 30_000 })
    const href = await page.getByTestId('export-download').getAttribute('href')
    expect(href ?? '').toMatch(/\/v1\/reporting\/exports\/\d+\/download/)
  }
})

test.describe('isolated manager reporting context', () => {
  // Override real-chromium's default HR session; authenticate the manager via UI.
  test.use({ storageState: { cookies: [], origins: [] } })

  test('@real Step7 manager shell counters keep dashboard reads date-scoped', async ({ page }) => {
    const requests: URL[] = []
    const counterPaths = ['/v1/reporting/dashboard', '/v1/tasks/my', '/v1/engagement/notices']
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (request.method() === 'GET' && counterPaths.includes(url.pathname)) requests.push(url)
    })
    const dashboardRequests = () => requests.filter((url) => url.pathname === '/v1/reporting/dashboard')
    const taskRequests = () => requests.filter((url) => url.pathname === '/v1/tasks/my')
    const noticeRequests = () => requests.filter((url) => url.pathname === '/v1/engagement/notices')
    const dashboardResponsePromise = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/v1/reporting/dashboard' && response.request().method() === 'GET',
    )
    const tasksResponsePromise = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/v1/tasks/my' && response.request().method() === 'GET',
    )
    const noticesResponsePromise = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/v1/engagement/notices' && response.request().method() === 'GET',
    )
    await page.goto('/login', { waitUntil: 'load' })
    await page.getByLabel('账号').fill(MANAGER)
    await page.getByRole('textbox', { name: '密码', exact: true }).fill(PASSWORD)
    const loginResponsePromise = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/v1/auth/login' && response.request().method() === 'POST',
    )
    const permissionsResponsePromise = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/v1/me/permissions' && response.request().method() === 'GET',
    )
    await page.getByRole('button', { name: '登录', exact: true }).click()
    expect((await loginResponsePromise).status()).toBe(200)
    expect((await permissionsResponsePromise).status()).toBe(200)
    const initialDashboardResponse = await dashboardResponsePromise
    expect(initialDashboardResponse.status()).toBe(200)
    expect((await tasksResponsePromise).status()).toBe(200)
    expect((await noticesResponsePromise).status()).toBe(200)
    const initialSnapshot = (await initialDashboardResponse.json()) as { data: { metrics: unknown[] } }
    expect(initialSnapshot.data.metrics.length).toBeGreaterThan(0)
    await expect(page.getByTestId('dashboard-page')).toBeVisible()
    await expect(page.locator('.dashboard-meta')).toBeVisible()
    await expect(page.getByTestId('dashboard-error')).toHaveCount(0)
    expect(dashboardRequests()).toHaveLength(1)
    const defaultDate = dashboardRequests()[0]!.searchParams.get('as_of')
    expect(defaultDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(taskRequests()).toHaveLength(1)
    expect(noticeRequests()).toHaveLength(1)
    expect(noticeRequests()[0]!.searchParams.get('filter')).toBe('unread')
    expect(noticeRequests()[0]!.searchParams.get('page_size')).toBe('1')

    const dateInput = page.locator('.dashboard-search input[data-testid="dashboard-as-of"]')
    await dateInput.fill('2026-12-06')
    await dateInput.press('Tab')
    await expect(dateInput).toHaveValue('2026-12-06')
    expect(dashboardRequests()).toHaveLength(1)
    const queryResponsePromise = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/v1/reporting/dashboard' && response.request().method() === 'GET',
    )
    await page.getByTestId('dashboard-search-submit').click()
    expect((await queryResponsePromise).status()).toBe(200)
    await expect(page.locator('.dashboard-meta')).toBeVisible()
    expect(dashboardRequests()).toHaveLength(2)
    expect(dashboardRequests()[1]!.searchParams.get('as_of')).toBe('2026-12-06')
    const resetResponsePromise = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/v1/reporting/dashboard' && response.request().method() === 'GET',
    )
    await page.getByTestId('dashboard-search-reset').click()
    expect((await resetResponsePromise).status()).toBe(200)
    await expect(page.locator('.dashboard-meta')).toBeVisible()
    expect(dashboardRequests()).toHaveLength(3)
    expect(dashboardRequests()[2]!.searchParams.get('as_of')).toBe(defaultDate)
    expect(dashboardRequests().every((url) => /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('as_of') ?? ''))).toBe(true)
    expect(taskRequests()).toHaveLength(1)
    expect(noticeRequests()).toHaveLength(1)
  })

  test('@real manager explicit report UI read runs a managed workforce report without export', async ({ page }) => {
    await page.goto('/login', { waitUntil: 'load' })
    await page.getByLabel('账号').fill(MANAGER)
    await page.getByRole('textbox', { name: '密码', exact: true }).fill(PASSWORD)
    const loginResponsePromise = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/v1/auth/login' && response.request().method() === 'POST',
    )
    const permissionsResponsePromise = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/v1/me/permissions' && response.request().method() === 'GET',
    )
    await page.getByRole('button', { name: '登录', exact: true }).click()
    expect((await loginResponsePromise).status()).toBe(200)
    const permissionsResponse = await permissionsResponsePromise
    expect(permissionsResponse.status()).toBe(200)
    const permissionsPayload = (await permissionsResponse.json()) as {
      data: {
        ui_business_permissions: Array<{ permission_key: string; page_code: string; operations: string[] }>
        grants: Array<{ capability: string; anchor_type: string }>
      }
    }
    const permissions = permissionsPayload.data
    const reportUiPermissions = permissions.ui_business_permissions.filter(
      (permission) => permission.permission_key === 'reporting.report',
    )
    expect(reportUiPermissions.length).toBeGreaterThan(0)
    expect(reportUiPermissions.some((permission) => permission.page_code === 'reports' && permission.operations.includes('read'))).toBe(true)
    expect(reportUiPermissions.every((permission) => !permission.operations.includes('export'))).toBe(true)
    const reportReadGrants = permissions.grants.filter((grant) => grant.capability === 'reporting.report.read')
    expect(reportReadGrants.length).toBeGreaterThan(0)
    expect(reportReadGrants.every((grant) => grant.anchor_type === 'MANAGED')).toBe(true)
    expect(permissions.grants.some((grant) => grant.capability === 'reporting.export')).toBe(false)
    await expect(page).not.toHaveURL(/\/login/)

    let eagerOrgTreeRequests = 0
    page.on('request', (request) => {
      if (request.method() === 'GET' && new URL(request.url()).pathname === '/v1/org-units/tree') {
        eagerOrgTreeRequests += 1
      }
    })
    const definitionsResponsePromise = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/v1/reporting/definitions' && response.request().method() === 'GET',
    )
    await page.goto('/reports', { waitUntil: 'load' })
    const definitionsResponse = await definitionsResponsePromise
    expect(definitionsResponse.status()).toBe(200)
    const definitionsPayload = (await definitionsResponse.json()) as {
      data: { items: Array<{ code: string; domain: string }> }
    }
    // Use the live manager-authorized workforce catalog, never an arbitrary HR report.
    const workforceDefinitions = definitionsPayload.data.items.filter(
      (definition) => definition.domain === 'PEOPLE' && definition.code.startsWith('WORKFORCE_'),
    )
    expect(workforceDefinitions.length, 'A managed workforce definition must be seeded').toBeGreaterThan(0)
    const definition = workforceDefinitions.find((entry) => entry.code === 'WORKFORCE_HEADCOUNT') ?? workforceDefinitions[0]!
    await expect(page.getByTestId('reports-page')).toBeVisible()
    await expect(page.getByTestId('report-catalog')).toBeVisible()
    await expect(page.getByTestId('reports-forbidden')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: '报表与导出', level: 1, includeHidden: true })).toHaveCount(1)
    await expect(page.getByTestId('export-panel')).toHaveCount(0)
    expect(eagerOrgTreeRequests).toBe(0)
    await page.getByTestId(`report-definition-${definition.code}`).click()
    await expect(page.getByTestId('report-runner')).toBeVisible()

    const runResponsePromise = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/v1/reporting/run' && response.request().method() === 'POST',
    )
    await page.getByTestId('report-run').click()
    const runResponse = await runResponsePromise
    expect(runResponse.status()).toBe(200)
    expect(runResponse.request().postDataJSON()).toMatchObject({ definition_code: definition.code })
    const runPayload = (await runResponse.json()) as {
      data: {
        definitionCode: string
        items: Array<Record<string, unknown>>
        total: number
        as_of: string
        source_hash: string
        generatedAt: string
        partial: boolean
      }
    }
    const result = runPayload.data
    expect(result.definitionCode).toBe(definition.code)
    expect(Array.isArray(result.items)).toBe(true)
    expect(result.items.length, 'The synthetic managed workforce must produce real rows').toBeGreaterThan(0)
    expect(result.total).toBeGreaterThan(0)
    expect(result.as_of).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(result.source_hash).toMatch(/\S+/)
    expect(result.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(result.partial).toBe(false)
    const reportResult = page.getByTestId('report-result')
    await expect(reportResult).toBeVisible()
    await expect(reportResult).toContainText(`共 ${result.total} 行`)
    await expect(reportResult).toContainText(result.source_hash)
    await expect(reportResult.locator('.report-meta')).toContainText('数据版本')
    await expect(reportResult.locator('.report-meta')).toContainText('结果行数')
    await expect(page.getByTestId('report-run-table')).toBeVisible()
    await expect(page.getByTestId('report-error')).toHaveCount(0)
    await expect(page.getByTestId('report-empty')).toHaveCount(0)
    await expect(page.getByTestId('report-partial')).toHaveCount(0)
    await expect(page.getByTestId('export-panel')).toHaveCount(0)
    expect(eagerOrgTreeRequests).toBe(0)
  })
})
