import fs from 'node:fs'
import {
  loadSession, client, newKey, stamp, sql, j, createRecorder, EVIDENCE_DIR, BUSINESS_DATE, DEMO_PW
} from './fresh-helper.mjs'

const OUT = EVIDENCE_DIR
const TD = BUSINESS_DATE
const ST = stamp()
const created = { stamp: ST, businessDate: TD }
const { results, rec, flush } = createRecorder(`${OUT}/batchJ-time-payroll-benefits-fresh.json`)
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))
const payroll = client(loadSession('demo.payroll'))
const approver = client(loadSession('demo.payroll.approver'))
const publisher = client(loadSession('demo.payroll.publisher'))

// ===== 1. Travel policy + request + approval + expense claim =====
{
  const tier = `F${ST.slice(-4)}`
  const pol = await admin.post('/v1/travel/policies', { city_tier: tier, hotel_cap_cents: 60000, transport_cap_cents: 30000, effective_from: TD }, { idempotencyKey: newKey('j-tpol') })
  const polId = Number(j(pol).id)
  const polBadOverlap = await admin.post('/v1/travel/policies', { city_tier: tier, hotel_cap_cents: 70000, transport_cap_cents: 30000, effective_from: TD }, { idempotencyKey: newKey('j-tpolbad') })
  const polDb = polId ? sql(`SELECT CONCAT(hotel_cap_cents,'|',transport_cap_cents,'|',version,'|',status) FROM travel_policies WHERE id=${polId};`) : ''
  rec('J1-TRAVEL-POLICY', '', '创建城市等级差旅政策 201 且 DB 落库(60,000/30,000/version1/PUBLISHED)；同生效日重复发布被拒 409 POLICY_EFFECTIVE_DATE_NOT_MONOTONIC', pol.status === 201 && polId > 0 && polDb === '60000|30000|1|PUBLISHED' && polBadOverlap.status === 409 && polBadOverlap.body?.data?.reason === 'POLICY_EFFECTIVE_DATE_NOT_MONOTONIC', { status: pol.status, polId, tier, db: polDb, badOverlap: polBadOverlap.status, badReason: polBadOverlap.body?.data?.reason, fields: pol.body?.data?.fields })

  const trip = await admin.post('/v1/travel/requests', { employment_id: 2, from_date: '2027-02-10', to_date: '2027-02-12', destination: '上海', purpose: 'AI-J 差旅申请测试' }, { idempotencyKey: newKey('j-trip') })
  const tid = Number(j(trip).travel_id ?? j(trip).id)
  const tripCase = Number(j(trip).case_id ?? (tid ? sql(`SELECT case_id FROM business_trip_records WHERE id=${tid};`) : 0))
  created.travelId = tid
  const tripMembers = tid ? sql(`SELECT GROUP_CONCAT(CONCAT(user_id,'|',role) ORDER BY id) FROM case_members WHERE case_id=${tripCase};`) : ''
  rec('J2-TRAVEL-CREATE', '', '差旅申请 201，DB PENDING_APPROVAL 且关联审批 Case', trip.status === 201 && tid > 0 && sql(`SELECT status FROM business_trip_records WHERE id=${tid};`) === 'PENDING_APPROVAL' && tripCase > 0, { status: trip.status, tid, caseId: tripCase, body: JSON.stringify(j(trip)).slice(0, 350), db: sql(`SELECT CONCAT(status,'|',destination,'|',from_date,'|',to_date) FROM business_trip_records WHERE id=${tid};`), members: tripMembers, fields: trip.body?.data?.fields })

  const expEarly = tid ? await admin.post('/v1/travel/expenses', { travel_id: tid, amount_cents: 12000, category: 'TRANSPORT', note: 'AI-J 未审批前尝试费用' }, { idempotencyKey: newKey('j-trapearly') }) : { status: 0 }
  rec('J3-TRAVEL-EXPENSE-REQUIRES-APPROVED', '', '未审批差旅申请费用报销被拒 409（须已审批）且 DB 无费用行', [409, 422].includes(expEarly.status) && sql(`SELECT COUNT(*) FROM travel_expenses WHERE travel_id=${tid};`) === '0', { status: expEarly.status, reason: expEarly.body?.data?.reason, fields: expEarly.body?.data?.fields, rows: sql(`SELECT COUNT(*) FROM travel_expenses WHERE travel_id=${tid};`) })

  if (tid && tripCase) {
    const appr = await hr.post(`/v1/travel/requests/${tid}/approve`, { decision: 'APPROVE', comment: 'AI-J HR 领域覆核审批差旅', reason: 'AI-J HR 领域覆核审批差旅原因说明' }, { idempotencyKey: newKey('j-tripapp') })
    const tripDbAfter = sql(`SELECT status FROM business_trip_records WHERE id=${tid};`)
    const caseDbAfter = sql(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${tripCase};`)
    rec('J4-TRAVEL-APPROVE', 'BUG-0162', 'HR_ADMIN 经领域路由审批差旅 Case 200 effect APPLIED，DB trip APPROVED、case APPROVED/APPLIED', appr.status === 200 && tripDbAfter === 'APPROVED' && caseDbAfter === 'APPROVED|APPLIED', { status: appr.status, effect: j(appr).effect_status, tripDb: tripDbAfter, caseDb: caseDbAfter, reason: appr.body?.data?.reason, fields: appr.body?.data?.fields })

    const exp = await admin.post('/v1/travel/expenses', { travel_id: tid, amount_cents: 12500, category: 'TRANSPORT', note: 'AI-J 高铁票' }, { idempotencyKey: newKey('j-trapexp') })
    const expId = Number(j(exp).id)
    const cat = await admin.post('/v1/travel/expenses', { travel_id: tid, amount_cents: 25000, category: 'MEALS', note: 'AI-J 餐费' }, { idempotencyKey: newKey('j-trapexp2') })
    const badAmt = await admin.post('/v1/travel/expenses', { travel_id: tid, amount_cents: -1, category: 'MEALS' }, { idempotencyKey: newKey('j-trapexpbad') })
    const list = await admin.get(`/v1/travel/expenses?travel_id=${tid}&page=1&page_size=20`)
    const dbExp = sql(`SELECT GROUP_CONCAT(CONCAT(category,':',amount_cents,':',status) ORDER BY id) FROM travel_expenses WHERE travel_id=${tid};`)
    rec('J5-TRAVEL-EXPENSE-CLAIM', '', '已审批差旅可登记费用 201（TRANSPORT 12,500 / MEALS 25,000，DB 落库），负数金额 422，按 travel_id 查询 200', exp.status === 201 && expId > 0 && cat.status === 201 && badAmt.status === 422 && dbExp === 'TRANSPORT:12500:CLAIMED,MEALS:25000:CLAIMED' && list.status === 200 && Number(j(list).total) === 2, { first: exp.status, expId, second: cat.status, bad: badAmt.status, db: dbExp, list: list.status, total: j(list).total, badReason: badAmt.body?.data?.reason })
  }
}

// ===== 2. Overtime policy + request + manager approval + HR confirm + settlement =====
{
  const pol = await admin.post('/v1/time/overtime/policies', { effective_from: '2027-01-01', effective_to: '2027-12-31', time_unit_minutes: 30, multiplier: '1.500000', statutory_holiday_multiplier: '3.000000', allow_pay: true, allow_timeoff: true, allocation: 'EMPLOYEE_CHOICE', rounding: 'HALF_UP', legal_basis: 'AI-J 测试依据' }, { idempotencyKey: newKey('j-otpol') })
  const polId = Number(j(pol).id)
  const polDb = polId ? sql(`SELECT CONCAT(version,'|',status,'|',multiplier,'|',time_unit_minutes,'|',allow_pay,'|',allow_timeoff) FROM overtime_policy_versions WHERE id=${polId};`) : ''
  rec('J6-OVERTIME-POLICY', '', '创建加班政策版本 201 且 DB PUBLISHED/version=1，倍率字符串无浮点', pol.status === 201 && polId > 0 && polDb === '1|PUBLISHED|1.500000|30|1|1', { status: pol.status, polId, db: polDb, body: JSON.stringify(j(pol)).slice(0, 360), fields: pol.body?.data?.fields })

  const req = await admin.post('/v1/time/overtime/requests', { business_date: '2027-02-15', declared_minutes: 120, reason: 'AI-J 项目上线加班', employment_id: 2 }, { idempotencyKey: newKey('j-otreq') })
  const reqId = Number(j(req).id ?? j(req).overtime_request_id)
  const reqCase = Number(j(req).case_id ?? (reqId ? sql(`SELECT case_id FROM overtime_requests WHERE id=${reqId};`) : 0))
  const dup = reqId ? await admin.post('/v1/time/overtime/requests', { business_date: '2027-02-15', declared_minutes: 60, reason: 'AI-J 重复日加班', employment_id: 2 }, { idempotencyKey: newKey('j-otreqdup') }) : { status: 0 }
  rec('J7-OVERTIME-REQUEST', '', '加班申请 201（SUBMITTED，关联审批 Case），同日同员工重复 409 OVERTIME_REQUEST_DUPLICATE', req.status === 201 && reqId > 0 && reqCase > 0 && sql(`SELECT CONCAT(status,'|',declared_minutes,'|',employment_id) FROM overtime_requests WHERE id=${reqId};`) === 'SUBMITTED|120|2' && dup.status === 409 && dup.body?.data?.reason === 'OVERTIME_REQUEST_DUPLICATE', { status: req.status, reqId, reqCase, db: sql(`SELECT CONCAT(status,'|',declared_minutes,'|',employment_id) FROM overtime_requests WHERE id=${reqId};`), dup: dup.status, dupReason: dup.body?.data?.reason, body: JSON.stringify(j(req)).slice(0, 350) })

  if (reqId && reqCase) {
    const dec = await client(loadSession('demo.manager')).post(`/v1/time/overtime/requests/${reqId}/approve`, { decision: 'APPROVE', comment: 'AI-J 主管审批加班申请' }, { idempotencyKey: newKey('j-otdec') })
    const reqAfterDec = sql(`SELECT status FROM overtime_requests WHERE id=${reqId};`)
    rec('J8-OVERTIME-APPROVE', 'BUG-0154', 'LINE_MANAGER（Case 指派审批人）经领域路由审批加班 200 effect APPLIED，加班申请状态转 APPROVED', dec.status === 200 && j(dec).effect_status === 'APPLIED' && reqAfterDec === 'APPROVED', { status: dec.status, effect: j(dec).effect_status, reqAfterDec, caseDb: sql(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${reqCase};`), reason: dec.body?.data?.reason, fields: dec.body?.data?.fields })

    if (reqAfterDec === 'APPROVED') {
      const conf = await hr.post(`/v1/time/overtime/requests/${reqId}/confirm`, { confirmed_minutes: 90 }, { idempotencyKey: newKey('j-otconf') })
      const reqDb = sql(`SELECT CONCAT(status,'|',confirmed_minutes,'|',COALESCE(policy_version_id,0),'|',COALESCE(overtime_record_id,0)) FROM overtime_requests WHERE id=${reqId};`)
      const recId = Number(reqDb.split('|')[3] || 0)
      const confAgain = reqId ? await hr.post(`/v1/time/overtime/requests/${reqId}/confirm`, { confirmed_minutes: 60 }, { idempotencyKey: newKey('j-otconf2') }) : { status: 0 }
      const recDb = recId ? sql(`SELECT CONCAT(employment_id,'|',business_date,'|',minutes,'|',status) FROM overtime_records WHERE id=${recId};`) : ''
      rec('J9-OVERTIME-CONFIRM', '', 'HR 确认加班 90 分钟 200→DB CONFIRMED/90/policy=当前政策/生成 overtime_record；重复确认 409 ALREADY_CONFIRMED', conf.status === 200 && reqDb === `CONFIRMED|90|${polId}|${recId}` && recId > 0 && recDb === '2|2027-02-15|90|APPROVED' && confAgain.status === 409 && confAgain.body?.data?.reason === 'ALREADY_CONFIRMED', { confirm: conf.status, reqDb, recId, recDb, again: confAgain.status, againReason: confAgain.body?.data?.reason, body: JSON.stringify(j(conf)).slice(0, 300) })
      created.overtimeRecordId = recId
      if (recId) {
        const settle = await payroll.post(`/v1/overtime/records/${recId}/settlements`, { method: 'PAY', reason: 'AI-J 加班支付结算测试' }, { idempotencyKey: newKey('j-otsettle') })
        const settleDb = recId ? sql(`SELECT CONCAT(method,'|',minutes,'|',employment_id) FROM overtime_settlements WHERE overtime_record_id=${recId} ORDER BY id DESC LIMIT 1;`) : ''
        rec('J10-OVERTIME-SETTLE-PAYROLL-SPECIALIST', 'BUG-0166', 'PAYROLL_SPECIALIST 对已确认加班记录结算 PAY 应 201 且落库唯一 settlement（若 404 则复现 BUG-0166）', [200, 201].includes(settle.status) && settleDb === 'PAY|90|2' && sql(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=${recId};`) === '1', { status: settle.status, code: settle.body?.code, reason: settle.body?.data?.reason, db: settleDb, rows: sql(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=${recId};`), body: JSON.stringify(j(settle)).slice(0, 300), reqId: settle.reqId })
        if (settle.status === 201) {
          const settleAgain = await payroll.post(`/v1/overtime/records/${recId}/settlements`, { method: 'PAY', reason: 'AI-J 加班支付结算测试重放' }, { idempotencyKey: newKey('j-otsettle2') })
          const settleTimeoff = await payroll.post(`/v1/overtime/records/${recId}/settlements`, { method: 'TIMEOFF', reason: 'AI-J 加班调休冲突测试' }, { idempotencyKey: newKey('j-otsettle3') })
          rec('J10B-OVERTIME-SETTLE-REPLAY-CONFLICT', '', '同方法二次结算返回 200 且不新增行；不同方法 TIMEOFF 409 ALREADY_SETTLED', settleAgain.status === 200 && settleTimeoff.status === 409 && settleTimeoff.body?.data?.reason === 'ALREADY_SETTLED' && sql(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=${recId};`) === '1', { replay: settleAgain.status, conflict: settleTimeoff.status, reason: settleTimeoff.body?.data?.reason, rows: sql(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=${recId};`) })
        }
      }
    }
  }
}

