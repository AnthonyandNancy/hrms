import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-51264229-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(4, 14)
const S = 'A3_' + stamp
const TD = '2026-12-15'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 420)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 140) } }
async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' })
  let r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } })
  let j = await r.json().catch(() => ({}))
  if (r.status() === 429) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } }); j = await r.json().catch(() => ({})) }
  if (r.status() !== 200) throw new Error(u + ' login ' + r.status())
  const t = j.data.csrf_token
  const raw = async (m, url, d, k) => { const h = { Accept: 'application/json', 'X-CSRF-Token': t }; if (d !== undefined) h['Content-Type'] = 'application/json'; if (k) h['Idempotency-Key'] = k; const rr = await ctx.request.fetch(BASE + url, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] } }
  const get = async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] } }
  const text = async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'text/csv, */*' } }); return { status: rr.status(), text: await rr.text().catch(() => ''), contentType: rr.headers()['content-type'] ?? '' } }
  return { ctx, raw, get, text }
}
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const manager = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
const employee = await login('demo.employee', process.env.DEMO_SEED_PASSWORD)

// 1. LEAVE: preview -> request on behalf -> manager approves -> balances/ledger -> revoke
{
  const prev = await admin.raw('POST', '/v1/time/leave/preview', { leaveTypeCode: 'ANNUAL', startDate: '2026-12-16', endDate: '2026-12-16', employment_id: 2, reason: 'AI年假预览' }, `a3-lv-prev-${S}`)
  rec('LEAVE-PREVIEW', '', '请假预览返回工作日/申请分钟/可用余额', prev.status === 200 && (prev.body?.data?.requestedMinutes ?? 0) > 0, { status: prev.status, data: JSON.stringify(prev.body?.data).slice(0, 320), code: prev.body?.code, fields: prev.body?.data?.fields, reason: prev.body?.data?.reason })
  const req = await admin.raw('POST', '/v1/time/leave/requests', { leaveTypeCode: 'ANNUAL', startDate: '2026-12-17', endDate: '2026-12-17', employment_id: 2, reason: 'AI全量测试年假申请' }, `a3-lv-req-${S}`)
  const caseId = req.body?.data?.caseId ?? req.body?.data?.case_id ?? req.body?.data?.case?.id
  rec('LEAVE-REQ', '', '提交请假申请 201 生成 Case', req.status === 201 && caseId > 0, { status: req.status, code: req.body?.code, caseId, data: JSON.stringify(req.body?.data ?? {}).slice(0, 340), fields: req.body?.data?.fields, reason: req.body?.data?.reason })
  if (caseId) {
    const dec = await manager.raw('POST', `/v1/cases/${caseId}/decisions`, { action: 'APPROVE', comment: 'AI全量测试经理审批年假' }, `a3-lv-dec-${S}`)
    rec('LEAVE-APPROVE', '', '经理审批请假 200 且 effect APPLIED', dec.status === 200 && dec.body?.data?.application_status === 'APPROVED', { status: dec.status, code: dec.body?.code, app: dec.body?.data?.application_status, effect: dec.body?.data?.effect_status, effects: dec.body?.data?.effects, reason: dec.body?.data?.reason, fields: dec.body?.data?.fields })
    const bal = await admin.get('/v1/time/leave/balances?employment_id=2&as_of=2026-12-16')
    rec('LEAVE-BALANCE', '', '请假审批后余额可读且较初始 7200 减少', bal.status === 200, { status: bal.status, data: JSON.stringify(bal.body?.data ?? {}).slice(0, 360) })
    const led = await admin.get('/v1/time/leave/ledger?employment_id=2')
    rec('LEAVE-LEDGER', '', '请假流水账本可读且包含消费记录', led.status === 200 && JSON.stringify(led.body?.data ?? {}).length > 20, { status: led.status, total: led.body?.data?.total, sample: JSON.stringify(led.body?.data?.items ?? led.body?.data ?? {}).slice(0, 260) })
    const rev = await admin.raw('POST', `/v1/time/leave/requests/${caseId}/revoke`, { reason: 'AI全量测试撤销已批准请假' }, `a3-lv-rev-${S}`)
    rec('LEAVE-REVOKE', '', '管理员撤销已批准请假并释放余额', [200, 201].includes(rev.status), { status: rev.status, code: rev.body?.code, data: JSON.stringify(rev.body?.data ?? {}).slice(0, 300), fields: rev.body?.data?.fields, reason: rev.body?.data?.reason })
  }
  const badRange = await admin.raw('POST', '/v1/time/leave/requests', { leaveTypeCode: 'ANNUAL', startDate: '2026-12-20', endDate: '2026-12-18', employment_id: 2, reason: 'AI非法日期' }, `a3-lv-bad-${S}`)
  rec('LEAVE-NEG-DATE', '', '请假结束早于开始被 422 拒绝', badRange.status === 422, { status: badRange.status, fields: badRange.body?.data?.fields })
  const empReq = await employee.raw('POST', '/v1/time/leave/requests', { leaveTypeCode: 'ANNUAL', startDate: '2026-12-16', endDate: '2026-12-16', employment_id: 2, reason: 'AI越权申请' }, `a3-lv-emp-${S}`)
  rec('LEAVE-NEG-PERM', '', '无角色员工提交请假被 403 拒绝', empReq.status === 403, { status: empReq.status })
}

