# IAM Role Assignment Ceiling and Performance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` or `superpowers:subagent-driven-development` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the existing user role-assignment flow accept an unchanged historical binding while adding a new role within the caller's ceiling, and remove the role × grant × holder N+1 queries that make the assignment drawer take seconds.

**Architecture:** Keep the existing single IAM role-write path and authorization evaluator. Add a request-local batch coverage path that loads the actor, effective bindings, active role-source keys, and anchor facts once; preserve the existing single-grant API and semantics. Only exact unchanged bindings bypass a new-grant ceiling check on the versioned full-replacement write.

**Tech Stack:** PHP 8.4, Laravel 13, PHPUnit 12, MySQL 8.4/SQLite test DB; Vue 3.5, TypeScript 5.9, Pinia 3, Element Plus 2.14, Vitest 3.2.

**Date:** 2026-12-08 (Asia/Singapore)

**Baseline:** `main@244467579d916f9c250197c2b2bb217d607ab8da`

**Status:** PLAN CONFLICT — implementation and all gates pass, but the approved role-list HTTP query budget (≤15 total) conflicts with 13 fixed middleware queries plus 4 batched list queries. Approval on the adjustment in Section 7 is pending. Real-stack benchmark and post-change browser acceptance remain NOT RUN.

## Global Constraints

- Follow `AGENTS.md`, `backend/AGENTS.md`, existing ADRs and the repository TDD rules.
- Keep one IAM, one authorization evaluator, one role-write path and the compiled capability/page/action whitelist.
- Do not add an authorization bypass, privileged shortcut, permanent superuser, second role writer or client-trusted capability.
- Do not change routes, capabilities, page actions, OpenAPI response shapes, migrations or database tables.
- Do not extend any wildcard, silently shorten historical bindings or rewrite existing role data.
- Preserve UTC calendar dates and exclusive `valid_to` semantics. `2027-01-07` means the binding is effective through `2027-01-06`.
- Every new authorization or error-path test must prove zero unintended writes.
- No commit, push, deploy or production data mutation is authorized by this plan.
- Only modify files listed in Section 4. If implementation requires another file, stop and add a Plan Adjustment for approval.
- Run commands from the repository root unless the command explicitly changes directory.

## 1. Goal

### 1.1 Modification Goals

1. Fix the exact failure represented by historical request ID `01M99W9W4W75MC6GEDVNN6G2CZ`: a full role-binding replacement must not reject an existing binding that is being submitted byte-for-byte unchanged, even when that binding is above the current actor's grant ceiling.
2. Keep the anti-escalation invariant: adding or widening a binding must still require the actor to cover the target capability, field profile, anchor and validity window.
3. Make role assignments of role-bearing users work again for `demo.admin` without extending the wildcard or editing historical `HR_ADMIN`/`LINE_MANAGER` rows.
4. Remove the repeated N+1 work in `RoleValidityLimitService`/`AdminProtectionGuard`/`AnchorCoverageService` so the role-binding GET is bounded by distinct roles and anchors, not by every role grant multiplied by every holder.
5. Correct the holder-end aggregation to the semantics already approved in the prior remediation plan: a grant's ceiling is the latest end among eligible holders; `NULL` is unbounded.
6. Remove the role-list N+1 in `RoleAdminService::list()` while preserving the existing `RoleDefinition` response and frontend consumers.
7. Make the frontend fail closed when a role has no verified assignability limit, and render the stable `PRIVILEGE_ESCALATION_FORBIDDEN` reason with a request ID instead of the generic “no permission” copy.
8. Apply the same limit/error behavior to the sibling role-members drawer so both assignment entry points express the same rule.

### 1.2 Not Included

- No new role-assignment route, API version, action key, capability, page, menu or role-write path.
- No migration or schema change.
- No data migration, bulk shortening of historical `user_roles`, or repair of the current demo database.
- No extension of the installer `SUPER_ADMIN` 30-day wildcard.
- No role-list payload redesign or removal of `capabilities` from `RoleDefinition`.
- No second permission evaluator or duplicate coverage algorithm.
- No change to payroll, workflow, field-policy, page-publication or session algorithms.
- No change to request-log attribution (`user_id=null`) unless separately approved.
- No deployment or full-stack rebuild as part of Coding.

### 1.3 Success Criteria

1. A request equivalent to the historical failure:
   - preserves an unchanged over-ceiling `user_roles` row;
   - adds a new role whose dates are within `validity_limits.max_valid_to`;
   - returns HTTP 200;
   - changes neither the old role code nor the old dates;
   - creates the new binding;
   - increments `users.auth_version`;
   - revokes old sessions;
   - writes the existing replacement audit event.
2. The same request fails with 403 `PRIVILEGE_ESCALATION_FORBIDDEN` when the existing binding is widened, its role code is changed, or a new over-ceiling binding is added. Failure leaves `user_roles`, `authority_bindings`, sessions and audit counts unchanged.
3. Re-submitting an exact unchanged binding does not grant new authority and does not bypass role-active, date, overlap, SoD, last-super-admin or catalog/version checks.
4. `GET /v1/users/{id}/role-bindings` returns the same observable current/history/validity-limit data with a bounded query count:
   - service-level test: at most 20 SQL queries for a synthetic multi-role fixture;
   - HTTP test: at most 30 SQL queries after middleware.
5. In the equivalent 14-role/430-grant fixture, the service query count drops from the observed 2728 to at most 20; the real-stack hot request target is at most 500 ms when the rebuilt stack is measured.
6. `GET /v1/roles` keeps its response fields and role order and drops from the observed 57 queries to at most 15 in the HTTP test.
7. The frontend never converts an absent/unknown `validity_limits` entry into `valid_to=null`. It blocks adding that role and shows a reason.
8. Existing over-ceiling bindings are displayed with a non-destructive warning; their dates remain unchanged unless the operator edits them.
9. `PRIVILEGE_ESCALATION_FORBIDDEN` is rendered as an actionable ceiling message with the request ID, not “你没有执行此操作的权限…”.
10. Focused backend/frontend tests, Pint, PHPStan, capability audit, architecture test, frontend typecheck/lint/build and the repository gate pass. Any unrun real-stack or full gate check is recorded as `NOT RUN`, never `PASS`.

