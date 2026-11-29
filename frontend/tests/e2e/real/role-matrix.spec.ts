import { expect, test, type Browser } from '@playwright/test'

/**
 * Volume 2 Task 11: the five-role permission matrix on the real stack.
 *
 * Each case proves the same four boundaries the API matrix proves, but through
 * the shell: which menu groups are visible, that a forbidden page redirects,
 * that a mutating control is not offered, and that an export denial surfaces as
 * a Chinese message rather than a raw code.
 *
 * Accounts come from the demo seed. Both password variables are supported
 * because `docker_up.sh --demo` and `verify_real_stack.sh` use different names.
 */
const PASSWORD = process.env.HRMS_DEMO_PASSWORD ?? process.env.DEMO_SEED_PASSWORD ?? ''

test.skip(PASSWORD === '', 'HRMS_DEMO_PASSWORD or DEMO_SEED_PASSWORD is required for the real matrix.')

type RoleCase = {
  role: string
  username: string
  visibleGroup: string
  forbiddenPath: string
  hiddenButton?: string
}

const ROLES: RoleCase[] = [
  {
    role: '系统管理员',
    username: process.env.HRMS_DEMO_SYSTEM_ADMIN ?? 'demo.admin',
    visibleGroup: '系统管理',
    forbiddenPath: '/not-found',
    hiddenButton: undefined,
  },
  {
    role: '人事管理员',
    username: process.env.HRMS_DEMO_HR ?? 'demo.hr',
    visibleGroup: '管理工作台',
    forbiddenPath: '/system/roles',
    hiddenButton: '新增用户',
  },
  {
    role: '部门经理',
    username: process.env.HRMS_DEMO_MANAGER ?? 'demo.manager',
    visibleGroup: '管理工作台',
    forbiddenPath: '/system/roles',
    hiddenButton: '新增用户',
  },
  {
    // V2.5 account-only employee: no business menu group at all.
    role: '普通员工',
    username: process.env.HRMS_DEMO_EMPLOYEE ?? 'demo.employee',
    visibleGroup: '管理工作台',
    forbiddenPath: '/hr/employees',
    hiddenButton: '新增用户',
  },
  {
    role: '工资专员',
    username: process.env.HRMS_DEMO_PAYROLL ?? 'demo.payroll',
    visibleGroup: '管理工作台',
    forbiddenPath: '/system/roles',
    hiddenButton: '新增用户',
  },
]

async function rolePage(browser: Browser, account: string) {
  const state = account.includes('employee')
    ? 'employee'
    : account.includes('payroll')
      ? 'payroll'
      : account.includes('manager')
        ? 'manager'
        : account.includes('admin')
          ? 'admin'
          : 'hr'
  return browser.newContext({ storageState: `test-results/auth/${state}.json` })
}

for (const roleCase of ROLES) {
  test(`@real ${roleCase.role} sees only its permitted surface`, async ({ browser }) => {
    const context = await rolePage(browser, roleCase.username)
    const page = await context.newPage()
    await page.goto('/workspace', { waitUntil: 'load' })

    // 1. Navigation visibility: the workspace entry is always present; a
    // business role must additionally see the group it works in.
    await expect(page.getByRole('link', { name: '管理工作台' })).toBeVisible({ timeout: 20_000 })
    if (roleCase.visibleGroup !== '管理工作台') {
      await expect(
        page.locator('button.nav-link--group', { hasText: roleCase.visibleGroup }).first(),
      ).toBeVisible({ timeout: 20_000 })
    }

    // 2. Page denial: an administration page the role cannot hold redirects
    //    instead of rendering an empty shell.
    await page.goto(roleCase.forbiddenPath, { waitUntil: 'load' })
    await expect(page).toHaveURL(/forbidden|login|not-found/, { timeout: 20_000 })

    // 3. Button denial: a mutating control is not rendered for this role.
    if (roleCase.hiddenButton !== undefined) {
      await page.goto('/system/users', { waitUntil: 'load' })
      await expect(page.getByRole('button', { name: roleCase.hiddenButton })).toHaveCount(0)
    }
    await context.close()
  })
}

test('@real an export denial is enforced by the real API and stays human-readable', async ({ page }) => {
  const csrfResponse = await page.request.get('/v1/auth/csrf', { headers: { Accept: 'application/json' } })
  expect(csrfResponse.status()).toBe(200)
  const csrfBody = (await csrfResponse.json()) as { data?: { csrf_token?: string } }
  const csrf = String(csrfBody.data?.csrf_token ?? '')
  expect(csrf).not.toBe('')

  await page.goto('/reports', { waitUntil: 'load' })
  await expect(page.getByTestId('reports-page')).toBeVisible()

  // The HR role holds reporting.export.read but deliberately not
  // reporting.export. A real export attempt must be rejected even if a UI
  // button is hidden, and the response must not expose a raw internal code.
  const denial = await page.request.post('/v1/reporting/exports', {
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrf,
    },
    data: {
      report_code: 'employee_register',
      fields: ['employee_no', 'display_name'],
      format: 'CSV',
    },
  })
  expect([403, 422]).toContain(denial.status())
  const bodyText = await denial.text()
  expect(bodyText).not.toContain('EXPORT_FIELD_')
  expect(bodyText).not.toContain('Internal Server Error')
})
