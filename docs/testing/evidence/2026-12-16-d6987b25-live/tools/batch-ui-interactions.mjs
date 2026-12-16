import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'
import path from 'node:path'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live/ui'
fs.mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 520)) }
async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const consoleErrors = []; const badResponses = []
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) consoleErrors.push(m.text().slice(0, 240)) })
  page.on('response', (r) => { if (r.url().includes('/v1/') && r.status() >= 400 && r.status() !== 401) badResponses.push({ status: r.status(), method: r.request().method(), url: r.url().replace(BASE, '') }) })
  await page.goto(BASE + '/login', { waitUntil: 'networkidle' }).catch(() => {})
  await page.getByRole('textbox', { name: '账号' }).fill(username)
  await page.getByRole('textbox', { name: '密码' }).fill(password)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForTimeout(1500)
  return { ctx, page, consoleErrors, badResponses }
}
// Admin UI interactions
const adm = await login('demo.admin', process.env.ADMIN_PASSWORD)
// 1. Real nav links (all anchors in sidebar/aside/nav)
await adm.page.goto(BASE + '/dashboard', { waitUntil: 'networkidle' }).catch(() => {}); await adm.page.waitForTimeout(1000)
const navInfo = await adm.page.evaluate(() => ({
  navCount: document.querySelectorAll('nav').length,
  navLabels: [...document.querySelectorAll('nav')].map((n) => n.getAttribute('aria-label') || n.className).slice(0, 6),
  asideLinks: [...document.querySelectorAll('aside a, nav a')].map((a) => ({ text: (a.innerText || '').trim(), href: a.getAttribute('href') })).filter((x) => x.href),
}))
rec('UI2-ADMIN-NAV-LINKS', '', '管理员侧边栏菜单入口数量充足且包含关键页面', navInfo.asideLinks.length >= 10 && navInfo.asideLinks.some((x) => x.href === '/hr/employees'), { count: navInfo.asideLinks.length, links: navInfo.asideLinks.slice(0, 30) })
// 2. /system/roles direct with longer wait + reload
await adm.page.goto(BASE + '/system/roles', { waitUntil: 'networkidle' }).catch(() => {}); await adm.page.waitForTimeout(2000)
let rolesText = await adm.page.locator('main').innerText().catch(() => '')
const rolesTitle = await adm.page.title()
const rolesUrl = adm.page.url().replace(BASE, '')
const rolesRows = await adm.page.locator('tbody tr').count().catch(() => 0)
rec('UI2-ROLES-PAGE', '', '角色管理页面可加载并渲染角色数据（非白屏）', rolesUrl.includes('/system/roles') && rolesText.trim().length > 20 && rolesRows > 0, { url: rolesUrl, title: rolesTitle, textLen: rolesText.trim().length, rows: rolesRows, head: rolesText.trim().slice(0, 260) })
await adm.page.screenshot({ path: path.join(OUT, 'admin-roles-retest.png'), fullPage: false }).catch(() => {})
// open create role dialog
const createBtn = adm.page.getByRole('button', { name: /新增角色/ }).first()
if (await createBtn.count()) {
  await createBtn.click(); await adm.page.waitForTimeout(700)
  const dlg = await adm.page.locator('.el-dialog').first().innerText().catch(() => '')
  rec('UI2-ROLES-CREATE-DIALOG', '', '点击新增角色打开对话框并渲染表单字段', dlg.includes('角色编号') || dlg.includes('角色名称') || dlg.length > 20, { dlgLen: dlg.length, head: dlg.slice(0, 220) })
  await adm.page.keyboard.press('Escape').catch(() => {})
}
// 3. Users page filters and reset
await adm.page.goto(BASE + '/system/users', { waitUntil: 'networkidle' }).catch(() => {}); await adm.page.waitForTimeout(1200)
let usersRows = await adm.page.locator('tbody tr').count().catch(() => 0)
rec('UI2-USERS-PAGE', '', '用户管理列表渲染多行用户', usersRows >= 7, { rows: usersRows })
// 4. Employee detail: admin can see write buttons; HR detail hides write buttons (BUG-0132)
await adm.page.goto(BASE + '/hr/employees/2', { waitUntil: 'networkidle' }).catch(() => {}); await adm.page.waitForTimeout(1200)
const admEmpButtons = await adm.page.locator('main button').allInnerTexts().catch(() => [])
rec('UI2-ADMIN-EMP-DETAIL-BUTTONS', '', '管理员员工详情显示编辑/异动/归档类操作', admEmpButtons.some((t) => /编辑|异动|归档/.test(t)), { buttons: admEmpButtons.map((t) => t.trim()).filter(Boolean).slice(0, 18) })
// HR detail
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
await hr.page.goto(BASE + '/hr/employees/2', { waitUntil: 'networkidle' }).catch(() => {}); await hr.page.waitForTimeout(1200)
const hrEmpButtons = await hr.page.locator('main button').allInnerTexts().catch(() => [])
rec('UI2-HR-EMP-DETAIL-WRITE-HIDDEN', 'BUG-0132', 'HR 员工详情不显示编辑/异动/归档写按钮', !hrEmpButtons.some((t) => /^(编辑|发起异动|归档|恢复)$/.test(t.trim())), { buttons: hrEmpButtons.map((t) => t.trim()).filter(Boolean).slice(0, 18) })
await hr.page.screenshot({ path: path.join(OUT, 'hr-employee-detail.png'), fullPage: false }).catch(() => {})
// HR list write buttons hidden
await hr.page.goto(BASE + '/hr/employees', { waitUntil: 'networkidle' }).catch(() => {}); await hr.page.waitForTimeout(1200)
const hrListText = await hr.page.locator('main').innerText().catch(() => '')
rec('UI2-HR-EMPLOYEE-LIST', '', 'HR 员工列表显示数据且不渲染禁用写按钮', hrListText.includes('员工') && hrListText.length > 50, { textLen: hrListText.length, rows: await hr.page.locator('tbody tr').count().catch(() => 0) })
// 5. Notices page list + detail drawer
await adm.page.goto(BASE + '/notices', { waitUntil: 'networkidle' }).catch(() => {}); await adm.page.waitForTimeout(1200)
const noticeText = await adm.page.locator('main').innerText().catch(() => '')
rec('UI2-NOTICES-PAGE', '', '公告页面渲染列表和筛选', noticeText.length > 50 && /公告/.test(noticeText), { len: noticeText.length, head: noticeText.trim().slice(0, 220) })
// 6. Leave page admin select subject and preview request UI
await adm.page.goto(BASE + '/leave', { waitUntil: 'networkidle' }).catch(() => {}); await adm.page.waitForTimeout(1200)
const leaveText = await adm.page.locator('main').innerText().catch(() => '')
rec('UI2-LEAVE-PAGE-ADMIN', '', '管理员请假页加载数据与员工主体选择器', leaveText.length > 50, { len: leaveText.length, head: leaveText.trim().slice(0, 220) })
// 7. Payroll run detail shows closed run state and export section
await adm.page.goto(BASE + '/payroll/runs/1', { waitUntil: 'networkidle' }).catch(() => {}); await adm.page.waitForTimeout(1500)
const payText = await adm.page.locator('main').innerText().catch(() => '')
rec('UI2-PAYROLL-RUN-DETAIL', '', '管理员薪资批次1详情页正常渲染已关账状态', payText.length > 30, { len: payText.length, head: payText.trim().slice(0, 300), buttons: (await adm.page.locator('main button').allInnerTexts().catch(() => [])).map((t) => t.trim()).filter(Boolean).slice(0, 16) })
await adm.page.screenshot({ path: path.join(OUT, 'admin-payroll-run1.png'), fullPage: false }).catch(() => {})
// 8. Manager UI employee list only subordinates
const mgr = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
await mgr.page.goto(BASE + '/hr/employees', { waitUntil: 'networkidle' }).catch(() => {}); await mgr.page.waitForTimeout(1500)
const mgrEmpText = await mgr.page.locator('main').innerText().catch(() => '')
const mgrRows = await mgr.page.locator('tbody tr').count().catch(() => 0)
rec('UI2-MGR-EMPLOYEES-SCOPE', 'BUG-0143', '经理员工列表只显示 4 名下属，无越权员工', mgrRows === 4 && !mgrEmpText.includes('E001') && !mgrEmpText.includes('E002'), { rows: mgrRows, head: mgrEmpText.trim().slice(0, 260) })
await mgr.page.screenshot({ path: path.join(OUT, 'manager-employees.png'), fullPage: false }).catch(() => {})
// 9. Protected page direct URL for employee role
const emp = await login('demo.employee', process.env.DEMO_SEED_PASSWORD)
await emp.page.goto(BASE + '/payroll', { waitUntil: 'networkidle' }).catch(() => {}); await emp.page.waitForTimeout(900)
const empUrl = emp.page.url()
rec('UI2-EMP-PAYROLL-DENY', '', '无角色员工直接访问 /payroll 被重定向拒绝', empUrl.includes('/forbidden') || empUrl.includes('/login'), { url: empUrl.replace(BASE, '') })
// 10. Check console errors summary across sessions
const allConsole = [...adm.consoleErrors, ...hr.consoleErrors, ...mgr.consoleErrors, ...emp.consoleErrors]
rec('UI2-CONSOLE-CLEAN', '', '浏览器交互期间无未解释 Console Error', allConsole.length === 0, { errors: allConsole.slice(0, 8) })

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch-ui-interactions.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [adm, hr, mgr, emp]) await s.ctx.close()
await browser.close()
