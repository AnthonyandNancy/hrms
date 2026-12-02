# V2.7 IAM UTC有效日期与剩余整改实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use `subagent-driven-development` (recommended) or `executing-plans` task-by-task. Each behavior change is test-first and independently reviewed.

**Goal:** 在现有 `v27-iam-remediation` 专属隔离分支修复剩余IAM binding/role/lifecycle/notice缺陷，统一服务器UTC授权日期，最后串行整合9B/10/12/13/14共享合同；只有P1解除、MySQL并发证据齐全、完整review通过后才允许合main。

**Architecture:** IAM用户绑定与角色有效日期API严格`YYYY-MM-DD`，用服务器NTP同步UTC calendar date；有效区间半开`[valid_from, valid_to)`，`valid_to`第一天失效、NULL为无界。新规范存储以SQL DATE影子列实现；原TIMESTAMP只在隔离迁移期作为审计来源，cutover后只有一个DATE reader/writer/evaluator。精确安全TTL仍用UTC instant。未证明安全的历史行维持REVIEW_REQUIRED并阻止切换，不猜测、不静默扩权/缩权。

**Tech Stack:** PHP 8.4/Laravel, MySQL 8.4, PHPUnit, Vue3/TypeScript/Pinia/Element Plus, OpenAPI 3.1, Vitest/pnpm.

## Global constraints

- 不编辑已合并migration；新增schema迁移使用匿名class forward-only。
- 每表一个owner writer；每个`/v1` capability-guarded；routes/OpenAPI/action/tests/generated artifacts同批更新。
- IAM授权当前日期=`Clock::now()->utc()->toDateString()`；禁止用CompanyBusinessDate/browser timezone分类IAM当前binding、employment eligibility或IAM role audiences/assignees。
- People/Organization/Payroll/Workflow业务DATE列及其它显式report `as_of`合同不普遍修改；People当前任职资格被IAM主体关联/audience用到时输入UTC日期。精确合同结束时刻使用NTP服务器UTC instant。
- 输入date只接受严格`YYYY-MM-DD`，不接收time/offset/Carbon隐式parse。range半开；same-day from/to为空集、422。
- IAM新增SQL DATE存储列用于date范围，旧timestamp在有界迁移期保留只读；维护窗口内冻结全部IAM写入、backfill、授权日/unique差异审查后切换至单一DATE evaluator。绝不长期dual read/write。
- Session/MFA/token/audit精确expiry保持UTC instant；不改变。
- 2038 sentinel不是自动null证据；MySQL RR/locks/Fiber/lease不能以SQLite测试替代。
- 不跑 `pnpm gate:all`、E01–E32、21-module real-data matrix、全部视觉基线或production `iam:migrate-v27 --apply`。
- Step10 PUT/new lifecycle writes cutover前不注册；未来有效日期存储不承诺自动激活，除非另案批准scheduler。

## Files / scope

**Date/runtime:** `BindingValidity`, `BindingGrant`, `RoleAuthorityPlanner`, `AuthorizationSnapshot`; `UserRole`, `AuthorityBinding`, `Role`; `EloquentAuthorityBindingRepository`, `EloquentPrincipalAuthorityReader`, `PermissionProjection`, `AuthorizationMaterializer`; `CapabilityAuthorizer`, `RequireCapability`, `AdminProtectionGuard`, `AnchorCoverageService`, `MfaPolicy`; `UserRoleBindingService`, `RoleAdminService`, `UserAdminController`, `AuthorizationAdminController`, `AuthorizationPreviewController`, `AccessReviewController`, `BindRoleCommand`, `SeedDemoCommand`, `VerifySuperadminCommand`, `SyncCatalogCommand`, `AccessReviewCommand`, `PagePermissionService`, `PermissionAdminService`, `EloquentUserAudienceDirectory`, `IamAssigneeDirectory`.

**Migration:** new `backend/database/migrations/*_add_iam_utc_validity_dates.php`; add preflight report `docs/implementation/v27/utc-binding-date-preflight.md`; test migration upgrade/new shadow values/collisions.

