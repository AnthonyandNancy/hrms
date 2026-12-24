# ADR-0051: Report subscriptions run as durable occurrences under the recipient's own authority

- **Status:** Accepted — 2026-12-24
- **Approval:** Direct user instruction to execute the audit-defect remediation implementation plan (`docs/plans/2026-12-23-audit-defect-remediation-implementation-plan.md`), Step 10.
- **Related:** ADR-0003 (four timelines), ADR-0034 (single-company timezone), ADR-0042 (V2.7 IAM resource catalog)
- **Review triggers:** a request to store report rows with an execution, a second scheduler for subscriptions, an execution that outlives its subscription, or any path that runs a subscription under an actor other than its recipient

## Context

A report subscription stored a definition, a frequency, a recipient and a
`next_run_at` timestamp, but nothing ever consumed `next_run_at`. No scheduler
ran it, no queue job existed, and no occurrence was recorded. The only way to see
a subscribed report was to open `/reports` and press run, which used the reader's
own authority rather than the subscription's.

Three separate problems hid behind that gap:

- **No trigger.** Without a per-minute schedule, a subscription never became due.
- **No occurrence identity.** Two workers, a retried job and a clock tick could
  each decide "this subscription is due", producing duplicate delivery. Nothing
  recorded *which* scheduled occurrence had already run.
- **No authority decision.** A stored subscription outlives the access that
  created it. Running it as the creator, or as a system account, would leak
  report rows to someone who had since lost the capability.

## Decision

Introduce `report_subscription_executions` as the occurrence ledger and drive
the whole path through existing infrastructure.

1. **Occurrence identity is a database constraint.** A row is unique on
   (`subscription_id`, `scheduled_for`). `reporting:subscriptions:run-due` runs
   every minute under `withoutOverlapping()`, and inside one transaction per
   subscription it locks the subscription row, re-checks that it is still active
   and still due, `firstOrCreate`s the occurrence for that `scheduled_for`, and
   advances `next_run_at`. Advancing the schedule in the creating transaction
   means a crashed worker cannot strand the subscription, and the unique key means
   a repeated tick cannot create a second occurrence.
2. **Month arithmetic never overflows.** `advanceNextRunAt` walks forward with
   `addMonthNoOverflow()` / `addMonthsNoOverflow(3)` until the value is strictly
   after now, so 31 January advances to 28 February rather than 3 March and a long
   pause collapses to one occurrence instead of a burst.
3. **The occurrence is executed under the recipient, not the actor.** The job
   resolves a `ReportSubscriptionPrincipal` for `recipient_user_id` with that
   account's current auth version and calls `ReportService::run` with it, so
   object scope, field ceiling and capability checks are the recipient's own.
4. **Re-authorization happens at execution time.** Before running, the runner
   verifies the recipient still holds read access for the stored definition; a
   revoked recipient produces a `FAILED` occurrence with reason
   `RECIPIENT_NOT_AUTHORIZED`, no `ReportRun`, and an audited
   `reporting.subscription.execution_denied`. A paused or deleted subscription
   cancels the occurrence instead of failing it.
5. **Run state and delivery state are separate.** `status` records whether the
   report ran; `notification_id` records whether delivery was attempted. Delivery
   status is never copied into the execution — the detail API reads the Platform
   `NotificationDeliveryLedger` live, so a later retry or a configured provider
   changes what the recipient sees without rewriting business history.
6. **No report rows are stored with the occurrence.** The occurrence keeps
   `definition_code`, `as_of` and `filters_json` only. Opening
   `/reports?subscription_execution=<id>` rebuilds the result through the existing
   `POST /v1/reporting/run` under the reader's live authority, and the page says so.
7. **Claiming is lease-based.** A worker sets `RUNNING`, a random
   `worker_token` and a 150 second `lease_expires_at`; the executing transaction
   re-checks the token under a row lock, so a stale worker cannot overwrite a
   newer claim, and the command re-dispatches occurrences whose lease has expired.

## Alternatives considered

| Alternative | Why not |
| --- | --- |
| Run the report inside the scheduler command | Holds a database transaction across report building and blocks the minute tick; a slow definition would stall every other subscription. |
| Reuse `report_runs` as the occurrence record | `report_runs` is the run ledger for any caller and carries no scheduled occurrence, recipient or delivery state; overloading it would make "already delivered" indistinguishable from "already computed". |
| Notify from inside the execution transaction | A notification written before the report commits could point at an occurrence that then rolls back; sending after commit keeps the notification and the result consistent. |
| Store the computed report rows with the occurrence | Freezing rows would bypass the recipient's current scope and field ceiling and turn a revoked grant into permanently readable data. |
| A dedicated subscriptions database table for delivery state | Duplicates the Platform delivery ledger, which already owns retry, provider and failure semantics. |
| Run as a system principal and filter afterwards | Any filtering bug becomes a data leak, and it contradicts the single authorization path. |

## Consequences

- Every subscription occurrence is auditable: who received it, when it was
  scheduled, which `ReportRun` it produced, and whether delivery succeeded.
- A subscription whose recipient loses access keeps producing failed occurrences
  rather than silently succeeding; the failure reason is visible in the detail API
  and the inbox notification is invalidated through `NotificationService`.
- Delivery is honest about the environment: with no external provider configured
  the ledger reports `FAILED`/`PENDING`, and the page must not claim the message
  was sent.
- The scheduler and a queue worker are now required for subscriptions to fire.
  Without them nothing is created, which is a visible, diagnosable state rather
  than silent non-delivery.
- `report_subscription_executions` is owned by Reporting, is listed in
  `ModuleBoundaryScanner::TABLE_OWNERS` and `docs/01-architecture.md`, and carries
  no `tenant_id` or `legal_entity_id` because the product is single-company.

## Validation

- `ReportSubscriptionExecutionTest` covers: the due command creating exactly one
  occurrence and advancing the schedule; an idempotent re-run that produces no
  second `ReportRun` or notification; the detail payload containing no report
  rows; a revoked recipient failing without a run and with the denial audited;
  paused and deleted subscriptions cancelling; recipient-only detail access; a
  `REPORT_READY` payload that rejects extra keys; and month-end advance from
  2027-01-31 to 2027-02-28.
- `ReportSubscriptionTest` and the Reporting/Engagement feature suites prove the
  existing subscription read/write contract is unchanged.
- `ReportingWorkspace.spec.ts` proves the deep link rebuilds the report for the
  recipient and hides the export panel; `NotificationFactsBoundary.spec.ts` proves
  a `REPORT_READY` notification links to that page.
