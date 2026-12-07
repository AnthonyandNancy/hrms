import { expect, test, type Page } from '@playwright/test'

/**
 * Sidebar group indentation regression.
 *
 * Runs against the real stack so the shell's registry resource calls resolve
 * with a real session. A mock-only variant is not sufficient: in mock mode the
 * Vite dev server proxies `/v1` to a real backend, so `/v1/me/workspace`
 * returns 401 and the shell redirects to `/login` before the assertion.
 *
 * The assertions measure real computed geometry because jsdom does not run flex
 * layout; a DOM-structure assertion would pass while the visual bug remained.
 */

async function openWorkspace(page: Page): Promise<void> {
  await page.goto('/workspace', { waitUntil: 'load' })
  await expect(page.getByTestId('management-workspace')).toBeVisible({ timeout: 20_000 })
}

type NavGeometry = {
  peerGroupIconX: number
  groupIconX: number
  groupLabelX: number
  childIconX: number
  childLabelX: number
  groupRight: number
  sidebarRight: number
  pageScrollWidth: number
  viewportWidth: number
}

async function openDashboardGroup(page: Page): Promise<void> {
  const dashboard = page.locator('button.nav-link--group', { hasText: '仪表盘' }).first()
  await dashboard.click()
  await expect(page.locator('#nav-group-dashboard')).toBeVisible()
}

async function readNavGeometry(page: Page): Promise<NavGeometry> {
  return page.evaluate(() => {
    const group = document.querySelector('button.nav-link--group[aria-controls="nav-group-dashboard"]')
    const peerGroup = document.querySelector('button.nav-link--group[aria-controls="nav-group-reports"]')
    const groupIcon = group?.querySelector('.nav-link__icon')
    const peerGroupIcon = peerGroup?.querySelector('.nav-link__icon')
    const groupLabel = group?.querySelector('.nav-link__label')
    const child = document.querySelector('#nav-group-dashboard .nav-link--child')
    const childIcon = child?.querySelector('.nav-link__child-icon')
    const childLabel = child?.querySelector('.nav-link__label')
    const sidebar = document.querySelector('.sidebar')

    if (!group || !peerGroup || !groupIcon || !peerGroupIcon || !groupLabel || !childIcon || !childLabel || !sidebar) {
      throw new Error('sidebar navigation geometry is incomplete')
    }

    return {
      peerGroupIconX: peerGroupIcon.getBoundingClientRect().x,
      groupIconX: groupIcon.getBoundingClientRect().x,
      groupLabelX: groupLabel.getBoundingClientRect().x,
      childIconX: childIcon.getBoundingClientRect().x,
      childLabelX: childLabel.getBoundingClientRect().x,
      groupRight: group.getBoundingClientRect().right,
      sidebarRight: sidebar.getBoundingClientRect().right,
      pageScrollWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
    }
  })
}

test('@real sidebar groups share the top-level baseline and indent their children', async ({ page }) => {
  await openWorkspace(page)
  await openDashboardGroup(page)

  const desktop = await readNavGeometry(page)
  expect(Math.abs(desktop.groupIconX - desktop.peerGroupIconX)).toBeLessThanOrEqual(1)
  expect(desktop.groupLabelX).toBeGreaterThan(desktop.groupIconX)
  expect(desktop.childIconX).toBeGreaterThan(desktop.groupIconX)
  expect(desktop.childLabelX).toBeGreaterThan(desktop.childIconX)
  expect(desktop.groupRight).toBeLessThanOrEqual(desktop.sidebarRight)
  expect(desktop.pageScrollWidth).toBeLessThanOrEqual(desktop.viewportWidth)

  // Collapse the desktop rail through the real toggle, then prove the group
  // icon still shares the centred icon lane with the top-level entry.
  await page.getByRole('button', { name: '收起侧边栏' }).click()
  await expect(page.locator('.app-shell')).toHaveClass(/app-shell--collapsed/)

  const collapsed = await page.evaluate(() => {
    const group = document.querySelector('button.nav-link--group[aria-controls="nav-group-dashboard"]')
    const peerGroup = document.querySelector('button.nav-link--group[aria-controls="nav-group-reports"]')
    const groupIcon = group?.querySelector('.nav-link__icon')
    const peerGroupIcon = peerGroup?.querySelector('.nav-link__icon')

    if (!group || !groupIcon || !peerGroupIcon) {
      throw new Error('collapsed sidebar navigation is incomplete')
    }

    const groupBox = group.getBoundingClientRect()
    const iconBox = groupIcon.getBoundingClientRect()

    return {
      laneDelta: Math.abs(iconBox.x - peerGroupIcon.getBoundingClientRect().x),
      iconCenterDelta: Math.abs((iconBox.x + iconBox.width / 2) - (groupBox.x + groupBox.width / 2)),
    }
  })

  expect(collapsed.laneDelta).toBeLessThanOrEqual(1)
  expect(collapsed.iconCenterDelta).toBeLessThanOrEqual(1)
})

