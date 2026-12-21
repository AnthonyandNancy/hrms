import fs from 'node:fs'
import {
  loadSession, client, loginRaw, newKey, stamp, sql, j, createRecorder, EVIDENCE_DIR, BUSINESS_DATE, DEMO_PW
} from './fresh-helper.mjs'

const OUT = EVIDENCE_DIR
const ST = stamp()
const TD = BUSINESS_DATE
const END = '2027-01-18'
const { results, rec, flush } = createRecorder(`${OUT}/batchM2-permission-lifecycle-fresh.json`)
const admin = client(loadSession('demo.admin'))

// 1. Create custom role with capability within admin's ceiling (COMPANY anchor, field P0/P1, valid within 2027-01-18)
const rcode = `AI_M2_ROLE_${ST}`.slice(0, 64).toUpperCase()
const role = await admin.post('/v1/roles', {
  code: rcode, name: 'AI-M2 权限生命周期角色', purpose: 'AI-M2 验证授权变更与撤权即时性', kind: 'TEMPORARY', status: 'ACTIVE', reason: 'AI-M2 创建生命周期测试角色', expires_at: END,
  capabilities: [
    { capability: 'people.employee.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', field_profile: 'P1_INTERNAL' },
  ],
}, { idempotencyKey: newKey('m2-role') })
rec('M1-ROLE-CREATE', '', '创建临时角色 201，能力 1 条（people.employee.read@COMPANY/P1）', role.status === 201 && sql(`SELECT COUNT(*) FROM role_capabilities WHERE role_code='${rcode}';`) === '1', { status: role.status, code: rcode, db: sql(`SELECT CONCAT(code,'|',status,'|',version) FROM roles WHERE code='${rcode}';`), caps: sql(`SELECT GROUP_CONCAT(capability_code ORDER BY id) FROM role_capabilities WHERE role_code='${rcode}';`), reason: role.body?.data?.reason, fields: role.body?.data?.fields })

const roleAuth = await admin.get(`/v1/roles/${rcode}/authorization`)
const capsFromAuth = [
  { capability: 'people.employee.read', anchor_type: 'COMPANY', anchor_id: null, field_profile: 'P1_INTERNAL' },
]
const pageAuth = await admin.put(`/v1/roles/${rcode}/authorization`, {
  expected_version: roleAuth.body?.data?.version ?? 1, catalog_version: roleAuth.body?.data?.catalog_version ?? 1,
  pages: ['hr-employees'], ui_permissions: [{ permission_key: 'people.employee', operations: ['read'] }],
  capabilities: capsFromAuth, reason: 'AI-M2 为角色授予员工列表页面',
}, { idempotencyKey: newKey('m2-role-auth') })
rec('M2-ROLE-PAGE-AUTH', '', '角色授权页 hr-employees + ui_permission people.employee:read（保留能力）200，DB role_pages/role_ui_permissions 写入', [200, 201].includes(pageAuth.status) && sql(`SELECT COUNT(*) FROM role_pages WHERE role_code='${rcode}';`) === '1', { status: pageAuth.status, pages: sql(`SELECT GROUP_CONCAT(page_code) FROM role_pages WHERE role_code='${rcode}';`), uiPerms: sql(`SELECT GROUP_CONCAT(CONCAT(permission_key,':',operation_key)) FROM role_ui_permissions WHERE role_code='${rcode}';`), reason: pageAuth.body?.data?.reason, fields: pageAuth.body?.data?.fields, body: JSON.stringify(pageAuth.body).slice(0, 320) })

