# V2.7 Step 9B — Role lifecycle implementation report

## Status

**Backend/API partial committed; shared generated-client integration remains pending.** This branch implements and tests the requested lifecycle behavior and synchronizes canonical OpenAPI plus IAM route/action resources. `frontend/src/generated/api.ts` remains stale by design: the generated artifact is shared with Step 10 route work and Step 13/14 canonical frontend callers, so regeneration is deferred until those changes and OpenAPI are ready for one serial integration batch. The worktree-local `pnpm openapi:check` was blocked because `openapi-typescript` was not installed there; the root integration install was independently checked with `pnpm --dir frontend exec openapi-typescript --version` and reports v7.13.0. Do not independently regenerate this partial surface.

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
| `pnpm openapi:validate` (worktree) | **BLOCKED / exit 1** | Worktree-local `redocly` executable is missing (`redocly` not found); no install attempted |
| `pnpm openapi:check` (worktree) | **BLOCKED / exit 2** | Worktree-local `openapi-typescript` executable is missing. Root integration `pnpm --dir frontend exec openapi-typescript --version` independently reports v7.13.0. Generated `frontend/src/generated/api.ts` is stale and intentionally unchanged pending serial integration |
| `git diff --check` | PASS | No whitespace errors |
| Full-repository Pint | NOT RUN as final gate | Changed-file Pint is green; initial full `pint --test` reported 12 style issues including changed files, which were formatted, and untouched paths. No claim that the full 1570-file gate is green. |
| Full-repository PHPStan | NOT RUN as final gate | Changed-file PHPStan is green. Initial full run showed 4 findings in untouched Time/Talent sources in addition to changed-file issues, which were fixed. |

## API contract status / required follow-up

Canonical OpenAPI and route/action artifacts were regenerated and verified with the action manifest. Independent review confirmed `frontend/src/generated/api.ts` is stale: it lacks the optional empty role capabilities contract and lifecycle authorization GET/disable/activate operations. The root integration install has `openapi-typescript` v7.13.0, but this worktree does not; `pnpm openapi:check` remains blocked here and `pnpm openapi:validate` remains blocked by missing local `redocly`. The generated type file is intentionally not hand-edited or regenerated as a partial surface: regenerate it serially once Step 10 routes, Step 13/14 canonical callers, and OpenAPI are integrated together. Thus this commit is a verified backend/API partial, **not sign-off that all API generated artifacts are complete**.

## Code-review follow-up (included in the follow-up commit for this branch)

- Generic `PATCH /v1/roles/{id}` now prohibits `status` at HTTP validation; the service also rejects status in direct calls. Its allowlisted OpenAPI request schema covers name/purpose/kind/expiry only and disallows additional properties. Lifecycle disable remains the only status transition path for DISABLED and performs assignment revoke, materialization, session revocation, and audit.
- `RoleCreateRequest.capabilities` is optional and has no `minItems`; the API and parsed-schema tests exercise both omitted and explicit `capabilities: []` requests.
- Role delete now opens an explicit service transaction, locks/re-reads the IAM role, then checks owner references and locks/rechecks current/future assignments before deleting role capabilities/pages/role. The IAM assignment writer (`UserAdminController::assignRole`) already locks the same role row inside its transaction, serializing role assignment against deletion. Delete cleanup rollback is tested by injecting a failure after capability removal and verifying the role and both child tables are restored.
- **HIGH RESIDUAL / BLOCKED concurrency risk:** Workflow templates and Engagement notices are written by their owning modules without a shared IAM role lock or FK to `roles`; a writer can add a new reference after IAM's owner-reader check and before deletion commits. Lifecycle references are code-owned static templates. The role lock serializes the IAM `assignRole` writer, which takes the same role lock, and deletion's IAM row/child cleanup is transactional; it does **not** serialize concurrent Workflow/Engagement writers. No cross-module write protocol or soft-delete/tombstone behavior was added because neither is in the approved Step 9B semantics. Cross-owner race closure therefore remains BLOCKED/high residual. Production MySQL concurrency was NOT RUN; SQLite tests prove transaction query order/rollback only.
- Legacy `RoleAdminTest` copy expectation now asserts DRAFT and no copied `user_roles`.
- Follow-up fresh verification: four targeted groups (`V27RoleAdminApiTest`, `RoleAdminTest`, `RoleAuthorizationApiTest`, `RoleAuthorizationConcurrencyTest`) pass **36 tests / 368 assertions**. Changed-file Pint passes for **20 PHP paths**; changed-file PHPStan is `[OK] No errors`; `capability:audit` passes; `arch:test` passes with 4 existing non-blocking dynamic-table warnings; `actions:check` passes (37 pages / 150 page actions / 94 service actions / 94 explicit write gaps / 8 capability gaps); OpenAPI YAML lint passes (334 paths / 427 ops); `git diff --check` passes. `pnpm openapi:validate` was freshly attempted in the worktree and is **BLOCKED / exit 1** because local `redocly` is not found. `pnpm openapi:check` was freshly attempted in the worktree and is **BLOCKED / exit 2** because its local `openapi-typescript` executable is not found. Root integration provides `openapi-typescript` v7.13.0 (`pnpm --dir frontend exec openapi-typescript --version`); nevertheless `frontend/src/generated/api.ts` is stale and intentionally unchanged until the shared Step 10/13/14/OpenAPI integration batch. Do not infer a fresh generated TS type or OpenAPI Redocly validation pass from this partial worktree.

## Adjustments

- Added narrowly scoped owner-module role-reference readers because the inspected Workflow `definition_json`, Lifecycle code-owned `CaseTemplateCatalog`, and Engagement `audience_json.role_codes` had no reusable delete-reference read port. IAM only consumes owner contracts; each module reads its own reference sources. No cross-module business writes or cascade deletion were added.
- Added the two new capability-guarded lifecycle write operations to the action disposition inventory, generated route resources, and updated the expected write-gap count from 92 to 94 to match the two registered service actions.
- Added the required canonical authorization GET confirmed by the lead because Step 9A exposed only the PUT route.
