import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 540)) }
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
  return { ctx, username, loginStatus: r.status(), csrf, get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body } }, raw: async (method, url, data, key) => { const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf }; if (data !== undefined) headers['Content-Type'] = 'application/json'; if (key) headers['Idempotency-Key'] = key; const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body, replayed: rr.headers()['idempotency-replayed'] ?? null } } }
}
const admin = await login('demo.admin', ADMIN_PW)
const hr = await login('demo.hr', DEMO_PW)
const publisher = await login('demo.payroll.publisher', DEMO_PW)

// ===== 1. Create synthetic fourth payroll approver/publisher for SoD-compliant publish =====
const uname = `ai_pay_pub2_${stamp}`.toLowerCase()
const pw = 'AiPay!Pub-2026-Synthetic'
const u = await admin.raw('POST', '/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI独立发布人', password: pw, reason: 'AI全量测试创建独立发布人' }, `pp-u-${stamp}`)
const uid = u.body?.data?.id
rec('PAYSOD-CREATE-PUBLISHER-USER', '', '创建独立合成发布人账号 201', u.status === 201 && uid > 0, { status: u.status, id: uid })
let bindOk = false
if (uid) {
  const st = await admin.get(`/v1/users/${uid}/role-bindings`)
  const d = st.body?.data ?? {}
  const bind = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: d.expected_version ?? 1, catalog_version: d.catalog_version ?? 1, bindings: [{ role_code: 'PAYROLL_APPROVER', valid_from: '2026-12-16', valid_to: '2027-01-14' }], reason: 'AI全量测试绑定薪资审批人角色' }, `pp-b-${stamp}`)
  bindOk = bind.status === 200
  rec('PAYSOD-BIND-PUBLISHER-ROLE', '', '为独立发布人绑定 PAYROLL_APPROVER 角色（窗口内）200', bindOk, { status: bind.status, fields: bind.body?.data?.fields, reason: bind.body?.data?.reason })
}
const pub2 = await login(uname, pw)
rec('PAYSOD-PUBLISHER-LOGIN', '', '独立发布人登录成功', pub2.loginStatus === 200, { status: pub2.loginStatus })
const mem1 = await admin.raw('POST', '/v1/payroll/runs/1/members', { user_id: uid, member_role: 'PUBLISHER', reason: 'AI全量测试独立发布成员授权' }, `pp-m1-${stamp}`)
const mem2 = await admin.raw('POST', '/v1/payroll/runs/1/members', { user_id: uid, member_role: 'DISBURSER', reason: 'AI全量测试独立发放成员授权' }, `pp-m2-${stamp}`)
rec('PAYSOD-ASSIGN-RUN-MEMBER', '', '为独立发布人分配批次1 PUBLISHER + DISBURSER 成员 201', mem1.status === 201 && mem2.status === 201, { pubStatus: mem1.status, disStatus: mem2.status, reason: mem1.body?.data?.reason })
// publish by independent publisher user
const pubRes = await pub2.raw('POST', '/v1/payroll/runs/1/publish', {}, `pp-pub-${stamp}`)
rec('PAYSOD-PUBLISH', '', '独立发布人发布批次1 200', pubRes.status === 200, { status: pubRes.status, state: pubRes.body?.data?.state, reason: pubRes.body?.data?.reason, fields: pubRes.body?.data?.fields })
if (pubRes.status === 200) {
  // mark-paid requires reference/manual confirmation
  const paid = await pub2.raw('POST', '/v1/payroll/runs/1/mark-paid', { reference: 'AI-BANK-REF-002', manual_confirmation_reason: 'AI测试独立发放人工确认理由超过十字' }, `pp-paid-${stamp}`)
  rec('PAYSOD-MARK-PAID', '', '标记发放 PAID 200', paid.status === 200, { status: paid.status, state: paid.body?.data?.state, reason: paid.body?.data?.reason })
  const close = await pub2.raw('POST', '/v1/payroll/runs/1/close', {}, `pp-close-${stamp}`)
  rec('PAYSOD-CLOSE', '', '关账 CLOSED 200', close.status === 200, { status: close.status, state: close.body?.data?.state, reason: close.body?.data?.reason })
  const recon = await admin.get('/v1/payroll/runs/1/reconciliation')
  rec('PAYSOD-RECON', '', '对账接口 200', recon.status === 200, { status: recon.status, data: JSON.stringify(recon.body?.data).slice(0, 200) })
  for (const [kind, url] of [['BANK', '/v1/payroll/runs/1/exports/bank'], ['TAX', '/v1/payroll/runs/1/exports/tax']]) {
    const r = await admin.get(url)
    rec(`PAYSOD-${kind}-EXPORT`, 'BUG-0022', `已关闭批次 ${kind} 导出 200 不 500`, r.status === 200, { status: r.status })
  }
  const pslips = await admin.get('/v1/payroll/management/payslips?run_id=1')
  rec('PAYSOD-PAYSLIPS', '', '工资条管理列表 200 含 18 条', pslips.status === 200 && Number(pslips.body?.data?.total) === 18, { status: pslips.status, total: pslips.body?.data?.total })
  const dbState = sql(`SELECT CONCAT(status,'|',payslip_status,'|',disbursement_status,'|',gross_cents,'|',net_cents) FROM payroll_runs WHERE id=1;`)
  rec('PAYSOD-DB-CLOSED', '', 'DB 状态 CLOSED/PUBLISHED/REGISTERED 且 gross=20220000 net=16746120', dbState === 'CLOSED|PUBLISHED|REGISTERED|20220000|16746120', { row: dbState })
  const recalc = await admin.raw('POST', '/v1/payroll/runs/1/calculate', {}, `pp-recalc-${stamp}`)
  rec('PAYSOD-CLOSED-IMMUTABLE', '', '已关闭批次重新计算被 409 拒绝', recalc.status === 409, { status: recalc.status, reason: recalc.body?.data?.reason })
}

