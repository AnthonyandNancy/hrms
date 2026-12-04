import { expect, test } from '@playwright/test'

/**
 * Real-stack recruitment workspace.
 *
 * Skips unless the seeded demo password is exported. It asserts only live
 * routes and seeded rows: no requisition, candidate or offer is fabricated
 * when the API returns none. Creation is attempted only through the real
 * drawer; the list assertion then reads the server response instead of
 * assuming success.
 */
const PASSWORD = process.env.HRMS_DEMO_PASSWORD ?? process.env.DEMO_SEED_PASSWORD ?? ''

test.skip(PASSWORD === '', 'HRMS_DEMO_PASSWORD or DEMO_SEED_PASSWORD is required for the real recruitment workspace test.')

type RequisitionRow = {
  requisition_id?: number
  requisition_no?: string
  title?: string
  status?: string
  headcount?: number
  org_unit_name?: string
  opened_at?: string
}

type CandidateRow = {
  candidate_id?: number
  display_name?: string
  status?: string
  converted_employee_no?: string | null
}


test.describe('@real recruitment workspace', () => {
  test.use({ storageState: 'test-results/auth/hr.json' })

  test('lists only real requisitions with Chinese status, org unit, headcount and opened date', async ({ page }) => {
    const listResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/v1/recruitment/requisitions'
        && response.request().method() === 'GET',
    )

    await page.goto('/recruitment/requests', { waitUntil: 'load' })
    const response = await listResponse
    expect(response.status(), 'requisition list must be readable for demo.hr').toBe(200)

    const payload = (await response.json()) as { data?: { items?: RequisitionRow[] } }
    const rows = Array.isArray(payload.data?.items) ? payload.data.items : []

    await expect(page.getByRole('heading', { name: '招聘需求', level: 1 })).toBeVisible()
    await expect(page.locator('[data-testid="requisitions-forbidden"]')).toHaveCount(0)

    if (rows.length === 0) {
      await expect(page.getByText('还没有招聘需求')).toBeVisible()
      await expect(page.locator('[data-testid="requisition-table"] tbody tr')).toHaveCount(0)
      return
    }

    await expect(page.getByTestId('requisition-table')).toBeVisible()
    const first = rows[0]
    expect(first).toBeDefined()
    await expect(page.getByTestId(`requisition-row-${first!.requisition_id ?? 0}`)).toContainText(first!.title ?? '')
    const text = await page.getByTestId(`requisition-row-${first!.requisition_id ?? 0}`).textContent()
    expect(text ?? '').toMatch(/草稿|招聘中|已暂停|已关闭/)
    expect(text ?? '').not.toContain('¥NaN')
  })

  test('creates a synthetic requisition in the real drawer and surfaces either a draft or approval status', async ({ page }) => {
    await page.goto('/recruitment/requests', { waitUntil: 'load' })

    const create = page.getByTestId('requisition-create')
    await expect(create).toBeVisible()
    await create.click()
    const drawer = page.getByTestId('requisition-drawer')
    await expect(drawer).toBeVisible()
    await expect(drawer.getByText('新建招聘需求')).toBeVisible()

    const suffix = String(Date.now()).slice(-6)
    const title = `合成招聘岗位 ${suffix}`
    await drawer.locator('[data-testid^="department-option-"]').first().click()
    await drawer.getByTestId('requisition-title').fill(title)
    await page.getByTestId('requisition-headcount').fill('1')
    await page.getByTestId('requisition-budget-minor').fill('25000.50')

    const saveResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/v1/recruitment/requisitions'
        && response.request().method() === 'POST',
    )
    await page.getByTestId('requisition-save').click()
    const response = await saveResponse
    expect([201, 403, 409, 422]).toContain(response.status())
    if (response.status() === 403) {
      await expect(drawer.locator('[role="alert"]')).toContainText(/无权|权限|拒绝|not allowed/i)
      return
    }

    if (response.status() !== 201) {
      await expect(drawer).toBeVisible()
      return
    }

    await expect(page.getByText(title)).toBeVisible()
    const row = page.locator('[data-testid^="requisition-row-"]').filter({ hasText: title })
    await expect(row).toBeVisible()
    await expect(row).toContainText('招聘中')
    await expect(row).toContainText('¥25,000.50')
  })

  test('renders the real candidate pipeline with requisition filter and no fabricated rows', async ({ page }) => {
    const candidateResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/v1/recruitment/candidates'
        && response.request().method() === 'GET',
    )

    await page.goto('/recruitment/candidates', { waitUntil: 'load' })
    const response = await candidateResponse
    expect(response.status(), 'candidate list must be readable for demo.hr').toBe(200)

    const payload = (await response.json()) as { data?: { items?: CandidateRow[] } }
    const rows = Array.isArray(payload.data?.items) ? payload.data.items : []

    await expect(page.getByRole('heading', { name: '候选人管道', level: 1 })).toBeVisible()
    await expect(page.locator('[data-testid="candidates-forbidden"]')).toHaveCount(0)

    if (rows.length === 0) {
      await expect(page.getByText('还没有候选人')).toBeVisible()
      return
    }

    for (const stage of ['NEW', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED']) {
      await expect(page.getByTestId(`pipeline-column-${stage}`)).toBeVisible()
    }

    const first = rows[0]
    expect(first).toBeDefined()
    await expect(page.getByTestId(`pipeline-card-${first!.candidate_id ?? 0}`)).toContainText(first!.display_name ?? '')
    await expect(page.getByTestId('candidate-requisition-filter')).toBeVisible()
  })

  test('candidate import opens the versioned platform wizard and exposes candidate columns without writing on preview', async ({ page }) => {
    await page.goto('/recruitment/candidates', { waitUntil: 'load' })

    const open = page.getByTestId('candidate-import-open')
    await expect(open).toBeVisible()
    await open.click()
    const drawer = page.getByTestId('candidate-import-drawer')
    await expect(drawer).toBeVisible()
    await expect(drawer).toContainText('导入候选人')
    await expect(drawer).toContainText('姓名')
    await expect(drawer).toContainText('邮箱')
    await expect(drawer.getByTestId('import-download-template')).toBeVisible()
    await expect(drawer.getByTestId('import-next-upload')).toBeVisible()
    await expect(drawer).not.toContainText('每行一名候选人')
  })

  test('opens a candidate detail and exposes the picker-based conversion contract without manual foreign keys', async ({ page }) => {
    const listResponse = await page.request.get('/v1/recruitment/candidates?page=1&page_size=100', {
      headers: { Accept: 'application/json' },
    })
    expect(listResponse.status()).toBe(200)
    const payload = (await listResponse.json()) as { data?: { items?: CandidateRow[] } }
    const candidates = Array.isArray(payload.data?.items) ? payload.data.items : []
    let candidate = candidates.find((row) => row.status === 'OFFER_ACCEPTED') ?? candidates[0]

    if (candidate?.candidate_id === undefined) {
      // Create a synthetic candidate through the same real endpoint the UI uses;
      // the demo tenant intentionally has no invented candidate rows.
      const csrfResponse = await page.request.get('/v1/auth/csrf', { headers: { Accept: 'application/json' } })
      expect(csrfResponse.status()).toBe(200)
      const csrf = String(((await csrfResponse.json()) as { data?: { csrf_token?: string } }).data?.csrf_token ?? '')
      const created = await page.request.post('/v1/recruitment/candidates', {
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrf,
          'Idempotency-Key': `synthetic-candidate-${Date.now()}`,
        },
        data: { display_name: 'Synthetic Candidate V25', source: 'SYNTHETIC_RELEASE' },
      })
      expect(created.status(), await created.text()).toBe(201)
      const body = (await created.json()) as { data?: { candidate_id?: number; id?: number } }
      const candidateId = body.data?.candidate_id ?? body.data?.id
      expect(candidateId).toBeGreaterThan(0)
      candidate = { ...(candidate ?? {}), candidate_id: candidateId as number }
    }

    await page.goto(`/recruitment/candidates/${candidate.candidate_id}`, { waitUntil: 'load' })
    await expect(page.getByRole('heading', { name: '候选人档案', level: 1 })).toBeVisible()
    await expect(page.getByTestId('candidate-profile')).toBeVisible()
    await expect(page.getByTestId('candidate-offers')).toBeVisible()
    await expect(page.getByTestId('candidate-interviews')).toBeVisible()
    await expect(page.locator('[data-testid="candidate-detail-forbidden"]')).toHaveCount(0)

    // The conversion surface is a real tab, not a modal invented by the E2E.
    await page.getByRole('tab', { name: /转入职|录用转入职/ }).click()
    const panel = page.getByTestId('candidate-tab-conversion')
    await expect(panel).toBeVisible()
    await expect(panel).toContainText('录用转入职')
    await expect(panel.getByTestId('conversion-org-unit')).toBeVisible()
    await expect(panel.getByTestId('conversion-employee-no')).toBeVisible()
    await expect(panel.getByTestId('conversion-hire-date')).toBeVisible()

    const convert = panel.getByTestId('conversion-submit')
    if (!(await convert.isEnabled().catch(() => false))) return

    const convertResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith('/convert')
        && response.request().method() === 'POST',
      { timeout: 5_000 },
    ).catch(() => null)

    await panel.getByTestId('conversion-employee-no').fill('')
    await convert.click()
    await expect(panel).toContainText('请填写员工编号')
    expect(await convertResponse).toBeNull()
  })

  test('deep link to an unknown candidate shows the honest not-found state', async ({ page }) => {
    await page.goto('/recruitment/candidates/999999999', { waitUntil: 'load' })
    await expect(
      page.locator('[data-testid="candidate-detail-forbidden"]').or(page.getByText('未找到该候选人')),
    ).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('candidate-profile')).toHaveCount(0)
  })
})