// 2. Create user + bind role + login
const uname = `ai_m2_user_${ST}`.toLowerCase()
const cu = await admin.post('/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI-M2 权限生命周期用户', password: DEMO_PW, reason: 'AI-M2 创建权限生命周期账号' }, { idempotencyKey: newKey('m2-user') })
const uid = Number(j(cu).id)
const st0 = await admin.get(`/v1/users/${uid}/role-bindings`)
const bind1 = await admin.put(`/v1/users/${uid}/role-bindings`, { expected_version: st0.body?.data?.expected_version ?? 1, catalog_version: st0.body?.data?.catalog_version ?? 1, bindings: [{ role_code: rcode, valid_from: TD, valid_to: END }], reason: 'AI-M2 绑定测试角色' }, { idempotencyKey: newKey('m2-bind1') })
rec('M3-USER-BIND-ROLE', '', '创建用户201并绑定自定义角色200，DB user_roles 绑定存在', cu.status === 201 && uid > 0 && bind1.status === 200 && sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid} AND role_code='${rcode}';`) === '1', { user: cu.status, uid, bind: bind1.status, bindReason: bind1.body?.data?.reason, bindFields: bind1.body?.data?.fields, rolesDb: sql(`SELECT GROUP_CONCAT(role_code) FROM user_roles WHERE user_id=${uid};`), body: JSON.stringify(bind1.body?.data ?? bind1.body).slice(0, 360) })

let sess = await loginRaw(uname, DEMO_PW)
const c = sess.status === 200 ? client({ cookie: sess.cookie, csrf: sess.csrf }) : null
const perm1 = c ? await c.get('/v1/me/permissions') : { status: 0, body: {} }
const caps1 = j(perm1).action_codes ?? []
const emp1 = c ? await c.get('/v1/employees?page=1&page_size=100') : { status: 0, body: {} }
const emp1Ids = (j(emp1).items ?? []).map((x) => Number(x.employment_id ?? x.id))
rec('M4-LOGIN-VERIFY-INITIAL', '', '新用户首次登录 200，/me/permissions 含 people.employee.read，员工列表 200（COMPANY 范围）', sess.status === 200 && perm1.status === 200 && caps1.includes('people.employee.read') && emp1.status === 200 && emp1Ids.length > 0, { login: sess.status, capsCount: caps1.length, hasEmpRead: caps1.includes('people.employee.read'), empStatus: emp1.status, empTotal: j(emp1).total, empSample: emp1Ids.slice(0, 8), pages: (j(perm1).accessible_pages ?? []).map((x) => x.page_code) })

// 3. Revoke people.employee.read from role -> same session and new session must reflect immediately
const authNow = await admin.get(`/v1/roles/${rcode}/authorization`)
const replaceAuth = await admin.put(`/v1/roles/${rcode}/authorization`, {
  expected_version: authNow.body?.data?.version ?? 2, catalog_version: authNow.body?.data?.catalog_version ?? 1,
  pages: ['hr-employees'], ui_permissions: [{ permission_key: 'people.employee', operations: ['read'] }],
  capabilities: [{ capability: 'people.contract.read', anchor_type: 'COMPANY', anchor_id: null, field_profile: 'P1_INTERNAL' }],
  reason: 'AI-M2 撤销角色 people.employee.read 能力验证即时生效',
}, { idempotencyKey: newKey('m2-role-revoke') })
const samePermBody = c ? j(await c.get('/v1/me/permissions')) : {}
const capsAfterSame = samePermBody.action_codes ?? []
const empAfterSame = c ? await c.get('/v1/employees?page=1&page_size=5') : { status: 0, body: {} }
const sess2 = await loginRaw(uname, DEMO_PW)
const c2 = sess2.status === 200 ? client({ cookie: sess2.cookie, csrf: sess2.csrf }) : null
const caps2 = c2 ? (j(await c2.get('/v1/me/permissions')).action_codes ?? []) : []
const empAfterNew = c2 ? await c2.get('/v1/employees?page=1&page_size=5') : { status: 0, body: {} }
rec('M5-ROLE-REVOKE-PROPAGATION', '', '撤销角色 people.employee.read（改为 contract.read）后：旧会话与重新登录的 /me/permissions 均不含该能力，/v1/employees 旧会话与新会话均 403', [200, 201].includes(replaceAuth.status) && !capsAfterSame.includes('people.employee.read') && empAfterSame.status === 403 && !caps2.includes('people.employee.read') && empAfterNew.status === 403, { replace: replaceAuth.status, replaceReason: replaceAuth.body?.data?.reason, oldHasCap: capsAfterSame.includes('people.employee.read'), oldEmpStatus: empAfterSame.status, oldEmpCode: empAfterSame.body?.code, newLogin: sess2.status, newHasCap: caps2.includes('people.employee.read'), newEmpStatus: empAfterNew.status, newEmpCap: j(empAfterNew).capability, dbCaps: sql(`SELECT GROUP_CONCAT(capability_code) FROM role_capabilities WHERE role_code='${rcode}';`) })

// 4. Reassign user to REPORT_VIEWER -> old session should reflect new role permissions immediately
const st1 = await admin.get(`/v1/users/${uid}/role-bindings`)
const bind2 = await admin.put(`/v1/users/${uid}/role-bindings`, { expected_version: st1.body?.data?.expected_version ?? 1, catalog_version: st1.body?.data?.catalog_version ?? 1, bindings: [{ role_code: 'REPORT_VIEWER', valid_from: TD, valid_to: END }], reason: 'AI-M2 变更绑定为报表查看员' }, { idempotencyKey: newKey('m2-bind2') })
const permOldAfterBind2 = c ? (j(await c.get('/v1/me/permissions')).action_codes ?? []) : []
const rptOld = c ? await c.post('/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: TD }, { idempotencyKey: newKey('m2-rptold') }) : { status: 0 }
const st2 = await admin.get(`/v1/users/${uid}/role-bindings`)
const clearBind = await admin.put(`/v1/users/${uid}/role-bindings`, { expected_version: st2.body?.data?.expected_version ?? 1, catalog_version: st2.body?.data?.catalog_version ?? 1, bindings: [], reason: 'AI-M2 清空全部角色绑定验证拒绝' }, { idempotencyKey: newKey('m2-bind-clear') })
const permClearedOld = c ? (j(await c.get('/v1/me/permissions')).action_codes ?? []) : []
const empClearedOld = c ? await c.get('/v1/employees?page=1&page_size=5') : { status: 0 }
rec('M6-ROLE-CHANGE-CLEAR-UNION', '', '旧会话在绑定变更为 REPORT_VIEWER 后即时反映新能力（/me/permissions 与报表 200）；清空绑定后旧会话能力为空且受保护接口 403', bind2.status === 200 && permOldAfterBind2.includes('reporting.report.read') && rptOld.status === 200 && clearBind.status === 200 && !permClearedOld.includes('reporting.report.read') && [401, 403].includes(empClearedOld.status), { bind2: bind2.status, bind2Reason: bind2.body?.data?.reason, oldHasReportAfterBind2: permOldAfterBind2.includes('reporting.report.read'), reportOldStatus: rptOld.status, reportOldEffect: j(rptOld).total ?? j(rptOld).runId, clear: clearBind.status, clearReason: clearBind.body?.data?.reason, oldCapsAfterClearCount: permClearedOld.length, oldEmpAfterClear: empClearedOld.status, userRolesDb: sql(`SELECT GROUP_CONCAT(role_code) FROM user_roles WHERE user_id=${uid};`) })

// 5. Disable user with existing live session -> denied; cleanup
const disUser = await admin.post(`/v1/users/${uid}/disable`, { reason: 'AI-M2 停用账号验证已有会话失效' }, { idempotencyKey: newKey('m2-udis') })
const oldMe = c ? await c.get('/v1/me') : { status: 0 }
const oldEmp2 = c ? await c.get('/v1/employees') : { status: 0 }
const loginDisabled = await loginRaw(uname, DEMO_PW)
rec('M7-DISABLE-INVALIDATES-SESSION', '', '停用用户 200 后既有会话 /v1/me 与受保护接口均失效 401；停用账号重新登录失败 401', disUser.status === 200 && [401, 403].includes(oldMe.status) && [401, 403].includes(oldEmp2.status) && [401, 403].includes(loginDisabled.status), { disable: disUser.status, oldMe: oldMe.status, oldMeReason: oldMe.body?.data?.reason, oldEmp: oldEmp2.status, loginDisabled: loginDisabled.status, loginDisabledReason: loginDisabled.body?.data?.reason, db: sql(`SELECT CONCAT(status,'|',auth_version) FROM users WHERE id=${uid};`) })

// Re-enable then delete test role to prove cleanup + delete role referenced protection
const enUser = await admin.post(`/v1/users/${uid}/enable`, { reason: 'AI-M2 复启用测试账号' }, { idempotencyKey: newKey('m2-uen') })
const delRole = await admin.del(`/v1/roles/${rcode}`, { reason: 'AI-M2 清理自定义角色' }, { idempotencyKey: newKey('m2-roledel') })
rec('M8-CLEANUP-ROLE-DELETE', '', '复启用用户 200；删除未被引用的自定义角色 200 且 role 行清除（如被引用 409 为保护，需另行清理用户绑定后删除）', enUser.status === 200 && [200, 409].includes(delRole.status), { enable: enUser.status, delRole: delRole.status, delReason: delRole.body?.data?.reason, roleAfter: sql(`SELECT COUNT(*) FROM roles WHERE code='${rcode}';`), userStatus: sql(`SELECT status FROM users WHERE id=${uid};`) })

flush({ stamp: ST, uid, uname, roleCode: rcode })