**Related:** IAM role/binding routes/services/lock owners; Workflow/Engagement role-reference writer contracts; notice lifecycle `NoticeGovernanceService`, `NoticeService`, `NoticeAccessPolicy`, workspace directory/tests; last, route/OpenAPI/action/generated TS and Step13/14 UI consumers.

---

## Task 1 — Finalize requirement map and read-only date preflight

**Files:** update `docs/superpowers/specs/2026-12-01-v27-utc-iam-calendar-day-design.md`; update `docs/superpowers/specs/2026-12-01-v27-remaining-iam-remediation-requirements-breakdown.md`; add `docs/implementation/v27/utc-binding-date-preflight.md`.

- [ ] Record exact boundary: start inclusive, `valid_to` exclusive, null unbounded; roles expiry same day boundary; server UTC only for IAM as-of.
- [ ] Inventory 34 `BindingValidity` uses in 17 PHP files and all raw IAM time comparisons listed in `docs/implementation/v27/utc-iam-consumer-inventory.md`; include all API validators/serializers/writers, Role expiry clamps, consumers of employee linkage, audience/assignee and CLI.
- [ ] Read-only preflight requires approved isolated MySQL source snapshot; record each `@@session.time_zone`, users/roles/bindings/authority columns' null/nonmidnight/2038/state/auth_version/source lineage/anchors and source generation.
- [ ] For proven legacy BindingValidity intervals `[f,t)`, date mapping is `[UTC_DATE(f), ceil_UTC_day(t))`; null remains null only where source row proves it. Compare old vs new daily permission tuples `(principal, capability, anchor, profile, auth_version)` and separately list differences from raw exact-instant readers, role expiry cap, stale generation, normalized unique keys.
- [ ] Unknown source/sentinel, normalized unique-key collision, any source's UTC permission-day delta, or no restorable snapshot => `REVIEW_REQUIRED/BLOCKED`, no write migration/no route activation. IAM data owner and Product/Security must approve the per-principal diff in a durable change record before migration; a local synthetic fixture is not approval. Do not fabricate statistics or source row mapping.
- [ ] Independent review of preflight logic before any schema migration.

## Task 2 — Implement/test date-only range value object

**Files:** Add `backend/app/Shared/Authorization/BindingDateRange.php`; add `backend/tests/Unit/Authorization/BindingDateRangeTest.php`.

```php
final readonly class BindingDateRange
{
    public function __construct(public string $validFrom, public ?string $validTo) {}
    public static function fromRequest(mixed $validFrom, mixed $validTo): self;
    public function includesUtcDate(string $utcDate): bool;
    public function overlaps(self $other): bool;
    /** @return array{valid_from_date:string, valid_to_date:?string} */
    public function toStorage(): array; // DB shadow-column payload: valid_from_date / valid_to_date; API DTO names remain valid_from / valid_to.
}
```

- [ ] RED: accept valid exact ISO dates; reject datetime, offset, invalid date, whitespace and end `<=` start; null end open.
- [ ] RED: `[2026-11-24,2026-11-25)` active 24th, inactive 25th; leap day/year boundary; no timezone-env dependence.
- [ ] Run from `backend/`: `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Unit/Authorization/BindingDateRangeTest.php`. Expected RED: PHPUnit fails assertions for currently absent `BindingDateRange` class/behavior; after implementation all assertions pass.
- [ ] Implement date string comparison/value validation with UTC `BusinessDate`; no timestamp arithmetic.
- [ ] Rerun test; Pint/PHPStan on file; reviewer signs interface before consumers use it.

## Task 3 — Legacy UTC-day mapping preflight (read-only pure logic)

**Files:** Add `backend/app/Shared/Authorization/LegacyBindingDateMapper.php`; add `backend/tests/Unit/Authorization/LegacyBindingDateMapperTest.php`; append exact mapping rules to `docs/implementation/v27/utc-binding-date-preflight.md`.

