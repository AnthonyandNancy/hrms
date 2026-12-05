# V2.7 page and permission remediation evidence

Status date: 2026-12-05 (Asia/Singapore). Task 0 worktree:
`codex/v27-page-permission-remediation` at
`D:\code\ai\factoryHR\.worktrees\v27-page-permission-remediation`.

Approval provenance is the original user directive, verbatim:

> 请在 D:/code/ai/factoryHR 执行 V2.7「页面与权限」修订。本指令即为实施确认。以本地提交 c9cefc4b 或包含它的后续提交为基线，按 Superpowers 的 executing-plans 流程从 Task 0 执行到 Task 7。

Session-sampled timestamp: `2026-12-05T22:31:29+08:00[Asia/Singapore]`.
The directive confirms implementation for Tasks 0–7 and supersedes the plan's prior
“待产品确认” status; it is not a record of separate organizational sign-offs.
This implementer's scope remains Task 0 documentation/evidence only.

Baseline audit commit: `6bf2dd35243d5fdcbf76cc517b2dac001fa88917`.
Task 0 started at `c9cefc4bf9da20171c7c49269155c6200a9581f1`.
Relative to the audit baseline, the only changed permission-source material before
Task 0 is the V2.7 plan, gap report and menu-seed candidate evidence; no backend IAM,
route, frontend authorization, generated permission or OpenAPI source files changed.

## Baseline checks

The following results are the already-run Task 0 baseline. Exit codes are recorded
from the corresponding `.superpowers/sdd/task-0-baseline-*.exit` files where present;
command output is in the matching `.log` file. Commands are repository-root commands
unless a `backend/` working directory is stated.

The focused backend PHPUnit command was run from `backend/` with this exact
synthetic-key invocation:

```bash
APP_KEY='base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' /d/code/ai/factoryHR/.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'RoleUiPermissionAuthorizationApiTest|RoleAuthorizationApiTest|RoleAuthorizationConcurrencyTest|V27RoleAdminApiTest|V27PageUiPermissionApiTest|V27FrontendUiPermissionCatalogSyncTest|V27FrontendUiPermissionSchemaTest|V27FrontendUiPermissionProjectionTest|V27PermissionProjectionTest|PageCatalogApiTest|InstallCommandTest|V27UserRoleBindingApiTest|V27FrontendBusinessPermissionAdrTest'
```

| Check | Command and result | Evidence |
|---|---|---|
| Focused backend PHPUnit | Exact command above — **PASS**, exit 0, 156 tests / 1,397 assertions. | `.superpowers/sdd/task-0-baseline-phpunit.log` / `.exit` |
| Full configured PHPStan | `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress` — **FAIL**, exit 1, six existing diagnostics across the configured analysis scope. | `.superpowers/sdd/task-0-baseline-phpstan-full.log` / `.exit` |
| Pint | `cd backend && ../.tools/php/php.exe vendor/bin/pint --test` — **PASS**, exit 0, 1,665 files. | `.superpowers/sdd/task-0-baseline-pint.log` / `.exit` |
| Capability audit | `cd backend && ../.tools/php/php.exe artisan capability:audit` — **PASS**, exit 0; the output still warns about missing negative-test manifest entries for 49 routes. | `.superpowers/sdd/task-0-baseline-capability.log` / `.exit` |
| Architecture audit | `cd backend && ../.tools/php/php.exe artisan arch:test` — **FAIL**, exit 1. It scanned 896 module PHP files and reports one existing violation: `Workflow/Services/PayrollApprovalWorkflowService.php:159` imports `App\\Modules\\Payroll\\Models\\PayrollRun` across the module boundary. Seven dynamic-table warnings are non-blocking. | `.superpowers/sdd/task-0-baseline-arch.log` / `.exit` |
| Frontend Vitest baseline | `pnpm --dir frontend exec vitest run tests/unit/v27RoleAuthorizationDrawer.spec.ts tests/unit/systemRolesPage.spec.ts tests/unit/systemPagesPage.spec.ts tests/unit/systemPagePermissionWorkspace.spec.ts tests/unit/systemPermissionsPage.spec.ts tests/unit/sessionPageGuard.spec.ts tests/unit/navigation.spec.ts tests/unit/v27UserRoleBindings.spec.ts` — **PASS**, exit 0, 116 tests / 8 test files (synthetic/jsdom). | `.superpowers/sdd/task-0-baseline-vitest.log` / `.exit` |
| Frontend typecheck | `pnpm typecheck` — **PASS**, exit 0. | `.superpowers/sdd/task-0-baseline-typecheck.log` / `.exit` |
| Frontend lint | `pnpm lint` — **FAIL**, exit 1, 0 errors and 534 existing warnings (`vue/html-indent`); the command enforces a zero-warning limit. | `.superpowers/sdd/task-0-baseline-lint.log` / `.exit` |
| Frontend build | `env VITE_API_MODE=http pnpm --dir frontend run build` — **PASS**, exit 0; Vite completed, with a chunk-size warning for the 1,261 kB main chunk. | `.superpowers/sdd/task-0-baseline-build.log` / `.exit` |
| OpenAPI lint | `node deploy/scripts/openapi-lint.mjs` — **PASS**, exit 0, 348 paths / 447 operations / OpenAPI 3.1.0. | `.superpowers/sdd/task-0-baseline-openapi-lint.log` / `.exit` |
| OpenAPI validation | `pnpm openapi:validate` — **PASS**, exit 0; document valid with 16 existing warnings: 11 missing 2XX responses, 2 missing 4XX responses and 3 undefined required schema properties. | `.superpowers/sdd/task-0-baseline-openapi-validate.log` / `.exit` |
| Generated OpenAPI check | `pnpm openapi:check` — **PASS**, exit 0; generated `frontend/src/generated/api.ts` is current. | `.superpowers/sdd/task-0-baseline-openapi-check.log` / `.exit` |
| Action manifest check | `pnpm actions:check` — **PASS**, exit 0; 38 registered pages, 207 page actions, 49 service actions, 0 owned capability gaps. | `.superpowers/sdd/task-0-baseline-actions-check.log` / `.exit` |
| UI business-permission check | `pnpm ui-permissions:check` — **PASS**, exit 0; 120 rows, source hash `7d68c2b71b334db0462d19abe098120d98e68ef232f325ca0d9f76ed4f0fbfb0`, SQL hash `95ef236a142e1909ea70ac100a59c5116afbbc1c3f98bc64fa873bcdfa43f771`. | `.superpowers/sdd/task-0-baseline-ui-permissions-check.log` / `.exit` |
| UI business-permission generator/auditor tests | `node --test scripts/tests/generate_ui_business_permission_manifest.test.mjs scripts/tests/audit_ui_business_permission_manifest.test.mjs` — **PASS**, exit 0; 19 tests, no failures/skips, including stale artifact, altered SQL hash, exact consumer-pair, PHP parse and idempotent-generation checks. The runner supplies the repository PHP via `PHP_BINARY`. | `.superpowers/sdd/task-0-baseline-generator-tests.log` / `.exit` |
| Page component check | `pnpm page-components:check` — **PASS**, exit 0; 38/38 mapped and no failures. | `.superpowers/sdd/task-0-baseline-page-components-check.log` / `.exit` |
| Page model check | `pnpm page-model:check` — **PASS**, exit 0; `ok: true`, no failures. | `.superpowers/sdd/task-0-baseline-page-model-check.log` / `.exit` |
| UI primitive check | `pnpm ui-primitives:check` — **PASS**, exit 0; 216 Vue files scanned, no failures. | `.superpowers/sdd/task-0-baseline-ui-primitives-check.log` / `.exit` |
| Route coverage | `node scripts/audit_route_coverage.mjs --require-mature` — **PASS**, exit 0; no failures, but reports 50 membership-drift entries in release mode. | `.superpowers/sdd/task-0-baseline-route-coverage.log` / `.exit` |

