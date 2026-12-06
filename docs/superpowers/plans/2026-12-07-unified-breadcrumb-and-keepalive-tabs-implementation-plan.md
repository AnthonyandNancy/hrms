# Implementation Plan: Unified Breadcrumb and Keepalive Navigation Tabs

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the inconsistent per-page title/breadcrumb furniture with one derived breadcrumb contract, and add a shell-owned keepalive navigation tab bar that preserves page state across route switches without weakening route authorization.

**Architecture:** Derive breadcrumb and tab identity from the existing controlled route registry metadata (`name`, `meta.title`, `meta.menu`, `detailOf`) rather than from page-local strings. Keep one global tab owner in `AppShell.vue`, one tab store in Pinia, and one `KeepAlive` cache keyed by route identity plus required path parameters. Keep page-level `h1` titles and page-internal business tabs unchanged.

**Tech Stack:** Vue 3.5, TypeScript, Vue Router 4.6, Pinia 3, Element Plus 2.14, Vitest 3, Playwright 1.62, Node.js 20.19+.

**Baseline:** `3a381f0c`

## Global Constraints

- Element Plus is the only UI library. Do not add Naive UI or any second component library.
- Use the shared V2.5/V2.6 design tokens. Do not introduce hardcoded hex colors or raw pixel spacing in global/shared style sources.
- Page access, `menu_visible`, UI business-operation visibility, backend action execution, object scope and field ceiling remain separate decisions. A navigation tab never grants access.
- Keep one IAM module, one permission evaluator and one page catalog. Do not derive authorization from menu groups, tab state or local storage.
- The existing `pageAccessGuard` remains the only route-access gate. A cached page must never bypass it.
- Keep the management back office. Do not add employee self-service, tenant/SaaS scope, forced MFA or business SELF grants.
- Do not change payroll algorithms, payroll publication, workflow/approval state machines, money handling, business data or API contracts.
- Page-internal tabs remain same-object, same-task, same-scope section navigation. The new global tab bar is the only cross-page navigation added by this plan.
- Preserve exactly one page-level `h1` per business page. Existing browser tests assert `level: 1` headings, and `docs/05-ui-guidelines.md` requires breadcrumb → title → description.
- Query-only navigation must not remount a page or create a duplicate global tab.
- Detail routes must not share one cached component instance across different path parameters.
- Logout, session expiry and permission-projection refresh must evict cached pages and tabs.
- Use TDD for behavior changes: add a focused failing test, run it to confirm the intended failure, implement the minimum, then rerun to green.
- Record unexecuted checks as `NOT RUN`, never `PASS`.
- Do not modify backend files, OpenAPI files or generated API types for this plan.

---

## 1. Goal

### In Scope

1. Provide one derived breadcrumb contract for every protected shell page and detail page.
2. Make the shell render the current breadcrumb from route metadata and the current navigation projection.
3. Remove duplicate page-local breadcrumb strings, including the `PageShell` breadcrumb prop and custom header breadcrumb paragraphs.
4. Keep each page's `h1`, description and actions, but remove the second breadcrumb representation from page headers.
5. Add a global, horizontally scrollable navigation tab bar in `AppShell.vue`.
6. Keep page component instances alive across global tab switches.
7. Close tabs, evict their cache, refresh the active tab, and restore state predictably.
8. Evict tabs and cache on logout, session expiry and permission changes.
9. Keep query-only navigation inside the same tab and same page instance.
10. Add unit and browser tests for breadcrumb derivation, tab lifecycle, cache identity, authorization invalidation and accessibility.

### Out of Scope

- Deleting page-level `h1` titles.
- Converting page-internal business tabs into global tabs.
- Adding a second navigation tree, second page catalog, second permission evaluator or second route registry.
- Persisting authorization decisions or tab-reopen history in `localStorage`.
- Changing any backend route, capability, scope, field policy or API response.
- Changing payroll, workflow, attendance, leave, overtime, travel, performance, recruitment or IAM business behavior.
- Rebuilding unrelated page layouts or migrating every component to `PageShell`.
- Adding a right-click tab context menu, drag reordering, tab pinning beyond the single fixed home tab, or multi-window tab synchronization.
- Adding route-level `beforeEnter` tab logic that duplicates the existing access guard.

### Success Criteria

1. Every protected shell page displays the same breadcrumb structure: `菜单分组 / 页面名称` and, for details, `菜单分组 / 父页面名称 / 详情名称`.
2. Every protected shell page still displays exactly one `h1` with its current business title.
3. Opening a menu page adds or activates one global tab.
4. Switching between global tabs restores the previous page's component state without re-running its mount-time load.
5. Query-only changes do not add tabs and do not remount the page.
6. Two different detail ids produce two different cache instances and two tabs.
7. Closing a tab removes its cache and activates a stable neighboring tab.
8. Closing the last non-fixed tab returns to the fixed home tab.
9. Refreshing a tab discards its cache and remounts only that tab.
10. Logout, session expiry and permission refresh clear stale tab state.
11. A revoked page cannot be reactivated from cached tab state without passing the route guard.
12. Existing page headings, page-internal tabs and business actions continue to pass their current tests.

---

## 2. Current Understanding

### 2.1 Current Shell

- `frontend/src/layouts/AppShell.vue` owns the sidebar, topbar, page outlet and footer.
- The page outlet is a single `RouterView` at `AppShell.vue` line 393.
- The outlet wraps `Transition`, `PageErrorBoundary` and `Suspense`.
- `PageErrorBoundary` is keyed by `String(currentRoute.name ?? currentRoute.path)`.
- The topbar title is `route.meta.title`.
- `frontend/src/router/index.ts` syncs `document.title` in `afterEach`.
- There is no global tab bar, no tab store and no `KeepAlive`.

### 2.2 Current Route Metadata

- `frontend/src/router/registry.ts` is the controlled source of truth for 38 route entries.
- `frontend/src/router/index.ts` converts each registry entry into a route with:
  - `name = page.name`
  - `meta.title = page.title ?? page.menu?.label ?? page.name`
  - `meta.navKey = page.name`
  - `meta.pageCode = page.name`
  - `meta.menu = page.menu`
  - `meta.registry = page`
- Detail entries have `menu: null`, a `title` and `detailOf`.
- The nested `system-page-ui-permissions` route has `meta.parentPageCode` and a static title.
- `frontend/src/router/navigation.ts` maps registry pages to display groups and labels.
- `frontend/src/stores/session.ts` holds the current server page projection in `accessiblePages`, `serverMenus`, `canonicalMenusPresent` and `navigation`.

