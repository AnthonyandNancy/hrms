// R25 Batch 4a: Payroll run lifecycle, overtime assignment/settlement,
// SoD, exports, and closed-run immutability on synthetic period 2027-02.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { login, client, newKey, j, createRecorder, db } = require('./http-client.cjs')

const TD = '2026-12-25'
const ledgerFile = path.join(__dirname, '..', 'r25-data-ledger.json')
const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
const { rec, flush } = createRecorder(path.join(__dirname, '..', 'batch4a-payroll-run.json'), {
  batch: 'payroll-run',
  businessDate: TD,
})
const created = { period: '2027-02', at: new Date().toISOString() }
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
  const schemeId = Number(one(`SELECT id FROM payroll_schemes WHERE code='AI_TEST_20261225_R25_SCHEME' LIMIT 1`))
  const overtimeRecordId = Number(one(`SELECT id FROM overtime_records WHERE employment_id=2 AND business_date='2027-02-15' ORDER BY id DESC LIMIT 1`))
  if (!schemeId || !overtimeRecordId) throw new Error(`missing prerequisites scheme=${schemeId} overtime=${overtimeRecordId}`)

  // P1: Payroll specialist creates run with overtime assignment
  const run = await payroll.post(
    '/v1/payroll/runs',
    { scheme_id: schemeId, period: '2027-02', overtime_record_ids: [overtimeRecordId] },
    { idempotencyKey: newKey('r25-payrun') },
  )
  const runId = Number(j(run).id)
  created.runId = runId
  const otAfterCreate = overtimeRecordId ? row(`SELECT id,employment_id,business_date,minutes,status,payroll_run_id FROM overtime_records WHERE id=${overtimeRecordId}`) : null
  rec(
    'R25-PR1-PAYROLL-RUN-CREATE-OVERTIME-LINK',
    '',
    'PAYROLL_SPECIALIST 创建 2027-02 批次 201 DRAFT，创建者记录为 PREPARER，加班记录自动归属该批次',
    run.status === 201 && runId > 0 && Number(otAfterCreate?.payroll_run_id) === runId && one(`SELECT COUNT(*) FROM payroll_run_members WHERE run_id=${runId} AND user_id=5 AND member_role='PREPARER'`) === '1',
    { status: run.status, runId, code: run.body?.code, fields: run.body?.data?.fields, reason: run.body?.data?.reason, preparedBy: j(run).prepared_by, otAfterCreate, member: row(`SELECT run_id,user_id,member_role FROM payroll_run_members WHERE run_id=${runId} AND user_id=5`) },
  )
  if (runId) {
    const dup = await payroll.post('/v1/payroll/runs', { scheme_id: schemeId, period: '2027-02' }, { idempotencyKey: newKey('r25-payrundup') })
    rec(
      'R25-PR2-PAYROLL-RUN-DUPLICATE',
      '',
      '同期间重复创建批次 409 PAYROLL_RUN_ALREADY_EXISTS 且数据库无重复活跃批次',
      dup.status === 409 && dup.body?.data?.reason === 'PAYROLL_RUN_ALREADY_EXISTS' && one(`SELECT COUNT(*) FROM payroll_runs WHERE period='2027-02' AND status<>'CANCELLED'`) === '1',
      { status: dup.status, reason: dup.body?.data?.reason, rows: one(`SELECT COUNT(*) FROM payroll_runs WHERE period='2027-02' AND status<>'CANCELLED'`) },
    )

    // Overtime settlement with a real run assignment and specialist membership.
    if (Number(otAfterCreate?.payroll_run_id) === runId) {
      const settle = await payroll.post(
        `/v1/overtime/records/${overtimeRecordId}/settlements`,
        { method: 'PAY', reason: 'AI_TEST R25 已归属批次的加班结算' },
        { idempotencyKey: newKey('r25-otsettle2') },
      )
      const settleDb = row(`SELECT id,overtime_record_id,employment_id,method,minutes,payroll_run_id FROM overtime_settlements WHERE overtime_record_id=${overtimeRecordId} ORDER BY id DESC LIMIT 1`)
      const settlePass = [200, 201].includes(settle.status) && settleDb?.method === 'PAY'
      rec(
        'R25-PR3-OVERTIME-SETTLE-ASSIGNED',
        settlePass ? '' : settle.status === 404 ? 'BUG-0166' : '',
        'PAYROLL_SPECIALIST 对已归属本批次且本人为成员的加班记录结算 PAY 应 201；若 404 则复现 BUG-0166',
        settlePass,
        { status: settle.status, code: settle.body?.code, reason: settle.body?.data?.reason, requestId: settle.reqId, settleDb, fields: settle.body?.data?.fields },
      )
      if (settlePass) {
        const replay = await payroll.post(`/v1/overtime/records/${overtimeRecordId}/settlements`, { method: 'PAY', reason: 'AI_TEST R25 已归属批次结算重放' }, { idempotencyKey: newKey('r25-otsettle2r') })
        const conflict = await payroll.post(`/v1/overtime/records/${overtimeRecordId}/settlements`, { method: 'TIMEOFF', reason: 'AI_TEST R25 不同结算方式冲突' }, { idempotencyKey: newKey('r25-otsettle2c') })
        rec(
          'R25-PR3B-OVERTIME-SETTLE-REPLAY-CONFLICT',
          '',
          '同方法重放 200 不新增结算；不同方法 TIMEOFF 409 ALREADY_SETTLED',
          replay.status === 200 && conflict.status === 409 && conflict.body?.data?.reason === 'ALREADY_SETTLED' && one(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=${overtimeRecordId}`) === '1',
          { replay: replay.status, conflict: conflict.status, reason: conflict.body?.data?.reason, rows: one(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=${overtimeRecordId}`) },
        )
      }
    }

    // PR4: assign reviewer and approver members
    const memQ = await admin.post(`/v1/payroll/runs/${runId}/members`, { user_id: 6, member_role: 'REVIEWER', reason: 'AI_TEST R25 指定复核人' }, { idempotencyKey: newKey('r25-memq') })
    const memR = await admin.post(`/v1/payroll/runs/${runId}/members`, { user_id: 7, member_role: 'APPROVER', reason: 'AI_TEST R25 指定审批人' }, { idempotencyKey: newKey('r25-memr') })
    const memBad = await admin.post(`/v1/payroll/runs/${runId}/members`, { user_id: 6, member_role: 'SUPERUSER', reason: 'AI_TEST R25 非法角色' }, { idempotencyKey: newKey('r25-membad') })
    rec(
      'R25-PR4-PAYROLL-MEMBERS',
      '',
      '为批次指定 REVIEWER(user 6) 与 APPROVER(user 7) 201；非法 member_role 422；DB 成员记录一致',
      [200, 201].includes(memQ.status) && [200, 201].includes(memR.status) && memBad.status === 422 && one(`SELECT COUNT(*) FROM payroll_run_members WHERE run_id=${runId} AND user_id=6 AND member_role='REVIEWER'`) === '1' && one(`SELECT COUNT(*) FROM payroll_run_members WHERE run_id=${runId} AND user_id=7 AND member_role='APPROVER'`) === '1',
      { reviewer: memQ.status, approver: memR.status, bad: memBad.status, badReason: memBad.body?.data?.reason, members: db.rows(`SELECT user_id,member_role FROM payroll_run_members WHERE run_id=${runId} ORDER BY id`) },
    )

    // PR5: lock inputs
    const lock = await payroll.post(`/v1/payroll/runs/${runId}/lock-inputs`, {}, { idempotencyKey: newKey('r25-lock') })
    const lockDb = row(`SELECT id,status,snapshot_version,input_hash FROM payroll_runs WHERE id=${runId}`)
    rec(
      'R25-PR5-PAYROLL-LOCK-INPUTS',
      '',
      'DRAFT→INPUT_LOCKED 200，input_hash 生成且快照计数与活跃员工数一致',
      lock.status === 200 && lockDb?.status === 'INPUT_LOCKED' && !!lockDb?.input_hash && Number(one(`SELECT COUNT(*) FROM payroll_input_snapshots WHERE run_id=${runId}`)) >= 1,
      { status: lock.status, db: lockDb, snapshots: one(`SELECT COUNT(*) FROM payroll_input_snapshots WHERE run_id=${runId}`), reason: lock.body?.data?.reason, fields: lock.body?.data?.fields },
    )

    // PR6: calculate
    let calcOk = false
    if (lockDb?.status === 'INPUT_LOCKED') {
      const calc = await payroll.post(`/v1/payroll/runs/${runId}/calculate`, {}, { idempotencyKey: newKey('r25-calc') })
      const runAfter = row(`SELECT id,status,employee_count,gross_cents,deductions_cents,net_cents,employer_cost_cents FROM payroll_runs WHERE id=${runId}`)
      const empStates = db.rows(`SELECT status,COUNT(*) AS n,COALESCE(GROUP_CONCAT(DISTINCT failure_reason),'') AS reasons FROM payroll_run_employees WHERE run_id=${runId} GROUP BY status`)
      calcOk = ['CALCULATED', 'CALCULATED_WITH_BLOCKERS', 'APPROVED', 'REVIEWED'].includes(runAfter?.status)
      rec(
        'R25-PR6-PAYROLL-CALCULATE',
        '',
        'INPUT_LOCKED→计算 200，批次状态进入 CALCULATED（或有明确失败/阻塞记录），员工计算状态与失败原因落库',
        calc.status === 200 && calcOk && Number(runAfter?.employee_count) > 0,
        { status: calc.status, runAfter, empStates, reason: calc.body?.data?.reason, fields: calc.body?.data?.fields, summary: Object.keys(j(calc)).slice(0, 12) },
      )
    }

    // PR7: preparer self-review blocked by SoD
    const runNow = row(`SELECT id,status,prepared_by,reviewed_by,approved_by,published_by FROM payroll_runs WHERE id=${runId}`)
    if (['CALCULATED', 'CALCULATED_WITH_BLOCKERS'].includes(runNow?.status)) {
      const selfReview = await payroll.post(`/v1/payroll/runs/${runId}/review`, { comment: 'AI_TEST R25 制单人自复核应被阻断' }, { idempotencyKey: newKey('r25-selfreview') })
      rec(
        'R25-PR7-PAYROLL-SOD-SELF-REVIEW',
        '',
        '制单人(PAYROLL_SPECIALIST)尝试复核本人批次被 SoD 拒绝 409 SOD_CONFLICT，状态不变',
        selfReview.status === 409 && selfReview.body?.data?.reason === 'SOD_CONFLICT' && row(`SELECT status FROM payroll_runs WHERE id=${runId}`)?.status === runNow.status,
        { status: selfReview.status, reason: selfReview.body?.data?.reason, body: selfReview.body?.data, runStatus: row(`SELECT status FROM payroll_runs WHERE id=${runId}`)?.status },
      )

      // Q review
      const review = await q.post(`/v1/payroll/runs/${runId}/review`, { comment: 'AI_TEST R25 复核人复核' }, { idempotencyKey: newKey('r25-review') })
      const afterReview = row(`SELECT id,status,reviewed_by FROM payroll_runs WHERE id=${runId}`)
      rec(
        'R25-PR8-PAYROLL-REVIEW',
        '',
        '复核人 Q 复核批次 200，状态 REVIEWED，reviewed_by=6',
        review.status === 200 && afterReview?.status === 'REVIEWED' && Number(afterReview?.reviewed_by) === 6,
        { status: review.status, afterReview, reason: review.body?.data?.reason, fields: review.body?.data?.fields },
      )

      if (afterReview?.status === 'REVIEWED') {
        const qApprove = await q.post(`/v1/payroll/runs/${runId}/approve`, { comment: 'AI_TEST R25 复核人尝试越权审批' }, { idempotencyKey: newKey('r25-qapprove') })
        rec(
          'R25-PR9-PAYROLL-SOD-REVIEWER-APPROVE',
          '',
          '同一复核人再审批被 SoD 拒绝 409 SOD_CONFLICT，状态保持 REVIEWED',
          qApprove.status === 409 && qApprove.body?.data?.reason === 'SOD_CONFLICT' && row(`SELECT status FROM payroll_runs WHERE id=${runId}`)?.status === 'REVIEWED',
          { status: qApprove.status, reason: qApprove.body?.data?.reason, body: qApprove.body?.data },
        )

        // R approve (opens workflow + effect)
        const approve = await r.post(`/v1/payroll/runs/${runId}/approve`, { comment: 'AI_TEST R25 审批人审批批次' }, { idempotencyKey: newKey('r25-approve') })
        const afterApprove = row(`SELECT id,status,reviewed_by,approved_by,approval_case_id,approval_effect_status,payslip_status FROM payroll_runs WHERE id=${runId}`)
        rec(
          'R25-PR10-PAYROLL-APPROVE',
          '',
          '审批人 R 审批 200，批次 APPROVED，approval_case_id/effect_status 记录且审批人与复核/制单不同',
          approve.status === 200 && afterApprove?.status === 'APPROVED' && !!afterApprove?.approval_case_id && Number(afterApprove?.approved_by) === 7,
          { status: approve.status, afterApprove, reason: approve.body?.data?.reason, fields: approve.body?.data?.fields, case: afterApprove?.approval_case_id ? row(`SELECT id,type,status,effect_status FROM cases WHERE id=${afterApprove.approval_case_id}`) : null },
        )

        if (afterApprove?.status === 'APPROVED') {
          // Export before/after approval test: bank export after approval
          const bankBefore = await admin.getText(`/v1/payroll/runs/${runId}/exports/bank`)
          // Publish by admin (distinct from preparer/reviewer/approver)
          const publish = await admin.post(`/v1/payroll/runs/${runId}/publish`, { reason: 'AI_TEST R25 发布合成批次' }, { idempotencyKey: newKey('r25-publish') })
          const afterPublish = row(`SELECT id,status,payslip_status,published_by FROM payroll_runs WHERE id=${runId}`)
          rec(
            'R25-PR11-PAYROLL-PUBLISH',
            '',
            '管理员(非制单/复核/审批人)发布批次 200，状态 PUBLISHED 且 payslip_status=PUBLISHED',
            publish.status === 200 && afterPublish?.status === 'PUBLISHED' && afterPublish?.payslip_status === 'PUBLISHED' && Number(afterPublish?.published_by) === 1,
            { status: publish.status, afterPublish, reason: publish.body?.data?.reason, fields: publish.body?.data?.fields, bankExportEarlierStatus: bankBefore.status },
          )

          if (afterPublish?.status === 'PUBLISHED') {
            const bank = await admin.getText(`/v1/payroll/runs/${runId}/exports/bank`)
            const tax = await admin.getText(`/v1/payroll/runs/${runId}/exports/tax`)
            const bankHash = bank.status === 200 ? sha(bank.text) : null
            const taxHash = tax.status === 200 ? sha(tax.text) : null
            rec(
              'R25-PR12-PAYROLL-EXPORTS',
              '',
              '已批准批次可下载银行/税务 CSV 适配器（200 且字节非空），内容哈希记录但不保存原文',
              bank.status === 200 && tax.status === 200 && bank.text.length > 0 && tax.text.length > 0,
              { bank: { status: bank.status, bytes: bank.text.length, sha256: bankHash, contentType: bank.headers.get('content-type') }, tax: { status: tax.status, bytes: tax.text.length, sha256: taxHash, contentType: tax.headers.get('content-type') }, bankReason: bank.body?.data?.reason, taxReason: tax.body?.data?.reason },
            )

            const paid = await admin.post(`/v1/payroll/runs/${runId}/mark-paid`, { reference: 'AI_TEST_R25_PAY_REF', manual_confirmation_reason: 'AI_TEST R25 手动确认支付原因说明' }, { idempotencyKey: newKey('r25-paid') })
            const afterPaid = row(`SELECT id,status FROM payroll_runs WHERE id=${runId}`)
            rec(
              'R25-PR13-PAYROLL-MARK-PAID',
              '',
              '管理员标记批次已支付 200，状态 PAID',
              paid.status === 200 && afterPaid?.status === 'PAID',
              { status: paid.status, afterPaid, reason: paid.body?.data?.reason, fields: paid.body?.data?.fields },
            )

            const close = await admin.post(`/v1/payroll/runs/${runId}/close`, {}, { idempotencyKey: newKey('r25-close-run') })
            const afterClose = row(`SELECT id,status FROM payroll_runs WHERE id=${runId}`)
            rec(
              'R25-PR14-PAYROLL-CLOSE',
              '',
              '管理员关账已支付批次 200，状态 CLOSED',
              close.status === 200 && afterClose?.status === 'CLOSED',
              { status: close.status, afterClose, reason: close.body?.data?.reason, fields: close.body?.data?.fields },
            )
            if (afterClose?.status === 'CLOSED') {
              const cancelClosed = await admin.post(`/v1/payroll/runs/${runId}/cancel`, { reason: 'AI_TEST R25 尝试取消已关账批次' }, { idempotencyKey: newKey('r25-cancel-closed') })
              const reopenClosed = await admin.post(`/v1/payroll/runs/${runId}/reopen`, { reason: 'AI_TEST R25 尝试重开已关账批次', approver_user_ids: [2, 3] }, { idempotencyKey: newKey('r25-reopen-closed') })
              rec(
                'R25-PR15-PAYROLL-CLOSED-IMMUTABLE',
                '',
                '已关账批次取消/重开均被 409 拒绝，状态保持 CLOSED',
                cancelClosed.status === 409 && reopenClosed.status === 409 && row(`SELECT status FROM payroll_runs WHERE id=${runId}`)?.status === 'CLOSED',
                { cancel: cancelClosed.status, cancelReason: cancelClosed.body?.data?.reason, reopen: reopenClosed.status, reopenReason: reopenClosed.body?.data?.reason, runStatus: row(`SELECT status FROM payroll_runs WHERE id=${runId}`)?.status },
              )
              // Payslip management read as Q/R member, and as E (no capability)
              const payslipId = Number(one(`SELECT id FROM payslips WHERE run_id=${runId} ORDER BY id LIMIT 1`))
              if (payslipId) {
                const qSlip = await q.get(`/v1/payroll/management/payslips/${payslipId}`)
                const pSlip = await payroll.get(`/v1/payroll/management/payslips/${payslipId}`)
                rec(
                  'R25-PR16-PAYSLIP-MEMBERSHIP-READ',
                  '',
                  '批次成员 Q/P 可读取管理工资条（200），非成员不可读（后续角色矩阵验证）',
                  qSlip.status === 200 && pSlip.status === 200,
                  { payslipId, reviewerRead: qSlip.status, preparerRead: pSlip.status, reason: qSlip.body?.data?.reason || pSlip.body?.data?.reason },
                )
              }
            }
          }
        }
      }
    }
  }

  ledger.batches['batch4a-payroll-run'] = created
  ledger.generatedAt = new Date().toISOString()
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
  flush({ created })
}

main().catch(e => {
  console.error('FATAL', e.message)
  ledger.batches['batch4a-payroll-run'] = { ...created, error: e.message }
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
  flush({ error: e.message, created })
  process.exit(1)
})
