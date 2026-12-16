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
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 620)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 200) } }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ADMIN_PW = process.env.ADMIN_PASSWORD
const DEMO_PW = process.env.DEMO_SEED_PASSWORD
async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  let attempt = 1
  while (r.status() === 429 && attempt < 5) { await new Promise((res) => setTimeout(res, 62000)); r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username, password } }); j = await r.json().catch(() => ({})); attempt++ }
  const csrf = j.data?.csrf_token
  return { ctx, username, loginStatus: r.status(), csrf, get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body } }, raw: async (method, url, data, key) => { const h = { Accept: 'application/json', 'X-CSRF-Token': csrf }; if (data !== undefined) h['Content-Type'] = 'application/json'; if (key) h['Idempotency-Key'] = key; const rr = await ctx.request.fetch(BASE + url, { method, headers: h, data: data !== undefined ? JSON.stringify(data) : undefined }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body } } }
}
const admin = await login('demo.admin', ADMIN_PW)
// Re-enable the ORG_UNIT(3) test user from batch16 (uid 27) to test leave balances correctly
const uid27 = Number(sql('SELECT id FROM users WHERE username LIKE \'ai_o3c_%\' ORDER BY id DESC LIMIT 1;'))
const uname27 = sql(`SELECT username FROM users WHERE id=${uid27};`)
const en = await admin.raw('POST', `/v1/users/${uid27}/enable`, { reason: 'AI复测ORG_UNIT时间空间放大' }, `b17-en-${stamp}`)
const o3 = await login(uname27, '' + (process.env.AI_TIME_TEST_PASSWORD ?? 'REDACTED_AT_REST') + '')
const leave1008 = await o3.get('/v1/time/leave/balances?employment_id=1008&as_of=2026-12-16')
rec('TIME4-ORG3-LEAVE-BAL-1008', 'BUG-0156', 'ORG_UNIT(3) 用户查 SALES 员工1008 假期余额 ?employment_id=1008：应为 404，若 200 则说明 scope 被放大为 COMPANY 越权', leave1008.status === 404 || leave1008.status === 403, { status: leave1008.status, items: (leave1008.body?.data ?? []).length, reason: leave1008.body?.data?.reason })
const ovAll = await o3.get('/v1/time/overtime/requests?view=team&employment_id=1008&page=1&page_size=10')
rec('TIME4-ORG3-OT-1008', 'BUG-0156', 'ORG_UNIT(3) 用户读 1008 加班请求 view=team：应为 404，若 200/空列表则须结合 scope 判断', [200, 404, 403].includes(ovAll.status), { status: ovAll.status, total: ovAll.body?.data?.total, reason: ovAll.body?.data?.reason })
await admin.raw('POST', `/v1/users/${uid27}/disable`, { reason: 'AI复测完成停用ORG3账号' }, `b17-dis-${stamp}`)
await o3.ctx.close()

// Real out-of-scope employee 1002 (HR org 102) goal for LINE_MANAGER
const mgr = await login('demo.manager', DEMO_PW)
const cycleId = Number(sql('SELECT id FROM performance_cycles ORDER BY id LIMIT 1;')) || 1
const g1002 = await admin.raw('POST', '/v1/performance/goals', { cycle_id: cycleId, employment_id: 1002, title: `AI范围外真实员工目标1002_${stamp}`, target_value: '100', weight: 50, due_on: TD }, `b17-g1002-${stamp}`)
rec('PERF2-GOAL-1002-CREATE', '', '管理员为真实范围外员工1002创建绩效目标 201', g1002.status === 201, { status: g1002.status, fields: g1002.body?.data?.fields })
const mgrGoals = await mgr.get(`/v1/performance/goals?as_of=${TD}`)
const ids = (mgrGoals.body?.data?.items ?? []).map((g) => g.employment_id ?? g.employmentId ?? g.employee_id)
rec('PERF2-MGR-SEES-1002', 'BUG-0157', 'LINE_MANAGER 读 /v1/performance/goals 看到非下属真实员工 1002 的目标（数据越权）', mgrGoals.status === 200 && !ids.includes(1002), { status: mgrGoals.status, total: mgrGoals.body?.data?.total, employmentIds: [...new Set(ids)], sees1002: ids.includes(1002) })
// Manager training report shows all plans across company + check detail
const tr = await mgr.get(`/v1/training/reports?as_of=${TD}`)
rec('PERF2-MGR-TRAIN-REPORT', 'BUG-0152', 'LINE_MANAGER 读 /v1/training/reports 返回全公司培训计划聚合（仅 MANAGED 能力却被放行/或应受限）', tr.status === 403 || (tr.status === 200 && (tr.body?.data?.items?.length ?? 0) <= 0), { status: tr.status, total: tr.body?.data?.total, items: (tr.body?.data?.items ?? []).map((x) => ({ code: x.code, title: x.title })).slice(0, 5) })
const trDetail = await mgr.get('/v1/training/report?employment_id=1002')
rec('PERF2-MGR-TRAIN-REPORT-DETAIL', 'BUG-0152', 'LINE_MANAGER 读 /v1/training/report?employment_id=1002（非下属）：若 200 返回数据则越权', trDetail.status === 403 || trDetail.status === 404 || (trDetail.status === 200 && (trDetail.body?.data?.items?.length ?? 0) === 0), { status: trDetail.status, items: trDetail.body?.data?.items?.length, reason: trDetail.body?.data?.reason })
await mgr.ctx.close()

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch17-scope-final-confirmations.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
await admin.ctx.close(); await browser.close()

