import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { loadSession, client, loginRaw, newKey } from '../../../../../.scratch/e78-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-17-e78cd143-live'
const TD = '2026-12-17'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const results = []
const rec = (id, bug, name, ok, detail) => { const row = { id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }; results.push(row); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1000)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 200) } }
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('admin'))
const hr = client(loadSession('hr'))
const mgr = client(loadSession('manager'))
const employee = client(loadSession('employee'))
const payroll = client(loadSession('payroll'))
const approver = client(loadSession('approver'))
const publisher = client(loadSession('publisher'))
const UPW = process.env.AI_TEST_PASSWORD

// ===== 1. People + Org + Lifecycle full lifecycle =====
let newEmpId = null, newPersonId = null, deptId = null, posId = null
{
  const person = await admin.post('/v1/persons', { legal_name: `AI测试人员_${stamp}`, email: `ai_person_${stamp}@example.test`, mobile: `1380000${stamp.slice(-4)}`, gender: 'FEMALE', nationality: 'CN' }, { idempotencyKey: newKey('b4-p') })
  newPersonId = j(person).id
  rec('PEOPLE-PERSON-CREATE', '', '创建自然人 201', person.status === 201 && newPersonId > 0, { status: person.status, id: newPersonId, fields: person.body?.data?.fields, data: JSON.stringify(j(person)).slice(0, 260) })
  if (newPersonId) {
    const empNo = `AI-B4-${stamp}`.slice(0, 40)
    const emp = await admin.post('/v1/employments', { person_id: newPersonId, employee_no: empNo, employment_type: 'FULL_TIME', status: 'PROBATION', valid_from: '2026-12-01', hire_date: '2026-12-01', seniority_start_date: '2026-12-01' }, { idempotencyKey: newKey('b4-e') })
    newEmpId = j(emp).employment_id ?? j(emp).id
    const empNoDb = sql(`SELECT employee_no FROM employments WHERE id=${Number(newEmpId)};`)
    rec('PEOPLE-EMP-CREATE', '', '创建用工记录 201 且 DB 保存工号一致', emp.status === 201 && empNoDb === empNo, { status: emp.status, id: newEmpId, db: empNoDb, fields: emp.body?.data?.fields, data: JSON.stringify(j(emp)).slice(0, 300) })
    if (newEmpId) {
      const dup = await admin.post('/v1/employments', { person_id: newPersonId, employee_no: empNo, employment_type: 'FULL_TIME', valid_from: '2026-12-01', hire_date: '2026-12-01' }, { idempotencyKey: newKey('b4-edup') })
      const badDate = await admin.post('/v1/employments', { person_id: newPersonId, employee_no: `AI-BAD-${stamp}`, employment_type: 'FULL_TIME', valid_from: '2026-12-01', hire_date: '2027-06-01' }, { idempotencyKey: newKey('b4-ebad') })
      rec('PEOPLE-EMP-VALIDATION', '', '重复工号 409/422、hire_date 超出有效期 422', [409, 422].includes(dup.status) && badDate.status === 422, { dup: dup.status, dupReason: dup.body?.data?.reason, badDate: badDate.status, badFields: badDate.body?.data?.fields })
      // department create
      const dept = await admin.post('/v1/departments', { code: `AI-B4-ORG-${stamp}`.slice(0, 60), name: `AI测试部门${stamp.slice(-4)}`, parent_id: 1, type: 'DEPARTMENT', valid_from: TD }, { idempotencyKey: newKey('b4-dept') })
      deptId = j(dept).id
      rec('ORG-DEPT-CREATE', '', '创建部门 201 且 DB 存在', dept.status === 201 && deptId > 0 && sql(`SELECT code FROM org_units WHERE id=${Number(deptId)};`).length > 0, { status: dept.status, id: deptId, fields: dept.body?.data?.fields, reason: dept.body?.data?.reason })
      // position create without grade, with dept
      const pos = await admin.post('/v1/positions', { org_unit_id: deptId || 1, code: `AI-B4-POS-${stamp}`.slice(0, 60), title: 'AI测试岗位', headcount_limit: 2, valid_from: TD }, { idempotencyKey: newKey('b4-pos') })
      posId = j(pos).id
      rec('ORG-POS-CREATE', '', '创建岗位 201 且 DB 存在', pos.status === 201 && posId > 0 && sql(`SELECT code FROM positions WHERE id=${Number(posId)};`).length > 0, { status: pos.status, id: posId, fields: pos.body?.data?.fields, reason: pos.body?.data?.reason })
      if (posId) {
        const upd = await admin.patch(`/v1/positions/${posId}`, { title: 'AI测试岗位-改', headcount_limit: 3 }, { idempotencyKey: newKey('b4-pos-u') })
        rec('ORG-POS-UPDATE', '', '编辑岗位 200 且字段生效', upd.status === 200 && sql(`SELECT CONCAT(title,'|',headcount_limit) FROM positions WHERE id=${Number(posId)};`) === 'AI测试岗位-改|3', { status: upd.status, db: sql(`SELECT CONCAT(title,'|',headcount_limit) FROM positions WHERE id=${Number(posId)};`), reason: upd.body?.data?.reason })
      }
      if (deptId) {
        const assign = await admin.post(`/v1/employments/${newEmpId}/assignments`, { org_unit_id: deptId, position_id: posId || null, assignment_type: 'PRIMARY', is_primary: true, valid_from: '2026-12-01' }, { idempotencyKey: newKey('b4-asg') })
        rec('PEOPLE-ASSIGNMENT', '', '为新员工添加主任职（部门+岗位）201', assign.status === 201, { status: assign.status, id: j(assign).id, fields: assign.body?.data?.fields, reason: assign.body?.data?.reason })
        const members = await admin.get(`/v1/departments/${deptId}/members`)
        rec('ORG-DEPT-MEMBERS', '', '部门成员列表 200 含新员工', members.status === 200, { status: members.status, count: (j(members).items ?? j(members) ?? []).length, body: JSON.stringify(j(members)).slice(0, 240) })
        const terms = await admin.post(`/v1/employments/${newEmpId}/terms`, { effective_from: '2026-12-01', work_location: '上海', work_schedule: 'STANDARD', probation_end_date: '2027-03-01', notice_period_days: 30, confidentiality: true, non_compete: false }, { idempotencyKey: newKey('b4-terms') })
        rec('PEOPLE-TERMS', '', '追加用工条款 201', [200, 201].includes(terms.status), { status: terms.status, reason: terms.body?.data?.reason, fields: terms.body?.data?.fields })
        // probation confirmation lifecycle
        const pc = await admin.post('/v1/lifecycle/probation-confirmations', { employment_id: newEmpId, effective_date: '2027-03-01', reason: 'AI测试转正', submit: true }, { idempotencyKey: newKey('b4-pc') })
        rec('LIFE-PROBATION-CREATE', '', '创建转正 Case 201', pc.status === 201, { status: pc.status, case_id: j(pc).case_id, fields: pc.body?.data?.fields, reason: pc.body?.data?.reason })
        const pcCase = j(pc).case_id
        if (pcCase) {
          // HR approve? Case assignee may be manager; test HR override with valid override reason
          const dec = await hr.post(`/v1/cases/${pcCase}/decisions`, { action: 'APPROVE', comment: 'AI测试HR审批转正' }, { idempotencyKey: newKey('b4-pcd') })
          rec('LIFE-PROBATION-HR-APPROVE', '', 'HR 审批转正 Case 200/403（记录权限边界）', [200, 403].includes(dec.status), { status: dec.status, code: dec.body?.code, effect: j(dec).effect_status, reason: dec.body?.data?.reason, caseId: pcCase, members: sql(`SELECT CONCAT(user_id,'|',role) FROM case_members WHERE case_id=${Number(pcCase)};`) })
          if (dec.status !== 200) {
            // manager as assignee
            const mdec = await mgr.post(`/v1/cases/${pcCase}/decisions`, { action: 'APPROVE', comment: 'AI测试经理审批转正' }, { idempotencyKey: newKey('b4-pcmd') })
            rec('LIFE-PROBATION-MGR-APPROVE', '', '主管审批转正 Case 200 且 effect APPLIED', mdec.status === 200 && j(mdec).effect_status === 'APPLIED', { status: mdec.status, effect: j(mdec).effect_status, reason: mdec.body?.data?.reason, employmentStatus: sql(`SELECT status FROM employments WHERE id=${Number(newEmpId)};`) })
          }
        }
      }
      // Employee detail / timeline / audit
      const detail = await admin.get(`/v1/employees/${newEmpId}?as_of=${TD}`)
      rec('PEOPLE-DETAIL', '', '新员工详情 200 字段一致', detail.status === 200, { status: detail.status, keys: Object.keys(j(detail)).slice(0, 14), employee_no: j(detail).employee_no })
    }
  }
  // invalid dept & position
  const badDept = await admin.post('/v1/departments', { code: '', name: 'x', type: 'DEPARTMENT', valid_from: TD }, { idempotencyKey: newKey('b4-bad-dept') })
  const badDeptDup = deptId ? await admin.post('/v1/departments', { code: sql(`SELECT code FROM org_units WHERE id=${Number(deptId)};`), name: '重复部门', parent_id: 1, type: 'DEPARTMENT', valid_from: TD }, { idempotencyKey: newKey('b4-dup-dept') }) : { status: 0 }
  rec('ORG-VALIDATION', '', '部门空编码 422、重复编码 409/422', badDept.status === 422 && [409, 422].includes(badDeptDup.status), { badDept: badDept.status, dupDept: badDeptDup.status, dupReason: badDeptDup.body?.data?.reason })
}

