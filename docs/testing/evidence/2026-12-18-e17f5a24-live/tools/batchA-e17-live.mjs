import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { loadSession, client, newKey, stamp } from '../../../../../.scratch/e17-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-18-e17f5a24-live'
const TD = '2026-12-18'
const ST = stamp()
const results = []
const rec = (id, bug, name, ok, detail) => {
  const row = { id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }
  results.push(row)
  console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1300))
}
const sql = (q) => { try { return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 250) } }
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('admin'))
const hr = client(loadSession('hr'))
const mgr = client(loadSession('manager'))
const UPW = process.env.AI_TEST_PASSWORD

const state = { stamp: ST, outsideOrgId: null, insideEmpId: null, outsideEmpId: null, createdUsers: {}, createdRoles: {}, attendanceJobIds: [], noticeScheduled: null, noticeCancelled: null, schemeId: null }

// ===== 1. Create detached outside org and in/out scope employees =====
{
  const code = `AI-E17-OUT-${ST}`.slice(0, 60)
  const org = await admin.post('/v1/departments', { code, name: `AI范围外组织${ST.slice(-4)}`, parent_id: null, type: 'DEPARTMENT', status: 'ACTIVE', valid_from: '2026-12-01' }, { idempotencyKey: newKey('a-org-out') })
  state.outsideOrgId = j(org).id
  rec('A1-OUTSIDE-ORG', '', '创建独立范围外组织（parent_id=null）201', org.status === 201 && state.outsideOrgId > 0, { status: org.status, id: state.outsideOrgId, reason: org.body?.data?.reason, fields: org.body?.data?.fields, db: state.outsideOrgId ? sql(`SELECT CONCAT(id,'|',code,'|',COALESCE(parent_id,'NULL')) FROM org_units WHERE id=${Number(state.outsideOrgId)};`) : null })

  const mkEmp = async (tag, orgId, managerAssignmentId = null) => {
    const p = await admin.post('/v1/persons', { legal_name: `AI范围人员_${tag}_${ST.slice(-4)}`, email: `ai_e17_${tag}_${ST}@example.test` }, { idempotencyKey: newKey(`a-person-${tag}`) })
    const pid = j(p).id
    const empNo = `AI-E17-${tag}-${ST}`.slice(0, 64)
    const e = await admin.post('/v1/employments', { person_id: pid, employee_no: empNo, employment_type: 'FULL_TIME', status: 'ACTIVE', valid_from: '2026-12-01', hire_date: '2026-12-01', seniority_start_date: '2026-12-01' }, { idempotencyKey: newKey(`a-emp-${tag}`) })
    const eid = j(e).employment_id ?? j(e).id
    const a = await admin.post(`/v1/employments/${eid}/assignments`, { org_unit_id: orgId, assignment_type: 'PRIMARY', is_primary: true, valid_from: '2026-12-01', ...(managerAssignmentId ? { manager_assignment_id: managerAssignmentId } : {}) }, { idempotencyKey: newKey(`a-asg-${tag}`) })
    return { p, e, a, pid, eid, empNo, empStatus: e.status, asgStatus: a.status }
  }
  const inside = await mkEmp('IN', 1, 1)
  state.insideEmpId = inside.eid
  rec('A2-INSIDE-EMP', '', '创建根组织范围内员工并配置主任职/主管 assignment 1', [200, 201].includes(inside.e.status) && [200, 201].includes(inside.asg.status) && inside.eid > 0, { pid: inside.pid, eid: inside.eid, empStatus: inside.e.status, asgStatus: inside.asg.status, db: sql(`SELECT CONCAT(org_unit_id,'|',COALESCE(manager_assignment_id,'NULL'),'|',is_primary) FROM assignments WHERE employment_id=${Number(inside.eid)} AND valid_to='9999-12-31';`) })
  const outside = await mkEmp('OUT', state.outsideOrgId, null)
  state.outsideEmpId = outside.eid
  rec('A3-OUTSIDE-EMP', '', '创建范围外员工（独立组织）', [200, 201].includes(outside.e.status) && [200, 201].includes(outside.asg.status) && outside.eid > 0, { pid: outside.pid, eid: outside.eid, empStatus: outside.e.status, asgStatus: outside.asg.status, db: sql(`SELECT CONCAT(org_unit_id,'|',COALESCE(manager_assignment_id,'NULL')) FROM assignments WHERE employment_id=${Number(outside.eid)} AND valid_to='9999-12-31';`) })
}

