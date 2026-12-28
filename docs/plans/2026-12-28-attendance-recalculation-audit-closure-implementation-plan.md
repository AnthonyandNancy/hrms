# Attendance Recalculation Audit Closure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** `IMPLEMENTATION COMPLETE — GATE:ALL PASS; REAL LOOP PASS` on 2026-12-28. The pre-existing R29 report/evidence changes were preserved and were not edited by this implementation.

**Goal:** Close `AUD-R29-001` by appending immutable, recoverable `audit_events` evidence at every accepted, completed, failed/blocked, and explicitly retried attendance-recalculation lifecycle boundary without changing calculation behavior, API payloads, or authorization.

**Architecture:** Keep `attendance_recalculation_jobs` as the mutable orchestration projection and `idempotency_keys` as the transport replay receipt. Inject the existing shared `AuditRecorder` into `AttendanceRecalculationService`; write one compact event inside the same transaction as each durable state transition, using the existing append-only Platform `audit_events` writer. Do not add a job-local audit trail, table, migration, route, capability, or UI.

**Tech Stack:** Laravel 12, PHP 8.4, PHPUnit, Eloquent, SQLite/MySQL, Redis-backed queue workers, PHPStan, Pint, OpenAPI 3.1 gates, pnpm.

**Spec:** `docs/testing/后台管理系统全量测试与缺陷审计报告.md` §R29 7.2 and §R29 8, specifically `AUD-R29-001`.

**Code baseline:** `ae57889a3bb89574fc7b9c6e1471ae86e79bf343` on `main`. The worktree already contains a modified R29 audit report and untracked R29 evidence; neither may be overwritten.

## Global Constraints

- Only close `AUD-R29-001`; do not re-open or modify historical `BUG-0225` and earlier defect conclusions.
- Do not change attendance calculation algorithms, payroll facts, money handling, period close/reopen, authorization, routes, capabilities, OpenAPI, generated artifacts, or frontend production code.
- `attendance_recalculation_jobs` remains Time-owned and mutable. Only Platform's existing `AuditRecorder`/`audit_events` is the immutable audit source.
- Every audit event must be written in the same database transaction as the corresponding durable state transition. An audit write failure must roll back that transition; do not swallow audit failures as best effort.
- Emit events only at lifecycle boundaries. Do not audit `RUNNING` claims, per-unit cursor updates, internal `QUEUED` continuation, repeated status GETs, duplicate queue deliveries, or idempotent HTTP replays.
- Audit payloads contain IDs, status codes, dates, bounded counters, fixed reason codes, and trigger codes only. Never record exception messages, SQL, file paths, credentials, names, contact data, bank data, or other personal data.
- Reuse `AuditRecorder`, `AuditService`, and `AuditEvent`; do not directly write `App\Modules\Platform\Models\AuditEvent` from Time and do not add a second audit implementation.
- Follow TDD: add each behavioral assertion first, execute it, confirm it fails for the missing audit behavior, then implement the minimum production change.
- No git commit, push, deployment, or destructive database operation is part of this plan unless the user explicitly requests it later.
- If implementation requires a file or behavior outside this plan, pause and add a `Plan Adjustment` entry before continuing.

---

## 1. Goal

### 1.1 本次修改目标

1. Append `time.attendance.recalculation.requested` when a recalculation request first creates its durable job.
2. Append `time.attendance.recalculation.completed` exactly once when the persisted processable range finishes.
3. Append `time.attendance.recalculation.failed` or `time.attendance.recalculation.blocked` exactly once at every durable failure/blocking transition, including worker failure, authorization/scope/freeze rejection, dispatch failure, worker interruption, expired lease, and unconfirmed queue dispatch.
4. Append `time.attendance.recalculation.retried` when a failed/blocked job is explicitly re-queued, while preserving the original requester and authorization version on the job.
5. Ensure audit evidence survives retries and process restarts because it is append-only Platform data, not mutable job-row history.
6. Add tests proving correct boundaries, idempotency, concurrency guards, audit payload safety, and rollback when audit persistence fails.
7. After implementation, run affected backend gates, the repository-wide `pnpm gate:all`, and a real HTTP + real worker + read-only DB closed loop on a runtime containing the new code.

### 1.2 不包含

- No new audit table, migration, outbox event, event-sourcing store, generic async-job audit framework, or additional `audit_trail_json` column.
- No change to the recalculation request/response contract, job status enum, cursor algorithm, lease duration, batch size, retry rules, or failure-reason semantics.
- No change to `AttendanceCalculator`, `PayrollFreezeGuard`, payroll facts, attendance days, period closure, payroll, or report behavior.
- No change to capability checks, object scope, actor/subject separation, idempotency scopes, or retry authorization.
- No change to `/system/audit`. It reads IAM `auth_events`, not Platform `audit_events`; adding a new business-audit query surface is outside this defect.
- No attempt to make all unrelated async jobs use `audit_events`; Reporting and Engagement remain out of scope.
- No rewrite of R29 historical text or evidence. Add a later closure record and preserve the original `AUD-R29-001` report.
- R29 is the authoritative open-item scope: `BUG-0225` remains closed; no other historical P0–P3 item is re-opened or re-tested as part of this change.

### 1.3 成功标准

1. A normal accepted and completed job has exactly two recalculation-domain audit events: `requested` then `completed`.
2. A request blocked immediately by current/future-month boundaries has exactly `requested` then `blocked`; no worker is dispatched.
3. Each durable worker failure/blocking path has one corresponding terminal event, with final status, counters, and fixed failure reason matching `attendance_recalculation_jobs`.
4. A failed/blocked job explicitly retried has one additional `retried` event; completion after retry has one `completed` event and no duplicate `requested` event.
5. Same-key HTTP replay, duplicate worker delivery, repeated GET polling, and internal bounded-batch continuation add no duplicate lifecycle events.
6. Every emitted event uses `aggregate_type=attendance_recalculation_job`, the exact job ID as `aggregate_id`, the original requester ID in metadata, and no prohibited/sensitive payload keys.
7. Injected audit-write failure leaves the corresponding state transition uncommitted while keeping existing committed attendance facts intact and recoverable.
8. Targeted PHPUnit, Pint, PHPStan, capability audit, architecture test, OpenAPI gates, and `pnpm gate:all` pass; real closed-loop evidence is recorded as PASS only after actual execution.

---

## 2. Current Understanding

### 2.1 当前实现方式

- Frontend `AttendanceClosingPanel.vue` submits `POST /v1/time/attendance/recalculate`, polls `GET /v1/time/attendance/recalculations/{id}` every 1.5 seconds while `QUEUED|RUNNING`, and offers explicit retry after `FAILED|BLOCKED`.
- `AttendanceClosingController::recalculate()` validates capability, payload, range scope, and wraps the command in `TimeIdempotentCommand`.
- `AttendanceRecalculationService::request()` creates one `attendance_recalculation_jobs` row. Historical months become `QUEUED`; current/future months become `BLOCKED` with null processable boundaries and explicit `not_processed_json`.
- `dispatchAfterCommit()` dispatches `RecalculateAttendanceJob` only after the durable request transaction commits. Dispatch exception changes a still-`QUEUED` job to `FAILED / DISPATCH_FAILED`.
- `RecalculateAttendanceJob::handle()` calls `run()`. A compare-and-set claim moves `QUEUED` or an expired `RUNNING` lease to `RUNNING`; each employment/date unit commits attendance facts and the cursor atomically.
- Completion is written either when `nextUnit()` becomes null inside the worker loop or when a bounded batch reaches `BATCH_SIZE` and a follow-up transaction sees no remaining unit. An unfinished bounded batch returns to `QUEUED` and dispatches the next worker delivery.
- `finishFailure()` persists `FAILED|BLOCKED`; `interrupted()` handles queue timeout/failure; `expireInterrupted()` turns expired `RUNNING` leases or unconfirmed queued dispatches into observable `FAILED` state during status/retry inspection.
- `retry()` rechecks the original requester identity, live capability/scope, established processing boundary, and open period before changing `FAILED|BLOCKED` back to `QUEUED`.
- `TimeIdempotentCommand` stores the HTTP result in `idempotency_keys`; replay returns the stored result without executing the operation again.
- The Time module already records close/reopen audit through `AuditRecorder`, but `AttendanceRecalculationService` does not inject or use that contract.

