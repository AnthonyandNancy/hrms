const fs = require('node:fs')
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

const outDir = __dirname
const prefix = 'AI_TEST_20261228_R29_'
const recorder = createRecorder(path.join(outDir, 'targeted-terminal-corrections.json'), {
  round: 'R29_20261228_live',
  purpose: 'Correct audit-harness assumptions without changing product behavior',
})
const sessions = []

function options(label) {
  return { idempotencyKey: newKey(`r29-terminal-${label}`), safety: { prefix } }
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
  for (let attempt = 0; attempt < 3; attempt++) {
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

function idFrom(response, ...keys) {
  const data = j(response)
  for (const key of keys) {
    if (Number(data?.[key]) > 0) return Number(data[key])
  }
  return 0
}

function record(id, name, details, checks) {
  const passed = checks.every(check => check.pass)
  recorder.record({
    id,
    name,
    status: passed ? 'PASS' : 'FAIL',
    details,
    assertions: checks,
    reason: passed ? undefined : 'One or more corrected terminal assertions failed',
  })
  process.stdout.write(`${passed ? 'PASS' : 'FAIL'} ${id}\n`)
}

async function verifyLeaveTerminal() {
  const projection = db.one(
    "SELECT id,case_id,employment_id,leave_type_id,state,minutes,from_date,to_date FROM leave_request_projections WHERE employment_id=2 AND state='REVOKED' ORDER BY id DESC LIMIT 1",
  )
  const caseId = Number(projection?.case_id || 0)
  const balance = projection
    ? db.one(`SELECT granted,reserved,consumed,released,reversed,adjusted,expired,balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=${Number(projection.leave_type_id)} ORDER BY id DESC LIMIT 1`)
    : null
  const ledger = caseId
    ? db.rows(`SELECT account,quantity_minutes FROM leave_ledger_entries WHERE case_id=${caseId} ORDER BY id`)
    : []
  const net = ledger.reduce((total, row) => total + Number(row.quantity_minutes), 0)
  const accounts = ledger.map(row => row.account)
  const checks = [
    assertion('projectionPresent', caseId > 0, true),
    assertion('projectionRevoked', projection?.state, 'REVOKED'),
    assertion('reserveLedger', accounts.includes('RESERVE'), true),
    assertion('releaseLedger', accounts.includes('RELEASE'), true),
    assertion('consumeLedger', accounts.includes('CONSUME'), true),
    assertion('reverseLedger', accounts.includes('REVERSE'), true),
    assertion('ledgerNetZero', net, 0),
    assertion('balanceRestoredToGrant', Number(balance?.balance), Number(balance?.granted)),
    assertion('reservationsFullyOffset', Number(balance?.reserved), Number(balance?.reversed)),
  ]
  record(
    'R29-TERMINAL-LEAVE-LEDGER',
    '请假撤销后投影、四段账本与余额恢复',
    { caseId, projection, balance, ledger, net },
    checks,
  )
}

function verifyBenefitsTerminal() {
  const reversal = db.one(
    "SELECT * FROM benefit_transactions WHERE status='REVERSAL' AND reason LIKE 'AI_TEST_20261228_R29_%' ORDER BY id DESC LIMIT 1",
  )
  const originalId = Number(reversal?.reversal_of_id || 0)
  const original = originalId
    ? db.one(`SELECT * FROM benefit_transactions WHERE id=${originalId}`)
    : null
  const checks = [
    assertion('originalPresent', originalId > 0, true),
    assertion('originalImmutableRecorded', original?.status, 'RECORDED'),
    assertion('reversalAppendOnly', reversal?.status, 'REVERSAL'),
    assertion('reversalPointsToOriginal', Number(reversal?.reversal_of_id), originalId),
    assertion('originalNotRewritten', original?.reversal_of_id, null),
    assertion('employeeAmountPreserved', reversal?.employee_amount_cents, original?.employee_amount_cents),
    assertion('employerAmountPreserved', reversal?.employer_amount_cents, original?.employer_amount_cents),
  ]
  record(
    'R29-TERMINAL-BENEFITS-REVERSAL',
    '福利冲正保留原交易并追加 REVERSAL 行',
    { original, reversal },
    checks,
  )
}

async function verifyTravelWithNonOverlappingDates(admin, hr, manager) {
  const fromDate = '2028-06-10'
  const toDate = '2028-06-12'
  const request = await admin.post('/v1/travel/requests', {
    employment_id: 2,
    from_date: fromDate,
    to_date: toDate,
    destination: `${prefix}差旅目的地_TERMINAL`,
    purpose: `${prefix}差旅工作流终态复验`,
  }, options('travel-request'))
  const travelId = idFrom(request, 'id', 'travel_id', 'request_id')
  const approve = travelId
    ? await manager.post(`/v1/travel/requests/${travelId}/approve`, {
      decision: 'APPROVE',
      comment: `${prefix}主管审批差旅终态复验`,
    }, options('travel-approve'))
    : { status: 0 }
  const expense = travelId
    ? await hr.post('/v1/travel/expenses', {
      travel_id: travelId,
      amount_cents: 25000,
      category: 'TRANSPORT',
      note: `${prefix}交通费终态复验`,
    }, options('travel-expense'))
    : { status: 0 }
  const expenseId = idFrom(expense, 'id', 'expense_id')
  const report = await admin.get(`/v1/travel/reports/summary?from=2028-06-01&to=2028-06-30&employment_id=2`)
  const travel = travelId
    ? db.one(`SELECT status,case_id,from_date,to_date FROM business_trip_records WHERE id=${travelId}`)
    : null
  const expenseRow = expenseId
    ? db.one(`SELECT status,amount_cents,travel_id FROM travel_expenses WHERE id=${expenseId}`)
    : null
  const overlapCount = Number(scalar(
    `SELECT COUNT(*) FROM business_trip_records WHERE employment_id=2 AND id<>${travelId} AND status NOT IN ('CANCELLED','REJECTED') AND from_date <= '${toDate}' AND to_date >= '${fromDate}'`,
  ) || 0)
  const checks = [
    assertion('requestCreated', request.status, 201),
    assertion('travelIdReturned', travelId > 0, true),
    assertion('managerApproved', approve.status, 200),
    assertion('travelApproved', travel?.status, 'APPROVED'),
    assertion('expenseCreated', expense.status, 201),
    assertion('expensePersisted', Number(expenseRow?.amount_cents), 25000),
    assertion('noOverlappingTrip', overlapCount, 0),
    assertion('reportReadable', report.status, 200),
  ]
  record(
    'R29-TERMINAL-TRAVEL-LOOP',
    '使用不重叠日期重新完成差旅申请、审批、费用登记与统计',
    {
      fromDate,
      toDate,
      requestStatus: request.status,
      travelId,
      approveStatus: approve.status,
      travel,
      expenseStatus: expense.status,
      expenseId,
      expenseRow,
      overlapCount,
      reportStatus: report.status,
    },
    checks,
  )
}

async function main() {
  const admin = await loginActor('demo.admin')
  const hr = await loginActor('demo.hr')
  const manager = await loginActor('demo.manager')
  verifyLeaveTerminal()
  verifyBenefitsTerminal()
  await verifyTravelWithNonOverlappingDates(admin, hr, manager)
  const summary = recorder.flush()
  process.stdout.write(`${JSON.stringify({ counts: summary.counts })}\n`)
  if (summary.counts.FAIL) process.exitCode = 1
}

main()
  .catch(error => {
    process.stderr.write(`${error.stack || error}\n`)
    process.exitCode = 1
  })
  .finally(async () => {
    for (const item of sessions) {
      await item.actorClient.logout().catch(() => {})
    }
  })