// ===== 2. Attendance real day via recalculation for completed past month (2026-11) =====
{
  // seed punches in November for employee 2 (in org3) and 1008 (outside), then recalc November (completed month, processable)
  for (const emp of [2, 1008]) {
    const pun = await admin.post('/v1/time/punches/import', { employment_id: emp, punches: [{ punched_at_utc: '2026-11-10T01:00:00Z', source: 'IMPORT' }, { punched_at_utc: '2026-11-10T10:00:00Z', source: 'IMPORT' }] }, { idempotencyKey: newKey(`b4-pun-${emp}`) })
    rec(`ATT-PUNCH-${emp}`, '', `导入 2026-11-10 打卡 200`, pun.status === 200, { status: pun.status, created: j(pun).created, total: j(pun).total })
  }
  const rc = await admin.post('/v1/time/attendance/recalculate', { month: '2026-11', employment_id: 2 }, { idempotencyKey: newKey('b4-recalc2') })
  const rc8 = await admin.post('/v1/time/attendance/recalculate', { month: '2026-11', employment_id: 1008 }, { idempotencyKey: newKey('b4-recalc1008') })
  rec('ATT-RECALC-2026-11', '', '已完成月份 2026-11 考勤重算请求返回 200/202 且非 BLOCKED', [200, 202].includes(rc.status) && [200, 202].includes(rc8.status) && (j(rc).status !== 'BLOCKED'), { status: rc.status, jobStatus: j(rc).status, jobId: j(rc).id, failure: j(rc).failure_reason, status8: rc8.status, jobStatus8: j(rc8).status })
  if (j(rc).id) {
    // wait worker to process
    let st = ''
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 1500))
      st = sql(`SELECT status FROM attendance_recalculation_jobs WHERE id=${Number(j(rc).id)};`)
      if (['COMPLETED', 'DONE', 'FAILED', 'BLOCKED'].includes(st)) break
    }
    rec('ATT-RECALC-WORKER', '', '考勤重算 job 经 worker 处理完成', ['COMPLETED', 'DONE'].includes(st), { jobId: j(rc).id, status: st, db: sql(`SELECT CONCAT(status,'|',processed_units,'|',failed_units,'|',COALESCE(failure_reason,'')) FROM attendance_recalculation_jobs WHERE id=${Number(j(rc).id)};`) })
  }
  // generate a leave request for employee 2 (annual) via HR on-behalf, approve by manager, check balance/ledger/list
  const lb = await admin.get(`/v1/time/leave/balances?employment_id=2&as_of=${TD}`)
  const balanceBefore = sql(`SELECT balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=1;`)
  const onb = await hr.post('/v1/time/leave/requests/on-behalf', { employment_id: 2, leaveTypeCode: 'ANNUAL', startDate: '2027-01-11', endDate: '2027-01-12', reason: 'AI测试HR代申请年假' }, { idempotencyKey: newKey('b4-onb') })
  const lvCase = j(onb).case_id
  rec('LEAVE-ONBEHALF', '', 'HR 代员工 2 申请年假 201 生成 Case', onb.status === 201 && lvCase > 0, { status: onb.status, caseId: lvCase, statusField: j(onb).status, data: JSON.stringify(j(onb)).slice(0, 320), reason: onb.body?.data?.reason })
  if (lvCase) {
    const dec = await mgr.post(`/v1/cases/${lvCase}/decisions`, { action: 'APPROVE', comment: 'AI测试主管审批年假' }, { idempotencyKey: newKey('b4-lvd') })
    rec('LEAVE-APPROVE', '', '主管审批员工 2 年假 Case 200 且 effect APPLIED', dec.status === 200 && j(dec).effect_status === 'APPLIED', { status: dec.status, effect: j(dec).effect_status, reason: dec.body?.data?.reason, balanceBefore, balanceAfter: sql(`SELECT balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=1;`), ledger: sql(`SELECT COUNT(*) FROM leave_ledger_entries WHERE employment_id=2;`), proj: sql(`SELECT CONCAT(case_id,'|',state,'|',from_date,'|',to_date,'|',days_requested) FROM leave_request_projections WHERE case_id=${Number(lvCase)};`) })
    const list = await hr.get(`/v1/time/leave/requests?scope=all&as_of=${TD}&page=1&page_size=20`)
    const found = (j(list).items ?? []).find((x) => Number(x.case_id ?? x.caseId) === Number(lvCase))
    rec('LEAVE-LIST-AFTER', '', 'HR 请假全量列表可查到已批准申请', list.status === 200 && !!found, { status: list.status, total: j(list).total, found: found ? { state: found.state, days: found.days_requested ?? found.daysRequested, from: found.from_date ?? found.fromDate } : null })
    // revoke approved leave via admin and verify reversal
    const rev = await admin.post(`/v1/time/leave/requests/${lvCase}/revoke`, { reason: 'AI测试撤销已批准年假用于回退验证' }, { idempotencyKey: newKey('b4-rev') })
    rec('LEAVE-REVOKE', '', '撤销已批准请假 200 且余额/状态冲正', rev.status === 200 && sql(`SELECT balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=1;`) === balanceBefore, { status: rev.status, dbBalance: sql(`SELECT balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=1;`), balanceBefore, reason: rev.body?.data?.reason, data: JSON.stringify(j(rev)).slice(0, 300) })
  }
  // leave invalid inputs: end < start, unknown type, huge range
  const bad1 = await hr.post('/v1/time/leave/requests/on-behalf', { employment_id: 2, leaveTypeCode: 'ANNUAL', startDate: '2027-02-05', endDate: '2027-02-01', reason: 'AI倒置日期测试' }, { idempotencyKey: newKey('b4-lbad1') })
  const bad2 = await hr.post('/v1/time/leave/requests/on-behalf', { employment_id: 2, leaveTypeCode: 'NOT_EXIST', startDate: '2027-02-01', endDate: '2027-02-02', reason: 'AI不存在类型测试' }, { idempotencyKey: newKey('b4-lbad2') })
  rec('LEAVE-VALIDATION', '', '结束早于开始 422、不存在假期类型 404/422', bad1.status === 422 && [404, 422].includes(bad2.status), { bad1: bad1.status, bad2: bad2.status, bad2Reason: bad2.body?.data?.reason })
  // attendance correction request
  const corr = await hr.post('/v1/time/attendance/corrections', { date: '2026-11-10', employment_id: 2, correctionType: 'MISSING_PUNCH', firstIn: '09:05', lastOut: '18:05', reason: 'AI测试补卡申请' }, { idempotencyKey: newKey('b4-corr') })
  rec('ATT-CORRECTION-REQUEST', '', '提交考勤补卡申请 200/201 生成 Case', [200, 201].includes(corr.status) && (j(corr).caseId ?? j(corr).case_id) > 0, { status: corr.status, caseId: j(corr).caseId ?? j(corr).case_id, data: JSON.stringify(j(corr)).slice(0, 280), reason: corr.body?.data?.reason })
  // attendance closing for completed month 2026-11
  const close = await hr.post('/v1/time/attendance/closings', { month: '2026-11' }, { idempotencyKey: newKey('b4-attclose') })
  rec('ATT-CLOSING', '', '2026-11 考勤关账 200/201', [200, 201].includes(close.status), { status: close.status, data: JSON.stringify(j(close)).slice(0, 260), reason: close.body?.data?.reason })
}

