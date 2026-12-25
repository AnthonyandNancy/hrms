// R25 Batch 3b: resume Attendance, Benefits and Leave after the Batch 3
// schema assertion stopped at attendance_rule_versions.status (column absent).
const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, stamp, j, createRecorder, db } = require('./http-client.cjs')

const TD = '2026-12-25'
const ST = stamp()
const ledgerFile = path.join(__dirname, '..', 'r25-data-ledger.json')
const { rec, flush } = createRecorder(path.join(__dirname, '..', 'batch3b-time-benefits.json'), {
  batch: 'time-benefits-resume',
  businessDate: TD,
})
const created = { businessDate: TD, at: new Date().toISOString(), stamp: ST }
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
  ledger.batches['batch3b-time-benefits'] = created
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

  // ===== Attendance rule / closing precheck =====
  const ruleVer = `AI_R25_RULE_${ST}`.slice(0, 64)
  const rule = await admin.post(
    '/v1/time/attendance/rules',
    { version: ruleVer, effective_from: TD, config: { count_break: true, overtime_after_scheduled: true } },
    { idempotencyKey: newKey('r25-rule') },
  )
  const ruleId = Number(j(rule).id)
  created.attendanceRuleId = ruleId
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
    '管理员发布合法考勤规则 201 且 DB 落库；未知配置键 422；HR 无 rule.manage 被拒 403 未落库',
    rule.status === 201 &&
      ruleId > 0 &&
      one(`SELECT COUNT(*) FROM attendance_rule_versions WHERE id=${ruleId}`) === '1' &&
      one(`SELECT JSON_UNQUOTE(JSON_EXTRACT(config_json,'$.count_break')) FROM attendance_rule_versions WHERE id=${ruleId}`) === 'true' &&
      ruleBad.status === 422 &&
      ruleHr.status === 403 &&
      one(`SELECT COUNT(*) FROM attendance_rule_versions WHERE version='${ruleVer}_HR'`) === '0',
    { status: rule.status, id: ruleId, db: row(`SELECT id,version,effective_from,config_json,checksum FROM attendance_rule_versions WHERE id=${ruleId}`), bad: ruleBad.status, badReason: ruleBad.body?.data?.reason, hr: ruleHr.status, hrCapability: ruleHr.body?.data?.capability, fields: rule.body?.data?.fields },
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
    { status: plan.status, id: planId, db: row(`SELECT id,code,employer_rate,employee_rate,effective_from,effective_to,version FROM benefit_plans WHERE id=${planId}`), badRate: planBadRate.status, badRateReason: planBadRate.body?.data?.reason, over100: planOver.status, over100Reason: planOver.body?.data?.reason, over100Id: planOverId, over100Db: planOverId ? row(`SELECT id,employer_rate,employee_rate FROM benefit_plans WHERE id=${planOverId}`) : null },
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
      { plan_id: planId, employment_id: 1008, base_amount_cents: 500000, effective_from: '2027-09-01', effective_to: '2027-12-31' },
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
      '福利登记 201 且 DB 落库；PAYROLL_SPECIALIST 无 benefit.manage 被拒 403；参保区间完全超出方案有效期应被拒（若 201 则复现 BUG-0199）',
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

      const txExpired = await admin.post('/v1/benefits/transactions', { enrollment_id: enrId, period: '2027-09' }, { idempotencyKey: newKey('r25-btxexpired') })
      const txExpiredId = Number(j(txExpired).id)
      let revExpired = null
      if (txExpiredId) {
        created.expiredBenefitTransactionId = txExpiredId
        revExpired = await admin.post(`/v1/benefits/transactions/${txExpiredId}/reverse`, { reason: 'AI_TEST R25 越界月份缴费的正式冲正' }, { idempotencyKey: newKey('r25-btxexpiredrev') })
      }
      rec(
        'R25-B4-BENEFIT-COVERAGE-VALIDITY',
        txExpired.status === 201 ? 'BUG-0187' : '',
        '参保有效期结束后的 2027-09 缴费应被拒 409/422；若 201 RECORDED 则复现 BUG-0187（已立即正式冲正，净额归零）',
        [409, 422].includes(txExpired.status),
        { status: txExpired.status, id: txExpiredId, reason: txExpired.body?.data?.reason, fields: txExpired.body?.data?.fields, db: txExpiredId ? row(`SELECT id,period,entry_type,employee_amount_cents,employer_amount_cents,status FROM benefit_transactions WHERE id=${txExpiredId}`) : null, reversed: !!revExpired, revStatus: revExpired?.status, revId: revExpired ? j(revExpired).id : null },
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
    leaveReq.status === 201 && leaveCase > 0 && projRow?.state === 'PENDING' && one(`SELECT status FROM cases WHERE id=${leaveCase}`) === 'SUBMITTED' && Number(leaveAfterReq?.reserved) > Number(leaveBefore?.reserved),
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
    const projAfter = one(`SELECT state FROM leave_request_projections WHERE case_id=${leaveCase}`)
    rec(
      'R25-L3-LEAVE-APPROVE',
      '',
      '主管审批请假 Case 200 effect APPLIED，projection APPROVED，RESERVE→CONSUME 且余额与申请后一致',
      appr.status === 200 && one(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${leaveCase}`) === 'APPROVED|APPLIED' && projAfter === 'APPROVED' && Number(balAfterAppr?.reserved) === Number(leaveBefore?.reserved) && Number(balAfterAppr?.consumed) === Number(leaveBefore?.consumed) + 960 && Number(balAfterAppr?.balance) === Number(leaveAfterReq?.balance),
      { status: appr.status, effect: one(`SELECT effect_status FROM cases WHERE id=${leaveCase}`), members, projection: projAfter, balanceBefore: leaveBefore, balanceAfterRequest: leaveAfterReq, balanceAfterApprove: balAfterAppr, ledgerRows: db.rows(`SELECT id,account,quantity_minutes,source_type,source_id,case_id FROM leave_ledger_entries WHERE employment_id=2 ORDER BY id DESC LIMIT 4`), reason: appr.body?.data?.reason, fields: appr.body?.data?.fields },
    )
    const revoke = await hr.post(`/v1/time/leave/requests/${leaveCase}/revoke`, { reason: 'AI_TEST R25 管理撤销已批准年假' }, { idempotencyKey: newKey('r25-leaverevoke') })
    const balAfterRevoke = row(`SELECT granted,reserved,consumed,balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=1 ORDER BY id DESC LIMIT 1`)
    rec(
      'R25-L4-LEAVE-REVOKE',
      '',
      'HR 管理撤销已批准请假返回明确结果；若成功，projection/ledger/balance 应冲回并保持一致',
      [200, 201, 409].includes(revoke.status) && (revoke.status === 200 ? Number(balAfterRevoke?.balance) === Number(leaveBefore?.balance) : true),
      { status: revoke.status, reason: revoke.body?.data?.reason, projection: one(`SELECT state FROM leave_request_projections WHERE case_id=${leaveCase}`), balanceBefore: leaveBefore, balanceAfterRevoke: balAfterRevoke, ledger: db.rows(`SELECT id,account,quantity_minutes,source_type,source_id,case_id FROM leave_ledger_entries WHERE employment_id=2 ORDER BY id DESC LIMIT 5`) },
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
