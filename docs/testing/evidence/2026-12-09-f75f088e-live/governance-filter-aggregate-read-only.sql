-- Count-only controls for ordinary user filtering. All time comparisons use UTC dates.
START TRANSACTION READ ONLY;
WITH role_members AS (
  SELECT DISTINCT u.id
  FROM users u
  JOIN user_roles ur ON ur.user_id = u.id AND ur.auth_version = u.auth_version
  JOIN roles r ON r.code = ur.role_code
  WHERE r.code = 'LINE_MANAGER' AND r.status = 'ACTIVE'
    AND (r.expires_at IS NULL OR r.expires_at >= DATE_ADD(UTC_DATE(), INTERVAL 1 DAY))
    AND ur.state = 'ACTIVE' AND ur.revoked_at IS NULL
    AND ur.valid_from < DATE_ADD(UTC_DATE(), INTERVAL 1 DAY)
    AND (ur.valid_to IS NULL OR ur.valid_to >= DATE_ADD(UTC_DATE(), INTERVAL 1 DAY))
)
SELECT JSON_OBJECT(
  'observed_utc', CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 'Z'),
  'authorization_utc_date', CAST(UTC_DATE() AS CHAR),
  'users_all', (SELECT COUNT(*) FROM users),
  'users_active', (SELECT COUNT(*) FROM users WHERE status = 'ACTIVE'),
  'line_manager_users', (SELECT COUNT(*) FROM role_members),
  'active_line_manager_users_matching_synthetic_keyword', (
    SELECT COUNT(*) FROM role_members rm JOIN users u ON u.id = rm.id
    WHERE u.status = 'ACTIVE'
      AND (INSTR(u.username, 'AI_AUDIT_NO_MATCH_20261209') > 0
        OR INSTR(u.email, 'AI_AUDIT_NO_MATCH_20261209') > 0
        OR INSTR(u.display_name, 'AI_AUDIT_NO_MATCH_20261209') > 0)
  )
);
ROLLBACK;
