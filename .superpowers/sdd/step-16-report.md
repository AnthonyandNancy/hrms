# V2.7 Step 16 — Partial Read-only Migration Inventory Report

## Disposition

**Inventory slice delivered; approved Step 16 migration implementation remains BLOCKED / incomplete.** Do not describe this branch as a complete Step 16 implementation. The command can inspect only, reports blockers, and hard-disables apply. User explicitly prohibited production `iam:migrate-v27 --apply`; it was never invoked against any database.

- Worktree: `D:\code\ai\factoryHR\.worktrees\v27-step16-migration`
- Branch: `v27-step16-migration`
- Base: `2c1cf152372f057993ddc21813b987c94aa6c700`
- Verification: 2026-12-01 (Asia/Singapore)

## RED → GREEN

RED command: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27IamMigrationTest.php --colors=never`

- Corrected-feature RED: 4 errors / 4 tests: three `CommandNotFoundException: iam:migrate-v27`; one `BindingResolutionException: Target class App\Modules\IAM\Services\V27IamMigrationPlanner does not exist`.
- Earlier first invocation also exposed incorrect fixture assumptions (`roles.tenant_id`, then `roles.is_template` absent in current post-V2.7 schema); fixed test setup before relying on the feature-missing RED.
- Initial inventory GREEN: PHPUnit 12.5.45 / PHP 8.4.28, 7 tests / 21 assertions PASS.
- Review regression RED tests: `test_catalog_template_code_without_installed_role_is_unresolved_not_a_mapping` and `test_installed_current_role_with_unapproved_legacy_mapping_is_review_required` errored because `unresolved_role_mappings` was absent; `test_workflow_reader_preserves_raw_whitespace_in_role_codes` failed because `' HR_ADMIN '` had been trimmed; `test_lifecycle_reader_reports_lifecycle_owned_case_snapshot_references` failed because the Lifecycle reader did not inspect `cases.template_snapshot_json`.
- First review regression GREEN: the same feature file passed **11 tests / 39 assertions**. The unknown/noncanonical blocker tests assert raw codes stay in both unknown and unresolved lists; current installed/template candidates remain unresolved until exact row approval.
- Second review RED: Lifecycle’s case/PAD SPACE fixture returned only `HR_ADMIN` instead of three raw values; the repeated-snapshot fixture returned three rows instead of two distinct role/source rows; the embedded-NUL Lifecycle value was missing from unknown references. Separate embedded-NUL Workflow and Engagement tests also errored because the expected source rows were missing.
- Second review GREEN: all five new tests passed (15 assertions); full `V27IamMigrationTest.php` passed **16 tests / 54 assertions**. Lifecycle now reads raw assignee rows in ID chunks and groups byte-exact values in PHP. Snapshot pairs are aggregated across all cases: a role seen twice in one case and once in another emits one row with `reference_count=3`. All three owner readers preserve embedded NUL and the original source; the Lifecycle planner regression shows the raw value is noncanonical, unknown, and unresolved.
- Reviewer-supplied read-only MySQL 8.4.13 evidence: column metadata showed `utf8mb4_unicode_ci` on both Lifecycle `assignee_role` columns; a synthetic CTE grouped `HR_ADMIN`, `hr_admin`, and `HR_ADMIN ` together (count 3), while binary grouping returned three distinct values. This demonstrates database semantics only; **MySQL application feature suite: NOT RUN**. The PHP regression runs in SQLite with a custom collation for the tested ASCII case and trailing-space variants.
- Tests use only the test runner's per-test in-memory SQLite (`DB_DATABASE=:memory:`). Dry-run and even fully supplied backup/reason `--apply` test compare IAM row counts before/after and observe no changes.

## Delivered scope

- Added and registered `iam:migrate-v27 {--dry-run} {--backup-confirmed} {--apply} {--reason=}`.
- Added `V27IamMigrationPlanner`: best-effort current-connection fingerprint, migration repository status, IAM schema/count inventory, installed capability grant review, and module-owned role reference scan.
- Added and consumed read-only role reference contracts/readers within Workflow, Lifecycle, and Engagement; owners query their own persistence. Workflow scans only its owned templates/nodes; Lifecycle scans Lifecycle-owned `cases.template_snapshot_json` plus lifecycle templates/tasks. Unknown and raw noncanonical role strings are preserved and block cutover. `unknown_role_references` includes any unmatched/noncanonical raw role; `unresolved_role_mappings` separately includes every raw role string without an explicitly approved exact legacy role mapping, including template-only and installed-current role codes. `approved_role_mapping_count` remains 0; code coincidence is never approval. Tests distinguish template-only `HR_ADMIN`, installed-current `HR_ADMIN` (still REVIEW_REQUIRED), unrelated missing role code, padded raw ` HR_ADMIN `, and Lifecycle-owned `cases.template_snapshot_json`. Source-defined Lifecycle labels `HR`, `IT`, `PAYROLL` are opaque assignee categories, not IAM roles.
- `--apply` rejects absent `--backup-confirmed` and non-empty `--reason`, but even when both exist it exits nonzero as **`BLOCKED: MISSING_AUTHORITY_MAP; apply path is deliberately disabled`**, does not mutate, and reports inventory blockers.
- Migration map: 225 rows total (207 capability candidates, 14 role identity candidates, 3 reference-field rows, 1 legacy menu candidate). Across all rows: **0 approved / 225 REVIEW_REQUIRED**; by kind, capability **0/207 approved**, role identity **0/14 approved**. Exact current/template role code is not treated as resolved without an explicit exact same-code ROLE row with `status=APPROVED`. Planner output includes `approved_role_mapping_count=0` and `unapproved_role_mapping_count` for unresolved historical refs.
- Permission matrix: 1,510 populated rows derived from current generated resource contract/catalogs: page/action/API/service-action/capability/role-grant information and anchors/field ceilings. Every row is `REVIEW_REQUIRED`, not a validated legacy-grant disposition.
- Corrected E02/E31/E32 directly against canonical source in `FactoryHR_V2.7权限等专项整改包.zip` → `FactoryHR_V2.7/03_逐模块施工计划_全系统闭环验收.md`, read from the ZIP with `ZipFile` without extraction. E02 source line 72: repeat install/catalog sync; do not duplicate accounts/roles, reset passwords or overwrite ordinary roles/custom menus. E31 row source line 101 and detailed criteria line 104 include all four management entries, expanded tree/long copy/empty/error states, layout dimensions/measurements, 180px page/160px role minima, fixed action column, SearchPanel, drawer scroll/close reset, screenshots at 1440×900, 1920×1080, ≥1280×720 and extra 1024 width, V2.6 measurements and actual Playwright `test` rather than `--list`. E32 source line 102 covers a normal permission manager invoking legacy API and CLI/Web write paths or forged `page_code`; legacy paths close/reject, none bypass new auth, and preview equals actual. All E02/E31/E32 remain `NOT RUN`.
- Added an evidence README and non-placeholder release checklist with R01–R09, E01–E32, and the canonical V2.3 M01–M21 module acceptance requirements explicitly dispositioned. The direct-coupling adjustment is documented in this report; no execution-plan log is included in the task commit.
- Deliberately untouched shared commands: `InstallCommand`, `VerifySuperadminCommand`, `BindRoleCommand`, `SeedDemoCommand`; no production/snapshot install behavior changed.

## Actual gate results

| Verification | Result |
|---|---|
| Target `V27IamMigrationTest.php` | PASS, 16 tests / 54 assertions (latest second-review run) |
| Changed PHP `pint --test` | PASS, 13 files |
| Changed PHP `phpstan analyse --no-progress` | PASS, 13 paths, `[OK] No errors` |
| PHP syntax and `git diff --check` | PASS |
| `php artisan capability:audit` | PASS, `Capability audit OK.` Existing warnings: 47 routes lack negative-test manifest entries. |
| `php artisan arch:test` | PASS, scanned 873 module PHP files, `Module boundaries OK.` Seven non-blocking dynamic-table/owner warnings remain (2 IAM planner dynamic table-name warnings, 1 Lifecycle dynamic assignee table-name warning, 4 Platform warnings). Workflow no longer reads Lifecycle-owned `cases`. |
| `DB_CONNECTION=sqlite DB_DATABASE=:memory: APP_ENV=testing php artisan iam:migrate-v27 --dry-run` | PASS; empty in-memory DB reports all 11 IAM schema tables missing, `MISSING_AUTHORITY_MAP`, `mutation_enabled=false`, zero row counts, no writes. Synthetic only; not a representative source DB. |
| `php artisan iam:migrate-v27 --help` | PASS; exact output confirms `--apply` description: `Request migration apply; currently always blocked`. |
| `node deploy/scripts/openapi-lint.mjs` | PASS, 331 paths / 423 operations / OpenAPI 3.1.0. |
| Redocly OpenAPI validation | PASS with 5 pre-existing schema warnings (3 missing required NoticeAudiencePreview properties; 2 public health operations lack 4XX). No contract changed in this slice. |
| `hrms:install --help`, `iam:sync-catalog --dry-run` | NOT RUN. Install path wasn't changed; no shared DB command run. |
| MySQL application feature suite | NOT RUN; reviewer reproduced collation behavior only with a read-only synthetic query. |
| SQLite-copy full migration/restore/R08 reconciliation | NOT RUN; no representative copied source DB used. |
| Production/shared DB apply | **NOT RUN — prohibited.** |
| Full E01–E32, all 21-module matrix, full `gate:all`, Playwright screenshots | NOT RUN. |

## Blockers and dependencies for remaining approved Step 16

1. Step 3 has to supply and IAM/domain owners must approve a complete old capability/page/role/menu crosswalk. The repository had no authority map at baseline. Names, current role templates and new code are not proof of equivalence.
2. R01–R02 must implement strong DB target identity/migration readiness, two-party verified protected backup, row-count/hash/auth baseline, business+queue/scheduler stop evidence, and a restore rehearsal. Current fingerprint/count preview is read-only best-effort only.
3. R04–R05 need a separately reviewed, transactional, forward-only executor that preserves user IDs, employment links, actor/audit/history and multi-anchor grants; resolves exact legacy permissions; converts role/wildcard/`SYSTEM_ADMIN` safely; and rebuilds IAM relations.
4. R07 publication/auth-version/cache/session cutover and recovery-superadmin proof are not implemented.
5. R08 needs a representative disposable source copy and all required employee/contract/payroll/approval/audit count/hash/integer-cent reconciliations; R09 restore/rollback and monitored recovery are not run.
6. The requested changes to shared Step9B/10 command files need owner coordination and integration ordering; this slice intentionally leaves them unchanged.
7. A future independently approved change must revisit apply only after R01–R09 and release checklist are evidenced. Apply remains unavailable in this commit regardless of operator flags/config.

## Commit scope/status

Commit scope: read-only migration inventory/apply-blocker slice only. The approved write migration, real database apply, backup rehearsal, R08 reconciliation, and adjacent shared command changes remain NOT RUN or BLOCKED.
