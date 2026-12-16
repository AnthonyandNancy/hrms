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

// ===== 1. Time ORG_UNIT(3) scope amplification =====
const roleCode = `AI_TIME_O3C_${stamp}`.toUpperCase()
const rc = await admin.raw('POST', '/v1/roles', { code: roleCode, name: 'AI组织3时间范围验证角色C', purpose: '验证 ORG_UNIT(3) 时间能力在 TimeActorBridge 是否被放大为 COMPANY', kind: 'TEMPORARY', expires_at: '2027-01-14' }, `b16-rc-${stamp}`)
const snap = await admin.get(`/v1/roles/${roleCode}/authorization`)
const auth = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: snap.body?.data?.version ?? 1, catalog_version: snap.body?.data?.catalog_version ?? 1,
  pages: ['attendance', 'leave'],
  capabilities: [
    { capability: 'time.attendance.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: '3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
    { capability: 'time.leave.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: '3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
  ],
  ui_permissions: [], reason: 'AI验证ORG_UNIT时间范围放大',
}, `b16-ra-${stamp}`)
rec('TIME3-ROLE-AUTH-ORG3', '', '仅含页面归属能力的 ORG_UNIT(3) 时间只读角色授权 200', rc.status === 201 && auth.status === 200, { role: rc.status, auth: auth.status, fields: auth.body?.data?.fields, reason: auth.body?.data?.reason })
if (auth.status === 200) {
  const uname = `ai_o3c_${stamp}`.toLowerCase(); const upw = '' + (process.env.AI_TIME_TEST_PASSWORD ?? 'REDACTED_AT_REST') + ''
  const u = await admin.raw('POST', '/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI组织3时间验证C', password: upw, reason: 'AI验证时间ORG_UNIT范围C' }, `b16-uc-${stamp}`)
  const uid = u.body?.data?.id
  const us = await admin.get(`/v1/users/${uid}/role-bindings`)
  const bind = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: us.body?.data?.expected_version ?? 1, catalog_version: us.body?.data?.catalog_version ?? 1, bindings: [{ role_code: roleCode, valid_from: TD, valid_to: '2027-01-14' }], reason: 'AI验证时间ORG_UNIT范围C绑定' }, `b16-bind-${stamp}`)
  const user = await login(uname, upw)
  const authBindings = sql(`SELECT GROUP_CONCAT(CONCAT(capability_code,':',anchor_type,':',anchor_id) SEPARATOR ' | ') FROM authority_bindings WHERE principal_id=${uid} AND capability_code LIKE 'time.%';`)
  rec('TIME3-AUTHORITY-MATERIALIZED', '', '绑定后 authority_bindings 物化 ORG_UNIT(3) 时间能力', bind.status === 200 && authBindings.includes('ORG_UNIT:3'), { uid, bind: bind.status, authBindings, fields: bind.body?.data?.fields })
  const attAll = await user.get('/v1/time/attendance/records?from=2026-10-01&to=2026-10-31&page=1&page_size=100')
  const empIds = [...new Set((attAll.body?.data?.items ?? []).map((x) => x.employment_id ?? x.employmentId))]
  const att1008 = await user.get('/v1/time/attendance/records?from=2026-10-01&to=2026-10-31&employment_id=1008&page=1&page_size=20')
  const leave1008 = await user.get('/v1/time/leave/balances/1008?as_of=2026-12-16')
  const leaveAll = await user.get('/v1/time/leave/requests?scope=all&page=1&page_size=20')
  const onBehalf = await user.raw('POST', '/v1/time/leave/requests/on-behalf', { employment_id: 1008, leaveTypeCode: 'ANNUAL', startDate: '2026-12-24', endDate: '2026-12-24', halfDay: false, reason: 'AI验证时间范围放大越权写' }, `b16-ob-${stamp}`)
  rec('TIME3-ORG3-ATTALL', 'BUG-0156', 'ORG_UNIT(3) 用户读取考勤记录：返回全公司记录（应仅组织3/107）', attAll.status === 200, { status: attAll.status, total: attAll.body?.data?.total, employmentIds: empIds.slice(0, 20) })
  rec('TIME3-ORG3-ATT1008-OUTSIDE', 'BUG-0156', 'ORG_UNIT(3) 用户按 employment_id=1008（SALES组织4）读取考勤：放大为 COMPANY 后应 200（越权），预期 404', att1008.status === 200, { status: att1008.status, total: att1008.body?.data?.total, items: (att1008.body?.data?.items ?? []).length, reason: att1008.body?.data?.reason })
  rec('TIME3-ORG3-LEAVE1008-OUTSIDE', 'BUG-0156', 'ORG_UNIT(3) 用户读 SALES 员工 1008 假期余额：预期 404，若 200 越权', leave1008.status === 200, { status: leave1008.status, body: JSON.stringify(leave1008.body?.data ?? leave1008.body ?? {}).slice(0, 200) })
  rec('TIME3-ORG3-LEAVE-ALL', 'BUG-0156', 'ORG_UNIT(3) 用户读 scope=all 请假台账：应仅本范围，若返回全公司则越权', leaveAll.status === 200, { status: leaveAll.status, total: leaveAll.body?.data?.total, employeeIds: [...new Set((leaveAll.body?.data?.items ?? []).map((x) => x.subject_employment_id ?? x.employment_id ?? x.employmentId))].slice(0, 20) })
  rec('TIME3-ORG3-ONBEHALF-1008', 'BUG-0156', 'ORG_UNIT(3) 用户为 SALES 员工 1008 代登记请假：预期 403/422/404，若 201/409 说明 scope 已放大', ![201, 409].includes(onBehalf.status), { status: onBehalf.status, code: onBehalf.body?.code, reason: onBehalf.body?.data?.reason, fields: onBehalf.body?.data?.fields })
  await admin.raw('POST', `/v1/users/${uid}/disable`, { reason: 'AI验证时间范围放大C停用' }, `b16-dis-${stamp}`)
  await user.ctx.close()
}

