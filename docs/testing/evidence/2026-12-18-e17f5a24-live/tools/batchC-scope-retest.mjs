import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { loadSession, client, loginRaw, newKey, stamp, PAYLOAD_PASSWORD } from '../../../../../.scratch/e17-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-18-e17f5a24-live'
const TD = '2026-12-18'
const ST = stamp()
const results = []
const rec = (id, bug, name, ok, detail) => {
  const row = { id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }
  results.push(row)
  console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1400))
}
const sql = (q) => { try { return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 250) } }
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))
const mgr = client(loadSession('demo.manager'))
const users = JSON.parse(fs.readFileSync('.scratch/e17-active-users.json', 'utf8'))

async function loginWithRetry(username, password) {
  let r = await loginRaw(username, password)
  if (r.status === 429) {
    await new Promise((res) => setTimeout(res, 61000))
    r = await loginRaw(username, password)
  }
  return r
}
const sessions = {}
for (const [tag, u] of Object.entries(users)) {
  const lr = await loginWithRetry(u.uname, PAYLOAD_PASSWORD)
  sessions[tag] = { status: lr.status, code: lr.body?.code, reason: lr.body?.data?.reason, cookie: lr.cookie, csrf: lr.csrf }
  console.log('LOGIN', tag, lr.status, lr.body?.code || '', lr.body?.data?.reason || '')
  await new Promise((res) => setTimeout(res, 1100))
}
rec('C1-ACTIVE-USER-LOGINS', '', '6 个 UTC 生效绑定测试用户真实登录 200', Object.values(sessions).every((s) => s.status === 200), Object.fromEntries(Object.entries(sessions).map(([k, v]) => [k, { status: v.status, code: v.code, reason: v.reason }])))

const sc = (tag) => sessions[tag]?.status === 200 ? client({ cookie: sessions[tag].cookie, csrf: sessions[tag].csrf }) : null
const insideEmpId = 1013
const outsideEmpId = 1014
const outsideOrgId = 108