### 2.2 数据流 / 调用链

```text
AttendanceClosingPanel
  -> POST /v1/time/attendance/recalculate
  -> AttendanceClosingController::recalculate
  -> TimeIdempotentCommand
  -> idempotency_keys
  -> AttendanceRecalculationService::request
  -> attendance_recalculation_jobs
  -> after-commit dispatch
  -> RecalculateAttendanceJob
  -> AttendanceRecalculationService::run
  -> AttendanceCalculator::recalculate
  -> attendance_days + job cursor in one transaction
  -> COMPLETED | FAILED | BLOCKED

GET /v1/time/attendance/recalculations/{id}
  -> AttendanceClosingController::recalculation
  -> AttendanceRecalculationService::show
  -> expireInterrupted (state change only when a lease/deadline is already expired)

POST /v1/time/attendance/recalculations/{id}/retry
  -> TimeIdempotentCommand
  -> AttendanceRecalculationService::retry
  -> FAILED|BLOCKED -> QUEUED
  -> after-commit dispatch
```

### 2.3 已确认影响范围

| Area | Current behavior | Required impact |
| --- | --- | --- |
| `AttendanceRecalculationService` | Owns all job creation/state transitions; no audit dependency | Sole production change: inject recorder and append events at durable boundaries |
| `AttendanceRecalculationTest` | Verifies job state, cursor, idempotency, scope, lease, retry, and counters; does not assert `audit_events` | Add RED/GREEN lifecycle evidence and rollback tests |
| `audit_events` | Platform-owned append-only table; `AuditService` rejects prohibited keys and captures `request_id`/UTC time | Consume through existing `AuditRecorder`; no schema change |
| `attendance_recalculation_jobs` | Mutable current-state projection; no per-transition history | Keep unchanged as orchestration state |
| `idempotency_keys` | 24-hour replay receipt for one HTTP command | Keep unchanged; HTTP replay alone is not lifecycle audit |
| Frontend | Displays current job state; no audit view | No production change |
| Docs | R29 records zero audit rows and recommends three boundaries | Add data-model contract and later closure evidence |

### 2.3.1 State ownership, triggers and consumers

| State/data | Owner and writer | Trigger | Consumer |
| --- | --- | --- | --- |
| `attendance_recalculation_jobs.status`, cursor, counters, failure reason | Time / `AttendanceRecalculationService` | HTTP request, worker delivery, retry, status inspection | Time controller/panel, worker recovery, audit snapshot |
| `idempotency_keys` response receipt | Platform / `IdempotencyService` through `TimeIdempotentCommand` | Recalculate/retry HTTP command | Replay path and audit investigation |
| New lifecycle `audit_events` rows | Platform / `AuditRecorder` adapter | Each durable transition in the service | Auditors and read-only investigation; not `/system/audit` in this change |
| `attendance_days` facts | Time / calculator inside each unit transaction | Worker executes one employment/date unit | Attendance workspace, close/precheck and payroll inputs |

The actor is the authenticated management session for request/retry. Worker completion/failure is a system transition with the original requester retained in audit metadata; the employee subject remains the explicit/derived `employment_id`, never the actor's own employment.

### 2.4 需求与代码一致性说明

- The defect statement is accurate: a completed job currently has zero `audit_events` rows scoped to `attendance_recalculation_job`.
- The requirement names three boundaries ("受理、完成、失败/阻塞"), but the current state machine has more than one durable failure-entry point. Implementing only the completion line would leave the defect partially open.
- The existing orchestration row and idempotency receipt answer "current state" and "was this HTTP command replayed"; neither is an immutable transition history. They are complementary evidence, not substitutes for `audit_events`.
- `/system/audit` currently queries IAM `auth_events`, so it cannot be used to validate these Platform business events. Verification must inspect `audit_events` directly.

### 2.5 关键审计契约

All new events use:

- `aggregate_type`: `attendance_recalculation_job`
- `aggregate_id`: string form of the job integer ID
- `action`:
  - `time.attendance.recalculation.requested`
  - `time.attendance.recalculation.retried`
  - `time.attendance.recalculation.completed`
  - `time.attendance.recalculation.failed`
  - `time.attendance.recalculation.blocked`
- `actor_user_id`:
  - human request/initial-blocked/retry: current authenticated principal user ID;
  - machine-driven completion/failure/blocking: `null`, which the Platform writer records as `actor_type=SYSTEM`; the original requester remains in metadata as `requested_by` with `requested_auth_version`;
  - status inspection metadata includes `observed_by` separately and never replaces the original requester.
- `after_json`: final immutable snapshot of IDs/codes/dates/counters (`status`, `month`, `employment_id`, requested/processable ranges, cursor, counters, fixed failure reason, `not_processed`).
- `metadata_json`: `requested_by`, `requested_auth_version`, `trigger`, optional `actor_auth_version` or `observed_by`.

No audit event is written for `RUNNING` claim or per-unit progress.

### 2.6 需求/方案文档对照

| Source | Binding requirement | How this plan satisfies it |
| --- | --- | --- |
| `docs/testing/后台管理系统全量测试与缺陷审计报告.md` §R29 8 `AUD-R29-001` | A completed recalculation has no `audit_events`; add immutable evidence at acceptance, completion, and failure/blocking. | Steps 1–4 append the five lifecycle actions through `AuditRecorder`; Step 6 proves the real completion path. |
| `docs/01-architecture.md` Audit | `audit_events` is Platform-owned and append-only; modules use a Platform contract; audit carries actor/action/aggregate and correlation context. | Time injects `AuditRecorder`, never writes the model/table, and uses a single aggregate type plus bounded snapshots. |
| `docs/03-data-model.md` Time recalculation section | The job row is a bounded mutable orchestration record; the worker retains committed units; terminal state is observable and requires explicit retry. | The plan does not add columns or alter the state machine; it only records the existing durable transitions and preserves current retry/lease semantics. |
| `docs/07-operations.md` Audit convention | Changes and blocked requests are durable evidence, not merely application logs. | Requested/blocked/failed/completed/retried events are transactionally written to `audit_events`; polling and progress are deliberately excluded. |
| ADR-0011 Evidence | Audit must be append-only and transactionally associated with the business write. | `transitionWithAudit()` and the acceptance/completion paths keep the state mutation and audit append in one transaction; no second audit mechanism is introduced. |
| ADR-0024 P3 audit | Audit payloads must avoid sensitive values while retaining actor/evidence context. | Payloads contain IDs, dates, status, counters, fixed reasons and trigger codes; the RED tests include private-message/password/SQL assertions. |

This is a correction to an existing accepted observability contract, not an irreversible architectural choice. No new ADR is required; `docs/03-data-model.md` is updated as the normative data-model clarification.

---

## 3. Implementation Steps

### Step 1: Add RED coverage for requested, completed, and immediate-blocked boundaries

#### Target

- File: `backend/tests/Feature/Time/AttendanceRecalculationTest.php`
- Test class: `Tests\Feature\Time\AttendanceRecalculationTest`
- Functions: new audit-query helpers, success-path test, current/future-month boundary assertions
- Imports: `App\Shared\Observability\AuditRecorder`

#### Current Behavior

`AttendanceRecalculationTest` verifies jobs and attendance facts but never reads `audit_events`. A successful request and worker completion produce zero recalculation audit rows.

#### Change

- [ ] **Step 1.1:** Add the import used later by the rollback test:

```php
use App\Shared\Observability\AuditRecorder;
```

- [ ] **Step 1.2:** Add this test near the existing first HTTP/worker test:

```php
public function test_recalculation_audits_requested_and_completed_boundaries_once(): void
{
    Queue::fake();

    $response = $this->submit()->assertAccepted();
    $id = (int) $response->json('data.id');
    $this->assertSame(
        ['time.attendance.recalculation.requested'],
        $this->recalculationAuditActions($id),
    );

    $this->deliver($id);
    $this->deliver($id);

    $audits = $this->recalculationAudits($id);
    $this->assertSame([
        'time.attendance.recalculation.requested',
        'time.attendance.recalculation.completed',
    ], array_column($audits, 'action'));
    $this->assertSame(10, $audits[0]['actor_user_id']);
    $this->assertNull($audits[1]['actor_user_id']);
    $this->assertSame('USER', $audits[0]['actor_type']);
    $this->assertSame('SYSTEM', $audits[1]['actor_type']);
    $this->assertSame($response->json('request_id'), $audits[0]['request_id']);
    $this->assertSame('COMPLETED', $audits[1]['after']['status']);
    $this->assertSame(30, $audits[1]['after']['processed_units']);
    $this->assertSame(0, $audits[1]['after']['failed_units']);
    $this->assertSame(30, $audits[1]['after']['total_units']);
    $this->assertSame('WORKER', $audits[1]['metadata']['trigger']);
    $this->assertSame(10, $audits[1]['metadata']['requested_by']);
    $this->assertSame(7, $audits[1]['metadata']['requested_auth_version']);
}
```

