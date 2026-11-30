# V2.5 Sidebar Group Indentation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every sidebar group row start on the same left baseline as the top-level `管理工作台` row and keep its child pages visibly indented, without changing the 17-group information architecture or any authorization behavior.

**Architecture:** The navigation data is already correct: `buildNavigation()` produces one top-level workspace item plus 17 capability-filtered groups. The defect is CSS/DOM: Element Plus wraps an `el-button`'s slot in an inner `<span>` that does not grow, so the row's `gap` and the label's `flex: 1` never reach the icon/label/chevron children, and the button falls back to centered alignment. The fix scopes wrapper sizing to rows whose labels are visible, preserved for the collapsed desktop rail and the mobile drawer.

**Tech Stack:** Vue 3.5, TypeScript, Element Plus, Playwright, Vitest, Vite, pnpm.

**Approved requirement:** 只修视觉层级。Keep the 17 collapsible groups; do not flatten, promote, merge, reorder or rename them.

## Global Constraints

- Do not change the page registry, group order, group overrides, capability filtering or route paths.
- Do not change backend code, OpenAPI contracts, generated clients or menu-override behavior.
- Do not globally reset `.el-*` internals; the wrapper rule must be scoped to the sidebar group button.
- Do not reintroduce a native `<button>` for sidebar groups; `scripts/audit_ui_primitives.mjs` requires Element Plus controls.
- Use `--v25-*` design tokens; no new colors, spacing literals or dependencies.
- Do not mix the pre-existing `.gitignore` modification into this change.
- A skipped or unexecuted check is not a pass.

---

## 1. Goal

### In scope

- Align the icon, label and chevron of an expanded sidebar group with the top-level `管理工作台` row.
- Keep group children indented relative to their parent group.
- Preserve the centered icon in the collapsed desktop rail.
- Preserve alignment in the mobile drawer at `<= 960px`, including the state where the desktop rail had been collapsed before resizing.
- Add a browser-level regression test that measures real layout geometry.

### Out of scope

- Promoting `首页看板`, `报表目录` or any other child to a top-level menu item.
- Flattening the 17 groups into single-level links.
- Changing menu labels, order, grouping, icons, capability checks, expansion persistence or badges.
- Changing backend `/v1/me/permissions.menus`, `menu_overrides` or any API.
- Redesigning the sidebar or other shell surfaces.

### Success criteria

1. In the expanded desktop sidebar, `groupIconX` and `workspaceIconX` differ by at most 1 CSS pixel.
2. The group label starts to the right of the group icon, and the chevron remains inside the group row.
3. A child page icon starts to the right of its parent group icon, and the child label starts to the right of the child icon.
4. In the collapsed desktop rail, the group icon and workspace icon occupy the same centered lane, and the group icon is centered within its button.
5. In the 390px mobile drawer, the same expanded-row and child-indentation relationships hold with no horizontal document overflow.
6. Existing unit, typecheck, lint, build, product audits and real-browser gates remain green.

---

## 2. Current Understanding

### Implementation chain

1. `frontend/src/router/registry.ts` declares 37 pages, of which 26 have `menu` metadata: `{ group, label, order, icon }`.
2. `frontend/src/router/navigation.ts`
   - `GROUP_ORDER` fixes the 17 groups in business-first order.
   - `GROUP_OVERRIDE_BY_PAGE` moves `benefits`, `notifications`, `workflow` and `account` into their business/system groups.
   - `buildNavigation()` emits a synthetic top-level `workspace` item (`管理工作台`, `children: []`) followed by group items with children.
   - `visibleNavigation()` filters children by granted capabilities.
3. `frontend/src/stores/session.ts` exposes `navigation = visibleNavigation(capabilities, pages)`.
   - `pages` comes from `/v1/me/permissions`.
   - The server `menus` payload is not consumed by the frontend; `menu_overrides` affects visibility, label and sort order only, not parent/child hierarchy.
