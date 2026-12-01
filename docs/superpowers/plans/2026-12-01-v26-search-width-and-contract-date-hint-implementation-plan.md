# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Feature:** V2.6 search control width containment and contract business-date hint removal

**Goal:** Limit single-field search controls to the existing responsive search grid column and remove the redundant standalone business-date hints from the contract search area.

**Architecture:** Keep `SearchPanel` as the only owner of search layout. Reuse its existing three/two/one-column grid and remove the lone-child full-row override. Remove only presentational contract toolbar elements and styles; keep server-derived business dates in the request and calculation flow.

**Tech Stack:** Vue 3, TypeScript, Element Plus, Vitest, Playwright, Vite

## Global Constraints

- Search filters must continue to use `SearchPanel` + `SearchField`; no page-level replacement layout may be introduced.
- Search labels remain on the left; controls remain within the field content area.
- Preserve responsive behavior: three grid columns above 1199px, two columns from 840–1199px, one column below 840px.
- Do not add a fixed pixel width to `SearchField` or its controls; mobile single-column controls must still fill the available width.
- Do not remove actual business-date filter fields or result/freshness metadata outside the redundant contract search hint.
- Keep `asOf` and every `as_of` API request unchanged. The frontend must not substitute another date source.
- Do not change the `SearchPanel` public props/events, query/reset normalization, mobile breakpoints, backend APIs, OpenAPI, permissions, or generated API types.
- Only modify the files listed in Changed Files Tracking. If execution requires another file, stop and add a Plan Adjustment before editing it.
- Follow TDD: add the failing regression test first, run it and confirm the expected failure, then implement the minimum production change.
- V2.6 scope does not require the full `gate:all`; frontend unit, typecheck, lint, build, UI primitive audit, and the targeted real-browser check are required.
- If the real-backend Playwright prerequisite is unavailable, record that check as `BLOCKED`, never as `PASS`.

---

## 1. Goal

### In scope

- Fix the shared search panel so a single `SearchField` occupies one responsive grid column instead of spanning the full row.
- Preserve left labels and current control filling inside each field.
- Remove the redundant `业务日期 YYYY-MM-DD` hint from the contract ledger/expiry toolbar and the contract template toolbar.
- Remove the page-local `display:flex` on the contract expiry `SearchPanel` so the shared panel remains the only layout owner.
- Add regression coverage for source layout rules, contract hint removal across all three tabs, and the real-browser geometry at desktop and mobile widths.

### Out of scope

- Removing genuine business-date filters such as Dashboard, Reports, Workflow, Departments, Positions, or Employee List.
- Removing result metadata such as Department tree date context, Workflow result summary, Leave balance as-of date, Travel data-as-of date, or Dashboard snapshot freshness.
- Changing search drafts/defaults, query/reset request counts, API parameters, pagination, authorization, or backend behavior.
- Refactoring `SearchPanel`, `SearchField`, `BusinessForm`, `BusinessField`, DataTable, or unrelated page layout code.
- Replacing the shared CSS grid with per-page `el-row`/`el-col` markup.

### Success criteria

- On `/hr/contracts` at 1920×893, the single contract search field occupies a bounded grid column, not the full panel row; its label is to the left of the control.
- At 640px width, the same search panel uses one column, controls fill their field content area, and the page has no horizontal overflow.
- No `业务日期 YYYY-MM-DD` hint is rendered in the contract ledger, expiry, or templates tabs.
- Existing contract query/reset, pagination, tab switching, expiry-window filtering, and template search continue to work.
- All other 30 `SearchPanel` instances retain left labels and fit their grid column at desktop widths; at 839px and below they remain single-column and full-width by design.
- Targeted unit tests, full frontend unit tests, typecheck, lint, production build, and the UI primitive audit pass.
- The real Playwright check passes when the real stack and demo password are available; otherwise it is explicitly reported as `BLOCKED`.

---

## 2. Current Understanding

### Current layout implementation

