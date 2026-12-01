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
- GREEN on final slice: same test command, PHPUnit 12.5.45 / PHP 8.4.28, **7 tests / 21 assertions PASS**.
- Tests use only the test runner's per-test in-memory SQLite (`DB_DATABASE=:memory:`). Dry-run and even fully supplied backup/reason `--apply` test compare IAM row counts before/after and observe no changes.

## Delivered scope

- Added and registered `iam:migrate-v27 {--dry-run} {--backup-confirmed} {--apply} {--reason=}`.
- Added `V27IamMigrationPlanner`: best-effort current-connection fingerprint, migration repository status, IAM schema/count inventory, installed capability grant review, and module-owned role reference scan.
- Added and consumed read-only role reference contracts/readers within Workflow, Lifecycle, and Engagement; owners handle their own persistence/schema. Unknown historical `role_code`/`role_codes` values are listed and block cutover. Workflow node/template/snapshot data, Lifecycle role-like `assignee_role` values, and role-targeted Notice audiences are included. Source-defined Lifecycle labels `HR`, `IT`, `PAYROLL` are explicitly not IAM role identifiers; other unknown values are not remapped.
- `--apply` rejects absent `--backup-confirmed` and non-empty `--reason`, but even when both exist it exits nonzero as **`BLOCKED: MISSING_AUTHORITY_MAP; apply path is deliberately disabled`**, does not mutate, and reports inventory blockers.
- Migration map: 225 rows (207 current `CapabilityCatalog` candidate rows, 14 code-owned role identity candidates, 3 reference-field rows, 1 legacy menu candidate), **all `REVIEW_REQUIRED`; zero `APPROVED`**. Candidate rows are not authoritative old→new migration mappings. Planner accepts only explicit same-code rows with `status=APPROVED`, and therefore currently yields `MISSING_AUTHORITY_MAP`.
- Permission matrix: 1,510 populated rows derived from current generated resource contract/catalogs: page/action/API/service-action/capability/role-grant information and anchors/field ceilings. Every row is `REVIEW_REQUIRED`, not a validated legacy-grant disposition.
- Added an evidence README and non-placeholder release checklist with R01–R09, E01–E32, and the canonical V2.3 M01–M21 module acceptance requirements explicitly dispositioned. The direct-coupling adjustment is documented in this report; no execution-plan log is included in the task commit.
- Deliberately untouched shared commands: `InstallCommand`, `VerifySuperadminCommand`, `BindRoleCommand`, `SeedDemoCommand`; no production/snapshot install behavior changed.

## Actual gate results

| Verification | Result |
|---|---|
| Target `V27IamMigrationTest.php` | PASS, 7 tests / 21 assertions (final run) |
| Changed PHP `pint --test` | PASS, 13 files |
| Changed PHP `phpstan analyse --no-progress` | PASS, `[OK] No errors` |
| `php artisan capability:audit` | PASS, `Capability audit OK.` Existing warnings: 47 routes lack negative-test manifest entries. |
| `php artisan arch:test` | PASS, scanned 873 module PHP files, `Module boundaries OK.` Seven non-blocking dynamic-table/owner warnings remain (three refer to dynamic table scans in this slice). |
| `DB_CONNECTION=sqlite DB_DATABASE=:memory: APP_ENV=testing php artisan iam:migrate-v27 --dry-run` | PASS; empty in-memory DB reports all 11 IAM schema tables missing, `MISSING_AUTHORITY_MAP`, `mutation_enabled=false`, zero row counts, no writes. Synthetic only; not a representative source DB. |
| `php artisan iam:migrate-v27 --help` | PASS; exact output confirms `--apply` description: `Request migration apply; currently always blocked`. |
| `node deploy/scripts/openapi-lint.mjs` | PASS, 331 paths / 423 operations / OpenAPI 3.1.0. |
| Redocly OpenAPI validation | PASS with 5 pre-existing schema warnings (3 missing required NoticeAudiencePreview properties; 2 public health operations lack 4XX). No contract changed in this slice. |
| `hrms:install --help`, `iam:sync-catalog --dry-run` | NOT RUN. Install path wasn't changed; no shared DB command run. |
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