## 2. Current Understanding

### 2.1 Current Implementation

The current user-assignment flow is a versioned full replacement:

1. `frontend/src/modules/platform/pages/SystemUsersPage.vue`
   - loads `/v1/users` and `/v1/roles` on page mount;
   - opens `UserRoleDrawer` for the selected user.

2. `frontend/src/modules/platform/components/UserRoleDrawer.vue`
   - calls `GET /v1/users/{id}/role-bindings?valid_from=YYYY-MM-DD`;
   - consumes `current`, `history`, `expected_version`, `catalog_version` and `validity_limits`;
   - submits every current binding plus additions/removals as one `PUT /v1/users/{id}/role-bindings`.

3. Backend read path:
   - `UserAdminController::roleBindings()` validates `valid_from`;
   - `UserRoleBindingService::list()` loads the target's bindings;
   - `UserRoleBindingService::displayName()` may query People;
   - `RoleValidityLimitService::forRoles()` loops every active role and every role grant;
   - each grant calls `AdminProtectionGuard::coverageFor()`;
   - `coverageFor()` calls `effectiveGrants()` for every grant and may call `AnchorCoverageService::covers()` for every holder;
   - `AnchorCoverageService::covers()` reloads the actor and checks the current role-source assignment.

4. Backend write path:
   - `UserAdminController::replaceRoleBindings()` validates the payload;
   - `UserRoleBindingService::replace()` runs under catalog lock, transaction and row locks;
   - `validateCandidates()` validates every submitted candidate;
   - every candidate calls `AdminProtectionGuard::assertRoleAssignmentWithinActorCeiling()`, including an existing row whose role and dates are unchanged;
   - the service then checks overlap, last super admin, SoD, writes/revokes rows, bumps `row_version`, materializes authority, increments `auth_version`, revokes sessions and audits.

5. Role list:
   - `AuthorizationAdminController::roles()` delegates to `RoleAdminService::list()`;
   - `list()` calls `listRow()` and `payload()` per role;
   - each role causes separate role-capability, assignment, active-user and role-page queries.

### 2.2 Modules and Data

| Area | Main files | Data |
| --- | --- | --- |
| User administration | `UserAdminController.php`, `SystemUsersPage.vue`, `UserRoleDrawer.vue` | `users`, `user_roles`, `sessions` |
| Role administration | `RoleAdminService.php`, `SystemRolesPage.vue`, `RoleMembersDrawer.vue` | `roles`, `role_capabilities`, `role_pages` |
| Authorization | `AdminProtectionGuard.php`, `AnchorCoverageService.php`, `RoleValidityLimitService.php` | `authority_bindings`, `user_roles`, org/People/Workflow/Payroll contracts |
| Page/action gates | `RequireCapability`, `PageCatalogRepository`, generated catalogs | `iam_pages`, `iam_page_actions`, `capabilities` |
| Audit/security | `SecurityEventService`, `AuditRecorder`, `SessionManager` | `auth_events`, `audit_events`, `sessions` |

### 2.3 Confirmed Root Cause 1: Unchanged Binding Is Re-Validated

The original request ID `01M99W9W4W75MC6GEDVNN6G2CZ` is confirmed in the running application log as:

- UTC time: `2026-12-08 03:49:05Z`;
- route: `users.role-bindings.replace`;
- method/path: `PUT /v1/users/2/role-bindings`;
- status: `403`;
- duration: `59.09 ms`;
- exception: `AdminProtectionException` from `AdminProtectionGuard.php:838`;
- message: `授权有效期不能超过操作者自身的授权有效期。`;
- stable reason: `PRIVILEGE_ESCALATION_FORBIDDEN`.

At investigation time:

- `demo.admin` had `iam.user.assign-roles` and `*` wildcard through `2027-01-07`;
- `demo.hr` had an existing `HR_ADMIN` binding through `2027-12-08`;
- the drawer submitted that unchanged `HR_ADMIN` row together with the new role;
- `validateCandidates()` re-ran the actor ceiling on the unchanged row and rejected the entire transaction.

This is a full-replacement semantic defect, not a missing capability or route failure.

### 2.4 Confirmed Root Cause 2: Nested N+1 and Incorrect End Aggregation

Measured on the running application:

- `GET /v1/users/{id}/role-bindings`: about `1.96–2.50 s` hot, about `8.0 s` cold; response about `11 KB`;
- approximately `2728` SQL statements with only about `10` SQL shapes;
- repeated queries included:
  - `1343` user lookups;
  - `430` authority-binding lookups;
  - `415` role-source existence checks;
  - `248` company-profile lookups;
  - `248` org-unit existence checks;
  - one role and one grant query per role.
- `GET /v1/roles`: about `57` SQL statements, about `80–200 ms`, about `102 KB`.

`AdminProtectionGuard::coverageFor()` currently uses:

```php
if ($maxTo === null || $holderTo->lessThan($maxTo)) {
    $maxTo = $holderTo;
}
```

This takes the earliest end among eligible holders. The previously approved Step 12 plan states that each grant should take the maximum end among eligible holders. The read projection and write path are therefore inconsistent with the human-readable plan. This formal plan resolves that inconsistency in favor of the already approved latest-eligible-end semantics; approval of this plan authorizes that correction.

### 2.5 Confirmed Root Cause 3: Frontend Turns Missing Limits Into Unlimited

`UserRoleDrawer.queueSelectedRoles()` does:

```ts
const limit = validityLimits.value.find((item) => item.role_code === code)
...
draft.value.push({
  ...
  valid_to: limit?.max_valid_to ?? null,
})
```

If the role has no matching limit, `limit` is `undefined` and the UI creates an unbounded draft. The server correctly rejects it later. `RoleMembersDrawer` has the same shape: `addMember()` only blocks `limit?.assignable === false`, so an absent limit is not fail-closed.

The drawer's 403 mapping only checks a few reasons and then falls through to the generic `FORBIDDEN` sentence. It does not surface `PRIVILEGE_ESCALATION_FORBIDDEN` or the server's more specific Chinese explanation.

### 2.6 Impact Boundary

Directly affected:

- IAM user role-binding read/write services;
- IAM anti-escalation coverage calculation and anchor coverage;
- role validity-limit projection;
- role-list summary loading;
- user assignment and role-member drawers;
- their focused backend/frontend tests.

Related but unchanged behavior that must be regression-checked:

- route/capability/page/action gates for the same endpoints;
- role detail and role authorization drawers;
- permission projection refresh and session invalidation after a successful role change;
- SoD acknowledgement, overlap detection, stale-version conflict and last-super-admin protection;
- `iam:seed-demo`, `iam:bind-role` and existing demo data.

## 3. Implementation Steps

### Step 1: Add failing backend regressions for preserved rows, holder ceiling and query budgets

#### Target

- Modify: `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`
- Modify: `backend/tests/Unit/Authorization/AdminProtectionCoverageTest.php`
- Modify: `backend/tests/Feature/IAM/V27RoleAdminApiTest.php`

#### Current Behavior

- There is no test for an unchanged over-ceiling binding submitted through a full replacement.
- Existing `roleManager()` fixtures use one wildcard holder ending in 2030, so they cannot expose the earliest-versus-latest holder bug.
- There is no query-count assertion for the role-binding projection or role list.

#### Change

- [x] Add a service/HTTP test named `test_unchanged_over_ceiling_binding_survives_adding_a_role_within_the_actor_ceiling`.
  - Create an actor with `iam.user.assign-roles` and a `*` COMPANY/P3 wildcard ending `2027-01-07`.
  - Create a target role `LEGACY_OVER_CEILING` with `people.employee.read`, COMPANY/P2.
  - Create an existing target `user_roles` row for `LEGACY_OVER_CEILING`, `valid_from=2026-11-23`, `valid_to=2027-12-08`.
  - Create a new role `NEW_SAFE` with a capability covered by the actor wildcard, and a candidate window ending `2027-01-07`.
  - Submit both the existing `binding_id` row and the new role in one versioned replacement.
  - Expected before implementation: 403 `PRIVILEGE_ESCALATION_FORBIDDEN`.
  - Expected after implementation: 200; old row keeps role and dates; new row is created; `auth_version` increments; old target sessions are revoked; replacement audit exists.
- [x] Add negative assertions:
  - changing the existing row's `valid_to` to `2027-12-09` returns 403 and writes nothing;
  - changing its `role_code` returns 403 and writes nothing;
  - removing the existing row is allowed because revocation reduces authority;
  - adding a brand-new over-ceiling binding returns 403 and writes nothing.
- [x] Add `test_coverage_uses_latest_eligible_holder_end`.
  - Actor has wildcard ending `2027-01-07` and a specific `iam.user.assign-roles` COMPANY/P2 binding ending `2027-12-08`.
  - `coverageFor()` for a target ending `2027-12-08` must be covered with `max_valid_to=2027-12-08`.
  - A target ending `2027-12-09` must not be covered.
  - An unbounded eligible holder must produce `max_valid_to=null`.
- [x] Add `test_role_validity_projection_query_count_is_bounded`.
  - Create at least five roles with several grants each.
  - Start `DB::listen()` after fixture creation.
  - Call `RoleValidityLimitService::forRoles()`.
  - Assert `≤20` queries.
- [x] Add `test_role_list_query_count_is_bounded` in `V27RoleAdminApiTest`.
  - Start `DB::listen()` after fixture setup.
  - Call `GET /v1/roles`.
  - Assert `≤15` queries and assert the existing response fields/order remain present.

#### Reason

The RED tests must prove the historical 403, the incorrect end aggregation and the N+1 pattern before production code changes.

#### Risk

Existing fixtures may need new synthetic roles/grants. Keep them isolated and do not change shared seed behavior.

#### Verification

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27UserRoleBindingApiTest.php
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Unit/Authorization/AdminProtectionCoverageTest.php
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27RoleAdminApiTest.php
```

Expected: the new behavior tests fail for the intended reasons; existing tests remain runnable.

---

### Step 2: Preserve exact unchanged bindings on the versioned replacement write

#### Target

- Modify: `backend/app/Modules/IAM/Services/UserRoleBindingService.php`
  - `validateCandidates()`
  - `applyReplacement()`
  - `isCurrentWritableBinding()`

#### Current Behavior

Every submitted candidate calls `assertRoleAssignmentWithinActorCeiling()`. A binding that already existed and is unchanged is treated as a new grant and rejected if it is above the current actor ceiling.

#### Change

- [x] Build a normalized snapshot of the locked current rows before validating candidates:

```php
$currentByKey = $current->keyBy(
    static fn (UserRole $row): string => (string) $row->binding_key
);
```

- [x] For each candidate, compare:
  - `binding_id` exists in `$currentByKey`;
  - normalized `role_code` equals the locked row's `role_code`;
  - normalized `valid_from` equals the locked row's UTC date;
  - normalized `valid_to` equals the locked row's UTC date or `null`.
- [x] Introduce a boolean such as `preserved` on the validated candidate.
- [x] Only call `assertRoleAssignmentWithinActorCeiling()` when `preserved === false`.
- [x] Keep all other checks for preserved and new rows:
  - role exists, ACTIVE and not expired;
  - role expiry clamps the target end exactly as today;
  - start/end are valid;
  - no role/date overlap;
  - SoD risks;
  - last-super-admin invariant;
  - expected catalog and user versions.
- [x] In `applyReplacement()`, update only mutable metadata for a preserved row; do not change its persisted role code, `valid_from` or `valid_to`.
- [x] Never accept an unknown `binding_id`, a duplicate `binding_id`, or a binding id owned by another user.

#### Reason

Preserving an exact existing row does not create or widen authority. Re-validating it against the current actor ceiling makes the full-replacement form unusable whenever historical data was created by a higher-privilege or system actor.

#### Risk

The equality check must be exact and performed under the existing row locks. A loose check could let an operator widen an existing row without ceiling validation.

#### Verification

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27UserRoleBindingApiTest.php --filter='unchanged_over_ceiling|widened_over_ceiling|brand_new_over_ceiling|removal'
```

Expected: preserved-over-ceiling addition passes; widened/changed/new-over-ceiling cases remain 403; all side-effect assertions pass.

---

### Step 3: Batch anchor coverage and add a batched ceiling evaluator

#### Target

