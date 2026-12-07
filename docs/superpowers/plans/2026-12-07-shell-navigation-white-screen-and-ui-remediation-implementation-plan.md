# Implementation Plan

**Feature:** Shell navigation white-screen and UI remediation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the shell-level white screen that appears after consecutive menu/tab navigation, remove the topbar brand text, make breadcrumb ancestors clickable where a real parent route exists, and restyle the existing keepalive tab bar to match the Soybean reference without changing navigation, authorization or business semantics.

**Architecture:** Keep `AppShell.vue` as the single shell owner and keep the existing `tabs` store, route registry, session projection and `pageAccessGuard` unchanged. Fix the Vue renderer contract at the page boundary by making `PageErrorBoundary` render one stable element root, extend the existing breadcrumb model with a real `to` target for the parent page, and restyle the existing `NavigationTabs.vue` in place.

**Tech Stack:** Vue 3.5.46, Vue Router 4.6.5, Pinia 3.0.4, Element Plus 2.14.8, Vitest 3.2.7, Playwright 1.62.1.

## Global Constraints

- Element Plus is the only UI library. Do not add Naive UI or a second component library.
- Global/shared styles use the V2.5/V2.6 semantic tokens. Do not introduce raw hex colors or raw pixel spacing in shared shell styles.
- Page access, `menu_visible`, UI operation visibility, backend action execution, object scope and field ceiling remain separate decisions. A tab or breadcrumb link never grants access.
- Keep exactly one IAM, one page registry, one permission evaluator and one route-access guard.
- Do not change backend routes, OpenAPI contracts, generated API types, permissions, payroll/workflow/time business rules or data.
- Keep one page-level `h1` per page. Do not delete page titles as part of “remove the topbar brand text”.
- Preserve query-only no-remount behavior, per-detail-id cache identity, tab close/refresh semantics and session/permission cleanup.
- Do not persist tab or authorization state in `localStorage`.
- Use TDD where practical: add the failing regression first, run it to confirm the intended failure, implement the minimum, then rerun.
- Record unexecuted checks as `NOT RUN`, never as `PASS`.

---

## 1. Goal

### 1.1 In Scope

1. Fix the reproducible shell white screen after consecutive route/tab changes.
2. Remove the topbar text `菁禾包装 · 人力资源`.
3. Make breadcrumb ancestors clickable when a real parent route exists, with current item non-clickable and marked `aria-current="page"`.
4. Restyle the existing global keepalive tab bar to the Soybean reference: horizontal card-like tabs, clear active state, close action, refresh action, responsive horizontal scrolling.
5. Add regression coverage for the renderer failure, breadcrumb links, topbar text removal and tab presentation.

### 1.2 Out of Scope

- Backend, OpenAPI, IAM, session, role, payroll, workflow, attendance, leave, overtime, travel, performance, recruitment or training behavior.
- Adding routes, pages, menu groups or a second navigation tree.
- Converting page-internal tabs (`WorkspaceTabs.vue` and business-specific tabs) into global tabs.
- Removing the sidebar brand `菁禾包装 HR` or footer brand `菁禾包装 HRMS`.
- Removing page `h1` titles.
- Changing the tab store's identity model, persistence model or authorization semantics.
- Adding right-click tab menus, drag reordering, tab pinning, multi-window synchronization or history persistence.
- Cleaning historical plan/brand documentation.
- Fixing unrelated pre-existing lint/test debt.

### 1.3 Success Criteria

1. Opening at least four different menu pages in sequence never leaves `#main-content` empty or comment-only; each route shows its page content.
2. A page-level error can be followed by navigation to another normal page without destroying the shell or the next page's render tree.
3. The topbar no longer shows `菁禾包装 · 人力资源`; sidebar and footer brand text remain.
4. A detail page breadcrumb links its real parent page (for example `员工档案详情 → 员工列表`); the current breadcrumb item is not a link and has `aria-current="page"`; a menu group without a route is not presented as a fake link.
5. The global tab bar is card-like, clearly marks the active tab, keeps close/refresh actions usable, and remains keyboard accessible and horizontally scrollable on narrow screens.
6. Existing keepalive behavior remains: A→B→A does not remount A; query-only changes do not remount; different detail ids do not share one instance.
7. Existing logout/session-expiry/permission-revocation tab cleanup still works.
8. Focused unit tests, typecheck, changed-file lint and build pass; the real browser regression is either PASS with evidence or explicitly recorded `NOT RUN` when the real stack is unavailable.

---

## 2. Current Understanding

### 2.1 Current Shell Rendering

`frontend/src/layouts/AppShell.vue` owns the sidebar, topbar, global tabs, page outlet and footer. The current page outlet is:

```vue
<RouterView v-else v-slot="{ Component, route: currentRoute }">
  <Transition name="v25-rise" mode="out-in">
    <KeepAlive :max="32">
      <PageErrorBoundary :key="cacheKeyOf(currentRoute)">
        <Suspense>
          <component
            :is="Component"
            v-if="Component"
            :key="cacheKeyOf(currentRoute)"
          />
          <template #fallback>
            <div class="route-loading" role="status">正在加载页面…</div>
          </template>
        </Suspense>
      </PageErrorBoundary>
    </KeepAlive>
  </Transition>
</RouterView>
```

`PageErrorBoundary.vue` currently renders three different root shapes:

```vue
<section v-if="chunkLoadFailed" ...>...</section>
<ErrorState v-else-if="error" ... />
<slot v-else />
```

That is not a stable single element root. `Transition` applies transition hooks to the component's rendered root, and `KeepAlive` caches the boundary wrapper. During `mode="out-in"` navigation, the old root leaves, then the new boundary/page branch has no stable element root to mount into.

### 2.2 Confirmed White-Screen Reproduction

The failure was reproduced against the local mock-mode Vite app, not inferred only from code:

- `/dashboard` rendered.
- Navigating to `/reports` left `#main-content` empty after the transition (`innerHTML === ""`).
- Navigating to `/hr/employees` left `#main-content` as only `<!---->`.
- The route, document title and tab list changed, so this was not a router or data-fetch failure.
- The browser console repeatedly reported:

```text
[Vue warn]: Component inside <Transition> renders non-element root node that cannot be animated.
  at <PageErrorBoundary key="dashboard#0">
  at <KeepAlive max=32>
  at <BaseTransition mode="out-in" ...>
  at <Transition name="v25-rise" mode="out-in">
```

The number “three menus” is a timing symptom, not a business rule. The root cause is the unstable `PageErrorBoundary` root combined with `Transition(out-in) → KeepAlive → PageErrorBoundary`.

### 2.3 Current Breadcrumb Implementation

- `frontend/src/shared/navigation/breadcrumbs.ts` derives `{ key, label }` from route metadata:
  - route title
  - route menu group
  - `detailOf` / `parentPageCode`
  - `PAGE_REGISTRY` parent lookup
- `BreadcrumbItem` has no `to` field, so every breadcrumb is plain text.
- `AppShell.vue` renders the breadcrumb as a `<nav aria-label="面包屑">` with `<span>` items and `/` separators.
- Menu groups such as `员工档案` are navigation directories, not pages. They have no route and must not become fake links.
- Detail pages have a stable parent mapping, for example `employee-detail.detailOf === 'hr-employees'`, which can become `{ name: 'hr-employees' }`.

### 2.4 Current Tab Implementation

- `frontend/src/stores/tabs.ts` owns tab identity, active key, close/reopen behavior and refresh generations.
- `tabKeyFor(route)` uses route name plus path params, not query.
- `frontend/src/shared/ui/NavigationTabs.vue` already implements:
  - `role="tablist"` and `aria-label="已打开页面"`
  - `role="tab"` and `aria-selected`
  - ArrowLeft / ArrowRight / Home / End
  - close buttons with accessible names
  - a refresh button
- The current visual is a plain button/pill row; the reference page uses a card-like tab strip with a clear active fill and border.
- No new state or component is needed for the visual change.

### 2.5 Current Data and Navigation Flow

```text
Login/bootstrap
  → GET /v1/me/permissions
  → useSessionStore normalises accessiblePages/menus/pageActions/uiBusinessPermissions
  → router.beforeEach(pageAccessGuard)
  → AppShell renders sidebar from session.navigation
  → menu RouterLink changes route
  → AppShell watch opens/updates a tab
  → RouterView + KeepAlive renders the route component
  → page onMounted loads its own data
```

Relevant files:

- `frontend/src/layouts/AppShell.vue`
- `frontend/src/components/PageErrorBoundary.vue`
- `frontend/src/shared/navigation/breadcrumbs.ts`
- `frontend/src/shared/ui/NavigationTabs.vue`
- `frontend/src/stores/tabs.ts` (read-only for this change)
- `frontend/src/router/index.ts` (read-only for this change)
- `frontend/src/router/registry.ts` (read-only for this change)
- `frontend/src/stores/session.ts` (read-only for this change)
- `frontend/src/styles/main.css`
- shell/navigation unit and e2e tests

### 2.6 Requirement versus Current Code

- The current `shellMenu.spec.ts` asserts that `.topbar__eyebrow` contains `菁禾包装 · 人力资源`. The new requirement says to remove that topbar text, so the assertion must be changed; the sidebar and footer brand assertions remain.
- The current breadcrumb is text-only. “Breadcrumb must be clickable” requires adding a real `to` target; it does not require making the menu-group directory clickable.
- `docs/05-ui-guidelines.md` requires `breadcrumb → page title and description`. Removing the topbar brand does not authorize removing page `h1` content. This plan keeps page `h1` titles.
- The previous unified-breadcrumb/keepalive plan claimed focused unit tests passed but did not cover the real browser combination `Transition + KeepAlive + unstable boundary root`. This plan adds that coverage instead of rewriting the historical plan.

### 2.7 Confirmed Impact Scope

Direct:

- `frontend/src/components/PageErrorBoundary.vue`
- `frontend/src/layouts/AppShell.vue`
- `frontend/src/shared/navigation/breadcrumbs.ts`
- `frontend/src/shared/ui/NavigationTabs.vue`
- `frontend/src/styles/main.css`
- focused unit tests and the real navigation-layout e2e spec

Related checks:

- `frontend/src/stores/tabs.ts`
- `frontend/src/router/index.ts`
- `frontend/src/router/registry.ts`
- `frontend/src/components/UiPermissionGate.vue`
- `frontend/tests/unit/keepAliveShell.spec.ts`
- `frontend/tests/unit/errorBoundary.spec.ts`
- `frontend/tests/unit/breadcrumbs.spec.ts`
- `frontend/tests/unit/shellMenu.spec.ts`
- `frontend/tests/unit/appTabs.spec.ts`
- `frontend/tests/e2e/real/navigation-layout.spec.ts`

Confirmed no change:

- backend, OpenAPI, database, IAM, payroll, workflow, attendance, leave, overtime, travel, performance, recruitment, training
- `WorkspaceTabs.vue` and page-internal business tabs
- `PageHeader.vue` and nested page-section labels
- the sidebar and footer brand text
- the tab store's identity and refresh-generation model

---

## 3. Implementation Steps

### Step 1: Add Failing Regression Coverage for the White Screen and Shell State

#### Target

- Modify: `frontend/tests/unit/keepAliveShell.spec.ts`
- Modify: `frontend/tests/unit/errorBoundary.spec.ts`
- Modify: `frontend/tests/e2e/real/navigation-layout.spec.ts`
- Do not modify production code in this step.

#### Current Behavior