**Interface:** Add immutable `LegacyBindingDateMappingResult` with `status: LegacyDateMappingStatus` (`MAPPED|REVIEW_REQUIRED`), `?BindingDateRange $range`, and stable `reasonCode`. `LegacyBindingDateMapper::map(?string $legacyValidFrom, ?string $legacyValidTo, bool $sourceValidToIsNull, string $utcCheckFrom, string $utcCheckThrough): LegacyBindingDateMappingResult`. The caller sets `sourceValidToIsNull=true` only when the physical source value is SQL NULL or an independently verified linked ROLE row proves NULL; if source value is the 2038 sentinel, this flag MUST be false absent distinct verified provenance. `utcCheckFrom`/`utcCheckThrough` are inclusive finite UTC enumeration bounds, max 366 days apart; they limit old-predicate verification only, not the mapped range. The mapper enumerates the existing `BindingValidity::isActiveOn` predicate only across this finite window and returns `REVIEW_REQUIRED` when the observed set is not fully representable; it never iterates toward year 9999 or reads/writes a database.

- [ ] RED: finite `f < t` mapping returns a candidate `[DATE_UTC(f), ceilUTC_day(t))`; test non-midnight start/end combinations and exact-midnight end.
- [ ] RED: mapper directly enumerates the old `BindingValidity` day predicate for every UTC date in the finite check window and verifies candidate result-set equality. Same-midnight endpoints, inverted endpoints, NULL start, sentinel without provenance and ranges whose old active-day set cannot be encoded return `REVIEW_REQUIRED` with stable reason codes.
- [ ] RED: NULL is mappable to open end only with explicit provenance `sourceValidToIsNull=true`; a literal `2038-01-19 03:14:06` sentinel without provenance returns `REVIEW_REQUIRED`, not NULL or a guessed date.
- [ ] Keep source/auth-version/projection lineage in caller evidence only; the mapper is pure and returns no automatic approval or migration decision.
- [ ] Run from `backend/`: `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Unit/Authorization/LegacyBindingDateMapperTest.php`; GREEN must match actual old BindingValidity day sets for all MAPPED fixtures and never classify ambiguous rows as MAPPED.
- [ ] Independent reviewer approves the mapping formula and sentinel behavior before any migration/preflight reader is wired.

## Task 4 — Additive migration with blocked-by-default cutover

**Files:** new anonymous migration `backend/database/migrations/*_add_iam_utc_validity_dates.php`; models `UserRole`, `AuthorityBinding`, `Role`; tests `V27IamDateMigrationTest.php`, `V27IamSchemaTest.php`; preflight report.

- [ ] RED: migration `up` adds nullable shadow DATE columns first (`user_roles.valid_from_date`, `valid_to_date`; `authority_bindings.valid_from_date`, `valid_to_date`; `roles.expires_at_date`) without altering/removing legacy timestamp columns. Only after every existing source row has a reviewed, date-set-equivalent mapping and reconciliation passes may required `valid_from_date` columns be made NOT NULL. This plan defines no quarantine store or sentinel accepted by the DATE evaluator: if any source row is unmapped/unknown (including a legacy 2038 value whose provenance is unproved), do not tighten the column, do not switch runtime, and do not open write routes. Never fill unknown rows with guessed dates. Preflight checks duplicate normalized MySQL keys/collation before first DDL.
- [ ] RED: dry-run/preflight performs zero writes; unknown 2038 sentinel provenance, conversion-empty/inverted range, including legacy `valid_from = valid_to` rows that old day-overlap readers may treat as active one day, day-set diff not approved, source lineage gap or normalized unique collision fails closed before schema/data changes.
- [ ] Mapping only approved rows: binding finite `[f,t)` maps to `DATE_UTC(f)` and `ceilUTC(t)` exclusive end, preserving old BindingValidity day-set; NULL maps NULL only when source row itself is NULL or linked materialized ROLE source can be verified to a NULL UserRole. Unknown authority sentinel stays REVIEW_REQUIRED. `roles.expires_at_date` maps to the approved half-open UTC date boundary only after per-role/user permission-day diff approval.
- [ ] Keep all original timestamp columns unmodified/read-only; migration preflight verifies DB session UTC and restored snapshot fingerprint/count. No data is written to production in this plan. Upgrade fixture assertions compare exact source/target row counts, per-user generation counts, NULL/open-end lineage, every mapped UTC-day tuple and normalized uniqueness before and after backfill.
- [ ] After approved source-copy backfill, reconcile all rows/keys and cache/materialized projections, then one release turns off old readers/writers and switches one canonical DATE reader. Never dual-read/dual-write. If source proof unavailable, stop here and mark date cutover BLOCKED.
- [ ] Add `authority_bindings.valid_to_date` NULL path through model/repository/cache/BindingGrant/materializer; remove app-level `2038-01-19 03:14:06` open-end sentinel only once date-column replay works. If down migration encounters NULL authority values, abort safely; never translate to sentinel silently.
- [ ] MySQL 8.4 schema/index/unique/collation and SQLite test suite pass; independent review.

