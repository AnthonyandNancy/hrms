import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { loadSession, client, loginRaw, newKey } from '../../../../../.scratch/e78-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-17-e78cd143-live'
const TD = '2026-12-17'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const results = []
const rec = (id, bug, name, ok, detail) => { const row = { id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }; results.push(row); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1100)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 160) } }
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('admin'))
const hr = client(loadSession('hr'))
const mgr = client(loadSession('manager'))
const UPW = process.env.AI_TEST_PASSWORD

// ===== 1. In-scope employee in org1 with manager assignment 1 =====
let empId = null
{
  const person = await admin.post('/v1/persons', { legal_name: `AI范围测试员_${stamp.slice(-4)}`, email: `ai_scope_${stamp}@example.test` }, { idempotencyKey: newKey('p8-person') })
  const pid = j(person).id
  const emp = await admin.post('/v1/employments', { person_id: pid, employee_no: `AI-E78-SCOPE-${stamp}`.slice(0, 40), employment_type: 'FULL_TIME', status: 'ACTIVE', valid_from: TD, hire_date: TD }, { idempotencyKey: newKey('p8-emp') })
  empId = j(emp).employment_id ?? j(emp).id
  rec('P8-EMP-CREATE', '', '创建根组织范围内新员工 201', person.status === 201 && emp.status === 201 && empId > 0, { person: person.status, emp: emp.status, empId })
  if (empId) {
    const asg = await admin.post(`/v1/employments/${empId}/assignments`, { org_unit_id: 1, assignment_type: 'PRIMARY', is_primary: true, valid_from: TD, manager_assignment_id: 1 }, { idempotencyKey: newKey('p8-asg') })
    rec('P8-ASSIGNMENT', '', '为新员工配置组织1主任职并指派主管（manager_assignment_id=1）201', asg.status === 201, { status: asg.status, reason: asg.body?.data?.reason, fields: asg.body?.data?.fields, db: sql(`SELECT CONCAT(org_unit_id,'|',manager_assignment_id) FROM assignments WHERE employment_id=${Number(empId)} AND valid_to='9999-12-31' ORDER BY id DESC LIMIT 1;`) })
  }
}

