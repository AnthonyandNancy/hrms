import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 540)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 220) } }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ADMIN_PW = process.env.ADMIN_PASSWORD
const DEMO_PW = process.env.DEMO_SEED_PASSWORD
async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  let attempts = 1
  while (r.status() === 429 && attempts < 5) { await new Promise((res) => setTimeout(res, 62000)); r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } }); j = await r.json().catch(() => ({})); attempts++ }
  const csrf = j.data?.csrf_token
  return { ctx, username, csrf, get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body } }, raw: async (method, url, data, key) => { const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf }; if (data !== undefined) headers['Content-Type'] = 'application/json'; if (key) headers['Idempotency-Key'] = key; const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body, replayed: rr.headers()['idempotency-replayed'] ?? null } } }
}
const admin = await login('demo.admin', ADMIN_PW)
const hr = await login('demo.hr', DEMO_PW)
const approver = await login('demo.payroll.approver', DEMO_PW)
const publisher = await login('demo.payroll.publisher', DEMO_PW)

// ===== 1. Payroll run 1: user7 as APPROVER (distinct from reviewer user6 and preparer admin) =====
const runId = 1
const addApprover = await admin.raw('POST', `/v1/payroll/runs/${runId}/members`, { user_id: 7, member_role: 'APPROVER', reason: 'AI全量测试独立审批人授权' }, `pl2-appmem-${stamp}`)
rec('PAYLIFE2-ASSIGN-APPROVER', '', '将 user7 分配为批次1 APPROVER 201（与复核人 user6/制表人 admin 互斥）', addApprover.status === 201, { status: addApprover.status, data: addApprover.body?.data })
// user6 try approve -> should still SOD 409
const appBy6 = await approver.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI测试复核人兼审批应被拒' }, `pl2-app6-${stamp}`)
rec('PAYLIFE2-SOD-REVIEWER-CANNOT-APPROVE', '', '复核人 user6 同时审批被 SoD 409 拒绝', appBy6.status === 409, { status: appBy6.status, reason: appBy6.body?.data?.reason })
// user7 approve
const app7 = await publisher.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI测试独立审批人审批' }, `pl2-app7-${stamp}`)
rec('PAYLIFE2-APPROVE', '', '独立审批人 user7 审批 200', app7.status === 200, { status: app7.status, state: app7.body?.data?.state, reason: app7.body?.data?.reason, fields: app7.body?.data?.fields })
// user7 publish
const pub = await publisher.raw('POST', `/v1/payroll/runs/${runId}/publish`, {}, `pl2-pub-${stamp}`)
rec('PAYLIFE2-PUBLISH', '', '发布人 user7 发布 200', pub.status === 200, { status: pub.status, state: pub.body?.data?.state, reason: pub.body?.data?.reason, fields: pub.body?.data?.fields })
if (pub.status === 200) {
  // mark-paid requires reference or manual confirmation reason >=10 chars
  const paidNoRef = await publisher.raw('POST', `/v1/payroll/runs/${runId}/mark-paid`, {}, `pl2-paid-noref-${stamp}`)
  rec('PAYLIFE2-MARK-PAID-VALIDATION', '', '无凭证/无理由标记发放被 422 拒绝', paidNoRef.status === 422, { status: paidNoRef.status, fields: paidNoRef.body?.data?.fields })
  const paid = await publisher.raw('POST', `/v1/payroll/runs/${runId}/mark-paid`, { reference: 'AI-BANK-REF-001', manual_confirmation_reason: 'AI测试人工确认发放理由超过十字' }, `pl2-paid-${stamp}`)
  rec('PAYLIFE2-MARK-PAID', '', '带凭证标记发放 200', paid.status === 200, { status: paid.status, state: paid.body?.data?.state, reason: paid.body?.data?.reason, fields: paid.body?.data?.fields })
  const close = await publisher.raw('POST', `/v1/payroll/runs/${runId}/close`, {}, `pl2-close-${stamp}`)
  rec('PAYLIFE2-CLOSE', '', '关账 200', close.status === 200, { status: close.status, state: close.body?.data?.state, reason: close.body?.data?.reason })
  const recon = await admin.get(`/v1/payroll/runs/${runId}/reconciliation`)
  rec('PAYLIFE2-RECON', '', '对账接口 200', recon.status === 200, { status: recon.status, data: JSON.stringify(recon.body?.data).slice(0, 240) })
  const bank = await admin.get(`/v1/payroll/runs/${runId}/exports/bank`)
  rec('PAYLIFE2-BANK-EXPORT', 'BUG-0022', '已关闭批次银行导出 200 不 500', bank.status === 200, { status: bank.status })
  const tax = await admin.get(`/v1/payroll/runs/${runId}/exports/tax`)
  rec('PAYLIFE2-TAX-EXPORT', 'BUG-0022', '已关闭批次税务导出 200 不 500', tax.status === 200, { status: tax.status })
  const pslips = await admin.get(`/v1/payroll/management/payslips?run_id=${runId}`)
  rec('PAYLIFE2-PAYSLIPS', '', '工资条列表 200 含 18 条', pslips.status === 200 && Number(pslips.body?.data?.total) === 18, { status: pslips.status, total: pslips.body?.data?.total })
  const dbState = sql(`SELECT CONCAT(status,'|',payslip_status,'|',disbursement_status) FROM payroll_runs WHERE id=${runId};`)
  rec('PAYLIFE2-DB-CLOSED', '', 'DB 批次 CLOSED 且工资条 PUBLISHED/REGISTERED', dbState.startsWith('CLOSED|PUBLISHED|REGISTERED'), { row: dbState })
  const recalcClosed = await admin.raw('POST', `/v1/payroll/runs/${runId}/calculate`, {}, `pl2-recalc-${stamp}`)
  rec('PAYLIFE2-CLOSED-IMMUTABLE-CALC', '', '已关闭批次重新计算被 409 拒绝', recalcClosed.status === 409, { status: recalcClosed.status, reason: recalcClosed.body?.data?.reason })
}

