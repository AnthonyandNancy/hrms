const path = require('node:path')
const {
  login,
  client,
  newKey,
  j,
  db,
  createRecorder,
  assertion,
} = require('./tools/http-client.cjs')

const prefix = 'AI_TEST_20261228_R27_'
const recorder = createRecorder(path.join(__dirname, 'payroll-loop-resume.json'), {
  round: 'R27_20261228_live',
  testToolContinuation: true,
})
const sessions = []

function options(label) {
  return { idempotencyKey: newKey(`r27-payroll-resume-${label}`), safety: { prefix } }
}

function scalar(sql) {
  const row = db.one(sql)
  return row ? Object.values(row)[0] : null
}

function sleep(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds))
}

async function loginActor(username) {
  let lastStatus = null
  for (let attempt = 0; attempt < 4; attempt++) {
    const result = await login(username)
    lastStatus = result.status
    if (result.status === 200 && result.session) {
      const actorClient = client(result.session)
      sessions.push({ username, actorClient })
      return actorClient
    }
    await sleep(65000)
  }
  throw new Error(`${username} login failed with HTTP ${lastStatus}`)
}

async function main() {
  const runId = Number(scalar('SELECT id FROM payroll_runs ORDER BY id DESC LIMIT 1') || 0)
  const schemeId = Number(scalar(`SELECT scheme_id FROM payroll_runs WHERE id=${runId}`) || 0)
  const blockedEmploymentIds = db.rows(
    `SELECT employment_id FROM payroll_run_employees WHERE run_id=${runId} AND status='BLOCKED' ORDER BY employment_id`,
  ).map(row => Number(row.employment_id))
  const admin = await loginActor('demo.admin')
  const reviewer = await loginActor('demo.payroll.approver')
  const approver = await loginActor('demo.payroll.publisher')

  const compensationResults = []
  for (const employmentId of blockedEmploymentIds) {
    if (employmentId === 1013) {
      const existingCompensation = scalar(
        `SELECT id FROM employee_compensations WHERE employment_id=${employmentId} AND payroll_scheme_id=${schemeId} AND effective_from='2026-12-28' ORDER BY id DESC LIMIT 1`,
      )
      const response = existingCompensation
        ? { status: 201, body: { data: { id: Number(existingCompensation), existing: true } } }
        : await admin.post('/v1/payroll/employee-plans', {
          employment_id: employmentId,
          effective_from: '2026-12-28',
          base_salary_cents: 800000,
          currency: 'CNY',
          payroll_scheme_id: schemeId,
        }, options(`compensation-${employmentId}`))
      compensationResults.push({
        employmentId,
        status: response.status,
        reason: response.body?.data?.reason || response.body?.code || null,
      })
    } else {
      compensationResults.push({
        employmentId,
        status: 0,
        reason: 'Blocked employment has no known synthetic compensation fix in this run.',
      })
    }
  }

  const dualApprovalMembership = await admin.post(`/v1/payroll/runs/${runId}/members`, {
    user_id: 6,
    member_role: 'APPROVER',
    reason: `${prefix}双审批重开所需第二审批人`,
  }, options('member-reviewer-as-approver'))
  const publisherMembership = await admin.post(`/v1/payroll/runs/${runId}/members`, {
    user_id: 7,
    member_role: 'PUBLISHER',
    reason: `${prefix}发布所需批次发布成员`,
  }, options('member-approver-as-publisher'))
  const reopen = await admin.post(`/v1/payroll/runs/${runId}/reopen`, {
    approver_user_ids: [6, 7],
    reason: `${prefix}补齐薪酬后双审批重开重算`,
  }, options('reopen'))
  const calculate = await admin.post(`/v1/payroll/runs/${runId}/calculate`, {}, options('calculate'))
  const review = await reviewer.post(`/v1/payroll/runs/${runId}/review`, {}, options('review'))
  const approve = await approver.post(`/v1/payroll/runs/${runId}/approve`, {}, options('approve'))
  const publish = await approver.post(`/v1/payroll/runs/${runId}/publish`, {}, options('publish'))
  const markPaid = await approver.post(`/v1/payroll/runs/${runId}/mark-paid`, {}, options('mark-paid'))
  const close = await approver.post(`/v1/payroll/runs/${runId}/close`, {}, options('close'))

  const runRow = db.one(
    `SELECT status,gross_cents,deductions_cents,net_cents,snapshot_version,input_hash,reopen_count,payslip_status,disbursement_status FROM payroll_runs WHERE id=${runId}`,
  )
  const payslipCount = Number(scalar(`SELECT COUNT(*) FROM payslips WHERE run_id=${runId}`) || 0)
  const runEmployeeCount = Number(scalar(`SELECT COUNT(*) FROM payroll_run_employees WHERE run_id=${runId}`) || 0)
  const blockedCount = Number(scalar(`SELECT COUNT(*) FROM payroll_run_employees WHERE run_id=${runId} AND status='BLOCKED'`) || 0)
  const auditCount = Number(scalar(`SELECT COUNT(*) FROM audit_events WHERE aggregate_type='payroll_run' AND aggregate_id=${runId}`) || 0)
  const checks = [
    assertion('runFound', runId > 0, true),
    assertion('schemeFound', schemeId > 0, true),
    assertion('onlyKnownBlocker', blockedEmploymentIds.every(id => id === 1013), true),
    assertion('compensationCreated', compensationResults.every(item => item.status === 201), true),
    assertion('dualApprovalMembershipCreated', dualApprovalMembership.status, 201),
    assertion('publisherMembershipCreated', publisherMembership.status, 201),
    assertion('reopenAccepted', reopen.status, 200),
    assertion('recalculated', calculate.status, 200),
    assertion('reviewAccepted', review.status, 200),
    assertion('approveAccepted', approve.status, 200),
    assertion('publishAccepted', publish.status, 200),
    assertion('markPaidAccepted', markPaid.status, 200),
    assertion('closeAccepted', close.status, 200),
    assertion('terminalClosed', runRow?.status, 'CLOSED'),
    assertion('payslipsPublished', runRow?.payslip_status, 'PUBLISHED'),
    assertion('disbursementRegistered', runRow?.disbursement_status, 'REGISTERED'),
    assertion('blockersCleared', blockedCount, 0),
    assertion('payslipsCreated', payslipCount > 0, true),
    assertion('runEmployeesPersisted', runEmployeeCount > 0, true),
    assertion('integerMoney', Number.isInteger(Number(runRow?.gross_cents)) && Number.isInteger(Number(runRow?.net_cents)), true),
    assertion('netNotAboveGross', Number(runRow?.net_cents) <= Number(runRow?.gross_cents), true),
    assertion('auditEventsPresent', auditCount > 0, true),
  ]
  const passed = checks.every(check => check.pass)
  recorder.record({
    id: 'R27-PAYROLL-RESUME-TO-CLOSED',
    name: '补齐阻断薪酬→双审批重开→重算→复核→审批→发布→发放→关账',
    status: passed ? 'PASS' : 'FAIL',
    details: {
      runId,
      schemeId,
      blockedEmploymentIds,
      compensationResults,
      dualApprovalMembership: dualApprovalMembership.status,
      publisherMembership: publisherMembership.status,
      reopen: reopen.status,
      calculate: calculate.status,
      review: review.status,
      approve: approve.status,
      publish: publish.status,
      markPaid: markPaid.status,
      close: close.status,
      runRow,
      payslipCount,
      runEmployeeCount,
      blockedCount,
      auditCount,
      failureCodes: {
        reopen: reopen.body?.data?.reason || reopen.body?.code || null,
        calculate: calculate.body?.data?.reason || calculate.body?.code || null,
        review: review.body?.data?.reason || review.body?.code || null,
        approve: approve.body?.data?.reason || approve.body?.code || null,
        publish: publish.body?.data?.reason || publish.body?.code || null,
        markPaid: markPaid.body?.data?.reason || markPaid.body?.code || null,
        close: close.body?.data?.reason || close.body?.code || null,
      },
    },
    assertions: checks,
    reason: passed ? undefined : 'Payroll continuation did not reach a healthy CLOSED state',
  })

  for (const { actorClient } of sessions) {
    await actorClient.logout().catch(() => {})
  }
  const summary = recorder.flush({ runId, sessionsLoggedOut: sessions.length })
  process.stdout.write(`${JSON.stringify({ total: summary.total, counts: summary.counts })}\n`)
  if (!passed) process.exitCode = 1
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