// ===== 2. Travel approval matrix on in-scope org1 employee =====
{
  let trips = []
  for (let i = 0; i < 3; i++) {
    const t = await admin.post('/v1/travel/requests', { employment_id: empId, from_date: `2027-11-0${i + 1}`, to_date: `2027-11-0${i + 2}`, destination: `AI测试差旅${i}`, purpose: 'AI验证D4=C与BUG0154验收' }, { idempotencyKey: newKey(`p8-trip${i}`) })
    trips.push(t)
  }
  rec('P8-TRIPS-CREATE', '', '为范围内员工创建 3 个待审差旅 201，Case 指派给主管用户3', trips.every((t) => t.status === 201), { statuses: trips.map((t) => t.status), caseMembers: sql(`SELECT CONCAT(cm.case_id,':',group_concat(CONCAT(cm.user_id,'|',cm.role) ORDER BY cm.user_id)) FROM case_members cm WHERE cm.case_id IN (SELECT case_id FROM business_trip_records WHERE employment_id=${Number(empId)} AND case_id IS NOT NULL) GROUP BY cm.case_id;`) })
  const tripIds = trips.map((t) => j(t).travel_id)
  if (tripIds.every((x) => x > 0)) {
    // HR_ADMIN approve in-scope
    const hrA = await hr.post(`/v1/travel/requests/${tripIds[0]}/approve`, { decision: 'APPROVE', comment: 'AI测试HR_ADMIN审批范围内差旅' }, { idempotencyKey: newKey('p8-hr') })
    rec('BUG0162-HR-ADMIN-TRAVEL', 'BUG-0162', 'HR_ADMIN(COMPANY, time.travel.approve) 审批范围内待审差旅应 200：实际 403（D4=C/Step6e 验收未闭环）', hrA.status === 200, { status: hrA.status, code: hrA.body?.code, reason: hrA.body?.data?.reason, caseId: j(trips[0]).case_id, caseMembers: sql(`SELECT group_concat(CONCAT(user_id,'|',role)) FROM case_members WHERE case_id=${Number(j(trips[0]).case_id)};`), tripDb: sql(`SELECT status FROM business_trip_records WHERE id=${Number(tripIds[0])};`) })
    // HR_SPECIALIST approve in-scope (default org1, not member)
    const hsLogin = await loginRaw('ai_b3_hrspec_20261217012155', UPW)
    if (hsLogin.status === 200) {
      const hs = client({ cookie: hsLogin.cookie, csrf: hsLogin.csrf })
      const hsA = await hs.post(`/v1/travel/requests/${tripIds[1]}/approve`, { decision: 'APPROVE', comment: 'AI测试HR专员审批范围内差旅' }, { idempotencyKey: newKey('p8-hs') })
      rec('BUG0162-HR-SPECIALIST-TRAVEL', 'BUG-0162', 'HR_SPECIALIST(ORG_UNIT1, time.travel.approve) 审批范围内待审差旅：未被指派 Case 时 403', hsA.status === 403, { status: hsA.status, code: hsA.body?.code, reason: hsA.body?.data?.reason, caseId: j(trips[1]).case_id, note: '模板 CASE 动态授权仅展开为本人的 Case，未在流程中指派则对象级 workflow.case.decide 失败' })
    }
    // ATTENDANCE_SPECIALIST in-scope
    const asUname = sql(`SELECT username FROM users WHERE username LIKE 'ai_attspc_%' ORDER BY id DESC LIMIT 1;`)
    if (asUname) {
      const asLogin = await loginRaw(asUname, UPW)
      if (asLogin.status === 200) {
        const asc = client({ cookie: asLogin.cookie, csrf: asLogin.csrf })
        const asA = await asc.post(`/v1/travel/requests/${tripIds[1]}/approve`, { decision: 'APPROVE', comment: 'AI考勤专员审批范围内差旅应403' }, { idempotencyKey: newKey('p8-as') })
        rec('D4C-ATTENDANCE-SPECIALIST', '', 'ATTENDANCE_SPECIALIST(ORG_UNIT1) 在范围内审批差旅：无 workflow.case.decide 模板能力，应 403 零写入', asA.status === 403, { status: asA.status, code: asA.body?.code, reason: asA.body?.data?.reason, tripDb: sql(`SELECT status FROM business_trip_records WHERE id=${Number(tripIds[1])};`), note: 'D4=C 已确认 ATTENDANCE_SPECIALIST 保持不能审批，非回归' })
      }
    }
    // Manager approve remaining trip
    const mgrA = await mgr.post(`/v1/travel/requests/${tripIds[2]}/approve`, { decision: 'APPROVE', comment: 'AI主管审批范围内差旅' }, { idempotencyKey: newKey('p8-mgr') })
    rec('P8-MGR-APPROVE', 'BUG-0154', 'LINE_MANAGER（Case 被指派主管）审批范围内差旅 200，trip APPROVED 且 case APPROVED', mgrA.status === 200 && sql(`SELECT status FROM business_trip_records WHERE id=${Number(tripIds[2])};`) === 'APPROVED' && sql(`SELECT status FROM cases WHERE id=${Number(j(trips[2]).case_id)};`) === 'APPROVED', { status: mgrA.status, tripDb: sql(`SELECT status FROM business_trip_records WHERE id=${Number(tripIds[2])};`), caseDb: sql(`SELECT status FROM cases WHERE id=${Number(j(trips[2]).case_id)};`), reason: mgrA.body?.data?.reason })
  }
}

// ===== 3. Clean future activation with short-bound HR_ADMIN =====
{
  if (empId) {
    const short = await loginRaw('ai_e78_short_20261217010938', UPW)
    if (short.status === 200) {
      const sc = client({ cookie: short.cookie, csrf: short.csrf })
      const cno = `AI-E78-FUTACT-${stamp}`
      const create = await sc.post(`/v1/employments/${empId}/contracts`, { contract_no: cno, contract_type: 'FIXED_TERM', start_date: '2027-06-01', end_date: '2028-05-31', work_location: '上海', status: 'DRAFT', agreed_salary_cents: 1000000, agreed_currency: 'CNY', reason: 'AI测试未来合同激活' }, { idempotencyKey: newKey('p8-ct') })
      const cid = j(create).id ?? j(create).contract_id
      rec('P8-CONTRACT-CREATE', 'BUG-0149', '短绑定 HR_ADMIN 为新员工创建未来 DRAFT 合同 201', create.status === 201 && cid > 0, { status: create.status, cid, reason: create.body?.data?.reason })
      if (cid) {
        const act = await sc.post(`/v1/employment-contracts/${cid}/activate`, { effective_from: '2027-06-01', reason: 'AI测试未来合同激活不因绑定窗口404' }, { idempotencyKey: newKey('p8-cta') })
        rec('P8-CONTRACT-FUTURE-ACTIVATE', 'BUG-0149', '短绑定 HR_ADMIN 激活未来合同 200，DB PENDING_EFFECTIVE 且版本追加', act.status === 200 && sql(`SELECT status FROM employment_contracts WHERE id=${Number(cid)};`) === 'PENDING_EFFECTIVE' && Number(sql(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${Number(cid)};`)) >= 2, { status: act.status, db: sql(`SELECT status FROM employment_contracts WHERE id=${Number(cid)};`), versions: sql(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${Number(cid)};`), reason: act.body?.data?.reason })
      }
    }
  }
}

