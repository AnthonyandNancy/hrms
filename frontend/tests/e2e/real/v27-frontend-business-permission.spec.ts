import { createHmac } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page, type Response, type TestInfo } from '@playwright/test'
import { browserFetch, idempotency } from './support/sessionApi'

test.use({ storageState: { cookies: [], origins: [] }, trace: 'off', screenshot: 'off' })

function env(key: string): string {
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

function response(page: Page, path: string, method = 'GET'): Promise<Response> {
  return page.waitForResponse((entry) => new URL(entry.url()).pathname === path
    && entry.request().method() === method, { timeout: 20_000 })
}

async function login(page: Page, username: string, password: string, mfaSecret?: string): Promise<void> {
  await page.goto('/login')
  await page.getByLabel('账号').fill(username)
  await page.getByRole('textbox', { name: '密码', exact: true }).fill(password)
  const request = response(page, '/v1/auth/login', 'POST')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  expect((await request).status()).toBe(mfaSecret ? 202 : 200)
  if (mfaSecret) {
    await page.getByRole('textbox', { name: '动态验证码' }).fill(totp(mfaSecret))
    const challenge = response(page, '/v1/auth/mfa/challenge', 'POST')
    await page.getByRole('button', { name: '验证并进入工作台' }).click()
    expect((await challenge).status()).toBe(200)
  }
  await expect(page).not.toHaveURL(/\/login/)
}

async function scene(page: Page, testInfo: TestInfo, label: string): Promise<void> {
  await page.screenshot({ path: testInfo.outputPath(label + '.png'), animations: 'disabled', caret: 'hide' })
}

async function selectRole(page: Page, drawer: Locator, code: string): Promise<void> {
  const picker = drawer.getByTestId('role-select')
  const combo = picker.locator('input[role="combobox"]')
  await expect(combo).toBeEnabled()
  await picker.click()
  await expect(combo).toHaveAttribute('aria-expanded', 'true')
  const option = page.getByRole('option').filter({ has: page.getByText(code, { exact: true }) })
  await expect(option).toBeEnabled()
  await option.click()
  await expect(drawer.getByTestId('role-binding-table').getByRole('row').filter({ hasText: code })).toBeVisible()
}

test('real role, page-operation and user-role closed loop', async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(240_000)
  const adminPassword = env('V27_IAM_BROWSER_ADMIN_PASSWORD')
  const adminSecret = env('V27_IAM_BROWSER_TOTP')
  const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, locale: 'zh-CN' })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const evidence: Record<string, unknown> = {}
  try {
    await login(page, 'v27-browser-admin', adminPassword, adminSecret)
    const catalog = await browserFetch(page, 'GET', '/v1/pages/catalog')
    expect(catalog.status).toBe(200)
    const uiCatalog = await browserFetch(page, 'GET', '/v1/system/pages/hr-employees/ui-permissions')
    expect(uiCatalog.status).toBe(200)
    const catalogVersion = Number((uiCatalog.body.data as { catalog_version?: number } | undefined)?.catalog_version ?? 0)
    expect(catalogVersion).toBeGreaterThan(0)

    await expect(page.goto('/system/roles')).not.toBeNull()
    await page.getByTestId('role-view-V27_BROWSER_ROLE').click()
    const drawer = page.getByTestId('role-authorization-drawer')
    await expect(drawer).toBeVisible()
    const tree = drawer.getByTestId('role-ui-permission-tree')
    await expect(tree).toBeVisible()
    await expect(tree.getByTestId('role-ui-page-hr-employees')).toContainText('员工列表')
    await expect(tree.getByTestId('role-ui-page-hr-employees')).not.toContainText('hr-employees')
    const operation = tree.getByTestId('role-ui-operation-hr-employees-people.employee-read')
    const sibling = tree.getByTestId('role-ui-operation-hr-employees-people.employee-create')
    const operationCheckbox = operation.getByRole('checkbox')
    const siblingCheckbox = sibling.getByRole('checkbox')
    await operation.locator('label.el-checkbox').click()
    await expect(operationCheckbox).toBeChecked()
    await expect(siblingCheckbox).not.toBeChecked()
    const employeePage = tree.getByTestId('role-ui-page-hr-employees')
    await expect(employeePage.getByRole('checkbox')).toHaveJSProperty('indeterminate', true)
    await expect(employeePage).toContainText('入口由下级带入')
    await scene(page, testInfo, 'role-ui-operation-selection')
    await page.getByTestId('save-role').click()
    const authorizationPut = response(page, '/v1/roles/V27_BROWSER_ROLE/authorization', 'PUT')
    await page.getByTestId('confirm-save-role').click()
    const authorizationResponse = await authorizationPut
    expect(authorizationResponse.status()).toBe(200)
    const payload = authorizationResponse.request().postDataJSON() as Record<string, unknown>
    expect(payload).toMatchObject({
      pages: [],
      ui_permissions: [{ permission_key: 'people.employee', operations: ['read'] }],
    })
    expect(payload).not.toHaveProperty('capabilities')
    evidence.roleAuthorization = payload
    await expect(drawer).toContainText('角色授权已保存。')

    await page.goto('/system/users')
    const row = page.getByTestId('system-users-page').getByRole('row').filter({ hasText: 'v27-browser-reader' })
    await row.getByTestId('assign-roles').click()
    const bindings = page.getByTestId('user-role-drawer')
    await expect(bindings).toBeVisible()
    await expect(bindings).not.toContainText('业务范围')
    await selectRole(page, bindings, 'V27_BROWSER_ROLE')
    await bindings.getByTestId('role-reason').fill('Synthetic browser role assignment success')
    const assignment = page.waitForResponse((entry) => new URL(entry.url()).pathname.endsWith('/role-bindings') && entry.request().method() === 'PUT', { timeout: 20_000 })
    await page.getByRole('button', { name: '保存', exact: true }).click()
    const assignmentResponse = await assignment
    expect(assignmentResponse.status(), JSON.stringify(await assignmentResponse.json())).toBe(200)
    evidence.assignmentStatus = assignmentResponse.status()
    await scene(page, testInfo, 'user-role-success')
    await expect(page.getByTestId('user-role-drawer')).toBeHidden()

    const readerContext = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, locale: 'zh-CN' })
    try {
      const readerPage = await readerContext.newPage()
      readerPage.setDefaultTimeout(15_000)
      await login(readerPage, 'v27-browser-reader', env('V27_IAM_BROWSER_READER_PASSWORD'))
      const projection = await browserFetch(readerPage, 'GET', '/v1/me/permissions')
      expect(projection.status).toBe(200)
      const projectionData = projection.body.data as Record<string, unknown> | undefined
      const pages = (projectionData?.accessible_pages ?? []) as Array<{ page_code?: string }>
      const uiPermissions = (projectionData?.ui_business_permissions ?? []) as Array<{ permission_key?: string; page_code?: string; operations?: string[] }>
      expect(pages.some((entry) => entry.page_code === 'hr-employees')).toBe(true)
      expect(pages.some((entry) => entry.page_code === 'leave')).toBe(false)
      expect(uiPermissions).toEqual([{ permission_key: 'people.employee', page_code: 'hr-employees', operations: ['read'] }])
      await readerPage.goto('/hr/employees')
      await expect(readerPage.getByRole('heading', { name: '员工列表' })).toBeVisible()
      await readerPage.getByRole('button', { name: '刷新', exact: true }).click()
      await expect(readerPage.getByTestId('employee-create')).toHaveCount(0)
      await expect(readerPage.getByTestId('employee-import')).toHaveCount(0)
      await expect(readerPage.getByTestId('employee-export')).toHaveCount(0)
      await scene(readerPage, testInfo, 'employee-read-operation-only')
      evidence.readerProjection = { pages: pages.map((entry) => entry.page_code), uiPermissions }
    } finally {
      await readerContext.close()
    }

    await page.goto('/system/users')
    const sodRow = page.getByTestId('system-users-page').getByRole('row').filter({ hasText: 'v27-browser-sod' })
    await sodRow.getByTestId('assign-roles').click()
    const sodDrawer = page.getByTestId('user-role-drawer')
    await expect(sodDrawer).toBeVisible()
    await expect(sodDrawer).not.toContainText('业务范围')
    await selectRole(page, sodDrawer, 'SYSTEM_ADMIN')
    await sodDrawer.getByTestId('role-reason').fill('Synthetic browser real SoD confirmation')
    const toastProbe = await page.evaluateHandle(() => {
      const messages: string[] = []
      const selector = '.el-message--error'
      const observer = new MutationObserver((records) => {
        for (const { addedNodes } of records) {
          for (const node of addedNodes) {
            if (!(node instanceof Element)) continue
            if (node.matches(selector)) messages.push(node.textContent ?? '')
            node.querySelectorAll(selector).forEach((message) => messages.push(message.textContent ?? ''))
          }
        }
      })
      observer.observe(document.body, { childList: true, subtree: true })
      return { messages, observer }
    })
    try {
      const sodFirst = page.waitForResponse((entry) => new URL(entry.url()).pathname.endsWith('/role-bindings')
        && entry.request().method() === 'PUT', { timeout: 20_000 })
      await page.getByRole('button', { name: '保存', exact: true }).click()
      const sodFirstResponse = await sodFirst
      expect(sodFirstResponse.status()).toBe(422)
      expect((await sodFirstResponse.json()).data.reason).toBe('SOD_RISK_NOT_ACKNOWLEDGED')
      const sodPath = new URL(sodFirstResponse.url()).pathname
      const firstPayload = sodFirstResponse.request().postDataJSON() as Record<string, unknown>
      const firstKey = sodFirstResponse.request().headers()['idempotency-key']
      expect(firstPayload.acknowledge_sod_risk).toBe(false)
      expect(firstKey).toMatch(/^user-role-bindings-/)

      const sodDialog = page.getByTestId('user-role-sod-confirmation')
      await expect(sodDialog).toBeVisible()
      await expect(sodDialog).toContainText('职责分离')
      await expect(sodDialog).toContainText('iam.audit.read')
      const readBeforeConfirm = await browserFetch(page, 'GET', sodPath)
      expect(readBeforeConfirm.status).toBe(200)
      expect(readBeforeConfirm.body.data).toMatchObject({ expected_version: firstPayload.expected_version })
      await scene(page, testInfo, 'user-role-sod-confirmation')
      expect(await toastProbe.evaluate(({ messages }) => messages)).toEqual([])

      const sodSecond = response(page, sodPath, 'PUT')
      await page.getByTestId('confirm-user-role-sod').click()
      const sodSecondResponse = await sodSecond
      const saved = await sodSecondResponse.json()
      expect(sodSecondResponse.status(), JSON.stringify(saved)).toBe(200)
      expect(sodSecondResponse.request().postDataJSON()).toEqual({ ...firstPayload, acknowledge_sod_risk: true })
      expect(sodSecondResponse.request().headers()['idempotency-key']).toBe(firstKey)
      await expect(page.getByTestId('user-role-drawer')).toBeHidden()

      const readAfterConfirm = await browserFetch(page, 'GET', sodPath)
      expect(readAfterConfirm.status).toBe(200)
      expect(readAfterConfirm.body.data).toMatchObject({
        current: expect.arrayContaining([expect.objectContaining({ role_code: 'SYSTEM_ADMIN' })]),
      })
      const audit = await browserFetch(page, 'GET', '/v1/auth/events?page_size=100')
      expect(audit.status).toBe(200)
      const events = audit.body.data as { items: Array<{ event_type: string; metadata?: { target_user_id?: number } }> }
      expect(events.items.filter((event) => event.event_type === 'security.sod_risk_accepted'
        && event.metadata?.target_user_id === saved.data.user_id)).toHaveLength(1)
      evidence.sod = { first: sodFirstResponse.status(), second: sodSecondResponse.status(), firstErrorToasts: 0 }
    } finally {
      await toastProbe.evaluate(({ observer }) => observer.disconnect())
      await toastProbe.dispose()
    }

    await page.goto('/system/users')
    const toastRow = page.getByTestId('system-users-page').getByRole('row').filter({ hasText: 'v27-browser-reader' })
    await toastRow.getByTestId('assign-roles').click()
    const toastDrawer = page.getByTestId('user-role-drawer')
    await expect(toastDrawer).toBeVisible()
    await expect(toastDrawer).not.toContainText('业务范围')
    await selectRole(page, toastDrawer, 'V27_BROWSER_TOAST_ROLE')
    await toastDrawer.getByTestId('role-reason').fill('Synthetic browser controlled Toast failure')
    const deletion = await browserFetch(page, 'DELETE', '/v1/roles/V27_BROWSER_TOAST_ROLE', undefined, idempotency('v27-browser-toast-role-delete'))
    expect(deletion.status, JSON.stringify(deletion.body)).toBe(200)
    const toast = page.locator('.el-message--error').filter({ hasText: /角色已停用|操作未完成|提交内容未通过校验/ })
    const failedResponse = page.waitForResponse((entry) => new URL(entry.url()).pathname.endsWith('/role-bindings') && entry.request().method() === 'PUT', { timeout: 20_000 })
    await page.getByRole('button', { name: '保存', exact: true }).click()
    expect((await failedResponse).status()).toBe(422)
    await expect(toast).toBeVisible()
    evidence.toast = await toast.textContent()
    await scene(page, testInfo, 'user-role-toast')
  } finally {
    await writeFile(testInfo.outputPath('evidence.json'), JSON.stringify(evidence, null, 2))
    await context.close()
  }
})
