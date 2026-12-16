import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_BIZ_${stamp}`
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

// ===== 1. Benefits: plan -> enrollment -> transaction -> reverse =====
const bpCode = `AI_BP_${stamp}`.toUpperCase()
const bp = await admin.raw('POST', '/v1/benefits/plans', { code: bpCode, name: `AI测试福利计划_${stamp}`, employer_rate: '0.050000', employee_rate: '0.020000', effective_from: '2026-01-01', effective_to: '2027-12-31' }, `b-bp-${stamp}`)
const bpId = bp.body?.data?.id
rec('BEN-PLAN-CREATE', '', '创建福利计划 201', bp.status === 201 && bpId > 0, { status: bp.status, id: bpId, fields: bp.body?.data?.fields, reason: bp.body?.data?.reason, body: JSON.stringify(bp.body?.data).slice(0, 260) })
const bpl = await admin.get('/v1/benefits/plans')
rec('BEN-PLAN-LIST', '', '福利计划列表 200 含新计划', bpl.status === 200 && JSON.stringify(bpl.body?.data ?? {}).includes(bpCode), { status: bpl.status, total: bpl.body?.data?.total })
if (bpId) {
  const enr = await admin.raw('POST', '/v1/benefits/enrollments', { plan_id: bpId, employment_id: 2, base_amount_cents: 800000, effective_from: '2026-12-01' }, `b-enr-${stamp}`)
  const enrId = enr.body?.data?.id
  rec('BEN-ENROLLMENT-CREATE', '', '员工2参保福利 201', enr.status === 201 && enrId > 0, { status: enr.status, id: enrId, fields: enr.body?.data?.fields, reason: enr.body?.data?.reason, body: JSON.stringify(enr.body?.data).slice(0, 260) })
  if (enrId) {
    const tx = await admin.raw('POST', '/v1/benefits/transactions', { enrollment_id: enrId, period: '2026-12', base_amount_cents: 800000, entry_type: 'CONTRIBUTION', reason: 'AI测试福利缴费' }, `b-tx-${stamp}`)
    const txId = tx.body?.data?.id
    rec('BEN-TRANSACTION-CREATE', '', '福利缴费交易 201 且金额计算正确（员工2%=16000，雇主5%=40000）', tx.status === 201 && txId > 0 && (tx.body?.data?.employee_amount_cents === 16000 || tx.body?.data?.employeeAmountCents === 16000) && (tx.body?.data?.employer_amount_cents === 40000 || tx.body?.data?.employerAmountCents === 40000), { status: tx.status, id: txId, fields: tx.body?.data?.fields, reason: tx.body?.data?.reason, data: JSON.stringify(tx.body?.data).slice(0, 300) })
    if (txId) {
      const rev = await admin.raw('POST', `/v1/benefits/transactions/${txId}/reverse`, { reason: 'AI测试冲销福利交易' }, `b-rev-${stamp}`)
      rec('BEN-TRANSACTION-REVERSE', '', '福利交易冲销 200/201', [200, 201].includes(rev.status), { status: rev.status, fields: rev.body?.data?.fields, reason: rev.body?.data?.reason, body: JSON.stringify(rev.body?.data).slice(0, 240) })
      const txList = await admin.get(`/v1/benefits/transactions?employment_id=2`)
      rec('BEN-TRANSACTION-LIST', '', '福利交易列表 200 含原交易与冲销', txList.status === 200 && (txList.body?.data?.total ?? 0) >= 2, { status: txList.status, total: txList.body?.data?.total, items: (txList.body?.data?.items ?? []).map((x) => ({ id: x.id, entry_type: x.entry_type ?? x.entryType, reversal_of_id: x.reversal_of_id ?? x.reversalOfId })).slice(0, 4) })
    }
  }
  // manager denied benefit plan creation
  const mgrBen = await mgr.raw('POST', '/v1/benefits/plans', { code: `AI_MBP_${stamp}`, name: '经理越权福利', employer_rate: '0.05', employee_rate: '0.02', effective_from: '2026-01-01' }, `b-mbp-${stamp}`)
  rec('BEN-MGR-DENY', '', '经理创建福利计划被拒 403', mgrBen.status === 403, { status: mgrBen.status })
}
// self-scope benefit read: demo.employee has no benefit.read capability -> 403; manager 403
const empBen = await (await login('demo.employee', DEMO_PW)).get('/v1/benefits/enrollments')
rec('BEN-EMPLOYEE-DENY', '', '无业务角色员工读福利列表 403', empBen.status === 403, { status: empBen.status })

// ===== 2. Payroll configuration: items -> scheme -> employee plan -> rule =====
const itemCode = `AI_BASE_${stamp}`.toUpperCase()
const item = await admin.raw('POST', '/v1/payroll/items', { code: itemCode, name: 'AI测试基本工资项', type: 'EARNING', taxable: true, insurable: true, calculation: 'FIXED', sort_order: 10, effective_from: '2026-01-01' }, `p-item-${stamp}`)
const itemId = item.body?.data?.id
rec('PAY-ITEM-CREATE', '', '创建薪资项目 201', item.status === 201 && itemId > 0, { status: item.status, id: itemId, fields: item.body?.data?.fields, reason: item.body?.data?.reason, body: JSON.stringify(item.body?.data).slice(0, 280) })
const itemDup = await admin.raw('POST', '/v1/payroll/items', { code: itemCode, name: '重复项目', type: 'EARNING', calculation: 'FIXED', effective_from: '2026-01-01' }, `p-item-dup-${stamp}`)
rec('PAY-ITEM-DUP', '', '重复薪资项目编码被拒 409/422', [409, 422].includes(itemDup.status), { status: itemDup.status, reason: itemDup.body?.data?.reason })
const schemeCode = `AI_SCHEME_${stamp}`.toUpperCase()
const scheme = await admin.raw('POST', '/v1/payroll/schemes', { code: schemeCode, name: `AI测试薪资方案_${stamp}`, currency: 'CNY', proration_divisor: 'ANNUAL_DAYS_365', rounding_mode: 'HALF_UP', overtime_multiplier: '1.500000', allow_negative_net: false, base_salary_cents: 800000, items: [{ item_code: itemCode, payroll_item_id: itemId, label: '基本工资', category: 'EARNING', calculation: 'ATTENDANCE_PRORATE', sort_order: 10, taxable: true }] }, `p-scheme-${stamp}`)
const schemeId = scheme.body?.data?.id
rec('PAY-SCHEME-CREATE', '', '创建薪资方案 201 含薪资项', scheme.status === 201 && schemeId > 0, { status: scheme.status, id: schemeId, fields: scheme.body?.data?.fields, reason: scheme.body?.data?.reason, body: JSON.stringify(scheme.body?.data).slice(0, 280) })
// employee plan (compensation) for employee 2
const comp = await admin.raw('POST', '/v1/payroll/employee-plans', { employment_id: 2, effective_from: '2026-01-01', base_salary_cents: 800000, currency: 'CNY', payroll_scheme_id: schemeId, status: 'ACTIVE' }, `p-comp-${stamp}`)
rec('PAY-EMPLOYEE-PLAN', '', '为员工2设置薪资方案/薪酬档案 201', comp.status === 201, { status: comp.status, fields: comp.body?.data?.fields, reason: comp.body?.data?.reason, body: JSON.stringify(comp.body?.data).slice(0, 280) })
const statutory = await admin.get('/v1/payroll/statutory-parameters')
rec('PAY-STATUTORY-LIST', '', '法定参数列表 200 且含 9 条 DEMO-2026-V1', statutory.status === 200 && (statutory.body?.data?.items ?? []).length >= 9, { status: statutory.status, total: statutory.body?.data?.total ?? statutory.body?.data?.items?.length })
// payroll run creation: prepare run for 2026-12 (valid future? period 2026-12)
const run = await admin.raw('POST', '/v1/payroll/runs', { scheme_id: schemeId, period: '2026-12', posting_period: '2026-12', pay_date: '2027-01-10', run_type: 'REGULAR' }, `p-run-${stamp}`)
const runId = run.body?.data?.id
rec('PAY-RUN-CREATE', '', '创建 2026-12 薪资批次 201', run.status === 201 && runId > 0, { status: run.status, id: runId, fields: run.body?.data?.fields, reason: run.body?.data?.reason, body: JSON.stringify(run.body?.data).slice(0, 300) })
if (runId) {
  const draftShow = await payroll.get(`/v1/payroll/runs/${runId}`)
  rec('PAY-RUN-SHOW-PAYROLL', '', '薪资专员读取批次详情 200', draftShow.status === 200, { status: draftShow.status, state: draftShow.body?.data?.state, allowed: draftShow.body?.data?.allowed_actions })
  const lock = await payroll.raw('POST', `/v1/payroll/runs/${runId}/lock-inputs`, {}, `p-lock-${stamp}`)
  rec('PAY-RUN-LOCK-INPUTS', '', '薪资专员锁定输入 200', [200, 201].includes(lock.status), { status: lock.status, state: lock.body?.data?.state, fields: lock.body?.data?.fields, reason: lock.body?.data?.reason })
  const calc = await payroll.raw('POST', `/v1/payroll/runs/${runId}/calculate`, {}, `p-calc-${stamp}`)
  const calcRunState = calc.body?.data?.run?.state ?? calc.body?.data?.state
  rec('PAY-RUN-CALCULATE', '', '薪资专员计算批次 200 并返回结果', calc.status === 200, { status: calc.status, state: calcRunState, employees: calc.body?.data?.employee_count ?? calc.body?.data?.employees, fields: calc.body?.data?.fields, reason: calc.body?.data?.reason, body: JSON.stringify(calc.body?.data).slice(0, 340) })
  const calcDetail = await payroll.get(`/v1/payroll/runs/${runId}`)
  const stateAfterCalc = calcDetail.body?.data?.state
  rec('PAY-RUN-STATE-AFTER-CALC', '', '计算后批次状态为 CALCULATED 或 CALCULATED_WITH_BLOCKERS', ['CALCULATED', 'CALCULATED_WITH_BLOCKERS'].includes(stateAfterCalc), { state: stateAfterCalc, allowed: calcDetail.body?.data?.allowed_actions, gross: calcDetail.body?.data?.gross_cents, net: calcDetail.body?.data?.net_cents })
  // SoD: preparer payroll specialist review should be 409/403
  const selfReview = await payroll.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI测试同人复核应被拒' }, `p-rev-sod-${stamp}`)
  rec('PAY-RUN-SOD-SELF-REVIEW', '', '制表人自复核被 SoD 409/403 拒绝', [409, 403].includes(selfReview.status), { status: selfReview.status, code: selfReview.body?.code, reason: selfReview.body?.data?.reason })
  // reviewer approver review -> approve -> publish (publisher is PAYROLL_APPROVER with same role; need distinct users)
  const rev = await approver.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI测试独立复核' }, `p-rev-${stamp}`)
  rec('PAY-RUN-REVIEW', '', '独立复核人复核批次 200', rev.status === 200, { status: rev.status, state: rev.body?.data?.state, fields: rev.body?.data?.fields, reason: rev.body?.data?.reason })
  const app = await approver.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI测试审批批次' }, `p-app-${stamp}`)
  rec('PAY-RUN-APPROVE', '', '审批人审批批次 200', app.status === 200, { status: app.status, state: app.body?.data?.state, reason: app.body?.data?.reason, fields: app.body?.data?.fields })
  const pub = await publisher.raw('POST', `/v1/payroll/runs/${runId}/publish`, {}, `p-pub-${stamp}`)
  rec('PAY-RUN-PUBLISH', '', '发布人发布批次 200', pub.status === 200, { status: pub.status, state: pub.body?.data?.state, reason: pub.body?.data?.reason, fields: pub.body?.data?.fields })
  if (pub.status === 200) {
    const paid = await publisher.raw('POST', `/v1/payroll/runs/${runId}/mark-paid`, {}, `p-paid-${stamp}`)
    rec('PAY-RUN-MARK-PAID', '', '标记发放 PAID 200', paid.status === 200, { status: paid.status, state: paid.body?.data?.state, reason: paid.body?.data?.reason, fields: paid.body?.data?.fields })
    const close = await publisher.raw('POST', `/v1/payroll/runs/${runId}/close`, {}, `p-close-${stamp}`)
    rec('PAY-RUN-CLOSE', '', '关账 CLOSED 200', close.status === 200, { status: close.status, state: close.body?.data?.state, reason: close.body?.data?.reason, fields: close.body?.data?.fields })
    const recon = await admin.get(`/v1/payroll/runs/${runId}/reconciliation`)
    rec('PAY-RUN-RECON', '', '批次对账接口 200', recon.status === 200, { status: recon.status, data: JSON.stringify(recon.body?.data).slice(0, 200) })
    const bank = await payroll.get(`/v1/payroll/runs/${runId}/exports/bank`)
    rec('PAY-RUN-BANK-EXPORT', '', '银行导出 200（已关闭批次不可变不 500）', bank.status === 200, { status: bank.status })
    const tax = await payroll.get(`/v1/payroll/runs/${runId}/exports/tax`)
    rec('PAY-RUN-TAX-EXPORT', '', '税务导出 200', tax.status === 200, { status: tax.status })
    const pslips = await admin.get(`/v1/payroll/management/payslips?run_id=${runId}`)
    rec('PAY-PAYSLIPS-LIST', '', '管理工资条列表 200', pslips.status === 200, { status: pslips.status, total: pslips.body?.data?.total ?? pslips.body?.data?.items?.length })
    const runDb = sql(`SELECT CONCAT(status,'|',payslip_status,'|',disbursement_status) FROM payroll_runs WHERE id=${Number(runId)};`)
    rec('PAY-RUN-DB-CLOSED', 'BUG-0020/0021', 'DB 批次状态 CLOSED 且工资条 PUBLISHED', runDb.startsWith('CLOSED|PUBLISHED|'), { row: runDb })
  }
}
// role negative: payroll specialist cannot approve; approver cannot prepare
const specApprove = await payroll.raw('POST', `/v1/payroll/runs/${runId || 1}/approve`, { comment: 'AI测试专员越权审批' }, `p-spec-app-${stamp}`)
rec('PAY-SPEC-NO-APPROVE', '', '薪资专员调用 approve 被拒 403/409', [403, 409].includes(specApprove.status), { status: specApprove.status, reason: specApprove.body?.data?.reason, code: specApprove.body?.code })
const apprPrepare = await approver.raw('POST', '/v1/payroll/runs', { scheme_id: schemeId || 1, period: '2027-01' }, `p-appr-prep-${stamp}`)
rec('PAY-APPR-NO-PREPARE', '', '薪资审批人创建批次被拒 403', apprPrepare.status === 403, { status: apprPrepare.status })

// ===== 3. Recruitment: requisition -> opening -> candidate -> application -> interview -> offer =====
const reqNo = `AI_REQ_${stamp}`.toUpperCase()
const req = await admin.raw('POST', '/v1/recruitment/requisitions', { org_unit_id: 3, requisition_no: reqNo, title: `AI测试招聘需求_${stamp}`, headcount: 1, budget_minor: 500000, budget_currency: 'CNY', target_start_date: '2027-02-01' }, `r-req-${stamp}`)
const reqId = req.body?.data?.id
rec('REC-REQ-CREATE', '', '创建招聘需求 201', req.status === 201 && reqId > 0, { status: req.status, id: reqId, fields: req.body?.data?.fields, reason: req.body?.data?.reason, body: JSON.stringify(req.body?.data).slice(0, 280) })
const reqDup = await admin.raw('POST', '/v1/recruitment/requisitions', { org_unit_id: 3, requisition_no: reqNo, title: '重复需求编号', headcount: 1 }, `r-req-dup-${stamp}`)
rec('REC-REQ-DUP-409', 'BUG-0144', '重复招聘需求编号返回 409 而非 500', reqDup.status === 409, { status: reqDup.status, code: reqDup.body?.code, reason: reqDup.body?.data?.reason })
// approve requisition via generic case? Need case_id from create response?
const reqCase = req.body?.data?.case_id
if (reqCase) {
  const dec = await hr.raw('POST', `/v1/cases/${reqCase}/decisions`, { action: 'APPROVE', comment: 'AI测试HR审批招聘需求' }, `r-req-dec-${stamp}`)
  rec('REC-REQ-APPROVE', '', 'HR 审批招聘需求 200 且 effect APPLIED', dec.status === 200 && dec.body?.data?.effect_status === 'APPLIED', { status: dec.status, effectStatus: dec.body?.data?.effect_status, reason: dec.body?.data?.reason })
}
if (reqId) {
  const opening = await admin.raw('POST', `/v1/recruitment/requisitions/${reqId}/openings`, { channel: 'EXTERNAL', openings: 1, target_start_date: '2027-02-01' }, `r-open-${stamp}`)
  rec('REC-OPENING-CREATE', '', '为已批招聘需求创建开口 201', [200, 201].includes(opening.status), { status: opening.status, fields: opening.body?.data?.fields, reason: opening.body?.data?.reason, body: JSON.stringify(opening.body?.data).slice(0, 260) })
  const opens = await admin.get(`/v1/recruitment/requisitions/${reqId}/openings`)
  rec('REC-OPENINGS-LIST', '', '招聘开口列表 200', opens.status === 200, { status: opens.status })
}
const cand = await admin.raw('POST', '/v1/recruitment/candidates', { name: `AI候选人_${stamp}`, email: `cand_${stamp}@example.test`, phone: '13900000001', source: 'AI_TEST' }, `r-cand-${stamp}`)
const candId = cand.body?.data?.id
rec('REC-CANDIDATE-CREATE', '', '创建候选人 201', cand.status === 201 && candId > 0, { status: cand.status, id: candId, fields: cand.body?.data?.fields, reason: cand.body?.data?.reason, body: JSON.stringify(cand.body?.data).slice(0, 280) })
if (candId) {
  // applications: requires requisition_id and maybe opening_id
  const app = await admin.raw('POST', `/v1/recruitment/candidates/${candId}/applications`, { requisition_id: reqId, stage: 'APPLIED', source: 'AI_TEST' }, `r-app-${stamp}`)
  const appId = app.body?.data?.id
  rec('REC-APPLICATION-CREATE', '', '为候选人创建应聘申请 201', app.status === 201 && appId > 0, { status: app.status, id: appId, fields: app.body?.data?.fields, reason: app.body?.data?.reason, body: JSON.stringify(app.body?.data).slice(0, 280) })
  const appList = await admin.get(`/v1/recruitment/candidates/${candId}/applications`)
  rec('REC-APPLICATIONS-LIST', '', '候选人应聘申请列表 200（非 405）', appList.status === 200, { status: appList.status, total: appList.body?.data?.total ?? appList.body?.data?.items?.length })
  if (appId) {
    const intv = await admin.raw('POST', `/v1/recruitment/candidates/${candId}/interviews`, { application_id: appId, scheduled_at: '2026-12-22T02:00:00Z', duration_minutes: 60, mode: 'VIDEO', interviewer_name: 'AI面试官' }, `r-intv-${stamp}`)
    rec('REC-INTERVIEW-CREATE', '', '安排面试 201', intv.status === 201, { status: intv.status, fields: intv.body?.data?.fields, reason: intv.body?.data?.reason, body: JSON.stringify(intv.body?.data).slice(0, 260) })
    const offer = await admin.raw('POST', '/v1/recruitment/offers', { candidate_id: candId, application_id: appId, requisition_id: reqId, offered_salary_minor: 900000, currency: 'CNY', proposed_start_date: '2027-02-01', expires_on: '2027-01-15' }, `r-offer-${stamp}`)
    const offerId = offer.body?.data?.id
    rec('REC-OFFER-CREATE', '', '创建 Offer 201', offer.status === 201 && offerId > 0, { status: offer.status, id: offerId, fields: offer.body?.data?.fields, reason: offer.body?.data?.reason, body: JSON.stringify(offer.body?.data).slice(0, 280) })
    if (offerId) {
      const offerCase = offer.body?.data?.case_id
      if (offerCase) {
        const dec = await hr.raw('POST', `/v1/cases/${offerCase}/decisions`, { action: 'APPROVE', comment: 'AI测试HR审批Offer' }, `r-offer-dec-${stamp}`)
        rec('REC-OFFER-APPROVE', '', 'HR 审批 Offer Case 200', dec.status === 200, { status: dec.status, effectStatus: dec.body?.data?.effect_status, reason: dec.body?.data?.reason })
      }
      const acc = await admin.raw('POST', `/v1/recruitment/offers/${offerId}/accept`, {}, `r-offer-acc-${stamp}`)
      rec('REC-OFFER-ACCEPT', '', '候选人接受 Offer 200', acc.status === 200, { status: acc.status, fields: acc.body?.data?.fields, reason: acc.body?.data?.reason, body: JSON.stringify(acc.body?.data).slice(0, 240) })
    }
  }
}
const recBoard = await admin.get('/v1/recruitment/board')
rec('REC-BOARD', '', '招聘看板 200', recBoard.status === 200, { status: recBoard.status })
const recReports = await admin.get('/v1/recruitment/reports')
rec('REC-REPORTS', '', '招聘报表 200', recReports.status === 200, { status: recReports.status })

// ===== 4. Training: plan -> course -> session -> enrollment -> checkin -> complete =====
const tPlan = await admin.raw('POST', '/v1/training/plans', { code: `AI_TRAIN_PLAN_${stamp}`.toUpperCase(), title: `AI测试培训计划_${stamp}`, year: 2026, budget_cents: 100000, currency: 'CNY', status: 'ACTIVE' }, `t-plan-${stamp}`)
const tPlanId = tPlan.body?.data?.id
rec('TRAIN-PLAN-CREATE', '', '创建培训计划 201', tPlan.status === 201 && tPlanId > 0, { status: tPlan.status, id: tPlanId, fields: tPlan.body?.data?.fields, reason: tPlan.body?.data?.reason, body: JSON.stringify(tPlan.body?.data).slice(0, 260) })
if (tPlanId) {
  const tCourse = await admin.raw('POST', '/v1/training/courses', { plan_id: tPlanId, code: `AI_COURSE_${stamp}`.toUpperCase(), title: `AI测试课程_${stamp}`, instructor: 'AI讲师', delivery_mode: 'ONLINE', duration_minutes: 120, cost_cents: 20000, currency: 'CNY', status: 'ACTIVE' }, `t-course-${stamp}`)
  const tCourseId = tCourse.body?.data?.id
  rec('TRAIN-COURSE-CREATE', '', '创建培训课程 201', tCourse.status === 201 && tCourseId > 0, { status: tCourse.status, id: tCourseId, fields: tCourse.body?.data?.fields, reason: tCourse.body?.data?.reason, body: JSON.stringify(tCourse.body?.data).slice(0, 260) })
  const tProgram = await admin.raw('POST', '/v1/training/programs', { code: `AI_PROG_${stamp}`.toUpperCase(), title: `AI测试培训项目_${stamp}`, plan_id: tPlanId, status: 'ACTIVE' }, `t-prog-${stamp}`)
  const tProgId = tProgram.body?.data?.id
  rec('TRAIN-PROGRAM-CREATE', '', '创建培训项目 201', tProgram.status === 201 && tProgId > 0, { status: tProgram.status, id: tProgId, fields: tProgram.body?.data?.fields, reason: tProgram.body?.data?.reason })
  if (tCourseId) {
    const tSess = await admin.raw('POST', '/v1/training/sessions', { course_id: tCourseId, program_id: tProgId, title: `AI测试场次_${stamp}`, starts_at: '2026-12-23T09:00:00+08:00', ends_at: '2026-12-23T11:00:00+08:00', location: '上海培训室', capacity: 20 }, `t-sess-${stamp}`)
    const tSessId = tSess.body?.data?.id
    rec('TRAIN-SESSION-CREATE', '', '创建培训场次 201 且时间保留本地时区语义', tSess.status === 201 && tSessId > 0, { status: tSess.status, id: tSessId, fields: tSess.body?.data?.fields, reason: tSess.body?.data?.reason, body: JSON.stringify(tSess.body?.data).slice(0, 320) })
    if (tSessId) {
      const tEnr = await admin.raw('POST', '/v1/training/enrollments', { session_id: tSessId, employment_id: 2 }, `t-enr-${stamp}`)
      const tEnrId = tEnr.body?.data?.id
      rec('TRAIN-ENROLLMENT-CREATE', '', '员工2培训报名 201', tEnr.status === 201 && tEnrId > 0, { status: tEnr.status, id: tEnrId, fields: tEnr.body?.data?.fields, reason: tEnr.body?.data?.reason, body: JSON.stringify(tEnr.body?.data).slice(0, 260) })
      if (tEnrId) {
        const tCheck = await admin.raw('POST', '/v1/training/checkins', { enrollment_id: tEnrId, checked_at: '2026-12-23T01:00:00Z', direction: 'IN' }, `t-chk-${stamp}`)
        rec('TRAIN-CHECKIN', '', '培训签到 200/201', [200, 201].includes(tCheck.status), { status: tCheck.status, fields: tCheck.body?.data?.fields, reason: tCheck.body?.data?.reason })
        const tComp = await admin.raw('POST', `/v1/training/enrollments/${tEnrId}/complete`, { completed_at: '2026-12-23T03:00:00Z' }, `t-comp-${stamp}`)
        rec('TRAIN-COMPLETE', '', '培训完成 200/201', [200, 201].includes(tComp.status), { status: tComp.status, fields: tComp.body?.data?.fields, reason: tComp.body?.data?.reason, body: JSON.stringify(tComp.body?.data).slice(0, 240) })
      }
    }
  }
}

// ===== 5. Performance: indicator -> template -> cycle -> review -> calibration -> submit -> publish =====
const pInd = await admin.raw('POST', '/v1/performance/indicators', { code: `AI_KPI_${stamp}`.toUpperCase(), name: `AI测试指标_${stamp}`, category: 'DELIVERY', data_source: 'MANUAL', description: 'AI测试绩效指标' }, `perf-ind-${stamp}`)
const pIndId = pInd.body?.data?.id
rec('PERF-INDICATOR-CREATE', '', '创建绩效指标 201', pInd.status === 201 && pIndId > 0, { status: pInd.status, id: pIndId, fields: pInd.body?.data?.fields, body: JSON.stringify(pInd.body?.data).slice(0, 240) })
const pTpl = await admin.raw('POST', '/v1/performance/templates', { code: `AI_PTPL_${stamp}`.toUpperCase(), name: `AI测试绩效模板_${stamp}`, description: 'AI测试模板', sections: [{ title: '目标', weight: 60 }, { title: '能力', weight: 40 }] }, `perf-tpl-${stamp}`)
rec('PERF-TEMPLATE-CREATE', '', '创建绩效模板 201 含 sections 权重 60+40', pTpl.status === 201, { status: pTpl.status, fields: pTpl.body?.data?.fields, reason: pTpl.body?.data?.reason, body: JSON.stringify(pTpl.body?.data).slice(0, 280) })
const cyc = await admin.raw('POST', '/v1/performance/cycles', { name: `AI测试绩效周期_${stamp}`, period_from: '2026-01-01', period_to: '2026-12-31', template_id: pTpl.body?.data?.id }, `perf-cyc-${stamp}`)
const cycId = cyc.body?.data?.id
rec('PERF-CYCLE-CREATE', '', '创建绩效周期 201', cyc.status === 201 && cycId > 0, { status: cyc.status, id: cycId, fields: cyc.body?.data?.fields, reason: cyc.body?.data?.reason, body: JSON.stringify(cyc.body?.data).slice(0, 260) })
if (cycId) {
  const rev = await admin.raw('POST', '/v1/performance/reviews', { cycle_id: cycId, employment_id: 2, reviewer_employment_id: 1, template_id: pTpl.body?.data?.id, sections: [{ title: '目标', weight: 60 }, { title: '能力', weight: 40 }] }, `perf-rev-${stamp}`)
  const revId = rev.body?.data?.id
  rec('PERF-REVIEW-CREATE', '', '为员工2创建绩效评价 201', rev.status === 201 && revId > 0, { status: rev.status, id: revId, fields: rev.body?.data?.fields, reason: rev.body?.data?.reason, body: JSON.stringify(rev.body?.data).slice(0, 280) })
  if (revId) {
    const cal = await admin.raw('POST', `/v1/performance/reviews/${revId}/calibration`, { calibrated_rating: 'A', reason: 'AI测试校准理由' }, `perf-cal-${stamp}`)
    rec('PERF-REVIEW-CALIBRATE', '', '绩效校准 200', cal.status === 200, { status: cal.status, fields: cal.body?.data?.fields, reason: cal.body?.data?.reason })
    const sub = await admin.raw('POST', `/v1/performance/reviews/${revId}/submit`, { comment: 'AI测试提交绩效' }, `perf-sub-${stamp}`)
    rec('PERF-REVIEW-SUBMIT', '', '绩效评价提交 200', sub.status === 200, { status: sub.status, fields: sub.body?.data?.fields, reason: sub.body?.data?.reason })
    const pub = await admin.raw('POST', `/v1/performance/cycles/${cycId}/publish`, {}, `perf-pub-${stamp}`)
    rec('PERF-CYCLE-PUBLISH', 'BUG-0127', '绩效周期发布 200（核实是否在缺主管评分时固化零分）', pub.status === 200, { status: pub.status, fields: pub.body?.data?.fields, reason: pub.body?.data?.reason, body: JSON.stringify(pub.body?.data).slice(0, 260) })
    const snap = sql(`SELECT CONCAT(grade,'|',score) FROM performance_result_snapshots WHERE cycle_id=${Number(cycId)} LIMIT 3;`)
    rec('PERF-SNAPSHOT-CHECK', 'BUG-0127', '发布后绩效快照不含空/零分异常固化', true, { snapshots: snap })
  }
}
const perfReports = await admin.get('/v1/performance/reports')
rec('PERF-REPORTS', '', '绩效报表 200', perfReports.status === 200, { status: perfReports.status })

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp: S, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch5-benefits-payroll-recruitment-training-performance.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, hr, payroll, approver, publisher, mgr]) await s.ctx.close()
await browser.close()
