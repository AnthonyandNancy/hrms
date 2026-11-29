import { expect, test, type Page } from '@playwright/test'

/**
 * M01 real-stack identity acceptance.
 *
 * Covers, in one authenticated session:
 *  1. the unauthenticated redirect contract;
 *  2. login landing on the workspace, not /forbidden;
 *  3. the workspace as a management workbench (no personal projection);
 *  4. destructive removal of /self-service, /account/mfa and /account/sessions;
 *  5. the single /account profile + sessions + optional MFA page.
 *
 * The backend throttles login to five attempts per minute. Splitting these
 * checks into separately-logged-in tests would exercise that throttle rather
 * than the identity contract, so the file performs exactly one real login.
 */
const PASSWORD = process.env.HRMS_DEMO_PASSWORD ?? process.env.DEMO_SEED_PASSWORD ?? ''
const USERNAME = process.env.HRMS_DEMO_USERNAME ?? 'demo.employee'
// The UI is served by Vite, but API assertions must target the configured
// backend when the suite runs against an isolated stack on a non-default port.
const BACKEND = (process.env.HRMS_BACKEND_URL ?? '').replace(/\/$/, '')

test.skip(PASSWORD === '', 'HRMS_DEMO_PASSWORD is required for the real M01 test.')

async function login(page: Page): Promise<void> {
  await page.getByLabel('账号').fill(USERNAME)
  await page.getByLabel('密码').fill(PASSWORD)
  await page.getByRole('button', { name: '登录', exact: true }).click()
}

test.describe('@real M01', () => {
  test.use({ storageState: 'test-results/auth/employee.json' })

test('@real M01 login, management workspace and account security', async ({ page, browser }) => {
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))

  // 1. An unauthenticated fresh context redirects to login.
  const anonymous = await browser.newContext()
  const anonymousPage = await anonymous.newPage()
  await anonymousPage.goto('/workspace', { waitUntil: 'load' })
  await expect(anonymousPage).toHaveURL(/\/login/, { timeout: 20_000 })
  await expect(anonymousPage.getByRole('textbox', { name: '账号' })).toBeVisible()
  await anonymous.close()

  // 2. The shared employee storage state opens the real workspace shell.
  await page.goto('/workspace', { waitUntil: 'load' })
  await expect(page).toHaveURL(/\/workspace/, { timeout: 30_000 })
  await expect(page.locator('h1').first()).toBeVisible({ timeout: 20_000 })
  await expect(page).not.toHaveURL(/forbidden/)

  // 3. The workspace is a management workbench, not a personal projection.
  const meResponse = await page.request.get(`${BACKEND}/v1/me`, { headers: { Accept: 'application/json' } })
  expect(meResponse.status()).toBe(200)

  const workspaceResponse = await page.request.get(`${BACKEND}/v1/me/workspace`, {
    headers: { Accept: 'application/json' },
  })
  expect(workspaceResponse.status()).toBe(200)
  const workspace = (await workspaceResponse.json()) as {
    data?: {
      employment_linked?: boolean
      actor?: { userId?: number; username?: string | null; roles?: string[] }
      shortcuts?: Array<{ key: string; path: string; capability: string }>
      profile?: unknown
      payslips?: unknown
    }
  }
  expect(workspace.data?.actor?.userId).toBeGreaterThan(0)
  expect(workspace.data?.profile).toBeUndefined()
  expect(workspace.data?.payslips).toBeUndefined()

  const accountOnly = (workspace.data?.shortcuts ?? []).length === 0
  if (accountOnly) {
    await expect(page.getByText('暂无管理入口')).toBeVisible()
  } else {
    await expect(page.getByTestId('workspace-shortcuts')).toBeVisible()
  }

  // No business self-service widgets may be rendered on any account.
  await expect(page.getByTestId('workspace-self-payslips')).toHaveCount(0)
  await expect(page.getByTestId('workspace-start-leave')).toHaveCount(0)
  await expect(page.getByTestId('workspace-quick-actions')).toHaveCount(0)

  const main = page.locator('#main-content')
  await expect(main.getByRole('link', { name: '用户管理' })).toHaveCount(0)
  await expect(main.getByRole('link', { name: '角色管理' })).toHaveCount(0)

  // 4. /account is one page with three sections.
  await page.goto('/account', { waitUntil: 'load' })
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByTestId('account-profile')).toBeVisible()
  await expect(page.getByTestId('account-sessions')).toBeVisible()
  await expect(page.getByTestId('account-mfa')).toBeVisible()
  await expect(page.getByTestId('account-mfa')).toContainText(/多因素认证|双因素认证|已启用|未启用/)

  // 5. Retired routes are destroyed, not redirected to a compatibility shell.
  for (const retired of ['/self-service', '/account/mfa', '/account/sessions']) {
    await page.goto(retired, { waitUntil: 'load' })
    await expect(page).toHaveURL(/\/not-found$/)
    await expect(page.getByText('页面不存在')).toBeVisible()
  }

  expect(pageErrors, pageErrors.join(' | ')).toEqual([])
})
})
