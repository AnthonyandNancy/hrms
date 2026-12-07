# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Feature:** Global multi-role permission consistency
**Goal:** Make every page consume one authoritative permission projection after a user gains, loses, or changes roles, so multiple roles are always the union of their grants in every module and the UI never silently degrades to "no permission".
**Architecture:** The backend already treats `user_roles` as many-to-many and materializes the union of every effective role into `authority_bindings`; `PermissionProjection` also unions pages, page actions and UI business permissions. The defect is in the SPA: `session.capabilities` (from `/me/capabilities`) and `session.pageActions` / `uiBusinessPermissions` (from `/me/permissions`) are separate snapshots, and `loadPermissions()` refreshes only the latter. This plan makes `/me/permissions` the single runtime source for all frontend authorization state, keeps backend many-to-many semantics, and adds cross-module regression coverage.
**Tech Stack:** Laravel / PHP 8.4, Vue 3 + TypeScript, Pinia, Element Plus, PHPUnit, Vitest, Pint, PHPStan, OpenAPI 3.1.

## Global Constraints

- Single IAM and single authorization path. Do not add a second role write path, a second permission evaluator, or a second frontend permission store.
- `user_roles` remains many-to-many. Do not introduce `syncRoles()` / "last role wins" semantics.
- Backend role mutation keeps the full-replacement + `expected_version` optimistic-concurrency model.
- Role changes keep `auth_version` replay and old-session revocation. Do not weaken those security guarantees.
- The SPA must never silently convert a permission-load failure into "no permissions". Failures must be visible through `permissionsError` or a normal authentication-expiry flow.
- No unrelated refactors, no new libraries, no data migration. The system is not in production and old data may be rebuilt.
- TDD where practical: add the failing test first, then the minimum change, then green.
- Do not claim verification that was not executed. Record unexecuted checks as `NOT RUN`.

---

## 1. Goal

### 1.1 In scope

- Make `/me/permissions` the single runtime source of frontend authorization state.
- Keep `session.capabilities` synchronized with `action_codes` on every permission refresh.
- Remove the independent and silently failing `/me/capabilities` dependency from SPA bootstrap.
- Refresh the current permission projection after role saves.
- Fix `/me` role-list consistency with the effective authorization generation.
- Add backend and frontend regression tests that lock multi-role union semantics across modules.

### 1.2 Out of scope

- Backend role-assignment algorithm changes.
- Changes to `RoleAuthorityPlanner`, `AuthorizationSnapshot`, or `PermissionProjection` union logic.
- New API endpoints or OpenAPI contract changes.
- Changing role templates, especially `SYSTEM_ADMIN` page/capability scope.
- Replacing full replacement with per-role POST/DELETE.
- Migration or cleanup of old installation/demo data.
- UI redesign or navigation restructuring.
- A second permission store or a new permission cache.

### 1.3 Success criteria

1. A user holding roles A and B has the union of A and B on first login, after re-login, and after a permission refresh.
2. `session.capabilities`, `session.pageActions`, `session.uiBusinessPermissions`, and `session.accessiblePages` are updated from the same `/me/permissions` response.
3. Removing a capability on the server removes it from the SPA after the next permission refresh; old capabilities are never retained.
4. A failed permission load is visible as an error, never an empty menu/button set presented as normal.
5. Employee, payroll, platform, talent and other modules all use the same synchronized state; there is no module-specific fix.
6. Backend tests prove a real-template multi-role user keeps all existing role grants after adding another role.
7. Existing backend/frontend gates pass for the changed scope.

---

## 2. Current Understanding

### 2.1 Current implementation

Data model:

```
users
  └─ user_roles (user_id, role_code, binding_key, valid_from, valid_to, auth_version, state, revoked_at)
       └─ roles
            ├─ role_capabilities   (capability + anchor + field profile)
            ├─ role_pages          (page access)
            └─ role_ui_permissions (page UI operations)
```

User role write flow:

```
SystemUsersPage.vue
  → UserRoleDrawer.vue
    → GET /v1/users/{id}/role-bindings
    → PUT /v1/users/{id}/role-bindings
      → UserAdminController::replaceRoleBindings()
      → UserRoleBindingService::replace()
        → validateCandidates()
        → applyReplacement()
          → write / update / revoke user_roles
          → user row_version + 1
          → AuthorizationMaterializer::rebuildForUser()
          → SessionManager::revokeAllForUser()
```

Role member write flow uses the same `applyReplacement()`:

```
RoleMembersDrawer.vue
  → POST /v1/roles/{code}/member-changes
    → UserRoleBindingService::replaceMembers()
      → applyReplacement()
```

Authorization materialization:

```
AuthorizationMaterializer::rebuildForUser()
  → AuthorizationSnapshot::replay()
     auth_version + 1
     copyEffectiveRoles()
     copyScheduledRoles()
     copyDirectBindings()
     RoleAuthorityPlanner::planForVersion()
       → authority_bindings with source_binding_key per user_role
  → PermissionProjection::forUser()
     activeRoles()
     role_pages union
     role_capabilities union
     role_ui_permissions union
```

Frontend state today:

```
login / bootstrap:
  /me               → principal
  /me/capabilities  → session.capabilities
  /me/permissions   → accessiblePages, pageActions, uiBusinessPermissions, grants

loadPermissions():
  updates accessiblePages, pageActions, uiBusinessPermissions, grants
  does NOT update capabilities
```

