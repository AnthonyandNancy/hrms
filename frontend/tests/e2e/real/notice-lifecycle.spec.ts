import { expect, test } from '@playwright/test'

/**
 * Real-backend notice lifecycle journey.
 *
 * The suite starts from real HR/employee sessions created by
 * real-auth.setup.ts. It never forges a capability or publication flag.
 * Mutations use the browser's own authenticated cookies and CSRF endpoint,
 * so authorization remains the server's decision.
 */
const PASSWORD = process.env.HRMS_DEMO_PASSWORD ?? process.env.DEMO_SEED_PASSWORD ?? ''
const TITLE = `notice-lifecycle-${Date.now()}`

type ApiResult = { status: number; body: Record<string, unknown> }

async function browserFetch(
  page: import('@playwright/test').Page,
  method: string,
  path: string,
  data?: unknown,
  key?: string,
): Promise<ApiResult> {
  return page.evaluate(async ({ method, path, data, key }) => {
    const csrfResponse = await fetch('/v1/auth/csrf', {
      headers: { Accept: 'application/json' },
      credentials: 'include',
    })
    const csrfBody = await csrfResponse.json() as { data?: { csrf_token?: string } }
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-CSRF-Token': String(csrfBody.data?.csrf_token ?? ''),
    }
    if (key !== undefined) headers['Idempotency-Key'] = key
    const response = await fetch(path, {
      method,
      credentials: 'include',
      headers,
      body: data === undefined ? undefined : JSON.stringify(data),
    })
    const text = await response.text()
    let body: Record<string, unknown> = {}
    try {
      body = text === '' ? {} : JSON.parse(text) as Record<string, unknown>
    } catch {
      body = { raw: text }
    }
    return { status: response.status, body }
  }, { method, path, data, key })
}

const idempotency = (label: string): string =>
  `${label}-${Date.now()}-${Math.random().toString(16).slice(2)}`