// ===== 2. BUG-0149 amend future-date on ACTIVE contract (employment 1) =====
const con = await admin.raw('POST', '/v1/employments/1/contracts', { contract_no: `AI-B149C-${stamp}`, contract_type: 'FIXED_TERM', start_date: TD, end_date: '2027-12-15', status: 'ACTIVE', agreed_salary_cents: 900000, agreed_currency: 'CNY', work_location: '上海', terms_summary: 'AI测试BUG0149变更合同' }, `b16-con-${stamp}`)
const conId = con.body?.data?.id
rec('BUG0149C-CONTRACT-CREATE-ACTIVE', '', '为在职员工1创建 ACTIVE 合同 201', con.status === 201 && conId > 0 && sql(`SELECT status FROM employment_contracts WHERE id=${conId};`) === 'ACTIVE', { status: con.status, conId, fields: con.body?.data?.fields, reason: con.body?.data?.reason, db: sql(`SELECT CONCAT(status,'|',start_date,'|',end_date) FROM employment_contracts WHERE id=${conId};`) })
if (conId) {
  const before = sql(`SELECT CONCAT(status,'|',IFNULL(work_location,''),'|',IFNULL(DATE(end_date),'')) FROM employment_contracts WHERE id=${conId};`)
  const amend = await admin.raw('POST', `/v1/employment-contracts/${conId}/amendments`, { effective_date: '2027-06-30', reason: 'AI测试BUG0149管理员未来日期变更', changes: { work_location: '北京' } }, `b16-amend-${stamp}`)
  const afterAdmin = sql(`SELECT CONCAT(status,'|',IFNULL(work_location,''),'|',IFNULL(DATE(end_date),'')) FROM employment_contracts WHERE id=${conId};`)
  rec('BUG0149C-AMEND-FUTURE-ADMIN-404', 'BUG-0149', '管理员以 2027-06-30（晚于绑定至 2027-01-15）变更 ACTIVE 合同：预期 201，实际 404 且数据回滚', amend.status === 201 && afterAdmin !== before, { status: amend.status, code: amend.body?.code, reason: amend.body?.data?.reason, fields: amend.body?.data?.fields, before, after: afterAdmin })
  const hr = await login('demo.hr', DEMO_PW)
  const amendHr = await hr.raw('POST', `/v1/employment-contracts/${conId}/amendments`, { effective_date: '2027-06-30', reason: 'AI测试BUG0149HR未来日期变更对照', changes: { work_location: '北京' } }, `b16-amendhr-${stamp}`)
  rec('BUG0149C-AMEND-FUTURE-HR-CONTROL', '', 'HR 同一 2027-06-30 变更请求 201（对照，证明绑定窗口根因）', amendHr.status === 201, { status: amendHr.status, code: amendHr.body?.code, reason: amendHr.body?.data?.reason, fields: amendHr.body?.data?.fields, db: sql(`SELECT CONCAT(status,'|',IFNULL(work_location,''),'|',IFNULL(DATE(end_date),'')) FROM employment_contracts WHERE id=${conId};`) })
  await hr.ctx.close()
}

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch16-time-orgunit-scope-amplification-bug0149-amend.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
await admin.ctx.close(); await browser.close()