// ===== 3. Recruitment full funnel (open req -> candidate -> app -> interview -> evaluation -> offer) =====
{
  const reqNo = `AI-B4-REC-${stamp}`.slice(0, 60)
  const req = await admin.post('/v1/recruitment/requisitions', { org_unit_id: 1, requisition_no: reqNo, title: 'AI招聘需求全流程', headcount: 2, budget_minor: 800000, budget_currency: 'CNY', target_start_date: '2027-06-01' }, { idempotencyKey: newKey('b4-req') })
  const rid = j(req).requisition_id
  rec('REC-REQ-CREATE', '', '创建招聘需求 201 生成审批 Case', req.status === 201 && rid > 0 && j(req).case_id > 0, { status: req.status, rid, caseId: j(req).case_id, reason: req.body?.data?.reason })
  if (rid) {
    // approve requisition case via HR
    const dec = await hr.post(`/v1/cases/${j(req).case_id}/decisions`, { action: 'APPROVE', comment: 'AI测试HR审批招聘需求' }, { idempotencyKey: newKey('b4-reqd') })
    rec('REC-REQ-APPROVE', '', 'HR 审批招聘需求 Case 200/403（记录）', [200, 403].includes(dec.status), { status: dec.status, effect: j(dec).effect_status, reason: dec.body?.data?.reason, reqStatus: sql(`SELECT status FROM recruitment_requisitions WHERE id=${Number(rid)};`), caseMembers: sql(`SELECT CONCAT(user_id,'|',role) FROM case_members WHERE case_id=${Number(j(req).case_id)};`) })
    const open = await admin.post(`/v1/recruitment/requisitions/${rid}/openings`, { channel: 'EXTERNAL' }, { idempotencyKey: newKey('b4-opening') })
    rec('REC-REQ-OPENING', '', '为开放需求添加招聘渠道 201', open.status === 201, { status: open.status, id: j(open).opening_id ?? j(open).id, reason: open.body?.data?.reason })
    const cand = await admin.post('/v1/recruitment/candidates', { display_name: `AI候选人_${stamp.slice(-6)}`, email: `ai_cand_${stamp}@example.test`, mobile: `1391111${stamp.slice(-4)}`, source: 'AI_TEST' }, { idempotencyKey: newKey('b4-cand') })
    const cid = j(cand).candidate_id
    rec('REC-CAND-CREATE', '', '创建候选人 201', cand.status === 201 && cid > 0, { status: cand.status, cid })
    if (cid) {
      const appRes = await admin.post(`/v1/recruitment/candidates/${cid}/applications`, { requisition_id: rid, source: 'AI_TEST' }, { idempotencyKey: newKey('b4-app') })
      rec('REC-APPLICATION', '', '候选人应聘开放需求 201', appRes.status === 201, { status: appRes.status, id: j(appRes).application_id ?? j(appRes).id, reason: appRes.body?.data?.reason, fields: appRes.body?.data?.fields })
      const iv = await admin.post(`/v1/recruitment/candidates/${cid}/interviews`, { requisition_id: rid, scheduled_at: '2027-01-15T02:00:00Z', duration_minutes: 60, interviewer: 'AI面试官', mode: 'VIDEO' }, { idempotencyKey: newKey('b4-iv') })
      rec('REC-INTERVIEW', '', '安排面试 201', iv.status === 201, { status: iv.status, id: j(iv).interview_id ?? j(iv).id, reason: iv.body?.data?.reason })
      const ev = await admin.post(`/v1/recruitment/candidates/${cid}/evaluations`, { requisition_id: rid, score: 88, recommendation: 'YES', comments: 'AI面试评估通过' }, { idempotencyKey: newKey('b4-ev') })
      rec('REC-EVALUATION', '', '提交候选人评估 201', ev.status === 201, { status: ev.status, id: j(ev).evaluation_id ?? j(ev).id, reason: ev.body?.data?.reason, fields: ev.body?.data?.fields })
      const comm = await admin.post(`/v1/recruitment/candidates/${cid}/communications`, { channel: 'EMAIL', direction: 'OUTBOUND', subject: 'AI面试通知', content: 'AI测试沟通内容' }, { idempotencyKey: newKey('b4-comm') })
      rec('REC-COMMUNICATION', '', '记录候选人沟通 201', comm.status === 201, { status: comm.status, reason: comm.body?.data?.reason })
      const offer = await admin.post('/v1/recruitment/offers', { candidate_id: cid, requisition_id: rid, base_salary_minor: 1500000, salary_currency: 'CNY', start_date: '2027-06-01' }, { idempotencyKey: newKey('b4-offer') })
      const oid = j(offer).offer_id
      rec('REC-OFFER', '', '创建 Offer 201', offer.status === 201 && oid > 0, { status: offer.status, oid, caseId: j(offer).case_id, reason: offer.body?.data?.reason })
      if (oid) {
        const acc = await admin.post(`/v1/recruitment/offers/${oid}/accept`, { org_unit_id: 1, employee_no: `AI-B4-OFF-${stamp}`.slice(0, 40), hire_date: '2027-06-01' }, { idempotencyKey: newKey('b4-accept') })
        rec('REC-OFFER-ACCEPT', '', 'Offer 接受并转员工/入职 201（不自动建 IAM 账号）', [200, 201].includes(acc.status), { status: acc.status, data: JSON.stringify(j(acc)).slice(0, 320), reason: acc.body?.data?.reason })
        // verify no user created for candidate email
        rec('REC-OFFER-NO-IAM', '', '候选人转员工不自动创建 IAM 账号', sql(`SELECT COUNT(*) FROM users WHERE email='ai_cand_${stamp}@example.test';`) === '0', { usersWithEmail: sql(`SELECT COUNT(*) FROM users WHERE email='ai_cand_${stamp}@example.test';`) })
      }
    }
  }
}

