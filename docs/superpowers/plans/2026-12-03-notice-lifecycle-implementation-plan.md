# Announcement Lifecycle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the employee-announcement lifecycle—persistent drafts, edit, submit/approve, publish, retract, revision history, archive/restore, recoverable trash—and deliver a coherent V2.6-style management workspace without weakening V2.7 authorization or rewriting published facts.

**Architecture:** Engagement owns logical notice aggregates, immutable revision rows, publication snapshots, acknowledgements, reminders and trash provenance. A notice revision is the unit of editing, approval and publication. Creating a notice persists a DRAFT; publishing always goes through the explicit publish command. Workflow remains the authoritative approval case; notice approval status is projected from the case rather than duplicated through a second Workflow state machine. Archive and trash are distinct: archive files an eligible current revision, trash hides a whole logical aggregate only while its current revision is DRAFT or RETRACTED. The workbench uses the existing V2.6 page, table, search, form and overlay primitives, with server-side paging and explicit page/action authorization.

**Tech Stack:** Laravel/PHP 8.4, PHPUnit, OpenAPI 3.1, Vue 3.5, TypeScript, Pinia, Element Plus, Vitest, Playwright, pnpm.

## Global Constraints

- **Baseline:** implement on `main` at or after `cf07cc36` (`merge(v2.7): integrate sanitized IAM remediation snapshot`). V2.6 and V2.7 are merged; do not use the old `.worktrees/v27-iam-remediation` worktree as the implementation baseline.
- **Authorization is per role and permission chain**, not universal access: capability + anchor/data scope + role page assignment + active page/action projection + capability-guarded API + object/audience policy. Menu groups remain display-only.
- **No authorization bypass.** Every new `/v1` route is capability-guarded and object-scoped. UI action visibility is not authorization.
- **Published content is immutable.** A published revision is never edited in place. Retract it before creating the next draft. Prior audience snapshots, notifications and acknowledgements remain bound to the prior revision.
- **One writer per table.** Engagement alone writes notice aggregates, revisions, snapshots, acknowledgements, reminders and notice audit. Workflow/Reporting consume contracts and projections.
- **Forward-only migrations only.** Never edit a merged migration. Add anonymous-class migrations with generated unused timestamps. UTC storage; business dates use the shared clock/calendar contract.
- **OpenAPI 3.1 is the API source of truth.** Every route lands with its OpenAPI operation, authorization negatives, action manifest entry, generated artifacts and tests in the same change.
- **Do not change the Workflow state machine, payroll algorithms or generic IAM evaluator.** Approval consistency is achieved by reading the authoritative case, not by adding a second notice approval machine.
- **Synthetic data only.** Tests use synthetic titles, names and identifiers. Never commit real employee data, credentials, `.env`, databases or vendor artifacts.
- **V2.6 UI contracts:** `PageShell`, `DataTable`, `SearchPanel`/`SearchField`, `BusinessForm`/`BusinessField`, `FormDrawer`/`FormDialog`, compact lazy pickers. Element Plus remains the only component library.
- **TDD where meaningful.** Write the failing test, observe the expected failure, implement the minimum, then green. Report unrun checks as NOT RUN; never claim PASS without output.

---

## Plan Adjustment (2026-12-04)

### Original plan

The first plan was written while V2.7 was still an uncommitted worktree. It assumed:

- implementation in `.worktrees/v27-iam-remediation`;
- a new Workflow DomainEffect to synchronize generic case decisions;
- direct-publish compatibility as an open decision;
- trash authority as an open decision;
- revision/deep-link and republish-notification semantics as open decisions;
- a placeholder migration path.

### New verified facts

- V2.7 is fully merged into `main` at `cf07cc36`; the main checkout is clean apart from this untracked plan file.
- V2.6 primitives and the existing notice page, API, OpenAPI, action manifest and tests are present on `main`.
- `POST /v1/engagement/notices` currently saves a draft only when `approval_required=true`; otherwise it publishes immediately using `engagement.notice.manage`.
- `POST /v1/engagement/notices/{notice}/retract` currently uses `engagement.notice.manage`, while the capability catalog defines retraction under `engagement.notice.publish`.
- `NoticeGovernanceService::publish()` already re-reads the Workflow case, but the list/detail payload uses the stored notice status. A generic Workflow decision can therefore leave the stored status stale.
- Workflow `materializeOutcome()` covers REJECT/RETURN but not WITHDRAW, and `ensureTemplate()` reuses the existing published template version. A new DomainEffect alone cannot guarantee consistency for all existing and future notice approval cases.
- `notice_audience_snapshots`, `notice_acknowledgements` and notice notification payloads all reference the notice row ID. Keeping one row per revision preserves those facts without repointing historical references.

### Accepted decisions

1. **Baseline:** `main` at `cf07cc36` or later.
2. **Draft first:** `POST /v1/engagement/notices` creates a DRAFT only. It never publishes and never sends notifications. Submission and publication are explicit commands.
3. **Publish authority:** only `POST /notices/{notice}/publish` publishes. It requires `engagement.notice.publish` plus the existing MFA step-up. `POST /notices/{notice}/retract` moves to the same capability and MFA policy.
4. **Revision model:** one logical aggregate, many immutable revision rows. `notices.id` remains the revision ID used by all historical evidence. `notice_aggregates.id` is the logical ID. New revisions receive their own notice row, aggregate ID, revision number and previous-revision link.
5. **Editing:** only the current DRAFT revision can be edited. A retracted revision cannot be edited directly; creating the next draft copies its content/audience into a new revision. Published revisions are read-only.
6. **Approval:** Workflow is authoritative. The notice-specific decision command writes the immediate cache; list/detail reads and publish resolve the effective status from the case. No second approval state machine and no new Workflow effect are introduced.
7. **Archive vs trash:** archive is revision-level filing and remains reversible. Trash is logical-aggregate soft deletion, only allowed while the current revision is DRAFT or RETRACTED. Restore returns the aggregate to that prior eligible state without republishing. There is no permanent purge endpoint.
8. **Trash authority:** reuse `engagement.notice.manage`. Trash is recoverable and restricted to non-published current revisions; do not add a broad new capability for this lifecycle.
9. **Deep links:** notification and URL links resolve the exact revision ID. After retraction, ordinary recipients lose access; managers can open the historical revision through the authorized history view. Never silently redirect an old acknowledgement link to a newer revision.
10. **Republish notifications:** each published revision gets its own audience snapshot and notification event key (`notice-published:{revisionId}`). Previous acknowledgements remain historical and do not count as acknowledgement of the new revision.
11. **API compatibility:** the old implicit direct-publish behavior is intentionally removed. All in-repo callers, fixtures, OpenAPI and action labels must save a draft and then submit/publish explicitly. Document the change in the API contract.

---

## 1. Goal and Product Contract

### In scope

1. Create a persistent DRAFT; save, reopen and update it without publishing or notifying.
2. Submit a DRAFT for approval; approve/reject through the existing Workflow case; publish approved material through the explicit publish command.
3. Retract a published revision; create the next editable DRAFT revision from the retracted content; republish as a new immutable revision.
4. View revision history: logical ID, revision number, state, author, content, audience snapshot, approval case, publication time, retraction time and acknowledgement evidence.
5. Archive/restore the current revision with the existing provenance safeguards.
6. Move a logical aggregate to recoverable trash and restore it. Trash is distinct from archive and does not erase evidence.
7. Workbench table with explicit Query/Reset, server paging, status/revision-aware detail, create/edit forms, history, archive/trash actions and permission-aware action rendering.
8. Synchronized OpenAPI, action manifest, generated API/action artifacts, endpoint authorization matrix and tests.

### Out of scope

