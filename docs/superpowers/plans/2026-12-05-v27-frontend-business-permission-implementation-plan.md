# V2.7 Frontend Business Permission Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (- [ ]) syntax for tracking.

**Goal:** Deliver a code-owned, role-configurable frontend business-permission catalog across all business pages, make one selected operation imply only its owning page entry, simplify IAM authorization workspaces, and make user-role assignment failures visible and actionable.

**Architecture:** Keep the existing IAM module, role-authorization PUT, catalog publication lock, and PermissionProjection as the single authorization path. Compile an allowlisted UI permission catalog from code, persist only catalog publication and explicit role-operation selections, derive accessible pages from explicit page grants plus pages owned by granted UI operations, and continue enforcing existing backend capability, scope, field, MFA, SoD, and business policies on requests.

**Tech Stack:** Laravel/PHP, MySQL 8.4, OpenAPI 3.1, Vue 3, TypeScript, Pinia, Element Plus, Vitest, Playwright, Node.js 20.19+.

**Spec:** docs/superpowers/specs/2026-12-05-v27-frontend-business-permission-design.md

## Global Constraints

- Every /v1 route is capability-guarded unless it is in the explicit public allowlist (v1/health, v1/meta).
- Each table has exactly one owning module. Other modules use Contracts or projections; direct cross-module writes and raw DB::table access are architecture violations.
- Never edit a merged migration. Correct with a new migration. Migrations use anonymous classes.
- OpenAPI 3.1 is the API source of truth. Add or change the spec with the route, and keep capability:audit and arch:test green.
- Seeds and tests use synthetic names and clearly fake identifiers. Never commit .env, credentials, vendor dependencies, SQLite databases or real employee data.
- Employees are business objects, not accounts. Creating, importing or converting an employee never creates an IAM user, password, role or session by default.
- No employee self-service portal. Do not add business SELF grants or change the management actor, intrinsic iam.session.manage authority, or explicit management workflows.
- Use Vue 3, TypeScript, Pinia, Element Plus and ECharts with shared V2.5 design tokens. Do not add Naive UI, a second component library, remote fonts, raw foreign-key text entry, or a global reset of .el-* internals.
- Routes, components, APIs, actions, capabilities, scopes and field ceilings are code-owned and compiled. Database publication may only select from that compiled whitelist.
- Page access, menu_visible, frontend business-operation visibility, backend action execution, object scope and field ceiling remain separate decisions. A granted UI operation implies access to its own published page only; it never grants sibling UI operations or backend capabilities.
- Keep the management back office. Do not introduce a second IAM, permission evaluator, page catalog, role-write path, tenant/SaaS control plane, forced MFA, or external authorization service.
- Do not change payroll algorithms, payroll publication, workflow/approval state machines, money handling, employee-account relationships, or business data.
- Any import UI gate must leave import execution in the versioned platform and owning domain command; preview performs zero business writes and commit reauthorizes and revalidates.
- Before changing shared UI primitives or employee/movement/approval navigation, read docs/superpowers/plans/2026-11-30-v26-remediation-implementation-plan.md, docs/05-ui-guidelines.md and ADR-0041.
- For V2.7, run affected contract/unit/feature/typecheck/lint/build gates and the smallest real closed loop. Full gate:all, the full E01–E32 matrix, the 21-module real-data matrix, and every visual baseline are not required by this V2.7 plan. Record unexecuted checks as NOT RUN, never PASS.
- Use TDD for behavior changes: add a focused failing test, run it to confirm the failure is for the intended behavior, implement the minimum, and rerun it green before the task commit.

---

## Scope and Dependency Order

This is one cohesive IAM rollout: the front-end catalog, role authoring, runtime projection, and administration UI all depend on the same permission contract. User-role assignment feedback is a separately testable adjacent workflow and remains in this plan because it is one of the requested system-management defects. Tasks are sequential at contract boundaries; business-page migration may be split by module after the inventory task, but every module must consume the same catalog and session API.

Implementation starts only after the user confirms this plan and ADR-0047 is Accepted. The status Proposed on the solution document is not implementation approval. The plan's unchecked steps are future implementation work; this documentation task does not execute them.

## File and Interface Map