- `frontend/src/shared/ui/SearchPanel.vue` is the shared search-form primitive. It renders an `el-form` with `label-position="left"`, a `.search-panel__grid`, and a separate action row containing 查询/重置.
- The grid uses `repeat(3, minmax(0, 1fr))`, then two columns below a 1199px container width, then one column below 839px.
- `.search-panel__grid > :only-child { grid-column: 1 / -1; }` makes a lone `SearchField` span the whole row. Because `SearchField.vue` makes its control fill the form-item content width, a page with one search field renders an overly long input.
- `frontend/src/shared/ui/SearchField.vue` is already correct for the requested label orientation: it renders a real `ElFormItem`, defaults to an 80px left label, and lets the control fill the field content area. It does not need modification.
- There are 30 `SearchPanel` instances in 28 Vue files. The single-field cases include the contract ledger/expiry/templates searches, payroll item search, calendar year search, benefits enrollment search, dashboard business-date search, notices filter, training records filter, and leave/overtime employee filters.
- `ContractWorkspacePage.vue` has three `SearchPanel` instances. The expiry instance currently has `class="contract-toolbar__filters"` and its scoped style sets `display:flex`, overriding the shared panel grid. Existing source tests only inspect the first `SearchPanel` in a file, so this second-panel violation is not currently caught.

### Current contract search hint and data flow

1. `/hr/contracts` resolves to `frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue`.
2. `asOf` starts from `todayBusinessDate()` and is replaced by the server-returned `as_of` after a ledger/expiry request.
3. `asOf` is sent to:
   - `listContracts()`
   - `listExpiringContracts()`
   - `listEmployeeOptions()`
   - `listContractTemplates()`
4. The returned contract page populates `result`, and the employee options populate the creation drawer.
5. Two standalone `<span class="contract-toolbar__asof">业务日期 {{ asOf }}</span>` elements render the date next to the search panels. They are display-only; they do not own a filter state and do not trigger a request.
6. The same date still exists inside empty-state copy such as “当前业务日期下没有可读取的劳动合同.” That copy is explanatory, not the redundant `<span>` hint, and remains in scope to keep.

### Other business-date occurrences checked

- Actual filters preserved: Dashboard, ReportRunner, WorkflowCenter, DepartmentWorkspace, PositionWorkspace, EmployeeFilter.
- Result/freshness metadata preserved: Department tree subtitle, Workflow result subtitle, Leave balance as-of, Travel report data-as-of, Dashboard snapshot as-of/freshness.
- No other static `业务日期 {{ asOf }}` search-toolbar hint was found in the frontend.

### Known inconsistency

- The current `SearchPanel` comment says a lone condition should take the full row. That is the behavior now rejected by the confirmed requirement. This plan treats the new requirement as authoritative and removes that behavior rather than preserving the old comment.

### Files and interfaces involved

- No public interfaces change.
- `SearchPanel` props/events remain: `modelValue`, `defaults`, `whitelist`, `loading`, `submitTestId`, `resetTestId`; emitted events remain `update:modelValue`, `query`, `reset`.
- `SearchField` props remain: `label`, `prop`, `labelWidth`.
- Contract `asOf`, search, and API signatures remain unchanged.

---

## 3. Implementation Steps

### Step 1: Lock and implement the shared search-column constraint

#### Target

- Modify: `frontend/src/shared/ui/SearchPanel.vue`
- Modify/Test: `frontend/tests/unit/sharedUiPrimitives.spec.ts`
- Component: `.search-panel__grid` and its lone-child rule

#### Current Behavior

`SearchPanel` has a responsive grid, but the following rule makes every lone direct child span all columns:

```css
.search-panel__grid > :only-child {
  grid-column: 1 / -1;
}
```

A page with one `SearchField` therefore gets a one-third/two-thirds/one-column grid cell only when it has siblings; with no siblings it receives the entire row. The control then fills that row because `SearchField` intentionally sets its content and controls to `width: 100%`.

#### Change

- [ ] In `frontend/tests/unit/sharedUiPrimitives.spec.ts`, inside `describe('shared field layout contracts')`, add this regression test after the existing SearchPanel container-query test:

```ts
it('keeps a lone search field inside one responsive grid column', () => {
  const source = sourceOf('SearchPanel.vue')
  expect(source).not.toMatch(
    /\.search-panel__grid\s*>\s*:only-child\s*\{[^}]*grid-column\s*:\s*1\s*\/\s*-1/s,
  )
})
```

- [ ] Run the test before changing production code:

```bash
cd frontend
pnpm exec vitest run tests/unit/sharedUiPrimitives.spec.ts
```

Expected: FAIL in `keeps a lone search field inside one responsive grid column` because the full-row rule exists.

- [ ] Remove the comment and rule from `frontend/src/shared/ui/SearchPanel.vue`:

```diff
-/* A field that is the only child of a multi-column grid should not be
-   stretched to a third of the row and then squeezed by its own label; give a
-   lone condition the full row so the label and control keep their rhythm. */
-.search-panel__grid > :only-child {
-  grid-column: 1 / -1;
-}
```

- [ ] Keep the existing grid declarations unchanged:

```css
.search-panel__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--v25-space-3) var(--v25-space-4);
  min-width: 0;
}
```

- [ ] Re-run the targeted test:

```bash
cd frontend
pnpm exec vitest run tests/unit/sharedUiPrimitives.spec.ts
```

Expected: PASS.

#### Reason

The full-row override is the direct cause of a single condition occupying the entire panel. Removing it lets the existing responsive grid perform the requested column-based width control without a new component, prop, page override, or second layout system.

#### Risk

- Every one-child search panel changes appearance at widths above 839px. Long labels and wide controls may reveal cramped layouts that were hidden by the full-row behavior.
- At 839px and below, the existing single-column grid still makes controls full-width, which is intentional.
- A page-local `display:flex` can still override the shared grid; Step 2 removes the only known such offender.

#### Verification

- The new source regression test passes.
- `SearchPanel.vue` no longer contains the `:only-child` full-row rule.
- The existing SearchPanel tests for left labels, query/reset events, whitelisting, and container breakpoints still pass.

---

### Step 2: Add contract regressions and remove the contract hint/layout override

#### Target

- Modify: `frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue`
- Modify/Test: `frontend/tests/unit/contractLedgerFilter.spec.ts`
- Modify/Test: `frontend/tests/unit/sharedUiPrimitives.spec.ts`
- Modify/Test: `frontend/tests/e2e/real/form-search-conformance.spec.ts`

#### Current Behavior

- Contract ledger/expiry share a toolbar containing a standalone `业务日期 {{ asOf }}` span.
- The template toolbar renders another copy of the same span.
- The expiry `SearchPanel` declares `class="contract-toolbar__filters"`; `.contract-toolbar__filters` sets `display:flex`, so the shared panel grid is not the sole layout owner.
- The existing UI primitive test checks only the first `<SearchPanel>` tag in each file, so the expiry override passes unnoticed.
- The existing contract filter tests verify search/API behavior but do not assert that the standalone business-date hint is absent.

#### Change

- [ ] Add a contract hint-removal regression to `frontend/tests/unit/contractLedgerFilter.spec.ts`:

```ts
it('does not render a standalone business-date hint in any contract search tab', async () => {
  for (const path of [
    '/hr/contracts',
    '/hr/contracts?tab=expiry',
    '/hr/contracts?tab=templates',
  ]) {
    const wrapper = await mountAt(path)

    expect(wrapper.find('.contract-toolbar__asof').exists()).toBe(false)
    expect(wrapper.text()).not.toMatch(/业务日期\s+\d{4}-\d{2}-\d{2}/)
  }
})
```

- [ ] Update the existing test `keeps the search panel as the only layout owner for its grid and actions` in `frontend/tests/unit/sharedUiPrimitives.spec.ts` so it scans every SearchPanel opening tag rather than only the first:

```ts
for (const openTagMatch of source.matchAll(/<SearchPanel\b[\s\S]*?>/g)) {
  const openTag = openTagMatch[0]
  const classAttr = openTag.match(/class="([^"]+)"/)
  if (classAttr === null) continue
  for (const cls of (classAttr[1] ?? '').split(/\s+/).filter(Boolean)) {
    const ruleStart = source.indexOf('.' + cls + ' {')
    if (ruleStart === -1) continue
    const ruleEnd = source.indexOf('}', ruleStart)
    const rule = source.slice(ruleStart, ruleEnd)
    if (rule.includes('display: flex') || rule.includes('display: flex;')) {
      offenders.push(file + ': .' + cls)
    }
  }
}
```

