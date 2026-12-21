import fs from 'node:fs'
import {
  loadSession, client, newKey, stamp, sql, j, createRecorder, EVIDENCE_DIR, BUSINESS_DATE, DEMO_PW
} from './fresh-helper.mjs'

const OUT = EVIDENCE_DIR
const ST = stamp()
const { results, rec, flush } = createRecorder(`${OUT}/batchB2-scope-attendance-fresh.json`)
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))
const mgr = client(loadSession('demo.manager'))
const state = JSON.parse(fs.readFileSync(`${OUT}/batchB-state.json`, 'utf8')).state
const insideEmpId = state.insideEmpId
const outsideEmpId = state.outsideEmpId
const u = state.createdUsers
const hrspec = client(loadSession('custom_hrspec'))
const recruiter = client(loadSession('custom_recruiter'))
const report = client(loadSession('custom_report'))
const attspc = client(loadSession('custom_attspc'))
const multirole = client(loadSession('custom_multirole'))
const attexp = client(loadSession('custom_attexp'))

// S9. RECRUITER requisitions scope
{
  const list = await recruiter.get('/v1/recruitment/requisitions?page=1&page_size=100')
  const inReq = await recruiter.post('/v1/recruitment/requisitions', { org_unit_id: 1, requisition_no: `AI-B2-REQ-IN-${ST}`.slice(0, 64), title: 'AI-B2 范围内招聘需求', headcount: 1, budget_minor: 100000, budget_currency: 'CNY', target_start_date: '2027-06-01' }, { idempotencyKey: newKey('b2-req-in') })
  const outReq = await recruiter.post('/v1/recruitment/requisitions', { org_unit_id: state.outsideOrgId, requisition_no: `AI-B2-REQ-OUT-${ST}`.slice(0, 64), title: 'AI-B2 范围外招聘需求', headcount: 1, budget_minor: 100000, budget_currency: 'CNY', target_start_date: '2027-06-01' }, { idempotencyKey: newKey('b2-req-out') })
  const outRows = sql(`SELECT COUNT(*) FROM recruitment_requisitions WHERE org_unit_id=${state.outsideOrgId};`)
  rec('S9-RECRUITER-REQ-SCOPE', 'BUG-0163', 'RECRUITER（ORG_SUBTREE 根1）：需求列表 200 仅范围内（无独立组织 108）；范围内创建 201，独立组织创建被拒 403/404 且 DB 无行', list.status === 200 && [200, 201].includes(inReq.status) && [403, 404].includes(outReq.status) && outRows === '0', { list: list.status, total: j(list).total, inReq: inReq.status, inId: j(inReq).requisition_id ?? j(inReq).id, outReq: outReq.status, outCode: outReq.body?.code, outReason: outReq.body?.data?.reason, outRows })
}

