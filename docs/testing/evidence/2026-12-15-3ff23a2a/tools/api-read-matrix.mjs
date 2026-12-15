import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const routes = JSON.parse(fs.readFileSync(`${OUT}/routes.json`, 'utf8')).filter((r) => String(r.uri).startsWith('v1/'))
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const out = { generatedAt: new Date().toISOString(), unauth: null, roles: [] }

// 1) Unauthenticated GET matrix (all no-parameter GET routes)
{
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const getOnly = routes.filter((r) => String(r.method).includes('GET') && !r.uri.includes('{'))
  const res = []
  for (const r of getOnly) {
    const resp = await ctx.request.get(`${BASE}/${r.uri}`, { headers: { Accept: 'application/json' } })
    res.push({ route: r.uri, name: r.name, status: resp.status() })
  }
  const publicAllow = ['v1/health', 'v1/health/live', 'v1/health/ready', 'v1/meta']
  const violations = res.filter((x) => !publicAllow.includes(x.route) && x.status !== 401)
  out.unauth = {
    total: res.length,
    public: res.filter((x) => publicAllow.includes(x.route)),
    violations,
    statusCounts: Object.fromEntries([...new Set(res.map((x) => x.status))].map((s) => [s, res.filter((x) => x.status === s).length])),
  }
  await ctx.close()
}

// 2) Authenticated GET matrix over every role using concrete test URLs
const accounts = [
  ['demo.admin', process.env.ADMIN_PASSWORD],
  ['demo.hr', process.env.DEMO_SEED_PASSWORD],
  ['demo.manager', process.env.DEMO_SEED_PASSWORD],
  ['demo.employee', process.env.DEMO_SEED_PASSWORD],
  ['demo.payroll', process.env.DEMO_SEED_PASSWORD],
]

