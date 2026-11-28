# V2.5 Step 7 — management workbench, account/employee separation and self-service retirement

Status: implementation complete. Backend, frontend, contract, migration and focused real-stack
checks are recorded below. The repo-wide UI-primitive audit and the full browser matrix remain
outside this step and are recorded as FAIL / BLOCKED, not PASS.

## Implemented

- `/v1/me/workspace` is a management workbench: authenticated account identity, business date,
  capability-filtered management shortcuts, authorized notices and freshness. It requires no
  employment link and returns no personal employee profile, attendance, balances, requests or
  payslips.
- `ManagementShortcutCatalog` maps each shortcut to its registered page and exactly the same
  required capability; a shortcut that does not resolve to a real page is never advertised.
- Workspace notices require `engagement.notice.read`; an account-security-only account receives an
  empty feed and no management shortcuts.
- `EMPLOYEE` role template is account-only: `iam.session.manage` plus `/workspace` and `/account`
  page access. No business SELF grant remains in any template.
- Forward-only `2026_11_29_000200_retire_employee_self_service` migration:
  expires obsolete SELF business grants, copies every surviving binding and role to the next
  auth generation, preserves users/employments/role history/audit rows, reduces EMPLOYEE role pages,
  and never upgrades a mixed account to COMPANY. The migration is idempotent on replay.
- `/v1/me` now projects roles from the caller's current auth generation only. Historical role rows
  no longer duplicate one current role.
- Workspace UI replaced with `管理工作台`: account/actor card, authorized management shortcuts,
  assignee-scoped workflow tasks, management notices and an honest unlinked-employee message.
  Personal profile, attendance, balances, requests, payslips and “my training” were removed.
- Account page copy explicitly describes account security, not an employee portal.
- IAM account creation now uses the shared `EmployeePicker`; no manual employment-ID entry remains.
- Demo seed no longer attaches `EMPLOYEE` to management accounts. Mock employee session is
  account-only.
- Task projection moved from `platform/self-service` to `platform/workbench`.

## Verification

| Check | Result |
|---|---|
| Full backend suite | PASS — 1,739 tests / 61,755 assertions |
| Full frontend unit suite | PASS — 121 files / 732 tests |
| Typecheck / lint / production build | PASS |
| Pint / PHPStan / architecture / capability audit | PASS |
| OpenAPI lint / validate / check | PASS — 313 paths / 398 operations / 3.1.0 |
| Action manifest / page model | PASS |
| Playwright collection | PASS |
| Real M01 workspace/account journey | PASS — isolated Step 7 database + real browser, see `real-playwright-m01.txt` |
| Isolated live role-separation/API run | PASS — see `live-role-separation.txt` |
| Mock employee-only browser journey | PASS — no management portal, no self payslip entry |

## Live role-separation proof

Isolated SQLite database `backend/database/v25-step7-live.sqlite`, migrated fresh through the
retirement migration, synthetic demo install/seed, API on `127.0.0.1:8001`:

- A newly created HR account with **no employment link** logs in, gets HTTP 200 from
  `/v1/me/workspace` with `employment_linked=false`, 17 authorized shortcuts and no personal keys,
  and can list 4 authorized employee rows.
- The stock demo HR (employment-linked management account) gets the same management projection and
  no personal keys.
- An `EMPLOYEE`-only account gets 200 from `/workspace` and `/account/sessions`, but 403
  `CAPABILITY_DENIED` from `/employees`, `/users`, `/payroll/runs` and `/time/leave/balances`;
  its workspace has zero shortcuts and zero notices.
- The employee account cannot revoke/grant roles (403 `iam.role.manage`).
- An administrator revoking a role invalidates the old session immediately (401).
- Row counts before/after role revocation retain users and employments; no history table is
  cleared.

## Gate matrix

`pnpm gate:all` was executed from the repository root. The committed summary is
`gate-matrix-summary.txt`; the raw `gate-all.log` and `ui-primitives.log` are gitignored build logs.
14 gates PASS (backend PHPUnit/Pint/PHPStan/capability/architecture; OpenAPI lint/validate/actions/
manifest/check; frontend typecheck/lint/unit/build; page model), then FAIL at
`product:ui-primitives` on the pre-existing page baseline (1,700 failures across 145 files).
The remaining product gates were then run directly and PASS: user-copy, page-components,
route-coverage, frontend-modules, single-company and E2E collection (53 tests / 17 files).
Step 7-owned surfaces have **0** UI-primitive failures; see `ui-audit-summary.txt`.

## BLOCKED / NOT CLAIMED

- Full 37-route visual acceptance at 1024/1280/1440/1920, 200% zoom, keyboard and reduced-motion
  remains BLOCKED to Step 13.
- The repo-wide page-scoped UI primitive baseline remains non-zero (pre-existing); this step does
  not claim it as PASS.
- Docker clean/upgrade stack rebuilds and diff-count acceptance remain for the final evidence pass.
- Self-only leave/attendance/overtime/travel and payslip route retirement is intentionally deferred
  to Steps 9 and 10, after the owning management replacements land. The current routes stay
  capability-guarded and no role template issues them after Step 7.