UI consumers:

- `session.can(capability)` → `capabilities`
- `ActionGate pageCode + actionKey` → `pageActions`
- `UiPermissionGate` → `uiBusinessPermissions`
- navigation fallback → `capabilities`
- canonical navigation → `accessiblePages`

Global usage count from investigation: 217 `session.can(...)` call sites, plus many `ActionGate` and `UiPermissionGate` gates. The defect is therefore global.

### 2.2 Affected modules

- IAM / platform: user role drawer, role member drawer, role/user/page/permission pages.
- People: employee list, employee detail, profile sections, lifecycle pages.
- Payroll: workspace, batches, payslips, reports, rule editor.
- Platform: settings, benefits, audit, notifications.
- Talent: recruitment, performance, training.
- Layout/route layer: navigation, route guard, tabs, action and UI gates.

### 2.3 Confirmed impact range

Directly affected:

- `frontend/src/stores/session.ts`
- `frontend/src/api/http.ts`
- `frontend/src/modules/platform/pages/SystemUsersPage.vue`
- `backend/app/Modules/IAM/Http/Controllers/MeController.php`
- Backend regression tests (`V27UserRoleBindingApiTest`, `MePermissionsTest`)
- Frontend regression tests (`sessionPageGuard.spec.ts`, `systemUsersPage.spec.ts`, `canComponent.spec.ts` or a new focused cross-module test)

Checked but not expected to change:

- `UserRoleBindingService`
- `AuthorizationMaterializer`
- `AuthorizationSnapshot`
- `RoleAuthorityPlanner`
- `PermissionProjection`
- `AdminProtectionGuard`
- `user_roles` schema
- `RoleMembersDrawer` write protocol
- `router/navigation.ts` canonical-menu path
- Legacy `POST/DELETE /users/{id}/roles` (still 410)

### 2.4 Important product fact

`SYSTEM_ADMIN` is an ordinary role with 8 system-management pages. It does **not** contain employee pages or `people.employee.manage`. A user who can save employees has an additional HR role (`HR_ADMIN`, `HR_SPECIALIST`, `ONBOARDING_CLERK`) or `SUPER_ADMIN` wildcard. Adding `BENEFITS_ADMIN` must preserve that existing role; it must not be expected to grant employee management by itself.

### 2.5 Investigation evidence

- A temporary test using real `SYSTEM_ADMIN + HR_ADMIN + BENEFITS_ADMIN` templates kept three `user_roles`, three `authority_bindings` purpose groups, and both `people.employee.manage` and `benefit.manage` in `PermissionProjection`.
- Live `demo.admin` has `SUPER_ADMIN + SYSTEM_ADMIN + BENEFITS_ADMIN`; the current auth generation contains all three purpose groups and the projection reports `wildcard=true`, `people.employee.manage=true`, and the full `employee-detail` action list.
- Therefore the confirmed global defect is the frontend's split permission state, not role coverage.
- Canonical menus are driven by `accessiblePages`; `capabilities` is only a fallback/secondary selection input. This plan therefore does **not** change `frontend/src/router/navigation.ts`.

---

## 3. Implementation Steps

### Step 1: Synchronize capabilities from the canonical permission projection

#### Target

- Modify: `frontend/src/stores/session.ts`
- Function: `loadPermissions()`
- Test: `frontend/tests/unit/sessionPageGuard.spec.ts`

#### Current Behavior

`loadPermissions()` sets `catalogVersion`, `authVersion`, `accessiblePages`, `serverMenus`, `pageActions`, `grants`, `uiBusinessPermissions` and `pages`, but leaves `capabilities` untouched. A role/permission change updates the projection and leaves `session.can(...)` stale.

#### Change

Add one assignment inside `loadPermissions()`:

```ts
async function loadPermissions(): Promise<void> {
  const result = normalisePermissionsProjection(await getApi().auth.permissions())
  catalogVersion.value = result.catalog_version
  authVersion.value = result.auth_version
  accessiblePages.value = result.accessible_pages
  serverMenus.value = result.menus
  canonicalMenusPresent.value = result.canonical_menus_present
  pageActions.value = Object.fromEntries(
    Object.entries(result.page_actions).map(([pageCode, actions]) => [pageCode, [...actions]]),
  )
  grants.value = result.grants
  uiBusinessPermissions.value = result.ui_business_permissions
  capabilities.value = [...result.action_codes]
  pages.value = result.accessible_pages.map((page) => ({ pageCode: page.page_code, path: page.path }))
  permissionsError.value = null
}
```

Add tests to `sessionPageGuard.spec.ts`:

```ts
it('synchronizes capabilities from the canonical permission projection', async () => {
  setActivePinia(createPinia())
  auth.bootstrap.mockResolvedValue({ ...authenticated, capabilities: [] })
  auth.permissions.mockResolvedValue(permissions({
    action_codes: ['people.employee.manage', 'benefit.manage'],
    actions: ['people.employee.manage', 'benefit.manage'],
    accessible_pages: [
      { page_code: 'hr-employees', path: '/hr/employees', state: 'ACTIVE', menu_group: '员工档案', menu_label: '员工列表', required_capability: 'people.employee.read' },
      { page_code: 'benefits', path: '/benefits', state: 'ACTIVE', menu_group: '薪酬福利', menu_label: '福利管理', required_capability: 'benefit.read' },
    ],
  }))

  const session = useSessionStore()
  await session.bootstrap()

  expect(session.capabilities).toEqual(['people.employee.manage', 'benefit.manage'])
  expect(session.can('people.employee.manage')).toBe(true)
  expect(session.can('benefit.manage')).toBe(true)
  expect(session.pageActions['hr-employees']).toEqual(['hr.employees.create.employment'])
})

it('replaces capabilities on refresh instead of retaining revoked grants', async () => {
  setActivePinia(createPinia())
  auth.bootstrap.mockResolvedValue({ ...authenticated, capabilities: [] })
  auth.permissions.mockResolvedValue(permissions({
    action_codes: ['people.employee.manage', 'benefit.manage'],
    actions: ['people.employee.manage', 'benefit.manage'],
  }))

  const session = useSessionStore()
  await session.bootstrap()
  expect(session.can('people.employee.manage')).toBe(true)

  auth.permissions.mockResolvedValue(permissions({
    action_codes: ['benefit.manage'],
    actions: ['benefit.manage'],
  }))
  await session.loadPermissions()

  expect(session.can('people.employee.manage')).toBe(false)
  expect(session.can('benefit.manage')).toBe(true)
  expect(session.capabilities).toEqual(['benefit.manage'])
})
```

#### Reason

Every `session.can(...)` call across IAM, people, payroll, talent and platform now reads the same projection that drives page actions and UI business permissions. This is the RuoYi `getInfo` equivalent: one server response supplies role/permission union to the SPA.

#### Risk

If `action_codes` is absent from an older backend response, capabilities would become empty. The backend contract already returns `action_codes`; the normalizer supports `actions` as a compatibility alias. Verify before merge that both `action_codes` and `actions` are present in the current backend response.

#### Verification

```bash
cd frontend && pnpm vitest run tests/unit/sessionPageGuard.spec.ts
```

Expected: PASS; the two new tests fail before the `capabilities.value = ...` line and pass after it.

---

### Step 2: Remove the independent `/me/capabilities` source from SPA bootstrap

#### Target

- Modify: `frontend/src/api/http.ts`
- Function: `loadIdentity()`
- Type: `BackendCapabilities` (remove if no longer used)
- Test: `frontend/tests/unit/sessionPageGuard.spec.ts`

#### Current Behavior

`loadIdentity()` performs a second `/me/capabilities` request and swallows any failure:

```ts
let capabilities: string[] = []
try {
  const caps = await unwrap<BackendCapabilities>(
    client.get<ApiEnvelope<BackendCapabilities>>('/me/capabilities'),
  )
  capabilities = caps.capabilities.map((c) => c.capability)
} catch {
  capabilities = []
}
```

A transient/parse failure silently makes every `session.can(...)` false until another full login. This is the "re-login still broken" failure mode.

#### Change

Remove the secondary request and make the pre-projection capabilities empty:

```ts
return {
  authenticated: true,
  principal: { ... },
  capabilities: [],
  csrfToken,
  sessionExpiresAt,
  mfaEnrollmentRequired: me.is_privileged && !me.has_mfa,
}
```

Delete the now-unused `BackendCapabilities` type if lint/typecheck reports it unused. Do not change the `/me/capabilities` backend route or controller; other clients may still use it.

Add a bootstrap test:

```ts
it('does not let a missing capability bootstrap response erase the permission projection', async () => {
  setActivePinia(createPinia())
  auth.bootstrap.mockResolvedValue({ ...authenticated, capabilities: [] })
  auth.permissions.mockResolvedValue(permissions({
    action_codes: ['people.employee.manage'],
    actions: ['people.employee.manage'],
  }))

  const session = useSessionStore()
  await session.bootstrap()

  expect(session.can('people.employee.manage')).toBe(true)
})
```

#### Reason

The SPA then has exactly one permission-loading path: `/me/permissions`. A failure there is explicit (`permissionsError`), not a silent "all denied". This matches the RuoYi single `getInfo` response model.

#### Risk

Any code that calls `getApi().auth.bootstrap()` directly and expects a populated `capabilities` array would now receive `[]`. Verification must confirm all SPA callers go through `useSessionStore().bootstrap()` / `login()` / `verifyTotp()`, which immediately call `loadPermissions()`.

#### Verification

```bash
cd frontend && pnpm vitest run tests/unit/sessionPageGuard.spec.ts tests/unit/LoginView.spec.ts
rg "auth.bootstrap\(" frontend/src
```

Expected: PASS; no direct `auth.bootstrap()` consumer outside the session store.

---

### Step 3: Refresh the permission projection after role saves and handle self-target safely

#### Target

- Modify: `frontend/src/modules/platform/pages/SystemUsersPage.vue`
- Function: `refreshAfterRoleSave()`
- Add: `import { useRouter } from 'vue-router'`, `const router = useRouter()`
- Test: `frontend/tests/unit/systemUsersPage.spec.ts`

#### Current Behavior

`refreshAfterRoleSave()` only reloads `/v1/users` and shows a message. It does not refresh `session.loadPermissions()`. If the saved target is the current login account, the server has already revoked the old session, and subsequent calls fail; the UI still shows stale permissions.

#### Change

