# Task 2 · UI permission administration and publication

Date: 2026-12-06, Asia/Singapore. Baseline: `6f030ff8` (contains approved `c9cefc4b`).
Environment: isolated worktree, PHP 8.4.28, PHPUnit 12.5.45, Laravel 13.43.0, SQLite `:memory:`; Vue/Element Plus Vitest jsdom. These are affected synthetic tests, **not** the Task 7 real MySQL/browser acceptance.

## Changes covered

Known-node UI candidate/configuration CRUD, nullable metadata overrides, exact pair source/owner checks, read-only impact preview, COMPANY read and dual read+bind guards, role-name privacy, destructive fingerprint recheck, exact role revocation with stable survivor rows/versioned audit, recovery-control blockers, pause round-trip/copy filtering, source retirement/restoration and no-change sync. Directory entry templates and `ui_nodes` are Task 3; page-list UI, cascade tree, final seed coverage and real acceptance follow in Tasks 4–7.

## Executed checks

| Check | Result | Evidence |
|---|---|---|
| Nine affected backend files, including page UI API/schema/sync, role UI/auth/concurrency, catalog sync, page admin, install | **PASS** — 135 tests / 2,268 assertions, exit 0 | [PHPUnit](affected-phpunit.log) |
| Scoped PHPStan, nine changed production classes + three changed behavior tests | **PASS** — no errors, exit 0 | [Analysis](phpstan-scoped.log) |
| `vendor/bin/pint --dirty --format agent` | **PASS**, exit 0 | [Pint](pint.log) |
| Related frontend Vitest, role drawer/roles/pages/session/navigation | **PASS** — 95 tests / 5 files, exit 0 | [Vitest](vitest.log) |
| HTTP frontend Vite build | **PASS**, exit 0; existing large-chunk warning | [Build summary](frontend-build-summary.log) |
| `pnpm ui-permissions:check` | **PASS** — 120 rows, exit 0 | [Manifest](ui-manifest-check.log) |
| OpenAPI generation + current artifact check + lint | **PASS**, exit 0, 348 paths / 447 operations | [Lint](openapi-lint.log), [Current artifact](openapi-check.log) |
| OpenAPI validation | **PASS**, exit 0, 16 existing non-Task2 warnings | [Validation](openapi-validation.log) |
| Frontend typecheck and forced generated ESLint | **PASS**, exit 0 | [Typecheck](typecheck.log), [ESLint empty-success log](generated-eslint.log) |
| Additional existing page projection/catalog/ADR regressions | **PASS**, 15 tests / 132 assertions | [Regression](projection-regression.log) |
| `capability:audit` | **PASS**, exit 0; baseline negative-manifest warnings remain | Full output retained locally |
| `arch:test` | **FAIL**, exit 1; existing Workflow `PayrollApprovalWorkflowService.php:159` imports PayrollRun model | [Current output](arch-test.log) |
| Full configured PHPStan and full frontend lint | **FAIL** baseline, six diagnostics / 0 lint errors + 534 warnings; not attributed to scoped PASS | [PHPStan](phpstan-full.log), [Lint summary](frontend-lint-summary.log) |
| Real MySQL 8.4 + Laravel HTTP + Playwright | **NOT RUN** for Task 2 — required Task 7 | No fixture/mock outcome is promoted to acceptance |

## TDD evidence

- [Source lifecycle RED](ui-source-lifecycle-red.log) → [GREEN](ui-source-lifecycle-green.log), including no-op API, draft owner candidates, exact source revoke, restoration pending and recovery block.
- [Survivor identity RED](exact-revocation-red.log) → [Role/revoke GREEN](role-revocation-green.log). Minimal canonical UI diff preserves unrelated IDs/timestamps/pages/grants/users.
- [Recovery source API blocker RED](recovery-source-blocker-red.log) → [GREEN](recovery-source-blocker-green.log).
- Metadata, preview, contract and role provenance/pause/forgery initial RED logs remain scratch inputs. Final affected command covers all resulting regressions.

## Commands

Run backend commands from `backend`, with the bundled PHP and a synthetic test APP_KEY (not an installation secret):

```bash
APP_KEY='base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/IAM/V27PageUiPermissionApiTest.php tests/Feature/IAM/V27FrontendUiPermissionSchemaTest.php tests/Feature/IAM/V27FrontendUiPermissionCatalogSyncTest.php tests/Feature/IAM/RoleUiPermissionAuthorizationApiTest.php tests/Feature/IAM/V27CatalogSyncTest.php tests/Feature/IAM/RoleAuthorizationApiTest.php tests/Feature/IAM/RoleAuthorizationConcurrencyTest.php tests/Feature/IAM/V27PageAdminApiTest.php tests/Feature/Install/InstallCommandTest.php
../.tools/php/php.exe vendor/bin/pint --dirty --format agent
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --memory-limit=1G --no-progress app/Modules/IAM/Services/PageUiPermissionService.php app/Modules/IAM/Services/PageAdminService.php app/Modules/IAM/Services/RolePageService.php app/Modules/IAM/Services/RoleAuthorizationService.php app/Modules/IAM/Authorization/PageCatalogRepository.php app/Modules/IAM/Console/Commands/SyncCatalogCommand.php app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php app/Modules/IAM/Http/Controllers/PermissionAdminController.php app/Modules/IAM/Models/IamUiPermission.php tests/Feature/IAM/V27PageUiPermissionApiTest.php tests/Feature/IAM/V27FrontendUiPermissionCatalogSyncTest.php tests/Feature/IAM/RoleUiPermissionAuthorizationApiTest.php
```

From root, pnpm was invoked through the bundled Node executable and bundled pnpm script:

```bash
pnpm openapi:generate
pnpm openapi:check
pnpm openapi:lint
pnpm openapi:validate
pnpm ui-permissions:check
pnpm typecheck
pnpm --dir frontend exec eslint --no-ignore src/generated/api.ts --max-warnings 0
pnpm --dir frontend exec vitest run tests/unit/v27RoleAuthorizationDrawer.spec.ts tests/unit/systemRolesPage.spec.ts tests/unit/systemPagesPage.spec.ts tests/unit/sessionPageGuard.spec.ts tests/unit/navigation.spec.ts
VITE_API_MODE=http pnpm --dir frontend run build
```

No production container/database/session, user data, environment credentials or dependencies are part of these tests or this commit. The local file paths in captured logs have been replaced with `[isolated-worktree]`.