- `keepAliveShell.spec.ts` covers A→B→A state retention, query-only no-remount and different detail ids, but not four consecutive route changes or an error state followed by a normal route.
- `errorBoundary.spec.ts` covers one page throwing while the shell remains visible, but not “throw → switch to normal page → normal page still renders”.
- `navigation-layout.spec.ts` covers one dashboard tab switch, not a sequence of at least four menu pages.

#### Change

1. In `keepAliveShell.spec.ts`, add routes and a test for four consecutive route changes. Add the child routes to the existing test router:

```ts
{ path: 'reports', name: 'reports', component: RoutePage, meta: { title: '报表目录', pageCode: 'reports' } },
{ path: 'payroll', name: 'payroll', component: RoutePage, meta: { title: '薪资概览', pageCode: 'payroll' } },
{ path: 'performance', name: 'performance', component: RoutePage, meta: { title: '绩效周期', pageCode: 'performance' } },
```

Add a `RoutePage` test double with a visible root:

```ts
const RoutePage = defineComponent({
  name: 'RoutePage',
  setup() {
    return () => h('div', { 'data-testid': 'route-page' }, '页面内容')
  },
})
```

Add:

```ts
it('keeps a visible page root after four consecutive route changes', async () => {
  const { wrapper, router } = await mountShell('/workspace')

  for (const path of ['/reports', '/payroll', '/performance', '/reports']) {
    await router.push(path)
    await flushPromises()
    await nextTick()
    expect(wrapper.find('#main-content').text(), path).not.toBe('')
    expect(wrapper.find('[data-testid="route-page"]').exists(), path).toBe(true)
  }
})
```

Import `nextTick` from `vue` in that spec.

2. In `errorBoundary.spec.ts`, add a test that navigates from a throwing page to a safe page and then back to a safe page:

```ts
it('renders a normal page after a page render error', async () => {
  const { wrapper, router } = await mountShellRoute()

  await router.push('/boom')
  await flushPromises()
  await nextTick()
  expect(wrapper.text()).toContain('页面暂时无法显示')

  await router.push('/workspace')
  await flushPromises()
  await nextTick()
  expect(wrapper.find('[data-testid="safe-page"]').exists()).toBe(true)
  expect(wrapper.find('#main-content').text()).not.toBe('')
})
```

3. In `navigation-layout.spec.ts`, add a real-browser sequence:

```ts
test('@real consecutive menu pages never leave the main outlet blank', async ({ page }) => {
  await openWorkspace(page)
  await openDashboardGroup(page)

  const sequence = [
    ['报表中心', '报表目录'],
    ['员工档案', '员工列表'],
    ['薪资管理', '薪资概览'],
  ]

  for (const [group, pageName] of sequence) {
    const groupButton = page.locator('button.nav-link--group', { hasText: group }).first()
    if (await groupButton.getAttribute('aria-expanded') !== 'true') await groupButton.click()
    await page.getByRole('link', { name: pageName }).click()
    await expect(page.locator('#main-content h1')).toBeVisible()
    const mainText = await page.locator('#main-content').innerText()
    expect(mainText.trim().length, pageName).toBeGreaterThan(0)
  }
})
```

If the real stack is not available, this test is recorded as `NOT RUN`; the unit regression remains required.

#### Reason

The previous implementation passed focused unit tests while the real browser combination still produced a blank outlet. The failure must be locked with both a fast DOM-level regression and a real-browser regression before changing the renderer.

#### Risk

- The unit test may not reproduce the exact transition timing in jsdom. The real-browser test is the authoritative regression; the unit test still guards the error-recovery path.
- The new test routes must not accidentally bypass the app's permission logic in production; they exist only in test routers.

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/keepAliveShell.spec.ts tests/unit/errorBoundary.spec.ts
```

Expected before the production fix: the new multi-route/error-recovery test fails in the way described in section 2.2, or the real-browser test fails with an empty `#main-content`. If the unit test cannot reproduce it, do not weaken it; keep the real-browser regression and add a DOM-level assertion that waits for the transition leaf nodes.

### Step 2: Make `PageErrorBoundary` Render One Stable Element Root

#### Target

- Modify: `frontend/src/components/PageErrorBoundary.vue`
- Files to leave unchanged in this step: `frontend/src/layouts/AppShell.vue` outlet structure, `frontend/src/stores/tabs.ts`, router and session stores.

#### Current Behavior

The boundary template switches its root between `section`, `ErrorState` and the default slot. The component is inside `KeepAlive` and directly below `Transition`, so Vue cannot guarantee a stable root for transition hooks and cache deactivation/reactivation.

#### Change

Wrap all boundary states in one stable `div.page-error-boundary`:

```vue
<template>
  <div class="page-error-boundary" data-testid="page-error-boundary">
    <section v-if="chunkLoadFailed" class="state-panel error-state page-boundary" role="alert">
      <div class="state-panel__mark" aria-hidden="true">!</div>
      <div class="state-panel__content">
        <h2 class="state-panel__title">页面版本已更新，请刷新</h2>
        <p class="state-panel__body">
          当前页面引用的资源版本已过期。刷新后会加载最新版本，不会影响已保存的数据。
        </p>
        <p v-if="requestId" class="state-panel__hint">
          请求编号：<span class="mono">{{ requestId }}</span>
        </p>
      </div>
      <el-button type="primary" plain @click="reload">刷新页面</el-button>
    </section>
    <ErrorState
      v-else-if="error"
      title="页面暂时无法显示"
      :description="error.message"
      :code="error.name"
      :request-id="requestId"
      action-label="重试"
      @retry="retry"
    />
    <slot v-else />
  </div>
</template>

<style scoped>
.page-error-boundary {
  min-width: 0;
}
</style>
```

Do not change:

- `onErrorCaptured`
- chunk-load detection
- `reset` / `retry` / `reload`
- `defineExpose({ reset })`
- the AppShell outlet nesting in this step

The existing outlet remains valid once the boundary has a stable root:

```vue
<Transition name="v25-rise" mode="out-in">
  <KeepAlive :max="32">
    <PageErrorBoundary :key="cacheKeyOf(currentRoute)">
      ...
    </PageErrorBoundary>
  </KeepAlive>
</Transition>
```

#### Reason

This is the minimum change that satisfies Vue's transition root contract without adding a second page wrapper, a second error boundary or a second cache layer. It preserves page-level error isolation and the existing tab cache identity.

#### Risk

- Adding a wrapper `div` changes the DOM shape directly under `#main-content`. No current selector depends on `#main-content > .page`, but all page-level regression tests must be rerun.
- The boundary is still cached per tab; when a cached tab with an error is revisited, the error state remains until retry. This is existing behavior and is not changed by this step.
- Do not use `display: contents` as a shortcut; a real element root is required for transition hooks.

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/keepAliveShell.spec.ts tests/unit/errorBoundary.spec.ts tests/unit/chunkFailure.spec.ts
```

Expected: all tests pass, the new multi-route and error-recovery tests pass, and the browser console no longer emits the `Component inside <Transition> renders non-element root node` warning during the real navigation test.

### Step 3: Remove the Topbar Brand Text

#### Target

- Modify: `frontend/src/layouts/AppShell.vue`
- Modify: `frontend/src/styles/main.css`
- Modify: `frontend/tests/unit/shellMenu.spec.ts`
- Modify: `frontend/tests/e2e/real/navigation-layout.spec.ts` (topbar assertion only; the multi-page assertion is added in Step 1)

#### Current Behavior

`AppShell.vue` renders:

```vue
<div class="topbar__context">
  <p class="topbar__eyebrow">菁禾包装 · 人力资源</p>
  <nav v-if="breadcrumbs.length > 0" class="topbar__breadcrumb" aria-label="面包屑">
    ...
  </nav>
</div>
```

`shellMenu.spec.ts` asserts:

```ts
expect(wrapper.get('.topbar__eyebrow').text()).toBe('菁禾包装 · 人力资源')
```

#### Change

1. Delete the `<p class="topbar__eyebrow">` line from `AppShell.vue`. Keep `topbar__context` and the breadcrumb nav.
2. Delete the now-unused `.topbar__eyebrow` CSS rule from `frontend/src/styles/main.css`.
3. Replace the unit assertion with:

```ts
expect(wrapper.find('.topbar__eyebrow').exists()).toBe(false)
expect(wrapper.get('.sidebar__name').text()).toBe('菁禾包装 HR')
expect(wrapper.get('footer.app-footer').text()).toContain('菁禾包装 HRMS')
```

4. Add a real-browser assertion in `navigation-layout.spec.ts`:

```ts
await expect(page.locator('.topbar__eyebrow')).toHaveCount(0)
await expect(page.locator('.topbar__breadcrumb')).toBeVisible()
```

Do not remove:

- sidebar `菁禾包装 HR`
- footer `菁禾包装 HRMS`
- login page brand
- page-level `h1` titles

#### Reason

The requirement targets only the redundant topbar context text shown above the breadcrumb. The breadcrumb remains the topbar's navigation context; sidebar and footer brand identity remain intact.

#### Risk

- Removing the text can expose a whitespace/height issue in `.topbar__context`; verify the topbar height and breadcrumb alignment at desktop and mobile widths.
- Do not hide the text with CSS only; the DOM should not contain it, and the test should assert its absence.

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/shellMenu.spec.ts
```

Expected: the topbar brand assertion is absent, breadcrumb/sidebar/footer assertions pass. In the browser, the topbar shows only the breadcrumb context and account controls.

### Step 4: Make Breadcrumb Ancestors Clickable with Real Route Targets

#### Target

- Modify: `frontend/src/shared/navigation/breadcrumbs.ts`
- Modify: `frontend/src/layouts/AppShell.vue`
- Modify: `frontend/src/styles/main.css`
- Modify: `frontend/tests/unit/breadcrumbs.spec.ts`
- Modify: `frontend/tests/unit/shellMenu.spec.ts`
- Modify: `frontend/tests/e2e/real/navigation-layout.spec.ts`

#### Current Behavior

`BreadcrumbItem` is `{ key: string; label: string }`. `deriveBreadcrumbs` emits `group`, `page` and `current` items without navigation targets. `AppShell` renders every item as a text `<span>`.

#### Change

1. Extend the type in `breadcrumbs.ts`:

```ts
import type { RouteLocationRaw, RouteLocationNormalizedLoadedGeneric, RouteLocationResolvedGeneric } from 'vue-router'

export type BreadcrumbItem = {
  key: string
  label: string
  to?: RouteLocationRaw
}
```

Keep the existing `BreadcrumbInput` and `BreadcrumbRoute` shapes.

2. Preserve `to` while compacting:

```ts
function compact(items: BreadcrumbItem[]): BreadcrumbItem[] {
  const output: BreadcrumbItem[] = []
  for (const item of items) {
    const label = item.label.trim()
    if (label === '') continue
    const previous = output.at(-1)
    if (previous?.label === label) continue
    output.push({ ...item, label })
  }
  return output
}
```

3. Add a real parent target in `deriveBreadcrumbs`:

```ts
const parentTo = parent === undefined ? undefined : { name: parent.name }

const tail: BreadcrumbItem[] = []
if (parentLabel !== '') {
  tail.push({
    key: 'page',
    label: parentLabel,
    ...(parentTo === undefined ? {} : { to: parentTo }),
  })
}
if (title !== '') tail.push({ key: 'current', label: title })
```

The group item remains text-only:

```ts
...(group === '' ? [] : [{ key: 'group', label: group } satisfies BreadcrumbItem]),
```

Do not add `to` to the current item. Do not add a false target for a menu directory.

4. Render links conditionally in `AppShell.vue`:

```vue
<nav v-if="breadcrumbs.length > 0" class="topbar__breadcrumb" aria-label="面包屑">
  <span
    v-for="(item, index) in breadcrumbs"
    :key="`${item.key}-${index}`"
    class="topbar__breadcrumb-item"
  >
    <span v-if="index > 0" class="topbar__breadcrumb-separator" aria-hidden="true">/</span>
    <RouterLink
      v-if="item.to"
      :to="item.to"
      class="topbar__breadcrumb-link"
    >
      {{ item.label }}
    </RouterLink>
    <span
      v-else
      class="topbar__breadcrumb-current"
      :aria-current="index === breadcrumbs.length - 1 ? 'page' : undefined"
    >
      {{ item.label }}
    </span>
  </span>
</nav>
```

`RouterLink` is already imported by `AppShell.vue`; do not add a new component.

5. Add styles in `frontend/src/styles/main.css`:

```css
.topbar__breadcrumb-link {
  color: var(--v25-text-muted);
  text-decoration: none;
  border-radius: var(--v25-radius-control);
  transition: color var(--v25-motion-hover) var(--v25-ease-standard),
    background-color var(--v25-motion-hover) var(--v25-ease-standard);
}

.topbar__breadcrumb-link:hover {
  color: var(--v25-text);
  background: var(--v25-layout);
}

.topbar__breadcrumb-link:focus-visible {
  outline: 2px solid var(--v25-primary);
  outline-offset: 2px;
}

.topbar__breadcrumb-current {
  color: var(--v25-text);
  font-weight: var(--v25-font-weight-heading);
}
```

Use existing tokens; do not introduce hex values or raw spacing.

6. Update `breadcrumbs.spec.ts`:

```ts
it('links a detail parent to the real parent route', () => {
  const items = deriveBreadcrumbs({
    pageCode: 'employee-detail',
    title: '员工档案详情',
    detailOf: 'hr-employees',
  })

  expect(items).toEqual([
    { key: 'group', label: '员工档案' },
    { key: 'page', label: '员工列表', to: { name: 'hr-employees' } },
    { key: 'current', label: '员工档案详情' },
  ])
  expect(items.at(-1)?.to).toBeUndefined()
})
```

7. In `shellMenu.spec.ts`, add an `hr/employees/:id` route to the test router:

```ts
{
  path: 'hr/employees/:id',
  name: 'employee-detail',
  component: RoutePage,
  props: true,
  meta: {
    title: '员工档案详情',
    navKey: 'employee-detail',
    pageCode: 'employee-detail',
    detailOf: 'hr-employees',
  },
}
```

Add a test:

```ts
it('links the detail parent breadcrumb to the list route', async () => {
  const wrapper = await mountShell({ path: '/hr/employees/1' })
  const breadcrumb = wrapper.get('nav.topbar__breadcrumb')
  const parentLink = breadcrumb.get('a.topbar__breadcrumb-link')

  expect(parentLink.text()).toBe('员工列表')
  expect(parentLink.attributes('href')).toBe('/hr/employees')
  expect(breadcrumb.get('[aria-current="page"]').text()).toBe('员工档案详情')
})
```

8. Add a real-browser assertion:

```ts
const breadcrumb = page.getByRole('navigation', { name: '面包屑' })
await expect(breadcrumb.getByRole('link', { name: '员工列表' })).toBeVisible()
await breadcrumb.getByRole('link', { name: '员工列表' }).click()
await expect(page).toHaveURL(/\/hr\/employees$/)
```

Use this in the detail-page portion of the real navigation test.

#### Reason

The current breadcrumb is visually complete but operationally inert. The parent page is the only reliable clickable hierarchy; menu groups are directories and have no route. Conditional `RouterLink` preserves the existing route guard and avoids dead links.

#### Risk

- Parent lookup uses `PAGE_REGISTRY`; if a `detailOf` is unknown, no link is emitted. That is correct, not a reason to fabricate a path.
- Clicking the parent link must go through `pageAccessGuard`; do not use `router.push` in a click handler or bypass the guard.
- A detail page's parent may be hidden from the sidebar but still be deep-linkable; the registry and guard remain authoritative.

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/breadcrumbs.spec.ts tests/unit/shellMenu.spec.ts
```

Expected: parent item has a real `to` only for detail pages; current item has no `to`; shell renders one link and one `aria-current="page"` item; clicking the link reaches the list route through the router.

### Step 5: Restyle Global Keepalive Tabs to the Soybean Card Pattern

#### Target

- Modify: `frontend/src/shared/ui/NavigationTabs.vue`
- Modify: `frontend/tests/unit/appTabs.spec.ts` only if a class/accessibility assertion is needed
- Do not modify `frontend/src/stores/tabs.ts`, `AppShell` tab handlers or business page-internal tabs.

#### Current Behavior

`NavigationTabs.vue` renders a functional tab bar with `el-button` elements, but the visual is a compact pill row. The DOM and event contract already cover activation, close, refresh and keyboard navigation.

#### Change

Keep the existing script and template contracts. Adjust only markup classes and scoped CSS to produce a card-like strip:

```vue
<template>
  <div v-if="props.tabs.length > 0" class="navigation-tabs" data-testid="navigation-tabs">
    <div class="navigation-tabs__scroller" role="tablist" aria-label="已打开页面">
      <div
        v-for="(tab, index) in props.tabs"
        :key="tab.key"
        class="navigation-tabs__item"
        :class="{ 'navigation-tabs__item--active': tab.key === props.activeKey }"
      >
        <el-button
          :id="tabId(tab.key)"
          text
          role="tab"
          class="navigation-tabs__tab"
          :aria-selected="tab.key === props.activeKey ? 'true' : 'false'"
          :data-testid="tabId(tab.key)"
          @vue:mounted="setTabRef(tab.key, $event as unknown as Element)"
          @click="emit('activate', tab.key)"
          @keydown="onKeydown($event, index)"
        >
          {{ tab.title }}
        </el-button>
        <el-button
          v-if="tab.closeable"
          text
          class="navigation-tabs__close"
          :data-testid="closeId(tab.key)"
          :aria-label="`关闭 ${tab.title}`"
          @click.stop="emit('close', tab.key)"
        >
          <el-icon aria-hidden="true"><Close /></el-icon>
        </el-button>
      </div>
    </div>
    <el-button
      text
      class="navigation-tabs__refresh"
      data-testid="navigation-tab-refresh"
      aria-label="刷新当前页签"
      @click="emit('refresh')"
    >
      <el-icon aria-hidden="true"><Refresh /></el-icon>
    </el-button>
  </div>