```ts
import { useRouter } from 'vue-router'
...
const router = useRouter()

async function refreshAfterRoleSave(): Promise<void> {
  const targetIsCurrentUser = selectedUser.value?.id === session.principal?.userId

  if (targetIsCurrentUser) {
    session.expire('你的角色已变更，请重新登录。')
    await router.push({ name: 'login', query: { expired: '1' } })
    return
  }

  actionMessage.value = '角色变更已提交；该用户的旧会话已撤销，当前管理员权限已刷新。'
  await Promise.all([loadUsers(), session.loadPermissions()])
  if (selectedUser.value !== null) {
    const refreshed = users.value.find((user) => user.id === selectedUser.value?.id)
    if (refreshed !== undefined) selectedUser.value = refreshed
  }
}
```

Update the test harness in `systemUsersPage.spec.ts` to provide a memory router:

```ts
import { createMemoryHistory, createRouter } from 'vue-router'

const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/login', name: 'login', component: { template: '<div />' } },
    { path: '/system/users', name: 'system-users', component: { template: '<div />' } },
  ],
})
```

Add `router` to the `mountPage` global plugins. Add tests:

```ts
it('refreshes the current permission projection after changing another user roles', async () => {
  const wrapper = await mountPage()
  const session = useSessionStore()
  const loadPermissions = vi.spyOn(session, 'loadPermissions').mockResolvedValue()

  await wrapper.find('.el-table__body [data-testid="assign-roles"]').trigger('click')
  await flushPromises()
  await selectRoles(wrapper, ['HR_ADMIN'])
  await wrapper.get('[data-testid="role-reason"]').setValue('Synthetic role refresh')
  await buttonByText(wrapper, '保存').trigger('click')
  await flushPromises()

  expect(loadPermissions).toHaveBeenCalledTimes(1)
  expect(session.status).toBe('authenticated')
})

it('expires the current session when the current user roles are changed', async () => {
  const wrapper = await mountPage()
  const session = useSessionStore()
  session.principal = { ...session.principal!, userId: 12 } as never
  await wrapper.vm.$nextTick()

  await wrapper.find('.el-table__body [data-testid="assign-roles"]').trigger('click')
  await flushPromises()
  await wrapper.get('[data-testid="role-reason"]').setValue('Synthetic self role refresh')
  await buttonByText(wrapper, '保存').trigger('click')
  await flushPromises()

  expect(session.status).toBe('expired')
  expect(router.currentRoute.value.name).toBe('login')
  expect(router.currentRoute.value.query.expired).toBe('1')
})
```

#### Reason

Role changes alter authority globally. The current SPA must re-read the projection; when the changed subject is the current account, the server already invalidated its session, so the truthful outcome is re-authentication rather than continuing with stale UI state.

#### Risk

The self-target test relies on mutable Pinia state and a memory router. If `mountPage` currently does not provide a router, all existing `systemUsersPage` tests must be updated together. Do not add a second global router plugin elsewhere; update only this test harness.

#### Verification

```bash
cd frontend && pnpm vitest run tests/unit/systemUsersPage.spec.ts
```

Expected: PASS; the new self-target test reaches `login` and the other-user test calls `loadPermissions` once.

---

### Step 4: Align `/me` role display with effective bindings

#### Target

- Modify: `backend/app/Modules/IAM/Http/Controllers/MeController.php`
- Method: `show()`
- Test: `backend/tests/Feature/IAM/MePermissionsTest.php`

#### Current Behavior

The `roles` query filters by user, `auth_version` and role validity, but not by `user_roles.state` / `revoked_at`:

```php
'roles' => BindingValidity::whereActiveOn(
    UserRole::query()
        ->where('user_id', $principal->userId())
        ->where('auth_version', $principal->authVersion())
        ->whereHas('role', static fn ($query) => BindingValidity::whereRoleActiveOn(
            $query->where('status', 'ACTIVE'),
            $utcDate,
        )),
    $utcDate,
)
```

#### Change

Add the two lifecycle predicates:

```php
'roles' => BindingValidity::whereActiveOn(
    UserRole::query()
        ->where('user_id', $principal->userId())
        ->where('auth_version', $principal->authVersion())
        ->where('state', 'ACTIVE')
        ->whereNull('revoked_at')
        ->whereHas('role', static fn ($query) => BindingValidity::whereRoleActiveOn(
            $query->where('status', 'ACTIVE'),
            $utcDate,
        )),
    $utcDate,
)
```

Add a test to `MePermissionsTest` that creates:

- one current `ACTIVE` role row;
- one `REVOKED` row for the same user and version;
- one same-version row for a disabled role.

Assert `/me` returns only the current role.

#### Reason

The "my roles" display must show exactly the effective role set used by `PermissionProjection`, otherwise a revoked role can appear in the UI while granting nothing, or vice versa.

#### Risk

Low. This only narrows displayed role labels; it does not change authorization results. Do not add `whereHas` for `PersonEmploymentDirectory` or any unrelated relation.

#### Verification

```bash
cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter MePermissionsTest
```

Expected: PASS; new test fails before the predicates and passes after.

---

### Step 5: Add permanent backend multi-role regression tests

#### Target

- Modify: `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`
- Modify: `backend/tests/Feature/IAM/MePermissionsTest.php`

#### Current Behavior

Existing tests cover synthetic two-role persistence and future-binding preservation, but there is no real-template regression proving that adding a third role keeps the original admin/HR grants and pages. Existing `MePermissionsTest` also lacks a direct assertion that `/me/capabilities` and `/me/permissions` describe the same capability set for a multi-role user.

#### Change

Add a test to `V27UserRoleBindingApiTest`:

```php
public function test_real_template_multi_role_union_survives_adding_benefits_admin(): void
{
    $this->seedRootOrgUnit();
    $this->artisan('iam:seed-role-presets')->assertSuccessful();
    [$actor] = $this->roleManager();
    $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
    $service = app(UserRoleBindingService::class);

    $first = $service->replace(
        (int) $target->id,
        1,
        $this->publishedCatalogVersion(),
        [
            ['role_code' => 'SYSTEM_ADMIN', 'valid_from' => '2026-01-01', 'valid_to' => null],
            ['role_code' => 'HR_ADMIN', 'valid_from' => '2026-01-01', 'valid_to' => null],
        ],
        'Synthetic real-template multi-role baseline',
        (int) $actor->id,
        Request::create('/test', 'PUT'),
        acknowledgeSodRisk: true,
    );

    $byCode = collect($first['bindings'])->keyBy('role_code');
    $second = $service->replace(
        (int) $target->id,
        $first['row_version'],
        $this->publishedCatalogVersion(),
        [
            ['binding_id' => $byCode['SYSTEM_ADMIN']['binding_id'], 'role_code' => 'SYSTEM_ADMIN', 'valid_from' => '2026-01-01', 'valid_to' => null],
            ['binding_id' => $byCode['HR_ADMIN']['binding_id'], 'role_code' => 'HR_ADMIN', 'valid_from' => '2026-01-01', 'valid_to' => null],
            ['role_code' => 'BENEFITS_ADMIN', 'valid_from' => '2026-01-01', 'valid_to' => null],
        ],
        'Synthetic real-template add benefits admin',
        (int) $actor->id,
        Request::create('/test', 'PUT'),
        acknowledgeSodRisk: true,
    );

    $target->refresh();
    $version = (int) $target->auth_version;
    $currentRoles = UserRole::query()
        ->where('user_id', (int) $target->id)
        ->where('auth_version', $version)
        ->where('state', 'ACTIVE')
        ->whereNull('revoked_at')
        ->pluck('role_code')
        ->sort()
        ->values()
        ->all();

    $this->assertSame(['BENEFITS_ADMIN', 'HR_ADMIN', 'SYSTEM_ADMIN'], $currentRoles);
    $this->assertSame(3, UserRole::query()
        ->where('user_id', (int) $target->id)
        ->where('auth_version', $version)
        ->where('state', 'ACTIVE')
        ->whereNull('revoked_at')
        ->count());

    $purposes = AuthorityBinding::query()
        ->where('principal_id', (int) $target->id)
        ->where('auth_version', $version)
        ->distinct()
        ->pluck('purpose_code')
        ->all();
    $this->assertContains('ROLE_SYSTEM_ADMIN', $purposes);
    $this->assertContains('ROLE_HR_ADMIN', $purposes);
    $this->assertContains('ROLE_BENEFITS_ADMIN', $purposes);

    $projection = app(\App\Modules\IAM\Authorization\PermissionProjection::class)->forUser((int) $target->id, $version);
    $this->assertContains('people.employee.manage', $projection['action_codes']);
    $this->assertContains('benefit.manage', $projection['action_codes']);
    $this->assertContains('employee-detail', array_column($projection['accessible_pages'], 'page_code'));
    $this->assertContains('benefits', array_column($projection['accessible_pages'], 'page_code'));
    $this->assertContains('employee.change.submit', $projection['page_actions']['employee-detail'] ?? []);
    $this->assertSame($second['auth_version'], $version);
}
```

Add a test to `MePermissionsTest` that seeds a multi-role user and asserts both projections agree:

```php
public function test_capability_and_permission_projections_agree_for_multi_role_user(): void
{
    $user = User::factory()->create(['auth_version' => 1]);
    $this->assignRole($user, 'SYSTEM_ADMIN');
    $this->assignRole($user, 'BENEFITS_ADMIN');
    $this->grant($user, 'benefit.manage', 'COMPANY', null, 'P2_SENSITIVE', 'ROLE_BENEFITS_ADMIN');
    $this->grant($user, 'people.employee.manage', 'COMPANY', null, 'P1_INTERNAL', 'ROLE_SYSTEM_ADMIN');

    $this->actAs($user);
    $caps = $this->getJson('/v1/me/capabilities')->assertOk()->json('data')['capabilities'];
    $perms = $this->getJson('/v1/me/permissions')->assertOk()->json('data')['action_codes'];

    $capCodes = array_values(array_unique(array_map(static fn (array $row): string => (string) $row['capability'], $caps)));
    sort($capCodes);
    sort($perms);

    $this->assertSame($capCodes, $perms);
    $this->assertContains('people.employee.manage', $capCodes);
    $this->assertContains('benefit.manage', $capCodes);
}
```

If `MePermissionsTest` does not currently register the `/me/capabilities` test route, register it beside the existing `/me/permissions` test route using the same middleware group.

#### Reason

These tests lock the backend invariant that independently caused the original symptom class: many roles must remain a namespace union, not a last-role-wins or single-role projection.

#### Risk

`SYSTEM_ADMIN + HR_ADMIN` may create a legitimate SoD risk, so the write test must pass `acknowledgeSodRisk: true`. Do not disable SoD in production code. If the test baseline date makes role validity fail, use the same frozen clock pattern already used by the suite.

#### Verification

```bash
cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'V27UserRoleBindingApiTest|MePermissionsTest'
```

