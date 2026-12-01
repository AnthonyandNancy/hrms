# V2.7 Step 8 Round-2 Fix Report

## Status

- COMPLETE for the requested Step 8 remediation scope.
- Plan adjustment: `### Adjustment 15c — Step 8 preview parity, orphan versioning and persistent page-action relations`.
- Scope stayed within the approved Step 8 direct-coupled files. No Step 9 role-lifecycle, Step 10 user-role UI, business-algorithm or payroll changes were made.
- Full `gate:all` and Playwright were **NOT RUN** as instructed.

## Delivered behavior

1. `POST /v1/system/authorization/preview-change`
   - Kept the route-level `iam.permission.read` guard.
   - Added controller-level `Authorizer::permits()` checks using the authenticated principal and company business date.
   - `PAGE` requires `iam.page.read`, plus `iam.permission.read` when actions/read relations are proposed.
   - `PERMISSION` requires `iam.permission.read`; `ROLE` accepts `iam.role.read` or `iam.role.manage`; `USER` requires `iam.user.read`.
   - Added a four-change-type negative test proving an allowing route gate cannot bypass the secondary check.

2. ROLE preview parity
   - Proposed pages are checked against the existing assignable/published page catalogue; non-assignable or unpublished pages become `UNKNOWN_PAGE_CODE` blockers.
   - Proposed grant lists pass through `AdminProtectionGuard::assertRoleGrantListAllowed`; guard validation/escalation exceptions become blockers.
   - `PageActionCatalog::pagesForCapability()` enforces that action capabilities belong to a selected page; service-only capabilities remain permitted.
   - Preserves `anchor_mode`, `anchor_key` and validity fields during preview normalization.

3. PERMISSION preview
   - Returns `diff.metadata` for `name_zh`, `module_code` and `description_zh`.
   - Uses the same `PermissionAdminService` immutable-field source as writes; proposed and top-level `code/resource/actions/anchor_types/field_profile_max/risk/registry_ref` fields produce `CAPABILITY_IDENTITY_IMMUTABLE` blockers.
   - Preview remains read-only.

4. USER preview
   - Added role ACTIVE/expiry checks and assignment-window validation.
   - Resolves BINDING anchors and reuses `AdminProtectionGuard::assertRoleAssignmentWithinActorCeiling` for actor-ceiling parity.
   - Reuses last-super-admin guard checks and `SodRules`; reports `SOD_RISK_NOT_ACKNOWLEDGED` unless acknowledged.
   - No authorization evaluator was duplicated.

5. Orphan cleanup
   - `PagePermissionService::removeOrphans()` now locks the actually deleted role capability rows, locks each affected role, increments `roles.version`, updates `updated_at`, then deletes grants and rebuilds currently effective users in the same transaction.
   - Regression proves a stale role `expected_version` returns 409 and cannot restore the cleaned grant.

6. Page-action persistence
   - `PageAdminService::publish()` materializes compiled actions only for an unconfigured version-1 page with no action rows.
   - `SyncCatalogCommand` only creates compiled actions for the same first-materialization condition; configured pages keep their current relation set, including rows in RETIRED state.
   - Regressions prove page replace → disable/publish and page replace → catalog sync do not restore removed actions.
   - Updated the existing catalog-sync preservation test to reflect that once any action row exists, missing compiled actions are intentionally not backfilled.

7. Effective affected-user counting
   - `PagePermissionService::removalImpact()` now counts only `user_roles` rows with `state=ACTIVE`, `revoked_at IS NULL`, `valid_from <= now`, and `valid_to > now OR NULL`.

8. Tooling
   - Replaced generic `collect()` calls in `V27PagePermissionApiTest` with explicit typed loops/helper checks.
   - The user-specified PHPStan command reports 0 errors.

## TDD / RED evidence

Observed failing tests before each fix (representative):