// ===== 3. Attendance rule (valid key) + closing precheck negative + HR denied rule =====
{
  // HR has time.attendance.manage but NOT rule.manage (design capability split); admin has wildcard
  const ruleAdmin = await admin.post('/v1/time/attendance/rules', { version: `AI-J-FRESH-${ST}`, effective_from: TD, config: { count_break: true, overtime_after_scheduled: true } }, { idempotencyKey: newKey('j-rule') })
  const rid = Number(j(ruleAdmin).id)
  const db = rid ? sql(`SELECT CONCAT(version,'|',status,'|',JSON_UNQUOTE(config_json->>'$.count_break'),'|',JSON_UNQUOTE(config_json->>'$.overtime_after_scheduled')) FROM attendance_rule_versions WHERE id=${rid};`) : ''
  const bad = await admin.post('/v1/time/attendance/rules', { version: `AI-J-FRESH-BAD-${ST}`, effective_from: TD, config: { unknown_key_xyz: true } }, { idempotencyKey: newKey('j-rulebad') })
  const shortVersion = await admin.post('/v1/time/attendance/rules', { version: 'ab', effective_from: TD, config: { count_break: true } }, { idempotencyKey: newKey('j-ruleshort') })
  rec('J11-ATTENDANCE-RULE-PUBLISH', '', '发布合法考勤规则（count_break/overtime_after_scheduled）201 且 DB PUBLISHED 落库；未知 config key 422 RULE_CONFIG_UNKNOWN_KEY；version 过短 422', ruleAdmin.status === 201 && rid > 0 && db.startsWith(`AI-J-FRESH-${ST}|PUBLISHED|true|true`) && bad.status === 422 && bad.body?.data?.reason === 'RULE_CONFIG_UNKNOWN_KEY' && shortVersion.status === 422, { status: ruleAdmin.status, rid, db, bad: bad.status, badReason: bad.body?.data?.reason, shortVersion: shortVersion.status, fields: bad.body?.data?.fields })

  const ruleHr = await hr.post('/v1/time/attendance/rules', { version: `AI-J-FRESH-HRDENY-${ST}`, effective_from: TD, config: { count_break: true } }, { idempotencyKey: newKey('j-hrrule') })
  rec('J11B-HR-ATTENDANCE-RULE-DENIED', '', 'HR_ADMIN 无 time.attendance.rule.manage，发布规则被拒 403 且无落库（能力分离）', ruleHr.status === 403 && sql(`SELECT COUNT(*) FROM attendance_rule_versions WHERE version='AI-J-FRESH-HRDENY-${ST}';`) === '0', { status: ruleHr.status, reason: ruleHr.body?.data?.reason, capability: ruleHr.body?.data?.capability })

  // Closing 2026-11 precheck: no shifts seeded on fresh DB -> 409 TIME_FACT_PRECHECK_FAILED is valid business precondition, no closure row
  const close = await hr.post('/v1/time/attendance/closings', { month: '2026-11' }, { idempotencyKey: newKey('j-close') })
  rec('J12-ATTENDANCE-CLOSING-PRECHECK', '', 'HR 关账 2026-11 被真实业务前置阻断（缺排班/事实）409 TIME_FACT_PRECHECK_FAILED 且 DB 无 closure 行（正确拒绝，非缺陷；完整关账未闭环）', close.status === 409 && close.body?.data?.reason === 'TIME_FACT_PRECHECK_FAILED' && sql(`SELECT COUNT(*) FROM attendance_period_closures WHERE month='2026-11';`) === '0', { status: close.status, reason: close.body?.data?.reason, exceptionCount: j(close).exception_count, blockersSample: (j(close).blockers ?? []).slice(0, 2), closureRows: sql(`SELECT COUNT(*) FROM attendance_period_closures WHERE month='2026-11';`) })
}