// ===== 1. ORG_SUBTREE scope matrix =====
{
  const hrspec = sc('hrspec')
  if (hrspec) {
    const list = await hrspec.get(`/v1/employees?page_size=100&as_of=${TD}`)
    const ids = (j(list).items ?? []).map((x) => Number(x.employment_id))
    const inDetail = await hrspec.get(`/v1/employees/${insideEmpId}?as_of=${TD}`)
    const outDetail = await hrspec.get(`/v1/employees/${outsideEmpId}?as_of=${TD}`)
    const exp = await hrspec.getText(`/v1/employments/contracts/export?as_of=${TD}`)
    rec('C2-HRSPEC-EMPLOYEE-SCOPE', 'BUG-0163', 'HR_SPECIALIST（ORG_SUBTREE 根1）：员工列表含根子树内员工、排除独立组织员工 1014；详情内 200 外 404', list.status === 200 && ids.length > 0 && ids.includes(1) && ids.includes(2) && ids.includes(1008) && ids.includes(insideEmpId) && !ids.includes(outsideEmpId) && inDetail.status === 200 && outDetail.status === 404, { list: list.status, total: j(list).total, ids: ids.slice(0, 30), inDetail: inDetail.status, outDetail: outDetail.status, exportStatus: exp.status, reason: list.body?.data?.reason })
  }
  const recruiter = sc('recruiter')
  if (recruiter) {
    const list = await recruiter.get('/v1/recruitment/requisitions?page=1&page_size=100')
    const inReq = await recruiter.post('/v1/recruitment/requisitions', { org_unit_id: 1, requisition_no: `AI-E17-REQ-IN-${ST}`, title: 'AI范围内招聘需求', headcount: 1, budget_minor: 100000, budget_currency: 'CNY', target_start_date: '2027-06-01' }, { idempotencyKey: newKey('c-req-in') })
    const outReq = await recruiter.post('/v1/recruitment/requisitions', { org_unit_id: outsideOrgId, requisition_no: `AI-E17-REQ-OUT-${ST}`, title: 'AI范围外招聘需求', headcount: 1, budget_minor: 100000, budget_currency: 'CNY', target_start_date: '2027-06-01' }, { idempotencyKey: newKey('c-req-out') })
    rec('C3-RECRUITER-REQ-SCOPE', 'BUG-0163', 'RECRUITER（ORG_SUBTREE 根1）：招聘需求列表 200 可见范围内；范围内组织1创建 201；独立组织 108 创建被拒 403/404', list.status === 200 && [200, 201].includes(inReq.status) && [403, 404].includes(outReq.status), { list: list.status, total: j(list).total, inReq: inReq.status, inId: j(inReq).requisition_id ?? j(inReq).id, outReq: outReq.status, outCode: outReq.body?.code, outReason: outReq.body?.data?.reason, outFields: outReq.body?.data?.fields, code: inReq.body?.code })
  }
  const report = sc('report')
  if (report) {
    const run = await report.post('/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: TD, filters: {} }, { idempotencyKey: newKey('c-rpt-run') })
    const items = j(run).items ?? []
    const empNos = items.map((x) => String(x.employee_no ?? ''))
    rec('C4-REPORT-VIEWER-SCOPE', 'BUG-0163', 'REPORT_VIEWER（ORG_SUBTREE 根1）运行 WORKFORCE_HEADCOUNT 200 且结果含根子树员工、排除独立组织 1014', run.status === 200 && empNos.length > 0 && empNos.includes('DEMO-0001') && !items.some((x) => Number(x.employment_id ?? x.employmentId) === outsideEmpId), { status: run.status, count: empNos.length, empNos: empNos.slice(0, 30), hasOutside: items.some((x) => Number(x.employment_id ?? x.employmentId) === outsideEmpId), reason: run.body?.data?.reason, fields: run.body?.data?.fields, sampleKeys: items[0] ? Object.keys(items[0]) : [] })
  }
  const attspc = sc('attspc')
  if (attspc) {
    const list = await attspc.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&page=1&page_size=200')
    const items = j(list).items ?? []
    const eids = [...new Set(items.map((x) => Number(x.employment_id ?? x.employmentId)).filter(Boolean))]
    const outQuery = await attspc.get(`/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&employment_id=${outsideEmpId}`)
    const exp = await attspc.getText('/v1/time/attendance/records/export?from=2026-11-01&to=2026-11-30')
    rec('C5-ATTSPC-SCOPE', 'BUG-0163', 'ATTENDANCE_SPECIALIST（ORG_SUBTREE 根1）：考勤记录/导出 200 含范围内员工（2），排除独立组织；显式范围外查询 403/404', list.status === 200 && eids.includes(2) && !eids.includes(outsideEmpId) && exp.status === 200 && !exp.text.includes('AI-E17-OUT') && [403, 404].includes(outQuery.status), { list: list.status, total: j(list).total, eids: eids.slice(0, 30), outQuery: outQuery.status, export: exp.status, csvLines: exp.text.split(/\r?\n/).length, hasDemo2: exp.text.includes('DEMO-0002'), hasOutsideNo: !exp.text.includes('AI-E17-OUT'), header: exp.text.split(/\r?\n/)[0]?.slice(0, 120) })
  }
  const attexp = sc('attexp')
  if (attexp) {
    const recs = await attexp.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&page=1&page_size=200')
    const eids = [...new Set((j(recs).items ?? []).map((x) => Number(x.employment_id ?? x.employmentId)).filter(Boolean))]
    const exp = await attexp.getText('/v1/time/attendance/records/export?from=2026-11-01&to=2026-11-30')
    const perm = await attexp.get('/v1/me/permissions')
    const outEmp = await attexp.get(`/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&employment_id=${outsideEmpId}`)
    const caps = j(perm).action_codes ?? []
    const ui = j(perm).ui_business_permissions ?? []
    rec('C6-BUG0164-ATT-EXPORT-ORGUNIT3', 'BUG-0164', 'ORG_UNIT(3) 考勤导出角色：records/export 200 仅组织3员工，排除组织4 E008 与独立组织；权限投影含 time.attendance.export 与 UI export；范围外查询被拒', recs.status === 200 && exp.status === 200 && eids.length > 0 && eids.every((id) => id === 2) && exp.text.includes('DEMO-0002') && !exp.text.includes('E008') && !exp.text.includes('AI-E17-OUT') && caps.includes('time.attendance.export') && JSON.stringify(ui).includes('time.attendance') && [403, 404].includes(outEmp.status), { recs: recs.status, total: j(recs).total, eids, export: exp.status, csvLines: exp.text.split(/\r?\n/).length, header: exp.text.split(/\r?\n/)[0]?.slice(0, 100), hasDemo2: exp.text.includes('DEMO-0002'), hasE008: exp.text.includes('E008'), hasOut: exp.text.includes('AI-E17-OUT'), actionCaps: caps.filter((x) => String(x).startsWith('time.attendance')), ui: ui.filter((x) => JSON.stringify(x).includes('time.attendance')), outEmp: outEmp.status })
  }
  const multi = sc('multirole')
  if (multi) {
    const perm = await multi.get('/v1/me/permissions')
    const caps = j(perm).action_codes ?? []
    rec('C7-MULTIROLE-UNION', '', '多角色用户（HR_SPECIALIST+REPORT_VIEWER）权限为并集：同时含 people.employee.read 与 reporting.report.read', perm.status === 200 && caps.includes('people.employee.read') && caps.includes('reporting.report.read'), { status: perm.status, capsCount: caps.length, hasEmp: caps.includes('people.employee.read'), hasReport: caps.includes('reporting.report.read') })
  }
}

// ===== 2. Travel approval retest with active HR_SPECIALIST =====
{
  const hrspec = sc('hrspec')
  const pending = sql(`SELECT id FROM business_trip_records WHERE employment_id=${insideEmpId} AND status='PENDING_APPROVAL' ORDER BY id;`).split(/\r?\n/).filter(Boolean).map(Number)
  if (hrspec && pending.length) {
    const tid = pending[0]
    const cid = Number(sql(`SELECT case_id FROM business_trip_records WHERE id=${tid};`))
    const a = await hrspec.post(`/v1/travel/requests/${tid}/approve`, { decision: 'APPROVE', comment: 'AI测试HR专员审批差旅', reason: 'AI测试HR专员域覆核差旅审批原因说明' }, { idempotencyKey: newKey('c-hs-trip') })
    rec('C8-BUG0162-HR-SPECIALIST-APPROVE', 'BUG-0162', 'HR_SPECIALIST（ORG_SUBTREE 根1，非 Case 成员）审批范围内待审差旅（带有效 reason）200，trip/case APPROVED，审计记录 override reason', a.status === 200 && sql(`SELECT status FROM business_trip_records WHERE id=${tid};`) === 'APPROVED' && sql(`SELECT status FROM cases WHERE id=${cid};`) === 'APPROVED', { tid, cid, status: a.status, code: a.body?.code, reason: a.body?.data?.reason, fields: a.body?.data?.fields, tripDb: sql(`SELECT status FROM business_trip_records WHERE id=${tid};`), caseDb: sql(`SELECT status FROM cases WHERE id=${cid};`), decision: sql(`SELECT CONCAT(actor_user_id,'|',decision,'|',COALESCE(admin_override_reason,'')) FROM case_decisions WHERE case_id=${cid} ORDER BY id DESC LIMIT 1;`) })
  } else {
    rec('C8-BUG0162-HR-SPECIALIST-APPROVE', 'BUG-0162', 'HR_SPECIALIST 审批范围内待审差旅', false, { hrspec: !!hrspec, pending, note: '前置：待审差旅或活跃 HR_SPECIALIST 会话缺失' })
  }
  // HR_ADMIN short reason on pending trip should be 422 with case SUBMITTED (corrected assertion)
  const pending2 = sql(`SELECT id FROM business_trip_records WHERE employment_id=${insideEmpId} AND status='PENDING_APPROVAL' ORDER BY id;`).split(/\r?\n/).filter(Boolean).map(Number)
  if (pending2.length) {
    const tid = pending2[0]
    const cid = Number(sql(`SELECT case_id FROM business_trip_records WHERE id=${tid};`))
    const shortRes = await hr.post(`/v1/travel/requests/${tid}/approve`, { decision: 'APPROVE', comment: 'short' }, { idempotencyKey: newKey('c-hr-short') })
    rec('C9-BUG0162-REASON-REQUIRED', 'BUG-0162', 'HR_ADMIN 域覆核 reason 不足 10 字符被拒 422 TRAVEL_APPROVAL_REASON_REQUIRED，trip PENDING/case SUBMITTED 零写入', shortRes.status === 422 && shortRes.body?.data?.reason === 'TRAVEL_APPROVAL_REASON_REQUIRED' && sql(`SELECT status FROM business_trip_records WHERE id=${tid};`) === 'PENDING_APPROVAL' && sql(`SELECT status FROM cases WHERE id=${cid};`) === 'SUBMITTED', { tid, cid, status: shortRes.status, code: shortRes.body?.code, reason: shortRes.body?.data?.reason, tripDb: sql(`SELECT status FROM business_trip_records WHERE id=${tid};`), caseDb: sql(`SELECT status FROM cases WHERE id=${cid};`), decisionCount: sql(`SELECT COUNT(*) FROM case_decisions WHERE case_id=${cid};`) })
  }
}

const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a24', stamp: ST, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batchC-scope-travel-retest.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
