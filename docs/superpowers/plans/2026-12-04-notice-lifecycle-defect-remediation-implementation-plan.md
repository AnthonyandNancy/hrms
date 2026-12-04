# Implementation Plan

## Notice Lifecycle Defect Remediation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the eight confirmed announcement-lifecycle defects so that revision identity, effective approval status, trash gating, draft submission, object authorization, history evidence, workbench filtering and real-browser coverage all match ADR-0044 and the accepted lifecycle plan.

**Architecture:** Engagement keeps one logical aggregate with immutable revision rows and Workflow as the sole approval authority. This change does not add tables or a second state machine; it makes the existing aggregate-current-revision and aggregate-trashed facts apply uniformly to every lifecycle command, makes the ordinary list/detail read path project the same effective status as the governance read path, separates action capability from object scope, and replaces the accidental full-page in-memory filtering with server-side filtering and paging. Published snapshots remain append-only evidence: a repeat publish of an already-published revision returns the existing projection and never deletes or recreates snapshot or notification rows.

**Tech Stack:** Laravel 12 / PHP 8.4, PHPUnit 12, SQLite (test) + MySQL-shaped local stack, OpenAPI 3.1, Vue 3.5, TypeScript, Pinia, Element Plus, Vitest 3, Playwright 1.62. Local PHP is `.tools/php/php.exe` (never bare `php`). Frontend package manager is `pnpm`.

## Global Constraints

- **Do not modify migrations that already merged.** No new table or column is expected for this plan. If a schema change becomes necessary, stop and raise a Plan Adjustment.
- **No authorization bypass.** Every `/v1` route remains capability-guarded. Menu groups never grant access. Page/action projection, capability, object scope, field ceiling and MFA stay independent decisions.
- **Workflow remains authoritative.** Do not add a Workflow DomainEffect; do not mutate Workflow state from Engagement. Read the Case through `NoticeApprovalPort`.
- **Published evidence is immutable.** Never delete or recreate `notice_audience_snapshots` for an already-published revision; never rewrite acknowledgements, reminders or notification payloads.
- **`notices.id` is the revision/evidence ID.** All snapshot, acknowledgement, reminder, notification and audit references keep the exact revision ID. `notice_aggregates.id` is the logical ID.
- **V2.6 UI contracts.** Use `PageShell`, `DataTable`, `SearchPanel`/`SearchField`, `BusinessForm`/`BusinessField`, `FormDrawer`/`FormDialog`, `ActionGate`. Token-only scoped styles; no hardcoded hex/pixel spacing; no `.el-*` global resets.
- **Contracts move together.** Update `docs/openapi/openapi.yaml` in the same change as any request/response shape; regenerate derived artifacts with the repository scripts; run the contract gates.
- **TDD where practical.** For every defect, first add a failing test that reproduces the confirmed behavior. Unrun checks are `NOT RUN`; failed checks are `FAIL`; never report either as `PASS`.
- **No unrelated refactor.** Do not extract a new generic abstraction, change the shared IAM evaluator, or alter Workflow/ Payroll behavior.
- **Verification commands.** Backend: `.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit ...` from `backend`. Frontend: `pnpm` from repo root or `frontend` as documented per step.

---

## 1. Goal

### In scope

1. A previously published or non-current revision must never be published again, and an already-published revision must never lose or regenerate its snapshot/notification evidence.
2. Ordinary announcement list and detail responses must expose the effective Workflow approval status, not only the stored cache.
3. A trashed aggregate must reject submit, decide, publish, retract, archive and remind with a stable conflict, while restore-trash remains the only lifecycle command that succeeds on it; the API must tell the client that a row is trashed.
4. Editing must not discard unsaved content silently; submitting for approval must save the current form first and must not submit a stale stored revision.
5. A person holding only `engagement.notice.publish` and a valid object scope must be able to publish, retract and decide; a manage-only or out-of-scope actor must still be denied.
6. Revision history must expose the prior revision's immutable content, audience facts and acknowledgement evidence, and the UI must let a manager inspect it.
7. The workbench must filter by keyword and lifecycle status on the server, with a truthful `total`; trash rows must not offer ordinary edit/submit/archive/restore-archive actions.
8. The legacy real-browser dashboard journey must reflect the draft-first API contract.

### Out of scope

- Permanent delete/purge, retention policy or legal hold.
- A new notice-owned approval engine, Workflow state-machine change or DomainEffect.
- A new capability, a new IAM evaluator, role-template expansion or default role grants.
- Edit-in-place after publication.
- Schema changes, backfills, or repointing any evidence row.
- A general object-action framework for every module. The only object-action surface touched is the notice page.
- Redesigning the notice workspace or shared UI primitives.

### Success criteria

- All eight defects have a failing-then-passing regression test.
- A repeated publish of the same revision yields the same snapshot IDs, the same notification count and a stable 200/409 projection; it never changes evidence.
- List, detail and history report the same effective status for the same revision.
- Trash-state guards are proved for every lifecycle mutation that could otherwise escape trash.
- A publisher-only actor succeeds within object scope and fails outside it; MFA and CSRF rules are unchanged.
- Unsaved draft text survives the cancel flow unless the user explicitly discards it; submit saves first.
- Keyword/status filtering produces a server-side `total` that matches the full filtered set, not the visible page.
- `journeys.spec.ts` no longer asserts that create publishes.
- Focused backend tests, Vitest, typecheck, lint, build, OpenAPI/action/capability/architecture gates and the smallest real-stack lifecycle journey pass; any baseline-only failure is labelled as such with evidence.

---

## 2. Current Understanding

### 2.1 Request and data flow

```
Vue NoticesPage / NoticeComposer / NoticeDetailDrawer
        │  noticeApi.ts (resourceClient; envelope unwrapped to data)
        ▼
NoticeController ─────────────► NoticeService
  GET  /notices                  create()          DRAFT only; no snapshot/notify
  GET  /notices/{id}             list()/show()     ordinary read; stored status
  POST /notices                  updateDraft()     current DRAFT only
  PATCH /notices/{id}            retract()         published -> RETRACTED
  POST /notices/{id}/retract     payload()         acknowledgement counts

NoticeGovernanceController ───► NoticeGovernanceService
  submit / decision / publish    submit/decide/publish/retract
  revisions (GET/POST)           revisions()        notice history
  archive / restore              archive/restore
  DELETE /notices/{id}           trash()
  POST .../restore-trash         restoreTrash()
  audience / reads / remind      audiencePreview/reads/remind

NoticeApprovalWorkflowAdapter ⇄ Workflow Case (subject_id = revision ID)
NoticeAudienceSnapshot / NoticeAcknowledgement / NoticeReminder / notifications
        all keyed by exact notices.id (revision ID)
```

### 2.2 State ownership

| Fact | Owner | Storage |
| --- | --- | --- |
| logical identity, current revision, trash provenance | Engagement | `notice_aggregates` |
| revision content and stored lifecycle status | Engagement | `notices` |
| approval decision | Workflow | `cases` + decisions, reached via `NoticeApprovalPort` |
| publication recipients | Engagement | `notice_audience_snapshots` (revision ID) |
| acknowledgement ledger | Engagement | `notice_acknowledgements` (revision ID) |
| reminder evidence | Engagement | `notice_reminders` (revision ID) |
| notification delivery | Engagement | `notifications` + delivery ledger, payload identifier-only |

### 2.3 Confirmed root causes

1. **Current-revision and trash checks are not uniform.** `updateDraft`, `createNextRevision`, `trash` check the aggregate; `restoreTrash` checks trash but not current revision; `submit`, `decide`, `publish`, `retract`, `archive`, `remind` check neither fact. `publish()` calls `canManage()` and then deletes and re-inserts snapshots even for a revision that is already `PUBLISHED`.
2. **Two payload builders project status differently.** `NoticeGovernanceService::noticesPayload()` calls `effectiveStatus()`; `NoticeService::payload()` returns `(string) $notice->status`. The frontend consumes the latter for list and detail.
3. **The API has no trashed marker.** `Notice` schema and `Notice` TS type expose `status`, `storedStatus`, revision fields, but no trash fact; the client must infer from the active `filter=trash` tab. Once a detail drawer or a stale list state opens the wrong view, actions are offered that the server rejects.
4. **The composer wires the drawer's dirty-close signal to an immediate close.** `NoticeComposer.vue` binds `@close-request="close"` and `@update:model-value` to `close()`. `FormDrawer` emits `close-request` precisely when its dirty dialog is about to be shown, so the parent unmounts before the user can choose. `submitForApproval()` also submits `current.value.id` without saving form edits.
5. **Action capability and object scope are conflated.** Routes/actions use `engagement.notice.publish`, but `NoticeAccessPolicy::canManage()` always reaches `engagement.notice.manage` for non-authors. `NoticePermissionProjectionTest` proves the UI projection but not the server object authorization.
6. **History uses a summary payload with a constant acknowledgement count.** `governance noticesPayload()` hard-codes `acknowledgementCount => 0`; `NoticeDetailDrawer` only renders title, audience label, `0 / N` and publish time.
7. **The list filters page-local data.** `NoticesPage.tableRows` filters `notices.value` (the current 20-row page) by `appliedSearch.query` while `total` stays the unfiltered server total. The filter list lacks draft/pending/published/retracted/archived. Trash row actions are not state-aware.
8. **The old real-browser journey encodes the removed implicit-publish contract.** `journeys.spec.ts` posts `POST /notices` and expects the dashboard to show it. ADR-0044 explicitly removes that behavior.

### 2.4 Affected modules and verified non-targets

**Directly affected**

- `backend/app/Modules/Engagement/Services/NoticeService.php`
- `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php`
- `backend/app/Modules/Engagement/Services/NoticeAccessPolicy.php`
- `backend/app/Modules/Engagement/Http/Controllers/NoticeController.php`
- `frontend/src/modules/reporting/components/noticeApi.ts`
- `frontend/src/modules/reporting/pages/NoticesPage.vue`
- `frontend/src/modules/reporting/components/NoticeComposer.vue`
- `frontend/src/modules/reporting/components/NoticeDetailDrawer.vue`
- `frontend/tests/e2e/real/journeys.spec.ts`

**Related, must be checked**

- `backend/tests/Feature/Engagement/{NoticeGovernanceTest,NoticeApprovalProjectionTest,NoticeDraftLifecycleTest,NoticeRevisionIntegrityTest,NoticeTrashLifecycleTest,NoticeLifecycleAuthorizationTest,NoticeLifecycleLockTest,NoticeReadsAndReminderTest,V27RoleAudienceTest,NotificationDeliveryAndRevocationTest}.php`
- `backend/tests/Feature/IAM/NoticePermissionProjectionTest.php`
- `backend/tests/Authorization/endpoint_matrix.php`
- `backend/app/Modules/Engagement/Providers/EngagementServiceProvider.php`
- `backend/app/Modules/Engagement/Models/NoticeAggregate.php`
- `backend/app/Modules/Engagement/Services/EloquentNoticeWorkspaceDirectory.php`
- `frontend/tests/unit/{NoticeLifecycle,NoticeDetailTabs,NoticesAudience,ReportingWorkspace}.spec.ts`
- `frontend/tests/e2e/real/notice-lifecycle.spec.ts`
- `frontend/src/stores/app.ts` (unread badge consumes `listNotices`)
- `frontend/src/mocks/adapter.ts` (legacy mock still publishes on create)
- `docs/openapi/openapi.yaml`
- `docs/implementation/v27/notice-lifecycle-signoff.md`
- `docs/implementation/v27/permission-matrix.csv`

**Verified non-targets**

- `backend/database/migrations/2026_12_03_193956_add_notice_aggregates_and_revision_provenance.php`: current-revision, unique `(aggregate_id, revision_no)` and trash fields already exist.
- `backend/app/Modules/Engagement/Models/Notice.php`: `booted()` already guarantees aggregate provenance for direct fixtures.
- `backend/app/Modules/Engagement/Models/NoticeAggregate.php`: `currentRevision()` and `isTrashed()` are sufficient.
- `backend/app/Modules/Engagement/Contracts/NoticeApprovalPort.php`: `find()` already returns `status`.
- `backend/app/Modules/Engagement/Adapters/NoticeApprovalWorkflowAdapter.php`: Workflow remains authoritative; no adapter behavior change planned.
- `backend/app/Modules/Engagement/Services/EloquentNoticeWorkspaceDirectory.php`: already excludes trashed aggregates and non-published rows.
- `frontend/src/shared/ui/FormDrawer.vue`: its dirty-close/discard behavior is correct; the caller must stop bypassing it.
- `backend/routes/api.php`: existing capability/MFA route middleware is the accepted contract; no route change expected.
- `backend/app/Modules/IAM/Authorization/pageActions.generated.php` and `registeredResources.generated.php`: generated from `action-input.json`; do not hand-edit. Regenerate only if a generated input changes.

### 2.5 Precise current-code anchors

