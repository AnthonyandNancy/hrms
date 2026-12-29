const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, j, db } = require('./tools/http-client.cjs')

const prefix = 'AI_TEST_20261228_R32_'

async function main() {
  const loggedIn = await login('demo.admin')
  if (loggedIn.status !== 200 || !loggedIn.session) throw new Error(`admin login failed: ${loggedIn.status}`)
  const admin = client(loggedIn.session)
  const users = db.rows(
    "SELECT id,username,status FROM users WHERE id BETWEEN 8 AND 19 AND (username LIKE 'ai_r32_%' OR username='ai_r32_recruiter_20261228132016') ORDER BY id",
  )
  const attempts = []
  for (const user of users) {
    const stateResponse = await admin.get(`/v1/users/${user.id}/role-bindings`)
    const state = j(stateResponse)
    let clearStatus = null
    let clearCode = null
    if (Array.isArray(state.current) && state.current.length > 0) {
      const response = await admin.put(`/v1/users/${user.id}/role-bindings`, {
        expected_version: state.expected_version ?? 1,
        catalog_version: state.catalog_version ?? 1,
        bindings: [],
        reason: `${prefix}清理本轮合成角色当前绑定并保留历史`,
      }, {
        idempotencyKey: newKey(`r32-final-clear-bindings-${user.id}`),
        safety: { prefix },
      })
      clearStatus = response.status
      clearCode = response.body?.code || null
    }
    attempts.push({
      id: Number(user.id),
      username: user.username,
      status: user.status,
      currentBindingsBefore: state.current?.length ?? null,
      stateStatus: stateResponse.status,
      clearStatus,
      clearCode,
    })
  }
  const remainingCurrent = db.rows(
    "SELECT u.id,u.username,ur.role_code,ur.auth_version FROM users u JOIN user_roles ur ON ur.user_id=u.id AND ur.state='ACTIVE' AND ur.revoked_at IS NULL AND ur.auth_version=u.auth_version WHERE u.id BETWEEN 8 AND 19 AND (u.username LIKE 'ai_r32_%' OR u.username='ai_r32_recruiter_20261228132016') ORDER BY u.id,ur.role_code",
  )
  const activeSessions = db.one(
    "SELECT COUNT(*) AS n FROM sessions WHERE user_id BETWEEN 8 AND 19 AND revoked_at IS NULL AND absolute_expires_at > UTC_TIMESTAMP()",
  )
  const output = {
    at: new Date().toISOString(),
    run: 'R32_20261228_d4803aa2',
    attempts,
    remainingCurrentBindings: remainingCurrent,
    activeSyntheticSessions: Number(activeSessions?.n || 0),
  }
  fs.writeFileSync(path.join(__dirname, 'cleanup-r32-final.json'), `${JSON.stringify(output, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify(output)}\n`)
  await admin.logout()
  if (remainingCurrent.length > 0 || output.activeSyntheticSessions > 0) process.exitCode = 1
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
