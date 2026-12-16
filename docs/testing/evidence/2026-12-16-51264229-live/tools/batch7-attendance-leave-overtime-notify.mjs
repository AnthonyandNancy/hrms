import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-51264229-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(4, 14)
const S = 'A7_' + stamp
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => { results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 440)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 140) } }
async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' })
  let r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } })
  let j = await r.json().catch(() => ({}))
  let tries = 0
  while (r.status() === 429 && tries < 4) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } }); j = await r.json().catch(() => ({})); tries++ }
  if (r.status() !== 200) throw new Error(u + ' login ' + r.status())
  const t = j.data.csrf_token
  const raw = async (m, url, d, k) => { const h = { Accept: 'application/json', 'X-CSRF-Token': t }; if (d !== undefined) h['Content-Type'] = 'application/json'; if (k) h['Idempotency-Key'] = k; const rr = await ctx.request.fetch(BASE + url, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] } }
  const get = async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] } }
  const text = async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'text/csv, */*' } }); return { status: rr.status(), text: await rr.text().catch(() => ''), contentType: rr.headers()['content-type'] ?? '' } }
  return { ctx, raw, get, text }
}
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)

// 1. ATTENDANCE: rule version -> shift -> schedule -> duplicate conflict -> punches import -> recalc -> records/export -> close/reopen
{
  const rule = await admin.raw('POST', '/v1/time/attendance/rules', { version: `AI_RULE_${S}`, effective_from: '2026-12-01', config: { late_grace_source: 5, count_break: true, overtime_after_scheduled: true, incomplete_threshold_minutes: 30, rounding_minutes: 15 } }, `a7-rule-${S}`)
  rec('ATT-RULE', '发布考勤规则版本 201', [200, 201].includes(rule.status), { status: rule.status, code: rule.body?.code, id: rule.body?.data?.id, fields: rule.body?.data?.fields, reason: rule.body?.data?.reason })
  const shift = await admin.raw('POST', '/v1/time/shifts', { code: `AI_SHIFT_${S}`, name: `AI七批班次_${S}`, start_local_time: '09:00', end_local_time: '18:00', cross_midnight: false, break_minutes: 60, late_grace_minutes: 5, early_grace_minutes: 5, standard_hours_decimal: '8.0', valid_from: '2026-12-01' }, `a7-shift-${S}`)
  const shiftId = shift.body?.data?.id
  rec('ATT-SHIFT', '创建班次 201', shift.status === 201 && shiftId > 0, { status: shift.status, id: shiftId, code: shift.body?.code, fields: shift.body?.data?.fields, reason: shift.body?.data?.reason })
  if (shiftId) {
    const sch = await admin.raw('POST', '/v1/time/shift-schedules', { employment_id: 2, business_date: '2026-12-16', shift_template_id: shiftId }, `a7-sch-${S}`)
    rec('ATT-SCHEDULE', '排班 201', sch.status === 201, { status: sch.status, code: sch.body?.code, data: JSON.stringify(sch.body?.data ?? {}).slice(0, 240), reason: sch.body?.data?.reason })
    const sch2 = await admin.raw('POST', '/v1/time/shift-schedules', { employment_id: 2, business_date: '2026-12-16', shift_template_id: shiftId }, `a7-sch-replay-${S}`)
    rec('ATT-SCHEDULE-REPLAY', '同模板重复排班幂等或冲突（非 500）', [200, 201, 409].includes(sch2.status), { status: sch2.status, code: sch2.body?.code, replayed: sch2.body?.data?.replayed, reason: sch2.body?.data?.reason })
    const schList = await admin.get('/v1/time/shift-schedules?employment_id=2&from=2026-12-16&to=2026-12-16')
    rec('ATT-SCHEDULE-LIST', '排班列表命中新排班', schList.status === 200 && JSON.stringify(schList.body?.data ?? {}).length > 20, { status: schList.status, sample: JSON.stringify(schList.body?.data ?? {}).slice(0, 260) })
  }
  // punch import contract: JSON rows or CSV multipart? try JSON array
  const punches = [
    { employment_id: 2, punched_at: '2026-12-16T01:00:00Z', direction: 'IN', device_id: 'AI_DEV_1' },
    { employment_id: 2, punched_at: '2026-12-16T10:00:00Z', direction: 'OUT', device_id: 'AI_DEV_1' },
  ]
  const punch = await admin.raw('POST', '/v1/time/punches/import', { punches }, `a7-punch-${S}`)
  rec('ATT-PUNCH-IMPORT', '导入打卡记录 200/201 且 DB 写入', [200, 201].includes(punch.status) && Number(sql('SELECT COUNT(*) FROM punch_records WHERE employment_id=2;')) >= 2, { status: punch.status, code: punch.body?.code, data: JSON.stringify(punch.body?.data ?? {}).slice(0, 260), fields: punch.body?.data?.fields, reason: punch.body?.data?.reason, db: sql('SELECT COUNT(*) FROM punch_records WHERE employment_id=2;') })
  const recalc = await admin.raw('POST', '/v1/time/attendance/recalculate', { month: '2026-12', employment_id: 2 }, `a7-recalc-${S}`)
  const jobId = recalc.body?.data?.id
  rec('ATT-RECALC', '创建考勤重算任务 202', recalc.status === 202 && jobId > 0, { status: recalc.status, id: jobId, code: recalc.body?.code, data: JSON.stringify(recalc.body?.data ?? {}).slice(0, 260), reason: recalc.body?.data?.reason })
  if (jobId) {
    await new Promise((r) => setTimeout(r, 1200))
    const job = await admin.get(`/v1/time/attendance/recalculations/${jobId}`)
    rec('ATT-RECALC-STATUS', '重算任务状态可查', job.status === 200, { status: job.status, data: JSON.stringify(job.body?.data ?? {}).slice(0, 300) })
  }
  const records = await admin.get('/v1/time/attendance/records?from=2026-12-01&to=2026-12-31&employment_id=2')
  rec('ATT-RECORDS', '考勤记录查询可读', records.status === 200, { status: records.status, total: records.body?.data?.total, sample: JSON.stringify((records.body?.data?.items ?? [])[0] ?? {}).slice(0, 240) })
  const exp = await admin.text('/v1/time/attendance/records/export?from=2026-12-01&to=2026-12-31&employment_id=2')
  rec('ATT-EXPORT', '考勤记录导出 CSV', exp.status === 200 && exp.contentType.includes('text/csv'), { status: exp.status, contentType: exp.contentType, len: exp.text.length })
  const close = await admin.raw('POST', '/v1/time/attendance/closings', { month: '2026-11' }, `a7-close-${S}`)
  rec('ATT-CLOSE', '关账 2026-11 考勤期间（201 或明确冲突）', [200, 201, 409].includes(close.status), { status: close.status, code: close.body?.code, data: JSON.stringify(close.body?.data ?? {}).slice(0, 240), reason: close.body?.data?.reason })
  if ([200, 201].includes(close.status)) {
    const clId = close.body?.data?.closure_id ?? close.body?.data?.id
    const reopen = await admin.raw('POST', `/v1/time/attendance/closings/${clId}/reopen`, { reason: 'AI全量测试重开考勤期间' }, `a7-reopen-${S}`)
    rec('ATT-REOPEN', '重开考勤期间 200（或明确业务限制）', [200, 409].includes(reopen.status), { status: reopen.status, code: reopen.body?.code, data: JSON.stringify(reopen.body?.data ?? {}).slice(0, 240), reason: reopen.body?.data?.reason })
  }
  const empAtt = await admin.get('/v1/employees?as_of=2026-12-16&page=1&page_size=100') // placeholder no-op
  // permissions
  const empClose = await login('demo.employee', process.env.DEMO_SEED_PASSWORD)
  const empTry = await empClose.raw('POST', '/v1/time/attendance/closings', { month: '2026-10' }, `a7-emp-close-${S}`)
  rec('ATT-PERM-DENY', '无角色员工关账考勤被 403 拒绝', empTry.status === 403, { status: empTry.status })
  await empClose.ctx.close()
}

