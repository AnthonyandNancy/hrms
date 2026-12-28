const fs = require('node:fs')
const path = require('node:path')
const {
  login,
  client,
  newKey,
  j,
  db,
  assertion,
} = require('./tools/http-client.cjs')

const prefix = 'AI_TEST_20261228_R27_'
const residualSessionIds = [
  '01MAWZNB9N4J8VF7D1187ECTHF',
  '01MAWZNBG8CSJH4CYV2Z4DANZT',
  '01MAWZNBPY1S9HQ91DDC4EH7V8',
  '01MAWZNB34D04P2M7N0T9GCCJG',
  '01MAWW53GFVBFPZRCV60W1PSXJ',
]

function options(label) {
  return { idempotencyKey: newKey(`r27-cleanup-${label}`), safety: { prefix } }
}

async function main() {
  const loggedIn = await login('demo.admin')
  if (loggedIn.status !== 200 || !loggedIn.session) {
    throw new Error(`Admin login failed with HTTP ${loggedIn.status}`)
  }
  const admin = client(loggedIn.session)
  const sessionResults = []
  for (const sessionId of residualSessionIds) {
    const response = await admin.del(
      `/v1/auth/sessions/${sessionId}`,
      undefined,
      options(`session-${sessionId}`),
    )
    sessionResults.push({ sessionId, status: response.status })
  }

  const bindingResults = []
  for (const userId of [8, 10]) {
    const current = await admin.get(`/v1/users/${userId}/role-bindings`)
    const data = j(current)
    const activeCurrent = Number(db.scalar(
      `SELECT COUNT(*) FROM user_roles WHERE user_id=${userId} AND auth_version=(SELECT auth_version FROM users WHERE id=${userId}) AND state='ACTIVE'`,
    ) || 0)
    let clear = { status: 0 }
    if (activeCurrent > 0) {
      clear = await admin.put(`/v1/users/${userId}/role-bindings`, {
        expected_version: data.expected_version ?? data.current_version ?? 1,
        catalog_version: data.catalog_version ?? 1,
        bindings: [],
        reason: `${prefix}清理本轮合成账号当前授权并保留历史`,
      }, options(`clear-bindings-${userId}`))
    }
    bindingResults.push({
      userId,
      activeCurrentBefore: activeCurrent,
      roleBindingReadStatus: current.status,
      clearStatus: clear.status,
    })
  }

  const userSessionRevocations = []
  for (const userId of [2, 6, 7]) {
    const before = Number(db.scalar(
      `SELECT COUNT(*) FROM sessions WHERE user_id=${userId} AND revoked_at IS NULL`,
    ) || 0)
    let response = { status: 0 }
    if (before > 0) {
      response = await admin.post(`/v1/users/${userId}/revoke-sessions`, {
        reason: `${prefix}清理审计脚本异常退出遗留会话`,
      }, options(`revoke-user-sessions-${userId}`))
    }
    userSessionRevocations.push({ userId, before, status: response.status })
  }

  const finalRows = db.rows(
    "SELECT id,username,status,auth_version FROM users WHERE id IN (8,9,10) ORDER BY id",
  )
  const activeCurrentBindings = Number(db.scalar(
    "SELECT COUNT(*) FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE ur.user_id IN (8,9,10) AND ur.auth_version=u.auth_version AND ur.state='ACTIVE'",
  ) || 0)
  const activeSessions = Number(db.scalar(
    "SELECT COUNT(*) FROM sessions WHERE user_id IN (8,9,10) AND revoked_at IS NULL",
  ) || 0)
  const residualNonAdminSessions = Number(db.scalar(
    "SELECT COUNT(*) FROM sessions WHERE user_id IN (2,6,7) AND revoked_at IS NULL",
  ) || 0)
  const checks = [
    assertion('sessionCleanupAccepted', sessionResults.every(row => [200, 204, 404].includes(row.status)), true),
    assertion('syntheticAccountsDisabled', finalRows.every(row => row.status === 'DISABLED'), true),
    assertion('noCurrentActiveBindings', activeCurrentBindings, 0),
    assertion('noActiveSyntheticSessions', activeSessions, 0),
    assertion('residualNonAdminSessionsRevoked', residualNonAdminSessions, 0),
  ]
  const result = {
    generatedAt: new Date().toISOString(),
    checks,
    sessionResults,
    bindingResults,
    userSessionRevocations,
    finalUsers: finalRows,
    activeCurrentBindings,
    activeSessions,
    residualNonAdminSessions,
  }
  fs.writeFileSync(
    path.join(__dirname, 'cleanup-residuals.json'),
    JSON.stringify(result, null, 2) + '\n',
  )
  await admin.logout()
  process.stdout.write(`${JSON.stringify({
    passed: checks.every(check => check.pass),
    sessionResults,
    bindingResults,
    userSessionRevocations,
    finalUsers: finalRows,
    activeCurrentBindings,
    activeSessions,
    residualNonAdminSessions,
  })}\n`)
  if (checks.some(check => !check.pass)) process.exitCode = 1
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
