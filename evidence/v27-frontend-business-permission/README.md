# V2.7 frontend business permission evidence

Status date: 2026-12-05 (Asia/Singapore). Implementation branch/worktree:
`codex/v27-frontend-business-permission-exec` at
`D:\code\ai\factoryHR\.worktrees\v27-frontend-business-permission-exec`.

## Real isolated MySQL 8.4 closure — PASS

Run: `3228355d33e74f974bb3f4cb`.

- Command: `PHP_BIN=... .\scripts/v27_mysql84_evidence.sh --suite V27IamIntegration` from Git Bash.
- Server: MySQL **8.4.13**, session **+00:00**, isolation **REPEATABLE-READ**.
- Empty run-scoped schema before migrations; app account denied `factoryhr`; run-scoped observer
  SELECT grants only (no PROCESS); fresh and existing database gates behaved fail-closed.
- Exact strict JUnit identity gate: **36 tests / 629 assertions / 0 failures / 0 errors /
  0 skipped / 0 incomplete**, exit 0.
- Includes the new real HTTP test
  `Tests\Integration\IAM\MySql84FrontendBusinessPermissionTest::test_page_operation_projects_its_owner_page_without_sibling_grants`.
- Observed lock markers: 8 role PRIMARY waits, 4 catalog guard waits, 2 revision waits.
- Cleanup PASS: containers, network, volume and runner image were verified/removed by run-scoped ownership.
- Artifacts: `evidence/v27-iam-mysql84/3228355d33e74f974bb3f4cb/` — `summary.txt`,
  `test-results.txt`, `mysql-preflight.txt`, `observer-preflight.txt`, `git-provenance.txt`,
  `source-hashes.txt` and `cleanup.log`.

## Installation / lifecycle closure — PASS

- `Tests\Feature\Install\InstallCommandTest`: **8/8, 87 assertions**.
- Includes `test_install_presets_allow_ordinary_accounts_to_complete_the_first_hire`, which
  installs into an empty schema, assigns `ONBOARDING_CLERK` and an assigned-case `HR_ADMIN`,
  submits and approves the first hire and probation hire, creates a probation confirmation, and
  approves it so the synthetic employment becomes `ACTIVE`.
- Root-cause regression: `AssignedApprovalNode` now recognizes
  `lifecycle.probation_confirm` HR_ADMIN approval nodes. ADR-0046 was amended accordingly.
  A focused unit test (`tests/Unit/Workflow/AssignedApprovalNodeTest.php`, **3/3**) was written
  red-first and failed for the missing template before the fix.
- Focused Workflow/Lifecycle checks: `V27RoleAssigneeTest` + `AssignedApprovalNodeTest`
  **16/16, 41 assertions**; `IamAssigneeDirectoryTest` **1/1, 3 assertions**;
  `OnboardingCaseCommandTest` + `LifecycleCaseListTest` + `IamAssigneeDirectoryTest`
  **8/8, 71 assertions**.
- IAM module suite after the PHPStan test-hygiene fixes: **403/403, 6,956 assertions**
  (the combined affected run with install/workflow/lifecycle is **435/435, 7,155 assertions**).
- IAM projection focused: `V27PermissionProjectionTest` + `V27FrontendUiPermissionProjectionTest`
  **30/30, 224 assertions**. The existing projection action list was updated for the new
  compiled `system.pages.ui-permissions.manage` action.

## Real browser closure — NOT RUN

The browser spec
`frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts` is present and
lint/typecheck clean, but the full real-browser closed loop was **NOT RUN** after the user
scoped this turn to module tests. No browser PASS is claimed. The uncovered items are:

- REAL browser role-grant save and projection refresh;
- REAL business page with one visible operation and hidden sibling controls;
- REAL successful user-role assignment;
- REAL SoD warning/confirmation and accepted-risk audit;
- REAL controlled server-failure Element Plus Toast.

The HTTP part of this loop is covered by the passing isolated MySQL test above. A future run
must use the real browser and must not mock IAM projection or assignment writes.

## Module-level verification (fresh unless marked)

