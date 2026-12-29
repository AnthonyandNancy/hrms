const fs = require('node:fs')
const path = require('node:path')
const {
  login,
  client,
  db,
  assertion,
  verifyEnvironment,
} = require('./tools/http-client.cjs')

const period = '2026-10'

async function main() {
  await verifyEnvironment()
  const runId = Number(db.scalar(
    `SELECT id FROM payroll_runs WHERE period='${period}' ORDER BY id DESC LIMIT 1`,
  ) || 0)
  if (runId < 1) throw new Error(`No payroll run exists for ${period}`)
  const authenticated = await login('demo.admin')

  if (authenticated.status !== 200 || !authenticated.session) {
    throw new Error(`Admin login failed: ${authenticated.status}`)
  }

  const admin = client(authenticated.session)
  const endpoints = [
    ['runs', '/v1/payroll/runs'],
    ['run', `/v1/payroll/runs/${runId}`],
    ['employees', `/v1/payroll/runs/${runId}/employees`],
    ['reconciliation', `/v1/payroll/runs/${runId}/reconciliation`],
  ]
  const responses = {}

  for (const [key, endpoint] of endpoints) {
    const response = await admin.get(endpoint)
    responses[key] = {
      status: response.status,
      body: response.body,
      requestId: response.reqId,
    }
  }

  const run = db.one(
    `SELECT id,period,status,run_type,gross_cents,deductions_cents,net_cents,employer_cost_cents,input_hash,rule_version,snapshot_version,payslip_status,disbursement_status,published_by,paid_by,closed_at FROM payroll_runs WHERE id=${runId}`,
  )
  const counts = db.one(
    `SELECT (SELECT COUNT(*) FROM payroll_run_employees WHERE run_id=${runId}) AS member_count,(SELECT COUNT(*) FROM payslips WHERE run_id=${runId}) AS payslip_count,(SELECT COUNT(*) FROM payslip_lines WHERE payslip_id IN (SELECT id FROM payslips WHERE run_id=${runId})) AS line_count,(SELECT COUNT(*) FROM payroll_run_employees WHERE run_id=${runId} AND status IN ('BLOCKED','FAILED')) AS blocker_count`,
  )
  const checks = [
    assertion('runsReadable', responses.runs.status, 200),
    assertion('runReadable', responses.run.status, 200),
    assertion('employeesReadable', responses.employees.status, 200),
    assertion('reconciliationReadable', responses.reconciliation.status, 200),
    assertion('period', run?.period, period),
    assertion('closed', run?.status, 'CLOSED'),
    assertion('payslipsPublished', run?.payslip_status, 'PUBLISHED'),
    assertion('disbursementRegistered', run?.disbursement_status, 'REGISTERED'),
    assertion('membersPresent', Number(counts?.member_count) > 0, true),
    assertion(
      'payslipCountMatchesMembers',
      Number(counts?.payslip_count),
      Number(counts?.member_count),
    ),
    assertion('noBlockers', Number(counts?.blocker_count), 0),
    assertion('moneyIsInteger', [run?.gross_cents, run?.deductions_cents, run?.net_cents, run?.employer_cost_cents].every(value => /^-?\d+$/.test(String(value ?? ''))), true),
    assertion('netMatchesGrossMinusDeductions', Number(run?.net_cents), Number(run?.gross_cents) - Number(run?.deductions_cents)),
  ]
  const result = {
    generatedAt: new Date().toISOString(),
    run: 'R32_20261228_d4803aa2',
    period,
    runId,
    responses,
    database: { run, counts },
    checks,
    status: checks.every(check => check.pass) ? 'PASS' : 'FAIL',
  }

  fs.writeFileSync(
    path.join(__dirname, 'payroll-readonly-r32.json'),
    JSON.stringify(result, null, 2) + '\n',
  )
  await admin.logout()
  process.stdout.write(`${JSON.stringify({ status: result.status, failed: checks.filter(check => !check.pass) })}\n`)
  if (result.status !== 'PASS') process.exitCode = 1
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
