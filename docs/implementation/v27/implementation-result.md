# V2.7 IAM Permission Remediation — Implementation Result

## 2026-12-04 · 10:50 IAM 专项实施结果

本轮实施计划的七个任务已完成。实现提交 `42039b87f0b753e0d6aef76e8c1b96a9e7daf5e0` 基于 `main@daf0e711`，由独立工作树交付。下方已有运行保留为各自源码的历史。生产状态为 **NO-GO / BLOCKED**。[实施计划](../../superpowers/plans/2026-12-04-v27-iam-authorization-ceiling-r07-evidence-localization-implementation-plan.md)

| 验收范围 | 结论 |
| --- | --- |
| 授权期限与 R11 | 提前日 403 且零写。同日起点的真实角色绑定、有效授权和权限预览保留 null，并核对来源。 |
| R07 与原 Task 7 | 隔离 MySQL 8.4.13 UTC/RR，35 个精确测试身份、557 个断言，0 失败、错误、跳过或 incomplete。观察到 8 次角色主键行锁、3 次目录固定行和 1 次 revision 等待。覆盖租约接手、冲突重试、回滚、撤销、到期和末位管理员。 |
| IAM 四个入口、五个截图场景 | 同一源码的真实 Chromium 通过，覆盖四种尺寸、20 张截图、运营改名、真实 MFA、未授权 403 和角色授权保存后重读。 |
| 受影响门禁 | PHPUnit 480 项，独立合同与预览复验 13 项，五组 Vitest 68 项通过。OpenAPI、类型检查、前端 Lint、HTTP Build、capability 和 architecture 均通过。 |
| 仓级门禁 | Pint 1 个文件、PHPStan 5 条诊断、UI primitives 15 项在主分支对照复现，仓级状态为 **FAIL**。 |

- MySQL 运行 `485d879a73be9604a60c0ebc`，账号仅持三张 Performance Schema 观察表的 SELECT。实际 write PDO、首装隔离、旧 schema 拒绝与临时资源清理通过。[运行结论](../../../evidence/v27-iam-mysql84/485d879a73be9604a60c0ebc/acceptance-evidence.txt) · [精确测试身份](../../../evidence/v27-iam-mysql84/485d879a73be9604a60c0ebc/test-results.txt)
- 浏览器运行 `497d094292be5b54`，使用独立的合成 MySQL、HTTP 构建产物和真实 API。 [构建与截图报告](../../../evidence/v27-iam-browser/497d094292be5b54/browser-result.txt) · [响应与布局度量](../../../evidence/v27-iam-browser/497d094292be5b54/measurements-and-http.json)
- 生产旧库代表性恢复、已批准映射、业务对账、生产回填与切换均未执行。完整 E31、E01–E32、21 模块生产数据矩阵、全量 Playwright 和 `gate:all` 为 **NOT RUN**。[受影响门禁](../../../evidence/v27-iam-mysql84/485d879a73be9604a60c0ebc/verification-gates.txt) · [发布清单](release-checklist.md)

## Historical remediation result (Steps 1–8)

**Current result (2026-12-04): production migration/cutover remains NO-GO / BLOCKED. This is not a production release approval.**

- Worktree: `v27-iam-remediation`; branch: `v27-iam-remediation`; Step 6 code HEAD: `4da1c002`.
- Discovery baseline: `46dccb38`. Coding execution baseline: `91d7a006`. `main` at integration time: `e0cd9060`. Main integration merge: `b4dcea40`. `main` was not modified, pushed or merged by this delivery.
- Commits: `e1722a96` baseline, `a502b4e4` role bindings/UTC/legacy retirement, `ebe39277` role lifecycle/members, `22d431bf` user lifecycle/strict dates, `932c90b5` granular capabilities, `4da1c002` exports/action promotion/capability retirement.

## 2026-12-04 R07/R11 completion (supersedes the R07 BLOCKED and R11 live-null BLOCKED rows below)

**Disposition: follow-up R07 PASS and R11 live-null PASS, on isolated synthetic MySQL 8.4. Production migration/cutover remains NO-GO / BLOCKED, no waiver.**

Worktree `.worktrees/v27-r07-r11`; branch `v27-r07-r11-completion`; coding base `cf07cc36`. This work is **not merged to `main`** by the commit that added this section. It supersedes only the two rows below that reported follow-up R07 BLOCKED and R11 live-grant-null BLOCKED; every other historical row stands as written.

- **Final evidence run:** [`b3e31a1af443c347d7770161`](../../../evidence/v27-iam-mysql84/b3e31a1af443c347d7770161/summary.txt), command `bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration`, **FINAL: PASS** / exit 0. MySQL **8.4.13**, session **`+00:00`**, isolation **`REPEATABLE-READ`**; empty run-scoped schema before migration; app account denied `factoryhr`; fresh gate PASS and already-migrated gate correctly rejected; harness **17 PASS / 0 FAIL / 0 BLOCKED**; run-owned container, network, volume and runner image cleanup **PASS**, independently re-checked afterwards as absent.
- **PHPUnit/JUnit:** **24 tests / 299 assertions**; exact **24/24** identities revalidated against the reviewed manifest; 0 failures, 0 errors, 0 skipped, 0 incomplete. The verifier still rejects an empty, reduced, substituted or failing run, so this count is not inferred from exit code alone.
- **R07 is now PASS, not BLOCKED.** The run-scoped application account was granted **SELECT on exactly three** Performance Schema tables — `data_lock_waits`, `data_locks`, `threads` — with **no PROCESS and no SUPER**. `observer-preflight.txt` records the three successful reads by the application account itself (0 / 0 / 40), so the observer permission is proven at runtime rather than assumed from the grant statement. `THREAD_ID` is mapped to `CONNECTION_ID()` through `threads.PROCESSLIST_ID`, and `LOCK_DATA` is compared with SQL quoting trimmed; both are required to match the exact `roles` row.
- **Eight R07 real-entrypoint identities pass** (`MySql84RoleWriterServiceConcurrencyTest`): writer-first with HTTP role-binding replacement, Workflow template writer and Notice ROLE audience writer, each pausing while holding the `roles` row lock so a real `RoleAdminService` delete blocks on it; the same three entrypoints in delete-first order; plus **CLI-vs-CLI** in both orders, where two real `iam:bind-role` processes compete for `roles/SYSTEM_ADMIN`. Every case asserts an observed wait from `data_lock_waits` matching database `roles`, index `PRIMARY`, lock type `RECORD` and an X lock mode, and asserts zero orphaned authority rows afterwards.
- **CLI-vs-delete is impossible by design, not skipped.** `iam:sync-catalog` / `iam:seed-role-presets` publish catalog roles as `KIND=PROTECTED`, so `assertRoleMutable()` rejects the delete **before any lock is taken**. The CLI cell is therefore CLI-vs-CLI. This is a recorded dataset boundary, and the plan adjustment is documented rather than silently dropped.
- **R11 live open-ended grant now PASS.** `authority_bindings.valid_to` is nullable via a forward-only anonymous-class migration; `RoleAuthorityPlanner.validityWindow()` returns `{from, to: null}` and deduplicates NULL as the later end; `AuthorizationMaterializer` signatures render `'NULL'`; `BindingGrant::$validTo` is `?string`; the repository, `AnchorCoverageService` and `AdminProtectionGuard` are null-aware. A real HTTP open-ended role binding produces a live `grants[].valid_to = null` through the permission preview, which was negative-proven before the fix. The `2038-01-19 03:14:06` sentinel is no longer used to represent "open-ended".
- **Security invariant preserved:** an open-ended delegation must not widen the actor's ceiling; only an open-ended holder may grant an open-ended binding. The Performance Schema grant is run-scoped, limited to the disposable test account, and disappears with the container and volume.
- **Manifest correction:** the reviewed identity manifest still described the pre-decision CLI-vs-delete cell. It now lists the CLI-vs-CLI methods that actually execute, so the exact-24 requirement still pins real identities instead of accepting a reduced suite.
- **Not claimed:** this is not production readiness, not a real-data remediation, and not a cutover. No production database, backfill or migration was run. Raw `.log` files and `docker-info.txt` remain non-delivery artifacts.