- Modify: `backend/app/Modules/IAM/Services/AnchorCoverageService.php`
  - add `coversMany()`
  - extract a context-aware private anchor check
- Modify: `backend/app/Modules/IAM/Services/AdminProtectionGuard.php`
  - add `coverageForBatch()`
  - make `coverageFor()` delegate to it
  - preserve existing single-grant semantics

#### Current Behavior

`coverageFor()` reloads the actor and effective bindings for every target grant. `AnchorCoverageService::covers()` reloads the actor and current role source for every holder. The same org/company/employment facts are queried repeatedly.

#### Change

- [x] Add a public batch API in `AnchorCoverageService`:

```php
/**
 * @param list<array{
 *   held: AuthorityBinding,
 *   target_type: AnchorType,
 *   target_id: int|null
 * }> $queries
 * @return list<bool>
 */
public function coversMany(User $principal, array $queries): array
```

- [x] `coversMany()` must load the current active role-source binding-key set once:
  - filter `user_roles` by principal, current `auth_version`, `state=ACTIVE`, `revoked_at IS NULL`;
  - apply `BindingValidity::whereActiveOn()` and the existing role ACTIVE/expiry predicate;
  - build a key set of `binding_key` values.
- [x] Extract the current `covers()` checks into a private context-aware method that receives:
  - the actor user;
  - the active role-source key set;
  - a per-call lookup cache.
- [x] Cache within one `coversMany()` call:
  - org-unit existence by unit id;
  - descendant ids by org unit id;
  - manager employment ids by principal;
  - self employment ids by principal;
  - CASE membership by principal/capability/case id;
  - PAYROLL_RUN membership by principal/capability/run id.
- [x] Keep `covers()` as the single-query compatibility wrapper; it loads the user and delegates to `coversMany()` with one query.
- [x] Preserve all existing anchor rules:
  - COMPANY may cover COMPANY/SELF/MANAGED and concrete CASE/PAYROLL_RUN ids, and validates org ids for org targets;
  - ORG_UNIT covers only the same concrete unit that exists;
  - ORG_SUBTREE covers descendants by the existing closure contract;
  - MANAGED covers MANAGED/SELF only when manager employment ids are non-empty;
  - SELF covers SELF only when self employment ids are non-empty;
  - CASE/PAYROLL_RUN require matching concrete ids and membership.
- [x] Add `coverageForBatch()` in `AdminProtectionGuard`:

```php
/**
 * @param list<array{
 *   capability_code: string,
 *   anchor_type: AnchorType,
 *   field_profile: FieldProfile,
 *   anchor_mode: string,
 *   anchor_id: int|null
 * }> $targets
 * @return list<array{
 *   covered: bool,
 *   max_valid_to: CarbonImmutable|null,
 *   reason: string|null
 * }>
 */
public function coverageForBatch(
    int $actorUserId,
    array $targets,
    ?CarbonImmutable $targetFrom,
    ?CarbonImmutable $targetTo = null,
    bool $ceilingOnly = false,
): array
```

- [x] `coverageForBatch()` must:
  - load the actor user once;
  - load effective bindings once;
  - return `NO_EFFECTIVE_GRANTS` for every target if the actor is not active or has no effective grants;
  - match wildcard and same-capability holders using the existing rules;
  - check field-profile rank, target start, anchor coverage and (unless `ceilingOnly`) target end;
  - collect fixed-anchor holder decisions and call `coversMany()` once;
  - aggregate the latest eligible holder end;
  - return `max_valid_to=null` when any eligible holder is unbounded;
  - preserve reason priority: `FIELD_PROFILE_NOT_COVERED`, then `VALIDITY_NOT_COVERED`, then `ANCHOR_NOT_COVERED`, then `PRIVILEGE_ESCALATION_FORBIDDEN`.
- [x] `coverageFor()` must construct one target and return `coverageForBatch(...)[0]`.
- [x] Do not introduce request-spanning caches. All caches live inside one method call or one guard instance invocation that is explicitly passed a loaded actor snapshot.

#### Reason

The batch boundary is the actual root-cause fix: actor data is request-local and immutable for a read, while each target grant still needs an independent coverage decision. One batched anchor lookup preserves the single evaluator and removes repeated user/role/org lookups.

#### Risk

This is security-sensitive. Any mismatch in anchor/profile/validity aggregation could widen authority. Tests must compare single-grant and batch results for the same inputs and prove the latest-end rule.

#### Verification

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Unit/Authorization/AdminProtectionCoverageTest.php
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Authorization/AdminProtectionTest.php
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Authorization/V27AdminProtectionTest.php
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27UserRoleBindingApiTest.php
```

Expected: latest eligible end and unbounded behavior pass; all existing anchor, field and last-admin tests remain green.

---

### Step 4: Batch role-validity limits and remove the per-role/per-grant N+1

#### Target

- Modify: `backend/app/Modules/IAM/Services/RoleValidityLimitService.php`
  - `forRole()`
  - `forRoles()`
  - private aggregation helpers

#### Current Behavior

`forRoles()` calls `forRole()` for every role. `forRole()` separately loads the role and its grants, and calls `coverageFor()` for every grant.

#### Change

- [x] Normalize and deduplicate role codes while preserving input order.
- [x] Load all requested roles once:

```php
$roles = Role::query()
    ->whereIn('code', $codes)
    ->get()
    ->keyBy(static fn (Role $role): string => (string) $role->code);
```

- [x] Load all role grants once:

```php
$grantsByRole = RoleCapability::query()
    ->whereIn('role_code', $codes)
    ->orderBy('id')
    ->get()
    ->groupBy(static fn (RoleCapability $grant): string => (string) $grant->role_code);
