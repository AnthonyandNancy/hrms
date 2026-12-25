// Follow-up for failed offboarding effect retry, terminated contract renewal,
// and rehire.
const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, stamp, j, createRecorder, db } = require('./http-client.cjs')

const ST = stamp()
const ledgerFile = path.join(__dirname, '..', 'r25-data-ledger.json')
const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
const empId = ledger.batches['batch2-lifecycle'].onboardingEmploymentId
const offUid = ledger.batches['batch2-lifecycle'].offboardUserId
const { rec, flush } = createRecorder(path.join(__dirname, '..', 'batch2b-offboard-rehire.json'), {
  batch: 'offboard-rehire-followup',
})
const one = q => {
  const r = db.one(q)
  return r ? Object.values(r)[0] : null
}
const row = q => db.one(q)

async function main() {
  const al = await login('demo.admin')
  if (al.status !== 200) throw new Error('admin login failed')
  const admin = client(al.session)
  const hl = await login('demo.hr')
  if (hl.status !== 200) throw new Error('hr login failed')
  const hr = client(hl.session)

  // Find latest failed offboard effect for this employment.
  const eff = db.one(
    `SELECT e.id,e.case_id,e.status FROM effects e JOIN cases c ON c.id=e.case_id WHERE c.type='OFFBOARD' AND e.effect_type='lifecycle.offboard' AND e.status='FAILED' AND JSON_UNQUOTE(JSON_EXTRACT(c.payload_json,'$.employment_id'))='${empId}' ORDER BY e.id DESC LIMIT 1`,
  )
  let retry = { status: 0 }
  if (eff) {
    retry = await admin.post(
      `/v1/effects/${eff.id}/retry`,
      { reason: 'AI_TEST R25 离职清单已全部完成，重试离职生效' },
      { idempotencyKey: newKey('r25-effretry') },
    )
  }
  const caseAfter = eff ? row(`SELECT id,status,effect_status FROM cases WHERE id=${eff.case_id}`) : null
  const empAfter = row(`SELECT id,status,termination_date FROM employments WHERE id=${empId}`)
  const userAfter = row(`SELECT id,status,auth_version FROM users WHERE id=${offUid}`)
  const revoked = one(`SELECT COUNT(*) FROM sessions WHERE user_id=${offUid} AND revoked_at IS NOT NULL`)
  const assignments = db.rows(`SELECT id,org_unit_id,valid_to FROM assignments WHERE employment_id=${empId} ORDER BY id`)
  rec(
    'R25-L16-OFFBOARD-RETRY-EFFECT',
    '',
    '补齐离职清单后管理员重试失败 effect 200，Case effect APPLIED，员工 TERMINATED、任职关闭、账号 auth_version 递增且会话吊销',
    !!eff &&
      retry.status === 200 &&
      caseAfter?.effect_status === 'APPLIED' &&
      empAfter?.status === 'TERMINATED' &&
      Number(userAfter?.auth_version) >= 2 &&
      Number(revoked) >= 1,
    {
      effectId: eff?.id,
      retryStatus: retry.status,
      retryCode: retry.body?.code,
      retryReason: retry.body?.data?.reason,
      caseAfter,
      empAfter,
      userAfter,
      revokedSessions: revoked,
      assignments,
      fields: retry.body?.data?.fields,
    },
  )

  if (empAfter?.status === 'TERMINATED') {
    // Terminated contract renewal negative
    const beforeCount = Number(one(`SELECT COUNT(*) FROM employment_contracts WHERE employment_id=${empId}`))
    const crLife = await admin.post(
      '/v1/lifecycle/contract-renewals',
      { employment_id: empId, effective_date: '2027-07-01', effective_to: '2028-06-30', base_salary_minor: 1600000, submit: true },
      { idempotencyKey: newKey('r25-crlife2') },
    )
    const crCase = Number(j(crLife).case_id)
    let appr = null
    if (crCase) {
      appr = await hr.post(`/v1/cases/${crCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 已离职续签负测' }, { idempotencyKey: newKey('r25-crlifeapp2') })
    }
    const afterCount = Number(one(`SELECT COUNT(*) FROM employment_contracts WHERE employment_id=${empId}`))
    const applied = crCase ? one(`SELECT effect_status FROM cases WHERE id=${crCase}`) === 'APPLIED' : false
    rec(
      'R25-L17-CONTRACT-RENEW-TERMINATED',
      applied ? 'BUG-CONTRACT-RENEW-TERMINATED' : '',
      '已离职员工合同续签应被拒绝或 effect FAILED，不产生新的有效合同',
      crLife.status >= 400 || !applied,
      { create: crLife.status, caseId: crCase, approve: appr?.status, effect: crCase ? one(`SELECT effect_status FROM cases WHERE id=${crCase}`) : null, beforeCount, afterCount, reason: crLife.body?.data?.reason || appr?.body?.data?.reason, contracts: db.rows(`SELECT id,status,start_date,end_date FROM employment_contracts WHERE employment_id=${empId} ORDER BY id`) },
    )

    // Rehire
    const personId = Number(one(`SELECT person_id FROM employments WHERE id=${empId}`))
    const reNo = `AI_R25_REH_${ST}`.slice(0, 64)
    const reh = await admin.post(
      '/v1/lifecycle/rehires',
      {
        person_id: personId,
        previous_employment_id: empId,
        employee_no: reNo,
        org_unit_id: 1,
        hire_date: '2027-08-01',
        employment_type: 'FULL_TIME',
        seniority_rule: 'PRESERVE_ORIGINAL',
        terms: { work_location: '上海', work_schedule: 'STANDARD', base_salary_minor: 1800000, salary_currency: 'CNY' },
        submit: true,
      },
      { idempotencyKey: newKey('r25-reh2') },
    )
    const rehCase = Number(j(reh).case_id)
    let rehAppr = null
    let rehEmp = 0
    if (rehCase) {
      rehAppr = await hr.post(`/v1/cases/${rehCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 返聘审批' }, { idempotencyKey: newKey('r25-rehapp2') })
      rehEmp = Number(one(`SELECT result_employment_id FROM lifecycle_intents WHERE case_id=${rehCase}`))
    }
    const oldSeniority = one(`SELECT seniority_start_date FROM employments WHERE id=${empId}`)
    const newSeniority = rehEmp ? one(`SELECT seniority_start_date FROM employments WHERE id=${rehEmp}`) : null
    rec(
      'R25-L18-REHIRE',
      '',
      '已离职员工返聘 Case 201/审批 200 APPLIED，创建新雇佣并保留原司龄起始日',
      reh.status === 201 && rehCase > 0 && rehAppr?.status === 200 && rehEmp > 0 && newSeniority === oldSeniority,
      { create: reh.status, caseId: rehCase, approve: rehAppr?.status, rehEmp, oldSeniority, newSeniority, newEmp: rehEmp ? row(`SELECT id,employee_no,status,hire_date,seniority_start_date FROM employments WHERE id=${rehEmp}`) : null, reason: rehAppr?.body?.data?.reason, fields: rehAppr?.body?.data?.fields || reh.body?.data?.fields },
    )
    ledger.batches['batch2b-offboard-rehire'] = { empId, rehEmp, rehCase, at: new Date().toISOString() }
    fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
  } else {
    rec('R25-L17-CONTRACT-RENEW-TERMINATED', '', '前置离职未生效，无法执行已离职续签负测', false, { status: 'BLOCKED', empStatus: empAfter?.status })
    rec('R25-L18-REHIRE', '', '前置离职未生效，无法执行返聘', false, { status: 'BLOCKED', empStatus: empAfter?.status })
  }

  flush({})
}

main().catch(e => {
  console.error(e.message)
  flush({ error: e.message })
  process.exit(1)
})
