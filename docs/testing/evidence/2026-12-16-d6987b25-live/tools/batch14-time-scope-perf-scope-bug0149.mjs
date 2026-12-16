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

// ===== A. TimeActorBridge ORG_UNIT(3) -> COMPANY scope amplification (audit-time candidate 1) =====
const roleCode = `AI_TIME_ORG3_${stamp}`.toUpperCase()
const roleCreate = await admin.raw('POST', '/v1/roles', { code: roleCode, name: 'AI组织3考勤角色', purpose: '验证 ORG_UNIT(3) 被 TimeActorBridge 放大为 COMPANY 的数据越权', kind: 'TEMPORARY', expires_at: '2027-01-14' }, `b14-rc-${stamp}`)
const snap = await admin.get(`/v1/roles/${roleCode}/authorization`)
const authReplace = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: snap.body?.data?.version ?? 1,
  catalog_version: snap.body?.data?.catalog_version ?? 1,
  pages: ['attendance'],
  capabilities: [
    { capability: 'time.attendance.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: '3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
    { capability: 'time.attendance.export', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: '3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
    { capability: 'time.leave.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: '3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
  ],
  ui_permissions: [], reason: 'AI验证ORG_UNIT时间范围放大',
}, `b14-ra-${stamp}`)
rec('TIME-ROLE-CREATE-ORG3', '', '创建仅 ORG_UNIT(3) 的时间只读自定义角色并授权 200', roleCreate.status === 201 && authReplace.status === 200, { roleCreate: roleCreate.status, auth: authReplace.status, fields: authReplace.body?.data?.fields, reason: authReplace.body?.data?.reason })
const uname = `ai_timeorg3_${stamp}`.toLowerCase()
const upw = 'AiTimeOrg3!Test-2026'
const uCreate = await admin.raw('POST', '/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI组织3考勤用户', password: upw, reason: 'AI验证时间范围放大创建' }, `b14-uc-${stamp}`)
const uid = uCreate.body?.data?.id
const uSnap = await admin.get(`/v1/users/${uid}/role-bindings`)
const bind = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: uSnap.body?.data?.expected_version ?? 1, catalog_version: uSnap.body?.data?.catalog_version ?? 1, bindings: [{ role_code: roleCode, valid_from: TD, valid_to: '2027-01-14' }], reason: 'AI验证时间范围放大绑定' }, `b14-bind-${stamp}`)
rec('TIME-USER-BIND-ORG3', '', '绑定 ORG_UNIT(3) 角色到合成用户 200', !!uid && bind.status === 200, { uid, bind: bind.status, fields: bind.body?.data?.fields, reason: bind.body?.data?.reason })
const org3User = await login(uname, upw)
rec('TIME-USER-LOGIN-ORG3', '', 'ORG_UNIT(3) 合成用户登录成功 200', org3User.loginStatus === 200, { login: org3User.loginStatus })
// Employee 1008 is in ORG-SALES(4), outside ORG_UNIT(3) PLATFORM
const recAll = await org3User.get('/v1/time/attendance/records?from=2026-10-01&to=2026-10-31&page=1&page_size=100')
const rec1008 = await org3User.get('/v1/time/attendance/records?from=2026-10-01&to=2026-10-31&employment_id=1008&page=1&page_size=20')
const recExport = await org3User.get('/v1/time/attendance/records/export?from=2026-10-01&to=2026-10-31&employment_id=1008')
const leaveAll = await org3User.get('/v1/time/leave/requests?scope=all&page=1&page_size=20')
rec('TIME-ORG3-ATT-RECORDS-ALL', 'BUG-0156?', 'ORG_UNIT(3) 用户读取考勤记录全量（应仅组织3及其子组织，若含 1008/组织4 则放大为 COMPANY）', recAll.status === 200, { status: recAll.status, total: recAll.body?.data?.total, employmentIds: [...new Set((recAll.body?.data?.items ?? []).map((x) => x.employment_id ?? x.employmentId))].slice(0, 20), sample: JSON.stringify(recAll.body?.data?.items?.[0] ?? {}).slice(0, 220) })
rec('TIME-ORG3-ATT-RECORDS-1008', 'BUG-0156?', 'ORG_UNIT(3) 用户读取组织4员工1008考勤记录是否 200（越权）', rec1008.status === 200, { status: rec1008.status, total: rec1008.body?.data?.total, items: (rec1008.body?.data?.items ?? []).length, reason: rec1008.body?.data?.reason })
rec('TIME-ORG3-ATT-EXPORT-1008', 'BUG-0156?', 'ORG_UNIT(3) 用户导出组织4员工1008考勤 CSV 是否 200（越权导出）', recExport.status === 200, { status: recExport.status, code: recExport.body?.code, reason: recExport.body?.data?.reason })
rec('TIME-ORG3-LEAVE-ALL', 'BUG-0156?', 'ORG_UNIT(3) 用户以 scope=all 读取请假台账是否 200（全公司）', leaveAll.status === 200, { status: leaveAll.status, total: leaveAll.body?.data?.total, items: (leaveAll.body?.data?.items ?? []).length, reason: leaveAll.body?.data?.reason })
// clean: disable user
const disTime = await admin.raw('POST', `/v1/users/${uid}/disable`, { reason: 'AI验证时间范围放大停用' }, `b14-dis-${stamp}`)
rec('TIME-ORG3-CLEANUP', '', '停用 ORG_UNIT(3) 合成用户', disTime.status === 200, { status: disTime.status })
await org3User.ctx.close()