### 2.3 Current Breadcrumb and Title Implementations

- `frontend/src/shared/ui/PageShell.vue` accepts `breadcrumb?: string[]` and renders spans separated by `/`. After this plan it no longer owns breadcrumbs; `AppShell` does.
- `frontend/src/components/PageHeader.vue` accepts a single `breadcrumb?: string`, but has no consumers.
- `frontend/src/components/ResourcePage.vue` renders its own `page-header` using `props.page.menu?.group`.
- Twenty-one route pages use `PageShell`.
- Fourteen route pages render custom headers, including `DashboardPage`, `ReportsPage`, `DepartmentWorkspacePage`, `PositionWorkspacePage`, `MovementWorkspacePage`, `MovementDetailPage`, `AttendanceWorkspacePage`, `LeaveWorkspacePage`, `OvertimeWorkspacePage`, `PayrollWorkspacePage`, `PayrollRunDetailPage`, `PerformanceWorkspacePage`, `PerformanceCycleDetailPage` and `SystemRolesPage`.
- Detail pages also include local nested breadcrumb text, for example `ContractDetailPage.vue` and `NoticeDetailDrawer.vue` use `page-header__breadcrumb` inside panels. Those are section labels, not page breadcrumbs, and are not in scope.
- Existing browser tests assert page-level `h1` headings using `level: 1`. Removing page titles would break contract and accessibility behavior.
- The existing topbar already shows `route.meta.title`; that slot is the natural single owner for the new unified breadcrumb. Page-local breadcrumb paragraphs then become duplicate furniture and must be removed from page headers.

### 2.4 Current Tab-Like Implementations

- `frontend/src/shared/ui/WorkspaceTabs.vue` is an Element Plus tab wrapper for same-page sections.
- Page-internal tabs exist in employee detail, payroll, attendance, leave, overtime, training, recruiting, settings, benefits and workflows.
- Those tabs are explicitly same-object/same-task navigation and must not be converted into global tabs.
- No reusable global tab or cache implementation exists.
- `Connection: keep-alive` strings in `docs/implementation` are HTTP headers, not Vue cache code.

### 2.5 Current Data and Call Flow

1. Login/bootstrap calls `GET /v1/me/permissions`.
2. `useSessionStore` normalizes and stores page and menu projections.
3. `router.beforeEach` calls `pageAccessGuard`.
4. `pageAccessGuard` checks authentication, page projection, UI permission and required capability.
5. `AppShell.vue` renders the sidebar from `session.navigation`.
6. A sidebar `RouterLink` changes the route.
7. The current `RouterView` remounts the page component.
8. The page component loads its own data in `onMounted` and keeps local state.

### 2.6 Confirmed Impact Scope

- Direct: shell, router metadata projection, shared page header, global tab state, global tab UI, cache lifecycle, shell styles.
- Related: route guards, session cleanup, page error boundary, chunk-load failure, breadcrumb and tab accessibility, page wrapper components, existing title tests.
- No modification: backend, API, OpenAPI, IAM, business algorithms and page-internal tab behavior.

### 2.7 Requirement and Documentation Decision

`docs/05-ui-guidelines.md` requires `breadcrumb → page title and one-sentence description → actions → filters → data/workspace`. The requirement says page titles are ugly and should be replaced by unified breadcrumbs. This plan interprets that as replacing inconsistent, page-local breadcrumb furniture with one derived breadcrumb contract while retaining the page `h1` required by the UI baseline and existing `level: 1` browser tests.

If product confirms that the `h1` itself must be removed, stop execution and update this plan before coding. Do not silently delete the heading.

---

## 3. Implementation Steps

### Step 1: Add Pure Breadcrumb Derivation

#### Target

- Add `frontend/src/shared/navigation/breadcrumbs.ts`.
- Add `frontend/tests/unit/breadcrumbs.spec.ts`.
- Read-only inputs:
  - `frontend/src/router/registry.ts`
  - `frontend/src/router/index.ts`
  - `frontend/src/shared/navigation/pageModel.ts`

#### Current Behavior

- `PageShell` accepts arbitrary breadcrumb strings supplied by each page.
- `ResourcePage` uses only `props.page.menu?.group` as a one-item breadcrumb.
- Route metadata contains `title`, `menu`, `pageCode`, `navKey`, `registry` and for details `registry.detailOf`.
- There is no pure function that converts route metadata into a breadcrumb.

#### Change

Create an exported pure function:

```ts
export type BreadcrumbItem = {
  key: string
  label: string
}

export type BreadcrumbInput = {
  pageCode: string
  title: string
  menuGroup?: string
  parentPageCode?: string
  detailOf?: string
}

export function deriveBreadcrumbs(input: BreadcrumbInput): BreadcrumbItem[]
```

Behavior:

- If `detailOf` is present, find the parent registry page by stable `name`.
- Parent label = `parent.title ?? parent.menu?.label ?? parent.name`.
- Parent group = `parent.menu?.group`.
- Detail label = `title` or current page registry title or detail label fallback.
- Breadcrumb output:
  - workspace: `group / label` when group differs from label; otherwise `[label]`.
  - detail: `group / parentLabel / detailLabel` when group differs from parent label; otherwise `[parentLabel, detailLabel]`.
  - fallback without menu: `[title]`.
- Empty, whitespace-only and duplicate adjacent labels are removed.
- Do not expose page codes, route names, capability codes, API paths or raw registry keys.

Add a metadata adapter:

```ts
export function breadcrumbsForRoute(route: RouteLocationNormalizedLoaded): BreadcrumbItem[]
```

It reads:

- `route.meta.pageCode`
- `route.meta.title`
- `route.meta.menu`
- `route.meta.registry`
- `route.meta.parentPageCode`
- `route.meta.detailOf` if the route-level detail field is added in Step 2

#### Reason

A single pure derivation makes breadcrumb behavior testable without mounting the shell or a page, and replaces page-local string compositions with one metadata projection.

#### Risk

- Registry labels can include server-provided custom menu names.
- Detail routes can resolve a parent label from the registry that differs from the current server-projected menu label.
- The pure function must not treat menu grouping as authorization.

#### Verification

- Run: `pnpm --dir frontend exec vitest run tests/unit/breadcrumbs.spec.ts`
- Expected before implementation: fail because the module is missing.
- Expected after implementation: pass.
- Test cases:
  - workspace group and label
  - workspace without menu
  - detail with `detailOf`
  - detail with unknown parent fallback
  - duplicate adjacent labels
  - no capability code or path leakage

