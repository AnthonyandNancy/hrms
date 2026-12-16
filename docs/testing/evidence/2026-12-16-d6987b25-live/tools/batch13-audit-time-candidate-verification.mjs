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
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 600)) }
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
const mgr = await login('demo.manager', DEMO_PW)

// ===== A. RECRUITER export route COMPANY mismatch (audit candidate 3) =====
// Create a RECRUITER user bound to ORG_UNIT nested role? Use existing recruiter user 16 but disabled -> enable it and login (pw from batch10: ' + (process.env.AI_ROLE_TEST_PASSWORD ?? 'REDACTED_AT_REST') + ')
const recEnable = await admin.raw('POST', '/v1/users/16/enable', { reason: 'AI审计复测启用招聘专员账号' }, `b13-en16-${stamp}`)
const recruiter = await login('ai_role_recruiter_20261216065652', '' + (process.env.AI_ROLE_TEST_PASSWORD ?? 'REDACTED_AT_REST') + '')
rec('AUD-RECRUITER-ENABLE-LOGIN', '', '启用并登录 RECRUITER 合成账号', recEnable.status === 200 && recruiter.loginStatus === 200, { enable: recEnable.status, login: recruiter.loginStatus })
const reqList = await recruiter.get('/v1/recruitment/requisitions?page=1&page_size=20')
const reqExport = await recruiter.raw('GET', '/v1/recruitment/requisitions/export?status=APPROVED', undefined, `b13-recexp-${stamp}`)
rec('AUD-RECRUITER-REQ-LIST', '', 'RECRUITER 可读招聘需求列表 200', reqList.status === 200, { status: reqList.status, total: reqList.body?.data?.total })
rec('AUD-RECRUITER-REQ-EXPORT', 'BUG-0151?', 'RECRUITER（role template 授予 ORG_UNIT export）导出招聘需求应 200 CSV，实际路由硬编码 COMPANY', reqExport.status === 200, { status: reqExport.status, code: reqExport.body?.code, reason: reqExport.body?.data?.reason, capability: reqExport.body?.data?.capability, anchor: reqExport.body?.data?.anchor_type })
// also test recruiter can create a requisition to see whether ORG_UNIT anchor route works there (api.php 1186 vs 1192)
const reqCreate = await recruiter.raw('POST', '/v1/recruitment/requisitions', { title: `AI招聘专员需求_${stamp}`, org_unit_id: 1, headcount: 1, employment_type: 'FULL_TIME', reason: 'AI审计复测RECRUITER创建需求' }, `b13-reccreate-${stamp}`)
rec('AUD-RECRUITER-REQ-CREATE', '', 'RECRUITER 创建招聘需求请求结果（验证 ORG_UNIT 路由能力）', [200, 201, 403, 422].includes(reqCreate.status), { status: reqCreate.status, reason: reqCreate.body?.data?.reason, fields: reqCreate.body?.data?.fields })
await admin.raw('POST', '/v1/users/16/disable', { reason: 'AI审计复测停用招聘专员账号' }, `b13-dis16-${stamp}`)
await recruiter.ctx.close()

// ===== B. LINE_MANAGER performance/training scope leaks (audit candidate 2/4) =====
const goals = await mgr.get(`/v1/performance/goals?as_of=${TD}`)
rec('AUD-MGR-PERF-GOALS', 'BUG-0152?', 'LINE_MANAGER 读取绩效目标列表（检查是否仅下属）', goals.status === 200, { status: goals.status, total: goals.body?.data?.total, itemsCount: goals.body?.data?.items?.length, first: JSON.stringify(goals.body?.data?.items?.[0] ?? {}).slice(0, 220) })
const fb = await mgr.get(`/v1/performance/feedback?as_of=${TD}`)
rec('AUD-MGR-PERF-FEEDBACK', '', 'LINE_MANAGER 读取绩效反馈列表', fb.status === 200, { status: fb.status, total: fb.body?.data?.total, items: fb.body?.data?.items?.length })
const cal = await mgr.get(`/v1/performance/calibration?as_of=${TD}`)
rec('AUD-MGR-PERF-CALIBRATION', '', 'LINE_MANAGER 读取绩效校准列表', cal.status === 200, { status: cal.status, total: cal.body?.data?.total, items: cal.body?.data?.items?.length })
const prep = await mgr.get(`/v1/performance/reports?as_of=${TD}`)
rec('AUD-MGR-PERF-REPORTS', '', 'LINE_MANAGER 读取绩效报表（是否全公司聚合）', prep.status === 200, { status: prep.status, dataKeys: Object.keys(prep.body?.data ?? {}), total: prep.body?.data?.total, sample: JSON.stringify(prep.body?.data).slice(0, 280) })
const trpt = await mgr.get(`/v1/training/reports?as_of=${TD}`)
rec('AUD-MGR-TRAIN-REPORTS', 'BUG-0152?', 'LINE_MANAGER（仅 MANAGED 培训报表能力）读取培训报表是否被 403 或泄露全公司', trpt.status === 403, { status: trpt.status, total: trpt.body?.data?.total, keys: Object.keys(trpt.body?.data ?? {}), sample: JSON.stringify(trpt.body?.data).slice(0, 240) })
const tfbList = await mgr.get(`/v1/training/feedback?as_of=${TD}`)
rec('AUD-MGR-TRAIN-FEEDBACK-LIST', 'BUG-0153?', 'LINE_MANAGER（MANAGED training.feedback.manage）读取培训反馈应可用，路由硬编码 COMPANY 导致 403', tfbList.status === 200, { status: tfbList.status, reason: tfbList.body?.data?.reason, capability: tfbList.body?.data?.capability, anchor: tfbList.body?.data?.anchor_type })
const trec = await mgr.get(`/v1/training/records?as_of=${TD}`)
rec('AUD-MGR-TRAIN-RECORDS', '', 'LINE_MANAGER 读取培训记录', [200, 403].includes(trec.status), { status: trec.status, reason: trec.body?.data?.reason, total: trec.body?.data?.total })