const exact = new Map(Object.entries({
  'v1/access-review': 'v1/access-review',
  'v1/reporting/dashboard': 'v1/reporting/dashboard?as_of=2026-12-15',
  'v1/reporting/dashboard/metrics/{metric}': 'v1/reporting/dashboard/metrics/headcount?as_of=2026-12-15',
  'v1/employees': 'v1/employees?as_of=2026-12-15',
  'v1/employees/export': 'v1/employees/export?as_of=2026-12-15',
  'v1/employees/{employment_id}': 'v1/employees/1?as_of=2026-12-15',
  'v1/employees/{employment_id}/onboarding-checklist': 'v1/employees/1/onboarding-checklist',
  'v1/employments/{employment_id}/timeline': 'v1/employments/1/timeline',
  'v1/employments/{employmentId}/contracts': 'v1/employments/1/contracts',
  'v1/employments/{employmentId}/contract-versions': 'v1/employments/1/contract-versions',
  'v1/employments/{employment_id}/document-files': 'v1/employments/1/document-files',
  'v1/employments/contracts/expiring': 'v1/employments/contracts/expiring?as_of=2026-12-15',
  'v1/employments/contracts': 'v1/employments/contracts?page=1&page_size=20',
  'v1/employments/contracts/export': 'v1/employments/contracts/export?as_of=2026-12-15',
  'v1/org-units/tree': 'v1/org-units/tree?as_of=2026-12-15',
  'v1/org-units/export': 'v1/org-units/export?as_of=2026-12-15',
  'v1/org-units/{id}/impact': 'v1/org-units/1/impact',
  'v1/departments': 'v1/departments',
  'v1/departments/staffing': 'v1/departments/staffing?as_of=2026-12-15',
  'v1/departments/{id}/members': 'v1/departments/3/members?as_of=2026-12-15',
  'v1/positions': 'v1/positions',
  'v1/positions/export': 'v1/positions/export',
  'v1/positions/grades': 'v1/positions/grades',
  'v1/positions/{id}': 'v1/positions/1',
  'v1/positions/{id}/requirements': 'v1/positions/1/requirements',
  'v1/positions/{id}/staff': 'v1/positions/1/staff',
  'v1/roles': 'v1/roles',
  'v1/roles/{id}': 'v1/roles/HR_ADMIN',
  'v1/roles/{id}/members': 'v1/roles/HR_ADMIN/members',
  'v1/roles/{id}/disable-preview': 'v1/roles/HR_ADMIN/disable-preview',
  'v1/roles/{id}/authorization': 'v1/roles/HR_ADMIN/authorization',
  'v1/roles/{id}/pages': 'v1/roles/HR_ADMIN/pages',
  'v1/users': 'v1/users?page=1&page_size=20',
  'v1/users/{id}/bindings': 'v1/users/2/bindings',
  'v1/users/{id}/permissions-preview': 'v1/users/2/permissions-preview',
  'v1/users/{id}/role-bindings': 'v1/users/2/role-bindings',
  'v1/pages/catalog': 'v1/pages/catalog',
  'v1/capabilities': 'v1/capabilities',
  'v1/system/pages': 'v1/system/pages?page=1&page_size=100',
  'v1/system/pages/{pageCode}': 'v1/system/pages/system-users',
  'v1/system/pages/{pageCode}/permissions': 'v1/system/pages/system-users/permissions',
  'v1/system/pages/{pageCode}/ui-permissions': 'v1/system/pages/system-users/ui-permissions',
  'v1/system/registered-resources': 'v1/system/registered-resources',
  'v1/system/permissions': 'v1/system/permissions',
  'v1/system/permissions/{code}': 'v1/system/permissions/people.employee.read',
  'v1/system/menus': 'v1/system/menus',
  'v1/system/data-scopes': 'v1/system/data-scopes',
  'v1/system/field-policies': 'v1/system/field-policies',
  'v1/system/company-profile': 'v1/system/company-profile',
  'v1/system/dictionaries': 'v1/system/dictionaries',
  'v1/system/parameters': 'v1/system/parameters',
  'v1/platform/features': 'v1/platform/features',
  'v1/time/calendars': 'v1/time/calendars',
  'v1/time/leave/balances': 'v1/time/leave/balances?employment_id=1&as_of=2026-12-15',
  'v1/time/leave/ledger': 'v1/time/leave/ledger?employment_id=1',
  'v1/time/leave/policies': 'v1/time/leave/policies',
  'v1/time/leave/types': 'v1/time/leave/types',
  'v1/time/leave/requests': 'v1/time/leave/requests?employment_id=1',
  'v1/time/leave/reports/summary': 'v1/time/leave/reports/summary',
  'v1/leave/balances/{employment_id}': 'v1/leave/balances/1',
  'v1/leave/ledger/{employment_id}': 'v1/leave/ledger/1',
  'v1/time/attendance': 'v1/time/attendance?employment_id=1&month=2026-12',
  'v1/time/attendance/{employment_id}': 'v1/time/attendance/1?month=2026-12',
  'v1/time/attendance/closings': 'v1/time/attendance/closings',
  'v1/time/attendance/devices': 'v1/time/attendance/devices',
  'v1/time/attendance/records': 'v1/time/attendance/records?employment_id=1',
  'v1/time/attendance/records/export': 'v1/time/attendance/records/export?employment_id=1',
  'v1/time/attendance/rules': 'v1/time/attendance/rules',
  'v1/time/attendance/recalculations/{id}': 'v1/time/attendance/recalculations/999999',
  'v1/time/punches': 'v1/time/punches?employment_id=1',
  'v1/time/shifts': 'v1/time/shifts',
  'v1/time/shift-schedules': 'v1/time/shift-schedules',
  'v1/time/overtime/policies': 'v1/time/overtime/policies',
  'v1/time/overtime/records': 'v1/time/overtime/records',
  'v1/time/overtime/requests': 'v1/time/overtime/requests',
  'v1/time/overtime/settlements': 'v1/time/overtime/settlements',
  'v1/time/overtime/timeoff-balances': 'v1/time/overtime/timeoff-balances',
  'v1/travel/requests': 'v1/travel/requests',
  'v1/travel/requests/{id}': 'v1/travel/requests/999999',
  'v1/travel/policies': 'v1/travel/policies',
  'v1/travel/expenses': 'v1/travel/expenses',
  'v1/travel/reports/summary': 'v1/travel/reports/summary',
  'v1/payroll/runs': 'v1/payroll/runs',
  'v1/payroll/runs/{id}': 'v1/payroll/runs/999999',
  'v1/payroll/runs/{id}/employees': 'v1/payroll/runs/999999/employees',
  'v1/payroll/runs/{id}/inputs': 'v1/payroll/runs/999999/inputs',
  'v1/payroll/runs/{id}/reconciliation': 'v1/payroll/runs/999999/reconciliation',
  'v1/payroll/runs/{id}/exports/bank': 'v1/payroll/runs/999999/exports/bank',
  'v1/payroll/runs/{id}/exports/tax': 'v1/payroll/runs/999999/exports/tax',
  'v1/payroll/schemes': 'v1/payroll/schemes',
  'v1/payroll/items': 'v1/payroll/items',
  'v1/payroll/rules': 'v1/payroll/rules',
  'v1/payroll/employee-plans': 'v1/payroll/employee-plans',
  'v1/payroll/adjustments': 'v1/payroll/adjustments',
  'v1/payroll/payslips': 'v1/payroll/payslips',
  'v1/payroll/payslips/{id}': 'v1/payroll/payslips/999999',
  'v1/payroll/management/payslips': 'v1/payroll/management/payslips',
  'v1/payroll/management/payslips/{id}': 'v1/payroll/management/payslips/999999',
  'v1/payroll/management/payslips/export': 'v1/payroll/management/payslips/export',
  'v1/payroll/reports/summary': 'v1/payroll/reports/summary',
  'v1/payroll/statutory-parameters': 'v1/payroll/statutory-parameters',
  'v1/performance/cycles': 'v1/performance/cycles',
  'v1/performance/templates': 'v1/performance/templates',
  'v1/performance/indicators': 'v1/performance/indicators',
  'v1/performance/goals': 'v1/performance/goals',
  'v1/performance/reviews': 'v1/performance/reviews',
  'v1/performance/calibration': 'v1/performance/calibration',
  'v1/performance/feedback': 'v1/performance/feedback',
  'v1/performance/results': 'v1/performance/results',
  'v1/performance/reports': 'v1/performance/reports',
  'v1/performance/bonus-mappings': 'v1/performance/bonus-mappings',
  'v1/recruitment/requisitions': 'v1/recruitment/requisitions',
  'v1/recruitment/requisitions/export': 'v1/recruitment/requisitions/export',
  'v1/recruitment/requisitions/{id}/openings': 'v1/recruitment/requisitions/999999/openings',
  'v1/recruitment/candidates': 'v1/recruitment/candidates',
  'v1/recruitment/candidates/{id}/applications': 'v1/recruitment/candidates/999999/applications',
  'v1/recruitment/candidates/{id}/communications': 'v1/recruitment/candidates/999999/communications',
  'v1/recruitment/candidates/{id}/evaluations': 'v1/recruitment/candidates/999999/evaluations',
  'v1/recruitment/candidates/{id}/interviews': 'v1/recruitment/candidates/999999/interviews',
  'v1/recruitment/candidates/{id}/talent-pool': 'v1/recruitment/candidates/999999/talent-pool',
  'v1/recruitment/offers': 'v1/recruitment/offers',
  'v1/recruitment/board': 'v1/recruitment/board',
  'v1/recruitment/budget': 'v1/recruitment/budget',
  'v1/recruitment/reports': 'v1/recruitment/reports',
  'v1/training/programs': 'v1/training/programs',
  'v1/training/plans': 'v1/training/plans',
  'v1/training/courses': 'v1/training/courses',
  'v1/training/sessions': 'v1/training/sessions',
  'v1/training/sessions/{id}/checkins': 'v1/training/sessions/999999/checkins',
  'v1/training/enrollments': 'v1/training/enrollments',
  'v1/training/checkins': 'v1/training/checkins',
  'v1/training/exams': 'v1/training/exams',
  'v1/training/feedback': 'v1/training/feedback',
  'v1/training/records': 'v1/training/records',
  'v1/training/records/export': 'v1/training/records/export',
  'v1/training/reports': 'v1/training/reports',
  'v1/training/report': 'v1/training/report',
  'v1/engagement/notices': 'v1/engagement/notices',
  'v1/engagement/notices/archive': 'v1/engagement/notices/archive',
  'v1/engagement/notices/{notice}': 'v1/engagement/notices/999999',
  'v1/engagement/notices/{notice}/audience': 'v1/engagement/notices/999999/audience',
  'v1/engagement/notices/{notice}/reads': 'v1/engagement/notices/999999/reads',
  'v1/engagement/notices/{notice}/reads/export': 'v1/engagement/notices/999999/reads/export',
  'v1/engagement/notices/{notice}/revisions': 'v1/engagement/notices/999999/revisions',
  'v1/engagement/notice-templates': 'v1/engagement/notice-templates',
  'v1/engagement/notifications': 'v1/engagement/notifications',
  'v1/notification-templates': 'v1/notification-templates',
  'v1/notifications/deliveries': 'v1/notifications/deliveries',
  'v1/reporting/definitions': 'v1/reporting/definitions',
  'v1/reporting/exports': 'v1/reporting/exports',
  'v1/reporting/exports/{jobId}/download': 'v1/reporting/exports/999999/download',
  'v1/reporting/subscriptions': 'v1/reporting/subscriptions',
  'v1/audit/events': 'v1/audit/events',
  'v1/auth/events': 'v1/auth/events',
  'v1/auth/sessions': 'v1/auth/sessions',
  'v1/auth/mfa/status': 'v1/auth/mfa/status',
  'v1/auth/csrf': 'v1/auth/csrf',
  'v1/me': 'v1/me',
  'v1/me/capabilities': 'v1/me/capabilities',
  'v1/me/permissions': 'v1/me/permissions',
  'v1/me/workspace': 'v1/me/workspace',
  'v1/imports/jobs': 'v1/imports/jobs',
  'v1/imports/types': 'v1/imports/types',
  'v1/imports/jobs/{id}': 'v1/imports/jobs/999999',
  'v1/imports/jobs/{id}/errors': 'v1/imports/jobs/999999/errors',
  'v1/imports/jobs/{id}/errors.csv': 'v1/imports/jobs/999999/errors.csv',
  'v1/workflow/templates': 'v1/workflow/templates',
  'v1/cases': 'v1/cases',
  'v1/cases/{id}': 'v1/cases/999999',
  'v1/cases/{id}/timeline': 'v1/cases/999999/timeline',
  'v1/tasks/my': 'v1/tasks/my',
  'v1/lifecycle/cases': 'v1/lifecycle/cases',
  'v1/lifecycle/cases/{caseId}': 'v1/lifecycle/cases/999999',
  'v1/lifecycle/secondments': 'v1/lifecycle/secondments',
  'v1/benefits/plans': 'v1/benefits/plans',
  'v1/benefits/enrollments': 'v1/benefits/enrollments',
  'v1/benefits/transactions': 'v1/benefits/transactions',
  'v1/benefits/references/plans': 'v1/benefits/references/plans',
  'v1/benefits/references/enrollments/{id}': 'v1/benefits/references/enrollments/999999',
}))

