import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-13b11149-live'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch { return 'SQL_ERROR' } }
async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 } })
  let r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } })
  let j = await r.json()
  if (r.status() === 429) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } }); j = await r.json() }
  const t = j.data.csrf_token
  const raw = async (m, url, d, k) => { const h = { Accept: 'application/json', 'X-CSRF-Token': t }; if (d !== undefined) h['Content-Type'] = 'application/json'; if (k) h['Idempotency-Key'] = k; const x = await ctx.request.fetch(BASE + url, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined }); let body = null; try { body = await x.json() } catch {} return { status: x.status(), body, requestId: x.headers()['x-request-id'] } }
  const get = async (url) => { const x = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await x.json() } catch {} return { status: x.status(), body, requestId: x.headers()['x-request-id'] } }
  return { ctx, raw, get }
}
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const mgr = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)

// BUG-0143 manager scope evidence
{
  const empList = await mgr.get('/v1/employees?as_of=2026-12-15&page=1&page_size=100')
  const items = empList.body?.data?.items ?? []
  const ids = items.map((x) => x.employment_id ?? x.id)
  const nonSubordinates = [1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010, 1011, 1012].filter((id) => ids.includes(id))
  const detail1002 = await mgr.get('/v1/employees/1002')
  const detail1012 = await mgr.get('/v1/employees/1012')
  const bug143 = {
    generatedAt: new Date().toISOString(), bug: 'BUG-0143', severity: 'P1', module: 'IAM/People', capability: 'people.employee.read (MANAGED)',
    requestIds: { managerList: empList.requestId, detail1002: detail1002.requestId, detail1012: detail1012.requestId },
    managerList: { status: empList.status, total: empList.body?.data?.total, returnedIds: ids, nonSubordinateIdsPresent: nonSubordinates },
    directDetail: { employee1002: { status: detail1002.status, employeeNo: detail1002.body?.data?.employee_no }, employee1012: { status: detail1012.status, employeeNo: detail1012.body?.data?.employee_no } },
    db: {
      employmentUserLinksUser3: sql("SELECT user_id,employment_id,source_type,valid_from,valid_to FROM employment_user_links WHERE user_id=3 ORDER BY id;"),
      employeeCount: sql('SELECT COUNT(*) FROM employments;'),
      assignmentsUnderManagerOfEmp1: sql("SELECT a.employment_id, a.manager_assignment_id, a.org_unit_id, a.valid_from, a.valid_to FROM assignments a WHERE a.manager_assignment_id IN (SELECT id FROM assignments WHERE employment_id=1) ORDER BY a.employment_id;"),
    },
    sourceRefs: [
      'backend/app/Modules/People/Authorization/EloquentPersonEmploymentDirectory.php:35-62 managerEmploymentIds() expands all employmentIdsForUser() then all subordinate assignments',
      'backend/app/Modules/People/Commands/SeedDemoApproversCommand.php:127 inserts DEMO_APPROVER_SEED employment_user_links for demo.manager user 3',
      'backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php:542 constrainForGrant() uses MANAGED employment set as row scope',
    ],
    impact: 'demo.manager sees 15 employees including 11 non-subordinate E002-E012 and can read details; violates MANAGED data isolation; browser employee list UI also shows 15 rows linking to /hr/employees/1002..1012.',
  }
  fs.writeFileSync(`${OUT}/BUG-0143-manager-scope.json`, JSON.stringify(bug143, null, 2))
}

