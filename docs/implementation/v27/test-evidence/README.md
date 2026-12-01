# V2.7 Step 16 migration evidence (partial slice)

## Verdict

**Step 16 overall: BLOCKED / incomplete.** This delivery implements only a read-only inventory command and owner-scoped reference readers. It does **not** implement IAM migration writes, a backup/restore package, role or capability transformation, catalog/session cutover, business reconciliation, or rollback. `iam:migrate-v27 --apply` is deliberately hard-disabled even when operator confirmation options are supplied. Never enable it by changing configuration or by treating candidate CSV rows as approval.

**Production/real database apply: NOT RUN (explicitly prohibited).** No shared, staging, or production database migration or backup was executed. PHPUnit uses only its configured in-memory SQLite connection (`DB_CONNECTION=sqlite`, `DB_DATABASE=:memory:`). No before/after counts below represent any real deployment database.

## Review follow-up

- E02/E31/E32 labels were corrected per the review-provided requirements: E02 repeat install/catalog sync idempotency; E31 real multi-size browser measurement of the four IAM entries; E32 negative legacy API/CLI/Web/fabricated-page bypass tests. All remain `NOT RUN`.
- The cited `03_逐模块施工计划_全系统闭环验收.md` is absent and untracked in this checkout (verified with `git ls-files` and worktree search). Exact requirement text was not directly verified there. E31 widths and layout dimensions cross-check the current V2.7 implementation plan. Do not treat this as a PASS.
- Review RED: `test_catalog_template_code_without_installed_role_is_unresolved_not_a_mapping`, `test_installed_current_role_with_unapproved_legacy_mapping_is_review_required`, `test_workflow_reader_preserves_raw_whitespace_in_role_codes`, `test_lifecycle_reader_reports_lifecycle_owned_case_snapshot_references` (2 errors + 2 failures before fix). Review GREEN: full target file 11 tests / 39 assertions PASS.
- Workflow reader reads only Workflow-owned template/node tables. Lifecycle reader emits snapshot refs for Lifecycle-owned `cases.template_snapshot_json`. Readers preserve raw role strings and flag canonical syntax. `unknown_role_references` and `unresolved_role_mappings` are distinct; every role candidate still needs exact approved mapping. Current counts: role map entries 14 `REVIEW_REQUIRED`, **0 approved role entries**, capability map entries 207 `REVIEW_REQUIRED`, **0 approved capability entries**.

## Repository baseline and inputs

- Required worktree branch baseline: `2c1cf152372f057993ddc21813b987c94aa6c700` (`v27-step16-migration`).
- Verification date: 2026-12-01, Asia/Singapore; fixed by task context.
- There is **no authoritative Step 3 `migration-map.csv`** in the baseline branch. The file created for this delivery is a populated evidence inventory: identity/resource/capability candidates are `REVIEW_REQUIRED`, not approved migration instructions. This is intentional: no old-to-new permission equivalence is inferred from names or current source code.
- IAM source-of-truth inspected: `CapabilityCatalog`, `RegisteredResourceCatalog`, generated `registeredResources.generated.php`, and `RoleTemplateCatalog`. The source has 207 capability definitions, 37 pages, 186 service API entries, 92 service action entries, and 14 role templates. Those are repository-code counts, not observations from an installed database.
- Owner-specific R06 readers inspect Workflow-owned (`workflow_templates.definition_json`, `workflow_template_nodes.assignee_rule_json`), Lifecycle-owned (`cases.template_snapshot_json`, `onboarding_checklist_templates.assignee_role`, `lifecycle_tasks.assignee_role`) and Engagement-owned (`notices.audience_json`) sources through their module contracts. The Workflow reader does not access Lifecycle-owned `cases`. Raw role strings are preserved. Unknown/noncanonical values are blocking; exact code candidates matching an installed role or role template remain in `unresolved_role_mappings` with `REVIEW_REQUIRED` until an exact role mapping row is explicitly `APPROVED`. No template code or current installed role alone proves legacy equivalence. Lifecycle seed labels `HR`, `IT`, `PAYROLL` are not IAM role references: checked-in lifecycle code treats these as opaque assignee categories; historical non-seed role-like values remain unresolved.
- Current CSV status values are intentionally unapproved. The planner accepts only exact same-code rows separately marked `source_kind=CAPABILITY` or `source_kind=ROLE` and `status=APPROVED`; all capability, role, and reference candidate rows here are `REVIEW_REQUIRED` and have no authority to authorize apply.

## Executed checks