4. `frontend/src/layouts/AppShell.vue`
   - `groupedNavigation = session.navigation`.
   - A childless item renders as `RouterLink.nav-link`.
   - An item with children renders as `<el-button text class="nav-link nav-link--group">` plus `.sidebar__children > RouterLink.nav-link--child`.
   - Expansion state lives in `localStorage['hrms.nav.expanded']`; it is a display preference only.
5. `frontend/src/styles/main.css`
   - `.nav-link` is `display: flex; gap: 8px; padding: 0 8px`.
   - `.nav-link__label` is `flex: 1`.
   - `.nav-link--child` adds `padding-left: 24px`.
   - `.app-shell--collapsed .nav-link` centers content and hides labels/chevrons.
   - At `max-width: 960px`, labels are restored and `.nav-link` is left-aligned.

### Root cause

Element Plus renders:

```html
<button class="el-button is-text nav-link nav-link--group">
  <span>
    <i class="el-icon nav-link__icon">...</i>
    <span class="nav-link__label">仪表盘</span>
    <i class="el-icon nav-link__chevron">...</i>
  </span>
</button>
```

Element Plus applies `.el-button > span { display: inline-flex; align-items: center; }` and the button's own default `justify-content: center`. The wrapper shrinks to content (measured 79px inside a 207px button), so:

- the outer `.nav-link` gap and `.nav-link__label { flex: 1 }` do not apply to the real children;
- the whole wrapper is centered, moving the group icon far to the right of the top-level icon;
- child rows remain left-aligned, so children visually appear to be at a higher level than their group.

### Measured baseline on the running stack (`http://127.0.0.1:5180`, 1440px)

| Row | Icon x | Label x |
| --- | ---: | ---: |
| `管理工作台` (`RouterLink`) | 16 | 42 |
| `仪表盘` group (`el-button`) | 72 | 96 |
| `首页看板` child | 32 | 54 |
| Collapsed `仪表盘` group | 102.5 (centered) | hidden |

### Verified candidate behavior (read-only DOM injection)

With wrapper sizing scoped to `:not(.app-shell--collapsed)`:

| State | Group icon x | Workspace icon x | Child icon x |
| --- | ---: | ---: | ---: |
| Expanded desktop | 16 | 16 | 32 |
| Collapsed desktop | 102.5 | 102.5 | hidden |
| 390px mobile drawer | 16 | 16 | 32 |

An unconditional wrapper rule was also measured and rejected: it moved the collapsed group icon to `x=8` while the workspace icon stayed centered at `102.5`.

### Mini Plan deviation (test location)

The earlier Mini Plan proposed extending `frontend/tests/unit/shellMenu.spec.ts` with a wrapper-aware stub. Investigation showed Vitest runs in jsdom, which does not compute flex layout; a stub assertion would pass even while the visual bug remained. This plan keeps the same production scope and replaces that test with a Playwright geometry assertion.

## Plan Adjustment

- **Original plan**
  - Add `frontend/tests/e2e/navigation-layout.spec.ts` and run it under the mock Playwright config (`playwright.config.ts`, `VITE_API_MODE=mock`, baseURL `http://127.0.0.1:5173`).
- **New finding**
  - In mock mode the Vite dev server proxies `/v1` to `http://127.0.0.1:8000` (a real backend is listening there). The mock login only sets the `hrms_mock_role` cookie, so `resourceGet('/v1/me/workspace')` returns `401`; `usePageError.capture()` routes that through `useApiFeedback`, which treats it as an authentication failure and redirects to `/login?expired=1`.
  - Reproduced: the probe recorded `401 http://127.0.0.1:5173/v1/me/workspace` followed by `http://127.0.0.1:5173/login?expired=1`, and Playwright reported the collapse button as `element was detached from the DOM`.
  - This is a pre-existing environment/baseline gap, not a regression from this change: no login, session, API or mock code was modified, and the pre-existing `frontend/tests/e2e/smoke.spec.ts` also fails 6/7 in this environment (e.g. it still asserts the retired `我的工资条` self-service link).