// ===== C. Invalid month validation at attendance closings/recalc =====
for (const m of ['2026-13', '2026-00']) {
  const cl = await admin.raw('POST', '/v1/time/attendance/closings', { month: m }, `b13-close-${m}-${stamp}`)
  rec(`AUD-CLOSING-INVALID-${m}`, 'BUG-0154?', `考勤关账非法月份 ${m} 应 422 且不写库`, cl.status === 422, { status: cl.status, fields: cl.body?.data?.fields, reason: cl.body?.data?.reason, code: cl.body?.code })
  const rc = await admin.raw('POST', '/v1/time/attendance/recalculate', { month: m, employment_id: 1 }, `b13-recalc-${m}-${stamp}`)
  rec(`AUD-RECALC-INVALID-${m}`, '', `考勤重算非法月份 ${m} 应 422`, rc.status === 422, { status: rc.status, fields: rc.body?.data?.fields, reason: rc.body?.data?.reason })
}
const badClosingsDb = sql('SELECT COUNT(*) FROM attendance_period_closures WHERE month IN (\'2026-13\',\'2026-00\');')
rec('AUD-INVALID-MONTH-DB', '', '非法月份未落入 attendance_period_closures', badClosingsDb === '0', { dbCount: badClosingsDb, closures: sql('SELECT id,month,status FROM attendance_period_closures ORDER BY id DESC LIMIT 5;') })

// ===== D. Travel dedicated approve anchor for HR_ADMIN =====
const trip = await admin.raw('POST', '/v1/travel/requests', { employment_id: 2, from_date: '2026-12-24', to_date: '2026-12-25', destination: 'AI审计出差地', purpose: 'AI审计差旅审批锚点验证' }, `b13-trip-${stamp}`)
const tripId = trip.body?.data?.travel_id ?? trip.body?.data?.id
rec('AUD-TRAVEL-CREATE', '', '管理员创建差旅申请 201（用于审批锚点验证）', trip.status === 201 && tripId > 0, { status: trip.status, tripId, reason: trip.body?.data?.reason })
if (tripId) {
  // HR (user 2) should be able to approve company travel per time.travel.approve COMPANY grant
  const hr = await login('demo.hr', DEMO_PW)
  const hrapp = await hr.raw('POST', `/v1/travel/requests/${tripId}/approve`, { decision: 'APPROVE', comment: 'AI测试HR审批差旅' }, `b13-trapp-${stamp}`)
  rec('AUD-TRAVEL-HR-APPROVE', 'BUG-0155?', 'HR_ADMIN（COMPANY time.travel.approve）调用专用差旅审批端点是否 200 或被 MANAGED 锚点 403', hrapp.status === 200, { status: hrapp.status, code: hrapp.body?.code, reason: hrapp.body?.data?.reason, capability: hrapp.body?.data?.capability, anchor: hrapp.body?.data?.anchor_type })
  await hr.ctx.close()
}

// ===== E. Feature flags not enforced (historical BUG-0097) =====
const flags = await admin.get('/v1/platform/features')
const fl = flags.body?.data ?? flags.body ?? {}
const payrollFlag = fl.payroll_enabled ?? fl.flags?.payroll_enabled
// With payroll flag false, call payroll runs list as admin
const payRuns = await admin.get('/v1/payroll/runs?page=1&page_size=5')
rec('AUD-BUG0097-FEATURE-FLAGS', 'BUG-0097', '功能开关 payroll_enabled=false 时 /v1/payroll/runs 仍可读（历史缺陷残留）', payRuns.status === 200, { features: JSON.stringify(fl).slice(0, 240), payrollFlag, payRunsStatus: payRuns.status, total: payRuns.body?.data?.total })

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch13-audit-time-candidate-verification.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, mgr]) await s.ctx.close()
await browser.close()

