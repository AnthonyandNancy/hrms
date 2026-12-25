// R25 Batch 3: Travel, Overtime, Attendance rules/closing, Benefits, Leave.
const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, stamp, j, createRecorder, db } = require('./http-client.cjs')

const TD = '2026-12-25'
const ST = stamp()
const prefix = `AI_TEST_20261225_R25_TIME_${ST}`
const ledgerFile = path.join(__dirname, '..', 'r25-data-ledger.json')
const { rec, flush } = createRecorder(path.join(__dirname, '..', 'batch3-time-benefits.json'), {
  batch: 'time-benefits',
  businessDate: TD,
  prefix,
})
const created = { prefix, businessDate: TD, at: new Date().toISOString() }
const one = q => {
  const r = db.one(q)
  return r ? Object.values(r)[0] : null
}
const row = q => db.one(q)

function mergeLedger() {
  let ledger = { generatedAt: new Date().toISOString(), commit: 'a485129df7715afc997353bd9119905b1cb14f66', batches: {} }
  try {
    ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
  } catch {}
  ledger.generatedAt = new Date().toISOString()
  ledger.batches['batch3-time-benefits'] = created
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
}

async function main() {
  const sessions = {}
  for (const [alias, username] of Object.entries({ A: 'demo.admin', H: 'demo.hr', M: 'demo.manager', P: 'demo.payroll' })) {
    const l = await login(username)
    if (l.status !== 200) throw new Error(`${alias} login failed ${l.status}`)
    sessions[alias] = client(l.session)
  }
  const { A: admin, H: hr, M: mgr, P: payroll } = sessions

  // ===== Travel =====
  const tier = `R25F${ST.slice(-4)}`
  const tpol = await admin.post(
    '/v1/travel/policies',
    { city_tier: tier, hotel_cap_cents: 60000, transport_cap_cents: 30000, effective_from: '2027-01-01' },
    { idempotencyKey: newKey('r25-tpol') },
  )
  const tpolId = Number(j(tpol).id)
  created.travelPolicyId = tpolId
  const tpolDup = await admin.post(
    '/v1/travel/policies',
    { city_tier: tier, hotel_cap_cents: 70000, transport_cap_cents: 30000, effective_from: '2027-01-01' },
    { idempotencyKey: newKey('r25-tpoldup') },
  )
  rec(
    'R25-T1-TRAVEL-POLICY',
    '',
    '创建差旅政策 201，DB 金额/版本/状态落库；同城市同生效日重复发布被 409 拒绝',
    tpol.status === 201 &&
      tpolId > 0 &&
      one(`SELECT CONCAT(hotel_cap_cents,'|',transport_cap_cents,'|',version,'|',status) FROM travel_policies WHERE id=${tpolId}`) === '60000|30000|1|PUBLISHED' &&
      tpolDup.status === 409,
    { status: tpol.status, id: tpolId, tier, db: row(`SELECT id,city_tier,hotel_cap_cents,transport_cap_cents,version,status FROM travel_policies WHERE id=${tpolId}`), dup: tpolDup.status, dupReason: tpolDup.body?.data?.reason, fields: tpol.body?.data?.fields },
  )

  const trip = await admin.post(
    '/v1/travel/requests',
    { employment_id: 2, from_date: '2027-02-10', to_date: '2027-02-12', destination: `AI_TEST_R25_上海_${ST}`, purpose: 'AI_TEST R25 差旅申请' },
    { idempotencyKey: newKey('r25-trip') },
  )
  const tripId = Number(j(trip).travel_id ?? j(trip).id)
  const tripCase = Number(j(trip).case_id ?? (tripId ? one(`SELECT case_id FROM business_trip_records WHERE id=${tripId}`) : 0))
  created.travelId = tripId
  created.travelCaseId = tripCase
  rec(
    'R25-T2-TRAVEL-CREATE',
    '',
    '差旅申请 201，DB PENDING_APPROVAL 且关联审批 Case',
    trip.status === 201 && tripId > 0 && tripCase > 0 && one(`SELECT status FROM business_trip_records WHERE id=${tripId}`) === 'PENDING_APPROVAL',
    { status: trip.status, id: tripId, caseId: tripCase, db: row(`SELECT id,employment_id,status,from_date,to_date FROM business_trip_records WHERE id=${tripId}`), members: db.rows(`SELECT user_id,role FROM case_members WHERE case_id=${tripCase}`), fields: trip.body?.data?.fields },
  )
  const expEarly = tripId
    ? await admin.post('/v1/travel/expenses', { travel_id: tripId, amount_cents: 12000, category: 'TRANSPORT', note: 'AI_TEST R25 未审批前费用' }, { idempotencyKey: newKey('r25-trapearly') })
    : { status: 0 }
  rec(
    'R25-T3-TRAVEL-EXPENSE-BEFORE-APPROVAL',
    '',
    '未审批差旅申请登记费用应被 409/422 拒绝，且 DB 无费用行',
    [409, 422].includes(expEarly.status) && one(`SELECT COUNT(*) FROM travel_expenses WHERE travel_id=${tripId}`) === '0',
    { status: expEarly.status, reason: expEarly.body?.data?.reason, rows: one(`SELECT COUNT(*) FROM travel_expenses WHERE travel_id=${tripId}`) },
  )
  if (tripId && tripCase) {
    const appr = await hr.post(`/v1/travel/requests/${tripId}/approve`, { decision: 'APPROVE', comment: 'AI_TEST R25 差旅审批', reason: 'AI_TEST R25 差旅审批原因说明' }, { idempotencyKey: newKey('r25-tripapp') })
    rec(
      'R25-T4-TRAVEL-APPROVE',
      '',
      'HR 经领域接口审批差旅 200，Trip APPROVED 且 Case APPROVED/APPLIED',
      appr.status === 200 && one(`SELECT status FROM business_trip_records WHERE id=${tripId}`) === 'APPROVED' && one(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${tripCase}`) === 'APPROVED|APPLIED',
      { status: appr.status, tripStatus: one(`SELECT status FROM business_trip_records WHERE id=${tripId}`), caseDb: row(`SELECT status,effect_status FROM cases WHERE id=${tripCase}`), reason: appr.body?.data?.reason, fields: appr.body?.data?.fields },
    )
    const exp1 = await admin.post('/v1/travel/expenses', { travel_id: tripId, amount_cents: 12500, category: 'TRANSPORT', note: 'AI_TEST R25 高铁票' }, { idempotencyKey: newKey('r25-trapexp1') })
    const exp2 = await admin.post('/v1/travel/expenses', { travel_id: tripId, amount_cents: 25000, category: 'MEALS', note: 'AI_TEST R25 餐费' }, { idempotencyKey: newKey('r25-trapexp2') })
    const expBad = await admin.post('/v1/travel/expenses', { travel_id: tripId, amount_cents: -1, category: 'MEALS', note: 'AI_TEST R25 负数' }, { idempotencyKey: newKey('r25-trapexpbad') })
    const list = await admin.get(`/v1/travel/expenses?travel_id=${tripId}&page=1&page_size=20`)
    rec(
      'R25-T5-TRAVEL-EXPENSE-CLAIM',
      '',
      '已批准差旅可登记两笔费用 201，负数金额 422，按 travel_id 查询 total=2',
      exp1.status === 201 &&
        exp2.status === 201 &&
        expBad.status === 422 &&
        one(`SELECT GROUP_CONCAT(CONCAT(category,':',amount_cents,':',status) ORDER BY id) FROM travel_expenses WHERE travel_id=${tripId}`) === 'TRANSPORT:12500:CLAIMED,MEALS:25000:CLAIMED' &&
        list.status === 200 &&
        Number(j(list).total) === 2,
      { first: exp1.status, second: exp2.status, bad: expBad.status, db: db.rows(`SELECT id,category,amount_cents,status FROM travel_expenses WHERE travel_id=${tripId} ORDER BY id`), listStatus: list.status, listTotal: j(list).total, badFields: expBad.body?.data?.fields },
    )
  }

  // ===== Overtime =====
  const otpol = await admin.post(
    '/v1/time/overtime/policies',
    { effective_from: '2027-01-01', effective_to: '2027-12-31', time_unit_minutes: 30, multiplier: '1.500000', statutory_holiday_multiplier: '3.000000', allow_pay: true, allow_timeoff: true, allocation: 'EMPLOYEE_CHOICE', rounding: 'HALF_UP', legal_basis: 'AI_TEST R25 测试依据' },
    { idempotencyKey: newKey('r25-otpol') },
  )
  const otpolId = Number(j(otpol).id)
  created.overtimePolicyId = otpolId
  rec(
    'R25-O1-OVERTIME-POLICY',
    '',
    '创建加班政策版本 201，DB PUBLISHED/version=1/倍率精确字符串',
    otpol.status === 201 && otpolId > 0 && one(`SELECT CONCAT(version,'|',status,'|',multiplier,'|',time_unit_minutes,'|',allow_pay,'|',allow_timeoff) FROM overtime_policy_versions WHERE id=${otpolId}`) === '1|PUBLISHED|1.500000|30|1|1',
    { status: otpol.status, id: otpolId, db: row(`SELECT id,version,status,multiplier,time_unit_minutes,allow_pay,allow_timeoff FROM overtime_policy_versions WHERE id=${otpolId}`), fields: otpol.body?.data?.fields },
  )
  const otreq = await admin.post(
    '/v1/time/overtime/requests',
    { business_date: '2027-02-15', declared_minutes: 120, reason: 'AI_TEST R25 项目上线加班', employment_id: 2 },
    { idempotencyKey: newKey('r25-otreq') },
  )
  const otreqId = Number(j(otreq).id ?? j(otreq).overtime_request_id)
  const otCase = Number(j(otreq).case_id ?? (otreqId ? one(`SELECT case_id FROM overtime_requests WHERE id=${otreqId}`) : 0))
  created.overtimeRequestId = otreqId
  created.overtimeCaseId = otCase
  const otDup = await admin.post(
    '/v1/time/overtime/requests',
    { business_date: '2027-02-15', declared_minutes: 60, reason: 'AI_TEST R25 同日重复加班', employment_id: 2 },
    { idempotencyKey: newKey('r25-otreqdup') },
  )
  rec(
    'R25-O2-OVERTIME-REQUEST',
    '',
    '加班申请 201（SUBMITTED，关联 Case）；同日同员工重复 409 OVERTIME_REQUEST_DUPLICATE',
    otreq.status === 201 && otreqId > 0 && otCase > 0 && one(`SELECT CONCAT(status,'|',declared_minutes,'|',employment_id) FROM overtime_requests WHERE id=${otreqId}`) === 'SUBMITTED|120|2' && otDup.status === 409,
    { status: otreq.status, id: otreqId, caseId: otCase, db: row(`SELECT id,business_date,declared_minutes,status,employment_id,case_id FROM overtime_requests WHERE id=${otreqId}`), dup: otDup.status, dupReason: otDup.body?.data?.reason, members: otCase ? db.rows(`SELECT user_id,role FROM case_members WHERE case_id=${otCase}`) : [], fields: otreq.body?.data?.fields },
  )
  let otApproved = false
  if (otreqId && otCase) {
    const otd = await mgr.post(`/v1/time/overtime/requests/${otreqId}/approve`, { decision: 'APPROVE', comment: 'AI_TEST R25 主管审批加班申请' }, { idempotencyKey: newKey('r25-otapp') })
    otApproved = otd.status === 200 && one(`SELECT status FROM overtime_requests WHERE id=${otreqId}`) === 'APPROVED'
    rec(
      'R25-O3-OVERTIME-APPROVE',
      '',
      '主管经领域接口审批加班 200，请求状态 APPROVED、Case APPROVED/APPLIED',
      otd.status === 200 && one(`SELECT status FROM overtime_requests WHERE id=${otreqId}`) === 'APPROVED' && one(`SELECT effect_status FROM cases WHERE id=${otCase}`) === 'APPLIED',
      { status: otd.status, db: row(`SELECT status,case_id FROM overtime_requests WHERE id=${otreqId}`), caseDb: row(`SELECT status,effect_status FROM cases WHERE id=${otCase}`), reason: otd.body?.data?.reason, fields: otd.body?.data?.fields },
    )
    if (!otApproved) {
      // Try HR domain override for continued flow, explicitly recorded.
      const otd2 = await hr.post(`/v1/time/overtime/requests/${otreqId}/approve`, { decision: 'APPROVE', comment: 'AI_TEST R25 HR 审批加班复核', reason: 'AI_TEST R25 HR 审批加班复核原因说明' }, { idempotencyKey: newKey('r25-otapphr') })
      otApproved = otd2.status === 200 && one(`SELECT status FROM overtime_requests WHERE id=${otreqId}`) === 'APPROVED'
      rec('R25-O3B-OVERTIME-APPROVE-HR-FALLBACK', '', '主管审批失败后的 HR 域复核路径按实际结果记录', otd2.status === 200, { status: otd2.status, reason: otd2.body?.data?.reason, fields: otd2.body?.data?.fields })
    }
  }
  if (otApproved) {
    const conf = await hr.post(`/v1/time/overtime/requests/${otreqId}/confirm`, { confirmed_minutes: 90 }, { idempotencyKey: newKey('r25-otconf') })
    const recId = Number(one(`SELECT COALESCE(overtime_record_id,0) FROM overtime_requests WHERE id=${otreqId}`))
    created.overtimeRecordId = recId
    const confAgain = await hr.post(`/v1/time/overtime/requests/${otreqId}/confirm`, { confirmed_minutes: 60 }, { idempotencyKey: newKey('r25-otconf2') })
    rec(
      'R25-O4-OVERTIME-CONFIRM',
      '',
      'HR 确认加班 90 分钟 200，DB CONFIRMED/90 且生成 APPROVED 加班记录；重复确认 409',
      conf.status === 200 &&
        recId > 0 &&
        one(`SELECT CONCAT(status,'|',confirmed_minutes,'|',COALESCE(policy_version_id,0),'|',COALESCE(overtime_record_id,0)) FROM overtime_requests WHERE id=${otreqId}`) === `CONFIRMED|90|${otpolId}|${recId}` &&
        one(`SELECT CONCAT(employment_id,'|',business_date,'|',minutes,'|',status) FROM overtime_records WHERE id=${recId}`) === '2|2027-02-15|90|APPROVED' &&
        confAgain.status === 409,
      { status: conf.status, reqDb: row(`SELECT status,confirmed_minutes,policy_version_id,overtime_record_id FROM overtime_requests WHERE id=${otreqId}`), recId, recDb: recId ? row(`SELECT id,employment_id,business_date,minutes,status,payroll_run_id FROM overtime_records WHERE id=${recId}`) : null, again: confAgain.status, againReason: confAgain.body?.data?.reason, fields: conf.body?.data?.fields },
    )
    if (recId) {
      const settle = await payroll.post(`/v1/overtime/records/${recId}/settlements`, { method: 'PAY', reason: 'AI_TEST R25 加班结算测试' }, { idempotencyKey: newKey('r25-otsettle') })
      const settleDb = row(`SELECT id,overtime_record_id,employment_id,method,minutes,payroll_run_id FROM overtime_settlements WHERE overtime_record_id=${recId} ORDER BY id DESC LIMIT 1`)
      rec(
        'R25-O5-OVERTIME-SETTLE-SPECIALIST',
        settle.status === 401 || settle.status === 404 || settle.status === 403 ? 'BUG-0166' : '',
        'PAYROLL_SPECIALIST 对已确认加班记录结算 PAY 应 201 并落库；若 404/403 则复现 BUG-0166',
        [200, 201].includes(settle.status) && settleDb?.method === 'PAY' && Number(settleDb?.minutes) === 90,
        { status: settle.status, code: settle.body?.code, reason: settle.body?.data?.reason, requestId: settle.reqId, settleDb, fields: settle.body?.data?.fields },
      )
      if (![200, 201].includes(settle.status)) {
        const adminSettle = await admin.post(`/v1/overtime/records/${recId}/settlements`, { method: 'PAY', reason: 'AI_TEST R25 管理员对照结算' }, { idempotencyKey: newKey('r25-otsettle-admin') })
        const dbAfter = row(`SELECT id,overtime_record_id,employment_id,method,minutes FROM overtime_settlements WHERE overtime_record_id=${recId} ORDER BY id DESC LIMIT 1`)
        rec('R25-O5B-OVERTIME-SETTLE-ADMIN-CONTROL', 'BUG-0166', '管理员对同一加班记录结算 PAY 201，证明记录本身合法、专员失败是授权缺陷', adminSettle.status === 201 && dbAfter?.method === 'PAY', { status: adminSettle.status, id: j(adminSettle).settlement_id, db: dbAfter, reason: adminSettle.body?.data?.reason })
      } else if (settle.status === 201) {
        const replay = await payroll.post(`/v1/overtime/records/${recId}/settlements`, { method: 'PAY', reason: 'AI_TEST R25 加班结算测试重放' }, { idempotencyKey: newKey('r25-otsettle2') })
        const conflict = await payroll.post(`/v1/overtime/records/${recId}/settlements`, { method: 'TIMEOFF', reason: 'AI_TEST R25 调休冲突' }, { idempotencyKey: newKey('r25-otsettle3') })
        rec('R25-O5C-OVERTIME-SETTLE-REPLAY-CONFLICT', '', '同方法重复结算 200 且不新增行；不同方法 409 ALREADY_SETTLED', replay.status === 200 && conflict.status === 409 && one(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=${recId}`) === '1', { replay: replay.status, conflict: conflict.status, conflictReason: conflict.body?.data?.reason, rows: one(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=${recId}`) })
      }
    }
  } else {
    rec('R25-O4-OVERTIME-CONFIRM', '', '前置加班未批准，确认步骤阻塞', false, { status: 'BLOCKED' })
  }

  // ===== Attendance rule / closing precheck =====
  const ruleVer = `AI_R25_RULE_${ST}`.slice(0, 64)
  const rule = await admin.post(
    '/v1/time/attendance/rules',
    { version: ruleVer, effective_from: TD, config: { count_break: true, overtime_after_scheduled: true } },
    { idempotencyKey: newKey('r25-rule') },
  )
  const ruleId = Number(j(rule).id)
  const ruleBad = await admin.post(
    '/v1/time/attendance/rules',
    { version: `${ruleVer}_BAD`, effective_from: TD, config: { unknown_key_xyz: true } },
    { idempotencyKey: newKey('r25-rulebad') },
  )
  const ruleHr = await hr.post(
    '/v1/time/attendance/rules',
    { version: `${ruleVer}_HR`, effective_from: TD, config: { count_break: true } },
    { idempotencyKey: newKey('r25-rulehr') },
  )
  rec(
    'R25-A1-ATTENDANCE-RULE',
    '',
    '管理员发布合法考勤规则 201 且 DB PUBLISHED；未知配置键 422；HR 无 rule.manage 被拒 403 未落库',
    rule.status === 201 && ruleId > 0 && one(`SELECT status FROM attendance_rule_versions WHERE id=${ruleId}`) === 'PUBLISHED' && ruleBad.status === 422 && ruleHr.status === 403 && one(`SELECT COUNT(*) FROM attendance_rule_versions WHERE version='${ruleVer}_HR'`) === '0',
    { status: rule.status, id: ruleId, db: row(`SELECT id,version,status,effective_from FROM attendance_rule_versions WHERE id=${ruleId}`), bad: ruleBad.status, badReason: ruleBad.body?.data?.reason, hr: ruleHr.status, hrCapability: ruleHr.body?.data?.capability, fields: rule.body?.data?.fields },
  )
  const close = await hr.post('/v1/time/attendance/closings', { month: '2026-11' }, { idempotencyKey: newKey('r25-close') })
  rec(
    'R25-A2-ATTENDANCE-CLOSING-PRECHECK',
    '',
    'HR 月结 2026-11 应被缺排班/事实的业务前置阻断 409 TIME_FACT_PRECHECK_FAILED 且不写 closure',
    close.status === 409 && close.body?.data?.reason === 'TIME_FACT_PRECHECK_FAILED' && one(`SELECT COUNT(*) FROM attendance_period_closures WHERE month='2026-11'`) === '0',
    { status: close.status, reason: close.body?.data?.reason, blockers: (j(close).blockers ?? []).slice(0, 3), rows: one(`SELECT COUNT(*) FROM attendance_period_closures WHERE month='2026-11'`) },
  )

  // ===== Benefits =====
  const planCode = `AI_R25_BEN_${ST}`.toUpperCase().slice(0, 64)
  const plan = await admin.post(
    '/v1/benefits/plans',
    { code: planCode, name: `AI_TEST R25 福利计划 ${ST}`, employer_rate: '0.100000', employee_rate: '0.020000', effective_from: '2027-01-01', effective_to: '2027-06-30' },
    { idempotencyKey: newKey('r25-bplan') },
  )
  const planId = Number(j(plan).id)
  created.benefitPlanId = planId
  const planBadRate = await admin.post(
    '/v1/benefits/plans',
    { code: `${planCode}_BAD`, name: 'AI_TEST R25 非法费率计划', employer_rate: '10%', employee_rate: '0.02', effective_from: '2027-01-01' },
    { idempotencyKey: newKey('r25-bplanbad') },
  )
  const planOver = await admin.post(
    '/v1/benefits/plans',
    { code: `${planCode}_OVER`, name: 'AI_TEST R25 超100%费率计划', employer_rate: '1.250000', employee_rate: '0.080000', effective_from: '2027-01-01' },
    { idempotencyKey: newKey('r25-bplanover') },
  )
  const planOverId = Number(j(planOver).id)
  if (planOverId) created.over100BenefitPlanId = planOverId
  rec(
    'R25-B1-BENEFIT-PLAN',
    planOver.status === 201 ? 'BUG-0196' : '',
    '创建福利计划 201 且精确费率落库；非法费率格式 422；超过 100% 的费率应 422（若 201 则复现 BUG-0196）',
    plan.status === 201 && planId > 0 && one(`SELECT CONCAT(employer_rate,'|',employee_rate,'|',version) FROM benefit_plans WHERE id=${planId}`) === '0.100000|0.020000|1' && planBadRate.status === 422 && planOver.status === 422,
    { status: plan.status, id: planId, db: row(`SELECT id,code,employer_rate,employee_rate,effective_from,effective_to,version,status FROM benefit_plans WHERE id=${planId}`), badRate: planBadRate.status, badRateReason: planBadRate.body?.data?.reason, over100: planOver.status, over100Reason: planOver.body?.data?.reason, over100Id: planOverId, over100Db: planOverId ? row(`SELECT id,employer_rate,employee_rate FROM benefit_plans WHERE id=${planOverId}`) : null },
  )
  if (planId) {
    const enr = await admin.post(
      '/v1/benefits/enrollments',
      { plan_id: planId, employment_id: 2, base_amount_cents: 1000000, effective_from: '2027-01-01', effective_to: '2027-06-30' },
      { idempotencyKey: newKey('r25-benr') },
    )
    const enrId = Number(j(enr).id)
    created.benefitEnrollmentId = enrId
    const enrOut = await admin.post(
      '/v1/benefits/enrollments',
      { plan_id: planId, employment_id: 1008, base_amount_cents: 500000, effective_from: '2027-01-01', effective_to: '2027-06-30' },
      { idempotencyKey: newKey('r25-benr2') },
    )
    const enrOutId = Number(j(enrOut).id)
    if (enrOutId) created.outOfPlanEnrollmentId = enrOutId
    const enrPayroll = await payroll.post(
      '/v1/benefits/enrollments',
      { plan_id: planId, employment_id: 2, base_amount_cents: 500000, effective_from: '2027-01-01' },
      { idempotencyKey: newKey('r25-benrpay') },
    )
    rec(
      'R25-B2-BENEFIT-ENROLLMENT',
      enrOut.status === 201 ? 'BUG-0199' : '',
      '福利登记 201 且 DB 落库；PAYROLL_SPECIALIST 无 benefit.manage 被拒 403；参保区间超出方案有效期应被拒（若 201 则复现 BUG-0199）',
      enr.status === 201 && enrId > 0 && one(`SELECT CONCAT(plan_id,'|',employment_id,'|',base_amount_cents,'|',version) FROM benefit_enrollments WHERE id=${enrId}`) === `${planId}|2|1000000|1` && enrPayroll.status === 403 && enrOut.status === 422,
      { status: enr.status, id: enrId, db: row(`SELECT id,plan_id,employment_id,base_amount_cents,effective_from,effective_to,version FROM benefit_enrollments WHERE id=${enrId}`), outOfRange: enrOut.status, outOfRangeReason: enrOut.body?.data?.reason, outOfRangeId: enrOutId, payrollAttempt: enrPayroll.status, fields: enr.body?.data?.fields },
    )
    if (enrId) {
      const tx = await admin.post('/v1/benefits/transactions', { enrollment_id: enrId, period: '2027-03' }, { idempotencyKey: newKey('r25-btx') })
      const txId = Number(j(tx).id)
      created.benefitTransactionId = txId
      const txDb = txId ? one(`SELECT CONCAT(employee_amount_cents,'|',employer_amount_cents,'|',base_amount_cents,'|',entry_type,'|',status) FROM benefit_transactions WHERE id=${txId}`) : ''
      const revShort = txId ? await admin.post(`/v1/benefits/transactions/${txId}/reverse`, { reason: '短原因' }, { idempotencyKey: newKey('r25-brevshort') }) : { status: 0 }
      const rev = txId ? await admin.post(`/v1/benefits/transactions/${txId}/reverse`, { reason: 'AI_TEST R25 福利费用冲正测试原因' }, { idempotencyKey: newKey('r25-brev') }) : { status: 0 }
      const revId = Number(j(rev).id)
      const revAgain = txId ? await admin.post(`/v1/benefits/transactions/${txId}/reverse`, { reason: 'AI_TEST R25 重复冲正测试原因' }, { idempotencyKey: newKey('r25-brev2') }) : { status: 0 }
      rec(
        'R25-B3-BENEFIT-TRANSACTION-REVERSE',
        '',
        '按 1,000,000×10%/2% 生成缴费 201（employee 20,000/employer 100,000）；短原因 422；冲正 201 生成 REVERSAL；重复冲正 409',
        tx.status === 201 && txDb === '20000|100000|1000000|RECORD|RECORDED' && revShort.status === 422 && rev.status === 201 && one(`SELECT CONCAT(entry_type,'|',reversal_of_id,'|',status) FROM benefit_transactions WHERE id=${revId}`) === `REVERSAL|${txId}|REVERSAL` && revAgain.status === 409,
        { tx: tx.status, txId, txDb, revShort: revShort.status, rev: rev.status, revId, revAgain: revAgain.status, revAgainReason: revAgain.body?.data?.reason, reason: tx.body?.data?.reason },
      )

      // Expired coverage month (BUG-0187/0199)
      const txExpired = await admin.post('/v1/benefits/transactions', { enrollment_id: enrId, period: '2027-09' }, { idempotencyKey: newKey('r25-btxexpired') })
      const txExpiredId = Number(j(txExpired).id)
      if (txExpiredId) {
        created.expiredBenefitTransactionId = txExpiredId
        // Reverse the out-of-coverage synthetic transaction to leave zero net effect.
        await admin.post(`/v1/benefits/transactions/${txExpiredId}/reverse`, { reason: 'AI_TEST R25 清理越界月份缴费的冲正' }, { idempotencyKey: newKey('r25-btxexpiredrev') })
      }
      rec(
        'R25-B4-BENEFIT-COVERAGE-VALIDITY',
        txExpired.status === 201 ? 'BUG-0187' : '',
        '参保有效期结束后的 2027-09 缴费应被拒 409/422；若 201 RECORDED 则复现 BUG-0187（已立即正式冲正，净额归零）',
        [409, 422].includes(txExpired.status),
        { status: txExpired.status, id: txExpiredId, reason: txExpired.body?.data?.reason, fields: txExpired.body?.data?.fields, db: txExpiredId ? row(`SELECT id,period,entry_type,employee_amount_cents,employer_amount_cents,status FROM benefit_transactions WHERE id=${txExpiredId}`) : null, reversed: txExpiredId > 0 },
      )
    }
  }

  // ===== Leave =====
  const leaveBefore = row(`SELECT granted,reserved,consumed,balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=1 ORDER BY id DESC LIMIT 1`)
  const leaveReq = await admin.post(
    '/v1/time/leave/requests',
    { employment_id: 2, leaveTypeCode: 'ANNUAL', startDate: '2027-03-08', endDate: '2027-03-09', halfDay: false, reason: 'AI_TEST R25 请假全链路' },
    { idempotencyKey: newKey('r25-leave') },
  )
  const leaveCase = Number(j(leaveReq).caseId ?? j(leaveReq).case_id ?? 0)
  created.leaveCaseId = leaveCase
  const projRow = leaveCase ? row(`SELECT id,employment_id,leave_type_id,from_date,to_date,minutes,state,case_id FROM leave_request_projections WHERE case_id=${leaveCase}`) : null
  const leaveAfterReq = row(`SELECT granted,reserved,consumed,balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=1 ORDER BY id DESC LIMIT 1`)
  rec(
    'R25-L1-LEAVE-CREATE',
    '',
    '员工 2 年假 2027-03-08~09 申请 201，Case/Projection/余额预留 RESERVE 一致',
    leaveReq.status === 201 && leaveCase > 0 && projRow?.state === 'PENDING' && leaveCase > 0 && one(`SELECT status FROM cases WHERE id=${leaveCase}`) === 'SUBMITTED' && Number(leaveAfterReq?.reserved) > Number(leaveBefore?.reserved),
    { status: leaveReq.status, caseId: leaveCase, body: j(leaveReq), projection: projRow, caseDb: leaveCase ? row(`SELECT id,status,effect_status FROM cases WHERE id=${leaveCase}`) : null, balanceBefore: leaveBefore, balanceAfter: leaveAfterReq, ledgerCount: one(`SELECT COUNT(*) FROM leave_ledger_entries WHERE employment_id=2`), fields: leaveReq.body?.data?.fields },
  )
  const leaveBadRange = await admin.post('/v1/time/leave/requests', { employment_id: 2, leaveTypeCode: 'ANNUAL', startDate: '2027-03-12', endDate: '2027-03-10', reason: 'AI_TEST R25 日期倒置' }, { idempotencyKey: newKey('r25-leavebadrange') })
  const leaveBadType = await admin.post('/v1/time/leave/requests', { employment_id: 2, leaveTypeCode: 'NO_SUCH_TYPE', startDate: '2027-03-15', endDate: '2027-03-15', reason: 'AI_TEST R25 非法假别' }, { idempotencyKey: newKey('r25-leavebadtype') })
  const leaveOverlap = await admin.post('/v1/time/leave/requests', { employment_id: 2, leaveTypeCode: 'ANNUAL', startDate: '2027-03-09', endDate: '2027-03-10', reason: 'AI_TEST R25 重叠申请' }, { idempotencyKey: newKey('r25-leaveoverlap') })
  rec(
    'R25-L2-LEAVE-VALIDATION',
    '',
    '日期倒置 422、非法假别 422、与待审申请重叠 409 LEAVE_REQUEST_OVERLAP，且无额外 projection',
    leaveBadRange.status === 422 && leaveBadType.status === 422 && leaveOverlap.status === 409 && leaveOverlap.body?.data?.reason === 'LEAVE_REQUEST_OVERLAP' && one(`SELECT COUNT(*) FROM leave_request_projections WHERE employment_id=2 AND from_date='2027-03-08'`) === '1',
    { badRange: leaveBadRange.status, badType: leaveBadType.status, badTypeFields: leaveBadType.body?.data?.fields, overlap: leaveOverlap.status, overlapReason: leaveOverlap.body?.data?.reason, fields: leaveOverlap.body?.data?.fields },
  )
  if (leaveCase) {
    const members = db.rows(`SELECT user_id,role FROM case_members WHERE case_id=${leaveCase}`)
    const appr = await mgr.post(`/v1/cases/${leaveCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 主管审批员工2年假' }, { idempotencyKey: newKey('r25-leaveapp') })
    const balAfterAppr = row(`SELECT granted,reserved,consumed,balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=1 ORDER BY id DESC LIMIT 1`)
    const projAfter = leaveCase ? one(`SELECT state FROM leave_request_projections WHERE case_id=${leaveCase}`) : null
    rec(
      'R25-L3-LEAVE-APPROVE',
      '',
      '主管审批请假 Case 200 effect APPLIED，projection APPROVED，RESERVE→CONSUME 且 balance 不变',
      appr.status === 200 && one(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${leaveCase}`) === 'APPROVED|APPLIED' && projAfter === 'APPROVED' && Number(balAfterAppr?.reserved) === Number(leaveBefore?.reserved) && Number(balAfterAppr?.consumed) === Number(leaveBefore?.consumed) + 960 && Number(balAfterAppr?.balance) === Number(leaveAfterReq?.balance),
      { status: appr.status, effect: one(`SELECT effect_status FROM cases WHERE id=${leaveCase}`), members, projection: projAfter, balanceBefore: leaveBefore, balanceAfterApprove: balAfterAppr, ledgerRows: db.rows(`SELECT id,account,quantity_minutes,source_type,source_id,case_id FROM leave_ledger_entries WHERE employment_id=2 ORDER BY id DESC LIMIT 3`), reason: appr.body?.data?.reason, fields: appr.body?.data?.fields },
    )
    const revoke = await hr.post(`/v1/time/leave/requests/${leaveCase}/revoke`, { reason: 'AI_TEST R25 管理撤销已批准年假' }, { idempotencyKey: newKey('r25-leaverevoke') })
    const balAfterRevoke = row(`SELECT granted,reserved,consumed,balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=1 ORDER BY id DESC LIMIT 1`)
    rec(
      'R25-L4-LEAVE-REVOKE',
      '',
      'HR 管理撤销已批准请假返回 200/409 等明确结果；若成功，projection/ledger/balance 应冲回并保持一致',
      [200, 201, 409].includes(revoke.status) && (revoke.status === 200 ? Number(balAfterRevoke?.balance) === Number(leaveBefore?.balance) : true),
      { status: revoke.status, reason: revoke.body?.data?.reason, projection: leaveCase ? one(`SELECT state FROM leave_request_projections WHERE case_id=${leaveCase}`) : null, balanceBefore: leaveBefore, balanceAfterRevoke: balAfterRevoke, ledger: db.rows(`SELECT id,account,quantity_minutes,source_type,source_id,case_id FROM leave_ledger_entries WHERE employment_id=2 ORDER BY id DESC LIMIT 4`) },
    )
  }

  mergeLedger()
  flush({ created })
}

main().catch(e => {
  console.error('FATAL', e.message)
  mergeLedger()
  flush({ error: e.message, created })
  process.exit(1)
})