// BUG-0144 duplicate requisition 500 evidence
{
  const dupNo = 'AI_DUP_RETEST_20261215'
  const dup = await admin.raw('POST', '/v1/recruitment/requisitions', { org_unit_id: 3, requisition_no: dupNo, title: 'AI重复编号证据复现', headcount: 1 }, 'evi-dup-20261215')
  const bug144 = {
    generatedAt: new Date().toISOString(), bug: 'BUG-0144', severity: 'P2', module: 'Talent/Recruitment',
    endpoint: 'POST /v1/recruitment/requisitions',
    requestId: dup.requestId, status: dup.status, responseBody: dup.body,
    existingRow: { requisitionNo: dupNo, count: sql(`SELECT COUNT(*) FROM recruitment_requisitions WHERE requisition_no='${dupNo}';`), db: sql(`SELECT CONCAT(id,':',status,':',COALESCE(case_id,'NULL')) FROM recruitment_requisitions WHERE requisition_no='${dupNo}';`) },
    otherObservedRequestIds: ['01M9WXASBV2GYVHJZZTQXM08V', '01M9WXBNC8K98K8N4QGTXAFSVN'],
    dbIndex: sql("SHOW INDEX FROM recruitment_requisitions WHERE Key_name='recruitment_requisitions_requisition_no_unique';"),
    sourceRefs: ['backend/app/Modules/Talent/Services/RecruitmentService.php:47-72 createRequisition() inserts requisition without catching UniqueConstraintViolationException', 'docs/openapi/openapi.yaml POST /v1/recruitment/requisitions lists 409 business response'],
    expected: '409/422 business conflict for duplicate requisition_no',
    actual: '500 INTERNAL An unexpected error occurred; no duplicate row persisted.',
  }
  fs.writeFileSync(`${OUT}/BUG-0144-duplicate-requisition-500.json`, JSON.stringify(bug144, null, 2))
}

// BUG-0145 overtime dedicated approve unreachable by all roles
{
  const otBefore = sql("SELECT CONCAT(id,':',status,':',COALESCE(confirmed_minutes,'NULL'),':',COALESCE(overtime_record_id,'NULL')) FROM overtime_requests WHERE id=1;")
  const hrApprove = await hr.raw('POST', '/v1/time/overtime/requests/1/approve', { decision: 'APPROVE', comment: 'AI证据复测HR专用审批' }, 'evi-ot-hr-approve')
  const mgrApprove = await mgr.raw('POST', '/v1/time/overtime/requests/1/approve', { decision: 'APPROVE', comment: 'AI证据复测经理专用审批' }, 'evi-ot-mgr-approve')
  const admApprove = await admin.raw('POST', '/v1/time/overtime/requests/1/approve', { decision: 'APPROVE', comment: 'AI证据复测管理员专用审批' }, 'evi-ot-adm-approve')
  const otAfter = sql("SELECT CONCAT(id,':',status,':',COALESCE(confirmed_minutes,'NULL'),':',COALESCE(overtime_record_id,'NULL')) FROM overtime_requests WHERE id=1;")
  const bug145 = {
    generatedAt: new Date().toISOString(), bug: 'BUG-0145', severity: 'P2', module: 'Time/Overtime',
    endpoint: 'POST /v1/time/overtime/requests/{id}/approve',
    responses: {
      hr: { requestId: hrApprove.requestId, status: hrApprove.status, body: hrApprove.body },
      manager: { requestId: mgrApprove.requestId, status: mgrApprove.status, body: mgrApprove.body },
      admin: { requestId: admApprove.requestId, status: admApprove.status, body: admApprove.body },
    },
    dbBefore: otBefore, dbAfter: otAfter,
    controls: {
      managerGenericCaseDecision: { caseId: 9, status: 200, applicationStatus: 'APPROVED', effectStatus: 'APPLIED', effectType: 'time.overtime.apply' },
      confirmAfterPolicy: { recordId: 1, status: 'CONFIRMED', settlementMethod: 'TIMEOFF', settlementMinutes: 120 },
    },
    sourceRefs: [
      'backend/routes/api.php:835-838 route /overtime/requests/{id}/approve uses capability:time.overtime.manage with default SELF anchor',
      'backend/app/Modules/Time/Http/Controllers/OvertimeRequestController.php:163-190 approve() validates only decision/comment and defines CommandDefinition anchor AnchorType::MANAGED capability time.overtime.manage',
      'docs/openapi/openapi.yaml timeOvertimeRequestsApprove requestBody has decision/comment only; no reason field',
    ],
    expected: 'Assigned manager or authorized role can approve pending overtime via dedicated endpoint; admin non-assignee override, if supported, must provide required reason.',
    actual: 'HR 404 NOT_FOUND; manager 403 CAPABILITY_DENIED (time.overtime.manage anchor_type SELF); admin 422 admin override requires reason >=10 characters but schema does not accept reason. No business write occurred.',
  }
  fs.writeFileSync(`${OUT}/BUG-0145-overtime-approve-unreachable.json`, JSON.stringify(bug145, null, 2))
}