- `NoticeService::list()` at `~126-191`: validates `filter` in `all,unread,acknowledged,managed,trash`; applies status/trash query predicates; builds a query; materializes all matching rows; row-filters with `canRead`; computes `total` from that collection; then slices in memory.
- `NoticeService::payload()` at `~392-433`: `'status' => (string) $notice->status`, `'storedStatus' => (string) $notice->status`, `acknowledgementCount` from `notice_acknowledgements`.
- `NoticeGovernanceService::submit()` at `~88-127`: requires `canManage`, requires stored `DRAFT`, opens Workflow, writes `PENDING_APPROVAL`; no aggregate current/trashed check.
- `NoticeGovernanceService::decide()` at `~218-277`: requires `canManage`, stored `PENDING_APPROVAL`; no aggregate check.
- `NoticeGovernanceService::publish()` at `~288-373`: requires `canManage`; returns projection if status is `PUBLISHED`; otherwise checks approved case; then `NoticeAudienceSnapshot::where(...)->delete()` and recreates; no aggregate-current check.
- `NoticeGovernanceService::revisions()` at `~383-405`: `canManage`; lists revisions by aggregate; maps `noticesPayload`.
- `NoticeGovernanceService::revisions()` calls `noticesPayload()` which sets `'acknowledgementCount' => 0` at `~1124`.
- `NoticeGovernanceService::archive()` at `~885-931`: checks `canManage`, then aggregate trashed; checks status `ARCHIVED`; no current-revision check.
- `NoticeGovernanceService::restoreTrash()` at `~834-878`: checks `canManage`, trashed aggregate; restores previous status; no current-revision check.
- `NoticeGovernanceService::remind()` at `~523-610`: checks `canManage` and stored `PUBLISHED`; no aggregate current/trashed check.
- `NoticeAccessPolicy::canManage()` at `~27-33`: author shortcut, otherwise `canManageAudience()`; `canManageAudience()` checks `engagement.notice.manage` against company/audience org/self.
- `NoticeComposer.vue` at `~330-349`: `<FormDrawer ... @update:model-value="(open) => { if (!open) close() }" @close-request="close">`.
- `NoticeComposer.vue::submitForApproval()` at `~279-286`: guard `current.value === null`; calls `submitNotice(current.value.id)`.
- `NoticesPage.vue::tableRows` at `~103-117`: filters the loaded page; `load()` at `~298-309` sends only `filter,page,page_size`.
- `NoticesPage.vue::filters` at `~87-95`: only all/unread/acknowledged/managed/trash.
- `NoticesPage.vue` row actions at `~754-905`: `v-if="row.status === 'DRAFT'"` etc.; no trashed guard on edit/submit/archive/restore-archive.
- `NoticesPage.vue::loadDetail()` at `~258-280`: exact notice ID, then `listRevisions` by logical ID.
- `NoticeDetailDrawer.vue` history block at `~507-529`: title + audience + `acknowledgementCount` + published time only.
- `journeys.spec.ts` at `~106-137`: `publishResponse = page.request.post('/v1/engagement/notices', ...)`, then dashboard expectation.

### 2.6 Requirement/document discrepancies found during investigation

These must be recorded, not silently rewritten:

1. The accepted plan says list/detail must use effective status and history must show prior content/audience/acknowledgement facts. Current code does not; the signoff nonetheless calls the scoped implementation PASS.
2. `docs/implementation/v27/permission-matrix.csv` still records retract as `engagement.notice.manage` on several API/SERVICE rows, while ADR-0044, routes, OpenAPI and page actions use `engagement.notice.publish`.
3. The accepted plan requires independent publisher behavior in the service, but `NoticePermissionProjectionTest` only proves page/action projection. There is no server object-authorization test for a publish-only actor.
4. The accepted plan requires lifecycle status filters, but the current `filter` enum has no draft/pending/published/retracted/archived values. Adding `status` as a separate parameter (rather than overloading `filter`) is the minimal way to avoid changing the meaning of the existing `unread/acknowledged/managed/trash` views.

### 2.7 Cross-domain pattern used as precedent

- Time uses `capability:<action>,MANAGED` at the route and a `TimeActor` with `managedEmploymentIds` plus a `legalEntityWide` flag for object scope (`TravelController::approve`, `TravelService::approve`). The service never asks for `time.travel.request` in order to update travel.
- Payroll `ApprovalService::publish()` locks the run, returns idempotently when already published, checks the allowed source states and only then mutates; it does not synthesize a second status model.
- Contract ledgers filter keywords and employment IDs on the server before pagination (`ContractLifecycleService`, `AsOfEmployeeQuery`), and their tests assert the parameter is sent to the server rather than filtering the first page.

The notice fix should follow these patterns: one owning service per fact, object scope separate from capability, server-side filtering before pagination, idempotent publish that returns existing evidence.

---

## 3. Implementation Steps

Execution order is dependency order. Each Step ends in an independently reviewable, testable change. Do not skip ahead: the frontend trash/action work depends on the server contract introduced in Steps 1–5.

### Per-step TDD protocol

Apply this sequence inside every Step below. A Step is not complete until all five boxes are checked and the evidence is written to the Execution Log.

- [ ] Write the failing regression test(s) described in the Step's Verification block.
- [ ] Run the focused command and confirm the test fails for the expected reason (not a syntax/fixture error).
- [ ] Implement the minimum change described in the Step's Change block.
- [ ] Re-run the focused command and confirm PASS, including the named edge cases.
- [ ] Record the command, result and any residual baseline failure in the Execution Log; mark the Step complete.

Do not batch Steps. If a test exposes an unplanned required file or a contract change outside this document, stop and add a `## Plan Adjustment` section before continuing.

---

### Step 1

#### Target

- File: `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php`
- File: `backend/app/Modules/Engagement/Services/NoticeService.php` (`retract` only)
- Add a private aggregate-state guard; apply it to `submit`, `decide`, `publish`, `retract` (currently in `NoticeService::retract`), `archive`, `remind`.
- `restoreTrash` gets the inverse guard: it must require the aggregate to be trashed, the notice to be the aggregate's current revision, and a recognized prior status.
- Test file: `backend/tests/Feature/Engagement/NoticeRevisionIntegrityTest.php` (new cases) and `backend/tests/Feature/Engagement/NoticeTrashLifecycleTest.php` (new cases).

#### Current Behavior

`submit()`, `decide()`, `publish()`, `archive()`, `restoreTrash()` and `remind()` load only the `notices` row, then call `canManage()` and inspect `status`. They never verify `current_revision_id` or `trashed_at`. `retract()` lives in `NoticeService`, also without an aggregate check. `publish()` deletes and re-inserts snapshots even when a revision is already `PUBLISHED` (it returns before the transaction only when the stored status is already `PUBLISHED` at read time, but two concurrent publish calls or a stale stored state can reach the delete branch). `restoreTrash()` does check `trashed_at !== null`, but does not verify that the notice is the aggregate's current revision.

#### Change

1. Add a private helper in `NoticeGovernanceService`:

```php
/**
 * Load the aggregate under the same transaction lock as the notice row and
 * return the revision only when it is the aggregate's current revision and
 * the aggregate is not trashed. A historical revision is never mutable.
 *
 * @return array{notice: Notice, aggregate: NoticeAggregate}
 */
private function currentRevisionOrFail(Notice $notice): array
{
    $aggregate = NoticeAggregate::query()
        ->whereKey((int) $notice->aggregate_id)
        ->lockForUpdate()
        ->first();

    if ($aggregate === null) {
        throw new ConflictException('The notice has no aggregate provenance.', [
            'reason' => 'NOTICE_AGGREGATE_MISSING',
            'status' => (string) $notice->status,
        ]);
    }

    if ($aggregate->trashed_at !== null) {
        throw new ConflictException('A trashed aggregate must be restored before any lifecycle action.', [
            'reason' => 'NOTICE_TRASHED',
            'status' => (string) $notice->status,
        ]);
    }

    if ((int) $aggregate->current_revision_id !== (int) $notice->id) {
        throw new ConflictException('Only the current revision can change lifecycle state.', [
            'reason' => 'NOTICE_NOT_CURRENT_REVISION',
            'status' => (string) $notice->status,
        ]);
    }

    return ['notice' => $notice, 'aggregate' => $aggregate];
}
```

2. Call the helper immediately after the existing authorization check and before status checks in `submit`, `decide`, `publish`, `archive`, `remind`. In `submit`, `decide`, `publish`, lock the notice row first (as today), then call the helper; the helper locks the aggregate. Keep the lock order consistent: **notice row → aggregate row** for these paths. For `retract`, add an equivalent helper to `NoticeService` using the existing aggregate model.

3. **Do not apply `currentRevisionOrFail()` to `restoreTrash()`.** Restore's precondition is the inverse: `aggregate.trashed_at !== null` and `current_revision_id === notice.id`. Keep the existing trashed check and add the current-revision check:

```php
if ($aggregate === null
    || $aggregate->trashed_at === null
    || (int) $aggregate->current_revision_id !== (int) $notice->id) {
    throw new ConflictException('Only the current trashed notice can be restored.', [
        'reason' => 'NOTICE_NOT_TRASHED',
        'status' => (string) $notice->status,
    ]);
}
```

Then restore the prior eligible status as today.

4. Change `publish()` so an already-published revision is idempotent *before any snapshot write*:

```php
if ($notice->status === Notice::STATUS_PUBLISHED) {
    $this->currentRevisionOrFail($notice);

    return $this->noticesPayload($principal, $notice, $today);
}
```

Do not run `NoticeAudienceSnapshot::delete()`/recreate. The only snapshot write is on the first transition to `PUBLISHED`; guard it with an existence check:

```php
$snapshotExists = NoticeAudienceSnapshot::query()
    ->where('notice_id', (int) $notice->id)
    ->exists();

if ($snapshotExists) {
    throw new ConflictException('Published evidence already exists for this revision.', [
        'reason' => 'NOTICE_PUBLICATION_EVIDENCE_EXISTS',
        'status' => (string) $notice->status,
    ]);
}
```

Replace the existing delete-and-recreate block with a single first-publication insert loop. If a stored status is `APPROVED` but evidence already exists, fail closed with the conflict above rather than overwriting it; do not return success silently.

5. Add the same current/trash assertion at the start of the aggregate mutations that currently lack it. Keep `createNextRevision` and `trash` as they are (they already check both facts); do not duplicate the helper there unless the refactor is behavior-identical and covered by tests.

6. Add a comment on `publish()` documenting: first publish writes one snapshot per revision and one revision-keyed notification; a repeat returns the existing projection; snapshots/notifications are never deleted by later lifecycle commands.

#### Reason

This closes three P1 defects at their common source: historical revisions can currently be mutated; trash can currently be escaped; and publication evidence can be rewritten. A single guard keeps future lifecycle additions from re-introducing the same gap.

#### Risk

- Lock ordering: `submit`/`publish` already lock the notice row; the new aggregate lock must always come second. A different order in another method can deadlock on MySQL. Keep all added locks inside the existing `DB::transaction`.
- Idempotent replay: the command runner replays a stored response before executing the operation, so a legitimate retry must still return 200. The new guard must not turn an idempotent replay into a 409.
- Existing tests may create fixtures with a stale `current_revision_id`; fix the fixture, not the guard.

#### Verification

Run from `backend`:

```bash
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='NoticeRevisionIntegrityTest|NoticeTrashLifecycleTest|NoticeLifecycleLockTest' --colors=never
```

Expected: all tests pass. New tests must prove:

- retract + `createNextRevision` then publish the old revision → 409; the old snapshot IDs and notification count are unchanged;
- publish the same current revision twice with different idempotency keys → both projections describe the same snapshot IDs, notification count remains one per recipient;
- trashed aggregate: submit/decide/publish/retract/archive/remind return a stable conflict and leave rows untouched; restore-trash still succeeds for the current trashed revision and restores the prior eligible status without republishing;
- every rejected call leaves `audit_events` and evidence counts unchanged where the current tests already assert that pattern.

---

### Step 2

#### Target

- File: `backend/app/Modules/Engagement/Services/NoticeAccessPolicy.php`
- File: `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php`
- File: `backend/app/Modules/Engagement/Services/NoticeService.php` (retract)
- Test file: `backend/tests/Feature/Engagement/NoticeLifecycleAuthorizationTest.php`

#### Current Behavior

Non-author lifecycle calls go through `canManage()`, which requires `engagement.notice.manage` on company/audience org/self. A user with only `engagement.notice.publish` (the intended independent publisher) sees publish/retract/decide actions in the projection but is rejected by the service. A manage-only actor is correctly denied by the route, but the service has no explicit publisher object check.

#### Change

1. Add a narrow object-scope method to `NoticeAccessPolicy`:

```php
/**
 * Object scope for publish-class actions. This answers "may this principal
 * act on this notice?" without requiring the authoring capability. It is not
 * a replacement for the route capability or for the draft/archive/trash
 * management check.
 */
public function canPublish(Principal $principal, Notice $notice, string $businessDate): bool
{
    if ((int) $notice->created_by === $principal->userId()) {
        return true;
    }

    return $this->canPublishAudience($principal, (array) $notice->audience_json, $businessDate);
}
```

2. Implement `canPublishAudience()` by reusing the same anchor checks as `canManageAudience()` but with capability `engagement.notice.publish`:

```php
$iamDate = $this->iamAuthorizationDate();
$employmentId = $principal->employmentId()
    ?? $this->people->employmentForUser($principal->userId());
$snapshot = $employmentId !== null
    ? $this->people->employmentSnapshot($employmentId, $businessDate)
    : null;

if ($snapshot !== null
    && $this->authorizer->allows($principal, 'engagement.notice.publish', AnchorRef::company(), $iamDate)) {
    return true;
}

foreach (array_values(array_unique($orgIds)) as $orgId) {
    if ($orgId <= 0) {
        continue;
    }

    if ($this->authorizer->allows($principal, 'engagement.notice.publish', AnchorRef::orgUnit($orgId), $iamDate)
        || $this->authorizer->allows($principal, 'engagement.notice.publish', AnchorRef::orgSubtree($orgId), $iamDate)) {
        return true;
    }
}

if ($snapshot?->orgUnitId !== null
    && $this->authorizer->allows($principal, 'engagement.notice.publish', AnchorRef::orgUnit((int) $snapshot->orgUnitId), $iamDate)) {
    return true;
}

return $this->authorizer->allows($principal, 'engagement.notice.publish', AnchorRef::self(), $iamDate);
```

