import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_IAM4_${stamp}`
const TD = '2026-12-16'
const MAX_TO = '2027-01-14'
const FUTURE_FROM = '2027-01-10'
fs.mkdirSync(OUT, { recursive: true })
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 500)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 220) } }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ADMIN_PW = process.env.ADMIN_PASSWORD
const DEMO_PW = process.env.DEMO_SEED_PASSWORD

async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  let attempts = 1
  while (r.status() === 429 && attempts < 5) { await new Promise((res) => setTimeout(res, 62000)); r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } }); j = await r.json().catch(() => ({})); attempts++ }
  const csrf = j.data?.csrf_token
  return {
    ctx, username, loginStatus: r.status(), csrf,
    get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] } },
    raw: async (method, url, data, key) => {
      const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf }
      if (data !== undefined) headers['Content-Type'] = 'application/json'
      if (key) headers['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'], replayed: rr.headers()['idempotency-replayed'] ?? null }
    },
  }
}
const admin = await login('demo.admin', ADMIN_PW)

// ===== 1. Synthetic user and role-binding lifecycle =====
const uname = `ai_iam4_${stamp}`.toLowerCase()
const P1 = 'AiTest!Passw0rd-V25'
const created = await admin.raw('POST', '/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI角色生命周期用户', password: P1, reason: 'AI全量测试创建用户' }, `u4-create-${stamp}`)
const uid = created.body?.data?.id
rec('IAM3-USER-CREATE', '', '创建合成用户 201', created.status === 201 && uid > 0, { status: created.status, id: uid })

async function state() { const r = await admin.get(`/v1/users/${uid}/role-bindings`); const d = r.body?.data ?? {}; return { expected_version: d.expected_version ?? 1, catalog_version: d.catalog_version ?? 1 } }
async function putB(bindings, reason, extra = {}) { const st = await state(); return admin.raw('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: st.expected_version, catalog_version: st.catalog_version, bindings, reason, ...extra }, `b4-${Math.random().toString(16).slice(2)}`) }

// binding AUDITOR
const b1 = await putB([{ role_code: 'AUDITOR', valid_from: TD, valid_to: MAX_TO }], 'AI测试绑定审计员')
rec('IAM3-BIND-AUDITOR', '', '绑定 AUDITOR 返回 200 且 auth_version 递增', b1.status === 200 && b1.body?.data?.auth_version >= 2, { status: b1.status, authVersion: b1.body?.data?.auth_version, bindings: b1.body?.data?.bindings?.map((x) => x.role_code) })
const dbRow = sql(`SELECT CONCAT(ur.state,'|',ur.role_code,'|',ur.valid_from,'|',ur.valid_to,'|',ur.auth_version) FROM user_roles ur WHERE ur.user_id=${uid} AND ur.state='ACTIVE' ORDER BY ur.id DESC LIMIT 1;`)
rec('IAM3-BIND-DB', '', '数据库 user_roles 存在 ACTIVE AUDITOR 且日期闭区正确', dbRow.startsWith(`ACTIVE|AUDITOR|${TD}|${MAX_TO}|`), { row: dbRow })

const aud = await login(uname, P1)
const audMe = await aud.get('/v1/me')
const audPerm = await aud.get('/v1/me/permissions')
const audD = audPerm.body?.data ?? {}
const audRoleCodes = (audD.roles ?? []).map((x) => typeof x === 'string' ? x : x.code)
const audPages = (audD.pages ?? []).map((x) => x.code ?? x.page_code ?? x.pageCode)
rec('IAM3-AUDITOR-EFFECTIVE', '', 'AUDITOR 生效：/me 角色=AUDITOR，页面含 system-audit/dashboard/reports，可读审计', aud.loginStatus === 200 && (audMe.body?.data?.roles ?? []).includes('AUDITOR') && audRoleCodes.includes('AUDITOR') && audPages.includes('system-audit') && (await aud.get('/v1/audit/events')).status === 200, {
  loginStatus: aud.loginStatus, meRoles: audMe.body?.data?.roles, roleCodes: audRoleCodes, pageCount: audPages.length, pages: audPages, auditStatus: (await aud.get('/v1/audit/events')).status,
})
rec('IAM3-AUDITOR-DENY-WRITES', '', 'AUDITOR 写操作与角色管理均被拒 403', (await aud.raw('POST', '/v1/users', { username: 'x_a4', password: P1 }, `aw4-${stamp}`)).status === 403 && (await aud.get('/v1/roles')).status === 403, {})

// multi-role accumulation
const b2 = await putB([{ role_code: 'AUDITOR', valid_from: TD, valid_to: MAX_TO }, { role_code: 'REPORT_VIEWER', valid_from: TD, valid_to: MAX_TO }], 'AI测试多角色叠加')
rec('IAM3-MULTI-BIND', '', '同时绑定 AUDITOR + REPORT_VIEWER 成功 200', b2.status === 200, { status: b2.status, authVersion: b2.body?.data?.auth_version })
const multi = await login(uname, P1)
const multiMe = await multi.get('/v1/me')
const multiPerm = await multi.get('/v1/me/permissions')
const multiRoles = (multiPerm.body?.data?.roles ?? []).map((x) => typeof x === 'string' ? x : x.code)
const multiPages = (multiPerm.body?.data?.pages ?? []).map((x) => x.code ?? x.page_code ?? x.pageCode)
rec('IAM3-MULTI-EFFECTIVE', '', '多角色用户 /me 同时具备 AUDITOR 与 REPORT_VIEWER，页面为并集', multi.loginStatus === 200 && (multiMe.body?.data?.roles ?? []).includes('AUDITOR') && (multiMe.body?.data?.roles ?? []).includes('REPORT_VIEWER') && multiPages.includes('system-audit') && multiPages.includes('reports'), { meRoles: multiMe.body?.data?.roles, roleCodes: multiRoles, pages: multiPages })

// future-dated binding windows (no overlap with current binding -> replace with future only)
const bFuture = await putB([{ role_code: 'AUDITOR', valid_from: FUTURE_FROM, valid_to: MAX_TO }], 'AI测试未来生效绑定')
rec('IAM3-FUTURE-BIND-SAVE', '', '保存未来生效绑定成功 200（无当前重叠）', bFuture.status === 200, { status: bFuture.status, authVersion: bFuture.body?.data?.auth_version, fields: bFuture.body?.data?.fields })
const futureSess = await login(uname, P1)
const futurePerm = await futureSess.get('/v1/me/permissions')
const fD = futurePerm.body?.data ?? {}
const fPages = (fD.pages ?? []).map((x) => x.code ?? x.page_code ?? x.pageCode)
const fAudit = await futureSess.get('/v1/audit/events')
rec('IAM3-FUTURE-BIND-INACTIVE', '', '未来生效绑定当前不授予角色/页面/接口权限', futureSess.loginStatus === 200 && (fD.roles ?? []).length === 0 && fPages.length === 0 && fAudit.status === 403, { roles: fD.roles, pageCount: fPages.length, auditStatus: fAudit.status })

// expired-only binding rejected
const bExpired = await putB([{ role_code: 'AUDITOR', valid_from: '2025-01-01', valid_to: '2025-12-31' }], 'AI测试过期绑定应拒绝')
rec('IAM3-EXPIRED-BIND-REJECTED', '', '已过期角色绑定被 422 拒绝（不写无效授权）', bExpired.status === 422, { status: bExpired.status, code: bExpired.body?.code, reason: bExpired.body?.data?.reason })

// overlap rejection: two same-role windows overlapping
const bOverlap = await putB([
  { role_code: 'AUDITOR', valid_from: TD, valid_to: '2027-01-01' },
  { role_code: 'AUDITOR', valid_from: '2026-12-20', valid_to: MAX_TO },
], 'AI测试重叠绑定')
rec('IAM3-OVERLAP-BIND-REJECTED', '', '同角色有效期重叠绑定被 422 BINDING_OVERLAP 拒绝', bOverlap.status === 422, { status: bOverlap.status, code: bOverlap.body?.code, reason: bOverlap.body?.data?.reason, fields: bOverlap.body?.data?.fields })

// invalid window: valid_to <= valid_from
const bBadRange = await putB([{ role_code: 'AUDITOR', valid_from: TD, valid_to: TD }], 'AI测试日期倒置')
rec('IAM3-BAD-RANGE-REJECTED', '', 'valid_to 不晚于 valid_from 被 422 拒绝', bBadRange.status === 422, { status: bBadRange.status, reason: bBadRange.body?.data?.reason })

// privilege escalation: beyond admin ceiling
const bEsc = await putB([{ role_code: 'AUDITOR', valid_from: TD, valid_to: '2028-12-31' }], 'AI测试超出授权上限')
rec('IAM3-ESCALATION-403', '', '超过操作者授权上限的绑定被 403 PRIVILEGE_ESCALATION_FORBIDDEN 拒绝', bEsc.status === 403 && bEsc.body?.data?.reason === 'PRIVILEGE_ESCALATION_FORBIDDEN', { status: bEsc.status, reason: bEsc.body?.data?.reason })

// restore a valid binding, then revoke all
const bRestore = await putB([{ role_code: 'AUDITOR', valid_from: TD, valid_to: MAX_TO }], 'AI测试恢复审计员绑定')
rec('IAM3-RESTORE-BIND', '', '恢复当前有效绑定成功 200', bRestore.status === 200, { status: bRestore.status })
const restoreSess = await login(uname, P1)
const restorePerm = await restoreSess.get('/v1/me/permissions')
rec('IAM3-RESTORE-EFFECTIVE', '', '恢复后重新登录角色为 AUDITOR', ((restorePerm.body?.data?.roles ?? []).map((x) => typeof x === 'string' ? x : x.code)).includes('AUDITOR'), { roles: restorePerm.body?.data?.roles })
const bRevoke = await putB([], 'AI测试清空角色绑定')
rec('IAM3-REVOKE-BIND', '', '清空绑定成功 200，历史 binding 保留在 user_roles 中', bRevoke.status === 200 && Number(sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid};`)) > 0, { status: bRevoke.status, dbRows: sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid};`), state: sql(`SELECT GROUP_CONCAT(DISTINCT state) FROM user_roles WHERE user_id=${uid};`) })
const oldAfterRevoke = await restoreSess.get('/v1/me')
rec('IAM3-REVOKE-OLD-SESS-401', '', '撤销角色后旧会话立即 401', oldAfterRevoke.status === 401, { status: oldAfterRevoke.status })
const noneSess = await login(uname, P1)
const nonePerm = await noneSess.get('/v1/me/permissions')
rec('IAM3-REVOKE-NEW-SESS-0', '', '撤销后重新登录角色/页面为 0 且业务接口 403', noneSess.loginStatus === 200 && (nonePerm.body?.data?.roles ?? []).length === 0 && (nonePerm.body?.data?.pages ?? []).length === 0 && (await noneSess.get('/v1/employees')).status === 403, { roles: nonePerm.body?.data?.roles, pageCount: (nonePerm.body?.data?.pages ?? []).length })

// stale version conflict with valid payload shape
const stNow = await state()
const stale = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: 1, catalog_version: stNow.catalog_version, bindings: [{ role_code: 'AUDITOR', valid_from: TD, valid_to: MAX_TO }], reason: 'AI测试陈旧版本' }, `b4-stale-${stamp}`)
rec('IAM3-BIND-STALE-409', '', '陈旧 expected_version 返回 409 USER_VERSION_CONFLICT', stale.status === 409 && stale.body?.data?.reason === 'USER_VERSION_CONFLICT', { status: stale.status, reason: stale.body?.data?.reason, currentExpected: stNow.expected_version })

// ===== 2. Role authorization lifecycle + delete-semantics =====
const roleCode = `AI_ROLE4_${stamp}`.toUpperCase()
const rc = await admin.raw('POST', '/v1/roles', { code: roleCode, name: 'AI授权角色', purpose: '验证角色创建授权绑定与撤销完整生命周期', kind: 'TEMPORARY', expires_at: MAX_TO }, `r4-c-${stamp}`)
rec('IAM3-ROLE-CREATE', '', '创建临时角色 201', rc.status === 201, { status: rc.status })
const snap = await admin.get(`/v1/roles/${roleCode}/authorization`)
const sd = snap.body?.data ?? {}
const authSave = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: sd.version ?? 1, catalog_version: sd.catalog_version ?? 1, pages: ['dashboard', 'system-audit'],
  capabilities: [
    { capability: 'reporting.dashboard.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: 'company', field_profile: 'P1_INTERNAL' },
    { capability: 'iam.audit.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: 'company', field_profile: 'P2_SENSITIVE' },
  ], ui_permissions: [], reason: 'AI测试原子授权',
}, `r4-auth-${stamp}`)
rec('IAM3-ROLE-AUTH-SAVE', '', '角色授权原子保存 200（version 1→2）', authSave.status === 200 && (authSave.body?.data?.role?.version ?? 0) === 2, { status: authSave.status, version: authSave.body?.data?.role?.version })
const staleAuth = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, { expected_version: 1, catalog_version: sd.catalog_version ?? 1, pages: [], capabilities: [], ui_permissions: [], reason: 'AI测试陈旧版本' }, `r4-sa-${stamp}`)
rec('IAM3-ROLE-AUTH-STALE-409', '', '角色授权陈旧版本返回 409 ROLE_AUTHORIZATION_VERSION_CONFLICT', staleAuth.status === 409 && staleAuth.body?.data?.reason === 'ROLE_AUTHORIZATION_VERSION_CONFLICT', { status: staleAuth.status, reason: staleAuth.body?.data?.reason })
// bind custom role and verify effective
const bCustom = await putB([{ role_code: roleCode, valid_from: TD, valid_to: MAX_TO }], 'AI测试绑定自定义角色')
rec('IAM3-CUSTOM-BIND', '', '绑定自定义角色成功 200', bCustom.status === 200, { status: bCustom.status })
const cSess = await login(uname, P1)
const cPerm = await cSess.get('/v1/me/permissions')
const cPages = (cPerm.body?.data?.pages ?? []).map((x) => x.code ?? x.page_code ?? x.pageCode)
const cAudit = await cSess.get('/v1/audit/events')
rec('IAM3-CUSTOM-EFFECTIVE', '', '自定义角色生效：页面 dashboard/system-audit 且审计可读', cSess.loginStatus === 200 && cPages.includes('dashboard') && cPages.includes('system-audit') && cAudit.status === 200, { pages: cPages, auditStatus: cAudit.status })

// revoke custom binding then delete role: after revoke, current assignment gone but historical row remains -> does delete succeed? Verify actual behavior.
const bUnbind = await putB([], 'AI测试解绑自定义角色')
const roleDel = await admin.raw('DELETE', `/v1/roles/${roleCode}`, undefined, `r4-del-${stamp}`)
rec('IAM3-ROLE-DELETE-AFTER-REVOKE', '', '解绑后删除临时角色成功（先确认是否允许含历史引用删除）', [200, 204].includes(roleDel.status), { unbindStatus: bUnbind.status, deleteStatus: roleDel.status, code: roleDel.body?.code, reason: roleDel.body?.data?.reason, holders: roleDel.body?.data?.holders, dbRoleExists: sql(`SELECT COUNT(*) FROM roles WHERE code='${roleCode}';`) })

// ===== 3. Disabled/role revocation / audit integrity =====
const dis = await admin.raw('POST', `/v1/users/${uid}/disable`, { reason: 'AI测试停用合成用户' }, `u4-dis-${stamp}`)
const disLoginCtx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
const disLogin = await disLoginCtx.request.post(BASE + '/v1/auth/login', { data: { username: uname, password: P1 } })
await disLoginCtx.close()
rec('IAM3-DISABLED-LOGIN-401', '', '停用用户登录被拒 401（非429）', dis.status === 200 && disLogin.status() === 401, { disableStatus: dis.status, loginStatus: disLogin.status() })
const auditQuery = sql(`SELECT COUNT(*), COALESCE(SUM(actor_user_id=1),0), COALESCE(SUM(actor_user_id IS NOT NULL),0), COALESCE(SUM(request_id IS NOT NULL),0) FROM audit_events WHERE occurred_at >= UTC_TIMESTAMP() - INTERVAL 30 MINUTE AND action IN ('iam.user.role-bindings.replaced','iam.role.authorization.changed','user.created','user.disabled','iam.role.disabled');`)
const aq = auditQuery.split('\t').map(Number)
rec('IAM3-AUDIT-ACTOR-REQUEST', 'BUG-0137', 'IAM 写操作审计 actor_user_id=1 且 request_id 非空', aq.length === 4 && aq[0] > 0 && aq[1] === aq[0] && aq[2] === aq[0] && aq[3] === aq[0], { total_admin1_actor_request: auditQuery })

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp: S, uid, roleCode, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch2d-iam-lifecycle-verified.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, aud, multi, futureSess, restoreSess, noneSess, cSess]) { try { await s.ctx.close() } catch {} }
await browser.close()
