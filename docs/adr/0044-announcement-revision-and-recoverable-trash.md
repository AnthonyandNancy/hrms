# ADR-0044: 公告逻辑聚合、不可变修订与可恢复回收站

- **Status:** Accepted — 2026-12-04
- **Supersedes:** None
- **Amends:** ADR-0042 only for the Engagement notice page/action/capability composition; ADR-0027/0028/0033/0036 only for notice lifecycle records and Workflow linkage. All other IAM, Workflow, payroll and business-date rules remain unchanged.
- **Decision owner:** Product confirmed the announcement lifecycle scope and the execution instruction to implement the approved plan without redesign.
- **Implementation plan:** `docs/superpowers/plans/2026-12-03-notice-lifecycle-implementation-plan.md`
- **Baseline:** `main` at `cf07cc36` or later; implementation branch `feat/notice-lifecycle`.

## Context

The existing Engagement notice feature persists one mutable `notices` row. Creation can publish immediately unless approval is requested, and later edits have no immutable revision boundary. Audience snapshots, acknowledgements, notifications and reminders all retain `notices.id` as historical evidence. Archive/restore already treats the row as the retained record, but there is no recoverable whole-announcement deletion.

The product now requires create, edit, save/draft, submit, approve, publish, retract, archive/restore, complete revision history, and recoverable trash. Once published, content must not be silently rewritten. Workflow remains authoritative for approval. Existing evidence references must remain valid, and the UI must distinguish authoring state, publication state, filing, and trash.

## Decision

1. **One logical aggregate, immutable revisions.** `notice_aggregates.id` is the logical announcement ID. `notices.id` remains the revision ID and the ID used by audience snapshots, acknowledgements, notification payloads, reminders and audit rows. Each notice row has `aggregate_id`, monotonic `revision_no` and optional `previous_revision_id`. `notice_aggregates.current_revision_id` identifies the current revision.
2. **Draft-first creation.** `POST /v1/engagement/notices` always creates a `DRAFT`. It may resolve and validate the audience and report a count, but it does not create an audience snapshot, notification, reminder or acknowledgement. The former implicit direct-publish behavior is intentionally removed as a documented API breaking change.
3. **Explicit lifecycle commands.** Draft save/update, submit, decision, publish, retract, archive/restore, next-revision creation, trash and restore-trash are separate commands. Create/update/submit/archive/trash use `engagement.notice.manage`; decision/publish/retract use `engagement.notice.publish` and retain MFA/step-up. Export remains `engagement.notice.export`; read remains `engagement.notice.read`.
4. **Published revisions are immutable.** A current `DRAFT` may be updated. Pending, approved, rejected, published and archived revisions cannot be edited in place. After retraction, the author must create the next DRAFT revision. A new revision gets a new `notices.id`, the same aggregate, the next revision number and a previous-revision link; the old revision and its evidence are not rewritten.
5. **Workflow remains authoritative.** Submission opens a Workflow case for the exact revision ID. The Workflow case/decision state is authoritative for approval. The notice API projects effective `APPROVED`/`REJECTED` status when the stored revision is `PENDING_APPROVAL` and its case has decided, without mutating Workflow or adding a second approval state machine. Publishing requires the current revision and an approved case when a case exists. No new Workflow DomainEffect or Workflow state-machine change is introduced.
6. **Audience snapshots are publication facts.** Each publication revision resolves its audience at publication, writes its own immutable snapshot and emits a revision-keyed notification (`notice-published:{revisionId}`). A draft save never snapshots or notifies. Later role/organization changes do not rewrite historical recipients; access may still fail closed when the live audience policy no longer grants access.
7. **Retraction hides the revision from ordinary recipients but retains evidence.** Retraction sets `RETRACTED` and `retract_at`. It does not delete snapshots, acknowledgements, notifications, reminders, audit rows or revision rows. Managers authorized to inspect history may still see historical revisions.
8. **Trash is recoverable whole-aggregate deletion, distinct from archive.** Trash is allowed only when the current revision is `DRAFT` or `RETRACTED`. It records `trashed_at`, `trashed_by`, `trash_reason` and `trash_previous_status` on the aggregate. Trashed aggregates are excluded from normal list/detail/dashboard/notification projections; the manager trash view lists the current revision of trashed aggregates. Restore clears the trash fields, restores the previous eligible state and never republishes, submits or reopens approval. No purge/permanent-delete route or retention policy is introduced.
9. **Archive is revision-level filing.** Archive is available on a non-trashed current revision and keeps the existing archive provenance. Archive/restore do not use trash fields. Trashed notices must be restored before archive. Neither archive nor trash deletes history.
10. **Exact revision identity and deep links.** Detail and notification deep links resolve an exact revision ID. A link to an inaccessible or retracted revision fails closed for ordinary recipients. Authorized managers can inspect the revision history through the aggregate.
11. **Authorization remains a chain.** Capability, page/action projection, object/audience scope and MFA are independent controls. Trash reuses `engagement.notice.manage`; it does not imply publish. Menu grouping never grants access. A role may have a capability but still be denied because it lacks the page/action or object scope.

