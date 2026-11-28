# V2.5 Step 9 — M09–M12 attendance, leave, overtime and travel as managed subjects

Status: implementation complete and verified on the isolated real stack. The Time UI-primitive
audit is clean; the repo-wide UI audit still reports pre-existing failures outside Step 9 and is
recorded as FAIL rather than PASS.

## Implemented

- `TimeRequestScope::subjectEmployment()` separates the authenticated management actor from the
  employee subject. A non-SELF actor must supply `employment_id`; no management read or command
  silently falls back to the actor's own employment. Genuine SELF reads remain available.
- Attendance month/correction and leave balances/preview/ledger/request/on-behalf now resolve an
  explicit subject. SELF cannot widen its scope by supplying another employment ID.
- Overtime request list/create/time-off/settlements use the explicit subject. PAY/TIMEOFF
  single-settlement, policy snapshots, confirmation and payroll-freeze rules are unchanged.
- Travel list requires an explicit subject or an explicit `team`/`my_approvals` view. Create
  requires `employment_id`; change and cancel derive the subject from the persisted trip record.
- The leave on-behalf route/command anchor is aligned with the catalog and HR role grant
  (`COMPANY`), fixing a real 403 that the permissive Time test authorizer could not expose.
- The leave-type seed now writes an explicit `PAID` payroll treatment instead of leaving the
  reference policy unusable with `UNRESOLVED`.
- Attendance, leave, overtime and travel workspaces default to management summary views, use
  explicit `EmployeePicker` subjects and shared Element Plus/BusinessForm/FormDrawer/DataTable
  primitives. Self historical data remains readable without a management subject.
- Changing a leave or overtime/travel subject clears stale balances, previews, conflicts and
  scoped rows before the next server read.
- The unreachable duplicate `OvertimeTravelWorkspacePage.vue` was deleted; its live component
  tests remain.
- OpenAPI documents explicit Time subjects and derived travel change/cancel subjects; generated
  client and page/action manifests are current.

## Verification

| Check | Result |
|---|---|
| Full backend suite | PASS — 1,750 tests / 61,858 assertions |
| Full frontend unit suite | PASS — 123 files / 734 tests |
| Typecheck / lint / production build | PASS |
| Pint / PHPStan / architecture / capability audit | PASS |
| OpenAPI lint/check, action manifest/page model | PASS |
| Step 9-owned Time UI primitive failures | PASS — 0 |
| Real M09–M12 managed-subject journey | PASS — 1/1 |
| Repo-wide UI primitive audit | FAIL — 697 pre-existing failures outside Time |
| Whole-product visual/zoom/keyboard matrix | BLOCKED to Step 13 |

## Isolated real stack

Database: `backend/database/v25-step8-live.sqlite`, retained synthetic demo tenant, capability sync,
demo people/users, leave types, workflow and lifecycle templates. API on `127.0.0.1:8002`,
frontend on `127.0.0.1:5174`.

Real Playwright evidence covers: missing subject rejected on all four management APIs; explicit
subject accepted; cross-scope subject returns 404; real management leave registration for another
employee; idempotent replay yields the same case; four management pages show explicit employee
pickers and no self-only tabs or manual employment-ID fields.

## Evidence files

- `backend-phpunit.txt`, `backend-pint.txt`, `backend-phpstan.txt`
- `architecture.txt`, `capability-audit.txt`
- `frontend-vitest.txt`, `frontend-typecheck.txt`, `frontend-lint.txt`, `frontend-build.txt`
- `openapi-lint.txt`, `openapi-check.txt`, `actions-check.txt`, `page-model-check.txt`
- `ui-audit-summary.txt`, `ui-audit.json`
- `real-playwright-m09-m12.txt`