// ===== 2. Training checkin via session route + complete with completion_result =====
const chkIn = await admin.raw('POST', '/v1/training/sessions/1/checkins', { employment_id: 2, direction: 'IN', checked_at: '2026-12-23T01:00:00Z' }, `tr2-in-${stamp}`)
rec('TRAIN3-CHECKIN-IN', '', '通过 /training/sessions/1/checkins 签到 200/201', [200, 201].includes(chkIn.status), { status: chkIn.status, fields: chkIn.body?.data?.fields, reason: chkIn.body?.data?.reason, body: JSON.stringify(chkIn.body?.data).slice(0, 240) })
const chkOut = await admin.raw('POST', '/v1/training/sessions/1/checkins', { employment_id: 2, direction: 'OUT', checked_at: '2026-12-23T03:00:00Z' }, `tr2-out-${stamp}`)
rec('TRAIN3-CHECKOUT', '', '通过 /training/sessions/1/checkins 签退 200/201', [200, 201].includes(chkOut.status), { status: chkOut.status, fields: chkOut.body?.data?.fields, reason: chkOut.body?.data?.reason })
const comp = await admin.raw('POST', '/v1/training/enrollments/1/complete', { completion_result: 'PASS', completed_at: '2026-12-23T03:10:00Z' }, `tr2-comp-${stamp}`)
rec('TRAIN3-COMPLETE', '', '培训完成 200/201（completion_result=PASS）', [200, 201].includes(comp.status), { status: comp.status, fields: comp.body?.data?.fields, reason: comp.body?.data?.reason, body: JSON.stringify(comp.body?.data).slice(0, 260) })
const trainReport = await admin.get('/v1/training/reports?as_of=2026-12-16')
rec('TRAIN3-REPORT', '', '培训报表 200', trainReport.status === 200, { status: trainReport.status })

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch5e-payroll-sod-close-training.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, hr, publisher, pub2]) await s.ctx.close()
await browser.close()