3. In `NoticeGovernanceService::decide`, `publish` and in `NoticeService::retract`, replace the `canManage()` call with `canPublish()`. Keep the existing route middleware and MFA requirements unchanged. Do **not** replace `canManage()` in create/update/submit/create-next-revision/archive/trash/restore-trash/remind/audience-preview.

4. Keep `NotFoundOrForbiddenException` so unauthorized callers cannot distinguish missing from out-of-scope.

#### Reason

The action catalog already treats `engagement.notice.publish` as the authority for publish/retract/decide. The object-scope question is separate and must not silently require the authoring capability. This aligns UI projection, route middleware and service authorization.

#### Risk

- Widening: a publisher must still pass the object anchor. Tests must prove a publisher outside the notice audience/org is denied.
- Conflict-of-interest policy is not being changed here. Do not add or remove Workflow assignee checks.
- `NoticeAccessPolicy::canManage()` remains the authoring/management scope; changing its semantics would affect create/update/archive/trash.

#### Verification

Run:

```bash
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='NoticeLifecycleAuthorizationTest|NoticePermissionProjectionTest|NoticeGovernanceTest' --colors=never
```

Expected: pass. New cases:

- publish-only actor with company-scoped publish can decide, publish, retract a notice they can act on;
- publish-only actor outside the audience/org anchor gets 404/403 and no state change;
- manage-only actor still gets 403 on publish/retract/decide;
- route-level MFA/CSRF negatives remain covered by `tests/Authorization/endpoint_matrix.php` (matrix metadata) and the existing feature tests when MFA is enabled.

---

### Step 3

#### Target

- File: `backend/app/Modules/Engagement/Services/NoticeService.php`
- File: `backend/app/Modules/Engagement/Http/Controllers/NoticeController.php`
- Test file: `backend/tests/Feature/Engagement/NoticeApprovalProjectionTest.php` (extend)
- Test file: `backend/tests/Feature/Engagement/NoticeReadsAndReminderTest.php` or a new focused list test (add list/keyword/paging cases)

#### Current Behavior

`payload()` returns stored status. `list()` has no `q`/`status` parameters; it applies row scope after materializing the filtered collection, computes `total` from that in-memory collection and then slices. There is no index/query-level total for a non-manager view. `NoticesPage` does its own page-local keyword filter on top.

#### Change

1. Inject `NoticeApprovalPort` into `NoticeService` (constructor dependency) and add a private effective-status resolver that mirrors `NoticeGovernanceService::effectiveStatus()` exactly:

```php
private function effectiveStatus(Notice $notice): string
{
    if ($notice->status !== Notice::STATUS_PENDING_APPROVAL || $notice->approval_case_id === null) {
        return (string) $notice->status;
    }

    $case = $this->approval->find((int) $notice->approval_case_id);
    $caseStatus = strtoupper((string) ($case['status'] ?? ''));

    return match ($caseStatus) {
        'APPROVED' => Notice::STATUS_APPROVED,
        'REJECTED' => Notice::STATUS_REJECTED,
        default => (string) $notice->status,
    };
}
```

Use it in `payload()` for `'status'`; keep `'storedStatus' => (string) $notice->status`. Also add `'trashed' => $notice->aggregate?->isTrashed() ?? false` and ensure the aggregate relation is loaded for list/detail payloads (see Step 5).

2. Extend controller validation:

```php
'q' => ['nullable', 'string', 'max:120'],
'status' => ['nullable', 'string', 'in:DRAFT,PENDING_APPROVAL,APPROVED,REJECTED,PUBLISHED,RETRACTED,ARCHIVED'],
```

and pass them to `NoticeService::list`.

3. In `list()`:

- Validate `status` against the same enum; trim `q`; treat blank as absent.
- Apply `q` at query level with a whitelisted `LIKE` over `title` and `body` (and, for the manager view, optionally `audience_json->label`). Do not search arbitrary JSON. Use `%` escaping for `%`/`_` if the project's existing search helpers do; otherwise keep the pattern simple and covered by tests.
- Apply `status` at query level as a **superset**: a filter for `APPROVED` or `REJECTED` also matches stored `PENDING_APPROVAL`, because the Workflow decision can be newer than the notice cache. For all other statuses, match the stored status directly. When `filter=trash`, ignore `status`; the view is defined by aggregate trash state.
- Materialize the query result **after** the DB predicates (`filter`/trash, `q`, stored-status superset). Then apply, in order: (a) `canRead()` row scope; (b) effective-status resolution when a `status` filter was requested; (c) the exact status check. Compute `total` from that fully visible, exact set. Only then slice with the requested page/page-size.
- Do **not** page in SQL and then recompute a different total, and do **not** claim `total` from a raw clone query that has not yet been row-scope-filtered. Materializing the narrowed set is acceptable for the notice workspace; if notice volume later makes it a problem, the follow-up is a scope-aware SQL projection, not a dishonest count.
- Keep `filter=trash` manager-only semantics. The existing route capability is `engagement.notice.read`; the service must not expose trashed rows to non-managers. Use the existing `canManage()` for the trash view filter and fail closed (403/empty) rather than returning trash to ordinary readers.

4. Keep `storedStatus` for the UI diagnostic line, but stop using it for action decisions. Update the tests that asserted `data.status == PENDING_APPROVAL` after a generic Workflow approval to assert `APPROVED` and `storedStatus == PENDING_APPROVAL`.

#### Reason

A single effective-status projection eliminates the list/detail/history contradiction. Query-level `status`/`q` filtering and a pre-slice total make the reported count truthful and avoid the page-local filter defect.

#### Risk

- `canRead()` is not a pure SQL predicate (it checks live audience membership and, for published rows, a snapshot). A naive move to SQL would change access semantics. Keep the policy authoritative; document the materialization boundary.
- The approval port may be called per pending row when an approval-state filter is requested. Bound this to the narrowed candidate set and eager-load `aggregate`; do not call Workflow for irrelevant rows. A stored-`PENDING_APPROVAL` row with an `APPROVED` case must be included in an `APPROVED` query and must not also appear in a `PENDING_APPROVAL` query; the implementation must resolve its effective status once per row and reuse it for both filtering and payload.
- Existing clients that send neither `q` nor `status` must see unchanged behavior (other than the now-correct effective status).

#### Verification

Run:

```bash
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='NoticeApprovalProjectionTest|NoticeAudienceTest|NoticeReadsAndReminderTest|V27RoleAudienceTest' --colors=never
```

New tests:

- Generic Workflow approval followed by `GET /notices` and `GET /notices/{id}` returns `status=APPROVED`, `storedStatus=PENDING_APPROVAL`;
- `?q=unique-title&page=1&page_size=1` returns the matching row and `total=1` even when the unfiltered page 1 would not contain it;
- `?status=DRAFT` excludes published/archived/trashed; `?status=PUBLISHED` includes only visible published rows; `?filter=trash` is manager-only;
- page/size changes keep total stable and do not duplicate or drop rows.

---

### Step 4

#### Target

- File: `frontend/src/modules/reporting/components/NoticeComposer.vue`
- Test file: `frontend/tests/unit/NoticeLifecycle.spec.ts` (new composer close/submit cases)

#### Current Behavior

The drawer’s `close-request` is wired to `close()`, which emits `closed` to the parent. `FormDrawer` emits `close-request` exactly when it is about to show the dirty confirmation, so the parent unmounts immediately. `submitForApproval()` submits the already-saved `current.value.id` without saving form changes.

#### Change

1. Change the composer-to-drawer wiring to a local request-close handler that never unmounts the parent:

```vue
<FormDrawer
  ...
  @update:model-value="(open: boolean) => { if (!open) emit('closed') }"
  @close-request="() => undefined"
>
```

`FormDrawer` already owns the dirty dialog and emits `update:modelValue=false` only when the user confirms discard (or when the form is clean). Do not duplicate the confirmation in the composer.

2. Make the composer’s explicit “取消” button follow the same path: it must not call `close()` directly when dirty. Either let the footer button trigger the drawer’s close request (preferred), or implement a local `requestClose()` that only emits `closed` when `!dirty.value`; but the canonical pattern in `RoleAuthorizationDrawer` is to set `dirty` and let the shared drawer ask. Do not create a second modal.

3. Change `submitForApproval()` to save first:

```ts
async function submitForApproval(): Promise<void> {
  if (busy.value || !validate()) return
  submitting.value = true
  formError.value = ''
  try {
    const saved = current.value === null
      ? await createDraft(draftInput())
      : await updateDraft(current.value.id, draftInput())
    current.value = saved
    const result = await submitNotice(saved.id)
    current.value = result.notice
    emit('submitted', result.notice)
  } catch (reason) {
    applyError(reason, '公告未提交审批')
  } finally {
    submitting.value = false
  }
}
```

Keep `saveDraft()` for the explicit save button. Ensure `busy` prevents double submit while both writes run. The save must use the same validation and draft payload as `saveDraft`; do not duplicate payload construction.

4. Parent `NoticesPage` must only clear `composerOpen/composerNotice` on `closed` (already `@closed="closeComposer"`); it must not close on `submitted`/`saved` before the user sees the result. Keep the existing `onComposerSubmitted` behavior after a successful submit (close, select detail, reload).

#### Reason

This prevents silent loss of unsaved edits and prevents submitting a stale revision. It reuses the shared drawer’s dirty confirmation rather than inventing a second dialog.

#### Risk

- `FormDrawer` emits `update:modelValue=false` after `discardAndClose`; ensure the parent unmounts only then.
- `busy` drives `confirmLoading` and disables actions; submissions must not be blocked by the dirty state.
- Tests using teleported drawers need the existing stubs; do not weaken production wiring for tests.

#### Verification

Run from repo root:

```bash
pnpm --dir frontend exec vitest run tests/unit/NoticeLifecycle.spec.ts
```

New tests:

- type a title/body, click cancel/close → the drawer’s dirty confirmation is shown and the composer still exists; “继续编辑” preserves values; “放弃并关闭” emits `closed` and the parent removes it. The shared primitive’s own behavior is already covered by `frontend/tests/unit/sharedUiPrimitives.spec.ts` ("does not close immediately when dirty"); this test must prove the **composer no longer bypasses it**, including that `close-request` does not itself emit `closed`;
- edit a saved DRAFT, click submit → `PATCH /notices/{id}` fires before `POST /notices/{id}/submit`; a save failure prevents submit and keeps the drawer open;
- new draft submit → create fires before submit.

---

### Step 5

#### Target

- File: `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php` (`revisions`, `noticesPayload`)
- File: `backend/app/Modules/Engagement/Services/NoticeService.php` (payload relation loading)
- Test file: `backend/tests/Feature/Engagement/NoticeApprovalProjectionTest.php` and `NoticeDraftLifecycleTest.php`

#### Current Behavior

`revisions()` maps each Notice through `noticesPayload()`, which sets `acknowledgementCount => 0` and `acknowledged => false`. The payload does already expose `body`, `audience`, `audienceLabel`, `audienceCount`, `requiresAck`, `publishedAt`, `retractedAt` and revision metadata; the defective part is that the acknowledgement facts are fabricated. The frontend history row only renders title/audience/count/time, so even the available body is not shown.

#### Change

1. Make the governance payload’s acknowledgement fields truthful, scoped to the exact revision:

```php
'acknowledgementCount' => (int) NoticeAcknowledgement::query()
    ->where('notice_id', (int) $notice->id)
    ->count(),
'acknowledged' => NoticeAcknowledgement::query()
    ->where('notice_id', (int) $notice->id)
    ->where('user_id', $principal->userId())
    ->exists(),
```

2. Keep `acknowledgementCount` for historical revisions even after retraction/archival. Do not join it to the aggregate or current revision. For a revision with no snapshot (never published), the count is 0 — that is a fact, not a synthetic value.

3. Load `aggregate` before payload mapping in `revisions()` and in `NoticeService` list/show to avoid an N+1 query for `is_current`/`trashed`. Use `->with('aggregate')` or set the relation explicitly after fetching.

4. If history must include the immutable audience snapshot itself, add a read-only field derived from `notice_audience_snapshots` for that revision. Minimal accepted shape: keep `audienceCount` as the stored publication count and add `snapshotRecipientCount` only if it differs. Do not expose user IDs in the history payload; the existing `/audience` and `/reads` endpoints remain the manager-only detailed evidence endpoints. The requirement is to show *facts*, not to turn history into a PII export.

5. Update `docs/openapi/openapi.yaml` `Notice` schema to include `trashed` and document that `status` is effective and `storedStatus` is the cache. Include the new `type`/`properties` without changing required fields unless the server always emits them.

#### Reason

The history API currently returns an assertion (`0`) that is false for prior revisions. Managers cannot validate what was published or who acknowledged it. This is a data-truth defect, not cosmetic.

#### Risk

- The `Notice` schema is shared by list/detail/history. Adding `trashed` is additive; do not make it required unless every producer emits it (both `NoticeService` and `NoticeGovernanceService` must).
- Counting per revision could be N+1 for history lists. Bound the history to the aggregate's revision count; if it grows, add an aggregate query with `groupBy(notice_id)` rather than per-row queries. Do not add a cache that can go stale.
- `acknowledged` in a history row for the current manager means "this manager acknowledged that revision", not "the audience is fully acknowledged". Keep the field name and document it; do not repurpose it.