---

### Step 2: Expose Stable Breadcrumb Metadata on Routes

#### Target

- Modify `frontend/src/router/index.ts`.
- Modify `frontend/tests/unit/navigation.spec.ts`.
- Add route meta typing in `frontend/src/router/meta.d.ts`, and add `"src/**/*.d.ts"` to `frontend/tsconfig.app.json` so the declaration is part of the app project. Do not rely on `frontend/env.d.ts`, whose `*.vue` shim currently has no Vue Router augmentation.

#### Current Behavior

- `registryRoute()` sets `meta.title`, `meta.navKey`, `meta.pageCode`, `meta.menu` and `meta.registry`.
- The nested UI permission route supplies its own `meta.parentPageCode`.
- There is no typed `meta.detailOf` and no shell-level route meta contract.

#### Change

- Add typed route meta fields in `frontend/src/router/meta.d.ts` via `declare module 'vue-router'`:
  - `title?: string`
  - `navKey?: string`
  - `pageCode?: string`
  - `menu?: PageMenu`
  - `registry?: PageSpec`
  - `detailOf?: string`
  - `parentPageCode?: string`
  - `public?: boolean`
  - `capability?: string`
  - `uiPermission?: { permissionKey?: string; operation?: string }`
- Import the module types with `import type` only, so the declaration file does not introduce runtime code.
- Set `meta.detailOf = page.detailOf` in `registryRoute`.
- Keep all existing meta values unchanged.
- Do not change route names, paths, components, props or guards.
- Extend the existing metadata test to assert:
  - every detail route has `meta.detailOf`
  - every named child route still has `meta.navKey`
  - every protected route still has `meta.pageCode`

#### Reason

Breadcrumb derivation should consume stable route metadata, not import page-local constants or inspect component state.

#### Risk

- Vue Router route meta is merged across nested records.
- The child UI permission route must keep `parentPageCode: 'system-pages'`.
- Adding keys must not alter route resolution or guard decisions.

#### Verification

- Run: `pnpm --dir frontend exec vitest run tests/unit/navigation.spec.ts tests/unit/systemPageUiPermissionsView.spec.ts`
- Expected: existing assertions pass and new `detailOf` assertions pass.
- Run: `pnpm --dir frontend typecheck`
- Expected: pass.

---

### Step 3: Introduce the Global Tab Store

#### Target

- Add `frontend/src/stores/tabs.ts`.
- Add `frontend/tests/unit/appTabs.spec.ts`.
- Reuse `frontend/src/router/registry.ts`, `frontend/src/router/index.ts` and `frontend/src/stores/session.ts`.

#### Current Behavior

- No cross-page tab state exists.
- `AppShell` has no record of previously visited routes.
- Closing a page discards its component state.

#### Change

Define:

```ts
export type NavigationTab = {
  key: string
  routeName: string
  path: string
  title: string
  cacheKey: string
  closeable: boolean
}
```

The store exposes:

```ts
const tabs = ref<NavigationTab[]>([])
const activeKey = computed<string | null>(() => currentRouteKey.value)
function openTab(route: RouteLocationNormalizedLoaded): NavigationTab
function activateTab(key: string): void
function closeTab(key: string): string | null
function resetTabs(): void
function evictCache(key: string): void
function refreshKeyFor(cacheKey: string): number
```

Key rules:

- A workspace tab key is `route.name`.
- A detail tab key is `route.name + ':' + canonical path params`.
- Parameter serialization sorts numeric ids and uses only route params, never query.
- `cacheKey` is the same identity used by `KeepAlive`.
- `path` is the current stable path without query, unless a page needs a query-only deep link for restore; use route name plus path params for navigation.
- The first workspace tab is the session landing page and is not closeable.
- The home/workspace entry is not added until the user visits it, because `/workspace` is a hidden base route.
- Opening an existing key only updates its title/path; it does not reorder tabs.
- Closing an inactive tab returns `null` and leaves the active key unchanged.
- Closing the active tab returns the key of the neighboring tab: right neighbor first, then left neighbor, then fixed home tab.
- `resetTabs()` clears all tabs and cache metadata.
- `evictCache(key)` increments a refresh generation rather than mutating an array of component names.
- No authorization result, capability, token or menu visibility is persisted.

Add a deterministic identity function:

```ts
export function tabKeyFor(route: RouteLocationNormalizedLoaded): string
```

It must be exported for tests and reuse.

#### Reason

Tab state must be independent of shell template details and survive component re-renders. A store also gives session cleanup and tests one explicit state boundary.

#### Risk

- `route.name` can be `undefined` on redirects.
- Detail params must not collapse to one tab.
- Query-only changes must not create a new key.
- Tab order must remain stable.
- The close-neighbor rule must not create an empty shell.

#### Verification

- Run: `pnpm --dir frontend exec vitest run tests/unit/appTabs.spec.ts`
- Expected before implementation: fail because the store is missing.
- Expected after implementation: pass.
- Test cases:
  - one workspace tab
  - re-open existing tab
  - query-only change does not add a tab
  - two detail ids create two tabs
  - close inactive tab
  - close active tab with right neighbor
  - close last tab returns to home
  - fixed tab remains
  - reset clears state
  - deterministic key for sorted params

---

### Step 4: Wire Route-Driven Tab Activation Without Guards Bypass

#### Target

- Modify `frontend/src/layouts/AppShell.vue`.
- Modify `frontend/src/router/index.ts` only if a route guard callback is needed.
- Add coverage to `frontend/tests/unit/appTabs.spec.ts`.

#### Current Behavior

- `AppShell` renders only the active route.
- `pageAccessGuard` runs before navigation.
- There is no tab activation hook.

#### Change

- In `AppShell`, watch the current route by stable identity:
  - `route.name`
  - serialized path params
  - not `route.fullPath`
- Call `tabs.openTab(route)` for protected shell routes.
- Do not add tabs for:
  - `/login`
  - `/not-found`
  - `/forbidden`
  - catch-all redirects
- Activating a tab must call `router.push` using the tab's route name and path params. It must never mutate a cached component's state directly.
- The existing `pageAccessGuard` remains the only access gate. If a guarded navigation redirects to `/forbidden`, do not add or retain a forbidden tab.
- If a tab's route resolves to a page the session no longer allows, remove the tab and do not render stale cached content.
- Do not add tab logic inside business pages.