## Task 5 — Unify BindingValidity/planner/materializer/runtime UTC readers

**Files:** shared auth classes and consumers listed in Files/scope; tests `BindingValidityTest`, `BindingValidityHttpTest`, `AuthorizationConsistencyTest`, `AuthorizationSnapshotReplayTest`, `AdminProtectionTest`, `V27AuthorizationMaterializerTest`, `V27RoleAudienceTest`, `V27RoleAssigneeTest`, access review, preview and IAM list/impact tests.

- [ ] RED matrix with frozen clock immediately before and after UTC midnight; prove list/current/history/writable set/overlap/SoD/last-admin/planner/replay/materializer/middleware/runtime/projection/preview/audience/assignee/access review/CLI all match same half-open UTC day contract.
- [ ] Switch helper SQL to DATE columns and same half-open predicate; handle null end in SQL and BindingGrant/cache serialization.
- [ ] Remove all raw instant IAM binding comparisons listed in consumer inventory. Keep user status/token/session/MFA/notice expires-at instant checks exact where not date range.
- [ ] `roles.expires_at` API/domain value maps to physical `roles.expires_at_date`; same UTC half-open policy must be applied to planner role cap and all current role/member/audience/projection readers, not only writes.
- [ ] UserRole/role snapshot replay, direct binding snapshots, authority materializer and source signatures all preserve canonical DATE endpoints and generation/source keys; historical/REVOKED/outdated generation must not become current.
- [ ] Replace `CompanyBusinessDate` only on IAM current-binding/employment eligibility/role audience/assignee path. Add a FrozenClock test where server UTC is D while company profile date is D-1 or D+1: IAM membership follows D; assert People SQL DATE storage and its comparison algorithm do not change. Preserve explicit reports-as-of contracts and other business DATE algorithms.
- [ ] Cache keys/invalidation cannot carry yesterday’s decision into next UTC date; verify without changing independent 60s technical cache lifetime unless test proves required.
- [ ] Target suites and PHP lint/Pint/PHPStan/capability audit/architecture/diff-check; independent review.

## Task 6 — Step10 full-set API/SoD and old writer behavior

**Files:** integrate only latest audited Step10 service/controller/tests into existing integration worktree; `UserRoleBindingService`, `UserAdminController`, `AuthorizationAdminController` and tests.

- [ ] RED exact `YYYY-MM-DD` request/response, bad offset 422, empty interval 422, same UTC day policy; SoD missing ack => 422/zero writes, ack => warnings + `security.sod_risk_accepted` audit; duplicate parameter key => stable 422/zero writes.
- [ ] RED legacy direct `DELETE /v1/bindings/{id}` returns 410 and no binding/auth-version/audit change; legacy `/users/{id}/roles`, `/users/{id}/bindings` writes retire to 410 unless a proven shared owner service is retained.
- [ ] Implement one atomic full replacement, stable binding IDs, role/user sorted locks, immutable history and last-SUPER_ADMIN guard; no physical delete or hidden override.
- [ ] Keep Step10 GET/PUT route unregistered until Task7 lock tests and Task9 shared-contract batch pass.
- [ ] Rerun exact source branch expanded matrix; previous `110/1466` had DELETE→200 failure and all older reports are stale after subsequent edits. Independent review.

