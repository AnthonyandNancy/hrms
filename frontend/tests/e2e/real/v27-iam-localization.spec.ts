import { createHmac } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page, type Response, type TestInfo } from '@playwright/test'
import { browserFetch, idempotency } from './support/sessionApi'

test.use({ storageState: { cookies: [], origins: [] }, trace: 'off', screenshot: 'off' })

const viewports = [
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
]

const pagesEntry = 'system-pages'
const permissionsEntry = 'system-permissions'
const pagesActions = [
  'system.pages.configure-permissions', 'system.pages.create', 'system.pages.delete',
  'system.pages.disable', 'system.pages.publish', 'system.pages.sync', 'system.pages.update',
]
const permissionActions = [
  'deleteAdminPermissionDraft', 'system.permissions.activate', 'system.permissions.bind-page',
  'system.permissions.create', 'system.permissions.retire', 'system.permissions.update',
]

const workbench = (page: Page) => page.getByTestId('system-page-permission-workspace')

async function findEmployeeListRow(page: Page): Promise<Locator> {
  await page.getByTestId('system-pages-filter-name').fill('员工列表')
  await page.getByTestId('system-pages-search-submit').click()
  const table = page.getByTestId('system-pages-table')
  const row = table.getByRole('row', { includeHidden: true }).filter({ hasText: '员工列表' }).first()
  await expect(row).toBeAttached()
  if (!await row.isVisible()) {
    await table.getByRole('row').filter({ has: page.getByText('员工档案', { exact: true }) })
      .filter({ has: page.locator('.el-table__expand-icon') }).first().locator('.el-table__expand-icon').click()
  }
  await expect(row).toBeVisible()
  return row
}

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
  await page.getByRole('textbox', { name: '密码', exact: true }).fill(password)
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

async function verifyWorkspaceAccess(
  page: Page,
  expected: { entry: string | null; pageCodes: string[]; pagesActions: string[]; permissionActions: string[] },
) {
  const projection = await browserFetch(page, 'GET', '/v1/me/permissions')
  expect(projection.status).toBe(200)
  const data = projection.body.data as {
    accessible_pages: Array<{ page_code: string }>
    page_actions: Record<string, string[]>
  }
  const entries = data.accessible_pages.map(({ page_code }) => page_code)
    .filter((code) => code === pagesEntry || code === permissionsEntry)
  const projectedPages = data.page_actions[pagesEntry] ?? []
  const projectedPermissions = data.page_actions[permissionsEntry] ?? []
  expect(entries.sort()).toEqual([...expected.pageCodes].sort())
  expect([...projectedPages].sort()).toEqual([...expected.pagesActions].sort())
  expect([...projectedPermissions].sort()).toEqual([...expected.permissionActions].sort())

  for (const [entry, path] of [[pagesEntry, '/system/pages'], [permissionsEntry, '/system/permissions']] as const) {
    await page.goto(path)
    if (expected.pageCodes.includes(entry)) {
      await expect(workbench(page)).toBeVisible()
      await expect(page.getByTestId('system-pages-page')).toHaveCount(Number(expected.pageCodes.includes(pagesEntry)))
      await expect(page.getByTestId('system-permissions-page')).toHaveCount(Number(expected.pageCodes.includes(permissionsEntry)))
    } else {
      await expect(page).toHaveURL(/\/forbidden\?/)
    }
  }

  // Navigate to an authorized entry so its sidebar directory is expanded.
  await page.goto(expected.entry ?? '/account')
  const menu = page.getByRole('link', { name: '页面与权限', exact: true })
  await expect(menu).toHaveCount(expected.entry ? 1 : 0)
  if (expected.entry) await expect(menu).toHaveAttribute('href', expected.entry)
  await expect(page.getByRole('link', { name: /^(页面管理|权限管理)$/ })).toHaveCount(0)
  return { ...expected, pageCodes: entries, pagesActions: projectedPages, permissionActions: projectedPermissions }
}