- Permanent purge/hard delete, retention duration, legal hold, deletion of audit/notification/acknowledgement facts, bulk lifecycle operations.
- Editing a published revision in place, retroactively changing its recipient snapshot, or treating archive/retract as deletion.
- Changing the Workflow state machine, adding a second approval evaluator, or changing payroll/business algorithms.
- Multi-company/tenant behavior, new UI libraries or unrelated V2.6 page migrations.

### Acceptance criteria

- `POST /notices` returns a DRAFT and creates no snapshot, notification or acknowledgement.
- A saved draft survives reload and can be updated without publishing.
- Published revisions reject content updates. Editing requires retraction and creation of the next revision.
- Publishing a revision snapshots the current audience and emits one revision-specific notification; the previous revision's snapshot/notifications/acknowledgements remain unchanged.
- A generic Workflow APPROVE/REJECT is reflected by the notice list/detail effective status; the notice-specific endpoint and explicit publish continue to work.
- Trash only accepts a logical aggregate whose current revision is DRAFT/RETRACTED; restore does not republish. Archive remains a separate state and action.
- Every new route has capability middleware, object scope, OpenAPI and action coverage. A manager without publish capability cannot publish or retract. No role receives universal access.
- The page uses V2.6 primitives, server paging and explicit action gates; no auto-query on selector change; loading/empty/error/forbidden/partial states are covered.

---

## 2. Current Understanding (Verified on `main`)

### Baseline

- `main` HEAD: `cf07cc36`; V2.6 and V2.7 are merged.
- `AGENTS.md` requires no authorization bypass, one-writer-per-table, forward-only migrations, OpenAPI as source of truth, UTC storage and TDD where practical.
- The V2.6 design rules are in `docs/05-ui-guidelines.md` and ADR-0041. The V2.7 IAM rules are in `AGENTS.md` section 19–22.

### Existing notice capability and authorization

- Capability catalog:
  - `engagement.notice.read` — read;
  - `engagement.notice.manage` — create/update;
  - `engagement.notice.publish` — publish/retract, high risk with `notice_publish` step-up;
  - `engagement.notice.export` — export, high risk.
- Existing routes:
  - `GET /v1/engagement/notices` and `/{notice}` — read;
  - `POST /v1/engagement/notices` — manage; currently direct-publishes by default;
  - `POST /{notice}/submit` — manage;
  - `POST /{notice}/decision` — publish + MFA;
  - `POST /{notice}/publish` — publish + MFA;
  - `POST /{notice}/retract` — manage (inconsistent with the capability definition);
  - `GET /{notice}/audience`, `/{notice}/reads`, `/{notice}/reads/export`;
  - `GET /notices/archive`, `POST /{notice}/archive`, `POST /{notice}/restore`;
  - template and reminder operations.
- `NoticeAccessPolicy` checks author/audience/object scope; `isTarget()` requires a live audience match plus a frozen snapshot for published reads. This is the model for revision-aware access.
- Role templates grant notice read/manage/publish/export to HR_ADMIN. The page/action projection is separate from capability grants.

### Existing data and lifecycle