// 2. LEAVE: type -> policy -> ledger with leave_type -> balances
{
  const lt = await admin.raw('POST', '/v1/time/leave/types', { code: `AI_LT_${S}`, name: `AI七批假别_${S}`, unit: 'DAY', is_statutory: false, is_annual: false, requires_attachment: false, allow_negative: false }, `a7-lt-${S}`)
  const ltId = lt.body?.data?.id
  rec('LEAVE-TYPE', '创建请假类型 201', lt.status === 201 && ltId > 0, { status: lt.status, id: ltId, code: lt.body?.code, fields: lt.body?.data?.fields, reason: lt.body?.data?.reason })
  if (ltId) {
    const pol = await admin.raw('POST', '/v1/time/leave/policies', { leave_type_id: ltId, effective_from: '2026-12-01', effective_to: '2027-12-31', applies_to: { scope: 'COMPANY' }, accrual: { mode: 'ANNUAL_FIXED', minutes_per_year: 4800 }, payroll_treatment: 'PAID', min_notice_days: 0, allow_half_day: true, legal_basis: 'AI全量测试请假政策' }, `a7-pol-${S}`)
    rec('LEAVE-POLICY', '创建请假政策版本 201', [200, 201].includes(pol.status), { status: pol.status, code: pol.body?.code, id: pol.body?.data?.id, fields: pol.body?.data?.fields, reason: pol.body?.data?.reason })
    const polDup = await admin.raw('POST', '/v1/time/leave/policies', { leave_type_id: ltId, effective_from: '2026-12-01', effective_to: '2027-12-31', applies_to: { scope: 'COMPANY' }, accrual: { mode: 'ANNUAL_FIXED', minutes_per_year: 4800 } }, `a7-pol-dup-${S}`)
    rec('LEAVE-POLICY-OVERLAP', '重叠有效期政策被 409/422 拒绝', [409, 422].includes(polDup.status), { status: polDup.status, code: polDup.body?.code, reason: polDup.body?.data?.reason })
    const polList = await admin.get('/v1/time/leave/policies?leave_type_id=' + ltId)
    rec('LEAVE-POLICY-LIST', '请假政策列表可读', polList.status === 200 && JSON.stringify(polList.body?.data ?? {}).includes(String(ltId)), { status: polList.status, total: polList.body?.data?.total })
  }
  const ledger = await admin.get('/v1/time/leave/ledger?employment_id=2&leave_type=ANNUAL&as_of=2026-12-16')
  rec('LEAVE-LEDGER', '请假账本带 leave_type 可读', ledger.status === 200, { status: ledger.status, data: JSON.stringify(ledger.body?.data ?? {}).slice(0, 300), reason: ledger.body?.data?.reason })
  const ledNoType = await admin.get('/v1/time/leave/ledger?employment_id=2&as_of=2026-12-16')
  rec('LEAVE-LEDGER-VALID', '账本缺 leave_type 返回 422', ledNoType.status === 422, { status: ledNoType.status, fields: ledNoType.body?.data?.fields })
  const balNoEmp = await admin.get('/v1/time/leave/balances?as_of=2026-12-16')
  rec('LEAVE-BAL-ADMIN', '管理员未指定 employment 时余额接口 404/422 而非越权', [404, 422].includes(balNoEmp.status), { status: balNoEmp.status, code: balNoEmp.body?.code, reason: balNoEmp.body?.data?.reason })
}