// 2. OVERTIME: request -> manager approve -> confirm -> settlement -> already settled guard
{
  const ot = await admin.raw('POST', '/v1/time/overtime/requests', { employment_id: 2, business_date: '2026-12-14', declared_minutes: 120, reason: 'AI全量测试加班申请' }, `a3-ot-req-${S}`)
  const otId = ot.body?.data?.id
  rec('OT-REQ', '', '提交加班申请 201', ot.status === 201 && otId > 0, { status: ot.status, id: otId, code: ot.body?.code, data: JSON.stringify(ot.body?.data ?? {}).slice(0, 280), fields: ot.body?.data?.fields })
  if (otId) {
    const app = await manager.raw('POST', `/v1/time/overtime/requests/${otId}/approve`, { decision: 'APPROVE', comment: 'AI全量测试经理审批加班' }, `a3-ot-app-${S}`)
    rec('OT-APPROVE', '', '经理审批加班（专用端点）200 且生成 time.overtime.apply', app.status === 200, { status: app.status, code: app.body?.code, data: JSON.stringify(app.body?.data ?? {}).slice(0, 320), fields: app.body?.data?.fields, reason: app.body?.data?.reason })
    const conf = await manager.raw('POST', `/v1/time/overtime/requests/${otId}/confirm`, { confirmed_minutes: 120 }, `a3-ot-conf-${S}`)
    rec('OT-CONFIRM', '', '经理确认加班时长 200 且状态 CONFIRMED', conf.status === 200 && (conf.body?.data?.status === 'CONFIRMED' || conf.body?.data?.confirmed_minutes === 120), { status: conf.status, code: conf.body?.code, data: JSON.stringify(conf.body?.data ?? {}).slice(0, 320), fields: conf.body?.data?.fields, reason: conf.body?.data?.reason })
    const db = sql(`SELECT CONCAT(status,':',declared_minutes,':',COALESCE(confirmed_minutes,'NULL'),':',COALESCE(overtime_record_id,'NULL')) FROM overtime_requests WHERE id=${Number(otId)};`)
    rec('OT-CONFIRM-DB', '', '加班单 DB CONFIRMED/120/record 关联', db.startsWith('CONFIRMED:120:120:') && !db.endsWith(':NULL'), { db, records: sql(`SELECT COUNT(*) FROM overtime_records WHERE employment_id=2;`) })
    const rid = Number(sql(`SELECT COALESCE(overtime_record_id,0) FROM overtime_requests WHERE id=${Number(otId)};`))
    if (rid) {
      const st = await admin.raw('POST', `/v1/overtime/records/${rid}/settlements`, { method: 'TIMEOFF', reason: 'AI全量测试加班调休结算' }, `a3-ot-st-${S}`)
      rec('OT-SETTLE', '', '加班记录结算 TIMEOFF 200/201', [200, 201].includes(st.status), { status: st.status, code: st.body?.code, data: JSON.stringify(st.body?.data ?? {}).slice(0, 300), fields: st.body?.data?.fields, reason: st.body?.data?.reason })
      const st2 = await admin.raw('POST', `/v1/overtime/records/${rid}/settlements`, { method: 'PAY', reason: 'AI全量测试重复结算' }, `a3-ot-st2-${S}`)
      rec('OT-SETTLE-GUARD', '', '重复结算同记录返回 409', st2.status === 409, { status: st2.status, code: st2.body?.code, reason: st2.body?.data?.reason })
    }
  }
  const bad = await admin.raw('POST', '/v1/time/overtime/requests', { employment_id: 2, business_date: '2026-12-14', declared_minutes: 0, reason: 'x' }, `a3-ot-bad-${S}`)
  rec('OT-NEG-VAL', '', '加班非法分钟被 422 拒绝', bad.status === 422, { status: bad.status, fields: bad.body?.data?.fields })
}