- `notices` has one mutable row with `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `PUBLISHED`, `RETRACTED`, `ARCHIVED`.
- `notice_audience_snapshots` has `unique(notice_id, user_id)`.
- `notice_acknowledgements` has `unique(notice_id, user_id)`.
- `notifications` has `unique(event_key, user_id)`; notice payloads are limited to `notice_id` and `requires_ack`.
- Archive stores `archive_previous_status`, archive actor/time/reason and fails closed on unknown provenance.
- There is no persistent draft-edit command, revision entity/table, trash state, trash list or restore-trash command.
- `NoticeService::create()` resolves audience and, unless approval is required, immediately creates snapshots and sends `NOTICE_PUBLISHED`.
- `NoticeGovernanceService::submit()` opens the Workflow case; `decide()` writes the returned case status into the notice; `publish()` re-reads the case but requires the stored notice status to be `APPROVED`.
- `NoticeService::list()` and `payload()` return the stored status. Generic Workflow decisions can leave it stale.

### Existing UI and tests

- `frontend/src/modules/reporting/pages/NoticesPage.vue` already uses `SearchPanel`/`SearchField`, capability booleans and card rows. It has a detail query link and archive/restore controls.
- `NoticeComposer.vue` is a one-shot create/publish form with local confirmation.
- `NoticeDetailDrawer.vue` contains detail, approval, audience, reads and template tabs; it is not consistently a shared overlay.
- `DataTable.vue`, `PageShell.vue`, `BusinessForm.vue`, `BusinessField.vue`, `FormDrawer.vue`, `FormDialog.vue` exist and should be reused.
- Existing backend tests: `NoticeAudienceTest`, `NoticeGovernanceTest`, `NoticeLifecycleLockTest`, `NoticeReadsAndReminderTest`, `NoticeRestoreProvenanceTest`.
- Existing frontend tests: `ReportingWorkspace.spec.ts`, `NoticeDetailTabs.spec.ts`, `NoticesAudience.spec.ts`, `NotificationFactsBoundary.spec.ts`, `noticeFoldDeletion.spec.ts`.

---

## 3. Design Approach and Rejected Alternatives

### Chosen: logical aggregate + immutable revision rows

`notice_aggregates` owns logical identity and trash provenance. Each `notices` row is one immutable-once-published revision:

- `notice_aggregates`: `id`, `current_revision_id`, `trashed_at`, `trashed_by`, `trash_reason`, `trash_previous_status`, timestamps.
- `notices`: existing columns plus `aggregate_id`, `revision_no`, `previous_revision_id`.
- Existing notice rows backfill an aggregate whose ID equals the notice ID; `current_revision_id` equals the notice ID; revision number is 1.
- New revision rows have a new notice ID, the same aggregate ID, `revision_no = max + 1`, and the previous revision ID.
- All existing snapshot/acknowledgement/notification references keep pointing at the exact notice revision ID.

Why: it preserves every current ID-based reference, makes publication facts auditable, and avoids changing historical evidence tables.

### Chosen: Workflow case is the approval authority

- The notice-specific decision command calls Workflow and writes the immediate notice status cache.
- `NoticeGovernanceService` exposes an effective-status resolver: if the current revision is `PENDING_APPROVAL` and has an approval case, read the case; map `APPROVED`/`REJECTED` to the notice projection. The list/detail payload uses this effective status.
- `publish()` re-reads the case and permits publication when the case is approved, then writes `PUBLISHED`.
- Generic Workflow decisions do not need a new effect handler, do not require template upgrades, and do not change Workflow behavior.
- The resolver is read-only and never fabricates a status if the case is missing or unknown; it fails closed to the stored status.

Rejected: adding a new DomainEffect for notice approval. It would require a new template version, would not cover existing case snapshots or WITHDRAW, and would couple Engagement to generic effect dispatch for a single cached field.

### Chosen: explicit publication and retraction authority

- Create/update/revision/submit use `engagement.notice.manage`.
- Publish/retract/decision use `engagement.notice.publish` with existing MFA step-up.
- Trash/restore-trash/archive/archive-restore use `engagement.notice.manage`; trash is recoverable and restricted to non-published current revisions.
- No new capability is added. This avoids a role/catalog migration while keeping the dangerous published transitions under the existing high-risk capability.

### Chosen: exact revision deep links

- Notification payloads keep `notice_id`, which is the exact revision ID.
- After retraction, ordinary recipients lose read access to that revision; managers can read it through the authorized history projection.
- The history endpoint returns revisions ordered newest first; historical content and evidence are read-only.

---

## 4. Changed Files Tracking (actual results)

> Recorded after implementation and verification. Paths are relative to the repository root on `feat/notice-lifecycle`.

### Backend: schema, models, services and routes

- **Add:** `backend/database/migrations/2026_12_03_193956_add_notice_aggregates_and_revision_provenance.php`
- **Add:** `backend/app/Modules/Engagement/Models/NoticeAggregate.php`
- **Modify:** `backend/app/Modules/Engagement/Models/Notice.php`
- **Modify:** `backend/app/Modules/Engagement/Providers/EngagementServiceProvider.php` — NoticeService positional wiring corrected after dependency cleanup.
- **Modify:** `backend/app/Modules/Engagement/Services/NoticeService.php`
- **Modify:** `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php`
- **Modify:** `backend/app/Modules/Engagement/Services/EloquentNoticeWorkspaceDirectory.php`
- **Modify:** `backend/app/Modules/Engagement/Http/Controllers/NoticeController.php`
- **Modify:** `backend/app/Modules/Engagement/Http/Controllers/NoticeGovernanceController.php`
- **Modify:** `backend/routes/api.php`

### Tests and authorization evidence

- **Add:** `backend/tests/Feature/Engagement/NoticeDraftLifecycleTest.php`
- **Add:** `backend/tests/Feature/Engagement/NoticeRevisionIntegrityTest.php`
- **Add:** `backend/tests/Feature/Engagement/NoticeApprovalProjectionTest.php`
- **Add:** `backend/tests/Feature/Engagement/NoticeTrashLifecycleTest.php`
- **Add:** `backend/tests/Feature/Engagement/NoticeLifecycleAuthorizationTest.php`
- **Add:** `backend/tests/Feature/IAM/NoticePermissionProjectionTest.php`
- **Modify:** `backend/tests/Feature/Engagement/NoticeAudienceTest.php`
- **Modify:** `backend/tests/Feature/Engagement/NoticeGovernanceTest.php`
- **Modify:** `backend/tests/Feature/Engagement/NoticeReadsAndReminderTest.php`
- **Modify:** `backend/tests/Feature/Engagement/NotificationDeliveryAndRevocationTest.php`
- **Modify:** `backend/tests/Feature/Engagement/V27RoleAudienceTest.php`
- **Modify:** `backend/tests/Authorization/endpoint_matrix.php`
- **Modify:** `backend/tests/Contract/V27RegisteredResourceContractTest.php`
- **Add:** `frontend/tests/unit/NoticeLifecycle.spec.ts`
- **Add:** `frontend/tests/e2e/real/notice-lifecycle.spec.ts`
- **Modify:** `frontend/tests/unit/ReportingWorkspace.spec.ts`
- **Modify:** `frontend/tests/unit/NoticeDetailTabs.spec.ts`
- **Modify:** `frontend/tests/unit/NoticesAudience.spec.ts`
- **Modify:** `frontend/tests/unit/NotificationFactsBoundary.spec.ts`

### Contracts, generated artifacts and frontend

- **Modify:** `docs/openapi/openapi.yaml`
- **Modify:** `docs/generated/action-input.json`
- **Modify (regenerated):** `docs/generated/page-actions.json`
- **Modify (regenerated):** `docs/generated/registered-resources.json`
- **Modify (regenerated):** `backend/app/Modules/IAM/Authorization/pageActions.generated.php`
- **Modify (regenerated):** `backend/app/Modules/IAM/Authorization/registeredResources.generated.php`
- **Modify (regenerated):** `docs/implementation/v27/resource-contract.json`
- **Modify (regenerated):** `docs/implementation/v27/action-disposition.csv`
- **Modify (generated):** `frontend/src/generated/pageActions.ts`, `frontend/src/generated/api.ts`
- **Modify:** `frontend/src/router/registry.ts`
- **Modify:** `frontend/src/modules/reporting/components/noticeApi.ts`
- **Modify:** `frontend/src/modules/reporting/components/NoticeComposer.vue`
- **Modify:** `frontend/src/modules/reporting/components/NoticeDetailDrawer.vue`
- **Modify:** `frontend/src/modules/reporting/pages/NoticesPage.vue`
- **Modify:** `scripts/generate_action_manifest.mjs`, `scripts/audit_action_manifest.mjs`
- **Modify:** `docs/audit/2026-11-25-v11-legacy-routes.md`
- **Modify:** `docs/audit/2026-11-26-v2-action-gaps.json`

### Documentation and evidence

- **Add:** `docs/adr/0044-announcement-revision-and-recoverable-trash.md`
- **Add:** `docs/implementation/v27/notice-lifecycle-signoff.md`
- **Plan:** this file retains the approved plan and the actual tracking above.

No shared UI primitive, ADR-0041, `docs/05-ui-guidelines.md`, generic Workflow state machine or unrelated module was modified.

---

## 5. Implementation Steps

Use TDD where meaningful. Each task ends with an independently testable deliverable. Do not begin coding until this updated plan is approved.

### Task 1 — Lock the accepted lifecycle decisions and authorization matrix

**Files:**
- Add: `docs/adr/0044-announcement-revision-and-recoverable-trash.md`
- Add: `docs/implementation/v27/notice-lifecycle-signoff.md`
- Read: `AGENTS.md`, `docs/05-ui-guidelines.md`, `docs/adr/0041-v26-design-system-and-employee-navigation.md`, `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php`, `backend/tests/Authorization/endpoint_matrix.php`, `docs/generated/action-input.json`.

**Current behavior:** No durable decision record; earlier plan left direct-publish, trash authority, deep-link and notification policy open.

**Change:** Record the 11 accepted decisions from “Plan Adjustment”. Document the authorization matrix: read/manage/publish/export, page/action projection, object scope, MFA for publish/decision/retract, trash under manage restricted to DRAFT/RETRACTED, no purge.

**Reason:** Durable history and permission semantics must be fixed before schema/API/UI work.

**Risk:** If a decision is later changed, migration/API/action work may need rework.

**Verification:** ADR contains context, alternatives, consequences, validation and review triggers. Signoff lists assumptions and evidence placeholders. Confirm ADR 0044 is unused.

- [x] Inspect ADR numbering and current notice capability/action inventory.
- [x] Write ADR-0044 with the accepted decisions.
- [x] Write the signoff skeleton with the authorization matrix.
- [x] Confirm no unresolved “open decision” remains in the plan.

### Task 2 — Add logical aggregates and revision provenance

**Files:**
- Add: `backend/database/migrations/2026_12_04_000100_create_notice_aggregates_and_revision_history.php`
- Add: `backend/app/Modules/Engagement/Models/NoticeAggregate.php`
- Modify: `backend/app/Modules/Engagement/Models/Notice.php`
- Test: `backend/tests/Feature/Engagement/NoticeRevisionIntegrityTest.php`

**Interfaces:**
- `notice_aggregates.id` is the logical notice ID.
- `notice_aggregates.current_revision_id` points to the current `notices.id`.
- `notices.id` remains the revision ID used by snapshots, acknowledgements, notifications, reminders and audit.
- `notices.aggregate_id` references the logical aggregate.
- `notices.revision_no` is monotonic within an aggregate.
- `notices.previous_revision_id` links the prior revision.
- Trash provenance lives on the aggregate: `trashed_at`, `trashed_by`, `trash_reason`, `trash_previous_status`.

**Current behavior:** One mutable notice row is the only content version; all evidence references that row ID.

**Change:** Create the aggregate table and add revision columns. Backfill each existing notice into an aggregate whose ID equals the notice ID; set `current_revision_id` to the notice ID and `revision_no` to 1. Add a unique `(aggregate_id, revision_no)` constraint and indexes for current/trashed lookups. Add model relations/scopes.

**Reason:** Preserve existing evidence IDs while allowing immutable subsequent revisions.

**Risk:** Incorrect backfill can detach evidence or create duplicate logical revisions. Do not repoint or delete existing snapshot/ack/notification rows.

**Verification:**
- Create an existing notice with a snapshot, notification payload and acknowledgement; run the migration; assert content and `notice_id` references survive.
- Assert duplicate `(aggregate_id, revision_no)` fails.
- Assert an aggregate always resolves a current revision.
- Assert rollback does not delete historical evidence unexpectedly.

- [x] Write the failing migration/backfill test.
- [x] Run the focused test and observe the missing schema failure.
- [x] Generate the migration with `php artisan make:migration --no-interaction`.
- [x] Implement the aggregate table, revision columns, backfill and indexes.
- [x] Add model relations/scopes.
- [x] Run the revision-integrity test and aggregate/revision service tests.

### Task 3 — Implement persistent draft create, update and revision creation

**Files:**
- Modify: `backend/app/Modules/Engagement/Services/NoticeService.php`
- Modify: `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php`
- Modify: `backend/app/Modules/Engagement/Services/NoticeAccessPolicy.php`
- Modify: `backend/app/Modules/Engagement/Http/Controllers/NoticeController.php`
- Test: `backend/tests/Feature/Engagement/NoticeDraftLifecycleTest.php`
- Test: `backend/tests/Feature/Engagement/NoticeRevisionIntegrityTest.php`

**Interfaces:**
- `NoticeService::createDraft(Principal, array, ?string $businessDate): array`
- `NoticeService::updateDraft(Principal, int $noticeId, array, ?string $businessDate): array`
- `NoticeGovernanceService::createNextRevision(Principal, int $noticeId, ?string $businessDate): array`
- `Notice` payload includes `logicalId`, `revisionNo`, `previousRevisionId`, `isCurrent`, `effectiveStatus` (or equivalent documented names).

**Current behavior:** `NoticeService::create()` publishes immediately unless approval is requested. There is no update command.

**Change:**
- `POST /notices` creates DRAFT only; resolve audience server-side for validation/count but do not snapshot or notify.
- `PATCH /notices/{notice}` updates only the current DRAFT; reject non-current or non-DRAFT rows with 409.
- `POST /notices/{notice}/revisions` creates a new DRAFT from a RETRACTED current revision; copy title/body/audience/template/expiry/ack, assign next revision number and previous-revision link, and set it current. Reject published/pending/archived/trashed sources.
- Audience resolution and `NoticeAccessPolicy` run on every create/update/revision.
- Existing `publish_at` on a draft is a planned/requested instant; actual publication time is set by publish.

**Reason:** Authors need safe persistence and explicit publication; published facts must remain immutable.

**Risk:** A draft update could accidentally overwrite a published row, or a new revision could reuse the old revision ID and corrupt evidence.

**Verification:**
- Draft create returns DRAFT; no snapshot, notification or acknowledgement rows exist.
- Update persists and survives reload; no notification side effect.
- Published/pending/archived edits return 409 and do not change content.
- Revision creation from RETRACTED makes a new ID, next revision number, same aggregate and a DRAFT; previous revision unchanged.
- Unauthorized/out-of-scope callers get 404/403 without leaking existence.

- [x] Add failing draft create/update/reopen and revision-creation tests.
- [x] Implement the service commands with row locks and transactions.
- [x] Update the controller validation and response shape.
- [x] Re-run focused tests and existing `NoticeGovernanceTest`/`NoticeAudienceTest`.
- [x] Verify no snapshot/notification is created on save.

### Task 4 — Make submission, approval and publication revision-aware

**Files:**
- Modify: `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php`
- Modify: `backend/app/Modules/Engagement/Services/NoticeService.php`
- Modify: `backend/app/Modules/Engagement/Adapters/NoticeApprovalWorkflowAdapter.php`
- Test: `backend/tests/Feature/Engagement/NoticeApprovalProjectionTest.php`
- Test: `backend/tests/Feature/Engagement/NoticeGovernanceTest.php`

**Interfaces:**
- `NoticeGovernanceService::submit(Principal, int $revisionId, string $businessDate): array`
- `NoticeGovernanceService::decide(Principal, int $revisionId, string $action, string $comment, string $businessDate): array`
- `NoticeGovernanceService::publish(Principal, int $revisionId, string $businessDate): array`
- `NoticeGovernanceService::effectiveStatus(Notice $notice): string`
- Workflow case `subject_id` is the exact revision ID.

**Current behavior:** Submit opens a case for the notice ID. Decision writes the stored status. Publish requires stored `APPROVED`. Generic decisions can leave stored status stale.

**Change:**
- Submit only the current DRAFT revision; open a Workflow case with the revision ID and payload containing `notice_id`/`logical_id`/`revision_no`.
- Decision only the revision whose `approval_case_id` matches; write `APPROVED`/`REJECTED` immediately for this command.
- Effective status: if stored status is `PENDING_APPROVAL` and a case exists, read it through `NoticeApprovalPort`; map `APPROVED`/`REJECTED` for list/detail projection without mutating the row. Missing/unknown case fails closed to stored status.
- Publish: require the current revision, re-read the case if present, accept `APPROVED` or an approved case, then write `PUBLISHED`, set actual `publish_at`, snapshot current recipients, emit one revision-keyed notification, and audit.
- Retraction: only a `PUBLISHED` current revision; set `RETRACTED`/`retract_at`; do not delete snapshots, notifications or acknowledgements.
- Ensure no duplicate publication for a revision (idempotent command and snapshot/event uniqueness).

**Reason:** Align the API projection and publication gate with the authoritative Workflow case without changing Workflow internals.

**Risk:** The notice-specific decision and generic decision must not produce different list/detail status; a stale stored status must not block an approved generic decision.

**Verification:**
- Notice-specific APPROVE/REJECT updates the revision and returns correct status.
- Generic Workflow APPROVE/REJECT followed by notice list/detail returns the effective approved/rejected status.
- Publish after generic approval succeeds; publish after generic rejection fails with 409.
- Retraction leaves old snapshots/acknowledgements intact.
- Replay/duplicate publish does not create a second notification or snapshot.

- [x] Write failing tests for draft submit, decision, generic-decision projection, publish and retract.
- [x] Implement revision-aware submit/decision/publish/retract.
- [x] Add the effective-status resolver and use it in list/detail payloads.
- [x] Update `NoticeApprovalWorkflowAdapter` payload/validation for revision IDs.
- [x] Run `NoticeApprovalProjectionTest` and `NoticeGovernanceTest`.

### Task 5 — Add recoverable aggregate trash and archive separation

**Files:**
- Modify: `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php`
- Modify: `backend/app/Modules/Engagement/Services/NoticeService.php`
- Modify: `backend/app/Modules/Engagement/Services/NoticeAccessPolicy.php`
- Modify: `backend/app/Modules/Engagement/Http/Controllers/NoticeGovernanceController.php`
- Test: `backend/tests/Feature/Engagement/NoticeTrashLifecycleTest.php`
- Modify: `backend/tests/Feature/Engagement/NoticeRestoreProvenanceTest.php`

**Interfaces:**
- `NoticeGovernanceService::trash(Principal, int $logicalId, string $reason, string $businessDate): array`
- `NoticeGovernanceService::restoreTrash(Principal, int $logicalId, string $businessDate): array`
- Trash provenance on `notice_aggregates`; no new capability.
- `GET /notices?filter=trash` is manager-only and returns current revisions of trashed aggregates.

**Current behavior:** Archive/restore is revision-level and provenance-checked. There is no trash.

**Change:**
- Trash is allowed only when the current revision is DRAFT or RETRACTED. Record `trashed_at/by/reason/previous_status` on the aggregate. Reject published/pending/approved/rejected/archived current revisions with 409.
- All normal list/detail/dashboard/notification access excludes trashed aggregates. Managers can list trashed aggregates.
- Restore clears aggregate trash fields and restores the prior eligible current revision; it does not publish, submit or reopen approval.
- Archive remains separate: archive is allowed on the current non-trashed revision; archive/restore do not use trash fields.
- Preserve all snapshots/notifications/acknowledgements/audit. No purge route.

**Reason:** Users need recoverable deletion without conflating it with archive or erasing evidence.

**Risk:** Restore could accidentally republish or reopen a prior approval. Keep current revision status as DRAFT/RETRACTED and require explicit submit/publish.

**Verification:**
- DRAFT and RETRACTED aggregates can be trashed/restored.
- PUBLISHED/PENDING/APPROVED/REJECTED/ARCHIVED aggregates cannot be trashed.
- Trashed aggregates are absent from normal list/detail/dashboard.
- Archive and trash transitions are distinguishable in state and audit.
- Prior snapshots/acknowledgements remain unchanged after trash/restore.
- Cross-scope/unauthorized calls return 404/403 without disclosure.

- [x] Add allowed/disallowed trash and restore tests.
- [x] Add archive-vs-trash and evidence-preservation tests.
- [x] Implement aggregate trash/restore with row locks and audit.
- [x] Exclude trashed aggregates from all normal projections.
- [x] Run `NoticeTrashLifecycleTest` and `NoticeRestoreProvenanceTest`.

### Task 6 — Expose lifecycle API and synchronize OpenAPI/action/auth contracts

**Files:**
- Modify: `backend/routes/api.php`
- Modify: notice controllers
- Modify: `docs/openapi/openapi.yaml`
- Modify: `docs/generated/action-input.json`
- Modify: `backend/tests/Authorization/endpoint_matrix.php`
- Modify: contract/action parity tests
- Regenerate: generated action/API artifacts

**Interfaces:**
- `POST /v1/engagement/notices` — create DRAFT, capability `engagement.notice.manage`.
- `PATCH /v1/engagement/notices/{notice}` — update current DRAFT, manage.
- `POST /v1/engagement/notices/{notice}/revisions` — create next DRAFT from RETRACTED, manage.
- `GET /v1/engagement/notices/{notice}/revisions` — revision history, read/manage scope.
- `POST /v1/engagement/notices/{notice}/submit` — manage.
- `POST /v1/engagement/notices/{notice}/decision` — publish + MFA.
- `POST /v1/engagement/notices/{notice}/publish` — publish + MFA.
- `POST /v1/engagement/notices/{notice}/retract` — **publish + MFA** (changed from manage).
- `DELETE /v1/engagement/notices/{notice}` — trash logical aggregate, manage.
- `POST /v1/engagement/notices/{notice}/restore-trash` — restore logical aggregate, manage.
- `GET /v1/engagement/notices?filter=trash` — manager-only trash listing.
- Existing archive/restore/read/export/template/reminder routes remain.

**Current behavior:** Create direct-publishes; retract uses manage; no draft update/revision/trash routes; list has no server paging; OpenAPI/action labels reflect direct publish.

**Change:**
- Add/modify routes with exact capability and MFA middleware.
- Update OpenAPI request/response schemas for logical/revision metadata, paging, draft CRUD, revision history, trash/restore-trash and the new create semantics.
- Update action manifest labels/keys/API/capability. Add `engagement.notices.update`, `engagement.notices.create-revision`, `engagement.notices.retract`, `engagement.notices.trash`, `engagement.notices.restore-trash`; change create label to draft semantics.
- Add endpoint matrix rows with unauthenticated/no-capability/wrong-anchor/object-scope/CSRF/MFA negatives.
- Regenerate with `pnpm actions:generate` and `pnpm openapi:generate`; inspect diffs, do not hand-edit outputs.
- Ensure `POST /notices` cannot publish even when `approval_required=false`; reject or ignore the legacy flag explicitly in the contract.

**Reason:** Contract, server guards, generated clients, page actions and tests must move together.

**Risk:** Changing create semantics breaks in-repo E2E fixtures; retraction authority changes can expose missing MFA; generated artifacts may include unrelated V2.7 output.

**Verification:**
- OpenAPI lint/validate, `openapi:check`, action parity, route coverage, capability audit, arch test.
- Negative tests prove no create/publish bypass, no publish/retract without publish capability, no trash without manage, and no cross-scope access.
- `POST /notices` response is DRAFT and creates no snapshot/notification.
- Every mutation has a matching `notices` page action with the exact API/capability.

- [x] Write failing route/contract/authorization tests.
- [x] Define exact OpenAPI schemas and operation IDs.
- [x] Add controller routes and command calls.
- [x] Update action-input and regenerate artifacts.
- [x] Run focused auth/contract tests and `pnpm actions:check`/`openapi:check`.

### Task 7 — Replace the one-shot composer with a persistent draft editor

**Files:**
- Modify: `frontend/src/modules/reporting/components/noticeApi.ts`
- Modify: `frontend/src/modules/reporting/components/NoticeComposer.vue`
- Modify: `frontend/src/modules/reporting/pages/NoticesPage.vue`
- Reuse: `BusinessForm`, `BusinessField`, `FormDrawer`/`FormDialog`
- Test: `frontend/tests/unit/NoticeLifecycle.spec.ts`
- Test: `frontend/tests/unit/NoticesAudience.spec.ts`

**Interfaces:**
- Typed `createDraft`, `updateDraft`, `createNextRevision`, `listRevisions`, `trashNotice`, `restoreTrash`, paged `listNotices`.
- Composer props: create mode or editable DRAFT revision.
- Emits: `saved`, `submitted`, `closed`.
- All mutations use explicit page/action keys; server remains authoritative.

**Current behavior:** Composer creates and publishes in one action; no edit mode; confirmation text says “发布”.

**Change:**
- Create/edit form in a shared overlay. Primary action saves/updates DRAFT only.
- Separate explicit “提交审批” and “发布” actions, shown only when the revision is eligible and the user has the corresponding action.
- Reopen the saved DRAFT from the server; never treat local state as persisted content.
- Map server field errors to `BusinessField`; disable duplicate submissions; use dirty-close confirmation and focus return.
- Audience preview refreshes after material audience changes; recipient IDs from preview are never submitted as authority.
- On retracted revision, offer “创建下一版草稿” instead of editing in place.

**Reason:** Safe recovery and explicit publication intent, aligned with V2.6 forms and V2.7 action gates.

**Risk:** Local draft state may be mistaken for persisted content; a stale audience preview may be shown as current.

**Verification:**
- Save draft creates no publish/notification; reopen shows server content.
- Save validation errors render next to fields; 403/409 preserves input and shows the correct message.
- Published/retracted revisions cannot be edited in place; next-revision action creates a DRAFT.
- Dirty close prompts; focus returns to the trigger.
- No publish action appears without `engagement.notices.publish-approved` action authority.

- [x] Add failing save-draft/reopen/edit tests.
- [x] Add transport types/functions.
- [x] Convert the composer to BusinessForm/BusinessField and shared overlay.
- [x] Add explicit action gates for save, submit, publish, next revision.
- [x] Run focused Vitest and typecheck.

### Task 8 — Convert the workbench to PageShell/DataTable and add history/trash UI

**Files:**
- Modify: `frontend/src/modules/reporting/pages/NoticesPage.vue`
- Modify: `frontend/src/modules/reporting/components/NoticeDetailDrawer.vue`
- Modify: `frontend/src/modules/reporting/components/noticeApi.ts`
- Conditional: `frontend/src/modules/reporting/api.ts` after caller audit
- Modify: `frontend/tests/unit/ReportingWorkspace.spec.ts`
- Modify: `frontend/tests/unit/NoticeDetailTabs.spec.ts`
- Modify: `frontend/tests/unit/NotificationFactsBoundary.spec.ts`
- Modify: `frontend/tests/unit/noticeFoldDeletion.spec.ts`
- Test: `frontend/tests/unit/NoticeLifecycle.spec.ts`

**Interfaces:**
- `GET /notices?filter&page&page_size` returns `items`, `total`, `page`, `page_size`.
- `GET /notices/{notice}/revisions` returns ordered revision metadata.
- `GET /notices?filter=trash` is manager-only.
- `DELETE /notices/{notice}` and `POST /notices/{notice}/restore-trash`.
- Detail by exact revision ID; history is read-only.

**Current behavior:** Card rows, local detail query, no server paging, archive/restore only, no history/trash.

**Change:**
- Replace the page header with `PageShell`; replace the card feed with `DataTable` and server pagination.
- Use `SearchPanel`/`SearchField`; Query/Reset only; selector changes do not request.
- Filters: all, unread, managed, draft, pending, published, retracted, archived, trash (manager-gated). Keep `?notice=` and `?tab=` deep links; loading a detail does not remount the page.
- Detail overlay shows logical ID, revision number, exact revision state, author, approval case/status, audience snapshot summary, reads/acknowledgements, archive/trash state and history.
- History tab lists revisions with immutable content/audience/ack facts; old acknowledgements never appear as acknowledging a newer revision.
- Archive and trash are distinct confirmations with distinct copy and action keys. No delete/purge wording for archive.
- Use `ActionGate`/`Can` with pageCode `notices` and exact action keys for every non-GET action.
- Preserve notification links: resolve the exact notice revision; fail closed with the standard 404 copy when inaccessible.

**Reason:** A management tool needs a scannable table, truthful history and authorization-aware actions.

**Risk:** Table pagination can hide rows; stale detail state can show the wrong revision; old tests rely on card selectors.

**Verification:**
- Query/Reset each triggers exactly one list request; changing the select does not.
- Page/size changes update the query and table; total is server-reported.
- Deep-link open/close round trip preserves the exact revision and tab.
- History shows the old revision’s content/snapshot/ack after republish.
- Trash view lists only trashed aggregates; archive view remains separate.
- Action-gate matrix: read-only, manage-only, publish, export.
- Update existing tests/selectors for DataTable; keep folded routes absent.
- Run focused Vitest, typecheck, and UI/product audits.

- [x] Add failing paging/search/history/trash tests.
- [x] Implement PageShell + DataTable + server paging.
- [x] Implement detail/history overlays and archive/trash controls.
- [x] Replace capability-only buttons with ActionGate where applicable.
- [x] Update existing notice tests and tests for notification facts.
- [x] Run focused frontend tests and UI audits.

### Task 9 — Verify IAM action/page parity and least privilege

**Files:**
- Modify: `backend/tests/Authorization/endpoint_matrix.php`
- Modify: `backend/tests/Contract/PageActionCatalogParityTest.php`, `PagePermissionCoverageTest.php`, `OpenApiActionLabelTest.php` as needed.
- Modify: `frontend/tests/unit/ReportingWorkspace.spec.ts` and/or existing role/action unit tests.
- Read: `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php`, `RoleTemplateCatalog.php`, `PageActionCatalog.php`, `frontend/src/stores/session.ts`.

**Interfaces:**
- `session.canAction('notices', actionKey)` is the UI affordance, not authorization.
- Server route middleware + `NoticeAccessPolicy` remain authoritative.
- No new capability; trash uses manage.
- Publish/retract/decision require publish capability and existing MFA/step-up.

**Current behavior:** Notice capabilities and page/action projection exist, but retract currently uses manage; create action is labeled publish; some UI buttons use capability booleans without exact action keys.

**Change:**
- Update action keys/labels for create/update/create-revision/trash/restore-trash/retract.
- Prove role profiles:
  - read-only: read and acknowledge;
  - manager: create/update/submit/archive/trash drafts but not publish/retract;
  - publisher: publish/retract/decision with MFA;
  - exporter: export only with export capability.
- Prove a role without the `notices` page or action cannot invoke the action even if the capability is present.
- Keep page/action projection and capability authorization independent. Do not infer from menu groups.
- Add negative tests for retraction without publish capability and publish without MFA/action.

**Reason:** Respect the role/permission chain and avoid a hidden “manage means everything” bypass.

**Risk:** UI hiding can mask a missing server test; role/action projection may drift from generated artifacts.

**Verification:**
- Endpoint matrix covers auth, capability, anchor/object scope, CSRF, MFA and invalid state.
- IAM page/action projection returns exact `notices` actions for each role.
- Generated page actions match `action-input.json` and OpenAPI.
- No default role gains publish/retract/trash beyond its existing intended grants.

- [x] Build the exact action/capability/route matrix.
- [x] Add failing positive/negative role tests.
- [x] Update action labels/keys/routes and regenerate artifacts.
- [x] Test `session.canAction` projection and backend denial parity.
- [x] Run IAM/auth/contract/action tests.

### Task 10 — End-to-end lifecycle evidence and final regression

**Files:**
- Modify/add: `frontend/tests/e2e/real/notice-lifecycle.spec.ts` or `frontend/tests/e2e/real/journeys.spec.ts`
- Modify: `docs/implementation/v27/notice-lifecycle-signoff.md`
- All lifecycle files above.

**Interfaces:**
- Real HTTP backend + browser session with synthetic roles/data.
- Capture API responses, DB facts (revision IDs, snapshot IDs, notification event keys, acknowledgement IDs) and rendered states.

**Current behavior:** Existing dashboard journey directly publishes; it does not cover draft/edit/history/trash.

**Change:** Add the smallest real closed loop:
1. Author saves DRAFT.
2. Reopens/edits/saves DRAFT.
3. Submits for approval.
4. Approver decides through Workflow.
5. Publisher publishes.
6. Recipient acknowledges.
7. Publisher retracts.
8. Author creates the next DRAFT revision from the retracted content.
9. Author edits and republishes.
10. History proves the first revision’s content, audience snapshot, notification and acknowledgement remain intact.
11. A DRAFT/RETRACTED aggregate is trashed and restored.
12. Archive is shown as a separate action/state.
13. A read-only/unauthorized role cannot save, publish, retract or trash; direct API calls are rejected.

**Reason:** Unit tests cannot prove the browser, API, Workflow case projection, page/action projection and immutable DB facts connect.

**Risk:** E2E may lack an MFA-enrolled publish session or may use fixed fixture IDs. Use real session helpers and synthetic fixtures; do not weaken MFA. If the environment cannot satisfy step-up, mark the E2E as BLOCKED/NOT RUN and record the exact reason.

**Verification:**
- Focused PHPUnit, Vitest, typecheck/build/lint, OpenAPI/action/UI/page/route audits.
- One real Playwright lifecycle journey against the configured backend.
- Signoff records commands and results; unrun checks are NOT RUN, failures FAIL.

- [x] Implement the real lifecycle journey with synthetic actors and no hardcoded existing IDs.
- [x] Capture revision/snapshot/notification/ack evidence.
- [x] Run focused backend and frontend suites.
- [x] Run real E2E and applicable contract/UI audits.
- [x] Update signoff with exact results.

---

## 5.1 Execution Completion Note (2026-12-04)

All tasks were executed in worktree `.worktrees/notice-lifecycle` on branch `feat/notice-lifecycle`. The implementation follows the approved design decisions and plan-adjustment corrections without redesign.

- Final backend notice/IAM/contract matrix: **167 tests / 17,001 assertions PASS**.
- Focused frontend lifecycle suites: **6 files / 32 tests PASS**.
- Real-stack Playwright notice lifecycle: **3/3 PASS** (auth setup, lifecycle journey, read-only denial).
- Typecheck, scoped lint, production build, action/OpenAPI parity, OpenAPI validation/lint, capability audit and architecture check: **PASS**.
- Repository PHPStan: 5 pre-existing unrelated Talent/Time diagnostics, identical on `main`; no notice-lifecycle diagnostic. Recorded as baseline FAIL, not PASS.
- UI-primitives audit: 15 pre-existing findings in untouched platform files, identical on `main`; zero notice-file findings. Recorded as baseline FAIL, not PASS.
- Not run / not claimed: full `gate:all`, MySQL row-lock and REPEATABLE-READ concurrency proof, production migration/rollout.
- Detailed evidence and limitations: `docs/implementation/v27/notice-lifecycle-signoff.md`.

Accepted API break: `POST /v1/engagement/notices` creates a `DRAFT` only. Clients must use the explicit submit/decision/publish lifecycle. No purge route or retention policy was introduced.

---

## 6. Self-Check Findings and Plan Corrections (2026-12-04)

This section records the three requested checks. The plan above is corrected by these findings; where they conflict, this section wins.

### 6.1 Frontend UI conformance

**Verified current state**

- `frontend/src/modules/reporting/pages/NoticesPage.vue` still renders a card feed (`notice-card`) and uses a custom page header rather than `PageShell`.
- Its scoped styles contain hardcoded colors (`#1d5b43`, `#f1faf5`, `#8a5a12`, `#8a2c2c`, etc.) and hardcoded pixel spacing (`gap: 6px`, `gap: 16px`, `padding: 14px 16px`, `margin-top: 10px`). These are outside the current token-only global gate because page styles are not yet in `GLOBAL_STYLE_PATHS`, but they do not meet the V2.6 requirement to use shared tokens.
- `StatusBadge` and `FreshnessNote` exist but are not used by the notice page. Plain chips currently carry status text.
- `DataTable` is used inside the detail drawer but not for the workspace list.
- The page has a custom `.notice-filters` style and selection tabs rather than the standard `SearchPanel`/`SearchField` visual contract for all lifecycle filters.
- The existing UI audit does not currently enforce token-only scoped page styles; passing `pnpm ui-primitives:check` alone would not prove V2.6 styling.

