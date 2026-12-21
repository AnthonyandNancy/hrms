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
const sql = (q) => {
  try {
    return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim()
  } catch (e) {
    return 'SQL_ERROR: ' + String(e.message).slice(0, 250)
  }
}
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))
const mgr = client(loadSession('demo.manager'))
const employee = client(loadSession('demo.employee'))

const state = {
  stamp: ST,
  outsideOrgId: null,
  insideEmpId: null,
  outsideEmpId: null,
  insidePersonId: null,
  outsidePersonId: null,
  insideAssignmentId: null,
  createdUsers: {},
  createdRoles: {},
}

async function createUserWithRoles(uname, roleCodes, tag) {
  const cu = await admin.post('/v1/users', { username: uname, email: `${uname}@example.test`, display_name: `AI测试账号${tag}`, password: PAYLOAD_PASSWORD }, { idempotencyKey: newKey(`s-u-${tag}`) })
  const uid = Number(j(cu).id ?? 0)
  if (!uid) return { cu, uid: 0 }
  const st = (await admin.get(`/v1/users/${uid}/role-bindings`)).body?.data ?? {}
  const bind = await admin.put(`/v1/users/${uid}/role-bindings`, {
    expected_version: st.expected_version ?? 1,
    catalog_version: st.catalog_version ?? 1,
    bindings: roleCodes.map((r) => ({ role_code: r, valid_from: TD, valid_to: '2026-12-31' })),
    reason: `AI测试绑定${tag}`,
  }, { idempotencyKey: newKey(`s-b-${tag}`) })
  return { cu, uid, bind, st }
}

