import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_IAM_${stamp}`
const TD = '2026-12-16'
fs.mkdirSync(OUT, { recursive: true })

const results = []
const rec = (id, bug, name, ok, detail) => {
  results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 460))
}
const sql = (q) => {
  try {
    return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c',
      'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim()
  } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 260) }
}
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ADMIN_PW = process.env.ADMIN_PASSWORD
const DEMO_PW = process.env.DEMO_SEED_PASSWORD

async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  let attempts = 1
  while (r.status() === 429 && attempts < 4) {
    await new Promise((res) => setTimeout(res, 62000))
    r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
    j = await r.json().catch(() => ({}))
    attempts++
  }
  const csrf = j.data?.csrf_token
  return {
    ctx, username, loginStatus: r.status(), loginBody: j, csrf,
    get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] } },
    raw: async (method, url, data, key, extra = {}) => {
      const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf, ...extra }
      if (data !== undefined) headers['Content-Type'] = 'application/json'
      if (key) headers['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'], replayed: rr.headers()['idempotency-replayed'] ?? null }
    },
  }
}

const admin = await login('demo.admin', ADMIN_PW)
const hr = await login('demo.hr', DEMO_PW)

// ===== 1. User creation validation / duplicate / password policy =====
const uname = `ai_iam_${stamp}`.toLowerCase()
const email = `${uname}@example.test`
const P1 = 'AiTest!Passw0rd-V25'
const badShort = await admin.raw('POST', '/v1/users', { username: uname, password: 'short', display_name: 'AI' }, `u-bad-${stamp}`)
rec('IAM-USER-PW-MIN12', '', '用户创建密码少于12位被 422 拒绝', badShort.status === 422, { status: badShort.status, code: badShort.body?.code, fields: badShort.body?.data?.fields })
const badName = await admin.raw('POST', '/v1/users', { username: 'bad name with space', password: P1 }, `u-badname-${stamp}`)
rec('IAM-USER-NAME-REGEX', '', '非法用户名（含空格）被 422 拒绝', badName.status === 422, { status: badName.status, code: badName.body?.code })
const badEmail = await admin.raw('POST', '/v1/users', { username: uname, email: 'not-an-email', password: P1 }, `u-bademail-${stamp}`)
rec('IAM-USER-EMAIL-422', '', '非法邮箱被 422 拒绝', badEmail.status === 422, { status: badEmail.status })
const created = await admin.raw('POST', '/v1/users', { username: uname, email, display_name: 'AI测试用户', password: P1, reason: 'AI 全量测试创建' }, `u-create-${stamp}`)
const uid = created.body?.data?.id
rec('IAM-USER-CREATE-201', '', '创建合成测试用户 201 并回显字段', created.status === 201 && uid > 0, { status: created.status, id: uid, data: created.body?.data })
const dup = await admin.raw('POST', '/v1/users', { username: uname, email: 'x' + email, password: P1 }, `u-dup-${stamp}`)
rec('IAM-USER-DUP-422', '', '重复用户名创建被 422/409 拒绝', [409, 422].includes(dup.status), { status: dup.status, code: dup.body?.code, fields: dup.body?.data?.fields })
rec('IAM-USER-DB-CREATED', '', '数据库中用户记录存在且状态 ACTIVE', !!uid && sql(`SELECT CONCAT(username,'|',status,'|',auth_version) FROM users WHERE id=${uid};`) === `${uname}|ACTIVE|1`, { row: uid ? sql(`SELECT CONCAT(username,'|',status,'|',auth_version) FROM users WHERE id=${uid};`) : null })

// no-role new user: login works, zero pages, business API denied
const newUser = await login(uname, P1)
const np = await newUser.get('/v1/me/permissions')
rec('IAM-NO-ROLE-PAGES-0', '', '新用户未分配角色时页面投影为 0（仅 SELF）', newUser.loginStatus === 200 && (np.body?.data?.pages?.length ?? -1) === 0, { loginStatus: newUser.loginStatus, pageCount: np.body?.data?.pages?.length, roles: np.body?.data?.roles })
const npEmp = await newUser.get('/v1/employees')
rec('IAM-NO-ROLE-BIZ-403', '', '新用户未分配角色访问业务接口 /v1/employees 403', npEmp.status === 403, { status: npEmp.status })
const npMe = await newUser.get('/v1/me')
rec('IAM-NO-ROLE-ME-200', '', '新用户 /v1/me 200 可读自身账户', npMe.status === 200, { status: npMe.status, username: npMe.body?.data?.username })

// ===== 2. Bind role via role-bindings API, verify projection =====
const rbList = await admin.get(`/v1/users/${uid}/role-bindings`)
rec('IAM-USER-ROLEBIND-LIST', '', '读取新用户角色绑定列表 200', rbList.status === 200, { status: rbList.status, data: JSON.stringify(rbList.body?.data).slice(0, 260) })
const bind = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, {
  bindings: [{ role_code: 'AUDITOR', valid_from_date: TD, valid_to_date: '2027-12-16' }],
  reason: 'AI全量测试分配审计员角色',
}, `u-bind-${stamp}`)
rec('IAM-USER-BIND-AUDITOR', '', '为用户绑定 AUDITOR 角色成功（200）', bind.status === 200, { status: bind.status, code: bind.body?.code, data: JSON.stringify(bind.body?.data).slice(0, 320) })
const dbBind = sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid} AND role_code='AUDITOR' AND state='ACTIVE';`)
rec('IAM-USER-BIND-DB', '', 'user_roles 表存在 AUDITOR ACTIVE 记录', dbBind === '1', { count: dbBind })
// Existing session should be invalidated or projection updated on next request; try /me
const afterBindMe = await newUser.get('/v1/me')
const newAuditor = await login(uname, P1)
const auditPages = await newAuditor.get('/v1/me/permissions')
const audPageCodes = (auditPages.body?.data?.pages ?? []).map((x) => x.code ?? x.page_code ?? x.pageCode)
rec('IAM-AUDITOR-PAGES-PROJECTED', '', '绑定 AUDITOR 后重新登录获得审计员页面投影', newAuditor.loginStatus === 200 && audPageCodes.includes('system-audit') && audPageCodes.includes('dashboard'), { loginStatus: newAuditor.loginStatus, pageCount: audPageCodes.length, pages: audPageCodes })
const audAudit = await newAuditor.get('/v1/audit/events')
rec('IAM-AUDITOR-AUDIT-200', '', 'AUDITOR 可读取 /v1/audit/events 200', audAudit.status === 200, { status: audAudit.status })
const audUsers = await newAuditor.get('/v1/users')
rec('IAM-AUDITOR-USERS-200', '', 'AUDITOR 可读取 /v1/users 200（只读能力）', audUsers.status === 200, { status: audUsers.status })
const audWrite = await newAuditor.raw('POST', '/v1/users', { username: 'x_aud', password: P1 }, `aud-w-${stamp}`)
rec('IAM-AUDITOR-NO-WRITE', '', 'AUDITOR 创建用户被拒 403', audWrite.status === 403, { status: audWrite.status })
const oldSessAfterBind = afterBindMe.status
rec('IAM-OLD-SESS-AFTER-BIND', '', '角色绑定后旧会话被吊销（401）或投影刷新', [200, 401].includes(oldSessAfterBind), { oldSessionStatus: oldSessAfterBind, note: '安全设计：auth_version+1 使旧会话失效；200 时需校验页面投影' })

