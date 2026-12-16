import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const TD = '2026-12-16'
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 620)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 200) } }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ADMIN_PW = process.env.ADMIN_PASSWORD
async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  let attempt = 1
  while (r.status() === 429 && attempt < 5) { await new Promise((res) => setTimeout(res, 62000)); r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username, password } }); j = await r.json().catch(() => ({})); attempt++ }
  const csrf = j.data?.csrf_token
  return { ctx, username, loginStatus: r.status(), csrf, get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body, text: rr.status() === 200 ? undefined : undefined } }, raw: async (method, url, data, key) => { const h = { Accept: 'application/json', 'X-CSRF-Token': csrf }; if (data !== undefined) h['Content-Type'] = 'application/json'; if (key) h['Idempotency-Key'] = key; const rr = await ctx.request.fetch(BASE + url, { method, headers: h, data: data !== undefined ? JSON.stringify(data) : undefined }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body } }, csv: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'text/csv, */*' } }); return { status: rr.status(), text: await rr.text().catch(() => ''), ct: rr.headers()['content-type'] ?? '' } } }
}
const admin = await login('demo.admin', ADMIN_PW)

// 1. Re-enable HR_SPECIALIST ORG_UNIT user 15 (batch10) and test People/Org scope
const en15 = await admin.raw('POST', '/v1/users/15/enable', { reason: 'AI审计复测启用HR_SPECIALIST账号' }, `b19-en15-${stamp}`)
const hspec = await login('ai_role_hr_specialist_20261216065652', '' + (process.env.AI_ROLE_TEST_PASSWORD ?? 'REDACTED_AT_REST') + '')
rec('PEOPLE2-HRSPEC-ENABLE-LOGIN', '', '启用并登录 HR_SPECIALIST（ORG_UNIT(1)）', en15.status === 200 && hspec.loginStatus === 200, { enable: en15.status, login: hspec.loginStatus })
const empList = await hspec.get(`/v1/employees?as_of=${TD}&page=1&page_size=20`)
const empDetail = await hspec.get(`/v1/employees/1002?as_of=${TD}`)
rec('PEOPLE2-HRSPEC-EMPLOYEES', 'BUG-0158?', 'HR_SPECIALIST 持 people.employee.read ORG_UNIT(1)，读员工目录应 200（实际强制 COMPANY 则 403）', empList.status === 200, { status: empList.status, code: empList.body?.code, total: empList.body?.data?.total, reason: empList.body?.data?.reason })
rec('PEOPLE2-HRSPEC-EMP-DETAIL', '', 'HR_SPECIALIST 读员工详情 200', empDetail.status === 200, { status: empDetail.status, code: empDetail.body?.code, reason: empDetail.body?.data?.reason })
const depts = await hspec.get(`/v1/departments?as_of=${TD}`)
const deptCount = (depts.body?.data?.items ?? depts.body?.data ?? []).length
rec('PEOPLE2-HRSPEC-DEPTS-SCOPE', 'BUG-0159?', 'HR_SPECIALIST ORG_UNIT(1) 读取部门列表：若返回全公司部门（含非授权范围）则无行级范围，仅 ORG_UNIT(1) 恰好是根组织需注明', depts.status === 200, { status: depts.status, count: deptCount, sample: JSON.stringify(depts.body?.data?.items ?? depts.body?.data ?? []).slice(0, 240) })
const tree = await hspec.get(`/v1/org-units/tree?as_of=${TD}`)
rec('PEOPLE2-HRSPEC-TREE', 'BUG-0159?', 'HR_SPECIALIST 读组织树：整树返回是否符合 ORG_UNIT(1) 根范围（若含全部公司则需评估；后续用非根组织角色验证）', tree.status === 200, { status: tree.status, len: JSON.stringify(tree.body?.data ?? {}).length, sample: JSON.stringify(tree.body?.data ?? {}).slice(0, 200) })
const life = await hspec.get(`/v1/lifecycle/cases?kind=all&page=1&page_size=20`)
rec('PEOPLE2-HRSPEC-LIFECYCLE', 'BUG-0160?', 'HR_SPECIALIST 持 lifecycle.case.read ORG_UNIT，读 lifecycle/cases 应 200（控制器强制 COMPANY 则 403）', life.status === 200, { status: life.status, code: life.body?.code, reason: life.body?.data?.reason, total: life.body?.data?.total })
// contract export with >20 contracts
const cexp = await admin.csv(`/v1/employments/contracts/export?as_of=${TD}`)
const lines = cexp.text.split(/\r?\n/).filter((l) => l.trim().length > 0)
const dbContracts = sql('SELECT COUNT(*) FROM employment_contracts WHERE deleted_at IS NULL;')
rec('PEOPLE2-CONTRACT-EXPORT-TRUNCATION', 'BUG-0161?', '合同导出导出全量而非当前页（默认最多20行）；实际 CSV 数据行数 <=20 且少于 DB 合同数则截断', cexp.status === 200 && (lines.length - 1) >= Number(dbContracts), { status: cexp.status, csvDataRows: lines.length - 1, dbContracts, ct: cexp.ct })
// contract export by ORG_UNIT HR_SPECIALIST (route COMPANY)
const cexpHr = await hspec.csv(`/v1/employments/contracts/export?as_of=${TD}`)
rec('PEOPLE2-CONTRACT-EXPORT-HRSPEC-403', '', 'HR_SPECIALIST（ORG_UNIT people.contract.export）合同导出被 COMPANY 路由 403', cexpHr.status === 200, { status: cexpHr.status, ct: cexpHr.ct, preview: cexpHr.text.slice(0, 200) })