#### Verification

Run:

```bash
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='NoticeApprovalProjectionTest|NoticeDraftLifecycleTest|V27RoleAudienceTest' --colors=never
```

New test:

- create/approve/publish revision 1, add two acknowledgement rows on revision 1, retract, create revision 2; `GET /notices/{revision1}/revisions` returns revision 1 with its body/audience and `acknowledgementCount=2`, revision 2 with `0`; the detail for revision 2 does not inherit revision 1 counts.

---

### Step 6

#### Target

- File: `frontend/src/modules/reporting/components/noticeApi.ts`
- File: `frontend/src/modules/reporting/pages/NoticesPage.vue`
- File: `frontend/src/modules/reporting/components/NoticeDetailDrawer.vue`
- Test files: `frontend/tests/unit/NoticeLifecycle.spec.ts`, `NoticeDetailTabs.spec.ts`, `ReportingWorkspace.spec.ts`

#### Current Behavior

`listNotices(filter, page, pageSize)` sends only those three params. `NoticesPage` filters the visible page by keyword and exposes only five filter values. Trash rows render ordinary edit/submit/archive/restore-archive controls. History only shows a summary row.

#### Change

1. Extend the client list signature and transport:

```ts
export type NoticeListQuery = {
  filter?: 'all' | 'unread' | 'acknowledged' | 'managed' | 'trash'
  status?: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'PUBLISHED' | 'RETRACTED' | 'ARCHIVED'
  q?: string
  page?: number
  pageSize?: number
}

export async function listNotices(query: NoticeListQuery = {}): Promise<NoticeListResult> {
  const raw = await resourceGet<unknown>('/v1/engagement/notices', {
    filter: query.filter ?? 'all',
    status: query.status,
    q: query.q?.trim() || undefined,
    page: query.page ?? 1,
    page_size: query.pageSize ?? 20,
  })
  ...
}
```

Update every direct caller of `components/noticeApi.listNotices`: `NoticesPage.vue::load()` and `frontend/tests/unit/NoticeLifecycle.spec.ts` (which currently calls `listNotices('all', 1, 20)` and `listNotices('managed', 2, 5)`). Use one object signature; do not leave a positional shim.

`frontend/src/stores/app.ts` calls `getApi().notices.listNotices('unread')` on the **legacy** `ApiAdapter` (`frontend/src/api/contracts.ts` / `http.ts` / `mocks/adapter.ts`), not on `components/noticeApi.ts`. That legacy `publishNotice()` still posts to `/v1/engagement/notices` as if it published. Confirm first whether `stores/app.ts` is the only legacy notice consumer (it is, apart from the dead `modules/reporting/api.ts` duplicate). If it is, migrate the shell badge to `components/noticeApi.listNotices({ filter: 'unread', page: 1, pageSize: 50 })` and derive the badge from `total`, then remove the now-unused legacy `publishNotice` path only if a repository-wide import check proves no remaining consumer. If that removal would exceed this plan, keep the legacy adapter untouched and add a Plan Adjustment; do not silently leave two contradictory notice clients.

Do not change the shell badge to depend on a paged page length without explaining the cap. The badge is a cross-page counter; use the server total or a dedicated count, and do not fetch an unbounded list.

2. Add `trashed: boolean` to the `Notice` type and normaliser:

```ts
trashed: raw.trashed === true,
```

3. In `NoticesPage`:

- `defaultSearch` becomes `{ filter, status, query }`; `SearchPanel` gets a second `SearchField` for lifecycle status. Show status options only when the caller can manage notices (or when the filter is `managed`/`trash`), consistent with the existing permission gate. The full planned filter set must be reachable: the existing `all`, `unread`, `acknowledged`, `managed`, `trash` views plus lifecycle `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `PUBLISHED`, `RETRACTED`, `ARCHIVED` statuses. The accepted plan’s “all, unread, managed, draft, pending, published, retracted, archived, trash” list predates the already-shipped `acknowledged` view; keep it, do not delete it. A practical mapping is to keep `filter` for viewer mode and add `status` for lifecycle state; do not overload `filter=trash` with `status`.
- `tableRows` becomes a plain mapping of `notices.value`; remove the page-local `.filter(...)` predicate.
- `applySearch` passes `{ filter, status, q }` to `load()`; `load()` calls `listNotices({ filter, status, q, page, pageSize })`.
- Reset restores the default filter/status/empty query and issues one request.
- Trash view: only `notice-detail`, `notice-restore-trash`; no edit/submit/publish/retract/create-revision/archive/restore-archive/trash. Ordinary view: no `notice-restore-trash`; archive/restore only as state permits. Guard every row action with `!row.trashed` where it is an ordinary authoring/management action.
- Use `row.trashed` from the API, not `appliedSearch.filter === 'trash'`, to decide row behavior. The filter is a view; the row fact is authorization/state.

4. In `NoticeDetailDrawer`:

- Hide all ordinary lifecycle authoring actions when `notice.trashed` is true; show only a read-only trash explanation and, if the current revision is eligible, “从回收站恢复” under the existing action key.
- Keep the content visible for an authorized manager.
- Add a status badge/label for trashed that is distinct from `ARCHIVED`; text and a non-color cue are required.
- History rows become expandable (use `el-collapse` or a shared disclosure) showing body lines, audience, published/retracted time and `acknowledgementCount`. Do not add a second request per row; the revisions payload already carries the facts.

5. Update the historical `Notice` type in `frontend/src/modules/reporting/api.ts` only if the old legacy module still imports it. If it is dead, do not touch it; confirm no runtime import before deciding.

#### Reason

Searching only the current page produces false negatives and a false total. Offering actions the server will reject is a usability and correctness bug. The trash fact must come from the server, not from which tab happens to be open.

#### Risk

- `SearchPanel` emits a normalized object; changing the shape affects the existing Query/Reset tests. Update them to assert the new request params exactly.
- The status filter and the `filter` enum can conflict (`filter=unread&status=DRAFT`). Define the semantics in the UI: viewer filters (unread/acknowledged) and lifecycle status are mutually exclusive; switching one clears the other, or the server applies both and the UI says so. Do not silently AND two filters and show an empty table without explanation.
- The detail drawer is also used in standalone templates mode; do not apply trash action rules there.
- Existing CSS token tests must continue to pass; use `var(--v25-*)` only.

#### Verification

Run from repo root:

```bash
pnpm --dir frontend exec vitest run tests/unit/NoticeLifecycle.spec.ts tests/unit/NoticeDetailTabs.spec.ts tests/unit/ReportingWorkspace.spec.ts
pnpm --dir frontend typecheck
```

New tests:

- typing a keyword and pressing Query sends `q` to the server exactly once; changing a select does not send;
- status filter sends `status` and the table renders the server response; total is not recomputed from the visible page;
- trash row shows only restore-trash and no ordinary edit/submit/archive/restore; ordinary row never shows restore-trash;
- history row renders the prior body and non-zero acknowledgement count;
- token-only style test still passes.

---

### Step 7

#### Target

- Add: `frontend/tests/e2e/real/support/sessionApi.ts` (shared `browserFetch` + `idempotency`)
- Modify: `frontend/tests/e2e/real/notice-lifecycle.spec.ts` (import the shared helper; add real-stack evidence)
- Modify: `frontend/tests/e2e/real/journeys.spec.ts` (draft-first create + explicit approval/publish chain)

#### Current Behavior

The dashboard test posts `POST /notices` and expects the dashboard to show the title. Under the accepted draft-first contract, the newly created row is a DRAFT and the dashboard only lists published notices.

#### Change

1. Replace the direct-create expectation with a complete, real, deterministic publish chain:

```ts
const title = `Synthetic dashboard notice ${Date.now()}`

const created = await api('POST', '/v1/engagement/notices', {
  title,
  body: 'Synthetic notice created by the real-backend dashboard journey.',
  audience: 'ALL',
  audienceLabel: 'All employees',
  requiresAck: false,
}, `synthetic-dashboard-notice-${Date.now()}`)
expect(created.status).toBe(201)
expect(created.body.data.status).toBe('DRAFT')
const id = created.body.data.id as number

const submitted = await api('POST', `/v1/engagement/notices/${id}/submit`, {}, `synthetic-dashboard-submit-${id}`)
expect(submitted.status).toBe(201)
const caseId = submitted.body.data.approval_case_id as number

const decided = await api('POST', `/v1/engagement/notices/${id}/decision`, {
  action: 'APPROVE',
  comment: 'Synthetic real-stack dashboard approval.',
}, `synthetic-dashboard-decision-${id}`)
expect(decided.status).toBe(200)

const published = await api('POST', `/v1/engagement/notices/${id}/publish`, {}, `synthetic-dashboard-publish-${id}`)
expect(published.status).toBe(200)
expect(published.body.data.status).toBe('PUBLISHED')

await page.goto('/dashboard')
await expect(page.getByTestId('dashboard-section-changes')).toContainText(title)
```

`browserFetch` is currently **module-private** in `notice-lifecycle.spec.ts`; do not import a non-exported function. Move it, unchanged in behavior, into a shared real-E2E helper (for example `frontend/tests/e2e/real/support/sessionApi.ts`) that exports `browserFetch` and `idempotency`, then import it from both specs. This helper must call the application through the browser's authenticated cookies plus the CSRF endpoint; do not fall back to `page.request` for commands requiring session/CSRF.

2. Use the real HR session’s own submit and decision calls. `NoticeApprovalWorkflowAdapter::ensureTemplate()` assigns the `hr_review` node to role `HR_ADMIN`; `demo.hr` is seeded with `HR_ADMIN`, and `DecisionService` contains no self-approval prohibition. If a concrete run shows the task assigned elsewhere, stop and report the environment mismatch; do not forge a capability, patch a Workflow row, or bypass authorization to make the test pass.

3. Extend `notice-lifecycle.spec.ts` only for the new server contract:

- create → publish revision 1 → retract → create revision 2 → attempt publish revision 1 → expect conflict and verify revision 1 snapshot count/IDs unchanged;
- `?q=` returns a server-filtered total;
- trash row cannot be submitted through the API (already covered by backend tests; keep the E2E at the user-visible read-only denial level).

#### Reason

The old journey actively asserts the removed behavior. Leaving it means the test suite documents a contract that the backend intentionally broke.

#### Risk

- The real-stack test depends on MFA settings. `IAM_MFA_ENABLED` defaults false; if the local environment enables it, publish/decision/retract need a fresh step-up. The test must either assert the MFA-required denial (negative evidence) or use the real MFA enrollment/step-up flow; do not disable MFA in config for a PASS.
- The dashboard test creates data in the demo database. Use a unique title and idempotency key; do not rely on a fixed notice ID.
- The Workflow template is created lazily by `submit()`; the first real submit may create it. That is accepted existing behavior.

#### Verification

Run with a running real backend and Vite:

```bash
pnpm --dir frontend exec playwright test --config=playwright.real.config.ts tests/e2e/real/journeys.spec.ts tests/e2e/real/notice-lifecycle.spec.ts --project=real-chromium
```

Expected: the dashboard journey passes only after the explicit publish chain; the read-only employee denial still passes; no console/page error boundary.

---

### Step 8

#### Target

- Documentation: `docs/implementation/v27/notice-lifecycle-signoff.md`
- Documentation: `docs/implementation/v27/permission-matrix.csv`
- Contract: `docs/openapi/openapi.yaml`
- Generated artifacts only via repository generators.

#### Current Behavior

The signoff claims PASS while the implementation misses effective status in the ordinary read path, history evidence, trash submission blocking and independent publisher service authorization. The permission matrix still records retract under manage on several rows.

#### Change

1. Update the signoff:
   - replace the PASS rows for list/detail effective status, complete history, trash gating, independent publisher and filter behavior with `FAIL (found post-merge)` until the corresponding verification is run;
   - after verification, record the actual commands, counts and residual baseline failures; never claim unrun checks as PASS;
   - add a short "Post-merge defect remediation" section listing the eight defects, their root cause, the Step that fixed each and the exact regression test.
2. Update `permission-matrix.csv` retract rows to `engagement.notice.publish` where ADR-0044 already says so. Do not change role grants; `HR_ADMIN` already has publish.
3. Update `docs/openapi/openapi.yaml`:
   - list query params `q` and `status`;
   - `Notice.trashed` and the effective-vs-stored status description;
   - revision history acknowledgement semantics;
   - keep `NoticeRevisionEnvelope` shape consistent with the server.
4. Run the generators/checks from the **repository root** and commit generated outputs together:
   ```bash
   pnpm actions:generate
   pnpm openapi:generate
   pnpm openapi:check
   pnpm actions:check
   ```
   `openapi:generate` is the root workspace wrapper (`scripts/frontend-workspace.mjs openapi:generate`); do not run the frontend-local `openapi:generate` directly.
   If `actions:generate` changes counts, inspect the diff and update the documented expected counts only if the change is genuinely caused by this plan. Do not hand-edit generated files.

#### Reason

Contracts are law. A PASS signoff that contradicts code is worse than an honest FAIL; it prevents the next reviewer from trusting the evidence.

#### Risk

- Generated artifacts can create a large unrelated diff. If the generator output includes unrelated drift, stop and isolate it; do not commit unrelated changes.
- The OpenAPI `Notice` schema is used by generated types; additive fields are safe, but changing required fields can break the frontend build. Keep new fields optional unless every producer emits them.
- The permission matrix is a review artifact; changing it does not grant access. Do not also edit role templates unless a test proves a missing intended grant.

#### Verification

```bash
pnpm openapi:validate
node deploy/scripts/openapi-lint.mjs
pnpm openapi:check
pnpm actions:check
cd backend && ../.tools/php/php.exe artisan capability:audit && ../.tools/php/php.exe artisan arch:test
```

Expected: all pass, or any baseline-only failure is identified with the same result on untouched `main`.

---

## 4. Changed Files Tracking

Final, actual modifications only.

| File | Action | Change |
| --- | --- | --- |
| `backend/app/Modules/Engagement/Http/Controllers/NoticeController.php` | Modify | Accept `q` and `status` list query parameters |
| `backend/app/Modules/Engagement/Providers/EngagementServiceProvider.php` | Modify | Inject `AuditRecorder` and `NoticeApprovalPort` into `NoticeService` |
| `backend/app/Modules/Engagement/Services/NoticeAccessPolicy.php` | Modify | Add publish-class object-scope checks (`canPublish`, `canPublishAudience`) |
| `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php` | Modify | Add current-revision/trash guard, idempotent evidence-preserving publish, truthful per-revision history acknowledgement facts, `trashed` payload field |
| `backend/app/Modules/Engagement/Services/NoticeService.php` | Modify | Effective Workflow status in ordinary payload, server `q`/`status` filtering with visible total, `trashed` field, retract current/trash guard |
| `backend/tests/Feature/Engagement/NoticeApprovalProjectionTest.php` | Modify | List/detail effective status, keyword/status filtering and per-revision history count regressions |
| `backend/tests/Feature/Engagement/NoticeLifecycleAuthorizationTest.php` | Modify | Publish-only non-author success and object-scope denial regressions |
| `backend/tests/Feature/Engagement/NoticeRevisionIntegrityTest.php` | Modify | Old-revision publish conflict, repeat-publish evidence identity, contradictory-evidence fail-closed |
| `backend/tests/Feature/Engagement/NoticeTrashLifecycleTest.php` | Modify | Trashed aggregate rejects submit/decide/publish/retract/archive/remind; restore-trash still succeeds |
| `backend/tests/Feature/Engagement/V27RoleAudienceTest.php` | Modify | Replace illegal published-then-reset fixture with a genuine first-publication fixture |
| `docs/implementation/v27/notice-lifecycle-signoff.md` | Modify | Record eight post-merge defects, corrected contract notes and actual verification disposition |
| `docs/implementation/v27/permission-matrix.csv` | Modify | Retract rows use `engagement.notice.publish` |
| `docs/openapi/openapi.yaml` | Modify | Document `q`/`status`, `trashed`, effective-vs-stored status |
| `frontend/src/generated/api.ts` | Modify | Regenerated from the OpenAPI contract |
| `frontend/src/modules/reporting/components/NoticeComposer.vue` | Modify | Stop bypassing dirty-close confirmation; save before submit |
| `frontend/src/modules/reporting/components/NoticeDetailDrawer.vue` | Modify | Trash-aware actions and expandable per-revision facts |
| `frontend/src/modules/reporting/components/noticeApi.ts` | Modify | Object list query with `q`/`status`; `trashed` normalisation |
| `frontend/src/modules/reporting/pages/NoticesPage.vue` | Modify | Server-side keyword/status filters, no page-local filtering, trash-aware actions and marker |
| `frontend/src/stores/app.ts` | Modify | Shell unread badge uses the resource notice query and server total |
| `frontend/tests/e2e/real/journeys.spec.ts` | Modify | Dashboard journey creates a draft then submits/approves/publishes explicitly |
| `frontend/tests/e2e/real/notice-lifecycle.spec.ts` | Modify | Use shared session helper; add server keyword/status assertions |
| `frontend/tests/e2e/real/support/sessionApi.ts` | Add | Shared browser-cookie/CSRF real-API helper |
| `frontend/tests/unit/NoticeDetailTabs.spec.ts` | Modify | Fixture gains `trashed` |
| `frontend/tests/unit/NoticeLifecycle.spec.ts` | Modify | Dirty-close, save-before-submit, server-query and trash-action regressions |
| `frontend/tests/unit/ReportingWorkspace.spec.ts` | Modify | Fixture gains `trashed` |
| `docs/superpowers/plans/2026-12-04-notice-lifecycle-defect-remediation-implementation-plan.md` | Add | This implementation plan and execution record |

## Plan Adjustment` section before continuing.