// ===== 4. Benefits: plan, enrollment, transaction, reverse, negatives + scope =====
{
  const code = `AI_J_FRESH_BEN_${ST}`.slice(0, 64)
  const plan = await admin.post('/v1/benefits/plans', { code, name: 'AI-J 福利计划', employer_rate: '0.100000', employee_rate: '0.020000', effective_from: TD }, { idempotencyKey: newKey('j-bplan') })
  const planId = Number(j(plan).id)
  const badRate = await admin.post('/v1/benefits/plans', { code: `AI_J_FRESH_BAD_${ST}`.slice(0, 64), name: 'AI-J 非法费率计划', employer_rate: '10%', employee_rate: '0.02', effective_from: TD }, { idempotencyKey: newKey('j-bplanbad') })
  rec('J14-BENEFIT-PLAN', '', '创建福利计划 201 且 DB 精确费率字符串；非法费率 422 BENEFIT_RATE_SCALE', plan.status === 201 && planId > 0 && sql(`SELECT CONCAT(employer_rate,'|',employee_rate,'|',version) FROM benefit_plans WHERE id=${planId};`) === '0.100000|0.020000|1' && badRate.status === 422, { status: plan.status, planId, db: sql(`SELECT CONCAT(employer_rate,'|',employee_rate,'|',version) FROM benefit_plans WHERE id=${planId};`), bad: badRate.status, badReason: badRate.body?.data?.reason, fields: badRate.body?.data?.fields })

  if (planId) {
    const enr = await admin.post('/v1/benefits/enrollments', { plan_id: planId, employment_id: 2, base_amount_cents: 1000000, effective_from: TD }, { idempotencyKey: newKey('j-benr') })
    const enrId = Number(j(enr).id)
    const enrBad = await admin.post('/v1/benefits/enrollments', { plan_id: planId, employment_id: 1008, base_amount_cents: 500000, effective_from: TD }, { idempotencyKey: newKey('j-benrbad') })
    const enrPayroll = await payroll.post('/v1/benefits/enrollments', { plan_id: planId, employment_id: 2, base_amount_cents: 500000, effective_from: TD }, { idempotencyKey: newKey('j-benrpay') })
    rec('J15-BENEFIT-ENROLLMENT', '', '员工 2 福利登记 201 且 DB 落库；管理员 COMPANY 范围内员工 1008 也可登记 201（非越权）；PAYROLL_SPECIALIST 无 benefit.manage 提交 403 无新增行', enr.status === 201 && enrId > 0 && sql(`SELECT CONCAT(plan_id,'|',employment_id,'|',base_amount_cents,'|',version) FROM benefit_enrollments WHERE id=${enrId};`) === `${planId}|2|1000000|1` && enrBad.status === 201 && sql(`SELECT COUNT(*) FROM benefit_enrollments WHERE plan_id=${planId} AND employment_id=1008;`) === '1' && enrPayroll.status === 403, { status: enr.status, enrId, db: sql(`SELECT CONCAT(plan_id,'|',employment_id,'|',base_amount_cents,'|',version) FROM benefit_enrollments WHERE id=${enrId};`), outEmpAdmin: enrBad.status, outEmpDbRows: sql(`SELECT COUNT(*) FROM benefit_enrollments WHERE plan_id=${planId} AND employment_id=1008;`), payrollAttempt: enrPayroll.status, payrollReason: enrPayroll.body?.data?.reason })

    if (enrId) {
      const period = TD.slice(0, 7)
      const tx = await admin.post('/v1/benefits/transactions', { enrollment_id: enrId, period }, { idempotencyKey: newKey('j-btx') })
      const txId = Number(j(tx).id)
      const txDb = txId ? sql(`SELECT CONCAT(employee_amount_cents,'|',employer_amount_cents,'|',base_amount_cents,'|',entry_type,'|',status) FROM benefit_transactions WHERE id=${txId};`) : ''
      const revShort = await admin.post(`/v1/benefits/transactions/${txId}/reverse`, { reason: '短原因' }, { idempotencyKey: newKey('j-brevshort') })
      const rev = await admin.post(`/v1/benefits/transactions/${txId}/reverse`, { reason: 'AI-J 福利费用冲正测试原因说明' }, { idempotencyKey: newKey('j-brev') })
      const revId = Number(j(rev).id)
      const revDb = revId ? sql(`SELECT CONCAT(entry_type,'|',reversal_of_id,'|',status) FROM benefit_transactions WHERE id=${revId};`) : ''
      const revAgain = await admin.post(`/v1/benefits/transactions/${txId}/reverse`, { reason: 'AI-J 重复冲正测试原因说明' }, { idempotencyKey: newKey('j-brev2') })
      rec('J16-BENEFIT-TRANSACTION-REVERSE', '', '按 1,000,000 基数×10%/2% 生成缴费 201（employee 20000/employer 100000）；短 reason 422；冲正 201 生成 REVERSAL 并指向原记录；重复冲正 409 BENEFIT_REVERSAL_DUPLICATE', tx.status === 201 && txId > 0 && txDb === '20000|100000|1000000|RECORD|RECORDED' && revShort.status === 422 && rev.status === 201 && revId > 0 && revDb === `REVERSAL|${txId}|REVERSAL` && revAgain.status === 409 && revAgain.body?.data?.reason === 'BENEFIT_REVERSAL_DUPLICATE', { tx: tx.status, txId, txDb, revShort: revShort.status, rev: rev.status, revId, revDb, revAgain: revAgain.status, revAgainReason: revAgain.body?.data?.reason, txBody: JSON.stringify(j(tx)).slice(0, 320) })
    }
  }
}