// ===== B. Performance goals scope leak for LINE_MANAGER (audit candidate 4) =====
const mgr = await login('demo.manager', DEMO_PW)
const cycleId = Number(sql('SELECT id FROM performance_cycles ORDER BY id LIMIT 1;')) || 1
const goalIn = await admin.raw('POST', '/v1/performance/goals', { cycle_id: cycleId, employment_id: 2, title: `AI范围内目标_${stamp}`, target_value: '100', weight: 50, due_on: TD }, `b14-gin-${stamp}`)
const goalOut = await admin.raw('POST', '/v1/performance/goals', { cycle_id: cycleId, employment_id: 8, title: `AI范围外目标_${stamp}`, target_value: '100', weight: 50, due_on: TD }, `b14-gout-${stamp}`)
rec('PERF-GOALS-CREATE', '', '管理员为范围内员工2与范围外员工8创建绩效目标 201', goalIn.status === 201 && goalOut.status === 201, { inStatus: goalIn.status, outStatus: goalOut.status, inErr: goalIn.body?.data?.fields, outErr: goalOut.body?.data?.fields })
const mgrGoals = await mgr.get(`/v1/performance/goals?as_of=${TD}`)
const mgrGoalIds = (mgrGoals.body?.data?.items ?? []).map((g) => g.employment_id ?? g.employmentId ?? g.employee_id)
rec('PERF-MGR-GOALS-LEAK', 'BUG-0157?', 'LINE_MANAGER 读取 /v1/performance/goals 仅应见下属(2,3,4,5)，若返回员工8目标则数据越权', mgrGoals.status === 200 && !mgrGoalIds.includes(8), { status: mgrGoals.status, total: mgrGoals.body?.data?.total, employmentIds: [...new Set(mgrGoalIds)], containsOutOfScope8: mgrGoalIds.includes(8) })