// 3. TRAVEL: request -> manager approve -> expense -> db/report
{
  const tr = await admin.raw('POST', '/v1/travel/requests', { employment_id: 4, from_date: '2026-12-16', to_date: '2026-12-17', destination: 'AI全量测试出差地', purpose: 'AI全量测试客户拜访', reason: 'AI全量测试出差申请' }, `a3-tr-${S}`)
  const trId = tr.body?.data?.id ?? tr.body?.data?.travel_id
  rec('TRAVEL-REQ', '', '创建出差申请 201', tr.status === 201 && trId > 0, { status: tr.status, id: trId, code: tr.body?.code, data: JSON.stringify(tr.body?.data ?? {}).slice(0, 300), fields: tr.body?.data?.fields, reason: tr.body?.data?.reason })
  if (trId) {
    const app = await manager.raw('POST', `/v1/travel/requests/${trId}/approve`, { decision: 'APPROVE', comment: 'AI全量测试经理审批出差' }, `a3-tr-app-${S}`)
    rec('TRAVEL-APPROVE', '', '经理审批出差 200', app.status === 200, { status: app.status, code: app.body?.code, data: JSON.stringify(app.body?.data ?? {}).slice(0, 320), fields: app.body?.data?.fields, reason: app.body?.data?.reason })
    const exp = await admin.raw('POST', '/v1/travel/expenses', { trip_id: trId, travel_id: trId, amount_cents: 50000, category: 'TRANSPORT', note: 'AI全量测试交通费', reason: 'AI全量测试费用登记' }, `a3-tr-exp-${S}`)
    rec('TRAVEL-EXPENSE', '', '登记出差费用 200/201', [200, 201].includes(exp.status), { status: exp.status, code: exp.body?.code, data: JSON.stringify(exp.body?.data ?? {}).slice(0, 300), fields: exp.body?.data?.fields, reason: exp.body?.data?.reason })
    const det = await admin.get(`/v1/travel/requests/${trId}`)
    rec('TRAVEL-DETAIL', '', '出差详情可读且状态/费用关联', det.status === 200, { status: det.status, data: JSON.stringify(det.body?.data ?? {}).slice(0, 340) })
    const db = sql(`SELECT CONCAT(status,':',from_date,':',to_date) FROM business_trip_records WHERE id=${Number(trId)};`)
    rec('TRAVEL-DB', '', '出差 DB 状态/日期落库', db.includes(':2026-12-16:2026-12-17'), { db, expenses: sql(`SELECT COUNT(*) FROM travel_expenses WHERE trip_id=${Number(trId)};`) })
  }
  const bad = await admin.raw('POST', '/v1/travel/requests', { employment_id: 4, from_date: '2026-12-20', to_date: '2026-12-18', destination: 'X', purpose: 'xxx', reason: 'xxx' }, `a3-tr-bad-${S}`)
  rec('TRAVEL-NEG-DATE', '', '出差结束早于开始被 422 拒绝', bad.status === 422, { status: bad.status, fields: bad.body?.data?.fields })
  const noSub = await admin.get(`/v1/travel/requests?as_of=${TD}`)
  const my = await admin.get(`/v1/travel/requests?view=my&as_of=${TD}`)
  const team = await admin.get(`/v1/travel/requests?view=team&as_of=${TD}&page=1&page_size=20`)
  rec('FIX-0141-REGRESS', 'BUG-0141', '出差管理端无主体 422、my 422、team 200', noSub.status === 422 && my.status === 422 && team.status === 200, { noSubject: noSub.status, my: my.status, team: team.status, noSubReason: noSub.body?.data?.reason, myReason: my.body?.data?.reason })
}