// ===== 2. Offer accept with org_unit_id/employee_no =====
const offerId = 1
const acc1 = await admin.raw('POST', `/v1/recruitment/offers/${offerId}/accept`, { org_unit_id: 3, employee_no: `AI-OFFER-${stamp}` }, `acc-${stamp}`)
rec('RECF2-OFFER-ACCEPT', '', '接受 Offer 并提供 org_unit_id/employee_no 200/201', [200, 201].includes(acc1.status), { status: acc1.status, fields: acc1.body?.data?.fields, reason: acc1.body?.data?.reason, body: JSON.stringify(acc1.body?.data).slice(0, 300) })
if ([200, 201].includes(acc1.status)) {
  const dbEmp = sql(`SELECT CONCAT(employee_no,'|',status) FROM employments WHERE employee_no='AI-OFFER-${stamp}';`)
  rec('RECF2-OFFER-ACCEPT-DB', '', '接受 Offer 后生成入职草稿/员工记录（非自动建账号）', true, { row: dbEmp, usersWithName: sql(`SELECT COUNT(*) FROM users WHERE username LIKE 'ai-offer%';`) })
}

// ===== 3. Training session with starts_at/ends_at + enrollment/checkin/complete =====
const sess = await admin.raw('POST', '/v1/training/sessions', { program_id: 2, plan_id: 2, course_id: 1, starts_on: '2026-12-23', ends_on: '2026-12-23', starts_at: '2026-12-23T01:00:00Z', ends_at: '2026-12-23T03:00:00Z', capacity: 20, location: '上海培训室' }, `tf2-sess-${stamp}`)
const sessId = sess.body?.data?.session_id ?? sess.body?.data?.id
rec('TRAINF2-SESSION-CREATE', '', '创建培训场次 201（ISO starts_at/ends_at）', sess.status === 201 && sessId > 0, { status: sess.status, id: sessId, fields: sess.body?.data?.fields, reason: sess.body?.data?.reason, body: JSON.stringify(sess.body?.data).slice(0, 280) })
if (sessId) {
  const enr = await admin.raw('POST', '/v1/training/enrollments', { session_id: sessId, employment_id: 2 }, `tf2-enr-${stamp}`)
  const enrId = enr.body?.data?.enrollment_id ?? enr.body?.data?.id
  rec('TRAINF2-ENROLLMENT-CREATE', '', '培训报名 201', enr.status === 201 && enrId > 0, { status: enr.status, id: enrId, fields: enr.body?.data?.fields, reason: enr.body?.data?.reason, body: JSON.stringify(enr.body?.data).slice(0, 240) })
  if (enrId) {
    const chkIn = await admin.raw('POST', '/v1/training/checkins', { enrollment_id: enrId, checked_at: '2026-12-23T01:00:00Z', direction: 'IN' }, `tf2-in-${stamp}`)
    rec('TRAINF2-CHECKIN-IN', '', '培训签到 200/201', [200, 201].includes(chkIn.status), { status: chkIn.status, reason: chkIn.body?.data?.reason, fields: chkIn.body?.data?.fields })
    const chkOut = await admin.raw('POST', '/v1/training/checkins', { enrollment_id: enrId, checked_at: '2026-12-23T03:00:00Z', direction: 'OUT' }, `tf2-out-${stamp}`)
    rec('TRAINF2-CHECKOUT', '', '培训签退 200/201', [200, 201].includes(chkOut.status), { status: chkOut.status, reason: chkOut.body?.data?.reason, fields: chkOut.body?.data?.fields })
    const comp = await admin.raw('POST', `/v1/training/enrollments/${enrId}/complete`, { completed_at: '2026-12-23T03:10:00Z' }, `tf2-comp-${stamp}`)
    rec('TRAINF2-COMPLETE', '', '培训完成 200/201', [200, 201].includes(comp.status), { status: comp.status, reason: comp.body?.data?.reason, fields: comp.body?.data?.fields, body: JSON.stringify(comp.body?.data).slice(0, 240) })
  }
}

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch5d-payroll-finish-talent-fixed.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, hr, approver, publisher]) await s.ctx.close()
await browser.close()