- [ ] Run the two unit files before the contract production change:

```bash
cd frontend
pnpm exec vitest run tests/unit/sharedUiPrimitives.spec.ts tests/unit/contractLedgerFilter.spec.ts
```

Expected: FAIL because the contract tab test finds the hint and the all-SearchPanel scan reports `ContractWorkspacePage.vue: .contract-toolbar__filters`.

- [ ] Remove both standalone date spans from `ContractWorkspacePage.vue`:

```diff
-            <span class="contract-toolbar__asof">业务日期 {{ asOf }}</span>
...
-            <span class="contract-toolbar__asof">业务日期 {{ asOf }}</span>
```

- [ ] Remove the expiry panel's local layout class:

```diff
             <SearchPanel
               v-if="activeTab === 'expiry'"
               :model-value="{ expiryWindow: expiryWindowDraft }"
               :defaults="{ expiryWindow: defaultExpirySearch.expiryWindow }"
               :loading="loading"
-              class="contract-toolbar__filters"
               aria-label="到期窗口筛选"
```

- [ ] Remove the page-local flex rule:

```diff
-.contract-toolbar__filters {
-  display: flex;
-  flex-wrap: wrap;
-  gap: 6px;
-  align-items: center;
-}
```

- [ ] Keep the label style but remove the as-of selector from the combined rule:

```diff
-.contract-toolbar__label,
-.contract-toolbar__asof {
+.contract-toolbar__label {
   color: var(--color-ink-muted);
   font-size: 11px;
 }
-.contract-toolbar__asof {
-  margin-left: auto;
-}
```

- [ ] Remove the now-dead narrow-screen as-of override:

```diff
-@media (max-width: 760px) {
-  .contract-toolbar__asof {
-    margin-left: 0;
-  }
-}
```

- [ ] Keep all of the following unchanged:
  - `const asOf = ref(todayBusinessDate())`
  - `asOf.value = ledger.value.as_of`
  - `asOf` arguments to `listContracts`, `listExpiringContracts`, `listEmployeeOptions`, and `listContractTemplates`
  - Contract empty-state descriptions
  - The three SearchPanel query/reset handlers
  - `contract-toolbar__search`, which lays the panel out inside the surrounding flex toolbar without overriding the panel's internal grid

- [ ] Re-run the two unit files:

```bash
cd frontend
pnpm exec vitest run tests/unit/sharedUiPrimitives.spec.ts tests/unit/contractLedgerFilter.spec.ts
```

Expected: PASS.

- [ ] Add the browser geometry regression to `frontend/tests/e2e/real/form-search-conformance.spec.ts`:

```ts
test('contract search is bounded and has no standalone business-date hint', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 893 })
  await page.goto('/hr/contracts')
  const panel = page.locator('.search-panel').first()
  await expect(panel).toBeVisible()

  const geometry = await panel.evaluate((panelElement) => {
    const grid = panelElement.querySelector<HTMLElement>('.search-panel__grid')
    const field = grid?.querySelector<HTMLElement>('.search-field') ?? null
    const label = field?.querySelector<HTMLElement>('.el-form-item__label') ?? null
    const control = field?.querySelector<HTMLElement>('.el-form-item__content input') ?? null
    const gridRect = grid?.getBoundingClientRect()
    const fieldRect = field?.getBoundingClientRect()
    const labelRect = label?.getBoundingClientRect()
    const controlRect = control?.getBoundingClientRect()

    return {
      gridWidth: gridRect?.width ?? null,
      fieldWidth: fieldRect?.width ?? null,
      controlWidth: controlRect?.width ?? null,
      labelRight: labelRect?.right ?? null,
      controlLeft: controlRect?.left ?? null,
      documentOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }
  })

  expect(geometry.gridWidth).not.toBeNull()
  expect(geometry.fieldWidth).not.toBeNull()
  expect(geometry.controlWidth).not.toBeNull()
  expect(geometry.labelRight).not.toBeNull()
  expect(geometry.controlLeft).not.toBeNull()
  expect(geometry.fieldWidth ?? Infinity).toBeLessThan((geometry.gridWidth ?? 0) * 0.5)
  expect(geometry.controlWidth ?? Infinity).toBeLessThan((geometry.gridWidth ?? 0) * 0.5)
  expect(geometry.labelRight ?? Infinity).toBeLessThanOrEqual(geometry.controlLeft ?? -Infinity)
  expect(geometry.documentOverflowX).toBe(false)

  await expect(page.locator('.contract-toolbar__asof')).toHaveCount(0)
  await expect(page.getByText(/业务日期\s+\d{4}-\d{2}-\d{2}/)).toHaveCount(0)

  await page.setViewportSize({ width: 640, height: 900 })
  await page.reload()
  await expect(page.locator('.search-panel').first()).toBeVisible()

  const mobile = await page.locator('.search-panel__grid').first().evaluate((grid) => ({
    columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
    documentOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  }))

  expect(mobile.columns).toBe(1)
  expect(mobile.documentOverflowX).toBe(false)

  saveEvidence('contract-search-width', { geometry, mobile })
})
```