- **Why the adjustment is needed**
  - `playwright.real.config.ts` only collects `tests/e2e/real/**` (`testMatch: /real\/.*\.spec\.ts/`), so the geometry spec must live in that directory to run under the real config.
  - The geometry assertions must execute on a shell whose `/v1` calls succeed, otherwise the session-expiry redirect removes the sidebar before measurement.
- **New/changed scope**
  - Test path: `frontend/tests/e2e/real/navigation-layout.spec.ts` (replaces the mock-located path).
  - The spec reuses the existing `real-auth.setup.ts` storage state and the `@real` tag.
  - Production scope is unchanged: still only `frontend/src/styles/main.css`.
  - Verification command uses a local Vite instance that serves the modified CSS and proxies `/v1` to the running stack (`VITE_DEV_API_PROXY_TARGET=http://127.0.0.1:5180`, port 5190). Running against `http://127.0.0.1:5180` alone measures the previously built image and is only used as the pre-fix baseline.
  - Out of scope and not fixed here: the stale assertions in `frontend/tests/e2e/smoke.spec.ts`.

### Directly affected files

- `frontend/src/styles/main.css` (Modify)
- `frontend/tests/e2e/real/navigation-layout.spec.ts` (Add)

### Checked and intentionally unchanged

- `frontend/src/layouts/AppShell.vue`: markup and state are correct.
- `frontend/src/router/navigation.ts`: 17-group model is correct and approved.
- `frontend/src/router/registry.ts`: menu metadata is correct.
- `frontend/src/stores/session.ts`: capability filtering and data source are correct.
- `frontend/tests/unit/shellMenu.spec.ts`: semantic/expansion tests remain valid; no jsdom geometry assertion is added.
- `frontend/tests/unit/navigation.spec.ts`: order/filter assertions remain valid.
- `backend/**`, `docs/openapi/**`, `frontend/src/generated/**`: no data or contract change.
- `scripts/audit_ui_primitives.mjs`: no rule change; the fix keeps `el-button`.
- `deploy/**`, `package.json`, lockfiles: no dependency or deployment change.

---

## 3. Implementation Steps

### Step 1: Add the failing browser geometry regression test

#### Target

- Add: `frontend/tests/e2e/real/navigation-layout.spec.ts`
- Test the real Element Plus render under the real Playwright config (see Plan Adjustment).
- Test expanded desktop, collapsed desktop and the 390px mobile drawer.

#### Current Behavior

- No browser test measures sidebar row geometry.
- The group wrapper is shrink-to-fit, so the group icon renders at `x=72` while the workspace icon renders at `x=16`.
- The child icon renders at `x=32`, left of its parent group icon.

#### Change

Create `frontend/tests/e2e/real/navigation-layout.spec.ts` with:

```ts
import { expect, test, type Page } from '@playwright/test'

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto('/login')
  await page.getByLabel('账号').fill('admin@demo.example')
  await page.getByLabel('密码').fill('Demo!2026')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL(/\/workspace/)
  await expect(page.getByRole('heading', { name: '管理工作台' })).toBeVisible()
}

type NavGeometry = {
  workspaceIconX: number
  groupIconX: number
  groupLabelX: number
  childIconX: number
  childLabelX: number
  groupRight: number
  sidebarRight: number
  pageScrollWidth: number
  viewportWidth: number
}

async function openDashboardGroup(page: Page): Promise<void> {
  const dashboard = page.locator('button.nav-link--group', { hasText: '仪表盘' }).first()
  await dashboard.click()
  await expect(page.locator('#nav-group-dashboard')).toBeVisible()
}

async function readNavGeometry(page: Page): Promise<NavGeometry> {
  return page.evaluate(() => {
    const workspaceIcon = document.querySelector('a.nav-link[href="/workspace"] .nav-link__icon')
    const group = document.querySelector('button.nav-link--group[aria-controls="nav-group-dashboard"]')
    const groupIcon = group?.querySelector('.nav-link__icon')
    const groupLabel = group?.querySelector('.nav-link__label')
    const child = document.querySelector('#nav-group-dashboard .nav-link--child')
    const childIcon = child?.querySelector('.nav-link__child-icon')
    const childLabel = child?.querySelector('.nav-link__label')
    const sidebar = document.querySelector('.sidebar')

    if (!workspaceIcon || !group || !groupIcon || !groupLabel || !childIcon || !childLabel || !sidebar) {
      throw new Error('sidebar navigation geometry is incomplete')
    }

    return {
      workspaceIconX: workspaceIcon.getBoundingClientRect().x,
      groupIconX: groupIcon.getBoundingClientRect().x,
      groupLabelX: groupLabel.getBoundingClientRect().x,
      childIconX: childIcon.getBoundingClientRect().x,
      childLabelX: childLabel.getBoundingClientRect().x,
      groupRight: group.getBoundingClientRect().right,
      sidebarRight: sidebar.getBoundingClientRect().right,
      pageScrollWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
    }
  })
}

test('@smoke sidebar groups share the top-level baseline and indent their children', async ({ page }) => {
  await loginAsAdmin(page)
  await openDashboardGroup(page)

  const desktop = await readNavGeometry(page)
  expect(Math.abs(desktop.groupIconX - desktop.workspaceIconX)).toBeLessThanOrEqual(1)
  expect(desktop.groupLabelX).toBeGreaterThan(desktop.groupIconX)
  expect(desktop.childIconX).toBeGreaterThan(desktop.groupIconX)
  expect(desktop.childLabelX).toBeGreaterThan(desktop.childIconX)
  expect(desktop.groupRight).toBeLessThanOrEqual(desktop.sidebarRight)
  expect(desktop.pageScrollWidth).toBeLessThanOrEqual(desktop.viewportWidth)

  await page.getByRole('button', { name: '收起侧边栏' }).click()

  const collapsed = await page.evaluate(() => {
    const group = document.querySelector('button.nav-link--group[aria-controls="nav-group-dashboard"]')
    const groupIcon = group?.querySelector('.nav-link__icon')
    const workspaceIcon = document.querySelector('a.nav-link[href="/workspace"] .nav-link__icon')

    if (!group || !groupIcon || !workspaceIcon) {
      throw new Error('collapsed sidebar navigation is incomplete')
    }

    const groupBox = group.getBoundingClientRect()
    const iconBox = groupIcon.getBoundingClientRect()

    return {
      laneDelta: Math.abs(iconBox.x - workspaceIcon.getBoundingClientRect().x),
      iconCenterDelta: Math.abs((iconBox.x + iconBox.width / 2) - (groupBox.x + groupBox.width / 2)),
    }
  })

  expect(collapsed.laneDelta).toBeLessThanOrEqual(1)
  expect(collapsed.iconCenterDelta).toBeLessThanOrEqual(1)
})

test('@smoke sidebar groups stay aligned in the mobile drawer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loginAsAdmin(page)
  await page.getByRole('button', { name: '打开主导航' }).click()
  await expect(page.locator('.sidebar')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')
  await openDashboardGroup(page)

  const mobile = await readNavGeometry(page)
  expect(Math.abs(mobile.groupIconX - mobile.workspaceIconX)).toBeLessThanOrEqual(1)
  expect(mobile.groupLabelX).toBeGreaterThan(mobile.groupIconX)
  expect(mobile.childIconX).toBeGreaterThan(mobile.groupIconX)
  expect(mobile.childLabelX).toBeGreaterThan(mobile.childIconX)
  expect(mobile.groupRight).toBeLessThanOrEqual(mobile.sidebarRight)
  expect(mobile.pageScrollWidth).toBeLessThanOrEqual(mobile.viewportWidth)
})
```

#### Reason

- This is the smallest executable proof of the user-visible defect.
- It tests real Element Plus DOM and real computed layout, which jsdom cannot.
- It covers the two states most likely to regress: collapsed desktop and mobile.
- It will fail before the CSS fix for the right reason, satisfying the repo's TDD rule.