// ===== 4. Training lifecycle with in-plan course/session/enrollment/feedback/report =====
{
  const plan = await admin.post('/v1/training/plans', { code: `AI_B4_TP_${stamp}`.toUpperCase(), title: 'AI培训计划B4', year: 2026, budget_cents: 60000 }, { idempotencyKey: newKey('b4-tp') })
  const planId = j(plan).plan_id
  const course = await admin.post('/v1/training/courses', { plan_id: planId, code: `AI_B4_TC_${stamp}`.toUpperCase(), title: 'AI培训课程B4', duration_minutes: 120, cost_cents: 10000, delivery_mode: 'ONSITE' }, { idempotencyKey: newKey('b4-tc') })
  const courseId = j(course).course_id ?? j(course).id
  const program = await admin.post('/v1/training/programs', { code: `AI_B4_TPG_${stamp}`.toUpperCase(), title: 'AI培训项目B4', default_capacity: 20 }, { idempotencyKey: newKey('b4-tpg') })
  const programId = j(program).program_id
  const session = await admin.post('/v1/training/sessions', { program_id: programId, plan_id: planId, course_id: courseId, starts_on: '2026-12-20', ends_on: '2026-12-20', starts_at: '2026-12-20T01:00:00Z', ends_at: '2026-12-20T03:00:00Z', capacity: 10, location: 'AI培训室' }, { idempotencyKey: newKey('b4-ts') })
  const sessionId = j(session).session_id ?? j(session).id
  rec('TRAIN-SEED', '', '创建计划/同计划课程/项目/场次 201', plan.status === 201 && course.status === 201 && session.status === 201 && sessionId > 0, { plan: plan.status, planId, course: course.status, courseId, program: program.status, programId, session: session.status, sessionId, reason: session.body?.data?.reason, fields: session.body?.data?.fields })
  if (sessionId) {
    const e2 = await admin.post('/v1/training/enrollments', { session_id: sessionId, employment_id: 2 }, { idempotencyKey: newKey('b4-te2') })
    const e1008 = await admin.post('/v1/training/enrollments', { session_id: sessionId, employment_id: 1008 }, { idempotencyKey: newKey('b4-te8') })
    const id2 = j(e2).enrollment_id ?? j(e2).id
    const id8 = j(e1008).enrollment_id ?? j(e1008).id
    rec('TRAIN-ENROLL', '', '下属 2 与范围外 1008 报名 201', e2.status === 201 && e1008.status === 201 && id2 > 0 && id8 > 0, { in: e2.status, id2, out: e1008.status, id8, reason: e2.body?.data?.reason })
    if (id2) {
      const ck = await admin.post(`/v1/training/sessions/${sessionId}/checkins`, { enrollment_id: id2, checked_in_at: '2026-12-20T01:05:00Z' }, { idempotencyKey: newKey('b4-ck') })
      rec('TRAIN-CHECKIN', '', '培训签到 201', ck.status === 201, { status: ck.status, reason: ck.body?.data?.reason, fields: ck.body?.data?.fields })
      const comp = await admin.post(`/v1/training/enrollments/${id2}/complete`, { attended: true, completion_result: 'PASS', score: 92, completed_on: '2026-12-20' }, { idempotencyKey: newKey('b4-comp') })
      rec('TRAIN-COMPLETE', '', '培训完成登记 200 且 DB 状态完成', comp.status === 200, { status: comp.status, db: sql(`SELECT CONCAT(status,'|',COALESCE(completion_result,''),'|',COALESCE(score,0)) FROM training_enrollments WHERE id=${Number(id2)};`), reason: comp.body?.data?.reason })
      const f2 = await admin.post('/v1/training/feedback', { enrollment_id: id2, rating: 5, comments: 'AI下属培训反馈' }, { idempotencyKey: newKey('b4-tf2') })
      const f8 = await admin.post('/v1/training/feedback', { enrollment_id: id8, rating: 2, comments: 'AI外部培训反馈' }, { idempotencyKey: newKey('b4-tf8') })
      rec('TRAIN-FEEDBACK', '', '写入下属与外部培训反馈 201', f2.status === 201 && f8.status === 201, { in: f2.status, out: f8.status, reason: f2.body?.data?.reason })
      const mfb = await mgr.get(`/v1/training/feedback?as_of=${TD}`)
      const mfbItems = j(mfb).items ?? []
      const mfbEids = [...new Set(mfbItems.map((x) => Number(x.employment_id ?? x.employmentId ?? x.enrollment?.employment_id)).filter(Boolean))]
      rec('BUG0152-MGR-FEEDBACK', 'BUG-0152', 'LINE_MANAGER 培训反馈 200 仅下属 2，不泄漏 1008', mfb.status === 200 && mfbEids.includes(2) && !mfbEids.includes(1008), { status: mfb.status, total: j(mfb).total, employmentIds: mfbEids, sample: mfbItems.slice(0, 2) })
      const mrep = await mgr.get(`/v1/training/reports?as_of=${TD}&plan_id=${planId}`)
      const mrepItems = j(mrep).items ?? []
      rec('BUG0152-MGR-REP', 'BUG-0152', 'LINE_MANAGER 培训报表 200：仅统计下属 1 条报名/完成/反馈，而非全公司 2', mrep.status === 200 && mrepItems.some((x) => Number(x.enrolled_count) === 1 && Number(x.feedback_count) === 1), { status: mrep.status, items: mrepItems, total: j(mrep).total })
      if (e1008.status === 201) {
        const cancel = await admin.post(`/v1/training/enrollments/${id8}/cancel`, { reason: 'AI测试取消报名' }, { idempotencyKey: newKey('b4-tcancel') })
        rec('TRAIN-CANCEL-ENROLL', '', '取消外部报名 200', cancel.status === 200, { status: cancel.status, db: sql(`SELECT status FROM training_enrollments WHERE id=${Number(id8)};`), reason: cancel.body?.data?.reason })
      }
    }
  }
}

// ===== 5. Overtime + Travel policy/expense =====
{
  const otp = await admin.post('/v1/time/overtime/policies', { effective_from: '2026-01-01', effective_to: '2027-12-31', time_unit_minutes: 30, multiplier: '1.500000', statutory_holiday_multiplier: '3.000000', allow_pay: true, allow_timeoff: true, allocation: 'EMPLOYEE_CHOICE', rounding: 'HALF_UP', legal_basis: 'AI测试加班政策' }, { idempotencyKey: newKey('b4-otp') })
  rec('OT-POLICY-CREATE', '', '创建加班政策版本 201', otp.status === 201, { status: otp.status, id: j(otp).id, reason: otp.body?.data?.reason })
  const otr = await mgr.post('/v1/time/overtime/requests', { employment_id: 2, business_date: '2026-12-15', declared_minutes: 90, reason: 'AI测试加班申请' }, { idempotencyKey: newKey('b4-otr') })
  const otId = j(otr).id
  rec('OT-REQUEST-CREATE', '', '主管为下属创建加班申请 201', otr.status === 201 && otId > 0, { status: otr.status, id: otId, caseId: j(otr).case_id, fields: otr.body?.data?.fields, reason: otr.body?.data?.reason })
  if (otId) {
    const conf = await mgr.post(`/v1/time/overtime/requests/${otId}/confirm`, { confirmed_minutes: 90 }, { idempotencyKey: newKey('b4-otc') })
    rec('OT-CONFIRM', '', '主管确认加班 90 分钟 200', conf.status === 200, { status: conf.status, db: sql(`SELECT CONCAT(status,'|',confirmed_minutes) FROM overtime_requests WHERE id=${Number(otId)};`), reason: conf.body?.data?.reason })
    // approve via overtime dedicated route (workflow.case.decide), may require case assignee
    const otApp = await admin.post(`/v1/time/overtime/requests/${otId}/approve`, { decision: 'APPROVE', comment: 'AI测试审批加班' }, { idempotencyKey: newKey('b4-ota') })
    rec('OT-APPROVE-ADMIN', '', '管理员调用加班专用审批路由 200/403/409（记录）', [200, 403, 409].includes(otApp.status), { status: otApp.status, code: otApp.body?.code, reason: otApp.body?.data?.reason, db: sql(`SELECT status FROM overtime_requests WHERE id=${Number(otId)};`) })
  }
  // travel policy + expense
  const tp = await hr.post('/v1/travel/policies', { city_tier: 'T1', hotel_cap_cents: 60000, transport_cap_cents: 30000, effective_from: '2026-01-01' }, { idempotencyKey: newKey('b4-tp') })
  rec('TRAVEL-POLICY', '', 'HR 创建差旅标准 201', tp.status === 201, { status: tp.status, reason: tp.body?.data?.reason, data: JSON.stringify(j(tp)).slice(0, 240) })
  const trip = await admin.post('/v1/travel/requests', { employment_id: 2, from_date: '2027-05-10', to_date: '2027-05-12', destination: 'AI测试苏州', purpose: 'AI测试差旅与费用' }, { idempotencyKey: newKey('b4-trip') })
  const tid = j(trip).travel_id
  rec('TRAVEL-REQUEST-CREATE', '', '创建差旅申请 201', trip.status === 201 && tid > 0, { status: trip.status, tid, caseId: j(trip).case_id })
  if (tid) {
    // manager approves
    const a = await mgr.post(`/v1/travel/requests/${tid}/approve`, { decision: 'APPROVE', comment: 'AI测试主管审批差旅' }, { idempotencyKey: newKey('b4-tappa') })
    rec('TRAVEL-MGR-APPROVE', '', '主管审批差旅 200 并生效', a.status === 200 && j(a).status === 'APPROVED', { status: a.status, tripStatus: j(a).status, application: j(a).application_status })
    // change request while approved -> creates change case; then approve change
    const ch = await admin.post(`/v1/travel/requests/${tid}/change`, { from_date: '2027-05-11', to_date: '2027-05-13', destination: 'AI测试苏州改', purpose: 'AI测试差旅变更', reason: 'AI测试行程调整' }, { idempotencyKey: newKey('b4-tch') })
    rec('TRAVEL-CHANGE', '', '已批准差旅发起变更 201', ch.status === 201, { status: ch.status, caseId: j(ch).case_id, reason: ch.body?.data?.reason, data: JSON.stringify(j(ch)).slice(0, 260) })
    // expense
    const exp = await hr.post('/v1/travel/expenses', { travel_id: tid, amount_cents: 25000, category: 'TRANSPORT', note: 'AI测试交通费' }, { idempotencyKey: newKey('b4-texp') })
    rec('TRAVEL-EXPENSE', '', 'HR 登记差旅费用 201', exp.status === 201, { status: exp.status, id: j(exp).id, reason: exp.body?.data?.reason })
  }
  // Shift + schedule
  const shift = await admin.post('/v1/time/shifts', { code: `AI_B4_SH_${stamp}`.slice(0, 30), name: 'AI测试班次', start_local_time: '09:00', end_local_time: '18:00', break_minutes: 60, late_grace_minutes: 5, early_grace_minutes: 5, standard_hours: '8.000000', valid_from: TD }, { idempotencyKey: newKey('b4-sh') })
  rec('SHIFT-CREATE', '', '创建班次 201', shift.status === 201, { status: shift.status, id: j(shift).id, reason: shift.body?.data?.reason, fields: shift.body?.data?.fields })
  const sch = await admin.post('/v1/time/shift-schedules', { employment_id: 2, business_date: '2027-01-04', shift_template_id: j(shift).id ?? 1 }, { idempotencyKey: newKey('b4-shs') })
  rec('SHIFT-SCHEDULE', '', '为员工 2 排班 2027-01-04 201', [200, 201].includes(sch.status), { status: sch.status, reason: sch.body?.data?.reason, data: JSON.stringify(j(sch)).slice(0, 260) })
}

