import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const TD = '2026-12-16'
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 650)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 220) } }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
const lr = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: 'demo.admin', password: process.env.ADMIN_PASSWORD } })
const lj = await lr.json(); const csrf = lj.data?.csrf_token
const call = async (method, url, data, key) => { const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf }; if (data !== undefined) headers['Content-Type'] = 'application/json'; if (key) headers['Idempotency-Key'] = key; const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined }); let b = null; try { b = await rr.json() } catch {}; return { status: rr.status(), body: b } }
const uname = `ai_bug0148_${stamp}`.toLowerCase()
const pw = '' + (process.env.AI_BUG0148_PASSWORD ?? 'REDACTED_AT_REST') + ''
const u = await call('POST', '/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI BUG0148 用户', password: pw, reason: 'AI测试 BUG0148 复现' }, `b148-u-${stamp}`)
const uid = u.body?.data?.id
rec('BUG0148-USER-CREATE', '', '创建全新合成用户 201', u.status === 201 && uid > 0, { status: u.status, uid, rowsAfterCreate: sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid};`) })
async function bindings() { const r = await call('GET', `/v1/users/${uid}/role-bindings`); return { r, d: r.body?.data ?? {} } }
const before = await bindings()
rec('BUG0148-PRE-STATE', '', '新用户 role-bindings 首读 expected_version/catalog_version 正常', before.r.status === 200, { expected: before.d.expected_version, catalog: before.d.catalog_version, current: before.d.current?.length })
// First bind
const b1 = await call('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: before.d.expected_version, catalog_version: before.d.catalog_version, bindings: [{ role_code: 'AUDITOR', valid_from: TD, valid_to: '2027-01-14' }], reason: 'AI测试BUG0148第一次绑定' }, `b148-b1-${stamp}`)
const rows1 = sql(`SELECT GROUP_CONCAT(CONCAT(id,':',role_code,':',state,':v',auth_version,':',binding_key) ORDER BY id SEPARATOR ' || ') FROM user_roles WHERE user_id=${uid};`)
const user1 = sql(`SELECT CONCAT(auth_version,'|',row_version) FROM users WHERE id=${uid};`)
rec('BUG0148-FIRST-BIND-ROWS', 'BUG-0148', '第一次绑定 AUDITOR 后检查 user_roles 实际行数（应 1 行 ACTIVE）', b1.status === 200 && sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid};`) === '1', { bindStatus: b1.status, authVersion: b1.body?.data?.auth_version, userAuthVersionRowVersion: user1, rows: rows1, rowCount: sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid};`) })
// Re-read current binding, then resend same binding_id (idempotent semantics per UI would not send binding_id? test both)
const after1 = await bindings()
const cur = after1.d.current ?? []
const curId = cur[0]?.binding_id ?? cur[0]?.binding_key
rec('BUG0148-LIST-AFTER-BIND', '', '绑定后角色列表 current 返回 1 条且含 binding_id', cur.length === 1 && !!curId, { currentCount: cur.length, bindingId: curId, allDbRows: sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid};`) })
// Second bind: replace with same role/date WITHOUT binding_id (normal "save current state" payload)
const b2 = await call('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: after1.d.expected_version, catalog_version: after1.d.catalog_version, bindings: [{ role_code: 'AUDITOR', valid_from: TD, valid_to: '2027-01-14' }], reason: 'AI测试BUG0148再次保存相同绑定' }, `b148-b2-${stamp}`)
const rows2 = sql(`SELECT GROUP_CONCAT(CONCAT(id,':',role_code,':',state,':v',auth_version,':',binding_key) ORDER BY id SEPARATOR ' || ') FROM user_roles WHERE user_id=${uid};`)
const active2 = sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid} AND state='ACTIVE' AND revoked_at IS NULL;`)
rec('BUG0148-REPEAT-BIND-ACCUMULATES', 'BUG-0148', '重复保存相同角色绑定后 user_roles 应仅 1 条 ACTIVE，实际行数检查', b2.status === 200 && active2 === '1', { bindStatus: b2.status, authVersionAfter: b2.body?.data?.auth_version, activeRows: active2, allRows: rows2, currentApi: (await bindings()).d.current?.map((x) => ({ id: x.id, binding_id: x.binding_id ?? x.binding_key, auth_version: x.auth_version, state: x.state })) })
// Third: clear all bindings
const after2 = await bindings()
const b3 = await call('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: after2.d.expected_version, catalog_version: after2.d.catalog_version, bindings: [], reason: 'AI测试BUG0148清空绑定' }, `b148-b3-${stamp}`)
const rows3 = sql(`SELECT GROUP_CONCAT(CONCAT(id,':',role_code,':',state,':v',auth_version,':',IFNULL(revoked_at,'NULL')) ORDER BY id SEPARATOR ' || ') FROM user_roles WHERE user_id=${uid};`)
const active3 = sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid} AND state='ACTIVE' AND revoked_at IS NULL;`)
rec('BUG0148-REVOKE-LEAVES-ACTIVE', 'BUG-0148', '清空全部角色绑定后 user_roles 无 ACTIVE 行（revoked_at 非空/state REVOKED）', b3.status === 200 && active3 === '0', { bindStatus: b3.status, activeRows: active3, allRows: rows3, currentApi: (await bindings()).d.current?.length, historyApi: (await bindings()).d.history?.length, userAuthVersionState: sql(`SELECT CONCAT(auth_version,'|',status) FROM users WHERE id=${uid};`) })
// Custom role delete block: create role, bind, unbind, delete
const roleCode = `AI_BUG0148_ROLE_${stamp}`.toUpperCase()
const rc = await call('POST', '/v1/roles', { code: roleCode, name: 'AI BUG0148 角色', purpose: '验证悬空 ACTIVE 行阻塞角色删除', kind: 'TEMPORARY', expires_at: '2027-01-14' }, `b148-rc-${stamp}`)
const snapA = await call('GET', `/v1/roles/${roleCode}/authorization`)
const auth = await call('PUT', `/v1/roles/${roleCode}/authorization`, { expected_version: snapA.body?.data?.version ?? 1, catalog_version: snapA.body?.data?.catalog_version ?? 1, pages: ['dashboard'], capabilities: [{ capability: 'reporting.dashboard.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: 'company', field_profile: 'P1_INTERNAL' }], ui_permissions: [], reason: 'AI测试BUG0148角色授权' }, `b148-ra-${stamp}`)
const stA = await bindings()
const bc = await call('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: stA.d.expected_version, catalog_version: stA.d.catalog_version, bindings: [{ role_code: roleCode, valid_from: TD, valid_to: '2027-01-14' }], reason: 'AI测试BUG0148绑定自定义角色' }, `b148-bc-${stamp}`)
const stB = await bindings()
const bun = await call('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: stB.d.expected_version, catalog_version: stB.d.catalog_version, bindings: [], reason: 'AI测试BUG0148解绑自定义角色' }, `b148-bun-${stamp}`)
const activeCustom = sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid} AND role_code='${roleCode}' AND state='ACTIVE' AND revoked_at IS NULL;`)
const del = await call('DELETE', `/v1/roles/${roleCode}`, undefined, `b148-rd-${stamp}`)
rec('BUG0148-ROLE-IN-USE-FALSE-HOLDER', 'BUG-0148', '解绑后 API current=0，但自定义角色删除仍 409 ROLE_IN_USE（holders>0）', del.status === 409 && (await bindings()).d.current?.length === 0 && activeCustom !== '0', { roleCreate: rc.status, authSave: auth.status, bind: bc.status, unbind: bun.status, currentApiAfterUnbind: (await bindings()).d.current?.length, activeDbRowsForCustomRole: activeCustom, deleteStatus: del.status, deleteReason: del.body?.data?.reason, holders: del.body?.data?.holders, dbRows: sql(`SELECT GROUP_CONCAT(CONCAT(id,':',state,':v',auth_version,':',IFNULL(revoked_at,'NULL')) ORDER BY id SEPARATOR ' || ') FROM user_roles WHERE user_id=${uid} AND role_code='${roleCode}';`) })
// cleanup disable user
const dis = await call('POST', `/v1/users/${uid}/disable`, { reason: 'AI测试BUG0148清理停用' }, `b148-dis-${stamp}`)
rec('BUG0148-CLEANUP', '', '停用合成用户', dis.status === 200, { status: dis.status, uid, roleCode })

const out = { generatedAt: new Date().toISOString(), stamp, uid, roleCode, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'BUG-0148-role-binding-clean-repro.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
await ctx.close(); await browser.close()