**Required plan corrections**

1. Replace the notice page root with `PageShell`; its `actions` slot holds the create action and template/settings entry. Remove the custom page header markup and duplicated title/description styles.
2. Replace the card feed with `DataTable`:
   - columns: status, title, logical ID/revision, audience, author, published/updated time, acknowledgement progress, row actions;
   - use `DataTable`'s paging/total/loading/error/empty slots;
   - keep `rowTestId` stable for tests and deep-link row targeting.
3. Use `SearchPanel` + `SearchField` for all filters. The applied-search snapshot drives the request; changing a select does not request. Query/Reset each emit exactly one request.
4. Use `StatusBadge` with an explicit kind and text/symbol, or the project’s equivalent status primitive. Do not express lifecycle state through color-only chips. Distinguish application/approval state from publication/effect state where both apply.
5. Replace all hardcoded scoped colors/spacings with `--v25-*` tokens. No hardcoded hex, no raw pixel padding/margin/gap, no `transition: all`, no `.el-*` global resets.
6. Reuse `FormDrawer`/`FormDialog` for create/edit/history/trash confirmation. The overlay body is the only scroll region; errors and focus handling stay inside the shared primitive.
7. Add a frontend test that asserts:
   - `PageShell` and `DataTable` are rendered on `/notices`;
   - `SearchPanel` query/reset each make one request and selector changes make none;
   - the detail/history overlay uses the shared overlay component;
   - status rendering includes text and a non-color cue;
   - no notice-specific hardcoded hex/pixel styles remain in the page (static source assertion).