- [ ] Run the browser test only when the real stack and credentials are available:

```bash
cd frontend
DEMO_SEED_PASSWORD='<configured demo password>' \
  pnpm exec playwright test -c playwright.real.config.ts \
  tests/e2e/real/form-search-conformance.spec.ts
```

Expected: the new test passes and writes `evidence/v26-form-search/contract-search-width.json`. If the backend, seeded identity, or password is unavailable, record `BLOCKED`; do not claim PASS.

#### Reason

The two spans are the redundant user-visible hints requested for removal. The expiry flex rule bypasses the shared search layout and would make the width fix inconsistent across contract tabs. The tests cover both removal and the page-level layout ownership requirement.

#### Risk

- Removing the hints changes only presentation, but the template must not be mistaken for removing the `asOf` API parameter.
- Removing the expiry flex rule changes the expiry panel from page-level flex to the shared grid; the radio group and query/reset row need a real-browser check.
- The E2E test depends on a real backend session and a stable contract page; it must be reported correctly if prerequisites are missing.

#### Verification

- Both unit test files pass.
- The contract ledger, expiry, and templates tabs render no standalone `业务日期 YYYY-MM-DD` hint.
- The expiry query and reset controls still issue one request each.
- The contract search input is narrower than half the search grid at 1920px and the label remains to the left.
- At 640px the grid has one column and the page has no horizontal overflow.
- The contract page still sends the server-derived business date and still displays its empty-state date context.

---

### Step 3: Run the integrated frontend verification and update tracking

#### Target

- No production source changes in this step.
- Update the Changed Files Tracking and Execution Log in this plan after each previous step.
- Run the complete verification checklist below.

#### Current Behavior

After Steps 1 and 2, the shared grid and contract toolbar should be corrected, but the change affects the shared search primitive used by 30 panel instances and must be validated across the frontend.

#### Change

- [ ] Update Changed Files Tracking after every file edit; do not leave a modified file unlisted.
- [ ] Record each completed step under Execution Log with modified files, changes, reason, and verification results.
- [ ] Run the full frontend unit suite, typecheck, lint, build, and UI primitive audit as listed in Section 5.
- [ ] Run the real-browser form/search conformance test if the required environment is available.
- [ ] If a scope mismatch or additional required file is found, stop and add a Plan Adjustment before making that change.

#### Reason

This is a shared UI primitive change with a broad visual impact. Targeted tests alone cannot prove that all single-field panels, multi-field panels, and mobile breakpoints remain usable.

#### Risk

- The shared primitive may expose page-specific width or overflow issues outside the contract page.
- The real-browser evidence may be unavailable in the current environment.

#### Verification

- Every Section 5 item is marked PASS, FAIL, or BLOCKED with the command/output evidence.
- No item is reported as PASS without execution evidence.
- The final report lists only files actually changed and verification actually run.

---

## 4. Changed Files Tracking