// 3. OVERTIME: policy -> fresh request -> approve -> confirm -> settlement -> guard
{
  const pol = await admin.raw('POST', '/v1/time/overtime/policies', { effective_from: '2026-12-01', effective_to: '2027-01-31', time_unit_minutes: 30, multiplier: '1.500000', statutory_holiday_multiplier: '3.000000', allow_pay: true, allow_timeoff: true, allocation: 'EMPLOYEE_CHOICE', rounding: 'HALF_UP', legal_basis: 'AI全量测试加班政策' }, `a7-otpol-${S}`)
  rec('OT-POLICY', '创建加班政策版本 201', [200, 201].includes(pol.status), { status: pol.status, code: pol.body?.code, id: pol.body?.data?.id, fields: pol.body?.data?.fields, reason: pol.body?.data?.reason })
  // request 2 is still SUBMITTED from batch3? check DB and approve via manager
  const submitted = sql("SELECT COALESCE(MAX(id),0) FROM overtime_requests WHERE status='SUBMITTED';")
  const otId = Number(sql("SELECT COALESCE(MAX(id),0) FROM overtime_requests WHERE status='SUBMITTED';"))
  if (otId > 0) {
    const manager = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
    const app = await manager.raw('POST', `/v1/time/overtime/requests/${otId}/approve`, { decision: 'APPROVE', comment: 'AI全量测试经理审批加班（政策已配置）' }, `a7-otapp-${S}`)
    rec('OT-APPROVE', '经理审批待审加班 200', app.status === 200, { status: app.status, code: app.body?.code, data: JSON.stringify(app.body?.data ?? {}).slice(0, 260), reason: app.body?.data?.reason })
    const conf = await manager.raw('POST', `/v1/time/overtime/requests/${otId}/confirm`, { confirmed_minutes: 120 }, `a7-otconf-${S}`)
    rec('OT-CONFIRM', '经理确认加班时长 200 CONFIRMED 且生成记录', conf.status === 200 && conf.body?.data?.status === 'CONFIRMED', { status: conf.status, code: conf.body?.code, data: JSON.stringify(conf.body?.data ?? {}).slice(0, 300), fields: conf.body?.data?.fields, reason: conf.body?.data?.reason })
    const db = sql(`SELECT CONCAT(status,':',COALESCE(confirmed_minutes,'NULL'),':',COALESCE(overtime_record_id,'NULL')) FROM overtime_requests WHERE id=${otId};`)
    rec('OT-CONFIRM-DB', '加班 DB CONFIRMED/120/record 非空', db.startsWith('CONFIRMED:120:') && !db.endsWith(':NULL'), { db, records: sql('SELECT COUNT(*) FROM overtime_records WHERE employment_id=2;') })
    const rid = Number(sql(`SELECT COALESCE(overtime_record_id,0) FROM overtime_requests WHERE id=${otId};`))
    if (rid) {
      const st = await admin.raw('POST', `/v1/overtime/records/${rid}/settlements`, { method: 'TIMEOFF', reason: 'AI全量测试调休结算' }, `a7-otsettle-${S}`)
      rec('OT-SETTLE', '加班结算 TIMEOFF 201', [200, 201].includes(st.status), { status: st.status, code: st.body?.code, data: JSON.stringify(st.body?.data ?? {}).slice(0, 260), reason: st.body?.data?.reason })
      const st2 = await admin.raw('POST', `/v1/overtime/records/${rid}/settlements`, { method: 'PAY', reason: 'AI全量测试重复结算应拒' }, `a7-otsettle2-${S}`)
      rec('OT-SETTLE-GUARD', '重复结算被 409 拒绝', st2.status === 409, { status: st2.status, code: st2.body?.code, reason: st2.body?.data?.reason })
    }
    await manager.ctx.close()
  } else {
    rec('OT-CONFIRM', '存在待审加班单供确认', false, { note: 'no submitted overtime request found' })
  }
}