- [ ] **Step 1.3:** Extend `test_midmonth_current_request_is_blocked_without_dispatch_or_facts()` after the existing `assertJob()` call:

```php
$id = (int) $response->json('data.id');
$audits = $this->recalculationAudits($id);
$this->assertSame([
    'time.attendance.recalculation.requested',
    'time.attendance.recalculation.blocked',
], array_column($audits, 'action'));
$this->assertSame('CURRENT_DAY_BOUNDARY_REQUIRED', $audits[1]['after']['failure_reason']);
$this->assertSame(['2026-12-01~2026-12-31'], $audits[1]['after']['not_processed']);
$this->assertSame('REQUEST_PRECONDITION', $audits[1]['metadata']['trigger']);
```

- [ ] **Step 1.4:** Extend `test_company_timezone_current_day_and_future_ranges_are_explicit()` for the future job:

```php
$futureId = (int) $future->json('data.id');
$futureAudits = $this->recalculationAudits($futureId);
$this->assertSame([
    'time.attendance.recalculation.requested',
    'time.attendance.recalculation.blocked',
], array_column($futureAudits, 'action'));
$this->assertSame('FUTURE_DATES', $futureAudits[1]['after']['failure_reason']);
$this->assertSame(['2027-01-01~2027-01-31'], $futureAudits[1]['after']['not_processed']);
```

- [ ] **Step 1.5:** Add these helpers before the existing `principal()` helper:

```php
/**
 * @return list<array{
 *   action:string,
 *   actor_user_id:int|null,
 *   actor_type:string,
 *   request_id:string|null,
 *   after:array<string,mixed>,
 *   metadata:array<string,mixed>
 * }>
 */
private function recalculationAudits(int $id): array
{
    $rows = DB::table('audit_events')
        ->where('aggregate_type', 'attendance_recalculation_job')
        ->where('aggregate_id', (string) $id)
        ->orderBy('id')
        ->get()
        ->map(static function (object $row): array {
            return [
                'action' => (string) $row->action,
                'actor_user_id' => $row->actor_user_id === null ? null : (int) $row->actor_user_id,
                'actor_type' => (string) $row->actor_type,
                'request_id' => $row->request_id === null ? null : (string) $row->request_id,
                'after' => (array) json_decode((string) $row->after_json, true, flags: JSON_THROW_ON_ERROR),
                'metadata' => (array) json_decode((string) $row->metadata_json, true, flags: JSON_THROW_ON_ERROR),
            ];
        })
        ->all();

    return array_values($rows);
}

/** @return list<string> */
private function recalculationAuditActions(int $id): array
{
    return array_map(
        static fn (array $event): string => (string) $event['action'],
        $this->recalculationAudits($id),
    );
}
```

#### Reason

This creates a failing, user-visible expression of the defect at the two normal lifecycle boundaries. The test asserts exact actions and final snapshot fields rather than merely `audit_events > 0`, preventing a partial fix that records only acceptance.

#### Risk

The test must filter by `aggregate_type` and job ID because `TimeTestCase` synchronizes the IAM catalog and can produce unrelated audit rows. It must not assert a global audit count.

#### Verification

```powershell
cd backend
..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Time/AttendanceRecalculationTest.php --filter='test_recalculation_audits_requested_and_completed_boundaries_once|test_midmonth_current_request_is_blocked_without_dispatch_or_facts|test_company_timezone_current_day_and_future_ranges_are_explicit'
```

Expected RED: assertions fail because `recalculationAudits()` returns `[]`; failures must not be caused by missing fixtures, authorization, queue, or database errors.

---

### Step 2: Add audit plumbing, request event, and completion event

#### Target

- File: `backend/app/Modules/Time/Services/AttendanceRecalculationService.php`
- Class: `App\Modules\Time\Services\AttendanceRecalculationService`
- Constructor, constants, `request()`, `complete()`, `recordAudit()`, `auditSnapshot()`

#### Current Behavior

The service has no `AuditRecorder`; `request()` only creates a job, and both completion sites only save job state.

#### Change

- [ ] **Step 2.1:** Add imports and constants:

```php
use App\Shared\Observability\AuditRecorder;

final class AttendanceRecalculationService
{
    private const AUDIT_AGGREGATE_TYPE = 'attendance_recalculation_job';

    private const AUDIT_REQUESTED = 'time.attendance.recalculation.requested';

    private const AUDIT_RETRIED = 'time.attendance.recalculation.retried';

    private const AUDIT_COMPLETED = 'time.attendance.recalculation.completed';

    private const AUDIT_FAILED = 'time.attendance.recalculation.failed';

    private const AUDIT_BLOCKED = 'time.attendance.recalculation.blocked';
```

- [ ] **Step 2.2:** Append the audit dependency to the constructor:

```php
        private readonly PayrollFreezeGuard $freezeGuard,
        private readonly AuditRecorder $audit,
    ) {}
```

- [ ] **Step 2.3:** Replace the end of `request()` with:

```php
        $this->recordAudit($principal->userId(), self::AUDIT_REQUESTED, $job, [
            'trigger' => 'REQUEST',
            'actor_auth_version' => $principal->authVersion(),
        ]);

        if ($initialReason !== null) {
            $this->recordAudit($principal->userId(), self::AUDIT_BLOCKED, $job, [
                'trigger' => 'REQUEST_PRECONDITION',
                'actor_auth_version' => $principal->authVersion(),
            ]);
        } else {
            $this->dispatchAfterCommit((int) $job->id);
        }

        return $this->payload($job);
```

- [ ] **Step 2.4:** Add a single completion helper and use it at both completion sites:

```php
private function complete(AttendanceRecalculationJob $job, string $trigger): void
{
    $job->forceFill([
        'status' => 'COMPLETED',
        'claim_token' => null,
        'claim_delivery_id' => null,
        'lease_expires_at' => null,
        'failure_reason' => null,
        'updated_at' => $this->clock->now()->utc(),
    ])->save();

    $this->recordAudit(null, self::AUDIT_COMPLETED, $job, [
        'trigger' => $trigger,
    ]);
}
```

Replace the completion save in the worker transaction with:

```php
$this->complete($job, 'WORKER');
```

Replace the completed branch of the bounded-batch follow-up transaction with:

```php
if ($done) {
    $this->complete($job, 'WORKER_BATCH');
} else {
    $job->forceFill([
        'status' => 'QUEUED',
        'claim_token' => null,
        'claim_delivery_id' => null,
        'lease_expires_at' => null,
        'updated_at' => $this->clock->now()->utc(),
    ])->save();
    $this->dispatchAfterCommit($jobId);
}
```

- [ ] **Step 2.5:** Add the audit serializer and writer:

```php
/** @return array<string,mixed> */
private function auditSnapshot(AttendanceRecalculationJob $job): array
{
    return [
        'status' => (string) $job->status,
        'month' => (string) $job->month,
        'employment_id' => $job->employment_id,
        'requested_from' => $job->requested_from->toDateString(),
        'requested_to' => $job->requested_to->toDateString(),
        'processable_from' => $job->processable_from?->toDateString(),
        'processable_to' => $job->processable_to?->toDateString(),
        'cursor_date' => $job->cursor_date?->toDateString(),
        'cursor_employment_id' => (int) $job->cursor_employment_id,
        'processed_units' => (int) $job->processed_units,
        'failed_units' => (int) $job->failed_units,
        'total_units' => (int) $job->total_units,
        'failure_reason' => $job->failure_reason === null ? null : (string) $job->failure_reason,
        'not_processed' => array_values((array) ($job->not_processed_json ?? [])),
    ];
}

/** @param array<string,mixed> $metadata */
private function recordAudit(
    ?int $actorUserId,
    string $action,
    AttendanceRecalculationJob $job,
    array $metadata,
): void {
    $this->audit->record(
        actorUserId: $actorUserId,
        action: $action,
        aggregateType: self::AUDIT_AGGREGATE_TYPE,
        aggregateId: (int) $job->id,
        after: $this->auditSnapshot($job),
        metadata: [
            'requested_by' => (int) $job->requested_by,
            'requested_auth_version' => (int) $job->requested_auth_version,
            ...$metadata,
        ],
    );
}
```