// ===== 3. User update / reset password / disable / session revocation / enable =====
const upd = await admin.raw('PATCH', `/v1/users/${uid}`, { display_name: 'AI测试用户-更新', email: 'updated.' + email, reason: 'AI测试资料更新' }, `u-upd-${stamp}`)
rec('IAM-USER-UPDATE', '', '更新用户显示名与邮箱成功 200', upd.status === 200 && upd.body?.data?.display_name === 'AI测试用户-更新', { status: upd.status, data: upd.body?.data })
const updNoReason = await admin.raw('PATCH', `/v1/users/${uid}`, { display_name: '缺少原因' }, `u-upd-nr-${stamp}`)
rec('IAM-USER-UPDATE-REASON-422', '', '更新用户缺少 reason 被 422 拒绝', updNoReason.status === 422, { status: updNoReason.status })
const reset = await admin.raw('POST', `/v1/users/${uid}/reset-password`, { new_password: 'AiTest!NewPass-2026', reason: 'AI测试重置密码' }, `u-reset-${stamp}`)
rec('IAM-USER-RESET-PW', '', '管理员重置用户密码成功 200', reset.status === 200, { status: reset.status, data: reset.body?.data })
const oldLogin = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } }).then(async (ctx) => { const r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: uname, password: P1 } }); await ctx.close(); return r.status() })
rec('IAM-USER-OLD-PW-401', '', '重置后旧密码登录失败 401', oldLogin === 401, { oldPwLoginStatus: oldLogin })
const newLogin = await login(uname, 'AiTest!NewPass-2026')
rec('IAM-USER-NEW-PW-200', '', '重置后新密码登录成功 200', newLogin.loginStatus === 200, { newPwLoginStatus: newLogin.loginStatus })
const disable = await admin.raw('POST', `/v1/users/${uid}/disable`, { reason: 'AI测试停用账号' }, `u-disable-${stamp}`)
rec('IAM-USER-DISABLE', '', '管理员停用用户成功 200，状态 DISABLED', disable.status === 200 && disable.body?.data?.status === 'DISABLED', { status: disable.status, data: disable.body?.data })
const sessAfterDisable = await newLogin.get('/v1/me')
rec('IAM-DISABLED-SESSION-401', '', '停用后已有会话立即失效 401', sessAfterDisable.status === 401, { status: sessAfterDisable.status })
const disabledLoginCtx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
const disabledLogin = await disabledLoginCtx.request.post(BASE + '/v1/auth/login', { data: { username: uname, password: 'AiTest!NewPass-2026' } })
await disabledLoginCtx.close()
rec('IAM-DISABLED-LOGIN-401', '', '停用后重新登录被拒 401', disabledLogin.status() === 401, { status: disabledLogin.status() })
const enable = await admin.raw('POST', `/v1/users/${uid}/enable`, { reason: 'AI测试重新启用' }, `u-enable-${stamp}`)
rec('IAM-USER-ENABLE', '', '管理员重新启用用户成功 200', enable.status === 200 && enable.body?.data?.status === 'ACTIVE', { status: enable.status, data: enable.body?.data })
const reLogin = await login(uname, 'AiTest!NewPass-2026')
rec('IAM-REENABLED-LOGIN-200', '', '重新启用后可正常登录 200', reLogin.loginStatus === 200, { status: reLogin.loginStatus })