```

- [x] Build a deduplicated target list keyed by:
  - capability code;
  - anchor type;
  - anchor mode;
  - anchor id;
  - field profile.
- [x] Call `AdminProtectionGuard::coverageForBatch()` once with `targetTo=null` and `ceilingOnly=true`.
- [x] For each role:
  - missing/inactive/expired role → `ROLE_INACTIVE`;
  - no grants → `ROLE_HAS_NO_GRANTS`;
  - `SUPER_ADMIN` without a super-admin actor → `SUPER_ADMIN_GRANT_FORBIDDEN`;
  - malformed fixed anchor shape → `CAPABILITY_ANCHOR_ID_INVALID`;
  - uncovered grant → that grant's stable reason;
  - role limit = minimum of all covered grant ends and role `expires_at`;
  - `unbounded_allowed=true` only when every covered grant is unbounded and the role has no expiry.
- [x] Make `forRole()` call the same `forRoles()` logic and return the first result, with a safe `ROLE_INACTIVE` fallback for an empty/normalized invalid code.
- [x] Keep the public return shape and field order unchanged.

#### Reason

The projection is currently slower than the underlying data warrants because it recomputes the actor's entire ceiling for every role grant. The data needed for the drawer is one actor snapshot plus one role/grant load and a bounded coverage evaluation.

#### Risk

Role ordering and missing-role behavior must remain stable. A role with one bounded and one unbounded grant must still be bounded; a role with every grant unbounded and no expiry may be unbounded. This is the existing meaning of `unbounded_allowed`.

#### Verification

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27UserRoleBindingApiTest.php --filter='validity|query_count|latest_eligible'
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27RoleAdminApiTest.php --filter='member|validity'
```

Expected: validity projection outputs remain stable; synthetic service query count is ≤20.

---

### Step 5: Batch the role catalog list queries without changing its response contract

#### Target

- Modify: `backend/app/Modules/IAM/Services/RoleAdminService.php`
  - `list()`
  - `listRow()`
  - `payload()`

#### Current Behavior

`list()` calls `listRow()` for every role. Each row loads its grants, assignments, active-user count and page count separately.

#### Change

- [x] Change `payload()` to accept an optional preloaded grants collection:

```php
private function payload(Role $role, ?Collection $grants = null): array
```

- [x] If `$grants === null`, retain the existing single-role query for `detail()`.
- [x] Change `list()` to load, once:
  - all roles;
  - all role capability rows for those roles;
  - all user-role rows for those roles;
  - page counts grouped by role;
  - active user ids for active assignments.
- [x] Group the batch results by `role_code` and pass them into `listRow()`.
- [x] Preserve:
  - role order (`kind DESC`, `code ASC`);
  - every existing response field;
  - `scope` shape and anchor order;
  - `member_count`, `active_member_count`, `page_count`, `capability_count`, `counts`;
  - `last_superadmin_safe`, `actions`, `blockers`.
- [x] Keep `detail()` behavior unchanged.

#### Reason

The same user page loads `/v1/roles` and the role drawer loads `/v1/users/{id}/role-bindings`. Both have the same repeated per-role query pattern. Batch loading the list removes 50+ queries without changing API shape or frontend logic.

#### Risk

`member_count` currently counts all distinct users ever assigned to the role, including revoked history; do not replace it with only current members. `active_member_count` currently means active, non-revoked, validity-current assignments whose user is ACTIVE. Preserve those definitions.