#### Reason

This uses the existing Platform append-only port and writes at the exact boundary where the job row becomes durable. The explicit final snapshot lets an auditor reconstruct the request and terminal outcome without joining the mutable job or 24-hour idempotency receipt.

#### Risk

- `request()` executes inside `TimeIdempotentCommand`'s transaction; both requested/initial-blocked events therefore roll back with the job if audit persistence fails.
- `complete()` executes inside the already locked worker transaction. A completion audit failure aborts only that final state transition, leaving committed attendance units intact for recovery.
- Do not audit the internal `QUEUED` continuation branch.

#### Verification

```powershell
cd backend
..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Time/AttendanceRecalculationTest.php --filter='test_recalculation_audits_requested_and_completed_boundaries_once|test_midmonth_current_request_is_blocked_without_dispatch_or_facts|test_company_timezone_current_day_and_future_ranges_are_explicit|test_http_dispatches_the_real_worker_and_duplicate_delivery_preserves_hash_and_rule'
```

Expected GREEN for Step 1 tests and no regression in the normal worker path.

---

### Step 3: Audit every durable failure/blocking transition with conditional updates

#### Target

- File: `backend/app/Modules/Time/Services/AttendanceRecalculationService.php`
- Methods: `finishFailure()`, `interrupted()`, `expireInterrupted()`, `dispatchAfterCommit()`, new `transitionWithAudit()`
- File: `backend/tests/Feature/Time/AttendanceRecalculationTest.php`
- Existing tests: frozen period, capability/scope revocation, business exception, stale queue, dispatch failure, worker failure hook, closed-mid-run

#### Current Behavior

Failure paths execute unconditional Eloquent updates or conditional SQL updates without audit. Concurrent duplicate deliveries and repeated status inspections rely only on WHERE predicates to avoid duplicate state changes.

#### Change

- [ ] **Step 3.1:** Add a transition helper that conditionally updates one row and emits audit only when exactly one row changed:

```php
/**
 * @param  \Closure(\Illuminate\Database\Eloquent\Builder<AttendanceRecalculationJob>): void  $scope
 * @param  array<string,mixed>  $attributes
 * @param  array<string,mixed>  $metadata
 */
private function transitionWithAudit(
    int $jobId,
    \Closure $scope,
    array $attributes,
    string $action,
    ?int $actorUserId,
    array $metadata,
): bool {
    return DB::transaction(function () use ($jobId, $scope, $attributes, $action, $actorUserId, $metadata): bool {
        $query = AttendanceRecalculationJob::query()->whereKey($jobId);
        $scope($query);
        $changed = $query->update($attributes);

        if ($changed !== 1) {
            return false;
        }

        $job = AttendanceRecalculationJob::query()->whereKey($jobId)->firstOrFail();
        $this->recordAudit($actorUserId, $action, $job, $metadata);

        return true;
    });
}
```

- [ ] **Step 3.2:** Replace `finishFailure()` with conditional transition + audit:

```php
private function finishFailure(
    int $id,
    string $status,
    string $reason,
    ?string $token = null,
): void {
    $action = $status === 'BLOCKED' ? self::AUDIT_BLOCKED : self::AUDIT_FAILED;

    $this->transitionWithAudit(
        jobId: $id,
        scope: static function (\Illuminate\Database\Eloquent\Builder $query) use ($token): void {
            if ($token !== null) {
                $query->where('status', 'RUNNING')->where('claim_token', $token);
            } else {
                $query->whereIn('status', ['FAILED', 'BLOCKED']);
            }
        },
        attributes: [
            'status' => $status,
            'failure_reason' => $reason,
            'failed_units' => DB::raw('failed_units + 1'),
            'claim_token' => null,
            'claim_delivery_id' => null,
            'lease_expires_at' => null,
            'updated_at' => $this->clock->now()->utc(),
        ],
        action: $action,
        actorUserId: null,
        metadata: ['trigger' => $token === null ? 'RETRY_PRECONDITION' : 'WORKER'],
    );
}
```

- [ ] **Step 3.3:** Replace `interrupted()` with:

```php
public function interrupted(int $jobId, string $deliveryId): void
{
    $this->transitionWithAudit(
        jobId: $jobId,
        scope: static function (\Illuminate\Database\Eloquent\Builder $query) use ($deliveryId): void {
            $query->where('status', 'RUNNING')->where('claim_delivery_id', $deliveryId);
        },
        attributes: [
            'status' => 'FAILED',
            'failure_reason' => 'WORKER_INTERRUPTED',
            'claim_token' => null,
            'claim_delivery_id' => null,
            'lease_expires_at' => null,
            'updated_at' => $this->clock->now()->utc(),
        ],
        action: self::AUDIT_FAILED,
        actorUserId: null,
        metadata: ['trigger' => 'WORKER_FAILURE_HOOK'],
    );
}
```

- [ ] **Step 3.4:** Replace both updates inside `expireInterrupted()` with:

```php
private function expireInterrupted(AttendanceRecalculationJob $job, int $observedBy): void
{
    $now = $this->clock->now()->utc();

    $this->transitionWithAudit(
        jobId: (int) $job->id,
        scope: static function (\Illuminate\Database\Eloquent\Builder $query) use ($now): void {
            $query->where('status', 'RUNNING')->where('lease_expires_at', '<=', $now);
        },
        attributes: [
            'status' => 'FAILED',
            'failure_reason' => 'WORKER_INTERRUPTED',
            'claim_token' => null,
            'claim_delivery_id' => null,
            'lease_expires_at' => null,
            'updated_at' => $now,
        ],
        action: self::AUDIT_FAILED,
        actorUserId: null,
        metadata: ['trigger' => 'LEASE_EXPIRED', 'observed_by' => $observedBy],
    );

    $this->transitionWithAudit(
        jobId: (int) $job->id,
        scope: static function (\Illuminate\Database\Eloquent\Builder $query) use ($now): void {
            $query->where('status', 'QUEUED')
                ->where('updated_at', '<=', $now->subSeconds(self::DISPATCH_DEADLINE_SECONDS));
        },
        attributes: [
            'status' => 'FAILED',
            'failure_reason' => 'DISPATCH_UNCONFIRMED',
            'updated_at' => $now,
        ],
        action: self::AUDIT_FAILED,
        actorUserId: null,
        metadata: ['trigger' => 'DISPATCH_UNCONFIRMED', 'observed_by' => $observedBy],
    );

    $job->refresh();
}
```

Update both calls to pass the authenticated observer:

```php
$this->expireInterrupted($job, $principal->userId());
```

- [ ] **Step 3.5:** Change the dispatch catch block to transition + audit inside a new transaction:

```php
            } catch (Throwable $exception) {
                report($exception);
                $this->transitionWithAudit(
                    jobId: $jobId,
                    scope: static fn (\Illuminate\Database\Eloquent\Builder $query) => $query->where('status', 'QUEUED'),
                    attributes: [
                        'status' => 'FAILED',
                        'failure_reason' => 'DISPATCH_FAILED',
                        'updated_at' => $this->clock->now()->utc(),
                    ],
                    action: self::AUDIT_FAILED,
                    actorUserId: null,
                    metadata: ['trigger' => 'DISPATCH_FAILED'],
                );
            }
```

- [ ] **Step 3.6:** Extend existing tests with exact assertions:

```php
// test_frozen_payroll_period_blocks_before_first_unit
$audits = $this->recalculationAudits($id);
$this->assertSame([
    'time.attendance.recalculation.requested',
    'time.attendance.recalculation.blocked',
], array_column($audits, 'action'));
$this->assertSame('LEAVE_PERIOD_FROZEN', $audits[1]['after']['failure_reason']);
$this->assertSame(0, $audits[1]['after']['processed_units']);
```