</template>
```

Add the card-style scoped CSS:

```css
.navigation-tabs {
  display: flex;
  align-items: center;
  gap: var(--v25-space-2);
  min-width: 0;
  min-height: var(--v25-control-height);
  padding: 0 var(--v25-content-padding);
  background: var(--v25-surface);
  border-bottom: 1px solid var(--v25-border);
}

.navigation-tabs__scroller {
  display: flex;
  flex: 1;
  align-items: stretch;
  gap: var(--v25-space-1);
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: thin;
}

.navigation-tabs__item {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  max-width: 240px;
  border: 1px solid transparent;
  border-bottom: 2px solid transparent;
  border-radius: var(--v25-radius-control) var(--v25-radius-control) 0 0;
  background: transparent;
}

.navigation-tabs__item--active {
  border-color: var(--v25-primary-soft);
  border-bottom-color: var(--v25-primary);
  background: var(--v25-primary-soft);
}

.navigation-tabs__tab {
  min-width: 0;
  height: var(--v25-control-height);
  padding: 0 var(--v25-space-3);
  overflow: hidden;
  color: var(--v25-text-secondary);
  font-size: var(--v25-font-size-base);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.navigation-tabs__item--active .navigation-tabs__tab {
  color: var(--v25-primary);
  font-weight: var(--v25-font-weight-heading);
}

.navigation-tabs__close {
  flex: 0 0 auto;
  width: var(--v25-control-height-compact);
  height: var(--v25-control-height-compact);
  padding: 0;
  margin-left: 0;
  color: var(--v25-text-muted);
  border-radius: var(--v25-radius-control);
}

.navigation-tabs__refresh {
  flex: 0 0 auto;
  width: var(--v25-control-height);
  height: var(--v25-control-height);
  padding: 0;
  color: var(--v25-text-muted);
}
```

Do not replace the existing `el-button` nodes with raw `<button>`; the shared UI audit forbids raw controls outside documented exceptions. Do not add Naive UI or a new tab component.

Add or keep this unit assertion in `appTabs.spec.ts`:

```ts
it('renders a card-style active tab state without changing tab semantics', () => {
  const wrapper = mountNavigationTabs([
    navTab({ key: 'dashboard', title: '首页看板', closeable: false }),
    navTab({ key: 'reports', title: '报表目录' }),
  ], 'reports')

  expect(wrapper.get('.navigation-tabs__item--active').text()).toContain('报表目录')
  expect(wrapper.get('[role="tablist"]').attributes('aria-label')).toBe('已打开页面')
  expect(wrapper.get('[role="tab"][aria-selected="true"]').text()).toContain('报表目录')
})
```

#### Reason

The state layer and behavior already exist; the requirement is a visual alignment with the reference. Keeping the same component and events avoids duplicate tab models and keeps accessibility semantics.

#### Risk

- Card styling can shrink or overlap on mobile. The scroller must own horizontal overflow; the page document must not gain horizontal overflow.
- The close button must stay at least 32px touch target; do not remove its accessible label.
- Active state must not be conveyed by color alone: the active underline/background plus `aria-selected` must remain.
- Do not add `transition: all`; the UI audit forbids it.

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/appTabs.spec.ts
node scripts/audit_ui_primitives.mjs
```

Expected: tab semantics and keyboard tests pass; UI primitive audit reports 0 failures; at 1440px, 960px and 390px the tab strip scrolls internally and `document.documentElement.scrollWidth <= window.innerWidth`.

### Step 6: Run Full Focused Verification and Record Evidence

#### Target

- No new production behavior unless a prior step's verification exposes a defect.
- Update `Changed Files Tracking` and `Execution Log` in this plan.
- Update no unrelated files.

#### Current Behavior

This step does not exist yet; it is the final gate after Steps 1–5.

#### Change

1. Run the focused unit suite:

```bash
pnpm --dir frontend exec vitest run \
  tests/unit/keepAliveShell.spec.ts \
  tests/unit/errorBoundary.spec.ts \
  tests/unit/chunkFailure.spec.ts \
  tests/unit/breadcrumbs.spec.ts \
  tests/unit/shellMenu.spec.ts \
  tests/unit/appTabs.spec.ts
```

2. Run typecheck, changed-file lint, build and audits:

```bash
pnpm --dir frontend run typecheck
pnpm --dir frontend exec eslint \
  src/components/PageErrorBoundary.vue \
  src/layouts/AppShell.vue \
  src/shared/navigation/breadcrumbs.ts \
  src/shared/ui/NavigationTabs.vue \
  src/styles/main.css \
  tests/unit/keepAliveShell.spec.ts \
  tests/unit/errorBoundary.spec.ts \
  tests/unit/breadcrumbs.spec.ts \
  tests/unit/shellMenu.spec.ts \
  tests/unit/appTabs.spec.ts \
  --max-warnings=0
VITE_API_MODE=http pnpm --dir frontend run build
node scripts/audit_ui_primitives.mjs
node scripts/audit_page_components.mjs
```

3. Run the real browser regression if the real backend/frontend stack is available:

```bash
HRMS_BACKEND_URL="$HRMS_BACKEND_URL" \
HRMS_FRONTEND_URL="$HRMS_FRONTEND_URL" \
HRMS_DEMO_PASSWORD="$HRMS_DEMO_PASSWORD" \
pnpm --dir frontend exec playwright test \
  tests/e2e/real/navigation-layout.spec.ts \
  --project=real-chromium
```

If the stack is unavailable, record the exact reason and mark it `NOT RUN`; do not claim it passed.

4. Run an independent mock-mode browser smoke for the four-page sequence if the mock server is available:

```bash
VITE_API_MODE=mock pnpm --dir frontend exec vite --host 127.0.0.1 --port 5189 --strictPort
# In another shell, use the Playwright smoke or the existing test runner.
```

The minimum evidence must include:

- consecutive page openings with non-empty `#main-content`;
- no browser warning `Component inside <Transition> renders non-element root node`;
- topbar brand text count 0;
- detail breadcrumb parent link resolves to the list page;
- active tab has the card-style class/underline and correct `aria-selected`.

#### Reason

The renderer bug is a real-browser failure that unit tests alone did not catch. This gate records both fast tests and browser evidence, and prevents a green test suite from being mistaken for a working shell.

#### Risk

- `VITE_API_MODE=http` build requires the HTTP adapter environment; do not run production build in mock mode.
- The real Playwright suite requires seeded demo accounts and a running backend; missing infrastructure is `NOT RUN`, not `PASS`.
- Full-repository lint may have pre-existing debt; run changed-file lint first, and record full lint separately if attempted.

#### Verification

- Focused unit tests: exit 0, 0 failed.
- Typecheck: exit 0.
- Changed-file ESLint: exit 0 with `--max-warnings=0`.
- Production build: exit 0; existing large-chunk warning is allowed but must be reported.
- UI primitive and page-component audits: exit 0.
- Real browser regression: PASS with observed evidence, or `NOT RUN` with the missing prerequisite stated.

---

## 4. Changed Files Tracking

Final tracking table based on the actual implementation. No backend, OpenAPI, generated API, router registry, tab store, session store or business module files were changed.

| File | Action | Change |
| ---- | ------ | ------ |
| `docs/superpowers/plans/2026-12-07-shell-navigation-white-screen-and-ui-remediation-implementation-plan.md` | Add | Formal implementation plan and execution record. |
| `frontend/src/components/PageErrorBoundary.vue` | Modify | Wrapped chunk-error, page-error and normal-slot branches in one stable `.page-error-boundary` element root; error capture/retry/chunk behavior unchanged. |
| `frontend/src/layouts/AppShell.vue` | Modify | Removed the topbar `菁禾包装 · 人力资源` text; breadcrumb items with a real route render `RouterLink`, text-only/current items render spans with `aria-current="page"` on the current item. |
| `frontend/src/shared/navigation/breadcrumbs.ts` | Modify | Added optional `to: RouteLocationRaw`, preserved it during compaction, and set detail-parent breadcrumbs to the registered parent route name. |
| `frontend/src/shared/ui/NavigationTabs.vue` | Modify | Applied card-style tab presentation with active fill and primary bottom border; no script or event contract changes. |
| `frontend/src/styles/main.css` | Modify | Deleted obsolete `.topbar__eyebrow`; added token-based breadcrumb link hover/focus and current-item styles. |
| `frontend/tests/unit/keepAliveShell.spec.ts` | Modify | Added visible shared route fixture and four-consecutive-route visible-root regression. |
| `frontend/tests/unit/errorBoundary.spec.ts` | Modify | Added page-error → normal-page recovery regression. |
| `frontend/tests/unit/breadcrumbs.spec.ts` | Modify | Added exact detail-parent `to` and non-clickable current-item assertions. |
| `frontend/tests/unit/shellMenu.spec.ts` | Modify | Added detail route fixture, parent-link assertion, and topbar-brand absence assertion. |
| `frontend/tests/unit/appTabs.spec.ts` | Modify | Added card-style active-tab presentation assertion without weakening tab semantics. |
| `frontend/tests/e2e/real/navigation-layout.spec.ts` | Modify | Added topbar absence, detail parent navigation, and consecutive-menu non-empty outlet assertions. |

No backend, OpenAPI, generated API, router registry, tab store, session store or business module files were changed.

---

## 5. Verification Checklist

### 5.1 Main Flow

- [x] Login and open `/dashboard` (mock browser: PASS).
- [x] Open `/reports`, `/hr/employees`, `/payroll` in sequence; shell-level assertions PASS. Two top-level `UiPermissionGate` pages render empty in mock because the mock adapter returns no `ui_business_permissions`; recorded as an environment limitation.
- [x] Real permission-backed shell probe: `/account → /system/users → /system/roles → /system/pages → /system/settings → /account` all had non-empty main outlets.
- [x] Tab count increased correctly and exactly one active/`aria-selected=true` tab remained.
- [x] The browser console had 0 `non-element root node` warnings after the fix.

### 5.2 Related Flow

- [x] Detail parent breadcrumb is a real link to the list route; unit assertions PASS. The new real-browser assertion is BLOCKED by local demo page grants.
- [x] Current breadcrumb has no `to` and is not a link.
- [x] Menu-group breadcrumb without a route is text, not a link.
- [x] Two detail ids create distinct tabs/cache instances.
- [x] Query-only change does not add a tab or remount.
- [x] Closing/reopening and refreshing tabs retain generation semantics.
- [x] Permission revocation removes the tab and redirects the active page.
- [x] Logout/session expiry clear tabs.
- [x] Page-error → normal page renders under the shell.

### 5.3 Boundary Cases

- [x] Chunk-load error panel and retry remain.
- [x] Page render error panel and retry remain.
- [x] `UiPermissionGate` allowed/fallback behavior is unchanged.
- [x] First tab is not closable; other tabs are closable.
- [x] No horizontal overflow at 1440px, 960px and 390px; the 390px tab scroller scrolls internally.
- [x] Close/refresh controls remain at least 32px with accessible names.
- [x] Topbar brand text absent; sidebar/footer brands remain.

### 5.4 Test

- [x] Focused Vitest suite: 6 files, 63/63 passed.
- [ ] Real `navigation-layout.spec.ts`: **BLOCKED**. Auth setup passed after materializing the local synthetic catalog/role bindings, but the demo tenant grants only platform/system pages; the existing geometry/breadcrumb tests require dashboard/report/people pages. The test remains in place for a properly seeded tenant.
- [x] Permission-backed real browser shell probe: six consecutive system-page switches, all main outlets non-empty, 0 transition-root warnings.

### 5.5 Build

- [x] `VITE_API_MODE=http pnpm --dir frontend run build` — exit 0.
- [x] Existing large-chunk warning for `index-Dz66mBYU.js` was reported; build succeeded.

### 5.6 Lint

- [x] Changed-file ESLint `--max-warnings=0` — exit 0 on all lintable files.
- [x] `frontend/src/styles/main.css` is intentionally ignored by ESLint; style correctness is covered by the UI primitive audit and build.
- [x] UI primitive audit — `ok: true`, 0 failures, 219 Vue files.
- [x] Page-component audit — `ok: true`, 38/38 mapped, 0 failures.

### 5.7 Typecheck

- [x] `pnpm --dir frontend run typecheck` — exit 0.
- [x] `BreadcrumbItem.to` is accepted by `RouterLink` and breadcrumb callers.
- [x] No `noUnusedLocals` / `noUnusedParameters` errors from changed files.

---

## Plan Adjustment

### Adjustment 1: Add the parent list route to `keepAliveShell.spec.ts`

- Original plan: add only `/reports`, `/payroll`, `/performance` fixtures plus the four-route regression.
- New finding: the implemented detail-parent link resolves `{ name: 'hr-employees' }`; the test router did not register that route, causing RouterLink resolution failure in the existing detail-id test.
- Why: the test fixture must represent the real router shape; the change is test-only and within the approved file.
- Added scope: one `hr/employees` route fixture; no production behavior changed.

### Adjustment 2: Real-E2E environment limitation

- Original plan: verify four consecutive real menu pages through the real Playwright suite.
- New finding: the local synthetic tenant exposes only platform/system pages; dashboard/report/people grants are absent. Local catalog/bindings were materialized and auth setup passed, but the page grants required by the existing test remain unavailable.
- Why: the real E2E cannot be truthfully reported as PASS on this tenant. The test remains for a properly seeded tenant, and a separate permission-backed real shell probe verified the actual fix.
- Added scope: none in production.

---

## Execution Log

### Step 1 Completed

Modified:
- `frontend/tests/unit/keepAliveShell.spec.ts`
- `frontend/tests/unit/errorBoundary.spec.ts`
- `frontend/tests/e2e/real/navigation-layout.spec.ts`

Changes: Added four-route visible-root, error→normal-page recovery, and real consecutive-menu regressions.

Reason: Lock the renderer failure and recovery path before changing production code.

Verification: Browser RED probe reproduced blank outlets and 3 transition-root warnings. jsdom tests passed initially, so the browser probe was the authoritative RED evidence; no test was weakened.

### Step 2 Completed

Modified:
- `frontend/src/components/PageErrorBoundary.vue`

Changes: Added a stable `.page-error-boundary` element root; error detection/retry/chunk behavior unchanged.

Reason: `Transition(out-in) → KeepAlive → PageErrorBoundary` needs a stable element root.

Verification: Keepalive/error-boundary/chunk-failure suites passed; browser transition-root warnings dropped from 3 to 0. The permission-backed real shell probe rendered six consecutive pages without blank outlets.

### Step 3 Completed

Modified:
- `frontend/src/layouts/AppShell.vue`
- `frontend/src/styles/main.css`
- `frontend/tests/unit/shellMenu.spec.ts`
- `frontend/tests/e2e/real/navigation-layout.spec.ts`

Changes: Removed topbar `菁禾包装 · 人力资源` text/style and updated assertions; sidebar/footer brands remain.

Verification: `shellMenu.spec.ts` 14/14 passed; browser `.topbar__eyebrow` count 0.

### Step 4 Completed

Modified:
- `frontend/src/shared/navigation/breadcrumbs.ts`
- `frontend/src/layouts/AppShell.vue`
- `frontend/src/styles/main.css`
- `frontend/tests/unit/breadcrumbs.spec.ts`
- `frontend/tests/unit/shellMenu.spec.ts`
- `frontend/tests/e2e/real/navigation-layout.spec.ts`

Changes: Added real parent `to` targets and conditional `RouterLink` rendering; current item remains a non-link with `aria-current="page"`.

Verification: RED confirmed on the two new assertions, then 23/23 breadcrumb+shell tests passed; browser probe confirmed parent link text/href and current item semantics.

### Step 5 Completed

Modified:
- `frontend/src/shared/ui/NavigationTabs.vue`
- `frontend/tests/unit/appTabs.spec.ts`

Changes: Applied card-style tab presentation without changing script/emits/store semantics.

Verification: `appTabs.spec.ts` 21/21 passed; UI primitive audit 0 failures; browser active tab border `rgb(100,108,255)` and background `rgb(238,240,255)`; no horizontal overflow at 1440/960/390.

### Step 6 Completed

Modified:
- `docs/superpowers/plans/2026-12-07-shell-navigation-white-screen-and-ui-remediation-implementation-plan.md`

Changes: Recorded actual files, verification evidence, test-fixture adjustment, and the real-E2E environment blocker.

Verification: Focused Vitest 63/63; typecheck exit 0; changed-file ESLint exit 0; HTTP build exit 0 with existing large-chunk warning; UI/page audits 0 failures; real permission-backed shell probe passed six consecutive pages with 0 transition-root warnings; real Playwright navigation suite BLOCKED by local tenant page grants; mock UI-permission gap recorded as environment limitation, not code regression.


---