Expected: PASS.

---

### Step 6: Add the cross-module frontend regression test

#### Target

- Modify: `frontend/tests/unit/canComponent.spec.ts` or add `frontend/tests/unit/multiRolePermissionConsistency.spec.ts`
- No production component changes expected.

#### Current Behavior

Existing gate tests set `capabilities` and `pageActions` separately, which mirrors the bug and cannot detect divergence between the two sources. There is no test proving that a single projection drives all three UI gate types.

#### Change

Add a focused test that patches the session store with one synchronized snapshot:

```ts
it('keeps capability, page-action and UI-operation gates consistent for one multi-role snapshot', async () => {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.$patch({
    status: 'authenticated',
    capabilities: ['people.employee.manage', 'benefit.manage'],
    pageActions: { 'employee-detail': ['employee.change.submit'] },
    accessiblePages: [{ page_code: 'employee-detail', path: '/hr/employees/1', state: 'ACTIVE' }] as never,
    uiBusinessPermissions: [
      { permission_key: 'people.employee.detail', page_code: 'employee-detail', operations: ['update'] },
      { permission_key: 'benefits.plan', page_code: 'benefits', operations: ['read'] },
    ],
  })

  const capabilityGate = mount(Can, {
    props: { capability: 'people.employee.manage' },
    slots: { default: '<button data-testid="capability" />' },
  })
  const actionGate = mount(ActionGate, {
    props: { pageCode: 'employee-detail', actionKey: 'employee.change.submit' },
    slots: { default: '<button data-testid="action" />' },
  })
  const uiGate = mount(UiPermissionGate, {
    props: { permissionKey: 'people.employee.detail', operation: 'update' },
    slots: { default: '<button data-testid="ui" />' },
  })

  expect(capabilityGate.find('[data-testid="capability"]').exists()).toBe(true)
  expect(actionGate.find('[data-testid="action"]').exists()).toBe(true)
  expect(uiGate.find('[data-testid="ui"]').exists()).toBe(true)

  session.$patch({ capabilities: ['benefit.manage'], pageActions: {}, uiBusinessPermissions: [] })
  await capabilityGate.vm.$nextTick()

  expect(capabilityGate.find('[data-testid="capability"]').exists()).toBe(false)
  expect(actionGate.find('[data-testid="action"]').exists()).toBe(false)
  expect(uiGate.find('[data-testid="ui"]').exists()).toBe(false)
})
```

If a new file is used, import `Can`, `ActionGate`, `UiPermissionGate`, `useSessionStore`, `createPinia`, `setActivePinia` and `mount` in the same style as `canComponent.spec.ts`.

#### Reason

This is the direct cross-module acceptance test: one role union snapshot must drive capability gates, page-action gates and UI-operation gates identically. It prevents a future fix from restoring only one of the three.

#### Risk

`UiPermissionGate` relies on `status === 'authenticated'`; ensure the patch includes it. Do not overwrite global Element Plus styles or mount full pages in this focused test.

#### Verification

```bash
cd frontend && pnpm vitest run tests/unit/canComponent.spec.ts tests/unit/multiRolePermissionConsistency.spec.ts
```

Expected: PASS.

---

### Step 7: Remove temporary investigation artifacts

#### Target

- Delete: `backend/tests/Feature/IAM/TempMultiRoleDiagnosticTest.php`
- Delete: `backend/tests/Feature/IAM/TempRealTemplateDiagnosticTest.php`
- Delete: `backend/tests/Feature/IAM/TempGlobalPermissionSourceTest.php`

#### Current Behavior

These untracked files were created only to inspect current behavior and contain diagnostic dumps.

#### Change

Delete all three after the permanent tests in Step 5 and Step 6 are in place.

#### Reason

Prevent diagnostic noise and accidental duplication; tests must be named and structured as production regressions.

#### Risk

If assertions are deleted without replacement, the fixed behavior can regress. Step 5/6 must land first.

#### Verification

```bash
find backend/tests/Feature/IAM -maxdepth 1 -name 'Temp*DiagnosticTest.php' -o -name 'TempGlobalPermissionSourceTest.php'
```

Expected: no output.

---

### Step 8: Run the affected gates and record evidence

#### Target

- No production file change; verification only.
- Update the Execution Log with actual command output before claiming completion.

#### Current Behavior

No assumptions may replace actual command results. AGENTS.md rules 9, 17 and 22 require evidence and forbid inferring pass from a partial check.

#### Change

Run the commands in section 5. Record unexecuted checks as `NOT RUN`, failures as `FAIL`, and only verified passes as `PASS`.

#### Reason

Completion claims must be backed by executed evidence.

#### Risk

`pnpm gate:all` is the authoritative matrix but may be expensive. For this scope, run all affected backend/frontend gates plus the contract gates if any API-adjacent file changed. Do not claim `gate:all` if it was not run.

#### Verification

See section 5.

---

## 4. Changed Files Tracking

