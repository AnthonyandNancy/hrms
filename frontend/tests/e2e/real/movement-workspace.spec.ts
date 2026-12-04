import { expect, test, type Page } from '@playwright/test'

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
  test('HR saves a pending onboarding draft and reopens it with the projected employee name', async ({ page }) => {
    await page.goto('/hr/movements')
    await page.getByTestId('open-movement-drawer').click()
    await chooseMovementKind(page, '入职办理')

    const suffix = Date.now().toString()
    const employeeNo = `E2E-ONB-${suffix}`
    const employeeName = `Synthetic Onboarding ${suffix}`
    await page.getByTestId('movement-person-name').fill(employeeName)
    await page.getByTestId('movement-employee-no').fill(employeeNo)
    const effectiveDate = page.locator('input[data-testid="movement-effective-date"]')
    await effectiveDate.fill(futureDate(30))
    await effectiveDate.press('Tab')
    await page.getByTestId('movement-work-location').fill('Synthetic plant')
    await page.getByTestId('movement-target-org').getByRole('combobox').click()
    await page.locator('[data-testid^="department-option-"]:not([aria-disabled="true"]):visible').first().click()

    const saved = page.waitForResponse((response) =>
      response.url().endsWith('/v1/lifecycle/onboarding') && response.request().method() === 'POST',
    )
    await page.getByTestId('movement-save-draft').click()
    const savedResponse = await saved
    expect(savedResponse.status()).toBe(201)
    const body = (await savedResponse.json()) as { data: { case_id: number; case_no: string } }

    const filters = page.getByTestId('movement-filters')
    await filters.getByTestId('movement-search').fill(employeeNo)
    await filters.getByRole('button', { name: '查询' }).click()
    const row = page.getByTestId('movement-table').getByRole('row').filter({ hasText: body.data.case_no })
    await expect(row).toContainText(employeeName)
    await expect(row).toContainText(`入职办理 · ${employeeNo}`)
    await row.getByRole('button', { name: '查看' }).click()

    await expect(page).toHaveURL(new RegExp(`/hr/movements/${body.data.case_id}$`))
    await expect(page.getByRole('heading', { level: 1 })).toContainText(`入职办理 · ${employeeNo}`)
    await expect(page.getByText(employeeName, { exact: false })).toBeVisible()
    await expect(page.getByTestId('movement-submit-panel')).toBeVisible()
  })

  test('HR creates a transfer draft, sees it in the real movement list, and opens its real timeline', async ({ page }) => {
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