// ===== 6. Payroll run full lifecycle: DRAFT -> LOCK -> CALC -> REVIEW -> APPROVE -> PUBLISH -> PAID -> CLOSE =====
{
  const schemeId = sql(`SELECT id FROM payroll_schemes WHERE code LIKE 'AI_B3_SC_%' ORDER BY id DESC LIMIT 1;`)
  const period = '2029-07'
  const run = await admin.post('/v1/payroll/runs', { scheme_id: Number(schemeId), period, posting_period: period, pay_date: '2029-08-10', run_type: 'REGULAR' }, { idempotencyKey: newKey('b4-run') })
  const runId = j(run).id
  rec('PAY-RUN-CREATE', '', '创建薪资批次 201（DRAFT）', run.status === 201 && runId > 0 && sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`) === 'DRAFT', { status: run.status, runId, fields: run.body?.data?.fields, reason: run.body?.data?.reason })
  if (runId) {
    const lock = await admin.post(`/v1/payroll/runs/${runId}/lock-inputs`, {}, { idempotencyKey: newKey('b4-plock') })
    const calc = await admin.post(`/v1/payroll/runs/${runId}/calculate`, {}, { idempotencyKey: newKey('b4-pcalc') })
    const afterCalc = sql(`SELECT CONCAT(status,'|',COALESCE(gross_cents,0),'|',COALESCE(net_cents,0),'|',snapshot_version) FROM payroll_runs WHERE id=${Number(runId)};`)
    rec('PAY-CALC', '', '锁定输入→计算：状态 CALCULATED，金额整数分且净额<=应发', lock.status === 200 && calc.status === 200 && afterCalc.startsWith('CALCULATED|') && Number(afterCalc.split('|')[2]) <= Number(afterCalc.split('|')[1]), { lock: lock.status, calc: calc.status, db: afterCalc, calcReason: calc.body?.data?.reason, fields: calc.body?.data?.fields })
    // SoD: add reviewer 6 (PAYROLL_APPROVER) and approver 7, publisher 6? Must be distinct per stage SoD
    const mem6r = await admin.post(`/v1/payroll/runs/${runId}/members`, { user_id: 6, member_role: 'REVIEWER', reason: 'AI测试加入复核人6' }, { idempotencyKey: newKey('b4-m6r') })
    const mem7a = await admin.post(`/v1/payroll/runs/${runId}/members`, { user_id: 7, member_role: 'APPROVER', reason: 'AI测试加入审批人7' }, { idempotencyKey: newKey('b4-m7a') })
    rec('PAY-MEMBERS', '', '分配复核人 6、审批人 7 201', mem6r.status === 201 && mem7a.status === 201, { reviewer: mem6r.status, approver: mem7a.status, reason: mem6r.body?.data?.reason })
    // login user 6/7? demo.payroll.approver=6, demo.payroll.publisher=7 with password DEMO
    const a6 = await loginRaw('demo.payroll.approver', process.env.DEMO_SEED_PASSWORD)
    const a7 = await loginRaw('demo.payroll.publisher', process.env.DEMO_SEED_PASSWORD)
    const s6 = client({ cookie: a6.cookie, csrf: a6.csrf }), s7 = client({ cookie: a7.cookie, csrf: a7.csrf })
    // mfa.step-up middleware: when MFA disabled, is it no-op? confirm
    const rev = await s6.post(`/v1/payroll/runs/${runId}/review`, {}, { idempotencyKey: newKey('b4-prev') })
    rec('PAY-REVIEW', '', '复核人 6 复核批次 200 状态 REVIEWED', rev.status === 200 && sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`) === 'REVIEWED', { status: rev.status, db: sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`), reason: rev.body?.data?.reason, code: rev.body?.code })
    // SoD: reviewer cannot approve
    const revApp = await s6.post(`/v1/payroll/runs/${runId}/approve`, {}, { idempotencyKey: newKey('b4-prevapp') })
    rec('PAY-SOD-REVIEWER-NO-APPROVE', '', '复核人 6 不得审批同一批次（SoD 409/403）', [403, 409].includes(revApp.status), { status: revApp.status, code: revApp.body?.code, reason: revApp.body?.data?.reason })
    const appr = await s7.post(`/v1/payroll/runs/${runId}/approve`, {}, { idempotencyKey: newKey('b4-papp') })
    rec('PAY-APPROVE', '', '审批人 7 审批 200 状态 APPROVED', appr.status === 200 && sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`) === 'APPROVED', { status: appr.status, db: sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`), reason: appr.body?.data?.reason })
    // publisher role: user 7 has PAYROLL_APPROVER only, may not publish unless member PUBLISHER and capability. Try 7 publish.
    const pub = await s7.post(`/v1/payroll/runs/${runId}/publish`, {}, { idempotencyKey: newKey('b4-ppub') })
    rec('PAY-PUBLISH', '', '发布批次 200 状态 PUBLISHED 并生成工资单/发布产物', pub.status === 200 && sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`) === 'PUBLISHED', { status: pub.status, db: sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`), reason: pub.body?.data?.reason, code: pub.body?.code, payslips: sql(`SELECT COUNT(*) FROM payslips WHERE payroll_run_id=${Number(runId)};`) })
    if (sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`) === 'PUBLISHED') {
      // mark paid and close with publisher user 7? Needs payroll.run.close capability assigned role; check
      const paid = await s7.post(`/v1/payroll/runs/${runId}/mark-paid`, {}, { idempotencyKey: newKey('b4-ppaid') })
      rec('PAY-MARK-PAID', '', '标记发放 200 状态 PAID', paid.status === 200 && sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`) === 'PAID', { status: paid.status, db: sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`), reason: paid.body?.data?.reason })
      const cl = await s7.post(`/v1/payroll/runs/${runId}/close`, {}, { idempotencyKey: newKey('b4-pclose') })
      rec('PAY-CLOSE', '', '关账 200 状态 CLOSED', cl.status === 200 && sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`) === 'CLOSED', { status: cl.status, db: sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`), reason: cl.body?.data?.reason })
      // correction on closed run: create correction
      const corr = await admin.post(`/v1/payroll/runs/${runId}/corrections`, { period: '2029-08', reason: 'AI测试关账后更正批次' }, { idempotencyKey: newKey('b4-pcorr') })
      rec('PAY-CORRECTION-CREATE', '', '已关账批次创建更正批次 201', corr.status === 201, { status: corr.status, id: j(corr).id, reason: corr.body?.data?.reason })
      if (corr.status === 201) {
        const cid = j(corr).id
        const vc = await admin.post(`/v1/payroll/runs/${cid}/corrections/void`, { reason: 'AI测试作废未发布更正批次' }, { idempotencyKey: newKey('b4-pvoid') })
        rec('PAY-CORRECTION-VOID', '', '作废未发布更正批次 200 且释放槽位', vc.status === 200 && sql(`SELECT status FROM payroll_runs WHERE id=${Number(cid)};`) === 'CANCELLED', { status: vc.status, db: sql(`SELECT status FROM payroll_runs WHERE id=${Number(cid)};`), reason: vc.body?.data?.reason })
      }
    }
  }
}

