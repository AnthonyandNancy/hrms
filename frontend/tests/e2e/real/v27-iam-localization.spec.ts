import { createHmac } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page, type Response, type TestInfo } from '@playwright/test'
import { browserFetch } from './support/sessionApi'

test.use({ storageState: { cookies: [], origins: [] }, trace: 'off', screenshot: 'off' })

const viewports = [
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
]

function fixtureEnvironment(key: string): string {
  const value = process.env[key]
  if (!value) throw new Error(`Missing synthetic browser environment variable ${key}`)
  return value
}

function totp(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits = [...secret].map((letter) => alphabet.indexOf(letter).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const digest = createHmac('sha1', key).update(counter).digest()
  const offset = (digest.at(-1) ?? 0) & 0x0f
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

async function authenticate(page: Page, username: string, password: string, mfaSecret?: string): Promise<void> {
  await page.goto('/login')
  await page.getByLabel('账号').fill(username)
  await page.getByLabel('密码').fill(password)
  const login = apiResponse(page, '/v1/auth/login', 'POST')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.evaluate(() => {
    const passwordInput = document.querySelector<HTMLInputElement>('#login-password')
    if (passwordInput) passwordInput.value = ''
  })
  expect((await login).status()).toBe(mfaSecret ? 202 : 200)
  if (mfaSecret) {
    await expect(page).toHaveURL(/[?&]mfa=1(?:&|$)/)
    await page.getByRole('textbox', { name: '动态验证码' }).fill(totp(mfaSecret))
    const challenge = apiResponse(page, '/v1/auth/mfa/challenge', 'POST')
    await page.getByRole('button', { name: '验证并进入工作台' }).click()
    expect((await challenge).status()).toBe(200)
  }
  await expect(page).not.toHaveURL(/\/login/)
  const csrf = await browserFetch(page, 'GET', '/v1/auth/csrf')
  expect(csrf.status, String((csrf.body.data as { reason?: string })?.reason ?? '')).toBe(200)
  expect((csrf.body.data as { csrf_token?: string }).csrf_token).toBeTruthy()
}

function apiResponse(page: Page, path: string, method = 'GET'): Promise<Response> {
  return page.waitForResponse((response) => new URL(response.url()).pathname === path
    && response.request().method() === method, { timeout: 20_000 })
}

async function scene(
  page: Page,
  target: Locator,
  testInfo: TestInfo,
  label: string,
  measurements: Array<Record<string, number | string>>,
): Promise<void> {
  await expect(target).toBeVisible()
  const size = await target.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    const scroll = Array.from(element.querySelectorAll<HTMLElement>('.el-table .el-scrollbar__wrap'))
      .find((wrap) => wrap.scrollWidth > wrap.clientWidth + 1)
    const tableOverflow = scroll ? scroll.scrollWidth - scroll.clientWidth : 0
    let tableScroll = 0
    if (scroll) {
      const initialScroll = scroll.scrollLeft
      scroll.scrollLeft = tableOverflow
      tableScroll = scroll.scrollLeft
      scroll.scrollLeft = initialScroll
    }
    return {
      viewport: window.innerWidth,
      height: window.innerHeight,
      document: document.documentElement.scrollWidth,
      width: bounds.width,
      left: bounds.left,
      right: bounds.right,
      top: bounds.top,
      bottom: bounds.bottom,
      tableOverflow,
      tableScroll,
    }
  })
  expect(size.document).toBeLessThanOrEqual(size.viewport + 1)
  expect(size.left).toBeGreaterThanOrEqual(-1)
  expect(size.right).toBeLessThanOrEqual(size.viewport + 1)
  if (size.tableOverflow > 0) expect(size.tableScroll).toBeGreaterThan(0)
  if (label.startsWith('related-page-picker-')) {
    expect(size.top).toBeGreaterThanOrEqual(-1)
    expect(size.bottom).toBeLessThanOrEqual(size.height + 1)
  }
  measurements.push({ label, ...size })
  await page.screenshot({ path: testInfo.outputPath(label + '.png'), animations: 'disabled', caret: 'hide' })
}