async function verifyRoleDrawer(page: Page) {
  const roleAuthorizationPath = '/v1/roles/V27_BROWSER_ROLE/authorization'
  const edit = page.getByTestId('role-edit-V27_BROWSER_ROLE')
  await edit.click()
  const form = page.getByTestId('role-form-dialog')
  await form.getByTestId('role-purpose').fill('合成未保存的用途')
  const discard = page.getByRole('dialog', { name: '放弃未保存的修改？' })
  await form.getByRole('button', { name: '取消', exact: true }).click()
  await expect(discard).toHaveCount(1)
  await discard.getByRole('button', { name: '继续编辑' }).click()
  await expect(form.getByTestId('role-purpose')).toHaveValue('合成未保存的用途')
  await form.getByRole('button', { name: '取消', exact: true }).click()
  await expect(discard).toHaveCount(1)
  await discard.getByRole('button', { name: '放弃并关闭' }).click()
  await expect(form).toBeHidden()
  await expect(discard).toBeHidden()

  await page.getByTestId('role-view-V27_BROWSER_ROLE').click()
  const drawer = page.getByTestId('role-authorization-drawer')
  const tree = drawer.getByTestId('role-page-tree')
  await expect(tree).toBeVisible()
  await expect(drawer.getByRole('tab')).toHaveCount(0)
  const search = tree.getByTestId('page-tree-search')
  await search.fill('运营定制员工档案详情')
  const detailPage = tree.getByTestId('role-page-toggle-employee-detail')
  await expect(detailPage).not.toBeChecked()
  await detailPage.click()
  await expect(detailPage).toBeChecked()

  await search.fill('hr.employees.contract.create')
  const pageToggle = tree.getByTestId('role-page-toggle-hr-employees')
  const action = tree.getByTestId('role-action-toggle-hr-employees-hr.employees.contract.create')
  await expect(pageToggle).not.toBeChecked()
  await action.click()
  const highRisk = page.getByRole('dialog', { name: '确认高风险授权' })
  await expect(highRisk).toContainText('people.contract.manage')
  await highRisk.getByTestId('cancel-high-risk-action').click()
  await expect(action).not.toBeChecked()
  await expect(pageToggle).not.toBeChecked()
  await action.click()
  await highRisk.getByTestId('confirm-high-risk-action').click()
  await expect(action).toBeChecked()
  await expect(pageToggle).toBeChecked()
  await expect(tree.getByTestId('role-directory-menu-group-f60282c6d68918d5')).toHaveAttribute('aria-checked', 'mixed')

  await drawer.getByTestId('role-grant-settings-action:hr-employees:hr.employees.contract.create').click()
  const scope = drawer.locator('[data-testid^="scope-anchor-people.contract.manage-"]')
  await scope.click()
  await page.getByRole('option', { name: '本公司', exact: true }).click()
  if (await highRisk.isVisible()) await highRisk.getByTestId('confirm-high-risk-action').click()
  await expect(drawer.getByTestId('role-field-policy-editor')).toBeVisible()

  await page.getByTestId('save-role').click()
  if (await highRisk.isVisible()) await highRisk.getByTestId('confirm-high-risk-action').click()
  const preview = page.getByTestId('role-authorization-save-preview')
  await expect(preview).toContainText('新增页面 hr-employees')
  await expect(preview).toContainText('新增页面 employee-detail')
  await expect(preview).toContainText('新增授权 people.contract.manage')
  const saved = apiResponse(page, roleAuthorizationPath, 'PUT')
  const reloaded = apiResponse(page, roleAuthorizationPath).then(async (response) => ({
    status: response.status(),
    body: await response.json(),
  })).catch(() => null)
  await page.getByTestId('confirm-save-role').click()
  const saveResponse = await saved
  expect(saveResponse.status(), JSON.stringify(await saveResponse.json())).toBe(200)
  await expect(preview).toBeHidden()
  const reloadResponse = await reloaded
  if (reloadResponse === null) throw new Error('The role drawer did not reload persisted authorization after saving')
  expect(reloadResponse.status).toBe(200)
  const authorization = reloadResponse.body.data as { version: number; page_codes: string[]; grants: Array<{ capability: string }> }
  expect(authorization.page_codes).toEqual(expect.arrayContaining(['employee-detail', 'hr-employees']))
  expect(authorization.grants).toEqual(expect.arrayContaining([
    expect.objectContaining({ capability: 'people.employee.read' }),
    expect.objectContaining({ capability: 'people.contract.manage' }),
  ]))
  await expect(drawer).toContainText('角色授权已保存。')
  return { version: authorization.version, page_codes: authorization.page_codes, grants: authorization.grants }
}