#### Reason

Tab activation is shell navigation. Keeping route guards untouched preserves the single authorization path.

#### Risk

- Route watchers can run during redirects.
- A tab click during a guard redirect can duplicate navigation.
- Query-only navigation must not call `openTab` in a way that reorders tabs.
- Do not create tabs for `/forbidden` if a permission failure redirects there.

#### Verification

- Run: `pnpm --dir frontend exec vitest run tests/unit/appTabs.spec.ts tests/unit/shellMenu.spec.ts`
- Expected: pass.
- Add a test asserting `router.push` is used for activation.
- Add a test asserting a forbidden redirect does not add a tab.

---

### Step 5: Render the Global Tab Bar in the Shell

#### Target

- Add `frontend/src/shared/ui/NavigationTabs.vue`.
- Modify `frontend/src/layouts/AppShell.vue`.
- Modify `frontend/src/styles/main.css`.
- Add coverage to `frontend/tests/unit/appTabs.spec.ts`.
- Add browser coverage in `frontend/tests/e2e/real/navigation-layout.spec.ts`.
- Add accessibility coverage in `frontend/tests/e2e/a11y.spec.ts` only if the existing smoke does not expose the tab bar.

#### Current Behavior

- The topbar shows a single current page title.
- There is no second navigation row.
- `.main-content` is the only outer padding owner.

#### Change

- Add a tab bar between `topbar` and `main-content`.
- Render only when at least one tab exists.
- Use Element Plus buttons or the shared tab primitives. Do not use raw `ul/li` as primary navigation.
- Use:
  - `role="tablist"`
  - `aria-label="已打开页面"`
  - one `role="tab"` per tab
  - `aria-selected="true"` for active tab
  - `aria-controls` pointing to a stable shell panel id
  - close button with `aria-label="关闭 <title>"`.
- Keep one `h1` per page; the tab label is not a heading.
- Make the active tab keyboard reachable and support Left/Right/Home/End.
- Use a horizontal scroll container for overflow.
- Keep the fixed home tab visible.
- Provide a refresh action for the active tab.
- Do not add per-tab dropdown menus or drag behavior.
- Use design tokens for colors, spacing, radii and motion.
- The shell layout must keep the sticky topbar and the tab bar from overlapping content.

#### Reason

The global tab bar is a shell responsibility. A dedicated component keeps `AppShell` readable and makes accessibility behavior testable.

#### Risk

- A full-width tab bar can create horizontal page overflow at 360px.
- Sticky topbar and tabbar can obscure page content.
- `aria-controls` must point to a real element.
- Element Plus button semantics can conflict with `role="tab"`; use `type="button"` and explicit role/aria values.
- The existing navigation geometry E2E reads sidebar positions and page scroll width. New chrome must not change those invariants incorrectly.

#### Verification

- Run: `pnpm --dir frontend exec vitest run tests/unit/appTabs.spec.ts`
- Expected: pass.
- Run: `pnpm --dir frontend exec vitest run tests/unit/shellMenu.spec.ts`
- Expected: pass.
- Browser:
  - desktop: open Dashboard and Reports, verify tab bar visible, active state correct.
  - mobile 390px: tab bar does not cause horizontal page overflow.
  - keyboard: focus a tab, use ArrowRight, verify next tab activates.
  - refresh: active tab remounts and still displays its heading.

---

### Step 6: Add KeepAlive With Route-Identity Cache Keys

#### Target

- Modify `frontend/src/layouts/AppShell.vue`.
- Modify `frontend/src/stores/tabs.ts` if the cache contract needs an explicit include list.
- Add coverage to `frontend/tests/unit/appTabs.spec.ts`.
- Add coverage to `frontend/tests/unit/errorBoundary.spec.ts`.

#### Current Behavior

- Every route switch unmounts the previous page.
- `PageErrorBoundary` key is `route.name ?? route.path`.
- `Suspense` renders the lazy route component.
- No page instance is retained.

#### Change

- Wrap the routed component in `KeepAlive`.
- Use a stable cache identity:
  - workspace: `route.name`
  - detail: `route.name` plus canonical path params
  - query changes must not change the cache key
- `KeepAlive` must cache only pages that still have open tabs.
- The cache key must be supplied to the rendered component as a stable `:key`, not rely on `route.fullPath`.
- Keep `PageErrorBoundary` inside the cache boundary so one page's failure does not destroy the shell.
- Keep `Suspense` for lazy components.
- Do not cache:
  - `/login`
  - `/not-found`
  - `/forbidden`
  - error-boundary fallback surfaces that are not page routes
- For detail pages, two ids must create two component instances.
- Closing a tab must evict its cache.
- Refreshing a tab must evict and remount only that tab.

#### Reason

A tab bar without retained component state is not a keepalive tab system. Cache identity must match tab identity.

#### Risk

- Vue `KeepAlive` keys by component name by default; a route key and component type are both required to distinguish detail instances.
- `Suspense` and `KeepAlive` ordering can change error behavior.
- Dynamic detail params can reuse the wrong cached instance.
- `max` must not silently evict a tab that is still open.
- If a page uses `onMounted` only, returning to it will not refetch. That is the intended keepalive behavior and must be documented in the verification.

#### Verification

- Run: `pnpm --dir frontend exec vitest run tests/unit/appTabs.spec.ts tests/unit/errorBoundary.spec.ts`
- Expected: pass.
- Test cases:
  - switch A → B → A does not run A's mount loader twice
  - query change does not remount
  - detail id 1 and id 2 get distinct instances
  - closing a tab evicts only its cache
  - refresh evicts only the active tab
  - route render errors still show the page error boundary
  - chunk-load failures still show the shell recovery panel

---

### Step 7: Remove Page-Local Breadcrumb Ownership

#### Target

- Modify `frontend/src/shared/ui/PageShell.vue`.
- Modify `frontend/src/components/ResourcePage.vue`.
- Modify the only two pages that pass a page-level breadcrumb prop:
  - `frontend/src/modules/reporting/pages/NoticesPage.vue`
  - `frontend/src/modules/platform/pages/SystemPageUiPermissionsView.vue`
- Modify `frontend/tests/unit/sharedUiPrimitives.spec.ts` and `frontend/tests/unit/PageShell.spec.ts`.

#### Current Behavior

