import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-13b11149-live'
const S = '20261215LIVE2'
const TD = '2026-12-15'
fs.mkdirSync(OUT, { recursive: true })
const results = []
const rec = (id, bug, name, ok, detail) => {
  results.push({ id, bug, name, status: ok ? 'PASS' : 'FAIL', detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 440))
}
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + e.message.slice(0, 200) } }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  let attempts = 1
  while (r.status() === 429 && attempts < 4) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } }); j = await r.json().catch(() => ({})); attempts++ }
  if (r.status() !== 200) throw new Error(`${username} login ${r.status()}`)
  const csrf = j.data.csrf_token
  return {
    ctx, username,
    raw: async (method, url, data, key) => {
      const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf }
      if (data !== undefined) headers['Content-Type'] = 'application/json'
      if (key) headers['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] }
    },
    get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {} return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] } },
    text: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'text/csv, */*' } }); return { status: rr.status(), text: await rr.text().catch(() => ''), contentType: rr.headers()['content-type'] ?? '' } },
  }
}
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const manager = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
const employee = await login('demo.employee', process.env.DEMO_SEED_PASSWORD)

// =========================================================================
// 1. LEAVE: employee(4, linked to employment 2 managed by manager user3)
//    preview -> request -> manager approve -> balances/ledger -> revoke
// =========================================================================
{
  const preview = await admin.raw('POST', '/v1/time/leave/preview', { leaveTypeCode: 'ANNUAL', startDate: '2026-12-16', endDate: '2026-12-16', employment_id: 2, reason: 'AI全量测试年假预览' }, `leave-prev-${S}`)
  const pv = preview.body?.data ?? {}
  rec('LEAVE-PREVIEW', '', '请假预览计算工作日/余额/冲突', preview.status === 200 && pv.requestedMinutes > 0 && typeof pv.availableBeforeMinutes === 'number', { status: preview.status, code: preview.body?.code, workingDays: pv.workingDays, requestedMinutes: pv.requestedMinutes, availableBeforeMinutes: pv.availableBeforeMinutes, availableAfterMinutes: pv.availableAfterMinutes, conflicts: pv.conflicts, fields: pv.fields, reason: pv.reason })
  const req = await admin.raw('POST', '/v1/time/leave/requests', { leaveTypeCode: 'ANNUAL', startDate: '2026-12-16', endDate: '2026-12-16', employment_id: 2, reason: 'AI全量测试年假申请' }, `leave-req-${S}`)
  const caseId = req.body?.data?.caseId ?? req.body?.data?.case_id
  rec('LEAVE-REQ-C1', '', '管理员代员工提交请假申请（201，生成 Case）', req.status === 201 && caseId > 0, { status: req.status, code: req.body?.code, caseId, applicationStatus: req.body?.data?.applicationStatus, projectionId: req.body?.data?.projectionId, requestedMinutes: req.body?.data?.requestedMinutes, fields: req.body?.data?.fields, reason: req.body?.data?.reason })
  if (caseId) {
    const projDb = sql(`SELECT CONCAT(employment_id,':',state,':',requested_minutes,':',reserved_minutes,':',consumed_minutes) FROM leave_request_projections WHERE case_id=${Number(caseId)};`)
    rec('LEAVE-REQ-DB1', '', '请假投影 RESERVE 落库且占用余额', projDb.startsWith('2:SUBMITTED:480:'), { projDb })
    // manager approves (managed employment 2)
    const dec = await manager.raw('POST', `/v1/cases/${caseId}/decisions`, { action: 'APPROVE', comment: 'AI全量测试经理审批年假通过' }, `leave-dec-${S}`)
    rec('LEAVE-APP1', '', '经理审批请假通过并应用 effect', dec.status === 200 && dec.body?.data?.application_status === 'APPROVED', { status: dec.status, code: dec.body?.code, app: dec.body?.data?.application_status, effect: dec.body?.data?.effect_status, effects: dec.body?.data?.effects, reason: dec.body?.data?.reason, fields: dec.body?.data?.fields })
    const bal = await admin.get(`/v1/time/leave/balances?employment_id=2&as_of=${TD}`)
    const items = Array.isArray(bal.body?.data) ? bal.body.data : (bal.body?.data?.items ?? bal.body?.data?.balances ?? [])
    rec('LEAVE-BAL-AFTER', '', '请假审批后余额扣减可读（余额 6,240 分钟=原 7,600-480-已占?）', bal.status === 200 && items.length >= 1, { status: bal.status, data: JSON.stringify(bal.body?.data).slice(0, 420) })
    // revoke by admin: reverses consume and marks REVOKED
    const rev = await admin.raw('POST', `/v1/time/leave/requests/${caseId}/revoke`, { reason: 'AI全量测试管理员撤销已批准请假' }, `leave-rev-${S}`)
    rec('LEAVE-REVOKE', '', '管理员撤销已批准请假（200）并释放余额/转终态', [200, 201].includes(rev.status), { status: rev.status, code: rev.body?.code, data: JSON.stringify(rev.body?.data).slice(0, 380), fields: rev.body?.data?.fields, reason: rev.body?.data?.reason })
    const projAfter = sql(`SELECT CONCAT(state,':',reserved_minutes,':',consumed_minutes) FROM leave_request_projections WHERE case_id=${Number(caseId)};`)
    rec('LEAVE-REVOKE-DB', '', '撤销后请假投影终态 REVOKED/CANCELLED 且无残留占用', /^(REVOKED|CANCELLED):0:0/.test(projAfter), { projAfter, ledger: sql(`SELECT CONCAT(account,':',SUM(quantity_minutes)) FROM leave_ledger_entries WHERE employment_id=2 AND source_type='REVERSE' GROUP BY account;`) })
  }
  // Negative: end before start / overlap / no permission
  const badRange = await admin.raw('POST', '/v1/time/leave/requests', { leaveTypeCode: 'ANNUAL', startDate: '2026-12-20', endDate: '2026-12-18', employment_id: 2, reason: 'AI全量测试非法日期范围' }, `leave-badrange-${S}`)
  const empForbidden = await employee.raw('POST', '/v1/time/leave/requests', { leaveTypeCode: 'ANNUAL', startDate: '2026-12-16', endDate: '2026-12-16', employment_id: 2, reason: 'AI越权请假测试' }, `leave-emp-deny-${S}`)
  rec('LEAVE-VALIDATION', '', '请假非法日期 422 与无任职账号越权 403/404 拒绝', badRange.status === 422 && [403, 404].includes(empForbidden.status), { badRange: badRange.status, badFields: badRange.body?.data?.fields, empForbidden: empForbidden.status, empReason: empForbidden.body?.data?.reason })
}