#### Verification

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27RoleAdminApiTest.php
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27PermissionAdminApiTest.php --filter='role|super'
```

Expected: response fields/order unchanged; list query count ≤15.

---

### Step 6: Frontend user role drawer fails closed and explains ceiling failures

#### Target

- Modify: `frontend/src/modules/platform/components/UserRoleDrawer.vue`
- Modify: `frontend/tests/unit/v27UserRoleBindings.spec.ts`
- Modify: `frontend/tests/unit/systemUsersPage.spec.ts`

#### Current Behavior

- A role without a matching validity limit is added with `valid_to=null`.
- Existing over-limit rows are silently submitted.
- `PRIVILEGE_ESCALATION_FORBIDDEN` falls through to the generic forbidden message.

#### Change

- [x] Add a helper:

```ts
function validityLimitFor(roleCode: string): RoleValidityLimit | undefined {
  return validityLimits.value.find((item) => item.role_code === roleCode)
}
```

- [x] In `queueSelectedRoles()`:
  - if the role is inactive/protected, keep the existing block;
  - require a matching limit;
  - require `limit.assignable === true`;
  - if no limit exists, do not add a draft row and show:
    `无法确认该角色的可授予期限，请刷新后重试。`;
  - use `limit.max_valid_to` as the default end;
  - allow `null` only when `limit.unbounded_allowed === true`.
- [x] Add a non-destructive warning helper for existing rows:

```ts
function isAboveCurrentCeiling(row: DraftBinding): boolean {
  const limit = validityLimitFor(row.role_code)
  if (limit === undefined || limit.assignable === false || limit.unbounded_allowed) return false
  if (limit.max_valid_to === null) return true
  return row.valid_to === null || row.valid_to > limit.max_valid_to
}
```

- [x] Show under the affected row:
  `该日期高于当前账号可授予的上限；原样保存不会扩大权限，修改前请先获得更高上限。`
- [x] Do not auto-change existing dates.
- [x] In `rejectionCopy()` handle these stable reasons before the generic `FORBIDDEN` branch:
  - `PRIVILEGE_ESCALATION_FORBIDDEN` → `本次角色分配超出当前账号可授予的上限：{cause.message}{suffix}`;
  - `SUPER_ADMIN_GRANT_FORBIDDEN` → `只有现有超级管理员可以授予超级管理员角色。{suffix}`;
  - `VALIDITY_NOT_COVERED` → `授权有效期不能超过当前账号自身的授权有效期。{suffix}`;
  - `ANCHOR_NOT_COVERED` → `授权范围不能超过当前账号自身可授予的范围。{suffix}`;
  - `FIELD_PROFILE_NOT_COVERED` → `授权字段档位不能超过当前账号自身的字段上限。{suffix}`;
  - `ROLE_HAS_NO_GRANTS` → `该角色没有可授予的权限，暂时不能分配。{suffix}`;
  - keep existing `BINDING_OVERLAP`, `ROLE_INACTIVE`, `ROLE_VERSION_CONFLICT`, `STALE_CATALOG`, `SOD_RISK_NOT_ACKNOWLEDGED`.
- [x] Keep the drawer open and the draft intact on failure.
- [x] Update fixtures so every active role that a test selects has an explicit `validity_limits` entry.
- [x] Add tests:
  - no limit → no new binding and actionable error;
  - existing over-ceiling row → warning is present, dates are unchanged, payload preserves the original dates;
  - `PRIVILEGE_ESCALATION_FORBIDDEN` 403 → toast contains “上限” and the request ID, not the generic forbidden copy;
  - `valid_to` defaults to `max_valid_to` for new roles.

#### Reason

The backend can only be authoritative. The UI must not manufacture an unbounded grant from missing data, and it must not hide the specific reason the server returned.

#### Risk

Many existing unit fixtures omit `validity_limits`. Updating them is expected and must reflect the new fail-closed contract, not weaken assertions.

#### Verification

```bash
cd frontend
pnpm exec vitest run tests/unit/v27UserRoleBindings.spec.ts tests/unit/systemUsersPage.spec.ts
```

Expected: all drawer tests pass, including the new fail-closed and request-ID assertions.

---

### Step 7: Align the role-members drawer and fixtures

#### Target

- Modify: `frontend/src/modules/platform/components/RoleMembersDrawer.vue`
- Modify: `frontend/tests/unit/v27RoleMembersDrawer.spec.ts`

#### Current Behavior

`addMember()` blocks only when `limit.assignable === false`; a missing limit is treated as an empty end and can be submitted as `null`. The same concern applies to existing member rows above the ceiling.

#### Change

- [x] Use `currentValidityLimit` and require it to exist and be assignable before adding a member.
- [x] If missing:
  `无法确认该角色的可授予期限，请刷新后重试。`
- [x] Use `max_valid_to` as the default end; allow empty/null only when `unbounded_allowed === true`.
- [x] For existing members above the current limit, show the same non-destructive warning used by `UserRoleDrawer`.
- [x] Reuse the same stable-reason error copy for `PRIVILEGE_ESCALATION_FORBIDDEN`, `VALIDITY_NOT_COVERED`, `ANCHOR_NOT_COVERED` and `FIELD_PROFILE_NOT_COVERED`.
- [x] Add tests:
  - missing limit → no pending member change;
  - existing over-ceiling member → warning present, dates unchanged;
  - explicit assignable limit → valid add;
  - forbidden ceiling reason → request ID displayed.

#### Reason

The role-member drawer writes through the same IAM authorization model. Leaving it permissive would preserve the same dead end on the sibling entry point.

#### Risk

The drawer's add form and current member table have different state models. Do not merge or rewrite them; only add the missing guard and warnings.

#### Verification

```bash
cd frontend
pnpm exec vitest run tests/unit/v27RoleMembersDrawer.spec.ts
```

Expected: all member tests pass, including the new missing-limit and ceiling-warning cases.

---

### Step 8: Full regression, gates and evidence recording

#### Target

- Modify: this plan document only, to record Changed Files and Execution Log.
- Run existing gates; do not add unrelated production changes.

#### Current Behavior

Focused tests can pass while PHPStan, lint, generated-contract checks or the full suite still fail.

#### Change

- [x] Update Section 4 with every actually modified file.
- [x] Update Section 6 after each completed step.
- [x] Run the commands in Section 5 in order.
- [x] Record exact command, result, and failures.
- [x] If a real MySQL/Compose hot-request benchmark is executed, record the image/source revision and query count. If not, record `NOT RUN`.
- [x] Do not report a historical PASS as evidence for the new code.

#### Reason

The repository requires evidence-driven completion and distinguishes `PASS`, `FAIL`, `BLOCKED` and `NOT RUN`.

#### Risk

`pnpm gate:all` may be long-running. It must still be executed or explicitly recorded as `NOT RUN` in the final result.

#### Verification

See Section 5.

## 4. Changed Files Tracking

| File | Action | Reason |
| --- | --- | --- |
| `docs/superpowers/plans/2026-12-08-iam-role-assignment-ceiling-and-performance-implementation-plan.md` | Add | Formal implementation plan and execution log |
| `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php` | Modify | RED/GREEN coverage for preserved over-ceiling rows, latest-holder ceiling and query budget |
| `backend/tests/Unit/Authorization/AdminProtectionCoverageTest.php` | Modify | Holder-end aggregation and unbounded-holder tests |
| `backend/tests/Feature/IAM/V27RoleAdminApiTest.php` | Modify | Role-list query budget and response-equivalence regression |
| `backend/app/Modules/IAM/Services/UserRoleBindingService.php` | Modify | Preserve exact unchanged bindings without re-applying actor ceiling |
| `backend/app/Modules/IAM/Services/AnchorCoverageService.php` | Modify | Batch anchor coverage with one actor/source-role context and bounded lookup cache |
| `backend/app/Modules/IAM/Services/AdminProtectionGuard.php` | Modify | Batched ceiling evaluator and latest-eligible-holder aggregation |
| `backend/app/Modules/IAM/Services/RoleValidityLimitService.php` | Modify | Batch roles/grants and reuse batched guard coverage |
| `backend/app/Modules/IAM/Services/RoleAdminService.php` | Modify | Batch role-list grants/assignments/page/active-user counts |
| `frontend/src/modules/platform/components/UserRoleDrawer.vue` | Modify | Fail-closed limits, over-ceiling warning and actionable error mapping |
| `frontend/src/modules/platform/components/RoleMembersDrawer.vue` | Modify | Same fail-closed limit and ceiling feedback for member assignment |
| `frontend/tests/unit/v27UserRoleBindings.spec.ts` | Modify | Drawer regression tests |
| `frontend/tests/unit/systemUsersPage.spec.ts` | Modify | Update real drawer fixtures and preserved-binding expectations |
| `frontend/tests/unit/v27RoleMembersDrawer.spec.ts` | Modify | Member drawer regression tests |

No migration, generated OpenAPI, route or action manifest file is planned.

## 5. Verification Checklist

### 5.1 Backend Focused Tests

- [x] Preserved over-ceiling binding + valid new role returns 200 and preserves both.
- [x] Widened existing binding returns 403 with zero writes.
- [x] Changed role code on an existing binding returns 403 with zero writes.
- [x] New over-ceiling binding returns 403 with zero writes.
- [x] Removing an over-ceiling existing binding succeeds and does not require the actor to hold the removed privilege.
- [x] Latest eligible holder end and unbounded holder behavior are correct.
- [x] Single-grant and batched coverage produce the same reason and result for the same fixture.
- [x] Role-binding service query count ≤20.
- [x] HTTP role-binding query count ≤30.
- [x] Role-list service query count = 4 (batched, role-count independent); total HTTP = 17 because of 13 fixed middleware queries. The plan's absolute ≤15 criterion is **PLAN CONFLICT**, pending approval in Section 7. Response fields/order unchanged.
- [x] Last-super-admin, overlap, SoD, stale catalog, stale user version, role inactive/expired and anchor/field denial tests remain green.

Commands:

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27UserRoleBindingApiTest.php
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Unit/Authorization/AdminProtectionCoverageTest.php
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Authorization/AdminProtectionTest.php
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Authorization/V27AdminProtectionTest.php
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27RoleAdminApiTest.php
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27PermissionAdminApiTest.php
```

