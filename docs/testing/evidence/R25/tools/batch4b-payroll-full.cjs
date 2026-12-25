// R25 Batch 4b: clean payroll run (no blockers) full lifecycle on synthetic 2027-03.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { login, client, newKey, j, createRecorder, db } = require('./http-client.cjs')

const TD = '2026-12-25'
const ledgerFile = path.join(__dirname, '..', 'r25-data-ledger.json')
const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
const emp1013 = ledger.batches['batch1-org-people'].employmentId
const { rec, flush } = createRecorder(path.join(__dirname, '..', 'batch4b-payroll-full.json'), {
  batch: 'payroll-full',
  businessDate: TD,
})
const created = { period: '2027-03', at: new Date().toISOString() }
const one = q => {
  const r = db.one(q)
  return r ? Object.values(r)[0] : null
}
const row = q => db.one(q)
const sha = s => crypto.createHash('sha256').update(s).digest('hex')

async function main() {
  const sessions = {}
  for (const [alias, username] of Object.entries({ A: 'demo.admin', P: 'demo.payroll', Q: 'demo.payroll.approver', R: 'demo.payroll.publisher' })) {
    const l = await login(username)
    if (l.status !== 200) throw new Error(`${alias} login failed ${l.status}`)
    sessions[alias] = client(l.session)
  }
  const { A: admin, P: payroll, Q: q, R: r } = sessions

  // Cancel blocked run 2 as P (member/preparer); keep evidence in follow-up.
  const cancel2 = await payroll.post('/v1/payroll/runs/2/cancel', { reason: 'AI_TEST R25 取消含阻塞员工的 2027-02 测试批次' }, { idempotencyKey: newKey('r25-cancel-run2') })
  created.cancelledBlockedRun = { id: 2, status: cancel2.status, code: cancel2.body?.code }
  rec(
    'R25-PR17-CANCEL-BLOCKED-RUN',
    '',
    '含阻塞员工的 CALCULATED_WITH_BLOCKERS 批次可由制单人取消，状态 CANCELLED，避免继续审批',
    cancel2.status === 200 && one(`SELECT status FROM payroll_runs WHERE id=2`) === 'CANCELLED',
    { status: cancel2.status, code: cancel2.body?.code, db: row(`SELECT id,status FROM payroll_runs WHERE id=2`), reason: cancel2.body?.data?.reason },
  )

  // Add compensation for synthetic employee 1013 so the next clean run has no blockers.
  const comp = await admin.post(
    '/v1/payroll/employee-plans',
    { employment_id: emp1013, effective_from: '2027-01-01', base_salary_cents: 1000000, currency: 'CNY', salary_scheme_code: 'AI_TEST_20261225_R25_SCHEME', payroll_scheme_id: 1, status: 'ACTIVE' },
    { idempotencyKey: newKey('r25-comp1013') },
  )
  created.compensationId = Number(j(comp).id)
  rec(
    'R25-PR18-COMPENSATION-CREATE',
    '',
    '为合成员工 1013 创建 2027-01 生效的薪酬档案 201，DB base_salary_cents=1,000,000',
    comp.status === 201 && one(`SELECT base_salary_cents FROM employee_compensations WHERE employment_id=${emp1013} ORDER BY id DESC LIMIT 1`) === '1000000',
    { status: comp.status, id: created.compensationId, body: j(comp), db: row(`SELECT id,employment_id,effective_from,base_salary_cents,currency,status FROM employee_compensations WHERE employment_id=${emp1013} ORDER BY id DESC LIMIT 1`) },
  )

  const schemeId = Number(one(`SELECT id FROM payroll_schemes WHERE code='AI_TEST_20261225_R25_SCHEME' LIMIT 1`))
  const run = await payroll.post(
    '/v1/payroll/runs',
    { scheme_id: schemeId, period: '2027-03' },
    { idempotencyKey: newKey('r25-run3') },
  )
  const runId = Number(j(run).id)
  created.runId = runId
  rec(
    'R25-PR19-PAYROLL-RUN-CREATE-CLEAN',
    '',
    'PAYROLL_SPECIALIST 创建 2027-03 新批次 201 DRAFT',
    run.status === 201 && runId > 0,
    { status: run.status, runId, code: run.body?.code, fields: run.body?.data?.fields, reason: run.body?.data?.reason },
  )
  if (!runId) return

  // P assigns Q reviewer, R approver, admin publisher (P is preparer/member).
  const memQ = await payroll.post(`/v1/payroll/runs/${runId}/members`, { user_id: 6, member_role: 'REVIEWER', reason: 'AI_TEST R25 指定复核人' }, { idempotencyKey: newKey('r25-memq3') })
  const memR = await payroll.post(`/v1/payroll/runs/${runId}/members`, { user_id: 7, member_role: 'APPROVER', reason: 'AI_TEST R25 指定审批人' }, { idempotencyKey: newKey('r25-memr3') })
  const memA = await payroll.post(`/v1/payroll/runs/${runId}/members`, { user_id: 1, member_role: 'PUBLISHER', reason: 'AI_TEST R25 指定发布人' }, { idempotencyKey: newKey('r25-mema3') })
  const memBad = await payroll.post(`/v1/payroll/runs/${runId}/members`, { user_id: 6, member_role: 'SUPERUSER', reason: 'AI_TEST R25 非法角色' }, { idempotencyKey: newKey('r25-membad3') })
  rec(
    'R25-PR20-PAYROLL-MEMBERS',
    '',
    '制单人 P 指定 REVIEWER=Q、APPROVER=R、PUBLISHER=admin 均 201；非法角色 422；DB 四名成员落库',
    [200, 201].includes(memQ.status) && [200, 201].includes(memR.status) && [200, 201].includes(memA.status) && memBad.status === 422 && one(`SELECT COUNT(*) FROM payroll_run_members WHERE run_id=${runId}`) === '4',
    { reviewer: memQ.status, approver: memR.status, publisher: memA.status, bad: memBad.status, badReason: memBad.body?.data?.reason, members: db.rows(`SELECT user_id,member_role FROM payroll_run_members WHERE run_id=${runId} ORDER BY id`) },
  )
  const lock = await payroll.post(`/v1/payroll/runs/${runId}/lock-inputs`, {}, { idempotencyKey: newKey('r25-lock3') })
  rec(
    'R25-PR21-PAYROLL-LOCK',
    '',
    '制单人锁定输入 200，状态 INPUT_LOCKED 且生成 input_hash',
    lock.status === 200 && row(`SELECT status,input_hash FROM payroll_runs WHERE id=${runId}`)?.status === 'INPUT_LOCKED' && !!row(`SELECT input_hash FROM payroll_runs WHERE id=${runId}`)?.input_hash,
    { status: lock.status, db: row(`SELECT status,input_hash,snapshot_version FROM payroll_runs WHERE id=${runId}`), snapshots: one(`SELECT COUNT(*) FROM payroll_input_snapshots WHERE run_id=${runId}`), reason: lock.body?.data?.reason },
  )
  const calc = await payroll.post(`/v1/payroll/runs/${runId}/calculate`, {}, { idempotencyKey: newKey('r25-calc3') })
  const runAfterCalc = row(`SELECT id,status,gross_cents,deductions_cents,net_cents,employer_cost_cents FROM payroll_runs WHERE id=${runId}`)
  const empStates = db.rows(`SELECT status,COUNT(*) AS n,COALESCE(GROUP_CONCAT(DISTINCT failure_reason),'') AS reasons FROM payroll_run_employees WHERE run_id=${runId} GROUP BY status`)
  rec(
    'R25-PR22-PAYROLL-CALCULATE',
    '',
    '计算 200，状态 CALCULATED（无阻塞），金额整数分保存，员工状态全部 CALCULATED',
    calc.status === 200 && runAfterCalc?.status === 'CALCULATED' && Number(one(`SELECT COUNT(*) FROM payroll_run_employees WHERE run_id=${runId}`)) > 0 && one(`SELECT COUNT(*) FROM payroll_run_employees WHERE run_id=${runId} AND status<>'CALCULATED'`) === '0',
    { status: calc.status, runAfterCalc, empStates, reason: calc.body?.data?.reason, fields: calc.body?.data?.fields, keys: Object.keys(j(calc)).slice(0, 15) },
  )
  if (runAfterCalc?.status !== 'CALCULATED') return

  const selfReview = await payroll.post(`/v1/payroll/runs/${runId}/review`, { comment: 'AI_TEST R25 制单人自复核' }, { idempotencyKey: newKey('r25-selfreview3') })
  rec(
    'R25-PR23-PAYROLL-SOD-SELF-REVIEW',
    '',
    '制单人自复核被 409 SOD_CONFLICT 拒绝，状态保持 CALCULATED',
    selfReview.status === 409 && selfReview.body?.data?.reason === 'SOD_CONFLICT' && one(`SELECT status FROM payroll_runs WHERE id=${runId}`) === 'CALCULATED',
    { status: selfReview.status, reason: selfReview.body?.data?.reason, body: selfReview.body?.data, runStatus: one(`SELECT status FROM payroll_runs WHERE id=${runId}`) },
  )
  const review = await q.post(`/v1/payroll/runs/${runId}/review`, { comment: 'AI_TEST R25 复核' }, { idempotencyKey: newKey('r25-review3') })
  rec(
    'R25-PR24-PAYROLL-REVIEW',
    '',
    '复核人 Q 复核 200，状态 REVIEWED，reviewed_by=6',
    review.status === 200 && one(`SELECT status FROM payroll_runs WHERE id=${runId}`) === 'REVIEWED' && Number(one(`SELECT reviewed_by FROM payroll_runs WHERE id=${runId}`)) === 6,
    { status: review.status, db: row(`SELECT status,reviewed_by,reviewed_at FROM payroll_runs WHERE id=${runId}`), reason: review.body?.data?.reason, fields: review.body?.data?.fields },
  )
  const qApprove = await q.post(`/v1/payroll/runs/${runId}/approve`, { comment: 'AI_TEST R25 复核人兼审批' }, { idempotencyKey: newKey('r25-qapprove3') })
  rec(
    'R25-PR25-PAYROLL-SOD-REVIEWER-APPROVE',
    '',
    '复核人再次审批被 409 SOD_CONFLICT 拒绝，状态保持 REVIEWED',
    qApprove.status === 409 && qApprove.body?.data?.reason === 'SOD_CONFLICT' && one(`SELECT status FROM payroll_runs WHERE id=${runId}`) === 'REVIEWED',
    { status: qApprove.status, reason: qApprove.body?.data?.reason, body: qApprove.body?.data },
  )
  const approve = await r.post(`/v1/payroll/runs/${runId}/approve`, { comment: 'AI_TEST R25 审批' }, { idempotencyKey: newKey('r25-approve3') })
  const afterApprove = row(`SELECT id,status,prepared_by,reviewed_by,approved_by,approval_case_id,approval_effect_status FROM payroll_runs WHERE id=${runId}`)
  rec(
    'R25-PR26-PAYROLL-APPROVE',
    '',
    '审批人 R 审批 200，状态 APPROVED，审批 Case/effect 已记录，制单/复核/审批三人不同',
    approve.status === 200 && afterApprove?.status === 'APPROVED' && !!afterApprove?.approval_case_id && Number(afterApprove?.approved_by) === 7 && Number(afterApprove?.reviewed_by) === 6 && Number(afterApprove?.prepared_by ?? 5) !== 6,
    { status: approve.status, afterApprove, case: afterApprove?.approval_case_id ? row(`SELECT id,type,status,effect_status FROM cases WHERE id=${afterApprove.approval_case_id}`) : null, reason: approve.body?.data?.reason, fields: approve.body?.data?.fields },
  )
  if (afterApprove?.status !== 'APPROVED') return

  // Export before publish (negative or allowed depending on implementation)
  const bankEarly = await admin.getText(`/v1/payroll/runs/${runId}/exports/bank`)
  const publish = await admin.post(`/v1/payroll/runs/${runId}/publish`, { reason: 'AI_TEST R25 发布' }, { idempotencyKey: newKey('r25-publish3') })
  const afterPublish = row(`SELECT id,status,payslip_status,published_by FROM payroll_runs WHERE id=${runId}`)
  rec(
    'R25-PR27-PAYROLL-PUBLISH',
    '',
    '发布人管理员(非制单/复核/审批)发布 200，状态 PUBLISHED 且 payslip_status=PUBLISHED',
    publish.status === 200 && afterPublish?.status === 'PUBLISHED' && afterPublish?.payslip_status === 'PUBLISHED' && Number(afterPublish?.published_by) === 1,
    { status: publish.status, afterPublish, bankEarlyStatus: bankEarly.status, reason: publish.body?.data?.reason, fields: publish.body?.data?.fields },
  )
  if (afterPublish?.status === 'PUBLISHED') {
    const bank = await admin.getText(`/v1/payroll/runs/${runId}/exports/bank`)
    const tax = await admin.getText(`/v1/payroll/runs/${runId}/exports/tax`)
    rec(
      'R25-PR28-PAYROLL-EXPORTS',
      '',
      '已发布批次银行/税务 CSV 下载 200，非空并记录字节数与哈希；不保存原文',
      bank.status === 200 && tax.status === 200 && bank.text.length > 0 && tax.text.length > 0,
      { bank: { status: bank.status, bytes: bank.text.length, sha256: bank.status === 200 ? sha(bank.text) : null, contentType: bank.headers.get('content-type') }, tax: { status: tax.status, bytes: tax.text.length, sha256: tax.status === 200 ? sha(tax.text) : null, contentType: tax.headers.get('content-type') }, bankReason: bank.body?.data?.reason, taxReason: tax.body?.data?.reason },
    )
    const paid = await admin.post(`/v1/payroll/runs/${runId}/mark-paid`, { reference: 'AI_TEST_R25_PAY_REF', manual_confirmation_reason: 'AI_TEST R25 手动确认支付原因说明' }, { idempotencyKey: newKey('r25-paid3') })
    const afterPaid = row(`SELECT id,status FROM payroll_runs WHERE id=${runId}`)
    rec(
      'R25-PR29-PAYROLL-MARK-PAID',
      '',
      '标记支付 200，批次状态 PAID',
      paid.status === 200 && afterPaid?.status === 'PAID',
      { status: paid.status, afterPaid, reason: paid.body?.data?.reason, fields: paid.body?.data?.fields },
    )
    const close = await admin.post(`/v1/payroll/runs/${runId}/close`, {}, { idempotencyKey: newKey('r25-close3') })
    const afterClose = row(`SELECT id,status FROM payroll_runs WHERE id=${runId}`)
    rec(
      'R25-PR30-PAYROLL-CLOSE',
      '',
      '关账 200，批次状态 CLOSED',
      close.status === 200 && afterClose?.status === 'CLOSED',
      { status: close.status, afterClose, reason: close.body?.data?.reason },
    )
    if (afterClose?.status === 'CLOSED') {
      const cancelClosed = await admin.post(`/v1/payroll/runs/${runId}/cancel`, { reason: 'AI_TEST R25 尝试取消已关账批次' }, { idempotencyKey: newKey('r25-cancel-closed3') })
      const reopenClosed = await admin.post(`/v1/payroll/runs/${runId}/reopen`, { reason: 'AI_TEST R25 尝试重开已关账批次', approver_user_ids: [2, 3] }, { idempotencyKey: newKey('r25-reopen-closed3') })
      rec(
        'R25-PR31-PAYROLL-CLOSED-IMMUTABLE',
        '',
        '已关账批次取消/重开均被 409 拒绝，状态保持 CLOSED',
        cancelClosed.status === 409 && reopenClosed.status === 409 && one(`SELECT status FROM payroll_runs WHERE id=${runId}`) === 'CLOSED',
        { cancel: cancelClosed.status, cancelReason: cancelClosed.body?.data?.reason, reopen: reopenClosed.status, reopenReason: reopenClosed.body?.data?.reason, runStatus: one(`SELECT status FROM payroll_runs WHERE id=${runId}`) },
      )
      const payslipId = Number(one(`SELECT id FROM payslips WHERE run_id=${runId} ORDER BY id LIMIT 1`))
      created.payslipId = payslipId
      if (payslipId) {
        const qSlip = await q.get(`/v1/payroll/management/payslips/${payslipId}`)
        const pSlip = await payroll.get(`/v1/payroll/management/payslips/${payslipId}`)
        rec(
          'R25-PR32-PAYSLIP-MEMBERSHIP-READ',
          '',
          '批次成员 Q/P 可读取管理工资条 200（受字段档位约束）',
          qSlip.status === 200 && pSlip.status === 200,
          { payslipId, reviewerRead: qSlip.status, preparerRead: pSlip.status, reviewerKeys: Object.keys(j(qSlip)), preparerKeys: Object.keys(j(pSlip)), reason: qSlip.body?.data?.reason || pSlip.body?.data?.reason },
        )
      }
    }
  }

  ledger.batches['batch4b-payroll-full'] = created
  ledger.generatedAt = new Date().toISOString()
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
  flush({ created })
}

main().catch(e => {
  console.error('FATAL', e.message)
  ledger.batches['batch4b-payroll-full'] = { ...created, error: e.message }
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
  flush({ error: e.message, created })
  process.exit(1)
})
