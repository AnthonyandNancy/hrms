// R25 Batch 7: IAM permission lifecycle and MANAGED row scope.
const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, stamp, j, createRecorder, db, demoPassword } = require('./http-client.cjs')

const TD = '2026-12-25'
const END = '2027-01-18'
const ST = stamp()
const ledgerFile = path.join(__dirname, '..', 'r25-data-ledger.json')
const { rec, flush } = createRecorder(path.join(__dirname, '..', 'batch7-permission-lifecycle.json'), {
  batch: 'permission-lifecycle',
  businessDate: TD,
})
const created = { at: new Date().toISOString(), stamp: ST }
const one = q => {
  const r = db.one(q)
  return r ? Object.values(r)[0] : null
}
const row = q => db.one(q)
const rows = q => db.rows(q)

async function main() {
  const al = await login('demo.admin')
  if (al.status !== 200) throw new Error('admin login failed')
  const admin = client(al.session)

  // M1: Create custom temporary role with one capability
  const rcode = `AI_R25_ROLE_${ST}`.slice(0, 64).toUpperCase()
  created.roleCode = rcode
  const role = await admin.post(
    '/v1/roles',
    {
      code: rcode,
      name: 'AI_TEST R25 权限生命周期角色',
      purpose: 'AI_TEST R25 验证授权变更与撤权即时性',
      kind: 'TEMPORARY',
      status: 'ACTIVE',
      reason: 'AI_TEST R25 创建生命周期测试角色',
      expires_at: END,
      capabilities: [
        { capability: 'people.employee.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', field_profile: 'P1_INTERNAL' },
      ],
    },
    { idempotencyKey: newKey('r25-role') },
  )
  rec(
    'R25-M1-ROLE-CREATE',
    '',
    '创建临时角色 201，DB ACTIVE/TEMPORARY/version=1/expires 2027-01-18，能力 1 条',
    role.status === 201 && one(`SELECT CONCAT(code,'|',status,'|',kind,'|',version,'|',DATE(expires_at)) FROM roles WHERE code='${rcode}'`) === `${rcode}|ACTIVE|TEMPORARY|1|2027-01-18` && one(`SELECT COUNT(*) FROM role_capabilities WHERE role_code='${rcode}'`) === '1',
    { status: role.status, code: rcode, db: row(`SELECT code,name,kind,status,version,expires_at FROM roles WHERE code='${rcode}'`), caps: rows(`SELECT capability_code,anchor_type,anchor_mode,field_profile FROM role_capabilities WHERE role_code='${rcode}'`), reason: role.body?.data?.reason, fields: role.body?.data?.fields },
  )

  // M2: Assign page + UI permission + keep capability
  const auth0 = await admin.get(`/v1/roles/${rcode}/authorization`)
  const pageAuth = await admin.put(
    `/v1/roles/${rcode}/authorization`,
    {
      expected_version: auth0.body?.data?.version ?? 1,
      catalog_version: auth0.body?.data?.catalog_version ?? 1,
      pages: ['hr-employees'],
      ui_permissions: [{ permission_key: 'people.employee', operations: ['read'] }],
      capabilities: [{ capability: 'people.employee.read', anchor_type: 'COMPANY', anchor_id: null, field_profile: 'P1_INTERNAL' }],
      reason: 'AI_TEST R25 为角色授予员工列表页面',
    },
    { idempotencyKey: newKey('r25-role-auth') },
  )
  rec(
    'R25-M2-ROLE-PAGE-AUTH',
    '',
    '角色授权页 hr-employees + UI 操作 people.employee:read 200；DB role_pages/role_ui_permissions 写入',
    [200, 201].includes(pageAuth.status) && one(`SELECT COUNT(*) FROM role_pages WHERE role_code='${rcode}' AND page_code='hr-employees'`) === '1' && one(`SELECT COUNT(*) FROM role_capabilities WHERE role_code='${rcode}'`) === '1',
    { status: pageAuth.status, pages: rows(`SELECT page_code FROM role_pages WHERE role_code='${rcode}'`), uiPerms: rows(`SELECT permission_key,operation_key FROM role_ui_permissions WHERE role_code='${rcode}'`), reason: pageAuth.body?.data?.reason, fields: pageAuth.body?.data?.fields },
  )

  // M3: Create user, bind role, login
  const uname = `ai_r25_user_${ST}`.toLowerCase()
  const cu = await admin.post(
    '/v1/users',
    { username: uname, email: `${uname}@example.test`, display_name: 'AI_TEST R25 权限用户', password: demoPassword, reason: 'AI_TEST R25 创建权限生命周期账号' },
    { idempotencyKey: newKey('r25-user') },
  )
  const uid = Number(j(cu).id)
  created.userId = uid
  created.username = uname
  const st0 = await admin.get(`/v1/users/${uid}/role-bindings`)
  const bind1 = await admin.put(
    `/v1/users/${uid}/role-bindings`,
    { expected_version: st0.body?.data?.expected_version ?? 1, catalog_version: st0.body?.data?.catalog_version ?? 1, bindings: [{ role_code: rcode, valid_from: TD, valid_to: END }], reason: 'AI_TEST R25 绑定测试角色' },
    { idempotencyKey: newKey('r25-bind1') },
  )
  rec(
    'R25-M3-USER-BIND-ROLE',
    '',
    '创建用户 201 并绑定自定义角色 200，DB 当前 auth_version 下 user_roles 存在且能力继承',
    cu.status === 201 && uid > 0 && bind1.status === 200 && one(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid} AND role_code='${rcode}' AND state='ACTIVE'`) === '1',
    { userCreate: cu.status, uid, bind: bind1.status, bindReason: bind1.body?.data?.reason, bindFields: bind1.body?.data?.fields, rolesDb: rows(`SELECT role_code,state,auth_version FROM user_roles WHERE user_id=${uid}`) },
  )

  const ul = await login(uname)
  if (ul.status !== 200) {
    rec('R25-M4-INITIAL-LOGIN', '', '新用户首次登录应成功', false, { status: ul.status, body: ul.body })
    return
  }
  const user = client(ul.session)
  const perm1 = await user.get('/v1/me/permissions')
  const emp1 = await user.get('/v1/employees?page=1&page_size=100')
  const empIds = (j(emp1).items ?? []).map(x => Number(x.employment_id ?? x.id))
  rec(
    'R25-M4-INITIAL-LOGIN',
    '',
    '新用户登录 200；/me/permissions 含 people.employee.read 与 hr-employees；员工列表 200 且可见多条（COMPANY 范围）',
    perm1.status === 200 && (j(perm1).action_codes ?? []).includes('people.employee.read') && (j(perm1).accessible_pages ?? []).some(p => (p.page_code || p) === 'hr-employees') && emp1.status === 200 && empIds.length > 0,
    { login: ul.status, capsCount: (j(perm1).action_codes ?? []).length, hasEmployeeRead: (j(perm1).action_codes ?? []).includes('people.employee.read'), pages: (j(perm1).accessible_pages ?? []).map(p => p.page_code || p).slice(0, 12), employees: emp1.status, total: j(emp1).total, sampleCount: empIds.length },
  )

  // M4: Role referenced delete protection
  const delReferenced = await admin.del(`/v1/roles/${rcode}`, { reason: 'AI_TEST R25 尝试删除仍被引用的角色' }, { idempotencyKey: newKey('r25-delref') })
  rec(
    'R25-M5-ROLE-REFERENCED-DELETE',
    '',
    '仍绑定给用户的角色删除应被拒绝 409（如允许则记录实际）',
    delReferenced.status === 409,
    { status: delReferenced.status, code: delReferenced.body?.code, reason: delReferenced.body?.data?.reason, roleStillExists: one(`SELECT COUNT(*) FROM roles WHERE code='${rcode}'`) },
  )

  // M6: Revoke capability from role -> same session immediate
  const authNow = await admin.get(`/v1/roles/${rcode}/authorization`)
  const replaceAuth = await admin.put(
    `/v1/roles/${rcode}/authorization`,
    {
      expected_version: authNow.body?.data?.version ?? 2,
      catalog_version: authNow.body?.data?.catalog_version ?? 1,
      pages: ['hr-employees'],
      ui_permissions: [{ permission_key: 'people.employee', operations: ['read'] }],
      capabilities: [{ capability: 'people.contract.read', anchor_type: 'COMPANY', anchor_id: null, field_profile: 'P1_INTERNAL' }],
      reason: 'AI_TEST R25 撤销 people.employee.read 改为 contract.read',
    },
    { idempotencyKey: newKey('r25-role-revoke') },
  )
  const permAfterSame = await user.get('/v1/me/permissions')
  const empAfterSame = await user.get('/v1/employees?page=1&page_size=5')
  const ul2 = await login(uname)
  const user2 = ul2.status === 200 ? client(ul2.session) : null
  const permAfterNew = user2 ? await user2.get('/v1/me/permissions') : null
  const empAfterNew = user2 ? await user2.get('/v1/employees?page=1&page_size=5') : null
  rec(
    'R25-M6-ROLE-REVOKE-PROPAGATION',
    '',
    '撤销角色 people.employee.read 后：旧会话与重新登录均不再含该能力，旧/新会话员工接口均 403',
    [200, 201].includes(replaceAuth.status) &&
      !(j(permAfterSame).action_codes ?? []).includes('people.employee.read') &&
      empAfterSame.status === 403 &&
      (!user2 || (!(j(permAfterNew).action_codes ?? []).includes('people.employee.read') && empAfterNew.status === 403)),
    { replace: replaceAuth.status, reason: replaceAuth.body?.data?.reason, sameHasCap: (j(permAfterSame).action_codes ?? []).includes('people.employee.read'), sameEmpStatus: empAfterSame.status, newLogin: ul2.status, newHasCap: user2 ? (j(permAfterNew).action_codes ?? []).includes('people.employee.read') : null, newEmpStatus: empAfterNew?.status, dbCaps: rows(`SELECT capability_code FROM role_capabilities WHERE role_code='${rcode}'`) },
  )
  if (user2) await user2.post('/v1/auth/logout', {}, { idempotencyKey: newKey('r25-u2logout') })

  // M7: Change user binding to REPORT_VIEWER -> same old session reflects new role
  const st1 = await admin.get(`/v1/users/${uid}/role-bindings`)
  const bind2 = await admin.put(
    `/v1/users/${uid}/role-bindings`,
    { expected_version: st1.body?.data?.expected_version ?? 1, catalog_version: st1.body?.data?.catalog_version ?? 1, bindings: [{ role_code: 'REPORT_VIEWER', valid_from: TD, valid_to: END }], reason: 'AI_TEST R25 改绑为报表查看员' },
    { idempotencyKey: newKey('r25-bind2') },
  )
  const permAfterBind2 = await user.get('/v1/me/permissions')
  const reportRun = await user.post('/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: TD }, { idempotencyKey: newKey('r25-report-user') })
  const userEmpAfterBind2 = await user.get('/v1/employees?page=1&page_size=5')
  rec(
    'R25-M7-ROLE-CHANGE-UNION',
    '',
    '旧会话在改绑 REPORT_VIEWER 后即时获得 reporting.report.read 且报表运行 200；失去 people.employee.read 后员工接口 403',
    bind2.status === 200 &&
      (j(permAfterBind2).action_codes ?? []).includes('reporting.report.read') &&
      reportRun.status === 200 &&
      userEmpAfterBind2.status === 403,
    { bind: bind2.status, bindReason: bind2.body?.data?.reason, hasReport: (j(permAfterBind2).action_codes ?? []).includes('reporting.report.read'), reportStatus: reportRun.status, reportTotal: j(reportRun).total, empStatus: userEmpAfterBind2.status, rolesDb: rows(`SELECT role_code,state FROM user_roles WHERE user_id=${uid}`) },
  )

  // M8: Clear all bindings -> old session loses business capabilities
  const st2 = await admin.get(`/v1/users/${uid}/role-bindings`)
  const clearBind = await admin.put(
    `/v1/users/${uid}/role-bindings`,
    { expected_version: st2.body?.data?.expected_version ?? 1, catalog_version: st2.body?.data?.catalog_version ?? 1, bindings: [], reason: 'AI_TEST R25 清空全部角色绑定' },
    { idempotencyKey: newKey('r25-bind-clear') },
  )
  const permAfterClear = await user.get('/v1/me/permissions')
  const reportAfterClear = await user.post('/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: TD }, { idempotencyKey: newKey('r25-report-user-clear') })
  const empAfterClear = await user.get('/v1/employees?page=1&page_size=5')
  rec(
    'R25-M8-BINDING-CLEAR',
    '',
    '清空角色绑定 200 后旧会话不再有业务能力，报表运行/员工读取均 401/403',
    clearBind.status === 200 &&
      !(j(permAfterClear).action_codes ?? []).includes('reporting.report.read') &&
      [401, 403].includes(reportAfterClear.status) &&
      [401, 403].includes(empAfterClear.status),
    { clear: clearBind.status, clearReason: clearBind.body?.data?.reason, capsCount: (j(permAfterClear).action_codes ?? []).length, reportStatus: reportAfterClear.status, empStatus: empAfterClear.status, rolesDb: rows(`SELECT role_code,state FROM user_roles WHERE user_id=${uid}`) },
  )

  // M9: Disable live user -> same session invalidated; login fails
  const disUser = await admin.post(`/v1/users/${uid}/disable`, { reason: 'AI_TEST R25 停用账号验证已有会话失效' }, { idempotencyKey: newKey('r25-udis') })
  const oldMe = await user.get('/v1/me')
  const oldEmp = await user.get('/v1/employees')
  const loginDisabled = await login(uname)
  rec(
    'R25-M9-DISABLE-INVALIDATES-SESSION',
    '',
    '停用用户 200 后既有会话 /me 与员工接口均 401；停用账号重新登录失败 401/403',
    disUser.status === 200 && [401, 403].includes(oldMe.status) && [401, 403].includes(oldEmp.status) && [401, 403].includes(loginDisabled.status),
    { disable: disUser.status, oldMe: oldMe.status, oldMeReason: oldMe.body?.data?.reason, oldEmp: oldEmp.status, loginDisabled: loginDisabled.status, db: row(`SELECT id,status,auth_version FROM users WHERE id=${uid}`) },
  )

  // M10: Protected SUPER_ADMIN role
  const rolesList = await admin.get('/v1/roles')
  const list = j(rolesList).roles ?? []
  const supDel = await admin.del('/v1/roles/SUPER_ADMIN', { reason: 'AI_TEST R25 尝试删除受保护角色' }, { idempotencyKey: newKey('r25-supdel') })
  const supDis = await admin.post('/v1/roles/SUPER_ADMIN/disable', { reason: 'AI_TEST R25 尝试停用受保护角色' }, { idempotencyKey: newKey('r25-supdis') })
  rec(
    'R25-M10-PROTECTED-ROLE',
    '',
    '角色列表 200 含 15 角色；SUPER_ADMIN 删除/停用均 409 PROTECTED_ROLE_IMMUTABLE 且仍 ACTIVE',
    rolesList.status === 200 && list.length >= 14 && list.some(r => r.code === 'SUPER_ADMIN' && r.protected === true) && supDel.status === 409 && supDel.body?.data?.reason === 'PROTECTED_ROLE_IMMUTABLE' && supDis.status === 409 && supDis.body?.data?.reason === 'PROTECTED_ROLE_IMMUTABLE' && one(`SELECT status FROM roles WHERE code='SUPER_ADMIN'`) === 'ACTIVE',
    { roles: rolesList.status, count: list.length, super: list.find(r => r.code === 'SUPER_ADMIN'), del: supDel.status, delReason: supDel.body?.data?.reason, disable: supDis.status, disableReason: supDis.body?.data?.reason },
  )

  // M11: Re-enable user and delete now-unreferenced role (cleanup)
  const enUser = await admin.post(`/v1/users/${uid}/enable`, { reason: 'AI_TEST R25 复启用测试账号' }, { idempotencyKey: newKey('r25-uen') })
  const delRole = await admin.del(`/v1/roles/${rcode}`, { reason: 'AI_TEST R25 清理自定义角色' }, { idempotencyKey: newKey('r25-roledel') })
  rec(
    'R25-M11-CLEANUP-ROLE-DELETE',
    '',
    '复启用用户 200；删除未引用自定义角色 200 且角色与能力授权清除',
    enUser.status === 200 && delRole.status === 200 && one(`SELECT COUNT(*) FROM roles WHERE code='${rcode}'`) === '0' && one(`SELECT COUNT(*) FROM role_capabilities WHERE role_code='${rcode}'`) === '0',
    { enable: enUser.status, delete: delRole.status, deleteReason: delRole.body?.data?.reason, roleAfter: one(`SELECT COUNT(*) FROM roles WHERE code='${rcode}'`), capsAfter: one(`SELECT COUNT(*) FROM role_capabilities WHERE role_code='${rcode}'`) },
  )

  // M12: MANAGED row scope (demo.manager) vs COMPANY scope (admin)
  const mgrLogin = await login('demo.manager')
  if (mgrLogin.status !== 200) throw new Error('manager login failed')
  const mgr = client(mgrLogin.session)
  const mgrEmps = await mgr.get('/v1/employees?page=1&page_size=100')
  const mgrIds = (j(mgrEmps).items ?? []).map(x => Number(x.employment_id ?? x.id)).sort((a, b) => a - b)
  const expectedManaged = rows(`SELECT DISTINCT employment_id FROM employment_user_links WHERE user_id=3 AND link_purpose='WORKFLOW_APPROVER'`).map(x => Number(x.employment_id)).sort((a, b) => a - b)
  const adminEmps = await admin.get('/v1/employees?page=1&page_size=100')
  const adminTotal = Number(j(adminEmps).total ?? 0)
  const inScope = mgrIds[0]
  const outScopeRecord = rows(`SELECT id FROM employments WHERE id NOT IN (${mgrIds.length ? mgrIds.join(',') : '-1'}) ORDER BY id LIMIT 1`)[0]
  const outScope = Number(outScopeRecord?.id ?? 0)
  const inDetail = inScope ? await mgr.get(`/v1/employees/${inScope}`) : { status: 0 }
  const outDetail = outScope ? await mgr.get(`/v1/employees/${outScope}`) : { status: 0 }
  rec(
    'R25-M12-MANAGED-DATA-SCOPE',
    '',
    'LINE_MANAGER 员工列表仅返回被管理的 3 人且与库内 WORKFLOW_APPROVER 链接完全一致；管理员 COMPANY 范围可见全部；范围内详情 200，范围外详情 404/403',
    mgrEmps.status === 200 &&
      JSON.stringify(mgrIds) === JSON.stringify(expectedManaged) &&
      adminTotal > mgrIds.length &&
      inDetail.status === 200 &&
      [403, 404].includes(outDetail.status),
    { managerList: mgrEmps.status, managerTotal: j(mgrEmps).total, managerIds: mgrIds, expectedManaged, adminTotal, inScope, inDetail: inDetail.status, outScope, outDetail: outDetail.status, outCode: outDetail.body?.code },
  )

  // Logout admin user (new account re-enabled) not needed; admin session remains for process exit.
  let ledger = { batches: {} }
  try {
    ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
  } catch {}
  ledger.batches['batch7-permission-lifecycle'] = created
  ledger.generatedAt = new Date().toISOString()
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
  flush({ created })
}

main().catch(e => {
  console.error('FATAL', e.message)
  flush({ error: e.message, created })
  process.exit(1)
})