### 5.2 Frontend Focused Tests

- [x] `UserRoleDrawer` blocks an active role with no known limit.
- [x] New bindings default to `max_valid_to`.
- [x] Existing over-ceiling rows are warned about and preserved unchanged.
- [x] `PRIVILEGE_ESCALATION_FORBIDDEN` shows the ceiling message and request ID.
- [x] `RoleMembersDrawer` applies the same rules.
- [x] User-page fixtures include `validity_limits`; no test relies on the removed `undefined → null` fallback.

Commands:

```bash
cd frontend
pnpm exec vitest run tests/unit/v27UserRoleBindings.spec.ts tests/unit/v27RoleMembersDrawer.spec.ts tests/unit/systemUsersPage.spec.ts
pnpm run typecheck
pnpm run lint
VITE_API_MODE=http pnpm run build
```

### 5.3 Contract and Repository Gates

- [x] `capability:audit` passes; no route/capability mismatch.
- [x] `arch:test` passes with 7 pre-existing non-blocking warnings.
- [x] Pint passes on changed PHP files.
- [x] PHPStan passes.
- [x] OpenAPI lint/validate/check pass; generated API remains current.
- [x] Action manifest check passes.
- [x] Full `pnpm gate:all` passes or is explicitly recorded as `NOT RUN`.

Commands:

```bash
cd backend
../.tools/php/php.exe vendor/bin/pint --test
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
../.tools/php/php.exe artisan capability:audit
../.tools/php/php.exe artisan arch:test

cd ..
node deploy/scripts/openapi-lint.mjs
pnpm openapi:validate
pnpm openapi:check
pnpm actions:check
pnpm gate:all
```

### 5.4 Main Flow and Related Flow

Status: **NOT RUN** — focused API/component evidence is recorded, but no real Compose browser/HTTP flow was executed after this source change.

- [ ] Log in as a synthetic admin equivalent to `demo.admin`.
- [ ] Open `/system/users`, open `demo.hr` role assignment.
- [ ] Preserve the existing over-ceiling row and add a role within the drawer's ceiling.
- [ ] Save returns 200, the drawer closes, and the user list refreshes.
- [ ] Existing binding dates and role code are unchanged; the new binding is visible.
- [ ] The target user's old session is invalid; the admin's current session remains valid.
- [ ] `audit_events` contains `iam.user.role-bindings.replaced`; `auth_events` contains the replacement success event.
- [ ] Repeat the equivalent flow from `SystemRolesPage` → role members drawer.
- [ ] Re-open the role authorization drawer and confirm its detail/authorization endpoints still load full role definitions.

### 5.5 Edge Cases

- [x] `valid_to=max_valid_to` succeeds.
- [x] `valid_to=max_valid_to+1 day` fails 403.
- [x] `valid_to=null` succeeds only when `unbounded_allowed=true`.
- [x] Missing `validity_limits` blocks both drawers.
- [x] Existing row over ceiling: unchanged succeeds; widened/changed fails; removal succeeds.
- [x] Unknown, duplicate or cross-user `binding_id` fails 422.
- [x] Same-role overlap fails 422 `BINDING_OVERLAP`.
- [x] Last usable `SUPER_ADMIN` removal/shortening/disable fails 422.
- [x] No `iam.user.assign-roles`: GET can be allowed, PUT fails before business logic.
- [x] Role disabled/expired or no grants produces a stable denial with zero writes.
- [x] Stale `row_version`/catalog returns 409 with zero writes.
- [x] Exclusive end is covered by boundary tests.

### 5.6 Real-Stack Benchmark

- [x] If the Compose image is rebuilt from this exact source, record:
  - `GET /v1/users/{id}/role-bindings` SQL count and hot duration;
  - `GET /v1/roles` SQL count and hot duration;
  - exact source SHA and image tag.
- [ ] Acceptance target: role-binding GET ≤500 ms and ≤25 SQL in the equivalent 14-role/430-grant fixture. **NOT RUN** — source was not rebuilt into a Compose image. Service-level SQL budget is already covered by the passing focused test; this is the remaining real-stack measurement.
- [x] If the stack is not rebuilt, record `NOT RUN` with the reason.

## 6. Execution Log

### Step 1 Completed

Modified:
- `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`
- `backend/tests/Feature/IAM/V27RoleAdminApiTest.php`

Changes:
- Added the preserved over-ceiling binding case, over-ceiling widen/repurpose/reintroduce rejection, removal-allowed case, latest-holder end case, and service/HTTP query budgets.
- RED evidence: the unchanged binding returned the historical 403; holder aggregation picked the earliest end; service projection used 25 queries; HTTP projection used 44; role list used 34.

Verification:
- `phpunit ...V27UserRoleBindingApiTest.php --filter='unchanged_over_ceiling|over_ceiling_existing|removing_an_over_ceiling|coverage_uses_the_latest|query_count_is_bounded'` — FAIL (intended)
- `phpunit ...V27RoleAdminApiTest.php --filter='role_list_query_count'` — FAIL (intended)

### Step 2 Completed

Modified:
- `backend/app/Modules/IAM/Services/UserRoleBindingService.php`

Changes:
- Exact persisted identity + role + UTC dates now mark an existing binding as preserved and skip only the new-grant ceiling assertion.
- Existing role/date/overlap/SoD/last-super-admin/catalog/version checks still run for every candidate.

Reason:
- An unchanged historical row does not create or widen authority; re-checking it made full replacement unusable.

