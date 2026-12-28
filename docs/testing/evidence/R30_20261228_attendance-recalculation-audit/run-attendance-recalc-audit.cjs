const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, j, db, assertion, verifyEnvironment } = require('./tools/http-client.cjs')

const month = '2026-11'
const employmentId = 2
const safetyPrefix = 'AI_TEST_20261228_R30_'

function sleep(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds))
}

function write(result) {
  fs.writeFileSync(
    path.join(__dirname, 'attendance-recalc-audit.json'),
    JSON.stringify(result, null, 2) + '\n',
  )
}

function decode(value) {
  try {
    return JSON.parse(value || '{}')
  } catch {
    return {}
  }
}

async function main() {
  await verifyEnvironment()

  const closure = db.one(`SELECT month,status FROM attendance_period_closures WHERE month='${month}' LIMIT 1`)
  const employment = db.one(`SELECT id,status,valid_from,valid_to FROM employments WHERE id=${employmentId} LIMIT 1`)
  const preflight = {
    closure,
    employment,
    monthOpen: closure?.status !== 'CLOSED',
    employmentActive: ['ACTIVE', 'PROBATION'].includes(String(employment?.status || ''))
      && String(employment?.valid_from || '') <= `${month}-01`
      && String(employment?.valid_to || '') >= `${month}-30`,
  }

  if (!preflight.monthOpen || !preflight.employmentActive) {
    const blocked = {
      at: new Date().toISOString(),
      run: 'R30_20261228_attendance-recalculation-audit',
      month,
      employmentId,
      preflight,
      status: 'BLOCKED',
      reason: 'The approved synthetic period/employment fixture is not open and active.',
    }
    write(blocked)
    process.stdout.write(JSON.stringify(blocked) + '\n')
    return
  }

  const loggedIn = await login('demo.admin')
  if (loggedIn.status !== 200 || !loggedIn.session) {
    throw new Error(`admin login failed: ${loggedIn.status}`)
  }

  const admin = client(loggedIn.session)
  const created = await admin.post('/v1/time/attendance/recalculate', {
    month,
    employment_id: employmentId,
  }, {
    idempotencyKey: newKey('r30-attendance-recalculate'),
    safety: { prefix: safetyPrefix },
  })
  const createdData = j(created)
  const jobId = Number(createdData.id || 0)
  let job = createdData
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
  const auditRows = jobId
    ? db.rows(`SELECT action,actor_user_id,actor_type,request_id,after_json,metadata_json FROM audit_events WHERE aggregate_type='attendance_recalculation_job' AND aggregate_id=${jobId} ORDER BY id`)
    : []
  const idempotency = db.one(
    `SELECT id,principal_id,scope,response_status FROM idempotency_keys WHERE scope='TIME:attendance.recalculate' ORDER BY id DESC LIMIT 1`,
  )
  const requestedAudit = auditRows[0] ? {
    ...auditRows[0],
    after: decode(auditRows[0].after_json),
    metadata: decode(auditRows[0].metadata_json),
  } : null
  const completedAudit = auditRows[1] ? {
    ...auditRows[1],
    after: decode(auditRows[1].after_json),
    metadata: decode(auditRows[1].metadata_json),
  } : null

  const checks = [
    assertion('requestAccepted', created.status, 202),
    assertion('jobIdReturned', jobId > 0, true),
    assertion('terminalStatus', String(job.status), 'COMPLETED'),
    assertion('processedUnits', Number(job.processedUnits), Number(job.totalUnits), (actual, expected) => actual > 0 && actual === expected),
    assertion('failedUnits', Number(job.failedUnits), 0),
    assertion('databaseTerminal', row?.status, 'COMPLETED'),
    assertion('requestedBy', Number(row?.requested_by), 1),
    assertion('idempotencyReceiptPresent', Number(idempotency?.id) > 0, true),
    assertion('auditCount', auditRows.length, 2),
    assertion('requestedAction', requestedAudit?.action, 'time.attendance.recalculation.requested'),
    assertion('completedAction', completedAudit?.action, 'time.attendance.recalculation.completed'),
    assertion('requestedRequestId', requestedAudit?.request_id, created.reqId),
    assertion('requestedActorType', requestedAudit?.actor_type, 'USER'),
    assertion('completedActorType', completedAudit?.actor_type, 'SYSTEM'),
    assertion('completedStatus', completedAudit?.after?.status, 'COMPLETED'),
    assertion('completedProcessed', Number(completedAudit?.after?.processed_units), Number(row?.processed_units)),
    assertion('completedFailed', Number(completedAudit?.after?.failed_units), Number(row?.failed_units)),
    assertion('completedRequester', Number(completedAudit?.metadata?.requested_by), Number(row?.requested_by)),
    assertion('completedAuthVersion', Number(completedAudit?.metadata?.requested_auth_version), Number(row?.requested_auth_version)),
  ]

  const result = {
    at: new Date().toISOString(),
    run: 'R30_20261228_attendance-recalculation-audit',
    month,
    employmentId,
    preflight,
    createdStatus: created.status,
    createdRequestId: created.reqId,
    jobId,
    finalJob: job,
    databaseRow: row,
    auditRows: [requestedAudit, completedAudit].filter(Boolean),
    idempotencyReceipt: idempotency,
    observations,
    status: checks.every(check => check.pass) ? 'PASS' : 'FAIL',
    checks,
  }

  write(result)
  process.stdout.write(`${JSON.stringify({
    status: result.status,
    jobId,
    finalStatus: job.status,
    processedUnits: job.processedUnits,
    totalUnits: job.totalUnits,
    auditActions: auditRows.map(audit => audit.action),
    failed: checks.filter(check => !check.pass).map(check => check.key),
  })}\n`)

  await admin.logout()
  if (result.status !== 'PASS') process.exitCode = 1
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
