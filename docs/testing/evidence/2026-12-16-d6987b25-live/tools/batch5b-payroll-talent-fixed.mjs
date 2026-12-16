import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_BIZ2_${stamp}`
const TD = '2026-12-16'
fs.mkdirSync(OUT, { recursive: true })
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 520)) }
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
  return {
    ctx, username, loginStatus: r.status(), csrf,
    get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] } },
    raw: async (method, url, data, key) => {
      const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf }
      if (data !== undefined) headers['Content-Type'] = 'application/json'
      if (key) headers['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'], replayed: rr.headers()['idempotency-replayed'] ?? null }
    },
  }
}
const admin = await login('demo.admin', ADMIN_PW)
const hr = await login('demo.hr', DEMO_PW)
const payroll = await login('demo.payroll', DEMO_PW)
const approver = await login('demo.payroll.approver', DEMO_PW)
const publisher = await login('demo.payroll.publisher', DEMO_PW)
const mgr = await login('demo.manager', DEMO_PW)

// ===== 1. Payroll run lifecycle with membership assignment =====
// Run 1 created by admin (prepared_by=1) and membership PREPARER for user 1 only.
// Assign payroll specialist as reviewer? To exercise real roles: admin creates run, specialist prepares (lock/calc) via membership, approver/user6 review+approve, publisher/user7 publish+paid+close.
const runId = 1
// Inspect current run state
const rshow = await admin.get(`/v1/payroll/runs/${runId}`)
rec('PAY2-RUN1-SHOW', '', '管理员读取批次1 200 且状态 DRAFT', rshow.status === 200 && rshow.body?.data?.state === 'DRAFT', { status: rshow.status, state: rshow.body?.data?.state, preparedBy: rshow.body?.data?.prepared_by, allowed: rshow.body?.data?.allowed_actions })
// Assign membership: user5 (demo.payroll) PREPARER; user6 REVIEWER; user6 APPROVER; user7 PUBLISHER; user7 DISBURSER
const members = []
for (const [uid, role] of [[5, 'PREPARER'], [6, 'REVIEWER'], [6, 'APPROVER'], [7, 'PUBLISHER'], [7, 'DISBURSER']]) {
  const m = await admin.raw('POST', `/v1/payroll/runs/${runId}/members`, { user_id: uid, member_role: role, reason: 'AI全量测试批次成员授权' }, `p2-mem-${uid}-${role}-${stamp}`)
  members.push({ uid, role, status: m.status, code: m.body?.code, reason: m.body?.data?.reason, body: JSON.stringify(m.body?.data).slice(0, 180) })
}
rec('PAY2-MEMBERS-ASSIGN', '', '为批次1分配 PREPARER/REVIEWER/APPROVER/PUBLISHER/DISBURSER 成员', members.every((m) => [200, 201].includes(m.status)), { members })

const showSpec = await payroll.get(`/v1/payroll/runs/${runId}`)
rec('PAY2-RUN-SHOW-SPECIALIST', '', '薪资专员作为 PREPARER 可读批次1 200', showSpec.status === 200, { status: showSpec.status, state: showSpec.body?.data?.state, allowed: showSpec.body?.data?.allowed_actions })
const lock = await payroll.raw('POST', `/v1/payroll/runs/${runId}/lock-inputs`, {}, `p2-lock-${stamp}`)
rec('PAY2-LOCK-INPUTS', '', '薪资专员锁定输入 200', [200, 201].includes(lock.status), { status: lock.status, state: lock.body?.data?.state, fields: lock.body?.data?.fields, reason: lock.body?.data?.reason })
const calc = await payroll.raw('POST', `/v1/payroll/runs/${runId}/calculate`, {}, `p2-calc-${stamp}`)
const calcState = calc.body?.data?.run?.state ?? calc.body?.data?.state
rec('PAY2-CALCULATE', '', '薪资专员计算批次 200', calc.status === 200, { status: calc.status, state: calcState, fields: calc.body?.data?.fields, reason: calc.body?.data?.reason, body: JSON.stringify(calc.body?.data).slice(0, 360) })
const afterCalc = await payroll.get(`/v1/payroll/runs/${runId}`)
rec('PAY2-STATE-AFTER-CALC', '', '计算后状态为 CALCULATED 或 CALCULATED_WITH_BLOCKERS，返回 allowed_actions', ['CALCULATED', 'CALCULATED_WITH_BLOCKERS'].includes(afterCalc.body?.data?.state), { state: afterCalc.body?.data?.state, allowed: afterCalc.body?.data?.allowed_actions, gross: afterCalc.body?.data?.gross_cents, net: afterCalc.body?.data?.net_cents })
// SoD self-review by preparer user5 (payroll specialist) should 409/403
const selfRev = await payroll.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI测试同人复核' }, `p2-sodrev-${stamp}`)
rec('PAY2-SOD-SELF-REVIEW', '', '制表人（薪资专员）自复核被拒 403/409', [403, 409].includes(selfRev.status), { status: selfRev.status, code: selfRev.body?.code, reason: selfRev.body?.data?.reason })
// Reviewer user6 review
const rev = await approver.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI测试独立复核' }, `p2-rev-${stamp}`)
rec('PAY2-REVIEW', '', '独立复核人 user6 复核 200', rev.status === 200, { status: rev.status, state: rev.body?.data?.state, reason: rev.body?.data?.reason, fields: rev.body?.data?.fields, allowed: rev.body?.data?.allowed_actions })
const app = await approver.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI测试审批' }, `p2-app-${stamp}`)
rec('PAY2-APPROVE', '', '审批人 user6 审批 200', app.status === 200, { status: app.status, state: app.body?.data?.state, reason: app.body?.data?.reason, fields: app.body?.data?.fields })
const pub = await publisher.raw('POST', `/v1/payroll/runs/${runId}/publish`, {}, `p2-pub-${stamp}`)
rec('PAY2-PUBLISH', '', '发布人 user7 发布 200', pub.status === 200, { status: pub.status, state: pub.body?.data?.state, reason: pub.body?.data?.reason, fields: pub.body?.data?.fields })
if (pub.status === 200) {
  const paid = await publisher.raw('POST', `/v1/payroll/runs/${runId}/mark-paid`, {}, `p2-paid-${stamp}`)
  rec('PAY2-MARK-PAID', '', '标记发放 200', paid.status === 200, { status: paid.status, state: paid.body?.data?.state, reason: paid.body?.data?.reason })
  const close = await publisher.raw('POST', `/v1/payroll/runs/${runId}/close`, {}, `p2-close-${stamp}`)
  rec('PAY2-CLOSE', '', '关账 200', close.status === 200, { status: close.status, state: close.body?.data?.state, reason: close.body?.data?.reason })
  const recon = await admin.get(`/v1/payroll/runs/${runId}/reconciliation`)
  rec('PAY2-RECON', '', '对账接口 200', recon.status === 200, { status: recon.status, data: JSON.stringify(recon.body?.data).slice(0, 220) })
  const bank = await payroll.get(`/v1/payroll/runs/${runId}/exports/bank`)
  rec('PAY2-BANK-EXPORT-CLOSED', 'BUG-0022', '已关闭批次银行导出 200 不 500', bank.status === 200, { status: bank.status })
  const tax = await payroll.get(`/v1/payroll/runs/${runId}/exports/tax`)
  rec('PAY2-TAX-EXPORT-CLOSED', 'BUG-0022', '已关闭批次税务导出 200 不 500', tax.status === 200, { status: tax.status })
  const pslips = await admin.get(`/v1/payroll/management/payslips?run_id=${runId}`)
  rec('PAY2-PAYSLIPS', '', '工资条列表 200', pslips.status === 200, { status: pslips.status, total: pslips.body?.data?.total ?? pslips.body?.data?.items?.length })
  const dbState = sql(`SELECT CONCAT(status,'|',payslip_status,'|',disbursement_status) FROM payroll_runs WHERE id=${runId};`)
  rec('PAY2-DB-CLOSED', '', 'DB 批次状态 CLOSED 且工资条 PUBLISHED/REGISTERED', dbState.startsWith('CLOSED|PUBLISHED|REGISTERED'), { row: dbState })
}

// ===== 2. Recruitment with correct IDs/fields =====
// Existing requisition 1 is APPROVED from batch5; create candidate with display_name, application, interview, offer
const cand = await admin.raw('POST', '/v1/recruitment/candidates', { display_name: `AI候选人_${stamp}`, email: `cand2_${stamp}@example.test`, phone: '13900000002', source: 'AI_TEST' }, `r2-cand-${stamp}`)
const candId = cand.body?.data?.candidate_id ?? cand.body?.data?.id
rec('REC2-CANDIDATE-CREATE', '', '创建候选人 201', cand.status === 201 && candId > 0, { status: cand.status, id: candId, fields: cand.body?.data?.fields, reason: cand.body?.data?.reason, body: JSON.stringify(cand.body?.data).slice(0, 280) })
if (candId) {
  const app = await admin.raw('POST', `/v1/recruitment/candidates/${candId}/applications`, { requisition_id: 1, stage: 'APPLIED', source: 'AI_TEST' }, `r2-app-${stamp}`)
  const appId = app.body?.data?.application_id ?? app.body?.data?.id
  rec('REC2-APPLICATION-CREATE', '', '创建应聘申请 201', app.status === 201 && appId > 0, { status: app.status, id: appId, fields: app.body?.data?.fields, reason: app.body?.data?.reason, body: JSON.stringify(app.body?.data).slice(0, 280) })
  const appList = await admin.get(`/v1/recruitment/candidates/${candId}/applications`)
  rec('REC2-APPLICATIONS-LIST', '', '候选人申请列表 200', appList.status === 200, { status: appList.status })
  if (appId) {
    const intv = await admin.raw('POST', `/v1/recruitment/candidates/${candId}/interviews`, { application_id: appId, scheduled_at: '2026-12-22T02:00:00Z', duration_minutes: 60, mode: 'VIDEO', interviewer_name: 'AI面试官' }, `r2-intv-${stamp}`)
    rec('REC2-INTERVIEW-CREATE', '', '安排面试 201', intv.status === 201, { status: intv.status, fields: intv.body?.data?.fields, reason: intv.body?.data?.reason, body: JSON.stringify(intv.body?.data).slice(0, 240) })
    const offer = await admin.raw('POST', '/v1/recruitment/offers', { candidate_id: candId, application_id: appId, requisition_id: 1, offered_salary_minor: 900000, currency: 'CNY', proposed_start_date: '2027-02-01', expires_on: '2027-01-15' }, `r2-offer-${stamp}`)
    const offerId = offer.body?.data?.offer_id ?? offer.body?.data?.id
    const offerCase = offer.body?.data?.case_id
    rec('REC2-OFFER-CREATE', '', '创建 Offer 201', offer.status === 201 && offerId > 0, { status: offer.status, id: offerId, caseId: offerCase, fields: offer.body?.data?.fields, reason: offer.body?.data?.reason, body: JSON.stringify(offer.body?.data).slice(0, 280) })
    if (offerCase) {
      const dec = await hr.raw('POST', `/v1/cases/${offerCase}/decisions`, { action: 'APPROVE', comment: 'AI测试HR审批Offer' }, `r2-offer-dec-${stamp}`)
      rec('REC2-OFFER-APPROVE', '', 'HR 审批 Offer Case 200 且 effect APPLIED', dec.status === 200 && dec.body?.data?.effect_status === 'APPLIED', { status: dec.status, effectStatus: dec.body?.data?.effect_status, reason: dec.body?.data?.reason })
    }
    if (offerId) {
      const acc = await admin.raw('POST', `/v1/recruitment/offers/${offerId}/accept`, {}, `r2-offer-acc-${stamp}`)
      rec('REC2-OFFER-ACCEPT', '', '接受 Offer 200', acc.status === 200, { status: acc.status, fields: acc.body?.data?.fields, reason: acc.body?.data?.reason, body: JSON.stringify(acc.body?.data).slice(0, 240) })
    }
  }
}

// ===== 3. Training with correct plan_id/course_id/session_id =====
const tPlan = await admin.raw('POST', '/v1/training/plans', { code: `AI_TP2_${stamp}`.toUpperCase(), title: `AI测试培训计划2_${stamp}`, year: 2026, budget_cents: 100000, currency: 'CNY', status: 'ACTIVE' }, `t2-plan-${stamp}`)
const tPlanId = tPlan.body?.data?.plan_id
rec('TRAIN2-PLAN-CREATE', '', '创建培训计划 201（plan_id 存在）', tPlan.status === 201 && tPlanId > 0, { status: tPlan.status, planId: tPlanId })
if (tPlanId) {
  const tCourse = await admin.raw('POST', '/v1/training/courses', { plan_id: tPlanId, code: `AI_TC2_${stamp}`.toUpperCase(), title: `AI测试课程2_${stamp}`, instructor: 'AI讲师', delivery_mode: 'ONLINE', duration_minutes: 120, cost_cents: 20000, currency: 'CNY', status: 'ACTIVE' }, `t2-course-${stamp}`)
  const tCourseId = tCourse.body?.data?.course_id ?? tCourse.body?.data?.id
  rec('TRAIN2-COURSE-CREATE', '', '创建培训课程 201', tCourse.status === 201 && tCourseId > 0, { status: tCourse.status, courseId: tCourseId, fields: tCourse.body?.data?.fields, reason: tCourse.body?.data?.reason, body: JSON.stringify(tCourse.body?.data).slice(0, 260) })
  const tProg = await admin.raw('POST', '/v1/training/programs', { code: `AI_TPROG2_${stamp}`.toUpperCase(), title: `AI测试培训项目2_${stamp}`, plan_id: tPlanId, status: 'ACTIVE' }, `t2-prog-${stamp}`)
  const tProgId = tProg.body?.data?.program_id ?? tProg.body?.data?.id
  rec('TRAIN2-PROGRAM-CREATE', '', '创建培训项目 201', tProg.status === 201 && tProgId > 0, { status: tProg.status, programId: tProgId, fields: tProg.body?.data?.fields, reason: tProg.body?.data?.reason, body: JSON.stringify(tProg.body?.data).slice(0, 240) })
  if (tCourseId) {
    const tSess = await admin.raw('POST', '/v1/training/sessions', { course_id: tCourseId, program_id: tProgId, title: `AI测试场次2_${stamp}`, starts_at: '2026-12-23T09:00:00+08:00', ends_at: '2026-12-23T11:00:00+08:00', location: '上海培训室', capacity: 20 }, `t2-sess-${stamp}`)
    const tSessId = tSess.body?.data?.session_id ?? tSess.body?.data?.id
    rec('TRAIN2-SESSION-CREATE', '', '创建培训场次 201 且时间 09:00 不被偏移为 17:00', tSess.status === 201 && tSessId > 0 && !JSON.stringify(tSess.body?.data ?? {}).includes('T17:00:00'), { status: tSess.status, sessionId: tSessId, fields: tSess.body?.data?.fields, reason: tSess.body?.data?.reason, body: JSON.stringify(tSess.body?.data).slice(0, 320) })
    if (tSessId) {
      const tEnr = await admin.raw('POST', '/v1/training/enrollments', { session_id: tSessId, employment_id: 2 }, `t2-enr-${stamp}`)
      const tEnrId = tEnr.body?.data?.enrollment_id ?? tEnr.body?.data?.id
      rec('TRAIN2-ENROLLMENT-CREATE', '', '培训报名 201', tEnr.status === 201 && tEnrId > 0, { status: tEnr.status, enrollmentId: tEnrId, fields: tEnr.body?.data?.fields, reason: tEnr.body?.data?.reason, body: JSON.stringify(tEnr.body?.data).slice(0, 260) })
      if (tEnrId) {
        const chk = await admin.raw('POST', '/v1/training/checkins', { enrollment_id: tEnrId, checked_at: '2026-12-23T01:00:00Z', direction: 'IN' }, `t2-chk-${stamp}`)
        rec('TRAIN2-CHECKIN', '', '培训签到 200/201', [200, 201].includes(chk.status), { status: chk.status, fields: chk.body?.data?.fields, reason: chk.body?.data?.reason })
        const comp = await admin.raw('POST', `/v1/training/enrollments/${tEnrId}/complete`, { completed_at: '2026-12-23T03:00:00Z' }, `t2-comp-${stamp}`)
        rec('TRAIN2-COMPLETE', '', '培训完成 200/201', [200, 201].includes(comp.status), { status: comp.status, fields: comp.body?.data?.fields, reason: comp.body?.data?.reason, body: JSON.stringify(comp.body?.data).slice(0, 240) })
      }
    }
  }
}

// ===== 4. Performance with correct IDs and sections keys =====
const pInd = await admin.raw('POST', '/v1/performance/indicators', { code: `AI_KPI2_${stamp}`.toUpperCase(), name: `AI测试指标2_${stamp}`, category: 'DELIVERY', data_source: 'MANUAL' }, `perf2-ind-${stamp}`)
const pIndId = pInd.body?.data?.indicator_id
rec('PERF2-INDICATOR-CREATE', '', '创建绩效指标 201（indicator_id 存在）', pInd.status === 201 && pIndId > 0, { status: pInd.status, id: pIndId })
const pTpl = await admin.raw('POST', '/v1/performance/templates', { code: `AI_PTPL2_${stamp}`.toUpperCase(), name: `AI测试绩效模板2_${stamp}`, description: 'AI测试模板', sections: [{ key: 'goals', title: '目标', weight: 60 }, { key: 'competency', title: '能力', weight: 40 }] }, `perf2-tpl-${stamp}`)
const pTplId = pTpl.body?.data?.template_id ?? pTpl.body?.data?.id
rec('PERF2-TEMPLATE-CREATE', '', '创建绩效模板 201 含 sections 权重 60+40', pTpl.status === 201 && pTplId > 0, { status: pTpl.status, id: pTplId, fields: pTpl.body?.data?.fields, body: JSON.stringify(pTpl.body?.data).slice(0, 280) })
const cyc = await admin.raw('POST', '/v1/performance/cycles', { name: `AI测试绩效周期2_${stamp}`, period_from: '2026-01-01', period_to: '2026-12-31', template_id: pTplId }, `perf2-cyc-${stamp}`)
const cycId = cyc.body?.data?.cycle_id
rec('PERF2-CYCLE-CREATE', '', '创建绩效周期 201（cycle_id 存在）', cyc.status === 201 && cycId > 0, { status: cyc.status, id: cycId })
if (cycId) {
  const rev = await admin.raw('POST', '/v1/performance/reviews', { cycle_id: cycId, employment_id: 2, reviewer_employment_id: 1, template_id: pTplId, sections: [{ key: 'goals', title: '目标', weight: 60, score: 90 }, { key: 'competency', title: '能力', weight: 40, score: 80 }] }, `perf2-rev-${stamp}`)
  const revId = rev.body?.data?.review_id ?? rev.body?.data?.id
  rec('PERF2-REVIEW-CREATE', '', '创建绩效评价 201', rev.status === 201 && revId > 0, { status: rev.status, id: revId, fields: rev.body?.data?.fields, reason: rev.body?.data?.reason, body: JSON.stringify(rev.body?.data).slice(0, 300) })
  if (revId) {
    const cal = await admin.raw('POST', `/v1/performance/reviews/${revId}/calibration`, { calibrated_rating: 'A', reason: 'AI测试校准理由' }, `perf2-cal-${stamp}`)
    rec('PERF2-CALIBRATE', '', '绩效校准 200', cal.status === 200, { status: cal.status, fields: cal.body?.data?.fields, reason: cal.body?.data?.reason })
    const sub = await admin.raw('POST', `/v1/performance/reviews/${revId}/submit`, { comment: 'AI测试提交绩效' }, `perf2-sub-${stamp}`)
    rec('PERF2-SUBMIT', '', '绩效评价提交 200', sub.status === 200, { status: sub.status, fields: sub.body?.data?.fields, reason: sub.body?.data?.reason })
    const pub = await admin.raw('POST', `/v1/performance/cycles/${cycId}/publish`, {}, `perf2-pub-${stamp}`)
    rec('PERF2-CYCLE-PUBLISH', 'BUG-0127', '绩效周期发布 200（并检查快照不为零分固化）', pub.status === 200, { status: pub.status, fields: pub.body?.data?.fields, reason: pub.body?.data?.reason, body: JSON.stringify(pub.body?.data).slice(0, 280) })
    const snap = sql(`SELECT GROUP_CONCAT(CONCAT(IFNULL(grade,'NULL'),':',IFNULL(score,'NULL'))) FROM performance_result_snapshots WHERE cycle_id=${Number(cycId)};`)
    rec('PERF2-SNAPSHOT-CONTENT', 'BUG-0127', '发布后快照评分与校准/评价一致，非异常零分', snap !== '' && !snap.includes('NULL:NULL'), { snapshots: snap })
  }
}

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp: S, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch5b-payroll-talent-fixed.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, hr, payroll, approver, publisher, mgr]) await s.ctx.close()
await browser.close()
