import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-13b11149-live'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch { return 'SQL_ERROR' } }
async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' })
  let r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } })
  let j = await r.json()
  if (r.status() === 429) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } }); j = await r.json() }
  const t = j.data.csrf_token
  const get = async (url) => { const x = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await x.json() } catch {} return { status: x.status(), body, requestId: x.headers()['x-request-id'] } }
  return { ctx, get }
}
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const mgr = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)

// 1. Refresh BUG-0143 with exact DB/scope data
const empList = await mgr.get('/v1/employees?as_of=2026-12-15&page=1&page_size=100')
const items = empList.body?.data?.items ?? []
const ids = items.map((x) => x.employment_id ?? x.id)
const detail1002 = await mgr.get('/v1/employees/1002')
const detail1012 = await mgr.get('/v1/employees/1012')
let runtime = 'TINKER_ERROR'
try {
  runtime = execFileSync('docker', ['exec', 'factoryhr-php-app-1', 'sh', '-lc', `cd /var/www/html/backend && php artisan tinker --execute='$d=app(\\\\App\\\\Modules\\\\People\\\\Authorization\\\\EloquentPersonEmploymentDirectory::class); echo json_encode(["user_id"=>3,"date"=>"2026-12-15","links"=>\\\\Illuminate\\\\Support\\\\Facades\\\\DB::table("employment_user_links")->where("user_id",3)->pluck("employment_id")->all(),"manager_employment_ids"=>$d->managerEmploymentIds(3,"2026-12-15")]);'`], { encoding: 'utf8' }).trim()
} catch (e) { runtime = 'TINKER_ERROR:' + String(e).slice(0, 180) }
const bug143 = {
  generatedAt: new Date().toISOString(),
  bug: 'BUG-0143', severity: 'P1', module: 'IAM/People',
  capability: 'people.employee.read (anchor MANAGED)',
  requestIds: { managerList: empList.requestId, detail1002: detail1002.requestId, detail1012: detail1012.requestId },
  managerList: { status: empList.status, total: empList.body?.data?.total, returnedIds: ids, nonSubordinateIdsPresent: [1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010, 1011, 1012].filter((id) => ids.includes(id)) },
  directDetail: { employee1002: { status: detail1002.status, employeeNo: detail1002.body?.data?.employee_no }, employee1012: { status: detail1012.status, employeeNo: detail1012.body?.data?.employee_no } },
  db: {
    employmentUserLinksUser3: sql('SELECT user_id,employment_id,source_type,valid_from,valid_to FROM employment_user_links WHERE user_id=3 ORDER BY id;'),
    employeeCount: sql('SELECT COUNT(*) FROM employments;'),
    assignmentsOrgLink: sql('SELECT a.employment_id, e.employee_no, a.id, a.manager_assignment_id, a.org_unit_id, a.valid_from, a.valid_to FROM assignments a JOIN employments e ON e.id=a.employment_id WHERE a.employment_id BETWEEN 1001 AND 1012 ORDER BY a.employment_id;'),
  },
  runtimeTinker: runtime,
  expected: 'demo.manager should only read employees in their MANAGED scope (direct reports and their team as defined by the MANAGED contract), not arbitrary employees from other organizations.',
  actual: 'GET /v1/employees returns 15 employees including non-subordinates 1002-1012; GET /v1/employees/1002 and /1012 return 200; browser /hr/employees shows 15 rows and direct links /hr/employees/1002..1012.',
  sourceRefs: [
    'backend/app/Modules/People/Authorization/EloquentPersonEmploymentDirectory.php:35-62 managerEmploymentIds() unions subordinate assignments over all linked employments',
    'backend/app/Modules/People/Commands/SeedDemoApproversCommand.php:127 inserts DEMO_APPROVER_SEED employment_user_links for user 3 (employments 1001/1004/1005)',
    'backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php:542 constrainForGrant uses MANAGED employment set as row scope',
  ],
  impact: 'Data isolation fail: a line manager account can enumerate and open employee profiles outside their reporting line/org scope. P1 privacy/authorization boundary.',
}
fs.writeFileSync(`${OUT}/BUG-0143-manager-scope.json`, JSON.stringify(bug143, null, 2))