8. Extend the scoped-style verification for this page: either add the notice page to the token-only audit scope, or add a focused static test that scans `NoticesPage.vue` for `#[0-9a-f]` and raw pixel spacing in scoped rules. Do not weaken the global audit.

**Acceptance:** the notice page passes the existing UI primitives gate, the focused static style test, typecheck, and the reporting/notice Vitest suite; the page visually uses the V2.6 component hierarchy rather than custom card/list chrome.

### 6.2 V2.7 permission synchronization

**Verified current state**

- `pageActions.generated.php` and `registeredResources.generated.php` are compile-time outputs from `docs/generated/action-input.json` and the API/registry sources.
- `iam:sync-catalog` reads the compiled resources and writes capabilities, pages and `iam_page_actions` in one published catalog revision.
- `PermissionProjection::forUser()` derives `page_actions` from active compiled/database actions whose capability the user actually holds. It does not infer actions from page access.
- `RoleAuthorizationDrawer.vue` loads `action_definitions` from the role catalog and toggles a grant when an action is checked. It also adds the corresponding page when needed.
- `frontend/src/stores/session.ts` loads `page_actions` from `/v1/me/permissions`; `Can.vue`/`ActionGate` use `session.canAction(pageCode, actionKey)`.
- Current `notices` action definitions do not include a retract action. The generated resource inventory explicitly records `engagementNoticesRetract` as an unexposed API gap.
- Current create action is labeled “发布公告” and maps to `POST /notices`, which reinforces the old implicit-publish behavior.

