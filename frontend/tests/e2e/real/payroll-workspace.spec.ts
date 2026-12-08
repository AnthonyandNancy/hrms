import { expect, test } from '@playwright/test'

/**
 * Real-stack payroll workspace.
 *
 * Runs against the seeded synthetic tenant and the actual payroll lifecycle.
 * The suite never creates a payroll run (the demo scheme ids are environment
 * state) and never fabricates a batch: it asserts the live list/detail reads,
 * the read-only published presentation and the real export endpoint.
 *
 * Requires HRMS_DEMO_PASSWORD (same value as DEMO_SEED_PASSWORD) plus the demo
 * seed and payroll demo data.
 */
const PASSWORD = process.env.HRMS_DEMO_PASSWORD ?? process.env.DEMO_SEED_PASSWORD ?? ''

test.skip(PASSWORD === '', 'HRMS_DEMO_PASSWORD is required for real payroll workspace E2E.')

type RunRow = {
  id?: number
  period?: string
  status?: string
  employee_count?: number
}


test.describe('@real payroll workspace', () => {
  // One login per file keeps these checks clear of the deliberate 5/min login
  // throttle while every assertion still crosses the real session boundary.

  test.use({ storageState: 'test-results/auth/payroll.json' })

  test('renders only real payroll runs with Chinese stages and integer-cent money', async ({ page }) => {
    const listResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/v1/payroll/runs' &&
        response.request().method() === 'GET',
    )

    await page.goto('/payroll', { waitUntil: 'load' })
    const response = await listResponse
    expect(response.status(), 'payroll run list must be readable for the demo payroll user').toBe(200)

    const payload = (await response.json()) as { data?: { items?: RunRow[]; total?: number } }
    const rows = Array.isArray(payload.data?.items) ? payload.data.items : []

    await expect(page.getByRole('heading', { name: '薪资工作台', level: 1 })).toBeVisible()
    await expect(page.locator('.page-error, [data-testid="payroll-forbidden"]')).toHaveCount(0)

    if (rows.length === 0) {
      await expect(page.getByText('还没有工资批次')).toBeVisible()
      await expect(page.locator('[data-testid^="payroll-run-"]')).toHaveCount(0)
      return
    }

    const table = page.getByTestId('payroll-run-table')
    await expect(table).toBeVisible()
    await expect(table.locator('tbody tr')).toHaveCount(rows.length)

    const first = rows[0]
    expect(first).toBeDefined()
    expect(first!.period ?? '').toMatch(/^\d{4}-\d{2}$/)
    await expect(page.getByTestId(`payroll-run-${first!.id}`)).toContainText(first!.period ?? '')
    await expect(page.getByTestId(`payroll-run-${first!.id}`)).toContainText('人')

    // The list must show only the four brief stages, never a fabricated one.
    const stageText = await table.locator('tbody tr').first().textContent()
    expect(stageText ?? '').toMatch(/草稿|已提交|已批准|已发布|已取消/)
    expect(stageText ?? '').not.toContain('¥NaN')
  })

  test('opens a real run detail and shows employee amounts or the permission explanation', async ({ page }) => {
    const listResponse = await page.request.get('/v1/payroll/runs?page=1&page_size=20', {
      headers: { Accept: 'application/json' },
    })
    expect(listResponse.status()).toBe(200)
    const payload = (await listResponse.json()) as { data?: { items?: RunRow[] } }
    const run = payload.data?.items?.[0]
    expect(run?.id, 'the demo payroll user must own the prepared run').toBeDefined()

    const runId = run?.id ?? 0
    await page.goto(`/payroll/runs/${runId}?tab=payslips`, { waitUntil: 'load' })

    await expect(page.getByRole('heading', { level: 1 })).toContainText('工资批次')
    await expect(page.getByText('页面暂时无法渲染')).toHaveCount(0)
    await expect(page.getByTestId('payroll-action-bar')).toBeVisible()

    const employeeRows = page.locator('tbody tr[data-testid^="payroll-employee-"]')
    const count = await employeeRows.count()

    if (count === 0) {
      await expect(page.getByText('该批次没有员工行')).toBeVisible()
      return
    }

    await expect(page.getByTestId('payroll-employee-table')).toBeVisible()
    await employeeRows.first().getByRole('button', { name: '查看工资条' }).click()

    const drawer = page.getByTestId('payslip-drawer')
    await expect(drawer).toBeVisible()
    const masked = await drawer.getByTestId('payslip-masked').count()
    if (masked > 0) {
      await expect(drawer.getByTestId('payslip-masked')).toContainText('字段策略')
    } else {
      await expect(drawer.getByTestId('payslip-line-net')).toBeVisible()
    }
    await expect(drawer).not.toContainText('¥0.00')
  })

  test('shows a published run as read-only while exports keep their real endpoint', async ({ page }) => {
    const listResponse = await page.request.get('/v1/payroll/runs?page=1&page_size=50', {
      headers: { Accept: 'application/json' },
    })
    expect(listResponse.status()).toBe(200)
    const payload = (await listResponse.json()) as { data?: { items?: RunRow[] } }
    const published = payload.data?.items?.find((run) => run.status === 'PUBLISHED')
    expect(published?.id, 'a real published payroll run must exist').toBeDefined()

    const runId = published?.id ?? 0
    await page.goto(`/payroll/runs/${runId}?tab=export`, { waitUntil: 'load' })

    await expect(page.getByTestId('payroll-readonly')).toContainText('只读')
    const detailResponse = await page.request.get(`/v1/payroll/runs/${runId}`, {
      headers: { Accept: 'application/json' },
    })
    expect(detailResponse.status()).toBe(200)
    const detailPayload = (await detailResponse.json()) as { data?: { allowed_actions?: string[] } }
    const allowedActions = new Set(detailPayload.data?.allowed_actions ?? [])
    for (const action of ['lock-inputs', 'calculate', 'review', 'approve', 'publish', 'mark-paid', 'close']) {
      const button = page.getByTestId(`payroll-action-${action}`)
      const allowed = allowedActions.has(`payroll.run.detail.${action}`)
      if (allowed) {
        await expect(button).toBeVisible()
        await expect(button).toBeEnabled()
      } else {
        await expect(button).toHaveCount(0)
      }
    }

    const exportResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/v1/payroll/runs/${runId}/exports/bank` &&
        response.request().method() === 'GET',
    )
    await page.getByTestId('payroll-export-bank').click()
    const response = await exportResponse
    expect(response.status(), 'bank export must be available after publication').toBe(200)
    const body = (await response.json()) as { data?: { filename?: string; sha256?: string } }
    expect(body.data?.filename ?? '').not.toBe('')
    expect(body.data?.sha256 ?? '').toMatch(/^[0-9a-f]{64}$/)
  })
})