- Secondary preview authorization: expected 403, received 200.
- ROLE parity: assignable/unpublished/action-page/ceiling blocker assertions failed.
- PERMISSION metadata: `diff.metadata` undefined; later top-level identity blocker count was 6 instead of 7.
- USER parity: inactive/window/anchor/SOD/last-admin/ceiling blocker assertions failed.
- Orphan cleanup: role version remained 1 instead of expected 2; stale save did not reach 409.
- Publish preservation: republish restored `attendance.shift.create`.
- Sync preservation: second sync restored `attendance.shift.create`.
- Effective users: `affected_user_count` was 5 instead of 1.
- PHPStan: 4 generic `collect()` errors, then 0 after the typed fixes.

## Final verification evidence

Run from `backend/` unless noted.

```text
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit \
  tests/Feature/IAM/V27PagePermissionApiTest.php \
  tests/Feature/IAM/V27PermissionAdminApiTest.php \
  tests/Feature/IAM/V27PageAdminApiTest.php \
  tests/Feature/IAM/V27CatalogSyncTest.php \
  tests/Unit/Authorization/V27CapabilityCatalogTest.php
OK (80 tests, 2215 assertions)

../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Contract
OK (78 tests, 19040 assertions)
OpenApiSchemaContractTest: 0 success-schema violations across 423 operations
OpenApiSchemaContractTest: 0 error-set violations across 423 operations
OpenApiSchemaContractTest: 0 capability violations across 423 operations

../.tools/php/php.exe artisan capability:audit
Capability audit OK. (exit 0)

../.tools/php/php.exe artisan arch:test
Module boundaries OK. Scanned 865 module PHP files; 4 non-blocking pre-existing warnings.

pnpm actions:check   # repository root
actions:check OK (37 registered pages, 150 page actions, 92 service actions,
92 explicit write gaps, 8 owned capability gaps, 1 public write exception)

node deploy/scripts/openapi-lint.mjs   # repository root
openapi-lint: OK (331 paths, 423 operations, 3.1.0)

pnpm openapi:validate   # repository root
docs/openapi/openapi.yaml: validated ... You have 8 warnings. (exit 0)

pnpm openapi:check   # repository root
frontend/src/generated/api.ts is current

../.tools/php/php.exe vendor/bin/pint --test <changed production and test files>
PASS (10 files)

../.tools/php/php.exe vendor/bin/phpstan analyse --no-progress \
  tests/Feature/IAM/V27PagePermissionApiTest.php \
  tests/Feature/IAM/V27PermissionAdminApiTest.php
[OK] No errors

../.tools/php/php.exe vendor/bin/phpstan analyse --no-progress \
  <changed production and test files>
[OK] No errors

git diff --check
PASS (no whitespace errors)
```

## Concerns / limits

- `gate:all` and Playwright are **NOT RUN** per explicit scope.
- OpenAPI validation retains 8 pre-existing warnings (NoticeAudiencePreview required properties and health/retired-menu response rules); validation exits 0 and no new errors were introduced.
- `arch:test` retains 4 pre-existing dynamic-table warnings and reports module boundaries OK.
- The changed `V27CatalogSyncTest` expectation is intentional under Adjustment 15c: once any page action row exists, sync preserves the administrator-owned relation set instead of backfilling missing compiled actions.

## Files changed

- `backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php`
- `backend/app/Modules/IAM/Services/PagePermissionService.php`
- `backend/app/Modules/IAM/Services/PermissionAdminService.php`
- `backend/app/Modules/IAM/Services/PageAdminService.php`
- `backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php`
- `backend/tests/Feature/IAM/V27PagePermissionApiTest.php`
- `backend/tests/Feature/IAM/V27PageAdminApiTest.php`
- `backend/tests/Feature/IAM/V27CatalogSyncTest.php`
- `docs/superpowers/plans/2026-11-30-v27-iam-permission-remediation-implementation-plan.md`

No OpenAPI intent changes and no unrelated generated artifacts were modified.
