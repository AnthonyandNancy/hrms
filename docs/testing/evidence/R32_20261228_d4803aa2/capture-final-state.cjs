const fs = require('node:fs')
const path = require('node:path')
const { select } = require('./tools/runtime-baseline.cjs')

const queries = {
  users: "SELECT status,COUNT(*) AS n FROM users GROUP BY status ORDER BY status",
  syntheticUsers: "SELECT id,username,status FROM users WHERE username LIKE 'ai_r32_%' ORDER BY id",
  syntheticActiveSessions: "SELECT COUNT(*) AS n FROM sessions WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'ai_r32_%') AND revoked_at IS NULL AND absolute_expires_at > UTC_TIMESTAMP()",
  employments: "SELECT status,COUNT(*) AS n FROM employments GROUP BY status ORDER BY status",
  payrollRuns: "SELECT id,period,status,payslip_status,disbursement_status,published_by,paid_by FROM payroll_runs ORDER BY id",
  payrollRunCounts: "SELECT status,COUNT(*) AS n FROM payroll_runs GROUP BY status ORDER BY status",
  payslips: "SELECT COUNT(*) AS total,SUM(published_at IS NOT NULL) AS published,SUM(published_at IS NULL) AS unpublished FROM payslips",
  recalculationJobs: "SELECT status,COUNT(*) AS n FROM attendance_recalculation_jobs GROUP BY status ORDER BY status",
  leaveRequests: "SELECT state,COUNT(*) AS n FROM leave_request_projections GROUP BY state ORDER BY state",
  travelRecords: "SELECT status,COUNT(*) AS n FROM business_trip_records GROUP BY status ORDER BY status",
  notices: "SELECT status,COUNT(*) AS n FROM notices GROUP BY status ORDER BY status",
  performanceCycles: "SELECT id,name,status FROM performance_cycles ORDER BY id",
  syntheticPerformanceCycles: "SELECT id,name,status FROM performance_cycles WHERE name LIKE 'AI_TEST_20261228_R32_%' ORDER BY id",
  attendanceRecalculationAuditEvents: "SELECT COUNT(*) AS n FROM audit_events WHERE aggregate_type='attendance_recalculation_job'",
  auditEvents: "SELECT COUNT(*) AS n FROM audit_events",
  idempotencyKeys: "SELECT COUNT(*) AS n FROM idempotency_keys",
  migrations: "SELECT COUNT(*) AS n FROM migrations",
}

const state = {
  capturedAt: new Date().toISOString(),
  tables: {},
}
for (const [key, sql] of Object.entries(queries)) {
  try {
    state.tables[key] = select(sql)
  } catch (error) {
    state.tables[key] = { error: error.message }
  }
}
const runtime = JSON.parse(fs.readFileSync(path.join(__dirname, 'after-runtime.json'), 'utf8'))
state.runtime = {
  at: runtime.at,
  commit: runtime.meta?.data?.commit,
  spaBuildSha: runtime.meta?.data?.spa_build_sha,
  deployedAsset: runtime.deployedAsset,
  routeCount: runtime.routeCount,
  tableCount: runtime.db.tables.length,
  columnCount: runtime.db.columns.length,
  migrationCount: runtime.db.migrations.length,
  roleCount: runtime.db.roles.length,
  capabilityCount: runtime.db.capabilities.length,
  pageCount: runtime.db.pages.length,
  phpSourceParity: runtime.sourceParity,
}
fs.writeFileSync(path.join(__dirname, 'final-db-state.json'), `${JSON.stringify(state, null, 2)}\n`)
process.stdout.write(`${JSON.stringify({
  runtime: state.runtime,
  syntheticActiveSessions: state.tables.syntheticActiveSessions,
  activeSyntheticUsers: state.tables.syntheticUsers.filter(user => user.status === 'ACTIVE'),
})}\n`)
