import { createHmac } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page, type Response } from '@playwright/test'
import { browserFetch } from './support/sessionApi'

test.use({ storageState: { cookies: [], origins: [] }, trace: 'off', screenshot: 'off' })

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


test('published fix: authorization drawer keyboard and close matrix', async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(120_000)
  const width = 1440
  const context = await browser.newContext({ baseURL, viewport: { width, height: 900 } })
  const cases = [
    { dirty: false, trigger: 'X' },
    { dirty: false, trigger: 'Escape-page' },
    { dirty: false, trigger: 'Escape-action' },
    { dirty: false, trigger: 'overlay' },
    { dirty: true, trigger: 'X' },
    { dirty: true, trigger: 'Escape-page' },
    { dirty: true, trigger: 'Escape-action' },
    { dirty: true, trigger: 'overlay' },
  ] as const
  const results: Array<Record<string, unknown>> = []
  const writes: string[] = []
  const roleReads: number[] = []
  let failed = false

  async function animationSettled(dialog: Locator) {
    await expect(dialog).toBeVisible()
    await expect.poll(() => dialog.evaluate((element) => {
      const overlay = element.closest('.el-overlay')
      return !overlay?.getAnimations({ subtree: true }).some(({ playState }) => playState === 'running')
    })).toBe(true)
  }

  try {
    const page = await context.newPage()
    await authenticate(page, 'v27-browser-admin', fixtureEnvironment('V27_IAM_BROWSER_ADMIN_PASSWORD'), fixtureEnvironment('V27_IAM_BROWSER_TOTP'))
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (path.startsWith('/v1/roles/') && request.method() !== 'GET') writes.push(request.method() + ' ' + path)
    })
    page.on('response', (response) => {
      if (new URL(response.url()).pathname === '/v1/roles/V27_BROWSER_ROLE/authorization' && response.request().method() === 'GET') {
        roleReads.push(response.status())
      }
    })

    for (const { dirty, trigger } of cases) {
      const label = (dirty ? 'dirty' : 'clean') + ' ' + trigger
      const observations: unknown[] = []
      const result: Record<string, unknown> = { label, dirty, trigger, observations }
      results.push(result)
      await test.step(label, async () => {
        try {
          await page.goto('/system/roles')
          await page.evaluate(() => {
            const marker = document.createElement('div')
            marker.id = 'escape-event-probe'
            marker.hidden = true
            document.body.append(marker)
            function record(phase: string) {
              return (event: KeyboardEvent) => {
                if (event.key !== 'Escape' || !(event.target instanceof HTMLElement)) return
                const target = event.target
                const testId = target.closest('[data-testid]')?.getAttribute('data-testid')
                marker.textContent += JSON.stringify({ phase, tag: target.tagName, type: target.getAttribute('type'), testId }) + '\n'
              }
            }
            document.addEventListener('keydown', record('capture'), true)
            document.addEventListener('keydown', record('bubble'))
          })

          await page.getByTestId('role-view-V27_BROWSER_ROLE').click()
          const drawer = page.getByRole('dialog', { name: '角色授权', exact: true })
          const tree = drawer.getByTestId('role-page-tree')
          const search = tree.getByTestId('page-tree-search')
          const pageToggle = tree.getByTestId('role-page-toggle-employee-detail')
          const actionToggle = tree.getByTestId('role-action-toggle-hr-employees-hr.employees.contract.create')
          const x = drawer.locator('.el-drawer__close-btn')
          const discard = page.getByRole('dialog', { name: '放弃未保存的修改？' })
          const eventProbe = page.locator('#escape-event-probe')
          await expect(tree).toBeVisible()
          await animationSettled(drawer)
          await search.fill('employee-detail')
          await expect(pageToggle).toBeChecked()

          let pageCheckboxFocused = false
          if (dirty) {
            if (trigger === 'Escape-page') {
              const input = pageToggle.and(tree.getByRole('checkbox')).or(pageToggle.getByRole('checkbox'))
              await input.focus()
              await page.keyboard.press('Space')
              await expect(input).toBeFocused()
              pageCheckboxFocused = true
              observations.push({ keyboardSpaceChangedCheckbox: true })
            } else {
              await pageToggle.click()
            }
            await expect(pageToggle).not.toBeChecked()
          }

          async function pressEscape(attempt: string, expectedTarget?: string) {
            const focus = await page.evaluate(() => {
              const element = document.activeElement
              return {
                tag: element?.tagName,
                type: element?.getAttribute('type'),
                testId: element?.closest('[data-testid]')?.getAttribute('data-testid'),
              }
            })
            await eventProbe.evaluate((element) => { element.textContent = '' })
            await page.keyboard.press('Escape')
            const events = ((await eventProbe.textContent()) ?? '').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
            observations.push({ attempt, focus, events })
            if (expectedTarget !== undefined) {
              expect(focus.type).toBe('checkbox')
              expect(focus.testId).toBe(expectedTarget)
            }
          }

          async function close(attempt: string) {
            if (trigger === 'X') await x.click()
            if (trigger === 'overlay') {
              await expect.poll(async () => (await drawer.boundingBox())?.x ?? 0).toBeGreaterThan(20)
              const pointIsMask = await page.evaluate(() => document.elementFromPoint(8, 8)?.matches('.el-overlay'))
              expect(pointIsMask).toBe(true)
              await page.mouse.click(8, 8)
            }
            if (trigger === 'Escape-page') {
              const id = 'role-page-toggle-employee-detail'
              if (!pageCheckboxFocused) {
                await search.fill('employee-detail')
                await pageToggle.and(tree.getByRole('checkbox')).or(pageToggle.getByRole('checkbox')).focus()
              }
              pageCheckboxFocused = false
              await pressEscape(attempt, id)
            }
            if (trigger === 'Escape-action') {
              const id = 'role-action-toggle-hr-employees-hr.employees.contract.create'
              await search.fill('hr.employees.contract.create')
              await expect(actionToggle).toBeChecked()
              await actionToggle.and(tree.getByRole('checkbox')).or(actionToggle.getByRole('checkbox')).focus()
              await pressEscape(attempt, id)
            }
          }

          await close('first')
          if (dirty) {
            await expect(discard).toHaveCount(1)
            await animationSettled(discard)
            observations.push({ firstConfirmation: 1 })
            await discard.getByRole('button', { name: '继续编辑' }).click()
            await expect(discard).toBeHidden()
            await expect(drawer).toBeVisible()
            await search.fill('employee-detail')
            await expect(pageToggle).not.toBeChecked()
            await close('after continuing')
            await expect(discard).toHaveCount(1)
            await animationSettled(discard)
            observations.push({ secondConfirmation: 1, draftRetained: true })
            await discard.getByRole('button', { name: '放弃并关闭' }).click()
          }
          await expect(drawer).toBeHidden()
          await expect(discard).toBeHidden()
          result.outcome = 'PASS'
        } catch (error) {
          result.outcome = 'FAIL'
          result.error = error instanceof Error ? error.message : String(error)
          console.log(label + ': ' + result.error)
          failed = true
        }
      })
    }

    expect(writes).toEqual([])
    expect(roleReads).toEqual(cases.map(() => 200))
    expect(failed, 'One or more drawer close cases failed').toBe(false)
  } finally {
    await writeFile(testInfo.outputPath('authorization-close-matrix.json'), JSON.stringify({
      chromium: browser.version(), viewport: width + 'x900', roleReads, writes, results,
    }, null, 2))
    await context.close()
  }
})