// 2. Profile education retire with future effective_from
const eduCreate = await admin.raw('POST', '/v1/employees/2/education', { institution: `AI未来退役大学_${stamp}`, degree: 'BACHELOR', major: '计算机', start_date: '2020-09-01', end_date: '2024-06-30', effective_from: TD }, `b19-edu-c-${stamp}`)
const eduId = eduCreate.body?.data?.id
rec('PEOPLE2-EDU-CREATE', '', '为员工2创建教育经历 201', eduCreate.status === 201 && eduId > 0, { status: eduCreate.status, id: eduId, fields: eduCreate.body?.data?.fields, reason: eduCreate.body?.data?.reason })
if (eduId) {
  const retire = await admin.raw('DELETE', `/v1/employees/2/education/${eduId}`, { reason: 'AI测试未来生效退役', effective_from: '2027-01-01' }, `b19-edu-r-${stamp}`)
  const row = sql(`SELECT CONCAT(id,'|',IFNULL(DATE(superseded_at),'NULL')) FROM employee_educations WHERE id=${Number(eduId)};`)
  rec('PEOPLE2-EDU-FUTURE-RETIRE', 'BUG-0162?', '教育经历以 effective_from=2027-01-01 退役：应立即 superseded_at=now（忽略未来生效）还是按 2027-01-01 生效', retire.status === 200 && row.endsWith('NULL'), { status: retire.status, row, fields: retire.body?.data?.fields, reason: retire.body?.data?.reason })
}
// 3. Benefits with ORG_UNIT read (no role has ORG_UNIT benefit.read by template; custom role requires benefit page owner)
const rbRole = `AI_BEN_ORG_${stamp}`.toUpperCase()
const rbC = await admin.raw('POST', '/v1/roles', { code: rbRole, name: 'AI福利组织范围角色', purpose: '验证 Benefit ORG_UNIT 查询是否 SQL 500', kind: 'TEMPORARY', expires_at: '2027-01-14' }, `b19-rb-c-${stamp}`)
const rbSnap = await admin.get(`/v1/roles/${rbRole}/authorization`)
const rbAuth = await admin.raw('PUT', `/v1/roles/${rbRole}/authorization`, { expected_version: rbSnap.body?.data?.version ?? 1, catalog_version: rbSnap.body?.data?.catalog_version ?? 1, pages: ['benefits'], capabilities: [{ capability: 'benefit.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: '1', anchor_id: 1, field_profile: 'P1_INTERNAL' }], ui_permissions: [], reason: 'AI验证福利ORG_UNIT范围' }, `b19-rb-a-${stamp}`)
rec('PEOPLE2-BEN-ORG-ROLE-AUTH', '', '创建 ORG_UNIT benefit.read 角色并授权结果', rbC.status === 201 && rbAuth.status === 200, { role: rbC.status, auth: rbAuth.status, fields: rbAuth.body?.data?.fields, reason: rbAuth.body?.data?.reason })
if (rbAuth.status === 200) {
  const buname = `ai_benorg_${stamp}`.toLowerCase(); const bupw = '' + (process.env.AI_BEN_TEST_PASSWORD ?? 'REDACTED_AT_REST') + ''
  const bu = await admin.raw('POST', '/v1/users', { username: buname, email: `${buname}@example.test`, display_name: 'AI福利组织范围用户', password: bupw, reason: 'AI验证福利ORG_UNIT' }, `b19-bu-${stamp}`)
  const buid = bu.body?.data?.id
  const bus = await admin.get(`/v1/users/${buid}/role-bindings`)
  const bbind = await admin.raw('PUT', `/v1/users/${buid}/role-bindings`, { expected_version: bus.body?.data?.expected_version ?? 1, catalog_version: bus.body?.data?.catalog_version ?? 1, bindings: [{ role_code: rbRole, valid_from: TD, valid_to: '2027-01-14' }], reason: 'AI验证福利ORG_UNIT绑定' }, `b19-bb-${stamp}`)
  const ben = await login(buname, bupw)
  const benEnr = await ben.get('/v1/benefits/enrollments')
  const benTx = await ben.get('/v1/benefits/transactions')
  rec('PEOPLE2-BEN-ORG-ENROLLMENTS', 'BUG-0163?', 'ORG_UNIT benefit.read 用户读参保列表：应 200 范围受限；若 500 则 SQL 列不存在', benEnr.status === 200, { bind: bbind.status, login: ben.loginStatus, status: benEnr.status, code: benEnr.body?.code, reason: benEnr.body?.data?.reason, body: JSON.stringify(benEnr.body ?? {}).slice(0, 240) })
  rec('PEOPLE2-BEN-ORG-TRANSACTIONS', 'BUG-0163?', 'ORG_UNIT benefit.read 用户读福利交易：应 200 范围受限；若 500 则 SQL 列不存在', benTx.status === 200, { status: benTx.status, code: benTx.body?.code, reason: benTx.body?.data?.reason, body: JSON.stringify(benTx.body ?? {}).slice(0, 240) })
  await admin.raw('POST', `/v1/users/${buid}/disable`, { reason: 'AI验证福利ORG_UNIT停用' }, `b19-bu-d-${stamp}`)
  await ben.ctx.close()
}
// 4. Payroll reopen with nonexistent approver ids
const reopened = await admin.raw('POST', '/v1/payroll/runs/3/reopen', { approver_user_ids: [99999, 88888], reason: 'AI测试薪资重开伪造不存在审批人ID' }, `b19-reopen-${stamp}`)
rec('PEOPLE2-PAYROLL-REOPEN-FAKE-APPROVERS', 'BUG-0164?', '薪资重开传入不存在的 approver_user_ids=[99999,88888]：必须 422/404，若通过校验进入业务状态则缺身份校验', [422, 404].includes(reopened.status) || reopened.status === 409, { status: reopened.status, reason: reopened.body?.data?.reason, fields: reopened.body?.data?.fields, code: reopened.body?.code })
await admin.raw('POST', '/v1/users/15/disable', { reason: 'AI审计复测停用HR_SPECIALIST' }, `b19-dis15-${stamp}`)
await hspec.ctx.close()

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch19-people-org-scope-export-benefit-reopen.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
await admin.ctx.close(); await browser.close()