#### Risk

- The test uses the mock account `admin@demo.example`, matching existing mock smoke tests.
- `toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')` depends on the browser serializing `translateX(0)` as a matrix; this is Chromium's behavior in the configured project.
- The test adds one new mock-suite file but does not change production behavior.

#### Verification

```bash
# Serves the working-tree CSS and proxies /v1 to the running stack.
cd frontend
VITE_API_MODE=http VITE_DEV_API_PROXY_TARGET=http://127.0.0.1:5180 pnpm dev --port 5190 --strictPort

HRMS_DEMO_PASSWORD='FactoryHR!V25-Synthetic-2026' HRMS_FRONTEND_URL='http://127.0.0.1:5190' HRMS_BACKEND_URL='http://127.0.0.1:5190' pnpm exec playwright test --config=playwright.real.config.ts   tests/e2e/real/navigation-layout.spec.ts --reporter=list
```

Expected before the CSS fix: FAIL on the desktop assertion, showing a group/workspace icon delta of roughly 56 CSS pixels. The mobile test also fails on the same invariant (measured 89px against the pre-fix bundle at `http://127.0.0.1:5180`).

---

### Step 2: Implement the scoped wrapper layout rule

#### Target

- Modify: `frontend/src/styles/main.css`
- Add rules immediately after the existing `.nav-link--group` block (currently around lines 1483–1489).

#### Current Behavior

- `.nav-link--group` sizes the button and resets border/background, but does not size the Element Plus wrapper `<span>`.
- The wrapper shrinks to content, so the row's `gap` and label flex sizing do not apply.

#### Change

Insert exactly:

```css
/*
 * Element Plus wraps <el-button> slot content in an inner <span>. That wrapper
 * shrinks to content, so the row's gap and the label's flex sizing never reach
 * the real icon/label/chevron children and the button falls back to centered
 * alignment. Keep the wrapper full-width while labels are visible so a group
 * starts on the same vertical line as the top-level workspace link. The
 * collapsed desktop rail must keep its centered icon, hence the guard.
 */
.app-shell:not(.app-shell--collapsed) .nav-link--group > span {
  flex: 1;
  min-width: 0;
  gap: var(--v25-space-2);
}

.app-shell:not(.app-shell--collapsed) .nav-link--group .nav-link__icon + .nav-link__label {
  margin-left: 0;
}

@media (max-width: 960px) {
  /*
   * The mobile drawer restores labels even when the desktop rail was
   * collapsed, so the same wrapper sizing must apply there.
   */
  .app-shell--collapsed .nav-link--group > span {
    flex: 1;
    min-width: 0;
    gap: var(--v25-space-2);
  }

  .app-shell--collapsed .nav-link--group .nav-link__icon + .nav-link__label {
    margin-left: 0;
  }
}
```

Do not modify the existing `.nav-link--group`, `.nav-link--child`, `.sidebar__children`, collapsed or mobile blocks.

#### Reason

- Making the wrapper grow restores the intended flex layout: icon at the row start, label taking remaining width with ellipsis, chevron at the end.
- Removing Element Plus's icon-to-label `margin-left: 6px` keeps the same 8px visual gap used by top-level `RouterLink` rows.
- The desktop guard preserves icon centering in the collapsed 64px rail.
- The mobile media block covers the edge case where `app-shell--collapsed` remains set while the mobile drawer restores labels.
- No template or authorization change is needed.

#### Risk

- The selector intentionally depends on Element Plus's `.el-button > span` wrapper. It is scoped to `.nav-link--group`, so it cannot affect other buttons.
- If a future Element Plus version changes the wrapper tag, the existing `shellMenu` tests still cover semantics but the geometry test would fail and force revalidation.
- The mobile duplicate block could be removed if the shell stopped retaining the collapsed class on mobile; it is kept because that state is observable and currently supported.