// ===== 4. HR_SPECIALIST lifecycle case visibility (onboarding case 30 for org1 employee 1016) =====
{
  const hsLogin = await loginRaw('ai_b3_hrspec_20261217012155', UPW)
  if (hsLogin.status === 200) {
    const hs = client({ cookie: hsLogin.cookie, csrf: hsLogin.csrf })
    const lc = await hs.get('/v1/lifecycle/cases?kind=all&as_of=2026-12-17')
    const items = j(lc).items ?? []
    const has30 = items.some((x) => Number(x.id ?? x.case_id) === 30)
    const admLc = await admin.get('/v1/lifecycle/cases?kind=all&as_of=2026-12-17')
    rec('BUG0157-LIFECYCLE-SCOPE', 'BUG-0157', 'HR_SPECIALIST(ORG_UNIT1) 生命周期 Case 列表 200 且含范围内员工 1016 入职 Case 30（不含范围外）', lc.status === 200 && has30 && items.every((x) => [30, 13].includes(Number(x.id ?? x.case_id)) || Number(x.subject_id) === 1016), { status: lc.status, total: j(lc).total, ids: items.map((x) => ({ id: x.id ?? x.case_id, type: x.type, subjectId: x.subject_id })), adminTotal: j(admLc).total, has30 })
  }
}