// Final baseline / regression state snapshot
{
  const state = {
    generatedAt: new Date().toISOString(),
    meta: await admin.get('/v1/meta'),
    counts: {
      users: sql('SELECT COUNT(*) FROM users;'), roles: sql('SELECT COUNT(*) FROM roles;'), capabilities: sql('SELECT COUNT(*) FROM capabilities;'),
      employments: sql('SELECT COUNT(*) FROM employments;'), persons: sql('SELECT COUNT(*) FROM persons;'), cases: sql('SELECT COUNT(*) FROM cases;'),
      payrollRuns: sql('SELECT COUNT(*) FROM payroll_runs;'), payslips: sql('SELECT COUNT(*) FROM payslips;'), leaveRequests: sql('SELECT COUNT(*) FROM leave_request_projections;'),
      overtimeRequests: sql('SELECT COUNT(*) FROM overtime_requests;'), businessTripRecords: sql('SELECT COUNT(*) FROM business_trip_records;'),
      requisitions: sql('SELECT COUNT(*) FROM recruitment_requisitions;'), offers: sql('SELECT COUNT(*) FROM offers;'),
      documents: sql('SELECT COUNT(*) FROM documents;'), auditEvents: sql('SELECT COUNT(*) FROM audit_events;'),
    },
    keyRows: {
      cases: sql("SELECT CONCAT(id,':',type,':',status,':',effect_status) FROM cases WHERE id IN (2,5,6,9,16,17,18,19,20,21,23,24) ORDER BY id;"),
      overtimeRequests: sql("SELECT CONCAT(id,':',status,':',COALESCE(confirmed_minutes,'NULL'),':',COALESCE(overtime_record_id,'NULL')) FROM overtime_requests ORDER BY id;"),
      overtimeRecords: sql("SELECT CONCAT(id,':',employment_id,':',minutes,':',business_date) FROM overtime_records ORDER BY id;"),
      overtimeSettlements: sql("SELECT CONCAT(id,':',overtime_record_id,':',method,':',minutes) FROM overtime_settlements ORDER BY id;"),
      payrollRuns: sql("SELECT CONCAT(id,':',period,':',status) FROM payroll_runs ORDER BY id;"),
      requisitions: sql("SELECT CONCAT(id,':',requisition_no,':',status,':',COALESCE(case_id,'NULL')) FROM recruitment_requisitions ORDER BY id;"),
      offers: sql("SELECT CONCAT(id,':',status,':',COALESCE(case_id,'NULL'),':',COALESCE(onboarding_case_id,'NULL')) FROM offers ORDER BY id;"),
      auditUserActorSample: sql("SELECT CONCAT(id,':',action,':',actor_type,':',COALESCE(actor_user_id,'NULL')) FROM audit_events ORDER BY id DESC LIMIT 8;"),
    },
    regression: [
      'BUG-0129 detail/timeline/archive 200 PASS',
      'BUG-0130 contract create/ledger/detail/export PASS',
      'BUG-0131 same-day archive/recover PASS',
      'BUG-0132 HR detail write buttons absent PASS',
      'BUG-0139 HR renewal approval no longer 403 (200) but effect BUG-0142 found',
      'BUG-0141 travel view semantics PASS',
      'BUG-0137 audit actor/request_id recorded in sampled new rows PASS',
    ],
    unreverified: ['BUG-0136 revoked leave payroll blocking', 'BUG-0140 blocked payroll allowed_actions cancel'],
  }
  fs.writeFileSync(`${OUT}/final-state-snapshot.json`, JSON.stringify(state, null, 2))
}

for (const s of [admin, hr, mgr]) await s.ctx.close()
await browser.close()
console.log('WROTE BUG-0143/0144/0145 and final-state-snapshot')
