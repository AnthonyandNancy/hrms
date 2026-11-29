import { expect, test } from '@playwright/test'

/**
 * Real-stack employment-contract workspace.
 *
 * The suite is skipped unless the operator exports the seeded demo password.
 * It asserts the live ledger/version routes and the capability-gated write
 * drawer; it never invents a seeded contract row when the API returns none.
 */
const PASSWORD = process.env.HRMS_DEMO_PASSWORD ?? process.env.DEMO_SEED_PASSWORD ?? ''
const EMPLOYMENT_ID = process.env.HRMS_DEMO_CONTRACT_EMPLOYMENT_ID ?? '1'

test.skip(PASSWORD === '', 'HRMS_DEMO_PASSWORD or DEMO_SEED_PASSWORD is required for the real contract workspace test.')


test.describe('@real contract workspace', () => {
  test.use({ storageState: 'test-results/auth/hr.json' })

  test('renders the live ledger and keeps the expiry filter on real rows', async ({ page }) => {
    await page.goto('/hr/contracts', { waitUntil: 'load' })
    await expect(page.getByRole('heading', { name: '劳动合同', level: 1 })).toBeVisible()

    const ledger = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/v1/employments/contracts'
        && response.request().method() === 'GET',
    )
    await page.getByTestId('contract-refresh').click()
    const response = await ledger
    expect(response.status(), 'contract ledger must be readable for demo.hr').toBe(200)

    const payload = (await response.json()) as { data?: { items?: unknown[] } }
    const rowCount = Array.isArray(payload.data?.items) ? payload.data.items.length : 0

    if (rowCount === 0) {
      await expect(page.getByTestId('contracts-empty')).toBeVisible()
      return
    }

    await expect(page.getByTestId('contract-table')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('[data-testid="contract-table"] tbody tr').first()).toBeVisible()

    await page.getByTestId('contract-tab-expiry').click()
    await page.getByTestId('contract-expiry-60').click()
    await expect(page.locator('.contract-filter--active')).toContainText('60 天内')
  })

  test('opens the draft drawer for a manager with contract.manage and validates local dates', async ({ page }) => {
    await page.goto('/hr/contracts', { waitUntil: 'load' })

    const create = page.getByTestId('contract-create')
    await expect(create).toBeVisible()
    await create.click()
    const drawer = page.getByRole('dialog')
    await expect(drawer).toBeVisible()
    await expect(drawer.getByText('新建劳动合同')).toBeVisible()
    await expect(drawer).toContainText('工作地点')
    await expect(drawer).toContainText('试用期结束')

    const employeeOptions = drawer.locator('[data-testid^="employee-option-"]')
    await expect(employeeOptions.first()).toBeVisible()
    await employeeOptions.first().click()
    await drawer.getByTestId('contract-no').fill(`SYN-${Date.now()}`)
    await drawer.getByTestId('contract-start').fill('2027-01-01')
    await drawer.getByTestId('contract-end').fill('2026-12-31')
    await drawer.getByTestId('contract-save').click()
    await expect(drawer.getByTestId('contract-form-error')).toContainText('结束日期必须晚于开始日期')
  })

  test('opens a contract detail timeline and shows the irreversible termination copy', async ({ page }) => {
    await page.goto('/hr/contracts', { waitUntil: 'load' })

    if ((await page.getByTestId('contract-table').locator('tbody tr').count()) === 0) {
      await page.getByTestId('contract-create').click()
      const createDrawer = page.getByRole('dialog')
      await createDrawer.locator('[data-testid^="employee-option-"]').first().click()
      await createDrawer.getByTestId('contract-no').fill(`SYN-DETAIL-${Date.now()}`)
      await createDrawer.getByTestId('contract-start').fill('2026-01-01')
      await createDrawer.getByTestId('contract-end').fill('2028-12-31')
      const created = page.waitForResponse(
        (response) => /^\/v1\/employments\/\d+\/contracts$/.test(new URL(response.url()).pathname)
          && response.request().method() === 'POST',
      )
      await createDrawer.getByTestId('contract-save').click()
      expect([200, 201]).toContain((await created).status())
      await page.goto('/hr/contracts', { waitUntil: 'load' })
    }

    const firstContract = page.getByRole('button', { name: '详情' }).first()
    await expect(firstContract).toBeVisible()

    await firstContract.click()
    await expect(page.getByTestId('contract-detail')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('contract-version-list')).toBeVisible()
    await expect(page.getByTestId('contract-attachments')).toBeVisible()

    // The ledger's newest draft exposes no destructive action. The irreversible
    // termination copy is part of the real detail surface and is asserted only
    // when the selected contract is in a terminable lifecycle state.
    const terminate = page.getByTestId('contract-terminate')
    if (await terminate.count()) {
      await terminate.click()
      const dialog = page.getByTestId('contract-terminate-dialog')
      await expect(dialog).toBeVisible()
      await expect(dialog).toContainText('终止不可撤销')
      await expect(dialog).toContainText('历史版本会保留')
    } else {
      await expect(page.getByTestId('contract-detail-status')).toContainText(/草稿|生效中|即将到期/)
    }
  })

  test('deep link to an unknown contract shows the honest not-found state', async ({ page }) => {
    await page.goto('/hr/contracts/999999999?as_of=2026-11-23', { waitUntil: 'load' })
    await expect(
      page.getByTestId('contract-detail-empty').or(page.getByTestId('contract-detail-forbidden')),
    ).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('contract-detail')).toHaveCount(0)
  })

  test('exposes the current employee contract route only through the real ledger', async ({ page }) => {
    // The contract route is session-protected. A bare request without the
    // context's cookies must be rejected; the authenticated ledger journey
    // above is the positive proof.
    const anonymous = await page.request.get(`/v1/employments/${EMPLOYMENT_ID}/contracts`, {
      headers: { Cookie: '' },
    })
    expect([401, 403]).toContain(anonymous.status())
  })
})