test('@real sidebar groups stay aligned in the mobile drawer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openWorkspace(page)

  await page.getByRole('button', { name: '打开主导航' }).click()
  await expect(page.locator('.sidebar')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')
  await openDashboardGroup(page)

  const mobile = await readNavGeometry(page)
  expect(Math.abs(mobile.groupIconX - mobile.peerGroupIconX)).toBeLessThanOrEqual(1)
  expect(mobile.groupLabelX).toBeGreaterThan(mobile.groupIconX)
  expect(mobile.childIconX).toBeGreaterThan(mobile.groupIconX)
  expect(mobile.childLabelX).toBeGreaterThan(mobile.childIconX)
  expect(mobile.groupRight).toBeLessThanOrEqual(mobile.sidebarRight)
  expect(mobile.pageScrollWidth).toBeLessThanOrEqual(mobile.viewportWidth)
})

test('@real shell breadcrumb and keepalive tabs stay operable', async ({ page }) => {
  await openWorkspace(page)

  await expect(page.locator('.topbar__eyebrow')).toHaveCount(0)

  const breadcrumb = page.getByRole('navigation', { name: '面包屑' })
  await expect(breadcrumb).toBeVisible()
  await expect(breadcrumb.getByText('管理工作台')).toBeVisible()
  await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText('管理工作台')

  const tablist = page.getByRole('tablist', { name: '已打开页面' })
  await expect(tablist).toBeVisible()
  await expect(tablist.getByRole('tab')).toHaveCount(1)

  await openDashboardGroup(page)
  await page.getByRole('link', { name: '首页看板' }).click()
  await expect(page.getByTestId('dashboard-page')).toBeVisible()
  await expect(tablist.getByRole('tab')).toHaveCount(2)

  await tablist.getByRole('tab', { name: '管理工作台' }).click()
  await expect(page.getByTestId('management-workspace')).toBeVisible()

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('@real consecutive menu pages never leave the main outlet blank', async ({ page }) => {
  await openWorkspace(page)
  await openDashboardGroup(page)

  const sequence = [
    ['报表中心', '报表目录'],
    ['员工档案', '员工列表'],
    ['薪资管理', '薪资概览'],
  ]

  for (const [group, pageName] of sequence) {
    const groupButton = page.locator('button.nav-link--group', { hasText: group }).first()
    if (await groupButton.getAttribute('aria-expanded') !== 'true') await groupButton.click()
    await page.getByRole('link', { name: pageName }).click()
    await expect(page.locator('#main-content h1').first()).toHaveClass(/visually-hidden/)
    const mainText = await page.locator('#main-content').innerText()
    expect(mainText.trim().length, pageName).toBeGreaterThan(0)
  }

  await page.goto('/hr/employees/1', { waitUntil: 'load' })
  await expect(page.locator('#main-content h1').first()).toHaveClass(/visually-hidden/)
  const detailBreadcrumb = page.getByRole('navigation', { name: '面包屑' })
  await expect(detailBreadcrumb.getByRole('link', { name: '员工列表' })).toBeVisible()
  await detailBreadcrumb.getByRole('link', { name: '员工列表' }).click()
  await expect(page).toHaveURL(/\/hr\/employees$/)
})

test('@real route page headings are visually hidden while shell context stays visible', async ({ page }) => {
  await openWorkspace(page)
  await page.goto('/system/pages/hr-employees/permissions', { waitUntil: 'load' })

  const headings = page.locator('#main-content h1')
  await expect(headings).toHaveCount(2)
  await expect(headings.nth(0)).toHaveClass(/visually-hidden/)
  await expect(headings.nth(1)).toHaveClass(/visually-hidden/)

  await expect(
    page.locator('.page-shell__description').filter({ hasText: '页面编码：hr-employees' }),
  ).toBeVisible()
  await expect(page.getByTestId('page-ui-permissions-back')).toBeVisible()
  await expect(page.getByTestId('system-page-ui-permissions-table')).toBeVisible()

  const dimensions = await headings.evaluateAll((nodes) => nodes.map((node) => {
    const box = node.getBoundingClientRect()
    return { width: box.width, height: box.height }
  }))
  expect(dimensions.every(({ width, height }) => width <= 1 && height <= 1)).toBe(true)
})