## Task 7 — Step9B/Step10 writer lock, SoD, role lifecycle and owner references

**Files:** `CatalogPublicationLock`, `CommandRunner`, `IdempotencyService`, `RoleAdminService/Controller`, IAM assignment/admin/page writers, Workflow/Engagement role-reference owners, true MySQL concurrency tests.

- [ ] RED: DRAFT→ACTIVE, sparse PATCH/idempotency hash, date-only expiry update and refusal when active/future bindings/references make role mutation unsafe.
- [ ] Fix current MySQL RR risk: `CommandRunner` opens transaction and idempotency does plain consistent SELECT before later role `FOR UPDATE`; post-wait assignment `exists()` may see a stale view. Establish transaction isolation/current-read/outer-lock strategy before applying mutation.
- [ ] Define one global role/catalog/user/assignment lock order; identify every supported IAM writer including direct `/bindings`, `/users/{id}/bindings`, `/users/{id}/roles`, role page/permission mutations and CLI; wrap consistently or return 410.
- [ ] Catalog lock currently has 60s TTL and Fiber-local reentrancy; prove supported runtime, owner propagation, no silent lease expiry/renewal. If cannot prove, lock service must fail closed and new route remains BLOCKED.
- [ ] Cross-owner Workflow/Engagement role-reference add-vs-delete: shared owner protocol or safe non-destructive tombstone/refusal; MySQL two-connection both order test.
- [ ] Add missing plan-required `GET /v1/roles/{code}` with capability guard/controller/negative tests; update OpenAPI sparse PATCH `name` optional and DRAFT activation description in Task9.
- [ ] Actual MySQL 8.4 two-connection tests cover: idempotency snapshot → role lock wait → concurrent assignment commit; role expiry patch vs assignment; assign/full replace vs delete/revoke; concurrent last SUPER_ADMIN changes; reference add vs role delete; lease expiry/lock retry. No SQLite substitute; if environment lacks MySQL mark NOT RUN/BLOCKED.

## Task 8 — Step15 notice history and all state writers

**Files:** `NoticeGovernanceService`, `NoticeService`, `NoticeAccessPolicy`, `EloquentNoticeWorkspaceDirectory`, audience dirs and `V27RoleAudienceTest` plus Engagement/Dashboard/Workflow tests.

- [ ] Keep ordinary content permission as current live target AND frozen snapshot. Teaser is only the approved snapshot-membership + ALL/ack metadata projection; do not claim it tests role expiry/content permission unless implemented.
- [ ] **Task 8A — Local lifecycle writer correction:** TDD `submit`, `decide`, `retract`, and `remind` in the Notice owner. Each enters a service-owned `DB::transaction`, locks the notice row with `lockForUpdate`, and rechecks authorization/status before effects. `submit` requires DRAFT before opening Workflow case; `decide` requires PENDING_APPROVAL+case; `retract` is allowed only for PUBLISHED → RETRACTED; RETRACTED replay is idempotent; DRAFT/PENDING_APPROVAL/APPROVED/REJECTED/ARCHIVED/unknown states conflict without writes, per existing M18 notice lifecycle graph. `remind` rechecks PUBLISHED before resolving snapshot recipients or acknowledgements. Add stale/wrong-state feature tests asserting no case/reminder/audit/status side effects. SQLite tests prove transaction enclosure/state guards only, not row locks.
- [ ] Unknown old archive/retract/restore provenance stays fail-closed and cutover/recovery BLOCKED; do not reconstruct recipients from current membership. No durable quarantine store is defined. Prevent a known unknown-provenance restore-to-DRAFT row from being re-submitted/re-published on the same notice id or replacing any frozen snapshot.
- [ ] MySQL RR freshness: idempotency SELECT may establish stale consistent view before notice row lock; use approved current-read/isolation/shared-version design and prove two-connection concurrent IAM member change vs publish. SQLite only tests local transaction boundaries.
- [ ] Never edit merged snapshot migration. Historical read/count accuracy for no-trustworthy-snapshot rows stays BLOCKED; manager view must not imply empty = confirmed no recipients.
- [ ] `publish`,`archive`,`restore` retain the current tested lock/recheck path; only refactor if new task-specific tests expose a concrete regression.
- [ ] **Task 8B — External blockers:** MySQL two-connection transition races/RR audience freshness and unknown legacy snapshot recovery remain BLOCKED until genuine MySQL evidence and an approved durable provenance/quarantine design exist. Do not use current-membership fallback or edit the merged snapshot migration. SQLite never proves MySQL row locking or RR read freshness.
- [ ] Fresh focused tests plus PHPStan/Pint/architecture/diff; report broader known failures with baseline NOT PROVEN.