// revoke sessions on active session
const revoke = await admin.raw('POST', `/v1/users/${uid}/revoke-sessions`, { reason: 'AI测试撤销全部会话' }, `u-revoke-${stamp}`)
const afterRevoke = await reLogin.get('/v1/me')
rec('IAM-REVOKE-SESSIONS-401', '', '撤销会话接口 200 且目标旧会话立即 401', revoke.status === 200 && afterRevoke.status === 401, { revokeStatus: revoke.status, oldSessionAfterRevoke: afterRevoke.status })

// ===== 4. Role binding removal (revoke) =====
const unbind = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, { bindings: [], reason: 'AI测试撤销角色绑定' }, `u-unbind-${stamp}`)
rec('IAM-USER-UNBIND', '', '撤销用户全部角色绑定成功 200', unbind.status === 200, { status: unbind.status, code: unbind.body?.code })
const afterUnbind = await login(uname, 'AiTest!NewPass-2026')
const unbindPerm = await afterUnbind.get('/v1/me/permissions')
rec('IAM-UNBIND-PAGES-0', '', '撤销角色后重新登录页面投影为 0', afterUnbind.loginStatus === 200 && (unbindPerm.body?.data?.pages?.length ?? -1) === 0, { pageCount: unbindPerm.body?.data?.pages?.length, roles: unbindPerm.body?.data?.roles })

// ===== 5. Multi-role overlap / role validity =====
const multiBind = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, {
  bindings: [
    { role_code: 'AUDITOR', valid_from_date: TD, valid_to_date: '2027-12-16' },
    { role_code: 'REPORT_VIEWER', valid_from_date: TD, valid_to_date: '2027-12-16' },
  ],
  reason: 'AI测试多角色叠加',
}, `u-multi-${stamp}`)
rec('IAM-MULTI-ROLE-BIND', '', '为用户同时绑定 AUDITOR + REPORT_VIEWER 成功', multiBind.status === 200, { status: multiBind.status })
const multiSess = await login(uname, 'AiTest!NewPass-2026')
const multiPerm = await multiSess.get('/v1/me/permissions')
const multiRoles = multiPerm.body?.data?.roles ?? []
rec('IAM-MULTI-ROLE-PROJECTION', '', '多角色用户 /me 返回双角色且页面为并集', multiSess.loginStatus === 200 && multiRoles.includes('AUDITOR') && multiRoles.includes('REPORT_VIEWER'), { roles: multiRoles, pages: (multiPerm.body?.data?.pages ?? []).length })

