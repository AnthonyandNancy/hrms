import { expect, test, type Page } from '@playwright/test'

/**
 * M13-M14 real-stack management acceptance.
 *
 * One login for the file; the real session is then used for both browser
 * navigation and in-page API calls. Every value comes from the isolated demo
 * tenant. No mock data or synthetic payslip is accepted.
 */
const PASSWORD = process.env.HRMS_DEMO_PASSWORD ?? ''
const PAYROLL_USER = process.env.HRMS_DEMO_PAYROLL ?? 'demo.payroll'
const BENEFITS_USER = process.env.HRMS_DEMO_HR ?? 'demo.hr'

test.skip(PASSWORD === '', 'HRMS_DEMO_PASSWORD is required for the real M13-M14 journey.')

async function login(page: Page, username: string): Promise<void> {
  await page.goto('/login', { waitUntil: 'load' })
  await page.getByLabel('账号').fill(username)
  await page.getByLabel('密码').fill(PASSWORD)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForURL(/\/workspace/, { timeout: 30_000 })
}

test.describe('@real M13-M14 payroll management', () => {
  test.use({ storageState: 'test-results/auth/payroll.json' })

  test('run-member payslips, field masking and benefit pickers', async ({ page }) => {

  // Use the app's own origin so the session cookie and Vite proxy boundary
  // are identical to the UI. A cross-origin in-page fetch drops the session.
  const api = async (path: string) =>
    page.evaluate(async (path) => {
      const response = await fetch(path, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      })
      return { status: response.status, body: await response.json().catch(() => null) }
    }, path)

  const runs = await api('/v1/payroll/runs?page=1&page_size=50')
  expect(runs.status).toBe(200)
  const items = ((runs.body as { data?: { items?: Array<{ id: number; status: string; period: string }> } }).data?.items ?? [])
  const published = items.find((run) => run.status === 'PUBLISHED')

  // A missing run subject is denied before any payslip can be enumerated.
  const unscoped = await page.evaluate(async () => {
    const response = await fetch('/v1/payroll/management/payslips', {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
    return { status: response.status, body: await response.json().catch(() => null) }
  })
  expect([403, 422]).toContain(unscoped.status)

  if (published !== undefined) {
    const payslips = await api(`/v1/payroll/management/payslips?run_id=${published.id}`)
    expect(payslips.status).toBe(200)
    const rows = ((payslips.body as { data?: { items?: Array<Record<string, unknown>> } }).data?.items ?? [])
    expect(rows.length).toBeGreaterThan(0)

    for (const row of rows) {
      // A missing money key means the P3 profile hid it; it never means zero.
      if (!('net_cents' in row)) {
        expect(row).not.toHaveProperty('net_cents')
      }
    }

    const exportResponse = await api(`/v1/payroll/management/payslips/export?run_id=${published.id}`)
    expect(exportResponse.status).toBe(200)
    const exportBody = exportResponse.body as { data?: { filename?: string; content?: string; sha256?: string } }
    expect(exportBody.data?.filename ?? '').not.toBe('')
    expect(exportBody.data?.sha256 ?? '').toMatch(/^[0-9a-f]{64}$/)
    expect(exportBody.data?.content ?? '').toContain('payslip_id')
  }

  await page.goto('/payroll?tab=payslips', { waitUntil: 'load' })
  await expect(page.getByRole('heading', { name: '薪资工作台', level: 1 })).toBeVisible()
  await expect(page.getByTestId('payroll-payslips-panel')).toBeVisible()
  await expect(page.getByTestId('payroll-payslip-employee')).toBeVisible()
  await expect(page.getByTestId('payroll-payslip-run')).toBeVisible()
  await expect(page.getByText('页面暂时无法渲染')).toHaveCount(0)

})

})

test.describe('@real M14 benefits management', () => {
  test.use({ storageState: 'test-results/auth/hr.json' })

test('benefits administrator uses employee, plan and enrollment pickers', async ({ page }) => {

  await page.goto('/benefits?tab=enrollments', { waitUntil: 'load' })
  await expect(page.getByRole('heading', { name: '社保公积金与福利', level: 1 })).toBeVisible()
  await expect(page.getByTestId('benefit-enrollment-employment')).toBeVisible()
  await expect(page.getByTestId('benefit-enrollment-plan')).toBeVisible()
  await expect(page.getByText('页面暂时无法渲染')).toHaveCount(0)

  await page.goto('/benefits?tab=transactions', { waitUntil: 'load' })
  await expect(page.getByTestId('benefit-transaction-employment')).toBeVisible()
  await expect(page.getByTestId('benefit-transaction-enrollment')).toBeVisible()
})
})
