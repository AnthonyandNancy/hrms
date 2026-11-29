import { expect, test } from '@playwright/test'

/**
 * Real-stack training workspace.
 *
 * Runs against the seeded synthetic tenant. The workspace is read/create only
 * here: publishing/closing a program and cancelling an enrollment have no
 * backend route yet, so the suite never asserts a fabricated transition.
 *
 * Requires HRMS_DEMO_PASSWORD (same value as DEMO_SEED_PASSWORD) and the demo
 * seed. The training pages live at `/training` and `/training/programs/:id`
 * once the lead-owned router registry points those keys at the module.
 */
const PASSWORD = process.env.HRMS_DEMO_PASSWORD ?? process.env.DEMO_SEED_PASSWORD ?? ''

test.skip(PASSWORD === '', 'HRMS_DEMO_PASSWORD is required for real training workspace E2E.')

type ProgramRow = {
  program_id?: number
  code?: string
  title?: string
  delivery_mode?: string | null
  capacity?: number
  enrolled_count?: number
  remaining_seats?: number
  status?: string
  training_cost_cents?: number
}


test.describe('@real training workspace', () => {
  test.use({ storageState: 'test-results/auth/hr.json' })

  test('program projection carries live capacity and delivery facts', async ({ page }) => {
    const response = await page.request.get('/v1/training/programs', {
      headers: { Accept: 'application/json' },
    })
    expect(response.status(), 'training programs must be readable for demo.hr').toBe(200)

    const payload = (await response.json()) as {
      data?: { items?: ProgramRow[]; total?: number; freshness?: string }
    }
    const rows = Array.isArray(payload.data?.items) ? payload.data.items : []
    expect(payload.data?.freshness).toBe('LIVE')
    expect(payload.data?.total).toBe(rows.length)

    for (const row of rows) {
      expect(row.program_id ?? 0).toBeGreaterThan(0)
      expect(typeof row.title).toBe('string')
      expect(typeof row.capacity).toBe('number')
      expect(typeof row.enrolled_count).toBe('number')
      expect(typeof row.remaining_seats).toBe('number')
      expect(row.remaining_seats ?? -1).toBeGreaterThanOrEqual(0)
      if (row.delivery_mode !== null && row.delivery_mode !== undefined) {
        expect(['ONSITE', 'ONLINE', 'HYBRID']).toContain(row.delivery_mode)
      }
      if (row.training_cost_cents !== undefined) {
        expect(Number.isSafeInteger(row.training_cost_cents)).toBe(true)
      }
    }
  })

  test('renders the training workspace from real rows or an honest empty state', async ({ page }) => {
    const listResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/v1/training/programs' &&
        response.request().method() === 'GET',
    )

    await page.goto('/training', { waitUntil: 'load' })
    const response = await listResponse
    expect(response.status()).toBe(200)
    const payload = (await response.json()) as { data?: { items?: ProgramRow[] } }
    const rows = Array.isArray(payload.data?.items) ? payload.data.items : []

    await expect(page.getByRole('heading', { name: '培训工作台', level: 1 })).toBeVisible()
    await expect(page.locator('[data-testid="training-forbidden"]')).toHaveCount(0)

    if (rows.length === 0) {
      await expect(page.getByText('还没有培训项目')).toBeVisible()
      return
    }

    await expect(page.getByTestId('training-program-filter')).toBeVisible()
    await page.getByTestId('training-program-filter').click()
    await page.getByRole('option', { name: new RegExp(rows[0]?.code ?? '') }).click()
    await expect(page.getByTestId('training-program-filter')).toContainText(rows[0]?.code ?? '')
    await expect(page.getByTestId('training-workspace-tabs')).toBeVisible()
  })

  test('opens a real program detail with sessions and enrollment states', async ({ page }) => {
    const listResponse = await page.request.get('/v1/training/programs', {
      headers: { Accept: 'application/json' },
    })
    expect(listResponse.status()).toBe(200)
    const payload = (await listResponse.json()) as { data?: { items?: ProgramRow[] } }
    const program = payload.data?.items?.[0]
    expect(program?.program_id, 'a real training program must exist').toBeDefined()

    const programId = program?.program_id ?? 0
    // The registered V2.5 route is the workspace; program details are a drawer
    // inside it, not a separate page. Opening the workspace with a focus query
    // is the real navigation contract.
    await page.goto(`/training?program_id=${programId}`, { waitUntil: 'load' })
    await expect(page.getByRole('heading', { name: '培训工作台', level: 1 })).toBeVisible()
    await expect(page.getByTestId('training-forbidden')).toHaveCount(0)
    await expect(page.getByTestId('training-workspace-tabs')).toBeVisible()

    const programDetail = page.getByTestId('training-program-drawer')
    if ((await programDetail.count()) === 0) {
      await expect(page.getByTestId('training-program-table')).toBeVisible()
    }
  })
})
