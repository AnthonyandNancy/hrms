import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
const page = await ctx.newPage()
const results = []
const rec = (id, name, ok, detail) => { results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' :: ' + JSON.stringify(detail).slice(0, 420)) }

// Login through real UI
await page.goto(BASE + '/login', { waitUntil: 'networkidle' })
await page.locator('input').first().fill('demo.admin')
await page.locator('input[type="password"]').fill(process.env.ADMIN_PASSWORD)
await page.getByRole('button', { name: /登录/ }).click()
await page.waitForURL('**/dashboard', { timeout: 15000 })

// Run 4 detail: CALCULATED_WITH_BLOCKERS -> more menu should not show cancel
await page.goto(BASE + '/payroll/runs/4', { waitUntil: 'networkidle' })
await page.waitForTimeout(1800)
const bodyText = await page.locator('body').innerText()
const hasMore = await page.locator('[data-testid="payroll-more-actions"], button:has-text("更多")').count()
let cancelVisible = await page.locator('[data-testid="payroll-more-cancel"]').count()
if (cancelVisible === 0 && hasMore > 0) {
  await page.locator('[data-testid="payroll-more-actions"], button:has-text("更多")').first().click()
  await page.waitForTimeout(600)
  cancelVisible = await page.locator('[data-testid="payroll-more-cancel"]').count()
}
const run4Api = await page.evaluate(async () => {
  const r = await fetch('/v1/payroll/runs/4', { headers: { Accept: 'application/json' } })
  return { status: r.status, body: await r.json().catch(() => null) }
})
rec('BUG0140-UI-RUN4', '阻断批次详情页不展示“取消批次”按钮（allowed_actions 缺 cancel）', cancelVisible === 0, {
  url: page.url(), cancelVisible, hasMore, bodyHasBlocked: /阻断|BLOCKED/.test(bodyText),
  apiStatus: run4Api.body?.data?.status, allowedActions: run4Api.body?.data?.allowed_actions,
  bodyHead: bodyText.slice(0, 260),
})
await page.screenshot({ path: OUT + '/BUG-0140-blocked-run-ui.png', fullPage: false })

// Run 3 CLOSED detail should render closed state
await page.goto(BASE + '/payroll/runs/3', { waitUntil: 'networkidle' })
await page.waitForTimeout(1500)
const run3Text = await page.locator('body').innerText()
rec('UI-RUN3-CLOSED', '已关闭批次 #3 详情页可渲染', /已关闭|CLOSED/.test(run3Text), { url: page.url(), text: run3Text.slice(0, 200) })
await page.screenshot({ path: OUT + '/payroll-run3-closed.png', fullPage: false })

// Employee 1014 detail with as_of 2027-01-15 should show (via API check too)
const emp1014Api = await page.evaluate(async () => {
  const r = await fetch('/v1/employees/1014?as_of=2027-01-15', { headers: { Accept: 'application/json' } })
  return { status: r.status, body: await r.json().catch(() => null) }
})
rec('LC9-EMP1014-ASOF', 'Offer 入职员工 #1014 在 as_of=2027-01-15 可读', emp1014Api.status === 200 && emp1014Api.body?.data?.employee_no === 'AI_OFFER_AI_TEST_20261215', {
  status: emp1014Api.status, employeeNo: emp1014Api.body?.data?.employee_no, empStatus: emp1014Api.body?.data?.status,
  orgUnit: emp1014Api.body?.data?.current_assignment?.org_unit_id,
})

// UI: HR employee detail write buttons vs list (BUG-0132 live re-check)
const hrCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
const hrPage = await hrCtx.newPage()
await hrPage.goto(BASE + '/login', { waitUntil: 'networkidle' })
await hrPage.locator('input').first().fill('demo.hr')
await hrPage.locator('input[type="password"]').fill(process.env.DEMO_SEED_PASSWORD)
await hrPage.getByRole('button', { name: /登录/ }).click()
await hrPage.waitForURL('**/dashboard', { timeout: 15000 })
await hrPage.goto(BASE + '/hr/employees', { waitUntil: 'networkidle' })
await hrPage.waitForTimeout(1500)
const listArchiveBtn = await hrPage.getByRole('button', { name: /归档|恢复|编辑/ }).count()
await hrPage.goto(BASE + '/hr/employees/1013?as_of=2026-12-15', { waitUntil: 'networkidle' })
await hrPage.waitForTimeout(1200)
const detailText = await hrPage.locator('body').innerText()
rec('BUG0132-UI-REPRO', 'HR_ADMIN 员工详情页仍渲染编辑/发起异动/归档写按钮（BUG-0132）', /编辑/.test(detailText) && /发起异动/.test(detailText) && /归档/.test(detailText), {
  listWriteButtons: listArchiveBtn,
  detailHasEdit: /编辑/.test(detailText), detailHasMove: /发起异动/.test(detailText), detailHasArchive: /归档/.test(detailText),
  detailHead: detailText.slice(0, 260),
})
await hrPage.screenshot({ path: OUT + '/BUG-0132-hr-detail-write-buttons.png', fullPage: false })
await hrCtx.close()

fs.writeFileSync(OUT + '/module-ui-final-closure.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 600))
await browser.close()