// ===== 2. Create test users/roles for scope tests, save for later login batch =====
const createUserWithRoles = async (uname, roleCodes, tag) => {
  const cu = await admin.post('/v1/users', { username: uname, email: `${uname}@example.test`, display_name: `AI测试账号${tag}`, password: UPW }, { idempotencyKey: newKey(`a-u-${tag}`) })
  const uid = j(cu).id
  if (!uid) return { cu, uid: 0 }
  const st = (await admin.get(`/v1/users/${uid}/role-bindings`)).body?.data ?? {}
  const bind = await admin.put(`/v1/users/${uid}/role-bindings`, { expected_version: st.expected_version ?? 1, catalog_version: st.catalog_version ?? 1, bindings: roleCodes.map((r) => ({ role_code: r, valid_from: TD, valid_to: '2026-12-31' })), reason: `AI测试绑定${tag}` }, { idempotencyKey: newKey(`a-b-${tag}`) })
  return { cu, uid, bind, st }
}
{
  const specs = [
    ['hrspec', ['HR_SPECIALIST']],
    ['recruiter', ['RECRUITER']],
    ['report', ['REPORT_VIEWER']],
    ['attspc', ['ATTENDANCE_SPECIALIST']],
    ['multirole', ['HR_SPECIALIST', 'REPORT_VIEWER']],
  ]
  for (const [tag, roles] of specs) {
    const uname = `ai_e17_${tag}_${ST}`.toLowerCase()
    const r = await createUserWithRoles(uname, roles, tag)
    state.createdUsers[tag] = { uname, uid: r.uid, roles, createStatus: r.cu.status, bindStatus: r.bind?.status, bindReason: r.bind?.body?.data?.reason, fields: r.bind?.body?.data?.fields }
    rec(`A4-USER-${tag.toUpperCase()}`, '', `创建并绑定 ${roles.join('+')} 用户 201/200`, r.cu.status === 201 && r.bind?.status === 200 && r.uid > 0, { uname, uid: r.uid, create: r.cu.status, bind: r.bind?.status, reason: r.bind?.body?.data?.reason, fields: r.bind?.body?.data?.fields })
  }
  // Custom role for attendance export with ORG_UNIT(3)
  const roleCode = `AI_E17_ATTEXP_${ST}`.toUpperCase()
  const rc = await admin.post('/v1/roles', { code: roleCode, name: 'AI考勤导出范围角色', purpose: '验证ORG_UNIT考勤导出与UI权限', kind: 'TEMPORARY', expires_at: '2026-12-31' }, { idempotencyKey: newKey('a-role') })
  const a0 = await admin.get(`/v1/roles/${roleCode}/authorization`)
  const auth = await admin.put(`/v1/roles/${roleCode}/authorization`, {
    expected_version: a0.body?.data?.version ?? 1,
    catalog_version: a0.body?.data?.catalog_version ?? 1,
    pages: ['attendance'],
    ui_permissions: [{ permission_key: 'time.attendance', operations: ['read', 'export', 'create', 'update', 'import', 'delete'] }],
    capabilities: [
      { capability: 'time.attendance.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
      { capability: 'time.attendance.export', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:3', anchor_id: 3, field_profile: 'P2_SENSITIVE' },
    ],
    reason: 'AI验证ORG_UNIT考勤导出与UI权限',
  }, { idempotencyKey: newKey('a-role-auth') })
  state.createdRoles.attendanceExport = { roleCode, authStatus: auth.status, authReason: auth.body?.data?.reason, fields: auth.body?.data?.fields, body: auth.body?.data ? { role: auth.body.data.role, pages: auth.body.data.pages, ui_permissions: auth.body.data.ui_permissions } : null }
  rec('A5-ATT-EXPORT-ROLE-AUTH', '', '创建含 attendance read/export 与 time.attendance UI 权限的 ORG_UNIT(3) 角色 201/200', rc.status === 201 && auth.status === 200, state.createdRoles.attendanceExport)
  if (auth.status === 200) {
    const uname = `ai_e17_attexp_${ST}`.toLowerCase()
    const ur = await createUserWithRoles(uname, [roleCode], 'attexp')
    state.createdUsers.attexp = { uname, uid: ur.uid, roles: [roleCode], createStatus: ur.cu.status, bindStatus: ur.bind?.status, bindReason: ur.bind?.body?.data?.reason, fields: ur.bind?.body?.data?.fields }
    rec('A6-ATT-EXPORT-USER-BIND', '', '绑定考勤导出角色用户 201/200', ur.cu.status === 201 && ur.bind?.status === 200 && ur.uid > 0, { uname, uid: ur.uid, bind: ur.bind?.status, reason: ur.bind?.body?.data?.reason, fields: ur.bind?.body?.data?.fields })
  }
}
fs