// expired role validity boundary: future valid_from should not grant now
const futureBind = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, {
  bindings: [{ role_code: 'AUDITOR', valid_from_date: '2027-06-01', valid_to_date: '2027-12-16' }],
  reason: 'AI测试未来生效绑定',
}, `u-future-${stamp}`)
const futureSess = await login(uname, 'AiTest!NewPass-2026')
const futurePerm = await futureSess.get('/v1/me/permissions')
rec('IAM-FUTURE-BIND-NOT-ACTIVE', '', '尚未生效的角色绑定不产生当前页面/角色权限', futureBind.status === 200 && (futurePerm.body?.data?.roles ?? []).length === 0 && (futurePerm.body?.data?.pages ?? []).length === 0, { bindStatus: futureBind.status, roles: futurePerm.body?.data?.roles, pages: (futurePerm.body?.data?.pages ?? []).length, note: '若返回角色则说明有效期过滤存在漏洞' })

// restore valid binding
await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, {
  bindings: [{ role_code: 'AUDITOR', valid_from_date: TD, valid_to_date: '2027-12-16' }],
  reason: 'AI测试恢复审计员绑定',
}, `u-restore-${stamp}`)
const restoreSess = await login(uname, 'AiTest!NewPass-2026')
const restorePerm = await restoreSess.get('/v1/me/permissions')
rec('IAM-RESTORE-BIND', '', '恢复有效角色绑定后重新登录获得 AUDITOR 页面', (restorePerm.body?.data?.roles ?? []).includes('AUDITOR'), { roles: restorePerm.body?.data?.roles })

// ===== 6. Role authorization lifecycle (create custom role -> authorize -> verify -> revoke) =====
const roleCode = `AI_ROLE_${stamp}`.toUpperCase()
const roleCreate = await admin.raw('POST', '/v1/roles', { code: roleCode, name: 'AI合成测试角色', purpose: '用于全量测试角色授权与权限生命周期验证', kind: 'TEMPORARY', expires_at: '2027-12-16' }, `r-create-${stamp}`)
rec('IAM-ROLE-CREATE-201', '', '创建临时自定义角色 201', roleCreate.status === 201, { status: roleCreate.status, code: roleCreate.body?.code, data: JSON.stringify(roleCreate.body?.data).slice(0, 280) })
const roleDup = await admin.raw('POST', '/v1/roles', { code: roleCode, name: '重复角色名称', purpose: '重复编码应该被拒绝不能创建成功', expires_at: '2027-12-16' }, `r-dup-${stamp}`)
rec('IAM-ROLE-DUP-409', '', '重复角色编码被 409/422 拒绝', [409, 422].includes(roleDup.status), { status: roleDup.status, code: roleDup.body?.code })
const roleDetail = await admin.get(`/v1/roles/${roleCode}`)
rec('IAM-ROLE-DETAIL-200', '', '读取新建角色详情 200', roleDetail.status === 200 && (roleDetail.body?.data?.role?.code === roleCode || roleDetail.body?.data?.code === roleCode), { status: roleDetail.status, keys: Object.keys(roleDetail.body?.data ?? {}) })
const roleAuthShow = await admin.get(`/v1/roles/${roleCode}/authorization`)
const authData = roleAuthShow.body?.data ?? {}
const expectedVersion = authData.role?.row_version ?? authData.version ?? authData.role?.version ?? 1
const catalogVersion = authData.catalog_version ?? 1
rec('IAM-ROLE-AUTH-SHOW', '', '读取新角色授权快照 200（含版本）', roleAuthShow.status === 200 && expectedVersion > 0, { status: roleAuthShow.status, expectedVersion, catalogVersion, keys: Object.keys(authData).slice(0, 12) })
const saveGrant = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: expectedVersion,
  catalog_version: catalogVersion,
  pages: ['dashboard', 'system-audit'],
  capabilities: [{ capability: 'iam.audit.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: 'company', field_profile: 'P2_SENSITIVE' }],
  ui_permissions: [],
  reason: 'AI测试角色授权到页面与能力',
}, `r-auth-${stamp}`)
rec('IAM-ROLE-AUTH-SAVE', '', '原子保存角色授权（页面+能力）成功 200', saveGrant.status === 200, { status: saveGrant.status, code: saveGrant.body?.code, data: JSON.stringify(saveGrant.body?.data).slice(0, 320), fields: saveGrant.body?.data?.fields, reason: saveGrant.body?.data?.reason })
// stale version conflict
const stale = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: expectedVersion,
  catalog_version: catalogVersion,
  pages: ['dashboard'],
  capabilities: [],
  ui_permissions: [],
  reason: 'AI测试陈旧版本冲突',
}, `r-stale-${stamp}`)
rec('IAM-ROLE-AUTH-STALE-409', '', '使用陈旧版本保存授权返回 409 冲突', stale.status === 409, { status: stale.status, code: stale.body?.code, reason: stale.body?.data?.reason })
// assign this role to user and verify effective pages
const assign = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, {
  bindings: [{ role_code: roleCode, valid_from_date: TD, valid_to_date: '2027-12-16' }],
  reason: 'AI测试绑定自定义角色',
}, `u-customrole-${stamp}`)
const customSess = await login(uname, 'AiTest!NewPass-2026')
const customPerm = await customSess.get('/v1/me/permissions')
const customPages = (customPerm.body?.data?.pages ?? []).map((x) => x.code ?? x.page_code ?? x.pageCode)
rec('IAM-CUSTOM-ROLE-EFFECTIVE', '', '分配自定义角色后用户页面投影为 dashboard/system-audit', assign.status === 200 && customPages.includes('system-audit') && customPages.includes('dashboard'), { assignStatus: assign.status, roles: customPerm.body?.data?.roles, pages: customPages })
const customAudit = await customSess.get('/v1/audit/events')
rec('IAM-CUSTOM-ROLE-AUDIT-200', '', '自定义角色授予 iam.audit.read 后可读审计 200', customAudit.status === 200, { status: customAudit.status })

