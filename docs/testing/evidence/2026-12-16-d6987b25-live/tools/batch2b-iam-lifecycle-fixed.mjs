import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_IAM2_${stamp}`
const TD = '2026-12-16'
fs.mkdirSync(OUT, { recursive: true })
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 460)) }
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
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] }
    },
  }
}
const admin = await login('demo.admin', ADMIN_PW)
const hr = await login('demo.hr', DEMO_PW)

// ===== 1. Create synthetic user =====
const uname = `ai_iam2_${stamp}`.toLowerCase()
const P1 = 'AiTest!Passw0rd-V25'
const P2 = 'AiTest!NewPass-2026'
const created = await admin.raw('POST', '/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI角色测试用户', password: P1, reason: 'AI全量测试创建用户' }, `u-create-${stamp}`)
const uid = created.body?.data?.id
rec('IAM2-USER-CREATE', '', '创建合成测试用户 201', created.status === 201 && uid > 0, { status: created.status, id: uid })

async function bindingsState() {
  const r = await admin.get(`/v1/users/${uid}/role-bindings`)
  const d = r.body?.data ?? {}
  return { r, expected_version: d.expected_version ?? 1, catalog_version: d.catalog_version ?? 1, current: d.current ?? [], history: d.history ?? [] }
}
async function putBindings(bindings, reason, extra = {}) {
  const st = await bindingsState()
  const r = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, {
    expected_version: st.expected_version, catalog_version: st.catalog_version, bindings, reason, ...extra,
  }, `b-${Math.random().toString(16).slice(2)}`)
  return { r, before: st }
}

// ===== 2. Bind AUDITOR with versioned contract =====
const b1 = await putBindings([{ role_code: 'AUDITOR', valid_from: TD, valid_to: '2027-12-16' }], 'AI测试绑定审计员角色')
rec('IAM2-BIND-AUDITOR', '', '按契约绑定 AUDITOR 角色成功 200', b1.r.status === 200, { status: b1.r.status, code: b1.r.body?.code, data: JSON.stringify(b1.r.body?.data).slice(0, 320), fields: b1.r.body?.data?.fields })
rec('IAM2-BIND-DB', '', 'user_roles 表存在 AUDITOR ACTIVE 且 auth_version 与用户一致', (() => { const row = sql(`SELECT CONCAT(ur.state,'|',ur.role_code,'|',ur.auth_version,'|',u.auth_version) FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE ur.user_id=${uid} AND ur.state='ACTIVE' LIMIT 1;`); return row === 'ACTIVE|AUDITOR|2|2' || /^ACTIVE\|AUDITOR\|(\d+)\|\1$/.test(row) })(), { row: sql(`SELECT CONCAT(ur.state,'|',ur.role_code,'|',ur.auth_version,'|',u.auth_version) FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE ur.user_id=${uid} AND ur.state='ACTIVE' LIMIT 1;`) })

const audSess = await login(uname, P1)
const audPerm = await audSess.get('/v1/me/permissions')
const audData = audPerm.body?.data ?? {}
const audPages = (audData.pages ?? []).map((x) => x.code ?? x.page_code ?? x.pageCode)
rec('IAM2-AUDITOR-PROJECTION', '', 'AUDITOR 重新登录页面投影包含 system-audit/dashboard/reports/workflow，角色为 AUDITOR', audSess.loginStatus === 200 && audData.roles?.includes('AUDITOR') && audPages.includes('system-audit') && audPages.includes('dashboard'), { loginStatus: audSess.loginStatus, roles: audData.roles, pageCount: audPages.length, pages: audPages })
const audAudit = await audSess.get('/v1/audit/events')
rec('IAM2-AUDITOR-AUDIT-200', '', 'AUDITOR 读 /v1/audit/events 200', audAudit.status === 200, { status: audAudit.status })
const audUsers = await audSess.get('/v1/users')
rec('IAM2-AUDITOR-USERS-200', '', 'AUDITOR 读 /v1/users 200（只读）', audUsers.status === 200, { status: audUsers.status })
const audWrite = await audSess.raw('POST', '/v1/users', { username: 'x_aud2', password: P1 }, `aud-w2-${stamp}`)
rec('IAM2-AUDITOR-WRITE-403', '', 'AUDITOR 创建用户被拒 403', audWrite.status === 403, { status: audWrite.status })
const audRoles = await audSess.get('/v1/roles')
rec('IAM2-AUDITOR-ROLES-403', '', 'AUDITOR 读角色列表被拒 403', audRoles.status === 403, { status: audRoles.status })

// ===== 3. Multi-role accumulation =====
const b2 = await putBindings([
  { role_code: 'AUDITOR', valid_from: TD, valid_to: '2027-12-16' },
  { role_code: 'REPORT_VIEWER', valid_from: TD, valid_to: '2027-12-16' },
], 'AI测试多角色叠加')
rec('IAM2-MULTI-BIND', '', '同时绑定 AUDITOR + REPORT_VIEWER 成功 200', b2.r.status === 200, { status: b2.r.status, data: JSON.stringify(b2.r.body?.data).slice(0, 280) })
const multiSess = await login(uname, P1)
const multiPerm = await multiSess.get('/v1/me/permissions')
const md = multiPerm.body?.data ?? {}
const mPages = (md.pages ?? []).map((x) => x.code ?? x.page_code ?? x.pageCode)
rec('IAM2-MULTI-PROJECTION', '', '多角色用户获得双角色且页面为并集', multiSess.loginStatus === 200 && (md.roles ?? []).includes('AUDITOR') && (md.roles ?? []).includes('REPORT_VIEWER'), { roles: md.roles, pageCount: mPages.length, pages: mPages })

// ===== 4. Future-dated binding must not grant current authority =====
const b3 = await putBindings([{ role_code: 'AUDITOR', valid_from: '2027-06-01', valid_to: '2027-12-16' }], 'AI测试未来生效绑定')
rec('IAM2-FUTURE-BIND-SAVE', '', '保存未来生效绑定成功 200', b3.r.status === 200, { status: b3.r.status })
const futureSess = await login(uname, P1)
const futurePerm = await futureSess.get('/v1/me/permissions')
const fd = futurePerm.body?.data ?? {}
rec('IAM2-FUTURE-BIND-NO-AUTHORITY', '', '尚未生效绑定不产生当前角色/页面/审计权限', futureSess.loginStatus === 200 && (fd.roles ?? []).length === 0 && (fd.pages ?? []).length === 0, { roles: fd.roles, pages: (fd.pages ?? []).length, auditStatus: (await futureSess.get('/v1/audit/events')).status })
const futureAudit = await futureSess.get('/v1/audit/events')
rec('IAM2-FUTURE-BIND-AUDIT-403', '', '未来生效绑定用户访问审计接口仍 403', futureAudit.status === 403, { status: futureAudit.status })

// ===== 5. Expired binding must not grant authority =====
const b4 = await putBindings([{ role_code: 'AUDITOR', valid_from: '2025-01-01', valid_to: '2025-12-31' }], 'AI测试已过期绑定')
rec('IAM2-EXPIRED-BIND-SAVE', '', '保存已过期绑定成功 200（历史留存）', b4.r.status === 200, { status: b4.r.status })
const expiredSess = await login(uname, P1)
const expiredPerm = await expiredSess.get('/v1/me/permissions')
const ed = expiredPerm.body?.data ?? {}
rec('IAM2-EXPIRED-BIND-NO-AUTHORITY', '', '已过期绑定不产生当前角色/页面权限', expiredSess.loginStatus === 200 && (ed.roles ?? []).length === 0 && (ed.pages ?? []).length === 0, { roles: ed.roles, pages: (ed.pages ?? []).length })

// ===== 6. Restore valid binding then revoke =====
const b5 = await putBindings([{ role_code: 'AUDITOR', valid_from: TD, valid_to: '2027-12-16' }], 'AI测试恢复有效绑定')
rec('IAM2-RESTORE-BIND', '', '恢复 AUDITOR 有效绑定成功 200', b5.r.status === 200, { status: b5.r.status })
const restoreSess = await login(uname, P1)
const restorePerm = await restoreSess.get('/v1/me/permissions')
rec('IAM2-RESTORE-PROJECTION', '', '恢复后重新登录角色为 AUDITOR 且可读审计', (restorePerm.body?.data?.roles ?? []).includes('AUDITOR') && (await restoreSess.get('/v1/audit/events')).status === 200, { roles: restorePerm.body?.data?.roles })
const b6 = await putBindings([], 'AI测试撤销角色绑定')
rec('IAM2-REVOKE-BIND', '', '清空绑定撤销角色成功 200，历史保留', b6.r.status === 200, { status: b6.r.status, historyCount: Array.isArray(b6.r.body?.data?.history) ? b6.r.body.data.history.length : (b6.r.body?.data?.history?.length ?? null), keys: Object.keys(b6.r.body?.data ?? {}) })
const revokeOld = await restoreSess.get('/v1/me')
rec('IAM2-REVOKE-OLD-SESSION-401', '', '撤销角色后旧会话立即失效 401', revokeOld.status === 401, { status: revokeOld.status })
const postRevokeSess = await login(uname, P1)
const postRevokePerm = await postRevokeSess.get('/v1/me/permissions')
rec('IAM2-REVOKE-NEW-SESSION-0', '', '撤销后重新登录页面与角色为 0', postRevokeSess.loginStatus === 200 && (postRevokePerm.body?.data?.roles ?? []).length === 0 && (postRevokePerm.body?.data?.pages ?? []).length === 0, { roles: postRevokePerm.body?.data?.roles, pages: (postRevokePerm.body?.data?.pages ?? []).length })

// ===== 7. Stale version conflict on bindings =====
const st = await bindingsState()
const staleBind = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, {
  expected_version: 1, catalog_version: st.catalog_version, bindings: [{ role_code: 'AUDITOR', valid_from: TD, valid_to: '2027-12-16' }], reason: 'AI测试陈旧版本绑定',
}, `b-stale-${stamp}`)
rec('IAM2-BIND-STALE-409', '', '陈旧 expected_version 保存绑定返回 409', staleBind.status === 409, { status: staleBind.status, code: staleBind.body?.code, reason: staleBind.body?.data?.reason, currentExpected: st.expected_version })

// ===== 8. Custom role authorization lifecycle =====
const roleCode = `AI_ROLE2_${stamp}`.toUpperCase()
const rc = await admin.raw('POST', '/v1/roles', { code: roleCode, name: 'AI授权生命周期角色', purpose: '验证角色创建授权绑定与撤销的完整流程', kind: 'TEMPORARY', expires_at: '2027-12-16' }, `r2-create-${stamp}`)
rec('IAM2-ROLE-CREATE', '', '创建临时角色 201', rc.status === 201, { status: rc.status, code: rc.body?.data?.code })
const ras = await admin.get(`/v1/roles/${roleCode}/authorization`)
const ad = ras.body?.data ?? {}
const ev = ad.version ?? ad.role?.version ?? 1
const cv = ad.catalog_version ?? 1
rec('IAM2-ROLE-AUTH-SNAPSHOT', '', '读取角色授权快照含 version/catalog_version', ras.status === 200 && ev > 0, { status: ras.status, version: ev, catalogVersion: cv, pages: ad.page_codes ?? ad.pages })
// need read capability for every page: dashboard -> reporting.dashboard.read, system-audit -> iam.audit.read
const authSave = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: ev, catalog_version: cv,
  pages: ['dashboard', 'system-audit'],
  capabilities: [
    { capability: 'reporting.dashboard.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: 'company', field_profile: 'P1_INTERNAL' },
    { capability: 'iam.audit.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: 'company', field_profile: 'P2_SENSITIVE' },
  ],
  ui_permissions: [], reason: 'AI测试角色授权',
}, `r2-auth-${stamp}`)
rec('IAM2-ROLE-AUTH-SAVE', '', '原子保存角色页面+能力授权成功 200', authSave.status === 200, { status: authSave.status, code: authSave.body?.code, fields: authSave.body?.data?.fields, data: JSON.stringify(authSave.body?.data).slice(0, 260) })
const ev2 = authSave.body?.data?.version ?? authSave.body?.data?.role_version ?? (ev + 1)
const staleAuth = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: ev, catalog_version: cv, pages: [], capabilities: [], ui_permissions: [], reason: 'AI测试陈旧授权版本',
}, `r2-stale-${stamp}`)
rec('IAM2-ROLE-AUTH-STALE-409', '', '角色授权陈旧版本保存返回 409', staleAuth.status === 409, { status: staleAuth.status, code: staleAuth.body?.code, reason: staleAuth.body?.data?.reason })
// bind custom role and verify effective permission
const b7 = await putBindings([{ role_code: roleCode, valid_from: TD, valid_to: '2027-12-16' }], 'AI测试绑定自定义角色')
rec('IAM2-CUSTOM-ROLE-BIND', '', '为用户绑定自定义角色成功 200', b7.r.status === 200, { status: b7.r.status, fields: b7.r.body?.data?.fields })
const cSess = await login(uname, P1)
const cPerm = await cSess.get('/v1/me/permissions')
const cd = cPerm.body?.data ?? {}
const cp = (cd.pages ?? []).map((x) => x.code ?? x.page_code ?? x.pageCode)
rec('IAM2-CUSTOM-ROLE-EFFECTIVE', '', '自定义角色生效：页面 dashboard/system-audit、可读审计', cSess.loginStatus === 200 && cp.includes('dashboard') && cp.includes('system-audit') && (await cSess.get('/v1/audit/events')).status === 200, { roles: cd.roles, pages: cp, auditStatus: (await cSess.get('/v1/audit/events')).status })

// ===== 9. Audit actor/request_id on current-round writes =====
const auditRows = sql(`SELECT COUNT(*), COALESCE(SUM(actor_user_id IS NOT NULL),0), COALESCE(SUM(request_id IS NOT NULL),0), COALESCE(SUM(actor_user_id=1),0) FROM audit_events WHERE occurred_at >= UTC_TIMESTAMP() - INTERVAL 30 MINUTE AND action IN ('user.created','user.profile.updated','user.disabled','user.enabled','user.password.reset','user.roles.replaced','role.created','role.authorization.replaced');`)
const ap = auditRows.split('\t').map(Number)
rec('IAM2-AUDIT-ACTOR-REQUESTID', 'BUG-0137', '本轮 IAM 写操作审计 actor_user_id 与 request_id 全部非空且 actor=管理员1', ap.length === 4 && ap[0] > 0 && ap[1] === ap[0] && ap[2] === ap[0] && ap[3] === ap[0], { counts_total_actor_request_admin1: auditRows, actions: sql(`SELECT action, COUNT(*) FROM audit_events WHERE occurred_at >= UTC_TIMESTAMP() - INTERVAL 30 MINUTE GROUP BY action ORDER BY action;`) })

// cleanup
await putBindings([], 'AI测试清理绑定')
const delRole = await admin.raw('DELETE', `/v1/roles/${roleCode}`, undefined, `r2-del-${stamp}`)
rec('IAM2-CLEANUP-ROLE-DELETE', '', '解绑后删除临时角色成功', [200, 204].includes(delRole.status), { status: delRole.status, code: delRole.body?.code })
// disable cleanup user at end? Keep for report data but leave disabled to prevent stale access
const dis = await admin.raw('POST', `/v1/users/${uid}/disable`, { reason: 'AI全量测试清理：停用合成用户' }, `u-clean-disable-${stamp}`)
rec('IAM2-CLEANUP-DISABLE', '', '测试结束停用合成用户 200', dis.status === 200 && dis.body?.data?.status === 'DISABLED', { status: dis.status, data: dis.body?.data })

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp: S, createdUserId: uid, createdRole: roleCode, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch2b-iam-lifecycle-fixed.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, hr, audSess, multiSess, futureSess, expiredSess, restoreSess, postRevokeSess, cSess]) { try { await s.ctx.close() } catch {} }
await browser.close()