---

### Step 1

#### Target

- File: `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php`
- File: `backend/app/Modules/Engagement/Services/NoticeService.php` (`retract` only)
- Add a private aggregate-state guard; apply it to `submit`, `decide`, `publish`, `retract` (currently in `NoticeService::retract`), `archive`, `remind`.
- `restoreTrash` gets the inverse guard: it must require the aggregate to be trashed, the notice to be the aggregate's current revision, and a recognized prior status.
- Test file: `backend/tests/Feature/Engagement/NoticeRevisionIntegrityTest.php` (new cases) and `backend/tests/Feature/Engagement/NoticeTrashLifecycleTest.php` (new cases).

#### Current Behavior

`submit()`, `decide()`, `publish()`, `archive()`, `restoreTrash()` and `remind()` load only the `notices` row, then call `canManage()` and inspect `status`. They never verify `current_revision_id` or `trashed_at`. `retract()` lives in `NoticeService`, also without an aggregate check. `publish()` deletes and re-inserts snapshots even when a revision is already `PUBLISHED` (it returns before the transaction only when the stored status is already `PUBLISHED` at read time, but two concurrent publish calls or a stale stored state can reach the delete branch). `restoreTrash()` does check `trashed_at !== null`, but does not verify that the notice is the aggregate's current revision.

#### Change

1. Add a private helper in `NoticeGovernanceService`:

```php
/**
 * Load the aggregate under the same transaction lock as the notice row and
 * return the revision only when it is the aggregate's current revision and
 * the aggregate is not trashed. A historical revision is never mutable.
 *
 * @return array{notice: Notice, aggregate: NoticeAggregate}
 */
private function currentRevisionOrFail(Notice $notice): array
{
    $aggregate = NoticeAggregate::query()
        ->whereKey((int) $notice->aggregate_id)
        ->lockForUpdate()
        ->first();

    if ($aggregate === null) {
        throw new ConflictException('The notice has no aggregate provenance.', [
            'reason' => 'NOTICE_AGGREGATE_MISSING',
            'status' => (string) $notice->status,
        ]);
    }

    if ($aggregate->trashed_at !== null) {
        throw new ConflictException('A trashed aggregate must be restored before any lifecycle action.', [
            'reason' => 'NOTICE_TRASHED',
            'status' => (string) $notice->status,
        ]);
    }

    if ((int) $aggregate->current_revision_id !== (int) $notice->id) {
        throw new ConflictException('Only the current revision can change lifecycle state.', [
            'reason' => 'NOTICE_NOT_CURRENT_REVISION',
            'status' => (string) $notice->status,
        ]);
    }

    return ['notice' => $notice, 'aggregate' => $aggregate];
}
```

2. Call the helper immediately after the existing authorization check and before status checks in `submit`, `decide`, `publish`, `archive`, `remind`. In `submit`, `decide`, `publish`, lock the notice row first (as today), then call the helper; the helper locks the aggregate. Keep the lock order consistent: **notice row → aggregate row** for these paths. For `retract`, add an equivalent helper to `NoticeService` using the existing aggregate model.

3. **Do not apply `currentRevisionOrFail()` to `restoreTrash()`.** Restore's precondition is the inverse: `aggregate.trashed_at !== null` and `current_revision_id === notice.id`. Keep the existing trashed check and add the current-revision check:

```php
if ($aggregate === null
    || $aggregate->trashed_at === null
    || (int) $aggregate->current_revision_id !== (int) $notice->id) {
    throw new ConflictException('Only the current trashed notice can be restored.', [
        'reason' => 'NOTICE_NOT_TRASHED',
        'status' => (string) $notice->status,
    ]);
}
```

Then restore the prior eligible status as today.

4. Change `publish()` so an already-published revision is idempotent *before any snapshot write*:

```php
if ($notice->status === Notice::STATUS_PUBLISHED) {
    $this->currentRevisionOrFail($notice);

    return $this->noticesPayload($principal, $notice, $today);
}
```

Do not run `NoticeAudienceSnapshot::delete()`/recreate. The only snapshot write is on the first transition to `PUBLISHED`; guard it with an existence check:

```php
$snapshotExists = NoticeAudienceSnapshot::query()
    ->where('notice_id', (int) $notice->id)
    ->exists();

if ($snapshotExists) {
    throw new ConflictException('Published evidence already exists for this revision.', [
        'reason' => 'NOTICE_PUBLICATION_EVIDENCE_EXISTS',
        'status' => (string) $notice->status,
    ]);
}
```

Replace the existing delete-and-recreate block with a single first-publication insert loop. If a stored status is `APPROVED` but evidence already exists, fail closed with the conflict above rather than overwriting it; do not return success silently.

5. Add the same current/trash assertion at the start of the aggregate mutations that currently lack it. Keep `createNextRevision` and `trash` as they are (they already check both facts); do not duplicate the helper there unless the refactor is behavior-identical and covered by tests.

6. Add a comment on `publish()` documenting: first publish writes one snapshot per revision and one revision-keyed notification; a repeat returns the existing projection; snapshots/notifications are never deleted by later lifecycle commands.

#### Reason

This closes three P1 defects at their common source: historical revisions can currently be mutated; trash can currently be escaped; and publication evidence can be rewritten. A single guard keeps future lifecycle additions from re-introducing the same gap.

#### Risk

- Lock ordering: `submit`/`publish` already lock the notice row; the new aggregate lock must always come second. A different order in another method can deadlock on MySQL. Keep all added locks inside the existing `DB::transaction`.
- Idempotent replay: the command runner replays a stored response before executing the operation, so a legitimate retry must still return 200. The new guard must not turn an idempotent replay into a 409.
- Existing tests may create fixtures with a stale `current_revision_id`; fix the fixture, not the guard.

#### Verification

Run from `backend`:

```bash
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='NoticeRevisionIntegrityTest|NoticeTrashLifecycleTest|NoticeLifecycleLockTest' --colors=never
```

Expected: all tests pass. New tests must prove:

- retract + `createNextRevision` then publish the old revision → 409; the old snapshot IDs and notification count are unchanged;
- publish the same current revision twice with different idempotency keys → both projections describe the same snapshot IDs, notification count remains one per recipient;
- trashed aggregate: submit/decide/publish/retract/archive/remind return a stable conflict and leave rows untouched; restore-trash still succeeds for the current trashed revision and restores the prior eligible status without republishing;
- every rejected call leaves `audit_events` and evidence counts unchanged where the current tests already assert that pattern.

---

### Step 2

#### Target

- File: `backend/app/Modules/Engagement/Services/NoticeAccessPolicy.php`
- File: `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php`
- File: `backend/app/Modules/Engagement/Services/NoticeService.php` (retract)
- Test file: `backend/tests/Feature/Engagement/NoticeLifecycleAuthorizationTest.php`

#### Current Behavior

Non-author lifecycle calls go through `canManage()`, which requires `engagement.notice.manage` on company/audience org/self. A user with only `engagement.notice.publish` (the intended independent publisher) sees publish/retract/decide actions in the projection but is rejected by the service. A manage-only actor is correctly denied by the route, but the service has no explicit publisher object check.

#### Change

1. Add a narrow object-scope method to `NoticeAccessPolicy`:

```php
/**
 * Object scope for publish-class actions. This answers "may this principal
 * act on this notice?" without requiring the authoring capability. It is not
 * a replacement for the route capability or for the draft/archive/trash
 * management check.
 */
public function canPublish(Principal $principal, Notice $notice, string $businessDate): bool
{
    if ((int) $notice->created_by === $principal->userId()) {
        return true;
    }

    return $this->canPublishAudience($principal, (array) $notice->audience_json, $businessDate);
}
```

2. Implement `canPublishAudience()` by reusing the same anchor checks as `canManageAudience()` but with capability `engagement.notice.publish`:

```php
$iamDate = $this->iamAuthorizationDate();
$employmentId = $principal->employmentId()
    ?? $this->people->employmentForUser($principal->userId());
$snapshot = $employmentId !== null
    ? $this->people->employmentSnapshot($employmentId, $businessDate)
    : null;

if ($snapshot !== null
    && $this->authorizer->allows($principal, 'engagement.notice.publish', AnchorRef::company(), $iamDate)) {
    return true;
}

foreach (array_values(array_unique($orgIds)) as $orgId) {
    if ($orgId <= 0) {
        continue;
    }

    if ($this->authorizer->allows($principal, 'engagement.notice.publish', AnchorRef::orgUnit($orgId), $iamDate)
        || $this->authorizer->allows($principal, 'engagement.notice.publish', AnchorRef::orgSubtree($orgId), $iamDate)) {
        return true;
    }
}

if ($snapshot?->orgUnitId !== null
    && $this->authorizer->allows($principal, 'engagement.notice.publish', AnchorRef::orgUnit((int) $snapshot->orgUnitId), $iamDate)) {
    return true;
}

return $this->authorizer->allows($principal, 'engagement.notice.publish', AnchorRef::self(), $iamDate);
```

3. In `NoticeGovernanceService::decide`, `publish` and in `NoticeService::retract`, replace the `canManage()` call with `canPublish()`. Keep the existing route middleware and MFA requirements unchanged. Do **not** replace `canManage()` in create/update/submit/create-next-revision/archive/trash/restore-trash/remind/audience-preview.

