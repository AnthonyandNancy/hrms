-- Only independent aggregate counts used by the targeted governance and
-- movement assertions. Filter by the captured request correlation ID, not auth state.
START TRANSACTION READ ONLY;
SELECT JSON_OBJECT(
  'observed_utc', CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 'Z'),
  'mysql_version', VERSION(),
  'users_all', (SELECT COUNT(*) FROM users),
  'users_active', (SELECT COUNT(*) FROM users WHERE status = 'ACTIVE'),
  'users_locked', (SELECT COUNT(*) FROM users WHERE status = 'LOCKED'),
  'authentication_success_event_matches', (SELECT COUNT(*) FROM auth_events WHERE request_id = '01M9CCNQDTC9Q3ZBDRSPXD1Y8W' AND event_type = 'login.succeeded' AND result = 'SUCCESS'),
  'cases_all', (SELECT COUNT(*) FROM cases),
  'secondment_assignments_all', (SELECT COUNT(*) FROM assignments WHERE assignment_type = 'SECONDMENT'),
  'secondment_assignments_effective_on_business_date', (SELECT COUNT(*) FROM assignments WHERE assignment_type = 'SECONDMENT' AND valid_from <= '2026-12-09' AND (valid_to IS NULL OR valid_to > '2026-12-09') AND superseded_at IS NULL)
);
ROLLBACK;
