import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live/ui'
fs.mkdirSync(OUT, { recursive: true })
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 500)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 200) } }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
const consoleErrors = []; const badResp = []
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) consoleErrors.push(m.text().slice(0, 220)) })
page.on('response', (r) => { if (r.url().includes('/v1/') && r.status() >= 400 && r.status() !== 401) badResp.push({ s: r.status(), m: r.request().method(), u: r.url().replace(BASE, ''), req: r.request().postData()?.slice(0, 200) }) })
await page.goto(BASE + '/login', { waitUntil: 'networkidle' }).catch(() => {})
await page.getByRole('textbox', { name: '账号' }).fill('demo.admin')
await page.getByRole('textbox', { name: '密码' }).fill(process.env.ADMIN_PASSWORD)
await page.getByRole('button', { name: '登录', exact: true }).click()
await page.waitForTimeout(1600)
const csrf = await page.evaluate(async () => { const r = await fetch('/v1/auth/csrf', { headers: { Accept: 'application/json' }, credentials: 'include' }); return (await r.json()).data?.csrf_token })
const api = async (method, url, data, key) => { return page.evaluate(async ({ method, url, data, key, csrf }) => { const h = { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }; if (key) h['Idempotency-Key'] = key; const r = await fetch(url, { method, headers: h, credentials: 'include', body: data === undefined ? undefined : JSON.stringify(data) }); const t = await r.text(); let b = null; try { b = JSON.parse(t) } catch { b = { raw: t } } return { status: r.status, body: b } }, { method, url, data, key, csrf }) }

// 1. Attendance correction with correct fields (date, correctionType, firstIn, lastOut, reason)
const corr = await api('POST', '/v1/time/attendance/corrections', { date: '2026-10-05', correctionType: 'WRONG_TIME', firstIn: '08:55', lastOut: '18:05', reason: 'AI测试考勤时间更正申请', employment_id: 1 }, `b11-corr-${stamp}`)
const corrCase = corr.body?.data?.case_id ?? corr.body?.data?.caseId ?? corr.body?.data?.id
rec('UI3-ATT-CORRECTION-CREATE', '', '考勤更正申请按日期/时间字段提交 201 生成 Case', corr.status === 201, { status: corr.status, caseId: corrCase, fields: corr.body?.data?.fields, reason: corr.body?.data?.reason, body: JSON.stringify(corr.body?.data).slice(0, 280) })

// 2. Attendance closing reopen + legacy role-pages endpoint
const legacyRolePages = await api('PUT', '/v1/roles/AUDITOR/pages', { pages: ['dashboard'] }, `b11-legacy-${stamp}`)
rec('UI3-ROLE-PAGES-LEGACY-410', '', '旧角色页面拆分写入端点返回 410 LEGACY_WRITE_RETIRED', legacyRolePages.status === 410, { status: legacyRolePages.status, code: legacyRolePages.body?.code, reason: legacyRolePages.body?.data?.reason })

// 3. UI role create dialog: fill stable code/name/purpose and submit -> table refresh
await page.goto(BASE + '/system/roles', { waitUntil: 'networkidle' }).catch(() => {}); await page.waitForTimeout(1500)
await page.getByRole('button', { name: /新增角色/ }).first().click(); await page.waitForTimeout(600)
const roleCode = `AI_UI_ROLE_${stamp}`.toUpperCase()
// fill by label or placeholder
const inputs = page.locator('.el-dialog input[type="text"], .el-dialog input:not([type])')
const cnt = await inputs.count()
// try labels
const codeInput = page.locator('.el-dialog').getByLabel(/编号|角色编号|稳定编号/).first()
const nameInput = page.locator('.el-dialog').getByLabel(/角色名称/).first()
const purposeInput = page.locator('.el-dialog').getByLabel(/用途/).first()
let fillOk = false
try {
  if (await codeInput.count()) { await codeInput.fill(roleCode); fillOk = true } else if (cnt >= 1) { await inputs.nth(0).fill(roleCode); fillOk = true }
  if (await nameInput.count()) await nameInput.fill(`AI界面角色_${stamp}`)
  if (await purposeInput.count()) await purposeInput.fill('AI全量测试通过界面创建角色用途说明')
} catch {}
rec('UI3-ROLE-DIALOG-FILL', '', '角色新增对话框可填写编号/名称/用途', fillOk, { dialogInputs: cnt })
// click submit button in dialog
const submitBtn = page.locator('.el-dialog').getByRole('button', { name: /创建角色|保存|确定/ }).last()
let createStatus = null
try {
  const respP = page.waitForResponse((r) => r.url().includes('/v1/roles') && r.request().method() === 'POST', { timeout: 8000 }).catch(() => null)
  await submitBtn.click()
  const resp = await respP
  createStatus = resp ? resp.status() : null
} catch { createStatus = 'error' }
await page.waitForTimeout(1500)
const roleDb = sql(`SELECT COUNT(*) FROM roles WHERE code='${roleCode}';`)
rec('UI3-ROLE-UI-CREATE-SUBMIT', '', '通过角色管理界面提交创建角色并落库', createStatus === 201 && roleDb === '1', { createStatus, code: roleCode, dbCount: roleDb, dialogStillOpen: await page.locator('.el-dialog:visible').count() })
await page.keyboard.press('Escape').catch(() => {})