## Alternatives considered

1. **Mutate one notice row and retain only audit diffs.** Rejected: published content and evidence would be rewritten or require implicit reconstruction, and historical acknowledgement/notification identity would become ambiguous.
2. **Create a new aggregate for every revision.** Rejected: history would fragment, and existing evidence rows keyed by revision ID could not be presented as one announcement lifecycle without a second logical ID.
3. **Keep direct publish when approval is not required.** Rejected: an authoring save would still be an irreversible publication/notification action and would bypass explicit intent.
4. **Introduce a notice-owned approval state machine.** Rejected: duplicates Workflow, creates two authorities and risks contradictory status.
5. **Use hard delete or a purge endpoint for cleanup.** Rejected: violates evidence retention and makes accidental loss irreversible. Recoverable aggregate trash is the narrow accepted mechanism.
6. **Treat archive as trash.** Rejected: archive is filing/retention of a revision; trash is whole-aggregate recovery from an authoring mistake. Their permissions, states and UI copy must remain distinct.

## Consequences

- Existing notice evidence references remain valid because the notice row ID is preserved as the revision ID.
- All in-repository callers and tests that assumed create-publishes must use explicit submit/decision/publish. External clients must migrate to draft + publish.
- The notice list/detail payload exposes logical/revision metadata and effective status; stored status may remain `PENDING_APPROVAL` after a generic Workflow decision until a notice command writes it.
- Managers gain a trash view and restore-trash action under existing manage authority; no new capability or default role grant is introduced.
- Database writers must always create aggregate provenance, and normal projections must exclude trashed aggregates and non-current revisions where appropriate.
- Generic Workflow notices do not gain effects or state transitions; only projection and publish-time revalidation change.
- SQLite tests prove state transitions and transaction guards, not MySQL row-lock semantics. Production concurrency claims require the repository's MySQL evidence path.

## Validation and review triggers

Before release, demonstrate:

- migration/backfill preserves existing notice IDs and all snapshot/acknowledgement/notification/reminder references;
- duplicate `(aggregate_id, revision_no)` is rejected and every aggregate resolves a current revision;
- create/update save never snapshots or notifies; publish creates exactly one snapshot/notification per revision;
- published revisions are immutable; retract then next-revision creates a new ID and leaves the old revision unchanged;
- generic Workflow approve/reject projects correctly, publish succeeds after approval and fails after rejection, and retract leaves evidence intact;
- trash/restore is limited to DRAFT/RETRACTED, does not republish, is absent from normal projections, and remains distinct from archive;
- OpenAPI, route ledger, page/action manifest, role/session projection and negative authorization tests move together;
- focused backend/frontend/contract/static/UI gates and one real browser lifecycle journey are executed, with unrun checks recorded as `NOT RUN` and failures as `FAIL`.

Revisit this ADR if Product requires hard deletion/retention/legal hold, edit-in-place after publication, a notice-owned approval engine, revision-level trash, a distinct trash capability, public/anonymous notice access, or notification delivery guarantees beyond the existing platform outbox/retry contract.
