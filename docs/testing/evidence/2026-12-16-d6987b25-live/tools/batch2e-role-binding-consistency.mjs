import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_ROLEBUG_${stamp}`
const TD = '2026-12-16'
const MAX_TO = '2027-01-14'
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 600)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 220) } }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ADMIN_PW = process.env.ADMIN_PASSWORD

async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  const r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  const j = await r.json().catch(() => ({}))
  const csrf = j.data?.csrf_token
  return {
    ctx, loginStatus: r.status(), csrf,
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
const uname = `ai_rolebug_${stamp}`.toLowerCase()
const u = await admin.raw('POST', '/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI角色绑定复现用户', password: 'AiTest!Passw0rd-V25', reason: 'AI测试角色绑定复现' }, `rb-u-${stamp}`)
const uid = u.body?.data?.id
async function snap() { const r = await admin.get(`/v1/users/${uid}/role-bindings`); const d = r.body?.data ?? {}; return { exp: d.expected_version ?? 1, cat: d.catalog_version ?? 1, current: d.current, raw: d } }
async function put(bindings, reason, extra = {}) { const s = await snap(); return { s, r: await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: s.exp, catalog_version: s.cat, bindings, reason, ...extra }, `rb-b-${Math.random().toString(16).slice(2)}`) } }

// Step 1: initial bind AUDITOR
const s0 = await snap()
const b1 = await put([{ role_code: 'AUDITOR', valid_from: TD, valid_to: MAX_TO }], 'AI复现：初次绑定')
rec('ROLEBUG-STEP1-INITIAL-BIND', '', '初次绑定 AUDITOR 成功 200', b1.r.status === 200, { status: b1.r.status, currentAfter: (await snap()).current?.length, dbActiveRows: sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid} AND role_code='AUDITOR' AND state='ACTIVE' AND revoked_at IS NULL;`) })

// Step 2: read current binding id from API, resend with same binding_id (proper update/replace semantics)
const after1 = await snap()
const currB1 = after1.current?.[0]
const bindingKey1 = currB1?.binding_id ?? currB1?.binding_key ?? currB1?.id ?? null
rec('ROLEBUG-READ-CURRENT-BINDING', '', '角色绑定列表返回当前绑定及其 binding_id', !!bindingKey1, { current: after1.current, keys: Object.keys(after1.raw) })

const b2 = await put([{ binding_id: bindingKey1, role_code: 'AUDITOR', valid_from: TD, valid_to: MAX_TO }], 'AI复现：同一 binding_id 再次保存')
rec('ROLEBUG-STEP2-RESEND-SAME-BINDING', '', '使用已有 binding_id 原样再次保存当前绑定成功 200，且 ACTIVE 行数保持 1', b2.r.status === 200 && sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid} AND role_code='AUDITOR' AND state='ACTIVE' AND revoked_at IS NULL;`) === '1', {
  status: b2.r.status, code: b2.r.body?.code, reason: b2.r.body?.data?.reason, fields: b2.r.body?.data?.fields,
  dbActiveRows: sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid} AND role_code='AUDITOR' AND state='ACTIVE' AND revoked_at IS NULL;`),
  dbAll: sql(`SELECT CONCAT(id,':',state,':',revoked_at) FROM user_roles WHERE user_id=${uid} AND role_code='AUDITOR' ORDER BY id;`),
})

