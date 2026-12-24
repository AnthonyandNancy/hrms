# ADR-0050: Profile retirement uses a business effective date, not a transaction timestamp

- **Status:** Accepted — 2026-12-24
- **Approval:** Direct user instruction to execute the audit-defect remediation implementation plan (`docs/plans/2026-12-23-audit-defect-remediation-implementation-plan.md`), Step 9.
- **Related:** ADR-0003 (four timelines), ADR-0034 (single-company timezone)
- **Review triggers:** a request to physically delete profile rows, a scheduled job that rewrites retirement dates, a second retirement field, or retirement semantics that diverge from `AsOfQuery` half-open business dates

## Context

Education, experience, contact and certificate rows are append-only versions: a
revision copies the row and closes the previous one with `superseded_at`
(transaction time). Retirement reused that same column, so `DELETE` immediately
wrote `superseded_at = now()` and the row vanished from the current profile on
the spot. The request body accepted an optional `effective_from`, but the value
only reached audit metadata.

That collapsed two timelines that ADR-0003 keeps separate:

- **Business date** — when the fact stops being true for the employee.
- **Transaction time** — when the system learned about it.

A future-dated retirement ("this certificate expires and should be retired on
2026-12-10") therefore became an immediate, irreversible disappearance on
2026-11-23, and audit alone preserved the intended date.

## Decision

Add `retirement_effective_on` (DATE, nullable) to `employee_educations`,
`employee_experiences`, `employee_contacts` and `employee_certificates`.

| Concern | Column | Written by |
| --- | --- | --- |
| When the fact stops being true | `retirement_effective_on` | the retire command only |
| When this version was replaced | `superseded_at` | the revise command only |

Rules:

1. `effective_from` is required and must be a real calendar date; the value is
   stored verbatim and echoed as `retirement_effective_on`.
2. Retirement never deletes a row and never sets `superseded_at`.
3. The current profile lists rows where `superseded_at IS NULL` **and**
   (`retirement_effective_on IS NULL` or `retirement_effective_on > today`),
   with `today` resolved from the single company business calendar. A row leaves
   the list on its retirement date purely by reading the stored date; no job runs.
4. `revise` refuses a row whose retirement date has already passed, and copies
   an unexpired `retirement_effective_on` onto the new version so a correction
   does not silently cancel a scheduled retirement.
5. A second retire on any row that already carries a retirement date is a stable
   409 `PROFILE_ALREADY_RETIRED`; an idempotent replay with the same key returns
   the first response unchanged.

## Alternatives considered

| Alternative | Why not |
| --- | --- |
| Write a future `superseded_at` | Conflates transaction time with business date, makes "was this version replaced" ambiguous, and breaks version ordering checks that compare `superseded_at IS NULL`. |
| A scheduler that flips `superseded_at` on the retirement date | Needs a background writer for a fact already known at command time, and a missed run silently keeps a stale row visible. |
| Physical delete | Loses history the audit trail must retain. |
| Reuse `end_date` on education/experience rows | Those are the employee's real dates, not an internal retirement decision; contacts and certificates have no such field. |

## Consequences

- Read paths filter on the stored date, so a retirement takes effect with no
  write at the boundary and no timezone-sensitive comparison.
- Every profile read now depends on the company business date; the same
  `CompanyBusinessDate` contract already used elsewhere is the only source.
- A scheduled retirement can still be corrected through the change-request
  workflow before it takes effect, which is the intended escape hatch; there is
  deliberately no dedicated "reschedule" API.

## Validation

- `EmployeeProfileRetireTest` covers same-day retirement, scheduled retirement,
  visibility before and after the date, revise retention, second-retire conflict,
  missing or impossible `effective_from`, cross-employment 404 and capability.
- `EmployeeChangeWorkflowAdapterTest` proves an approved correction keeps the
  scheduled date.
- `EmployeeProfileSection` shows "scheduled on … while still retained" instead of
  claiming the record is already gone.
