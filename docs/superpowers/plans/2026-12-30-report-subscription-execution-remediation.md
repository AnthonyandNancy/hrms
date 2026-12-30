# Report Subscription Execution Remediation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make report subscriptions execute at company-local calendar boundaries, retain every attempt and missed-window fact, retry safely under live recipient authority, expose recipient history, and stop presenting invalid inbox notifications.

**Architecture:** Reporting remains the sole owner of subscription schedules, due occurrences, attempts, report runs, and retry state. A company-time recurrence policy creates durable occurrences; workers capture configuration at attempt start, call the existing report/authorization path, and classify failures. Engagement remains the owner of in-app notifications and live notification validity. The existing subscription APIs are extended additively, with new recipient-scoped history and retry operations.

**Tech Stack:** PHP 8.3, Laravel, MySQL, PHPUnit, Vue 3, TypeScript, Element Plus, OpenAPI 3.1.

**Spec:** The confirmed Requirement and technical design supplied in the 2026-12-30 conversation. The repository audit evidence is `docs/testing/后台管理系统全量测试与缺陷审计报告.md`.

## Global Constraints

- Do not edit merged migrations; add forward-only migrations with anonymous classes.
- Keep UTC storage and derive business dates through company time/calendar contracts.
- Every `/v1` operation is capability guarded; no service superuser or owner-to-recipient authority transfer.
- Reporting alone writes subscription, execution, attempt, skip, and report-run tables.
- Engagement alone writes inbox notifications; Platform owns external delivery ledger only.
- Report rows are never copied into subscription or execution history.
- Commands use the existing idempotency discipline and append audit facts.
- Do not commit unrelated R35 evidence files already present in the worktree.
- Use `.tools/php/php.exe -d memory_limit=1G` for full PHPUnit runs.

---

### Task 1: Add durable schedule and attempt facts

**Files:**
- Create: `backend/database/migrations/2026_12_30_010000_add_report_subscription_reliability.php`
- Create: `backend/app/Modules/Reporting/Models/ReportSubscriptionAttempt.php`
- Create: `backend/app/Modules/Reporting/Models/ReportSubscriptionSkip.php`
- Modify: `backend/app/Modules/Reporting/Models/ReportSubscription.php`
- Modify: `backend/app/Modules/Reporting/Models/ReportSubscriptionExecution.php`
- Test: `backend/tests/Feature/Reporting/ReportSubscriptionExecutionTest.php`

**Interfaces:**
- Produces `ReportSubscriptionAttempt` with occurrence, trigger, config snapshot, status, report-run link, failure class, timestamps, and worker lease fields.
- Produces `ReportSubscriptionSkip` with subscription, schedule revision, skipped UTC interval, occurrence count, reason, and observation time.
- Extends occurrences with `period_key`, `schedule_revision`, `config_revision`, `planned_business_date`, `schedule_timezone`, `next_attempt_at`, `failure_class`, `result_kind`, and notification recovery fields.
- Extends subscriptions with local date/time anchors, schedule revision, and config revision.

- [ ] Add the migration with nullable historical backfill columns and defaults for new revisions.
- [ ] Add typed Eloquent models and casts.
- [ ] Add a migration-level/model test proving attempt history and skip facts can coexist with an existing execution.
- [ ] Run `php artisan migrate:fresh --env=testing` and the focused Reporting feature test file.

### Task 2: Implement one company-local recurrence policy

**Files:**
- Create: `backend/app/Modules/Reporting/Services/ReportSchedulePolicy.php`
- Modify: `backend/app/Modules/Reporting/Services/ReportSubscriptionService.php`
- Test: `backend/tests/Feature/Reporting/ReportSubscriptionScheduleTest.php`

**Interfaces:**
- `capture(Clock $clock, string $timezone): array{anchor_local_date:string,anchor_local_time:string}`
- `nextAfter(string $anchorDate, string $anchorTime, string $frequency, CarbonImmutable $after, string $timezone): CarbonImmutable`
- `dueWindow(string $anchorDate, string $anchorTime, string $frequency, CarbonImmutable $cursor, CarbonImmutable $now, string $timezone): array{skipped:list<CarbonImmutable>,due:CarbonImmutable|null,next:CarbonImmutable}`
- Daily, weekly, monthly, and quarterly rules preserve the original anchor date; short months use their final day; DST gaps use the first valid instant and overlaps occur once.

- [ ] Write failing tests for 31st-of-month recovery, quarter-end, DST gap/overlap, multiple missed periods, and pause/resume.
- [ ] Implement the pure recurrence policy with company IANA timezone conversion.
- [ ] Change subscription create, frequency update, pause, resume, and lazy historical-anchor initialization to use the policy.
- [ ] Preserve `nextRunAt` as the UTC materialized cursor and keep API compatibility.
- [ ] Run `ReportSubscriptionScheduleTest.php` and `ReportSubscriptionTest.php`.