// Step 3: what does API current list show now?
const after2 = await snap()
rec('ROLEBUG-CURRENT-LIST-CONSISTENCY', '', '角色绑定列表当前项与实际有效绑定一致（无重复）', (after2.current?.length ?? 0) === 1, { currentCount: after2.current?.length, current: after2.current, dbActiveRows: sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid} AND role_code='AUDITOR' AND state='ACTIVE' AND revoked_at IS NULL;`) })

// Step 4: revoke all by sending empty bindings
const b3 = await put([], 'AI复现：全部解绑')
const after3 = await snap()
rec('ROLEBUG-STEP4-REVOKE-ALL', '', '发送空 bindings 清空全部当前角色成功 200，数据库与 API 均无 ACTIVE', b3.r.status === 200 && (after3.current?.length ?? 0) === 0 && sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid} AND state='ACTIVE' AND revoked_at IS NULL;`) === '0', {
  status: b3.r.status, currentAfter: after3.current?.length, dbActive: sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid} AND state='ACTIVE' AND revoked_at IS NULL;`),
  dbStates: sql(`SELECT GROUP_CONCAT(CONCAT(id,':',state,':',IFNULL(revoked_at,'NULL'))) FROM user_roles WHERE user_id=${uid};`),
})
const sessAfter = await login(uname, 'AiTest!Passw0rd-V25')
const permAfter = await sessAfter.get('/v1/me/permissions')
rec('ROLEBUG-STEP4-SESSION-REVOKED', '', '解绑后旧/重新登录均无角色权限', (permAfter.body?.data?.roles ?? []).length === 0, { roles: permAfter.body?.data?.roles, pages: (permAfter.body?.data?.pages ?? []).length })

// Step 5: custom role delete after revoke - minimal reproduction
const roleCode = `AI_RB_ROLE_${stamp}`.toUpperCase()
const rc = await admin.raw('POST', '/v1/roles', { code: roleCode, name: 'AI清理测试角色', purpose: '复现解绑后角色仍报 ROLE_IN_USE 的行为', kind: 'TEMPORARY', expires_at: MAX_TO }, `rb-rc-${stamp}`)
const snapA = await admin.get(`/v1/roles/${roleCode}/authorization`)
const authS = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: snapA.body?.data?.version ?? 1, catalog_version: snapA.body?.data?.catalog_version ?? 1, pages: ['dashboard'],
  capabilities: [{ capability: 'reporting.dashboard.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: 'company', field_profile: 'P1_INTERNAL' }], ui_permissions: [], reason: 'AI复现角色授权',
}, `rb-ra-${stamp}`)
const bindC = await put([{ role_code: roleCode, valid_from: TD, valid_to: MAX_TO }], 'AI复现绑定自建角色')
rec('ROLEBUG-STEP5-BIND-CUSTOM', '', '绑定自建角色成功 200，API 显示 1 条当前绑定', bindC.r.status === 200 && (await snap()).current?.length === 1, { status: bindC.r.status, current: (await snap()).current })
const unC = await put([], 'AI复现解绑自建角色')
rec('ROLEBUG-STEP5-UNBIND-CUSTOM', '', '空 bindings 解绑自建角色成功 200，user_roles 无 ACTIVE 行', unC.r.status === 200 && sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid} AND role_code='${roleCode}' AND state='ACTIVE' AND revoked_at IS NULL;`) === '0', {
  status: unC.r.status, dbActive: sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid} AND role_code='${roleCode}' AND state='ACTIVE' AND revoked_at IS NULL;`), currentApi: (await snap()).current,
})
const delRole = await admin.raw('DELETE', `/v1/roles/${roleCode}`, undefined, `rb-rd-${stamp}`)
rec('ROLEBUG-STEP5-DELETE-ROLE', '', '无当前 ACTIVE 绑定后删除自建角色成功（200/204）', [200, 204].includes(delRole.status), {
  status: delRole.status, code: delRole.body?.code, reason: delRole.body?.data?.reason, holders: delRole.body?.data?.holders,
  activeRows: sql(`SELECT COUNT(*) FROM user_roles WHERE role_code='${roleCode}' AND state='ACTIVE' AND revoked_at IS NULL;`),
  allRows: sql(`SELECT GROUP_CONCAT(CONCAT(user_id,':',state,':',DATE(valid_from),':',DATE(valid_to),':',IFNULL(revoked_at,'NULL'))) FROM user_roles WHERE role_code='${roleCode}';`),
})

// Step 6: print snapshot of all rows for this user
const finalStates = sql(`SELECT GROUP_CONCAT(CONCAT(r.role_code,':',ur.state,':',IFNULL(ur.revoked_at,'NULL')) SEPARATOR ' || ') FROM user_roles ur JOIN roles r ON r.code=ur.role_code WHERE ur.user_id=${uid};`)
rec('ROLEBUG-FINAL-DB-STATE', '', '记录测试用户全部角色绑定最终状态', true, { finalStates, expectedVersion: (await snap()).exp })

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp: S, uid, roleCode, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch2e-role-binding-consistency.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
await admin.ctx.close(); await sessAfter.ctx.close(); await browser.close()
