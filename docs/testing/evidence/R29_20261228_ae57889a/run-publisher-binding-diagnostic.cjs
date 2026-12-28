const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, j } = require('./tools/http-client.cjs')

const prefix = 'AI_TEST_20261228_R29_'

async function main() {
  const adminLogin = await login('demo.admin')
  if (adminLogin.status !== 200 || !adminLogin.session) {
    throw new Error(`admin login failed: ${adminLogin.status}`)
  }
  const admin = client(adminLogin.session)
  const me = await admin.get('/v1/me')
  const permissions = await admin.get('/v1/me/permissions')
  const target = await admin.get('/v1/users?q=ai_r29_payroll_publisher_&page_size=20')
  const items = j(target).items || []
  const user = items.map(row => ({ id: Number(row.id), username: row.username, status: row.status }))
    .sort((a, b) => b.id - a.id)[0]
  if (!user) throw new Error('synthetic publisher not found')

  const enable = await admin.post(`/v1/users/${user.id}/enable`, {
    reason: `${prefix}诊断发布人角色绑定`,
  }, { idempotencyKey: newKey('r29-diagnostic-enable'), safety: { prefix } })
  const bindings = await admin.get(`/v1/users/${user.id}/role-bindings`)
  const bindingData = j(bindings)
  const bound = await admin.put(`/v1/users/${user.id}/role-bindings`, {
    expected_version: bindingData.expected_version ?? 1,
    catalog_version: bindingData.catalog_version ?? 1,
    bindings: [{
      role_code: 'PAYROLL_APPROVER',
      valid_from: '2026-12-28',
      valid_to: '2027-01-31',
    }],
    reason: `${prefix}诊断独立薪资发布人角色绑定`,
  }, { idempotencyKey: newKey('r29-diagnostic-bind'), safety: { prefix } })

  const output = {
    at: new Date().toISOString(),
    admin: {
      me: me.status,
      permissions: permissions.status,
      wildcard: j(permissions).wildcard,
      roles: j(permissions).roles,
      hasAssignRoles: (j(permissions).action_codes || []).includes('iam.user.assign-roles'),
    },
    target: {
      listStatus: target.status,
      user,
      enableStatus: enable.status,
      enableBody: enable.body,
      bindingsStatus: bindings.status,
      bindingsBody: bindings.body,
      bindStatus: bound.status,
      bindBody: bound.body,
    },
  }
  fs.writeFileSync(path.join(__dirname, 'publisher-binding-diagnostic.json'), JSON.stringify(output, null, 2) + '\n')
  process.stdout.write(`${JSON.stringify({
    user,
    enable: enable.status,
    bindings: bindings.status,
    bind: bound.status,
    bindCode: bound.body?.code,
    bindReason: bound.body?.data?.reason,
    bindCapability: bound.body?.data?.capability,
  })}\n`)
  await admin.logout()
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