**Required plan corrections**

1. Add/update every notice action in `docs/generated/action-input.json` with exact key, label, capability and API:
   - create draft (`engagement.notices.create`), label must say save draft, not publish;
   - update draft (`engagement.notices.update`);
   - create next revision (`engagement.notices.create-revision`);
   - submit (`engagement.notices.submit`);
   - decision (`engagement.notices.decide`);
   - publish (`engagement.notices.publish-approved`);
   - retract (`engagement.notices.retract`), capability `engagement.notice.publish`;
   - archive/restore (`engagement.notices.archive`, `engagement.notices.restore`);
   - trash/restore-trash (`engagement.notices.trash`, `engagement.notices.restore-trash`);
   - audience preview, remind, acknowledge, template create.
2. Regenerate in this order:
   1. `pnpm actions:generate` → page action/resource artifacts;
   2. `pnpm openapi:generate` → `frontend/src/generated/api.ts`;
   3. run `iam:sync-catalog --dry-run` and inspect the capability/page/action diff;
   4. publish with `iam:sync-catalog` in the installation/upgrade path (not manually editing `iam_pages` or `iam_page_actions`).
3. Update the page registry `requiredApis` for `/notices` to include the new lifecycle endpoints, then regenerate registered resources. Do not leave a route without a page owner.
4. Ensure the role authorization API remains the only role-write path:
   - the role editor must show new actions from `action_definitions`;
   - enabling an action must add the corresponding capability grant and page;
   - disabling it must remove the grant through the atomic role authorization endpoint;
   - anti-escalation and MFA/step-up remain enforced.