async function verifyUserDrawers(
  page: Page, testInfo: TestInfo, suffix: string, measurements: Array<Record<string, number | string>>,
) {
  const user = page.getByTestId('system-users-page').getByRole('row').filter({ hasText: 'v27-browser-pages' })
  await user.getByTestId('assign-roles').click()
  const bindings = page.getByTestId('user-role-drawer')
  const binding = bindings.getByTestId('role-binding-row')
  await expect(binding).toHaveCount(1)
  await expect(binding).toContainText('Synthetic browser pages')
  await expect(binding.locator('input[data-testid="binding-from-0"]')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/)
  await expect(binding.locator('input[data-testid="binding-to-0"]')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/)
  await expect(bindings).toContainText('截止日期为不包含的次日边界')
  for (const heading of ['当前角色绑定', '变更差异', '添加绑定实例']) {
    await expect(bindings.getByRole('heading', { name: heading })).toBeVisible()
  }
  const bindingDrawer = page.getByRole('dialog', { name: /分配角色.*Synthetic browser pages/ })
  await scene(page, bindingDrawer, testInfo, 'user-bindings-' + suffix, measurements)
  await bindingDrawer.getByRole('button', { name: '取消', exact: true }).click()
  await expect(bindingDrawer).toBeHidden()

  await user.getByTestId('permission-preview').click()
  const preview = page.getByRole('dialog', { name: /权限预览.*Synthetic browser pages/ })
  await expect(preview.getByTestId('permission-preview-role')).toContainText('Synthetic browser pages')
  const footerButtons = preview.locator('.el-drawer__footer').getByRole('button')
  await expect(footerButtons).toHaveCount(1)
  await expect(footerButtons).toHaveText('关闭')
  await scene(page, preview, testInfo, 'user-permission-preview-' + suffix, measurements)
  await footerButtons.click()
  await expect(preview).toBeHidden()
}