| Unit | Files | Responsibility |
| --- | --- | --- |
| Decision and baseline | docs/adr/0047-v27-frontend-business-permission-boundary.md; docs/superpowers/evidence/2026-12-05-v27-frontend-business-permission-inventory.md | Amend the accepted V2.7 page/action boundary and record a reproducible inventory of business pages and UI consumers.
| Catalog compiler | frontend/src/authorization/uiBusinessPermissionCatalog.ts; scripts/generate_ui_business_permission_manifest.mjs; scripts/audit_ui_business_permission_manifest.mjs; scripts/tests/*ui_business_permission*.test.mjs | Define code-owned UI permissions and deterministically emit/audit front-end, PHP, JSON and SQL artifacts.
| IAM storage and publication | backend/database/migrations/*create_iam_ui_business_permissions_tables.php; backend/app/Modules/IAM/Models/IamUiPermission.php; backend/app/Modules/IAM/Models/RoleUiPermission.php; IAM catalog sync and install/preset commands | Persist only compiled permission definitions and explicit role-operation choices; IAM is the sole writer.
| Role write contract | backend/app/Modules/IAM/Http/Controllers/RoleAuthorizationController.php; backend/app/Modules/IAM/Services/RoleAuthorizationService.php; docs/openapi/iam.yaml; docs/openapi/openapi.yaml; frontend/src/generated/api.ts | Extend the existing versioned atomic role authorization operation with UI operations and preserve legacy capability behavior.
| Effective projection | backend/app/Modules/IAM/Authorization/PermissionProjection.php; backend/app/Modules/IAM/Http/Controllers/MeController.php | Return one session projection and derive accessible page codes from explicit page grants plus granted operations' owning pages.
| Frontend gate | frontend/src/stores/session.ts; frontend/src/api/contracts.ts; frontend/src/authorization/uiBusinessPermission.ts; frontend/src/components/UiPermissionGate.vue | Provide typed uiCan/uiCanPage decisions from the single server projection.
| Business consumers | frontend/src/modules/{platform,people,time,talent,reporting,payroll}/**/*.vue | Gate business buttons, tabs and business sections, keeping generic controls outside the catalog.
| Management workspaces | frontend/src/modules/platform/pages/SystemPagesPage.vue; SystemPermissionsPage.vue; components/PagePermissionDrawer.vue, RoleAuthorizationDrawer.vue, RolePageTree.vue, UserRoleDrawer.vue | Simplify page and role authorization, make the tree readable, and report user-role errors through Element Plus feedback.
| Evidence | backend/tests/Integration/IAM/MySql84FrontendBusinessPermissionTest.php; frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts; evidence/v27-frontend-business-permission/* | Prove the smallest real HTTP + MySQL + browser authorization and role-assignment loop.

## Task 0: Re-scan the Baseline and Record the Authorization Decision

**Files:**

- Create docs/adr/0047-v27-frontend-business-permission-boundary.md.
- Create docs/superpowers/evidence/2026-12-05-v27-frontend-business-permission-inventory.md.
- Create backend/tests/Architecture/V27FrontendBusinessPermissionAdrTest.php.
- Inspect frontend/src/router/registry.ts, frontend/src/components/ActionGate.vue, frontend/src/components/Can.vue, frontend/src/stores/session.ts, frontend/src/modules/**, docs/generated/action-input.json, docs/openapi/*.yaml, IAM routes/controllers/services/models/migrations, and database indexes.

**Interfaces:** Produces an inventory mapping every registered page to business buttons, tabs, sections, existing gate, relevant API actions, and assigned frontend permission key. ADR-0047 must amend ADR-0033, ADR-0035, ADR-0036, and ADR-0042 where needed, and preserve all unaffected decisions.

- [x] Add a failing architecture test asserting ADR-0047 records: UI operation implies only its owning page entry; no sibling operation is implied; directories are display-only; UI permissions do not grant capabilities/scopes/fields; one IAM writer/projection/role PUT remains; existing /v1 guards remain; review triggers and evidence are named.
- [x] Run the focused architecture test and confirm it fails because ADR-0047 is absent.

Run: cd backend; ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Architecture/V27FrontendBusinessPermissionAdrTest.php
Expected: FAIL on the missing ADR file.

- [x] Search all registered business pages and all business-facing button, tab, section, import/export, approval, publish, archive, restore and assignment controls. Exclude search, filter, pagination, refresh, reset, cancel, ordinary sorting, layout and disclosure controls.
- [x] Record every page and consumer in the inventory; include code path, current gate or missing gate, proposed permission label, operation, owning page, and the backend guard that remains responsible for request execution. Include per-module counts and unresolved cases as explicit findings.
- [x] Add ADR-0047 with alternatives, consequences, validation and review triggers. Specify effective_pages = published_pages intersect (explicit role_pages union pages owned by explicitly granted UI operations). Specify that page grants add no operation and operation grants add no sibling operation or backend grant.
- [x] Rerun the architecture test and review the inventory against the router registry and action manifest.

Run: cd backend; ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Architecture/V27FrontendBusinessPermissionAdrTest.php
Expected: PASS; ADR-0047 is Accepted only after the user's plan/design confirmation.

- [x] Commit the ADR, inventory and test together with message docs(iam): record frontend business permission boundary.

## Task 1: Add the Code-Owned UI Permission Catalog and Deterministic Compiler

**Files:**

- Create frontend/src/authorization/uiBusinessPermissionCatalog.ts.
- Create scripts/generate_ui_business_permission_manifest.mjs and scripts/audit_ui_business_permission_manifest.mjs.
- Create scripts/tests/generate_ui_business_permission_manifest.test.mjs and scripts/tests/audit_ui_business_permission_manifest.test.mjs.
- Create generated outputs frontend/src/generated/uiBusinessPermissions.ts, backend/app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php, docs/generated/ui-business-permissions.json, and backend/database/seeders/sql/iam_ui_permissions.sql.
- Modify package.json with ui-permissions:generate and ui-permissions:check.

**Interfaces:**

~~~ts
export type UiBusinessPermissionKind = 'RESOURCE' | 'TAB' | 'SECTION'
export type UiBusinessOperationDefinition = { key: string; label: string }
export type UiBusinessPermissionDefinition = {
  key: string; pageCode: string; kind: UiBusinessPermissionKind; label: string
  responsibility: string; sortOrder: number
  operations: UiBusinessOperationDefinition[]
}
~~~

The compiler validates page ownership against the router/page catalog and emits stable sorted artifacts with one source hash. The audit command checks catalog declarations against actual component consumers.

- [x] Add fixture tests for duplicate permission keys, duplicate operation keys within a permission, unknown page, empty operation list, missing responsibility, permission without a consumer, consumer with unknown key, stale generated file and altered SQL hash. Assert each fixture exits non-zero and names the exact violation.
- [x] Run node --test scripts/tests/generate_ui_business_permission_manifest.test.mjs scripts/tests/audit_ui_business_permission_manifest.test.mjs and confirm the new failure cases fail before the validator/compiler exists.
- [x] Implement stable sorting by pageCode, sortOrder, permission key and operation key. Reject unknown operation strings at generation time; accept custom business verbs only when registered in source. The database artifact contains no API, capability, scope, field profile, component path, executable expression or admin script.
- [x] Generate all four outputs and make generation idempotent: a second run produces no diff.
- [x] Add ui-permissions:generate and ui-permissions:check to package.json. Make the check compare source, generated TypeScript/PHP/JSON/SQL and hash/version fields.
- [x] Run the tests and both commands; verify the checker detects each stale fixture and the real repository passes.

Run: node --test scripts/tests/generate_ui_business_permission_manifest.test.mjs scripts/tests/audit_ui_business_permission_manifest.test.mjs; pnpm ui-permissions:generate; pnpm ui-permissions:check
Expected: fixture tests pass and generated artifacts are deterministic.

- [x] Commit compiler, catalog, generated outputs and tests with message feat(iam): compile frontend business permission catalog.

## Task 2: Add IAM-Owned Catalog and Role-Operation Tables

**Files:**

- Create backend/database/migrations/YYYY_MM_DD_HHMMSS_create_iam_ui_business_permissions_tables.php as an anonymous migration class.
- Create backend/app/Modules/IAM/Models/IamUiPermission.php and RoleUiPermission.php.
- Modify backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php and IAM provider bindings only where needed.
- Add schema and migration cases in backend/tests/Feature/IAM/V27IamSchemaTest.php and V27IamMigrationTest.php.

**Interfaces:** The catalog table stores one compiled permission_key + operation_key row with page_code, kind, Chinese labels, responsibility, order, state, catalog_version, source_hash and UTC timestamps. The role table stores role_code + permission_key + operation_key and creation time. Unique keys are (permission_key, operation_key) and (role_code, permission_key, operation_key). IAM owns all writes.

- [x] Add failing migration tests for both unique keys, foreign/reference integrity, catalog publication lock use, and rollback of a partially synchronized catalog. Assert no API, capability, scope, field-profile, component-path or condition columns exist.
- [x] Run the focused migration/schema tests and verify they fail because the new tables/models are absent.
- [x] Add the forward-only anonymous migration and Eloquent models with explicit casts and IAM relationships. Do not modify any existing migration.
- [x] Extend the existing catalog-sync transaction to upsert only generated whitelist rows under CatalogPublicationLock. Retired source entries become RETIRED; role selections for removed or unknown entries fail closed and remain reviewable through audit.
- [x] Run the focused schema/migration tests, IAM migration test suite, pint and arch:test.

Run: cd backend; ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27IamSchemaTest.php tests/Feature/IAM/V27IamMigrationTest.php; ../.tools/php/php.exe vendor/bin/pint --test; ../.tools/php/php.exe artisan arch:test
Expected: schema/migration tests pass, formatting is clean, and architecture reports no non-IAM writer.

- [x] Commit the migration, models, sync and tests with message feat(iam): persist compiled UI permission catalog.

## Task 3: Extend the Existing Atomic Role Authorization Contract

**Files:**

- Modify backend/app/Modules/IAM/Http/Controllers/RoleAuthorizationController.php and backend/app/Modules/IAM/Services/RoleAuthorizationService.php.
- Modify docs/openapi/iam.yaml, regenerate docs/openapi/openapi.yaml and frontend/src/generated/api.ts.
- Modify backend/tests/Feature/IAM/RoleAuthorizationApiTest.php, RoleAuthorizationConcurrencyTest.php and backend/tests/Contract/IamOpenApiContractTest.php.

**Interfaces:** New UI input is ui_permissions: [{ permission_key: string, operations: string[] }]. Each operation must match an ACTIVE generated catalog row. A new client always sends ui_permissions; omission from an older client preserves existing UI rows during rollout, while an explicit empty list clears them. New UI clients omit capabilities and preserve the current role capability rows. If legacy callers provide capabilities, the current full validation and replacement semantics remain unchanged. Explicit pages remains a replacement list; an empty list means no explicit page grants.

~~~json
{
  "expected_version": 7,
  "catalog_version": 42,
  "pages": ["hr-employees"],
  "ui_permissions": [
    { "permission_key": "people.employee", "operations": ["read", "create"] }
  ],
  "reason": "岗位调整"
}
~~~

- [x] Add failing API tests for one operation, unknown permission, unknown operation, repeated operation, page mismatch, omitted ui_permissions compatibility, explicit empty clearing, omitted capabilities preservation, legacy capability replacement, stale catalog version, stale role version, one audit record and full rollback on failure.
- [x] Run RoleAuthorizationApiTest and confirm the new contract cases fail before implementation.
- [x] Validate transport shape in the existing controller. Validate the compiled catalog, catalog version, operation set and role mutability in the existing RoleAuthorizationService transaction. Do not create a second endpoint or role writer.
- [x] Keep CatalogPublicationLock → role lock → validation → page/UI/capability write → authorization materialization → audit in the established order. Do not create backend capability rows from UI operations.
- [x] Update OpenAPI 3.1 first, retain the existing capability-guarded route, regenerate root OpenAPI and frontend API types, and add negative route/authorization contract cases.
- [x] Run the focused API/concurrency/contract tests plus pnpm openapi:lint, pnpm openapi:validate, pnpm openapi:check, capability:audit and arch:test.

Run: cd backend; ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/RoleAuthorizationApiTest.php tests/Feature/IAM/RoleAuthorizationConcurrencyTest.php tests/Contract/IamOpenApiContractTest.php; ../.tools/php/php.exe artisan capability:audit; ../.tools/php/php.exe artisan arch:test; cd ..; pnpm openapi:lint; pnpm openapi:validate; pnpm openapi:check
Expected: all listed checks pass and existing route capability middleware remains present.

- [x] Commit route contract, generated API, service and tests with message feat(iam): add role UI business permission grants.

## Task 4: Project UI Operations and Derived Page Access Through the Existing IAM Projection

**Files:**

- Modify backend/app/Modules/IAM/Authorization/PermissionProjection.php, PageCatalogRepository.php and backend/app/Modules/IAM/Http/Controllers/MeController.php.
- Modify backend/tests/Feature/IAM/V27PermissionProjectionTest.php, MePermissionsTest.php, MePermissionsPageGrantTest.php and backend/tests/Feature/IAM/RolePagesApiTest.php.

**Interfaces:** /v1/me/permissions adds ui_business_permissions entries with permission_key, page_code and explicitly granted operations. Accessible page codes are the published, non-directory page codes in explicit role_pages union the page_code of each active granted UI operation. Directory nodes are projected only from accessible descendants. Existing page_actions and grants continue to describe backend capability decisions.

- [x] Add failing projection tests for: explicit page only; one operation only; operation implies its owner page; operation does not imply a sibling operation; operation does not imply a sibling page; directory selection never grants descendants; retired/unpublished page fails closed; capability absent still leaves the UI projection intact while its protected API rejects; one projection response carries all dimensions.
- [x] Run the focused projection tests and confirm at least the operation and page-derivation cases fail before implementation.
- [x] Load role_ui_permissions through IAM models, intersect with ACTIVE generated catalog rows and published page rows, then derive the effective page set using set union. Keep explicit role_pages separately observable for audit and role editing.
- [x] Apply menu_visible only when constructing navigation. It must not alter deep-link page access; directory selection remains display-only. Do not use required_read_code as an implicit frontend page grant or delete its backend/API meaning.
- [x] Make projection loading errors fail closed. Preserve existing field, scope, capability, MFA and SoD projections without merging them with ui_business_permissions.
- [x] Run focused IAM projection and feature tests, capability:audit and arch:test.

Run: cd backend; ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27PermissionProjectionTest.php tests/Feature/IAM/MePermissionsTest.php tests/Feature/IAM/MePermissionsPageGrantTest.php tests/Feature/IAM/RolePagesApiTest.php; ../.tools/php/php.exe artisan capability:audit; ../.tools/php/php.exe artisan arch:test
Expected: each listed positive and negative projection case passes; protected API capability tests remain unchanged and green.

- [x] Commit projection and regression tests with message feat(iam): project UI operations and owner page access.

## Task 5: Add Typed Frontend Session Checks and the Shared UI Gate

**Files:**

- Modify frontend/src/stores/session.ts, frontend/src/api/contracts.ts and frontend/src/api/errors.ts.
- Create frontend/src/authorization/uiBusinessPermission.ts and frontend/src/components/UiPermissionGate.vue.
- Create frontend/tests/unit/sessionUiPermission.spec.ts and uiPermissionGate.spec.ts.

**Interfaces:**

~~~ts
session.uiCan(permissionKey: string, operation: string): boolean
session.uiCanPage(pageCode: string): boolean
~~~

Both methods read only the current /v1/me/permissions snapshot. uiCanPage reads effective accessible pages; uiCan reads only the exact permission_key + operation pair. Neither infers from local roles, URL, menu grouping or hard-coded capabilities.

- [x] Add failing tests: exact operation true; sibling operation false; different permission false; page true from an operation-owned page; explicit page works with no UI operations; stale/retired permission false; loading/error state does not become a permissive fallback.
- [x] Run pnpm --dir frontend exec vitest run tests/unit/sessionUiPermission.spec.ts tests/unit/uiPermissionGate.spec.ts and verify the tests fail before the methods/component exist.
- [x] Implement typed normalized projection parsing and exact-key lookups. UiPermissionGate accepts permission-key and operation props and renders its slot only when session.uiCan returns true.
- [x] Keep route access on uiCanPage and preserve existing error feedback/request ID handling for API rejections. Do not add a local role-to-permission map.
- [x] Run focused Vitest, pnpm typecheck and pnpm lint.

Run: pnpm --dir frontend exec vitest run tests/unit/sessionUiPermission.spec.ts tests/unit/uiPermissionGate.spec.ts; pnpm typecheck; pnpm lint
Expected: focused tests, typecheck and lint pass with no new dependency.

- [x] Commit session API, gate and tests with message feat(frontend): add UI business permission gates.

## Task 6: Migrate Every Registered Business UI Consumer

**Files:**

- Modify business pages and components under frontend/src/modules/platform, people, time, talent, reporting and payroll as listed in the Task 0 inventory.
- Modify frontend/src/components/ActionGate.vue and Can.vue only where a compatibility adapter is required; do not remove backend-capability gates from request paths.
- Add or update one focused unit test per migrated page/workspace and update the compiler audit fixtures.

**Interfaces:** Every visible business action/tab/section uses a catalogued permission_key + operation through UiPermissionGate or session.uiCan. Each catalog entry has one page_code owner. Shared components receive the owning page/permission explicitly and do not invent an authorization key. Generic search/filter/paging/refresh/reset/cancel/sort/layout/disclosure controls stay ungated.

- [x] For each module, add a unit test for one positive grant and one missing operation on every distinct consumer type used there: business button, tab, section, import/export, approval/review, publish/archive/restore/assign.
- [x] Run the tests and capture the pre-change failure for each module before replacing its legacy capability-only visibility check.
- [x] Migrate consumers in the inventory, grouped by module, without changing business handlers, request payloads, business algorithms, import commit behavior or /v1 capability middleware. Preserve loading/disabled states separately from authorization visibility.
- [x] Add component-audit coverage that rejects an unregistered UI permission, an unconsumed catalog entry, a business mutation still gated only by a backend capability, and a consumer whose page_code differs from catalog ownership.
- [x] Verify a grant for one permission and operation hides sibling actions and tabs, while an existing backend API still rejects when its current capability check denies the request.
- [x] Run all affected module unit tests, pnpm ui-permissions:check, pnpm actions:check, pnpm page-components:check, pnpm typecheck and pnpm lint.

Run: pnpm --dir frontend exec vitest run tests/unit; pnpm ui-permissions:check; pnpm actions:check; pnpm page-components:check; pnpm typecheck; pnpm lint
Expected: all frontend unit tests and catalog/action/page audits pass; no business surface in the inventory remains unclassified.

- [x] Commit module migrations in reviewable module-sized commits, each referencing its inventory rows.

## Task 7: Rebuild Page Management as a Readable Business Catalog

**Files:**

- Modify frontend/src/modules/platform/pages/SystemPagesPage.vue, SystemPermissionsPage.vue and components/PagePermissionDrawer.vue.
- Modify backend/app/Modules/IAM/Http/Controllers/PageAdminController.php, PermissionAdminController.php, PagePermissionService.php and backend/routes/api.php.
- Modify docs/openapi/iam.yaml, regenerate docs/openapi/openapi.yaml and frontend/src/generated/api.ts, and update the code-owned action source plus docs/generated/action-input.json and frontend/src/generated/pageActions.ts for the new write operation.
- Modify frontend/tests/unit/systemPagesPage.spec.ts, systemPagePermissionWorkspace.spec.ts and systemPermissionsPage.spec.ts; update backend page-admin/permission-admin feature tests.

**Interfaces:** Read the compiled UI permission catalog and expose only business labels, resource/TAB/SECTION type, registered operations, responsibility, publication state and role usage count to the ordinary administration UI. Keep technical diagnostics in a separately authorized audit detail surface.

- [x] Add failing component tests for single-line node title, expand icon and title sharing one row, long-label ellipsis with full-label tooltip, no duplicate view permission, custom operations visible by business label, and no time.attendance.correct.request, capability, API, scope or field strings in the default workspace.
- [x] Add failing API tests for GET /v1/system/pages/{pageCode}/ui-permissions and PUT /v1/system/pages/{pageCode}/ui-permissions: unauthorized read/write, unknown catalog entry, publication lock/version conflict, and attempts to publish an operation absent from the compiled whitelist.
- [x] Run the focused frontend and backend tests to establish the expected failures.
- [x] Implement the tree node row with flex alignment, min-width: 0, nowrap title, overflow hidden and text-overflow ellipsis. Keep the expand icon in the same flex row; do not alter global .el-* internals.
- [x] Remove the duplicate page-level “查看权限” configuration. Render registered UI permissions and operations with clear Chinese business names and responsibility text; do not render technical keys, capability, API, “范围与字段”, or raw server exception text in the default surface.
- [x] Register the two UI catalog routes with the existing page-read and page-permission-management capabilities; retain the existing legacy capability endpoints for compatibility. Do not add a public route or an unguarded shortcut.
- [x] Add both operations to OpenAPI 3.1 before implementation, regenerate the root OpenAPI and frontend API types, attach the PUT to the correct code-owned page action, regenerate the action artifacts, and add negative route/capability tests in the same change.
- [x] Keep catalog publication as selection/update of compiled entries only, behind the registered capability-guarded routes, CatalogPublicationLock and audit.
- [x] Run page workspace tests and responsive browser checks at 1440×900, 1024×768, 390×844 and 360px. Verify tree scroll/keyboard access and ensure title/icon do not wrap or overlap.

Run: pnpm --dir frontend exec vitest run tests/unit/systemPagesPage.spec.ts tests/unit/systemPagePermissionWorkspace.spec.ts tests/unit/systemPermissionsPage.spec.ts; pnpm openapi:lint; pnpm openapi:validate; pnpm openapi:check; pnpm actions:check; cd backend; ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27PageAdminApiTest.php tests/Feature/IAM/V27PermissionAdminApiTest.php tests/Feature/IAM/V27PagePermissionApiTest.php; ../.tools/php/php.exe artisan capability:audit; ../.tools/php/php.exe artisan arch:test
Expected: focused tests and contract/route audits pass; visual checks record viewport, browser, screenshot path and observed result.

- [x] Commit page catalog UI/API/tests with message feat(iam-ui): simplify page permission management.

## Task 8: Make Role Authorization Direct and Predictable

**Files:**

- Modify frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue and RolePageTree.vue.
- Modify frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts, rolePermissionMatrix.spec.ts, roleScopeEditor.spec.ts and add frontend/tests/unit/roleUiPermissionSelection.spec.ts.

**Interfaces:** Tree order is directory → page → UI permission item → operation. Page checkboxes mean explicit page entry only; operation checkboxes mean the exact UI operation and derive the owning page's effective entry. Directory state is derived. The new workspace does not display or submit capability, API, scope or field information.

- [x] Add failing tests for directory non-persistence; explicit page without operations; one operation producing its page entry; operation not selecting sibling operations; operation not selecting another page; unchecking the last operation removing only the derived page entry while preserving an explicit page; cancelling the save preserving the draft.
- [x] Run role authorization component tests and confirm failures match those expected semantics.
- [x] Replace the old capability/page coupling tree with compiled UI permission operations. Maintain separate explicit pages and ui_permissions collections; derive the displayed page state from their union without persisting a derived page as an explicit grant.
- [x] Save one complete versioned PUT with expected_version, catalog_version, explicit pages, exact ui_permissions and reason. Do not submit an empty capabilities array; the server must preserve backend capability grants when omitted.
- [x] Show a business-language change preview before commit, preserve the local draft on 409, show a Chinese Toast on conflict and refresh the projection after success. Remove “范围与字段” from this UI.
- [x] Run focused role UI tests, typecheck, lint and catalog checks.

Run: pnpm --dir frontend exec vitest run tests/unit/v27RoleAuthorizationDrawer.spec.ts tests/unit/rolePermissionMatrix.spec.ts tests/unit/roleScopeEditor.spec.ts tests/unit/roleUiPermissionSelection.spec.ts; pnpm typecheck; pnpm lint; pnpm ui-permissions:check
Expected: all single-page/single-operation and non-inheritance tests pass.

- [x] Commit role authorization UI and tests with message feat(iam-ui): simplify role UI permission assignment.

## Task 9: Fix User Role Assignment Feedback and SoD Confirmation

**Files:**

- Modify frontend/src/modules/platform/components/UserRoleDrawer.vue and pages/SystemUsersPage.vue.
- Modify frontend/src/composables/useApiFeedback.ts and frontend/src/api/errors.ts.
- Modify frontend/tests/unit/v27UserRoleBindings.spec.ts and systemUsersPage.spec.ts.
- Add or extend backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php and frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts.

**Interfaces:** Normal save sends acknowledge_sod_risk: false. Only a server response with reason SOD_RISK_NOT_ACKNOWLEDGED opens the SoD confirmation flow. Confirm resends the same draft, expected_version and idempotency key with acknowledge_sod_risk: true. All non-field failures use a Chinese Element Plus Toast with request ID where available; accessible field errors may also remain beside fields.

- [x] First classify the “The given data was invalid.” failure: add an HTTP feature test for a complete valid form with no SoD risk, a valid form with SoD risk and no acknowledgement, the same form after acknowledgement, and representative 422/403/409 failures. Assert server reason and fields for each. Do not assume the acknowledgement omission explains unrelated validation failures.
- [x] Add failing frontend tests that verify false is sent, only the SoD reason opens confirmation, confirmation resends the identical draft/version/idempotency key with true, and 422/403/409/network/5xx produce visible Chinese Toast feedback.
- [x] Run the focused backend and frontend tests to confirm each intended failure.
- [x] Implement SoD confirmation and shared error mapping. Never show raw English “The given data was invalid.” as the only feedback. Keep the draft after failure, disable repeat submits while pending, and refresh user-role bindings after success.
- [x] Verify complete non-risk form submission creates the requested binding; verify an unacknowledged risky request makes no database change and the confirmed retry records the expected audit.
- [x] Run V27UserRoleBindingApiTest, frontend role-binding tests, typecheck and lint.

Run: cd backend; ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27UserRoleBindingApiTest.php; cd ..; pnpm --dir frontend exec vitest run tests/unit/v27UserRoleBindings.spec.ts tests/unit/systemUsersPage.spec.ts; pnpm typecheck; pnpm lint
Expected: valid assignment succeeds; SoD handshake and all tested feedback paths pass.

- [x] Commit user-role workflow and tests with message fix(iam-ui): surface role assignment failures.

## Task 10: Initialize Catalog and Explicit Preset Role Selections

**Files:**

- Modify backend/app/Modules/IAM/Console/Commands/InstallCommand.php, SeedRolePresetsCommand.php, SyncCatalogCommand.php and backend/database/seeders/DatabaseSeeder.php.
- Modify backend/database/seeders/sql/iam_ui_permissions.sql and tests for install, preset seeding, catalog sync and protected administrator recovery.

**Interfaces:** SUPER_ADMIN receives all published page entries and catalogued UI operations via explicit catalog rows. Ordinary role presets receive only declared page and operation sets. Existing non-super-admin roles without an explicit baseline remain empty. No wildcard UI permission, employee, IAM user, password or session is created.

- [x] Add failing fresh-install and repeat-install tests for complete catalog publication, idempotent SUPER_ADMIN baseline, explicit ordinary-role baselines, and empty state for unconfigured existing roles. Assert no user/employment/account relations are created.
- [x] Run focused install and preset tests to verify the new expectations fail first.
- [x] Seed catalog rows from generated SQL/hash and role choices from typed role preset definitions. Use the existing IAM writer and CatalogPublicationLock transaction.
- [x] Preserve the protected SUPER_ADMIN recovery invariant, role versioning and audit. Never use wildcard to stand in for a UI operation.
- [x] Run install, preset, sync, migration and admin-protection tests, plus catalog audit and arch:test.

Run: cd backend; ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27CatalogSyncTest.php tests/Feature/IAM/V27IamMigrationTest.php tests/Feature/IAM/V27RoleAdminApiTest.php tests/Feature/Authorization/V27AdminProtectionTest.php; ../.tools/php/php.exe artisan arch:test; cd ..; pnpm ui-permissions:check
Expected: install/reinstall is deterministic and no authorization or employee-account invariant changes.

- [x] Commit install/preset integration and tests with message feat(iam): seed explicit UI permission presets.

## Task 11: Prove the Smallest Real HTTP, MySQL and Browser Closed Loop

**Files:**

- Create backend/tests/Integration/IAM/MySql84FrontendBusinessPermissionTest.php.
- Create frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts.
- Create evidence/v27-frontend-business-permission/README.md and store run outputs/screenshots there without credentials or real personal data.

**Interfaces:** Use a synthetic role, synthetic user, real MySQL 8.4, registered HTTP routes, real browser session and the actual Element Plus pages. Evidence reports command, date, environment class, fixture identifiers (fake), result and artifact path.

- [x] Add a real HTTP/MySQL test creating a role with one page operation, reading /v1/me/permissions, proving its owner page is accessible, proving sibling operation/page is absent, and proving the existing protected API returns its normal denial without backend capability.
- [ ] Real browser run: the spec is implemented, but the full browser closed loop is **NOT RUN** in the user-scoped module-test turn. See evidence README for uncovered UI/SoD/Toast scenarios.
- [x] Record checks not run as NOT RUN and failures as FAIL. Static fixtures and focused tests are not claimed as real browser evidence.
- [x] Commit integration/HTTP tests and scoped evidence with message `test(iam): verify frontend business permission closed loop`.
- [x] Backend isolated MySQL 8.4 run **PASS — 36 tests / 629 assertions**. Browser closure remains **NOT RUN**; no browser PASS claimed.
- [x] Verified the HTTP/MySQL path: role operation, projection, owner page, sibling absence, protected-API denial, audit/rollback and exact JUnit identity. Browser-only callback evidence is listed as NOT RUN in the evidence README.
Run: cd backend; ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Integration/IAM/MySql84FrontendBusinessPermissionTest.php; cd ..; pnpm --dir frontend exec playwright test tests/e2e/real/v27-frontend-business-permission.spec.ts
Expected: both commands run against the configured isolated MySQL 8.4 and real browser environment and produce attached evidence. If the environment is unavailable, record BLOCKED/NOT RUN with the concrete missing dependency, not PASS.



## Task 12: Run Affected Gates, Review the Diff and Close Evidence

**Files:** Update evidence/v27-frontend-business-permission/README.md and the module sign-off record. Do not change code merely to make an unrelated broad gate pass.

- [x] **Backend module checks — PASS:** IAM/Permission PHPUnit 30/30 (188 assertions); **IAM feature module 403/403 (6,956 assertions); InstallCommandTest 8/8 (87 assertions); Workflow assignee + ADR-0046 template unit tests 24/24 (128 assertions); Lifecycle focused 8/8 (71 assertions); projection focused 30/30 (224 assertions).** Affected PHP Pint **PASS**; capability audit **OK**; JUnit verifier self-test **PASS** (exact 36 identities). **PHPStan FAIL (7 pre-existing unrelated diagnostics); architecture audit FAIL (1 pre-existing Workflow→Payroll import).** Full repository PHPUnit was **NOT RUN** in the scoped turn.
- [x] **Contract gates — PASS:** `openapi:lint` (348 paths / 447 operations), `openapi:validate` (valid; 16 existing warnings), `openapi:check`, `actions:check`, `ui-permissions:check`, `page-components:check`, `page-model:check`, `ui-primitives:check`.
- [x] **Frontend module checks — PASS:** affected Vitest 6 specs 80/80; `v27UserRoleBindings` + `systemUsersPage` rerun 54/54 after shared FormDialog change; `typecheck` PASS; targeted lint PASS. Full frontend unit, repository-wide lint and production build **NOT RUN** in the scoped turn.
- [ ] Real MySQL/browser closed loop from Task 11: MySQL run **PASS** (`3228355d33e74f974bb3f4cb`); browser closed loop **NOT RUN** after the user scoped verification to module tests.
- [x] `git diff --check` reviewed; actual diff reviewed with whitespace-insensitive comparison. No route without OpenAPI/capability guard, no second IAM writer/projection/role PUT, no non-IAM write to the new tables.
- [x] Evidence statuses recorded honestly in `evidence/v27-frontend-business-permission/README.md`: PASS only with fresh output; FAIL and NOT RUN explicitly retained. Full `gate:all` was not claimed.
- [x] Commit the implementation, plan updates and scoped evidence on `codex/v27-frontend-business-permission-exec`. No push/merge/PR.

## Task 13: Superpowers Document Self-Review Record

This task is the document-stage review already performed for this plan, not a code implementation gate. On plan execution, retain the record and revise it only if implementation changes the approved scope or contract.

- [x] Confirm each solution section from problem/root cause through acceptance and implementation boundary maps to Tasks 0–12.
- [x] Confirm all seven requested problem areas map to a named task: page tree layout; duplicate view permission removal; custom CRUD/business action catalog; directory/page separation; single operation selection; technical-value and scope/field hiding; user-role Toast and valid assignment diagnosis.
- [x] Confirm API names and data fields match across tasks: permission_key, operation_key, page_code, ui_permissions, uiCan, uiCanPage, iam_ui_permissions, role_ui_permissions, expected_version, catalog_version and acknowledge_sod_risk.
- [x] Confirm no task adds a second IAM, permission evaluator, page catalog or role writer; backend capability guards remain independent.
- [x] Confirm all migrations are forward-only anonymous classes and every changed/new API has OpenAPI, registered route, capability guard, negative test and generated artifact in the same task.
- [x] Scan for unfinished markers and vague instructions, then run git diff --check.

## Solution Traceability

| Solution requirement | Plan tasks |
| --- | --- |
| Full frontend inventory and business-only permission scope | 0, 1, 6, 11, 12 |
| Code-owned configurable CRUD and custom operations | 1, 2, 3, 4, 5, 6, 10 |
| One operation implies only its page entry, never sibling operations/pages | 0, 3, 4, 5, 8, 11 |
| Directory is display-only and does not grant child pages | 0, 4, 8, 11 |
| Page tree alignment, duplicate view removal, no technical values/scope/fields | 7, 8, 11 |
| User-role valid submission, SoD flow and visible Toast | 9, 11 |
| Existing API capability/scope/field/security and one IAM writer preserved | 0–5, 8, 10–12 |
| Second/third-order impacts, rollback, evidence and maintenance control | 0, 3, 4, 9–12 |

## Document Self-Review Record

Review date: 2026-12-05.

- Spec coverage: every solution section has one or more task references in the Solution Traceability table; the full page inventory is a required Task 0 artifact and gates Task 6 completion.
- Boundary review: explicit pages, derived pages, UI operations, navigation, backend capabilities, scopes and field ceilings remain distinct. UI operation selection persists only the selected operation and derives only its owning page.
- Contract review: ui_permissions, permission_key, operation_key, page_code, expected_version, catalog_version, uiCan, uiCanPage and both table names are consistent across tasks.
- TDD review: each behavior-changing task starts with a concrete failing test and command before implementation.
- Placeholder review: no unfinished markers, unbounded “handle later” steps, or test instructions without assertions remain.
- Safety review: no business algorithm, employee-account lifecycle, payroll/workflow state machine or backend capability guard is removed or weakened.
- Evidence review: real MySQL/HTTP/browser proof is separated from unit tests; unexecuted checks must be NOT RUN, and document-stage work does not claim code gates.
- Remaining gate: ADR-0047 must be Accepted after user confirmation and before any implementation task begins, as required by repository rule 6.

**Self-review result: PASS for the document. Implementation work remains unstarted and awaits user confirmation.**