### Task 3: Make due scanning durable and explicit

**Files:**
- Create: `backend/app/Modules/Reporting/Services/ReportSubscriptionPlanner.php`
- Modify: `backend/app/Modules/Reporting/Console/RunDueSubscriptionsCommand.php`
- Modify: `backend/app/Modules/Reporting/Jobs/RunReportSubscriptionJob.php`
- Test: `backend/tests/Feature/Reporting/ReportSubscriptionPlanningTest.php`

**Interfaces:**
- Planner locks one subscription, persists skipped ranges plus at most one latest due occurrence, advances the cursor, and returns durable IDs to dispatch.
- The command dispatches new queued work, due retry work, queued recovery, notification recovery, and expired leases without making queue delivery the source of truth.

- [ ] Write failing tests for hourly re-scan idempotency, multi-period downtime, no pause-period catch-up, lost dispatch recovery, retry promotion, and stale lease recovery.
- [ ] Implement planner transitions and skip aggregation.
- [ ] Replace direct due logic in the command with planner calls and bounded recovery scans.
- [ ] Confirm every recovered item is idempotent under the occurrence/attempt constraints.
- [ ] Run the planning tests and the existing execution tests.

### Task 4: Capture configuration at attempt start and classify failures

**Files:**
- Create: `backend/app/Modules/Reporting/Services/ReportSubscriptionExecutionPolicy.php`
- Modify: `backend/app/Modules/Reporting/Services/ReportSubscriptionRunner.php`
- Modify: `backend/app/Modules/Reporting/Services/ReportSubscriptionService.php`
- Modify: `backend/app/Modules/Reporting/Contracts/ReportSubscriptionNotifier.php`
- Test: `backend/tests/Feature/Reporting/ReportSubscriptionAttemptTest.php`

**Interfaces:**
- One claim creates one attempt and freezes current subscription configuration, definition schema/version, planned business date, filters, recipient, and resolved report date.
- Temporary failures schedule attempts two and three after 5 and 20 minutes; authority/configuration failures do not auto-retry.
- Successful report generation and missing inbox notification are independent states; notification retry never re-runs a successful report.

- [ ] Write failing tests for start-time configuration capture, post-start edits, permission loss, empty success, transient retry, no retry for authority/config failure, notification failure, and duplicate workers.
- [ ] Implement attempt claim, lease fencing, report execution, result classification, and notification state transitions.
- [ ] Keep report calculations and IAM enforcement in the existing ReportService path.
- [ ] Ensure no report rows are retained and no provider receipt is used as an in-app delivery fact.
- [ ] Run the attempt tests and existing authorization negative tests.

### Task 5: Add recipient history and safe retry APIs

**Files:**
- Modify: `backend/app/Modules/Reporting/Http/Controllers/ReportSubscriptionController.php`
- Modify: `backend/routes/api.php`
- Modify: `backend/tests/Authorization/endpoint_matrix.php`
- Test: `backend/tests/Feature/Reporting/ReportSubscriptionQueryTest.php`
- Test: `backend/tests/Feature/Reporting/ReportSubscriptionRetryTest.php`

**Interfaces:**
- `GET /v1/reporting/subscription-executions` returns only occurrences in which the caller was an attempt recipient.
- Existing execution detail expands with planned dates, attempts, notification facts, and server-calculated allowed actions.
- `POST /v1/reporting/subscription-executions/{executionId}/retry` retries a terminal failed occurrence or a missing successful notification under live authority and idempotency.
- Non-recipients receive the existing non-disclosing not-found response; no manage capability is implied by receipt.

- [ ] Write failing positive and negative authorization tests before adding routes.
- [ ] Implement recipient-scoped history/detail projections and retry eligibility.
- [ ] Remove historical-access dependence on current active state or current recipient.
- [ ] Add retry command locking, replay semantics, and after-commit dispatch.
- [ ] Run endpoint capability audit, authorization tests, and both new feature test files.

### Task 6: Expose subscriptions and history in the report workspace

**Files:**
- Modify: `frontend/src/modules/reporting/api.ts`
- Create: `frontend/src/modules/reporting/components/SubscriptionWorkspace.vue`
- Modify: `frontend/src/modules/reporting/pages/ReportsPage.vue`
- Test: `frontend/tests/unit/ReportingWorkspace.spec.ts`

**Interfaces:**
- The data layer normalizes subscription, occurrence, attempt, skip, retry, and allowed-action records without inventing states.
- The workspace allows owned subscription create/pause/resume/delete, displays schedule summaries, and shows recipient-only history with distinct success/empty/retry/failure/skipped states.
- Retry controls render only for server-provided actions and refresh from the server after acceptance.

- [ ] Add failing component tests for schedule creation, non-recipient owner history, empty success, failed retry eligibility, skipped range, retry failure, and refresh state.
- [ ] Add typed data-layer decoders.
- [ ] Implement the workspace using shared page/form/table/search primitives and a compact recipient picker.
- [ ] Preserve the existing report runner, notification deep link, export behavior, and current-permission recomputation.
- [ ] Run focused Vitest, typecheck, and lint.

