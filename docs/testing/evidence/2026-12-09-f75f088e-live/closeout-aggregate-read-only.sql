-- Repeat the narrow cleanup check against this audit's sole owned position.
-- Counts are scoped as named; no credentials, auth state or employee values.
START TRANSACTION READ ONLY;
SELECT JSON_OBJECT(
  'observed_utc', CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 'Z'),
  'mysql_version', VERSION(),
  'users_all', (SELECT COUNT(*) FROM users),
  'users_active', (SELECT COUNT(*) FROM users WHERE status = 'ACTIVE'),
  'employments_all', (SELECT COUNT(*) FROM employments),
  'assignments_all', (SELECT COUNT(*) FROM assignments),
  'positions_all', (SELECT COUNT(*) FROM positions),
  'owned_position_disabled', (SELECT COUNT(*) FROM positions
    WHERE code = 'AI_TEST_20261209_POS_AUDIT01' AND status = 'DISABLED'),
  'owned_position_assignment_rows', (SELECT COUNT(*) FROM assignments AS a
    JOIN positions AS p ON p.id = a.position_id WHERE p.code = 'AI_TEST_20261209_POS_AUDIT01'),
  'owned_position_audit_rows', (SELECT COUNT(*) FROM audit_events AS e
    JOIN positions AS p ON e.aggregate_id = CAST(p.id AS CHAR)
    WHERE p.code = 'AI_TEST_20261209_POS_AUDIT01' AND e.aggregate_type = 'position'),
  'employment_archive_periods_all', (SELECT COUNT(*) FROM employment_archive_periods),
  'workflow_cases_all', (SELECT COUNT(*) FROM cases),
  'notice_aggregates_all', (SELECT COUNT(*) FROM notice_aggregates),
  'notification_outbox_all', (SELECT COUNT(*) FROM notification_outbox),
  'report_runs_all', (SELECT COUNT(*) FROM report_runs),
  'export_jobs_all', (SELECT COUNT(*) FROM export_jobs),
  'import_jobs_all', (SELECT COUNT(*) FROM import_jobs)
);
ROLLBACK;
