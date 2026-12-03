# 公告生命周期实现签核 — V2.7

**Status:** PASS for the scoped notice-lifecycle implementation and synthetic real-stack journey; repository-wide baseline warnings are recorded below. Production rollout approval is not implied.

- Implementation plan: `docs/superpowers/plans/2026-12-03-notice-lifecycle-implementation-plan.md`
- ADR: `docs/adr/0044-announcement-revision-and-recoverable-trash.md`
- Worktree: `.worktrees/notice-lifecycle`
- Branch: `feat/notice-lifecycle`
- Baseline: `main` at `cf07cc36`
- Execution timezone: Asia/Singapore; stored instants remain UTC.

## Assumptions

1. The approved baseline is `main` at `cf07cc36` or later; no unrelated untracked plan is included.
2. `notices.id` remains the revision/evidence ID. Historical rows are never repointed or deleted.
3. Workflow remains the sole approval authority; this delivery adds no Workflow effect or state transition.
4. Trash is recoverable aggregate deletion for current DRAFT/RETRACTED revisions; there is no purge.
5. MFA/step-up remains mandatory for publish, decision and retract and must not be weakened for tests.
6. Synthetic fixtures only; no real personal data.

## Authorization matrix

| Operation | Capability | Page/action | Object scope | MFA | Notes |
|---|---|---|---|---|---|
| List/detail/history read | `engagement.notice.read` | `notices` read page | audience/manager scope | No | Trashed aggregates hidden from ordinary readers |
| Acknowledge | `engagement.notice.read` | exact acknowledge action | published current revision + live audience | No | Historical acknowledgement retained |
| Create/update draft | `engagement.notice.manage` | `engagement.notices.create` / `.update` | manager object scope | No | No snapshot or notification |
| Submit approval | `engagement.notice.manage` | `engagement.notices.submit` | current DRAFT + manager scope | No | Workflow case keyed by revision ID |
| Create next revision | `engagement.notice.manage` | `engagement.notices.create-revision` | current RETRACTED + manager scope | No | New revision ID, same aggregate |
| Archive / archive restore | `engagement.notice.manage` | exact archive/restore action | current non-trashed revision | No | Separate from trash |
| Trash / restore-trash | `engagement.notice.manage` | exact trash/restore-trash action | current DRAFT/RETRACTED | No | Recoverable; no purge |
| Decide | `engagement.notice.publish` | `engagement.notices.decide` | assigned Workflow case + manager scope | Yes | Workflow authoritative |
| Publish | `engagement.notice.publish` | `engagement.notices.publish-approved` | current approved revision | Yes | One snapshot/notification per revision |
| Retract | `engagement.notice.publish` | `engagement.notices.retract` | current published revision | Yes | Evidence retained |
| Export reads | `engagement.notice.export` | exact export action | manager scope | No | Field/row scope enforced server-side |

Menu grouping is display-only and is not an authorization selector. A capability alone does not grant a page action or object access.

## Evidence

