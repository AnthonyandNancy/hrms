# ADR-0041: V2.6 design-system contracts and employee navigation

- **Status:** Accepted — 2026-11-30
- **Supersedes:** none
- **Amends:** ADR-0040 (UI and subject details only where this ADR is more specific)
- **Decision owner:** Product + Engineering
- **Source requirements:** `FactoryHR_V2.6整改包.zip`, approved V2.6 remediation scope
- **Implementation plan:** `docs/superpowers/plans/2026-11-30-v26-remediation-implementation-plan.md`
- **Baseline:** `028d6e23`

## Context

V2.5 established a single-company internal HR back office, separated the management actor from
the employee subject, and introduced the shared Element Plus UI primitives. V2.6 addresses the
remaining user-visible root causes:

- employee movements appeared as a separate sidebar group while approval lived inside it;
- search panels used internal drafts, top labels and automatic filter requests;
- business forms rendered grids instead of real `ElFormItem` boundaries;
- object pickers rendered permanent, mount-time directory lists;
- travel detail depended on a first-100 list search;
- attendance, leave and overtime mixed “filter subject” with “write subject”;
- dashboard cards were one large button and production Payroll/Talent projections were unavailable;
- route keys included the query string and global page/filter styles had multiple owners.

## Decision

### 1. Navigation grouping is display-only

The employee movement page and its detail page are displayed in the `员工档案` group. The
workflow/approval center is displayed in `系统管理`. Stable page codes, paths, required
capabilities, action capabilities, field profiles and row scopes do not change.

Role templates declare explicit page-code sets. They must not derive role pages from a menu group,
because grouping is an information-architecture concern and a menu group is not an authorization
selector. Tests must prove that a role with employee-read-only authority cannot see movement pages,
and a role with movement-only authority cannot see employee pages.

### 2. Shared layout ownership

`.main-content` owns the outer content padding. Page containers do not add a second max-width or
center themselves. The legacy `.page` 1480px rule and the global `.filters` flex layout are
superseded.

The metric grid uses four columns above 1319px, three above 919px, two above 599px and one below.
A metric card is a semantic article with one independent drill button; the card surface itself is
not a button. Identical unavailable reasons must not be repeated across the page banner, card and
section. A section may show a concise availability label; the full reason appears once in the
page summary and once in the metric card.

### 3. Search, form and overlay contracts

- `SearchPanel` owns the explicit query/reset lifecycle. It preserves typed `0`/`false`, clones a
  defaults snapshot for reset, and emits one update plus one query/reset event per action.
- `SearchField` is a real `ElFormItem` with a left label. Page filters do not auto-request when a
  select or date changes.
- `BusinessForm` defaults to left labels, a 112px label width and one column. `BusinessField`
  provides real `prop`/`rules`/`error`/span/help handling.
- `FormDrawer` and `FormDialog` share one close/focus contract. The body is the only scrolling
  region; field and submit errors live inside it. X, Esc, mask and Cancel use the same
  `before-close` path, loading blocks close, and focus is restored after close.
- Object pickers are compact controls that load only on first open, debounce remote searches,
  discard stale responses, preserve selected labels across searches, and show unknown/historical
  values honestly. Permanent `ul/listbox` directories are rejected by the UI audit.

### 4. Subject semantics

An empty employee subject is allowed only for reads the server already scopes to the actor:
attendance records/punches, leave ledger (`scope=all`), overtime team ledger, and travel team
ledger. Month/calendar views, per-employee balances, timeoff balances, settlements and all writes
still require an explicit subject or the SELF contract. A management screen never substitutes the
actor’s employment.

Travel uses one ledger tab; `summary` is a compatibility alias. Registration selects its own
employee. Detail is read by `GET /v1/travel/requests/{id}` with the same row scope as the ledger,
never by searching a page of list results.

### 5. Reporting projection ownership

Reporting consumes `PayrollCostDirectory` and `RecruitmentFunnelDirectory`. Payroll and Talent own
the Eloquent implementations and publish only domain facts:

- Payroll: published/paid/closed runs, non-null published timestamp, pay date on or before `as_of`,
  integer minor units, currency from the owning scheme.
- Talent: active candidate applications recorded on or before `as_of`, counted as distinct
  candidates by stage and requisition org unit.

Reporting never reads those tables directly. Test bindings may override the contracts; production
defaults are the real directories. Zero with a configured source is `AVAILABLE`, not
`UNCONFIGURED`.

### 6. Route motion

Route transitions use the stable route identity (`name` or `path`) as the boundary key. Query-only
navigation does not remount the page or repeat its API reads. `Suspense` and the page error
boundary remain in place, and reduced-motion preferences are respected.

## Alternatives considered

1. **Keep menu-group role selection and merge groups.** Rejected: it widens page grants whenever
   two display groups merge.
2. **Migrate every Vue page to the new primitives in the same change.** Rejected: the approved
   V2.6 scope is root causes and main business loops, not a 198-file mechanical rewrite.
3. **Infer payroll cost from draft runs or candidate counts from raw rows in Reporting.** Rejected:
   violates owner boundaries and produces misleading finalized/reporting semantics.
4. **Keep travel detail by scanning the first 100 rows.** Rejected: breaks on larger ledgers and
   leaks a pagination-dependent behavior into a detail route.
5. **Make the whole metric card a button.** Rejected: nested interactive content and no independent
   drill affordance; semantic article plus link button is clearer.

## Consequences

- Role templates are more verbose but no longer change when menus are reorganized.
- Page and section code must use the shared search/form/overlay/picker contracts; the audit now
  enforces the main structural rules.
- Payroll/Talent reporting becomes real but remains limited to the implemented, documented
  definitions: published payroll cost and active candidate stage counts.
- Filter changes are deliberate; existing tests and operators must click Query/Reset rather than
  relying on debounce.
- The V2.6 remediation intentionally does not run the full `gate:all`, the full 37-route visual
  matrix or all pixels baselines. Unexecuted checks must be reported as `NOT RUN`.

## Validation

- `frontend/tests/unit/navigation.spec.ts`, `shellMenu.spec.ts`, `routeRegistry.spec.ts`
- `backend/tests/Contract/PagePermissionCoverageTest.php`
- `frontend/tests/unit/sharedUiPrimitives.spec.ts`, picker and workspace suites
- `backend/tests/Feature/Time/TravelRequestTest.php`, `TravelRequestFilterTest.php`
- `backend/tests/Feature/Reporting/PayrollRecruitmentMetricTest.php`,
  `PayrollRecruitmentDirectoryTest.php`, `DashboardContractTest.php`
- `scripts/tests/audit_ui_primitives.test.mjs`, `node scripts/audit_ui_primitives.mjs`
- OpenAPI lint, capability audit and frontend typecheck/build as recorded in the final result.

## Review triggers

Review this decision if any of the following occurs:

- page codes, action capabilities or row scopes must change for navigation reasons;
- a picker must load a directory eagerly or render a permanent list;
- a new cross-module reporting metric needs a new owning Contract;
- a write path wants to accept an empty employee subject;
- the design tokens, primary palette, metric grid or overlay ownership change.
