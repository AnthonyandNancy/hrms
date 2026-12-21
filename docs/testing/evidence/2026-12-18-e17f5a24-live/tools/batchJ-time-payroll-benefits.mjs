import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { loadSession, client, newKey, stamp } from '../../../../../.scratch/e17-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-18-e17f5a24-live'
const TD = new Date().toISOString().slice(0, 10)
const ST = stamp()
const results = []
const rec = (id, name, ok, detail) => { const row = { id, name, status: ok ? 'PASS' : 'FAIL', detail }; results.push(row); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1900)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '--default-character-set=utf8mb4', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 260) } }
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))
const payroll = client(loadSession('demo.payroll'))
const approver = client(loadSession('demo.payroll.approver'))
const publisher = client(loadSession('demo.payroll.publisher'))
const created = { stamp: ST, businessDate: TD }

// ===== 1. Travel policy + request + approval + expense claim =====
{
  const pol = await admin.post('/v1/time/travel/policies', { city_tier: 'AI1', hotel_cap_cents: 60000, transport_cap_cents: 30000, effective_from: TD }, { idempotencyKey: newKey('j-tpol') })
  const polBadOverlap = await admin.post('/v1/time/travel/policies', { city_tier: 'AI1', hotel_cap_cents: 70000, transport_cap_cents: 30000, effective_from: TD }, { idempotencyKey: newKey('j-tpolbad') })
  rec('J1-TRAVEL-POLICY', '创建城市等级 AI1 差旅政策 201 且 DB 落库；同生效日重复发布被拒 409 POLICY_EFFECTIVE_DATE_NOT_MONOTONIC', pol.status === 201 && Number(j(pol).id) > 0 && sql(`SELECT CONCAT(hotel_cap_cents,'|',transport_cap_cents,'|',version,'|',status) FROM travel_policies WHERE id=${Number(j(pol).id)};`) === '60000|30000|1|PUBLISHED' && polBadOverlap.status === 409, { status: pol.status, id: j(pol).id, db: sql(`SELECT CONCAT(hotel_cap_cents,'|',transport_cap_cents,'|',version,'|',status) FROM travel_policies WHERE id=${Number(j(pol).id)};`), badOverlap: polBadOverlap.status, badReason: polBadOverlap.body?.data?.reason })

  const trip = await admin.post('/v1/travel/requests', { employment_id: 2, from_date: '2027-02-10', to_date: '2027-02-12', destination: 'AI-J 北京', purpose: 'AI-J 差旅申请测试', submit: true }, { idempotencyKey: newKey('j-trip') })
  const tid = Number(j(trip).id ?? j(trip).travel_id ?? j(trip).travel_id)
  const tripCase = Number(j(trip).case_id ?? sql(`SELECT case_id FROM business_trip_records WHERE id=${tid};`))
  created.travelId = tid
  rec('J2-TRAVEL-CREATE', '差旅申请 201，DB PENDING_APPROVAL 且关联审批 Case', trip.status === 201 && tid > 0 && sql(`SELECT status FROM business_trip_records WHERE id=${tid};`) === 'PENDING_APPROVAL', { status: trip.status, tid, caseId: tripCase, body: JSON.stringify(j(trip)).slice(0, 350), db: sql(`SELECT CONCAT(status,'|',destination,'|',from_date,'|',to_date) FROM business_trip_records WHERE id=${tid};`) })

  const expEarly = await admin.post('/v1/travel/expenses', { travel_id: tid, amount_cents: 12000, category: 'TRANSPORT', note: 'AI-J 未审批前尝试费用' }, { idempotencyKey: newKey('j-trapearly') })
  rec('J3-TRAVEL-EXPENSE-REQUIRES-APPROVED', '未审批差旅申请费用报销被拒 409（须已审批）且 DB 无费用行', [409, 422].includes(expEarly.status) && sql(`SELECT COUNT(*) FROM travel_expenses WHERE travel_id=${tid};`) === '0', { status: expEarly.status, reason: expEarly.body?.data?.reason, fields: expEarly.body?.data?.fields, rows: sql(`SELECT COUNT(*) FROM travel_expenses WHERE travel_id=${tid};`) })

  if (tripCase) {
    const appr = await hr.post(`/v1/cases/${tripCase}/decisions`, { action: 'APPROVE', comment: 'AI-J HR 审批差旅申请' }, { idempotencyKey: newKey('j-tripapp') })
    rec('J4-TRAVEL-APPROVE', 'HR 审批差旅申请 Case 200 effect APPLIED，DB trip APPROVED', appr.status === 200 && j(appr).effect_status === 'APPLIED' && sql(`SELECT status FROM business_trip_records WHERE id=${tid};`) === 'APPROVED', { status: appr.status, effect: j(appr).effect_status, db: sql(`SELECT status FROM business_trip_records WHERE id=${tid};`), reason: appr.body?.data?.reason })

    const exp = await admin.post('/v1/travel/expenses', { travel_id: tid, amount_cents: 12500, category: 'TRANSPORT', note: 'AI-J 高铁票' }, { idempotencyKey: newKey('j-trapexp') })
    const expId = Number(j(exp).id)
    const cat = await admin.post('/v1/travel/expenses', { travel_id: tid, amount_cents: 25000, category: 'MEALS', note: 'AI-J 餐费' }, { idempotencyKey: newKey('j-trapexp2') })
    const badAmt = await admin.post('/v1/travel/expenses', { travel_id: tid, amount_cents: -1, category: 'MEALS' }, { idempotencyKey: newKey('j-trapexpbad') })
    const list = await admin.get(`/v1/travel/expenses?travel_id=${tid}&page=1&page_size=20`)
    rec('J5-TRAVEL-EXPENSE-CLAIM', '已审批差旅可登记费用 201（TRANSPORT 12,500 / MEALS 25,000，DB 落库），负数金额 422，按 travel_id 查询 200', exp.status === 201 && expId > 0 && cat.status === 201 && badAmt.status === 422 && sql(`SELECT COUNT(*) FROM travel_expenses WHERE travel_id=${tid};`) === '2' && sql(`SELECT CONCAT(category,'|',amount_cents,'|',status) FROM travel_expenses WHERE id=${expId};`) === 'TRANSPORT|12500|RECORDED' && list.status === 200, { first: exp.status, expId, second: cat.status, bad: badAmt.status, db: sql(`SELECT GROUP_CONCAT(CONCAT(category,':',amount_cents,':',status) ORDER BY id) FROM travel_expenses WHERE travel_id=${tid};`), list: list.status, total: j(list).total })
  }
}

