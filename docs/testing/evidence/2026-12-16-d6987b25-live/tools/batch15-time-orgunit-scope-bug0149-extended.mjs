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
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 600)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 200) } }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ADMIN_PW = process.env.ADMIN_PASSWORD
const DEMO_PW = process.env.DEMO_SEED_PASSWORD
async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  let attempt = 1
  while (r.status() === 429 && attempt < 5) { await new Promise((res) => setTimeout(res, 62000)); r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username, password } }); j = await r.json().catch(() => ({})); attempt++ }
  const csrf = j.data?.csrf_token
  return { ctx, username, loginStatus: r.status(), csrf, get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body } }, raw: async (method, url, data, key) => { const h = { Accept: 'application/json', 'X-CSRF-Token': csrf }; if (data !== undefined) h['Content-Type'] = 'application/json'; if (key) h['Idempotency-Key'] = key; const rr = await ctx.request.fetch(BASE + url, { method, headers: h, data: data !== undefined ? JSON.stringify(data) : undefined }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body } } }
}
const admin = await login('demo.admin', ADMIN_PW)

// ===== 1. Clean Time ORG_UNIT(3) role with owning page(s) =====
const roleCode = `AI_TIME_O3B_${stamp}`.toUpperCase()
const roleCreate = await admin.raw('POST', '/v1/roles', { code: roleCode, name: 'AI组织3考勤范围验证角色', purpose: '验证 ORG_UNIT(3) 在时间模块是否被放大为全公司', kind: 'TEMPORARY', expires_at: '2027-01-14' }, `b15-rc-${stamp}`)
const snap = await admin.get(`/v1/roles/${roleCode}/authorization`)
const auth = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: snap.body?.data?.version ?? 1, catalog_version: snap.body?.data?.catalog_version ?? 1,
  pages: ['attendance', 'leave'],
  capabilities: [
    { capability: 'time.attendance.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: '3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
    { capability: 'time.attendance.export', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: '3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
    { capability: 'time.leave.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: '3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
  ],
  ui_permissions: [], reason: 'AI验证ORG_UNIT时间范围',
}, `b15-ra-${stamp}`)
rec('TIME2-ROLE-AUTH-ORG3', '', '创建 ORG_UNIT(3) 时间只读角色并授权（含 owning page）200', roleCreate.status === 201 && auth.status === 200, { role: roleCreate.status, auth: auth.status, fields: auth.body?.data?.fields, reason: auth.body?.data?.reason })
const uname = `ai_o3b_${stamp}`.toLowerCase(); const upw = 'AiTimeO3b!Test-2026'
const u = await admin.raw('POST', '/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI组织3时间验证用户', password: upw, reason: 'AI验证时间ORG_UNIT范围' }, `b15-uc-${stamp}`)
const uid = u.body?.data?.id
const uSnap = await admin.get(`/v1/users/${uid}/role-bindings`)
const bind = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: uSnap.body?.data?.expected_version ?? 1, catalog_version: uSnap.body?.data?.catalog_version ?? 1, bindings: [{ role_code: roleCode, valid_from: TD, valid_to: '2027-01-14' }], reason: 'AI验证时间ORG_UNIT范围绑定' }, `b15-bind-${stamp}`)
rec('TIME2-USER-BIND-ORG3', '', '合成用户绑定 ORG_UNIT(3) 角色 200', !!uid && bind.status === 200, { uid, bind: bind.status, fields: bind.body?.data?.fields })
const o3 = await login(uname, upw)
const authBindings = sql(`SELECT GROUP_CONCAT(CONCAT(capability_code,':',anchor_type,':',IFNULL(anchor_id,'-')) SEPARATOR ' | ') FROM authority_bindings WHERE principal_id=${uid} AND capability_code LIKE 'time.%';`)
rec('TIME2-AUTHORITY-BINDINGS', '', '授权物化后 authority_bindings 确含 ORG_UNIT(3) 时间能力', authBindings.includes('ORG_UNIT:3'), { authBindings })
const recAll = await o3.get('/v1/time/attendance/records?from=2026-10-01&to=2026-10-31&page=1&page_size=100')
const empIds = [...new Set((recAll.body?.data?.items ?? []).map((x) => x.employment_id ?? x.employmentId))]
rec('TIME2-ORG3-ATT-ALL', 'BUG-0156?', 'ORG_UNIT(3) 用户读取考勤记录全量（组织3为平台组，正常应仅见下属组织 3/107 的员工；若含其他组织如 1 或 1008(SALES) 则被放大）', recAll.status === 200, { status: recAll.status, total: recAll.body?.data?.total, employmentIds: empIds.slice(0, 25), hasOutOfOrgEmp: empIds.includes(1008), reason: recAll.body?.data?.reason })
const rec1008 = await o3.get('/v1/time/attendance/records?from=2026-10-01&to=2026-10-31&employment_id=1008&page=1&page_size=20')
rec('TIME2-ORG3-ATT-1008', 'BUG-0156?', 'ORG_UNIT(3) 用户读取 SALES(4) 员工 1008 考勤记录（预期 404 拒绝；若 200 则越权）', rec1008.status === 404 || rec1008.status === 403, { status: rec1008.status, total: rec1008.body?.data?.total, items: (rec1008.body?.data?.items ?? []).length, reason: rec1008.body?.data?.reason })
const exp1008 = await o3.get('/v1/time/attendance/records?from=2026-10-01&to=2026-10-31&employment_id=1008&page=1&page_size=20')
const leaveAll = await o3.get('/v1/time/leave/requests?scope=all&page=1&page_size=20')
rec('TIME2-ORG3-LEAVE-ALL', 'BUG-0156?', 'ORG_UNIT(3) 用户读请假台账 scope=all（若 200 返回其他组织则越权）', leaveAll.status === 200, { status: leaveAll.status, total: leaveAll.body?.data?.total, employeeIds: [...new Set((leaveAll.body?.data?.items ?? []).map((x) => x.subject_employment_id ?? x.employment_id ?? x.employmentId))].slice(0, 20), reason: leaveAll.body?.data?.reason })
const testOut = await o3.raw('POST', '/v1/time/leave/requests/on-behalf', { employment_id: 1008, leaveTypeCode: 'ANNUAL', startDate: '2026-12-24', endDate: '2026-12-24', halfDay: false, reason: 'AI测试ORG_UNIT越权写' }, `b15-onbehalf-${stamp}`)
rec('TIME2-ORG3-ONBEHALF-1008', 'BUG-0156?', 'ORG_UNIT(3) 用户为 SALES 员工 1008 代登记请假（预期 403/404 拒绝）', [403, 404].includes(testOut.status), { status: testOut.status, code: testOut.body?.code, reason: testOut.body?.data?.reason, fields: testOut.body?.data?.fields })
const disU = await admin.raw('POST', `/v1/users/${uid}/disable`, { reason: 'AI验证时间范围停用' }, `b15-dis-${stamp}`)
rec('TIME2-CLEANUP', '', '停用合成用户', disU.status === 200, { status: disU.status })
await o3.ctx.close()