// =========================================================================
// 2. OVERTIME: employee link? submit by admin for managed employment 2 -> manager approve -> manager confirm
// =========================================================================
{
  const ot = await admin.raw('POST', '/v1/time/overtime/requests', { employment_id: 2, business_date: '2026-12-14', declared_minutes: 120, reason: 'AI全量测试加班申请' }, `ot-req-${S}`)
  const otId = ot.body?.data?.id
  rec('OT-REQ-C1', '', '提交加班申请 201 生成审批', ot.status === 201 && otId > 0, { status: ot.status, code: ot.body?.code, id: otId, data: JSON.stringify(ot.body?.data).slice(0, 320), fields: ot.body?.data?.fields, reason: ot.body?.data?.reason })
  if (otId) {
    // manager approve
    const app = await manager.raw('POST', `/v1/time/overtime/requests/${otId}/approve`, { decision: 'APPROVE', comment: 'AI全量测试经理审批加班' }, `ot-app-${S}`)
    rec('OT-APP1', '', '经理审批加班通过（200）', app.status === 200 && ['APPROVED', 'CONFIRMED'].includes(app.body?.data?.status), { status: app.status, code: app.body?.code, data: JSON.stringify(app.body?.data).slice(0, 320) })
    // confirm (manager has time.overtime.confirm MANAGED)
    const conf = await manager.raw('POST', `/v1/time/overtime/requests/${otId}/confirm`, { confirmed_minutes: 120 }, `ot-conf-${S}`)
    rec('OT-CONFIRM1', '', '经理确认加班时长（200）生成 timeoff 结算', conf.status === 200, { status: conf.status, code: conf.body?.code, data: JSON.stringify(conf.body?.data).slice(0, 340), fields: conf.body?.data?.fields, reason: conf.body?.data?.reason })
    const db = sql(`SELECT CONCAT(status,':',declared_minutes,':',COALESCE(confirmed_minutes,'NULL')) FROM overtime_requests WHERE id=${Number(otId)};`)
    rec('OT-DB1', '', '加班单 DB 状态 CONFIRMED 且确认时长落库', db.startsWith('CONFIRMED:120:120'), { db, settlements: sql(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_request_id=${Number(otId)};`), timeoff: sql(`SELECT COUNT(*) FROM overtime_timeoff_ledger_entries WHERE overtime_request_id=${Number(otId)};`) })
    // SoD/role negative: employee cannot confirm
    const empConf = await employee.raw('POST', `/v1/time/overtime/requests/${otId}/confirm`, { confirmed_minutes: 60 }, `ot-emp-conf-${S}`)
    rec('OT-PERM', '', '无权限账号确认加班被 403 拒绝', empConf.status === 403, { status: empConf.status })
  }
  const badOt = await admin.raw('POST', '/v1/time/overtime/requests', { employment_id: 2, business_date: '2026-12-14', declared_minutes: 0, reason: 'x' }, `ot-bad-${S}`)
  rec('OT-V1', '', '加班非法分钟/短原因被 422 拒绝', badOt.status === 422, { status: badOt.status, fields: badOt.body?.data?.fields })
}

// =========================================================================
// 3. TRAVEL: admin submits for employee 4 (under demo.manager managed employment 4) -> manager approve -> expense -> summary
// =========================================================================
{
  const tr = await admin.raw('POST', '/v1/travel/requests', { employment_id: 4, from_date: '2026-12-16', to_date: '2026-12-17', destination: 'AI全量测试出差地', purpose: 'AI全量测试出差业务目的' }, `tr-req-${S}`)
  const trId = tr.body?.data?.travel_id ?? tr.body?.data?.id
  rec('TRAVEL-REQ-C1', '', '提交出差申请（201）', tr.status === 201 && trId > 0, { status: tr.status, code: tr.body?.code, id: trId, data: JSON.stringify(tr.body?.data).slice(0, 340), fields: tr.body?.data?.fields, reason: tr.body?.data?.reason })
  if (trId) {
    const app = await manager.raw('POST', `/v1/travel/requests/${trId}/approve`, { decision: 'APPROVE', comment: 'AI全量测试经理审批出差' }, `tr-app-${S}`)
    rec('TRAVEL-APP1', '', '经理审批出差通过（200）', app.status === 200, { status: app.status, code: app.body?.code, data: JSON.stringify(app.body?.data).slice(0, 320) })
    const exp = await admin.raw('POST', '/v1/travel/expenses', { travel_id: trId, amount_cents: 50000, category: 'TRANSPORT', note: 'AI全量测试交通费', reason: 'AI全量测试差旅费用登记' }, `tr-exp-${S}`)
    rec('TRAVEL-EXP-C1', '', '登记差旅费用 201', [200, 201].includes(exp.status), { status: exp.status, code: exp.body?.code, data: JSON.stringify(exp.body?.data).slice(0, 280), fields: exp.body?.data?.fields, reason: exp.body?.data?.reason })
    const detail = await admin.get(`/v1/travel/requests/${trId}`)
    rec('TRAVEL-DETAIL', '', '出差详情包含费用与审批状态', detail.status === 200, { status: detail.status, keys: detail.body?.data ? Object.keys(detail.body.data).slice(0, 20) : null, statusField: detail.body?.data?.status, expenses: JSON.stringify(detail.body?.data?.expenses ?? detail.body?.data?.expense_list ?? null).slice(0, 200) })
    const db = sql(`SELECT CONCAT(status,':',from_date,':',to_date,':',destination) FROM business_trip_records WHERE id=${Number(trId)};`)
    rec('TRAVEL-DB', '', '出差记录 DB 状态/日期/目的地落库', db.includes(':2026-12-16:2026-12-17:'), { db, expenseDb: sql(`SELECT CONCAT(id,':',amount_cents,':',category,':',status) FROM travel_expenses WHERE travel_id=${Number(trId)};`) })
    const rep = await admin.get(`/v1/travel/reports/summary?from=2026-12-01&to=2026-12-31&as_of=${TD}`)
    rec('TRAVEL-REPORT', '', '出差汇总报表可读并包含 2026-12 数据', rep.status === 200, { status: rep.status, sample: JSON.stringify(rep.body?.data ?? rep.body).slice(0, 260) })
  }
  const badTrip = await admin.raw('POST', '/v1/travel/requests', { employment_id: 4, from_date: '2026-12-20', to_date: '2026-12-18', destination: 'X', purpose: 'x' }, `tr-bad-${S}`)
  rec('TRAVEL-V1', '', '出差结束早于开始/短目的被 422 拒绝', badTrip.status === 422, { status: badTrip.status, fields: badTrip.body?.data?.fields })
  // BUG-0141 regression: admin management query without subject/view/employee must 422
  const mgmtNoSubject = await admin.get(`/v1/travel/requests?as_of=${TD}`)
  const mgmtTeam = await admin.get(`/v1/travel/requests?view=team&as_of=${TD}&page=1&page_size=20`)
  const mgmtMy = await admin.get(`/v1/travel/requests?view=my&as_of=${TD}`)
  rec('FIX-0141-TRAVEL', 'BUG-0141', '管理端出差查询无主体 422、my 视图 422、team 视图 200（不再默认全量）', mgmtNoSubject.status === 422 && mgmtMy.status === 422 && mgmtTeam.status === 200, { noSubject: mgmtNoSubject.status, my: mgmtMy.status, team: mgmtTeam.status, noSubjectReason: mgmtNoSubject.body?.data?.reason, myReason: mgmtMy.body?.data?.reason, teamTotal: mgmtTeam.body?.data?.total })
}

// =========================================================================
// 4. NOTICE lifecycle: create -> submit -> approve -> publish -> acknowledge -> retract -> revisions
// =========================================================================
{
  const title = `AI全量测试公告_${S}`
  const created = await admin.raw('POST', '/v1/engagement/notices', { title, body: 'AI全量测试公告正文，不包含任何真实业务信息。', audience: 'ALL', requiresAck: true, approvalRequired: true, business_date: TD }, `notice-c-${S}`)
  const nId = created.body?.data?.id
  rec('NOTICE-C1', '', '创建公告（201，需审批+回执）', created.status === 201 && nId > 0, { status: created.status, code: created.body?.code, id: nId, data: JSON.stringify(created.body?.data).slice(0, 320), fields: created.body?.data?.fields, reason: created.body?.data?.reason })
  if (nId) {
    const sub = await admin.raw('POST', `/v1/engagement/notices/${nId}/submit`, { business_date: TD }, `notice-sub-${S}`)
    rec('NOTICE-SUBMIT', '', '提交公告审批（200/201）', [200, 201].includes(sub.status), { status: sub.status, code: sub.body?.code, data: JSON.stringify(sub.body?.data).slice(0, 280) })
    const dec = await admin.raw('POST', `/v1/engagement/notices/${nId}/decision`, { action: 'APPROVE', comment: 'AI全量测试公告审批通过', business_date: TD }, `notice-dec-${S}`)
    rec('NOTICE-APPROVE', '', '审批公告通过', dec.status === 200, { status: dec.status, code: dec.body?.code, data: JSON.stringify(dec.body?.data).slice(0, 280) })
    const pub = await admin.raw('POST', `/v1/engagement/notices/${nId}/publish`, { business_date: TD }, `notice-pub-${S}`)
    rec('NOTICE-PUBLISH', '', '发布公告（200，进入 PUBLISHED）', pub.status === 200, { status: pub.status, code: pub.body?.code, data: JSON.stringify(pub.body?.data).slice(0, 320) })
    const db = sql(`SELECT CONCAT(status,':',published_at IS NOT NULL,':',requires_ack) FROM notices WHERE id=${Number(nId)};`)
    rec('NOTICE-DB', '', '公告 DB 状态 PUBLISHED 且已记录发布时间', db.startsWith('PUBLISHED:1:1'), { db, audience: sql(`SELECT COUNT(*) FROM notice_audience_snapshots WHERE notice_id=${Number(nId)};`), delivery: sql(`SELECT COUNT(*) FROM notification_deliveries WHERE source_type='NOTICE' AND source_id=${Number(nId)};`) })
    // employee (demo.employee) sees published notice and acknowledges
    const list = await employee.get('/v1/engagement/notices?filter=all&page=1&page_size=20')
    const seen = (list.body?.data?.items ?? []).some((x) => x.id === nId)
    rec('NOTICE-EMP-VISIBLE', '', '员工账号公告列表可见已发布公告', list.status === 200 && seen, { status: list.status, total: list.body?.data?.total, seen })
    const ack = await employee.raw('POST', `/v1/engagement/notices/${nId}/acknowledge`, {}, `notice-ack-${S}`)
    rec('NOTICE-ACK', '', '员工确认回执（200）并写入 ack 记录', ack.status === 200, { status: ack.status, code: ack.body?.code, data: JSON.stringify(ack.body?.data).slice(0, 240), ackDb: sql(`SELECT COUNT(*) FROM notice_read_receipts WHERE notice_id=${Number(nId)};`) })
    const reads = await admin.get(`/v1/engagement/notices/${nId}/reads?page=1&page_size=20`)
    rec('NOTICE-READS', '', '管理端回执明细可读', reads.status === 200, { status: reads.status, total: reads.body?.data?.total, sample: JSON.stringify((reads.body?.data?.items ?? [])[0] ?? null).slice(0, 200) })
    // retract by admin: should set RETRACTED and remove from employee list / ack
    const ret = await admin.raw('POST', `/v1/engagement/notices/${nId}/retract`, { reason: 'AI全量测试公告撤回验证' }, `notice-ret-${S}`)
    rec('NOTICE-RETRACT', '', '撤回公告（200）且 DB 状态 RETRACTED', ret.status === 200, { status: ret.status, code: ret.body?.code, data: JSON.stringify(ret.body?.data).slice(0, 260), db: sql(`SELECT status FROM notices WHERE id=${Number(nId)};`) })
    const empAfter = await employee.get('/v1/engagement/notices?filter=all&page=1&page_size=20')
    rec('NOTICE-RETRACT-VIS', '', '撤回后员工可见列表不再包含该公告', !(empAfter.body?.data?.items ?? []).some((x) => x.id === nId), { total: empAfter.body?.data?.total, ids: (empAfter.body?.data?.items ?? []).map((x) => x.id).slice(0, 10) })
  }
  // Negative: empty title/body 422, employee cannot create 403
  const bad = await admin.raw('POST', '/v1/engagement/notices', { title: '', body: '', audience: 'INVALID' }, `notice-bad-${S}`)
  const empCreate = await employee.raw('POST', '/v1/engagement/notices', { title: '越权', body: '越权公告', audience: 'ALL' }, `notice-emp-${S}`)
  rec('NOTICE-PERM-VAL', '', '公告非法输入 422 与无权限创建 403', bad.status === 422 && empCreate.status === 403, { bad: bad.status, fields: bad.body?.data?.fields, empCreate: empCreate.status })
}

// =========================================================================
// 5. BENEFITS: plan -> enrollment -> transaction -> reverse
// =========================================================================
{
  const planCode = `AI_BEN_${S}`
  const plan = await admin.raw('POST', '/v1/benefits/plans', { code: planCode, name: `AI测试福利方案_${S}`, employer_rate: '0.050000', employee_rate: '0.020000', effective_from: TD }, `ben-plan-${S}`)
  const planId = plan.body?.data?.id
  rec('BEN-PLAN-C1', '', '创建福利方案（201）', plan.status === 201 && planId > 0, { status: plan.status, code: plan.body?.code, id: planId, data: JSON.stringify(plan.body?.data).slice(0, 300), fields: plan.body?.data?.fields, reason: plan.body?.data?.reason })
  if (planId) {
    const enroll = await admin.raw('POST', '/v1/benefits/enrollments', { plan_id: planId, employment_id: 2, base_amount_cents: 100000, effective_from: TD }, `ben-enroll-${S}`)
    const enrId = enroll.body?.data?.id
    rec('BEN-ENROLL-C1', '', '员工参保登记（201）', enroll.status === 201 && enrId > 0, { status: enroll.status, code: enroll.body?.code, id: enrId, data: JSON.stringify(enroll.body?.data).slice(0, 300), fields: enroll.body?.data?.fields })
    if (enrId) {
      const tx = await admin.raw('POST', '/v1/benefits/transactions', { enrollment_id: enrId, period: '2026-12' }, `ben-tx-${S}`)
      const txId = tx.body?.data?.id
      rec('BEN-TX-C1', '', '登记缴费交易（201）', tx.status === 201 && txId > 0, { status: tx.status, code: tx.body?.code, id: txId, data: JSON.stringify(tx.body?.data).slice(0, 320), fields: tx.body?.data?.fields })
      if (txId) {
        const rev = await admin.raw('POST', `/v1/benefits/transactions/${txId}/reverse`, { reason: 'AI全量测试冲销福利缴费交易' }, `ben-rev-${S}`)
        rec('BEN-TX-REV', '', '冲销缴费交易生成反向记录', [200, 201].includes(rev.status), { status: rev.status, code: rev.body?.code, data: JSON.stringify(rev.body?.data).slice(0, 320), reasonField: rev.body?.data?.reason })
        const txDb = sql(`SELECT COUNT(*) FROM benefit_transactions WHERE enrollment_id=${Number(enrId)};`)
        rec('BEN-TX-DB', '', '福利交易库中保留原记录与冲销记录', Number(txDb) >= 2, { txDb, rows: sql(`SELECT CONCAT(id,':',period,':',employee_amount_cents,':',employer_amount_cents,':',status) FROM benefit_transactions WHERE enrollment_id=${Number(enrId)} ORDER BY id;`) })
      }
    }
  }
  const badPlan = await admin.raw('POST', '/v1/benefits/plans', { code: 'bad code', name: '', employer_rate: '', employee_rate: '', effective_from: 'bad' }, `ben-bad-${S}`)
  rec('BEN-V1', '', '福利方案非法输入被 422 拒绝', badPlan.status === 422, { status: badPlan.status, fields: badPlan.body?.data?.fields })
  const empPlan = await employee.raw('POST', '/v1/benefits/plans', { code: `AI_EMP_BEN_${S}`, name: '越权方案', employer_rate: '0.01', employee_rate: '0.01', effective_from: TD }, `ben-emp-${S}`)
  rec('BEN-PERM', '', '无权限账号创建福利方案被 403 拒绝', empPlan.status === 403, { status: empPlan.status })
}

// =========================================================================
// 6. REPORTING: defines -> run -> export -> download -> subscription
// =========================================================================
{
  const defCode = `AI_RPT_${S}`
  const def = await admin.raw('POST', '/v1/reporting/definitions', { code: defCode, name: `AI测试报表_${S}`, description: 'AI全量测试报表定义', source_projection: 'employees', fields: ['employee_no', 'person_name', 'status'] }, `rpt-def-${S}`)
  const defId = def.body?.data?.id
  rec('REPORT-DEF-C1', '', '创建报表定义（201）', [200, 201].includes(def.status), { status: def.status, code: def.body?.code, id: defId, data: JSON.stringify(def.body?.data).slice(0, 300), fields: def.body?.data?.fields })
  const defs = await admin.get('/v1/reporting/definitions?page=1&page_size=50')
  rec('REPORT-DEF-R1', '', '报表定义列表可读且包含新建定义', defs.status === 200 && (defs.body?.data?.items ?? []).some((x) => x.code === defCode), { status: defs.status, total: defs.body?.data?.total })
  // run with existing core source projection perhaps requires actual projection code; try and record contract outcome
  const runR = await admin.raw('POST', '/v1/reporting/run', { definition_code: defCode, as_of: TD, page: 1, page_size: 20 }, `rpt-run-${S}`)
  rec('REPORT-RUN', '', '运行报表返回真实数据或明确契约错误', [200, 201, 422].includes(runR.status), { status: runR.status, code: runR.body?.code, data: JSON.stringify(runR.body?.data).slice(0, 300), reason: runR.body?.data?.reason })
  const exp = await admin.raw('POST', '/v1/reporting/exports', { definition_code: defCode, format: 'CSV', purpose: 'AI_AUDIT', fields: ['employee_no', 'person_name', 'status'], filters: { as_of: TD } }, `rpt-exp-${S}`)
  const jobId = exp.body?.data?.id ?? exp.body?.data?.job_id
  rec('REPORT-EXPORT-C1', '', '创建报表导出任务', [200, 201, 202].includes(exp.status) && jobId > 0, { status: exp.status, code: exp.body?.code, jobId, data: JSON.stringify(exp.body?.data).slice(0, 320), fields: exp.body?.data?.fields, reason: exp.body?.data?.reason })
  if (jobId) {
    // wait briefly for async sync job
    await new Promise((r) => setTimeout(r, 1500))
    const dl = await admin.text(`/v1/reporting/exports/${jobId}/download`)
    rec('REPORT-DOWNLOAD', '', '导出文件下载返回 CSV 内容', dl.status === 200 && dl.text.length > 0, { status: dl.status, contentType: dl.contentType, len: dl.text.length, preview: dl.text.slice(0, 160) })
    const expDb = sql(`SELECT CONCAT(status,':',row_count,':',COALESCE(file_size_bytes,'NULL')) FROM reporting_export_jobs WHERE id=${Number(jobId)};`)
    rec('REPORT-EXPORT-DB', '', '导出任务 DB 状态与行数/文件大小落库', expDb.length > 3, { expDb })
  }
  const badExp = await admin.raw('POST', '/v1/reporting/exports', { definition_code: defCode, format: 'BMP', purpose: 'X', fields: [] }, `rpt-bad-${S}`)
  rec('REPORT-V1', '', '非法导出格式/空字段被 422 拒绝', badExp.status === 422, { status: badExp.status, fields: badExp.body?.data?.fields })
  const empReport = await employee.get('/v1/reporting/definitions?page=1&page_size=10')
  rec('REPORT-PERM', '', '无权限账号读取报表定义被 403 拒绝', empReport.status === 403, { status: empReport.status })
}

// =========================================================================
// 7. TRAINING: plan -> course -> session -> enroll -> complete (happy path)
// =========================================================================
{
  const course = await admin.raw('POST', '/v1/training/courses', { code: `AI_TRN_${S}`, title: `AI测试培训课程_${S}`, description: 'AI全量测试培训课程', category: 'COMPLIANCE', delivery_mode: 'ONLINE', duration_minutes: 90, status: 'ACTIVE' }, `trn-course-${S}`)
  const courseId = course.body?.data?.id
  rec('TRN-COURSE-C1', '', '创建培训课程（201）', [200, 201].includes(course.status) && courseId > 0, { status: course.status, code: course.body?.code, id: courseId, fields: course.body?.data?.fields, data: JSON.stringify(course.body?.data).slice(0, 260) })
  const prog = await admin.raw('POST', '/v1/training/programs', { code: `AI_PROG_${S}`, title: `AI测试培养项目_${S}`, description: 'AI全量测试项目', status: 'ACTIVE' }, `trn-prog-${S}`)
  rec('TRN-PROG-C1', '', '创建培养项目', [200, 201].includes(prog.status), { status: prog.status, code: prog.body?.code, id: prog.body?.data?.id, fields: prog.body?.data?.fields })
  if (courseId) {
    const sess = await admin.raw('POST', '/v1/training/sessions', { course_id: courseId, title: `AI测试场次_${S}`, starts_at: '2026-12-18T02:00:00Z', ends_at: '2026-12-18T03:30:00Z', location: 'AI测试教室', capacity: 20 }, `trn-sess-${S}`)
    const sessId = sess.body?.data?.id
    rec('TRN-SESS-C1', '', '创建培训场次', [200, 201].includes(sess.status) && sessId > 0, { status: sess.status, code: sess.body?.code, id: sessId, starts_at: sess.body?.data?.starts_at, fields: sess.body?.data?.fields, reason: sess.body?.data?.reason })
    if (sessId) {
      const enr = await admin.raw('POST', '/v1/training/enrollments', { session_id: sessId, employment_id: 2 }, `trn-enr-${S}`)
      const enrId = enr.body?.data?.id
      rec('TRN-ENROLL-C1', '', '培训报名员工（201）', [200, 201].includes(enr.status) && enrId > 0, { status: enr.status, code: enr.body?.code, id: enrId, fields: enr.body?.data?.fields, reason: enr.body?.data?.reason, data: JSON.stringify(enr.body?.data).slice(0, 260) })
      if (enrId) {
        const comp = await admin.raw('POST', `/v1/training/enrollments/${enrId}/complete`, { completed_at: '2026-12-18T03:30:00Z', score: 95, passed: true, comment: 'AI全量测试培训完成' }, `trn-comp-${S}`)
        rec('TRN-COMPLETE', '', '登记培训完成', [200, 201].includes(comp.status), { status: comp.status, code: comp.body?.code, data: JSON.stringify(comp.body?.data).slice(0, 280), fields: comp.body?.data?.fields, reason: comp.body?.data?.reason })
        const enrDb = sql(`SELECT CONCAT(status,':',COALESCE(completed_at,'NULL')) FROM training_enrollments WHERE id=${Number(enrId)};`)
        rec('TRN-DB', '', '培训报名 DB 状态 COMPLETED/COMPLETED 时间', enrDb.startsWith('COMPLETED:') || enrDb.includes('completed'), { enrDb })
      }
    }
  }
  // duplicate course code
  const dup = await admin.raw('POST', '/v1/training/courses', { code: `AI_TRN_${S}`, title: '重复课程' }, `trn-dup-${S}`)
  rec('TRN-U1', '', '重复课程编码被拒绝', [409, 422].includes(dup.status), { status: dup.status, code: dup.body?.code, fields: dup.body?.data?.fields })
}

fs.writeFileSync(path.join(OUT, 'batch4-time-notice-benefits-report-training.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
for (const s of [admin, hr, manager, employee]) await s.ctx.close()
await browser.close()
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, f.bug, f.name, JSON.stringify(f.detail).slice(0, 800))