// ===== 1. Scope test data: independent org and in/out employees =====
{
  const code = `AI-E17-OUT-${ST}`.slice(0, 60)
  const org = await admin.post('/v1/departments', { code, name: `AI范围外组织${ST.slice(-4)}`, parent_id: null, type: 'DEPARTMENT', status: 'ACTIVE', valid_from: '2026-12-01' }, { idempotencyKey: newKey('s-org-out') })
  state.outsideOrgId = Number(j(org).id ?? 0)
  rec('S1-OUTSIDE-ORG', '', '创建独立范围外组织（parent_id=null）201', org.status === 201 && state.outsideOrgId > 0, {
    status: org.status, id: state.outsideOrgId, reason: org.body?.data?.reason, fields: org.body?.data?.fields,
    db: state.outsideOrgId ? sql(`SELECT CONCAT(id,'|',code,'|',COALESCE(parent_id,'NULL')) FROM org_units WHERE id=${state.outsideOrgId};`) : null,
  })

  const mkEmp = async (tag, orgId, managerAssignmentId = null) => {
    const p = await admin.post('/v1/persons', { legal_name: `AI范围人员_${tag}_${ST.slice(-4)}`, email: `ai_e17_${tag.toLowerCase()}_${ST}@example.test` }, { idempotencyKey: newKey(`s-person-${tag}`) })
    const pid = Number(j(p).id ?? 0)
    const empNo = `AI-E17-${tag}-${ST}`.slice(0, 64)
    const e = await admin.post('/v1/employments', { person_id: pid, employee_no: empNo, employment_type: 'FULL_TIME', status: 'ACTIVE', valid_from: '2026-12-01', hire_date: '2026-12-01', seniority_start_date: '2026-12-01' }, { idempotencyKey: newKey(`s-emp-${tag}`) })
    const eid = Number(j(e).employment_id ?? j(e).id ?? 0)
    const asgPayload = { org_unit_id: orgId, assignment_type: 'PRIMARY', is_primary: true, valid_from: '2026-12-01' }
    if (managerAssignmentId) asgPayload.manager_assignment_id = managerAssignmentId
    const a = await admin.post(`/v1/employments/${eid}/assignments`, asgPayload, { idempotencyKey: newKey(`s-asg-${tag}`) })
    return { p, e, a, pid, eid, empNo, asgId: Number(j(a).id ?? 0) }
  }
  const inside = await mkEmp('IN', 1, 1)
  state.insideEmpId = inside.eid
  state.insidePersonId = inside.pid
  state.insideAssignmentId = inside.asgId
  rec('S2-INSIDE-EMP', '', '创建根组织范围内员工并配置主任职与主管 assignment 1', [200, 201].includes(inside.e.status) && [200, 201].includes(inside.a.status) && inside.eid > 0, {
    pid: inside.pid, eid: inside.eid, person: inside.p.status, emp: inside.e.status, asg: inside.a.status, fields: inside.a.body?.data?.fields,
    db: inside.eid ? sql(`SELECT CONCAT(org_unit_id,'|',COALESCE(manager_assignment_id,'NULL'),'|',is_primary) FROM assignments WHERE employment_id=${inside.eid} AND valid_to='9999-12-31';`) : null,
  })
  const outside = await mkEmp('OUT', state.outsideOrgId, null)
  state.outsideEmpId = outside.eid
  state.outsidePersonId = outside.pid
  rec('S3-OUTSIDE-EMP', '', '创建独立范围外组织员工（用于组织子树隔离断言）', [200, 201].includes(outside.e.status) && [200, 201].includes(outside.a.status) && outside.eid > 0, {
    pid: outside.pid, eid: outside.eid, person: outside.p.status, emp: outside.e.status, asg: outside.a.status,
    db: outside.eid ? sql(`SELECT CONCAT(org_unit_id,'|',COALESCE(manager_assignment_id,'NULL')) FROM assignments WHERE employment_id=${outside.eid} AND valid_to='9999-12-31';`) : null,
  })

  // Seed attendance rows for inside/outside employees on 2026-12-18 via punch + recalc? Use direct API punches then recalc is later; insert via punch import for scope test.
  for (const [emp, tag] of [[state.insideEmpId, 'IN'], [state.outsideEmpId, 'OUT']]) {
    const pun = await admin.post('/v1/time/punches/import', { employment_id: emp, punches: [{ punched_at_utc: '2026-12-18T01:00:00Z', source: 'IMPORT' }, { punched_at_utc: '2026-12-18T10:00:00Z', source: 'IMPORT' }] }, { idempotencyKey: newKey(`s-pun-${tag}`) })
    console.log('PUNCH', tag, emp, pun.status, 'created', j(pun).created)
  }
}