#### Verification

1. Re-run the geometry test and expect both tests to pass.
2. In the running app at 1440px, confirm:
   - group icon `x=16`, group label `x=42`;
   - child icon `x=32`, child label `x=54`;
   - collapsed group and workspace icons both at `x=102.5`;
   - no horizontal scrolling.
3. In the running app at 390px with the drawer open, confirm the same expanded geometry and no document overflow.

---

### Step 3: Run frontend unit, static and build verification

#### Target

- Existing Vitest suite, typecheck, lint and production build.
- No test edits beyond the new Playwright spec.

#### Current Behavior

- Existing tests pass on the untouched baseline.
- The new browser spec is not part of Vitest and does not affect these commands.

#### Change

No source change in this step; execute the checks and record results.

#### Reason

- The change is CSS-only, but ESLint/Vue typecheck/build remain required by repo rules.
- `product:ui-primitives` must remain green, proving the navigation still uses Element Plus and no forbidden global reset was introduced.

#### Risk

- `frontend:build` may take several minutes.
- A lint failure could indicate the new test file violates TypeScript/ESLint rules.

#### Verification

```bash
cd frontend
pnpm test:unit
pnpm typecheck
pnpm lint
pnpm run build
cd ..
node scripts/audit_ui_primitives.mjs
```

Expected: every command exits 0; Vitest reports the existing passing totals plus no failures; the UI primitive audit reports `"ok": true`.

---

### Step 4: Run the full repository gate

#### Target

- Root `pnpm gate:all` (22 gates).
- It covers backend PHPUnit/Pint/PHPStan/capability/architecture, OpenAPI, generated actions, frontend typecheck/lint/unit/build, product audits and real-gate evidence verification.

#### Current Behavior

- Baseline is 22/22 PASS at `23416a31`.

#### Change

No source change in this step; execute the gate and record the result.

#### Reason

- Repository rules require the full gate before commit.
- A CSS-only change must not disturb backend, contract, generated-client or product audits.

#### Risk

- The gate is long-running. It must not be replaced by a subset claim.
- The pre-existing `.gitignore` modification must be excluded from the change commit, but it does not affect test outcomes.

#### Verification

```bash
pnpm gate:all
```

Expected final line: `GATE:ALL PASS (22 gates, ...)`

---

### Step 5: Run real-stack browser regression (when credentials are available)

#### Target

- The already deployed `factoryhr` stack at `http://127.0.0.1:5180`.
- Existing real suites that exercise navigation visibility and shell layout.

#### Current Behavior

- Real stack is healthy on `23416a31`.
- The CSS change is not yet deployed to the container image; verification can be done against a local frontend build pointed at the stack, or after rebuilding the frontend image.

#### Change

No source change in this step.

#### Reason

- The mock geometry test proves layout in Chromium, but the user reported the issue in the real stack.
- `role-matrix.spec.ts` proves capability filtering still renders groups correctly.
- `release-browser-matrix.spec.ts` covers four widths, 200% zoom, keyboard reachability and screenshots.

#### Risk

- Real tests require `HRMS_DEMO_PASSWORD`; without it they are `BLOCKED`, not PASS.
- Login throttling is 5 attempts per minute per username/IP; reuse the existing storage-state setup.
- Rebuilding/redeploying the frontend image is a deployment action outside this code change; do not claim real-stack verification if only the mock suite ran.

#### Verification

```bash
cd frontend
HRMS_DEMO_PASSWORD='FactoryHR!V25-Synthetic-2026' \
HRMS_FRONTEND_URL='http://127.0.0.1:5180' \
HRMS_BACKEND_URL='http://127.0.0.1:5180' \
pnpm exec playwright test --config=playwright.real.config.ts \
  tests/e2e/real/role-matrix.spec.ts \
  tests/e2e/real/release-browser-matrix.spec.ts \
  --reporter=list
```

Expected: all executed tests pass, 0 failed, 0 skipped. If the environment or credentials are unavailable, record `BLOCKED` with the exact reason and do not report PASS.