| Area | Disposition | Evidence / command |
|---|---|---|
| ADR-0044 | PASS | Accepted decision record with context, alternatives, consequences, validation and review triggers. |
| Backend notice/IAM/contract matrix | PASS | 167 tests / 17,001 assertions. Includes durable revision-integrity assertions, draft/revision/trash/projection, notice permission profiles, endpoint matrix, and OpenAPI contract tests. |
| Generic Workflow approval projection | PASS | Focused regression proves stored `PENDING_APPROVAL` projects effective `APPROVED` from the Workflow case without mutating the row; publish accepts the approved case. |
| Frontend focused lifecycle | PASS | 6 files / 32 tests; PageShell/DataTable/search/paging, draft-save semantics, retract-before-next-revision, archive/trash distinction, exact action gates and token-only style assertions. |
| Frontend typecheck | PASS | `pnpm --dir frontend typecheck`. |
| Frontend lint | PASS | `pnpm --dir frontend lint` completes with 0 errors / 0 warnings. |
| Frontend production build | PASS | `VITE_API_MODE=http pnpm --dir frontend build`; only the existing >1200 kB chunk warning. Plain build correctly fails closed without HTTP mode. |
| Real browser lifecycle | PASS | Playwright real stack, actual Laravel/MySQL-shaped local SQLite app and real session cookies: 3/3 (auth setup + lifecycle + read-only denial). Evidence path: `frontend/test-results/real-notice-lifecycle--rea-038fd-restore-with-history-intact-real-chromium/` before cleanup; command is retained in the task output. |
| Backend Pint | PASS | Scoped to application and the changed notice/IAM/contract/authorization tests: 1,008 files pass. |
| Backend PHPStan | PARTIAL / BASELINE FAIL | Repository reports 5 diagnostics in unrelated Talent/Time files; the same 5 exist on untouched `main`. No notice-lifecycle diagnostic remains. Not claimed as repository-wide PASS. |
| Capability audit | PASS | `Capability audit OK`; existing negative-manifest warnings remain, none specific to notice lifecycle. |
| Architecture check | PASS | `Module boundaries OK`; 7 existing dynamic-table warnings remain. |
| OpenAPI validate | PASS | Valid 3.1.0: 347 paths / 445 operations / 16 existing warnings, 0 errors. |
| OpenAPI lint | PASS | `openapi-lint: OK`. |
| OpenAPI generated types | PASS | `openapi:check` reports generated API types current. |
| Action manifest parity | PASS | `actions:check OK`: 38 pages, 206 page actions, 49 service actions, 49 explicit write gaps, 0 owned capability gaps, 1 public write exception. |
| Product/page audits | PASS | `page-components:check`, `page-model:check`, `copy:check` and `single-company:check` all OK. |
| IAM catalog synchronization | PASS (dry-run) / NOT APPLIED TO SHARED DB | Migrated local SQLite copy; dry-run reported 38 pages, 206 actions, expected capability/page changes and security-reduction set. No default role grant was added. A successful local publish to catalog version 1 was used only for the synthetic E2E database. |
| UI primitives audit | PARTIAL / PRE-EXISTING FAIL | Notice files have 0 failures. The audit still reports 15 pre-existing failures in untouched platform files; the identical failures exist on `main`. Not claimed as PASS. |
| Full `gate:all` | NOT RUN | Not claimed. |
| MySQL row-lock/RR and production migration evidence | NOT RUN | SQLite proves state/transaction behavior only; no MySQL concurrency or production rollout claim is made. |

### Real journey evidence

The real journey used the worktree backend on `127.0.0.1:8100` and the worktree Vite app on `127.0.0.1:5175`, with `VITE_DEV_API_PROXY_TARGET=http://127.0.0.1:8100` and a local synthetic-only demo password supplied through the environment. It exercised:

1. real login and session cookie;
2. draft create (201, `DRAFT`, revision 1);
3. draft edit and reload (200, persisted title/body, still `DRAFT`);
4. revision history for the logical aggregate;
5. archive/restore as a separate filing state;
6. trash/restore-trash with manager list visibility and no republish;
7. exact revision deep link and history rendering;
8. read-only employee create/trash denial (403/404, no access).

The password was not written to the repository or frontend bundle. No MFA bypass was added; MFA remains disabled in this local synthetic profile as configured by the repository default, and the route middleware still enforces step-up when enabled.

## Required negative evidence

- create/save cannot publish or notify;
- published revision cannot be edited in place;
- manage-only actor cannot decide/publish/retract;
- publish/retract/decision without MFA fail closed;
- cross-object/out-of-scope access returns non-disclosing 404/403;
- trash rejects published/pending/approved/rejected/archived current revisions;
- role without the `notices` page/action cannot execute even with the capability;
- archive and trash remain distinct and neither deletes historical evidence.

## Final disposition

**PASS for the scoped implementation and synthetic real-stack lifecycle evidence.** The two PARTIAL items are pre-existing repository-wide baseline findings, not notice-lifecycle regressions: PHPStan has 5 unrelated Talent/Time diagnostics and the UI-primitives audit has 15 untouched platform-page findings. Production cutover, MySQL concurrency proof and full `gate:all` remain out of scope and are **NOT RUN**.

The accepted API break is explicit: `POST /v1/engagement/notices` creates a `DRAFT` and never publishes. Clients must use submit/decision/publish. No purge route or retention policy was added.