| File | Action | Change |
| ---- | ------ | ------ |
| `docs/superpowers/plans/2026-12-01-v26-search-width-and-contract-date-hint-implementation-plan.md` | Add | Created the formal execution plan and recorded final execution/verification evidence. |
| `frontend/tests/unit/sharedUiPrimitives.spec.ts` | Modify | Added a lone-search-field column assertion and changed the layout-owner scan to inspect every `SearchPanel` opening tag in each Vue file. |
| `frontend/src/shared/ui/SearchPanel.vue` | Modify | Removed the `:only-child` full-row override while preserving the existing responsive 3/2/1-column grid. |
| `frontend/tests/unit/contractLedgerFilter.spec.ts` | Modify | Added regression coverage that ledger, expiry, and templates have no standalone `业务日期 YYYY-MM-DD` hint. |
| `frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue` | Modify | Removed both standalone business-date spans, deleted their dead styles, and removed the expiry panel's local flex layout class. |
| `frontend/tests/e2e/real/form-search-conformance.spec.ts` | Modify | Added a real-browser regression for contract search width, label position, missing date hint, and 640px overflow behavior. |

Execution rule: after modifying any listed file, update its status in this table during the Execution Log step. If a new file becomes necessary, pause for Plan Adjustment before modifying it.

---

## 5. Verification Checklist

### Main flow

- [ ] At 1920×893, `/hr/contracts` ledger search shows a left label and a right input bounded to one responsive grid column.
- [ ] The contract search input is less than half the search grid width.
- [ ] The contract ledger, expiry, and templates tabs render no standalone `业务日期 YYYY-MM-DD` hint.
- [ ] Typing a keyword and clicking 查询 sends the expected query with page reset; clicking 重置 restores defaults and sends one query.
- [ ] Switching to expiry still sends the selected window; switching to templates still loads templates.

### Related flows

- [ ] All 30 `SearchPanel` instances, especially the single-field panels, render with left labels and bounded controls at desktop width.
- [ ] Multi-field search panels remain evenly laid out and do not overlap their action row.
- [ ] Contract expiry radio buttons, 查询, and 重置 are visible and usable after removing the page-level flex rule.
- [ ] Dashboard, Reports, Workflow, Department, Position, and Employee List retain their genuine business-date filters.
- [ ] Department tree context, Workflow result summary, Leave balance as-of, Travel data-as-of, and Dashboard freshness metadata remain unchanged.

### Edge cases

- [ ] 1920px: three-column grid; a lone field occupies one column.
- [ ] 1440px: layout remains non-overflowing and readable.
- [ ] 1200px: three-column grid boundary is sane.
- [ ] 1199px: two-column grid branch is active.
- [ ] 840px: two-column grid branch remains usable.
- [ ] 839px: one-column grid branch is active.
- [ ] 640px: single-column search controls fill their content area and the page has no horizontal overflow.
- [ ] A single radio group, long label, date control, or object picker does not force horizontal scrolling.

### Test

- [ ] Targeted Vitest before implementation: expected failing assertions observed and documented.
- [ ] `cd frontend && pnpm exec vitest run tests/unit/sharedUiPrimitives.spec.ts tests/unit/contractLedgerFilter.spec.ts` → PASS after implementation.
- [ ] `cd frontend && pnpm test:unit` → PASS.
- [ ] Real Playwright `form-search-conformance.spec.ts` → PASS if prerequisites exist; otherwise `BLOCKED` with the missing prerequisite recorded.

### Build

- [ ] `cd frontend && VITE_API_MODE=http pnpm build` → PASS.

### Lint

- [ ] `cd frontend && pnpm lint` → PASS.

### Typecheck

- [ ] `cd frontend && pnpm typecheck` → PASS.

### UI primitive audit

- [ ] From the repository root: `pnpm ui-primitives:check` → PASS.

### Scope and evidence

- [ ] No backend, OpenAPI, permission, migration, or generated API file changed.
- [ ] No real business-date filter or result metadata removed.
- [ ] Every changed file appears in Changed Files Tracking.
- [ ] Every verification command has an observed exit status and recorded result.
- [ ] Any unavailable check is marked `BLOCKED`, not `PASS`.

---

## 6. Execution Log

### Step 1 Completed

Modified:
- `frontend/tests/unit/sharedUiPrimitives.spec.ts`
- `frontend/src/shared/ui/SearchPanel.vue`

Changes:
- Added the regression test that forbids a lone search field from spanning the full grid row.
- Observed RED before implementation: the new test failed because `.search-panel__grid > :only-child` still set `grid-column: 1 / -1`.
- Removed that rule and its explanatory comment while leaving the responsive grid declarations untouched.
- Observed GREEN after implementation: `pnpm exec vitest run tests/unit/sharedUiPrimitives.spec.ts --reporter=verbose` passed with 30/30 tests.