## 2026-12-04 comparison evidence reconciliation

**PARTIAL / BLOCKED; production NO-GO, no waiver.** Run **`669dd5b6291cac4e1a03eace` is PRE-observer / pre-new-R07 comparison only**, not current-source sign-off or observed-wait acceptance. This is an evidence/documentation reconciliation from existing records; no tests, PHPStan, Docker or DB were run.

- [Summary](../../../evidence/v27-iam-mysql84/669dd5b6291cac4e1a03eace/summary.txt) and [exact results](../../../evidence/v27-iam-mysql84/669dd5b6291cac4e1a03eace/test-results.txt): complete / exit 0; MySQL **8.4.13 / `+00:00` / `REPEATABLE-READ`**; **24 tests / 285 assertions**, exact identities **8 date + 8 raw + 8 historical service-writer**, zero failures/errors/skips/incomplete; harness **16/0/0**, run-owned cleanup **PASS**. Serial outcomes and identities do **not** prove actual service-writer waits on the target role key. Follow-up **R07 remains BLOCKED for this comparison**, despite harness zero-blocked. Raw BLOCKED/failure R07 records remain non-PASS; later R07 changes need their own evidence.
- [Run-start provenance](../../../evidence/v27-iam-mysql84/669dd5b6291cac4e1a03eace/git-provenance.txt) captures before Docker checks/builds/resources: HEAD `c6dd60e1ebdc49afc40e589c1b01c3163e75b852`, attached `v27-iam-remediation`, **0 staged tracked / 39 unstaged tracked / 213 untracked nonignored**, `DIRTY_NOT_A_CLEAN_COMMIT`. No clean-commit claim. [Source hashes](../../../evidence/v27-iam-mysql84/669dd5b6291cac4e1a03eace/source-hashes.txt) bind only run inputs, not later observer/R07 edits. [Sanitized acceptance](../../../evidence/v27-iam-mysql84/669dd5b6291cac4e1a03eace/acceptance-evidence.txt) summarizes existing artifacts; it is not new execution proof.
- **History/exclusions:** `6a4cfee0c95b4585479d4cbf` is pre-correction history; `9d371f2bb89ba6d9bc492eca` is post-correction history without automatic run-start Git-state capture. Artifacts stay unchanged. Aborted `24f50a22ebcc9e975cde1a3b` is excluded from acceptance. Fresh full PHPStan after final edits reports **5 diagnostics** in two unrelated Talent/Time files, with no diagnostic on a changed path; it is still a repository-wide **FAIL**, not a PASS. The older 26-diagnostic checkpoint is historical.
- **Approved [PA-4](../../superpowers/plans/2026-12-02-v27-iam-remediation-follow-up-implementation-plan.md#pa-4--r07-real-entrypoint-contract-approved):** IAM role-binding PUT uses the registered Laravel HTTP path with expected version, real session, CSRF, MFA and capability checks; there is **no idempotency ledger** and no fabricated ledger/CommandRunner claim is required. Workflow/Notice retain real HTTP/CommandRunner idempotency, not a direct-service substitute. Approval does not waive authorization or observed-wait criteria; 669 does not prove the new R07 entrypoint checks.
- **Delivery/path consistency:** both plans register `scripts/v27_mysql84_evidence.sh`, `scripts/tests/v27_mysql84_provenance_test.sh` and the five selected 669 text artifacts. The original plan's erroneous `deploy/scripts/` runner reference is corrected. Run 669 has **1,012 digest rows / 1,011 unique paths**, not 1,012 unique files; no current-tree equality is claimed. **27 tracked raw `docker-info.txt` files must not reach main or its history**; ignoring them is not remediation. This docs-only task did not clean them or perform Git writes; integration remains blocked until sanitized delivery is enforced.

**Current follow-up result (2026-12-04, Asia/Singapore): PARTIAL / BLOCKED; production migration/cutover remains NO-GO.** Use the [2026-12-04 current follow-up update](#2026-12-04-current-follow-up-update) for current evidence and limitations. The 2026-12-02 and earlier sections below are preserved historical checkpoints, not current-source sign-off. Their step numbers belong to their named plans, not the follow-up plan. In particular, historical writer-concurrency PASS claims do not satisfy follow-up Step 4 / R07's observed-lock-wait requirement.

**Historical result (2026-12-02): the scoped V2.7 remediation Steps 1–8 are code-complete. Production migration/cutover remains NO-GO / BLOCKED. This is not a production release approval.**

## Historical 2026-12-02 remediation result (then superseded the older rows for Steps 1–8)

- Worktree: `v27-iam-remediation`; branch: `v27-iam-remediation`; Step 6 code HEAD: `4da1c002`.
- Discovery baseline: `46dccb38`. Coding execution baseline: `91d7a006`. `main` at integration time: `e0cd9060`. Main integration merge: `b4dcea40`. `main` was not modified, pushed or merged by this delivery.
- Commits: `e1722a96` baseline, `a502b4e4` role bindings/UTC/legacy retirement, `ebe39277` role lifecycle/members, `22d431bf` user lifecycle/strict dates, `932c90b5` granular capabilities, `4da1c002` exports/action promotion/capability retirement.

| Step | Status | Current evidence |
|---|---|---|
| 1. Page/action ownership and real route registration | **PASS** | Generated ownership/resource artifacts are current; `actions:check`, `openapi:check` and the registered-resource contract pass. New IAM and export routes are in the route ledger and negative-test manifest. |
| 2. Role binding replacement, UTC dates, legacy writes retired | **PASS** | Real HTTP GET/PUT `users/{id}/role-bindings` tests pass; strict `YYYY-MM-DD` range validation, SoD acknowledgement and legacy write `410` paths are covered. |
| 3. Role lifecycle and members | **PASS** | Disable preview/disable/activate, member listing and atomic member-change routes, services and UI tests pass. Recovery does not restore historical members. |
| 4. User lifecycle and strict dates | **PASS** | Dedicated disable/enable/reset-password/revoke-session endpoints and strict-date role drawer pass backend and frontend tests. |
| 5. Granular IAM capabilities | **PASS** | IAM routes use `iam.role.*`, `iam.user.*`, `iam.page.*`, `iam.permission.*`; compatibility bridge and capability audit are green. |
| 6. Exports, real page actions and capability retirement | **PASS** | Four scoped CSV exports, 38 real page-action promotions and the three-to-narrow-capability retirement migration are covered. Eleven true `NO_UI` rows and 12 service-only actions retain explicit reasons; no UI was fabricated. |
| 7. Generated contracts and current evidence | **PASS** | `actions:generate/check`, `openapi:generate/check`, `openapi:validate`, `page-model:check` and regenerated typed client are current. |
| 8. External/production evidence | **BLOCKED / NOT RUN** | DATE shadow cutover, approved source restore, R08 reconciliation, MySQL 8.4 RR/lock evidence, E01–E32, full Playwright and `iam:migrate-v27 --apply` were not executed. `--apply` remains fail-closed. |

### Verification evidence

| Check | Disposition |
|---|---|
| Backend affected matrix: `tests/Contract`, `tests/Unit/Authorization`, `tests/Architecture/V27IamGovernanceTest.php`, all `tests/Feature/IAM/*Test.php` except `EmployeeSelfServiceRetirementMigrationTest.php` | **PASS** — 498 tests / 28,189 assertions |
| Frontend affected suites (24 files, including IAM, role/user lifecycle, business action gates and navigation) | **PASS** — 250 tests |
| `vue-tsc -b` and ESLint on the changed authored frontend files | **PASS** |
| Pint, PHPStan on changed application files, PHP syntax lint | **PASS** |
| `capability:audit` | **PASS** — 47 pre-existing negative-manifest warnings remain |
| `arch:test` | **PASS** — 7 existing dynamic-table warnings |
| `openapi:validate` | **PASS** — 16 warnings (retired 410 operations, existing schema warnings and health responses) |
| `actions:check`, `openapi:check`, `page-model:check`, `git diff --check` | **PASS** |
| Migration guard: temporary in-memory SQLite dry-run / apply | **PASS AS FAIL-CLOSED** — dry-run exits 0 with `status=BLOCKED`, `mutation_enabled=false`; apply exits 1 with `BLOCKED`, no writes |

Known non-green/out-of-scope checks:

- `EmployeeSelfServiceRetirementMigrationTest` was excluded from the affected matrix: 3 errors occur when the test replays the already-merged `2026_11_29_000200` migration after the newer V2.7 schema has made `user_roles.binding_key` non-null. This is a schema-order test-harness issue and was not changed in this delivery; it is not claimed as PASS.
- An exploratory `tests/Feature/Time` run reported 21 failures caused by test fixtures not loading active capability state (403 responses). It is not used as Step 6 evidence; the Step 6 leave-alias behavior is covered by the focused V2.7 capability/leave-alias test.

Blocked/not run: `pnpm gate:all`, full PHPUnit matrix, full Playwright, E01–E32, 21-module matrix, production/shared database migrations, MySQL RR/lock/Fiber/lease evidence, DATE shadow columns/cutover, Step16 `--apply`, source backup/restore and R08 reconciliation.

## Historical baseline (pre-isolation status retained for Steps 9–16)

Date: 2026-12-02 (Asia/Singapore)

## Scope and integration status

- Integration worktree: `v27-iam-remediation`, branch `v27-iam-remediation`, discovery baseline `46dccb38`.
- Coding execution baseline (2026-12-02): the branch started at `91d7a006`; `main` was `e0cd9060`; the integration merge is `b4dcea40`.
- `main` was not changed. No push or merge to `main` was made. This is deliberate: unresolved P1/P2 findings, stale/unintegrated contracts, and uncommitted worktrees remain.
- Step 12's approved follow-up is committed only on its isolated branch: `v27-step12-ui` commit `739f6226` (`fix(iam): close Step12 backend review findings`). It has not been merged into the integration worktree.
- Step 14's reviewed frontend follow-ups are committed only on `v27-step14-users-ui` through `fa8633c0`; they have not been merged into the integration worktree.
- Step 15 changes remain uncommitted in the integration worktree. The pre-existing plan-file edit is not staged and is outside the Step 15 code patch.
- Step 9B and Step 10 follow-up changes remain uncommitted in their separate worktrees.

## Step-by-step disposition

> Rows below retain the prior checkpoint summary; where they cover Steps 9B/10/15, the later **Latest live-source refresh** section supersedes these old tree/test numbers and must be used for current status.

| Step | Disposition | Evidence / remaining boundary |
|---|---|---|
| 1 | Implemented in integration history | Base architecture/resource/role model changes are present in the isolated V2.7 integration branch. |
| 2 | Implemented in integration history | Schema foundation is present; focused/branch-level evidence is recorded in earlier step reports. |
| 3 | Implemented in integration history | Capability/action catalog and migration map artifacts exist; shared artifacts still require the final serialized integration pass. |
| 4 | Implemented in integration history | Resource contracts and catalog work are present. |
| 5 | Implemented in integration history | Projection/materialization work is present. |
| 6 | Implemented with recorded approved adjustments | Legacy security boundaries and materialization changes are present; retain report caveats. |
| 7 | Implemented with reviewed follow-ups in branch history | Page API and catalog lifecycle changes are present. |
| 8 | Implemented with multiple reviewed fixes in branch history | Targeted suites and local focused gates were previously reported green; no claim that all final shared-contract gates were run on a fully integrated branch. |
| 9 / 9A / 9B | **PARTIAL / BLOCKED** | Step 9A atomic authorization is in integration history. Step 9B branch follow-up fixes DRAFT activation, sparse PATCH/idempotency semantics, and role expiry mutation safety, with 43 tests / 445 assertions and static/audit gates reported passing. Independent review still leaves a P1 MySQL InnoDB REPEATABLE READ assignment snapshot race unresolved, plus a HIGH cross-owner Workflow/Engagement reference-vs-delete race. Planned `GET /v1/roles/{code}` is absent; OpenAPI still has stale sparse PATCH / DRAFT activation schema and generated TS is stale. Do not integrate/expose as complete. |
| 10 | **PARTIAL / P1 BLOCKED; do not wire its PUT route** | Atomic binding service slice remains uncommitted and unregistered. Latest fresh checks: 6 focused SoD/date/duplicate cases 6/36 PASS; `V27UserRoleBindingApiTest` 32/222 PASS; Pint (18 changed PHP files), PHPStan, PHP lint, capability audit, architecture and diff-check PASS. The expanded 110-test / 1,466-assertion matrix **FAILS one test**: the direct `DELETE /v1/bindings/{id}` path returned 200 instead of the required 410. The HTTP adapter now forwards `acknowledge_sod_risk`, but the service/test work does not make the slice ready for route exposure. Company-business-date assignment classification disagrees with UTC planner/materializer/runtime validity boundaries and may early-activate or retain stale authority; this remains P1 / BLOCKED. Scheduled future authority has no automatic production activation mechanism. MySQL concurrency, Fiber cross-context behavior and 60-second lease renewal are unverified. Shared route/OpenAPI/generated client integration remains absent. |
| 11 | Implemented in integration history | Frontend IAM primitives are present in branch history. |
| 12 | **Scoped backend follow-up reviewed and committed on isolated branch; not merged** | `739f6226` adds TDD preservation of pre-existing uncompiled RETIRED page-action history while keeping unknown client action keys rejected, and an additive/idempotent repair for an existing eligible SYSTEM_ADMIN's missing `system-permissions` page grant. Exact-lock suite: 74 tests / 1,884 assertions PASS; PHP syntax, Pint, PHPStan, capability audit, architecture and diff-check pass. README documents the existing-catalog upgrade order: sync, publish the new page through the guarded versioned endpoint, then rerun `iam:seed-role-presets`. Full `gate:all`/browser acceptance remain NOT RUN. |
| 13 | **PARTIAL** | Role workbench list/authorization drawer UI is present on `v27-step13-roles-ui`; reported 11/11 focused Vitest plus typecheck/lint passed. Empty role create remains disabled because Step 9 API requires a capability; lifecycle controls and members drawer actions remain fail-closed pending Step 9B/10 API/contracts; backend HTTP/Playwright/viewport evidence NOT RUN. |
| 14 | **PARTIAL; frontend-only isolated commits reviewed** | `v27-step14-users-ui` has strict DTO, catalog-version-0, shared FormDrawer confirm/cancel, and malformed user identity follow-ups through `fa8633c0`. Honolulu-preloaded tests: four suites 64/64, shared suites 52/52, typecheck/lint/build/diff-check pass; existing large-chunk warning. Independent review found no P0–P2 in final UI follow-up. Step 10 server/API/route/OpenAPI integration is BLOCKED / NOT RUN; no backend pass is implied. |
| 15 | **PARTIAL / P2 BLOCKED; dirty recipient patch plus reviewed Task 8A commits** | Earlier Step15 patch includes IAM consumer filtering, snapshot fail-closed access, fresh-key republish constraints, teaser filtering and row-locked publish/archive/restore. Additional Task8A commits: `749197c3` locks/status-guards NoticeService retract; `ff7c9072` contains only filtered NoticeGovernanceService submit/decide/remind lock/status checks. Independent reviews found no functional findings. Fresh focused notice suite: 53 tests / 447 assertions PASS; Pint PASS. SQLite proves service transaction/state guards only, NOT row locks or MySQL RR. MySQL audience freshness/transition concurrency and legacy archived/restored snapshots without trustworthy publication provenance remain BLOCKED; never infer recipients from current membership. Existing broader DashboardPanels/Reporting/ManagementWorkspace failures remain FAIL with baseline NOT PROVEN. NoticeService external notifications occur before an enclosing outer DB transaction commits; after-commit/outbox atomic delivery is a separate deferred risk. Full action disposition, OpenAPI/action/generated updates and Playwright remain NOT RUN. |
| 16 | **Inventory slice only; approved migration implementation BLOCKED** | Read-only `iam:migrate-v27` inventory command is present on `v27-step16-migration`; `--apply` is hard-disabled. Migration map has 225 rows REVIEW_REQUIRED, 0 approved. Feature tests reported 16/54, static gates/Redocly lint pass; MySQL application test, representative source DB backup/restore, R08 reconciliation, production apply, E01–E32, full 21-module matrix and `gate:all` are NOT RUN. Production `iam:migrate-v27 --apply` was not invoked. |

## Verified shared contract checks on current integration worktree

Fresh checks against `v27-iam-remediation` at the older contract surface:

- `pnpm actions:check`: PASS, 37 registered pages / 150 page actions / 92 service actions; expected pending page-gap diagnostics remain.
- `pnpm openapi:check`: PASS; generated `frontend/src/generated/api.ts` matched the current older OpenAPI source at that time.
- `pnpm openapi:validate` and direct pinned Redocly lint: PASS with 8 warnings (undefined required NoticeAudiencePreview properties, public health operations lacking 4XX, and menu operations lacking 2XX).

These do **not** validate the unmerged Step 9B/10/12/14 branches or a completed serial route/OpenAPI/generated-client batch. No shared artifact generation or registration was performed after these checks. `gate:all`, full E01–E32, full 21-module matrix, real Playwright flow, and production visual baselines were NOT RUN as instructed.

## Open integration/release blockers

1. **Step 10 P1:** company-local binding interval semantics disagree with UTC planner/replay/runtime effective-date boundaries. Do not register/expose `GET/PUT /users/{id}/role-bindings` until an approved cross-cutting resolution and coupled boundary tests exist.
2. **Step 10 SoD/direct writer:** new replacement must carry ADR-0016 cumulative risk acknowledgment and audit through the HTTP adapter; legacy direct binding DELETE must be retired or safely serialized in the same route/OpenAPI/action batch. Earlier latest state showed service changes without controller forwarding, DELETE still 200, duplicate-key validation and some gates incomplete; exact live report/status must be reread before any continuation.
3. **Step 9B P1:** assignment expiry/kind concurrency check has an unresolved MySQL REPEATABLE READ snapshot race due to CommandRunner/idempotency's initial nonlocking read. MySQL concurrency is NOT RUN. Do not sign off or wire lifecycle routes without a reviewed current-read/serialization design and MySQL evidence.
4. **Cross-owner role deletion HIGH/P1 residual:** Workflow and Engagement role-reference writers do not take the IAM role mutex or use a FK; a reference may be added after delete's reader check. No cross-owner writer protocol or MySQL race proof exists.
5. **Shared contract serial batch:** reconcile Step 9B lifecycle and canonical authorization GET, Step 10 role-bindings routes/OpenAPI/actions/generated TS and legacy-route 410s, Step 13 switch from compatibility `/roles/{code}/pages`, Step 14 callers and strict request versions; regenerate artifacts once and rerun `actions:check`, OpenAPI validate/check/lint and coupled negative API tests. Role detail GET planned API is missing.
6. **Step 15 P2:** MySQL REPEATABLE READ audience freshness/row-lock proof BLOCKED; historical snapshot recipients for legacy archives are unrecoverable. Do not apply live fallback or edit the already-merged migration.
7. **Step 12 upgrade/history:** reviewed commit `739f6226` is still only on its isolated branch; merge only in coordinated Step 9B/10 shared-file integration. Existing migration/role rights remain bounded by the explicit published-page repair process.
8. **Step 16:** all legacy mapping rows remain unapproved and apply disabled; formal source copy, approved crosswalk and R01–R09 evidence are still required.

## 2026-12-01 UTC date-semantics continuation

This continuation completed the requested **requirements decomposition, written design/plan, and two independently reviewed pure logic tasks**. It has not changed IAM database schema, consumers, routes, or applied a migration.

- Added accepted narrow-scope decision: `docs/adr/0043-v27-iam-binding-validity-utc-calendar-dates.md` (server NTP/UTC for IAM current date; no CompanyBusinessDate; strict date-only half-open range `[valid_from, valid_to)`; date shadow-column migration; technical TTLs remain precise UTC instants).
- Added design spec: `docs/superpowers/specs/2026-12-01-v27-utc-iam-calendar-day-design.md`, remaining-defects breakdown: `docs/superpowers/specs/2026-12-01-v27-remaining-iam-remediation-requirements-breakdown.md`, and read-only IAM consumer inventory `docs/implementation/v27/utc-iam-consumer-inventory.md` (34 helper calls/17 PHP files plus raw timestamp readers, validators, serializers and non-IAM DATE exclusions).
- Added implementation plan: `docs/superpowers/plans/2026-12-01-v27-remaining-iam-remediation-plan.md`. It covers read-only data preflight, legacy `BindingValidity` UTC-day set mapping, `2038-01-19 03:14:06` sentinel quarantine, all 34 helper uses/17 PHP files plus direct instant readers, nullable authority open end, Step 9B/10 locks+SoD+legacy writer retirement, Step15 history/locking, serial Step12/9B/10/13/14 contract integration, and Step16 hard-disabled apply.
- Current selected contract: strict `YYYY-MM-DD`; `valid_from` date active, `valid_to` date is first inactive date; same-day endpoints reject as empty. Role expiry follows same UTC date boundary. Session/MFA/token/audit timestamps remain exact UTC instants.
- Task 2 (`6d39a2e8`): `BindingDateRange` + unit tests independently reviewed approved. RED: 23 expected class-not-found errors / 0 assertions. GREEN: 22 tests / 56 assertions. Scoped Pint PASS. PHPStan completed with 5 unrelated existing Talent/Time errors; task files absent from diagnostics (record as repository PHPStan FAIL, not PASS).
- Historical focused regression before Task 8B and the additional assignee/Lifecycle suites: BindingDateRange, BindingValidity, LegacyBindingDateMapper, NoticeLifecycleLock, NoticeGovernance, NoticeAudience, NoticeReadsAndReminder, NotificationDeliveryAndRevocation and V27RoleAudience — **95 tests / 946 assertions PASS** (PHPUnit 12.5.45). Superseded for current focused coverage by the expanded **112 / 1,004** matrix below. SQLite-backed only, not MySQL lock/RR evidence.
- Legacy source migration, MySQL 8.4 DATE column/index/collation behavior, source-copy/restore, RR two-connection tests, Task10 route exposure and full route/OpenAPI/action/generated cutover remain **BLOCKED / NOT RUN**. No production/user source data was queried or changed. IAM authorization consumers/runtime have not been switched to DATE fields; Step8A has separately changed local Engagement notice lifecycle writer transaction/state guards as documented below.
- Backend Boost bootstrap per generated backend rules changed composer.json/lock and generated AGENTS/CLAUDE/.claude/.grok/.mcp/boost config. Composer reported five security advisories and an existing PSR-4 warning; these are separate bootstrap changes, not evidence of IAM completion and require later scope reconciliation.
- Existing integration worktree remains dirty with Step15 recipient changes, plan edits and design documents; no Step15 patch was committed/staged/pushed or merged to `main`. The separately reviewed restore-provenance guard is committed as `5bff2322`. `main` remains `e0cd9060` per last recorded verified state (not re-queried in this continuation).
- Overall result remains **PARTIAL / BLOCKED**. Do not infer Step 1–16 completion or release approval.

## Current focused verification

- Fresh expanded focused matrix at current HEAD/worktree: BindingDateRange, BindingValidity, LegacyBindingDateMapper, NoticeRestoreProvenance, NoticeLifecycleLock, NoticeGovernance, NoticeAudience, NoticeReadsAndReminder, NotificationDeliveryAndRevocation, V27RoleAudience, V27RoleAssignee and Lifecycle IamAssigneeDirectory — **112 tests / 1,004 assertions PASS** (PHPUnit 12.5.45, `--do-not-cache-result`, SQLite). The restore/governance/audience subset after `5bff2322` also reported 32/258 PASS. These local tests are not MySQL locking/RR/source-migration proof.
- Full repository PHPStan remains FAIL on five unrelated Talent/Time diagnostics. Role expiry and broad current audience-as-of contract remain blocked as stated below.


## Latest live-source refresh (2026-12-02, UTC IAM continuation)

- Read-only Step9B/10 source audit below was captured at integration HEAD `ff7c9072`. Restore-provenance follow-up is separately committed as `5bff2322`, the current code HEAD at this report update; it does not change the refreshed Step9B/10 findings.
- Step9B current dirty branch `5fd31ba3…`: **PARTIAL / BLOCKED**. MySQL InnoDB RR idempotency snapshot → role lock wait → assignment check race remains unproven; Workflow/Engagement owner reference add-vs-role delete has no shared lock/FK and can race; planned `GET /v1/roles/{code}` absent; sparse PATCH/activation OpenAPI/generated TS remain stale. Report's 43/445 target suite is not final current-source sign-off.
- Step10 current dirty branch `468599af…`: **PARTIAL / P1 BLOCKED; do not expose new role-binding PUT**. Live `routes/api.php:265` still registers `DELETE /v1/bindings/{id}` to `destroyBinding`, which remains a deleting 200 path (controller `AuthorizationAdminController.php:403-459`); no 410 route test found. Legacy `POST/DELETE /users/{id}/roles` remains registered (`routes/api.php:182-183`). New role-binding GET/PUT routes are not registered. SoD acknowledgement forwarding/service audit and duplicate-input checks exist in the dirty Step10 slice, but no route integration proof. Its list/writable classification still uses `CompanyBusinessDate` while planner/runtime/SoD use server UTC; it also retains timestamp/sentinel semantics rather than ADR-0043 DATE shadow fields. This is a confirmed source-vs-ADR P1 and leaves the earlier Step10 PASS tallies stale.
- Step10 task report is older than current live service/controller/tests changed Dec 1 evening; do not cite its 105/1,435 as current. Integration result's 110/1,466 matrix recorded the direct binding DELETE as the single FAIL (200 instead of expected 410); read-only refresh confirmed this path is still live.
- Step8A commits `749197c3` and `ff7c9072` added local Service transaction/state checks for submit/decide/retract/remind. Earlier focused result 95/946 predates restore-provenance regression tests and is superseded by the current 99/977 run above. This is SQLite transaction/state evidence only, not MySQL lock evidence.
- Restore provenance status and tests are recorded in Current focused verification above; the guard is now committed as `5bff2322`. The broader dirty Step15 recipient/publish/archive changes remain uncommitted and independently blocked as described below.
- Step15 broader current dirty patch remains **PARTIAL / P2 BLOCKED**: independent whole-dirty-patch review states live-target AND frozen snapshot may deny a former frozen recipient after live role/ORG change (product semantics must be confirmed); unknown empty legacy archives cannot be distinguished from true empty snapshot due historical migration scope; and MySQL RR audience freshness/locking was not tested. Do not claim accurate legacy counts or MySQL concurrency.
- No approved MySQL source copy/restore exists. DATE shadow migration, historical reconciliation, role-bindings route/OpenAPI/action/generated registration, `iam:migrate-v27 --apply`, full release gates and `main` integration remain **BLOCKED / NOT RUN**.


- IAM audience UTC as-of review found **Critical / Spec FAIL** in a partial experiment: `EloquentUserAudienceDirectory` ignoring caller `businessDate` made ROLE membership use UTC while `NoticeAudienceService` `resolvedOn` and People employment/contract DATE queries still used company/caller date; role expiry also remained instant. The partial Clock-only override and its dedicated test were reverted before commit; pre-existing dirty Step15 role filters and their caller-date behavior are preserved. The full UTC as-of contract across notice preview/publication, People account-link qualification, IAM roles, and expiry remains BLOCKED pending an end-to-end design, tests, and role-expiry data migration; no local standalone override is claimed as a fix.

**Do not merge or commit the current integration worktree to `main`. Do not expose the user role-binding PUT or new lifecycle routes.** Preserve isolated reviewed branch commits and dirty reports for continued work. The current evidence supports a truthful partial implementation result only; it does not support Steps 1–16 complete, release sign-off, or production migration.

## 2026-12-02 coding-execution result (Step 1–9 plan)

**Scope:** `docs/superpowers/plans/2026-12-02-v27-iam-code-mysql84-implementation-plan.md` on worktree `v27-iam-remediation`, baseline HEAD `7509cf9769b2b430d69934a56f5819aeccc07ead`. No commit, merge or push was performed. This section supersedes only the stale BLOCKED statements for the scoped code and synthetic MySQL checks below; it does not change the production decision.

### Outcomes

| Area | Status | Evidence |
|---|---|---|
| Deployment fresh/legacy gate | **PASS (fake-Docker + real MySQL 8.4)** | Fake-Docker guard covers fresh/demo/existing/partial/unknown/query-error paths before migrate/install. In the isolated MySQL run, the same gate returned `FRESH_EMPTY` before migrations and rejected the migrated 182-table schema with exit 2. No `--reset`/`DROP DATABASE` was exercised. |
| IAM UTC runtime date contract | **PASS (focused SQLite + code checks)** | Strict date-only role/binding validation, start-inclusive/end-exclusive windows, role-expiry first-invalid-day, UTC employment linkage, Notice business-date/IAM-date separation, and principal/administrator paths are covered by the focused PHPUnit matrix. |
| DATE shadow schema/preflight/backfill | **PASS (synthetic MySQL 8.4)** | Migration adds only nullable DATE shadow columns; preflight classifies safe/review rows and collisions; explicit-manifest backfill changes shadow values only and fails zero-write on unknown/changed/colliding rows. Runtime remains on legacy TIMESTAMP. |
| Role row-lock writer protocol | **PASS (feature tests + synthetic MySQL concurrency)** | CLI bind, Workflow template ROLE references and Notice ROLE audience writers acquire sorted IAM role locks and revalidate before owner writes. Real service-level MySQL tests invoke BindRoleCommand, UserRoleBindingService::replace, TemplateService::create and NoticeService::create while RoleAdminService::delete contends on the same role, plus raw lock-primitive matrices cover both serial outcomes and zero-orphan assertions. |
| Frontend server truth | **PASS (Vitest/typecheck/lint/build)** | Server actions/risk, per-grant BINDING editing, permission-preview source attribution, recursive server menu tree, shared-grant preservation and per-high-risk confirmation are covered. |
| OpenAPI/generated contracts | **PASS** | IAM role/binding validity fields are `format: date`; session/MFA/token/notice instants remain `format: date-time`; generated API artifact is current. |
| Isolated MySQL 8.4 acceptance | **PASS (synthetic only)** | Run `bf2dcadcd6219799dfb2f632`: MySQL `8.4.13`, DB `v27_iam_mysql84_test_bf2dcadcd6219799dfb2f632`, UTC `+00:00`, `REPEATABLE-READ`, 20 tests / 193 assertions, verified cleanup. Evidence: `evidence/v27-iam-mysql84/bf2dcadcd6219799dfb2f632/`, including `source-hashes.txt` and real `database-gate-fresh.log`/`database-gate-existing.log`. |

### Verification executed

- `bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration` → **PASS** (20/193 in runner; actual version/timezone/isolation recorded).
- `bash scripts/v27_mysql84_evidence.sh --self-test` → **PASS**.
- `bash deploy/scripts/tests/docker_up_guard_test.sh` → **PASS**.
- Focused backend PHPUnit matrix → **326 tests / 11,174 assertions PASS** (`evidence/v27-iam-mysql84/focused-phpunit.log`).
- Workflow ROLE-reference focused tests → **2 tests / 6 assertions PASS**.
- Focused frontend Vitest → **6 files / 47 tests PASS** (`evidence/v27-iam-mysql84/frontend-vitest.log`).
- Frontend `pnpm typecheck` and `pnpm lint` → **PASS** (`evidence/v27-iam-mysql84/frontend-typecheck-lint-build.log`).
- Frontend `VITE_API_MODE=http pnpm build` → **PASS**, with the existing large-chunk warning (`index-*.js` >1200 kB); full output is in `evidence/v27-iam-mysql84/frontend-typecheck-lint-build.log`.
- `pint --test` on all 63 changed/new PHP files → **PASS** (`evidence/v27-iam-mysql84/pint.log`).
- PHPStan on affected application files → **PASS** (`evidence/v27-iam-mysql84/phpstan.log`).
- OpenAPI lint/validate/check and action parity → **PASS** (`evidence/v27-iam-mysql84/openapi-action-checks.log`) (`openapi-lint: 345 paths/440 operations`; Redocly valid with 16 existing warnings; generated API current; action manifest 38 pages/201 actions/50 service actions).
- `git diff --check` → **PASS**. ShellCheck was **NOT AVAILABLE**.

### Still BLOCKED / NOT RUN

- Real legacy source inventory/owner-approved row manifest, source restore, DATE shadow backfill on real data, DATE NOT NULL tightening and runtime DATE cutover.
- R08 business reconciliation, backup/restore rehearsal and production `iam:migrate-v27 --apply`.
- Full `gate:all`, E01–E32, 21-module real-data matrix, full Playwright and production visual baselines.
- The pre-existing full `tests/Integration` suite has unrelated failures (for example missing test `APP_KEY` in that runner); it is not claimed as PASS. Only the dedicated `V27IamIntegration` suite is accepted above.

**Production decision remains NO-GO / BLOCKED.** This run proves only the scoped code and synthetic isolated MySQL 8.4 behavior.

## 2026-12-04 current follow-up update

**Disposition: PARTIAL / BLOCKED. Production decision: NO-GO.** Scope is the approved [IAM remediation follow-up implementation plan](../../superpowers/plans/2026-12-02-v27-iam-remediation-follow-up-implementation-plan.md), not a blanket completion of the historical plans above. Worktree `v27-iam-remediation` remains dirty at baseline HEAD `c6dd60e1ebdc49afc40e589c1b01c3163e75b852`; this follow-up has not committed, pushed or merged. Existing unrelated changes and historical evidence are preserved.

### Follow-up step disposition

| Follow-up step / ID | Current disposition | Verified scope and remaining boundary |
|---|---|---|
| Step 1 / R01 | **PASS** | POST change-preview secondary authorization now uses the server Clock's UTC date, matching the route gate. Shanghai/Los Angeles cross-day positive and negative checks are recorded; no POST payload or authorization path was added. |
| Step 2 / R02–R04 | **PASS (scoped)** | DATE candidates are checked against the existing runtime `BindingValidity` active-day predicate, not only historical instant overlap. Preflight/backfill fail closed on unreadable/non-UTC/non-RR MySQL sessions, reject an already-active outer transaction, set the next owned transaction to RR and verify the same write PDO/context before source access. Rejected backfills write no shadow values. Runtime stays on legacy TIMESTAMP columns. |
| Step 3 / R05–R06 | **PASS (gate scope)** | Final fake-Docker suite covers first-install ordering, identity/override/error closure, capture ownership, concurrency and signals. Final isolated MySQL run proves fresh/existing SQL gates and Laravel effective write-PDO target agreement. `--reset` is rejected before Docker under approved PA-3. This is not a real ordinary/demo full-stack install, staging validation or production-image equivalence. |
| Step 4 / follow-up R07 | **PASS (superseded 2026-12-04 — see the R07/R11 completion section above)** | Was BLOCKED when existing app-account access to the required `performance_schema` columns was denied with SQLSTATE `42000` / native `1142` in run `a1ac812fdffca248f916cc95`, and final-source run `7edd9dabf9f9ca645f640bbd` only proved serial outcomes. Run `b3e31a1af443c347d7770161` now observes the exact two-connection `roles` PRIMARY RECORD X-lock wait in both orders with a run-scoped SELECT-only observer grant, no PROCESS, no INNODB_TRX and no sleep/processlist substitute. Evidence: [sanitized denial record](../../../evidence/v27-iam-mysql84/a1ac812fdffca248f916cc95/acceptance-evidence.txt) (historical) and [current acceptance](../../../evidence/v27-iam-mysql84/b3e31a1af443c347d7770161/acceptance-evidence.txt). |
| Step 5 / follow-up R08 | **PASS** | Independent expected manifest and strict JUnit verification require the exact 24 identities (8 date + 8 raw-lock + 8 service-writer), rejecting empty, omitted/substituted/duplicate, skipped, incomplete or failed cases. Execution completeness does not close follow-up R07. |
| Step 6 / R09–R10 | **PASS (isolated synthetic MySQL 8.4)** | The exact result identities include `test_sentinel_without_provenance_blocks_backfill_without_shadow_writes` and `test_active_day_mismatch_blocks_backfill_without_shadow_writes`. Tests assert the distinct `SENTINEL_WITHOUT_NULL_PROVENANCE` / `ACTIVE_DAY_SET_MISMATCH` blockers, BLOCKED backfill, unchanged source values and unchanged shadows in all three IAM tables. This does not certify real legacy mappings. |
| Step 7 / R11 | **PASS (superseded 2026-12-04 — see the R07/R11 completion section above)** | Was "implemented; live grant-null coverage BLOCKED" while `authority_bindings.valid_to` was NOT NULL. It is now nullable through a forward-only migration, and the planner, materializer, signature, `BindingGrant`, repository, coverage service and admin guard all preserve a real NULL. A live HTTP open-ended role binding produces `grants[].valid_to = null` in the permission preview, negative-proven before the change. GET `/v1/users/{id}/permissions-preview` grant/role DTO, canonical schema, generated client and two UI consumers still agree; direct/role provenance, date-only validity, wildcard marker, `actions === grants` and string `action_codes` remain covered. Storage, backend payload, POST contract and `/v1/me/permissions.actions: string[]` are unchanged. |
| Step 8 / R12 | **Evidence/documentation updated; no all-items PASS** | Current-source evidence and explicit blockers are recorded here and in the checklist/inventory. Historical completion statements are retained as history, not retroactively endorsed as follow-up acceptance. |

**ID namespaces:** follow-up **R07 = actual service-writer role-lock waits**, **R08 = runner execution integrity**. Production release **R07 = publication/security epoch**, **R08 = business reconciliation** in [release-checklist.md](release-checklist.md); passing follow-up R08 does not satisfy either production gate.

### Final-source isolated evidence

**Latest final-source run (2026-12-04, Asia/Singapore):** [`7edd9dabf9f9ca645f640bbd`](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/summary.txt), command `bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration`, is **complete / exit 0**: exact 24 identities, **24 tests / 285 assertions**, zero failures/errors/skips/incomplete, MySQL 8.4.13 UTC/RR, harness 16/0/0 and cleanup PASS. Its run-start provenance reports HEAD `c6dd60e1…`, branch `v27-iam-remediation`, 0 staged / 39 unstaged tracked / 233 untracked nonignored, `DIRTY_NOT_A_CLEAN_COMMIT`; no clean-commit claim is made. This run still uses the existing serial service-writer tests and does not prove R07 observed waits.

**Earlier post-PHPStan checkpoint (2026-12-03, historical):** run [`9d371f2bb89ba6d9bc492eca`](../../../evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/summary.txt) remains a truthful earlier result after the corrections to `V27IamMigrationTest.php` and `verify_junit.php`; it is not the latest source snapshot. Its static report is also historical.

**PRE-CORRECTION / HISTORICAL:** run [`6a4cfee0c95b4585479d4cbf`](../../../evidence/v27-iam-mysql84/6a4cfee0c95b4585479d4cbf/summary.txt), **2026-12-03 20:23–20:26 Asia/Singapore (12:23–12:26 UTC)**, is not final-source evidence. Its verifier SHA-256 `25747f62147e04679724aeeb387902ddcfbcbb40ddd8d6b7dc0fc76afe0ed78c` differs from the final run/current file's `cb0517bc9d7dd98fb8d3da421a79e2bcdbb79c4307050a6eed62a4393c2ab026`. Its results, hashes and [33-diagnostic static-analysis checkpoint](../../../evidence/v27-iam-mysql84/6a4cfee0c95b4585479d4cbf/static-analysis-results.txt), like earlier runs, remain unchanged history; no old run was rehashed to cover later changes.

- Actual MySQL **8.4.13**, session **`+00:00`**, isolation **`REPEATABLE-READ`**; fresh gate PASS, migrated 182-table schema rejected, app account denied access to `factoryhr`, and Laravel write-PDO identity matched the isolated target.
- PHPUnit/JUnit **24 tests / 285 assertions; 24/24 exact identities; 0 failures, errors, skipped or incomplete**. Harness **16 PASS / 0 FAIL / 0 BLOCKED**; run-scoped containers, network, volume and runner-image cleanup **PASS**. Harness zero-blocked is not a claim that follow-up R07 is unblocked.
- Latest final-source evidence: [summary.txt](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/summary.txt), [source-hashes.txt](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/source-hashes.txt), [test-results.txt](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/test-results.txt), [run-start provenance](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/git-provenance.txt), [sanitized acceptance](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/acceptance-evidence.txt), [MySQL preflight](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/mysql-preflight.txt) and, separately, the [R07 observer denial](../../../evidence/v27-iam-mysql84/a1ac812fdffca248f916cc95/acceptance-evidence.txt). Earlier run 9d evidence remains historical. Fresh post-correction backend/Pint/PHPStan verification is recorded in [static-analysis-results.txt](../../../evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/static-analysis-results.txt). Raw `.log` files and `docker-info.txt` are not delivery artifacts.
- All **1,012 runner manifest entries** were checked against the current files with zero mismatches. Canonical `docs/openapi/openapi.yaml` SHA-256 remains **`ff012db7485abfcdbd0f49ce53728be795304235f44c317c0d4392e72c0bf30c`**. The seven supplemental Step 7 test/generated/consumer digests retained in the historical acceptance record also match the current tree. No source or evidence file was changed by this documentation update.
- **Git provenance caveat:** runner hashes establish file digests, **not execution-time Git HEAD or dirty/staged state**. The baseline HEAD above is contextual/post-run observation, not automated run provenance; the worktree was dirty. Do not infer a clean commit or staged tree from the manifest.

### Current scoped verification and caveats

| Check | Current disposition |
|---|---|
| Post-correction root combined affected backend regression: `V27PagePermissionApiTest`, `LegacyBindingDateMapperTest`, `V27IamMigrationTest`, `V27RoleAdminApiTest`, `V27UserAdminApiTest`, `V27UserRoleBindingApiTest`, `BindRoleCommandTest`, `V27RoleAudienceTest`, `V27PermissionProjectionTest`, `OpenApiSchemaContractTest`, `PermissionPreviewApiTest` | **PASS — 216 tests / 2,584 assertions**, exit 0; exact fresh command/output in [final static-analysis report](../../../evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/static-analysis-results.txt). |
| Post-correction `V27IamMigrationTest` / verifier self-test | **PASS — 26 tests / 128 assertions**; verifier exact-24 identity/XML rejection checks and **13 strict transport cases PASS**. |
| Dedicated `OpenApiSchemaContractTest\|PermissionPreviewApiTest` | **Earlier PASS retained — 13 tests / 145 assertions**; 440 operations, **0 success-response / error-envelope / capability violations**. |
| Two preview consumer Vitest suites | **Earlier PASS retained — 25 tests**; schema/generated/UI coverage is not live-null-grant or browser acceptance evidence. |
| Frontend typecheck, lint, `VITE_API_MODE=http` build | **Earlier PASS retained**, existing **>1200 kB** large-chunk warning retained. |
| OpenAPI generate/check/validate/lint | **Earlier PASS retained**, generated artifact current; **16 Redocly warnings**, **345 paths / 440 operations**; not warning-free. |
| `actions:check`, `capability:audit`, `arch:test` | **Earlier PASS retained (scoped gates)**; no production authorization sign-off implied. |
| MySQL runner `--self-test` | **PASS**, exact 24 identities, XML rejection and 13 strict transport cases; fresh report available [here](../../../evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/static-analysis-results.txt). |
| Targeted PHPStan: `V27IamMigrationTest.php`, `verify_junit.php` | **PASS — exit 0, zero diagnostics** after correction of the seven findings on these two paths. |
| Full repository PHPStan | **FAIL — exit 1, 5 diagnostics** in two unrelated Talent/Time files; none names a changed path. No independent baseline comparison was performed, so this is not labeled a pre-existing-only result or a PASS. The 26-diagnostic result was an earlier checkpoint. |
| Pint | **PASS — fresh `--test --cache-file=NUL` on all 13 selected current changed/new PHP paths (13 files, exit 0)**; exact command/output in the [final static-analysis report](../../../evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/static-analysis-results.txt). This is scoped Pint, not repository-wide. |

The approved plan execution log and local `.superpowers/sdd/iam-follow-up/step4-analysis.md` / `step7-null-scope-report.md` explain the lock-observation and grant-null blockers; these analysis reports are local/ignored supporting records, not replacements for the deliverable evidence files. The final dispositions above and the [post-correction static-analysis report](../../../evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/static-analysis-results.txt) plus [final sanitized acceptance record](../../../evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/acceptance-evidence.txt) take precedence over the pre-correction static-analysis attachment and earlier broad static-gate wording.

**Safety / remaining work:** no persistent/reference DB access, ordinary deployment/demo/reset, full `gate:all`, Playwright, E01–E32, 21-module real-data matrix, business reconciliation, source backup/restore, production backfill or cutover was performed in this follow-up. Approved source mappings/manifests, DATE NOT NULL tightening, runtime DATE switch and production `iam:migrate-v27 --apply` remain **BLOCKED / NOT RUN**. Isolated synthetic PASS is not production evidence. **Production remains NO-GO.**