5. Add/adjust role profiles and tests:
   - read-only role: read/acknowledge only;
   - notice manager: create/update/submit/revision/archive/trash but no publish/retract/decision;
   - publisher: publish/retract/decision with `engagement.notice.publish` and MFA;
   - exporter: export only with `engagement.notice.export`.
   Do not change the fourteen role templates unless a test proves a missing intended grant. If a template change is required, record it as an explicit plan adjustment.
6. Add permission-sync tests:
   - compiled page action and OpenAPI operation IDs match;
   - `iam:sync-catalog` creates ACTIVE notice action rows with the right capability and retires removed actions;
   - `/v1/me/permissions` exposes only actions whose capability is granted;
   - role authorization API grants/removes the action via capability+page;
   - no role receives publish/retract/trash implicitly from page access.
7. Change retract from `engagement.notice.manage` to `engagement.notice.publish` on the route, command and action definition. Add MFA middleware and endpoint-matrix negatives. The old recorded action gap must be removed once retract has a real page action.
8. Update the role/permission signoff with actual `iam:sync-catalog --dry-run` output and the resulting catalog version.

**Acceptance:** after catalog publication, an HR manager sees draft/edit/trash actions but not publish; an HR publisher sees publish/retract; a read-only role sees only read/acknowledge. The `/notices` page’s rendered controls and `/v1/me/permissions.page_actions` agree, and backend denial tests agree with the UI.