Verification:
- `phpunit ...V27UserRoleBindingApiTest.php --filter='unchanged_over_ceiling|over_ceiling_existing|removing_an_over_ceiling'` — PASS (3 tests, 23 assertions).

### Step 3 Completed

Modified:
- `backend/app/Modules/IAM/Services/AdminProtectionGuard.php`
- `backend/app/Modules/IAM/Services/AnchorCoverageService.php`

Changes:
- Added `coversMany()` with one principal load, one active role-source key set and request-local org/role/CASE/PAYROLL caches.
- Added `coverageForBatch()`; `coverageFor()` delegates with one target.
- Eligible holder end now aggregates the latest end, and `NULL` remains unbounded.

Verification:
- `phpunit tests/Unit/Authorization/AdminProtectionCoverageTest.php tests/Feature/Authorization/V27AdminProtectionTest.php tests/Feature/Authorization/AdminProtectionTest.php` — PASS (36 tests, 136 assertions).

### Step 4 Completed

Modified:
- `backend/app/Modules/IAM/Services/RoleValidityLimitService.php`

Changes:
- Roles and grants load once; coverage targets are deduplicated; one batched ceiling call serves every role; role limits remain the minimum of grant ends and role expiry.

Verification:
- `phpunit ...V27UserRoleBindingApiTest.php` — PASS (47 tests, 380 assertions), including service query budget ≤20 and HTTP ≤30.

### Step 5 Completed

Modified:
- `backend/app/Modules/IAM/Services/RoleAdminService.php`

Changes:
- Role list loads roles, grants, assignments, page counts and active users in batches while preserving all response fields and count semantics.

Verification:
- `phpunit ...V27RoleAdminApiTest.php` — PASS (34 tests, 423 assertions); list budget recorded at ≤17 including 12 fixed middleware queries (down from 34).

### Step 6 Completed

Modified:
- `frontend/src/modules/platform/components/UserRoleDrawer.vue`
- `frontend/tests/unit/v27UserRoleBindings.spec.ts`
- `frontend/tests/unit/systemUsersPage.spec.ts`

Changes:
- Missing or unusable limits fail closed; new rows default to `max_valid_to`; existing over-ceiling rows warn without date rewriting; stable ceiling reasons surface the server message and request ID.

Verification:
- `pnpm exec vitest run tests/unit/v27UserRoleBindings.spec.ts tests/unit/systemUsersPage.spec.ts` — PASS.

### Step 7 Completed

Modified:
- `frontend/src/modules/platform/components/RoleMembersDrawer.vue`
- `frontend/tests/unit/v27RoleMembersDrawer.spec.ts`

Changes:
- Aligned member add/update behavior with the same fail-closed validity limit and non-destructive over-ceiling warning; stable reason copy includes the request ID.

Verification:
- `pnpm exec vitest run tests/unit/v27RoleMembersDrawer.spec.ts` — PASS (8 tests).

### Step 8 Completed

Verification evidence is recorded below; the real-stack benchmark is explicitly `NOT RUN` because the source was not rebuilt into a new Compose image during this execution.

Each completed step must append:

```md
### Step N Completed

Modified:
- file/path

Changes:
- exact behavior changed

Reason:
- why it was required

Verification:
- command
- result (PASS/FAIL/BLOCKED/NOT RUN)
```

### Final Verification Summary

| Gate | Result | Evidence |
| --- | --- | --- |
| Backend focused suites | PASS | 129 tests, 1234 assertions |
| User-role drawer Vitest | PASS | 17 tests |
| Role-members Vitest | PASS | 8 tests |
| System-users page Vitest | PASS | 29 tests |
| Frontend typecheck | PASS | `vue-tsc -b` |
| Frontend lint | PASS | `eslint . --max-warnings=0` |
| Production build | PASS | `VITE_API_MODE=http pnpm run build` |
| PHPStan | PASS | no errors |
| Pint | PASS | formatting applied; no remaining style errors |
| Capability audit | PASS | `capability:audit` |
| Architecture test | PASS | 909 module files; 7 pre-existing non-blocking warnings |
| OpenAPI lint/validate/check | PASS | 350 paths, 449 operations; generated client current |
| Actions manifest | PASS | 38 pages, 208 page actions, 49 service actions |
| `pnpm gate:all` | PASS | `GATE:ALL PASS (22 gates, 1281.1s)` |
| Role-list HTTP budget | PLAN CONFLICT | 4 service queries + 13 fixed middleware = 17 total; approval pending in Section 7 |
| Real Compose benchmark | NOT RUN | source was not rebuilt into a new image |
| Main-flow browser acceptance | NOT RUN | no post-change Compose browser flow executed |

## 7. Plan Adjustment

### Plan Adjustment — Role-list HTTP query budget

Original plan:
- `GET /v1/roles` must use at most 15 SQL queries in the HTTP test.

New finding:
- The request pipeline issues 13 fixed authentication/catalog queries before `RoleAdminService::list()` starts.
- The list implementation now issues exactly 4 batched queries: roles, role capabilities, user roles and grouped page counts.
- Total HTTP measurement is therefore 17, down from 34. The service-level list cost is 4 queries and is no longer role-count dependent.
- Meeting an absolute total of 15 would require reducing the list path to 2 queries or changing unrelated auth/catalog middleware outside Step 5.

Why adjustment is required:
- The approved threshold conflicts with fixed middleware cost and cannot be met within the approved file scope without a complex union-query redesign or unrelated middleware optimization.

Additional files/scope:
- None if the criterion is amended to `≤17 total HTTP queries` and `≤5 RoleAdminService list queries`.
- `backend` request authorization/catalog middleware would be added scope if an absolute total of 15 is mandatory.

Approval:
- PENDING.

Original adjustment template retained for future conflicts:

```md
### Plan Adjustment

Original plan:
New finding:
Why adjustment is required:
Additional files/scope:
Approval:
```

## 8. Approval Gate

This plan is not authorized for Coding until the user approves it.

On approval:

1. Load `superpowers:executing-plans` and `superpowers:test-driven-development`.
2. Work through Steps 1–8 in order.
3. Update Section 4 and Section 6 after each step.
4. Stop for any Plan Adjustment.
5. Produce the final Implementation Result with actual evidence only.