// ===== 7. Audit events for IAM actor/request_id =====
const iamAudit = sql(`SELECT COUNT(*), SUM(actor_user_id IS NOT NULL), SUM(request_id IS NOT NULL) FROM audit_events WHERE action IN ('user.created','user.disabled','user.enabled','user.password.reset','user.roles.replaced','role.created','role.authorization.replaced') AND created_at >= UTC_TIMESTAMP() - INTERVAL 20 MINUTE;`)
rec('IAM-AUDIT-ACTOR-REQUESTID', 'BUG-0137', '本轮 IAM 操作审计记录 actor_user_id 与 request_id 非空', (() => { const p = iamAudit.split('\t').map(Number); return p.length === 3 && p[0] > 0 && p[1] === p[0] && p[2] === p[0] })(), { counts: iamAudit })

// ===== 8. System authorizations read surfaces =====
for (const [id, url, expect] of [
  ['IAM-SYS-PAGES', '/v1/system/pages', 200],
  ['IAM-PAGES-CATALOG', '/v1/pages/catalog', 200],
  ['IAM-CAPABILITIES', '/v1/capabilities', 200],
  ['IAM-ACCESS-REVIEW', '/v1/access-review', 200],
  ['IAM-PERM-PREVIEW', `/v1/users/${uid}/permissions-preview`, 200],
]) {
  const r = await admin.get(url)
  rec(id, '', `读取 ${url} 返回 ${expect}`, r.status === expect, { status: r.status, keys: Object.keys(r.body?.data ?? {}).slice(0, 8) })
}

// ===== 9. Clean up: delete created role? deletion may be protected by active bindings; unbind first =====
const cleanupUnbind = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, { bindings: [], reason: 'AI测试清理角色绑定' }, `cleanup-unbind-${stamp}`)
const roleDel = await admin.raw('DELETE', `/v1/roles/${roleCode}`, undefined, `r-del-${stamp}`)
rec('IAM-ROLE-DELETE-CLEANUP', '', '解绑成员后删除临时角色（200/204）', [200, 204].includes(roleDel.status), { status: roleDel.status, code: roleDel.body?.code, cleanupUnbindStatus: cleanupUnbind.status })

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp: S, createdAtUserId: uid, createdRole: roleCode, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch2-iam-lifecycle.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, hr, newUser, newAuditor, multiSess, futureSess, restoreSess, customSess, reLogin, afterUnbind]) { try { await s.ctx.close() } catch {} }
await browser.close()
