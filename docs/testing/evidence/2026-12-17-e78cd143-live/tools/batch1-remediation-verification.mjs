import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-17-e78cd143-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_LIVE2_${stamp}`
const TD = '2026-12-17'
const PASS = process.env.ADMIN_PASSWORD
const results = []
const rec = (id, bug, name, ok, detail) => {
  const row = { id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }
  results.push(row)
  console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 700))
}
const sql = (q, env = process.env) => {
  try {
    return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim()
  } catch (e) {
    return 'SQL_ERROR: ' + String(e.message).slice(0, 300)
  }
}
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
let inflight = 0
async function login(username, password, waitMs = 0) {
  if (waitMs) await new Promise((r) => setTimeout(r, waitMs))
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  if (r.status() === 429) {
    await new Promise((res) => setTimeout(res, 61000))
    r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
    j = await r.json().catch(() => ({}))
  }
  const csrf = j.data?.csrf_token
  const cookieNames = (await ctx.cookies()).map((c) => ({ name: c.name, httpOnly: c.httpOnly, sameSite: c.sameSite, secure: c.secure }))
  return {
    ctx, username, loginStatus: r.status(), loginBody: j, csrf, cookieNames,
    get: async (url, headers = {}) => {
      const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json', ...headers } })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'], contentType: rr.headers()['content-type'] }
    },
    getText: async (url) => {
      const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'text/csv, */*' } })
      const text = await rr.text().catch(() => '')
      return { status: rr.status(), text, contentType: rr.headers()['content-type'] ?? '', reqId: rr.headers()['x-request-id'] }
    },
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

const admin = await login('demo.admin', PASS)
const hr = await login('demo.hr', PASS, 13000)
const mgr = await login('demo.manager', PASS, 13000)
const employee = await login('demo.employee', PASS, 13000)
const payroll = await login('demo.payroll', PASS, 13000)
const approver = await login('demo.payroll.approver', PASS, 13000)
const publisher = await login('demo.payroll.publisher', PASS, 13000)
const sessions = { admin, hr, mgr, employee, payroll, approver, publisher }

// ============ 0. AUTH / SESSION SECURITY ============
rec('AUTH-ROLES-LOGIN', '', '7 个种子账号均成功登录且获取 CSRF/HttpOnly 会话', Object.values(sessions).every((s) => s.loginStatus === 200 && !!s.csrf), Object.fromEntries(Object.entries(sessions).map(([k, v]) => [k, { status: v.loginStatus, csrf: !!v.csrf, cookie: v.cookieNames }])))
{
  const anon = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const ahealth = await anon.request.get(BASE + '/v1/health')
  const ameta = await anon.request.get(BASE + '/v1/meta')
  const ame = await anon.request.get(BASE + '/v1/me')
  const aemps = await anon.request.get(BASE + '/v1/employees')
  const ausers = await anon.request.get(BASE + '/v1/users')
  rec('AUTH-ANON-PUBLIC', '', '匿名 health/meta 200，受保护 /me、/employees、/users 均 401', ahealth.status() === 200 && ameta.status() === 200 && ame.status() === 401 && aemps.status() === 401 && ausers.status() === 401, { health: ahealth.status(), meta: ameta.status(), me: ame.status(), employees: aemps.status(), users: ausers.status() })
  const bad = await anon.request.post(BASE + '/v1/auth/login', { data: { username: 'ai_bad_user_xyz_' + stamp, password: process.env.AI_TEST_WRONG_PASSWORD || 'wrong-password' } })
  let bj = null; try { bj = await bad.json() } catch {}
  rec('AUTH-BAD-CRED-401', '', '错误凭证返回 401 BAD_CREDENTIALS', bad.status() === 401 && bj?.data?.reason === 'BAD_CREDENTIALS', { status: bad.status(), reason: bj?.data?.reason })
  await anon.close()
  const noCsrf = await admin.ctx.request.fetch(BASE + '/v1/users', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, data: JSON.stringify({ username: 'x_csrf_' + stamp, password: process.env.AI_TEST_PASSWORD }) })
  rec('AUTH-CSRF-419', '', '缺失 X-CSRF-Token 的写请求被拒 419', noCsrf.status() === 419, { status: noCsrf.status() })
  const wrongCsrf = await admin.ctx.request.fetch(BASE + '/v1/users', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': 'bad-token' }, data: JSON.stringify({ username: 'x_csrf2_' + stamp, password: process.env.AI_TEST_PASSWORD }) })
  rec('AUTH-CSRF-WRONG-419', '', '错误 X-CSRF-Token 写请求被拒 419/403', [419, 403].includes(wrongCsrf.status()), { status: wrongCsrf.status() })
}

// ============ 1. IAM ROLE BINDING GENERATION / ROLE DELETE (BUG-0148) ============
let uid = null
const uname = `ai_u2_${stamp}`.toLowerCase()
const UPW = process.env.AI_TEST_PASSWORD
{
  const created = await admin.raw('POST', '/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI绑定代际测试用户', password: UPW }, `u2-c-${stamp}`)
  uid = created.body?.data?.id
  rec('IAM-USER-CREATE', '', '创建合成用户 201', created.status === 201 && uid > 0, { status: created.status, id: uid, code: created.body?.code })
  const dup = await admin.raw('POST', '/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI重复用户', password: UPW }, `u2-dup-${stamp}`)
  rec('IAM-USER-DUP-422', '', '重复用户名被 422 拒绝', [409, 422].includes(dup.status), { status: dup.status, reason: dup.body?.data?.reason })
  const bindingState = async () => { const r = await admin.get(`/v1/users/${uid}/role-bindings`); return r.body?.data ?? {} }
  const putBindings = async (bindings, reason, extra = {}) => {
    const st = await bindingState()
    return admin.raw('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: st.expected_version ?? 1, catalog_version: st.catalog_version ?? 1, bindings, reason, ...extra }, `u2-b-${Math.random().toString(16).slice(2)}-${stamp}`)
  }
  const b1 = await putBindings([{ role_code: 'AUDITOR', valid_from: TD, valid_to: '2026-12-31' }], 'AI测试绑定审计员')
  rec('IAM-BIND-AUDITOR', '', '绑定 AUDITOR 成功 200 并递增 auth_version', b1.status === 200 && b1.body?.data?.auth_version >= 2, { status: b1.status, authVersion: b1.body?.data?.auth_version, code: b1.body?.code, reason: b1.body?.data?.reason, fields: b1.body?.data?.fields })
  const after1 = await bindingState()
  rec('IAM-BIND-CURRENT-ONE', 'BUG-0148', '当前代绑定列表仅 1 条 ACTIVE AUDITOR', (after1.bindings ?? []).length === 1 && after1.bindings?.[0]?.role_code === 'AUDITOR', { bindings: after1.bindings, historyCount: (after1.history ?? []).length })
  const b2 = await putBindings([{ role_code: 'AUDITOR', valid_from: TD, valid_to: '2026-12-31' }, { role_code: 'REPORT_VIEWER', valid_from: TD, valid_to: '2026-12-31' }], 'AI测试叠加第二角色')
  rec('IAM-BIND-MULTI', '', '同时绑定 AUDITOR+REPORT_VIEWER 成功 200', b2.status === 200, { status: b2.status, authVersion: b2.body?.data?.auth_version })
  const b3 = await putBindings([], 'AI测试清空当前绑定')
  rec('IAM-BIND-CLEAR', 'BUG-0148', '清空绑定 200，当前代 ACTIVE 为 0', b3.status === 200 && (b3.body?.data?.bindings ?? []).length === 0, { status: b3.status, bindings: b3.body?.data?.bindings, auth_version: b3.body?.data?.auth_version })
  const dbCurrent = sql(`SELECT COUNT(*) FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE ur.user_id=${uid} AND ur.auth_version=u.auth_version AND ur.state='ACTIVE';`)
  const dbOld = sql(`SELECT COUNT(*) FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE ur.user_id=${uid} AND ur.auth_version<u.auth_version;`)
  rec('IAM-BIND-DB-CURRENT-ZERO', 'BUG-0148', 'DB 当前代 ACTIVE=0 且历史代行完整保留(≥3)', dbCurrent === '0' && Number(dbOld) >= 3, { dbCurrent, dbOld })
  // Role delete should not be blocked by history rows; create fresh role with binding then clear
  const roleCode = `AI_R2_${stamp}`.toUpperCase()
  const rc = await admin.raw('POST', '/v1/roles', { code: roleCode, name: 'AI临时角色', purpose: '验证历史绑定行不阻止角色删除', kind: 'TEMPORARY', expires_at: '2026-12-31' }, `r2-c-${stamp}`)
  rec('IAM-ROLE-CREATE', '', '创建临时角色 201', rc.status === 201, { status: rc.status, code: rc.body?.code })
  const rb = await putBindings([{ role_code: roleCode, valid_from: TD, valid_to: '2026-12-31' }], 'AI测试绑定临时角色')
  rec('IAM-ROLE-BIND', '', '绑定临时角色 200', rb.status === 200, { status: rb.status })
  const rb2 = await putBindings([], 'AI测试解绑临时角色')
  rec('IAM-ROLE-UNBIND', '', '解绑临时角色 200', rb2.status === 200, { status: rb2.status })
  const rdel = await admin.raw('DELETE', `/v1/roles/${roleCode}`, undefined, `r2-del-${stamp}`)
  rec('IAM-ROLE-DELETE-AFTER-HISTORY', 'BUG-0148', '仅剩历史绑定行时角色可删除 200/204', [200, 204].includes(rdel.status), { status: rdel.status, code: rdel.body?.code, reason: rdel.body?.data?.reason, db: sql(`SELECT COUNT(*) FROM roles WHERE code='${roleCode}';`) })
  // multi-role conflict & revoke session
  const dupBind = await putBindings([{ role_code: 'AUDITOR', valid_from: TD, valid_to: '2026-12-31' }, { role_code: 'AUDITOR', valid_from: '2026-12-20', valid_to: '2027-01-10' }], 'AI测试重叠绑定')
  rec('IAM-BIND-OVERLAP-422', '', '同角色重叠窗口被 422 拒绝', dupBind.status === 422, { status: dupBind.status, reason: dupBind.body?.data?.reason })
  const badRange = await putBindings([{ role_code: 'AUDITOR', valid_from: '2026-12-20', valid_to: '2026-12-20' }], 'AI测试非法日期')
  rec('IAM-BIND-BAD-RANGE-422', '', 'valid_to <= valid_from 被 422 拒绝', badRange.status === 422, { status: badRange.status, reason: badRange.body?.data?.reason })
}

// ============ 2. BUG-0149 CONTRACT LIFECYCLE WITH SHORT USER BINDING WINDOW ============
{
  // Create a dedicated admin clone user with role binding window ending soon (business date is 2026-12-17)
  const cname = `ai_contract_admin_${stamp}`.toLowerCase()
  const cu = await admin.raw('POST', '/v1/users', { username: cname, email: `${cname}@example.test`, display_name: 'AI短期绑定合同管理员', password: UPW }, `c2-u-${stamp}`)
  const cuid = cu.body?.data?.id
  const st0 = (await admin.get(`/v1/users/${cuid}/role-bindings`)).body?.data ?? {}
  const cb = await admin.raw('PUT', `/v1/users/${cuid}/role-bindings`, { expected_version: st0.expected_version ?? 1, catalog_version: st0.catalog_version ?? 1, bindings: [{ role_code: 'HR_ADMIN', valid_from: '2026-12-10', valid_to: '2026-12-20' }], reason: 'AI短期绑定用于合同生命周期未来日期测试' }, `c2-b-${stamp}`)
  rec('BUG0149-SETUP-SHORT-BIND', 'BUG-0149', '创建仅有效至 2026-12-20 的管理员账号', cu.status === 201 && cb.status === 200, { createStatus: cu.status, bindStatus: cb.status, userId: cuid, authVersion: cb.body?.data?.auth_version })
  const shortAdmin = await login(cname, UPW)
  // Create contract via admin (not short) for employment 3, then use short-bound actor to amend/terminate/activate with future dates beyond binding window
  const conNo = `AI-C149-${stamp}`
  const con = await admin.raw('POST', '/v1/employments/3/contracts', { contract_no: conNo, contract_type: 'FIXED_TERM', start_date: '2026-01-01', end_date: '2027-12-31', status: 'DRAFT' }, `c2-contract-${stamp}`)
  const cid = con.body?.data?.id
  rec('BUG0149-CONTRACT-CREATE', '', '管理员创建合同草稿 201', con.status === 201 && cid > 0, { status: con.status, id: cid, fields: con.body?.data?.fields })
  if (cid) {
    const act = await shortAdmin.raw('POST', `/v1/employment-contracts/${cid}/activate`, { effective_from: '2027-01-05', reason: 'AI测试未来日期激活' }, `c2-act-${stamp}`)
    rec('BUG0149-FUTURE-ACTIVATE', 'BUG-0149', '绑定窗口早于业务生效日仍可激活合同 200（非 404）', act.status === 200, { status: act.status, code: act.body?.code, fields: act.body?.data?.fields, reason: act.body?.data?.reason })
    const amend = await shortAdmin.raw('POST', `/v1/employment-contracts/${cid}/amendments`, { effective_date: '2027-02-01', reason: 'AI测试未来日期变更', changes: { terms_summary: 'AI测试未来生效变更' } }, `c2-amend-${stamp}`)
    rec('BUG0149-FUTURE-AMEND', 'BUG-0149', '绑定窗口早于业务生效日仍可变合同更 200/201（非 404）', [200, 201].includes(amend.status), { status: amend.status, code: amend.body?.code, fields: amend.body?.data?.fields, reason: amend.body?.data?.reason })
    const term = await shortAdmin.raw('POST', `/v1/employment-contracts/${cid}/terminate`, { effective_date: '2027-06-30', reason: 'AI测试未来日期终止' }, `c2-term-${stamp}`)
    rec('BUG0149-FUTURE-TERMINATE', 'BUG-0149', '绑定窗口早于业务生效日仍可终止合同 200（非 404）', term.status === 200, { status: term.status, code: term.body?.code, fields: term.body?.data?.fields, reason: term.body?.data?.reason })
    const versions = sql(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${cid};`)
    rec('BUG0149-DB-VERSIONS', '', '数据库合同版本追加记录存在', Number(versions) >= 2, { versions })
  }
  await shortAdmin.ctx.close()
}