// 2. BUG-0142 DB/source supplement
const bug142db = {
  generatedAt: new Date().toISOString(), bug: 'BUG-0142', severity: 'P1', module: 'Lifecycle/Contract',
  caseRows: sql("SELECT id,case_no,type,status,effect_status,JSON_EXTRACT(payload_json,'$.employment_id') emp,JSON_EXTRACT(payload_json,'$.effective_to') effective_to FROM cases WHERE id IN (2,5,6) ORDER BY id;"),
  effects: sql('SELECT id,case_id,effect_type,status,attempts,failure_reason FROM effects WHERE case_id IN (2,5,6) ORDER BY id;'),
  employmentTerms1013: sql('SELECT id,employment_id,version,effective_from,effective_to,base_salary_minor,source_type FROM employment_terms WHERE employment_id=1013 ORDER BY version;'),
  contractVersions1013: sql('SELECT id,employment_id,contract_id,terms_version,document_version,effective_from,effective_to,source_type,source_id FROM employment_contract_versions WHERE employment_id=1013 ORDER BY id;'),
  uniqueIndex: sql("SHOW INDEX FROM employment_contract_versions WHERE Key_name='contract_terms_version_unique';"),
  runtimeFailure: 'Case #2 APPROVED; effect #2 lifecycle.contract_renew FAILED attempts=2 after idempotent retry; failure_summary=Effect execution failed.; lifecycle_intents remains DRAFT; no new terms/contract version committed.',
  positiveControls: 'Case #5 (employment 2, no contract version history) APPLIED; Case #6 (employment 1014, only CREATION terms_version=1) APPLIED.',
  rootCause: 'Contract renewal calls People appendTerms (creates employment_terms version 2 for employment 1013) and then TermsChangeEffectHandler writes employment_contract_versions with terms_version=$terms->version (2). Employment 1013 already has employment_contract_versions rows with terms_version 2/3/4, so unique key contract_terms_version_unique (employment_id, terms_version) raises SQLSTATE 23000 Integrity constraint violation; transaction rolls back and effect is FAILED. EffectExecutor::recordFailure discards the underlying exception detail and stores only Effect execution failed.',
  sourceRefs: [
    'backend/app/Modules/Lifecycle/EffectHandlers/TermsChangeEffectHandler.php:103-120 contract renewal creates employment_contract_versions with terms_version = new terms version',
    'backend/database/migrations/2026_11_23_200100_create_lifecycle_tables.php:82 unique(employment_id, terms_version) contract_terms_version_unique',
    'backend/app/Modules/People/Services/PeopleEmploymentWriterService.php:203-210 appendTerms allocates version = latest version + 1',
    'backend/app/Modules/Workflow/Services/EffectExecutor.php:155-157 recordFailure generic message',
  ],
  evidenceFiles: ['BUG-0142-renewal-effect-failure.json', 'BUG-0142-renewal-positive-control.json'],
}
fs.writeFileSync(`${OUT}/BUG-0142-db-and-source.json`, JSON.stringify(bug142db, null, 2))

// 3. Final state snapshot with verified table names
const state = {
  generatedAt: new Date().toISOString(),
  meta: await admin.get('/v1/meta'),
  counts: {
    users: sql('SELECT COUNT(*) FROM users;'), roles: sql('SELECT COUNT(*) FROM roles;'), capabilities: sql('SELECT COUNT(*) FROM capabilities;'),
    employments: sql('SELECT COUNT(*) FROM employments;'), persons: sql('SELECT COUNT(*) FROM persons;'), cases: sql('SELECT COUNT(*) FROM cases;'),
    payrollRuns: sql('SELECT COUNT(*) FROM payroll_runs;'), payslips: sql('SELECT COUNT(*) FROM payslips;'), leaveProjections: sql('SELECT COUNT(*) FROM leave_request_projections;'),
    overtimeRequests: sql('SELECT COUNT(*) FROM overtime_requests;'), overtimeRecords: sql('SELECT COUNT(*) FROM overtime_records;'), overtimeSettlements: sql('SELECT COUNT(*) FROM overtime_settlements;'),
    businessTripRecords: sql('SELECT COUNT(*) FROM business_trip_records;'), requisitions: sql('SELECT COUNT(*) FROM recruitment_requisitions;'), offers: sql('SELECT COUNT(*) FROM offers;'),
    documents: sql('SELECT COUNT(*) FROM documents;'), auditEvents: sql('SELECT COUNT(*) FROM audit_events;'), notices: sql('SELECT COUNT(*) FROM notices;'), importJobs: sql('SELECT COUNT(*) FROM import_jobs;'),
  },
  keyRows: {
    cases: sql("SELECT CONCAT(id,':',type,':',status,':',effect_status) FROM cases WHERE id IN (2,5,6,9,16,17,18,19,20,21,23,24,25) ORDER BY id;"),
    overtimeRequests: sql("SELECT CONCAT(id,':',status,':',COALESCE(confirmed_minutes,'NULL'),':',COALESCE(overtime_record_id,'NULL')) FROM overtime_requests ORDER BY id;"),
    payrollRuns: sql("SELECT CONCAT(id,':',period,':',status) FROM payroll_runs ORDER BY id;"),
    requisitions: sql("SELECT CONCAT(id,':',requisition_no,':',status,':',COALESCE(case_id,'NULL')) FROM recruitment_requisitions ORDER BY id;"),
    offers: sql("SELECT CONCAT(id,':',status,':',COALESCE(case_id,'NULL'),':',COALESCE(onboarding_case_id,'NULL')) FROM offers ORDER BY id;"),
    notices: sql('SELECT CONCAT(id,\':\',status,\':\',COALESCE(approval_case_id,\'NULL\')) FROM notices ORDER BY id;'),
    recentAuditActors: sql("SELECT CONCAT(id,':',action,':',actor_type,':',COALESCE(actor_user_id,'NULL')) FROM audit_events ORDER BY id DESC LIMIT 8;"),
  },
  regression: [
    'BUG-0129 employee detail/timeline/archive returns 200 PASS',
    'BUG-0130 contract create/ledger/detail/export works PASS',
    'BUG-0131 same-day archive/recover/re-archive/recover works PASS',
    'BUG-0132 HR detail no longer renders write buttons PASS',
    'BUG-0137 sampled audit_events have actor_type=USER and actor_user_id=1 PASS',
    'BUG-0139 HR renewal approval no longer 403 (returns 200), but effect fails under BUG-0142',
    'BUG-0141 travel default view semantics retested PASS',
  ],
  notes: [
    'Some prior defects not re-verified in this refresh are marked UNVERIFIED, not PASS.',
    'No business code, schema or authorization logic was changed during testing; only docs/testing evidence was created.',
  ],
}
fs.writeFileSync(`${OUT}/final-state-snapshot.json`, JSON.stringify(state, null, 2))

await admin.ctx.close(); await mgr.ctx.close(); await browser.close()
console.log('evidence refreshed')