4. Keep `NotFoundOrForbiddenException` so unauthorized callers cannot distinguish missing from out-of-scope.

#### Reason

The action catalog already treats `engagement.notice.publish` as the authority for publish/retract/decide. The object-scope question is separate and must not silently require the authoring capability. This aligns UI projection, route middleware and service authorization.

#### Risk

- Widening: a publisher must still pass the object anchor. Tests must prove a publisher outside the notice audience/org is denied.
- Conflict-of-interest policy is not being changed here. Do not add or remove Workflow assignee checks.
- `NoticeAccessPolicy::canManage()` remains the authoring/management scope; changing its semantics would affect create/update/archive/trash.

#### Verification

Run:

```bash
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='NoticeLifecycleAuthorizationTest|NoticePermissionProjectionTest|NoticeGovernanceTest' --colors=never
```

Expected: pass. New cases:

- publish-only actor with company-scoped publish can decide, publish, retract a notice they can act on;
- publish-only actor outside the audience/org anchor gets 404/403 and no state change;
- manage-only actor still gets 403 on publish/retract/decide;
- route-level MFA/CSRF negatives remain covered by `tests/Authorization/endpoint_matrix.php` (matrix metadata) and the existing feature tests when MFA is enabled.

---

### Step 3

#### Target

- File: `backend/app/Modules/Engagement/Services/NoticeService.php`
- File: `backend/app/Modules/Engagement/Http/Controllers/NoticeController.php`
- Test file: `backend/tests/Feature/Engagement/NoticeApprovalProjectionTest.php` (extend)
- Test file: `backend/tests/Feature/Engagement/NoticeReadsAndReminderTest.php` or a new focused list test (add list/keyword/paging cases)

#### Current Behavior

`payload()` returns stored status. `list()` has no `q`/`status` parameters; it applies row scope after materializing the filtered collection, computes `total` from that in-memory collection and then slices. There is no index/query-level total for a non-manager view. `NoticesPage` does its own page-local keyword filter on top.

#### Change

1. Inject `NoticeApprovalPort` into `NoticeService` (constructor dependency) and add a private effective-status resolver that mirrors `NoticeGovernanceService::effectiveStatus()` exactly:

```php
private function effectiveStatus(Notice $notice): string
{
    if ($notice->status !== Notice::STATUS_PENDING_APPROVAL || $notice->approval_case_id === null) {
        return (string) $notice->status;
    }

    $case = $this->approval->find((int) $notice->approval_case_id);
    $caseStatus = strtoupper((string) ($case['status'] ?? ''));

    return match ($caseStatus) {
        'APPROVED' => Notice::STATUS_APPROVED,
        'REJECTED' => Notice::STATUS_REJECTED,
        default => (string) $notice->status,
    };
}
```

Use it in `payload()` for `'status'`; keep `'storedStatus' => (string) $notice->status`. Also add `'trashed' => $notice->aggregate?->isTrashed() ?? false` and ensure the aggregate relation is loaded for list/detail payloads (see Step 5).

2. Extend controller validation:

```php
'q' => ['nullable', 'string', 'max:120'],
'status' => ['nullable', 'string', 'in:DRAFT,PENDING_APPROVAL,APPROVED,REJECTED,PUBLISHED,RETRACTED,ARCHIVED'],
```

and pass them to `NoticeService::list`.

3. In `list()`:

- Validate `status` against the same enum; trim `q`; treat blank as absent.
- Apply `q` at query level with a whitelisted `LIKE` over `title` and `body` (and, for the manager view, optionally `audience_json->label`). Do not search arbitrary JSON. Use `%` escaping for `%`/`_` if the project's existing search helpers do; otherwise keep the pattern simple and covered by tests.
- Apply `status` at query level as a **superset**: a filter for `APPROVED` or `REJECTED` also matches stored `PENDING_APPROVAL`, because the Workflow decision can be newer than the notice cache. For all other statuses, match the stored status directly. When `filter=trash`, ignore `status`; the view is defined by aggregate trash state.
- Materialize the query result **after** the DB predicates (`filter`/trash, `q`, stored-status superset). Then apply, in order: (a) `canRead()` row scope; (b) effective-status resolution when a `status` filter was requested; (c) the exact status check. Compute `total` from that fully visible, exact set. Only then slice with the requested page/page-size.
- Do **not** page in SQL and then recompute a different total, and do **not** claim `total` from a raw clone query that has not yet been row-scope-filtered. Materializing the narrowed set is acceptable for the notice workspace; if notice volume later makes it a problem, the follow-up is a scope-aware SQL projection, not a dishonest count.
- Keep `filter=trash` manager-only semantics. The existing route capability is `engagement.notice.read`; the service must not expose trashed rows to non-managers. Use the existing `canManage()` for the trash view filter and fail closed (403/empty) rather than returning trash to ordinary readers.

4. Keep `storedStatus` for the UI diagnostic line, but stop using it for action decisions. Update the tests that asserted `data.status == PENDING_APPROVAL` after a generic Workflow approval to assert `APPROVED` and `storedStatus == PENDING_APPROVAL`.

#### Reason

A single effective-status projection eliminates the list/detail/history contradiction. Query-level `status`/`q` filtering and a pre-slice total make the reported count truthful and avoid the page-local filter defect.

#### Risk

- `canRead()` is not a pure SQL predicate (it checks live audience membership and, for published rows, a snapshot). A naive move to SQL would change access semantics. Keep the policy authoritative; document the materialization boundary.
- The approval port may be called per pending row when an approval-state filter is requested. Bound this to the narrowed candidate set and eager-load `aggregate`; do not call Workflow for irrelevant rows. A stored-`PENDING_APPROVAL` row with an `APPROVED` case must be included in an `APPROVED` query and must not also appear in a `PENDING_APPROVAL` query; the implementation must resolve its effective status once per row and reuse it for both filtering and payload.
- Existing clients that send neither `q` nor `status` must see unchanged behavior (other than the now-correct effective status).

#### Verification

Run:

```bash
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='NoticeApprovalProjectionTest|NoticeAudienceTest|NoticeReadsAndReminderTest|V27RoleAudienceTest' --colors=never
```

New tests:

- Generic Workflow approval followed by `GET /notices` and `GET /notices/{id}` returns `status=APPROVED`, `storedStatus=PENDING_APPROVAL`;
- `?q=unique-title&page=1&page_size=1` returns the matching row and `total=1` even when the unfiltered page 1 would not contain it;
- `?status=DRAFT` excludes published/archived/trashed; `?status=PUBLISHED` includes only visible published rows; `?filter=trash` is manager-only;
- page/size changes keep total stable and do not duplicate or drop rows.

---

### Step 4

#### Target

- File: `frontend/src/modules/reporting/components/NoticeComposer.vue`
- Test file: `frontend/tests/unit/NoticeLifecycle.spec.ts` (new composer close/submit cases)

#### Current Behavior

The drawer’s `close-request` is wired to `close()`, which emits `closed` to the parent. `FormDrawer` emits `close-request` exactly when it is about to show the dirty confirmation, so the parent unmounts immediately. `submitForApproval()` submits the already-saved `current.value.id` without saving form changes.

#### Change

1. Change the composer-to-drawer wiring to a local request-close handler that never unmounts the parent:

```vue
<FormDrawer
  ...
  @update:model-value="(open: boolean) => { if (!open) emit('closed') }"
  @close-request="() => undefined"
>
```

`FormDrawer` already owns the dirty dialog and emits `update:modelValue=false` only when the user confirms discard (or when the form is clean). Do not duplicate the confirmation in the composer.

2. Make the composer’s explicit “取消” button follow the same path: it must not call `close()` directly when dirty. Either let the footer button trigger the drawer’s close request (preferred), or implement a local `requestClose()` that only emits `closed` when `!dirty.value`; but the canonical pattern in `RoleAuthorizationDrawer` is to set `dirty` and let the shared drawer ask. Do not create a second modal.

3. Change `submitForApproval()` to save first:

```ts
async function submitForApproval(): Promise<void> {
  if (busy.value || !validate()) return
  submitting.value = true
  formError.value = ''
  try {
    const saved = current.value === null
      ? await createDraft(draftInput())
      : await updateDraft(current.value.id, draftInput())
    current.value = saved
    const result = await submitNotice(saved.id)
    current.value = result.notice
    emit('submitted', result.notice)
  } catch (reason) {
    applyError(reason, '公告未提交审批')
  } finally {
    submitting.value = false
  }
}
```

Keep `saveDraft()` for the explicit save button. Ensure `busy` prevents double submit while both writes run. The save must use the same validation and draft payload as `saveDraft`; do not duplicate payload construction.

4. Parent `NoticesPage` must only clear `composerOpen/composerNotice` on `closed` (already `@closed="closeComposer"`); it must not close on `submitted`/`saved` before the user sees the result. Keep the existing `onComposerSubmitted` behavior after a successful submit (close, select detail, reload).

#### Reason

This prevents silent loss of unsaved edits and prevents submitting a stale revision. It reuses the shared drawer’s dirty confirmation rather than inventing a second dialog.

#### Risk

- `FormDrawer` emits `update:modelValue=false` after `discardAndClose`; ensure the parent unmounts only then.
- `busy` drives `confirmLoading` and disables actions; submissions must not be blocked by the dirty state.
- Tests using teleported drawers need the existing stubs; do not weaken production wiring for tests.

#### Verification

Run from repo root:

```bash
pnpm --dir frontend exec vitest run tests/unit/NoticeLifecycle.spec.ts
```

New tests:

- type a title/body, click cancel/close → the drawer’s dirty confirmation is shown and the composer still exists; “继续编辑” preserves values; “放弃并关闭” emits `closed` and the parent removes it. The shared primitive’s own behavior is already covered by `frontend/tests/unit/sharedUiPrimitives.spec.ts` ("does not close immediately when dirty"); this test must prove the **composer no longer bypasses it**, including that `close-request` does not itself emit `closed`;
- edit a saved DRAFT, click submit → `PATCH /notices/{id}` fires before `POST /notices/{id}/submit`; a save failure prevents submit and keeps the drawer open;
- new draft submit → create fires before submit.

---

### Step 5

#### Target

- File: `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php` (`revisions`, `noticesPayload`)
- File: `backend/app/Modules/Engagement/Services/NoticeService.php` (payload relation loading)
- Test file: `backend/tests/Feature/Engagement/NoticeApprovalProjectionTest.php` and `NoticeDraftLifecycleTest.php`

#### Current Behavior

`revisions()` maps each Notice through `noticesPayload()`, which sets `acknowledgementCount => 0` and `acknowledged => false`. The payload does already expose `body`, `audience`, `audienceLabel`, `audienceCount`, `requiresAck`, `publishedAt`, `retractedAt` and revision metadata; the defective part is that the acknowledgement facts are fabricated. The frontend history row only renders title/audience/count/time, so even the available body is not shown.

#### Change

1. Make the governance payload’s acknowledgement fields truthful, scoped to the exact revision:

```php
'acknowledgementCount' => (int) NoticeAcknowledgement::query()
    ->where('notice_id', (int) $notice->id)
    ->count(),
'acknowledged' => NoticeAcknowledgement::query()
    ->where('notice_id', (int) $notice->id)
    ->where('user_id', $principal->userId())
    ->exists(),
```

2. Keep `acknowledgementCount` for historical revisions even after retraction/archival. Do not join it to the aggregate or current revision. For a revision with no snapshot (never published), the count is 0 — that is a fact, not a synthetic value.

3. Load `aggregate` before payload mapping in `revisions()` and in `NoticeService` list/show to avoid an N+1 query for `is_current`/`trashed`. Use `->with('aggregate')` or set the relation explicitly after fetching.

4. If history must include the immutable audience snapshot itself, add a read-only field derived from `notice_audience_snapshots` for that revision. Minimal accepted shape: keep `audienceCount` as the stored publication count and add `snapshotRecipientCount` only if it differs. Do not expose user IDs in the history payload; the existing `/audience` and `/reads` endpoints remain the manager-only detailed evidence endpoints. The requirement is to show *facts*, not to turn history into a PII export.

5. Update `docs/openapi/openapi.yaml` `Notice` schema to include `trashed` and document that `status` is effective and `storedStatus` is the cache. Include the new `type`/`properties` without changing required fields unless the server always emits them.

#### Reason

The history API currently returns an assertion (`0`) that is false for prior revisions. Managers cannot validate what was published or who acknowledged it. This is a data-truth defect, not cosmetic.

#### Risk

- The `Notice` schema is shared by list/detail/history. Adding `trashed` is additive; do not make it required unless every producer emits it (both `NoticeService` and `NoticeGovernanceService` must).
- Counting per revision could be N+1 for history lists. Bound the history to the aggregate's revision count; if it grows, add an aggregate query with `groupBy(notice_id)` rather than per-row queries. Do not add a cache that can go stale.
- `acknowledged` in a history row for the current manager means "this manager acknowledged that revision", not "the audience is fully acknowledged". Keep the field name and document it; do not repurpose it.

#### Verification

Run:

```bash
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='NoticeApprovalProjectionTest|NoticeDraftLifecycleTest|V27RoleAudienceTest' --colors=never
```

New test:

- create/approve/publish revision 1, add two acknowledgement rows on revision 1, retract, create revision 2; `GET /notices/{revision1}/revisions` returns revision 1 with its body/audience and `acknowledgementCount=2`, revision 2 with `0`; the detail for revision 2 does not inherit revision 1 counts.

---

### Step 6

#### Target