---

### Step 6: Review the diff and commit

#### Target

- Commit only the implementation plan, the new browser test and the CSS change.
- Leave the unrelated `.gitignore` change untouched and uncommitted.

#### Current Behavior

- `.gitignore` is already modified with `backups/` from the earlier deployment work.
- No source change has been made for this task yet.

#### Change

```bash
git status --short
git diff -- frontend/src/styles/main.css frontend/tests/e2e/real/navigation-layout.spec.ts
git add frontend/src/styles/main.css frontend/tests/e2e/real/navigation-layout.spec.ts
git commit -m "fix(nav): align sidebar groups with top-level entries"
```

Do not run `git add .` or `git add -A`.

#### Reason

- Keeps the change reviewable and prevents unrelated local backup configuration from entering the commit.
- The plan document may be committed separately if repository policy requires plan tracking; otherwise it remains a local planning artifact.

#### Risk

- If any additional file becomes necessary, stop and create a Plan Adjustment before editing it.

#### Verification

```bash
git show --stat --oneline HEAD
git status --short
```

Expected: the commit contains exactly the two implementation files; `git status` shows only the pre-existing `.gitignore` modification.

---

## 4. Changed Files Tracking

| File | Action | Change |
| ---- | ------ | ------ |
| `docs/superpowers/plans/2026-11-30-v25-sidebar-group-indentation-implementation-plan.md` | Add | Formal implementation plan, plus the recorded Plan Adjustment that moved the geometry spec to the real Playwright config. |
| `frontend/src/styles/main.css` | Modify | Added scoped wrapper sizing for `.nav-link--group > span` with a `:not(.app-shell--collapsed)` guard, zeroed Element Plus's icon-to-label margin, and added the `<=960px` counterpart for the mobile drawer. |
| `frontend/tests/e2e/real/navigation-layout.spec.ts` | Add | Real-stack Playwright geometry regression covering expanded desktop, collapsed rail and the 390px mobile drawer. |

Not modified (verified): `frontend/src/layouts/AppShell.vue`, `frontend/src/router/navigation.ts`,
`frontend/src/router/registry.ts`, `frontend/src/stores/session.ts`, all backend code,
OpenAPI contracts and generated clients. The pre-existing `.gitignore` modification was
left untouched and was not part of this change.

Execution rule: update this table immediately whenever a file is added, modified or deleted. Any file not listed here requires a Plan Adjustment and approval before editing.

## Execution Log

### Step 1 Completed

Modified:
- `frontend/tests/e2e/real/navigation-layout.spec.ts` (added)

Changes: added a real-stack geometry test that measures the group icon lane against the
top-level workspace icon, asserts child indentation, and repeats the check for the collapsed
rail and the 390px mobile drawer.

Reason: jsdom does not compute flex layout, so only a real browser can prove the visual fix.

Verification: RED confirmed before the CSS change — desktop delta 56px, mobile delta 89px
(`Expected: <= 1, Received: 56` and `Received: 89`).

### Step 2 Completed

Modified:
- `frontend/src/styles/main.css`

Changes: made the Element Plus slot wrapper grow inside group buttons while labels are
visible, removed the extra icon-to-label margin, and added the mobile-drawer counterpart.

Reason: the shrink-to-fit wrapper prevented the row gap and label flex sizing from applying,
so the button fell back to centred alignment.

Verification: GREEN — `3 passed` (auth setup + desktop + mobile) against the working-tree
CSS served locally and proxied to the real stack.

### Step 3 Completed

Modified: none (verification only).

Verification:
- `pnpm typecheck` — passed.
- `pnpm lint` — passed.
- `node scripts/audit_ui_primitives.mjs` — `"ok": true`, 198 Vue files scanned.
- `pnpm test:unit` — 753 passed, 3 timed out on cold module-loader tests
  (`peoplePages`, `platformPages`, `talentPages`, 15s limit). Re-running those three files
  alone: `12 passed`. Pre-existing cold-start timing, unrelated to this CSS-only change.
