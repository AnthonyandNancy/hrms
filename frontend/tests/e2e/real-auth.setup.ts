import { expect, test } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Shared V2.5 real-stack authentication.
 *
 * The production login throttle is intentionally five attempts per minute.
 * Logging in inside every spec/test would turn valid browser checks into 429s,
 * so each synthetic demo identity authenticates exactly once and the resulting
 * real session is reused through storageState. No token is forged or mocked.
 */
const PASSWORD = process.env.HRMS_DEMO_PASSWORD ?? process.env.DEMO_SEED_PASSWORD ?? ''
const ACCOUNTS = {
  admin: process.env.HRMS_DEMO_SYSTEM_ADMIN ?? process.env.HRMS_DEMO_ADMIN ?? 'demo.admin',
  hr: process.env.HRMS_DEMO_HR ?? 'demo.hr',
  manager: process.env.HRMS_DEMO_MANAGER ?? 'demo.manager',
  employee: process.env.HRMS_DEMO_EMPLOYEE ?? 'demo.employee',
  payroll: process.env.HRMS_DEMO_PAYROLL ?? 'demo.payroll',
} as const

export type DemoAccount = keyof typeof ACCOUNTS

test('authenticate synthetic demo accounts once', async ({ browser }) => {
  test.skip(PASSWORD === '', 'HRMS_DEMO_PASSWORD or DEMO_SEED_PASSWORD is required for real-stack authentication.')
  const dir = join(process.cwd(), 'test-results', 'auth')
  mkdirSync(dir, { recursive: true })

  for (const [account, username] of Object.entries(ACCOUNTS)) {
    const context = await browser.newContext()
    const page = await context.newPage()
    await page.goto('/login', { waitUntil: 'load' })
    await page.getByLabel('账号').fill(username)
    await page.getByRole('textbox', { name: '密码', exact: true }).fill(PASSWORD)
    let response
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const responsePromise = page.waitForResponse(
        (entry) => entry.url().endsWith('/v1/auth/login') && entry.request().method() === 'POST',
      )
      await page.getByRole('button', { name: '登录', exact: true }).click()
      response = await responsePromise
      if (response.status() !== 429) break
      // Respect the production 5/min throttle; retry only after its window.
      test.setTimeout(240_000)
      await page.waitForTimeout(61_000)
      await page.goto('/login', { waitUntil: 'load' })
      await page.getByLabel('账号').fill(username)
      await page.getByRole('textbox', { name: '密码', exact: true }).fill(PASSWORD)
    }
    expect(response?.status(), `${username} real login must succeed`).toBe(200)
    await expect(page).not.toHaveURL(/\/login/)
    await context.storageState({ path: join(dir, `${account}.json`) })
    await context.close()
  }
})