```php
// test_capability_revoked_between_units_preserves_committed_progress
$audits = $this->recalculationAudits($id);
$this->assertSame([
    'time.attendance.recalculation.requested',
    'time.attendance.recalculation.blocked',
], array_column($audits, 'action'));
$this->assertSame('CAPABILITY_REVOKED', $audits[1]['after']['failure_reason']);
$this->assertSame(1, $audits[1]['after']['processed_units']);
```

```php
// test_scope_revoked_between_units_preserves_committed_progress
$audits = $this->recalculationAudits($id);
$this->assertSame('SCOPE_REVOKED', $audits[1]['after']['failure_reason']);
$this->assertSame(1, $audits[1]['after']['processed_units']);
```

```php
// test_fact_and_cursor_commit_atomically_and_retry_does_not_redo_committed_units
$failedAudit = $this->recalculationAudits($id)[1];
$this->assertSame('time.attendance.recalculation.failed', $failedAudit['action']);
$this->assertSame('RECALCULATION_FAILED', $failedAudit['after']['failure_reason']);
$this->assertSame(1, $failedAudit['after']['processed_units']);
$serialized = json_encode($failedAudit['after'], JSON_THROW_ON_ERROR)
    .json_encode($failedAudit['metadata'], JSON_THROW_ON_ERROR);
$this->assertStringNotContainsString('SQLSTATE', $serialized);
$this->assertStringNotContainsString('password', $serialized);
$this->assertStringNotContainsString('private-file', $serialized);
```

```php
// test_stale_queued_job_becomes_observable_dispatch_failure_and_can_retry
$this->assertSame([
    'time.attendance.recalculation.requested',
    'time.attendance.recalculation.failed',
], $this->recalculationAuditActions($id));
$this->assertSame('DISPATCH_UNCONFIRMED', $this->recalculationAudits($id)[1]['metadata']['trigger']);
$this->getJson('/v1/time/attendance/recalculations/'.$id)->assertOk();
$this->assertCount(2, $this->recalculationAudits($id));
```

```php
// test_dispatch_failure_survives_command_commit_and_explicit_retry_dispatches_once
$this->assertSame([
    'time.attendance.recalculation.requested',
    'time.attendance.recalculation.failed',
], $this->recalculationAuditActions($id));
$this->assertSame('DISPATCH_FAILED', $this->recalculationAudits($id)[1]['after']['failure_reason']);
```

```php
// test_expired_worker_lease_and_failed_hook_allow_retry
$this->assertSame([
    'time.attendance.recalculation.requested',
    'time.attendance.recalculation.failed',
], $this->recalculationAuditActions($id2));
$this->assertSame('WORKER_INTERRUPTED', $this->recalculationAudits($id2)[1]['after']['failure_reason']);
```

```php
// test_closed_midrun_preserves_progress_and_retry_remains_blocked
$this->assertSame([
    'time.attendance.recalculation.requested',
    'time.attendance.recalculation.blocked',
], $this->recalculationAuditActions($id));
$this->assertSame('PERIOD_CLOSED', $this->recalculationAudits($id)[1]['after']['failure_reason']);
```

#### Reason

`transitionWithAudit()` uses the affected-row count as the concurrency arbiter and writes the event in the same transaction. It avoids a read-then-write race and prevents duplicate audit under duplicate worker delivery or repeated status polling. The payload remains a bounded snapshot of codes and IDs; the private exception test proves no raw exception detail leaks.

#### Risk

- `DB::transaction()` may nest inside `TimeIdempotentCommand`; a later thrown conflict must roll back both row change and audit. This is intentional.
- `expireInterrupted()` keeps its existing semantics: lease expiry and unconfirmed dispatch do not increment `failed_units`.
- If a worker already claimed the job, a dispatch-failure transition updates zero rows and emits no false failure event.
- `expireInterrupted()` signature change is internal; update both `show()` and `retry()` call sites.

#### Verification

```powershell
cd backend
..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Time/AttendanceRecalculationTest.php --filter='test_frozen_payroll_period_blocks_before_first_unit|test_capability_revoked_between_units_preserves_committed_progress|test_scope_revoked_between_units_preserves_committed_progress|test_fact_and_cursor_commit_atomically_and_retry_does_not_redo_committed_units|test_stale_queued_job_becomes_observable_dispatch_failure_and_can_retry|test_dispatch_failure_survives_command_commit_and_explicit_retry_dispatches_once|test_expired_worker_lease_and_failed_hook_allow_retry|test_closed_midrun_preserves_progress_and_retry_remains_blocked'
```

Expected GREEN with one terminal event per durable transition and no additional event on duplicate GET.

---

### Step 4: Audit explicit retry and prove idempotency/noise boundaries

#### Target

- File: `backend/app/Modules/Time/Services/AttendanceRecalculationService.php`
- Method: `retry()`
- File: `backend/tests/Feature/Time/AttendanceRecalculationTest.php`
- Tests: same-key replay, large bounded batch, duplicate delivery, retry sequence, audit failure rollback

#### Current Behavior

`retry()` changes `FAILED|BLOCKED` to `QUEUED` with one conditional SQL update. Same-key HTTP replay returns stored output; duplicate worker delivery and large batches intentionally re-enter `QUEUED`/`RUNNING` without being new business requests.

#### Change

- [ ] **Step 4.1:** Replace the retry status update block with a locked transition and audit:

```php
$retried = DB::transaction(function () use ($jobId, $principal): ?AttendanceRecalculationJob {
    $job = AttendanceRecalculationJob::query()->whereKey($jobId)->lockForUpdate()->first();

    if ($job === null || ! in_array((string) $job->status, ['FAILED', 'BLOCKED'], true)) {
        return null;
    }

    $job->forceFill([
        'status' => 'QUEUED',
        'failure_reason' => null,
        'claim_token' => null,
        'claim_delivery_id' => null,
        'lease_expires_at' => null,
        'updated_at' => $this->clock->now()->utc(),
    ])->save();

    $this->recordAudit($principal->userId(), self::AUDIT_RETRIED, $job, [
        'trigger' => 'RETRY',
        'actor_auth_version' => $principal->authVersion(),
    ]);

    return $job;
});

if ($retried === null) {
    throw new ConflictException(
        'Only a failed or blocked recalculation can be retried.',
        ['reason' => 'ATTENDANCE_RECALCULATION_NOT_RETRYABLE'],
    );
}

$this->dispatchAfterCommit($jobId);

return $this->payload($retried);
```

- [ ] **Step 4.2:** Extend `test_same_key_replays_one_job_changed_payload_conflicts_and_missing_key_is_rejected()`:

```php
$id = (int) $first->json('data.id');
$this->assertSame(
    ['time.attendance.recalculation.requested'],
    $this->recalculationAuditActions($id),
);
```

Place this after the replay and mismatch calls so it proves the replay did not append another event.

- [ ] **Step 4.3:** Extend `test_large_month_uses_bounded_batches_and_date_employment_cursor()`:

```php
$this->assertSame(
    ['time.attendance.recalculation.requested'],
    $this->recalculationAuditActions($id),
);
```

Place after the first `deliver($id)` and before the second `deliver($id)`. After the second delivery assert exactly:

```php
$this->assertSame([
    'time.attendance.recalculation.requested',
    'time.attendance.recalculation.completed',
], $this->recalculationAuditActions($id));
```

- [ ] **Step 4.4:** Extend `test_duplicate_delivery_cannot_claim_an_active_worker()` with:

```php
$this->assertSame([
    'time.attendance.recalculation.requested',
    'time.attendance.recalculation.completed',
], $this->recalculationAuditActions($id));
```

- [ ] **Step 4.5:** Extend the retry flow in `test_fact_and_cursor_commit_atomically_and_retry_does_not_redo_committed_units()`:

```php
$this->retry($id)->assertAccepted();
$this->assertSame([
    'time.attendance.recalculation.requested',
    'time.attendance.recalculation.failed',
    'time.attendance.recalculation.retried',
], $this->recalculationAuditActions($id));
$this->deliver($id);
$retriedAudits = $this->recalculationAudits($id);
$this->assertSame([
    'time.attendance.recalculation.requested',
    'time.attendance.recalculation.failed',
    'time.attendance.recalculation.retried',
    'time.attendance.recalculation.completed',
], array_column($retriedAudits, 'action'));
$this->assertSame(1, $retriedAudits[3]['after']['failed_units']);
$this->assertSame('RETRY', $retriedAudits[2]['metadata']['trigger']);
$this->assertSame(10, $retriedAudits[2]['actor_user_id']);
```