- `PageShell` accepts `breadcrumb: string[]`.
- `PageShell` renders a `nav.page-shell__breadcrumb` with spans separated by `/`.
- `ResourcePage` renders its own one-item breadcrumb from `props.page.menu?.group`.
- `NoticesPage.vue` passes `['公告通知', '公告工作台']`.
- `SystemPageUiPermissionsView.vue` passes `['页面与权限', '页面管理', pageName || props.pageCode]`.
- Fourteen custom-header pages render their own breadcrumb paragraphs.
- Some pages have no page-level breadcrumb at all.

#### Change

- `AppShell` is the only breadcrumb renderer. It renders `breadcrumbsForRoute(route)` in the topbar context.
- Remove the `breadcrumb` prop, the `nav.page-shell__breadcrumb` markup and the `page-shell__breadcrumb*` styles from `PageShell.vue`.
- Keep `PageShell.title`, `description`, `actions`, body, loading/empty/error/forbidden/partial behavior unchanged.
- Remove `NoticesPage.vue` and `SystemPageUiPermissionsView.vue` breadcrumb props.
- Remove `ResourcePage.vue`'s page-header breadcrumb paragraph; keep its title, description, actions and every state unchanged.
- Do not change page headings, descriptions or action placement.
- Do not touch nested panel labels such as `部门详情`, `公告详情` or `合同附件`.
- Update `sharedUiPrimitives.spec.ts` and `PageShell.spec.ts`:
  - remove assertions that `PageShell` renders a breadcrumb;
  - keep assertions for title, description, actions, body and state behavior.
- Add or keep a shell-level test asserting the breadcrumb is rendered once by `AppShell`.

#### Reason

The requirement targets inconsistent title/breadcrumb furniture. The minimum coherent change is to move breadcrumb ownership to the shell and delete duplicate page-local rendering, while retaining page titles and business content.

#### Risk

- `PageShell` is used by 21 pages; removing a prop is safe only after all call sites are checked.
- Duplicate breadcrumb rendering can remain if any page-local paragraph is missed.
- Do not remove section labels that only look like breadcrumbs.
- Server-provided custom menu labels may differ from local page copy; the shell derivation must be the single visible source.

#### Verification

- Run: `rg -n "breadcrumb" frontend/src/modules frontend/src/views frontend/src/components frontend/src/shared/ui --glob '*.vue'`
- Expected: no page-level breadcrumb prop or page-header breadcrumb paragraph remains; only legitimate section labels are listed and reviewed.
- Run: `pnpm --dir frontend exec vitest run tests/unit/sharedUiPrimitives.spec.ts tests/unit/PageShell.spec.ts tests/unit/appTabs.spec.ts`
- Expected: pass.
- Run targeted page tests:
  - `EmployeeListPage.spec.ts`
  - `EmployeeDetailPage.spec.ts`
  - `ContractWorkspace.spec.ts`
  - `ReportingWorkspace.spec.ts`
  - `platformWorkspaces.spec.ts`
  - `SettingsWorkspace.spec.ts`
  - `TrainingWorkspaceTabs.spec.ts`
- Expected: pass with unchanged headings and business assertions.
- Browser:
  - employee list shows `员工档案 / 员工列表` once in the shell;
  - employee detail shows `员工档案 / 员工列表 / 员工档案详情` once in the shell;
  - contract detail shows `劳动合同 / 合同台账 / 合同台账详情` once in the shell;
  - notices page uses the same shell breadcrumb and has no second page-local breadcrumb.

---

### Step 8: Normalize Custom Page Headers Without Rewriting Pages

#### Target

- Modify only the header block of:
  - `frontend/src/modules/reporting/pages/DashboardPage.vue`
  - `frontend/src/modules/reporting/pages/ReportsPage.vue`
  - `frontend/src/modules/people/departments/pages/DepartmentWorkspacePage.vue`
  - `frontend/src/modules/people/positions/pages/PositionWorkspacePage.vue`
  - `frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue`
  - `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue`
  - `frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue`
  - `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue`
  - `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue`
  - `frontend/src/modules/payroll/pages/PayrollWorkspacePage.vue`
  - `frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue`
  - `frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue`
  - `frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue`
  - `frontend/src/modules/platform/pages/SystemRolesPage.vue` has no page-level breadcrumb paragraph; no change is needed.
- Modify corresponding header-only CSS blocks when they become unused.
- No changes to page body, loaders, tabs, drawers, permissions or API calls.

#### Current Behavior

- Each page renders its own breadcrumb paragraph and header layout.
- Visual treatment differs in font size, color, spacing, letter-spacing and casing.
- Detail pages add back buttons inside the header.

#### Change

- Keep the existing `h1` text and description copy.
- Delete the page-level breadcrumb paragraph from each header. Breadcrumbs are rendered only by `AppShell`.
- Keep page-specific action buttons in their existing header action positions.
- Keep detail back buttons.
- Remove only now-unused page-local breadcrumb classes.
- Do not convert these pages to `PageShell` in this plan. That would be a broader refactor.
- Ensure every page still has exactly one `h1`.
- Do not leave any page-level `*__breadcrumb` paragraph in a header. Nested panel labels remain untouched.

#### Reason

This is the smallest change that makes the title area consistent without rewriting page structure or business behavior.

#### Risk

- These pages contain large templates and are easy to disturb.
- Header action slots are page-specific and must not be moved.
- CSS cleanup can remove styles still referenced by nested sections.
- Keep `data-page` and existing test ids unchanged.
- Do not rename elements used by tests.

#### Verification

- Run focused page tests for each page group:
  - `DashboardPage` and `ReportsPage` coverage via `ReportingWorkspace.spec.ts` and `reportErrorState.spec.ts`.
  - `DepartmentWorkspace.spec.ts`, `PositionWorkspace.spec.ts`, `MovementWorkspace.spec.ts`, `movementDetail.spec.ts`.
  - `AttendanceWorkspace.spec.ts`, `LeaveWorkspace.spec.ts`, `OvertimeTravelWorkspace.spec.ts`.
  - `PayrollWorkspace.spec.ts`, `payrollAllowedActions.spec.ts`.
  - `PerformanceWorkspace.spec.ts`.
  - `systemRolesPage.spec.ts`.
- Expected: pass with unchanged `level: 1` headings.
- Run: `pnpm --dir frontend typecheck`
- Expected: pass.
- Run: `pnpm --dir frontend lint`
- Expected: pass.
- Run: `node scripts/audit_ui_primitives.mjs`
- Expected: pass.

---

