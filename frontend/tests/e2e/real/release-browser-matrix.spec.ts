import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { PAGE_REGISTRY } from '../../../src/router/registry'

/**
 * Step 13 release-browser matrix.
 *
 * This is deliberately a real-stack suite: it runs against the exact HEAD image
 * and records per-route evidence under RELEASE_EVIDENCE_DIR. It covers the
 * route/render contract, four supported widths, 200% zoom, keyboard focus,
 * reduced-motion behavior and a real FormDrawer + FormDialog pair.
 *
 * A skipped test is not a pass. scripts/run_v25_real_gate.mjs rejects skips.
 */
const PASSWORD = process.env.HRMS_DEMO_PASSWORD ?? process.env.DEMO_SEED_PASSWORD ?? ''
const USERNAME = process.env.HRMS_DEMO_USERNAME ?? 'demo.hr'
const EVIDENCE_DIR = process.env.RELEASE_EVIDENCE_DIR ?? 'test-results/v25-release'
const WIDTHS = [1440, 1920, 1280, 1024] as const

test.skip(PASSWORD === '', 'HRMS_DEMO_PASSWORD or DEMO_SEED_PASSWORD is required for the release browser matrix.')



function routePath(path: string): string {
  return path.replace(':id', '1')
}

function screenshotName(path: string, suffix: string): string {
  return `${path.replace(/^\//, '').replace(/[:/]+/g, '-') || 'root'}-${suffix}.png`
}

test('@real 37-route browser matrix: widths, zoom, keyboard, motion and overlays', async ({ page }) => {
  test.setTimeout(20 * 60_000)
  mkdirSync(EVIDENCE_DIR, { recursive: true })

  const findings: string[] = []

  // 1. Every registered route renders, with no horizontal page overflow at
  //    any of the four supported desktop widths.
  for (const entry of PAGE_REGISTRY) {
    const path = routePath(entry.path)
    await page.goto(path, { waitUntil: 'domcontentloaded' })
    await page.waitForLoadState('networkidle')

    const heading = page.locator('h1').first()
    if (!(await heading.isVisible().catch(() => false))) {
      findings.push(`${path}: no visible h1`)
    }
    if (await page.getByText('页面暂时无法渲染').count()) {
      findings.push(`${path}: rendered error boundary`)
    }

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 })
      await page.waitForTimeout(50)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      if (overflow > 1) findings.push(`${path}@${width}: horizontal overflow ${overflow}px`)
      await page.screenshot({
        path: join(EVIDENCE_DIR, screenshotName(path, `${width}`)),
        fullPage: true,
      })
    }
  }

  // 2. 200% browser zoom on a dense data page and an overlay page. Chromium
  //    exposes zoom via CSS zoom; deviceScaleFactor is set by the project.
  await page.setViewportSize({ width: 1280, height: 900 })
  for (const path of ['/hr/employees', '/system/users', '/payroll']) {
    await page.goto(path, { waitUntil: 'domcontentloaded' })
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => {
      document.documentElement.style.zoom = '2'
    })
    await page.waitForTimeout(100)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    if (overflow > 1) findings.push(`${path}@200%: horizontal overflow ${overflow}px`)
    await page.screenshot({ path: join(EVIDENCE_DIR, screenshotName(path, 'zoom-200')), fullPage: true })
    await page.evaluate(() => {
      document.documentElement.style.zoom = ''
    })
  }

  // 3. Reduced motion must be honoured by the shared overlay transitions.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/system/users', { waitUntil: 'domcontentloaded' })
  await page.waitForLoadState('networkidle')
  const reduceDuration = await page.evaluate(() => {
    const probe = document.createElement('div')
    probe.style.transitionDuration = 'var(--el-transition-duration, 0s)'
    document.body.appendChild(probe)
    const value = getComputedStyle(probe).transitionDuration
    probe.remove()
    return value
  })
  const durationMs = reduceDuration.endsWith('ms')
    ? Number.parseFloat(reduceDuration)
    : Number.parseFloat(reduceDuration) * 1000
  if (!Number.isFinite(durationMs) || durationMs > 10) {
    findings.push(`reduced-motion: transition duration stayed ${reduceDuration}`)
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  // 4. Real FormDrawer: keyboard focus, Escape close and DOM cleanup.
  await page.goto('/recruitment/requests', { waitUntil: 'domcontentloaded' })
  await page.waitForLoadState('networkidle')
  const create = page.getByTestId('requisition-create')
  if ((await create.count()) === 0) {
    findings.push('/recruitment/requests: no requisition-create control')
  } else {
    await create.focus()
    await page.keyboard.press('Enter')
    const drawer = page.getByTestId('requisition-drawer')
    await expect(drawer).toBeVisible({ timeout: 15_000 })
    const focused = await page.evaluate(() => {
      const active = document.activeElement
      return active !== null && active !== document.body
    })
    if (!focused) findings.push('requisition drawer: focus did not enter the overlay')
    await page.screenshot({ path: join(EVIDENCE_DIR, 'overlay-requisition-drawer.png'), fullPage: true })
    await page.keyboard.press('Escape')
    await expect(drawer).toBeHidden({ timeout: 10_000 })
    const visibleOverlays = await page.locator('.el-overlay:visible').count()
    if (visibleOverlays > 0) findings.push(`requisition drawer: ${visibleOverlays} visible overlay(s) left after close`)
  }

  // 5. Real FormDialog: trigger, focus, Escape close, no focus loss to body.
  // The admin session is obtained once by the auth-setup project; no second
  // password login is performed here.
  const adminContext = await page.context().browser()?.newContext({
    storageState: 'test-results/auth/admin.json',
  })
  const adminPage = adminContext === undefined ? page : await adminContext.newPage()
  await adminPage.goto('/system/users', { waitUntil: 'domcontentloaded' })
  await adminPage.waitForLoadState('networkidle')
  const userCreate = adminPage.getByTestId('user-create')
  if ((await userCreate.count()) === 0) {
    findings.push('/system/users: no user-create control')
  } else {
    await userCreate.click()
    const dialog = adminPage.getByRole('dialog')
    await expect(dialog).toBeVisible({ timeout: 15_000 })
    const dialogFocus = await adminPage.evaluate(() => {
      const active = document.activeElement
      return active !== null && active !== document.body
    })
    if (!dialogFocus) findings.push('user create dialog: focus did not enter the dialog')
    await adminPage.screenshot({ path: join(EVIDENCE_DIR, 'overlay-user-create-dialog.png'), fullPage: true })
    await adminPage.keyboard.press('Escape')
    await expect(dialog).toBeHidden({ timeout: 10_000 })
  }
  await adminContext?.close()

  // 6. Keyboard-only reachability of primary navigation.
  await page.goto('/workspace', { waitUntil: 'domcontentloaded' })
  await page.waitForLoadState('networkidle')
  await page.keyboard.press('Tab')
  const focusable = await page.evaluate(() => {
    const active = document.activeElement
    return active !== null && active !== document.body
  })
  if (!focusable) findings.push('keyboard: first Tab did not reach a focusable control')

  expect(findings, findings.join('; ')).toEqual([])
})