| Check | Result | Evidence / scope |
|---|---|---|
| IAM / Permission PHPUnit group: `RoleUiPermissionAuthorizationApiTest`, `V27FrontendUiPermissionProjectionTest`, `V27FrontendUiPermissionSchemaTest`, `V27PageUiPermissionApiTest`, `V27FrontendUiPermissionCatalogSyncTest` | **PASS — 30/30, 188 assertions** | Fresh default SQLite runner, PHP 8.4, repository PHP binary. |
| Frontend UI permission/role binding/day feedback group: 6 Vitest specs | **PASS — 80/80** | Fresh `vitest run`; includes `roleUiPermissionSelection`, `v27UserRoleBindings`, `systemUsersPage`, `systemRolesPage`, `uiPermissionGate`, `sessionUiPermission`. |
| UI catalog generator/auditor fixtures | **PASS — 19/19** | `node --test` generator and audit tests. |
| Contract/product checks | **PASS** | `ui-permissions:check` (120 rows), `actions:check` (38 pages / 207 actions / 0 owned capability gaps), `page-components:check`, `page-model:check`, `openapi:lint` (348 paths / 447 operations), `openapi:validate` (valid; 16 existing warnings), `openapi:check`, `ui-primitives:check`. |
| Frontend typecheck / changed-file lint | **PASS** | `pnpm typecheck`; targeted ESLint with 0 warnings across the changed IAM pages/drawers and six focused specs; `RoleAuthorizationDrawer.vue` was fixed after full lint dated its 22 template warnings to `3df48466`. |
| Repository-wide frontend lint | **FAIL (baseline elsewhere)** | Fresh `pnpm lint`: 0 errors, 556 warnings before the IAM template fix; 534 remain in unrelated legacy pages, all auto-fixable `vue/html-indent`. The changed IAM lint target is now clean. |
| Scoped PHP Pint | **PASS** | `pint --test` on every changed PHP file (15 files). |
| JUnit verifier self-test | **PASS** | Exact 36 identities, XML rejection and 13 strict transport cases. |
| Changed PHP syntax | **PASS** | `php -l` on changed fixture/test paths. |

## Known FAIL / NOT RUN / baseline risk

- **PHPStan: 7 baseline diagnostics remain.** A fresh repository-wide run reports 7 errors in
  unrelated Organization/Platform/Talent/Time files. The scoped run over every changed V2.7
  test/fixture/domain path is **PASS — 0 errors**. This also corrected the earlier handoff's
  incomplete "7 total" claim, which had not accounted for 13 new test/fixture diagnostics.
- **Architecture audit: FAIL (baseline)** — fresh `arch:test` scanned 896 module files; zero new
  violations, with the same single pre-existing violation:
  `Workflow/Services/PayrollApprovalWorkflowService.php:159` imports
  `App\Modules\Payroll\Models\PayrollRun` instead of a Contracts boundary. It was not
  changed to manufacture a green result. Seven dynamic-table warnings are non-blocking.
- **Capability audit: OK, with manifest warning** — the two UI catalog routes are capability
  guarded, but the audit reports no negative-test manifest entry for them; their behavior tests
  live in `V27PageUiPermissionApiTest`.
- **Full repository PHPUnit: NOT RUN** in this scoped turn. Earlier broad runs were not used as
  current PASS evidence.
- **Full frontend unit suite: NOT RUN** in this scoped turn.
- **Frontend production build: PASS** — `VITE_API_MODE=http pnpm run build` (`vue-tsc -b && vite build`, 2,337 modules transformed, exit 0).
- **Full `gate:all`: NOT RUN**. No full-matrix PASS is claimed.
- **Real browser closure: NOT RUN** as described above.

## Implemented verification fixes

- `SeedRolePresetsCommand` transaction now receives and acquires the catalog publication lock;
  malformed closure variable state was caught red-first and fixed.
- `RolePageAssignmentCatalog` return PHPDoc now matches its actual list shape.
- `RoleAuthorizationService` UI grant checks now use typed list annotations and native collection
  mapping; no second writer/evaluator was introduced.
- `PageUiPermissionService` no longer carries a write-only clock dependency.
- `MySql84CatalogPublicationRaceTest` now clears/restores `iam_ui_permissions` before deleting
  `iam_pages`, preserving the real foreign key rather than weakening the schema.
- `UserRoleDrawer` SoD confirmation now uses the shared `FormDialog`; the unit harness was extended
  to exercise that shared primitive.
- `verify_junit.php` / `v27-iam-expected-tests.json` / evidence runner were moved from the former
  35-identity hardcode to exact **36** identities and validated by the self-test.

## Safety / boundary

- All tests and fixtures used synthetic identifiers and synthetic credentials.
- No payroll algorithm, workflow/approval state machine, money handling, employee-account
  relationship or business algorithm was changed.
- No push, merge or pull request was performed.
- The successful isolated run is not production or full-stack deployment evidence.