| File | Action | Change |
| ---- | ------ | ------ |
| `backend/tests/Feature/IAM/TempMultiRoleDiagnosticTest.php` | Delete | 删除调查用临时诊断测试，相关断言已并入正式回归 |
| `backend/tests/Feature/IAM/TempRealTemplateDiagnosticTest.php` | Delete | 删除调查用临时诊断测试，真实模板多角色断言已并入正式回归 |
| `backend/tests/Feature/IAM/TempGlobalPermissionSourceTest.php` | Delete | 删除调查用临时诊断测试，双投影一致性断言已并入 `MePermissionsTest` |
| `frontend/src/stores/session.ts` | Modify | `loadPermissions()` 增加 `capabilities.value = [...result.action_codes]`，使所有 UI 权限来自同一投影 |
| `frontend/src/api/http.ts` | Modify | 删除 bootstrap 阶段独立 `/me/capabilities` 请求及静默失败分支，`capabilities` 初始为空并由 `/me/permissions` 填充 |
| `frontend/src/modules/platform/pages/SystemUsersPage.vue` | Modify | 角色保存后刷新权限投影；保存对象为当前账号时 `expire()` 并跳转登录页；刷新失败给出明确提示 |
| `backend/app/Modules/IAM/Http/Controllers/MeController.php` | Modify | `/me` 角色查询增加 `state=ACTIVE` 与 `revoked_at IS NULL` 过滤 |
| `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php` | Modify | 增加真实 `SYSTEM_ADMIN + HR_ADMIN + BENEFITS_ADMIN` 多角色并集回归测试 |
| `backend/tests/Feature/IAM/MePermissionsTest.php` | Modify | 注册 `/me`、`/me/capabilities` 测试路由；增加双投影一致性测试与 `/me` 角色过滤测试 |
| `frontend/tests/unit/sessionPageGuard.spec.ts` | Modify | 增加能力同步、刷新替换、缺失 bootstrap 能力不覆盖投影的测试；修正旧导航夹具为同源能力 |
| `frontend/tests/unit/systemUsersPage.spec.ts` | Modify | 增加 memory router 与角色保存后权限刷新、自我变更重新认证测试 |
| `frontend/tests/unit/canComponent.spec.ts` | Modify | 增加 capability / page-action / UI-operation 三类门禁同源一致性测试 |
| `frontend/tests/unit/LoginView.spec.ts` | Modify | 修正 landing 测试夹具，使 `action_codes` 与页面所需能力一致 |

## 5. Verification Checklist

### 5.1 Main flow

- [ ] Login as a user with `SYSTEM_ADMIN + HR_ADMIN` and confirm employee-management actions are visible.
- [ ] Add `BENEFITS_ADMIN` while preserving both existing bindings.
- [ ] Re-login and confirm the user still has the union of all three roles.
- [ ] Confirm `people.employee.manage` and `benefit.manage` both exist in the same authorization generation.
- [ ] Confirm `employee-detail` and `benefits` are both accessible pages.
- [ ] Confirm `employee-detail.page_actions` contains `employee.change.submit` and other employee-management actions.

### 5.2 Related flows

- [ ] Assign roles from `SystemUsersPage` and confirm `session.loadPermissions()` runs.
- [ ] Assign roles from `RoleMembersDrawer` and confirm the same union semantics through `replaceMembers()`.
- [ ] Change another user's roles and confirm the current admin remains authenticated.
- [ ] Change the current user's own roles and confirm the next request follows re-authentication, not stale UI.
- [ ] Confirm `/me` returns only `ACTIVE`, non-revoked roles for the current generation.
- [ ] Confirm navigation, tabs and route guard update from the same projection.

### 5.3 Boundary cases

- [ ] `SYSTEM_ADMIN + BENEFITS_ADMIN` alone does not grant `people.employee.manage` (template scope is explicit).
- [ ] `SYSTEM_ADMIN + HR_ADMIN` grants employee management.
- [ ] Removing `HR_ADMIN` removes `people.employee.manage` after refresh while `BENEFITS_ADMIN` remains.
- [ ] `SUPER_ADMIN` wildcard remains effective after adding an ordinary role.
- [ ] A second live window for the same role is rejected; no duplicate active binding.
- [ ] A future-dated binding is not revoked by an unrelated current replacement.
- [ ] Concurrent writes with the same `expected_version` produce a conflict, not silent overwrite.
- [ ] SoD risk still requires explicit acknowledgement.
- [ ] A permission-load failure produces a visible error, not an apparently empty authorization set.

### 5.4 Test

- [ ] `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'V27UserRoleBindingApiTest|MePermissionsTest'`
- [ ] `cd frontend && pnpm vitest run tests/unit/sessionPageGuard.spec.ts tests/unit/systemUsersPage.spec.ts tests/unit/canComponent.spec.ts`
- [ ] At least one cross-module focused test set after the change: people, payroll and platform permission gates.

### 5.5 Build

- [ ] `cd frontend && VITE_API_MODE=http pnpm build`

### 5.6 Lint

- [ ] `cd frontend && pnpm lint`
- [ ] `cd backend && ../.tools/php/php.exe vendor/bin/pint --test`

### 5.7 Typecheck

- [ ] `pnpm typecheck`
- [ ] `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress`

### 5.8 Backend architecture / contract

- [ ] `cd backend && ../.tools/php/php.exe artisan capability:audit`
- [ ] `cd backend && ../.tools/php/php.exe artisan arch:test`
- [ ] If any API contract file changes: `pnpm openapi:validate`, `pnpm openapi:check`, `pnpm actions:check` (expected: no OpenAPI change in this plan).

### 5.9 Exit criteria

- [ ] All new tests fail for the intended reason before the implementation, then pass after the implementation.
- [ ] Temporary diagnostic files are deleted.
- [ ] No files outside the Changed Files Tracking table are modified without a recorded Plan Adjustment.
- [ ] The final report lists actual executed commands and results; unexecuted gates are `NOT RUN`, not `PASS`.

