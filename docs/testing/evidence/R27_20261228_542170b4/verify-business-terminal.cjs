const fs = require('node:fs')
const path = require('node:path')
const {
  login,
  client,
  j,
  db,
  assertion,
} = require('./tools/http-client.cjs')

async function main() {
  const loggedIn = await login('demo.admin')
  if (loggedIn.status !== 200 || !loggedIn.session) {
    throw new Error(`Admin login failed with HTTP ${loggedIn.status}`)
  }
  const admin = client(loggedIn.session)
  const leaveProjection = db.one(
    'SELECT case_id,state,minutes,from_date,to_date FROM leave_request_projections WHERE case_id=2',
  )
  const leaveBalance = db.one(
    'SELECT granted,reserved,consumed,released,reversed,balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=1 ORDER BY id DESC LIMIT 1',
  )
  const leaveLedgerCount = Number(db.scalar(
    'SELECT COUNT(*) FROM leave_ledger_entries WHERE case_id=2',
  ))
  const leaveApi = await admin.get('/v1/leave/balances/2?as_of=2026-12-28')
  const original = db.one(
    'SELECT id,status,period,reversal_of_id FROM benefit_transactions WHERE id=1',
  )
  const reversal = db.one(
    'SELECT id,status,period,reversal_of_id FROM benefit_transactions WHERE reversal_of_id=1 ORDER BY id DESC LIMIT 1',
  )
  const benefitsApi = await admin.get('/v1/benefits/transactions?period=2027-04&page=1&page_size=100')
  const apiRows = j(benefitsApi).items || []
  const checks = [
    assertion('leaveProjectionRevoked', leaveProjection?.state, 'REVOKED'),
    assertion('leaveBalanceRestored', Number(leaveBalance?.balance), 7200),
    assertion('leaveLedgerRetained', leaveLedgerCount >= 4, true),
    assertion('leaveBalanceApiReadable', leaveApi.status, 200),
    assertion('benefitOriginalRecorded', original?.status, 'RECORDED'),
    assertion('benefitReversalStatus', reversal?.status, 'REVERSAL'),
    assertion('benefitReversalLinksOriginal', Number(reversal?.reversal_of_id), 1),
    assertion('benefitsApiReadable', benefitsApi.status, 200),
    assertion('benefitsApiContainsReversal', apiRows.some(row => Number(row.reversal_of_id ?? row.reversalOfId) === 1), true),
  ]
  const result = {
    generatedAt: new Date().toISOString(),
    readOnlyTerminalVerification: true,
    checks,
    evidence: {
      leaveProjection,
      leaveBalance,
      leaveLedgerCount,
      leaveApiStatus: leaveApi.status,
      original,
      reversal,
      benefitsApiStatus: benefitsApi.status,
      benefitsApiCount: apiRows.length,
    },
  }
  fs.writeFileSync(
    path.join(__dirname, 'business-loops-terminal.json'),
    JSON.stringify(result, null, 2) + '\n',
  )
  await admin.logout()
  process.stdout.write(`${JSON.stringify({
    passed: checks.filter(check => check.pass).length,
    total: checks.length,
    failed: checks.filter(check => !check.pass),
  })}\n`)
  if (checks.some(check => !check.pass)) process.exitCode = 1
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