Reason:
The shared primitive was the direct cause of oversized single-condition search controls.

Verification:
- RED: expected failure observed in `keeps a lone search field inside one responsive grid column`.
- GREEN: targeted Vitest file passed 30/30.

### Step 2 Completed

Modified:
- `frontend/tests/unit/sharedUiPrimitives.spec.ts`
- `frontend/tests/unit/contractLedgerFilter.spec.ts`
- `frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue`
- `frontend/tests/e2e/real/form-search-conformance.spec.ts`

Changes:
- Added a contract test asserting that the standalone business-date hint is absent in the ledger, expiry, and templates tabs.
- Expanded the SearchPanel layout-owner test to inspect every SearchPanel opening tag.
- Observed RED: 2 failures, one for the detected `.contract-toolbar__filters` flex override and one for the still-rendered business-date hint.
- Removed both date spans and their dead styles.
- Removed the expiry panel's local flex class and rule so SearchPanel owns its grid.
- Added the real-browser geometry and hint-removal regression.
- Observed GREEN for unit tests: 36/36 passed across the two targeted files.

Reason:
The date hints were explicitly out of scope for the contract search area, and the expiry flex override bypassed the shared grid constraint.

Verification:
- RED: expected failures observed for both new regressions.
- GREEN: targeted Vitest run passed 36/36.
- Real-browser regression added but not yet runnable in this environment; see Step 3.

### Step 3 Completed

Modified:
- `docs/superpowers/plans/2026-12-01-v26-search-width-and-contract-date-hint-implementation-plan.md`

Changes:
- Confirmed the actual changed-file set and updated the tracking table from real diffs.
- Recorded verification outcomes without promoting failed or blocked checks to PASS.

Verification:
- Full frontend unit suite: `pnpm test:unit` → 123 test files passed and 789 tests passed, but the process exited 1 because of 24 unhandled `Maximum recursive updates exceeded in component <ElSelect>` errors originating from the pre-existing `tests/unit/NotificationFactsBoundary.spec.ts`. That file was re-run alone and reproduced the same 24 unhandled errors. Result: FAIL (unrelated to this change; not reported as PASS).
- Targeted Vitest: `pnpm exec vitest run tests/unit/sharedUiPrimitives.spec.ts tests/unit/contractLedgerFilter.spec.ts --reporter=verbose` → 36/36 passed.
- Typecheck: `pnpm typecheck` → PASS.
- Lint: `pnpm lint` → PASS.
- Build: `VITE_API_MODE=http pnpm build` → PASS; only the existing chunk-size warning was emitted.
- UI primitive audit: `pnpm ui-primitives:check` → PASS, 201 Vue files scanned.
- Real Playwright collection: `DEMO_SEED_PASSWORD=collection-only pnpm exec playwright test -c playwright.real.config.ts tests/e2e/real/form-search-conformance.spec.ts --project=real-chromium --no-deps --list` → PASS; the new contract test was collected as test 8 of 9.
- Diff hygiene: `git diff --check` → PASS.
- Real Playwright regression: BLOCKED. The backend health endpoint is reachable, but `HRMS_DEMO_PASSWORD` and `DEMO_SEED_PASSWORD` are unset and no real authenticated storage state is available. A real-run attempt stopped before page assertions because `test-results/auth/hr.json` was absent. No real-browser result is claimed as PASS.
- Additional mock-browser geometry check: BLOCKED. The available mock identities receive `PAGE_NOT_GRANTED` for `/hr/contracts`, so the contract page could not be measured in mock mode.
- Manual acceptance of the 1920/1440/1200/1199/840/839/640 visual matrix remains NOT RUN because an authenticated contract page was unavailable.

---

## 7. Plan Adjustment

None.

No additional production or test files outside the approved tracking table were required. The only unplanned verification limitation is the unavailable real authenticated contract session; no code change was made to address it.

If execution discovers a required file outside the table above, an inaccurate assumption, or an expanded effect, stop before editing and append a Plan Adjustment with the original plan, new discovery, reason for adjustment, and proposed additional scope.