---

## 6. Execution Log

### Step 1 Completed

Modified:

- `frontend/src/stores/session.ts`
- `frontend/tests/unit/sessionPageGuard.spec.ts`

Changes:

- `loadPermissions()` 从 `/me/permissions` 的 `action_codes` 同步 `capabilities`；
- 新增能力同步、刷新替换、缺失 bootstrap 能力不覆盖投影的测试；
- 修正旧导航测试夹具，使 `action_codes` 与页面能力同源。

Reason:

- 消除 `session.can()` 与 `pageActions` / `uiBusinessPermissions` 使用不同权限快照的全局根因。

Verification:

- 先运行新测试，2 个失败（`capabilities` 为空）；
- 实现后 `pnpm vitest run tests/unit/sessionPageGuard.spec.ts`：8 tests passed。

### Step 2 Completed

Modified:

- `frontend/src/api/http.ts`
- `frontend/tests/unit/sessionPageGuard.spec.ts`
- `frontend/tests/unit/LoginView.spec.ts`

Changes:

- 删除 bootstrap 阶段的独立 `/me/capabilities` 请求与静默 `catch`；
- `loadIdentity()` 返回 `capabilities: []`，由随后的 `/me/permissions` 填充；
- 修正登录 landing 测试夹具，使 `action_codes` 与页面所需能力一致。

Reason:

- 防止 `/me/capabilities` 失败被静默转换为“全无权限”，并确保运行时只有一条权限来源。

Verification:

- `pnpm vitest run tests/unit/sessionPageGuard.spec.ts tests/unit/LoginView.spec.ts`：15 tests passed。

### Step 3 Completed

Modified:

- `frontend/src/modules/platform/pages/SystemUsersPage.vue`
- `frontend/tests/unit/systemUsersPage.spec.ts`

Changes:

- 角色保存后调用 `session.loadPermissions()`；
- 保存对象为当前登录账号时 `session.expire()` 并跳转 `login?expired=1`；
- 权限刷新失败时给出明确中文提示，不静默吞掉；
- 测试加入 memory router，覆盖他人变更与自我变更两条路径。

Reason:

- 角色变更影响全局权限；自我变更后旧会话已由服务端撤销，必须重新认证而不是继续使用旧 UI 状态。

Verification:

- 先运行新测试，2 个失败（未刷新权限、未过期会话）；
- 实现后 `pnpm vitest run tests/unit/systemUsersPage.spec.ts`：29 tests passed。

### Step 4 Completed

Modified:

- `backend/app/Modules/IAM/Http/Controllers/MeController.php`
- `backend/tests/Feature/IAM/MePermissionsTest.php`

Changes:

- `/me` 的 `roles` 查询增加 `state = ACTIVE` 与 `revoked_at IS NULL`；
- 注册 `/me` 与 `/me/capabilities` 测试路由；
- 增加已撤销角色不显示、停用角色不显示的回归测试。

Reason:

- 让“我的角色”与 `PermissionProjection` 的有效角色集合一致。

Verification:

- 先运行新测试，失败：返回 `HR_ADMIN` + `SYSTEM_ADMIN`，期望仅 `SYSTEM_ADMIN`；
- 实现后 `phpunit --filter MePermissionsTest`：5 tests passed。

### Step 5 Completed

Modified:

- `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`
- `backend/tests/Feature/IAM/MePermissionsTest.php`

Changes:

- 增加真实模板 `SYSTEM_ADMIN + HR_ADMIN + BENEFITS_ADMIN` 多角色并集测试；
- 增加 `/me/capabilities` 与 `/me/permissions.action_codes` 双投影一致性测试。

Reason:

- 锁定后端多角色并集语义，防止未来回归为单角色覆盖。

Verification:

- `phpunit --filter 'V27UserRoleBindingApiTest|MePermissionsTest'`：42 tests, 346 assertions passed。

### Step 6 Completed

Modified:

- `frontend/tests/unit/canComponent.spec.ts`

Changes:

- 增加同一多角色快照下 `Can` / `ActionGate` / `UiPermissionGate` 三类门禁一致性测试。

Reason:

- 证明修复是全局权限状态修复，不是员工模块特例。

Verification:

- `pnpm vitest run tests/unit/canComponent.spec.ts`：6 tests passed。

### Step 7 Completed

Modified:

- 删除 `backend/tests/Feature/IAM/TempMultiRoleDiagnosticTest.php`
- 删除 `backend/tests/Feature/IAM/TempRealTemplateDiagnosticTest.php`
- 删除 `backend/tests/Feature/IAM/TempGlobalPermissionSourceTest.php`

Changes:

- 清理调查阶段临时诊断文件。

Reason:

- 正式回归测试已覆盖有效断言，临时诊断不应进入代码库。

Verification:

- `find backend/tests/Feature/IAM -maxdepth 1 -name 'Temp*DiagnosticTest.php' -o -name 'TempGlobalPermissionSourceTest.php'`：无输出。

### Step 8 Completed

Modified:

- 仅更新本计划文档的验证记录。

Changes:

- 执行受影响测试、全量前端单测、类型检查、lint、构建、后端 IAM 测试、能力审计、架构检查。

Reason:

- 完成前必须有实际执行证据。

Verification:

- 见 Final Report 的 Verification 一节。