async function verifyPermissionMove(page: Page) {
  const capability = 'iam.page.bind-permission'
  const sourceKey = 'system.permissions.bind-page'
  const targetKey = 'system.pages.configure-permissions'
  const sourcePath = '/v1/system/pages/system-permissions/permissions'
  const targetPath = '/v1/system/pages/system-pages/permissions'
  await page.goto('/system/permissions')
  await page.getByTestId('system-permissions-filter-code').fill(capability)
  await page.getByTestId('system-permissions-search-submit').click()
  await page.getByTestId(`permission-edit-${capability}`).click()
  const owner = page.getByTestId('permission-owner-section')
  const sourcePicker = owner.getByTestId('permission-owner-source')
  await expect(sourcePicker).toBeVisible()
  const pickerWidth = await sourcePicker.evaluate((element) => element.getBoundingClientRect().width)
  await sourcePicker.click()
  await page.getByRole('option', { name: new RegExp(sourceKey.replaceAll('.', '\\.')) }).click()
  await owner.getByTestId('permission-owner-target').click()
  await page.getByRole('option', { name: '页面管理 · ' + targetKey + '（已关联）', exact: true }).click()

  const preview = apiResponse(page, '/v1/system/authorization/preview-change', 'POST')
  await owner.getByTestId('permission-owner-preview').click()
  const previewResponse = await preview
  expect(previewResponse.status()).toBe(200)
  const previewData = (await previewResponse.json()).data
  expect(previewData).toMatchObject({
    writes_performed: false,
    diff: { move: { source: { action_key: sourceKey, to_state: 'RETIRED' }, target: { action_key: targetKey, to_state: 'ACTIVE' } } },
    blockers: [],
  })

  const put = apiResponse(page, targetPath, 'PUT')
  await owner.getByTestId('permission-owner-commit').click()
  const committed = await put
  expect(committed.status(), JSON.stringify(await committed.json())).toBe(200)
  const request = committed.request().postDataJSON()
  expect(request.confirm_move).toBe(true)
  const committedData = (await committed.json()).data
  expect(committedData.catalog_version).toBe(request.catalog_version + 1)
  expect(committedData.move.source.page_version).toBe(request.move_from.expected_version + 1)
  expect(committedData.move.target.page_version).toBe(request.expected_version + 1)
  await expect(owner).toContainText('已更新归属页面。')

  const replay = await browserFetch(page, 'PUT', targetPath, request, committed.request().headers()['idempotency-key'])
  expect(replay.status).toBe(200)
  expect(replay.body.data).toMatchObject({ catalog_version: committedData.catalog_version, move: committedData.move })
  const stale = await browserFetch(page, 'PUT', targetPath, request, idempotency('v27-browser-stale'))
  expect(stale.status).toBe(409)
  expect(stale.body.data).toMatchObject({ reason: 'CATALOG_VERSION_CONFLICT' })
  const source = await browserFetch(page, 'GET', sourcePath)
  const target = await browserFetch(page, 'GET', targetPath)
  expect(source.status).toBe(200)
  expect(target.status).toBe(200)
  expect(source.body.data).toMatchObject({
    version: committedData.move.source.page_version, catalog_version: committedData.catalog_version,
    actions: expect.arrayContaining([expect.objectContaining({ action_key: sourceKey, state: 'RETIRED' })]),
  })
  expect(target.body.data).toMatchObject({
    version: committedData.move.target.page_version, catalog_version: committedData.catalog_version,
    actions: expect.arrayContaining([expect.objectContaining({ action_key: targetKey, state: 'ACTIVE' })]),
  })
  return { pickerWidth, preview: previewData.diff.move, move: committedData.move, catalogVersion: committedData.catalog_version, replay: replay.status, stale: stale.status }
}