### Task 7: Remove invalid inbox placeholders

**Files:**
- Modify: `backend/app/Modules/Engagement/Services/NotificationService.php`
- Modify: `frontend/src/modules/platform/pages/NotificationsPage.vue`
- Modify: `frontend/src/modules/platform/api/notifications.ts`
- Test: existing notification backend and unit suites discovered with `rg -l "NotificationsPage|listForUser|REPORT_READY"`.

**Interfaces:**
- The inbox list omits notifications invalid under current recipient authority.
- Mark-read still rechecks validity; an item that becomes invalid is removed after refresh and never shown read.
- Post-success authorization changes may make historical notifications visible again because validity is live.

- [ ] Add failing tests for invalid omission, unread counts, mark-read race, and permission restoration.
- [ ] Filter invalid items at the engagement service projection without deleting source facts.
- [ ] Make the page reload after a not-found/invalid mark-read response and keep failure feedback.
- [ ] Run backend notification tests and focused frontend notification tests.

### Task 8: Update contracts and prove the deployed behavior

**Files:**
- Modify: `docs/openapi/openapi.yaml`
- Regenerate: OpenAPI and action artifacts using the repository scripts.
- Update: Reporting and notification test suites.
- Update: this plan's checkboxes and verification notes.

**Interfaces:**
- OpenAPI describes the new history/retry routes and extended additive responses.
- Route, capability, action, OpenAPI, and page gates move together.

- [ ] Update OpenAPI 3.1 and all generated artifacts.
- [ ] Run focused PHPUnit suites after each task, then:
  - `.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter 'ReportSubscription|Notification'`
  - `vendor/bin/pint --test`
  - `vendor/bin/phpstan analyse`
  - `php artisan capability:audit`
  - `php artisan arch:test`
  - `node deploy/scripts/openapi-lint.mjs`
  - `pnpm openapi:validate`
  - `pnpm openapi:generate` then `pnpm openapi:check`
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm test:unit`
  - frontend build.
- [ ] Inspect the target deployment identity and run the affected real closed loop. If no runnable deployed stack or real scheduler/worker exists, record that item as `NOT RUN`, never as passed.
- [ ] Reconcile every confirmed acceptance criterion and report any unexecuted deployment claim explicitly.

## Execution status — 2026-12-30

| Task | Status | Evidence |
|---|---|---|
| 1. Durable schedule and attempt facts | IMPLEMENTED | Forward-only migration applied with `migrate:fresh --env=testing`; attempt and skip models added. |
| 2. Company-local recurrence policy | IMPLEMENTED | Monthly/quarterly anchor, DST and missed-window policy tests pass. |
| 3. Durable due scanning | IMPLEMENTED | Planner persists latest occurrence, skipped ranges and future cursor; queued/retry/notification recovery scans are in the minute command. |
| 4. Attempt execution and retries | IMPLEMENTED | Runner records attempts, freezes configuration at claim, classifies failures, schedules 5/20-minute retries, and separates report and inbox outcomes. |
| 5. History and retry APIs | IMPLEMENTED | Recipient history, expanded execution context and retry command are registered and capability guarded. |
| 6. Report subscription frontend | IMPLEMENTED | Report workspace exposes owned subscriptions and recipient history/retry using shared `DataTable` and existing API clients. |
| 7. Invalid inbox placeholders | IMPLEMENTED | Engagement omits invalid items; successful mark-read races remove stale rows after refresh; affected tests pass. |
| 8. Contracts and gates | PARTIAL | OpenAPI/action artifacts, backend/static/frontend gates pass. Deployment real closed loop has not been run because no target deployment identity or scheduler/worker runtime was supplied in this stage. |

### Verification executed

- Focused backend: 49 tests, 430 assertions, passed (`ReportSubscription|Notification`).
- Backend full static analysis: PHPStan passed, 0 errors.
- Backend formatter: Pint test passed.
- Capability audit: passed; the two new reporting routes are guarded.
- Architecture test: passed.
- OpenAPI lint/validation: passed, 355 paths and 455 operations.
- Action manifest generate/check: passed, 213 page actions.
- Frontend typecheck and lint: passed.
- Frontend focused unit: Reporting workspace 41 tests passed; notification boundary/audit suites passed during verification.
- Frontend production build with `VITE_API_MODE=http`: passed and emitted `ReportsPage`/`NotificationsPage` assets.
- Product UI primitive/module/page-component audits: passed.

### Verification not completed

- The full backend PHPUnit run was started but did not reach completion in the available execution window and was interrupted. It is `NOT RUN TO COMPLETION`, not a pass.
- No real deployed scheduler, queue worker, browser session, natural due time and inbox read were available in this stage. This closed loop remains `NOT RUN`.
- No git commit was created because the user did not request one.