- [ ] **Step 4.6:** Add a test proving a rejected retry does not persist an audit side effect:

```php
public function test_rejected_retry_does_not_append_recalculation_audit(): void
{
    Queue::fake();
    $id = (int) $this->submit()->assertAccepted()->json('data.id');
    $this->deliver($id);

    $before = $this->recalculationAuditActions($id);
    $this->retry($id)->assertConflict()->assertJsonPath('data.reason', 'ATTENDANCE_RECALCULATION_NOT_RETRYABLE');

    $this->assertSame($before, $this->recalculationAuditActions($id));
}
```

Also extend `test_disabled_requester_and_changed_auth_version_block_without_renewing_original_identity()` after the second rejected retry:

```php
$this->assertSame([
    'time.attendance.recalculation.requested',
    'time.attendance.recalculation.blocked',
], $this->recalculationAuditActions($id));
```

This is required because `finishFailure()` may update `failed_units` in the retry transaction before the identity conflict is thrown; the enclosing `TimeIdempotentCommand` transaction must roll back both that counter change and its attempted audit.

- [ ] **Step 4.7:** Add an acceptance audit-failure test proving the request write and idempotency reservation roll back together:

```php
public function test_audit_failure_rolls_back_request_and_idempotency_reservation(): void
{
    Queue::fake();
    $inner = $this->app->make(AuditRecorder::class);
    $failing = new FailingRecalculationAuditRecorder($inner);
    $this->app->instance(AuditRecorder::class, $failing);
    $failing->fail = true;

    $this->submit(key: 'audit-request-rollback')->assertStatus(500);

    $this->assertDatabaseCount('attendance_recalculation_jobs', 0);
    $this->assertDatabaseCount('idempotency_keys', 0);
    $failing->fail = false;
}
```

- [ ] **Step 4.8:** Add a persistent-audit-failure test proving completion state rolls back without losing committed job progress:

```php
public function test_audit_failure_rolls_back_completion_but_preserves_committed_progress(): void
{
    Queue::fake();
    $id = (int) $this->submit()->assertAccepted()->json('data.id');
    $inner = $this->app->make(AuditRecorder::class);
    $failing = new FailingRecalculationAuditRecorder($inner);
    $this->app->instance(AuditRecorder::class, $failing);

    $failing->fail = true;

    try {
        $this->deliver($id);
        $this->fail('Expected audit persistence to abort the terminal transition.');
    } catch (RuntimeException $exception) {
        $this->assertSame('Synthetic audit failure.', $exception->getMessage());
    }

    $this->assertJob($id, 'RUNNING', 30);
    $this->assertSame(
        ['time.attendance.recalculation.requested'],
        $this->recalculationAuditActions($id),
    );

    $failing->fail = false;
    $this->clock->advanceSeconds(181);
    $this->deliver($id);

    $this->assertJob($id, 'COMPLETED', 30);
    $this->assertSame([
        'time.attendance.recalculation.requested',
        'time.attendance.recalculation.completed',
    ], $this->recalculationAuditActions($id));
}
```

- [ ] **Step 4.9:** Add the test double after `RecalculationBindings` in the same file:

```php
final class FailingRecalculationAuditRecorder implements AuditRecorder
{
    public bool $fail = false;

    public function __construct(private readonly AuditRecorder $inner) {}

    public function record(
        ?int $actorUserId,
        string $action,
        string $aggregateType,
        int|string $aggregateId,
        array $before = [],
        array $after = [],
        array $metadata = [],
    ): void {
        if ($this->fail) {
            throw new RuntimeException('Synthetic audit failure.');
        }

        $this->inner->record($actorUserId, $action, $aggregateType, $aggregateId, $before, $after, $metadata);
    }
}
```

#### Reason

`retried` is a durable lifecycle boundary introduced by an explicit authorized human command. Same-key replay, repeated delivery, internal batching, and rejected retries must remain silent or the fix would create noisy, misleading audit history. The failure test proves audit persistence participates in the state transaction rather than being a best-effort side effect.

#### Risk

- Replacing a conditional update with a row lock must retain the same conflict response for a non-retryable job.
- The retry audit actor is the current authenticated management actor; `requested_by` remains the original requester in metadata.
- The audit failure test intentionally lets the worker's completion-audit exception propagate after its failure-audit retry also fails. It must not be rewritten as a PASS if the observed state is `FAILED` instead of recoverable `RUNNING`; that would expose an incorrect exception path and require a Plan Adjustment.

#### Verification

```powershell
cd backend
..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Time/AttendanceRecalculationTest.php --filter='test_same_key_replays_one_job_changed_payload_conflicts_and_missing_key_is_rejected|test_large_month_uses_bounded_batches_and_date_employment_cursor|test_duplicate_delivery_cannot_claim_an_active_worker|test_fact_and_cursor_commit_atomically_and_retry_does_not_redo_committed_units|test_rejected_retry_does_not_append_recalculation_audit|test_audit_failure_rolls_back_request_and_idempotency_reservation|test_audit_failure_rolls_back_completion_but_preserves_committed_progress'
```

Expected GREEN with exact action sequences and no duplicate events.

---

### Step 5: Document the immutable audit contract

#### Target

- File: `docs/03-data-model.md`
- Section: `## Time attendance recalculation jobs`

#### Current Behavior

The section describes the mutable job projection and its recovery semantics but does not state where immutable lifecycle evidence lives.

#### Change

- [ ] **Step 5.1:** Append this paragraph to the recalculation-job section:

```markdown
The job row is the mutable orchestration projection, not the immutable history. Time appends the following evidence to Platform `audit_events` through the shared `AuditRecorder`: `time.attendance.recalculation.requested` when a job is accepted, `time.attendance.recalculation.retried` when an explicit authorized retry is accepted, and exactly one terminal `time.attendance.recalculation.completed`, `.failed`, or `.blocked` event at the corresponding durable boundary. Each audit event uses aggregate type `attendance_recalculation_job`, the job ID, the original requester and authorization version in metadata, and a bounded snapshot containing the requested/processable ranges, status, cursor, counters, fixed failure reason and `not_processed` ranges. Audit writes share the state-transition transaction; an audit failure must roll back that transition. Status polling, queue redelivery, internal bounded-batch continuation and per-unit cursor progress do not append lifecycle events.
```

- [ ] **Step 5.2:** Do not change the existing state list, lease/cursor rules, or recovery paragraph.

#### Reason

The data-model document must distinguish the mutable job projection, 24-hour idempotency receipt, and permanent lifecycle evidence so future code does not reintroduce a JSON history column or treat the job row as an audit replacement.

#### Risk

Documentation must not imply that `/system/audit` reads `audit_events`, or that recalculation affects immutable monthly payroll facts at this boundary.

#### Verification

Review that every action name, aggregate type, transaction requirement, and excluded event matches the implemented constants and tests.

---

### Step 6: Run a real closed loop and close AUD-R29-001 with truthful evidence

#### Target

- New directory: `docs/testing/evidence/R30_20261228_attendance-recalculation-audit/`
- New script: `run-attendance-recalc-audit.cjs`
- New helper files: `tools/audit-common.cjs`, `tools/http-client.cjs`, `tools/mcp-session.cjs`, `tools/runtime-baseline.cjs`
- New result: `attendance-recalc-audit.json`
- New gate log: `gate-all.log`
- File: `docs/testing/后台管理系统全量测试与缺陷审计报告.md`

#### Current Behavior

R29 evidence records a completed job with `auditEvents: 0`. That evidence is historical and must remain unchanged. The current backend container predates this fix and cannot prove closure.

#### Change

- [ ] **Step 6.1:** Rebuild and restart all PHP services so app, worker, and scheduler execute the new code:

```powershell
docker compose -f deploy/compose/docker-compose.yml build php-app php-worker php-scheduler
docker compose -f deploy/compose/docker-compose.yml up -d php-app php-worker php-scheduler nginx
```

Before running HTTP evidence, execute the repository parity check and record the modified service file checksum from all three PHP services. If the container file checksum does not match the workspace file, record `BLOCKED`; do not run the real closed loop against stale code.