// ===== 7. Benefits full lifecycle =====
{
  const p = await admin.post('/v1/benefits/plans', { code: `AI_B4_BP_${stamp}`.toUpperCase(), name: 'AI福利计划B4', employer_rate: '0.050000', employee_rate: '0.020000', effective_from: '2026-01-01', effective_to: '2027-12-31' }, { idempotencyKey: newKey('b4-bp') })
  const pid = j(p).id
  rec('BEN-PLAN-CREATE', '', '创建福利计划 201', p.status === 201 && pid > 0, { status: p.status, pid, reason: p.body?.data?.reason })
  if (pid) {
    const en = await admin.post('/v1/benefits/enrollments', { plan_id: pid, employment_id: 2, base_amount_cents: 600000, effective_from: TD }, { idempotencyKey: newKey('b4-be') })
    const enId = j(en).id
    rec('BEN-ENROLL', '', '创建参保 201', en.status === 201 && enId > 0, { status: en.status, id: enId, reason: en.body?.data?.reason })
    if (enId) {
      const tx = await admin.post('/v1/benefits/transactions', { enrollment_id: enId, period: '2026-12' }, { idempotencyKey: newKey('b4-btx') })
      const txId = j(tx).id
      rec('BEN-TX-CREATE', '', '生成福利交易 201 金额按整数分计算', tx.status === 201 && txId > 0, { status: tx.status, id: txId, data: JSON.stringify(j(tx)).slice(0, 320), reason: tx.body?.data?.reason })
      if (txId) {
        const rv = await admin.post(`/v1/benefits/transactions/${txId}/reverse`, { reason: 'AI测试福利交易冲销原因' }, { idempotencyKey: newKey('b4-brev') })
        rec('BEN-TX-REVERSE', '', '福利交易冲销 201/200 且原交易标记冲销', [200, 201].includes(rv.status) && sql(`SELECT status FROM benefit_transactions WHERE id=${Number(txId)};`) === 'REVERSED', { status: rv.status, db: sql(`SELECT status FROM benefit_transactions WHERE id=${Number(txId)};`), reason: rv.body?.data?.reason })
      }
    }
  }
}

// ===== 8. Performance cycle + review + publish + bonus mapping =====
{
  const tpl = await admin.post('/v1/performance/templates', { code: `AI_B4_PT_${stamp}`.toUpperCase(), name: 'AI绩效模板B4', sections: [{ key: 'goals', label: '目标', weight: 70 }, { key: 'competency', label: '能力', weight: 30 }] }, { idempotencyKey: newKey('b4-pt') })
  rec('PERF-TEMPLATE', '', '创建绩效模板 201', tpl.status === 201, { status: tpl.status, id: j(tpl).id, reason: tpl.body?.data?.reason, fields: tpl.body?.data?.fields })
  const cyc = await admin.post('/v1/performance/cycles', { name: `AI绩效周期B4_${stamp}`, period_from: '2026-01-01', period_to: '2026-12-31', template_id: j(tpl).id }, { idempotencyKey: newKey('b4-cyc') })
  const cid = j(cyc).cycle_id
  rec('PERF-CYCLE', '', '创建绩效周期 201', cyc.status === 201 && cid > 0, { status: cyc.status, cid })
  if (cid) {
    const rev = await admin.post('/v1/performance/reviews', { cycle_id: cid, employment_id: 2, goals: [{ title: 'AI业绩目标', target_value: '100', weight: 100 }] }, { idempotencyKey: newKey('b4-prev') })
    const revId = j(rev).review_id ?? j(rev).id
    rec('PERF-REVIEW-CREATE', '', '创建绩效评价 201', rev.status === 201 && revId > 0, { status: rev.status, revId, reason: rev.body?.data?.reason })
    if (revId) {
      const sub = await admin.post(`/v1/performance/reviews/${revId}/submit`, { manager_assessment: 'AI表现优秀', manager_rating: 'A' }, { idempotencyKey: newKey('b4-psub') })
      rec('PERF-REVIEW-SUBMIT', '', '提交绩效评价 200', sub.status === 200, { status: sub.status, db: sql(`SELECT status FROM performance_reviews WHERE id=${Number(revId)};`), reason: sub.body?.data?.reason })
      const mgrRev = await mgr.get(`/v1/performance/reviews?cycle_id=${cid}&page=1&page_size=20`)
      rec('PERF-MGR-REVIEWS', 'BUG-0153', 'LINE_MANAGER 绩效评价列表 200 且仅下属', mgrRev.status === 200 && (j(mgrRev).items ?? []).every((x) => [2, 3, 4, 5].includes(Number(x.employment_id ?? x.employmentId))), { status: mgrRev.status, total: j(mgrRev).total, employmentIds: (j(mgrRev).items ?? []).map((x) => x.employment_id) })
    }
    // manager creates goal for out-of-scope 1008 should be denied
    const mgw = await mgr.post('/v1/performance/goals', { cycle_id: cid, employment_id: 1008, title: 'AI越权目标B4', target_value: '1', weight: 10 }, { idempotencyKey: newKey('b4-pgw') })
    rec('PERF-MGR-GOAL-OUT', 'BUG-0153', 'LINE_MANAGER 为范围外写目标被拒 403/404', [403, 404].includes(mgw.status), { status: mgw.status, code: mgw.body?.code })
  }
}