// ===== 2. BUG-0149: DRAFT -> activate future; ACTIVE -> amend future / terminate future =====
const con = await admin.raw('POST', '/v1/employments/2/contracts', { contract_no: `AI-B149D-${stamp}`, contract_type: 'FIXED_TERM', start_date: '2027-06-30', end_date: '2028-06-29', status: 'DRAFT', agreed_salary_cents: 900000, agreed_currency: 'CNY', work_location: '上海', terms_summary: 'AI测试BUG0149草稿' }, `b15-con-${stamp}`)
const conId = con.body?.data?.id
rec('BUG0149B-CONTRACT-DRAFT', '', '创建未来起日 DRAFT 合同 201', con.status === 201 && conId > 0 && sql(`SELECT status FROM employment_contracts WHERE id=${conId};`) === 'DRAFT', { status: con.status, conId, db: sql(`SELECT CONCAT(status,'|',start_date) FROM employment_contracts WHERE id=${conId};`) })
if (conId) {
  // activate must use contract start date 2027-06-30 -> admin has ORG? test ownership via contract field policy at asOf effective_from
  const act = await admin.raw('POST', `/v1/employment-contracts/${conId}/activate`, { effective_from: '2027-06-30', reason: 'AI测试BUG0149未来起日激活' }, `b15-act-${stamp}`)
  rec('BUG0149B-ACTIVATE-FUTURE-ADMIN', 'BUG-0149', '管理员对未来起日(2027-06-30) DRAFT 合同激活：合同查询/字段策略 asOf=effective_from 超出管理员绑定窗口，预期 200 但观察是否 404', act.status === 200, { status: act.status, code: act.body?.code, reason: act.body?.data?.reason, fields: act.body?.data?.fields, db: sql(`SELECT CONCAT(status,'|',start_date) FROM employment_contracts WHERE id=${conId};`) })
  // HR control should activate
  const hr = await login('demo.hr', DEMO_PW)
  const actHr = await hr.raw('POST', `/v1/employment-contracts/${conId}/activate`, { effective_from: '2027-06-30', reason: 'AI测试BUG0149未来起日HR激活对照' }, `b15-acthr-${stamp}`)
  rec('BUG0149B-ACTIVATE-FUTURE-HR-CONTROL', '', 'HR（绑定至2027-12-16）以同一 2027-06-30 激活 200（对照）', actHr.status === 200, { status: actHr.status, code: actHr.body?.code, reason: actHr.body?.data?.reason, fields: actHr.body?.data?.fields, db: sql(`SELECT CONCAT(status,'|',start_date) FROM employment_contracts WHERE id=${conId};`) })
  await hr.ctx.close()
}
// ACTIVE contract for amend/terminate
const conA = await admin.raw('POST', '/v1/employments/2/contracts', { contract_no: `AI-B149A-${stamp}`, contract_type: 'FIXED_TERM', start_date: '2026-12-16', end_date: '2027-12-15', status: 'ACTIVE', agreed_salary_cents: 900000, agreed_currency: 'CNY', work_location: '上海', terms_summary: 'AI测试BUG0149活跃合同' }, `b15-cona-${stamp}`)
const conAId = conA.body?.data?.id
if (conAId) {
  const before = sql(`SELECT CONCAT(status,'|',IFNULL(DATE(terminated_on),''),'|',IFNULL(DATE(end_date),'')) FROM employment_contracts WHERE id=${conAId};`)
  const amend = await admin.raw('POST', `/v1/employment-contracts/${conAId}/amendments`, { effective_date: '2027-06-30', reason: 'AI测试BUG0149未来日期变更', changes: { work_location: '北京' } }, `b15-amend-${stamp}`)
  rec('BUG0149B-AMEND-FUTURE-ADMIN', 'BUG-0149', '管理员以 2027-06-30 变更 ACTIVE 合同：预期 201 但字段策略 asOf 超绑定，观察是否 404 并回滚', amend.status === 201, { status: amend.status, code: amend.body?.code, reason: amend.body?.data?.reason, before, after: sql(`SELECT CONCAT(status,'|',IFNULL(DATE(terminated_on),''),'|',IFNULL(DATE(end_date),'')) FROM employment_contracts WHERE id=${conAId};`), location: sql(`SELECT IFNULL(work_location,'') FROM employment_contracts WHERE id=${conAId};`) })
  const term = await admin.raw('POST', `/v1/employment-contracts/${conAId}/terminate`, { effective_date: '2027-06-30', reason: 'AI测试BUG0149未来日期终止' }, `b15-term-${stamp}`)
  rec('BUG0149B-TERMINATE-FUTURE-ADMIN', 'BUG-0149', '管理员以 2027-06-30 终止 ACTIVE 合同：404 且状态保持 ACTIVE', term.status === 404 && sql(`SELECT status FROM employment_contracts WHERE id=${conAId};`) === 'ACTIVE', { status: term.status, code: term.body?.code, reason: term.body?.data?.reason, dbStatus: sql(`SELECT status FROM employment_contracts WHERE id=${conAId};`) })
  const hr2 = await login('demo.hr', DEMO_PW)
  const termHr = await hr2.raw('POST', `/v1/employment-contracts/${conAId}/terminate`, { effective_date: '2027-06-30', reason: 'AI测试BUG0149未来日期HR终止对照' }, `b15-termhr-${stamp}`)
  rec('BUG0149B-TERMINATE-FUTURE-HR-CONTROL', '', 'HR 同一 2027-06-30 终止请求 200（对照）', termHr.status === 200, { status: termHr.status, code: termHr.body?.code, reason: termHr.body?.data?.reason, dbStatus: sql(`SELECT status FROM employment_contracts WHERE id=${conAId};`) })
  await hr2.ctx.close()
}
const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch15-time-orgunit-scope-bug0149-extended.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
await admin.ctx.close(); await browser.close()
