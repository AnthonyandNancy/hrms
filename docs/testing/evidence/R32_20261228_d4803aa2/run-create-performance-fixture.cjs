const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, j, db } = require('./tools/http-client.cjs')

const prefix = 'AI_TEST_20261228_R32_'

async function main() {
  const loggedIn = await login('demo.admin')
  if (loggedIn.status !== 200 || !loggedIn.session) {
    throw new Error(`admin login failed: ${loggedIn.status}`)
  }
  const admin = client(loggedIn.session)
  const existing = db.one(
    "SELECT id,name,status FROM performance_cycles WHERE name LIKE 'AI_TEST_20261228_R32_PERFORMANCE_CYCLE%' ORDER BY id DESC LIMIT 1",
  )
  let created = existing
    ? { status: 200, body: { data: existing, reused: true }, reqId: null }
    : await admin.post('/v1/performance/cycles', {
        name: `${prefix}PERFORMANCE_CYCLE`,
        period_from: '2026-01-01',
        period_to: '2026-12-31',
      }, {
        idempotencyKey: newKey('r32-performance-cycle'),
        safety: { prefix },
      })
  const data = j(created)
  const id = Number(data.id || data.cycle_id || 0)
  const row = id
    ? db.one(`SELECT id,name,status,period_from,period_to FROM performance_cycles WHERE id=${id}`)
    : null
  const result = {
    at: new Date().toISOString(),
    run: 'R32_20261228_d4803aa2',
    status: created.status === 201 || (created.status === 200 && row) ? 'PASS' : 'FAIL',
    createdStatus: created.status,
    requestId: created.reqId,
    reused: data.reused === true,
    performanceCycleId: id,
    row,
  }
  fs.writeFileSync(path.join(__dirname, 'performance-fixture.json'), `${JSON.stringify(result, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify(result)}\n`)
  await admin.logout()
  if (result.status !== 'PASS') process.exitCode = 1
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
