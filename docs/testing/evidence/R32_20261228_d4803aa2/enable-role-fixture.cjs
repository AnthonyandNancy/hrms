const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, j } = require('./tools/http-client.cjs')

const prefix = 'AI_TEST_20261228_R32_'

async function main() {
  const userId = Number(process.argv[2])
  const roleCode = process.argv[3]
  if (!userId || !roleCode) throw new Error('Usage: node enable-role-fixture.cjs <userId> <roleCode>')
  const loggedIn = await login('demo.admin')
  if (loggedIn.status !== 200 || !loggedIn.session) throw new Error(`login failed: ${loggedIn.status}`)
  const admin = client(loggedIn.session)
  const enabled = await admin.post(`/v1/users/${userId}/enable`, {
    reason: `${prefix}重新启用角色页面诊断账号`,
  }, {
    idempotencyKey: newKey(`r32-enable-${userId}`),
    safety: { prefix },
  })
  const stateResponse = await admin.get(`/v1/users/${userId}/role-bindings`)
  const state = j(stateResponse)
  const bound = await admin.put(`/v1/users/${userId}/role-bindings`, {
    expected_version: state.expected_version ?? 1,
    catalog_version: state.catalog_version ?? 1,
    bindings: [{
      role_code: roleCode,
      valid_from: '2026-12-28',
      valid_to: '2027-01-26',
    }],
    acknowledge_sod_risk: true,
    reason: `${prefix}绑定角色页面诊断授权`,
  }, {
    idempotencyKey: newKey(`r32-bind-${userId}`),
    safety: { prefix },
  })
  const result = {
    at: new Date().toISOString(),
    userId,
    roleCode,
    enabledStatus: enabled.status,
    bindingStateStatus: stateResponse.status,
    boundStatus: bound.status,
    boundReason: bound.body?.data?.reason || null,
  }
  fs.writeFileSync(path.join(__dirname, 'role-fixture-enable.json'), `${JSON.stringify(result, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify(result)}\n`)
  await admin.logout()
  if (![200, 201].includes(enabled.status) || bound.status !== 200) process.exitCode = 1
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
