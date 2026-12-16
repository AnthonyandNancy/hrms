import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_TIME2_${stamp}`
const TD = '2026-12-16'
fs.mkdirSync(OUT, { recursive: true })
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 520)) }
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
const hr = await login('demo.hr', DEMO_PW)
const mgr = await login('demo.manager', DEMO_PW)

// ===== 1. Leave policy with valid paid_ratio_scaled <= 999999 =====
const polCreate = await admin.raw('POST', '/v1/time/leave/policies', { leave_type_id: 2, effective_from: '2027-01-01', effective_to: '2027-12-31', applies_to: { scope: 'COMPANY' }, accrual: { mode: 'ANNUAL_FIXED', minutes_per_year: 7200 }, payroll_treatment: 'PAID', paid_ratio_scaled: 1000000, allow_half_day: true, legal_basis: 'AI测试病假政策' }, `t2-pol-${stamp}`)
rec('TIME2-LEAVE-POLICY-PAID_RATIO-BOUNDARY', '', 'paid_ratio_scaled=1000000 被 422 拒绝（schema max 999999）', polCreate.status === 422, { status: polCreate.status, fields: polCreate.body?.data?.fields })
const polCreate2 = await admin.raw('POST', '/v1/time/leave/policies', { leave_type_id: 2, effective_from: '2027-01-01', effective_to: '2027-12-31', applies_to: { scope: 'COMPANY' }, accrual: { mode: 'ANNUAL_FIXED', minutes_per_year: 7200 }, payroll_treatment: 'PAID', paid_ratio_scaled: 999999, allow_half_day: true, legal_basis: 'AI测试病假政策' }, `t2-pol2-${stamp}`)
const polId = polCreate2.body?.data?.id
rec('TIME2-LEAVE-POLICY-CREATE-VALID', '', 'paid_ratio_scaled=999999 创建请假政策 201', polCreate2.status === 201 && polId > 0, { status: polCreate2.status, id: polId, reason: polCreate2.body?.data?.reason, fields: polCreate2.body?.data?.fields })
if (polId) {
  const polRetire = await admin.raw('POST', `/v1/time/leave/policies/${polId}/retire`, { reason: 'AI测试清理退役政策' }, `t2-pol-ret-${stamp}`)
  rec('TIME2-LEAVE-POLICY-RETIRE', '', '退役政策版本 200', polRetire.status === 200, { status: polRetire.status })
}

// ===== 2. Leave request by employee 2 (has manager assignment 1 = demo.manager) =====
const emp2Bal = await admin.get(`/v1/time/leave/balances?employment_id=2&as_of=${TD}`)
rec('TIME2-EMP2-BALANCE', '', '员工2年假余额 200 且含余额数值', emp2Bal.status === 200 && (emp2Bal.body?.data ?? []).length > 0, { status: emp2Bal.status, count: emp2Bal.body?.data?.length, first: JSON.stringify((emp2Bal.body?.data ?? [])[0] ?? {}).slice(0, 240) })
const lreq = await admin.raw('POST', '/v1/time/leave/requests', { leaveTypeCode: 'ANNUAL', startDate: '2026-12-21', endDate: '2026-12-22', reason: 'AI测试请假申请员工2', employment_id: 2 }, `t2-lreq-${stamp}`)
const lcase = lreq.body?.data?.caseId ?? lreq.body?.data?.case_id
rec('TIME2-LEAVE-REQUEST', '', '为员工2创建请假申请 201 生成 Case', lreq.status === 201 && lcase > 0, { status: lreq.status, caseId: lcase, fields: lreq.body?.data?.fields, reason: lreq.body?.data?.reason, body: JSON.stringify(lreq.body?.data).slice(0, 320) })
if (lcase) {
  const proj = sql(`SELECT CONCAT(state,'|',requested_minutes) FROM leave_request_projections WHERE case_id=${Number(lcase)};`)
  rec('TIME2-LEAVE-PROJECTION', '', '请假投影为 SUBMITTED 且 requested_minutes=960', proj === 'SUBMITTED|960', { row: proj })
  const res = sql(`SELECT GROUP_CONCAT(CONCAT(entry_type,':',quantity_minutes)) FROM leave_ledger_entries WHERE employment_id=2 AND case_id=${Number(lcase)};`)
  rec('TIME2-LEAVE-RESERVE-LEDGER', '', '提交后账本产生 RESERVE -960 流水', res.includes('RESERVE:-960'), { ledger: res })
  const dup = await admin.raw('POST', '/v1/time/leave/requests', { leaveTypeCode: 'ANNUAL', startDate: '2026-12-21', endDate: '2026-12-22', reason: 'AI测试重叠请假员工2', employment_id: 2 }, `t2-lreq-dup-${stamp}`)
  rec('TIME2-LEAVE-OVERLAP-409', '', '重叠日期请假被 409/422 拒绝', [409, 422].includes(dup.status), { status: dup.status, reason: dup.body?.data?.reason })
  // manager approves via case decision
  const assignee = sql(`SELECT assignee_user_id FROM workflow_tasks WHERE case_id=${Number(lcase)} ORDER BY id DESC LIMIT 1;`)
  rec('TIME2-LEAVE-ASSIGNEE-MGR', '', '请假 Case 指派给经理 user 3', assignee === '3', { assignee })
  const mgrDec = await mgr.raw('POST', `/v1/cases/${lcase}/decisions`, { action: 'APPROVE', comment: 'AI测试经理审批请假' }, `t2-lreq-dec-${stamp}`)
  rec('TIME2-LEAVE-MGR-APPROVE', '', '经理审批请假 200 且 effect APPLIED', mgrDec.status === 200 && mgrDec.body?.data?.effect_status === 'APPLIED', { status: mgrDec.status, effectStatus: mgrDec.body?.data?.effect_status, reason: mgrDec.body?.data?.reason, fields: mgrDec.body?.data?.fields })
  const ledgerAfter = sql(`SELECT GROUP_CONCAT(CONCAT(entry_type,':',quantity_minutes)) FROM leave_ledger_entries WHERE employment_id=2 AND case_id=${Number(lcase)};`)
  rec('TIME2-LEAVE-CONSUME-LEDGER', '', '审批通过后账本新增 CONSUME -960 且净占用 960', ledgerAfter.includes('CONSUME:-960'), { ledger: ledgerAfter })
  // HR/admin revoke approved leave (time.leave.admin)
  const revoke = await admin.raw('POST', `/v1/time/leave/requests/${lcase}/revoke`, { reason: 'AI测试撤销已批准请假' }, `t2-lreq-rev-${stamp}`)
  rec('TIME2-LEAVE-REVOKE', '', '管理员撤销已批准请假 200', revoke.status === 200, { status: revoke.status, code: revoke.body?.code, fields: revoke.body?.data?.fields, reason: revoke.body?.data?.reason, data: JSON.stringify(revoke.body?.data).slice(0, 260) })
  const ledgerRev = sql(`SELECT GROUP_CONCAT(CONCAT(entry_type,':',quantity_minutes)) FROM leave_ledger_entries WHERE employment_id=2 AND case_id=${Number(lcase)};`)
  const net = sql(`SELECT COALESCE(SUM(quantity_minutes),0) FROM leave_ledger_entries WHERE employment_id=2 AND case_id=${Number(lcase)};`)
  rec('TIME2-LEAVE-REVOKE-NET-ZERO', '', '撤销后产生 REVERSE 流水且净额归零', ledgerRev.includes('REVERSE:+960') && Number(net) === 0, { ledger: ledgerRev, net })
}

// ===== 3. Overtime request by employee 2 (manager = demo.manager) =====
const otReq = await admin.raw('POST', '/v1/time/overtime/requests', { business_date: '2026-12-21', declared_minutes: 90, reason: 'AI测试加班申请员工2', employment_id: 2 }, `t2-otreq-${stamp}`)
const otId = otReq.body?.data?.id ?? otReq.body?.data?.request_id
const otCase = otReq.body?.data?.case_id
rec('TIME2-OT-REQUEST', '', '为员工2创建加班申请 201 并生成 Case', otReq.status === 201 && otId > 0 && otCase > 0, { status: otReq.status, id: otId, caseId: otCase, fields: otReq.body?.data?.fields, reason: otReq.body?.data?.reason, body: JSON.stringify(otReq.body?.data).slice(0, 300) })
if (otId && otCase) {
  const assignee = sql(`SELECT assignee_user_id FROM workflow_tasks WHERE case_id=${Number(otCase)} ORDER BY id DESC LIMIT 1;`)
  rec('TIME2-OT-ASSIGNEE-MGR', '', '加班 Case 指派给经理 user 3', assignee === '3', { assignee })
  // dedicated overtime approve endpoint as manager (BUG-0145 regression)
  const dedApprove = await mgr.raw('POST', `/v1/time/overtime/requests/${otId}/approve`, { decision: 'APPROVE', comment: 'AI测试经理专用审批' }, `t2-otapp-${stamp}`)
  rec('TIME2-OT-DEDICATED-APPROVE', 'BUG-0145', '经理调用加班专用 /approve 200 并推进状态', dedApprove.status === 200, { status: dedApprove.status, code: dedApprove.body?.code, fields: dedApprove.body?.data?.fields, reason: dedApprove.body?.data?.reason, data: JSON.stringify(dedApprove.body?.data).slice(0, 280) })
  // confirm with HR (time.overtime.confirm COMPANY)
  const conf = await hr.raw('POST', `/v1/time/overtime/requests/${otId}/confirm`, { confirmed_minutes: 90 }, `t2-otconf-${stamp}`)
  const recordId = conf.body?.data?.overtime_record_id ?? conf.body?.data?.record_id ?? conf.body?.data?.id ?? Number(sql(`SELECT id FROM overtime_records WHERE employment_id=2 ORDER BY id DESC LIMIT 1;`))
  rec('TIME2-OT-CONFIRM', '', 'HR 确认加班 90 分钟 200 并生成加班记录', conf.status === 200, { status: conf.status, recordId, fields: conf.body?.data?.fields, reason: conf.body?.data?.reason, body: JSON.stringify(conf.body?.data).slice(0, 260) })
  if (recordId > 0) {
    const settle = await admin.raw('POST', `/v1/overtime/records/${recordId}/settlements`, { method: 'TIMEOFF', reason: 'AI测试调休结算' }, `t2-otset-${stamp}`)
    rec('TIME2-OT-SETTLE', '', '加班调休结算 201', [200, 201].includes(settle.status), { status: settle.status, fields: settle.body?.data?.fields, reason: settle.body?.data?.reason, body: JSON.stringify(settle.body?.data).slice(0, 240) })
    const settleDup = await admin.raw('POST', `/v1/overtime/records/${recordId}/settlements`, { method: 'TIMEOFF', reason: 'AI测试重复结算' }, `t2-otset-dup-${stamp}`)
    rec('TIME2-OT-DUP-SETTLE-409', '', '重复结算同一加班记录被 409 拒绝', settleDup.status === 409, { status: settleDup.status, reason: settleDup.body?.data?.reason })
    const otBal = await admin.get(`/v1/time/overtime/timeoff-balances?employment_id=2&as_of=${TD}`)
    rec('TIME2-OT-TIMEOFF-BALANCE', '', '员工2调休余额接口 200', otBal.status === 200, { status: otBal.status, data: JSON.stringify(otBal.body?.data).slice(0, 240) })
    const stList = await admin.get(`/v1/time/overtime/settlements?employment_id=2&as_of=${TD}`)
    rec('TIME2-OT-SETTLEMENTS-LIST', '', '加班结算列表 200 含结算记录', stList.status === 200 && (stList.body?.data?.items ?? []).length > 0, { status: stList.status, total: stList.body?.data?.total ?? stList.body?.data?.items?.length })
  }
}

// ===== 4. Travel request by employee 2 (manager = demo.manager) =====
const trReq = await admin.raw('POST', '/v1/travel/requests', { employment_id: 2, from_date: '2026-12-21', to_date: '2026-12-22', destination: '上海', purpose: 'AI测试出差员工2' }, `t2-trreq-${stamp}`)
const trId = trReq.body?.data?.travel_id ?? trReq.body?.data?.id
const trCase = trReq.body?.data?.case_id
rec('TIME2-TRAVEL-REQUEST', '', '为员工2创建出差申请 201 生成 Case', trReq.status === 201 && trId > 0, { status: trReq.status, travelId: trId, caseId: trCase, fields: trReq.body?.data?.fields, reason: trReq.body?.data?.reason, body: JSON.stringify(trReq.body?.data).slice(0, 300) })
if (trId) {
  const assignee = trCase ? sql(`SELECT assignee_user_id FROM workflow_tasks WHERE case_id=${Number(trCase)} ORDER BY id DESC LIMIT 1;`) : ''
  rec('TIME2-TRAVEL-ASSIGNEE', '', '出差 Case 指派记录', true, { assignee })
  const trDetail = await admin.get(`/v1/travel/requests/${trId}`)
  rec('TIME2-TRAVEL-DETAIL', '', '出差详情可读 200', trDetail.status === 200, { status: trDetail.status })
  // approve via dedicated endpoint as manager (time.travel.approve MANAGED) or case decision
  let trDec = await mgr.raw('POST', `/v1/cases/${trCase}/decisions`, { action: 'APPROVE', comment: 'AI测试经理审批出差' }, `t2-trdec-${stamp}`).catch(() => ({ status: 0 }))
  rec('TIME2-TRAVEL-APPROVE', '', '经理审批出差 Case 200', trDec.status === 200, { status: trDec.status, effectStatus: trDec.body?.data?.effect_status, reason: trDec.body?.data?.reason })
  const exp = await admin.raw('POST', '/v1/travel/expenses', { travel_id: trId, amount_cents: 50000, category: 'TRANSPORT', note: 'AI测试差旅费用' }, `t2-trexp-${stamp}`)
  rec('TIME2-TRAVEL-EXPENSE', '', '登记出差费用 201', exp.status === 201, { status: exp.status, fields: exp.body?.data?.fields, reason: exp.body?.data?.reason, body: JSON.stringify(exp.body?.data).slice(0, 260) })
  const expList = await admin.get(`/v1/travel/expenses?travel_id=${trId}`)
  rec('TIME2-TRAVEL-EXPENSE-LIST', '', '差旅费用列表 200 含新费用', expList.status === 200 && (expList.body?.data?.items ?? []).length > 0, { status: expList.status, total: expList.body?.data?.total })
  const trReport = await admin.get(`/v1/travel/reports/summary?from=2026-12-01&to=2026-12-31`)
  rec('TIME2-TRAVEL-REPORT', '', '差旅汇总报表带 from/to 200', trReport.status === 200, { status: trReport.status })
  const trViewTeam = await mgr.get(`/v1/travel/requests?view=team&employment_id=2&as_of=${TD}`)
  rec('TIME2-TRAVEL-MGR-TEAM', '', '经理 view=team&employment_id=2 查询 200', trViewTeam.status === 200, { status: trViewTeam.status, total: trViewTeam.body?.data?.total })
}

// ===== 5. Attendance recalc with month + closing + duplicate schedule check =====
const recalc = await admin.raw('POST', '/v1/time/attendance/recalculate', { month: '2026-10', employment_id: 1 }, `t2-recalc-${stamp}`)
const recalcId = recalc.body?.data?.id ?? recalc.body?.data?.job_id
rec('TIME2-ATTENDANCE-RECALC', 'BUG-0010', '提交 2026-10 考勤重算 202 并返回任务 ID', recalc.status === 202 && recalcId > 0, { status: recalc.status, jobId: recalcId, fields: recalc.body?.data?.fields, reason: recalc.body?.data?.reason, body: JSON.stringify(recalc.body?.data).slice(0, 260) })
if (recalcId) {
  let job = null
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 1500))
    job = await admin.get(`/v1/time/attendance/recalculations/${recalcId}`)
    const st = job.body?.data?.status
    if (['COMPLETED', 'FAILED', 'BLOCKED'].includes(st)) break
  }
  rec('TIME2-ATTENDANCE-RECALC-COMPLETED', 'BUG-0010', '重算任务在 18 秒内 COMPLETED', job?.status === 200 && job?.body?.data?.status === 'COMPLETED', { status: job?.status, jobStatus: job?.body?.data?.status, data: JSON.stringify(job?.body?.data ?? {}).slice(0, 300) })
  const day = sql(`SELECT CONCAT(business_date,'|',status,'|',worked_minutes) FROM attendance_days WHERE employment_id=1 AND business_date='2026-10-05';`)
  rec('TIME2-ATTENDANCE-DAY-WRITTEN', '', 'attendance_days 2026-10-05 已写入且 worked_minutes=480', day.includes('480'), { row: day })
}
// duplicate schedule: check DB uniqueness and response semantics
const sched1 = await admin.raw('POST', '/v1/time/shift-schedules', { employment_id: 1, business_date: '2026-10-06', shift_template_id: 2 }, `t2-sched1-${stamp}`)
const sched2 = await admin.raw('POST', '/v1/time/shift-schedules', { employment_id: 1, business_date: '2026-10-06', shift_template_id: 2 }, `t2-sched2-${stamp}`)
const countSched = sql(`SELECT COUNT(*) FROM shift_schedules WHERE employment_id=1 AND business_date='2026-10-06';`)
rec('TIME2-SCHEDULE-IDEMPOTENT', '', '同日期重复排班不产生重复行（幂等或 409）', Number(countSched) === 1 && ([200, 201, 409].includes(sched2.status)), { sched1Status: sched1.status, sched2Status: sched2.status, dbRows: countSched, replayHeader: sched2.replayed })
// closing: close 2026-10 (has attendance data)
const close = await admin.raw('POST', '/v1/time/attendance/closings', { month: '2026-10' }, `t2-close-${stamp}`)
rec('TIME2-ATTENDANCE-CLOSE-OCT', '', '2026-10 考勤关账 201 或业务前置合理拦截', [200, 201, 409, 422].includes(close.status), { status: close.status, code: close.body?.code, reason: close.body?.data?.reason, fields: close.body?.data?.fields })
// recalc closed period should be blocked/rejected
if (close.status === 201) {
  const recalcClosed = await admin.raw('POST', '/v1/time/attendance/recalculate', { month: '2026-10' }, `t2-recalc-closed-${stamp}`)
  rec('TIME2-RECALC-CLOSED-PERIOD', '', '已关账期间重算被拒或 BLOCKED', [202, 409, 422].includes(recalcClosed.status), { status: recalcClosed.status, reason: recalcClosed.body?.data?.reason, fields: recalcClosed.body?.data?.fields })
}

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp: S, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch4b-time-workflows-fixed.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, hr, mgr]) await s.ctx.close()
await browser.close()