The contract command transcript file contains the capture timestamp only. The
individual contract command outputs above were observed during the same baseline run
and are summarized here without claiming that their stdout was persisted in that
transcript. The required UI business-permission generator/auditor command was run and
is recorded above; no required generator/auditor command is known to be unexecuted.

## PHPStan baseline diagnostics

The six PHPStan diagnostics are:

1. `app/Modules/Platform/Demo/Services/DemoSeeder.php:203` — `DemoSeeder::csvLine()` is unused (`method.unused`).
2. `app/Modules/Talent/Services/EloquentRecruitmentFunnelDirectory.php:44` — undefined property `CandidateApplication::$aggregate` (`property.notFound`).
3. `app/Modules/Talent/Services/EloquentRecruitmentFunnelDirectory.php:45` — undefined property `CandidateApplication::$org_unit_id` (`property.notFound`).
4. `app/Modules/Time/Services/TravelService.php:653` — `$employmentScope` has no iterable value type (`missingType.iterableValue`).
5. `app/Modules/Time/Services/TravelService.php:653` — `$filters` has no iterable value type (`missingType.iterableValue`).
6. `app/Modules/Time/Services/TravelService.php:653` — `$managedEmploymentIds` has no iterable value type (`missingType.iterableValue`).

These diagnostics are recorded as baseline FAIL evidence. Task 0 does not change them.

## Negative-test and closure status

`capability:audit` exits 0 but reports 49 routes without negative-test manifest entries,
including the page UI-permission routes. That warning is recorded as a warning, not
silently promoted to a separate PASS claim. The plan requires the affected negative
coverage and real closed-loop evidence to be rechecked during implementation.

Real HTTP + MySQL 8.4 publication/role-lock evidence, real Playwright role-tree and
session-projection evidence, and the post-fix `arch:test` rerun are **NOT RUN** in Task
0. The full `gate:all`, full repository PHPUnit suite and full frontend unit suite are
also **NOT RUN** as Task 0 closure checks. No Task 0 result is production evidence.

## Task 2 implementation evidence

The UI permission CRUD/publication, exact role revocation, source lifecycle and paused-selection fixes are recorded in [Task 2 evidence](task-2/README.md). Its affected verification is synthetic and separate from the required Task 7 real MySQL 8.4 / HTTP / browser acceptance.

## Task 0 scope and follow-up

Task 0 only records the accepted ADR, UI rules and baseline. Tasks 1–7 remain to be
implemented under the plan. Before closing V2.7, re-run the affected checks after the
role/page fixes, remove the existing Workflow → Payroll architecture violation, address
PHPStan diagnostics, add the required negative-test coverage and execute the real
HTTP/MySQL/browser loops. Record each result as PASS, FAIL or NOT RUN from command
output.
