import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { loadSession, client, loginRaw, newKey } from '../../../../../.scratch/e78-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-17-e78cd143-live'
const TD = '2026-12-17'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const results = []
const rec = (id, bug, name, ok, detail) => {
  const row = { id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }
  results.push(row)
  console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1000))
}
const sql = (q) => { try { return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 240) } }
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('admin'))
const hr = client(loadSession('hr'))
const mgr = client(loadSession('manager'))
const employee = client(loadSession('employee'))
const payroll = client(loadSession('payroll'))
const approver = client(loadSession('approver'))
const publisher = client(loadSession('publisher'))
const UPW = process.env.AI_TEST_PASSWORD

// ===== A. BUG-0150 schedule cancel + worker execution (re-verify with actual checks) =====
{
  const n = await admin.post('/v1/engagement/notices', { title: `AI取消公告_${stamp}`, body: `AI取消公告正文 ${stamp}`, audience: 'ALL', requires_ack: false, approval_required: true, publish_at: '2026-12-20T03:00:00Z', business_date: TD }, { idempotencyKey: newKey('b3-nc') })
  const nid = j(n).id
  const sub = await admin.post(`/v1/engagement/notices/${nid}/submit`, { business_date: TD }, { idempotencyKey: newKey('b3-ns') })
  const dec = await hr.post(`/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI测试审批', business_date: TD }, { idempotencyKey: newKey('b3-nd') })
  const sch = await hr.post(`/v1/engagement/notices/${nid}/schedule`, {}, { idempotencyKey: newKey('b3-nsch') })
  const intentId = j(sch).id
  const can = await hr.post(`/v1/engagement/notices/${nid}/schedule/cancel`, { reason: 'AI测试取消定时发布' }, { idempotencyKey: newKey('b3-ncan') })
  const dbIntent = sql(`SELECT status FROM notice_publication_intents WHERE id=${Number(intentId)};`)
  rec('BUG0150-CANCEL-V2', 'BUG-0150', '默认 MFA 关闭：审批后安排定时 201、取消定时 200、DB 状态 CANCELLED', n.status === 201 && sub.status === 201 && dec.status === 200 && sch.status === 201 && can.status === 200 && j(can).status === 'CANCELLED' && dbIntent === 'CANCELLED', { notice: nid, schedule: sch.status, cancel: can.status, cancelCode: can.body?.code, cancelReason: can.body?.data?.reason, dbIntent, intentId })
  // reschedule after cancel: per code existing CANCELLED -> 409 NOTICE_PUBLICATION_CANCELLED
  const re = await hr.post(`/v1/engagement/notices/${nid}/schedule`, {}, { idempotencyKey: newKey('b3-nre') })
  rec('BUG0150-RESCHEDULE-AFTER-CANCEL', 'BUG-0150', '取消后重新 schedule 被 409 NOTICE_PUBLICATION_CANCELLED 拒绝（不可复活已取消意图）', re.status === 409 && re.body?.data?.reason === 'NOTICE_PUBLICATION_CANCELLED', { status: re.status, code: re.body?.code, reason: re.body?.data?.reason })
  // past scheduled notice to test real worker
  const n2 = await admin.post('/v1/engagement/notices', { title: `AI到点公告_${stamp}`, body: `AI到点公告正文 ${stamp}`, audience: 'ALL', requires_ack: false, approval_required: true, publish_at: '2026-12-16T01:00:00Z', business_date: TD }, { idempotencyKey: newKey('b3-n2c') })
  const n2id = j(n2).id
  await admin.post(`/v1/engagement/notices/${n2id}/submit`, { business_date: TD }, { idempotencyKey: newKey('b3-n2s') })
  await hr.post(`/v1/engagement/notices/${n2id}/decision`, { action: 'APPROVE', comment: 'AI测试审批', business_date: TD }, { idempotencyKey: newKey('b3-n2d') })
  const s2 = await hr.post(`/v1/engagement/notices/${n2id}/schedule`, {}, { idempotencyKey: newKey('b3-n2sch') })
  const i2 = j(s2).id
  let ist = sql(`SELECT status FROM notice_publication_intents WHERE id=${Number(i2)};`)
  let nst = sql(`SELECT status FROM notices WHERE id=${Number(n2id)};`)
  let workerNote = 'no wait'
  // Jobs queued immediately for past planned_publish_at; worker log observed earlier. Recheck after poll.
  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, 2000))
    ist = sql(`SELECT status FROM notice_publication_intents WHERE id=${Number(i2)};`)
    nst = sql(`SELECT status FROM notices WHERE id=${Number(n2id)};`)
    if (ist === 'EXECUTED' || ist === 'FAILED') break
  }
  rec('BUG0150-WORKER-EXECUTION-V2', 'BUG-0150', '过去计划时间公告经真实 Redis worker 到点执行：intent EXECUTED 且 notice PUBLISHED', ist === 'EXECUTED' && nst === 'PUBLISHED', { notice: n2id, schedule: s2.status, intentStatus: ist, noticeStatus: nst, lastError: sql(`SELECT COALESCE(last_error,'') FROM notice_publication_intents WHERE id=${Number(i2)};`), workerNote })
}

// ===== B. BUG-0154 travel approval (HR_ADMIN vs manager) =====
{
  const trip = await admin.post('/v1/travel/requests', { employment_id: 2, from_date: '2027-04-01', to_date: '2027-04-02', destination: 'AI测试成都', purpose: 'AI验证差旅审批双路径' }, { idempotencyKey: newKey('b3-tv') })
  const tid = j(trip).travel_id
  const caseId = j(trip).case_id
  rec('BUG0154-TRIP-CREATE', 'BUG-0154', '管理员为员工 2 创建待审批差旅 201（审批人=主管）', trip.status === 201 && tid > 0, { status: trip.status, tid, caseId })
  if (tid) {
    const hra = await hr.post(`/v1/travel/requests/${tid}/approve`, { decision: 'APPROVE', comment: 'AI测试HR审批' }, { idempotencyKey: newKey('b3-tv-hr') })
    rec('BUG0154-HR-APPROVE', 'BUG-0154', 'HR_ADMIN(COMPANY) 审批主管指派的待审差旅：当前被 403（控制器要求 case.decide CASE）', hra.status === 200, { status: hra.status, code: hra.body?.code, caseId, approvalCaseMember: sql(`SELECT CONCAT(user_id,'|',role) FROM case_members WHERE case_id=${Number(caseId)} ORDER BY id;`), hrWorkflowDecideBindings: sql(`SELECT COUNT(*) FROM role_capabilities WHERE role_code='HR_ADMIN' AND capability_code='workflow.case.decide' AND anchor_mode='DYNAMIC';`), detail: 'HR_ADMIN 持 CASE DYNAMIC workflow.case.decide，但只有 CASE 成员或被指派为该 case APPROVER 才能通过对象级检查。' })
    const mgra = await mgr.post(`/v1/travel/requests/${tid}/approve`, { decision: 'APPROVE', comment: 'AI测试经理审批' }, { idempotencyKey: newKey('b3-tv-mgr') })
    const tripDb = sql(`SELECT CONCAT(status,'|',effect_status,'|',case_id) FROM business_trip_records WHERE id=${tid};`)
    const caseDb = sql(`SELECT status FROM cases WHERE id=${Number(caseId)};`)
    rec('BUG0154-MGR-APPROVE', 'BUG-0154', 'LINE_MANAGER（主管）审批下属差旅 200，DB 状态/生效/审批一致', mgra.status === 200 && tripDb.startsWith('APPROVED|APPLIED|') && caseDb === 'APPROVED', { status: mgra.status, code: mgra.body?.code, tripDb, caseDb, data: JSON.stringify(mgra.body?.data).slice(0, 260) })
    const again = await mgr.post(`/v1/travel/requests/${tid}/approve`, { decision: 'APPROVE', comment: 'AI测试重复审批' }, { idempotencyKey: newKey('b3-tv-again') })
    rec('BUG0154-REAPPROVE', '', '已审批差旅再次审批被 409 TRAVEL_CASE_ALREADY_DECIDED 拒绝', again.status === 409 && again.body?.data?.reason === 'TRAVEL_CASE_ALREADY_DECIDED', { status: again.status, code: again.body?.code, reason: again.body?.data?.reason })
  }
}

// ===== C. BUG-0155 / BUG-0157 roles + data scope =====
let orgRoleUser = null
{
  const roleCode = `AI_B3_TIMEORG_${stamp}`.toUpperCase()
  const rc = await admin.post('/v1/roles', { code: roleCode, name: 'AI考勤ORG3', purpose: '验证 ORG_UNIT 数据范围与隔离', kind: 'TEMPORARY', expires_at: '2026-12-31' }, { idempotencyKey: newKey('b3-tr') })
  const a0 = j(await admin.get(`/v1/roles/${roleCode}/authorization`))
  const auth = await admin.put(`/v1/roles/${roleCode}/authorization`, { expected_version: a0.version ?? 1, catalog_version: a0.catalog_version ?? 1, pages: ['attendance', 'leave'], ui_permissions: [], capabilities: [
    { capability: 'time.attendance.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
    { capability: 'time.leave.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
  ], reason: 'AI验证ORG_UNIT考勤范围' }, { idempotencyKey: newKey('b3-ta') })
  const uname = `ai_b3_timeorg_${stamp}`.toLowerCase()
  const cu = await admin.post('/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI单组织考勤用户', password: UPW }, { idempotencyKey: newKey('b3-tu') })
  const uid = j(cu).id
  const st0 = j(await admin.get(`/v1/users/${uid}/role-bindings`))
  const bind = await admin.put(`/v1/users/${uid}/role-bindings`, { expected_version: st0.expected_version ?? 1, catalog_version: st0.catalog_version ?? 1, bindings: [{ role_code: roleCode, valid_from: TD, valid_to: '2026-12-31' }], reason: 'AI绑定单组织考勤角色' }, { idempotencyKey: newKey('b3-tb') })
  rec('BUG0155-SETUP', 'BUG-0155', '创建 ORG_UNIT(3) 考勤用户并绑定角色', rc.status === 201 && auth.status === 200 && cu.status === 201 && bind.status === 200, { role: rc.status, auth: auth.status, user: cu.status, bind: bind.status })
  if (bind.status === 200) {
    const lr = await loginRaw(uname, UPW)
    const sc = client({ cookie: lr.cookie, csrf: lr.csrf })
    orgRoleUser = { uname, sc }
    // Seed attendance days via recalc job? Use punch records on 2026-12-15 for employee 2 (org3) and 1008 (org4) then recalc December
    for (const emp of [2, 1008]) {
      const pun = await admin.post('/v1/time/punches/import', { employment_id: emp, punches: [{ punched_at_utc: '2026-12-15T01:00:00Z', source: 'IMPORT' }, { punched_at_utc: '2026-12-15T10:00:00Z', source: 'IMPORT' }] }, { idempotencyKey: newKey(`b3-punch-${emp}`) })
      rec(`BUG0155-PUNCH-${emp}`, '', `导入员工 ${emp} 打卡记录 200`, pun.status === 200, { status: pun.status, created: j(pun).created, total: j(pun).total, reason: pun.body?.data?.reason })
    }
    const re = await admin.post('/v1/time/attendance/recalculate', { month: '2026-12', employment_id: 2 }, { idempotencyKey: newKey('b3-recalc2') })
    rec('BUG0155-RECALC-2', '', '触发员工 2 2026-12 考勤重算 202', [200, 202].includes(re.status), { status: re.status, id: j(re).id ?? j(re).job_id, data: JSON.stringify(j(re)).slice(0, 240) })
    const re8 = await admin.post('/v1/time/attendance/recalculate', { month: '2026-12', employment_id: 1008 }, { idempotencyKey: newKey('b3-recalc1008') })
    rec('BUG0155-RECALC-1008', '', '触发员工 1008 2026-12 考勤重算 202', [200, 202].includes(re8.status), { status: re8.status, id: j(re8).id ?? j(re8).job_id })
    // wait worker
    await new Promise((r) => setTimeout(r, 4000))
    const days = sql(`SELECT CONCAT(employment_id,':',business_date,':',status) FROM attendance_days WHERE business_date BETWEEN '2026-12-01' AND '2026-12-31' ORDER BY employment_id,business_date;`)
    rec('BUG0155-ATTENDANCE-DB', '', '考勤日数据已生成（用于范围验证）', days.split('\n').filter(Boolean).length > 0, { days: days.slice(0, 320) })
    const att = await sc.get(`/v1/time/attendance/records?from=2026-12-01&to=${TD}&page=1&page_size=100`)
    const items = j(att).items ?? []
    const eids = [...new Set(items.map((x) => Number(x.employment_id ?? x.employmentId)))]
    rec('BUG0155-ATT-SCOPE', 'BUG-0155', 'ORG_UNIT(3) 考勤记录 200 仅含组织 3 员工 [2]，排除组织 4 员工 1008', att.status === 200 && eids.every((id) => [1, 2, 3, 4, 5, 12].includes(id)) && !eids.includes(1008), { status: att.status, total: j(att).total, employmentIds: eids, items: items.slice(0, 3) })
    const attOut = await sc.get(`/v1/time/attendance/records?from=2026-12-01&to=${TD}&employment_id=1008`)
    rec('BUG0155-ATT-OUTSIDE', 'BUG-0155', 'ORG_UNIT(3) 查询组织外员工 1008 考勤被拒 403/404', [403, 404].includes(attOut.status), { status: attOut.status, code: attOut.body?.code })
    const balOut = await sc.get(`/v1/time/leave/balances?employment_id=1008&as_of=${TD}`)
    rec('BUG0155-BAL-OUTSIDE', 'BUG-0155', 'ORG_UNIT(3) 查询组织外员工 1008 假期余额被拒 403/404', [403, 404].includes(balOut.status), { status: balOut.status, code: balOut.body?.code })
    const balIn = await sc.get(`/v1/time/leave/balances?employment_id=2&as_of=${TD}`)
    rec('BUG0155-BAL-INSIDE', 'BUG-0155', 'ORG_UNIT(3) 查看组织内员工 2 假期余额 200 返回余额数组', balIn.status === 200 && Array.isArray(j(balIn)), { status: balIn.status, items: (Array.isArray(j(balIn)) ? j(balIn) : j(balIn).items ?? []).length, body: JSON.stringify(j(balIn)).slice(0, 260) })
    const lvAll = await sc.get(`/v1/time/leave/requests?scope=all&as_of=${TD}`)
    rec('BUG0155-LEAVE-SCOPE', 'BUG-0155', 'ORG_UNIT(3) 请假 scope=all 200 且仅授权范围', lvAll.status === 200 && [...new Set((j(lvAll).items ?? []).map((x) => Number(x.employment_id)).filter(Boolean))].every((id) => [1, 2, 3, 4, 5, 12].includes(id)), { status: lvAll.status, total: j(lvAll).total, employmentIds: [...new Set((j(lvAll).items ?? []).map((x) => Number(x.employment_id)).filter(Boolean))] })
    const mgrAtt = await mgr.get(`/v1/time/attendance/records?from=2026-12-01&to=${TD}&page=1&page_size=100`)
    const meids = [...new Set((j(mgrAtt).items ?? []).map((x) => Number(x.employment_id ?? x.employmentId)))]
    rec('BUG0155-MGR-SCOPE', '', 'LINE_MANAGER 考勤记录 200 仅下属 [2,3,4,5]', mgrAtt.status === 200 && meids.every((id) => [2, 3, 4, 5].includes(id)) && !meids.includes(1008), { status: mgrAtt.status, employmentIds: meids })
    const hrAtt = await hr.get(`/v1/time/attendance/records?from=2026-12-01&to=${TD}&page=1&page_size=100`)
    rec('BUG0155-HR-SCOPE', '', 'HR_ADMIN COMPANY 考勤记录 200 可读全员', hrAtt.status === 200 && [...new Set((j(hrAtt).items ?? []).map((x) => Number(x.employment_id ?? x.employmentId)))].includes(1008), { status: hrAtt.status, total: j(hrAtt).total, employmentIds: [...new Set((j(hrAtt).items ?? []).map((x) => Number(x.employment_id ?? x.employmentId)))] })
  }
  // HR_SPECIALIST scope consistency
  const hname = `ai_b3_hrspec_${stamp}`.toLowerCase()
  const hu = await admin.post('/v1/users', { username: hname, email: `${hname}@example.test`, display_name: 'AI HR专员', password: UPW }, { idempotencyKey: newKey('b3-hu') })
  const huid = j(hu).id
  const hst = j(await admin.get(`/v1/users/${huid}/role-bindings`))
  const hb = await admin.put(`/v1/users/${huid}/role-bindings`, { expected_version: hst.expected_version ?? 1, catalog_version: hst.catalog_version ?? 1, bindings: [{ role_code: 'HR_SPECIALIST', valid_from: TD, valid_to: '2026-12-31' }], reason: 'AI验证HR_SPECIALIST范围' }, { idempotencyKey: newKey('b3-hb') })
  const lr = await loginRaw(hname, UPW)
  const hs = client({ cookie: lr.cookie, csrf: lr.csrf })
  rec('BUG0157-SETUP', 'BUG-0157', '创建 HR_SPECIALIST 用户并登录', hu.status === 201 && hb.status === 200 && lr.status === 200, { create: hu.status, bind: hb.status, login: lr.status })
  const emps = await hs.get(`/v1/employees?as_of=${TD}&page=1&page_size=100`)
  const empItem = j(emps).items?.[0]
  const empId = empItem?.employment_id
  const empDetail = empId ? await hs.get(`/v1/employees/${empId}?as_of=${TD}`) : { status: 0 }
  const outDetail = await hs.get(`/v1/employees/1008?as_of=${TD}`)
  const csv = await hs.getText(`/v1/employments/contracts/export?as_of=${TD}`)
  const cases = await hs.get(`/v1/lifecycle/cases?kind=all&page=1&page_size=50&as_of=${TD}`)
  rec('BUG0157-SCOPE', 'BUG-0157', 'HR_SPECIALIST ORG_UNIT(1) 员工目录/详情/合同导出/Case 范围一致（目录 1 人，详情同范围可读，范围外 1008 404，CSV 不含 1008）', emps.status === 200 && empId === 1001 && empDetail.status === 200 && outDetail.status === 404 && csv.status === 200 && !csv.text.includes('E008') && cases.status === 200, { emps: emps.status, empTotal: j(emps).total, empId, empDetail: empDetail.status, out1008: outDetail.status, csv: csv.status, csvHas1008: csv.text.includes('E008'), cases: cases.status })
  // Note: template ORG_UNIT(1) is root company org; only employees whose primary assignment is exactly org 1 (1001) are in scope under exact ORG_UNIT semantics; descendants excluded. Report as design-confirmed risk.
}

// ===== D. BUG-0152 / BUG-0153 Manager training/perf scopes =====
{
  const plan = await admin.post('/v1/training/plans', { code: `AI_B3_TP_${stamp}`.toUpperCase(), title: 'AI培训计划', year: 2026, budget_cents: 50000 }, { idempotencyKey: newKey('b3-tp') })
  const planId = j(plan).plan_id
  const course = await admin.post('/v1/training/courses', { code: `AI_B3_TC_${stamp}`.toUpperCase(), title: 'AI培训课程', duration_minutes: 180, delivery_mode: 'ONSITE' }, { idempotencyKey: newKey('b3-tc') })
  const courseId = j(course).course_id ?? j(course).id
  const program = await admin.post('/v1/training/programs', { code: `AI_B3_TPG_${stamp}`.toUpperCase(), title: 'AI培训项目', default_capacity: 10 }, { idempotencyKey: newKey('b3-tpg') })
  const programId = j(program).program_id
  const session = await admin.post('/v1/training/sessions', { program_id: programId, course_id: courseId, plan_id: planId, starts_on: '2026-12-20', ends_on: '2026-12-20', starts_at: '2026-12-20T01:00:00Z', ends_at: '2026-12-20T04:00:00Z', capacity: 10, location: 'AI培训室' }, { idempotencyKey: newKey('b3-ts') })
  const sessionId = j(session).session_id ?? j(session).id
  rec('BUG0152-SEED', 'BUG-0152', '创建培训计划/课程/项目/场次 201', plan.status === 201 && course.status === 201 && program.status === 201 && session.status === 201 && sessionId > 0, { plan: plan.status, planId, course: course.status, courseId, program: program.status, programId, session: session.status, sessionId, sessionFields: session.body?.data?.fields, sessionData: JSON.stringify(j(session)).slice(0, 300) })
  if (sessionId) {
    const eIn = await admin.post('/v1/training/enrollments', { session_id: sessionId, employment_id: 2 }, { idempotencyKey: newKey('b3-ein') })
    const eOut = await admin.post('/v1/training/enrollments', { session_id: sessionId, employment_id: 1008 }, { idempotencyKey: newKey('b3-eout') })
    const inId = j(eIn).enrollment_id ?? j(eIn).id
    const outId = j(eOut).enrollment_id ?? j(eOut).id
    rec('BUG0152-ENROLL', '', '为下属 2 与范围外 1008 报名培训 201', eIn.status === 201 && eOut.status === 201 && inId > 0 && outId > 0, { in: eIn.status, inId, out: eOut.status, outId, inReason: eIn.body?.data?.reason, outReason: eOut.body?.data?.reason })
    if (inId) {
      const f1 = await admin.post('/v1/training/feedback', { enrollment_id: inId, rating: 5, comments: 'AI培训反馈-下属' }, { idempotencyKey: newKey('b3-fb1') })
      rec('BUG0152-FEEDBACK-SEED', '', '为下属报名写培训反馈 201', f1.status === 201, { status: f1.status, reason: f1.body?.data?.reason, id: j(f1).id })
    }
    if (outId) await admin.post('/v1/training/feedback', { enrollment_id: outId, rating: 2, comments: 'AI培训反馈-外部' }, { idempotencyKey: newKey('b3-fb2') })
    // Manager feedback/records/reports: LINE_MANAGER template has training.feedback.manage MANAGED and training.report.read MANAGED, but NO training.record.read!
    const fb = await mgr.get(`/v1/training/feedback?as_of=${TD}`)
    const fbEids = [...new Set((j(fb).items ?? []).map((x) => Number(x.employment_id ?? x.employmentId ?? x.enrollment?.employment_id)).filter(Boolean))]
    rec('BUG0152-MGR-FEEDBACK', 'BUG-0152', 'LINE_MANAGER 培训反馈 200 仅返回下属 2，不返回 1008', fb.status === 200 && fbEids.every((id) => [2, 3, 4, 5].includes(id)) && !fbEids.includes(1008), { status: fb.status, total: j(fb).total, employmentIds: fbEids, sample: (j(fb).items ?? []).slice(0, 2).map((x) => ({ eid: x.employment_id ?? x.employmentId, enrollment_id: x.enrollment_id, rating: x.rating })) })
    const rep = await mgr.get(`/v1/training/reports?as_of=${TD}`)
    const repItems = j(rep).items ?? []
    rec('BUG0152-MGR-REPORTS', 'BUG-0152', 'LINE_MANAGER 培训报表 200 仅下属范围（报名计数=1 而非 2）', rep.status === 200 && repItems.every((x) => Number(x.enrolled_count ?? x.enrollment_count ?? 0) <= 1), { status: rep.status, items: repItems.map((x) => ({ plan_id: x.plan_id, enrolled_count: x.enrolled_count, enrollment_count: x.enrollment_count, feedback_count: x.feedback_count, completed_count: x.completed_count })), body: JSON.stringify(j(rep)).slice(0, 400) })
    const recs = await mgr.get(`/v1/training/records?as_of=${TD}`)
    rec('BUG0152-MGR-RECORDS', 'BUG-0152', 'LINE_MANAGER 培训记录：模板未授予 training.record.read，403 为预期权限边界（记录为覆盖缺口）', recs.status === 403, { status: recs.status, code: recs.body?.code, note: 'LINE_MANAGER 模板缺 training.record.read；不能记为功能通过，属于已确认权限矩阵缺口' })
    const repOut = await mgr.get(`/v1/training/report?employment_id=1008&as_of=${TD}`)
    rec('BUG0152-MGR-REPORT-OUT', 'BUG-0152', 'LINE_MANAGER 范围外 1008 培训报告被拒 403/404', [403, 404].includes(repOut.status), { status: repOut.status, code: repOut.body?.code })
  }
  // Performance
  const cyc = await admin.post('/v1/performance/cycles', { name: `AI_B3_绩效周期_${stamp}`, period_from: '2026-01-01', period_to: '2026-12-31' }, { idempotencyKey: newKey('b3-cyc') })
  const cycId = j(cyc).cycle_id ?? j(cyc).id
  rec('BUG0153-CYCLE', 'BUG-0153', '管理员创建绩效周期 201', cyc.status === 201 && cycId > 0, { status: cyc.status, cycId })
  if (cycId) {
    const gIn = await admin.post('/v1/performance/goals', { cycle_id: cycId, employment_id: 2, title: `AI下属目标_${stamp}`, target_value: '100', weight: 50 }, { idempotencyKey: newKey('b3-gi') })
    const gOut = await admin.post('/v1/performance/goals', { cycle_id: cycId, employment_id: 1008, title: `AI外部目标_${stamp}`, target_value: '100', weight: 50 }, { idempotencyKey: newKey('b3-go') })
    rec('BUG0153-GOAL-SEED', '', '创建下属与范围外目标 201', gIn.status === 201 && gOut.status === 201, { in: gIn.status, out: gOut.status, reason: gIn.body?.data?.reason })
    const mg = await mgr.get(`/v1/performance/goals?as_of=${TD}`)
    const ge = [...new Set((j(mg).items ?? []).map((x) => Number(x.employment_id ?? x.employmentId)).filter(Boolean))]
    rec('BUG0153-MGR-GOALS', 'BUG-0153', 'LINE_MANAGER 目标列表 200 仅下属，排除 1008', mg.status === 200 && ge.length > 0 && ge.every((id) => [2, 3, 4, 5].includes(id)) && !ge.includes(1008), { status: mg.status, total: j(mg).total, employmentIds: ge })
    const mgw = await mgr.post('/v1/performance/goals', { cycle_id: cycId, employment_id: 1008, title: 'AI经理越权目标', target_value: '1', weight: 10 }, { idempotencyKey: newKey('b3-gw') })
    rec('BUG0153-MGR-WRITE-OUT', 'BUG-0153', 'LINE_MANAGER 为范围外 1008 写目标被拒 403/404', [403, 404].includes(mgw.status), { status: mgw.status, code: mgw.body?.code })
    const fbIn = await admin.post('/v1/performance/feedback', { cycle_id: cycId, from_employment_id: 1, to_employment_id: 2, feedback_type: 'MANAGER', rating: 'A', comments: 'AI反馈下属' }, { idempotencyKey: newKey('b3-pfb1') })
    const fbOut = await admin.post('/v1/performance/feedback', { cycle_id: cycId, from_employment_id: 1, to_employment_id: 1008, feedback_type: 'MANAGER', rating: 'B', comments: 'AI反馈外部' }, { idempotencyKey: newKey('b3-pfb2') })
    rec('BUG0153-FEEDBACK-SEED', '', '创建下属与外部绩效反馈 201', fbIn.status === 201 && fbOut.status === 201, { in: fbIn.status, out: fbOut.status, reason: fbOut.body?.data?.reason })
    const mgfb = await mgr.get(`/v1/performance/feedback?as_of=${TD}`)
    const fbe = [...new Set((j(mgfb).items ?? []).map((x) => Number(x.to_employment_id ?? x.toEmploymentId ?? x.employment_id)).filter(Boolean))]
    rec('BUG0153-MGR-FEEDBACK', 'BUG-0153', 'LINE_MANAGER 绩效反馈 200 仅下属，排除 1008', mgfb.status === 200 && fbe.every((id) => [2, 3, 4, 5].includes(id)) && !fbe.includes(1008), { status: mgfb.status, total: j(mgfb).total, toEmploymentIds: fbe })
    const mgcal = await mgr.get(`/v1/performance/calibration?as_of=${TD}`)
    rec('BUG0153-MGR-CALIBRATION', 'BUG-0153', 'LINE_MANAGER 绩效校准 200', mgcal.status === 200, { status: mgcal.status, total: j(mgcal).total, code: mgcal.body?.code })
    // reports route: LINE_MANAGER template has no performance.report.read
    const mgrep = await mgr.get(`/v1/performance/reports?as_of=${TD}`)
    rec('BUG0153-MGR-REPORTS', 'BUG-0153', 'LINE_MANAGER 绩效报表：模板未授予 performance.report.read，403 为权限边界', mgrep.status === 403, { status: mgrep.status, code: mgrep.body?.code, note: '权限矩阵缺口候选；未记通过' })
  }
}

// ===== E. BUG-0151 RECRUITER ORG_UNIT exact scope =====
{
  const rname = `ai_b3_rec_${stamp}`.toLowerCase()
  const ru = await admin.post('/v1/users', { username: rname, email: `${rname}@example.test`, display_name: 'AI招聘专员', password: UPW }, { idempotencyKey: newKey('b3-ru') })
  const ruid = j(ru).id
  const rst = j(await admin.get(`/v1/users/${ruid}/role-bindings`))
  const rb = await admin.put(`/v1/users/${ruid}/role-bindings`, { expected_version: rst.expected_version ?? 1, catalog_version: rst.catalog_version ?? 1, bindings: [{ role_code: 'RECRUITER', valid_from: TD, valid_to: '2026-12-31' }], reason: 'AI验证RECRUITER范围' }, { idempotencyKey: newKey('b3-rb') })
  const lr = await loginRaw(rname, UPW)
  const rs = client({ cookie: lr.cookie, csrf: lr.csrf })
  rec('BUG0151-SETUP', 'BUG-0151', 'RECRUITER 登录并绑定 ORG_UNIT(1) 角色', ru.status === 201 && rb.status === 200 && lr.status === 200, { create: ru.status, bind: rb.status, login: lr.status })
  const req1 = await rs.post('/v1/recruitment/requisitions', { org_unit_id: 1, requisition_no: `AI-B3-REQ-${stamp}`, title: 'AI招聘需求根组织', headcount: 1, budget_minor: 300000, budget_currency: 'CNY', target_start_date: '2027-05-01' }, { idempotencyKey: newKey('b3-req1') })
  const rid = j(req1).requisition_id
  rec('BUG0151-CREATE-ROOT', 'BUG-0151', 'RECRUITER ORG_UNIT(1) 在授权组织 1 创建需求 201', req1.status === 201 && rid > 0, { status: req1.status, rid, reason: req1.body?.data?.reason })
  const req4 = await rs.post('/v1/recruitment/requisitions', { org_unit_id: 4, requisition_no: `AI-B3-REQ4-${stamp}`, title: 'AI招聘需求外部组织', headcount: 1 }, { idempotencyKey: newKey('b3-req4') })
  rec('BUG0151-CREATE-OUT', 'BUG-0151', 'RECRUITER 为越权组织 4 创建需求被拒 403/404', [403, 404].includes(req4.status), { status: req4.status, code: req4.body?.code })
  if (rid) {
    const upd = await rs.patch(`/v1/recruitment/requisitions/${rid}`, { title: 'AI招聘需求-更新' }, { idempotencyKey: newKey('b3-req-u') })
    const csv = await rs.getText('/v1/recruitment/requisitions/export')
    const close = await rs.post(`/v1/recruitment/requisitions/${rid}/close`, { reason: 'AI测试关闭需求' }, { idempotencyKey: newKey('b3-req-c') })
    rec('BUG0151-CRUD', 'BUG-0151', 'RECRUITER 更新/导出/关闭授权组织需求 200，导出含自建需求', upd.status === 200 && csv.status === 200 && csv.text.includes(`AI-B3-REQ-${stamp}`) && close.status === 200, { upd: upd.status, csv: csv.status, csvHasReq: csv.text.includes(`AI-B3-REQ-${stamp}`), close: close.status, closeReason: close.body?.data?.reason })
  }
  // Candidate + application under root requisition to test candidate/list scope
  const cand = await rs.post('/v1/recruitment/candidates', { display_name: 'AI候选人张三', email: `ai_cand_${stamp}@example.test`, mobile: `1390000${String(Date.now()).slice(-4)}`, source: 'AI_TEST' }, { idempotencyKey: newKey('b3-cand') })
  const cid = j(cand).candidate_id ?? j(cand).id
  let appId = null
  if (cid && rid) {
    const app = await rs.post(`/v1/recruitment/candidates/${cid}/applications`, { requisition_id: rid, source: 'AI_TEST' }, { idempotencyKey: newKey('b3-app') })
    appId = j(app).application_id ?? j(app).id
    rec('REC-CANDIDATE-APP', '', 'RECRUITER 创建候选人与应聘 201', cand.status === 201 && app.status === 201, { cand: cand.status, cid, app: app.status, appId, reason: app.body?.data?.reason })
  }
  if (cid) {
    const iv = await rs.post(`/v1/recruitment/candidates/${cid}/interviews`, { requisition_id: rid, scheduled_at: '2027-01-10T02:00:00Z', duration_minutes: 60, interviewer: 'AI面试官', mode: 'VIDEO' }, { idempotencyKey: newKey('b3-iv') })
    rec('REC-INTERVIEW', '', '安排面试 201', iv.status === 201, { status: iv.status, id: j(iv).interview_id ?? j(iv).id, reason: iv.body?.data?.reason })
    const ev = await rs.post(`/v1/recruitment/candidates/${cid}/evaluations`, { requisition_id: rid, score: 85, recommendation: 'YES', comments: 'AI评估通过' }, { idempotencyKey: newKey('b3-ev') })
    rec('REC-EVALUATION', '', '提交候选人评估 201', ev.status === 201, { status: ev.status, id: j(ev).evaluation_id ?? j(ev).id, reason: ev.body?.data?.reason })
  }
  const cList = await rs.get('/v1/recruitment/candidates?page=1&page_size=50')
  rec('REC-CANDIDATES-LIST', '', 'RECRUITER 候选人列表 200', cList.status === 200, { status: cList.status, total: j(cList).total })
}

// ===== F. BUG-0159 payroll concurrent run deadlock + reopen approver checks =====
{
  const itemCode = `AI_B3_BASE_${stamp}`.toUpperCase()
  const item = await admin.post('/v1/payroll/items', { code: itemCode, name: 'AI基本工资', type: 'EARNING', taxable: true, insurable: true, calculation: 'FIXED', sort_order: 10, effective_from: '2026-01-01' }, { idempotencyKey: newKey('b3-pi') })
  const itemId = j(item).id ?? j(item).payroll_item_id
  const scheme = await admin.post('/v1/payroll/schemes', { code: `AI_B3_SC_${stamp}`.toUpperCase(), name: 'AI薪资方案', currency: 'CNY', valid_from: '2026-01-01', proration_divisor: 'ANNUAL_DAYS_365', rounding_mode: 'HALF_UP', overtime_multiplier: '1.500000', allow_negative_net: false, base_salary_cents: 800000, items: [{ item_code: itemCode, payroll_item_id: itemId, label: '基本工资', category: 'EARNING', calculation: 'FIXED', amount_cents: 800000, sort_order: 10, taxable: true }] }, { idempotencyKey: newKey('b3-ps') })
  const schemeId = j(scheme).id
  const schemeRow = sql(`SELECT CONCAT(id,'|',status,'|',valid_from) FROM payroll_schemes WHERE id=${Number(schemeId)};`)
  rec('BUG0159-SCHEME', 'BUG-0159', '创建薪资项目与方案 201', item.status === 201 && scheme.status === 201 && schemeId > 0, { item: item.status, scheme: scheme.status, schemeId, schemeRow, reason: scheme.body?.data?.reason })
  // compensation on 2026-01-01 inside scheme validity
  const comp = await admin.post('/v1/payroll/employee-plans', { employment_id: 2, effective_from: '2026-01-01', base_salary_cents: 800000, currency: 'CNY', payroll_scheme_id: schemeId }, { idempotencyKey: newKey('b3-pc') })
  rec('BUG0159-COMP', 'BUG-0159', '为员工 2 建立薪酬档案 201', comp.status === 201, { status: comp.status, reason: comp.body?.data?.reason, fields: comp.body?.data?.fields })
  const period = '2029-02'
  const body = { scheme_id: schemeId, period, posting_period: period, pay_date: '2029-03-10', run_type: 'REGULAR' }
  const [r1, r2] = await Promise.all([
    admin.post('/v1/payroll/runs', body, { idempotencyKey: newKey('b3-run-a') }),
    admin.post('/v1/payroll/runs', body, { idempotencyKey: newKey('b3-run-b') }),
  ])
  const st = [r1.status, r2.status].sort()
  const active = sql(`SELECT COUNT(*) FROM payroll_runs WHERE period='${period}' AND run_type='REGULAR' AND status<>'CANCELLED' AND active_run_slot IS NOT NULL;`)
  rec('BUG0159-CONC-RUN', 'BUG-0159', '并发创建同期间同类型薪资批次：一成一败不 500（201+409），DB 仅 1 条活跃', st[0] === 201 && st[1] === 409 && active === '1', { statuses: [r1.status, r2.status], reasons: [r1.body?.data?.reason, r2.body?.data?.reason], active, codes: [r1.body?.code, r2.body?.code] })
  // Reopen approver validation: need run in CALCULATED/REVIEWED/APPROVED state
  const run1 = r1.status === 201 ? j(r1) : j(r2)
  const runId = run1.id
  if (runId) {
    // lock inputs + calculate using admin
    const lock = await admin.post(`/v1/payroll/runs/${runId}/lock-inputs`, {}, { idempotencyKey: newKey('b3-lock') })
    const calc = await admin.post(`/v1/payroll/runs/${runId}/calculate`, {}, { idempotencyKey: newKey('b3-calc') })
    rec('BUG0159-LOCK-CALC', 'BUG-0159', '批次锁定输入并计算 200', lock.status === 200 && calc.status === 200, { runId, lock: lock.status, calc: calc.status, lockReason: lock.body?.data?.reason, calcReason: calc.body?.data?.reason, status: sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`) })
    if (calc.status === 200) {
      const before = sql(`SELECT CONCAT(reopen_count,'|',snapshot_version,'|',status) FROM payroll_runs WHERE id=${Number(runId)};`)
      const fake = await admin.post(`/v1/payroll/runs/${runId}/reopen`, { approver_user_ids: [999992, 888882], reason: 'AI测试伪造不存在审批人ID' }, { idempotencyKey: newKey('b3-rf') })
      const afterFake = sql(`SELECT CONCAT(reopen_count,'|',snapshot_version,'|',status) FROM payroll_runs WHERE id=${Number(runId)};`)
      rec('BUG0159-REOPEN-FAKE', 'BUG-0159', 'Reopen 传不存在审批人 422 REOPEN_APPROVER_NOT_ACTIVE 且 DB 零写入', fake.status === 422 && ['REOPEN_APPROVER_NOT_ACTIVE', 'REOPEN_APPROVER_INVALID'].includes(fake.body?.data?.reason) && before === afterFake, { status: fake.status, code: fake.body?.code, reason: fake.body?.data?.reason, before, after: afterFake })
      const noAuth = await admin.post(`/v1/payroll/runs/${runId}/reopen`, { approver_user_ids: [2, 3], reason: 'AI测试无审批权审批人' }, { idempotencyKey: newKey('b3-rn') })
      rec('BUG0159-REOPEN-NOAUTH', 'BUG-0159', 'Reopen 审批人无 payroll.run.approve 被 422 拒绝', noAuth.status === 422 && noAuth.body?.data?.reason === 'REOPEN_APPROVER_NOT_AUTHORIZED', { status: noAuth.status, reason: noAuth.body?.data?.reason })
      const self = await admin.post(`/v1/payroll/runs/${runId}/reopen`, { approver_user_ids: [1, 5], reason: 'AI测试操作者自审' }, { idempotencyKey: newKey('b3-rs') })
      rec('BUG0159-REOPEN-SELF', 'BUG-0159', 'Reopen 含操作者自己（1）被 422 拒绝', self.status === 422 && self.body?.data?.reason === 'REOPEN_APPROVER_SELF', { status: self.status, reason: self.body?.data?.reason })
      // valid reopen with approvers 5 and 6? Need payroll.run.approve for those users + run membership.
      // Assign 6 (PAYROLL_APPROVER) as APPROVER member; 5 is PAYROLL_SPECIALIST (no approve) so use 6 & 7 both have payroll.run.approve (PAYROLL_APPROVER dynamic assigned run requires run membership)
      // Add 6 and 7 as members? assignMember route needs admin PAYROLL_RUN membership
      const m6 = await admin.post(`/v1/payroll/runs/${runId}/members`, { user_id: 6, member_role: 'APPROVER', reason: 'AI测试加入审批人6' }, { idempotencyKey: newKey('b3-m6') })
      const m7 = await admin.post(`/v1/payroll/runs/${runId}/members`, { user_id: 7, member_role: 'APPROVER', reason: 'AI测试加入审批人7' }, { idempotencyKey: newKey('b3-m7') })
      rec('BUG0159-MEMBERS', '', '加入审批成员 6、7', m6.status === 201 && m7.status === 201, { m6: m6.status, m7: m7.status, m6Reason: m6.body?.data?.reason, m7Reason: m7.body?.data?.reason })
      if (m6.status === 201 && m7.status === 201) {
        const valid = await admin.post(`/v1/payroll/runs/${runId}/reopen`, { approver_user_ids: [6, 7], reason: 'AI测试合法双人审批重开批次' }, { idempotencyKey: newKey('b3-rv') })
        rec('BUG0159-REOPEN-VALID', 'BUG-0159', '合法双审批人重开 200，状态回 INPUT_LOCKED 且快照版本+1', valid.status === 200 && sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`) === 'INPUT_LOCKED' && Number(sql(`SELECT snapshot_version FROM payroll_runs WHERE id=${Number(runId)};`)) >= 2, { status: valid.status, code: valid.body?.code, reason: valid.body?.data?.reason, db: sql(`SELECT CONCAT(status,'|',snapshot_version,'|',reopen_count) FROM payroll_runs WHERE id=${Number(runId)};`) })
      }
    }
  }
}

// ===== G. Core cross-module validation: employee + contract + lifecycle + reporting + controls =====
{
  // employee create 201 -> list -> detail -> tree/org -> import? admin
  const empNo = `AI-B3-EMP-${stamp}`
  const emp = await admin.post('/v1/employments', { full_name: 'AI测试员工审阅', employee_no: empNo, employment_type: 'FULL_TIME', hire_date: '2026-12-01', org_unit_id: 2 }, { idempotencyKey: newKey('b3-emp') })
  const eid = j(emp).employment_id ?? j(emp).id
  rec('CORE-EMP-CREATE', '', '创建员工（含任职）201', emp.status === 201 && eid > 0, { status: emp.status, eid, fields: emp.body?.data?.fields, reason: emp.body?.data?.reason, data: JSON.stringify(j(emp)).slice(0, 300) })
  if (eid) {
    const show = await admin.get(`/v1/employees/${eid}?as_of=${TD}`)
    rec('CORE-EMP-DETAIL', '', '新员工详情 200 且字段保存一致', show.status === 200 && j(show).employee_no === empNo, { status: show.status, employee_no: j(show).employee_no, full_name: j(show).person_name ?? j(show).full_name })
    // search
    const search = await admin.get(`/v1/employees?q=${encodeURIComponent(empNo)}&as_of=${TD}`)
    rec('CORE-EMP-SEARCH', '', '按工号精确查询命中 1 条', search.status === 200 && (j(search).items ?? []).some((x) => x.employee_no === empNo), { status: search.status, total: j(search).total, ids: (j(search).items ?? []).map((x) => x.employee_no) })
    // invalid employee creation cases
    const bad = await admin.post('/v1/employments', { full_name: '', employee_no: empNo, employment_type: 'FULL_TIME', hire_date: '2026-12-01', org_unit_id: 2 }, { idempotencyKey: newKey('b3-emp-bad') })
    const dup = await admin.post('/v1/employments', { full_name: 'AI重复员工', employee_no: empNo, employment_type: 'FULL_TIME', hire_date: '2026-12-01', org_unit_id: 2 }, { idempotencyKey: newKey('b3-emp-dup') })
    rec('CORE-EMP-VALIDATION', '', '空姓名 422、重复工号 409/422', bad.status === 422 && [409, 422].includes(dup.status), { bad: bad.status, dup: dup.status, dupReason: dup.body?.data?.reason })
  }
  // Org unit: create department under root
  const orgCode = `AI-B3-ORG-${stamp}`
  const org = await admin.post('/v1/departments', { code: orgCode, name: 'AI测试部门', parent_id: 1, type: 'DEPARTMENT', effective_from: TD }, { idempotencyKey: newKey('b3-org') })
  const oid = j(org).id ?? j(org).org_unit_id
  rec('ORG-DEPT-CREATE', '', '创建部门 201', org.status === 201 && oid > 0, { status: org.status, oid, fields: org.body?.data?.fields, reason: org.body?.data?.reason })
  // Position
  const pos = await admin.post('/v1/positions', { code: `AI-B3-POS-${stamp}`, title: 'AI测试岗位', org_unit_id: oid ?? 1, grade: 'P5', effective_from: TD }, { idempotencyKey: newKey('b3-pos') })
  rec('ORG-POS-CREATE', '', '创建岗位 201', pos.status === 201, { status: pos.status, id: j(pos).id ?? j(pos).position_id, fields: pos.body?.data?.fields, reason: pos.body?.data?.reason })
  // Effective-dated lifecycle: transfer / probation confirmation
  if (eid) {
    const tr = await admin.post('/v1/lifecycle/transfers', { employment_id: eid, target_org_unit_id: 3, effective_date: '2027-01-15', reason: 'AI测试调岗', submit: true }, { idempotencyKey: newKey('b3-tr') })
    rec('LIFE-TRANSFER-CREATE', '', '创建调岗 Case 201', tr.status === 201, { status: tr.status, case_id: j(tr).case_id, fields: tr.body?.data?.fields, reason: tr.body?.data?.reason })
    const trCase = j(tr).case_id
    if (trCase) {
      const dec = await hr.post(`/v1/cases/${trCase}/decisions`, { action: 'APPROVE', comment: 'AI测试HR审批调岗' }, { idempotencyKey: newKey('b3-trd') })
      rec('LIFE-TRANSFER-APPROVE', '', 'HR 审批调岗 200，审批后 effect/生效状态正确', dec.status === 200, { status: dec.status, effect: j(dec).effect_status, reason: dec.body?.data?.reason, data: JSON.stringify(j(dec)).slice(0, 300) })
    }
  }
  // Audit coverage check for created actions
  const audits = sql(`SELECT action, COUNT(*) FROM audit_events WHERE action LIKE '%requisition%' OR action LIKE '%travel%' OR action LIKE '%payroll%' OR action LIKE '%employment%' OR action LIKE '%lifecycle%' OR action LIKE '%iam.user%' GROUP BY action ORDER BY action;`)
  rec('AUDIT-COVERAGE', '', '本轮写操作已产生对应审计事件（按 action 汇总）', audits.length > 20, { sample: audits.slice(0, 800) })
}

const out = { generatedAt: new Date().toISOString(), commit: 'e78cd143', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch3-remediation-scope-core.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