test('upgraded IAM metadata renders across four real browser sizes', async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(240_000)
  const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, locale: 'zh-CN' })
  const ordinary = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
  context.setDefaultTimeout(12_000)
  ordinary.setDefaultTimeout(12_000)
  const measurements: Array<Record<string, number | string>> = []
  const requests: Array<{ method: string; path: string; status: number }> = []
  try {
    const deniedPage = await ordinary.newPage()
    await authenticate(deniedPage, 'v27-browser-reader', fixtureEnvironment('V27_IAM_BROWSER_READER_PASSWORD'))
    const denied = await browserFetch(deniedPage, 'GET', '/v1/system/permissions/iam.permission.read?include=page_options')
    expect(denied.status).toBe(403)

    const page = await context.newPage()
    await authenticate(page, 'v27-browser-admin', fixtureEnvironment('V27_IAM_BROWSER_ADMIN_PASSWORD'), fixtureEnvironment('V27_IAM_BROWSER_TOTP'))
    page.on('response', (response) => {
      const url = new URL(response.url())
      if (/^\/v1\/(users|roles|system\/(pages|permissions)|pages\/catalog)(\/|$)/.test(url.pathname)) {
        requests.push({ path: url.pathname, method: response.request().method(), status: response.status() })
      }
    })

    for (const viewport of viewports) {
      await test.step(`verify five views at ${viewport.width} × ${viewport.height}`, async () => {
        await page.setViewportSize(viewport)
        const suffix = `${viewport.width}x${viewport.height}`
        let response = apiResponse(page, '/v1/users')
        await page.goto('/system/users')
        expect((await response).status()).toBe(200)
        await expect(page.getByTestId('user-roles').filter({ hasText: '超级管理员' })).toHaveAttribute('title', 'SUPER_ADMIN')
        await scene(page, page.getByTestId('system-users-page'), testInfo, 'users-' + suffix, measurements)

        response = apiResponse(page, '/v1/roles')
        await page.goto('/system/roles')
        expect((await response).status()).toBe(200)
        const adminRole = page.getByTestId('role-row-SUPER_ADMIN').first()
        await expect(adminRole).toContainText('超级管理员')
        await expect(adminRole).toContainText('保护角色')
        await expect(adminRole).toContainText('启用')
        await expect(adminRole).toContainText('定期复核')
        await expect(adminRole).toContainText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
        await expect(page.getByTestId('role-row-SYSTEM_ADMIN').first()).toContainText('运营定制系统管理员')
        await expect(page.getByTestId('role-row-V27_BROWSER_ROLE').first()).toContainText('用于中文验收的合成角色与较长名称')
        await scene(page, page.getByTestId('role-row-SUPER_ADMIN').first().locator('xpath=ancestor::section[1]'), testInfo, 'roles-' + suffix, measurements)

        if (viewport.width === 1440) {
          await page.getByTestId('role-view-V27_BROWSER_ROLE').first().click()
          await expect(page.getByTestId('role-page-tree')).toBeVisible()
          await page.getByTestId('page-tree-search').fill('运营定制员工档案详情')
          await page.getByTestId('role-page-tree').getByText(/仅目录/).click()
          const detailPage = page.getByRole('treeitem', { name: /运营定制员工档案详情/ })
          await expect(detailPage).toContainText('依赖 员工列表')
          await detailPage.locator('label.el-checkbox').click()
          await expect(detailPage.getByRole('checkbox')).toBeChecked()
          await page.getByTestId('save-role').click()
          await expect(page.getByTestId('role-authorization-save-preview')).toBeVisible()
          const roleAuthorizationPath = '/v1/roles/V27_BROWSER_ROLE/authorization'
          const saved = apiResponse(page, roleAuthorizationPath, 'PUT')
          const reloaded = apiResponse(page, roleAuthorizationPath)
          await page.getByTestId('confirm-save-role').click()
          const saveResponse = await saved
          const error = saveResponse.ok() ? '' : (await saveResponse.json()).data?.reason
          expect(saveResponse.status(), error).toBe(200)
          const reloadResponse = await reloaded
          expect(reloadResponse.status()).toBe(200)
          expect((await reloadResponse.json()).data.page_codes).toContain('employee-detail')
          await expect(page.getByTestId('role-authorization-save-preview')).toBeHidden()
          await expect(page.getByTestId('role-authorization-drawer')).toContainText('角色授权已原子保存')
        }

        response = apiResponse(page, '/v1/system/pages')
        await page.goto('/system/pages')
        expect((await response).status()).toBe(200)
        await page.getByTestId('system-pages-filter-name').fill('员工列表')
        await page.getByTestId('system-pages-search-submit').click()
        await expect(page.getByTestId('system-pages-table').getByRole('row').filter({ hasText: '员工列表' }).first()).toContainText('员工档案')
        await scene(page, page.getByTestId('system-pages-table'), testInfo, 'pages-' + suffix, measurements)

        response = apiResponse(page, '/v1/system/permissions')
        await page.goto('/system/permissions')
        expect((await response).status()).toBe(200)
        const filter = page.getByTestId('system-permissions-filter-code')
        const submit = page.getByTestId('system-permissions-search-submit')
        const permissionTable = page.getByTestId('system-permissions-table')
        await filter.fill('benefit.import')
        await submit.click()
        await expect(permissionTable).toContainText('导入福利数据')
        await expect(permissionTable).toContainText('福利管理')
        await filter.fill('engagement.notice')
        await submit.click()
        await expect(permissionTable).toContainText('运营定制公告读取')
        await expect(permissionTable).toContainText('发布或撤回公告')
        await expect(permissionTable).toContainText('发布、撤回')
        await scene(page, permissionTable, testInfo, 'permissions-' + suffix, measurements)

        const detail = apiResponse(page, '/v1/system/permissions/engagement.notice.publish')
        await page.getByTestId('permission-bind-page-engagement.notice.publish').first().click()
        const detailResponse = await detail
        expect(detailResponse.status()).toBe(200)
        expect(new URL(detailResponse.url()).searchParams.get('include')).toBe('page_options')
        const dialog = page.getByTestId('permission-bind-page-dialog')
        const picker = page.getByTestId('permission-bind-page-select')
        await expect(picker).toContainText('公告列表')
        await picker.click()
        const input = picker.getByRole('combobox')
        await input.fill('performance-cycle-detail')
        await expect(page.getByRole('option', { name: /绩效周期详情/ })).toBeVisible()
        await input.fill('候选人详情')
        await expect(page.getByRole('option', { name: /recruitment-candidates-by-id/ })).toBeVisible()
        await input.fill('工作台')
        await expect(page.getByRole('option', { name: /workspace/ })).toBeVisible()
        await scene(page, dialog, testInfo, 'related-page-picker-' + suffix, measurements)
      })
    }
    await writeFile(testInfo.outputPath('measurements-and-http.json'), JSON.stringify({
      chromium: browser.version(),
      authorizationDenied: denied.status,
      measurements,
      requests,
    }, null, 2))
  } finally {
    await ordinary.close()
    await context.close()
  }
})