```powershell
& 'C:\Program Files\Git\bin\bash.exe' deploy/scripts/verify_php_code_parity.sh
$workspaceHash = (Get-FileHash 'backend/app/Modules/Time/Services/AttendanceRecalculationService.php' -Algorithm SHA256).Hash.ToLowerInvariant()
foreach ($service in @('php-app','php-worker','php-scheduler')) {
    $container = (& docker compose -f deploy/compose/docker-compose.yml ps -q $service).Trim()
    if ([string]::IsNullOrWhiteSpace($container)) { throw "Missing running container for $service" }
    $containerHash = (& docker exec $container sha256sum /var/www/html/backend/app/Modules/Time/Services/AttendanceRecalculationService.php).Split()[0].ToLowerInvariant()
    if ($containerHash -ne $workspaceHash) { throw "$service runs stale AttendanceRecalculationService.php" }
}
```

- [ ] **Step 6.2:** Copy the four R29 read-only helpers into the new evidence directory without modifying the R29 directory. Replace their R29 hardcoded run label and commit gate with a new `R30_20261228_attendance-recalculation-audit` identity check: require `/v1/meta.environment=local`, record the metadata commit, and rely on the Step 6.1 workspace/container SHA-256 check for code identity. Do not require `/v1/meta.commit` to equal a new commit, because this workspace may be built without creating a commit.

Add a real evidence script that performs one synthetic admin login, one `POST /v1/time/attendance/recalculate` for `2026-11` and employment `2`, polls the real job to terminal state, then reads job, idempotency, and `audit_events` through read-only SQL. The script must assert:

Before the request, read `attendance_period_closures` and the employment fixture. If `2026-11` is `CLOSED` or employment `2` is not active on the requested range, record `BLOCKED` with the precondition and do not POST or create a job. Do not reopen, close, or edit a period to manufacture a positive sample.

```javascript
const actions = db.rows(`SELECT action,actor_user_id,request_id,after_json,metadata_json FROM audit_events WHERE aggregate_type='attendance_recalculation_job' AND aggregate_id=${jobId} ORDER BY id`)
const checks = [
  assertion('requestAccepted', created.status, 202),
  assertion('terminalStatus', String(job.status), 'COMPLETED'),
  assertion('processedUnits', Number(job.processedUnits), Number(job.totalUnits), (actual, expected) => actual > 0 && actual === expected),
  assertion('failedUnits', Number(job.failedUnits), 0),
  assertion('auditCount', actions.length, 2),
  assertion('requestedAction', actions[0]?.action, 'time.attendance.recalculation.requested'),
  assertion('completedAction', actions[1]?.action, 'time.attendance.recalculation.completed'),
  assertion('requestedRequestId', actions[0]?.request_id, created.reqId),
  assertion('completedActorType', actions[1]?.actor_user_id, null),
  assertion('completedStatus', JSON.parse(actions[1]?.after_json || '{}').status, 'COMPLETED'),
  assertion('requestedBy', JSON.parse(actions[1]?.metadata_json || '{}').requested_by, 1),
]
```

The script must also assert that the terminal audit `processed_units` equals the job counter, the idempotency receipt exists, and no sensitive/private exception text is present. It must not print or store credentials, cookies, CSRF tokens, or real personal data.

- [ ] **Step 6.3:** Save the real JSON result and a human-readable command log under the new evidence directory. If the real stack, identity, worker, or source-parity precondition is unavailable, record `BLOCKED`/`NOT RUN` in the report and leave `AUD-R29-001` open.

- [ ] **Step 6.4:** Run the repository-wide gate from the repository root and save the log:

```powershell
pnpm gate:all
```

Expected: exit code `0`. This proves engineering regression only; the real HTTP + worker + DB evidence is still required for defect closure.

The same gate can be reproduced in the repository's prescribed order if a focused diagnosis is needed:

```powershell
cd backend
..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit
..\.tools\php\php.exe vendor/bin/pint --test
..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
..\.tools\php\php.exe artisan capability:audit
..\.tools\php\php.exe artisan arch:test
cd ..
node deploy/scripts/openapi-lint.mjs
pnpm openapi:validate
```

`pnpm gate:all` remains the authoritative aggregate result; the individual commands are diagnostic and must not replace it.

- [ ] **Step 6.5:** Add a new closure section to the top-level audit report without rewriting R29. Record:

```markdown
### AUD-R29-001 — CLOSED

- Code baseline/worktree identity and exact changed files.
- Backend image/container source parity for `AttendanceRecalculationService.php`.
- Real request ID, job ID, terminal counters, idempotency receipt presence, and direct read-only `audit_events` evidence.
- Exact audit actions `requested` and `completed`, with aggregate ID and bounded payload fields.
- Targeted PHPUnit, PHPStan, Pint, capability/arch, OpenAPI, and `pnpm gate:all` outcomes.
- Any unexecuted paths as `NOT RUN` or `BLOCKED`; no inferred PASS.
- Statement that the system-wide acceptance status is unchanged and unrelated coverage gaps remain open.
```

- [ ] **Step 6.6:** Update this plan's `Changed Files Tracking` and `Execution Log` with actual files and command outcomes.

#### Reason

The defect is evidence-driven. Unit tests prove domain behavior, but closure needs the same real loop that exposed the defect: real HTTP request, real worker processing, real terminal state, and direct database audit rows from a runtime that actually contains the new code.

#### Risk

- Do not reuse R29 `attendance-recalc.json` `auditEvents: 0` as post-fix evidence.
- Do not claim `/system/audit` shows the new event; it reads a different table.
- If the backend image is not rebuilt, the evidence is false even if local PHPUnit passes.
- If only a subset of gates is executed, list exact commands and mark the rest `NOT RUN`; never convert them to PASS.

#### Verification

The evidence JSON parses, its assertions are all true, and the report closure references commands and rows that can be re-run. `AUD-R29-001` remains open if any real-loop prerequisite fails.

---

## 4. Changed Files Tracking

| File | Action | Reason |
| --- | --- | --- |
| `docs/plans/2026-12-28-attendance-recalculation-audit-closure-implementation-plan.md` | Add | Formalize scope, TDD steps, risks, tracking, execution log, and verification gates |
| `backend/tests/Feature/Time/AttendanceRecalculationTest.php` | Modify | Add RED/GREEN evidence for all lifecycle boundaries, idempotency, concurrency, payload safety, and audit rollback |
| `backend/app/Modules/Time/Services/AttendanceRecalculationService.php` | Modify | Inject `AuditRecorder` and append transactional audit events at durable transitions |
| `docs/03-data-model.md` | Modify | Document mutable job state versus immutable lifecycle audit contract |
| `docs/testing/evidence/R30_20261228_attendance-recalculation-audit/run-attendance-recalc-audit.cjs` | Add | Reproduce the real HTTP + worker + DB evidence loop after the fix |
| `docs/testing/evidence/R30_20261228_attendance-recalculation-audit/tools/audit-common.cjs` | Add | Preserve the proven redaction/assertion helpers from R29 for the new evidence run |
| `docs/testing/evidence/R30_20261228_attendance-recalculation-audit/tools/http-client.cjs` | Add | In-memory authenticated HTTP client with synthetic-data guard and request-id capture |
| `docs/testing/evidence/R30_20261228_attendance-recalculation-audit/tools/mcp-session.cjs` | Add | Reuse the local compose environment reader required by the HTTP helper |
| `docs/testing/evidence/R30_20261228_attendance-recalculation-audit/tools/runtime-baseline.cjs` | Add | Read-only Docker/MySQL evidence access with a dynamic runtime identity check |
| `docs/testing/evidence/R30_20261228_attendance-recalculation-audit/attendance-recalc-audit.json` | Add | Store real positive evidence and explicit assertions |
| `docs/testing/evidence/R30_20261228_attendance-recalculation-audit/source-parity.txt` | Add | Record the workspace/container checksum proof for the application and worker services |
| `docs/testing/evidence/R30_20261228_attendance-recalculation-audit/gate-all.log` | Add | Preserve the actual full-gate command output and exit result |

The R29 audit report and `docs/testing/evidence/R29_20261228_ae57889a/` remain pre-existing worktree changes and were not modified. No file outside this table was changed for the implementation.

---

## 5. Verification Checklist

### 5.1 TDD and domain behavior