// ===== 2. Custom roles and users for scope/capability tests =====
{
  const attRoleCode = `AI_E17_ATTEXP_${ST}`.toUpperCase()
  const rc = await admin.post('/v1/roles', { code: attRoleCode, name: 'AI考勤导出范围角色', purpose: '验证ORG_UNIT考勤导出与UI权限', kind: 'TEMPORARY', expires_at: '2026-12-31' }, { idempotencyKey: newKey('s-att-role') })
  const a0 = await admin.get(`/v1/roles/${attRoleCode}/authorization`)
  const auth = await admin.put(`/v1/roles/${attRoleCode}/authorization`, {
    expected_version: a0.body?.data?.version ?? 1,
    catalog_version: a0.body?.data?.catalog_version ?? 1,
    pages: ['attendance'],
    ui_permissions: [{ permission_key: 'time.attendance', operations: ['read', 'export', 'create', 'update', 'import', 'delete'] }],
    capabilities: [
      { capability: 'time.attendance.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
      { capability: 'time.attendance.export', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:3', anchor_id: 3, field_profile: 'P2_SENSITIVE' },
    ],
    reason: 'AI验证ORG_UNIT考勤导出与UI权限',
  }, { idempotencyKey: newKey('s-att-auth') })
  state.createdRoles.attendanceExport = { roleCode: attRoleCode, createStatus: rc.status, authStatus: auth.status, authReason: auth.body?.data?.reason, fields: auth.body?.data?.fields, body: auth.body?.data ? { role: auth.body.data.role, pages: auth.body.data.pages, ui_permissions: auth.body.data.ui_permissions } : null }
  rec('S4-ATT-EXPORT-ROLE-AUTH', 'BUG-0164', '创建并授权含 attendance read/export + UI 权限的 ORG_UNIT(3) 角色 201/200（BUG-0164 修复核心）', rc.status === 201 && auth.status === 200, state.createdRoles.attendanceExport)

  // School roles for org subtree scope
  for (const [tag, roles] of [['hrspec', ['HR_SPECIALIST']], ['recruiter', ['RECRUITER']], ['report', ['REPORT_VIEWER']], ['attspc', ['ATTENDANCE_SPECIALIST']], ['multirole', ['HR_SPECIALIST', 'REPORT_VIEWER']]]) {
    const uname = `ai_e17_${tag}_${ST}`.toLowerCase()
    const r = await createUserWithRoles(uname, roles, tag)
    state.createdUsers[tag] = { uname, uid: r.uid, roles, createStatus: r.cu.status, bindStatus: r.bind?.status, bindReason: r.bind?.body?.data?.reason, fields: r.bind?.body?.data?.fields }
    rec(`S5-USER-${tag.toUpperCase()}`, '', `创建并绑定 ${roles.join('+')} 用户`, r.cu.status === 201 && r.bind?.status === 200 && r.uid > 0, { uname, uid: r.uid, create: r.cu.status, bind: r.bind?.status, reason: r.bind?.body?.data?.reason, fields: r.bind?.body?.data?.fields })
  }
  if (state.createdRoles.attendanceExport.authStatus === 200) {
    const uname = `ai_e17_attexp_${ST}`.toLowerCase()
    const ur = await createUserWithRoles(uname, [attRoleCode], 'attexp')
    state.createdUsers.attexp = { uname, uid: ur.uid, roles: [attRoleCode], createStatus: ur.cu.status, bindStatus: ur.bind?.status, bindReason: ur.bind?.body?.data?.reason, fields: ur.bind?.body?.data?.fields }
    rec('S6-ATT-EXPORT-USER-BIND', 'BUG-0164', '绑定考勤导出角色用户', ur.cu.status === 201 && ur.bind?.status === 200 && ur.uid > 0, { uname, uid: ur.uid, bind: ur.bind?.status, reason: ur.bind?.body?.data?.reason, fields: ur.bind?.body?.data?.fields })
  }
  fs.writeFileSync(path.join(OUT, 'batchB-state.json'), JSON.stringify({ generatedAt: new Date().toISOString(), state, results }, null, 2))
}

// ===== 3. ORG_SUBTREE scope matrix on API =====
{
  const logins = {}
  for (const [tag, u] of Object.entries(state.createdUsers)) {
    const lr = await loginRaw(u.uname, PAYLOAD_PASSWORD)
    logins[tag] = { status: lr.status, code: lr.body?.code, reason: lr.body?.data?.reason }
    if (lr.status === 200) u.session = { cookie: lr.cookie, csrf: lr.csrf }
    await new Promise((r) => setTimeout(r, 1100))
  }
  rec('S7-CUSTOM-USER-LOGINS', '', '本轮创建的范围角色用户全部真实登录 200', Object.values(logins).every((x) => x.status === 200), logins)

  const globalIds = [1, 2, 3, 4, 5, 6, 1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010, 1011, 1012, state.insideEmpId, state.outsideEmpId]
  const inRootSubtree = new Set(globalIds.filter((x) => x !== state.outsideEmpId))

  // HR_SPECIALIST employees list/detail/export
  {
    const u = state.createdUsers.hrspec
    if (u.session) {
      const c = client(u.session)
      const list = await c.get(`/v1/employees?page_size=100&as_of=${TD}`)
      const ids = (j(list).items ?? []).map((x) => Number(x.employment_id))
      const outDetail = await c.get(`/v1/employees/${state.outsideEmpId}?as_of=${TD}`)
      const inDetail = await c.get(`/v1/employees/${state.insideEmpId}?as_of=${TD}`)
      const exp = await c.getText(`/v1/employments/contracts/export?as_of=${TD}`)
      rec('S8-HRSPEC-EMPLOYEE-SCOPE', 'BUG-0163', 'HR_SPECIALIST（ORG_SUBTREE 根1）：员工列表含根子树内员工、排除独立组织员工；详情内 200 外 404', list.status === 200 && ids.includes(1) && ids.includes(2) && ids.includes(1008) && ids.includes(state.insideEmpId) && !ids.includes(state.outsideEmpId) && inDetail.status === 200 && outDetail.status === 404, {
        list: list.status, total: j(list).total, ids: ids.slice(0, 25), inDetail: inDetail.status, outDetail: outDetail.status, exportStatus: exp.status,
      })
    }
  }
  // RECRUITER requisitions scope
  {
    const u = state.createdUsers.recruiter
    if (u.session) {
      const c = client(u.session)
      const list = await c.get('/v1/recruitment/requisitions?page=1&page_size=100')
      const inReq = await c.post('/v1/recruitment/requisitions', { org_unit_id: 1, requisition_no: `AI-E17-REQ-IN-${ST}`, title: 'AI范围内招聘需求', headcount: 1, budget_minor: 100000, budget_currency: 'CNY', target_start_date: '2027-06-01' }, { idempotencyKey: newKey('s-req-in') })
      const outReq = await c.post('/v1/recruitment/requisitions', { org_unit_id: state.outsideOrgId, requisition_no: `AI-E17-REQ-OUT-${ST}`, title: 'AI范围外招聘需求', headcount: 1, budget_minor: 100000, budget_currency: 'CNY', target_start_date: '2027-06-01' }, { idempotencyKey: newKey('s-req-out') })
      rec('S9-RECRUITER-REQ-SCOPE', 'BUG-0163', 'RECRUITER（ORG_SUBTREE 根1）：招聘需求列表可见范围内、独立组织需求接收/创建被拒 403/404', list.status === 200 && [403, 404].includes(outReq.status) && [200, 201].includes(inReq.status), {
        list: list.status, total: j(list).total, inReq: inReq.status, inId: j(inReq).requisition_id ?? j(inReq).id, outReq: outReq.status, outCode: outReq.body?.code, outReason: outReq.body?.data?.reason,
      })
    }
  }
  // REPORT_VIEWER report run scope + headcount numbers
  {
    const u = state.createdUsers.report
    if (u.session) {
      const c = client(u.session)
      const run = await c.post('/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: TD, filters: {} }, { idempotencyKey: newKey('s-rpt-run') })
      const items = j(run).items ?? []
      const empNos = items.map((x) => String(x.employee_no ?? ''))
      const hasOut = empNos.some((x) => x.includes('OUT'))
      rec('S10-REPORT-VIEWER-SCOPE', 'BUG-0163', 'REPORT_VIEWER（ORG_SUBTREE 根1）运行 WORKFORCE_HEADCOUNT 200 且包含根子树员工、排除独立组织员工', run.status === 200 && empNos.length > 0 && empNos.some((x) => x === 'DEMO-0001') && !hasOut, { status: run.status, count: empNos.length, sample: empNos.slice(0, 25), hasOut, reason: run.body?.data?.reason, fields: run.body?.data?.fields })
    }
  }
  // ATTENDANCE_SPECIALIST export scope + custom export role
  {
    const u = state.createdUsers.attspc
    if (u.session) {
      const c = client(u.session)
      const list = await c.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&page=1&page_size=200')
      const recs = j(list).items ?? []
      const eids = [...new Set(recs.map((x) => Number(x.employment_id)).filter(Boolean))]
      const outQuery = await c.get(`/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&employment_id=${state.outsideEmpId}`)
      const exp = await c.getText('/v1/time/attendance/records/export?from=2026-11-01&to=2026-11-30')
      rec('S11-ATTSPC-EXPORT-SCOPE', 'BUG-0163/BUG-0164', 'ATTENDANCE_SPECIALIST（ORG_SUBTREE 根1）：考勤记录/导出 200，包含范围内 2、排除独立组织员工', list.status === 200 && exp.status === 200 && eids.includes(2) && !eids.includes(state.outsideEmpId) && !exp.text.includes('AI-E17-OUT'), { list: list.status, total: j(list).total, eids: eids.slice(0, 30), outQuery: outQuery.status, export: exp.status, csvLines: exp.text.split(/\r?\n/).length, hasDemo2: exp.text.includes('DEMO-0002') })
    }
  }
  {
    const u = state.createdUsers.attexp
    if (u.session) {
      const c = client(u.session)
      const recs = await c.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&page=1&page_size=200')
      const eids = [...new Set((j(recs).items ?? []).map((x) => Number(x.employment_id)).filter(Boolean))]
      const exp = await c.getText('/v1/time/attendance/records/export?from=2026-11-01&to=2026-11-30')
      const perm = await c.get('/v1/me/permissions')
      rec('S12-ATT-EXPORT-ORGUNIT3', 'BUG-0164', 'ORG_UNIT(3) 考勤导出角色：records/export 200 仅组织3员工 2，无组织4/独立组织员工；/me/permissions 含 time.attendance.export 与 UI export', recs.status === 200 && exp.status === 200 && eids.length > 0 && eids.every((x) => x === 2) && exp.text.includes('DEMO-0002') && !exp.text.includes('E008') && !exp.text.includes('AI-E17-OUT') && (j(perm).action_codes ?? []).includes('time.attendance.export') && JSON.stringify(j(perm).ui_business_permissions ?? []).includes('time.attendance'), {
        recs: recs.status, total: j(recs).total, eids, export: exp.status, csvLines: exp.text.split(/\r?\n/).length, header: exp.text.split(/\r?\n/)[0]?.slice(0, 120), hasDemo2: exp.text.includes('DEMO-0002'), hasE008: exp.text.includes('E008'),
        actionCodes: (j(perm).action_codes ?? []).filter((x) => x.startsWith('time.attendance')), ui: (j(perm).ui_business_permissions ?? []).filter((x) => JSON.stringify(x).includes('time.attendance')),
      })
      const outEmp = await c.get(`/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&employment_id=${state.outsideEmpId}`)
      rec('S13-ATT-EXPORT-OUTSIDE-DENY', 'BUG-0164', 'ORG_UNIT(3) 角色显式查询范围外员工考勤 403/404，导出不含范围外数据', [403, 404].includes(outEmp.status), { status: outEmp.status, code: outEmp.body?.code })
    }
  }
  // Multi-role union: HR_SPECIALIST + REPORT_VIEWER should have both employee read and report read
  {
    const u = state.createdUsers.multirole
    if (u.session) {
      const c = client(u.session)
      const perm = await c.get('/v1/me/permissions')
      const caps = j(perm).action_codes ?? []
      rec('S14-MULTIROLE-UNION', '', '多角色用户（HR_SPECIALIST+REPORT_VIEWER）权限为并集：同时含 people.employee.read 与 reporting.report.read', perm.status === 200 && caps.includes('people.employee.read') && caps.includes('reporting.report.read'), { status: perm.status, capsCount: caps.length, hasEmp: caps.includes('people.employee.read'), hasReport: caps.includes('reporting.report.read'), pages: (j(perm).accessible_pages ?? []).map((x) => x.page_code).filter((x) => ['hr-employees', 'reports'].includes(x)) })
    }
  }
}

// ===== 4. Travel approval matrix with real role sessions =====
{
  // Create synthetic users: HR_ADMIN, HR_SPECIALIST, ATTENDANCE_SPECIALIST, LINE_MANAGER with employment link + manager assignment? For direct manager approval we use demo.manager where target employee is in org1 and manager assignment 1 (demo.manager linked to assignment 1? yes employment_user_links user 3 -> employment 1 and assignment 1 is user1's primary assignment, demo.manager is manager of assignment 1? Wait assignments id 1 = employment 1 org3 manager NULL; demo.manager user3 identity employment 1, but manager_assignment_id=1 on inside employee means manager is holder of assignment 1 = user3? Let's check: assignment 1 belongs employment 1, linked user 3 via USER_LINK user 3 employment 6? Actually user 3 demo.manager linked employment 6? Links: user 3 -> employment 6 (IDENTITY) + 1001,1004,1005 (WORKFLOW_APPROVER). Assignment 1 = employment 1 org3, not user3. Prior batch used manager_assignment_id=1 and demo.manager approved trip; need see workflow resolution. We'll test and record actual.
  const tripIds = []
  const cases = []
  for (let i = 0; i < 4; i++) {
    const t = await admin.post('/v1/travel/requests', { employment_id: state.insideEmpId, from_date: `2027-0${i + 1}-10`, to_date: `2027-0${i + 1}-12`, destination: `AI测试目的地${i}`, purpose: 'AI验证差旅审批矩阵' }, { idempotencyKey: newKey(`s-trip-${i}`) })
    tripIds.push(Number(j(t).travel_id ?? 0))
    cases.push(Number(j(t).case_id ?? 0))
    if (i === 0) console.log('TRIP0', t.status, JSON.stringify(j(t)).slice(0, 500), 'fields', JSON.stringify(t.body?.data?.fields))
  }
  const tripMembers = sql(`SELECT c.id, COALESCE(GROUP_CONCAT(CONCAT(cm.user_id,'|',cm.role) ORDER BY cm.user_id),'') FROM cases c LEFT JOIN case_members cm ON cm.case_id=c.id WHERE c.id IN (${cases.join(',')}) GROUP BY c.id;`)
  rec('S15-TRIPS-CREATE', '', '为范围内员工创建 4 个待审差旅 201，记录 Case 成员', tripIds.every((x) => x > 0) && cases.every((x) => x > 0), { tripIds, cases, dbStatuses: sql(`SELECT CONCAT(id,'|',status,'|',case_id) FROM business_trip_records WHERE id IN (${tripIds.join(',')}) ORDER BY id;`), members: tripMembers })

  // HR_ADMIN approve trip0 with valid reason (override path)
  const hrA = await hr.post(`/v1/travel/requests/${tripIds[0]}/approve`, { decision: 'APPROVE', comment: 'AI测试HR管理员审批差旅', reason: 'AI测试HR管理员域覆核差旅审批原因说明' }, { idempotencyKey: newKey('s-hr-trip0') })
  rec('S16-BUG0162-HR-ADMIN-APPROVE', 'BUG-0162', 'HR_ADMIN 审批范围内待审差旅（有效 reason>=10）200，trip/case APPROVED', hrA.status === 200 && sql(`SELECT status FROM business_trip_records WHERE id=${tripIds[0]};`) === 'APPROVED' && sql(`SELECT status FROM cases WHERE id=${cases[0]};`) === 'APPROVED', {
    status: hrA.status, code: hrA.body?.code, reason: hrA.body?.data?.reason, fields: hrA.body?.data?.fields,
    tripDb: sql(`SELECT status FROM business_trip_records WHERE id=${tripIds[0]};`), caseDb: sql(`SELECT status FROM cases WHERE id=${cases[0]};`),
  })
  // HR_ADMIN missing/short reason when not case member -> 422 reason required, zero write
  const hrShort = await hr.post(`/v1/travel/requests/${tripIds[1]}/approve`, { decision: 'APPROVE', comment: 'short' }, { idempotencyKey: newKey('s-hr-trip1-bad') })
  rec('S17-BUG0162-REASON-REQUIRED', 'BUG-0162', 'HR_ADMIN 域覆核 reason 不足 10 字符被拒 422 TRAVEL_APPROVAL_REASON_REQUIRED，trip/case 保持 PENDING', hrShort.status === 422 && sql(`SELECT status FROM business_trip_records WHERE id=${tripIds[1]};`) === 'PENDING_APPROVAL' && sql(`SELECT status FROM cases WHERE id=${cases[1]};`) === 'PENDING_APPROVAL', {
    status: hrShort.status, code: hrShort.body?.code, reason: hrShort.body?.data?.reason, fields: hrShort.body?.data?.fields,
    tripDb: sql(`SELECT status FROM business_trip_records WHERE id=${tripIds[1]};`), caseDb: sql(`SELECT status FROM cases WHERE id=${cases[1]};`),
  })

  // HR_SPECIALIST (real ORG_SUBTREE user) approve trip1 with valid reason
  const hs = state.createdUsers.hrspec
  if (hs?.session) {
    const hsc = client(hs.session)
    const a = await hsc.post(`/v1/travel/requests/${tripIds[1]}/approve`, { decision: 'APPROVE', comment: 'AI测试HR专员审批差旅', reason: 'AI测试HR专员域覆核差旅审批原因说明' }, { idempotencyKey: newKey('s-hs-trip1') })
    rec('S18-BUG0162-HR-SPECIALIST-APPROVE', 'BUG-0162', 'HR_SPECIALIST（ORG_SUBTREE 根1，非 Case 成员）审批范围内差旅 200，trip/case APPROVED', a.status === 200 && sql(`SELECT status FROM business_trip_records WHERE id=${tripIds[1]};`) === 'APPROVED' && sql(`SELECT status FROM cases WHERE id=${cases[1]};`) === 'APPROVED', { status: a.status, code: a.body?.code, reason: a.body?.data?.reason, fields: a.body?.data?.fields, tripDb: sql(`SELECT status FROM business_trip_records WHERE id=${tripIds[1]};`), caseDb: sql(`SELECT status FROM cases WHERE id=${cases[1]};`) })
  }
  // ATTENDANCE_SPECIALIST lacks workflow.case.decide -> 403 (boundary)
  const as = state.createdUsers.attspc
  if (as?.session) {
    const asc = client(as.session)
    const a = await asc.post(`/v1/travel/requests/${tripIds[2]}/approve`, { decision: 'APPROVE', comment: 'AI考勤专员审批差旅应403', reason: 'AI测试考勤专员无审批能力边界说明' }, { idempotencyKey: newKey('s-as-trip2') })
    rec('S19-BUG0162-ATT-SPECIALIST-DENY', '', 'ATTENDANCE_SPECIALIST 无 workflow.case.decide，审批范围内差旅 403 且零写入（D4=C 边界）', a.status === 403 && sql(`SELECT status FROM business_trip_records WHERE id=${tripIds[2]};`) === 'PENDING_APPROVAL', { status: a.status, code: a.body?.code, reason: a.body?.data?.reason, tripDb: sql(`SELECT status FROM business_trip_records WHERE id=${tripIds[2]};`) })
  }
  // Manager (demo.manager) approve trip2 directly
  const ma = await mgr.post(`/v1/travel/requests/${tripIds[2]}/approve`, { decision: 'APPROVE', comment: 'AI主管直接审批差旅' }, { idempotencyKey: newKey('s-mgr-trip2') })
  rec('S20-MANAGER-APPROVE', 'BUG-0154', 'LINE_MANAGER 直接审批被指派差旅 200（trip/case APPROVED）', ma.status === 200 && sql(`SELECT status FROM business_trip_records WHERE id=${tripIds[2]};`) === 'APPROVED' && sql(`SELECT status FROM cases WHERE id=${cases[2]};`) === 'APPROVED', { status: ma.status, code: ma.body?.code, reason: ma.body?.data?.reason, tripDb: sql(`SELECT status FROM business_trip_records WHERE id=${tripIds[2]};`), caseDb: sql(`SELECT status FROM cases WHERE id=${cases[2]};`) })

  // Out-of-scope approval by HR_SPECIALIST? target outside employee: create trip as admin for outsideEmp, HR_SPECIALIST tries approve -> should 403/404
  const outTrip = await admin.post('/v1/travel/requests', { employment_id: state.outsideEmpId, from_date: '2027-07-10', to_date: '2027-07-12', destination: 'AI范围外差旅', purpose: 'AI验证范围外差旅拒绝' }, { idempotencyKey: newKey('s-outtrip') })
  const outTid = Number(j(outTrip).travel_id ?? 0)
  const outCid = Number(j(outTrip).case_id ?? 0)
  if (outTid && hs?.session) {
    const hsc = client(hs.session)
    const deny = await hsc.post(`/v1/travel/requests/${outTid}/approve`, { decision: 'APPROVE', comment: 'AI范围外审批尝试', reason: 'AI测试范围外差旅审批拒绝原因' }, { idempotencyKey: newKey('s-outtrip-deny') })
    rec('S21-BUG0162-OUTSIDE-DENY', '', 'HR_SPECIALIST 审批独立组织员工差旅被拒 403/404，trip/case 保持 PENDING', [403, 404].includes(deny.status) && sql(`SELECT status FROM business_trip_records WHERE id=${outTid};`) === 'PENDING_APPROVAL', { status: deny.status, code: deny.body?.code, reason: deny.body?.data?.reason, tripDb: sql(`SELECT status FROM business_trip_records WHERE id=${outTid};`), caseDb: sql(`SELECT status FROM cases WHERE id=${outCid};`) })
  }

  // Self approval: HR_ADMIN creates trip for own linked employment then approves with override -> must be rejected SELF_APPROVAL_FORBIDDEN
  const hrEmp = Number(sql(`SELECT employment_id FROM employment_user_links WHERE user_id=2 AND link_purpose='IDENTITY' ORDER BY id LIMIT 1;`))
  if (hrEmp) {
    const st = await hr.post('/v1/travel/requests', { employment_id: hrEmp, from_date: '2027-08-10', to_date: '2027-08-12', destination: 'AI自审测试地', purpose: 'AI验证自审批禁止' }, { idempotencyKey: newKey('s-selftrip') })
    const sid = Number(j(st).travel_id ?? 0)
    const scid = Number(j(st).case_id ?? 0)
    if (sid) {
      const sa = await hr.post(`/v1/travel/requests/${sid}/approve`, { decision: 'APPROVE', comment: 'AI测试自审批尝试', reason: 'AI测试HR管理员自审批差旅原因说明' }, { idempotencyKey: newKey('s-selftrip-app') })
      rec('S22-SELF-APPROVAL-DENY', '', 'HR_ADMIN 审批本人差旅被拒（403/409/422，reason SELF_APPROVAL_FORBIDDEN），trip/case 保持 PENDING', [403, 409, 422].includes(sa.status) && sql(`SELECT status FROM business_trip_records WHERE id=${sid};`) === 'PENDING_APPROVAL' && (sa.body?.data?.reason === 'SELF_APPROVAL_FORBIDDEN' || sa.status === 403), { hrEmp, tripCreate: st.status, sid, approve: sa.status, code: sa.body?.code, reason: sa.body?.data?.reason, tripDb: sql(`SELECT status FROM business_trip_records WHERE id=${sid};`), caseDb: sql(`SELECT status FROM cases WHERE id=${scid};`) })
    }
  }
}

fs.writeFileSync(path.join(OUT, 'batchB-scope-travel.json'), JSON.stringify({ generatedAt: new Date().toISOString(), commit: 'e17f5a24', stamp: ST, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }, null, 2))
console.log('SUMMARY', results.length, 'PASS', results.filter((x) => x.status === 'PASS').length, 'FAIL', results.filter((x) => x.status === 'FAIL').length)