// ===== C. BUG-0149: contract amend/activate/terminate with future effective date =====
// create new contract on employment 2
const con = await admin.raw('POST', '/v1/employments/2/contracts', { contract_no: `AI-B149-${stamp}`, contract_type: 'FIXED_TERM', start_date: TD, end_date: '2027-12-15', probation_end_date: '2027-03-15', agreed_salary_cents: 900000, agreed_currency: 'CNY', work_location: '上海', terms_summary: 'AI测试BUG0149合同' }, `b14-con-${stamp}`)
const conId = con.body?.data?.id
rec('BUG0149-CONTRACT-CREATE', '', '创建 BUG-0149 验证合同 201', con.status === 201 && conId > 0, { status: con.status, conId, fields: con.body?.data?.fields, reason: con.body?.data?.reason })
if (conId) {
  const act = await admin.raw('POST', `/v1/employment-contracts/${conId}/activate`, { effective_from: TD, reason: 'AI测试BUG0149激活合同' }, `b14-conact-${stamp}`)
  rec('BUG0149-ACTIVATE-TODAY', '', '管理员当日激活合同 200', act.status === 200, { status: act.status, fields: act.body?.data?.fields, reason: act.body?.data?.reason })
  const before = sql(`SELECT CONCAT(status,'|',IFNULL(termination_date,''),'|',IFNULL(DATE(valid_to),'')) FROM employment_contracts WHERE id=${conId};`)
  const amendFut = await admin.raw('POST', `/v1/employment-contracts/${conId}/amendments`, { effective_from: '2027-06-30', agreed_salary_cents: 950000, reason: 'AI测试BUG0149未来日期合同变更' }, `b14-conamend-${stamp}`)
  rec('BUG0149-AMEND-FUTURE-404', 'BUG-0149', '管理员以 2027-06-30（晚于绑定有效至 2027-01-15）变更 ACTIVE 合同返回 404 且不写库', amendFut.status === 404 && sql(`SELECT CONCAT(status,'|',IFNULL(termination_date,''),'|',IFNULL(DATE(valid_to),'')) FROM employment_contracts WHERE id=${conId};`) === before, { status: amendFut.status, code: amendFut.body?.code, reason: amendFut.body?.data?.reason, before, after: sql(`SELECT CONCAT(status,'|',IFNULL(termination_date,''),'|',IFNULL(DATE(valid_to),'')) FROM employment_contracts WHERE id=${conId};`) })
  const termFut = await admin.raw('POST', `/v1/employment-contracts/${conId}/terminate`, { effective_date: '2027-06-30', reason: 'AI测试BUG0149未来日期合同终止' }, `b14-conterm-${stamp}`)
  rec('BUG0149-TERMINATE-FUTURE-404', 'BUG-0149', '管理员以 2027-06-30 终止 ACTIVE 合同返回 404 且状态保持 ACTIVE', termFut.status === 404 && sql(`SELECT status FROM employment_contracts WHERE id=${conId};`) === 'ACTIVE', { status: termFut.status, code: termFut.body?.code, reason: termFut.body?.data?.reason, dbStatus: sql(`SELECT status FROM employment_contracts WHERE id=${conId};`) })
  // control: HR with binding valid to 2027-12-16 should terminate same future date 200
  const hr = await login('demo.hr', DEMO_PW)
  const termHr = await hr.raw('POST', `/v1/employment-contracts/${conId}/terminate`, { effective_date: '2027-06-30', reason: 'AI测试BUG0149HR未来日期终止对照' }, `b14-contermhr-${stamp}`)
  rec('BUG0149-TERMINATE-FUTURE-HR-CONTROL', '', '同请求改用 HR（绑定有效至 2027-12-16）终止 200（对照组，证明根因是管理员绑定窗口）', termHr.status === 200, { status: termHr.status, code: termHr.body?.code, reason: termHr.body?.data?.reason, dbStatus: sql(`SELECT status FROM employment_contracts WHERE id=${conId};`), validTo: sql('SELECT valid_to FROM user_roles WHERE user_id=2 AND role_code=\'HR_ADMIN\' AND state=\'ACTIVE\' ORDER BY id DESC LIMIT 1;'), adminValidTo: sql('SELECT valid_to FROM user_roles WHERE user_id=1 AND role_code=\'SUPER_ADMIN\' AND state=\'ACTIVE\' ORDER BY id DESC LIMIT 1;') })
  await hr.ctx.close()
  // activate future date on a fresh DRAFT contract
  const con2 = await admin.raw('POST', '/v1/employments/2/contracts', { contract_no: `AI-B149B-${stamp}`, contract_type: 'FIXED_TERM', start_date: '2027-06-30', end_date: '2028-06-29', agreed_salary_cents: 900000, agreed_currency: 'CNY', location: '上海' }, `b14-con2-${stamp}`)
  const con2Id = con2.body?.data?.id
  if (con2Id) {
    const actFut = await admin.raw('POST', `/v1/employment-contracts/${con2Id}/activate`, { effective_from: '2027-06-30', reason: 'AI测试BUG0149未来日期激活' }, `b14-con2act-${stamp}`)
    rec('BUG0149-ACTIVATE-FUTURE-404', 'BUG-0149', '管理员以 2027-06-30 激活 DRAFT 合同返回 404 且状态保持 DRAFT', actFut.status === 404 && sql(`SELECT status FROM employment_contracts WHERE id=${con2Id};`) === 'DRAFT', { con2Id, status: actFut.status, code: actFut.body?.code, reason: actFut.body?.data?.reason, dbStatus: sql(`SELECT status FROM employment_contracts WHERE id=${con2Id};`) })
  } else { rec('BUG0149-ACTIVATE-FUTURE-404', '', '创建第二份合同失败，跳过 activate 未来日期', false, { con2Status: con2.status, fields: con2.body?.data?.fields }) }
}
await mgr.ctx.close()

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch14-time-scope-perf-scope-bug0149.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
await admin.ctx.close()
await browser.close()
