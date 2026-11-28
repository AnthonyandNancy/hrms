# V2.5 Step 5 — object pickers and reference validation

Status: complete for implementation and focused verification; full frontend suite has
pre-existing failures, listed below as `FAIL`.

## Implemented

- Shared pickers: `EmployeePicker`, `DepartmentPicker`, `PositionPicker`,
  `ContractPicker`, `SalarySchemePicker` plus the `lookups.ts` read boundary.
- Employee picker search/debounce/sequence cancellation, cross-page multi-select,
  leading-zero employee numbers, 20/50 paging, explicit loading/empty/error/forbidden states.
- Department path/code display, inactive-node exclusion and subtree exclusion.
- Position department scoping and stale-selection clearing; contract employee-first
  restriction and parent-clear; active/effective payroll scheme filtering.
- Replaced typed foreign keys in People onboarding/departments/positions/movement/contracts,
  attendance schedule and filters, leave on-behalf, payroll compensation, travel filters and
  settings file navigation.
- Server-side revalidation:
  - lifecycle assignment change: employment, active target department, matching active position;
  - attendance schedule: rejects archived, terminated and suspended employments for new schedules;
  - contracts: out-of-scope employment writes return 404 and persist nothing;
  - payroll compensation: another employee's contract version is rejected, retired scheme rejected;
  - employee list now accepts a contract-backed status filter.
- OpenAPI employee-list `status` parameter added; generated TypeScript regenerated.

## Verification

| Check | Result |
|---|---|
| Picker tests | PASS — 17/17 |
| Focused frontend suites | PASS — 14 files / 140 tests |
| Full backend suite | PASS — 1,653 tests / 61,017 assertions |
| Focused backend suites | PASS — 103 tests / 642 assertions |
| Typecheck | PASS |
| Lint | PASS |
| Backend Pint | PASS — 1,447 files |
| PHPStan | PASS — no errors |
| Production build | PASS |
| OpenAPI lint/validate/check | PASS |
| Action manifest + actions check | PASS |
| Page model / route coverage / frontend modules | PASS |
| UI audit fixtures | PASS — 7/7 |
| Playwright spec collection | PASS — 53 tests / 17 files |

## FAIL — pre-existing full frontend suite

`pnpm test:unit`: 17 failed / 720 tests across 8 files:
`employeeChangeWorkflow`, `NotificationAuditWorkspace`, `openapiGeneration`,
`PerformanceSnapshotWorkspace`, `PerformanceWorkspace`, `platformWorkspaces`,
`systemUsersPage` and `WorkflowCenter`.

The same 17 failures reproduce when the Step 4 shared DataTable/PageShell/overlay changes are
stashed, so they are not introduced by Step 5. They are not repaired here because they belong to
the owning module steps (M02/M03/M19 and workflow/platform migration).

## BLOCKED

- Live Playwright picker interaction (search by number, cross-page selection, 403/retry) against
  the clean/upgraded stacks is deferred to the Step 13 real browser pass. Only spec collection ran.
- UI primitive gate remains non-zero on 1,737 page-scoped baseline violations owned by later
  module migration steps; shared primitives themselves now audit clean.