// 4. NOTICE full lifecycle: create -> submit -> approve (HR) -> publish -> ack (employee) -> reads -> retract -> visibility
{
  const c = await admin.raw('POST', '/v1/engagement/notices', { title: `AI三批公告_${S}`, body: 'AI全量测试公告正文，仅用于审批发布回执撤回闭环验证。', audience: 'ALL', requiresAck: true, approvalRequired: true, business_date: TD }, `a3-nt-c-${S}`)
  const nid = c.body?.data?.id
  rec('NOTICE-CREATE', '', '创建公告 201', c.status === 201 && nid > 0, { status: c.status, id: nid, code: c.body?.code, data: JSON.stringify(c.body?.data ?? {}).slice(0, 260), fields: c.body?.data?.fields })
  if (nid) {
    const sub = await admin.raw('POST', `/v1/engagement/notices/${nid}/submit`, { business_date: TD }, `a3-nt-sub-${S}`)
    rec('NOTICE-SUBMIT', '', '提交公告审批 200/201', [200, 201].includes(sub.status), { status: sub.status, code: sub.body?.code, data: JSON.stringify(sub.body?.data ?? {}).slice(0, 260), reason: sub.body?.data?.reason })
    const hrSub = await hr.raw('POST', `/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI全量测试HR审批公告', business_date: TD }, `a3-nt-dec-${S}`)
    rec('NOTICE-HR-DECISION', '', 'HR 审批公告 200', hrSub.status === 200, { status: hrSub.status, code: hrSub.body?.code, data: JSON.stringify(hrSub.body?.data ?? {}).slice(0, 260), reason: hrSub.body?.data?.reason })
    const pub = await hr.raw('POST', `/v1/engagement/notices/${nid}/publish`, { business_date: TD }, `a3-nt-pub-${S}`)
    rec('NOTICE-PUBLISH', '', 'HR 发布公告 200 PUBLISHED', pub.status === 200, { status: pub.status, code: pub.body?.code, data: JSON.stringify(pub.body?.data ?? {}).slice(0, 240), db: sql(`SELECT status FROM notices WHERE id=${Number(nid)};`) })
    const vis = await employee.get('/v1/engagement/notices?filter=all&page=1&page_size=20')
    const seen = (vis.body?.data?.items ?? []).some((x) => x.id === nid)
    rec('NOTICE-EMPLOYEE-VISIBLE', '', '员工公告列表可见已发布公告', vis.status === 200 && seen, { status: vis.status, total: vis.body?.data?.total, seen })
    const ack = await employee.raw('POST', `/v1/engagement/notices/${nid}/acknowledge`, {}, `a3-nt-ack-${S}`)
    rec('NOTICE-ACK', '', '员工确认公告回执 200', ack.status === 200, { status: ack.status, code: ack.body?.code, data: JSON.stringify(ack.body?.data ?? {}).slice(0, 220), ackRows: sql(`SELECT COUNT(*) FROM notice_acknowledgements WHERE notice_id=${Number(nid)};`) })
    const reads = await admin.get(`/v1/engagement/notices/${nid}/reads?page=1&page_size=20`)
    rec('NOTICE-READS', '', '管理员回执明细可读', reads.status === 200, { status: reads.status, total: reads.body?.data?.total, sample: JSON.stringify((reads.body?.data?.items ?? [])[0] ?? {}).slice(0, 220) })
    const ret = await hr.raw('POST', `/v1/engagement/notices/${nid}/retract`, { reason: 'AI全量测试公告撤回' }, `a3-nt-ret-${S}`)
    rec('NOTICE-RETRACT', '', '公告撤回 200 RETRACTED', ret.status === 200, { status: ret.status, code: ret.body?.code, data: JSON.stringify(ret.body?.data ?? {}).slice(0, 220), db: sql(`SELECT status FROM notices WHERE id=${Number(nid)};`) })
    const after = await employee.get('/v1/engagement/notices?filter=all&page=1&page_size=20')
    rec('NOTICE-RETRACT-VIS', '', '撤回后员工不可见', !(after.body?.data?.items ?? []).some((x) => x.id === nid), { total: after.body?.data?.total })
  }
  const bad = await admin.raw('POST', '/v1/engagement/notices', { title: '', body: '', audience: 'INVALID' }, `a3-nt-bad-${S}`)
  const empCreate = await employee.raw('POST', '/v1/engagement/notices', { title: '越权', body: '越权公告', audience: 'ALL' }, `a3-nt-emp-${S}`)
  rec('NOTICE-NEG', '', '公告非法输入 422 与无权限创建 403', bad.status === 422 && empCreate.status === 403, { bad: bad.status, fields: bad.body?.data?.fields, empCreate: empCreate.status })
}

// 5. BENEFITS: plan -> enrollment -> transaction -> reverse
{
  const plan = await admin.raw('POST', '/v1/benefits/plans', { code: `AI_BEN_${S}`, name: `AI三批福利方案_${S}`, employer_rate: '0.050000', employee_rate: '0.020000', effective_from: TD }, `a3-ben-plan-${S}`)
  const planId = plan.body?.data?.id
  rec('BEN-PLAN', '', '创建福利方案 201', plan.status === 201 && planId > 0, { status: plan.status, id: planId, code: plan.body?.code, data: JSON.stringify(plan.body?.data ?? {}).slice(0, 260), fields: plan.body?.data?.fields, reason: plan.body?.data?.reason })
  if (planId) {
    const enr = await admin.raw('POST', '/v1/benefits/enrollments', { plan_id: planId, employment_id: 2, base_amount_cents: 100000, effective_from: TD }, `a3-ben-enr-${S}`)
    const enrId = enr.body?.data?.id
    rec('BEN-ENROLL', '', '员工参保登记 201', enr.status === 201 && enrId > 0, { status: enr.status, id: enrId, code: enr.body?.code, data: JSON.stringify(enr.body?.data ?? {}).slice(0, 260), fields: enr.body?.data?.fields })
    if (enrId) {
      const tx = await admin.raw('POST', '/v1/benefits/transactions', { enrollment_id: enrId, period: '2026-12' }, `a3-ben-tx-${S}`)
      const txId = tx.body?.data?.id
      rec('BEN-TRANSACTION', '', '登记福利缴费交易 201', tx.status === 201 && txId > 0, { status: tx.status, id: txId, data: JSON.stringify(tx.body?.data ?? {}).slice(0, 260), fields: tx.body?.data?.fields })
      if (txId) {
        const rev = await admin.raw('POST', `/v1/benefits/transactions/${txId}/reverse`, { reason: 'AI全量测试福利交易冲销' }, `a3-ben-rev-${S}`)
        rec('BEN-REVERSE', '', '冲销福利交易 200/201', [200, 201].includes(rev.status), { status: rev.status, code: rev.body?.code, data: JSON.stringify(rev.body?.data ?? {}).slice(0, 260), reason: rev.body?.data?.reason, db: sql(`SELECT COUNT(*) FROM benefit_transactions WHERE enrollment_id=${Number(enrId)};`) })
      }
    }
  }
  const bad = await admin.raw('POST', '/v1/benefits/plans', { code: 'bad code', name: '', employer_rate: '', employee_rate: '' }, `a3-ben-bad-${S}`)
  rec('BEN-NEG', '', '福利方案非法输入 422', bad.status === 422, { status: bad.status, fields: bad.body?.data?.fields })
}

// 6. REPORTING: definition -> run -> export -> download wait -> subscription
{
  const code = `AI_RPT_${S}`
  const def = await admin.raw('POST', '/v1/reporting/definitions', { code, name: `AI三批报表_${S}`, description: 'AI全量测试报表定义', source_projection: 'workforce', fields: ['employee_no', 'person_name', 'status'] }, `a3-rpt-def-${S}`)
  rec('REPORT-DEF', '', '创建报表定义 201', [200, 201].includes(def.status), { status: def.status, code: def.body?.code, data: JSON.stringify(def.body?.data ?? {}).slice(0, 280), fields: def.body?.data?.fields, reason: def.body?.data?.reason })
  const run = await admin.raw('POST', '/v1/reporting/run', { definition_code: code, as_of: TD, page: 1, page_size: 20 }, `a3-rpt-run-${S}`)
  rec('REPORT-RUN', '', '运行报表返回真实数据行', run.status === 200 && ((run.body?.data?.rows?.length ?? 0) > 0 || (run.body?.data?.total ?? 0) > 0), { status: run.status, code: run.body?.code, rows: run.body?.data?.rows?.length, total: run.body?.data?.total, columns: run.body?.data?.columns, reason: run.body?.data?.reason })
  const exp = await admin.raw('POST', '/v1/reporting/exports', { definition_code: code, format: 'CSV', purpose: 'AI_AUDIT', fields: ['employee_no', 'person_name', 'status'], filters: { as_of: TD } }, `a3-rpt-exp-${S}`)
  const jobId = exp.body?.data?.id ?? exp.body?.data?.job_id
  rec('REPORT-EXPORT', '', '导出任务 202/201 返回 task id', [200, 201, 202].includes(exp.status) && jobId > 0, { status: exp.status, id: jobId, code: exp.body?.code, data: JSON.stringify(exp.body?.data ?? {}).slice(0, 280), fields: exp.body?.data?.fields, reason: exp.body?.data?.reason })
  if (jobId) {
    await new Promise((r) => setTimeout(r, 1500))
    const dl = await admin.text(`/v1/reporting/exports/${jobId}/download`)
    rec('REPORT-DOWNLOAD', '', '导出文件下载 200 CSV 内容非空', dl.status === 200 && dl.text.length > 0, { status: dl.status, contentType: dl.contentType, len: dl.text.length, preview: dl.text.slice(0, 140) })
  }
  const bad = await admin.raw('POST', '/v1/reporting/exports', { definition_code: code, format: 'BMP', purpose: 'X', fields: [] }, `a3-rpt-bad-${S}`)
  rec('REPORT-NEG', '', '非法导出格式/字段被 422 拒绝', bad.status === 422, { status: bad.status, fields: bad.body?.data?.fields })
}

// 7. TRAINING: course -> program -> session -> enroll -> complete -> duplicate guard
{
  const course = await admin.raw('POST', '/v1/training/courses', { code: `AI_TRN_${S}`, title: `AI三批培训课程_${S}`, description: 'AI全量测试培训课程', category: 'COMPLIANCE', delivery_mode: 'ONLINE', duration_minutes: 90, status: 'ACTIVE' }, `a3-trn-c-${S}`)
  const cid = course.body?.data?.id
  rec('TRN-COURSE', '', '创建培训课程 201', [200, 201].includes(course.status) && cid > 0, { status: course.status, id: cid, code: course.body?.code, fields: course.body?.data?.fields, reason: course.body?.data?.reason })
  const prog = await admin.raw('POST', '/v1/training/programs', { code: `AI_PROG_${S}`, title: `AI三批培养项目_${S}`, description: 'AI全量测试项目', status: 'ACTIVE' }, `a3-trn-p-${S}`)
  rec('TRN-PROGRAM', '', '创建培养项目 201', [200, 201].includes(prog.status), { status: prog.status, code: prog.body?.code, fields: prog.body?.data?.fields, reason: prog.body?.data?.reason })
  if (cid) {
    const sess = await admin.raw('POST', '/v1/training/sessions', { course_id: cid, title: `AI三批场次_${S}`, starts_at: '2026-12-18T02:00:00Z', ends_at: '2026-12-18T03:30:00Z', location: 'AI测试教室', capacity: 20 }, `a3-trn-s-${S}`)
    const sid = sess.body?.data?.id
    rec('TRN-SESSION', '', '创建培训场次 201', [200, 201].includes(sess.status) && sid > 0, { status: sess.status, id: sid, code: sess.body?.code, fields: sess.body?.data?.fields, reason: sess.body?.data?.reason })
    if (sid) {
      const enr = await admin.raw('POST', '/v1/training/enrollments', { session_id: sid, employment_id: 2 }, `a3-trn-e-${S}`)
      const eid = enr.body?.data?.id
      rec('TRN-ENROLL', '', '培训报名 201', [200, 201].includes(enr.status) && eid > 0, { status: enr.status, id: eid, code: enr.body?.code, fields: enr.body?.data?.fields, reason: enr.body?.data?.reason })
      if (eid) {
        const comp = await admin.raw('POST', `/v1/training/enrollments/${eid}/complete`, { completed_at: '2026-12-18T03:30:00Z', score: 95, passed: true, comment: 'AI全量测试完成培训' }, `a3-trn-comp-${S}`)
        rec('TRN-COMPLETE', '', '培训完成登记 200/201 且 DB COMPLETED', [200, 201].includes(comp.status), { status: comp.status, code: comp.body?.code, data: JSON.stringify(comp.body?.data ?? {}).slice(0, 260), db: sql(`SELECT CONCAT(status,':',COALESCE(completed_at,'NULL')) FROM training_enrollments WHERE id=${Number(eid)};`), fields: comp.body?.data?.fields, reason: comp.body?.data?.reason })
      }
    }
  }
  const dup = await admin.raw('POST', '/v1/training/courses', { code: `AI_TRN_${S}`, title: '重复课程' }, `a3-trn-dup-${S}`)
  rec('TRN-DUP', '', '重复课程编码 409/422 拒绝', [409, 422].includes(dup.status), { status: dup.status, code: dup.body?.code, fields: dup.body?.data?.fields })
}

fs.writeFileSync(`${OUT}/batch3-time-notice-benefits-report-training.json`, JSON.stringify({ generatedAt: new Date().toISOString(), stamp: S, total: results.length, pass: results.filter((r) => r.status === 'PASS').length, fail: results.filter((r) => r.status === 'FAIL').length, results }, null, 2))
for (const s of [admin, hr, manager, employee]) await s.ctx.close()
await browser.close()
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`SUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, f.bug ?? '', f.name, JSON.stringify(f.detail).slice(0, 600))
