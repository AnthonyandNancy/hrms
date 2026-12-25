// R25 Batch 13: historical BUG-0184 cross-version duplicate benefit transaction check.
// Uses only official API; creates two versions for synthetic employment 1017, records one
// month against the first and tries the second, then reverses any created RECORD transactions.
const path = require('node:path')
const { login, client, j, newKey, createRecorder, db } = require('./http-client.cjs')

const dir = path.resolve(__dirname, '..')
const { rec, flush, results } = createRecorder(path.join(dir, 'batch13-historical-benefit.json'), {
  batch: 'historical-benefit-version-duplicate',
  businessDate: '2026-12-25',
})

async function main() {
  const adminLogin = await login('demo.admin')
  if (adminLogin.status !== 200) throw new Error('admin login failed')
  const admin = client(adminLogin.session)

  const plan = db.one('SELECT id, code, effective_from, effective_to FROM benefit_plans WHERE id=1')
  const before = {
    enrollments: Number(db.one("SELECT COUNT(*) c FROM benefit_enrollments WHERE employment_id=1017 AND plan_id=1").c),
    transactions: Number(db.one("SELECT COUNT(*) c FROM benefit_transactions WHERE employment_id=1017").c),
  }
  const created = { enrollments: [], transactions: [], reversals: [] }
  let first = null
  let second = null
  let duplicateRejected = false
  let cleanupError = null

  try {
    const e1 = await admin.post('/v1/benefits/enrollments', {
      plan_id: Number(plan.id),
      employment_id: 1017,
      base_amount_cents: 1000000,
      effective_from: '2027-01-01',
      effective_to: '2027-06-30',
    }, { idempotencyKey: newKey('r25-hist-0184-enroll-v1') })
    if (e1.status === 201) created.enrollments.push(Number(j(e1)?.id))
    const e2 = await admin.post('/v1/benefits/enrollments', {
      plan_id: Number(plan.id),
      employment_id: 1017,
      base_amount_cents: 2000000,
      effective_from: '2027-02-01',
      effective_to: '2027-06-30',
    }, { idempotencyKey: newKey('r25-hist-0184-enroll-v2') })
    if (e2.status === 201) created.enrollments.push(Number(j(e2)?.id))

    if (created.enrollments.length === 2) {
      first = await admin.post('/v1/benefits/transactions', {
        enrollment_id: created.enrollments[0],
        period: '2027-02',
      }, { idempotencyKey: newKey('r25-hist-0184-tx-v1') })
      if (first.status === 201) created.transactions.push(Number(j(first)?.id))

      second = await admin.post('/v1/benefits/transactions', {
        enrollment_id: created.enrollments[1],
        period: '2027-02',
      }, { idempotencyKey: newKey('r25-hist-0184-tx-v2') })
      if (second.status === 201) created.transactions.push(Number(j(second)?.id))
      duplicateRejected = second.status === 409 && second.body?.data?.reason === 'BENEFIT_PERIOD_DUPLICATE'
    }

    const enrollments = db.rows("SELECT id,employment_id,plan_id,base_amount_cents,effective_from,effective_to,version FROM benefit_enrollments WHERE employment_id=1017 AND plan_id=1 ORDER BY version")
    const transactions = db.rows("SELECT id,employment_id,enrollment_id,period,entry_type,status,employee_amount_cents,employer_amount_cents FROM benefit_transactions WHERE employment_id=1017 ORDER BY id")
    const after = { enrollments: enrollments.length, transactions: transactions.length }

    rec(
      'R25-HIST-0184-CROSS-VERSION-DUPLICATE',
      'BUG-0184',
      '同一合成员工/方案创建 v1+v2 后，对 v1 登记 2027-02 RECORD，再对 v2 同月登记：当前实现预期 409 BENEFIT_PERIOD_DUPLICATE，未产生第二笔；历史 BUG-0184 若接受双版本同月则在 detail 中 FAIL',
      created.enrollments.length === 2 && first?.status === 201 && duplicateRejected,
      {
        plan,
        before,
        created,
        enrollmentStatuses: { v1: e1?.status, v2: e2?.status },
        first: { http: first?.status, id: j(first)?.id, period: j(first)?.period, employeeAmountCents: j(first)?.employee_amount_cents, employerAmountCents: j(first)?.employer_amount_cents, requestId: first?.body?.request_id },
        second: { http: second?.status, code: second?.body?.code, reason: second?.body?.data?.reason, requestId: second?.body?.request_id },
        duplicateRejected,
        enrollments,
        transactions,
        after,
        residual: 'enrollment versions remain; RECORD transactions are reversed below',
      },
    )
  } finally {
    // Use the official reverse endpoint for every RECORD we created; never DML.
    for (const txId of created.transactions) {
      const tx = db.one(`SELECT id,entry_type,status FROM benefit_transactions WHERE id=${Number(txId)}`)
      if (tx && tx.entry_type === 'RECORD' && tx.status === 'RECORDED') {
        const rev = await admin.post(`/v1/benefits/transactions/${Number(txId)}/reverse`, {
          reason: 'AI_TEST R25 hist BUG-0184 cleanup: reverse synthetic duplicate-version probe',
        }, { idempotencyKey: newKey('r25-hist-0184-reverse') })
        created.reversals.push({ transactionId: txId, http: rev.status, id: j(rev)?.id, requestId: rev?.body?.request_id })
        if (rev.status !== 201) cleanupError = `reverse ${txId} returned ${rev.status}`
      }
    }
    const finalTx = db.rows("SELECT id,enrollment_id,period,entry_type,status FROM benefit_transactions WHERE employment_id=1017 ORDER BY id")
    if (results.length > 0) {
      results[0].detail.created.reversals = created.reversals
      results[0].detail.afterCleanup = {
        transactions: finalTx,
        cleanupError,
      }
    }
    flush({
      cleanup: {
        method: 'official POST /v1/benefits/transactions/{id}/reverse for each created RECORD',
        created,
        finalTransactions: finalTx,
        note: 'Enrollment versions are append-only synthetic data and remain; no DML, no payroll run created.',
      },
    })
  }
}

main().catch(e => {
  console.error('FATAL', e.message)
  flush({ error: e.message })
  process.exit(1)
})
