# V2.5 Step 11 — performance, recruitment, training, notices and notifications

Status: implementation complete for the owned surfaces. Owned UI-primitive failures are 0; the
repository-wide audit still reports 209 failures outside Step 11 and is recorded as FAIL.

## Implemented

- Candidate import now uses the shared versioned `ImportWizard` restricted to the `candidates`
  domain type. The legacy textarea importer is gone; template, upload, zero-write preview,
  commit, row result, error file and retry stay owned by the import platform and
  `RecruitmentFunnelService`. No employee or IAM account is created before explicit conversion.
- Requisition forms use real organization/position/owner pickers. Candidate conversion uses a
  department picker, employee number and business-date picker, with the existing accepted-offer
  and onboarding guards intact.
- Performance and training employee references use `EmployeePicker`; no manual employment or
  enrollment IDs remain in the converted surfaces. Employees without IAM accounts participate in
  reviews, enrollment, completion and training-history reads.
- Published performance snapshots remain append-only and are the only source for payroll bonus
  mapping. No unpublished review can create a bonus mapping.
- Notices distinguish employee-record audience from actual account recipients:
  `employmentCount`, `linkedEmployeeCount` and `hasAccountLinkedEmployees` are exposed by the
  audience preview and rendered by the composer. A no-account employee creates no IAM user,
  notification or acknowledgement receipt.
- Notification payloads remain IDs only and never contain payroll amounts. Stale/revoked notice
  and payslip links invalidate on the owning domain's live recheck; retry of the same business
  event remains idempotent.
- Notices, notifications and Talent surfaces now use Element Plus/shared table, form, overlay and
  date primitives while preserving every existing test ID and error state.

## Verification

| Check | Result |
|---|---|
| Step 11 focused frontend suites | PASS — 14 files / 89 tests |
| Combined Step 11–12 backend suites | PASS — 247 tests / 2,328 assertions |
| Typecheck / ESLint | PASS |
| Step 11-owned UI primitive failures | PASS — 0 |
| Repository-wide UI primitive audit | FAIL — 209 pre-existing failures outside Step 11 |
| Full real browser M15–M18 journeys | BLOCKED to Step 13 |

Evidence files: `frontend-focused.txt`, `backend-focused.txt`, `ui-audit.json`,
`ui-audit-summary.txt`.