- File: `frontend/src/modules/reporting/components/noticeApi.ts`
- File: `frontend/src/modules/reporting/pages/NoticesPage.vue`
- File: `frontend/src/modules/reporting/components/NoticeDetailDrawer.vue`
- Test files: `frontend/tests/unit/NoticeLifecycle.spec.ts`, `NoticeDetailTabs.spec.ts`, `ReportingWorkspace.spec.ts`

#### Current Behavior

`listNotices(filter, page, pageSize)` sends only those three params. `NoticesPage` filters the visible page by keyword and exposes only five filter values. Trash rows render ordinary edit/submit/archive/restore-archive controls. History only shows a summary row.

#### Change

1. Extend the client list signature and transport:

```ts
export type NoticeListQuery = {
  filter?: 'all' | 'unread' | 'acknowledged' | 'managed' | 'trash'
  status?: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'PUBLISHED' | 'RETRACTED' | 'ARCHIVED'
  q?: string
  page?: number
  pageSize?: number
}

export async function listNotices(query: NoticeListQuery = {}): Promise<NoticeListResult> {
  const raw = await resourceGet<unknown>('/v1/engagement/notices', {
    filter: query.filter ?? 'all',
    status: query.status,
    q: query.q?.trim() || undefined,
    page: query.page ?? 1,
    page_size: query.pageSize ?? 20,
  })
  ...
}
```

Update every direct caller of `components/noticeApi.listNotices`: `NoticesPage.vue::load()` and `frontend/tests/unit/NoticeLifecycle.spec.ts` (which currently calls `listNotices('all', 1, 20)` and `listNotices('managed', 2, 5)`). Use one object signature; do not leave a positional shim.

`frontend/src/stores/app.ts` calls `getApi().notices.listNotices('unread')` on the **legacy** `ApiAdapter` (`frontend/src/api/contracts.ts` / `http.ts` / `mocks/adapter.ts`), not on `components/noticeApi.ts`. That legacy `publishNotice()` still posts to `/v1/engagement/notices` as if it published. Confirm first whether `stores/app.ts` is the only legacy notice consumer (it is, apart from the dead `modules/reporting/api.ts` duplicate). If it is, migrate the shell badge to `components/noticeApi.listNotices({ filter: 'unread', page: 1, pageSize: 50 })` and derive the badge from `total`, then remove the now-unused legacy `publishNotice` path only if a repository-wide import check proves no remaining consumer. If that removal would exceed this plan, keep the legacy adapter untouched and add a Plan Adjustment; do not silently leave two contradictory notice clients.

Do not change the shell badge to depend on a paged page length without explaining the cap. The badge is a cross-page counter; use the server total or a dedicated count, and do not fetch an unbounded list.

2. Add `trashed: boolean` to the `Notice` type and normaliser:

```ts
trashed: raw.trashed === true,
```

3. In `NoticesPage`:

- `defaultSearch` becomes `{ filter, status, query }`; `SearchPanel` gets a second `SearchField` for lifecycle status. Show status options only when the caller can manage notices (or when the filter is `managed`/`trash`), consistent with the existing permission gate. The full planned filter set must be reachable: the existing `all`, `unread`, `acknowledged`, `managed`, `trash` views plus lifecycle `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `PUBLISHED`, `RETRACTED`, `ARCHIVED` statuses. The accepted plan’s “all, unread, managed, draft, pending, published, retracted, archived, trash” list predates the already-shipped `acknowledged` view; keep it, do not delete it. A practical mapping is to keep `filter` for viewer mode and add `status` for lifecycle state; do not overload `filter=trash` with `status`.
- `tableRows` becomes a plain mapping of `notices.value`; remove the page-local `.filter(...)` predicate.
- `applySearch` passes `{ filter, status, q }` to `load()`; `load()` calls `listNotices({ filter, status, q, page, pageSize })`.
- Reset restores the default filter/status/empty query and issues one request.
- Trash view: only `notice-detail`, `notice-restore-trash`; no edit/submit/publish/retract/create-revision/archive/restore-archive/trash. Ordinary view: no `notice-restore-trash`; archive/restore only as state permits. Guard every row action with `!row.trashed` where it is an ordinary authoring/management action.
- Use `row.trashed` from the API, not `appliedSearch.filter === 'trash'`, to decide row behavior. The filter is a view; the row fact is authorization/state.

4. In `NoticeDetailDrawer`:

- Hide all ordinary lifecycle authoring actions when `notice.trashed` is true; show only a read-only trash explanation and, if the current revision is eligible, “从回收站恢复” under the existing action key.
- Keep the content visible for an authorized manager.
- Add a status badge/label for trashed that is distinct from `ARCHIVED`; text and a non-color cue are required.
- History rows become expandable (use `el-collapse` or a shared disclosure) showing body lines, audience, published/retracted time and `acknowledgementCount`. Do not add a second request per row; the revisions payload already carries the facts.

5. Update the historical `Notice` type in `frontend/src/modules/reporting/api.ts` only if the old legacy module still imports it. If it is dead, do not touch it; confirm no runtime import before deciding.

#### Reason

Searching only the current page produces false negatives and a false total. Offering actions the server will reject is a usability and correctness bug. The trash fact must come from the server, not from which tab happens to be open.

#### Risk

- `SearchPanel` emits a normalized object; changing the shape affects the existing Query/Reset tests. Update them to assert the new request params exactly.
- The status filter and the `filter` enum can conflict (`filter=unread&status=DRAFT`). Define the semantics in the UI: viewer filters (unread/acknowledged) and lifecycle status are mutually exclusive; switching one clears the other, or the server applies both and the UI says so. Do not silently AND two filters and show an empty table without explanation.
- The detail drawer is also used in standalone templates mode; do not apply trash action rules there.
- Existing CSS token tests must continue to pass; use `var(--v25-*)` only.

#### Verification

Run from repo root:

```bash
pnpm --dir frontend exec vitest run tests/unit/NoticeLifecycle.spec.ts tests/unit/NoticeDetailTabs.spec.ts tests/unit/ReportingWorkspace.spec.ts
pnpm --dir frontend typecheck
```

New tests:

- typing a keyword and pressing Query sends `q` to the server exactly once; changing a select does not send;
- status filter sends `status` and the table renders the server response; total is not recomputed from the visible page;
- trash row shows only restore-trash and no ordinary edit/submit/archive/restore; ordinary row never shows restore-trash;
- history row renders the prior body and non-zero acknowledgement count;
- token-only style test still passes.

---

### Step 7

#### Target

- Add: `frontend/tests/e2e/real/support/sessionApi.ts` (shared `browserFetch` + `idempotency`)
- Modify: `frontend/tests/e2e/real/notice-lifecycle.spec.ts` (import the shared helper; add real-stack evidence)
- Modify: `frontend/tests/e2e/real/journeys.spec.ts` (draft-first create + explicit approval/publish chain)

#### Current Behavior

The dashboard test posts `POST /notices` and expects the dashboard to show the title. Under the accepted draft-first contract, the newly created row is a DRAFT and the dashboard only lists published notices.

#### Change

1. Replace the direct-create expectation with a complete, real, deterministic publish chain:

```ts
const title = `Synthetic dashboard notice ${Date.now()}`

const created = await api('POST', '/v1/engagement/notices', {
  title,
  body: 'Synthetic notice created by the real-backend dashboard journey.',
  audience: 'ALL',
  audienceLabel: 'All employees',
  requiresAck: false,
}, `synthetic-dashboard-notice-${Date.now()}`)
expect(created.status).toBe(201)
expect(created.body.data.status).toBe('DRAFT')
const id = created.body.data.id as number

const submitted = await api('POST', `/v1/engagement/notices/${id}/submit`, {}, `synthetic-dashboard-submit-${id}`)
expect(submitted.status).toBe(201)
const caseId = submitted.body.data.approval_case_id as number

const decided = await api('POST', `/v1/engagement/notices/${id}/decision`, {
  action: 'APPROVE',
  comment: 'Synthetic real-stack dashboard approval.',
}, `synthetic-dashboard-decision-${id}`)
expect(decided.status).toBe(200)

const published = await api('POST', `/v1/engagement/notices/${id}/publish`, {}, `synthetic-dashboard-publish-${id}`)
expect(published.status).toBe(200)
expect(published.body.data.status).toBe('PUBLISHED')

