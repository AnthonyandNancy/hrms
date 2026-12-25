// R25 Batch 7b: ORG_SUBTREE row scope and post-binding REPORT_VIEWER session.
const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, stamp, j, createRecorder, db, demoPassword } = require('./http-client.cjs')

const TD = '2026-12-25'
const END = '2027-01-18'
const ST = stamp()
const ledgerFile = path.join(__dirname, '..', 'r25-data-ledger.json')
const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
const existingUser = ledger.batches['batch7-permission-lifecycle']?.userId
const { rec, flush } = createRecorder(path.join(__dirname, '..', 'batch7b-scope-role-retest.json'), {
  batch: 'scope-role-retest',
  businessDate: TD,
})
const created = { at: new Date().toISOString(), stamp: ST }
const one = q => {
  const r = db.one(q)
  return r ? Object.values(r)[0] : null
}
const rows = q => db.rows(q)

async function main() {
  const al = await login('demo.admin')
  if (al.status !== 200) throw new Error('admin login failed')
  const admin = client(al.session)

  // 1. ORG_SUBTREE scoped role
  const rcode = `AI_R25_SCOPE_${ST}`.slice(0, 64).toUpperCase()
  const role = await admin.post(
    '/v1/roles',
    {
      code: rcode,
      name: 'AI_TEST R25 研发子树范围角色',
      purpose: 'AI_TEST R25 验证 ORG_SUBTREE 数据范围',
      kind: 'TEMPORARY',
      status: 'ACTIVE',
      reason: 'AI_TEST R25 创建 ORG_SUBTREE 测试角色',
      expires_at: END,
      capabilities: [
        { capability: 'people.employee.read', anchor_type: 'ORG_SUBTREE', anchor_id: 2, anchor_mode: 'FIXED', field_profile: 'P1_INTERNAL' },
      ],
    },
    { idempotencyKey: newKey('r25-scope-role') },
  )
  created.scopeRoleCode = rcode
  const auth0 = await admin.get(`/v1/roles/${rcode}/authorization`)
  const pageAuth = await admin.put(
    `/v1/roles/${rcode}/authorization`,
    {
      expected_version: auth0.body?.data?.version ?? 1,
      catalog_version: auth0.body?.data?.catalog_version ?? 1,
      pages: ['hr-employees'],
      ui_permissions: [{ permission_key: 'people.employee', operations: ['read'] }],
      capabilities: [{ capability: 'people.employee.read', anchor_type: 'ORG_SUBTREE', anchor_id: 2, field_profile: 'P1_INTERNAL' }],
      reason: 'AI_TEST R25 配置研发子树读取范围',
    },
    { idempotencyKey: newKey('r25-scope-auth') },
  )
  rec(
    'R25-M13-SCOPE-ROLE',
    '',
    '创建并授权 ORG_SUBTREE(anchor 2) 角色 201/200，DB anchor_key=2 且仅 1 条员工读取能力',
    role.status === 201 && pageAuth.status === 200 && one(`SELECT COUNT(*) FROM role_capabilities WHERE role_code='${rcode}' AND capability_code='people.employee.read' AND anchor_type='ORG_SUBTREE' AND anchor_key='2'`) === '1',
    { role: role.status, auth: pageAuth.status, db: rows(`SELECT capability_code,anchor_type,anchor_key,field_profile FROM role_capabilities WHERE role_code='${rcode}'`), reason: pageAuth.body?.data?.reason, fields: pageAuth.body?.data?.fields },
  )

  const uname = `ai_r25_scope_${ST}`.toLowerCase()
  const cu = await admin.post(
    '/v1/users',
    { username: uname, email: `${uname}@example.test`, display_name: 'AI_TEST R25 子树范围用户', password: demoPassword, reason: 'AI_TEST R25 创建子树范围账号' },
    { idempotencyKey: newKey('r25-scope-user') },
  )
  const uid = Number(j(cu).id)
  created.scopeUserId = uid
  const st0 = await admin.get(`/v1/users/${uid}/role-bindings`)
  await admin.put(
    `/v1/users/${uid}/role-bindings`,
    { expected_version: st0.body?.data?.expected_version ?? 1, catalog_version: st0.body?.data?.catalog_version ?? 1, bindings: [{ role_code: rcode, valid_from: TD, valid_to: END }], reason: 'AI_TEST R25 绑定子树范围角色' },
    { idempotencyKey: newKey('r25-scope-bind') },
  )
  const ul = await login(uname)
  if (ul.status !== 200) throw new Error(`scope user login failed ${ul.status}`)
  const user = client(ul.session)
  const list = await user.get('/v1/employees?page=1&page_size=100')
  const actualIds = (j(list).items ?? []).map(x => Number(x.employment_id ?? x.id)).sort((a, b) => a - b)
  const expectedSorted = [...new Set(rows(
    `WITH RECURSIVE subtree AS (SELECT id FROM org_units WHERE id=2 UNION ALL SELECT o.id FROM org_units o JOIN subtree s ON o.parent_id=s.id) SELECT DISTINCT a.employment_id FROM assignments a JOIN subtree s ON s.id=a.org_unit_id WHERE a.valid_from<='${TD}' AND a.valid_to>'${TD}' ORDER BY a.employment_id`,
  ).map(x => Number(x.employment_id)))].sort((a, b) => a - b)
  const outId = Number(rows(`SELECT id FROM employments WHERE id NOT IN (${actualIds.length ? actualIds.join(',') : '-1'}) AND status IN ('ACTIVE','PROBATION') ORDER BY id LIMIT 1`)[0]?.id ?? 0)
  const inDetail = actualIds[0] ? await user.get(`/v1/employees/${actualIds[0]}`) : { status: 0 }
  const outDetail = outId ? await user.get(`/v1/employees/${outId}`) : { status: 0 }
  rec(
    'R25-M14-ORG-SUBTREE-DATA-SCOPE',
    JSON.stringify(actualIds) !== JSON.stringify(expectedSorted) ? 'BUG-0219-ORG-SCOPE' : '',
    'ORG_SUBTREE(anchor=2) 用户员工列表与组织子树（2/3/107）有效任职完全相同；范围内详情 200，范围外 404',
    list.status === 200 && JSON.stringify(actualIds) === JSON.stringify(expectedSorted) && inDetail.status === 200 && [403, 404].includes(outDetail.status),
    { list: list.status, actualIds, expectedIds: expectedSorted, total: j(list).total, inDetail: inDetail.status, outId, outDetail: outDetail.status, outCode: outDetail.body?.code },
  )

  // 2. Existing synthetic user 9 re-bound to REPORT_VIEWER -> new login proves role works
  let reportCheck = null
  if (existingUser) {
    const u9 = db.one(`SELECT id,username,status,auth_version FROM users WHERE id=${existingUser}`)
    if (u9?.status === 'ACTIVE') {
      const s0 = await admin.get(`/v1/users/${existingUser}/role-bindings`)
      const b = await admin.put(
        `/v1/users/${existingUser}/role-bindings`,
        { expected_version: s0.body?.data?.expected_version ?? 1, catalog_version: s0.body?.data?.catalog_version ?? 1, bindings: [{ role_code: 'REPORT_VIEWER', valid_from: TD, valid_to: END }], reason: 'AI_TEST R25 重新绑定报表查看员' },
        { idempotencyKey: newKey('r25-rv-bind') },
      )
      const u9login = await login(u9.username)
      if (u9login.status === 200) {
        const c9 = client(u9login.session)
        const p9 = await c9.get('/v1/me/permissions')
        const r9 = await c9.post('/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: TD }, { idempotencyKey: newKey('r25-rv-run') })
        const e9 = await c9.get('/v1/employees?page=1&page_size=5')
        reportCheck = { bind: b.status, login: u9login.status, hasReport: (j(p9).action_codes ?? []).includes('reporting.report.read'), reportStatus: r9.status, reportTotal: j(r9).total, empStatus: e9.status }
        rec(
          'R25-M15-REPORT-VIEWER-ROLE',
          '',
          '绑定 REPORT_VIEWER 后重新登录 200，含 reporting.report.read 且报表运行 200；员工接口无 people.employee.read 被拒 403',
          b.status === 200 && u9login.status === 200 && reportCheck.hasReport && r9.status === 200 && e9.status === 403,
          reportCheck,
        )
        await c9.post('/v1/auth/logout', {}, { idempotencyKey: newKey('r25-rv-logout') })
      } else {
        rec('R25-M15-REPORT-VIEWER-ROLE', '', '重新登录失败', false, { login: u9login.status })
      }
      // Clear bindings on synthetic user 9
      const s1 = await admin.get(`/v1/users/${existingUser}/role-bindings`)
      await admin.put(`/v1/users/${existingUser}/role-bindings`, { expected_version: s1.body?.data?.expected_version ?? 1, catalog_version: s1.body?.data?.catalog_version ?? 1, bindings: [], reason: 'AI_TEST R25 清理报表查看员绑定' }, { idempotencyKey: newKey('r25-rv-clear') })
    }
  }

  // Cleanup scoped role: disable scope user, clear bindings, delete role.
  await admin.post(`/v1/users/${uid}/disable`, { reason: 'AI_TEST R25 清理子树范围测试账号' }, { idempotencyKey: newKey('r25-scope-disable') })
  const sb = await admin.get(`/v1/users/${uid}/role-bindings`)
  await admin.put(`/v1/users/${uid}/role-bindings`, { expected_version: sb.body?.data?.expected_version ?? 1, catalog_version: sb.body?.data?.catalog_version ?? 1, bindings: [], reason: 'AI_TEST R25 清空子树范围账号绑定' }, { idempotencyKey: newKey('r25-scope-clear') })
  const delRole = await admin.del(`/v1/roles/${rcode}`, { reason: 'AI_TEST R25 清理子树范围角色' }, { idempotencyKey: newKey('r25-scope-del') })

  ledger.batches['batch7b-scope-role-retest'] = created
  ledger.generatedAt = new Date().toISOString()
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
  flush({ created, cleanupRoleDelete: delRole.status, reportCheck })
}

main().catch(e => {
  console.error('FATAL', e.message)
  flush({ error: e.message, created })
  process.exit(1)
})
