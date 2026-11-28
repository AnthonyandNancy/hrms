import { expect, test, type Page, type Response } from '@playwright/test'

/**
 * Real-backend employee movement workspace journeys.
 *
 * These run against the seeded synthetic demo tenant and the actual Laravel
 * capability engine. The purpose is to prove that the workspace is wired to
 * real Case / Lifecycle endpoints: a draft transfer created in the drawer must
 * come back from GET /v1/cases with DRAFT status, and the detail view must show
 * the effective date and the workflow timeline.
 *
 * Requires HRMS_DEMO_PASSWORD (same value as DEMO_SEED_PASSWORD) plus the
 * documented demo seed and lifecycle template seed.
 */
const PASSWORD = process.env.HRMS_DEMO_PASSWORD ?? ''
const MISSING_PASSWORD = PASSWORD === ''

test.skip(MISSING_PASSWORD, 'HRMS_DEMO_PASSWORD is required for real movement workspace E2E.')

async function login(page: Page): Promise<Response> {
  await page.goto('/login')
  await page.getByLabel('账号').fill('demo.hr')
  await page.getByLabel('密码').fill(PASSWORD)
  const responsePromise = page.waitForResponse(
    (response) => response.url().endsWith('/v1/auth/login') && response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: '登录', exact: true }).click()
  const response = await responsePromise
  expect(response.status(), 'demo.hr login must succeed against the real backend').toBe(200)
  await expect(page).toHaveURL(/\/workspace/)
  return response
}

function futureDate(daysFromNow: number): string {
  const date = new Date()
  date.setUTCDate(date.getUTCDate() + daysFromNow)
  return date.toISOString().slice(0, 10)
}

async function chooseMovementKind(page: Page, value: string): Promise<void> {
  const kind = page.getByTestId('movement-kind')
  await expect(kind).toBeVisible()
  await kind.click()
  await page.locator('.el-select-dropdown__item').filter({ hasText: value }).first().click()
}


test.describe('@real employee movement workspace', () => {
  test('HR creates a transfer draft, sees it in the real movement list, and opens its real timeline', async ({ page }) => {
    await login(page)
    await page.goto('/hr/movements')

    await expect(page.locator('h1').first()).toContainText('员工异动工作台')
    await expect(page.getByText('页面暂时无法渲染')).toHaveCount(0)
    await expect(page.getByTestId('open-movement-drawer')).toBeVisible()

    await page.getByTestId('open-movement-drawer').click()
    await expect(page.getByTestId('movement-form')).toBeVisible()

    await chooseMovementKind(page, '调岗/调部门')
    await expect(page.getByTestId('movement-employment')).toBeVisible()
    const employeeOption = page.locator('[data-testid="movement-employment"] [data-testid^="employee-option-"]').first()
    await expect(employeeOption).toBeVisible({ timeout: 20_000 })
    const employeeId = (await employeeOption.getAttribute('data-testid'))?.replace('employee-option-', '') ?? ''
    await employeeOption.click()
    const targetOrgOption = page.locator('[data-testid="movement-target-org"] [data-testid^="department-option-"]').first()
    await expect(targetOrgOption).toBeVisible({ timeout: 20_000 })
    const targetOrgId = (await targetOrgOption.getAttribute('data-testid'))?.replace('department-option-', '') ?? ''
    await targetOrgOption.click()
    const effectiveDate = futureDate(60)
    const reason = `Synthetic workspace transfer ${Date.now()}`

    expect(employeeId).not.toBe('')
    expect(targetOrgId).not.toBe('')
    await page.getByTestId('movement-effective-date').fill(effectiveDate)
    await page.getByTestId('movement-reason').fill(reason)

    const createResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith('/v1/lifecycle/transfers') &&
        response.request().method() === 'POST',
    )
    await page.getByTestId('movement-save-draft').click()
    const createResponse = await createResponsePromise
    expect(createResponse.status(), 'draft transfer creation must be accepted').toBe(201)

    const body = (await createResponse.json()) as { data?: { case_no?: string; case_id?: number } }
    const caseNo = body.data?.case_no ?? ''
    expect(caseNo).not.toBe('')

    await expect(page.getByTestId('movement-form')).toBeHidden()
    await expect(page.getByTestId('movement-table')).toBeVisible()
    await expect(page.getByText(caseNo)).toBeVisible()
    await expect(page.getByText(reason)).toHaveCount(0)
    await expect(page.getByText('草稿').first()).toBeVisible()

    // Open the just-created case. This proves the detail view is backed by
    // the persisted workflow case and effective date, not a fixture.
    const caseId = body.data?.case_id ?? 0
    expect(caseId).toBeGreaterThan(0)

    await page.goto(`/hr/movements/${caseId}`)
    await expect(page.locator('h1').first()).toContainText('调岗/调部门详情')
    await expect(page.getByTestId('movement-effective-banner')).toContainText('生效日期')
    await expect(page.getByTestId('movement-effective-banner')).toContainText(
      `${effectiveDate.slice(0, 4)}年${Number(effectiveDate.slice(5, 7))}月${Number(effectiveDate.slice(8, 10))}日`,
    )
    await expect(page.getByTestId('movement-timeline')).toBeVisible()
    await expect(page.getByText('不会立即变更')).toBeVisible()
    await expect(page.getByText('页面暂时无法渲染')).toHaveCount(0)
  })
})