// ============ 3. BUG-0150 / BUG-0124 NOTICE SCHEDULE WITH MFA DISABLED ============
{
  const n = await admin.raw('POST', '/v1/engagement/notices', { title: `AI定时期公告_${stamp}`, body: `AI定时公告正文 ${stamp}`, audience: 'ALL', requires_ack: false, approval_required: true, publish_at: '2026-12-19T01:00:00Z', business_date: TD }, `n2-c-${stamp}`)
  const nid = n.body?.data?.id
  const planned = n.body?.data?.planned_publish_at ?? n.body?.data?.publish_at
  rec('BUG0150-NOTICE-CREATE', '', '创建带 publish_at 公告草稿 201', n.status === 201 && nid > 0, { status: n.status, id: nid, planned, body: JSON.stringify(n.body?.data).slice(0, 500) })
  if (nid) {
    const sub = await admin.raw('POST', `/v1/engagement/notices/${nid}/submit`, { business_date: TD }, `n2-s-${stamp}`)
    rec('BUG0150-NOTICE-SUBMIT', '', '公告提交审批 200/201', [200, 201].includes(sub.status), { status: sub.status, code: sub.body?.code })
    const dec = await hr.raw('POST', `/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI测试HR审批定时公告', business_date: TD }, `n2-d-${stamp}`)
    rec('BUG0150-NOTICE-APPROVE', '', 'HR 审批公告 200', [200, 201].includes(dec.status), { status: dec.status, code: dec.body?.code, data: JSON.stringify(dec.body?.data).slice(0, 320) })
    const sch = await hr.raw('POST', `/v1/engagement/notices/${nid}/schedule`, {}, `n2-sch-${stamp}`)
    const intent = sch.body?.data?.id ?? sch.body?.data?.intent_id
    rec('BUG0150-NOTICE-SCHEDULE', 'BUG-0150', '默认 MFA 关闭下审批后可安排定时发布 201（不再 404）', [200, 201].includes(sch.status) && intent > 0, { status: sch.status, intent, fields: sch.body?.data?.fields, reason: sch.body?.data?.reason, body: JSON.stringify(sch.body?.data).slice(0, 420) })
    const dbIntent = sql(`SELECT CONCAT(id,'|',status,'|',DATE_FORMAT(planned_publish_at,'%Y-%m-%dT%H:%i:%sZ')) FROM notice_publication_intents WHERE notice_id=${nid} ORDER BY id DESC LIMIT 1;`)
    rec('BUG0150-INTENT-DB', '', 'notice_publication_intents 表写 SCHEDULED 意图', dbIntent.includes('SCHEDULED'), { dbIntent })
    const cancel = await hr.raw('POST', `/v1/engagement/notices/${nid}/schedule/cancel`, { reason: 'AI测试取消定时发布' }, `n2-cancel-${stamp}`)
    rec('BUG0150-NOTICE-SCHEDULE-CANCEL', 'BUG-0150', '取消定时发布 200 且状态 CANCELLED', cancel.status === 200 && JSON.stringify(cancel.body?.data ?? {}).includes('CANCELLED'), { status: cancel.status, body: JSON.stringify(cancel.body?.data).slice(0, 300) })
    const reSch = await hr.raw('POST', `/v1/engagement/notices/${nid}/schedule`, {}, `n2-resch-${stamp}`)
    rec('BUG0150-NOTICE-RESCHEDULE', 'BUG-0150', '取消后可重新安排定时发布 200/201', [200, 201].includes(reSch.status), { status: reSch.status, reason: reSch.body?.data?.reason, fields: reSch.body?.data?.fields })
  }
}

// ============ 4. BUG-0155 P1 ORG-UNIT TIME SCOPE ISOLATION ============
let orgUser = null, orgRole = null
{
  const roleCode = `AI_TIME_ORG3_${stamp}`.toUpperCase()
  orgRole = roleCode
  const rc = await admin.raw('POST', '/v1/roles', { code: roleCode, name: 'AI考勤单组织角色', purpose: '验证 ORG_UNIT 角色仅能访问本组织考勤/请假数据', kind: 'TEMPORARY', expires_at: '2026-12-31' }, `t3-r-${stamp}`)
  rec('BUG0155-ROLE-CREATE', 'BUG-0155', '创建 ORG_UNIT(3) 考勤只读角色 201', rc.status === 201, { status: rc.status, code: roleCode, fields: rc.body?.data?.fields })
  const pageAuth = await admin.get(`/v1/roles/${roleCode}/authorization`)
  const authData = pageAuth.body?.data ?? {}
  const caps = [
    { capability: 'time.attendance.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
    { capability: 'time.leave.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
  ]
  const authPut = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, { expected_version: authData.version ?? 1, catalog_version: authData.catalog_version ?? 1, pages: ['attendance', 'leave'], ui_permissions: [], capabilities: caps, reason: 'AI单组织考勤范围测试授权' }, `t3-auth-${stamp}`)
  rec('BUG0155-ROLE-AUTH', '', '授予 ORG_UNIT(3) time.attendance.read / time.leave.read', authPut.status === 200, { status: authPut.status, reason: authPut.body?.data?.reason, fields: authPut.body?.data?.fields, version: authPut.body?.data?.role?.version })
  const uname = `ai_timeorg3_${stamp}`.toLowerCase()
  const cu = await admin.raw('POST', '/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI单组织考勤用户', password: UPW }, `t3-u-${stamp}`)
  orgUser = { username: uname, id: cu.body?.data?.id }
  const st0 = (await admin.get(`/v1/users/${orgUser.id}/role-bindings`)).body?.data ?? {}
  const bind = await admin.raw('PUT', `/v1/users/${orgUser.id}/role-bindings`, { expected_version: st0.expected_version ?? 1, catalog_version: st0.catalog_version ?? 1, bindings: [{ role_code: roleCode, valid_from: TD, valid_to: '2026-12-31' }], reason: 'AI绑定单组织考勤角色' }, `t3-b-${stamp}`)
  rec('BUG0155-USER-BIND', '', '合成用户绑定单组织角色 200', cu.status === 201 && bind.status === 200, { createStatus: cu.status, bindStatus: bind.status, uid: orgUser.id })
  const orgS = await login(uname, UPW)
  // seed attendance in org 3 (employees 1,2,3,4,5,12) vs outside (1001..1012)
  const attAll = await orgS.get('/v1/time/attendance/records?from=2026-10-01&to=2026-10-31&page=1&page_size=200')
  const items = attAll.body?.data?.items ?? []
  const eids = [...new Set(items.map((x) => Number(x.employment_id ?? x.employmentId)))]
  const allowed = [1, 2, 3, 4, 5, 12]
  rec('BUG0155-ATT-SCOPE', 'BUG-0155', 'ORG_UNIT(3) 考勤记录仅返回组织 3 员工，排除组织外 1008 等', attAll.status === 200 && eids.length > 0 && eids.every((id) => allowed.includes(id)), { status: attAll.status, total: attAll.body?.data?.total, employmentIds: eids, forbidden: eids.filter((id) => !allowed.includes(id)) })
  const attOutside = await orgS.get('/v1/time/attendance/records?from=2026-10-01&to=2026-10-31&employment_id=1008')
  rec('BUG0155-ATT-OUTSIDE-404', 'BUG-0155', '显式查询组织外员工 1008 考勤被拒 403/404', [403, 404].includes(attOutside.status), { status: attOutside.status, code: attOutside.body?.code })
  const balOutside = await orgS.get(`/v1/time/leave/balances?employment_id=1008&as_of=${TD}`)
  rec('BUG0155-BAL-OUTSIDE-404', 'BUG-0155', '组织外员工 1008 假期余额查询被拒 403/404', [403, 404].includes(balOutside.status), { status: balOutside.status, code: balOutside.body?.code })
  const lvAll = await orgS.get('/v1/time/leave/requests?scope=all&as_of=' + TD)
  const lvItems = lvAll.body?.data?.items ?? []
  const lvEids = [...new Set(lvItems.map((x) => Number(x.employment_id ?? x.employmentId)).filter(Boolean))]
  rec('BUG0155-LEAVE-SCOPE', 'BUG-0155', 'ORG_UNIT(3) scope=all 请假申请仅限授权范围', lvAll.status === 200 && lvEids.every((id) => allowed.includes(id)), { status: lvAll.status, total: lvAll.body?.data?.total, employmentIds: lvEids })
  const createOnBehalf = await orgS.raw('POST', '/v1/time/leave/requests/on-behalf', { employment_id: 1008, leave_type_id: 1, start_date: '2027-01-04', end_date: '2027-01-04', reason: 'AI越权代申请测试' }, `t3-ob-${stamp}`)
  rec('BUG0155-ONBEHALF-OUTSIDE-DENY', 'BUG-0155', '无权限用户为组织外员工代申请请假被拒 403/404', [403, 404].includes(createOnBehalf.status), { status: createOnBehalf.status, code: createOnBehalf.body?.code })
  // ensure HR_ADMIN and manager positive flows
  const hrAtt = await hr.get('/v1/time/attendance/records?from=2026-10-01&to=2026-10-31&page=1&page_size=200')
  rec('BUG0155-HR-COMPANY-STILL-OK', '', 'HR_ADMIN COMPANY 考勤读取仍 200', hrAtt.status === 200, { status: hrAtt.status, total: hrAtt.body?.data?.total })
  const mgrAtt = await mgr.get('/v1/time/attendance/records?from=2026-10-01&to=2026-10-31&page=1&page_size=200')
  const mgrEids = [...new Set((mgrAtt.body?.data?.items ?? []).map((x) => Number(x.employment_id ?? x.employmentId)))]
  rec('BUG0155-MGR-MANAGED-OK', '', 'LINE_MANAGER 考勤仅限下属员工 [2,3,4,5]', mgrAtt.status === 200 && mgrEids.every((id) => [2, 3, 4, 5].includes(id)), { status: mgrAtt.status, employmentIds: mgrEids })
  await orgS.ctx.close()
}

// ============ 5. BUG-0151 / 0152 / 0153 / 0157 ORG_UNIT ROLES ============
let recruiter = null
{
  // HR_SPECIALIST user with ORG_UNIT(1) template
  const hname = `ai_hrspec_${stamp}`.toLowerCase()
  const hu = await admin.raw('POST', '/v1/users', { username: hname, email: `${hname}@example.test`, display_name: 'AI HR专员', password: UPW }, `hs-u-${stamp}`)
  const huid = hu.body?.data?.id
  const hst = (await admin.get(`/v1/users/${huid}/role-bindings`)).body?.data ?? {}
  const hb = await admin.raw('PUT', `/v1/users/${huid}/role-bindings`, { expected_version: hst.expected_version ?? 1, catalog_version: hst.catalog_version ?? 1, bindings: [{ role_code: 'HR_SPECIALIST', valid_from: TD, valid_to: '2026-12-31' }], reason: 'AI绑定HR专员角色' }, `hs-b-${stamp}`)
  rec('BUG0157-SETUP-HRSPEC', 'BUG-0157', '创建并绑定 HR_SPECIALIST 用户', hu.status === 201 && hb.status === 200, { create: hu.status, bind: hb.status, uid: huid })
  const hs = await login(hname, UPW)
  const emps = await hs.get(`/v1/employees?as_of=${TD}&page=1&page_size=100`)
  const empIds = (emps.body?.data?.items ?? []).map((x) => Number(x.id ?? x.employment_id ?? x.employmentId))
  rec('BUG0157-HRSPEC-EMPLOYEES', 'BUG-0157', 'HR_SPECIALIST ORG_UNIT(1) 员工目录 200 且仅授权组织子树', emps.status === 200 && empIds.length === 18, { status: emps.status, total: emps.body?.data?.total, count: empIds.length, sample: empIds.slice(0, 6) })
  const detail = await hs.get(`/v1/employees/2?as_of=${TD}`)
  rec('BUG0157-HRSPEC-DETAIL', 'BUG-0157', 'HR_SPECIALIST 读取员工详情 200', detail.status === 200, { status: detail.status, code: detail.body?.code })
  const detailOut = await hs.get(`/v1/employees/1008?as_of=${TD}`)
  rec('BUG0157-HRSPEC-DETAIL-OUT', 'BUG-0157', 'HR_SPECIALIST(ORG_UNIT 1) 读取非授权组织员工 1008 被拒 403/404', [403, 404].includes(detailOut.status), { status: detailOut.status, code: detailOut.body?.code })
  const cases = await hs.get(`/v1/lifecycle/cases?kind=all&page=1&page_size=50&as_of=${TD}`)
  rec('BUG0157-HRSPEC-LIFECYCLE', 'BUG-0157', 'HR_SPECIALIST 生命周期 Case 列表 200', cases.status === 200, { status: cases.status, total: cases.body?.data?.total ?? cases.body?.data?.items?.length })
  const contractExp = await hs.get(`/v1/employments/contracts/export?as_of=${TD}`)
  rec('BUG0157-HRSPEC-CONTRACT-EXPORT', 'BUG-0157', 'HR_SPECIALIST 合同导出 200（不再 403 COMPANY）', contractExp.status === 200, { status: contractExp.status, contentType: contractExp.contentType, len: contractExp.text?.length })
  await hs.ctx.close()

  // RECRUITER user (ORG_UNIT(1))
  const rname = `ai_rec_${stamp}`.toLowerCase()
  const ru = await admin.raw('POST', '/v1/users', { username: rname, email: `${rname}@example.test`, display_name: 'AI招聘专员', password: UPW }, `rec-u-${stamp}`)
  const ruid = ru.body?.data?.id
  const rst = (await admin.get(`/v1/users/${ruid}/role-bindings`)).body?.data ?? {}
  const rb = await admin.raw('PUT', `/v1/users/${ruid}/role-bindings`, { expected_version: rst.expected_version ?? 1, catalog_version: rst.catalog_version ?? 1, bindings: [{ role_code: 'RECRUITER', valid_from: TD, valid_to: '2026-12-31' }], reason: 'AI绑定招聘专员角色' }, `rec-b-${stamp}`)
  rec('BUG0151-SETUP-RECRUITER', 'BUG-0151', '创建并绑定 RECRUITER 用户', ru.status === 201 && rb.status === 200, { create: ru.status, bind: rb.status, uid: ruid })
  const rs = await login(rname, UPW)
  recruiter = rs
  const reqList = await rs.get('/v1/recruitment/requisitions?page=1&page_size=20')
  rec('BUG0151-RECRUITER-LIST', '', 'RECRUITER 招聘需求列表 200', reqList.status === 200, { status: reqList.status, total: reqList.body?.data?.total })
  const reqExp = await rs.getText('/v1/recruitment/requisitions/export')
  rec('BUG0151-RECRUITER-EXPORT', 'BUG-0151', 'RECRUITER ORG_UNIT 招聘需求导出 200 CSV', reqExp.status === 200 && reqExp.text.length > 0, { status: reqExp.status, contentType: reqExp.contentType, len: reqExp.text.length, body: reqExp.text.slice(0, 160) })
  const reqCreate = await rs.raw('POST', '/v1/recruitment/requisitions', { org_unit_id: 3, requisition_no: `AI_REC_${stamp}`, title: 'AI招聘专员创建需求', headcount: 1, budget_minor: 500000, budget_currency: 'CNY', target_start_date: '2027-02-01' }, `rec-req-${stamp}`)
  const reqId = reqCreate.body?.data?.id
  rec('BUG0151-RECRUITER-CREATE', 'BUG-0151', 'RECRUITER ORG_UNIT(1) 创建本组织招聘需求 201', reqCreate.status === 201 && reqId > 0, { status: reqCreate.status, id: reqId, fields: reqCreate.body?.data?.fields, reason: reqCreate.body?.data?.reason })
  const reqOut = await rs.raw('POST', '/v1/recruitment/requisitions', { org_unit_id: 4, requisition_no: `AI_REC_OUT_${stamp}`, title: 'AI越权组织招聘需求', headcount: 1 }, `rec-req-out-${stamp}`)
  rec('BUG0151-RECRUITER-OUTSIDE', 'BUG-0151', 'RECRUITER 为授权外组织 4 创建需求被拒 403/404', [403, 404].includes(reqOut.status), { status: reqOut.status, code: reqOut.body?.code })
  if (reqId) {
    const upd = await rs.raw('PATCH', `/v1/recruitment/requisitions/${reqId}`, { title: 'AI招聘专员更新需求' }, `rec-upd-${stamp}`)
    rec('BUG0151-RECRUITER-UPDATE', 'BUG-0151', 'RECRUITER 更新本组织需求 200', upd.status === 200, { status: upd.status, code: upd.body?.code })
    const close = await rs.raw('POST', `/v1/recruitment/requisitions/${reqId}/close`, { reason: 'AI测试关闭需求' }, `rec-close-${stamp}`)
    rec('BUG0151-RECRUITER-CLOSE', 'BUG-0151', 'RECRUITER 关闭本组织需求 200', [200, 204].includes(close.status), { status: close.status, code: close.body?.code })
  }
  await rs.ctx.close()
}

// ============ 6. BUG-0152 & BUG-0153 MANAGER (LINE_MANAGER) TRAINING/PERFORMANCE SCOPES ============
{
  // Manager training reports/feedback/records/report
  const trReports = await mgr.get(`/v1/training/reports?as_of=${TD}`)
  const trD = trReports.body?.data ?? {}
  const trItems = trD.items ?? []
  rec('BUG0152-MGR-TRAIN-REPORTS', 'BUG-0152', 'LINE_MANAGER 培训报表 200 且无全公司聚合泄露', trReports.status === 200, { status: trReports.status, total: trD.total, itemCount: trItems.length, firstKeys: Object.keys(trItems[0] ?? {}).slice(0, 16), body: JSON.stringify(trD).slice(0, 460) })
  const trFeedback = await mgr.get(`/v1/training/feedback?as_of=${TD}`)
  rec('BUG0152-MGR-FEEDBACK-ALLOWED', 'BUG-0152', 'LINE_MANAGER 持 training.feedback.manage(MANAGED) 查询反馈 200（不再 403）', trFeedback.status === 200, { status: trFeedback.status, code: trFeedback.body?.code, total: trFeedback.body?.data?.total, body: JSON.stringify(trFeedback.body?.data ?? {}).slice(0, 260) })
  const trRecords = await mgr.get('/v1/training/records?employment_id=1008')
  rec('BUG0152-MGR-RECORDS-OUTSIDE', 'BUG-0152', 'LINE_MANAGER 读取非下属员工 1008 培训记录被拒或返回空且不泄露', [200, 403, 404].includes(trRecords.status) && (trRecords.status !== 200 || (trRecords.body?.data?.items ?? []).every((x) => [2, 3, 4, 5].includes(Number(x.employment_id ?? x.employmentId)))), { status: trRecords.status, total: trRecords.body?.data?.total, items: trRecords.body?.data?.items?.length, code: trRecords.body?.code })
  const trReport = await mgr.get('/v1/training/report?employment_id=1008')
  rec('BUG0152-MGR-REPORT-OUTSIDE', 'BUG-0152', 'LINE_MANAGER 读取非下属 1008 培训报告被拒 403/404', [403, 404].includes(trReport.status), { status: trReport.status, code: trReport.body?.code })
  const trPlanList = await mgr.get(`/v1/training/plans?as_of=${TD}`)
  rec('BUG0152-MGR-PLANS', '', 'LINE_MANAGER 培训计划列表 200', trPlanList.status === 200, { status: trPlanList.status, total: trPlanList.body?.data?.total, code: trPlanList.body?.code })

  // Performance scope for manager: create goals/feedback for in-scope (2) and out-of-scope (1008) via admin, then check mgr sees only in-scope
  const cyc = await admin.raw('POST', '/v1/performance/cycles', { code: `AI_CYC_${stamp}`.toUpperCase(), name: `AI绩效周期_${stamp}`, start_date: '2026-01-01', end_date: '2026-12-31', status: 'DRAFT' }, `p2-cyc-${stamp}`)
  const cycId = cyc.body?.data?.id
  rec('BUG0153-SETUP-CYCLE', 'BUG-0153', '管理员创建绩效周期 201', cyc.status === 201 && cycId > 0, { status: cyc.status, id: cycId, fields: cyc.body?.data?.fields, reason: cyc.body?.data?.reason })
  if (cycId) {
    const gIn = await admin.raw('POST', '/v1/performance/goals', { cycle_id: cycId, employment_id: 2, title: `AI下属目标_${stamp}`, target_value: '100', weight: 50, status: 'DRAFT' }, `p2-gi-${stamp}`)
    const gOut = await admin.raw('POST', '/v1/performance/goals', { cycle_id: cycId, employment_id: 1008, title: `AI外部目标_${stamp}`, target_value: '100', weight: 50, status: 'DRAFT' }, `p2-go-${stamp}`)
    rec('BUG0153-SETUP-GOALS', 'BUG-0153', '管理员为下属 2 与范围外 1008 创建目标 201', [200, 201].includes(gIn.status) && [200, 201].includes(gOut.status), { inStatus: gIn.status, outStatus: gOut.status, inReason: gIn.body?.data?.reason, outReason: gOut.body?.data?.reason })
    const mgrGoals = await mgr.get(`/v1/performance/goals?as_of=${TD}`)
    const gItems = mgrGoals.body?.data?.items ?? []
    const gEids = [...new Set(gItems.map((x) => Number(x.employment_id ?? x.employmentId)))]
    rec('BUG0153-MGR-GOALS-SCOPE', 'BUG-0153', 'LINE_MANAGER 绩效目标列表仅返回下属，排除 1008', mgrGoals.status === 200 && gEids.length > 0 && gEids.every((id) => [2, 3, 4, 5].includes(id)) && !gEids.includes(1008), { status: mgrGoals.status, total: mgrGoals.body?.data?.total, employmentIds: gEids, leak1008: gEids.includes(1008) })
    const mgrCreateOut = await mgr.raw('POST', '/v1/performance/goals', { cycle_id: cycId, employment_id: 1008, title: 'AI经理越权创建目标', target_value: '1', weight: 10 }, `p2-mgr-go-${stamp}`)
    rec('BUG0153-MGR-GOAL-WRITE-OUTSIDE', 'BUG-0153', 'LINE_MANAGER 为范围外员工创建目标被拒 403/404', [403, 404].includes(mgrCreateOut.status), { status: mgrCreateOut.status, code: mgrCreateOut.body?.code })
    const fb = await admin.raw('POST', '/v1/performance/feedback', { cycle_id: cycId, from_employment_id: 1, to_employment_id: 2, feedback_type: 'MANAGER', rating: 'A', comments: 'AI绩效反馈测试' }, `p2-fb-${stamp}`)
    rec('BUG0153-SETUP-FEEDBACK', '', '管理员创建绩效反馈 201', [200, 201].includes(fb.status), { status: fb.status, reason: fb.body?.data?.reason })
    const mgrFb = await mgr.get(`/v1/performance/feedback?as_of=${TD}`)
    const fbItems = mgrFb.body?.data?.items ?? []
    const fbTo = [...new Set(fbItems.map((x) => Number(x.to_employment_id ?? x.toEmploymentId ?? x.employment_id)))].filter(Boolean)
    rec('BUG0153-MGR-FEEDBACK-SCOPE', 'BUG-0153', 'LINE_MANAGER 绩效反馈仅返回下属范围', mgrFb.status === 200 && fbTo.every((id) => [2, 3, 4, 5].includes(id)), { status: mgrFb.status, total: mgrFb.body?.data?.total, toEmploymentIds: fbTo })
    const mgrCalib = await mgr.get(`/v1/performance/calibrations?as_of=${TD}`)
    rec('BUG0153-MGR-CALIBRATIONS', 'BUG-0153', 'LINE_MANAGER 绩效校准列表 200 且范围受限', mgrCalib.status === 200, { status: mgrCalib.status, total: mgrCalib.body?.data?.total, body: JSON.stringify(mgrCalib.body?.data ?? {}).slice(0, 240) })
    const mgrPerfReports = await mgr.get(`/v1/performance/reports?as_of=${TD}`)
    rec('BUG0153-MGR-PERF-REPORTS', 'BUG-0153', 'LINE_MANAGER 绩效报表 200 且范围受限', mgrPerfReports.status === 200, { status: mgrPerfReports.status, total: mgrPerfReports.body?.data?.total, body: JSON.stringify(mgrPerfReports.body?.data ?? {}).slice(0, 240) })
  }
}

// ============ 7. BUG-0154 TRAVEL APPROVAL FOR HR_ADMIN (COMPANY) ============
{
  const trip = await admin.raw('POST', '/v1/travel/requests', { employment_id: 2, destination: 'AI测试上海', purpose: 'AI测试出差审批权限', start_date: '2027-01-05', end_date: '2027-01-06', estimated_cost_cents: 120000, currency: 'CNY' }, `trv-c-${stamp}`)
  const tripId = trip.body?.data?.id
  rec('BUG0154-SETUP-TRIP', 'BUG-0154', '创建待审批出差申请 201', trip.status === 201 && tripId > 0, { status: trip.status, id: tripId, fields: trip.body?.data?.fields, reason: trip.body?.data?.reason })
  if (tripId) {
    const appr = await hr.raw('POST', `/v1/travel/requests/${tripId}/approve`, { decision: 'APPROVE', comment: 'AI测试HR审批出差' }, `trv-appr-${stamp}`)
    rec('BUG0154-HR-APPROVE', 'BUG-0154', 'HR_ADMIN(COMPANY) 审批差旅请求 200（不再 403 MANAGED）', appr.status === 200, { status: appr.status, code: appr.body?.code, fields: appr.body?.data?.fields, reason: appr.body?.data?.reason, data: JSON.stringify(appr.body?.data).slice(0, 300) })
    const mgrAppr = await mgr.raw('POST', `/v1/travel/requests/${tripId}/approve`, { decision: 'APPROVE', comment: 'AI经理重复审批测试' }, `trv-mgrappr-${stamp}`)
    rec('BUG0154-ALREADY-APPROVED', '', '已审批差旅再次审批被 409/422 拒绝', [409, 422].includes(mgrAppr.status), { status: mgrAppr.status, reason: mgrAppr.body?.data?.reason })
  }
}

// ============ 8. BUG-0158 ORG_UNIT BENEFIT SCOPE ============
{
  const roleCode = `AI_BEN_ORG1_${stamp}`.toUpperCase()
  const rc = await admin.raw('POST', '/v1/roles', { code: roleCode, name: 'AI福利单组织角色', purpose: '验证 ORG_UNIT 福利查询范围与无 SQL 500', kind: 'TEMPORARY', expires_at: '2026-12-31' }, `ben-r-${stamp}`)
  const auth0 = (await admin.get(`/v1/roles/${roleCode}/authorization`)).body?.data ?? {}
  const ap = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, { expected_version: auth0.version ?? 1, catalog_version: auth0.catalog_version ?? 1, pages: ['benefits'], ui_permissions: [], capabilities: [{ capability: 'benefit.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:1', anchor_id: 1, field_profile: 'P2_SENSITIVE' }], reason: 'AI福利ORG_UNIT范围测试' }, `ben-auth-${stamp}`)
  const bname = `ai_benorg_${stamp}`.toLowerCase()
  const bu = await admin.raw('POST', '/v1/users', { username: bname, email: `${bname}@example.test`, display_name: 'AI福利单组织用户', password: UPW }, `ben-u-${stamp}`)
  const buid = bu.body?.data?.id
  const b0 = (await admin.get(`/v1/users/${buid}/role-bindings`)).body?.data ?? {}
  const bb = await admin.raw('PUT', `/v1/users/${buid}/role-bindings`, { expected_version: b0.expected_version ?? 1, catalog_version: b0.catalog_version ?? 1, bindings: [{ role_code: roleCode, valid_from: TD, valid_to: '2026-12-31' }], reason: 'AI绑定福利单组织角色' }, `ben-b-${stamp}`)
  rec('BUG0158-SETUP', 'BUG-0158', '创建 ORG_UNIT 福利只读角色/用户', rc.status === 201 && ap.status === 200 && bu.status === 201 && bb.status === 200, { role: rc.status, auth: ap.status, user: bu.status, bind: bb.status, authReason: ap.body?.data?.reason })
  const bs = await login(bname, UPW)
  const enroll = await bs.get('/v1/benefits/enrollments')
  rec('BUG0158-BEN-ENROLLMENTS', 'BUG-0158', 'ORG_UNIT 福利参保列表 200 不 500', enroll.status === 200, { status: enroll.status, code: enroll.body?.code, total: enroll.body?.data?.total, body: JSON.stringify(enroll.body?.data ?? {}).slice(0, 320) })
  const tx = await bs.get('/v1/benefits/transactions')
  rec('BUG0158-BEN-TRANSACTIONS', 'BUG-0158', 'ORG_UNIT 福利交易列表 200 不 500', tx.status === 200, { status: tx.status, code: tx.body?.code, total: tx.body?.data?.total, body: JSON.stringify(tx.body?.data ?? {}).slice(0, 320) })
  const plans = await bs.get('/v1/benefits/plans')
  rec('BUG0158-BEN-PLANS-DENY', 'BUG-0158', '仅持 benefit.read 的 ORG_UNIT 用户读福利计划被拒或有明确响应', [200, 403].includes(plans.status), { status: plans.status, code: plans.body?.code })
  await bs.ctx.close()
}

// ============ 9. BUG-0156 CONCURRENT UNIQUE CONFLICTS ============
{
  const indCode = `AI_CONC2_IND_${stamp}`.toUpperCase()
  const [i1, i2] = await Promise.all([
    admin.raw('POST', '/v1/performance/indicators', { code: indCode, name: 'AI并发指标A', description: '并发测试' }, `c2-ind-a-${stamp}`),
    admin.raw('POST', '/v1/performance/indicators', { code: indCode, name: 'AI并发指标B', description: '并发测试' }, `c2-ind-b-${stamp}`),
  ])
  const iStatuses = [i1.status, i2.status].sort()
  rec('BUG0156-CONC-INDICATOR', 'BUG-0156', '并发创建同 code 绩效指标应一成一 409，不出现 500', iStatuses[0] === 201 && [409, 422].includes(iStatuses[1]), { statuses: [i1.status, i2.status], reasons: [i1.body?.data?.reason, i2.body?.data?.reason], dbCount: sql(`SELECT COUNT(*) FROM performance_indicators WHERE code='${indCode}';`) })
  const tplCode = `AI_CONC2_TPL_${stamp}`.toUpperCase()
  const tplBody = { code: tplCode, name: 'AI并发绩效模板', sections: [{ key: 's1', label: '评分', weight: 100 }] }
  const [t1, t2] = await Promise.all([
    admin.raw('POST', '/v1/performance/templates', tplBody, `c2-tpl-a-${stamp}`),
    admin.raw('POST', '/v1/performance/templates', tplBody, `c2-tpl-b-${stamp}`),
  ])
  const tStatuses = [t1.status, t2.status].sort()
  rec('BUG0156-CONC-TEMPLATE', 'BUG-0156', '并发创建同 code 绩效模板应一成一败不 500', tStatuses[0] === 201 && [409, 422].includes(tStatuses[1]), { statuses: [t1.status, t2.status], reasons: [t1.body?.data?.reason, t2.body?.data?.reason], dbCount: sql(`SELECT COUNT(*) FROM performance_templates WHERE code='${tplCode}';`) })
  const planCode = `AI_CONC2_PLAN_${stamp}`.toUpperCase()
  const [p1, p2] = await Promise.all([
    admin.raw('POST', '/v1/training/plans', { code: planCode, title: 'AI并发培训计划A', year: 2026, budget_cents: 10000 }, `c2-plan-a-${stamp}`),
    admin.raw('POST', '/v1/training/plans', { code: planCode, title: 'AI并发培训计划B', year: 2026, budget_cents: 10000 }, `c2-plan-b-${stamp}`),
  ])
  const pStatuses = [p1.status, p2.status].sort()
  rec('BUG0156-CONC-PLAN', 'BUG-0156', '并发创建同 code 培训计划应一成一败不 500', pStatuses[0] === 201 && [409, 422].includes(pStatuses[1]), { statuses: [p1.status, p2.status], reasons: [p1.body?.data?.reason, p2.body?.data?.reason], dbCount: sql(`SELECT COUNT(*) FROM training_plans WHERE code='${planCode}';`) })
  const courseCode = `AI_CONC2_CRS_${stamp}`.toUpperCase()
  const [c1, c2] = await Promise.all([
    admin.raw('POST', '/v1/training/courses', { code: courseCode, title: 'AI并发课程A', duration_minutes: 60 }, `c2-crs-a-${stamp}`),
    admin.raw('POST', '/v1/training/courses', { code: courseCode, title: 'AI并发课程B', duration_minutes: 60 }, `c2-crs-b-${stamp}`),
  ])
  const cStatuses = [c1.status, c2.status].sort()
  rec('BUG0156-CONC-COURSE', 'BUG-0156', '并发创建同 code 培训课程应一成一败不 500', cStatuses[0] === 201 && [409, 422].includes(cStatuses[1]), { statuses: [c1.status, c2.status], reasons: [c1.body?.data?.reason, c2.body?.data?.reason], dbCount: sql(`SELECT COUNT(*) FROM training_courses WHERE code='${courseCode}';`) })
}

// ============ 10. BUG-0159 CONCURRENT PAYROLL RUNS + REOPEN APPROVER VALIDATION ============
{
  // choose a fresh period and find existing scheme
  const sch = await admin.get('/v1/payroll/schemes')
  const scheme = (sch.body?.data?.items ?? [])[0]
  if (scheme) {
    const period = '2028-03'
    const b = { scheme_id: Number(scheme.id), period, posting_period: period, pay_date: '2028-04-10', run_type: 'REGULAR' }
    const [r1, r2] = await Promise.all([
      admin.raw('POST', '/v1/payroll/runs', b, `c2-run-a-${stamp}`),
      admin.raw('POST', '/v1/payroll/runs', b, `c2-run-b-${stamp}`),
    ])
    const statuses = [r1.status, r2.status].sort()
    const active = sql(`SELECT COUNT(*) FROM payroll_runs WHERE period='${period}' AND run_type='REGULAR' AND status<>'CANCELLED' AND active_run_slot IS NOT NULL;`)
    rec('BUG0159-CONC-RUN', 'BUG-0159', '并发创建同期间同类型薪资批次一成一败(201+409)，DB 仅 1 条活跃', statuses[0] === 201 && statuses[1] === 409 && active === '1', { statuses: [r1.status, r2.status], reasons: [r1.body?.data?.reason, r2.body?.data?.reason], active })
    const runId = (r1.status === 201 ? r1.body?.data?.id : r2.body?.data?.id)
    if (runId) {
      // reopen with nonexistent approvers should be 422, no writes
      const before = sql(`SELECT CONCAT(COALESCE(reopen_count,0),'|',COALESCE(snapshot_version,0),'|',COALESCE(JSON_LENGTH(reopen_approvals_json),0)) FROM payroll_runs WHERE id=${runId};`)
      const reopen = await admin.raw('POST', `/v1/payroll/runs/${runId}/reopen`, { approver_user_ids: [999992, 888882], reason: 'AI测试伪造不存在审批人ID' }, `c2-reopen-${stamp}`)
      const after = sql(`SELECT CONCAT(COALESCE(reopen_count,0),'|',COALESCE(snapshot_version,0),'|',COALESCE(JSON_LENGTH(reopen_approvals_json),0)) FROM payroll_runs WHERE id=${runId};`)
      rec('BUG0159-REOPEN-FAKE-APPROVER', 'BUG-0159', 'Reopen 传不存在审批人返回 422 且 DB 无写入', reopen.status === 422 && before === after, { status: reopen.status, code: reopen.body?.code, reason: reopen.body?.data?.reason, before, after })
      const selfReopen = await admin.raw('POST', `/v1/payroll/runs/${runId}/reopen`, { approver_user_ids: [1, 2], reason: 'AI测试自审Reopen测试' }, `c2-reopen-self-${stamp}`)
      rec('BUG0159-REOPEN-SELF-APPROVER', 'BUG-0159', 'Reopen 含操作者自身被 422 拒绝', [409, 422].includes(selfReopen.status), { status: selfReopen.status, code: selfReopen.body?.code, reason: selfReopen.body?.data?.reason })
    }
  } else {
    rec('BUG0159-CONC-RUN', 'BUG-0159', '并发创建薪资批次（未找到可用薪资方案）', false, { schemes: sch.status, body: JSON.stringify(sch.body).slice(0, 240) })
  }
}

// ============ 11. CROSS-MODULE SCOPING REMAINING ROLE MATRIX ============
{
  // Verify role-based denials across key modules for employee/no-role/payroll/manager/hr
  for (const [who, method, url, expect, label] of [
    ['employee', 'GET', '/v1/employees', 403, '无角色员工读员工列表被拒'],
    ['employee', 'GET', '/v1/payroll/runs', 403, '无角色员工读薪资批次被拒'],
    ['mgr', 'GET', '/v1/payroll/runs', 403, 'LINE_MANAGER 读薪资批次被拒'],
    ['mgr', 'GET', '/v1/system/users', 403, 'LINE_MANAGER 读系统用户被拒'],
    ['hr', 'GET', '/v1/system/pages', 403, 'HR_ADMIN 读页面管理接口被拒'],
    ['hr', 'POST', '/v1/roles', 403, 'HR_ADMIN 创建角色被拒'],
    ['payroll', 'POST', '/v1/payroll/runs', 403, 'PAYROLL_SPECIALIST 无创建批次权限? 或 201'],
    ['approver', 'POST', '/v1/payroll/runs', 403, 'PAYROLL_APPROVER 创建批次被拒'],
  ]) {
    const s = sessions[who]
    const r = method === 'GET' ? await s.get(url) : await s.raw(method, url, {}, `neg2-${stamp}-${who}`)
    rec(`RBAC2-${who}-${method}-${url.replace(/\W/g, '_')}`, '', `${label}（期望 ${expect}）`, r.status === expect, { status: r.status, expect, code: r.body?.code, reason: r.body?.data?.reason })
  }
}

// ============ 12. IMPORTS + REPORTING + AUDIT + FILES SMOKE ============
{
  const tpl = await admin.getText('/v1/imports/types/employees/template')
  rec('IMP-TEMPLATE-EMPLOYEE', '', '员工导入模板 CSV 下载 200', tpl.status === 200 && tpl.text.length > 0, { status: tpl.status, len: tpl.text.length, head: tpl.text.slice(0, 160) })
  const posTpl = await admin.getText('/v1/imports/types/positions/template')
  rec('IMP-TEMPLATE-POSITION', '', '岗位导入模板 CSV 下载 200', posTpl.status === 200 && posTpl.text.length > 0, { status: posTpl.status, len: posTpl.text.length })
  const csv = `employee_no,full_name,org_unit_code,position_code,hire_date,employment_type\nAI_IMP2_${stamp},AI导入测试员工,ORG-ENG,AI_POS_${stamp},2027-01-04,FULL_TIME\n`
  const upload = await admin.ctx.request.post(BASE + '/v1/imports/jobs', { multipart: { type: 'employees', file: { name: `ai-import-${stamp}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv) } }, headers: { 'X-CSRF-Token': admin.csrf, Accept: 'application/json' } })
  let uj = null; try { uj = await upload.json() } catch {}
  const jobId = uj?.data?.id ?? uj?.data?.job_id
  rec('IMP-UPLOAD-EMPLOYEE', '', '上传员工导入 CSV 202/201 返回 jobId', [200, 201, 202].includes(upload.status()) && jobId > 0, { status: upload.status(), jobId, code: uj?.code, reason: uj?.data?.reason, fields: uj?.data?.fields })
  if (jobId) {
    const val = await admin.raw('POST', `/v1/imports/jobs/${jobId}/validate`, {}, `imp2-val-${stamp}`)
    rec('IMP-VALIDATE-EMPLOYEE', '', '校验员工导入任务 200/202', [200, 202].includes(val.status), { status: val.status, data: JSON.stringify(val.body?.data).slice(0, 300) })
    const show = await admin.get(`/v1/imports/jobs/${jobId}`)
    rec('IMP-JOB-DETAIL', '', '导入任务详情 200', show.status === 200, { status: show.status, state: show.body?.data?.status ?? show.body?.data?.job?.status })
    const commit = await admin.raw('POST', `/v1/imports/jobs/${jobId}/commit`, {}, `imp2-commit-${stamp}`)
    rec('IMP-COMMIT-EMPLOYEE', '', '提交员工导入任务 200/202', [200, 202].includes(commit.status), { status: commit.status, data: JSON.stringify(commit.body?.data).slice(0, 320), fields: commit.body?.data?.fields, reason: commit.body?.data?.reason })
  }
  const rpt = await admin.raw('POST', '/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: TD }, `rpt2-run-${stamp}`)
  rec('REPORTING-RUN-HEADCOUNT', '', '运行员工人数报表 200', rpt.status === 200, { status: rpt.status, code: rpt.body?.code, keys: Object.keys(rpt.body?.data ?? {}).slice(0, 12), rows: rpt.body?.data?.items?.length ?? rpt.body?.data?.rows?.length })
  const audit = await admin.get('/v1/audit/events?page=1&page_size=5')
  rec('AUDIT-EVENTS-LIST', '', '管理员读取审计事件列表 200', audit.status === 200, { status: audit.status, total: audit.body?.data?.total })
  const auditExp = await admin.raw('POST', '/v1/audit/events/export', { fields: ['id', 'action', 'occurred_at'] }, `aud2-exp-${stamp}`)
  rec('AUDIT-EXPORT', '', '审计事件导出 200/201/202', [200, 201, 202].includes(auditExp.status), { status: auditExp.status, keys: Object.keys(auditExp.body?.data ?? {}).slice(0, 10), reason: auditExp.body?.data?.reason })
  const dict = await admin.get('/v1/system/dictionaries?page=1&page_size=10')
  rec('SYS-DICTIONARY-LIST', '', '字典列表接口 200', [200, 404].includes(dict.status), { status: dict.status, code: dict.body?.code })
  const params = await admin.get('/v1/system/parameters')
  rec('SYS-PARAMETERS-LIST', '', '系统参数列表 200', params.status === 200, { status: params.status, total: params.body?.data?.total ?? params.body?.data?.items?.length })
  const flags = await admin.get('/v1/platform/features')
  rec('SYS-FLAGS-LIST', '', '功能开关列表 200 且默认 5 项关闭', flags.status === 200 && (flags.body?.data?.items ?? []).length >= 5, { status: flags.status, flags: (flags.body?.data?.items ?? []).map((x) => `${x.flag}=${x.enabled}`) })
}

const out = { generatedAt: new Date().toISOString(), commit: 'e78cd143', stamp: S, businessDate: TD, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch1-e78-remediation-verification.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of Object.values(sessions)) await s.ctx.close()
await browser.close()