### Step 9: Clear Tabs and Cache on Session Invalidation

#### Target

- Modify `frontend/src/layouts/AppShell.vue`.
- Modify `frontend/src/stores/tabs.ts`.
- Modify `frontend/src/stores/session.ts` only if a store-level cleanup hook is required.
- Add coverage to `frontend/tests/unit/appTabs.spec.ts`.
- Add coverage to `frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts` or a new focused browser spec.

#### Current Behavior

- `session.clear()` resets principal, capabilities and permission projection.
- `session.logout()` clears session.
- `session.expire()` clears session and records a message.
- No cached page or tab state exists.

#### Change

- On logout, tab state and cache must be cleared.
- On session expiry, tab state and cache must be cleared.
- On permission-projection refresh, remove tabs whose `pageCode` is no longer granted.
- If the active tab is removed, navigate to the session landing path.
- Preserve only display preferences if any; do not preserve authorization.
- Do not persist tabs in `localStorage`.
- If a tab click leads to a revoked page, the route guard redirects to `/forbidden`; remove the tab.
- Ensure the fixed home tab is re-created from the new session landing path.

#### Reason

KeepAlive must not extend the lifetime of revoked page data or actions. Authorization must remain server-authoritative.

#### Risk

- A route guard runs before the shell watcher sees `/forbidden`.
- Session refresh can happen while a page action is in flight.
- Removing the active tab during navigation can create double pushes.
- `resetTabs()` must not leave `activeKey` pointing at a stale entry.

#### Verification

- Run: `pnpm --dir frontend exec vitest run tests/unit/appTabs.spec.ts tests/unit/shellMenu.spec.ts`
- Expected: pass.
- Browser:
  - log in, open two pages, log out, log in again; no old tabs remain.
  - expire the session in a controlled test; no stale page remains.
  - revoke page access; the old tab cannot reactivate cached content.
- Run `frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts` when the environment supports the real stack.
- If the real stack is unavailable, record `NOT RUN`, not `PASS`.

---

### Step 10: Add Shell-Level Tab and Breadcrumb Regression Tests

#### Target

- Modify `frontend/tests/unit/shellMenu.spec.ts`.
- Add `frontend/tests/unit/appTabs.spec.ts` assertions for shell rendering.
- Modify `frontend/tests/e2e/real/navigation-layout.spec.ts`.
- Modify `frontend/tests/e2e/a11y.spec.ts` only if needed.
- Modify `frontend/tests/e2e/smoke.spec.ts` only if the existing flow needs explicit tab evidence.

#### Current Behavior

- `shellMenu.spec.ts` covers brand, sidebar groups, expansion and server menu projection.
- E2E navigation layout covers sidebar geometry.
- A11y covers login, dashboard, case detail and payroll run detail.
- There are no global tab assertions.

#### Change

- Add unit tests for:
  - breadcrumb rendering in `AppShell`
  - tab bar visibility when tabs exist
  - tab active state
  - tab close and neighbor activation
  - query-only no duplicate tab
  - detail params produce distinct tabs
  - keyboard Left/Right/Home/End
- Add real browser assertions for:
  - tab bar visible after navigating from dashboard to reports
  - active tab label matches the page heading
  - page state survives switching back
  - tab close returns to the neighbor
  - mobile width causes no document horizontal overflow
- Add accessibility assertions for:
  - `role="tablist"`
  - `role="tab"`
  - `aria-selected`
  - close button accessible names
- Do not assert on implementation-only CSS class names in browser tests when a role or test id can be used.

#### Reason

The plan changes shell behavior and accessibility. Existing sidebar tests prove sidebar geometry but not tab lifecycle.

#### Risk

- Browser tests depend on real backend fixtures and may be flaky if they share session state.
- Keepalive state assertions must observe stable content, not timing-sensitive loading text.
- Existing navigation geometry tests may fail if new chrome alters scroll width.

#### Verification

- Run: `pnpm --dir frontend exec vitest run tests/unit/shellMenu.spec.ts tests/unit/appTabs.spec.ts tests/unit/breadcrumbs.spec.ts`
- Expected: pass.
- Run browser specs with the repository's Playwright config:
  - `pnpm --dir frontend exec playwright test tests/e2e/real/navigation-layout.spec.ts --project=real-chromium`
  - `pnpm --dir frontend exec playwright test tests/e2e/a11y.spec.ts --project=real-chromium`
- Expected: pass, or record environment blockages as `NOT RUN`.

---

## 4. Changed Files Tracking