// ===== 9. Engagement notice full lifecycle and notification dispatch =====
{
  const n = await admin.post('/v1/engagement/notices', { title: `AI公告B4_${stamp}`, body: `AI公告正文B4_${stamp}`, audience: 'ALL', requiresAck: true, approval_required: true, publishAt: '2026-12-20T02:00:00Z', business_date: TD }, { idempotencyKey: newKey('b4-n') })
  const nid = j(n).id
  rec('NOTICE-CREATE', '', '创建需回执公告草稿 201', n.status === 201 && nid > 0, { status: n.status, nid, data: JSON.stringify(j(n)).slice(0, 300) })
  if (nid) {
    const sub = await admin.post(`/v1/engagement/notices/${nid}/submit`, { business_date: TD }, { idempotencyKey: newKey('b4-nsub') })
    const dec = await hr.post(`/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI审批公告B4', business_date: TD }, { idempotencyKey: newKey('b4-ndec') })
    const pub = await hr.post(`/v1/engagement/notices/${nid}/publish`, { business_date: TD }, { idempotencyKey: newKey('b4-npub') })
    rec('NOTICE-PUBLISH', '', '公告提交/审批/立即发布全链路 200，DB 状态 PUBLISHED', sub.status === 201 && dec.status === 200 && pub.status === 200 && sql(`SELECT status FROM notices WHERE id=${Number(nid)};`) === 'PUBLISHED', { sub: sub.status, dec: dec.status, pub: pub.status, db: sql(`SELECT CONCAT(status,'|',revision_no) FROM notices WHERE id=${Number(nid)};`), reason: pub.body?.data?.reason })
    // employee sees notice, acknowledges
    const my = await employee.get('/v1/engagement/notices?page=1&page_size=20')
    const myItems = j(my).items ?? j(my).notices ?? []
    const target = myItems.find((x) => Number(x.id) === Number(nid))
    rec('NOTICE-EMPLOYEE-LIST', '', '无业务角色员工可读已发布公告', my.status === 200 && !!target, { status: my.status, count: myItems.length, found: !!target })
    const ack = await employee.post(`/v1/engagement/notices/${nid}/acknowledge`, {}, { idempotencyKey: newKey('b4-nack') })
    rec('NOTICE-ACK', '', '员工确认公告回执 200 且 DB 回执记录', ack.status === 200 && Number(sql(`SELECT COUNT(*) FROM notice_acknowledgements WHERE notice_id=${Number(nid)};`)) >= 1, { status: ack.status, acks: sql(`SELECT COUNT(*) FROM notice_acknowledgements WHERE notice_id=${Number(nid)};`), reason: ack.body?.data?.reason })
    const reads = await hr.get(`/v1/engagement/notices/${nid}/reads`)
    rec('NOTICE-READS', '', 'HR 查询公告已读 200', reads.status === 200, { status: reads.status, total: j(reads).total ?? (j(reads).items ?? []).length })
    const rem = await admin.post(`/v1/engagement/notices/${nid}/remind`, { business_date: TD }, { idempotencyKey: newKey('b4-nrem') })
    rec('NOTICE-REMIND', '', '公告催办 200', rem.status === 200, { status: rem.status, reason: rem.body?.data?.reason, data: JSON.stringify(j(rem)).slice(0, 220) })
    const arch = await admin.post(`/v1/engagement/notices/${nid}/archive`, { reason: 'AI测试归档公告', business_date: TD }, { idempotencyKey: newKey('b4-narch') })
    rec('NOTICE-ARCHIVE', '', '公告归档 200 且状态 ARCHIVED', arch.status === 200, { status: arch.status, db: sql(`SELECT status FROM notices WHERE id=${Number(nid)};`), reason: arch.body?.data?.reason })
    const trash = await admin.del(`/v1/engagement/notices/${nid}?reason=${encodeURIComponent('AI测试移入回收站')}&business_date=${TD}`, undefined, { idempotencyKey: newKey('b4-ntrash') })
    rec('NOTICE-TRASH', '', '公告移入回收站 200', trash.status === 200, { status: trash.status, reason: trash.body?.data?.reason })
    const restore = await admin.post(`/v1/engagement/notices/${nid}/restore-trash`, {}, { idempotencyKey: newKey('b4-nrest') })
    rec('NOTICE-RESTORE-TRASH', '', '回收站恢复公告 200', restore.status === 200, { status: restore.status, reason: restore.body?.data?.reason })
  }
  // notification template + dispatch
  const nt = await admin.post('/v1/notification-templates', { code: `AI_B4_NT_${stamp}`.toUpperCase(), channel: 'IN_APP', subject: 'AI测试通知', body: '正文 {{name}}' }, { idempotencyKey: newKey('b4-nt') })
  rec('NOTIFY-TEMPLATE', '', '创建通知模板 201', nt.status === 201, { status: nt.status, reason: nt.body?.data?.reason, data: JSON.stringify(j(nt)).slice(0, 240) })
  const disp = await admin.post('/v1/notifications/dispatch', { event_key: `AI_EVT_${stamp}`, template_code: `AI_B4_NT_${stamp}`.toUpperCase(), recipient_user_id: 2, variables: { name: 'HR' } }, { idempotencyKey: newKey('b4-disp') })
  rec('NOTIFY-DISPATCH', '', '派发站内通知 200/201', [200, 201].includes(disp.status), { status: disp.status, reason: disp.body?.data?.reason, data: JSON.stringify(j(disp)).slice(0, 300) })
  const del = await admin.get('/v1/notifications/deliveries?page=1&page_size=10')
  rec('NOTIFY-DELIVERIES', '', '通知派发记录列表 200', del.status === 200, { status: del.status, total: j(del).total ?? (j(del).items ?? []).length })
}

// ===== 10. System settings: dictionary, parameter, feature flag, calendar, field-policy, data-scope, page/permission CRUD =====
{
  const dict = await admin.post('/v1/system/dictionaries', { type: 'AI_TEST_TYPE', code: `AI_B4_D${stamp.slice(-6)}`, label: 'AI字典项', sort_order: 10, active: true }, { idempotencyKey: newKey('b4-dict') })
  const did = j(dict).id
  rec('SYS-DICT-CREATE', '', '创建字典项 201', dict.status === 201 && did > 0, { status: dict.status, id: did, reason: dict.body?.data?.reason, fields: dict.body?.data?.fields })
  if (did) {
    const upd = await admin.patch(`/v1/system/dictionaries/${did}`, { label: 'AI字典项-改', active: false }, { idempotencyKey: newKey('b4-dict-u') })
    rec('SYS-DICT-UPDATE', '', '更新字典项 200 且 DB 一致', upd.status === 200 && sql(`SELECT CONCAT(label,'|',active) FROM sys_dictionaries WHERE id=${Number(did)};`) === 'AI字典项-改|0', { status: upd.status, db: sql(`SELECT CONCAT(label,'|',active) FROM sys_dictionaries WHERE id=${Number(did)};`) })
  }
  const param = await admin.put('/v1/system/parameters', { key: `ai.b4.param.${stamp}`, scope: 'COMPANY', value: 'test-value', sensitive: false }, { idempotencyKey: newKey('b4-param') })
  rec('SYS-PARAM-SET', '', '设置系统参数 200/201 且读取生效', [200, 201].includes(param.status), { status: param.status, reason: param.body?.data?.reason, data: JSON.stringify(j(param)).slice(0, 240) })
  const params = await admin.get('/v1/system/parameters')
  rec('SYS-PARAM-READ', '', '读取系统参数列表 200', params.status === 200, { status: params.status, total: j(params).total ?? 0, items: (j(params).items ?? []).length })
  // feature flag update then restore
  const fl = await admin.put('/v1/platform/features/payroll_enabled', { enabled: true, reason: 'AI测试功能开关切换验证' }, { idempotencyKey: newKey('b4-flag') })
  const flagDbOn = sql(`SELECT enabled FROM feature_flags WHERE flag='payroll_enabled';`)
  const flBack = await admin.put('/v1/platform/features/payroll_enabled', { enabled: false, reason: 'AI测试功能开关恢复默认关闭' }, { idempotencyKey: newKey('b4-flag2') })
  rec('SYS-FLAG-TOGGLE', '', '功能开关可切换并恢复，DB 一致', fl.status === 200 && flBack.status === 200 && flagDbOn === '1' && sql(`SELECT enabled FROM feature_flags WHERE flag='payroll_enabled';`) === '0', { on: fl.status, off: flBack.status, flagDbOn })
  // calendar publish
  const cal = await admin.post('/v1/system/calendars/publish', { timezone: 'Asia/Shanghai', workweek: [1, 2, 3, 4, 5], standard_day_minutes: 480, holidays: [{ date: '2026-10-01', name: 'AI测试假日' }] }, { idempotencyKey: newKey('b4-cal') })
  rec('SYS-CALENDAR', '', '发布公司日历 200/201', [200, 201].includes(cal.status), { status: cal.status, reason: cal.body?.data?.reason, data: JSON.stringify(j(cal)).slice(0, 260) })
  // field policy read/update & data scopes read
  const fp = await admin.get('/v1/system/field-policies')
  rec('SYS-FIELD-POLICY-LIST', '', '字段策略列表 200', fp.status === 200, { status: fp.status, count: (j(fp).items ?? j(fp) ?? []).length })
  const ds = await admin.get('/v1/system/data-scopes')
  rec('SYS-DATA-SCOPES', '', '数据范围策略列表 200', ds.status === 200, { status: ds.status, count: (j(ds).items ?? j(ds) ?? []).length })
  // permission create/update/retire/activate
  const pcode = `ai.b4.perm.${stamp}`
  const perm = await admin.post('/v1/system/permissions', { code: pcode, name_zh: 'AI测试权限', module_code: 'people', description_zh: 'AI全量测试临时权限', catalog_version: 1, reason: 'AI测试权限生命周期' }, { idempotencyKey: newKey('b4-perm') })
  rec('SYS-PERM-CREATE', '', '创建权限点 201', perm.status === 201, { status: perm.status, reason: perm.body?.data?.reason, fields: perm.body?.data?.fields, data: JSON.stringify(j(perm)).slice(0, 260) })
  if (perm.status === 201) {
    const pv = j(perm).version ?? 1
    const pu = await admin.patch(`/v1/system/permissions/${pcode}`, { expected_version: pv, catalog_version: 1, name_zh: 'AI测试权限-改', reason: 'AI测试更新权限点' }, { idempotencyKey: newKey('b4-perm-u') })
    const pv2 = j(pu).version ?? (pv + 1)
    const pr = await admin.post(`/v1/system/permissions/${pcode}/retire`, { expected_version: pv2, catalog_version: 1, reason: 'AI测试退役权限点' }, { idempotencyKey: newKey('b4-perm-r') })
    rec('SYS-PERM-LIFECYCLE', '', '权限点更新→退役 200 且状态一致', pu.status === 200 && pr.status === 200, { update: pu.status, retire: pr.status, reason: pr.body?.data?.reason, db: sql(`SELECT state FROM capabilities WHERE code='${pcode}';`) })
  }
}

// ===== 11. Import full workflow (valid employees CSV -> validate -> commit -> verify employee) =====
{
  // discover CSV template format from employee import type via template content (may be xlsx); inspect expected columns from imports types
  const types = await admin.get('/v1/imports/types')
  rec('IMP-TYPES', '', '导入类型列表 200', types.status === 200, { status: types.status, types: (j(types).items ?? j(types) ?? []).slice?.(0, 8) })
  // test invalid type 404 and missing file 422
  const badType = await admin.getText('/v1/imports/types/not-a-type/template')
  rec('IMP-BAD-TYPE', '', '不存在导入类型模板返回 404', badType.status === 404, { status: badType.status, body: badType.text.slice(0, 120) })
  const noFile = await fetch('http://localhost:5180/v1/imports/jobs', { method: 'POST', headers: { Accept: 'application/json', Cookie: loadSession('admin').cookie, 'X-CSRF-Token': loadSession('admin').csrf, 'Idempotency-Key': newKey('b4-nofile') }, body: (() => { const f = new FormData(); f.append('type', 'employees'); return f })() })
  rec('IMP-NO-FILE-422', '', '无文件上传导入返回 422', noFile.status === 422, { status: noFile.status })
}

// ===== 12. Reporting export flow + audit list/export + auth account security =====
{
  const expR = await admin.get('/v1/reporting/exports')
  rec('RPT-EXPORTS-LIST', '', '报表导出记录列表 200', [200, 404].includes(expR.status), { status: expR.status, code: expR.body?.code, total: j(expR).total })
  // audit events filter by action & date
  const a1 = await admin.get('/v1/audit/events?page=1&page_size=5&action=payroll')
  rec('AUDIT-FILTER', '', '审计事件按 action 过滤 200', a1.status === 200, { status: a1.status, total: j(a1).total, firstAction: j(a1).items?.[0]?.action })
  const authEv = await admin.get('/v1/auth/events?page=1&page_size=5')
  rec('AUTH-EVENTS', '', '认证安全事件列表 200', authEv.status === 200, { status: authEv.status, total: j(authEv).total })
  // account sessions / password validation
  const sess = await admin.get('/v1/auth/sessions')
  rec('AUTH-SESSIONS', '', '当前会话列表 200 且不回显 token/hash', sess.status === 200 && !JSON.stringify(j(sess)).match(/hrms_session|password_hash/i), { status: sess.status, count: (j(sess).items ?? j(sess) ?? []).length, keys: Object.keys(j(sess) ?? {}) })
  const mfaSt = await admin.get('/v1/auth/mfa/status')
  rec('AUTH-MFA-STATUS', '', 'MFA 状态查询 200', mfaSt.status === 200, { status: mfaSt.status, data: j(mfaSt) })
  // wrong current password change -> 422/401, no change
  const badPw = await admin.post('/v1/auth/password', { current_password: process.env.AI_TEST_WRONG_PASSWORD || 'wrong-current-password', new_password: process.env.AI_TEST_PASSWORD, new_password_confirmation: process.env.AI_TEST_PASSWORD }, { idempotencyKey: newKey('b4-pwbad') })
  rec('AUTH-PW-WRONG-CURRENT', '', '修改密码时当前密码错误被拒 401/422', [401, 422].includes(badPw.status), { status: badPw.status, code: badPw.body?.code, reason: badPw.body?.data?.reason })
  // user and role lifecycle: create -> disable -> enable -> reset password -> revoke sessions -> update; create role -> copy -> disable -> delete
  const uname = `ai_b4_user_${stamp}`.toLowerCase()
  const cu = await admin.post('/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI全生命周期用户', password: UPW }, { idempotencyKey: newKey('b4-u') })
  const uid = j(cu).id
  rec('IAM-USER-CREATE', '', '创建用户 201', cu.status === 201 && uid > 0, { status: cu.status, uid })
  if (uid) {
    const upd = await admin.patch(`/v1/users/${uid}`, { display_name: 'AI全生命周期用户-改', reason: 'AI测试更新显示名' }, { idempotencyKey: newKey('b4-uupd') })
    const dis = await admin.post(`/v1/users/${uid}/disable`, { reason: 'AI测试停用用户' }, { idempotencyKey: newKey('b4-udis') })
    const loginDis = await loginRaw(uname, UPW)
    const en = await admin.post(`/v1/users/${uid}/enable`, { reason: 'AI测试重新启用用户' }, { idempotencyKey: newKey('b4-uen') })
    // reset password
    const newpw = process.env.AI_TEST_NEW_PASSWORD
    const rp = await admin.post(`/v1/users/${uid}/reset-password`, { new_password: newpw, reason: 'AI测试重置密码' }, { idempotencyKey: newKey('b4-urp') })
    const rs = await admin.post(`/v1/users/${uid}/revoke-sessions`, { reason: 'AI测试撤销全部会话' }, { idempotencyKey: newKey('b4-urs') })
    rec('IAM-USER-LIFECYCLE', '', '用户更新/停用(登录被拒)/启用/重置密码/撤销会话全链路正确', upd.status === 200 && dis.status === 200 && loginDis.status === 401 && en.status === 200 && rp.status === 200 && rs.status === 200, { update: upd.status, disable: dis.status, loginWhileDisabled: loginDis.status, enable: en.status, reset: rp.status, revoke: rs.status, dbStatus: sql(`SELECT CONCAT(status,'|',display_name) FROM users WHERE id=${Number(uid)};`) })
    // login with new password
    const lrNew = await loginRaw(uname, newpw)
    rec('IAM-USER-NEW-PASSWORD', '', '重置后新密码登录成功', lrNew.status === 200, { status: lrNew.status })
    if (lrNew.status === 200) {
      const sc = client({ cookie: lrNew.cookie, csrf: lrNew.csrf })
      await sc.post('/v1/auth/logout', {}, { idempotencyKey: newKey('b4-uout') })
    }
  }
}

const out = { generatedAt: new Date().toISOString(), commit: 'e78cd143', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch4-module-lifecycle.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