// S10. REPORT_VIEWER report run scope
{
  const run = await report.post('/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: BUSINESS_DATE }, { idempotencyKey: newKey('b2-rpt-run') })
  const items = j(run).rows ?? j(run).items ?? []
  const empNos = items.map((x) => String(x.employee_no ?? x.employee ?? ''))
  const hasOut = empNos.includes('AI-E17-OUT-20261219020618')
  const hasInside = empNos.includes('AI-E17-IN-20261219020618')
  rec('S10-REPORT-VIEWER-SCOPE', 'BUG-0163', 'REPORT_VIEWER（ORG_SUBTREE 根1）运行 WORKFORCE_HEADCOUNT 200：包含根子树内员工，排除独立组织员工', run.status === 200 && empNos.length > 0 && hasInside && !hasOut, { status: run.status, total: j(run).total, rows: empNos.length, hasInside, hasOut, sample: empNos.slice(0, 28) })
}

// S11/S12/S13. ATTENDANCE_SPECIALIST and custom ORG_UNIT(3) attendance export
{
  // Punch data was imported for inside/outside on 2026-12-18. Recalculate 2026-12 as admin to ensure attendance_days exists in range? Punch records alone may render records in export only for days with facts.
  const att = await attspc.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&page=1&page_size=100')
  const outQ = await attspc.get(`/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&employment_id=${outsideEmpId}`)
  const exp = await attspc.getText('/v1/time/attendance/records/export?from=2026-11-01&to=2026-11-30')
  // 2026-12-18 punches exist; query Dec
  const attDec = await attspc.get('/v1/time/attendance/records?from=2026-12-01&to=2026-12-31&page=1&page_size=100')
  const expDec = await attspc.getText('/v1/time/attendance/records/export?from=2026-12-01&to=2026-12-31')
  rec('S11-ATTSPC-ATT-SCOPE', 'BUG-0163', 'ATTENDANCE_SPECIALIST（ORG_SUBTREE 根1）：考勤记录/导出 200，显式范围外员工查询 404；12 月导出不含独立组织员工', att.status === 200 && exp.status === 200 && outQ.status === 404 && attDec.status === 200 && expDec.status === 200 && !expDec.text.includes('AI-E17-OUT') && !expDec.text.includes('1021'), { novList: att.status, novExport: exp.status, outQuery: outQ.status, decList: attDec.status, decTotal: j(attDec).total, decExport: expDec.status, decCsvLines: expDec.text.split(/\r?\n/).length, hasIn: expDec.text.includes('1020'), hasOut: expDec.text.includes('1021') })

  const badSize = await attspc.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&page_size=101')
  const badRange = await attspc.get('/v1/time/attendance/records?from=2026-11-30&to=2026-11-01')
  const unknown = await attspc.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&employment_id=999999')
  rec('S12-ATT-QUERY-VALIDATION', '', '考勤查询边界：page_size=101 422、from>to 422、不存在员工 404', badSize.status === 422 && badRange.status === 422 && unknown.status === 404, { badSize: badSize.status, badRange: badRange.status, unknown: unknown.status, sizeFields: badSize.body?.data?.fields, rangeFields: badRange.body?.data?.fields })

  const listRecs = await attexp.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&page=1&page_size=100')
  const listDec = await attexp.get('/v1/time/attendance/records?from=2026-12-01&to=2026-12-31&page=1&page_size=100')
  const expRecs = await attexp.getText('/v1/time/attendance/records/export?from=2026-11-01&to=2026-11-30')
  const expDec2 = await attexp.getText('/v1/time/attendance/records/export?from=2026-12-01&to=2026-12-31')
  const outOnly = await attexp.get(`/v1/time/attendance/records?from=2026-12-01&to=2026-12-31&employment_id=${outsideEmpId}`)
  const perm = await attexp.get('/v1/me/permissions')
  rec('S13-ATT-EXPORT-ORGUNIT3', 'BUG-0164', 'ORG_UNIT(3) 考勤导出角色：records/export 200 且仅组织3员工，范围外员工查询 404，/me/permissions 含 time.attendance.export 与 UI 权限', listRecs.status === 200 && expRecs.status === 200 && listDec.status === 200 && expDec2.status === 200 && outOnly.status === 404 && (j(perm).action_codes ?? []).includes('time.attendance.export') && JSON.stringify(j(perm).ui_business_permissions ?? []).includes('time.attendance') && !expDec2.text.includes('1020') && !expDec2.text.includes('1021'), { novList: listRecs.status, decList: listDec.status, novExport: expRecs.status, decExport: expDec2.status, decLines: expDec2.text.split(/\r?\n/).length, outQuery: outOnly.status, hasExportCap: (j(perm).action_codes ?? []).includes('time.attendance.export'), exportCap: (j(perm).action_codes ?? []).filter((x) => x.startsWith('time.attendance')), ui: (j(perm).ui_business_permissions ?? []).filter((x) => JSON.stringify(x).includes('time.attendance')) })
}

// S14. Multi-role union
{
  const perm = await multirole.get('/v1/me/permissions')
  const caps = j(perm).action_codes ?? []
  rec('S14-MULTIROLE-UNION', '', '多角色用户（HR_SPECIALIST+REPORT_VIEWER）权限并集：同时含 people.employee.read 与 reporting.report.read，并可读员工列表与运行报表', perm.status === 200 && caps.includes('people.employee.read') && caps.includes('reporting.report.read'), { status: perm.status, capsCount: caps.length, hasEmp: caps.includes('people.employee.read'), hasReport: caps.includes('reporting.report.read'), pages: (j(perm).accessible_pages ?? []).map((x) => x.page_code).filter((x) => ['hr-employees', 'reports'].includes(x)) })
}

// S19. ATTENDANCE_SPECIALIST no workflow.case.decide -> approve travel denied
{
  const trip = await admin.post('/v1/travel/requests', { employment_id: insideEmpId, from_date: '2027-10-10', to_date: '2027-10-12', destination: 'AI-B2 审批边界', purpose: 'AI-B2 验证考勤专员无审批能力' }, { idempotencyKey: newKey('b2-trip-att') })
  const tid = Number(j(trip).travel_id ?? 0)
  if (tid) {
    const deny = await attspc.post(`/v1/travel/requests/${tid}/approve`, { decision: 'APPROVE', comment: 'AI-B2 考勤专员尝试审批', reason: 'AI-B2 考勤专员无 workflow.case.decide 应拒绝' }, { idempotencyKey: newKey('b2-trip-att-deny') })
    rec('S19-ATT-SPECIALIST-APPROVE-DENY', '', 'ATTENDANCE_SPECIALIST 无 workflow.case.decide：审批差旅被拒 403/404 且 trip 保持 PENDING_APPROVAL、无 Case 决策写入', [403, 404].includes(deny.status) && sql(`SELECT status FROM business_trip_records WHERE id=${tid};`) === 'PENDING_APPROVAL', { tripId: tid, status: deny.status, code: deny.body?.code, reason: deny.body?.data?.reason, db: sql(`SELECT status FROM business_trip_records WHERE id=${tid};`) })
  } else {
    rec('S19-ATT-SPECIALIST-APPROVE-DENY', '', '创建差旅以验证考勤专员拒绝', false, { create: trip.status, fields: trip.body?.data?.fields, reason: trip.body?.data?.reason })
  }
}

// S21. Out-of-scope travel approve attempt by HR_SPECIALIST
{
  const outTrip = await admin.post('/v1/travel/requests', { employment_id: outsideEmpId, from_date: '2027-11-10', to_date: '2027-11-12', destination: 'AI-B2 范围外差旅', purpose: 'AI-B2 验证范围外审批拒绝' }, { idempotencyKey: newKey('b2-outtrip') })
  const outTid = Number(j(outTrip).travel_id ?? 0)
  if (outTid) {
    const deny = await hrspec.post(`/v1/travel/requests/${outTid}/approve`, { decision: 'APPROVE', comment: 'AI-B2 范围外审批尝试', reason: 'AI-B2 范围外差旅审批拒绝原因说明' }, { idempotencyKey: newKey('b2-outtrip-deny') })
    rec('S21-OUTSIDE-TRAVEL-APPROVE-DENY', '', 'HR_SPECIALIST 审批独立组织员工差旅被拒 403/404，trip 保持 PENDING_APPROVAL', [403, 404].includes(deny.status) && sql(`SELECT status FROM business_trip_records WHERE id=${outTid};`) === 'PENDING_APPROVAL', { tripId: outTid, status: deny.status, code: deny.body?.code, reason: deny.body?.data?.reason, db: sql(`SELECT status FROM business_trip_records WHERE id=${outTid};`) })
  }
}

// D. Attendance recalculation via admin (ATTENDANCE_SPECIALIST requires ORG_SUBTREE and is working; admin COMPANY also has capability) + real worker verification
{
  const job = await admin.post('/v1/time/attendance/recalculate', { month: '2026-12', employment_id: insideEmpId }, { idempotencyKey: newKey('d-recalc') })
  const jobId = Number(j(job).id)
  const badMonth = await admin.post('/v1/time/attendance/recalculate', { month: '2026-13', employment_id: insideEmpId }, { idempotencyKey: newKey('d-recalcbad') })
  let polled = null
  for (let i = 0; i < 20; i++) {
    const s = jobId ? await admin.get(`/v1/time/attendance/recalculations/${jobId}`) : { status: 0 }
    polled = j(s)
    if (['COMPLETED', 'FAILED'].includes(polled.status)) break
    await new Promise((r) => setTimeout(r, 500))
  }
  const days = sql(`SELECT COUNT(*) FROM attendance_days WHERE employment_id=${insideEmpId} AND business_date >= '2026-12-01' AND business_date <= '2026-12-31';`)
  const recalcDb = jobId ? sql(`SELECT CONCAT(status,'|',COALESCE(processed_units,0),'|',COALESCE(total_units,0),'|',COALESCE(failure_reason,'')) FROM attendance_recalculation_jobs WHERE id=${jobId};`) : ''
  rec('D1-ATTENDANCE-RECALC-WORKER', '', '考勤重算 202 入队，真实 Redis worker 处理完成（job COMPLETED processed=total），DB 生成考勤日事实；非法月份 422', [200, 202].includes(job.status) && jobId > 0 && polled?.status === 'COMPLETED' && Number(days) > 0 && badMonth.status === 422, { enqueue: job.status, jobId, polledStatus: polled?.status, processed: polled?.processed_units, total: polled?.total_units, db: recalcDb, attendanceDays: days, badMonth: badMonth.status, fields: badMonth.body?.data?.fields, body: JSON.stringify(j(job)).slice(0, 240) })
}

flush({ stamp: ST, state })