test.describe('@real notice lifecycle', () => {
  test.skip(PASSWORD === '', 'HRMS_DEMO_PASSWORD or DEMO_SEED_PASSWORD is required.')

  test.use({ storageState: 'test-results/auth/hr.json' })

  test('save draft, reopen and edit, archive separately, trash and restore with history intact', async ({ page }) => {
    await page.goto('/workspace', { waitUntil: 'load' })
    await expect(page).toHaveURL(/\/workspace/)

    const session = await browserFetch(page, 'GET', '/v1/me')
    expect(session.status, JSON.stringify(session.body)).toBe(200)

    const created = await browserFetch(page, 'POST', '/v1/engagement/notices', {
      title: TITLE,
      body: 'Synthetic lifecycle body long enough for the draft contract.',
      audience: 'ALL',
      audienceLabel: 'All employees',
      requiresAck: false,
    }, idempotency('notice-create'))
    expect(created.status, JSON.stringify(created.body)).toBe(201)
    const draft = (created.body.data ?? {}) as {
      id: number
      logicalId: number
      revision_no: number
      status: string
    }
    expect(draft.status).toBe('DRAFT')
    expect(draft.revision_no).toBe(1)

    const editedTitle = `${TITLE} edited`
    const edited = await browserFetch(page, 'PATCH', `/v1/engagement/notices/${draft.id}`, {
      title: editedTitle,
      body: 'Synthetic lifecycle body edited and still long enough.',
      audience: 'ALL',
      requiresAck: true,
    }, idempotency('notice-update'))
    expect(edited.status, JSON.stringify(edited.body)).toBe(200)
    expect((edited.body.data as Record<string, unknown>).status).toBe('DRAFT')

    const detail = await browserFetch(page, 'GET', `/v1/engagement/notices/${draft.id}`)
    expect(detail.status, JSON.stringify(detail.body)).toBe(200)
    expect((detail.body.data as Record<string, unknown>).title).toBe(editedTitle)
    expect((detail.body.data as Record<string, unknown>).status).toBe('DRAFT')

    const history = await browserFetch(page, 'GET', `/v1/engagement/notices/${draft.logicalId}/revisions`)
    expect(history.status, JSON.stringify(history.body)).toBe(200)
    const historyRows = ((history.body.data ?? {}) as { items: unknown[] }).items as Array<{
      id: number
      revision_no: number
      is_current: boolean
    }>
    expect(historyRows).toContainEqual(expect.objectContaining({
      id: draft.id,
      revision_no: 1,
      is_current: true,
    }))

    // A draft save must not publish. The list can still be read, but the
    // revision remains DRAFT after the reload above.
    const managed = await browserFetch(page, 'GET', '/v1/engagement/notices?filter=managed')
    expect(managed.status, JSON.stringify(managed.body)).toBe(200)
    const managedRow = (((managed.body.data ?? {}) as { items: Array<{ id: number; status: string }> }).items)
      .find((row) => row.id === draft.id)
    expect(managedRow?.status).toBe('DRAFT')

    const archived = await browserFetch(page, 'POST', `/v1/engagement/notices/${draft.id}/archive`, {
      reason: 'Synthetic lifecycle archive',
    }, idempotency('notice-archive'))
    expect(archived.status, JSON.stringify(archived.body)).toBe(200)
    expect((archived.body.data as Record<string, unknown>).status).toBe('ARCHIVED')

    const restored = await browserFetch(page, 'POST', `/v1/engagement/notices/${draft.id}/restore`, {}, idempotency('notice-restore'))
    expect(restored.status, JSON.stringify(restored.body)).toBe(200)
    expect((restored.body.data as Record<string, unknown>).status).toBe('DRAFT')

    const trashed = await browserFetch(page, 'DELETE', `/v1/engagement/notices/${draft.id}`, {
      reason: 'Synthetic lifecycle trash',
    }, idempotency('notice-trash'))
    expect(trashed.status, JSON.stringify(trashed.body)).toBe(200)

    const trashList = await browserFetch(page, 'GET', '/v1/engagement/notices?filter=trash')
    expect(trashList.status, JSON.stringify(trashList.body)).toBe(200)
    expect((((trashList.body.data ?? {}) as { items: Array<{ id: number }> }).items).some((row) => row.id === draft.id)).toBe(true)

    const restoredTrash = await browserFetch(page, 'POST', `/v1/engagement/notices/${draft.id}/restore-trash`, {}, idempotency('notice-restore-trash'))
    expect(restoredTrash.status, JSON.stringify(restoredTrash.body)).toBe(200)
    expect((restoredTrash.body.data as Record<string, unknown>).status).toBe('DRAFT')

    await page.goto(`/notices?notice=${draft.id}&tab=content`)
    await expect(page.getByTestId('notice-detail')).toContainText(editedTitle)
    await expect(page.getByTestId('notice-revision-history')).toBeVisible()
    await expect(page.getByText('页面暂时无法渲染')).toHaveCount(0)
  })

  test('read-only employee cannot save or trash notice lifecycle records', async ({ browser }) => {
    const context = await browser.newContext({ storageState: 'test-results/auth/employee.json' })
    const page = await context.newPage()
    await page.goto('/workspace', { waitUntil: 'load' })

    const deniedCreate = await browserFetch(page, 'POST', '/v1/engagement/notices', {
      title: `${TITLE}-readonly`,
      body: 'Read-only actor must never create notices.',
      audience: 'ALL',
    }, idempotency('readonly-create'))
    expect([403, 404], `read-only create must fail closed: ${JSON.stringify(deniedCreate.body)}`)
      .toContain(deniedCreate.status)

    const deniedTrash = await browserFetch(page, 'DELETE', '/v1/engagement/notices/1', {
      reason: 'Read-only actor must never trash notices.',
    }, idempotency('readonly-trash'))
    expect([403, 404], `read-only trash must fail closed: ${JSON.stringify(deniedTrash.body)}`)
      .toContain(deniedTrash.status)

    await context.close()
  })
})
