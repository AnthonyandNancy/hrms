// R25 Batch 9b: prove the dynamic-binding defect also reaches workflow.case.decide
// through the seeded RECRUITER role's dynamic CASE declaration.
const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, j, createRecorder, db, demoPassword } = require('./http-client.cjs')

const TD = '2026-12-25'
const END = '2027-01-18'
const dir = path.resolve(__dirname, '..')
const ledgerFile = path.join(dir, 'r25-data-ledger.json')
const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
const userId = Number(ledger.batches['batch9-unassigned-roles'].users.find(x => x.roleCode === 'RECRUITER')?.id)
const userRow = db.one(`SELECT id,username,status FROM users WHERE id=${userId}`)
const { rec, flush } = createRecorder(path.join(dir, 'batch9b-recruiter-delegation.json'), {
  batch: 'dynamic-case-binding-recruiter',
  businessDate: TD,
})

async function main() {
  if (!userRow) throw new Error('RECRUITER synthetic user missing')
  const al = await login('demo.admin')
  if (al.status !== 200) throw new Error('admin login failed')
  const admin = client(al.session)
  const en = await admin.post(`/v1/users/${userId}/enable`, { reason: 'AI_TEST R25 复核 RECRUITER 动态 CASE 绑定' }, { idempotencyKey: newKey('r25-r9b-enable') })
  const st = await admin.get(`/v1/users/${userId}/role-bindings`)
  const bind = await admin.put(
    `/v1/users/${userId}/role-bindings`,
    { expected_version: st.body?.data?.expected_version ?? 1, catalog_version: st.body?.data?.catalog_version ?? 1, bindings: [{ role_code: 'RECRUITER', valid_from: TD, valid_to: END }], reason: 'AI_TEST R25 复核 RECRUITER 动态 CASE 绑定' },
    { idempotencyKey: newKey('r25-r9b-bind') },
  )
  const ul = await login(userRow.username)
  if (ul.status !== 200) throw new Error(`RECRUITER login failed ${ul.status}`)
  const user = client(ul.session)
  const perms = await user.get('/v1/me/permissions')
  const caps = j(perms).action_codes ?? []
  const hasDecide = caps.includes('workflow.case.decide')
  const create = await user.post(
    '/v1/delegations',
    { proxy_user_id: 2, valid_from: '2027-12-01', valid_to: '2027-12-02', max_amount_minor: 0, scope: {} },
    { idempotencyKey: newKey('r25-r9b-deleg') },
  )
  const delId = Number(j(create).id)
  let revoke = { status: 0 }
  if (delId) revoke = await user.del(`/v1/delegations/${delId}`, {}, { idempotencyKey: newKey('r25-r9b-revoke') })
  const dbRow = delId ? db.one(`SELECT id,principal_user_id,proxy_user_id,valid_from,valid_to,active,revoked_at FROM workflow_delegations WHERE id=${delId}`) : null
  rec(
    'R25-ROLE9B-RECRUITER-DYNAMIC-CASE',
    'BUG-0217',
    '仅有 workflow.case.read@CASE(DYNAMIC) 的 RECRUITER 没有 workflow.case.decide 能力；因动态 CASE 声明污染 permits()，其 POST /v1/delegations 通过路由门禁并创建委托 201；随后自行撤销 200；委托行保留但 active=0',
    !hasDecide && create.status === 201 && delId > 0 && revoke.status === 200 && dbRow?.active === '0' && dbRow?.revoked_at != null,
    { perms: perms.status, hasDecide, capsCount: caps.length, capSample: caps.filter(x => String(x).startsWith('workflow.')).slice(0, 12), create: create.status, delegId: delId, revoke: revoke.status, dbRow, createBody: j(create) },
  )
  // Restore the synthetic user to the post-matrix disabled/no-binding state.
  const st2 = await admin.get(`/v1/users/${userId}/role-bindings`)
  await admin.put(
    `/v1/users/${userId}/role-bindings`,
    { expected_version: st2.body?.data?.expected_version ?? 1, catalog_version: st2.body?.data?.catalog_version ?? 1, bindings: [], reason: 'AI_TEST R25 清理 RECRUITER 复核绑定' },
    { idempotencyKey: newKey('r25-r9b-clear') },
  )
  await admin.post(`/v1/users/${userId}/disable`, { reason: 'AI_TEST R25 复核结束停用 RECRUITER 合成账号' }, { idempotencyKey: newKey('r25-r9b-disable') })
  ledger.batches['batch9b-recruiter-delegation'] = { at: new Date().toISOString(), userId, delegId: delId || null }
  ledger.generatedAt = new Date().toISOString()
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
  flush({ userId, delegId: delId || null })
}

main().catch(e => {
  console.error('FATAL', e.message)
  flush({ error: e.message, userId })
  process.exit(1)
})
