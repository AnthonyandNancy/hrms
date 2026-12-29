const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, j } = require('./tools/http-client.cjs')

const prefix = 'AI_TEST_20261228_R32_'

async function main() {
  const loggedIn = await login('demo.admin')
  if (loggedIn.status !== 200 || !loggedIn.session) throw new Error(`login failed: ${loggedIn.status}`)
  const admin = client(loggedIn.session)
  const userId = 10
  const stateResponse = await admin.get(`/v1/users/${userId}/role-bindings`)
  const state = j(stateResponse)
  const bound = await admin.put(`/v1/users/${userId}/role-bindings`, {
    expected_version: state.expected_version ?? 1,
    catalog_version: state.catalog_version ?? 1,
    bindings: [{
      role_code: 'SYSTEM_ADMIN',
      valid_from: '2026-12-28',
      valid_to: '2027-01-26',
    }],
    reason: `${prefix}诊断 SYSTEM_ADMIN 角色绑定`,
  }, {
    idempotencyKey: newKey('r32-diagnose-system-admin'),
    safety: { prefix },
  })
  const output = {
    at: new Date().toISOString(),
    userId,
    stateStatus: stateResponse.status,
    state,
    bindStatus: bound.status,
    bindCode: bound.body?.code || null,
    bindMessage: bound.body?.message || null,
    bindReason: bound.body?.data?.reason || null,
    bindErrors: bound.body?.errors || bound.body?.data?.errors || null,
    requestId: bound.reqId,
  }
  fs.writeFileSync(path.join(__dirname, 'system-admin-binding-probe.json'), `${JSON.stringify(output, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify(output)}\n`)
  const disabled = await admin.post(`/v1/users/${userId}/disable`, {
    reason: `${prefix}诊断后停用未绑定角色账号`,
  }, {
    idempotencyKey: newKey('r32-disable-system-admin-probe'),
    safety: { prefix },
  })
  process.stdout.write(`disable=${disabled.status}\n`)
  await admin.logout()
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