// 4. Users page: fill keyword, click 查询, verify network q param + row filtering, then 重置
await page.goto(BASE + '/system/users', { waitUntil: 'networkidle' }).catch(() => {}); await page.waitForTimeout(1400)
const userSearchInput = page.locator('main input[type="text"], main input:not([type])').first()
await userSearchInput.fill('demo.hr')
const reqP = page.waitForRequest((r) => r.url().includes('/v1/users') && r.method() === 'GET', { timeout: 8000 }).catch(() => null)
await page.getByRole('button', { name: /查询|搜索/ }).first().click()
const req = await reqP
await page.waitForTimeout(1200)
const rowsAfter = await page.locator('main tbody tr').count().catch(() => 0)
const usersTextAfter = await page.locator('body').innerText().catch(() => '')
rec('UI3-USERS-QUERY', '', '用户管理输入 demo.hr 点击查询后请求携带 q 参数且列表仅命中 hr', !!req && req.url().includes('q=demo.hr') && rowsAfter >= 1 && usersTextAfter.includes('demo.hr') && !usersTextAfter.includes('demo.payroll'), { requestUrl: req?.url().replace(BASE, ''), rowsAfter, hasHr: usersTextAfter.includes('demo.hr') })
// click 重置 and verify input cleared + new request without q
const resetReqP = page.waitForRequest((r) => r.url().includes('/v1/users') && r.method() === 'GET', { timeout: 8000 }).catch(() => null)
await page.getByRole('button', { name: /^重置$/ }).first().click()
const resetReq = await resetReqP
await page.waitForTimeout(1200)
const inputVal = await userSearchInput.inputValue().catch(() => 'x')
rec('UI3-USERS-RESET', 'BUG-0030', '用户管理点击重置后清空输入并重新请求无 q 参数', inputVal === '' && !!resetReq && !new URL(resetReq.url()).searchParams.has('q'), { inputVal, resetUrl: resetReq?.url().replace(BASE, ''), rows: await page.locator('main tbody tr').count().catch(() => 0) })

// 5. Notice create from UI
await page.goto(BASE + '/notices', { waitUntil: 'networkidle' }).catch(() => {}); await page.waitForTimeout(1300)
const newBtn = page.getByRole('button', { name: /新建公告|新建公告草稿/ }).first()
let nDialog = false
if (await newBtn.count()) {
  await newBtn.click(); await page.waitForTimeout(700)
  nDialog = (await page.locator('.el-dialog:visible, .el-drawer:visible').count()) > 0
}
rec('UI3-NOTICE-CREATE-OPEN', '', '公告页点击新建公告打开表单对话框/抽屉', nDialog, { dialogVisible: nDialog })
await page.keyboard.press('Escape').catch(() => {})

// 6. Leave page open request dialog
await page.goto(BASE + '/leave', { waitUntil: 'networkidle' }).catch(() => {}); await page.waitForTimeout(1400)
const leaveBtn = page.getByRole('button', { name: /为员工登记请假|请假申请/ }).first()
let lDialog = false
if (await leaveBtn.count()) { const enabled = await leaveBtn.isEnabled().catch(() => false); if (enabled) { await leaveBtn.click(); await page.waitForTimeout(700); lDialog = (await page.locator('.el-dialog:visible, .el-drawer:visible').count()) > 0 } else { lDialog = false; rec('UI3-LEAVE-BUTTON-DISABLED-UNTIL-SUBJECT', '', '请假页未选择申请员工时登记按钮禁用（符合主体必选约束）', true, { disabled: true }) } }
rec('UI3-LEAVE-DIALOG-OPEN', '', '请假页点击登记请假打开表单', lDialog, { dialogVisible: lDialog })
await page.keyboard.press('Escape').catch(() => {})

rec('UI3-CONSOLE-CLEAN', '', '交互期间无未解释 Console Error / 5xx', consoleErrors.length === 0 && !badResp.some((b) => b.s >= 500), { consoleErrors: consoleErrors.slice(0, 6), badResp: badResp.slice(0, 8) })

rec('UI3-FLOW-COMPLETE', '', 'UI 写流程批次执行完成', true, {}); const out = { generatedAt: new Date().toISOString(), stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch-ui3-writeflows.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
await ctx.close(); await browser.close()

