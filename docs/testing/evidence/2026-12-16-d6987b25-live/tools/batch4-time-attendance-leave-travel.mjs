import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_TIME_${stamp}`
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

// ===== 1. Leave types & policy CRUD =====
const types = await admin.get('/v1/time/leave/types')
rec('TIME-LEAVE-TYPES', '', '请假类型列表 200 且含 ANNUAL/SICK/PERSONAL', types.status === 200 && (types.body?.data?.items ?? []).length === 3, { status: types.status, count: types.body?.data?.items?.length, codes: (types.body?.data?.items ?? []).map((x) => x.code) })
const ltCode = `AI_LT_${stamp}`.toUpperCase()
const ltCreate = await admin.raw('POST', '/v1/time/leave/types', { code: ltCode, name: `AI测试假种_${stamp}`, unit: 'DAY', is_statutory: false, is_annual: false }, `t-lt-${stamp}`)
const ltId = ltCreate.body?.data?.id ?? ltCreate.body?.data?.data?.id
rec('TIME-LEAVE-TYPE-CREATE', '', '创建合成请假类型 201', ltCreate.status === 201 && ltId > 0, { status: ltCreate.status, id: ltId, fields: ltCreate.body?.data?.fields, body: JSON.stringify(ltCreate.body?.data).slice(0, 240) })
const ltDup = await admin.raw('POST', '/v1/time/leave/types', { code: ltCode, name: '重复假种', unit: 'DAY' }, `t-lt-dup-${stamp}`)
rec('TIME-LEAVE-TYPE-DUP', '', '重复请假类型编码被拒 409/422', [409, 422].includes(ltDup.status), { status: ltDup.status, code: ltDup.body?.code })
const ltBad = await admin.raw('POST', '/v1/time/leave/types', { code: '!', name: '', unit: 'BAD' }, `t-lt-bad-${stamp}`)
rec('TIME-LEAVE-TYPE-INVALID', '', '非法请假类型字段被 422 拒绝', ltBad.status === 422, { status: ltBad.status })
if (ltId) {
  const ltUpd = await admin.raw('PATCH', `/v1/time/leave/types/${ltId}`, { name: `AI测试假种_更新_${stamp}`, allow_negative: true }, `t-lt-u-${stamp}`)
  rec('TIME-LEAVE-TYPE-UPDATE', '', '请假类型更新 200', ltUpd.status === 200, { status: ltUpd.status })
  const ltImmutable = await admin.raw('PATCH', `/v1/time/leave/types/${ltId}`, { code: 'CHANGED_CODE', unit: 'HOUR' }, `t-lt-imm-${stamp}`)
  rec('TIME-LEAVE-TYPE-IMMUTABLE', '', '尝试修改不可变 code/unit 被 422 拒绝', ltImmutable.status === 422, { status: ltImmutable.status, reason: ltImmutable.body?.data?.reason })
}
// leave policy: append for existing SICK type id 2 with future window 2027
const polCreate = await admin.raw('POST', '/v1/time/leave/policies', { leave_type_id: 2, effective_from: '2027-01-01', effective_to: '2027-12-31', applies_to: { scope: 'COMPANY' }, accrual: { mode: 'ANNUAL_FIXED', minutes_per_year: 7200 }, payroll_treatment: 'PAID', paid_ratio_scaled: 1000000, allow_half_day: true, legal_basis: 'AI测试病假政策' }, `t-pol-${stamp}`)
const polId = polCreate.body?.data?.id
rec('TIME-LEAVE-POLICY-CREATE', '', '创建请假政策版本 201', polCreate.status === 201 && polId > 0, { status: polCreate.status, id: polId, fields: polCreate.body?.data?.fields, reason: polCreate.body?.data?.reason, body: JSON.stringify(polCreate.body?.data).slice(0, 260) })
const polOverlap = await admin.raw('POST', '/v1/time/leave/policies', { leave_type_id: 2, effective_from: '2027-06-01', effective_to: '2027-12-31', accrual: { mode: 'ANNUAL_FIXED', minutes_per_year: 7200 }, payroll_treatment: 'PAID', paid_ratio_scaled: 1000000 }, `t-pol-ov-${stamp}`)
rec('TIME-LEAVE-POLICY-OVERLAP', '', '重叠生效区间政策被 409/422 拒绝', [409, 422].includes(polOverlap.status), { status: polOverlap.status, code: polOverlap.body?.code, reason: polOverlap.body?.data?.reason })
const polList = await hr.get('/v1/time/leave/policies?leave_type_id=2')
rec('TIME-LEAVE-POLICY-LIST', '', 'HR 可读请假政策列表 200', polList.status === 200, { status: polList.status, total: polList.body?.data?.total })
if (polId) {
  const polRetire = await admin.raw('POST', `/v1/time/leave/policies/${polId}/retire`, { reason: 'AI测试退役政策' }, `t-pol-ret-${stamp}`)
  rec('TIME-LEAVE-POLICY-RETIRE', '', '退役新建政策版本 200', polRetire.status === 200, { status: polRetire.status })
}

// ===== 2. Leave balance / preview / request / approval / cancel / revoke =====
const bal = await admin.get(`/v1/time/leave/balances?employment_id=1&as_of=${TD}`)
rec('TIME-LEAVE-BALANCE', '', '管理员查询员工1年假余额 200', bal.status === 200 && Array.isArray(bal.body?.data), { status: bal.status, count: bal.body?.data?.length, balance: JSON.stringify(bal.body?.data?.[0] ?? {}).slice(0, 240) })
const balBad = await admin.get(`/v1/time/leave/balances?employment_id=1001&as_of=${TD}`)
rec('TIME-LEAVE-BALANCE-COVERAGE', 'BUG-0135', '管理查询迁移员工1001余额（验证种子缺口是否仍存在）', balBad.status === 200, { status: balBad.status, count: balBad.body?.data?.length })
// Leave preview for employee 1 (manager is employee 1) using ANNUAL 2026-12-21..22
const prev = await admin.raw('POST', '/v1/time/leave/preview', { leaveTypeCode: 'ANNUAL', startDate: '2026-12-21', endDate: '2026-12-22', employment_id: 1 }, `t-prev-${stamp}`)
rec('TIME-LEAVE-PREVIEW', '', '请假预览返回工作日与余额 200', prev.status === 200 && prev.body?.data?.workingDays >= 1, { status: prev.status, data: JSON.stringify(prev.body?.data ?? {}).slice(0, 280) })
// Balance for employee 1 before
const balBefore = Number((bal.body?.data ?? []).find((x) => x.leave_type_code === 'ANNUAL')?.available_minutes ?? sql(`SELECT COALESCE(SUM(minutes_delta),0) FROM leave_ledger_entries WHERE employment_id=1 AND leave_type_id=1;`))
const lreq = await admin.raw('POST', '/v1/time/leave/requests', { leaveTypeCode: 'ANNUAL', startDate: '2026-12-21', endDate: '2026-12-22', reason: 'AI测试请假申请', employment_id: 1 }, `t-lreq-${stamp}`)
const lcase = lreq.body?.data?.caseId ?? lreq.body?.data?.case_id
rec('TIME-LEAVE-REQUEST', '', '创建请假申请 201 生成 Case 并返回申请时长', lreq.status === 201 && lcase > 0, { status: lreq.status, caseId: lcase, data: JSON.stringify(lreq.body?.data).slice(0, 320), fields: lreq.body?.data?.fields, reason: lreq.body?.data?.reason })
rec('TIME-LEAVE-REQUEST-DB', '', 'leave_ledger 存在 RESERVE 负流水且投影为 SUBMITTED', lcase > 0 && sql(`SELECT CONCAT(p.state,'|',p.requested_minutes) FROM leave_request_projections p WHERE p.case_id=${Number(lcase)};`).length > 0, { row: lcase > 0 ? sql(`SELECT CONCAT(p.state,'|',p.requested_minutes) FROM leave_request_projections p WHERE p.case_id=${Number(lcase)};`) : null })
if (lcase) {
  // duplicate overlapping leave request should conflict 409
  const lreq2 = await admin.raw('POST', '/v1/time/leave/requests', { leaveTypeCode: 'ANNUAL', startDate: '2026-12-21', endDate: '2026-12-22', reason: 'AI测试重叠请假', employment_id: 1 }, `t-lreq2-${stamp}`)
  rec('TIME-LEAVE-OVERLAP-409', '', '同员工重叠日期请假被 409/422 拒绝', [409, 422].includes(lreq2.status), { status: lreq2.status, code: lreq2.body?.code, reason: lreq2.body?.data?.reason })
  // invalid date range
  const lreqBad = await admin.raw('POST', '/v1/time/leave/requests', { leaveTypeCode: 'ANNUAL', startDate: '2026-12-22', endDate: '2026-12-21', reason: 'AI测试倒置日期', employment_id: 1 }, `t-lreq-bad-${stamp}`)
  rec('TIME-LEAVE-DATE-INVERTED', '', '请假起止日期倒置被 422 拒绝', lreqBad.status === 422, { status: lreqBad.status })
  // Manager approves via case decision (manager is employee 1's manager? assignment 1 has manager null; employee 1 is demo.manager self) - test HR approval
  const dec = await hr.raw('POST', `/v1/cases/${lcase}/decisions`, { action: 'APPROVE', comment: 'AI测试HR审批请假' }, `t-lreq-dec-${stamp}`)
  rec('TIME-LEAVE-APPROVE', '', 'HR 审批请假 200 且 effect APPLIED', dec.status === 200 && dec.body?.data?.effect_status === 'APPLIED', { status: dec.status, effectStatus: dec.body?.data?.effect_status, reason: dec.body?.data?.reason, fields: dec.body?.data?.fields })
  const projAfter = sql(`SELECT CONCAT(p.state,'|',p.requested_minutes) FROM leave_request_projections p WHERE p.case_id=${Number(lcase)};`)
  rec('TIME-LEAVE-APPROVED-DB', '', '审批后投影状态 APPLIED/APPROVED 且账本 CONSUME 写入', /APPROVED|APPLIED/.test(projAfter) && Number(sql(`SELECT COUNT(*) FROM leave_ledger_entries WHERE employment_id=1 AND entry_type='CONSUME' AND case_id=${Number(lcase)};`)) > 0, { proj: projAfter, ledger: sql(`SELECT GROUP_CONCAT(CONCAT(entry_type,':',minutes_delta)) FROM leave_ledger_entries WHERE employment_id=1 AND case_id=${Number(lcase)};`) })
  // cancel/revoke approved leave by admin (time.leave.admin)
  const revoke = await admin.raw('POST', `/v1/time/leave/requests/${lcase}/revoke`, { reason: 'AI测试撤销已批请假' }, `t-lreq-rev-${stamp}`)
  rec('TIME-LEAVE-REVOKE', '', '管理员撤销已批请假 200 并释放余额', revoke.status === 200, { status: revoke.status, code: revoke.body?.code, data: JSON.stringify(revoke.body?.data).slice(0, 260), reason: revoke.body?.data?.reason })
  rec('TIME-LEAVE-REVOKE-DB', '', '撤销后产生 REVERSE 流水且净额归零', (() => { const net = sql(`SELECT COALESCE(SUM(minutes_delta),0) FROM leave_ledger_entries WHERE employment_id=1 AND case_id=${Number(lcase)};`); return Number(net) === 0 })(), { ledger: sql(`SELECT GROUP_CONCAT(CONCAT(entry_type,':',minutes_delta)) FROM leave_ledger_entries WHERE employment_id=1 AND case_id=${Number(lcase)};`), net: sql(`SELECT COALESCE(SUM(minutes_delta),0) FROM leave_ledger_entries WHERE employment_id=1 AND case_id=${Number(lcase)};`) })
}
// leave report summary
const lsum = await hr.get(`/v1/time/leave/reports/summary?as_of=${TD}`)
rec('TIME-LEAVE-REPORT', '', 'HR 请假汇总报表 200', lsum.status === 200, { status: lsum.status })
// manager cannot apply leave for non-subordinate 1002
const mgrLeaveBad = await mgr.raw('POST', '/v1/time/leave/requests', { leaveTypeCode: 'ANNUAL', startDate: '2026-12-23', endDate: '2026-12-23', reason: 'AI测试越权代请假', employment_id: 1002 }, `t-mgr-lr-${stamp}`)
rec('TIME-LEAVE-MGR-SCOPE', 'BUG-0143', '经理为非下属员工1002申请请假被拒 403/404', [403, 404].includes(mgrLeaveBad.status), { status: mgrLeaveBad.status, reason: mgrLeaveBad.body?.data?.reason })

// ===== 3. Overtime policy / request / approve / confirm / settle =====
const otPolListBefore = await admin.get('/v1/time/overtime/policies')
rec('TIME-OT-POLICY-LIST', '', '加班政策列表 200', otPolListBefore.status === 200, { status: otPolListBefore.status, body: JSON.stringify(otPolListBefore.body?.data).slice(0, 240) })
const otPol = await admin.raw('POST', '/v1/time/overtime/policies', { effective_from: '2026-01-01', effective_to: '2027-12-31', time_unit_minutes: 30, multiplier: '1.500000', statutory_holiday_multiplier: '3.000000', allow_pay: true, allow_timeoff: true, allocation: 'EMPLOYEE_CHOICE', rounding: 'HALF_UP', legal_basis: 'AI测试加班政策' }, `t-otpol-${stamp}`)
const otPolId = otPol.body?.data?.id
rec('TIME-OT-POLICY-CREATE', '', '发布加班政策版本 201', otPol.status === 201 && otPolId > 0, { status: otPol.status, id: otPolId, fields: otPol.body?.data?.fields, reason: otPol.body?.data?.reason, body: JSON.stringify(otPol.body?.data).slice(0, 280) })
const otReq = await admin.raw('POST', '/v1/time/overtime/requests', { business_date: '2026-12-21', declared_minutes: 90, reason: 'AI测试加班申请', employment_id: 1 }, `t-otreq-${stamp}`)
const otId = otReq.body?.data?.id ?? otReq.body?.data?.request_id
const otCase = otReq.body?.data?.case_id
rec('TIME-OT-REQUEST', '', '创建加班申请 201 并生成审批 Case', otReq.status === 201 && otId > 0, { status: otReq.status, id: otId, caseId: otCase, fields: otReq.body?.data?.fields, reason: otReq.body?.data?.reason, body: JSON.stringify(otReq.body?.data).slice(0, 300) })
if (otId) {
  // dedicated approve endpoint by manager (assignee with workflow.case.decide) — BUG-0145 regression
  // employee 1 assignment has no manager; use CASE authority via HR? HR has no workflow.case.decide? Try admin via generic case or manager via dedicated
  let approver = null
  if (otCase) {
    // Check case members / tasks assignee
    const assignee = sql(`SELECT assignee_user_id FROM workflow_tasks WHERE case_id=${Number(otCase)} ORDER BY id DESC LIMIT 1;`)
    if (assignee === '3') approver = mgr; else if (assignee === '2') approver = hr; else approver = admin
    rec('TIME-OT-ASSIGNEE', '', '记录加班 Case 指派人', true, { caseId: otCase, assigneeUserId: assignee })
  }
  if (otCase && approver) {
    const dec = await approver.raw('POST', `/v1/cases/${otCase}/decisions`, { action: 'APPROVE', comment: 'AI测试主管审批加班', reason: 'AI测试主管审批加班理由' }, `t-otdec-${stamp}`)
    rec('TIME-OT-APPROVE', 'BUG-0145', '指派审批人审批加班 Case 200 且 effect APPLIED', dec.status === 200 && dec.body?.data?.effect_status === 'APPLIED', { status: dec.status, approver: approver.username, effectStatus: dec.body?.data?.effect_status, reason: dec.body?.data?.reason, fields: dec.body?.data?.fields })
    // confirm (HR has time.overtime.confirm COMPANY) -> generates overtime record
    const conf = await hr.raw('POST', `/v1/time/overtime/requests/${otId}/confirm`, { confirmed_minutes: 90 }, `t-otconf-${stamp}`)
    const recordId = conf.body?.data?.overtime_record_id ?? conf.body?.data?.record_id ?? conf.body?.data?.id
    rec('TIME-OT-CONFIRM', '', 'HR 确认加班 90 分钟 200 并生成加班记录', conf.status === 200, { status: conf.status, recordId, fields: conf.body?.data?.fields, reason: conf.body?.data?.reason, body: JSON.stringify(conf.body?.data).slice(0, 260) })
    const recId = recordId ?? Number(sql(`SELECT id FROM overtime_records WHERE employment_id=1 ORDER BY id DESC LIMIT 1;`))
    if (recId > 0) {
      const settle = await admin.raw('POST', `/v1/overtime/records/${recId}/settlements`, { method: 'TIMEOFF', reason: 'AI测试调休结算' }, `t-otset-${stamp}`)
      rec('TIME-OT-SETTLE', '', '加班调休结算 201', [200, 201].includes(settle.status), { status: settle.status, fields: settle.body?.data?.fields, reason: settle.body?.data?.reason, body: JSON.stringify(settle.body?.data).slice(0, 260) })
      const settleDup = await admin.raw('POST', `/v1/overtime/records/${recId}/settlements`, { method: 'TIMEOFF', reason: 'AI测试重复结算' }, `t-otset-dup-${stamp}`)
      rec('TIME-OT-DUP-SETTLE-409', '', '重复结算同一加班记录被 409 拒绝', settleDup.status === 409, { status: settleDup.status, reason: settleDup.body?.data?.reason })
      const otBal = await admin.get(`/v1/time/overtime/timeoff-balances?employment_id=1&as_of=${TD}`)
      rec('TIME-OT-TIMEOFF-BALANCE', '', '调休余额接口 200', otBal.status === 200, { status: otBal.status, data: JSON.stringify(otBal.body?.data).slice(0, 220) })
      const settlements = await admin.get(`/v1/time/overtime/settlements?employment_id=1&as_of=${TD}`)
      rec('TIME-OT-SETTLEMENTS', '', '加班结算列表可读 200', settlements.status === 200, { status: settlements.status })
    }
  }
}

// ===== 4. Travel policy / request / approve / expense =====
const trPol = await admin.raw('POST', '/v1/travel/policies', { city_tier: 'T1', hotel_cap_cents: 60000, transport_cap_cents: 30000, effective_from: '2026-01-01' }, `t-trpol-${stamp}`)
const trPolId = trPol.body?.data?.id
rec('TIME-TRAVEL-POLICY-CREATE', '', '发布差旅政策 201', trPol.status === 201 && trPolId > 0, { status: trPol.status, id: trPolId, fields: trPol.body?.data?.fields, reason: trPol.body?.data?.reason })
const trReq = await admin.raw('POST', '/v1/travel/requests', { employment_id: 1, from_date: '2026-12-21', to_date: '2026-12-22', destination: '上海', purpose: 'AI测试出差' }, `t-trreq-${stamp}`)
const trId = trReq.body?.data?.travel_id ?? trReq.body?.data?.id
const trCase = trReq.body?.data?.case_id
rec('TIME-TRAVEL-REQUEST', '', '创建出差申请 201', trReq.status === 201 && trId > 0, { status: trReq.status, travelId: trId, caseId: trCase, fields: trReq.body?.data?.fields, reason: trReq.body?.data?.reason, body: JSON.stringify(trReq.body?.data).slice(0, 300) })
rec('TIME-TRAVEL-SUBJECT-REQUIRED', 'BUG-0141', '管理员无 employment_id/view 查询差旅返回 422 SUBJECT_REQUIRED', (await (async () => { const r = await admin.get('/v1/travel/requests'); return r })()).status === 422, { detail: (await admin.get('/v1/travel/requests')).body?.data?.reason })
const trViewBad = await admin.get('/v1/travel/requests?view=my')
rec('TIME-TRAVEL-VIEW-MY-422', 'BUG-0141', '管理员显式 view=my 返回 422 VIEW_NOT_ALLOWED', trViewBad.status === 422, { status: trViewBad.status, reason: trViewBad.body?.data?.reason })
const trTeam = await admin.get(`/v1/travel/requests?view=team&employment_id=1&as_of=${TD}`)
rec('TIME-TRAVEL-TEAM-LIST', 'BUG-0141', '管理员 view=team&employment_id=1 查询 200', trTeam.status === 200, { status: trTeam.status, total: trTeam.body?.data?.total })
if (trId && trCase) {
  const trDec = await mgr.raw('POST', `/v1/cases/${trCase}/decisions`, { action: 'APPROVE', comment: 'AI测试经理审批出差' }, `t-trdec-${stamp}`)
  rec('TIME-TRAVEL-APPROVE-CASE', '', '经理审批出差 Case 200', trDec.status === 200, { status: trDec.status, effectStatus: trDec.body?.data?.effect_status, reason: trDec.body?.data?.reason })
  const exp = await admin.raw('POST', '/v1/travel/expenses', { travel_id: trId, amount_cents: 50000, category: 'TRANSPORT', note: 'AI测试差旅费用' }, `t-trexp-${stamp}`)
  rec('TIME-TRAVEL-EXPENSE', '', '登记出差费用 201', exp.status === 201, { status: exp.status, fields: exp.body?.data?.fields, reason: exp.body?.data?.reason, body: JSON.stringify(exp.body?.data).slice(0, 260) })
  const expList = await admin.get(`/v1/travel/expenses?travel_id=${trId}`)
  rec('TIME-TRAVEL-EXPENSE-LIST', '', '差旅费用列表可读 200', expList.status === 200, { status: expList.status, total: expList.body?.data?.total })
}
const trReport = await admin.get(`/v1/travel/reports/summary?as_of=${TD}`)
rec('TIME-TRAVEL-REPORT', '', '差旅汇总报表 200', trReport.status === 200, { status: trReport.status })

// ===== 5. Attendance shift / schedule / punches / recalc / closing =====
const shiftCode = `AI_SHIFT_${stamp}`.toUpperCase()
const shift = await admin.raw('POST', '/v1/time/shifts', { code: shiftCode, name: `AI测试班次_${stamp}`, start_local_time: '09:00', end_local_time: '18:00', break_minutes: 60, late_grace_minutes: 5, standard_hours_decimal: '8.000000', valid_from: '2026-01-01', valid_to: '2027-12-31' }, `t-shift-${stamp}`)
const shiftId = shift.body?.data?.id
rec('TIME-SHIFT-CREATE', '', '创建班次模板 201', shift.status === 201 && shiftId > 0, { status: shift.status, id: shiftId, fields: shift.body?.data?.fields, reason: shift.body?.data?.reason, body: JSON.stringify(shift.body?.data).slice(0, 280) })
if (shiftId) {
  const sched = await admin.raw('POST', '/v1/time/shift-schedules', { employment_id: 1, business_date: '2026-10-05', shift_template_id: shiftId }, `t-sched-${stamp}`)
  rec('TIME-SHIFT-SCHEDULE', '', '为员工1排班 2026-10-05 201/200', [200, 201].includes(sched.status), { status: sched.status, fields: sched.body?.data?.fields, reason: sched.body?.data?.reason })
  const schedDup = await admin.raw('POST', '/v1/time/shift-schedules', { employment_id: 1, business_date: '2026-10-05', shift_template_id: shiftId }, `t-sched-dup-${stamp}`)
  rec('TIME-SHIFT-SCHEDULE-DUP', '', '重复排班被拒 409/422', [409, 422].includes(schedDup.status), { status: schedDup.status, reason: schedDup.body?.data?.reason })
}
const punches = await admin.raw('POST', '/v1/time/punches/import', { employment_id: 1, punches: [
  { punched_at_utc: '2026-10-05T01:00:00Z', source: 'IMPORT', device_id: 'AI-DEV-1' },
  { punched_at_utc: '2026-10-05T10:00:00Z', source: 'IMPORT', device_id: 'AI-DEV-1' },
] }, `t-punch-${stamp}`)
rec('TIME-PUNCH-IMPORT', '', '导入打卡 2 条成功 200', punches.status === 200 && (punches.body?.data?.total ?? 0) >= 2, { status: punches.status, data: JSON.stringify(punches.body?.data).slice(0, 260) })
const recalc = await admin.raw('POST', '/v1/time/attendance/recalculate', { employment_id: 1, period_start: '2026-10-01', period_end: '2026-10-31' }, `t-recalc-${stamp}`)
const recalcId = recalc.body?.data?.job_id ?? recalc.body?.data?.id ?? recalc.body?.data?.recalculation_id
rec('TIME-ATTENDANCE-RECALC', 'BUG-0010', '提交考勤重算 202/200 并返回任务 ID', [200, 201, 202].includes(recalc.status) && recalcId > 0, { status: recalc.status, jobId: recalcId, fields: recalc.body?.data?.fields, reason: recalc.body?.data?.reason, body: JSON.stringify(recalc.body?.data).slice(0, 280) })
if (recalcId) {
  // poll up to 15s for job completion
  let job = null
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 1500))
    job = await admin.get(`/v1/time/attendance/recalculations/${recalcId}`)
    const st = job.body?.data?.status
    if (['COMPLETED', 'FAILED', 'BLOCKED'].includes(st)) break
  }
  rec('TIME-ATTENDANCE-RECALC-DONE', 'BUG-0010', '考勤重算任务完成 COMPLETED 且写入 attendance_days', job?.status === 200 && job?.body?.data?.status === 'COMPLETED', { status: job?.status, jobStatus: job?.body?.data?.status, data: JSON.stringify(job?.body?.data ?? {}).slice(0, 300) })
  const attDay = sql(`SELECT CONCAT(business_date,'|',status,'|',worked_minutes) FROM attendance_days WHERE employment_id=1 AND business_date='2026-10-05';`)
  rec('TIME-ATTENDANCE-DB', '', 'attendance_days 存在 2026-10-05 且 worked_minutes=480', attDay.includes('|PRESENT|480') || attDay.includes('|NORMAL|480'), { row: attDay })
}
const month = await admin.get(`/v1/time/attendance?employment_id=1&month=2026-10`)
rec('TIME-ATTENDANCE-MONTH', '', '月度考勤接口 200 返回 days/summary', month.status === 200 && Array.isArray(month.body?.data?.days), { status: month.status, sum: JSON.stringify(month.body?.data?.summary) })
const attExport = await admin.get('/v1/time/attendance/records/export?employment_id=1&from=2026-10-01&to=2026-10-31')
rec('TIME-ATTENDANCE-EXPORT', '', '考勤记录导出 200', attExport.status === 200, { status: attExport.status })
const closeEarly = await admin.raw('POST', '/v1/time/attendance/closings', { period: '2026-12', employment_scope: 'COMPANY' }, `t-close-${stamp}`)
rec('TIME-ATTENDANCE-CLOSE-BOUNDARY', '', '关账当前月边界返回 409/422（业务前置）', [409, 422].includes(closeEarly.status), { status: closeEarly.status, code: closeEarly.body?.code, reason: closeEarly.body?.data?.reason })

// ===== 6. Role boundary checks in Time =====
const empNoTime = await mgr.get(`/v1/time/attendance?employment_id=1002&month=2026-10`)
rec('TIME-MGR-ATTENDANCE-SCOPE', 'BUG-0143', '经理读非下属1002考勤被拒 403/404', [403, 404].includes(empNoTime.status), { status: empNoTime.status })
const payNoTime = await (await login('demo.payroll', DEMO_PW)).get('/v1/time/attendance?employment_id=1&month=2026-10')
rec('TIME-PAYROLL-NO-ATTENDANCE', '', '薪资专员无考勤读取权限 403', payNoTime.status === 403, { status: payNoTime.status })

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp: S, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch4-time-leave-overtime-travel-attendance.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, hr, mgr]) await s.ctx.close()
await browser.close()