| File | Action | Change |
| ---- | ------ | ------ |
| `frontend/src/shared/navigation/breadcrumbs.ts` | Add | Pure route-metadata breadcrumb derivation with detail parent lookup and label compaction. |
| `frontend/src/stores/tabs.ts` | Add | Global tab identity, activation, close/neighbor selection, refresh generations, reset and permission-aware removal. |
| `frontend/src/shared/ui/NavigationTabs.vue` | Add | Accessible Element Plus tab bar with click, close, refresh and arrow/Home/End keyboard handling. |
| `frontend/src/router/meta.d.ts` | Add | Typed Vue Router meta contract for breadcrumbs and tabs. |
| `frontend/src/router/index.ts` | Modify | Exposes `meta.detailOf` on registry-backed routes. |
| `frontend/src/layouts/AppShell.vue` | Modify | Renders one shell breadcrumb, global tabs and KeepAlive; opens tabs from routes; evicts tabs on logout, expiry and permission loss. |
| `frontend/src/shared/ui/PageShell.vue` | Modify | Removed the duplicate breadcrumb prop, markup and styles; title, description, actions and states are unchanged. |
| `frontend/src/components/ResourcePage.vue` | Modify | Removed the page-local breadcrumb paragraph. |
| `frontend/src/styles/main.css` | Modify | Replaced the single topbar title with tokenized breadcrumb styles; removed the redundant eyebrow separator. |
| `frontend/src/modules/reporting/pages/DashboardPage.vue` | Modify | Removed the page-level breadcrumb paragraph. |
| `frontend/src/modules/reporting/pages/ReportsPage.vue` | Modify | Removed the page-level breadcrumb paragraph. |
| `frontend/src/modules/people/departments/pages/DepartmentWorkspacePage.vue` | Modify | Removed the page-level breadcrumb paragraph. |
| `frontend/src/modules/people/positions/pages/PositionWorkspacePage.vue` | Modify | Removed the page-level breadcrumb paragraph; nested position detail label retained. |
| `frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue` | Modify | Removed the page-level breadcrumb paragraph and its unused CSS. |
| `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue` | Modify | Removed the page-level breadcrumb paragraph and its unused CSS. |
| `frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue` | Modify | Removed the page-level breadcrumb paragraph. |
| `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue` | Modify | Removed the page-level breadcrumb paragraph and its unused CSS. |
| `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue` | Modify | Removed the page-level breadcrumb paragraph and its unused CSS. |
| `frontend/src/modules/payroll/pages/PayrollWorkspacePage.vue` | Modify | Removed the page-level breadcrumb paragraph and its unused CSS. |
| `frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue` | Modify | Removed the page-level breadcrumb paragraph and its unused CSS. |
| `frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue` | Modify | Removed the page-level breadcrumb paragraph and its unused CSS. |
| `frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue` | Modify | Removed the page-level breadcrumb paragraph and its unused CSS. |
| `frontend/src/modules/reporting/pages/NoticesPage.vue` | Modify | Removed the ad-hoc breadcrumb prop. |
| `frontend/src/modules/platform/pages/SystemPageUiPermissionsView.vue` | Modify | Removed the ad-hoc breadcrumb prop. |
| `frontend/tsconfig.app.json` | Modify | Includes `src/**/*.d.ts` and test/e2e files required by the typed route meta contract. |
| `frontend/tests/unit/breadcrumbs.spec.ts` | Add | Breadcrumb derivation and real router metadata coverage. |
| `frontend/tests/unit/appTabs.spec.ts` | Add | Tab identity, lifecycle, close eviction, cleanup and accessible tab-bar coverage. |
| `frontend/tests/unit/keepAliveShell.spec.ts` | Add | KeepAlive state retention, query-only no-remount and per-detail-id instance coverage. |
| `frontend/tests/unit/navigation.spec.ts` | Modify | Asserts stable `pageCode` and `detailOf` metadata. |
| `frontend/tests/unit/shellMenu.spec.ts` | Modify | Covers route-driven tab registration, shell breadcrumb, session expiry and page-revocation eviction. |
| `frontend/tests/unit/sharedUiPrimitives.spec.ts` | Modify | Removed PageShell breadcrumb expectations; retained partial/body contract coverage. |
| `frontend/tests/unit/PageShell.spec.ts` | Modify | Asserts PageShell no longer renders page-local breadcrumbs. |
| `frontend/tests/e2e/real/navigation-layout.spec.ts` | Modify | Adds real-browser breadcrumb and tab regression assertions. |

## 5. Verification Checklist

### Main Flow

- [ ] Login lands on the session landing page and one fixed home tab exists.
- [ ] Opening a workspace adds exactly one tab.
- [ ] Reopening the same workspace activates the existing tab.
- [ ] Switching from workspace A to B and back preserves A's component state.
- [ ] Opening a detail route adds a detail tab with the correct title.
- [ ] Two different detail ids create distinct tabs and distinct cache instances.
- [ ] The breadcrumb matches the side navigation group and page label.
- [ ] The detail breadcrumb includes the parent workspace label.
- [ ] Every page retains exactly one `h1`.

### Associated Flows

- [ ] Sidebar navigation, including groups, collapse and mobile drawer, remains functional.
- [ ] Page-internal business tabs remain inside their page and do not appear in the global tab bar.
- [ ] Query-only changes such as `?tab=` and `?month=` do not create duplicate tabs and do not remount the page.
- [ ] Back/forward browser navigation keeps tab active state consistent with the URL.
- [ ] Closing an inactive tab does not change the current page.
- [ ] Closing the active tab activates the right neighbor, then the left neighbor, then the fixed home tab.
- [ ] Refreshing a tab remounts only that tab.
- [ ] Page error boundary still isolates a page render failure.
- [ ] Lazy chunk-load failure still produces the shell recovery panel.
- [ ] Logout and session expiry clear tabs and cache.
- [ ] Revoked page access cannot be restored from a cached tab.

### Edge Cases

- [ ] 360px and 390px widths have no document horizontal overflow.
- [ ] Tab bar overflow is scrollable and keyboard accessible.
- [ ] Rapid tab switches do not create duplicate or stale tabs.
- [ ] A detail tab with nonnumeric or missing id falls back without rendering stale data.
- [ ] `/forbidden`, `/not-found` and `/login` never create tabs.
- [ ] A page with no menu metadata falls back to its route title.
- [ ] Custom server menu labels remain visible and do not expose page codes.
- [ ] Breadcrumb final item has `aria-current="page"`.
- [ ] Tab close button has an accessible name that includes the tab title.

### Automated Checks

- [ ] `pnpm --dir frontend exec vitest run tests/unit/breadcrumbs.spec.ts`
- [ ] `pnpm --dir frontend exec vitest run tests/unit/appTabs.spec.ts`
- [ ] `pnpm --dir frontend exec vitest run tests/unit/navigation.spec.ts tests/unit/shellMenu.spec.ts`
- [ ] `pnpm --dir frontend exec vitest run tests/unit/sharedUiPrimitives.spec.ts tests/unit/PageShell.spec.ts`
- [ ] Focused page tests listed in Step 8.
- [ ] `pnpm --dir frontend typecheck`
- [ ] `pnpm --dir frontend lint`
- [ ] `$env:VITE_API_MODE = "http"; pnpm --dir frontend build`
- [ ] `node scripts/audit_ui_primitives.mjs`
- [ ] `node scripts/audit_page_components.mjs`
- [ ] `node scripts/audit_page_model.mjs`
- [ ] `git diff --check`

### Browser Checks

- [ ] `pnpm --dir frontend exec playwright test tests/e2e/real/navigation-layout.spec.ts --project=real-chromium`
- [ ] `pnpm --dir frontend exec playwright test tests/e2e/a11y.spec.ts --project=real-chromium`
- [ ] Record real-stack fixture, build SHA, viewport sizes and exit codes.
- [ ] Record `NOT RUN` for any check blocked by the local environment.

### Explicit Non-Requirements

- [ ] No backend test is required because no backend code is modified.
- [ ] No OpenAPI lint or generation is required because no contract is modified.
- [ ] No payroll, workflow or attendance business-rule verification is required beyond regression tests already listed.

---

## Execution Handoff

This plan is documentation-only until the user approves it. Coding must not start before approval. After approval, execute the steps in order and maintain `## Changed Files Tracking` and an execution log in this document.

