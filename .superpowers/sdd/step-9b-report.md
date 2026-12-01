# V2.7 Step 9B — Role lifecycle implementation report

## Status

**Backend/API partial committed; whole contract validation is BLOCKED by missing local npm tools.** This branch implements and tests the requested lifecycle behavior and synchronizes canonical OpenAPI plus IAM route/action resources. It does **not** claim the generated TypeScript API is current: `frontend/src/generated/api.ts` remains stale because `openapi-typescript` is not installed in this worktree. No dependencies were installed. Run `pnpm openapi:generate` / `pnpm openapi:check` after restoring dependencies before treating the API contract bundle as complete.

## Scope delivered

- Empty NORMAL role creation; TEMPORARY requires an expiry; patch permits persistent fields, immutable code and SUPER_ADMIN protection.
- Copy role pages and all anchored grants to a DRAFT role; do not copy memberships.
- Disable preview, disable with active membership revocation, role-derived authority materialization, affected-user session revocation and audit; activate does not restore revoked memberships.
- Delete refuses future/current valid membership, SUPER_ADMIN, and references reported by Workflow templates, Lifecycle's code-owned template catalog, or Engagement notice role audiences. Historical `user_roles` rows are preserved when a deletable role has only expired/revoked memberships.
- Role list projection is now owned by `RoleAdminService::list()`; `AuthorizationAdminController::roles()` delegates to that service.
- Canonical `GET /v1/roles/{id}/authorization` returns the same stable role/page/anchor-distinct grants as the compatibility pages read.
- Step 9A directly coupled fixes: authorization writes take the shared `CatalogPublicationLock` over the full replacement transaction; action grants with no active page owner or registered service action fail 422, while compiled page-read capabilities and registered service actions are allowed.

## Route/controller diff disposition

The 127-line removal in `AuthorizationAdminController.php` removes only its private duplicate `roleRow(Role $role)` role-list projection. The `GET /v1/roles` route and `roles()` method remain; the projection moved to `RoleAdminService::list()` as required by Role list service semantics. No permission CRUD, capability listing, user-permission preview, bindings, authorization preview, or other controller route was removed.

`backend/routes/api.php` only adds the canonical authorization GET and role lifecycle routes (`disable-preview`, `disable`, `activate`). Existing role GET/PATCH/DELETE/copy/authorization PUT, legacy split reads/writes, and all user role-binding routes remain present. `GET /v1/users/{id}/permissions-preview` and capability/permission routes remain present.

`php artisan route:list --path=users --json` returned the existing GET/POST `/v1/users`, PATCH `/v1/users/{id}`, bindings GET/POST, permissions-preview GET, role assignment POST, and role revoke DELETE routes only. **No UserAdminController routes or role-binding API changes were added; Step 10/13 source files were not touched.** `route:list --path=roles --json` lists all prior role routes plus the planned GET authorization and lifecycle endpoints.

## TDD evidence

- RED run after writing the lifecycle tests: empty create returned 422, copy was ACTIVE instead of DRAFT, disable preview was 404, and GET authorization was 405. Patch of ordinary role metadata was already accepted.
- GREEN final command (backend cwd):

```text
APP_KEY=base64:… ../../../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit \
  tests/Feature/IAM/V27RoleAdminApiTest.php \
  tests/Feature/IAM/RoleAuthorizationApiTest.php \
  tests/Feature/IAM/RoleAuthorizationConcurrencyTest.php --colors=never

OK (27 tests, 275 assertions)
```

The APP_KEY is synthetic and was supplied to the process only; no `.env` was created.

Coverage includes empty role/no side effects, TEMPORARY expiry validation, ordinary-preset patch/SUPER_ADMIN denial, DRAFT copy with grants and pages but no members, disable preview/revocation/session replay/activate behavior, Workflow/Engagement/Lifecycle references, future membership delete guard, historical membership preservation, protected SUPER_ADMIN deletion denial, retired split write, role list permissions, canonical stable authorization read, stale version/concurrency behavior, lock contention at catalog version 0, unknown action-owner rejection, and valid compiled read/service-action grants.

## Gates (latest executions)

| Gate | Result | Evidence |
|---|---|---|
| Target PHPUnit | PASS | 27 tests, 275 assertions |
| Changed-file Pint | PASS | `pint --test` on 19 modified PHP files |
| Changed-file PHPStan | PASS | explicit changed application/test paths; `[OK] No errors` |
| `capability:audit` | PASS | `Capability audit OK.` Existing non-error audit rows remain in output |
| `arch:test` | PASS | `Module boundaries OK.` Four existing non-blocking dynamic-table warnings |
| `actions:check` / manifest audit | PASS | 37 pages, 150 page actions, 94 service actions, 94 explicit write gaps, 8 capability gaps |
| OpenAPI lint | PASS | 334 paths, 427 operations, OpenAPI 3.1.0 |
| OpenAPI YAML parser and role-path checks | PASS | Both `openapi.yaml` and `iam.yaml` parsed; role paths verified |
| `pnpm openapi:validate` | **BLOCKED / exit 1** | Local `redocly` executable is missing (`redocly` not found); no install attempted |
| `pnpm openapi:check` | **BLOCKED / exit 2** | Local `openapi-typescript` executable is missing; generated `frontend/src/generated/api.ts` is therefore stale and remains unchanged |
| `git diff --check` | PASS | No whitespace errors |
| Full-repository Pint | NOT RUN as final gate | Changed-file Pint is green; initial full `pint --test` reported 12 style issues including changed files, which were formatted, and untouched paths. No claim that the full 1570-file gate is green. |
| Full-repository PHPStan | NOT RUN as final gate | Changed-file PHPStan is green. Initial full run showed 4 findings in untouched Time/Talent sources in addition to changed-file issues, which were fixed. |

## API contract status / required follow-up

Canonical OpenAPI and route/action artifacts were regenerated and verified with the action manifest. The frontend generated type file is intentionally not hand-edited or falsely described as generated: local dependencies are absent. A dependency-enabled follow-up must run `pnpm openapi:generate`, `pnpm openapi:check`, and `pnpm openapi:validate`; the generated `frontend/src/generated/api.ts` must then include the new authorization GET and disable-preview/disable/activate operations. Thus this commit is a verified backend/API partial, **not sign-off that all API generated artifacts are complete**.

## Adjustments

- Added narrowly scoped owner-module role-reference readers because the inspected Workflow `definition_json`, Lifecycle code-owned `CaseTemplateCatalog`, and Engagement `audience_json.role_codes` had no reusable delete-reference read port. IAM only consumes owner contracts; each module reads its own reference sources. No cross-module business writes or cascade deletion were added.
- Added the two new capability-guarded lifecycle write operations to the action disposition inventory, generated route resources, and updated the expected write-gap count from 92 to 94 to match the two registered service actions.
- Added the required canonical authorization GET confirmed by the lead because Step 9A exposed only the PUT route.