await page.goto('/dashboard')
await expect(page.getByTestId('dashboard-section-changes')).toContainText(title)
```

`browserFetch` is currently **module-private** in `notice-lifecycle.spec.ts`; do not import a non-exported function. Move it, unchanged in behavior, into a shared real-E2E helper (for example `frontend/tests/e2e/real/support/sessionApi.ts`) that exports `browserFetch` and `idempotency`, then import it from both specs. This helper must call the application through the browser's authenticated cookies plus the CSRF endpoint; do not fall back to `page.request` for commands requiring session/CSRF.

2. Use the real HR session’s own submit and decision calls. `NoticeApprovalWorkflowAdapter::ensureTemplate()` assigns the `hr_review` node to role `HR_ADMIN`; `demo.hr` is seeded with `HR_ADMIN`, and `DecisionService` contains no self-approval prohibition. If a concrete run shows the task assigned elsewhere, stop and report the environment mismatch; do not forge a capability, patch a Workflow row, or bypass authorization to make the test pass.

3. Extend `notice-lifecycle.spec.ts` only for the new server contract:

- create → publish revision 1 → retract → create revision 2 → attempt publish revision 1 → expect conflict and verify revision 1 snapshot count/IDs unchanged;
- `?q=` returns a server-filtered total;
- trash row cannot be submitted through the API (already covered by backend tests; keep the E2E at the user-visible read-only denial level).

#### Reason

The old journey actively asserts the removed behavior. Leaving it means the test suite documents a contract that the backend intentionally broke.

#### Risk

- The real-stack test depends on MFA settings. `IAM_MFA_ENABLED` defaults false; if the local environment enables it, publish/decision/retract need a fresh step-up. The test must either assert the MFA-required denial (negative evidence) or use the real MFA enrollment/step-up flow; do not disable MFA in config for a PASS.
- The dashboard test creates data in the demo database. Use a unique title and idempotency key; do not rely on a fixed notice ID.
- The Workflow template is created lazily by `submit()`; the first real submit may create it. That is accepted existing behavior.

#### Verification

Run with a running real backend and Vite:

```bash
pnpm --dir frontend exec playwright test --config=playwright.real.config.ts tests/e2e/real/journeys.spec.ts tests/e2e/real/notice-lifecycle.spec.ts --project=real-chromium
```

Expected: the dashboard journey passes only after the explicit publish chain; the read-only employee denial still passes; no console/page error boundary.

---

### Step 8

#### Target

- Documentation: `docs/implementation/v27/notice-lifecycle-signoff.md`
- Documentation: `docs/implementation/v27/permission-matrix.csv`
- Contract: `docs/openapi/openapi.yaml`
- Generated artifacts only via repository generators.

#### Current Behavior

The signoff claims PASS while the implementation misses effective status in the ordinary read path, history evidence, trash submission blocking and independent publisher service authorization. The permission matrix still records retract under manage on several rows.

#### Change

1. Update the signoff:
   - replace the PASS rows for list/detail effective status, complete history, trash gating, independent publisher and filter behavior with `FAIL (found post-merge)` until the corresponding verification is run;
   - after verification, record the actual commands, counts and residual baseline failures; never claim unrun checks as PASS;
   - add a short "Post-merge defect remediation" section listing the eight defects, their root cause, the Step that fixed each and the exact regression test.
2. Update `permission-matrix.csv` retract rows to `engagement.notice.publish` where ADR-0044 already says so. Do not change role grants; `HR_ADMIN` already has publish.
3. Update `docs/openapi/openapi.yaml`:
   - list query params `q` and `status`;
   - `Notice.trashed` and the effective-vs-stored status description;
   - revision history acknowledgement semantics;
   - keep `NoticeRevisionEnvelope` shape consistent with the server.
4. Run the generators/checks from the **repository root** and commit generated outputs together:
   ```bash
   pnpm actions:generate
   pnpm openapi:generate
   pnpm openapi:check
   pnpm actions:check
   ```
   `openapi:generate` is the root workspace wrapper (`scripts/frontend-workspace.mjs openapi:generate`); do not run the frontend-local `openapi:generate` directly.
   If `actions:generate` changes counts, inspect the diff and update the documented expected counts only if the change is genuinely caused by this plan. Do not hand-edit generated files.

#### Reason

Contracts are law. A PASS signoff that contradicts code is worse than an honest FAIL; it prevents the next reviewer from trusting the evidence.

#### Risk

- Generated artifacts can create a large unrelated diff. If the generator output includes unrelated drift, stop and isolate it; do not commit unrelated changes.
- The OpenAPI `Notice` schema is used by generated types; additive fields are safe, but changing required fields can break the frontend build. Keep new fields optional unless every producer emits them.
- The permission matrix is a review artifact; changing it does not grant access. Do not also edit role templates unless a test proves a missing intended grant.

#### Verification

```bash
pnpm openapi:validate
node deploy/scripts/openapi-lint.mjs
pnpm openapi:check
pnpm actions:check
cd backend && ../.tools/php/php.exe artisan capability:audit && ../.tools/php/php.exe artisan arch:test
```

Expected: all pass, or any baseline-only failure is identified with the same result on untouched `main`.

---

## 4. Changed Files Tracking

Initialize during execution. Every file touched must be added here in the same work session.

| File | Action | Reason |
| ---- | ------ | ------ |
| `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php` | Modify | Current-revision/trash guard; immutable first-publish; truthful history acknowledgement facts |
| `backend/app/Modules/Engagement/Services/NoticeService.php` | Modify | Effective status in ordinary payload; server status/q filtering; current-revision guard for retract; aggregate relation loading |
| `backend/app/Modules/Engagement/Services/NoticeAccessPolicy.php` | Modify | Separate publish object scope from authoring/manage scope |
| `backend/app/Modules/Engagement/Http/Controllers/NoticeController.php` | Modify | Accept `q` and `status` list params |
| `backend/app/Modules/Engagement/Providers/EngagementServiceProvider.php` | Modify | Wire `NoticeApprovalPort` into `NoticeService` for effective status |
| `backend/tests/Feature/Engagement/NoticeApprovalProjectionTest.php` | Modify | List/detail effective status and history acknowledgement coverage |
| `backend/tests/Feature/Engagement/NoticeRevisionIntegrityTest.php` | Modify | Old revision cannot be republished; snapshot IDs unchanged |
| `backend/tests/Feature/Engagement/NoticeTrashLifecycleTest.php` | Modify | Trashed aggregate rejects submit/decide/publish/retract/archive/remind |
| `backend/tests/Feature/Engagement/NoticeLifecycleAuthorizationTest.php` | Modify | Publisher-only object-scope success/denial |
| `backend/tests/Feature/Engagement/NoticeDraftLifecycleTest.php` | Modify | History/revision non-current guard evidence |
| `backend/tests/Feature/Engagement/NoticeLifecycleLockTest.php` | Modify | Lock-order/state-guard regression if behavior changes |
| `frontend/src/modules/reporting/components/noticeApi.ts` | Modify | `q`/`status` list query; `trashed` field |
| `frontend/src/modules/reporting/pages/NoticesPage.vue` | Modify | Server-side search/status filters; trash-aware actions; no page-local keyword filter |
| `frontend/src/modules/reporting/components/NoticeComposer.vue` | Modify | Dirty-close path; save-before-submit |
| `frontend/src/modules/reporting/components/NoticeDetailDrawer.vue` | Modify | Trash-aware actions; expandable historical facts |
| `frontend/src/stores/app.ts` | Modify | Update the unread badge call to the new list signature |
| `frontend/tests/e2e/real/support/sessionApi.ts` | Add | Export the shared browser-cookie/CSRF API helper used by real notice journeys |
| `frontend/tests/unit/NoticeLifecycle.spec.ts` | Modify | Request-param, trash action, dirty-close and save-before-submit regressions |
| `frontend/tests/unit/NoticeDetailTabs.spec.ts` | Modify | History facts and trash detail behavior |
| `frontend/tests/unit/ReportingWorkspace.spec.ts` | Modify | List signature/action-gate updates |
| `frontend/tests/e2e/real/journeys.spec.ts` | Modify | Draft-first create + explicit approval/publish chain |
| `frontend/tests/e2e/real/notice-lifecycle.spec.ts` | Modify | Real-stack old-revision publish conflict and history evidence |
| `docs/openapi/openapi.yaml` | Modify | `q`/`status` params; `trashed`; effective/stored status; history semantics |
| `docs/implementation/v27/notice-lifecycle-signoff.md` | Modify | Correct PASS/FAIL claims and record remediation evidence |
| `docs/implementation/v27/permission-matrix.csv` | Modify | Retract capability alignment with ADR-0044 |
| Generated action/OpenAPI artifacts | Modify (generated) | Only as produced by repository generators; no hand edits |

---

## Plan Adjustment

> Use only if execution discovers that the plan is incomplete or inaccurate. Each entry must state: original plan, new finding, why the change is necessary, and the added scope. Do not edit code beyond the approved scope until this section is approved.

### Adjustment 1 — fixture-only correction for first-publication transaction coverage

**Approved by:** Product owner, 2026-12-04.

**Original plan:** Step 1 keeps publication evidence immutable and makes a repeat
publish of an already-published revision return the existing projection. The plan's
`$snapshotExists` example described a `NOTICE_PUBLICATION_EVIDENCE_EXISTS` conflict.

**New finding:** `V27RoleAudienceTest::test_publish_resolves_recipients_inside_the_publication_transaction`
called `publishNoticeFixture()` (which submits, approves and publishes), then manually
reset the stored status from `PUBLISHED` to `APPROVED` and published again. That fixture
manufactured an impossible "APPROVED with existing publication evidence" state. The
failure did not show a conflict between immutability and the transaction assertion.

**Why necessary:** the test's purpose is to prove that audience resolution and the
notice lock happen inside the *first* publication transaction. Reusing a published
record silently tests a replay instead, and would require weakening evidence
immutability to pass.

**Adjustment (no production-scope expansion):**

1. Repair the fixture: create the draft, set it directly to `APPROVED`, and assert there
   are no `notice_audience_snapshots` or `NOTICE_PUBLISHED` notifications **before**
   installing the DB listener and calling `/publish` for the first time. Keep every
   existing transaction-level and lock assertion.
2. Keep the production rules separate and unchanged:
   - current revision already `PUBLISHED` → idempotent projection, no audience
     re-resolution, no notification, no snapshot mutation;
   - non-current, retracted or trashed revision → reject publish;
   - stored `APPROVED` but snapshot evidence already exists → fail closed with
     `NOTICE_PUBLICATION_EVIDENCE_EXISTS`, preserving the evidence (do not delete,
     rebuild, or silently treat as normal publication).
3. Strengthen `test_republishing_with_a_new_idempotency_key_does_not_expand_frozen_recipients()`
   to assert notification count and snapshot IDs are unchanged in addition to the
   existing frozen-recipient assertions.
4. Add a regression test for the anomalous `APPROVED` + existing-evidence state that
   asserts `409 NOTICE_PUBLICATION_EVIDENCE_EXISTS` and byte-identical evidence rows.

No migrations, no production authorization changes, and no relaxation of ADR-0044.

---

## 5. Verification Checklist

### Main flow

- [ ] Create draft (DRAFT, revision 1, no snapshot/notification).
- [ ] Edit + reload the saved draft; no publish side effect.
- [ ] Submit → Workflow decision → list/detail show effective APPROVED/REJECTED while `storedStatus` remains the cache.
- [ ] Publish only the current approved revision; exactly one snapshot set and one notification per recipient.
- [ ] Retract the current published revision; create the next revision; old evidence unchanged.
- [ ] Publish the new revision independently; the prior revision stays RETRACTED and its facts are unchanged.

### Related flows

- [ ] Alert/notification inbox re-authorizes the exact revision and fails closed after retraction/expiry/audience loss.
- [ ] Dashboard and workspace notice panels exclude trashed aggregates and show only published notices.
- [ ] Archive vs trash remain distinct; archive is not available on a trashed revision; restore-trash does not republish.
- [ ] History is manager-only, ordered newest first, and shows old body/audience/ack facts.
- [ ] `stores/app.ts` unread badge uses the same list contract and does not break on the new query shape.

### Edge and negative cases

- [ ] Old/non-current revision: update/submit/decide/publish/retract/archive/trash/remind all fail closed.
- [ ] Trashed aggregate: all lifecycle mutations fail closed; only restore-trash succeeds for a manager.
- [ ] Already-published revision: repeat publish is idempotent and leaves snapshot IDs/counts unchanged.
- [ ] A revision whose Workflow case is missing/unknown falls back to stored status and never fabricates approval.
- [ ] Publisher-only actor succeeds within object scope; fails outside company/org/self scope; manage-only fails publish/retract/decide.
- [ ] MFA enabled: publish/retract/decision without fresh step-up return `MFA_STEP_UP_REQUIRED`; disabled default keeps local integration usable.
- [ ] Keyword/status filters: total equals the full filtered set; changing a select alone makes no request; Query/Reset each make exactly one.
- [ ] Unsaved editor: close shows discard confirmation; continue preserves; discard closes; save failure prevents submit and keeps the drawer open.
- [ ] Trash row: only trash detail/restore; ordinary row never shows restore-trash.

### Tests

- [ ] Backend focused suites:
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='Notice' --colors=never
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/NoticePermissionProjectionTest.php --colors=never
  ```
- [ ] Backend contract/authorization:
  ```bash
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='GapCompletionCapabilityMatrixTest|V27RegisteredResourceContractTest' --colors=never
  ../.tools/php/php.exe artisan capability:audit
  ../.tools/php/php.exe artisan arch:test
  ```
- [ ] Pint on touched backend files:
  ```bash
  ../.tools/php/php.exe vendor/bin/pint --test app/Modules/Engagement tests/Feature/Engagement tests/Feature/IAM/NoticePermissionProjectionTest.php
  ```
- [x] Frontend unit:
  ```bash
  pnpm --dir frontend exec vitest run tests/unit/NoticeLifecycle.spec.ts tests/unit/NoticeDetailTabs.spec.ts tests/unit/NoticesAudience.spec.ts tests/unit/ReportingWorkspace.spec.ts tests/unit/NotificationFactsBoundary.spec.ts
  ```
- [ ] Real browser:
  ```bash
  pnpm --dir frontend exec playwright test --config=playwright.real.config.ts tests/e2e/real/journeys.spec.ts tests/e2e/real/notice-lifecycle.spec.ts --project=real-chromium
  ```

### Build / lint / typecheck

- [x] `pnpm --dir frontend typecheck`
- [x] `pnpm --dir frontend lint`
- [x] `pnpm --dir frontend run build` with `VITE_API_MODE=http` (or `pnpm build` as configured)
- [x] `pnpm openapi:validate`
- [x] `node deploy/scripts/openapi-lint.mjs`
- [x] `pnpm openapi:check`
- [x] `pnpm actions:check`
- [x] `node scripts/audit_action_manifest.mjs`
- [ ] Product audits affected by this change (`ui-primitives`, `page-model`, `copy`, `route-coverage`); record any baseline-only failure and prove it exists on untouched `main`.

### Evidence and reporting

- [ ] Record exact commands, exit status, test counts/assertions and any skips.
- [ ] For every failure, distinguish `BASELINE FAIL` (same on `main`) from `NEW FAIL`.
- [ ] Do not claim a full `gate:all` or production rollout; state `NOT RUN` explicitly.
- [ ] Update the signoff only with evidence that was actually produced.

---

## Execution Log

本节记录公告缺陷整改的历史实施。此后的实际执行状态见 [2026-12-04 V2.7 验收整改签核](../../implementation/v27/acceptance-audit-remediation-signoff.md)。已勾选的项目有相应命令或断言，未勾选项目保留原验收条件。

### Step 1 — completed

- Added `currentRevisionOrFail()` to `NoticeGovernanceService`; applied to submit/decide/publish/archive/remind.
- Added the equivalent current/trash guard to `NoticeService::retract`.
- `restoreTrash` keeps the inverse guard plus current-revision check.
- Publish is evidence-preserving: PUBLISHED replays idempotently; existing evidence on any other status fails closed.
- Verification: revision/trash/lock suites PASS (12 tests / 94 assertions); evidence suites PASS (36 / 288).

### Step 2 — completed

- Added `canPublish()` / `canPublishAudience()` and switched decide/publish/retract object authorization to it.
- Verification: authorization/projection/governance suites PASS (14 tests / 115 assertions).

### Step 3 — completed

- Ordinary payload projects `effectiveStatus()`; `storedStatus` retained as cache.
- Added `q`/`status` validation and server-side filtering with visible total computed before paging; added `trashed`.
- Verification: projection suite PASS (2 tests / 17 assertions); wider suite PASS after fixture adjustment.

### Step 4 — completed

- `close-request` no longer emits `closed`; `FormDrawer` owns dirty confirmation.
- Submit validates and saves the current form before calling submit.
- Verification: `NoticeLifecycle.spec.ts` PASS.

### Step 5 — completed

- `noticesPayload()` counts acknowledgements by exact revision ID; history eager-loads aggregate; `trashed` added.
- Verification: projection/draft/role-audience suites PASS (35 tests / 283 assertions).

### Step 6 — completed

- `noticeApi` object query; page no longer filters the current page; status filter; trash actions derive from `row.trashed`; detail drawer historical facts.
- Shell unread badge migrated off the legacy adapter.
- Verification: lifecycle/detail/reporting suites PASS (29 tests); typecheck PASS; lint PASS.

### Step 7 — code completed; real execution NOT RUN

- Extracted shared real-E2E session helper.
- Dashboard journey now creates a draft and explicitly submits, approves and publishes.
- Real lifecycle journey asserts server keyword/status filtering.
- NOT RUN: real Playwright journey (requires real backend, Vite and demo password).

### Step 8 — completed

- Updated OpenAPI, regenerated `frontend/src/generated/api.ts`, updated signoff and permission matrix.
- Verification: openapi generate/check/validate/lint PASS; actions check PASS; capability audit OK; architecture boundaries OK.

### Final verification summary

- Backend focused notice suites: PASS — 66 tests / 550 assertions.
- Frontend focused lifecycle suites: PASS — 29 tests.
- Frontend typecheck: PASS.
- Frontend lint: PASS.
- Frontend build (`VITE_API_MODE=http`): PASS, only the existing >1200 kB chunk warning.
- Full frontend unit suite: 16 failed / 897 passed; identical 16 failures in the same 9 files reproduce on the untouched baseline (16 failed / 893 passed). The change adds 4 passing tests and no new failing file.
- Broad `--filter=Notice` backend run: 4 errors from MySql84 suites because `V27_MYSQL84_RUN_ID` is unset; environment-only, not executed.
- PHPStan, UI-primitives audit, real Playwright lifecycle and full `gate:all`: NOT RUN in this session.
