const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, db } = require('./tools/http-client.cjs')

const prefix = 'AI_TEST_20261228_R29_'

async function main() {
  const loggedIn = await login('demo.admin')
  if (loggedIn.status !== 200 || !loggedIn.session) throw new Error(`admin login failed: ${loggedIn.status}`)
  const admin = client(loggedIn.session)
  const users = db.rows("SELECT id,username,status FROM users WHERE username LIKE 'ai_r29_%' ORDER BY id")
  const disables = []
  for (const user of users.filter(row => row.status === 'ACTIVE')) {
    const response = await admin.post(`/v1/users/${user.id}/disable`, {
      reason: `${prefix}停用本轮合成审计账号并撤销旧会话`,
    }, { idempotencyKey: newKey(`r29-cleanup-user-${user.id}`), safety: { prefix } })
    disables.push({ id: Number(user.id), username: user.username, status: response.status, code: response.body?.code || null })
  }

  const run = db.one("SELECT id,period,status FROM payroll_runs WHERE period='2026-11' AND status='APPROVED' ORDER BY id DESC LIMIT 1")
  let cancelled = null
  if (run) {
    const response = await admin.post(`/v1/payroll/runs/${Number(run.id)}/cancel`, {
      reason: `${prefix}取消本轮未发布的 2026-11 计算夹具，保留历史行`,
    }, { idempotencyKey: newKey('r29-cleanup-payroll-run'), safety: { prefix } })
    cancelled = { runId: Number(run.id), status: response.status, code: response.body?.code || null, reason: response.body?.data?.reason || null }
  }

  const activeSyntheticUsers = db.rows("SELECT id,username,status FROM users WHERE username LIKE 'ai_r29_%' AND status='ACTIVE' ORDER BY id")
  const syntheticSessions = db.rows("SELECT COUNT(*) AS n FROM sessions WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'ai_r29_%') AND revoked_at IS NULL AND absolute_expires_at > UTC_TIMESTAMP()")
  const runAfter = run ? db.one(`SELECT id,period,status FROM payroll_runs WHERE id=${Number(run.id)}`) : null
  const output = {
    at: new Date().toISOString(),
    disables,
    activeSyntheticUsers,
    activeSyntheticSessionCount: Number(syntheticSessions[0]?.n || 0),
    cancelledPayrollRun: cancelled,
    payrollRunAfter: runAfter,
  }
  fs.writeFileSync(path.join(__dirname, 'cleanup-r29.json'), JSON.stringify(output, null, 2) + '\n')
  process.stdout.write(`${JSON.stringify(output)}\n`)
  await admin.logout()
  if (activeSyntheticUsers.length > 0 || Number(syntheticSessions[0]?.n || 0) > 0) process.exitCode = 1
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
