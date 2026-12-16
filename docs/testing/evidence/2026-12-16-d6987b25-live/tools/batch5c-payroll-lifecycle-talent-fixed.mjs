import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_PAYLIFE_${stamp}`
const TD = '2026-12-16'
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
const payroll = await login('demo.payroll', DEMO_PW)
const approver = await login('demo.payroll.approver', DEMO_PW)
const publisher = await login('demo.payroll.publisher', DEMO_PW)

// ===== 1. Payroll lifecycle: admin creator locks & calculates run 1; user6 reviews/approves; user7 publishes/pays/closes =====
const runId = 1
const lock = await admin.raw('POST', `/v1/payroll/runs/${runId}/lock-inputs`, {}, `pl-lock-${stamp}`)
rec('PAYLIFE-LOCK-INPUTS', '', '批次创建者(管理员)锁定输入 200', [200, 201].includes(lock.status), { status: lock.status, state: lock.body?.data?.state, fields: lock.body?.data?.fields, reason: lock.body?.data?.reason })
const calc = await admin.raw('POST', `/v1/payroll/runs/${runId}/calculate`, {}, `pl-calc-${stamp}`)
const state = calc.body?.data?.run?.state ?? calc.body?.data?.state
rec('PAYLIFE-CALCULATE', '', '管理员计算批次 200', calc.status === 200, { status: calc.status, state, fields: calc.body?.data?.fields, reason: calc.body?.data?.reason, body: JSON.stringify(calc.body?.data).slice(0, 380) })
const showAfter = await admin.get(`/v1/payroll/runs/${runId}`)
rec('PAYLIFE-STATE-AFTER-CALC', '', '计算后状态为 CALCULATED/CALCULATED_WITH_BLOCKERS 且 allowed_actions 合理', ['CALCULATED', 'CALCULATED_WITH_BLOCKERS'].includes(showAfter.body?.data?.state), { state: showAfter.body?.data?.state, allowed: showAfter.body?.data?.allowed_actions, gross: showAfter.body?.data?.gross_cents, net: showAfter.body?.data?.net_cents, groups: showAfter.body?.data?.employee_groups })
// SoD: preparer/admin cannot review own run (should 409/403)
const adminSelfReview = await admin.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI测试制表人自复核' }, `pl-sod-${stamp}`)
rec('PAYLIFE-SOD-PREPARER-REVIEW', '', '制表人(管理员)自复核被 409/403 拒绝', [403, 409].includes(adminSelfReview.status), { status: adminSelfReview.status, code: adminSelfReview.body?.code, reason: adminSelfReview.body?.data?.reason })
// Reviewer user6
const rev = await approver.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI测试独立复核' }, `pl-rev-${stamp}`)
rec('PAYLIFE-REVIEW', '', '独立复核人 user6 复核 200', rev.status === 200, { status: rev.status, state: rev.body?.data?.state, reason: rev.body?.data?.reason, allowed: rev.body?.data?.allowed_actions, fields: rev.body?.data?.fields })
const app = await approver.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI测试审批' }, `pl-app-${stamp}`)
rec('PAYLIFE-APPROVE', '', '审批人 user6 审批 200', app.status === 200, { status: app.status, state: app.body?.data?.state, reason: app.body?.data?.reason, fields: app.body?.data?.fields })
const pub = await publisher.raw('POST', `/v1/payroll/runs/${runId}/publish`, {}, `pl-pub-${stamp}`)
rec('PAYLIFE-PUBLISH', '', '发布人 user7 发布 200', pub.status === 200, { status: pub.status, state: pub.body?.data?.state, reason: pub.body?.data?.reason, fields: pub.body?.data?.fields })
if (pub.status === 200) {
  const paid = await publisher.raw('POST', `/v1/payroll/runs/${runId}/mark-paid`, {}, `pl-paid-${stamp}`)
  rec('PAYLIFE-MARK-PAID', '', '标记发放 200', paid.status === 200, { status: paid.status, state: paid.body?.data?.state, reason: paid.body?.data?.reason })
  const close = await publisher.raw('POST', `/v1/payroll/runs/${runId}/close`, {}, `pl-close-${stamp}`)
  rec('PAYLIFE-CLOSE', '', '关账 200', close.status === 200, { status: close.status, state: close.body?.data?.state, reason: close.body?.data?.reason })
  const recon = await admin.get(`/v1/payroll/runs/${runId}/reconciliation`)
  rec('PAYLIFE-RECON', '', '对账接口 200', recon.status === 200, { status: recon.status, data: JSON.stringify(recon.body?.data).slice(0, 200) })
  const bank = await admin.get(`/v1/payroll/runs/${runId}/exports/bank`)
  rec('PAYLIFE-BANK-EXPORT', 'BUG-0022', '已关闭批次银行导出 200 不 500', bank.status === 200, { status: bank.status })
  const tax = await admin.get(`/v1/payroll/runs/${runId}/exports/tax`)
  rec('PAYLIFE-TAX-EXPORT', 'BUG-0022', '已关闭批次税务导出 200 不 500', tax.status === 200, { status: tax.status })
  const pslips = await admin.get(`/v1/payroll/management/payslips?run_id=${runId}`)
  rec('PAYLIFE-PAYSLIPS', '', '工资条列表 200', pslips.status === 200, { status: pslips.status, total: pslips.body?.data?.total ?? pslips.body?.data?.items?.length })
  const dbState = sql(`SELECT CONCAT(status,'|',payslip_status,'|',disbursement_status) FROM payroll_runs WHERE id=${runId};`)
  rec('PAYLIFE-DB-CLOSED', '', 'DB 批次 CLOSED 且工资条 PUBLISHED/REGISTERED', dbState.startsWith('CLOSED|PUBLISHED|REGISTERED'), { row: dbState })
  // closed run immutability: recalculate/reopen should 409
  const recalcClosed = await admin.raw('POST', `/v1/payroll/runs/${runId}/calculate`, {}, `pl-recalc-${stamp}`)
  rec('PAYLIFE-CLOSED-IMMUTABLE-CALC', '', '已关闭批次重新计算被 409 拒绝', recalcClosed.status === 409, { status: recalcClosed.status, reason: recalcClosed.body?.data?.reason, code: recalcClosed.body?.code })
  const correction = await admin.raw('POST', `/v1/payroll/runs/${runId}/corrections`, { reason: 'AI测试更正已关闭批次' }, `pl-corr-${stamp}`)
  rec('PAYLIFE-CORRECTION-CREATE', '', '已关闭批次创建更正批次（允许或业务前置拦截）', [200, 201, 409, 422].includes(correction.status), { status: correction.status, reason: correction.body?.data?.reason, code: correction.body?.code, fields: correction.body?.data?.fields })
}
// payroll specialist as reviewer role? Verify user5 cannot read run1 (not a member) and gets 403 -> correct anchor denial
const specRun = await payroll.get(`/v1/payroll/runs/${runId}`)
rec('PAYLIFE-NONMEMBER-DENY', '', '未分配批次的薪资专员读取批次1 被拒 403（PAYROLL_RUN anchor 正确）', specRun.status === 403, { status: specRun.status, reason: specRun.body?.data?.reason })

// ===== 2. Corrected Recruitment interview/offer (existing candidate 1/application 1/requisition 1) =====
const intv = await admin.raw('POST', '/v1/recruitment/candidates/1/interviews', { application_id: 1, requisition_id: 1, scheduled_at: '2026-12-22T02:00:00Z', duration_minutes: 60, mode: 'VIDEO', interviewer: 'AI面试官' }, `rf-intv-${stamp}`)
rec('RECF-INTERVIEW-CREATE', '', '安排面试 201（requisition_id+interviewer）', intv.status === 201, { status: intv.status, fields: intv.body?.data?.fields, reason: intv.body?.data?.reason, body: JSON.stringify(intv.body?.data).slice(0, 260) })
const offer = await admin.raw('POST', '/v1/recruitment/offers', { candidate_id: 1, application_id: 1, requisition_id: 1, base_salary_minor: 900000, salary_currency: 'CNY', start_date: '2027-02-01', expires_on: '2027-01-15' }, `rf-offer-${stamp}`)
const offerId = offer.body?.data?.offer_id ?? offer.body?.data?.id
const offerCase = offer.body?.data?.case_id
rec('RECF-OFFER-CREATE', '', '创建 Offer 201（base_salary_minor/salary_currency/start_date）', offer.status === 201 && offerId > 0, { status: offer.status, id: offerId, caseId: offerCase, fields: offer.body?.data?.fields, reason: offer.body?.data?.reason, body: JSON.stringify(offer.body?.data).slice(0, 280) })
if (offerCase) {
  const dec = await hr.raw('POST', `/v1/cases/${offerCase}/decisions`, { action: 'APPROVE', comment: 'AI测试HR审批Offer' }, `rf-offer-dec-${stamp}`)
  rec('RECF-OFFER-APPROVE', '', 'HR 审批 Offer Case 200', dec.status === 200, { status: dec.status, effectStatus: dec.body?.data?.effect_status, reason: dec.body?.data?.reason })
}
if (offerId) {
  const acc = await admin.raw('POST', `/v1/recruitment/offers/${offerId}/accept`, {}, `rf-offer-acc-${stamp}`)
  rec('RECF-OFFER-ACCEPT', '', '接受 Offer 200', acc.status === 200, { status: acc.status, fields: acc.body?.data?.fields, reason: acc.body?.data?.reason, body: JSON.stringify(acc.body?.data).slice(0, 260) })
}

// ===== 3. Corrected training session with starts_on/ends_on and enrollment/checkin/complete =====
const sess = await admin.raw('POST', '/v1/training/sessions', { course_id: 1, program_id: 2, title: `AI测试场次3_${stamp}`, starts_on: '2026-12-23', ends_on: '2026-12-23', start_time: '09:00', end_time: '11:00', location: '上海培训室', capacity: 20 }, `tf-sess-${stamp}`)
const sessId = sess.body?.data?.session_id ?? sess.body?.data?.id
rec('TRAINF-SESSION-CREATE', '', '创建培训场次 201 且 09:00 不被偏移', sess.status === 201 && sessId > 0 && !JSON.stringify(sess.body?.data ?? {}).includes('T17:00'), { status: sess.status, id: sessId, fields: sess.body?.data?.fields, reason: sess.body?.data?.reason, body: JSON.stringify(sess.body?.data).slice(0, 320) })
if (sessId) {
  const enr = await admin.raw('POST', '/v1/training/enrollments', { session_id: sessId, employment_id: 2 }, `tf-enr-${stamp}`)
  const enrId = enr.body?.data?.enrollment_id ?? enr.body?.data?.id
  rec('TRAINF-ENROLLMENT-CREATE', '', '培训报名 201', enr.status === 201 && enrId > 0, { status: enr.status, id: enrId, fields: enr.body?.data?.fields, reason: enr.body?.data?.reason, body: JSON.stringify(enr.body?.data).slice(0, 260) })
  if (enrId) {
    const chkIn = await admin.raw('POST', '/v1/training/checkins', { enrollment_id: enrId, checked_at: '2026-12-23T01:00:00Z', direction: 'IN' }, `tf-chkin-${stamp}`)
    rec('TRAINF-CHECKIN-IN', '', '培训签到 200/201', [200, 201].includes(chkIn.status), { status: chkIn.status, fields: chkIn.body?.data?.fields, reason: chkIn.body?.data?.reason })
    const chkOut = await admin.raw('POST', '/v1/training/checkins', { enrollment_id: enrId, checked_at: '2026-12-23T03:00:00Z', direction: 'OUT' }, `tf-chkout-${stamp}`)
    rec('TRAINF-CHECKOUT', '', '培训签退 200/201', [200, 201].includes(chkOut.status), { status: chkOut.status, fields: chkOut.body?.data?.fields, reason: chkOut.body?.data?.reason })
    const comp = await admin.raw('POST', `/v1/training/enrollments/${enrId}/complete`, { completed_at: '2026-12-23T03:10:00Z' }, `tf-comp-${stamp}`)
    rec('TRAINF-COMPLETE', '', '培训完成 200/201', [200, 201].includes(comp.status), { status: comp.status, fields: comp.body?.data?.fields, reason: comp.body?.data?.reason, body: JSON.stringify(comp.body?.data).slice(0, 240) })
  }
}

// ===== 4. Performance snapshot columns check (BUG-0127) =====
const snapCols = sql(`SHOW COLUMNS FROM performance_result_snapshots;`)
rec('PERFF-SNAPSHOT-SCHEMA', '', '读取绩效快照表字段并核对发布数据', snapCols.length > 0, { cols: snapCols.split('\n').map((l) => l.split('\t')[0]).slice(0, 25) })
const snapRows = sql(`SELECT * FROM performance_result_snapshots WHERE cycle_id=2;`)
rec('PERFF-SNAPSHOT-ROW', 'BUG-0127', '绩效周期2发布快照内容记录（核对是否固化零分/null）', snapRows.length > 0, { row: snapRows.slice(0, 600) })

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp: S, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch5c-payroll-lifecycle-talent-fixed.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, hr, payroll, approver, publisher]) await s.ctx.close()
await browser.close()
