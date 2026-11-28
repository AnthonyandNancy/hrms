# V2.5 Step 8 — M04–M08 employees, organization, positions, movements and contracts

Status: implementation complete and committed. Backend, frontend, contract and isolated real-stack
journeys are recorded below. The repo-wide UI-primitive audit and the whole-product browser matrix
remain outside this step and are recorded as FAIL / BLOCKED, not PASS.

## Implemented

- Compensation may be explicitly pending during onboarding and employee import. The pair
  `salary_minor`/`currency` is omitted together, no zero-salary compensation is invented, and the
  onboarding effect persists `compensation_status=PENDING`.
- Payroll calculation is blocked with `COMPENSATION_PENDING` only when neither contractual terms
  salary nor effective execution compensation exists. The V2.4 terms-salary fallback, published
  snapshots and rule versions are unchanged.
- Employee import resolves department/position codes through the Organization read contract,
  preserves leading-zero employee numbers, performs zero writes in preview, revalidates on commit,
  and creates no IAM account or employment link.
- Onboarding and transfer position validation now rejects cross-department and inactive/retired
  positions on the effective date.
- The contract service owns the employment/start-date invariant for API and import callers:
  contract start must be inside a live employment window; missing/archived subjects return 404.
- Live M04–M08 forms, tables, pickers and overlays use Element Plus and the shared `BusinessForm`,
  `FormDrawer`, `FormDialog`, `BusinessDatePicker` and table contract. Object pickers replace manual
  foreign-key entry; contract creation no longer defaults to the first employee.
- The unreachable legacy `PeopleWorkspace` shell was deleted rather than restyled. All eight People
  routes resolve to the current module workspaces.
- OpenAPI now documents optional onboarding compensation; the generated client is current.

## Verification

| Check | Result |
|---|---|
| Full backend suite | PASS — 1,748 tests / 61,805 assertions |
| Full frontend unit suite | PASS — 123 files / 738 tests |
| Typecheck / lint / production build | PASS |
| Pint / PHPStan / architecture / capability audit | PASS |
| OpenAPI lint/check, action manifest/page model | PASS |
| Step 8-owned UI primitive failures | PASS — 0 |
| Real M04/M08 employee + contract journeys | PASS |
| Real M07 movement create/detail journey | PASS |
| Repo-wide UI primitive audit | FAIL — 1,211 pre-existing failures outside Step 8 |
| Whole-product visual/zoom/keyboard matrix | BLOCKED to Step 13 |

## Isolated real stack

Database: `backend/database/v25-step8-live.sqlite`, migrated fresh, demo install/seeds and
`iam:sync-capabilities` applied, API on `127.0.0.1:8002`, frontend on `127.0.0.1:5174`.

Real Playwright result: **5 passed, 2 skipped** (optional seeded contract rows were absent).
Evidence: `real-playwright-m04-m08.txt`.

## Evidence files

- `backend-phpunit.txt`, `frontend-vitest.txt`
- `backend-pint.txt`, `backend-phpstan.txt`
- `ui-audit-summary.txt`
- `live-capability-sync.txt`
- `real-playwright-m04-m08.txt`