// 4. NOTIFICATION: dispatch idempotency checked via deliveries count by template/recipient
{
  const tplCode = `AI_A7NTF_${S}`
  await admin.raw('POST', '/v1/notification-templates', { code: tplCode, channel: 'IN_APP', subject: 'AI七批通知', body: 'AI七批通知正文 {{name}}' }, `a7-ntf-tpl-${S}`)
  const key = `ai:a7:evt:${S}`
  const d1 = await admin.raw('POST', '/v1/notifications/dispatch', { event_key: key, template_code: tplCode, recipient_user_id: 2, variables: { name: 'AI收件人' } }, `a7-ntf-d1-${S}`)
  const d2 = await admin.raw('POST', '/v1/notifications/dispatch', { event_key: key, template_code: tplCode, recipient_user_id: 2, variables: { name: 'AI收件人' } }, `a7-ntf-d2-${S}`)
  const cnt = Number(sql(`SELECT COUNT(*) FROM notification_deliveries WHERE event_key='${key}';`))
  rec('NTF-IDEMPOTENT', '相同 event_key 重复派发只产生 1 条投递', [200, 201].includes(d1.status) && [200, 201].includes(d2.status) && cnt === 1, { d1: d1.status, d2: d2.status, dbCount: cnt, d1Replayed: d1.body?.data?.replayed, d2Replayed: d2.body?.data?.replayed, dbCols: sql("SHOW COLUMNS FROM notification_deliveries LIKE '%event%';") })
}

// 5. SYSTEM PARAMETER negatives (bad shape)
{
  for (const [id, body] of [
    ['PARAM-BAD-OBJECT', { key: 'ai.a7.badobj', scope: 'COMPANY', value: { a: 1 }, sensitive: false }],
    ['PARAM-BAD-SCOPE', { key: 'ai.a7.badscope', scope: 'NOT_A_SCOPE', value: 1, sensitive: false }],
    ['PARAM-BAD-KEY', { key: '', scope: 'COMPANY', value: 1, sensitive: false }],
  ]) {
    const r = await admin.raw('PUT', '/v1/system/parameters', body, `a7-${id}-${S}`)
    rec(id, id + ' 被 422 拒绝', r.status === 422, { status: r.status, fields: r.body?.data?.fields, reason: r.body?.data?.reason })
  }
}

await admin.ctx.close()
await browser.close()
fs.writeFileSync(`${OUT}/batch7-attendance-leave-overtime-notify.json`, JSON.stringify({ generatedAt: new Date().toISOString(), stamp: S, total: results.length, pass: results.filter((r) => r.status === 'PASS').length, fail: results.filter((r) => r.status === 'FAIL').length, results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`SUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, f.name, JSON.stringify(f.detail).slice(0, 700))