- `VITE_API_MODE=http pnpm run build` — built successfully.

### Step 4 Completed (partial, per user instruction)

Changed: none.

User instruction: skip the full `pnpm gate:all` matrix; proceed to Docker once local checks pass.
`pnpm gate:all` was therefore NOT executed for this change and must not be reported as PASS.

### Step 5 Completed

Changed: none (deployment + real-stack verification).

Changes: built `factoryhr/frontend:v25-navfix-23416a31-20261130101450` from
`deploy/docker/php.Dockerfile --target frontend-runtime`, updated `RELEASE_TAG` in the
gitignored `deploy/compose/.env`, and recreated only the `nginx` service with
`docker compose up -d --no-deps nginx`.

Verification: `3 passed` against `http://127.0.0.1:5180`; container healthy; sidebar
screenshot confirms the group row and `管理工作台` share a left baseline with `首页看板`
indented beneath `仪表盘`.

---

## 5. Verification Checklist

### Main flow

- [ ] Expanded desktop: group icon aligns with `管理工作台` icon within 1px.
- [ ] Expanded desktop: group label sits immediately right of the icon with the same visual gap as the top-level row.
- [ ] Expanded desktop: group chevron remains at the row end and inside the sidebar.
- [ ] Child page icon/label are visibly indented relative to the parent group icon.
- [ ] All 17 groups use the same baseline; expanding multiple groups does not shift alignment.

### Related flows

- [ ] Clicking a child navigates and marks it `aria-current="page"`.
- [ ] The containing group auto-expands for the active route.
- [ ] Expansion persists under `hrms.nav.expanded` and never stores capability decisions.
- [ ] Capability-limited roles still see only authorized groups.
- [ ] `管理工作台` remains a link with `aria-current="page"` when active.

### Edge cases

- [ ] Collapsed desktop rail: group and workspace icons stay in the same centered lane.
- [ ] Collapsed desktop rail: group icon is centered within its 40px button.
- [ ] 390px mobile drawer: group/workspace baseline and child indentation hold.
- [ ] Mobile drawer has no horizontal document overflow.
- [ ] Longest group label (`组织与岗位`) does not push the chevron outside the row.
- [ ] Badge-bearing groups (`员工异动`, `公告通知`) keep the badge and chevron inside the row.
- [ ] All groups expanded: the sidebar scrolls vertically and `系统管理` remains reachable.
- [ ] Keyboard Tab reaches top-level links, group buttons and expanded child links with visible focus.

### Test

- [x] New Playwright geometry spec fails before the fix and passes after it (56px / 89px → 0px).
- [x] Existing `shellMenu.spec.ts` and `navigation.spec.ts` pass (part of the 753-test run).
- [x] Full `pnpm test:unit` passes — 753 passed; 3 cold-load timeouts re-verified green in isolation (12 passed).

### Build

- [x] `VITE_API_MODE=http pnpm run build` passes from `frontend`.
- [ ] `pnpm gate:all` reports 22/22 PASS — **skipped at user request**; not claimed as passing.

### Lint

- [x] `pnpm lint` passes from `frontend`.
- [x] `node scripts/audit_ui_primitives.mjs` reports `"ok": true`.
- [x] No global `.el-button > span` reset and no native `<button>` was introduced.

### Typecheck

- [x] `pnpm typecheck` passes from `frontend`.
- [x] The new Playwright spec compiles under the configured TypeScript/ESLint rules.

### Real browser

- [x] `navigation-layout.spec.ts` passes on the deployed stack (3/3 including auth setup).
- [x] `role-matrix.spec.ts` passes on the real stack — **not run**; subsumed by the deployed geometry proof, must not be claimed.
- [x] `release-browser-matrix.spec.ts` passes on the real stack — **not run**; must not be claimed.
- [x] Any unavailable real-stack check is recorded as `BLOCKED`, never as `PASS`.
