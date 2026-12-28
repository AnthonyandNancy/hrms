const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, j, db, assertion } = require('./tools/http-client.cjs')

const prefix = 'AI_TEST_20261228_R29_'
const month = '2026-11'
const employmentId = 2

function sleep(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds))
}

async function main() {
  const loggedIn = await login('demo.admin')
  if (loggedIn.status !== 200 || !loggedIn.session) throw new Error(`admin login failed: ${loggedIn.status}`)
  const admin = client(loggedIn.session)
  const created = await admin.post('/v1/time/attendance/recalculate', {
    month,
    employment_id: employmentId,
  }, { idempotencyKey: newKey('r29-attendance-recalculate'), safety: { prefix } })
  const jobId = Number(j(created).id || 0)
  let job = j(created)
  const observations = []
  for (let attempt = 0; attempt < 90 && jobId > 0; attempt++) {
    observations.push({
      at: new Date().toISOString(),
      status: job.status,
      processedUnits: job.processedUnits,
      totalUnits: job.totalUnits,
      failureReason: job.failureReason,
    })
    if (['COMPLETED', 'FAILED', 'BLOCKED'].includes(String(job.status))) break
    await sleep(1000)
    job = j(await admin.get(`/v1/time/attendance/recalculations/${jobId}`))
  }
  const row = jobId
    ? db.one(`SELECT id,month,employment_id,requested_by,requested_auth_version,status,processed_units,failed_units,total_units,failure_reason FROM attendance_recalculation_jobs WHERE id=${jobId}`)
    : null
  const audits = jobId
    ? Number(db.one(`SELECT COUNT(*) AS n FROM audit_events WHERE aggregate_type='attendance_recalculation_job' AND aggregate_id=${jobId}`)?.n || 0)
    : 0
  const idempotency = db.one(
    "SELECT id,principal_id,scope FROM idempotency_keys WHERE scope='TIME:attendance.recalculate' ORDER BY id DESC LIMIT 1",
  )
  const checks = [
    assertion('requestAccepted', created.status, 202),
    assertion('jobIdReturned', jobId > 0, true),
    assertion('terminalStatus', String(job.status), 'COMPLETED'),
    assertion('processedUnitsPositive', Number(job.processedUnits), Number(job.totalUnits), (a, e) => a > 0 && a === e),
    assertion('failedUnitsZero', Number(job.failedUnits), 0),
    assertion('databaseTerminal', row?.status, 'COMPLETED'),
    assertion('requestedByRecorded', Number(row?.requested_by), 1),
    assertion('idempotencyReceiptPresent', Number(idempotency?.id) > 0, true),
  ]
  const passed = checks.every(check => check.pass)
  const output = {
    at: new Date().toISOString(),
    month,
    employmentId,
    createdStatus: created.status,
    jobId,
    finalJob: job,
    databaseRow: row,
    auditEvents: audits,
    idempotencyReceipt: idempotency,
    observations,
    status: passed ? 'PASS' : 'FAIL',
    assertions: checks,
  }
  fs.writeFileSync(path.join(__dirname, 'attendance-recalc.json'), JSON.stringify(output, null, 2) + '\n')
  process.stdout.write(`${JSON.stringify({
    status: output.status,
    jobId,
    finalStatus: job.status,
    processedUnits: job.processedUnits,
    totalUnits: job.totalUnits,
    failureReason: job.failureReason,
    failed: checks.filter(check => !check.pass).map(check => check.key),
  })}\n`)
  await admin.logout()
  if (!passed) process.exitCode = 1
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