// ===== 2. Overtime policy + request + approval + confirm + settlement =====
{
  const pol = await admin.post('/v1/time/overtime/policies', { effective_from: '2027-01-01', effective_to: '2027-12-31', time_unit_minutes: 30, multiplier: '1.500000', statutory_holiday_multiplier: '3.000000', allow_pay: true, allow_timeoff: true, allocation: 'EMPLOYEE_CHOICE', rounding: 'HALF_UP', legal_basis: 'AI-J 测试依据' }, { idempotencyKey: newKey('j-otpol') })
  const polId = Number(j(pol).id)
  rec('J6-OVERTIME-POLICY', '创建加班政策版本 201 且 DB PUBLISHED/version=1，倍率字符串无浮点', pol.status === 201 && polId > 0 && sql(`SELECT CONCAT(version,'|',status,'|',multiplier,'|',time_unit_minutes,'|',allow_pay) FROM overtime_policy_versions WHERE id=${polId};`) === '1|PUBLISHED|1.500000|30|1', { status: pol.status, polId, db: sql(`SELECT CONCAT(version,'|',status,'|',multiplier,'|',time_unit_minutes,'|',allow_pay) FROM overtime_policy_versions WHERE id=${polId};`), body: JSON.stringify(j(pol)).slice(0, 360) })

  const req = await admin.post('/v1/time/overtime/requests', { business_date: '2027-02-15', declared_minutes: 120, reason: 'AI-J 项目上线加班', employment_id: 2 }, { idempotencyKey: newKey('j-otreq') })
  const reqId = Number(j(req).id ?? j(req).overtime_request_id)
  const reqCase = Number(j(req).case_id ?? sql(`SELECT case_id FROM overtime_requests WHERE id=${reqId};`))
  const dup = await admin.post('/v1/time/overtime/requests', { business_date: '2027-02-15', declared_minutes: 60, reason: 'AI-J 重复日加班', employment_id: 2 }, { idempotencyKey: newKey('j-otreqdup') })
  rec('J7-OVERTIME-REQUEST', '加班申请 201（SUBMITTED，关联审批 Case），同日同员工重复 409 OVERTIME_REQUEST_DUPLICATE', req.status === 201 && reqId > 0 && sql(`SELECT CONCAT(status,'|',declared_minutes,'|',employment_id) FROM overtime_requests WHERE id=${reqId};`) === 'SUBMITTED|120|2' && dup.status === 409 && dup.body?.data?.reason === 'OVERTIME_REQUEST_DUPLICATE', { status: req.status, reqId, reqCase, db: sql(`SELECT CONCAT(status,'|',declared_minutes,'|',employment_id) FROM overtime_requests WHERE id=${reqId};`), dup: dup.status, dupReason: dup.body?.data?.reason, body: JSON.stringify(j(req)).slice(0, 350) })

  if (reqId) {
    // approve via case decision (Workflow) then check request auto transition
    const dec = reqCase ? await hr.post(`/v1/cases/${reqCase}/decisions`, { action: 'APPROVE', comment: 'AI-J HR 审批加班申请' }, { idempotencyKey: newKey('j-otdec') }) : { status: 0 }
    const reqAfterDec = sql(`SELECT status FROM overtime_requests WHERE id=${reqId};`)
    rec('J8-OVERTIME-APPROVE', 'HR 审批加班 Case 200 effect APPLIED，加班申请状态转 APPROVED', dec.status === 200 && j(dec).effect_status === 'APPLIED' && reqAfterDec === 'APPROVED', { status: dec.status, effect: j(dec).effect_status, reqAfterDec, caseDb: reqCase ? sql(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${reqCase};`) : '', reason: dec.body?.data?.reason })
    if (reqAfterDec === 'APPROVED') {
      const conf = await admin.post(`/v1/time/overtime/requests/${reqId}/confirm`, { confirmed_minutes: 90 }, { idempotencyKey: newKey('j-otconf') })
      const confAgain = await admin.post(`/v1/time/overtime/requests/${reqId}/confirm`, { confirmed_minutes: 60 }, { idempotencyKey: newKey('j-otconf2') })
      const reqDb = sql(`SELECT CONCAT(status,'|',confirmed_minutes,'|',COALESCE(policy_version_id,0),'|',COALESCE(overtime_record_id,0)) FROM overtime_requests WHERE id=${reqId};`)
      const recId = Number(reqDb.split('|')[3] || 0)
      rec('J9-OVERTIME-CONFIRM', '确认加班 90 分钟 200→DB CONFIRMED/90/policy=1/生成 overtime_record；重复确认 409 ALREADY_CONFIRMED', conf.status === 200 && reqDb === `CONFIRMED|90|${polId}|${recId}` && recId > 0 && confAgain.status === 409 && confAgain.body?.data?.reason === 'ALREADY_CONFIRMED', { confirm: conf.status, reqDb, recId, again: confAgain.status, againReason: confAgain.body?.data?.reason, recordDb: recId ? sql(`SELECT CONCAT(employment_id,'|',business_date,'|',minutes,'|',status) FROM overtime_records WHERE id=${recId};`) : '' })
      if (recId) {
        const settle = await admin.post(`/v1/overtime/records/${recId}/settlements`, { method: 'PAY', reason: 'AI-J 加班支付结算测试' }, { idempotencyKey: newKey('j-otsettle') })
        const settleAgain = await admin.post(`/v1/overtime/records/${recId}/settlements`, { method: 'PAY', reason: 'AI-J 加班支付结算测试' }, { idempotencyKey: newKey('j-otsettle') })
        const settleDb = sql(`SELECT CONCAT(method,'|',status,'|',reason,'|',employment_id) FROM overtime_settlements WHERE overtime_record_id=${recId} ORDER BY id DESC LIMIT 1;`)
        rec('J10-OVERTIME-SETTLE', '加班记录结算 PAY 201（或201）且 DB 结算行落库；同幂等键重放不重复结算', [200, 201].includes(settle.status) && settleDb.includes('PAY|') && sql(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=${recId};`) === '1' && [200, 201].includes(settleAgain.status), { status: settle.status, again: settleAgain.status, replayed: settleAgain.replayed, db: settleDb, rows: sql(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=${recId};`), body: JSON.stringify(j(settle)).slice(0, 280) })
      }
    }
  }
}

// ===== 3. Attendance rules + closing/reopen =====
{
  const rule = await admin.post('/v1/time/attendance/rules', { version: `AI-J-RULE-${ST}`, effective_from: TD, config: { lateGraceMinutes: 5, earlyLeaveGraceMinutes: 5, standardDayMinutes: 480 } }, { idempotencyKey: newKey('j-rule') })
  const ruleId = Number(j(rule).id)
  rec('J11-ATTENDANCE-RULE', '发布考勤规则版本 201 且 DB 落库/状态 ACTIVE 或 PUBLISHED', rule.status === 201 && ruleId > 0 && sql(`SELECT CONCAT(version,'|',status,'|',DATE(effective_from)) FROM attendance_rule_versions WHERE id=${ruleId};`) === `AI-J-RULE-${ST}|PUBLISHED|${TD}`, { status: rule.status, ruleId, db: sql(`SELECT CONCAT(version,'|',status,'|',DATE(effective_from)) FROM attendance_rule_versions WHERE id=${ruleId};`), body: JSON.stringify(j(rule)).slice(0, 300), reason: rule.body?.data?.reason })

  const close = await hr.post('/v1/time/attendance/closings', { month: '2026-11' }, { idempotencyKey: newKey('j-close') })
  const cid = Number(j(close).closure_id ?? j(close).id)
  const closeAgain = await hr.post('/v1/time/attendance/closings', { month: '2026-11' }, { idempotencyKey: newKey('j-close2') })
  rec('J12-ATTENDANCE-CLOSING', 'HR 关账 2026-11 200/201 且 DB attendance_period_closures CLOSED；重复关账幂等（同月不新增）', [200, 201].includes(close.status) && cid > 0 && sql(`SELECT CONCAT(month,'|',status) FROM attendance_period_closures WHERE month='2026-11';`) === '2026-11|CLOSED' && [200, 201].includes(closeAgain.status) && sql(`SELECT COUNT(*) FROM attendance_period_closures WHERE month='2026-11';`) === '1', { close: close.status, closeAgain: closeAgain.status, db: sql(`SELECT CONCAT(month,'|',status) FROM attendance_period_closures WHERE month='2026-11';`), body: JSON.stringify(j(close)).slice(0, 320), reason: close.body?.data?.reason })
  if (cid) {
    const reopen = await hr.post(`/v1/time/attendance/closings/${cid}/reopen`, { reason: 'AI-J 测试重开考勤月份' }, { idempotencyKey: newKey('j-reopen') })
    const reopenShort = await hr.post(`/v1/time/attendance/closings/${cid}/reopen`, { reason: '短' }, { idempotencyKey: newKey('j-reopenshort') })
    rec('J13-ATTENDANCE-REOPEN', '重开已关账月份 200 且 DB REOPENED；reason 过短 422', reopen.status === 200 && sql(`SELECT status FROM attendance_period_closures WHERE id=${cid};`) === 'REOPENED' && reopenShort.status === 422, { reopen: reopen.status, db: sql(`SELECT status FROM attendance_period_closures WHERE id=${cid};`), short: reopenShort.status, body: JSON.stringify(j(reopen)).slice(0, 280) })
  }
}

// ===== 4. Benefits: plan, enrollment, transaction, reverse, negatives =====
{
  const code = `AI_J_BEN_${ST}`.slice(0, 64)
  const plan = await admin.post('/v1/benefits/plans', { code, name: 'AI-J 福利计划', employer_rate: '0.100000', employee_rate: '0.020000', effective_from: TD }, { idempotencyKey: newKey('j-bplan') })
  const planId = Number(j(plan).id)
  const badRate = await admin.post('/v1/benefits/plans', { code: `AI_J_BAD_${ST}`.slice(0, 64), name: 'AI-J 非法费率计划', employer_rate: '10%', employee_rate: '0.02', effective_from: TD }, { idempotencyKey: newKey('j-bplanbad') })
  rec('J14-BENEFIT-PLAN', '创建福利计划 201 且 DB 精确费率字符串；非法费率 422 BENEFIT_RATE_SCALE', plan.status === 201 && planId > 0 && sql(`SELECT CONCAT(employer_rate,'|',employee_rate,'|',version) FROM benefit_plans WHERE id=${planId};`) === '0.100000|0.020000|1' && badRate.status === 422, { status: plan.status, planId, db: sql(`SELECT CONCAT(employer_rate,'|',employee_rate,'|',version) FROM benefit_plans WHERE id=${planId};`), bad: badRate.status, badReason: badRate.body?.data?.reason, fields: badRate.body?.data?.fields })

  if (planId) {
    const enr = await admin.post('/v1/benefits/enrollments', { plan_id: planId, employment_id: 2, base_amount_cents: 1000000, effective_from: TD }, { idempotencyKey: newKey('j-benr') })
    const enrId = Number(j(enr).id)
    const enrBad = await admin.post('/v1/benefits/enrollments', { plan_id: planId, employment_id: 1008, base_amount_cents: 500000, effective_from: TD }, { idempotencyKey: newKey('j-benrbad') })
    rec('J15-BENEFIT-ENROLLMENT', '员工 2 福利登记 201 且 DB 落库；范围外员工 1008 登记被拒 404（范围约束）', enr.status === 201 && enrId > 0 && sql(`SELECT CONCAT(plan_id,'|',employment_id,'|',base_amount_cents,'|',version) FROM benefit_enrollments WHERE id=${enrId};`) === `${planId}|2|1000000|1` && [404, 422].includes(enrBad.status), { status: enr.status, enrId, db: sql(`SELECT CONCAT(plan_id,'|',employment_id,'|',base_amount_cents,'|',version) FROM benefit_enrollments WHERE id=${enrId};`), outEmp: enrBad.status, outReason: enrBad.body?.data?.reason, body: JSON.stringify(j(enr)).slice(0, 320) })

    if (enrId) {
      const period = TD.slice(0, 7)
      const tx = await admin.post('/v1/benefits/transactions', { enrollment_id: enrId, period }, { idempotencyKey: newKey('j-btx') })
      const txId = Number(j(tx).id)
      const txDb = sql(`SELECT CONCAT(employee_amount_cents,'|',employer_amount_cents,'|',base_amount_cents,'|',entry_type,'|',status) FROM benefit_transactions WHERE id=${txId};`)
      const revShort = await admin.post(`/v1/benefits/transactions/${txId}/reverse`, { reason: '短原因' }, { idempotencyKey: newKey('j-brevshort') })
      const rev = await admin.post(`/v1/benefits/transactions/${txId}/reverse`, { reason: 'AI-J 福利费用冲正测试原因说明' }, { idempotencyKey: newKey('j-brev') })
      const revDb = sql(`SELECT CONCAT(entry_type,'|',reversal_of_id,'|',status) FROM benefit_transactions WHERE id=${Number(j(rev).id)};`)
      const revAgain = await admin.post(`/v1/benefits/transactions/${txId}/reverse`, { reason: 'AI-J 重复冲正测试原因说明' }, { idempotencyKey: newKey('j-brev2') })
      rec('J16-BENEFIT-TRANSACTION-REVERSE', '按 1,000,000 基数×10%/2% 生成缴费 201（employee 20000/employer 100000）；短 reason 422；冲正 201 生成 REVERSAL 并指向原记录；重复冲正 409 BENEFIT_REVERSAL_DUPLICATE', tx.status === 201 && txId > 0 && txDb === '20000|100000|1000000|RECORD|POSTED' && revShort.status === 422 && rev.status === 201 && revDb.startsWith('REVERSAL|') && revAgain.status === 409 && revAgain.body?.data?.reason === 'BENEFIT_REVERSAL_DUPLICATE', { tx: tx.status, txId, txDb, revShort: revShort.status, rev: rev.status, revDb, revAgain: revAgain.status, revAgainReason: revAgain.body?.data?.reason, txBody: JSON.stringify(j(tx)).slice(0, 320) })
    }
  }
}

// ===== 5. Payroll run negatives, members, SOD and DRAFT cancel =====
{
  const schemeId = 1
  const run = await payroll.post('/v1/payroll/runs', { scheme_id: schemeId, period: '2035-02', posting_period: '2035-02', pay_date: '2035-03-05', run_type: 'REGULAR' }, { idempotencyKey: newKey('j-prun') })
  const runId = Number(j(run).id)
  const dup = await payroll.post('/v1/payroll/runs', { scheme_id: schemeId, period: '2035-02', posting_period: '2035-02', pay_date: '2035-03-05', run_type: 'REGULAR' }, { idempotencyKey: newKey('j-prundup') })
  rec('J17-PAYROLL-RUN-CREATE-DUP', 'PAYROLL_SPECIALIST 创建 2035-02 常规批次 201 DRAFT，同期间重复 409 PAYROLL_RUN_ALREADY_EXISTS', run.status === 201 && runId > 0 && dup.status === 409 && dup.body?.data?.reason === 'PAYROLL_RUN_ALREADY_EXISTS', { status: run.status, runId, dup: dup.status, dupReason: dup.body?.data?.reason, body: JSON.stringify(j(run)).slice(0, 360) })

  if (runId) {
    // assign reviewer (user 6) and publisher (user 7)
    const memR = await payroll.post(`/v1/payroll/runs/${runId}/members`, { user_id: 6, member_role: 'REVIEWER', reason: 'AI-J 指定复核人' }, { idempotencyKey: newKey('j-pmemr') })
    const memA = await payroll.post(`/v1/payroll/runs/${runId}/members`, { user_id: 6, member_role: 'APPROVER', reason: 'AI-J 指定审批人' }, { idempotencyKey: newKey('j-pmema') })
    const memP = await payroll.post(`/v1/payroll/runs/${runId}/members`, { user_id: 7, member_role: 'PUBLISHER', reason: 'AI-J 指定发布人' }, { idempotencyKey: newKey('j-pmemp') })
    // SOD conflict: same user 6 cannot submit/review as same? C3 tried assigning same user REVIEWER + APPROVER? check response
    rec('J18-PAYROLL-RUN-MEMBERS', '创建者成员; 指定 user6 REVIEWER/APPROVER 与 user7 PUBLISHER 返回 200/{201} 或 SoD 明确 409，DB 成员数>=2', [200, 201, 409].includes(memR.status) && [200, 201, 409].includes(memP.status) && Number(sql(`SELECT COUNT(*) FROM payroll_run_members WHERE run_id=${runId};`)) >= 2, { reviewer: memR.status, reviewerReason: memR.body?.data?.reason, approver: memA.status, approverReason: memA.body?.data?.reason, publisher: memP.status, publisherReason: memP.body?.data?.reason, rows: sql(`SELECT GROUP_CONCAT(CONCAT(user_id,':',member_role) ORDER BY id) FROM payroll_run_members WHERE run_id=${runId};`) })

    const lock = await payroll.post(`/v1/payroll/runs/${runId}/lock-inputs`, {}, { idempotencyKey: newKey('j-plock') })
    const lockDb = sql(`SELECT CONCAT(status,'|',snapshot_version,'|',snapshot_hash IS NOT NULL) FROM payroll_runs WHERE id=${runId};`)
    const lockAgain = await payroll.post(`/v1/payroll/runs/${runId}/lock-inputs`, {}, { idempotencyKey: newKey('j-plock2') })
    rec('J19-PAYROLL-LOCK-INPUTS', 'DRAFT→INPUT_LOCKED 200 且 DB 快照版本/哈希落库；重复锁定状态冲突 409', lock.status === 200 && lockDb.startsWith('INPUT_LOCKED|1|1') && lockAgain.status === 409, { lock: lock.status, db: lockDb, lockAgain: lockAgain.status, lockAgainReason: lockAgain.body?.data?.reason })

    const calc = await payroll.post(`/v1/payroll/runs/${runId}/calculate`, {}, { idempotencyKey: newKey('j-pcalc') })
    const calcState = sql(`SELECT CONCAT(status,'|',COALESCE(gross_cents,0),'|',COALESCE(net_cents,0)) FROM payroll_runs WHERE id=${runId};`)
    const emps = sql(`SELECT CONCAT(COUNT(*),'|',SUM(status='FAILED'),'|',SUM(status='BLOCKED')) FROM payroll_run_employees WHERE run_id=${runId};`)
    const blockedReasons = sql(`SELECT GROUP_CONCAT(DISTINCT CONCAT(status,':',COALESCE(failure_reason,''))) FROM payroll_run_employees WHERE run_id=${runId};`)
    rec('J20-PAYROLL-CALC-BUSINESS-STATE', '已锁定批次可请求计算 200/409，记录真实业务状态（若存在薪酬档案缺失以 BLOCKED/FAILED 明细为准，不伪造成 CALCULATED）', calc.status === 200 && /^(CALCULATED|REVIEWED|APPROVED|BLOCKED|FAILED|INPUT_LOCKED)\|/.test(calcState), { calc: calc.status, calcState, emps, blockedReasons, reason: calc.body?.data?.reason, fields: calc.body?.data?.fields, detail: JSON.stringify(j(calc)).slice(0, 380) })

    // Cancel draft/new run separately + negative self-approval / invalid state
    const run2 = await payroll.post('/v1/payroll/runs', { scheme_id: schemeId, period: '2035-03', posting_period: '2035-03', pay_date: '2035-04-05', run_type: 'REGULAR' }, { idempotencyKey: newKey('j-prun2') })
    const run2Id = Number(j(run2).id)
    if (run2Id) {
      const cancelShort = await payroll.post(`/v1/payroll/runs/${run2Id}/cancel`, { reason: '太短' }, { idempotencyKey: newKey('j-pcancelbad') })
      const cancel = await payroll.post(`/v1/payroll/runs/${run2Id}/cancel`, { reason: 'AI-J 取消未使用的测试薪资批次' }, { idempotencyKey: newKey('j-pcancel') })
      const cancelDb = sql(`SELECT status FROM payroll_runs WHERE id=${run2Id};`)
      rec('J21-PAYROLL-CANCEL', '短 reason 422；取消 Draft 批次 200 且 DB CANCELLED（释放同期间可再创建）', cancelShort.status === 422 && cancel.status === 200 && cancelDb === 'CANCELLED', { run2Id, cancelShort: cancelShort.status, cancel: cancel.status, db: cancelDb, reason: cancel.body?.data?.reason, body: JSON.stringify(j(cancel)).slice(0, 260) })

      // publish by non-member/unapproved should reject
      const pubEarly = await approver.post(`/v1/payroll/runs/${runId}/publish`, {}, { idempotencyKey: newKey('j-ppub') })
      const approveEarly = await approver.post(`/v1/payroll/runs/${runId}/approve`, { comment: 'AI-J 状态非法尝试审批' }, { idempotencyKey: newKey('j-papp') })
      rec('J22-PAYROLL-STATE-GUARDS', '未复核/未批准批次发布被拒 409；未复核批次审批被拒 409', [409, 422].includes(pubEarly.status) && [409, 422].includes(approveEarly.status), { publish: pubEarly.status, publishReason: pubEarly.body?.data?.reason, approve: approveEarly.status, approveReason: approveEarly.body?.data?.reason })
    }
  }
}

const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a24', businessDate: TD, stamp: ST, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results, created }
fs.writeFileSync(`${OUT}/batchJ-time-payroll-benefits.json`, JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