- [ ] RED observed for missing `requested`/`completed`/`blocked`/`failed`/`retried` events for the intended reasons.
- [ ] Successful job has exactly `requested -> completed`.
- [ ] Immediate current/future-month block has exactly `requested -> blocked`.
- [ ] Frozen period, requester identity/version, capability/scope revocation, calculation exception, dispatch failure, worker interruption, expired lease, and unconfirmed dispatch each produce the expected terminal action and fixed reason.
- [ ] Failure after partial progress preserves committed facts and records the cursor/counter snapshot.
- [ ] Explicit retry produces one `retried` event and preserves original `requested_by`/`requested_auth_version`.
- [ ] Rejected retry and retry of a completed/running job add no audit.
- [ ] Same-key replay, repeated GET, duplicate delivery, and bounded-batch continuation add no duplicate event.
- [ ] 150-unit large-month flow still yields only acceptance and completion events.
- [ ] No event contains exception text, SQL, password/token, file path, contact, bank, or other prohibited data.

### 5.2 Transaction and concurrency

- [ ] Audit failure at acceptance rolls back job creation and idempotency reservation.
- [ ] Audit failure at completion rolls back only the terminal transition; committed attendance progress remains recoverable.
- [ ] Conditional affected-row checks prevent duplicate terminal events under concurrent delivery.
- [ ] `GET` polling changes state only when a persisted lease/deadline has actually expired.
- [ ] Retry row locking retains the existing non-retryable conflict response.

### 5.3 Test and backend gates

- [ ] `backend/tests/Feature/Time/AttendanceRecalculationTest.php` passes with the new assertions.
- [ ] `backend/tests/Feature/Time/AttendanceRecalculationRouteProtectionTest.php` passes.
- [ ] `backend/tests/Feature/Time/AttendanceClosingTest.php` passes.
- [ ] `backend/tests/Feature/Time/TimeFactVersionTest.php` passes.
- [ ] `backend/tests/Feature/Time/AttendanceOperationsTest.php` passes.
- [ ] Pint test passes.
- [ ] PHPStan reports zero errors.
- [ ] `capability:audit` passes.
- [ ] `arch:test` passes.

### 5.4 Contract and repository gates

- [ ] OpenAPI lint passes.
- [ ] OpenAPI validation passes.
- [ ] `pnpm gate:all` exits `0` from the repository root.
- [ ] No generated OpenAPI/resource/page-action diff is introduced because no route, operation, action, or response field changes.

### 5.5 Real integration evidence

- [ ] Backend `php-app`, `php-worker`, and `php-scheduler` are rebuilt from the changed worktree.
- [ ] Container source checksum matches the workspace `AttendanceRecalculationService.php` for app and worker.
- [ ] Real synthetic admin request is accepted, reaches `COMPLETED`, and processes the full range.
- [ ] Direct read-only `audit_events` query returns exactly one `requested` and one `completed` event for that job.
- [ ] Idempotency receipt exists and the terminal audit counters match the job row.
- [ ] R29 historical evidence is unchanged; new evidence is separately stored.
- [ ] `AUD-R29-001` is marked CLOSED only after all preceding real-loop checks pass; otherwise it remains open.

### 5.6 Build/lint/typecheck applicability

- [ ] Backend PHP formatting/lint and static analysis run.
- [ ] `pnpm gate:all` covers frontend typecheck, ESLint, unit tests, build, contract, product, and existing evidence gates.
- [ ] Any gate that cannot run is recorded as `NOT RUN` with its reason, not as PASS.

---

## 6. Plan Review

This plan was checked against the confirmed Mini Plan:

- **Coverage:** requested/completed/blocked/failed/retried, retry, timeout, interruption, idempotency, duplicate delivery, bounded batches, audit rollback, documentation, and real evidence each have an implementation and verification step.
- **Placeholder scan:** no unresolved placeholders, no "similar to above", no unspecified production file, and every behavior-changing snippet is concrete PHP or markdown.
- **Type consistency:** the service uses `AuditRecorder::record(?int, string, string, int|string, array, array, array)` exactly as defined; audit action constants are referenced by the same literal strings in tests and docs; aggregate type is consistently `attendance_recalculation_job`.
- **Scope discipline:** no schema, route, OpenAPI, frontend, calculator, payroll, or authorization change is planned.

### 6.1 Self-review corrections made before approval

- Machine-driven events use `actor_user_id=null` (`actor_type=SYSTEM`) and retain `requested_by`/`requested_auth_version` in metadata. This avoids falsely attributing worker transitions to a human while preserving the requester for investigation.
- The RED test now checks the HTTP `request_id` on the requested event and the `USER`/`SYSTEM` actor split.
- The real-runtime evidence step now names the repository parity script, the exact workspace/container SHA-256 check for `AttendanceRecalculationService.php`, and Git Bash's Windows path.
- The verification section now lists the prescribed backend and OpenAPI diagnostic commands separately from the authoritative `pnpm gate:all` result.
- The tests now explicitly prove that a rejected retry's nested state/audit attempt rolls back with the outer `TimeIdempotentCommand` transaction.

---

## 7. Plan Adjustment

None at plan creation.

If execution discovers an unplanned file, behavior, or gate blocker, add a concrete numbered `PA-N` entry containing the original plan, the new finding, why adjustment is required, added/removed scope, risk/verification impact, and the approval status. Do not use a silent code change as an implicit adjustment.

No implementation may continue past an unapproved scope expansion.

---

## 8. Execution Log

### Step 1 Completed

- Modified `backend/tests/Feature/Time/AttendanceRecalculationTest.php`.
- Added audit query helpers and requested/completed/immediate-blocked assertions.
- RED: 3 targeted tests failed with an empty scoped audit list; failure lines were the intended audit assertions.

### Step 2 Completed

- Modified `backend/app/Modules/Time/Services/AttendanceRecalculationService.php`.
- Injected `AuditRecorder`, added bounded audit snapshots and requested/immediate-blocked/completed events.
- GREEN: 4 tests, 4 passed, 57 assertions; syntax check passed.

### Step 3 Completed

- Added failure/blocking assertions to the recalculation test and transactional conditional transition auditing to the service.
- Covered frozen period, identity/scope/capability rejection, calculation failure, dispatch failure, queue timeout, lease expiry and closed-period blocking.
- RED: 9 targeted tests failed with missing terminal events. GREEN: 9 tests, 9 passed, 116 assertions.

### Step 4 Completed

- Added explicit retry audit with a row-locked transition.
- Added same-key, rejected-retry, duplicate-delivery, bounded-batch, acceptance-rollback and completion-rollback coverage.
- GREEN: 8 targeted tests, 8 passed, 94 assertions; full recalculation file: 26 tests, 26 passed, 289 assertions.

### Step 5 Completed

- Updated `docs/03-data-model.md` with the immutable audit contract and mutable-projection distinction.

### Step 6 Completed

- Rebuilt and restarted `php-app`, `php-worker`, `php-scheduler` and `nginx`.
- Source parity: all three PHP services match workspace SHA-256 `ef89d9956f47bd47c728c56995a1efa1a1a5ef8c8a25e8048705c21f09a58eaa`.
- Real loop: job `#4` completed `30/30`; audit rows were exactly `requested` and `completed`; request ID matched `01MAXMJWM6H6EDHX87G1TGTPVD`; idempotency receipt `#212` existed.
- Backend affected suite: 90 tests, 90 passed, 740 assertions.
- Pint: passed. PHPStan: 0 errors. Capability audit: passed. Architecture test: passed.
- OpenAPI lint: passed (353 paths, 453 operations). OpenAPI validate: valid with 19 existing warnings.
- `pnpm gate:all`: `GATE:ALL PASS (22 gates, 1420.6s)`; backend PHPUnit `3475 tests, 3474 passed, 1 skipped, 83009 assertions`.

No Plan Adjustment was required.

---

## 9. Final Report Template

After all approved steps complete, append the final result with these exact sections:

- `# Implementation Result`
- `## Changed Files`
- `## Completed Steps`
- `## Verification Result`
- `## Remaining Risks`
- `## Final Summary`

The result must list actual files and changes, state the commands actually executed and their outcomes, distinguish real evidence from unit or gate evidence, record every unexecuted check as `NOT RUN` or `BLOCKED`, and include any residual risks.