## Task 9 — One serialized routes/OpenAPI/actions/generated integration

**Files:** `backend/routes/api.php`, `docs/openapi/{iam.yaml,openapi.yaml}`, `frontend/src/generated/api.ts`, action/resource manifests, Step13/14 UI and runbook.

- [ ] Only after Tasks3–7 reviewer gates/no P1, merge reviewed Step12 commit `739f6226`, then Step9B, Step10, Step13, Step14 sources in order; resolve providers/tests/services conflicts semantically, never blind accept.
- [ ] Register only implemented guarded role detail/binding/member endpoints; in same batch retire legacy writers to 410. No route/contract stub and no contract for absent route.
- [ ] OpenAPI uses format `date`, half-open/null semantics, SoD warning/audit/errors, DRAFT activation, sparse PATCH; regenerate TS once with pinned generator. Step14 uses date picker, no datetime-local/offset.
- [ ] Step13 switch from compatibility `/roles/{code}/pages` only when canonical endpoint exists and passes negative tests.
- [ ] Verify positive/negative auth/version/MFA/idempotency/SoD/last-admin/410 route tests; `pnpm actions:check`, `pnpm openapi:validate`, `pnpm openapi:check`, OpenAPI lint, targeted typecheck/lint/build, PHPUnit/Pint/PHPStan/capability/architecture.

## Task 10 — Step16 and final evidence

- [ ] Keep `iam:migrate-v27 --apply` disabled; existing `225 REVIEW_REQUIRED / 0 approved` remains blocked until R01–R09, owner signoff, source backup/restore, reconciliation and real MySQL application evidence.
- [ ] No production source data inspection/write/apply unless isolated protected restore explicitly approved; no `--apply` in this task.
- [ ] Full branch diff review from merge-base; resolve Critical/Important findings; rerun all affected gates on exact final source, not sibling reports.
- [ ] Update `docs/implementation/v27/implementation-result.md` with exact PASS/FAIL/BLOCKED/NOT RUN, branch/SHAs, commands and counts; overall remains PARTIAL/BLOCKED if blockers remain.
- [ ] Do not merge to main while any P1 exists; do not claim Steps1–16 complete.

## Self-review / plan adjustments

- General AGENTS rule says profile timezone for business dates; ADR-0043 records narrow IAM server-UTC exception. Other People/Organization date state stays unchanged, except UTC as-of input where an employment date gates IAM eligibility/audience.
- Existing accepted V2.7 plan example uses RFC3339 offset, but the product clarified no intraday IAM permission precision; new IAM contract becomes strict date-only under ADR-0043.
- Existing role binding timestamps are retained only in the bounded migration/audit phase; normalized DATE columns become sole evaluator only after approved day-set/unique/collision report. A source data copy or migration evidence that is absent remains BLOCKED.
- Future binding auto-activation is not currently implemented; no automatic activation claim absent a separately approved scheduler.
- Isolated Step9B/10 dirty source, Step15 dirty integration patch, Step12/14 commits and generated/shared routes are not presumed integrated.