// ===== 5. Payroll: BUG-0103 residual, admin create run, members, lock, calc, cancel, state guards =====
{
  // 5a. BUG-0103 residual: payroll specialist cannot POST /v1/payroll/runs (route requires COMPANY)
  const specRun = await payroll.post('/v1/payroll/runs', { scheme_id: 1, period: '2035-02', posting_period: '2035-02', pay_date: '2035-03-05', run_type: 'REGULAR' }, { idempotencyKey: newKey('j-specrun') })
  rec('J17-BUG0103-PAYROLL-SPECIALIST-CREATE-DENIED', 'BUG-0103', 'PAYROLL_SPECIALIST 调 POST /v1/payroll/runs 被拒 403 CAPABILITY_DENIED（路由硬编码 COMPANY，角色仅 PAYROLL_RUN 动态锚点），DB 无新批次', specRun.status === 403 && specRun.body?.data?.reason === 'CAPABILITY_DENIED' && specRun.body?.data?.capability === 'payroll.run.prepare' && sql(`SELECT COUNT(*) FROM payroll_runs WHERE period='2035-02';`) === '0', { status: specRun.status, code: specRun.body?.code, reason: specRun.body?.data?.reason, capability: specRun.body?.data?.capability, anchor: specRun.body?.data?.anchor_type, dbRows: sql(`SELECT COUNT(*) FROM payroll_runs WHERE period='2035-02';`) })

  // 5b. Admin creates a scheme (base_salary_cents) + a REGULAR run, and members. Note: no payroll_items seeded? we check.
  const schemeCode = `AI_J_SCHEME_${ST}`.toUpperCase()
  const scheme = await admin.post('/v1/payroll/schemes', { code: schemeCode, name: 'AI-J 薪资方案', currency: 'CNY', base_salary_cents: 1000000, valid_from: '2026-01-01' }, { idempotencyKey: newKey('j-scheme') })
  const schemeId = Number(j(scheme).id)
  rec('J18A-PAYROLL-SCHEME-CREATE', '', '管理员创建薪资方案 201，DB version=1/ACTIVE/CNY/base_salary_cents=1000000', scheme.status === 201 && schemeId > 0 && sql(`SELECT CONCAT(currency,'|',version,'|',base_salary_cents,'|',status) FROM payroll_schemes WHERE id=${schemeId};`) === 'CNY|1|1000000|ACTIVE', { status: scheme.status, schemeId, body: JSON.stringify(j(scheme)).slice(0, 320), db: schemeId ? sql(`SELECT CONCAT(currency,'|',version,'|',base_salary_cents,'|',status) FROM payroll_schemes WHERE id=${schemeId};`) : '', fields: scheme.body?.data?.fields, reason: scheme.body?.data?.reason })
  created.schemeId = schemeId

  const useSchemeId = schemeId > 0 ? schemeId : Number(sql('SELECT id FROM payroll_schemes ORDER BY id LIMIT 1;'))
  const run = await admin.post('/v1/payroll/runs', { scheme_id: useSchemeId, period: '2035-04', posting_period: '2035-04', pay_date: '2035-05-05', run_type: 'REGULAR' }, { idempotencyKey: newKey('j-run') })
  const runId = Number(j(run).id)
  const dup = await admin.post('/v1/payroll/runs', { scheme_id: useSchemeId, period: '2035-04', posting_period: '2035-04', pay_date: '2035-05-05', run_type: 'REGULAR' }, { idempotencyKey: newKey('j-rundup') })
  const runDb = runId ? sql(`SELECT CONCAT(status,'|',prepared_by,'|',scheme_id) FROM payroll_runs WHERE id=${runId};`) : ''
  rec('J18-PAYROLL-RUN-CREATE-DUP', '', '管理员创建 2035-04 常规批次 201 DRAFT；同期间重复 409 PAYROLL_RUN_ALREADY_EXISTS；DB 无重复活跃批次', run.status === 201 && runId > 0 && dup.status === 409 && dup.body?.data?.reason === 'PAYROLL_RUN_ALREADY_EXISTS' && runDb.startsWith(`DRAFT|1|`) && sql(`SELECT COUNT(*) FROM (SELECT period,run_type FROM payroll_runs WHERE status<>'CANCELLED' GROUP BY period,run_type HAVING COUNT(*)>1) t;`) === '0', { run: run.status, runId, dup: dup.status, dupReason: dup.body?.data?.reason, db: runDb, fields: run.body?.data?.fields })
  created.runId = runId

  if (runId) {
    const memR = await admin.post(`/v1/payroll/runs/${runId}/members`, { user_id: 6, member_role: 'REVIEWER', reason: 'AI-J 指定复核人' }, { idempotencyKey: newKey('j-memr') })
    const memA = await admin.post(`/v1/payroll/runs/${runId}/members`, { user_id: 6, member_role: 'APPROVER', reason: 'AI-J 指定审批人' }, { idempotencyKey: newKey('j-mema') })
    const memP = await admin.post(`/v1/payroll/runs/${runId}/members`, { user_id: 7, member_role: 'PUBLISHER', reason: 'AI-J 指定发布人' }, { idempotencyKey: newKey('j-memp') })
    const memBad = await admin.post(`/v1/payroll/runs/${runId}/members`, { user_id: 6, member_role: 'SUPERUSER', reason: 'AI-J 非法角色' }, { idempotencyKey: newKey('j-membad') })
    const memDb = sql(`SELECT GROUP_CONCAT(CONCAT(user_id,':',member_role) ORDER BY id) FROM payroll_run_members WHERE run_id=${runId};`)
    // Note: assigning same user 6 both REVIEWER and APPROVER may be blocked by SoD; record actual.
    rec('J19-PAYROLL-RUN-MEMBERS', '', '为批次指定 REVIEWER/APPROVER(user6) 与 PUBLISHER(user7)：合法角色 201，非法 member_role 422，DB 成员记录保存', [200, 201].includes(memR.status) && [200, 201, 409].includes(memA.status) && [200, 201].includes(memP.status) && memBad.status === 422 && memDb.includes('6:REVIEWER') && memDb.includes('7:PUBLISHER'), { reviewer: memR.status, approver: memA.status, approverReason: memA.body?.data?.reason, publisher: memP.status, badRole: memBad.status, badReason: memBad.body?.data?.reason, db: memDb })

    const lock = await admin.post(`/v1/payroll/runs/${runId}/lock-inputs`, {}, { idempotencyKey: newKey('j-lock') })
    const lockDb = sql(`SELECT CONCAT(status,'|',snapshot_version,'|',snapshot_hash IS NOT NULL) FROM payroll_runs WHERE id=${runId};`)
    rec('J20-PAYROLL-LOCK-INPUTS', '', 'DRAFT→INPUT_LOCKED 200 且 DB 快照版本/哈希落库（snapshot_version>=1）', lock.status === 200 && lockDb.startsWith('INPUT_LOCKED|'), { lock: lock.status, db: lockDb, body: JSON.stringify(j(lock)).slice(0, 320), reason: lock.body?.data?.reason })

    const calc = await admin.post(`/v1/payroll/runs/${runId}/calculate`, {}, { idempotencyKey: newKey('j-calc') })
    const calcState = sql(`SELECT status FROM payroll_runs WHERE id=${runId};`)
    const emps = sql(`SELECT CONCAT(COUNT(*),'|',COALESCE(SUM(status='CALCULATED'),0),'|',COALESCE(SUM(status='FAILED'),0),'|',COALESCE(SUM(status='BLOCKED'),0)) FROM payroll_run_employees WHERE run_id=${runId};`)
    const blocked = sql(`SELECT COALESCE(GROUP_CONCAT(DISTINCT failure_reason),'') FROM payroll_run_employees WHERE run_id=${runId} AND status='BLOCKED';`)
    rec('J21-PAYROLL-CALCULATE', '', 'INPUT_LOCKED→计算 200，记录真实业务状态（有薪酬档案则 CALCULATED，缺档案则 BLOCKED/COMPENSATION_PENDING，不伪报）', calc.status === 200 && ['CALCULATED','CALCULATED_WITH_BLOCKERS','INPUT_LOCKED','BLOCKED'].includes(calcState), { calc: calc.status, calcState, emps, blocked, reason: calc.body?.data?.reason, body: JSON.stringify(j(calc)).slice(0, 360) })

    // Second run for state guards and cancel
    const run2 = await admin.post('/v1/payroll/runs', { scheme_id: useSchemeId, period: '2035-05', posting_period: '2035-05', pay_date: '2035-06-05', run_type: 'REGULAR' }, { idempotencyKey: newKey('j-run2') })
    const run2Id = Number(j(run2).id)
    if (run2Id) {
      const cancelShort = await admin.post(`/v1/payroll/runs/${run2Id}/cancel`, { reason: '短' }, { idempotencyKey: newKey('j-cshort') })
      const cancel = await admin.post(`/v1/payroll/runs/${run2Id}/cancel`, { reason: 'AI-J 取消未使用的测试薪资批次' }, { idempotencyKey: newKey('j-cancel') })
      const cancelDb = sql(`SELECT status FROM payroll_runs WHERE id=${run2Id};`)
      const pubEarly = await publisher.post(`/v1/payroll/runs/${run2Id}/publish`, {}, { idempotencyKey: newKey('j-pubearly') })
      rec('J22-PAYROLL-CANCEL', '', '短 reason 422；取消 DRAFT 批次 200 且 DB CANCELLED；已取消批次不可发布（409/404）', cancelShort.status === 422 && cancel.status === 200 && cancelDb === 'CANCELLED' && [403, 404, 409, 422].includes(pubEarly.status), { run2Id, cancelShort: cancelShort.status, cancelShortReason: cancelShort.body?.data?.reason, cancel: cancel.status, cancelReason: cancel.body?.data?.reason, db: cancelDb, publishAfterCancel: pubEarly.status, publishReason: pubEarly.body?.data?.reason })
    } else {
      rec('J22-PAYROLL-CANCEL', '', '创建第二个批次用于取消测试', false, { run2Status: run2.status, body: JSON.stringify(j(run2)).slice(0, 260), fields: run2.body?.data?.fields, reason: run2.body?.data?.reason })
    }

    // Non-member PAYROLL_SPECIALIST reading/cancelling this admin-created run should 404 (membership)
    const specShow = await payroll.get(`/v1/payroll/runs/${runId}`)
    rec('J23-PAYROLL-RUN-MEMBERSHIP-ISOLATION', '', 'PAYROLL_SPECIALIST 非本批次成员：读取详情被拒 404（PAYROLL_RUN 对象级隔离），不泄露金额', specShow.status === 404, { status: specShow.status, code: specShow.body?.code, body: JSON.stringify(j(specShow)).slice(0, 200) })
  }
}

flush({ stamp: ST, created })