async function scene(
  page: Page,
  target: Locator,
  testInfo: TestInfo,
  label: string,
  measurements: Array<Record<string, number | string>>,
): Promise<void> {
  await expect(target).toBeVisible()
  // A right-hand drawer is visible while Element Plus still translates it into the viewport.
  await expect.poll(() => target.evaluate((element) => element.getBoundingClientRect().right - window.innerWidth))
    .toBeLessThanOrEqual(1)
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

test('upgraded IAM workspace, role authorization, and ownership move use the real catalog', async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(300_000)
  const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, locale: 'zh-CN' })
  const ordinary = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
  context.setDefaultTimeout(12_000)
  ordinary.setDefaultTimeout(12_000)
  const measurements: Array<Record<string, number | string>> = []
  const requests: Array<{ method: string; path: string; status: number }> = []
  const evidence: Record<string, unknown> = {}
  try {
    const deniedPage = await ordinary.newPage()
    await authenticate(deniedPage, 'v27-browser-reader', fixtureEnvironment('V27_IAM_BROWSER_READER_PASSWORD'))
    const denied = await browserFetch(deniedPage, 'GET', '/v1/system/permissions/iam.permission.read?include=page_options')
    expect(denied.status).toBe(403)
    const neither = await verifyWorkspaceAccess(deniedPage, { entry: null, pageCodes: [], pagesActions: [], permissionActions: [] })
    evidence.authorizationDenied = denied.status

    const page = await context.newPage()
    await authenticate(page, 'v27-browser-admin', fixtureEnvironment('V27_IAM_BROWSER_ADMIN_PASSWORD'), fixtureEnvironment('V27_IAM_BROWSER_TOTP'))
    page.on('response', (response) => {
      const url = new URL(response.url())
      if (/^\/v1\/(users|roles|system\/(authorization|pages|permissions)|pages\/catalog)(\/|$)/.test(url.pathname)) {
        requests.push({ path: url.pathname, method: response.request().method(), status: response.status() })
      }
    })

    const both = await verifyWorkspaceAccess(page, {
      entry: '/system/pages', pageCodes: [pagesEntry, permissionsEntry], pagesActions, permissionActions,
    })
    const scoped = []
    for (const entry of ['pages', 'permissions']) {
      await ordinary.clearCookies()
      await authenticate(deniedPage, `v27-browser-${entry}`, fixtureEnvironment('V27_IAM_BROWSER_READER_PASSWORD'))
      const pageOnly = entry === 'pages'
      scoped.push(await verifyWorkspaceAccess(deniedPage, {
        entry: `/system/${entry}`,
        pageCodes: [pageOnly ? pagesEntry : permissionsEntry],
        pagesActions: pageOnly ? ['system.pages.configure-permissions'] : [],
        permissionActions: pageOnly ? [] : ['system.permissions.update'],
      }))
      const readPages = await browserFetch(deniedPage, 'GET', '/v1/system/pages')
      expect(readPages.status).toBe(pageOnly ? 200 : 403)
      const relatedRead = await browserFetch(deniedPage, 'GET', '/v1/system/pages/system-pages/permissions')
      expect(relatedRead.status).toBe(200)
      if (pageOnly) {
        await findEmployeeListRow(deniedPage)
        await deniedPage.getByTestId('page-relations-hr-employees').click()
        const relations = deniedPage.getByTestId('system-permissions-page')
        await expect(relations.getByRole('heading', { name: /员工列表.*关联权限/ })).toBeVisible()
        await expect(relations.getByTestId('system-permissions-create')).toHaveCount(0)
        await expect(deniedPage.getByTestId('page-permissions-hr-employees')).toBeVisible()
      } else {
        await deniedPage.getByTestId('system-permissions-filter-code').fill('iam.page.bind-permission')
        await deniedPage.getByTestId('system-permissions-search-submit').click()
        await expect(deniedPage.getByTestId('permission-edit-iam.page.bind-permission')).toBeVisible()
        await expect(deniedPage.getByTestId('permission-bind-page-iam.page.bind-permission')).toHaveCount(0)
      }
    }

    evidence.entryMatrix = { neither, both, scoped }
    for (const viewport of viewports) {
      await test.step(`verify five views at ${viewport.width} × ${viewport.height}`, async () => {
        await page.setViewportSize(viewport)
        const suffix = `${viewport.width}x${viewport.height}`
        let response = apiResponse(page, '/v1/users')
        await page.goto('/system/users')
        expect((await response).status()).toBe(200)
        await expect(page.getByTestId('user-roles').filter({ hasText: '超级管理员' })).toHaveAttribute('title', 'SUPER_ADMIN')
        await scene(page, page.getByTestId('system-users-page'), testInfo, 'users-' + suffix, measurements)
        if (viewport.width === 1440 || viewport.width === 1024) {
          await verifyUserDrawers(page, testInfo, suffix, measurements)
        }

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

        response = apiResponse(page, '/v1/system/pages')
        await page.goto('/system/pages')
        expect((await response).status()).toBe(200)
        await expect(await findEmployeeListRow(page)).toContainText('员工档案')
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
        await expect(permissionTable).toContainText('发布、收回')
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
    evidence.move = await test.step('preview, publish and replay an ownership move', () => verifyPermissionMove(page))
    await page.goto('/system/roles')
    evidence.roleAuthorization = await test.step('atomically save an action and its page in the role drawer', () => verifyRoleDrawer(page))
    expect(requests.filter(({ method, path }) => method === 'PUT' && path === '/v1/roles/V27_BROWSER_ROLE/authorization')).toHaveLength(1)
  } finally {
    await writeFile(testInfo.outputPath('measurements-and-http.json'), JSON.stringify({
      chromium: browser.version(),
      ...evidence,
      measurements,
      requests,
    }, null, 2))
    await ordinary.close()
    await context.close()
  }
})