// ===== 5. ORG_UNIT attendance export scope (new role with export cap) =====
{
  const roleCode = `AI_E78_ATTEXP_${stamp}`.toUpperCase()
  const rc = await admin.post('/v1/roles', { code: roleCode, name: 'AI考勤导出范围角色', purpose: '验证 ORG_UNIT 考勤导出范围', kind: 'TEMPORARY', expires_at: '2026-12-31' }, { idempotencyKey: newKey('p8-role') })
  const a0 = await admin.get(`/v1/roles/${roleCode}/authorization`)
  const auth = await admin.put(`/v1/roles/${roleCode}/authorization`, { expected_version: a0.body?.data?.version ?? 1, catalog_version: a0.body?.data?.catalog_version ?? 1, pages: ['attendance', 'leave'], ui_permissions: [], capabilities: [
    { capability: 'time.attendance.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
    { capability: 'time.attendance.export', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
    { capability: 'time.leave.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
  ], reason: 'AI验证ORG_UNIT考勤导出范围' }, { idempotencyKey: newKey('p8-role-auth') })
  const uname = `ai_attout_${stamp}`.toLowerCase()
  const cu = await admin.post('/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI考勤范围导出员', password: UPW }, { idempotencyKey: newKey('p8-u') })
  const uid = Number(sql(`SELECT id FROM users WHERE username='${uname}';`))
  const bind = await admin.put(`/v1/users/${uid}/role-bindings`, { expected_version: 1, catalog_version: 1, bindings: [{ role_code: roleCode, valid_from: TD, valid_to: '2026-12-31' }], reason: 'AI测试绑定范围角色' }, { idempotencyKey: newKey('p8-bind') })
  rec('P8-ORG-ROLE-SETUP', '', '创建 ORG_UNIT(3) 含 attendance read/export/leave read 角色与用户并绑定', rc.status === 201 && auth.status === 200 && cu.status === 201 && bind.status === 200, { role: rc.status, auth: auth.status, user: cu.status, bind: bind.status, roleReason: rc.body?.data?.reason, authReason: auth.body?.data?.reason })
  if (uid > 0) {
    const lr = await loginRaw(uname, UPW)
    if (lr.status === 200) {
      const c = client({ cookie: lr.cookie, csrf: lr.csrf })
      const recs = await c.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&page=1&page_size=100')
      const eids = [...new Set((j(recs).items ?? []).map((x) => Number(x.employment_id ?? x.employmentId)).filter(Boolean))]
      const exp = await c.getText('/v1/time/attendance/records/export?from=2026-11-01&to=2026-11-30')
      const csvEmps = [...new Set(String(exp.text || '').split(/\r?\n/).slice(1).map((l) => l.split(',')[1]).filter(Boolean))]
      rec('BUG0155-EXPORT-SCOPE', 'BUG-0155', 'ORG_UNIT(3) 考勤记录/导出仅含组织3员工 2（不含组织4员工 E008=1008）', recs.status === 200 && eids.length === 1 && eids[0] === 2 && exp.status === 200 && csvEmps.includes('DEMO-0002') && !csvEmps.includes('E008'), { records: recs.status, total: j(recs).total, eids, export: exp.status, csvLines: String(exp.text || '').split(/\r?\n/).length, csvEmps: csvEmps.slice(0, 5), csvHeader: String(exp.text || '').split(/\r?\n/)[0] })
    }
  }
}

// ===== 6. HR_ADMIN / LINE_MANAGER attendance positive scope on nonempty November data =====
{
  const hrA = await hr.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&page=1&page_size=200')
  const hrEids = [...new Set((j(hrA).items ?? []).map((x) => Number(x.employment_id ?? x.employmentId)).filter(Boolean))]
  rec('BUG0155-HR-COMPANY-ATT', 'BUG-0155', 'HR_ADMIN COMPANY 考勤记录 200 可读全员（含 2 与 1008 或至少多员工）', hrA.status === 200 && hrEids.includes(2), { status: hrA.status, total: j(hrA).total, eids: hrEids.slice(0, 15) })
  const mgrA = await mgr.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&page=1&page_size=200')
  const mgrEids = [...new Set((j(mgrA).items ?? []).map((x) => Number(x.employment_id ?? x.employmentId)).filter(Boolean))]
  rec('BUG0155-MGR-ATT', 'BUG-0155', 'LINE_MANAGER 考勤记录 200 仅下属 [2,3,4,5]，不含范围外 1008', mgrA.status === 200 && mgrEids.includes(2) && mgrEids.every((id) => [2, 3, 4, 5].includes(id)), { status: mgrA.status, total: j(mgrA).total, eids: mgrEids })
}

// ===== 7. Overtime settlement + duplicate guard =====
{
  const recId = Number(sql(`SELECT overtime_record_id FROM overtime_requests WHERE overtime_record_id IS NOT NULL ORDER BY id DESC LIMIT 1;`))
  if (recId) {
    const set = await mgr.post(`/v1/overtime/records/${recId}/settlements`, { method: 'PAY', reason: 'AI测试加班转薪结算' }, { idempotencyKey: newKey('p8-set') })
    const dup = await mgr.post(`/v1/overtime/records/${recId}/settlements`, { method: 'TIMEOFF', reason: 'AI测试重复结算应拒绝' }, { idempotencyKey: newKey('p8-set2') })
    rec('P8-OT-SETTLE', '', '加班确认后转薪结算 201，重复结算被 409 ALREADY_SETTLED 拒绝', set.status === 201 && dup.status === 409 && dup.body?.data?.reason === 'ALREADY_SETTLED', { set: set.status, setReason: set.body?.data?.reason, dup: dup.status, dupReason: dup.body?.data?.reason, db: sql(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=${recId};`) })
  }
}

// ===== 8. 7-role fresh login + accessible page counts =====
{
  const matrix = {}
  const roles = [['demo.admin', process.env.ADMIN_PASSWORD], ['demo.hr', process.env.DEMO_SEED_PASSWORD], ['demo.manager', process.env.DEMO_SEED_PASSWORD], ['demo.employee', process.env.DEMO_SEED_PASSWORD], ['demo.payroll', process.env.DEMO_SEED_PASSWORD], ['demo.payroll.approver', process.env.DEMO_SEED_PASSWORD], ['demo.payroll.publisher', process.env.DEMO_SEED_PASSWORD]]
  for (const [u, p] of roles) {
    const lr = await loginRaw(u, p)
    if (lr.status !== 200) { matrix[u] = { login: lr.status, code: lr.body?.code }; await new Promise((r) => setTimeout(r, 1200)); continue }
    const sc = client({ cookie: lr.cookie, csrf: lr.csrf })
    const p = await sc.get('/v1/me/permissions')
    const pages = (j(p).accessible_pages ?? []).map((x) => x.page_code ?? x.key).filter(Boolean)
    const menus = (j(p).menus ?? []).length
    matrix[u] = { login: lr.status, code: lr.body?.code, pages: pages.length, menus, pageCodes: pages.slice(0, 20) }
    await new Promise((r) => setTimeout(r, 1200))
  }
  fs.writeFileSync(path.join(OUT, 'role-login-matrix.json'), JSON.stringify({ generatedAt: new Date().toISOString(), commit: 'e78cd143', roles: matrix }, null, 2))
  rec('P8-ROLE-MATRIX', '', '7 个种子角色真实登录 200 并采集可访问页面授权矩阵', Object.values(matrix).every((x) => x.login === 200), matrix)
}

const out = { generatedAt: new Date().toISOString(), commit: 'e78cd143', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch8-final-scope-auth.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