### 6.3 Requirement coverage

**Confirmed covered after corrections**

- Create, persistent draft save/reopen, edit, submit, approve/reject, publish, retract, archive/restore, recoverable trash/restore-trash, revision history, immutable audience/ack facts.
- Published-content history, retract-before-edit, no hard delete/purge, no evidence deletion.
- Role/page/action/capability/object-scope/MFA authorization chain.
- OpenAPI/action/generated-artifact synchronization.
- V2.6 UI component, token, responsive, focus and accessibility requirements.
- Main + V2.7 + complete announcement lifecycle, including notification/deep-link behavior.

**Remaining requirement gap found**

- The original requirement explicitly includes “删除”. The plan covers recoverable trash but not a user-facing delete action. This is the correct product semantics, but the UI copy must say “移入回收站”, not “删除”, and the detail/history view must explain that evidence is retained. Permanent deletion is explicitly deferred.
- The original requirement includes editing only after retracting published content. The plan covers this, but the UI must not show an edit button on a published revision; it must show “撤回后创建下一版草稿”.
- Draft editing after a page reload must reopen the exact saved DRAFT. The plan covers it; add a test for reload/deep-link reopen.
- The plan must not claim “no permission changes” if retract moves to publish capability. That is an intentional authorization correction, not a role expansion: HR_ADMIN already has publish, and no other role gains it.

### 6.4 Corrections applied to task steps

- **Task 2:** migration must not add a second logical ID to existing evidence; keep `notices.id` as revision ID.
- **Task 3:** add explicit draft reload/deep-link test.
- **Task 4:** effective approval status must be used by list/detail; publish must re-check the case; no new Workflow effect.
- **Task 5:** delete copy is trash semantics, not permanent deletion.
- **Task 6:** include `iam:sync-catalog --dry-run` and publication; retract route moves to publish + MFA.
- **Task 7:** composer saves DRAFT only; explicit submit/publish; no implicit publish.
- **Task 8:** PageShell/DataTable/token-only styles/StatusBadge/shared overlay and the focused style assertion are mandatory.
- **Task 9:** add role authorization API/action projection/session projection tests and exact role profiles.
- **Task 10:** real E2E must cover reload/reopen, retract-before-edit, history evidence, trash/restore and permission negatives.

---

## 7. Verification Checklist

### Behavior and invariants

- [x] `POST /notices` creates DRAFT only; no snapshot, notification or acknowledgement.
- [x] Draft update persists; save never publishes or notifies.
- [x] Published revisions are immutable; editing requires retract + new revision.
- [x] New revision gets a new notice ID, same aggregate ID, next revision number and previous-revision link.
- [x] Publish snapshots the current audience and emits one revision-keyed notification; prior revision facts unchanged.
- [x] Retraction does not delete snapshots, notifications or acknowledgements.
- [x] Generic Workflow APPROVE/REJECT is reflected by list/detail effective status; publish after approval works; publish after rejection fails.
- [x] Archive and trash are separate; trash only for DRAFT/RETRACTED current revisions; restore does not republish; no purge.
- [x] Trashed aggregates are absent from normal list/detail/dashboard; manager trash view is available.
- [x] Notification/deep links resolve the exact revision; inaccessible revisions fail closed.
- [x] Existing reads/reminders/export/template/dashboard flows target the correct revision.

### Authorization

- [x] Every new/changed route has a capability middleware and OpenAPI definition.
- [x] Object scope and audience policy are enforced in the service, not only in the UI.
- [x] Create/update/submit/archive/trash require manage; publish/retract/decision require publish; export requires export.
- [x] Publish/retract/decision retain MFA/step-up.
- [x] No role gains universal access; menu grouping is not used for authorization.
- [x] Endpoint matrix covers unauthenticated, no capability, wrong anchor, cross-object, CSRF, invalid state and MFA negatives.
- [x] `session.canAction` projections match generated page actions and backend denials.

### V2.6 UI and accessibility

- [x] Page uses `PageShell`, `DataTable`, `SearchPanel`/`SearchField`, `BusinessForm`/`BusinessField`, `FormDrawer`/`FormDialog`.
- [x] Query/Reset only; changing filters does not auto-request.
- [x] Server paging, loading/empty/error/forbidden/partial states and stable deep links.
- [x] Forms show field-level server errors and preserve input on 403/409.
- [x] Overlay has one body scroll, dirty-close confirmation, error placement and focus return.
- [x] State copy distinguishes draft, pending, approved, published, retracted, archived and trashed.
- [x] Actions are gated with exact page/action keys; no hidden clickable control without authority.
- [x] UI/product audits completed: notice scope has zero UI-primitive failures; the repository-wide UI-primitives gate remains a pre-existing baseline FAIL.

### Contracts, tests and gates

- [x] Backend focused suite:
  `backend/vendor/bin/phpunit tests/Feature/Engagement tests/Feature/IAM/NoticePermissionProjectionTest.php tests/Contract` — **167 tests / 17,001 assertions PASS**.
- [x] Backend style/static: Pint, capability audit and architecture check PASS. PHPStan is **PARTIAL / baseline FAIL**: 5 unrelated Talent/Time diagnostics, identical on `main`; no notice-lifecycle diagnostic.
- [x] Contracts/actions: OpenAPI lint/validate/check, actions, page-components, page-model, copy and single-company checks PASS. UI-primitives is **PARTIAL / baseline FAIL**: 15 findings in untouched platform files, identical on `main`; zero notice-file findings.
- [x] Frontend: focused Vitest, `pnpm typecheck`, `pnpm lint`, frontend build.
- [x] Real E2E: focused notice lifecycle journey against configured backend; capture browser/API/DB evidence.
- [x] Signoff records PASS/FAIL/NOT RUN with commands and evidence; no inferred PASS.

---

## 8. Risks and Explicitly Deferred Decisions

1. **API break:** `POST /notices` no longer publishes. All in-repo callers and tests must be updated. External consumers must use draft + publish. This is an accepted breaking change, documented in OpenAPI.
2. **Approval projection:** List/detail reads may resolve a pending notice’s effective status from Workflow. The stored `notices.status` may remain `PENDING_APPROVAL` until the notice-specific decision or publish command writes it. The API contract must expose the effective status and tests must assert the API, not only the stored column.
3. **In-flight cases:** Existing `PENDING_APPROVAL` cases have old snapshots but remain readable through `NoticeApprovalPort::find`. The effective-status resolver and publish re-check handle them without a Workflow migration.
4. **MFA in E2E:** Publish/retract/decision keep step-up. The real E2E must use an appropriately enrolled session; if not possible, mark blocked rather than weaken MFA.
5. **Revision retention:** No purge/retention/legal-hold policy is implemented. Historical evidence remains. A future retention decision requires a separate approved plan and migration.
6. **Trash authority:** Trash reuses manage because it is recoverable and limited to non-published current revisions. If product/security later requires a distinct capability, that is a separate approved catalog/role change.
7. **Archived history:** Archive applies to the current revision. Historical revisions remain visible to authorized managers through history; archive does not delete them.
8. **Notification deep links:** Links to a retracted revision no longer work for ordinary recipients by design. Managers can open the historical revision through the authorized history view.

---

## 9. Approval Gate

This updated plan is ready for review. Do not modify source, tests, migrations, OpenAPI, action manifests or generated artifacts until the user approves this plan.

If execution discovers a file or behavior outside the planned scope, stop and report:

```
Additional Change Required

File:
...

Reason:
...

Why Plan missed:
...

Impact:
...
```

Wait for confirmation, then add a **Plan Adjustment** section before continuing.