const skipPrefixes = ['v1/auth/break-glass', 'v1/auth/webauthn', 'v1/documents/']
for (const [username, password] of accounts) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const lr = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  if (lr.status() !== 200) {
    out.roles.push({ username, login: lr.status() })
    await ctx.close()
    continue
  }
  const getRoutes = routes.filter((r) => String(r.method).includes('GET'))
  const rec = { username, login: lr.status(), total: 0, byStatus: {}, rows: [], serverErrors: [], forbidden: [], okCount: 0 }
  for (const r of getRoutes) {
    if (skipPrefixes.some((p) => r.uri.startsWith(p))) continue
    if (['v1/health', 'v1/health/live', 'v1/health/ready', 'v1/meta'].includes(r.uri)) continue
    const url = exact.get(r.uri) || (r.uri.includes('{') ? null : r.uri)
    if (!url) continue
    const resp = await ctx.request.get(`${BASE}/${url}`, { headers: { Accept: 'application/json' } })
    const status = resp.status()
    let body = null
    try { body = await resp.json() } catch {}
    rec.total++
    rec.byStatus[status] = (rec.byStatus[status] || 0) + 1
    if (status === 200) rec.okCount++
    if (status === 403) rec.forbidden.push({ route: r.uri, code: body?.code || null })
    const row = {
      route: r.uri,
      url: '/' + url,
      status,
      code: body?.code || null,
      dataKeys: body?.data && typeof body.data === 'object' && !Array.isArray(body.data) ? Object.keys(body.data).slice(0, 8) : null,
      total: body?.data?.total ?? null,
      itemCount: Array.isArray(body?.data?.items) ? body.data.items.length : (Array.isArray(body?.data) ? body.data.length : null),
      requestId: body?.request_id || null,
    }
    if (status >= 500) rec.serverErrors.push(row)
    rec.rows.push(row)
  }
  out.roles.push(rec)
  await ctx.close()
}

fs.writeFileSync(`${OUT}/api-read-matrix.json`, JSON.stringify(out, null, 2))
console.log('UNAUTH', JSON.stringify(out.unauth))
for (const r of out.roles) {
  console.log(r.username, r.login, 'total', r.total, 'status', JSON.stringify(r.byStatus), '5xx', JSON.stringify(r.serverErrors.map((x) => ({ route: x.route, url: x.url, status: x.status, code: x.code }))))
}
await browser.close()
