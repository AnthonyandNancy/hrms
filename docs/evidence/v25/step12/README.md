# V2.5 Step 12 — dashboard, reports, settings, audit and import history

Status: implementation complete for the owned surfaces. Owned UI-primitive failures are 0; the
repository-wide audit still reports 209 failures on surfaces outside Steps 11–12 and is recorded as
FAIL, not PASS.

## Implemented

- Dashboard and report controls now use `BusinessDatePicker`, `DepartmentPicker`, Element Plus
  selects/inputs and shared table/form primitives. No native date, select or foreign-key input
  remains in the Step 12 surfaces.
- Dashboard metrics keep server-provided scope, as-of, availability and reason. Unavailable
  metrics are never presented as measured zeros, and drilldowns retain the server's as-of date.
- Reports keep the server-owned catalog, fields, filters, row cap, source hash and freshness.
  Export creation remains capability-gated and field-whitelisted; the API rechecks authorization
  and the caller's auth version at download.
- Settings company/dictionary/calendar/parameter surfaces use `BusinessForm`,
  `FormDialog`, `BusinessDatePicker` and `el-button`. Calendar publication, parameter masking,
  feature-flag reasons and audit writes are unchanged. The file tab remains an explicit
  `EmployeePicker`, never the acting user's employment by default.
- System audit keeps request IDs and redaction. Import history is only requested when both
  `platform.import.job.manage` and the domain import capability are present, and shows real job
  status/counts from the versioned import platform.
- Added V2.5 backend tests for dashboard/report scope and as-of, export denial without
  `reporting.export`, export field whitelisting, and import-history domain authorization.

## Verification

| Check | Result |
|---|---|
| Step 12 focused frontend suites | PASS — 9 files / 56 tests |
| Combined Step 11–12 backend suites | PASS — 247 tests / 2,328 assertions |
| Typecheck | PASS |
| ESLint (`--max-warnings=0`) | PASS |
| Step 12-owned UI primitive failures | PASS — 0 |
| Repository-wide UI primitive audit | FAIL — 209 pre-existing failures outside Step 12 |
| Full visual/zoom/keyboard matrix | BLOCKED to Step 13 |

Evidence files: `frontend-focused.txt`, `ui-audit.json`, `ui-audit-summary.txt`.