| Check | Result | Evidence / limitations |
| --- | --- | --- |
| RED: target PHPUnit before implementation | RED, 4 errors/4 tests | Initial fixture/schema mistakes were corrected. Re-run then failed for the intended missing feature: 3 `CommandNotFoundException: iam:migrate-v27`, 1 `BindingResolutionException: V27IamMigrationPlanner` missing. |
| GREEN: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27IamMigrationTest.php --colors=never` | PASS, 11 tests / 39 assertions (latest review run) | Ephemeral SQLite tests cover dry-run zero writes, unknown capability/missing approved mapping blocks, unknown and noncanonical role references, exact candidate status vs installed role, owner-side Lifecycle snapshot references, missing backup/reason rejects, and confirmed apply remains disabled/zero writes. |
| Pint changed PHP files | PASS, 13 files (latest run) | `vendor/bin/pint --test` for planner, command, feature test, 3 module contracts/readers, and 4 providers. |
| PHPStan changed PHP files | PASS | Targeted `phpstan analyse --no-progress <changed PHP paths>` — exit 0, `[OK] No errors`. |
| `DB_CONNECTION=sqlite DB_DATABASE=:memory: APP_ENV=testing ../.tools/php/php.exe artisan iam:migrate-v27 --dry-run` | PASS | Fresh in-memory SQLite database reports `status=BLOCKED`, all 11 required IAM tables absent, `MISSING_AUTHORITY_MAP`, zero existing row counts, `mutation_enabled=false`, then `dry-run complete; no database writes performed.` Exit 0. This is an empty synthetic DB, not a representative source copy. |
| `php artisan iam:migrate-v27 --help` | PASS | Registered command lists `--dry-run`, `--backup-confirmed`, `--apply`, `--reason`. Help does not imply apply support. |
| `capability:audit` | PASS with baseline warnings | Exit 0, final `Capability audit OK.` Existing warning: 47 routes have no negative-test manifest entry. |
| `arch:test` | PASS with non-blocking warnings | Latest exit 0, scanned 873 module PHP files; `Module boundaries OK.` Seven dynamic table/ownership warnings (3 IAM planner dynamic names; 1 Lifecycle dynamic `cases` name; 3 pre-existing Platform warnings). Workflow reader no longer queries Lifecycle-owned `cases`. |
| `node deploy/scripts/openapi-lint.mjs` | PASS | `openapi-lint: OK (331 paths, 423 operations, 3.1.0)`. No route or API contract changed. |
| `pnpm openapi:validate` | PASS with 5 warnings | Redocly validated the existing spec. Warnings: 3 undefined required `NoticeAudiencePreview` properties and 2 health operations lacking 4XX response. |
| `php artisan hrms:install --help`, `php artisan iam:sync-catalog --dry-run` | NOT RUN | No installation behavior changed; no persistent/shared DB command was run. |
| SQLite copy migration / R08 targeted acceptance and count/hash/financial reconciliation | NOT RUN | The only DB used was PHPUnit's per-test `:memory:` database; no representative backup copy exists in this task. |
| Production, staging, or shared DB `iam:migrate-v27 --apply` | **NOT RUN — forbidden** | Never invoked. |

## Read-only test assertions

The test suite measures rows in the same transient SQLite database before and after commands. The command/planner do not issue INSERT/UPDATE/DELETE or DDL; a confirmed `--apply` exits as BLOCKED. These synthetic test deltas are zero for tested IAM row counts. They are not R08 business-count evidence. No screenshot was captured (`NOT RUN`); CLI text and PHPUnit output are the test artifacts.

## Release blockers

1. Obtain and review the approved Step 3 legacy capability/page/role/menu crosswalk; replace candidate rows only after owner disposition and validation evidence.
2. Add protected backup capture, manifest and restore testing; require explicit fingerprint, migration-state, business-write freeze and queue/scheduler freeze evidence.
3. Implement reviewed transactional R04/R05 mapping and rebuild while preserving identities, employment links, historical actor references and audit rows; do not edit Step9B/10 shared command files in this slice.
4. Resolve and approve each unknown Workflow/Lifecycle/Notice historical reference; preserve frozen workflow snapshots and published notice recipient snapshots.
5. Implement catalog revision publication, authorization generation replay/cache invalidation/session revocation (R07), then separately rehearse on a disposable SQLite copy.
6. Complete R08 business rows and monetary-cent/hash reconciliation on that isolated copy and demonstrate rollback/restore plus R09 monitored recovery.
7. Re-run the release checklist, required static/architecture/contract gates, and integration evidence before any future apply design review.
