import fs from 'node:fs'
import {
  loadSession, client, loginRaw, newKey, stamp, sql, j, createRecorder, EVIDENCE_DIR, BUSINESS_DATE, DEMO_PW
} from './fresh-helper.mjs'

const OUT = EVIDENCE_DIR
const ST = stamp()
const TD = BUSINESS_DATE
const { results, rec, flush } = createRecorder(`${OUT}/batchM-permission-lifecycle-fresh.json`)
const admin = client(loadSession('demo.admin'))

// 1. Create custom role with people.employee.read @ ORG_UNIT(3) + page hr-employees
const rcode = `AI_M_ROLE_${ST}`.slice(0, 64).toUpperCase()
const role = await admin.post('/v1/roles', {
  code: rcode, name: 'AI-M 权限生命周期角色', purpose: 'AI-M 验证授权变更与撤权即时性', kind: 'TEMPORARY', status: 'ACTIVE', reason: 'AI-M 创建生命周期测试角色', expires_at: '2027-06-30',
  capabilities: [
    { capability: 'org.tree.read', anchor_type: 'ORG_SUBTREE', anchor_mode: 'FIXED', anchor_key: '1', anchor_id: 1, field_profile: 'P0_PUBLIC' },
    { capability: 'people.employee.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: '3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
  ],
}, { idempotencyKey: newKey('m-role') })
rec('M1-ROLE-CREATE-AND-AUTH', '', '创建临时角色 201，能力 2 条（employee.read@ORG_UNIT3）、版本1', role.status === 201 && sql(`SELECT COUNT(*) FROM role_capabilities WHERE role_code='${rcode}';`) === '2', { status: role.status, code: rcode, db: sql(`SELECT CONCAT(code,'|',status,'|',version) FROM roles WHERE code='${rcode}';`), caps: sql(`SELECT GROUP_CONCAT(capability_code ORDER BY id) FROM role_capabilities WHERE role_code='${rcode}';`) })
const roleAuth = await admin.get(`/v1/roles/${rcode}/authorization`)
const pageAuth = await admin.put(`/v1/roles/${rcode}/authorization`, {
  expected_version: roleAuth.body?.data?.version ?? 1, catalog_version: roleAuth.body?.data?.catalog_version ?? 1,
  pages: ['hr-employees'],
  capabilities: roleAuth.body?.data?.capabilities ?? [],
  reason: 'AI-M 为角色授予员工列表页面',
}, { idempotencyKey: newKey('m-role-auth') })
rec('M2-ROLE-PAGE-AUTH', '', '角色授权页 hr-employees（保留能力）200，DB role_pages 写入 1，redacted 版本按服务端返回版本通过乐观锁', [200, 201].includes(pageAuth.status) && sql(`SELECT COUNT(*) FROM role_pages WHERE role_code='${rcode}';`) === '1', { status: pageAuth.status, body: JSON.stringify(pageAuth.body).slice(0, 300), pages: sql(`SELECT GROUP_CONCAT(page_code) FROM role_pages WHERE role_code='${rcode}';`), reason: pageAuth.body?.data?.reason, fields: pageAuth.body?.data?.fields })

// 2. Create user + bind role + login. Note: bind role for user with employee link? not needed.
const uname = `ai_m_user_${ST}`.toLowerCase()
const pw = DEMO_PW
const cu = await admin.post('/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI-M 权限生命周期用户', password: pw, reason: 'AI-M 创建权限生命周期账号' }, { idempotencyKey: newKey('m-user') })
const uid = Number(j(cu).id)
const st0 = await admin.get(`/v1/users/${uid}/role-bindings`)
const bind1 = await admin.put(`/v1/users/${uid}/role-bindings`, { expected_version: st0.body?.data?.expected_version ?? 1, catalog_version: st0.body?.data?.catalog_version ?? 1, bindings: [{ role_code: rcode, valid_from: TD, valid_to: '2027-06-30' }], reason: 'AI-M 绑定测试角色' }, { idempotencyKey: newKey('m-bind1') })
rec('M3-USER-BIND-ROLE', '', '创建用户201并绑定自定义角色200，DB user_roles/authority 绑定存在', cu.status === 201 && uid > 0 && bind1.status === 200 && sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid} AND role_code='${rcode}';`) >= '1', { user: cu.status, uid, bind: bind1.status, bindReason: bind1.body?.data?.reason, bindFields: bind1.body?.data?.fields, rolesDb: sql(`SELECT GROUP_CONCAT(role_code) FROM user_roles WHERE user_id=${uid};`) })

let sess = await loginRaw(uname, pw)
const c = sess.status === 200 ? client({ cookie: sess.cookie, csrf: sess.csrf }) : null
const perm1 = c ? await c.get('/v1/me/permissions') : { status: 0, body: {} }
const caps1 = j(perm1).action_codes ?? []
const emp1 = c ? await c.get('/v1/employees?page=1&page_size=100') : { status: 0, body: {} }
const emp1Ids = (j(emp1).items ?? []).map((x) => Number(x.employment_id ?? x.id))
rec('M4-LOGIN-VERIFY-INITIAL', '', '新用户首次登录 200，/me/permissions 含 people.employee.read，员工列表 200 且只返回 ORG_UNIT(3) 范围（员工2 等，排除独立组织 1021）', sess.status === 200 && perm1.status === 200 && caps1.includes('people.employee.read') && emp1.status === 200 && emp1Ids.includes(2) && !emp1Ids.includes(1021), { login: sess.status, capsCount: caps1.length, hasEmpRead: caps1.includes('people.employee.read'), empStatus: emp1.status, empTotal: j(emp1).total, empIds: emp1Ids, hasOut: emp1Ids.includes(1021), cookie: sess.cookie ? '[REDACTED]' : null })

// 3. Modify role authorization: remove people.employee.read capability (replace with only org.tree.read), then test SAME existing session + NEW session
const authNow = await admin.get(`/v1/roles/${rcode}/authorization`)
const pageNow = await admin.get(`/v1/system/pages/hr-employees/permissions`)
const replaceAuth = await admin.put(`/v1/roles/${rcode}/authorization`, {
  expected_version: authNow.body?.data?.version ?? 2, catalog_version: authNow.body?.data?.catalog_version ?? 1,
  pages: ['hr-employees'],
  capabilities: [{ capability: 'org.tree.read', anchor_type: 'ORG_SUBTREE', anchor_mode: 'FIXED', anchor_key: '1', anchor_id: 1, field_profile: 'P0_PUBLIC' }],
  reason: 'AI-M 撤销角色 people.employee.read 能力验证即时生效',
}, { idempotencyKey: newKey('m-role-revoke') })
const capsAfterSame = c ? (j(await c.get('/v1/me/permissions')).action_codes ?? []) : []
const empAfterSame = c ? await c.get('/v1/employees?page=1&page_size=5') : { status: 0, body: {} }
const sess2 = await loginRaw(uname, pw)
const c2 = sess2.status === 200 ? client({ cookie: sess2.cookie, csrf: sess2.csrf }) : null
const perm2 = c2 ? await c2.get('/v1/me/permissions') : { status: 0, body: {} }
const caps2 = j(perm2).action_codes ?? []
const empAfterNew = c2 ? await c2.get('/v1/employees?page=1&page_size=5') : { status: 0, body: {} }
rec('M5-ROLE-REVOKE-PROPAGATION', '', '撤销角色 people.employee.read 授权后：旧会话与重新登录的 /me/permissions 均不再含该能力；/v1/employees 旧会话与新会话均被拒 403，无数据泄露', [200, 201].includes(replaceAuth.status) && !capsAfterSame.includes('people.employee.read') && empAfterSame.status === 403 && !caps2.includes('people.employee.read') && empAfterNew.status === 403, { replace: replaceAuth.status, replaceReason: replaceAuth.body?.data?.reason, oldHasCap: capsAfterSame.includes('people.employee.read'), oldEmpStatus: empAfterSame.status, oldEmpCode: empAfterSame.body?.code, newLogin: sess2.status, newHasCap: caps2.includes('people.employee.read'), newEmpStatus: empAfterNew.status, newEmpCap: j(empAfterNew).capability, dbCaps: sql(`SELECT GROUP_CONCAT(capability_code) FROM role_capabilities WHERE role_code='${rcode}';`) })

// 4. Assign another role (REPORT_VIEWER) to the existing user -> old session should see union immediately; then remove all bindings -> denied
const st1 = await admin.get(`/v1/users/${uid}/role-bindings`)
const bind2 = await admin.put(`/v1/users/${uid}/role-bindings`, { expected_version: st1.body?.data?.expected_version ?? 1, catalog_version: st1.body?.data?.catalog_version ?? 1, bindings: [{ role_code: 'REPORT_VIEWER', valid_from: TD, valid_to: '2027-06-30' }], reason: 'AI-M 变更绑定为报表查看员' }, { idempotencyKey: newKey('m-bind2') })
const permOldAfterBind2 = c ? (j(await c.get('/v1/me/permissions')).action_codes ?? []) : []
const rptOld = c ? await c.get('/v1/reporting/run?definition_code=WORKFORCE_HEADCOUNT') : { status: 0 }
const st2 = await admin.get(`/v1/users/${uid}/role-bindings`)
const clearBind = await admin.put(`/v1/users/${uid}/role-bindings`, { expected_version: st2.body?.data?.expected_version ?? 1, catalog_version: st2.body?.data?.catalog_version ?? 1, bindings: [], reason: 'AI-M 清空全部角色绑定验证拒绝' }, { idempotencyKey: newKey('m-bind-clear') })
const permClearedOld = c ? (j(await c.get('/v1/me/permissions')).action_codes ?? []) : []
const empClearedOld = c ? await c.get('/v1/employees?page=1&page_size=5') : { status: 0 }
rec('M6-ROLE-CHANGE-CLEAR-UNION', '', '旧会话在绑定变更为 REPORT_VIEWER 后即时反映新能力；清空绑定后旧会话能力为空且受保护接口 403（权限变更无需重新登录即生效）', bind2.status === 200 && capsOldAfterBind2HasReport(permOldAfterBind2) && clearBind.status === 200 && !permClearedOld.includes('reporting.report.read') && empClearedOld.status === 403, { bind2: bind2.status, oldCapsAfterBind2Sample: permOldAfterBind2.filter((x) => x.startsWith('reporting') || x.startsWith('people')).slice(0, 8), oldHasReportAfterBind2: permOldAfterBind2.includes('reporting.report.read'), reportOldStatus: rptOld.status, clear: clearBind.status, clearReason: clearBind.body?.data?.reason, oldCapsAfterClearCount: permClearedOld.length, oldEmpAfterClear: empClearedOld.status, userRolesDb: sql(`SELECT GROUP_CONCAT(role_code) FROM user_roles WHERE user_id=${uid};`) })

// 5. Disable user with existing live session -> old cookie denied; re-enable; cleanup role
const disUser = await admin.post(`/v1/users/${uid}/disable`, { reason: 'AI-M 停用账号验证已有会话失效' }, { idempotencyKey: newKey('m-udis') })
const oldMe = c ? await c.get('/v1/me') : { status: 0 }
const oldEmp = c ? await c.get('/v1/employees') : { status: 0 }
const loginDisabled = await loginRaw(uname, pw)
rec('M7-DISABLE-INVALIDATES-SESSION', '', '停用用户 200 后既有会话 /v1/me 与受保护接口均失效 401；停用账号重新登录失败 401/403', disUser.status === 200 && [401, 403].includes(oldMe.status) && [401, 403].includes(oldEmp.status) && [401, 403, 423].includes(loginDisabled.status), { disable: disUser.status, oldMe: oldMe.status, oldMeReason: oldMe.body?.data?.reason, oldEmp: oldEmp.status, loginDisabled: loginDisabled.status, loginDisabledReason: loginDisabled.body?.data?.reason, db: sql(`SELECT CONCAT(status,'|',auth_version) FROM users WHERE id=${uid};`) })
if (c) { await c.post('/v1/auth/logout', {}, { idempotencyKey: newKey('m-logout') }).catch(() => {}) }
// cleanup: delete test user role binding? keep data as test record for report; delete custom role not referenced? skip destructive cleanup of user; record cleanup list in report.
flush({ stamp: ST, uid, uname, roleCode: rcode })

function capsOldAfterBind2HasReport(caps) { return Array.isArray(caps) && caps.includes('reporting.report.read') }
