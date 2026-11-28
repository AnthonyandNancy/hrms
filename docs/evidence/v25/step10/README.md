# V2.5 Step 10 — M13–M14 payroll management and benefits

Status: implementation complete and verified on the isolated real stack. Payroll and benefits
UI-primitive failures are zero; the repo-wide audit still contains pre-existing failures outside
these surfaces and is recorded as FAIL, not PASS.

## Implemented

- Added a distinct run-anchored management payslip surface:
  `GET /v1/payroll/management/payslips`, `/{id}` and `/export`. The old SELF payslip routes were not
  widened. Access requires both `payroll.payslip.read`/`payroll.export` and membership of the run.
- Management payslip reads use the P3 field projection per row. Missing money keys stay missing and
  render/export as `已按字段权限隐藏` / `HIDDEN`, never as zero.
- `PayrollPayslipsPanel` is now a management list focused on employee, published run and period
  filters, with detail and CSV export; it never defaults to the signed-in employee's own payslips.
- Compensation uses EmployeePicker -> ContractPicker -> SalarySchemePicker. Contract selection is
  required when `people.contract.read` is present; server-side contract ownership/date and retired
  scheme validation remain authoritative.
- Payroll batches, run tables, action bars, rule editor, run detail and payslip drawer now use
  Element Plus plus the shared DataTable, FormDialog/FormDrawer, BusinessForm and BusinessDatePicker.
- Benefits enrollment and transaction forms now use EmployeePicker, authorized plan options and
  enrollment options rather than raw employment/enrollment IDs.
- Added benefit object-picker references:
  `GET /v1/benefits/references/plans` and `/v1/benefits/references/enrollments/{id}`. Enrollment
  references remain field-projected.
- Demo seeding now provisions separate synthetic `demo.payroll.approver` and
  `demo.payroll.publisher` accounts so real SOD review/approve/publish can be exercised without
  weakening separation of duties.
- OpenAPI, generated client, action manifest, page model and legacy route ledger are current for the
  new operations; resolved `payroll.payslip.read` capability gap removed.

## Verification

| Check | Result |
|---|---|
| Full backend suite | PASS — 1,760 tests / 61,611 assertions |
| Full frontend unit suite | PASS — 124 files / 738 tests |
| Typecheck / lint / HTTP production build | PASS |
| Pint / PHPStan / architecture / capability audit | PASS |
| OpenAPI lint/check, action manifest/page model | PASS |
| Step 10-owned payroll/benefits UI primitive failures | PASS — 0 |
| Real M13–M14 payroll + benefits journeys | PASS — 2/2 |
| Repo-wide UI primitive audit | FAIL — 633 pre-existing failures outside Step 10 |
| Whole-product visual/zoom/keyboard matrix | BLOCKED to Step 13 |

## Isolated real stack

Database: `backend/database/v25-step10-live.sqlite`, migrated fresh. API on `127.0.0.1:8002`;
production frontend preview on `127.0.0.1:5174` to avoid the Windows dev-watcher instability.

The synthetic run was advanced through the real state machine by three distinct users:
prepared by `demo.payroll` (5), reviewed by `demo.admin` (1), approved by
`demo.payroll.approver` (6), published by `demo.payroll.publisher` (7). Final state:
PUBLISHED, `payslip_status=PUBLISHED`, four published payslips. Changing employee compensation
afterwards left the published gross/net/input hash unchanged.

## Evidence files

- `backend-phpunit.txt`, `backend-pint.txt`, `backend-phpstan.txt`
- `architecture.txt`, `capability-audit.txt`
- `frontend-vitest.txt`, `frontend-typecheck.txt`, `frontend-lint.txt`, `frontend-build.txt`
- `openapi-lint.txt`, `openapi-check.txt`, `actions-check.txt`, `page-model-check.txt`
- `ui-audit-summary.txt`, `ui-audit.json`
- `live-run-state.txt`, `live-immutability.txt`
- `real-playwright-m13-m14.txt`
