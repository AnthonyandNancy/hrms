import pkg from '../../../testing/evidence/2026-12-16-51264229-live/tools/imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-bug-0147-review-p3-001/browser-role-check.json'
const results = []
const rec = (id, name, ok, detail) => {
  results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 500))
}
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })

async function loginWithPage(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const consoleErrors = []
  const badResponses = []
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 240)) })
  page.on('response', (r) => { if (r.url().includes('/v1/') && r.status() >= 400 && ![401, 403, 404].includes(r.status())) badResponses.push({ status: r.status(), url: r.url().replace(BASE, '') }) })
  await page.goto(BASE + '/login', { waitUntil: 'networkidle' }).catch(() => {})
  await page.getByRole('textbox', { name: '账号' }).fill(username)
  await page.getByRole('textbox', { name: '密码' }).fill(password)
  await page.getByRole('button', { name: '登录' }).click()
  await page.waitForTimeout(1400)
  return { ctx, page, consoleErrors, badResponses }
}

// Admin: employee detail should retain write controls and exact UI permission projection.
{
  const s = await loginWithPage('demo.admin', process.env.ADMIN_PASSWORD)
  await s.page.goto(BASE + '/hr/employees', { waitUntil: 'networkidle' }).catch(() => {})
  await s.page.waitForTimeout(1000)
  const listText = await s.page.locator('main').innerText().catch(() => '')
  const rows = await s.page.locator('tbody tr').count()
  await s.page.goto(BASE + '/hr/employees/1', { waitUntil: 'networkidle' }).catch(() => {})
  await s.page.waitForSelector('[data-testid="employee-summary"]', { timeout: 8000 }).catch(() => {})
  await s.page.waitForTimeout(800)
  const detailText = await s.page.locator('main').innerText().catch(() => '')
  const buttons = await s.page.locator('main button').allInnerTexts().catch(() => [])
  rec('UI-ADMIN-LIST', '管理员员工列表可加载', rows > 0 && listText.includes('员工列表'), { rows, url: s.page.url(), consoleErrors: s.consoleErrors, badResponses: s.badResponses })
  rec('UI-ADMIN-DETAIL', '管理员员工详情可打开并保留写入口', detailText.length > 40 && buttons.some((t) => /编辑|异动|归档|恢复|维护|保存|添加|新增/.test(t)), { url: s.page.url(), buttons: buttons.slice(0, 25), consoleErrors: s.consoleErrors })
  await s.ctx.close()
}

// HR: employee detail should be read-only (BUG-0132 regression) while page still loads.
{
  const s = await loginWithPage('demo.hr', process.env.DEMO_SEED_PASSWORD)
  await s.page.goto(BASE + '/hr/employees', { waitUntil: 'networkidle' }).catch(() => {})
  await s.page.waitForTimeout(1000)
  const rows = await s.page.locator('tbody tr').count()
  await s.page.goto(BASE + '/hr/employees/1', { waitUntil: 'networkidle' }).catch(() => {})
  await s.page.waitForTimeout(1200)
  const detailText = await s.page.locator('main').innerText().catch(() => '')
  const buttons = await s.page.locator('main button').allInnerTexts().catch(() => [])
  const writeButtons = buttons.filter((t) => /^(编辑|异动|归档|恢复|新增|添加|保存|提交)$/.test(t.trim()))
  rec('UI-HR-LIST', 'HR 员工列表可加载', rows > 0, { rows, url: s.page.url(), consoleErrors: s.consoleErrors, badResponses: s.badResponses })
  rec('UI-HR-DETAIL-READONLY', 'HR 员工详情加载且不显示写操作按钮（BUG-0132 不回归）', detailText.length > 40 && writeButtons.length === 0, { url: s.page.url(), buttonCount: buttons.length, writeButtons, textHead: detailText.slice(0, 160), consoleErrors: s.consoleErrors })
  await s.ctx.close()
}

fs.writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), base: BASE, total: results.length, pass: results.filter((r) => r.status === 'PASS').length, fail: results.filter((r) => r.status === 'FAIL').length, results }, null, 2))
await browser.close()
console.log('SUMMARY', results.length, 'PASS', results.filter((r) => r.status === 'PASS').length, 'FAIL', results.filter((r) => r.status === 'FAIL').length)