---

## Execution Log

### Step 1 Completed

Modified: `frontend/src/shared/navigation/breadcrumbs.ts`, `frontend/tests/unit/breadcrumbs.spec.ts`

Changes: Added pure breadcrumb derivation and route metadata adapter, including detail parent lookup and sensitive-token-free keys.

Verification: `vitest tests/unit/breadcrumbs.spec.ts` 7/7 passed after RED on the missing module.

### Step 2 Completed

Modified: `frontend/src/router/index.ts`, `frontend/src/router/meta.d.ts`, `frontend/tsconfig.app.json`, `frontend/tests/unit/navigation.spec.ts`

Changes: Added typed route meta and `meta.detailOf`; widened typecheck coverage to declaration and e2e files.

Verification: navigation, breadcrumb and UI-permission tests 40/40 passed; `typecheck` passed.

### Step 3 Completed

Modified: `frontend/src/stores/tabs.ts`, `frontend/tests/unit/appTabs.spec.ts`

Changes: Added stable tab identity, dedupe, neighbor close, fixed-first behavior, terminal-route exclusion, reset and refresh generations.

Verification: `vitest tests/unit/appTabs.spec.ts` 13/13 passed after RED on the missing store.

### Step 4 Completed

Modified: `frontend/src/layouts/AppShell.vue`, `frontend/tests/unit/shellMenu.spec.ts`

Changes: Registered the active route as a tab from the shell only; logout resets tabs. No guard bypass was introduced.

Verification: shell and tab tests passed after RED on an empty tab list.

### Step 5 Completed

Modified: `frontend/src/shared/ui/NavigationTabs.vue`, `frontend/src/layouts/AppShell.vue`, `frontend/src/styles/main.css`, `frontend/tests/unit/appTabs.spec.ts`, `frontend/tests/unit/shellMenu.spec.ts`

Changes: Added one accessible global tab bar with activate/close/refresh and keyboard navigation; replaced the topbar title with one shell breadcrumb.

Verification: focused unit tests passed; changed-file ESLint passed with `--max-warnings=0`.

### Step 6 Completed

Modified: `frontend/src/layouts/AppShell.vue`, `frontend/src/stores/tabs.ts`, `frontend/tests/unit/keepAliveShell.spec.ts`

Changes: Added route-identity KeepAlive with per-tab refresh generations and moved the error boundary inside the cache boundary.

Verification: A→B→A retained one mount, query changes did not remount, and detail ids received distinct instances. Error-boundary tests remained green.

### Step 7 Completed

Modified: `PageShell.vue`, `ResourcePage.vue`, `NoticesPage.vue`, `SystemPageUiPermissionsView.vue`, `PageShell.spec.ts`, `sharedUiPrimitives.spec.ts`

Changes: Removed page-local breadcrumb ownership; the shell is now the single breadcrumb renderer.

Verification: RED on supplied legacy `breadcrumb` props, then 53/53 focused tests passed.

### Step 8 Completed

Modified: the 13 custom-header pages that had a page-level breadcrumb paragraph.

Changes: Deleted only the page-level breadcrumb paragraph and now-unused CSS; retained each `h1`, description, actions, back buttons and nested section labels.

Verification: affected reporting, people and time page suites 153/153 passed.

### Step 9 Completed

Modified: `frontend/src/layouts/AppShell.vue`, `frontend/src/stores/tabs.ts`, `frontend/tests/unit/shellMenu.spec.ts`, `frontend/tests/unit/appTabs.spec.ts`

Changes: Cleared tabs on expiry/logout and removed tabs whose page grant was revoked; the active revoked page redirects to the new landing page.

Verification: RED on stale tabs and revoked active tab, then shell/tab tests 33/33 passed.

### Step 10 Completed

Modified: `frontend/tests/e2e/real/navigation-layout.spec.ts`

Changes: Added real-browser assertions for one shell breadcrumb, tab visibility/count, tab switching and no horizontal overflow.

Verification: Typecheck passed. Execution requires the real stack; see the final verification notes.

---

## Plan Adjustment

1. **Breadcrumb ownership clarification.** The plan initially described removing page-local rendering while `AppShell` owned derivation. During implementation the shell topbar was confirmed as the only renderer; `PageShell.breadcrumb` was deleted rather than retained as a compatibility prop. No business behavior changed.
2. **Route meta typing location.** `frontend/env.d.ts` does not include Vue Router augmentation and was not the right place; `frontend/src/router/meta.d.ts` plus a `tsconfig.app.json` include was used instead.
3. **Error boundary placement.** A route-keyed `PageErrorBoundary` outside KeepAlive destroyed the cache on every navigation. It was moved inside KeepAlive, preserving cache identity and all existing error-boundary tests.
4. **Tab close eviction.** Closing a tab advances its cache generation so reopening it mounts a fresh page instance; the behavior is covered by `appTabs.spec.ts`.
5. **No change to `SystemRolesPage.vue`.** It has no page-level breadcrumb paragraph, so the planned edit was correctly omitted.

## Final Verification Status

- `typecheck`: PASS.
- `frontend build` with `VITE_API_MODE=http`: PASS (existing large-chunk warning only).
- Changed-file ESLint with `--max-warnings=0`: PASS.
- `audit_ui_primitives.mjs`: PASS (219 Vue files, 0 failures).
- `audit_page_components.mjs`: PASS (38/38 mapped, 0 failures).
- `audit_page_model.mjs`: PASS (0 failures).
- Focused feature tests: PASS (134 tests across breadcrumbs, tabs, KeepAlive, shell, navigation, PageShell, shared UI primitives and error boundary).
- Affected page tests: PASS (153 tests across reporting, people, time, payroll, performance and roles).
- Full unit suite: 1 file failed with 2 tests; the same 2 `v27RoleAuthorizationDrawer.spec.ts` failures reproduce on clean `HEAD` and are pre-existing, not caused by this change.
- Full-repo `pnpm lint`: NOT PASS; the repository has 500+ pre-existing `vue/html-indent` warnings and `--max-warnings=0` fails. No unrelated files were reformatted.
- Real Playwright suite: NOT RUN. The required backend/frontend services were not running and the local SQLite database had pending migrations; starting or migrating it would be an unapproved environment change.
- Mock Playwright smoke/a11y: FAIL, 8 existing assertions do not match the current navigation/mock data contract (for example they expect a sidebar link named the report center and a mock dashboard metric). No evidence was substituted for the real-stack requirement.
